(function registerCloudClient(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const LOCAL_API = "http://localhost:5000/api";
  const CLOUD_REQUEST_TIMEOUT_MS = 30_000;

  function createCloudRequestSignal(parentSignal) {
    if (typeof root.AbortController !== "function" || typeof root.setTimeout !== "function") {
      return { signal: parentSignal, didTimeout: () => false, dispose() {} };
    }
    const controller = new root.AbortController();
    let timedOut = false;
    const abortFromParent = () => controller.abort();
    if (parentSignal?.aborted) controller.abort();
    else parentSignal?.addEventListener?.("abort", abortFromParent, { once: true });
    const timeout = root.setTimeout(() => {
      if (!controller.signal.aborted) {
        timedOut = true;
        controller.abort();
      }
    }, CLOUD_REQUEST_TIMEOUT_MS);
    return {
      signal: controller.signal,
      didTimeout: () => timedOut,
      dispose() {
        root.clearTimeout?.(timeout);
        parentSignal?.removeEventListener?.("abort", abortFromParent);
      }
    };
  }

  function cloudRequestTimeoutError() {
    const error = new Error(`Cloud request timed out after ${CLOUD_REQUEST_TIMEOUT_MS} milliseconds.`);
    error.code = "ETIMEDOUT";
    return error;
  }

  function normalizeCloudApiBase(value) {
    return String(value || "").trim().replace(/\/+$/g, "");
  }

  function cloudProjectPath(projectId) {
    if (!(typeof projectId === "string" || (typeof projectId === "number" && Number.isFinite(projectId)))) {
      throw new TypeError("Cloud project ID must be a string or finite number.");
    }
    const id = String(projectId);
    if (!id || id !== id.trim() || id === "." || id === ".." || /[\\/\\\\\u0000-\u001f\u007f]/.test(id)) {
      throw new TypeError("Cloud project ID must be a single safe path segment.");
    }
    return `/projects/${encodeURIComponent(id)}`;
  }

  function describeCloudError(error, fallback = "Cloud request failed.") {
    return error && typeof error === "object" && typeof error.message === "string" && error.message.trim()
      ? error.message.trim() : fallback;
  }

  function createCloudClient({ getConfiguration, getApiBase, getContext, fetchResponse, onSessionResult, parseTimestampValue, now = Date.now }) {
    let checkingSession = null;
    let clockSkew = 0;

    function resolveDefaultCloudApiBase(config = getConfiguration()) {
      const instanceBase = normalizeCloudApiBase(config.instance?.backMarsApiBase);
      if (instanceBase) return instanceBase;
      const host = String(config.hostname || "").trim().toLowerCase();
      if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
        const apiHost = host === "::1" ? "[::1]" : host;
        return `http://${apiHost}:5000/api`;
      }
      return normalizeCloudApiBase(config.defaultBase) || LOCAL_API;
    }

    function resolveCloudApiBase(preferences) {
      const config = getConfiguration();
      const preferred = config.instance?.allowBackMarsOverride === true && normalizeCloudApiBase(preferences?.cloudApiBase);
      const configured = normalizeCloudApiBase(config.instance?.backMarsApiBase || config.legacyBase);
      return normalizeCloudApiBase(preferred || configured || resolveDefaultCloudApiBase(config));
    }

    async function cloudRequestJson(path, options = {}) {
      const method = String(options.method || "GET").trim().toUpperCase() || "GET";
      const rawPath = String(path || "").trim();
      const apiBase = String(getApiBase() || "");
      const baseHref = root.location?.href || "http://localhost/";
      const absoluteUrl = /^https?:\/\//i.test(rawPath);
      const requestUrl = absoluteUrl ? rawPath : `${apiBase}${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`;
      const apiOrigin = new URL(apiBase, baseHref).origin;
      const sameApiOrigin = new URL(requestUrl, baseHref).origin === apiOrigin;
      const url = absoluteUrl ? rawPath : requestUrl;
      const headers = {
        Accept: "application/json",
        "X-WebMARS-Context": getContext() || "public",
        ...(options.headers && typeof options.headers === "object" ? options.headers : {})
      };
      if (!sameApiOrigin) {
        for (const key of Object.keys(headers)) {
          if (["authorization", "cookie", "proxy-authorization", "x-webmars-context"].includes(key.toLowerCase())) {
            delete headers[key];
          }
        }
      }
      const hasBody = Object.prototype.hasOwnProperty.call(options, "body");
      if (hasBody && !Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }

      const requestSignal = createCloudRequestSignal(options.signal);
      try {
        let response;
        try {
          response = await fetchResponse(url, {
            method, headers, credentials: sameApiOrigin ? "include" : "omit",
            mode: /^https?:\/\//i.test(url) ? "cors" : "same-origin",
            redirect: "error",
            signal: requestSignal.signal,
            body: hasBody
              ? (typeof options.body === "string" ? options.body : JSON.stringify(options.body))
              : undefined
          });
        } catch (error) {
          throw new Error(`Could not reach cloud service at ${getApiBase()}. ${describeCloudError(error, "")}`.trim());
        }

        const readBoundedResponseText = root.WebMarsModules?.httpResponse?.readBoundedResponseText;
        if (typeof readBoundedResponseText !== "function") throw new Error("Bounded HTTP response reader is unavailable.");
        const rawText = await readBoundedResponseText(response);
        let payload = null;
        try {
          if (rawText) payload = JSON.parse(rawText);
        } catch {
          // A proxy can return a non-JSON error page.
        }
        if (!response.ok) {
          const error = new Error(String(payload?.error || `HTTP ${response.status}`));
          error.status = response.status;
          error.payload = payload;
          throw error;
        }
        return payload;
      } catch (error) {
        if (requestSignal.didTimeout()) throw cloudRequestTimeoutError();
        throw error;
      } finally {
        requestSignal.dispose();
      }
    }

    function invalidateSessionCheck() {
      checkingSession = null;
    }

    async function refreshCloudSession(options = {}) {
      const base = getApiBase();
      if (checkingSession?.base === base) return checkingSession.promise;
      const check = { base };
      checkingSession = check;
      const isCurrent = () => checkingSession === check && getApiBase() === base;
      check.promise = (async () => {
        try {
          const payload = await cloudRequestJson("/me");
          if (!isCurrent()) return null;
          if (payload?.authenticated === true && payload.user && typeof payload.user === "object") {
            return onSessionResult("authenticated", payload.user, "", options);
          }
          return onSessionResult("anonymous", null, "", options);
        } catch (error) {
          if (!isCurrent()) return null;
          return onSessionResult("error", null, describeCloudError(error, "Cloud session check failed."), options);
        } finally {
          if (checkingSession === check) checkingSession = null;
        }
      })();
      return check.promise;
    }

    async function listCloudProjects(options = {}) {
      const startedAt = now();
      const payload = await cloudRequestJson(options.includeDocuments === true ? "/projects?include=documents" : "/projects");
      const receivedAt = now();
      const serverTime = Date.parse(String(payload?.serverTime || ""));
      // Estimate server time at the request midpoint before comparing local and remote edits.
      clockSkew = Number.isFinite(serverTime) ? serverTime - Math.floor((startedAt + receivedAt) / 2) : 0;
      return Array.isArray(payload?.projects) ? payload.projects.filter(item => item && typeof item === "object") : [];
    }

    async function loadCloudProject(projectId) {
      const payload = await cloudRequestJson(cloudProjectPath(projectId));
      return payload?.project && typeof payload.project === "object" ? payload.project : null;
    }

    function toCloudServerTime(timestamp) {
      return parseTimestampValue(timestamp, 0) + clockSkew;
    }

    return Object.freeze({
      resolveDefaultCloudApiBase, resolveCloudApiBase, cloudRequestJson,
      refreshCloudSession, invalidateSessionCheck, listCloudProjects, loadCloudProject,
      cloudProjectPath, toCloudServerTime
    });
  }

  registry.cloudClient = Object.freeze({ createCloudClient, normalizeCloudApiBase, describeCloudError, cloudProjectPath });
})(typeof window !== "undefined" ? window : globalThis);
