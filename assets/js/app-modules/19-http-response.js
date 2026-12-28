(function registerHttpResponseReader(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const MAX_HTTP_RESPONSE_BYTES = 16 * 1024 * 1024;
  const MAX_HTTP_RESPONSE_CHUNKS = 65_536;
  const DEFAULT_HTTP_RESPONSE_TIMEOUT_MS = 30_000;

  function tooLargeError(limit) {
    const error = new RangeError(`HTTP response exceeds the ${limit}-byte limit.`);
    error.code = "ERR_RESPONSE_TOO_LARGE";
    return error;
  }

  function tooFragmentedError() {
    const error = new RangeError(`HTTP response exceeds the ${MAX_HTTP_RESPONSE_CHUNKS}-chunk limit.`);
    error.code = "ERR_RESPONSE_TOO_LARGE";
    return error;
  }

  function cancelQuietly(cancel) {
    try { Promise.resolve(cancel()).catch(() => {}); } catch { /* preserve the request error */ }
  }

  function validateLimit(maximumBytes) {
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
      throw new TypeError("HTTP response limit must be a positive safe integer.");
    }
  }

  function validateTimeout(timeoutMs) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) {
      throw new TypeError("HTTP response timeout must be between 1 and 300000 milliseconds.");
    }
  }

  function declaredLengthExceeds(declaredLength, maximumBytes) {
    return typeof declaredLength === "string"
      && /^\d+$/.test(declaredLength)
      && Number(declaredLength) > maximumBytes;
  }

  function textExceedsByteLimit(value, maximumBytes) {
    const text = String(value ?? "");
    let size = 0;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code < 0x80) size += 1;
      else if (code < 0x800) size += 2;
      else if (code >= 0xd800 && code <= 0xdbff
          && index + 1 < text.length
          && text.charCodeAt(index + 1) >= 0xdc00
          && text.charCodeAt(index + 1) <= 0xdfff) {
        size += 4;
        index += 1;
      } else size += 3;
      if (size > maximumBytes) return true;
    }
    return false;
  }

  async function readBoundedResponseText(response, maximumBytes = MAX_HTTP_RESPONSE_BYTES) {
    validateLimit(maximumBytes);
    const declaredLength = response?.headers?.get?.("content-length");
    const body = response?.body;
    if (declaredLengthExceeds(declaredLength, maximumBytes)) {
      if (typeof body?.cancel === "function") cancelQuietly(() => body.cancel());
      throw tooLargeError(maximumBytes);
    }
    if (!body) return "";
    if (typeof body.getReader !== "function") throw new TypeError("HTTP response has no readable body.");

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let chunkCount = 0;
    let text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunkCount += 1;
        if (chunkCount > MAX_HTTP_RESPONSE_CHUNKS) throw tooFragmentedError();
        const chunkSize = value?.byteLength;
        if (!Number.isSafeInteger(chunkSize) || chunkSize < 0) {
          throw new TypeError("HTTP response stream yielded a non-byte chunk.");
        }
        if (size + chunkSize > maximumBytes) throw tooLargeError(maximumBytes);
        size += chunkSize;
        text += decoder.decode(value, { stream: true });
      }
      return text + decoder.decode();
    } catch (error) {
      cancelQuietly(() => reader.cancel(error));
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  function readBoundedXhrText(url, maximumBytes = MAX_HTTP_RESPONSE_BYTES, XMLHttpRequestCtor = root.XMLHttpRequest, networkError, timeoutMs = DEFAULT_HTTP_RESPONSE_TIMEOUT_MS) {
    validateLimit(maximumBytes);
    validateTimeout(timeoutMs);
    if (typeof XMLHttpRequestCtor !== "function") {
      return Promise.reject(new TypeError("XMLHttpRequest is unavailable for the text resource fallback."));
    }
    return new Promise((resolve, reject) => {
      let request;
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        callback(value);
      };
      const failTooLarge = () => {
        if (settled) return;
        settled = true;
        try { request?.abort(); } catch { /* preserve the size-limit error */ }
        reject(tooLargeError(maximumBytes));
      };
      const failNetwork = () => {
        let error;
        try {
          error = typeof networkError === "function" ? networkError() : networkError;
        } catch (cause) {
          error = cause;
        }
        finish(reject, error instanceof Error ? error : new Error("Failed to load resource."));
      };

      try {
        request = new XMLHttpRequestCtor();
        request.open("GET", url, true);
        request.timeout = timeoutMs;
        request.onreadystatechange = () => {
          if (Number(request.readyState) < 2 || typeof request.getResponseHeader !== "function") return;
          let length;
          try { length = request.getResponseHeader("content-length"); } catch { return; }
          if (declaredLengthExceeds(length, maximumBytes)) failTooLarge();
        };
        request.onprogress = (event) => {
          if (Number.isFinite(event?.loaded) && event.loaded > maximumBytes) failTooLarge();
        };
        request.onload = () => {
          if (settled) return;
          const status = Number(request.status);
          if (status === 0 || (status >= 200 && status < 300)) {
            const text = String(request.responseText ?? "");
            if (textExceedsByteLimit(text, maximumBytes)) {
              finish(reject, tooLargeError(maximumBytes));
              return;
            }
            finish(resolve, text);
            return;
          }
          finish(reject, new Error(`HTTP ${request.status}`));
        };
        request.onerror = failNetwork;
        request.onabort = failNetwork;
        request.ontimeout = () => finish(reject, new Error("HTTP request timed out."));
        request.send();
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  async function loadTextResource(url, options = {}) {
    const settings = options && typeof options === "object" ? options : {};
    const maximumBytes = settings.maximumBytes ?? MAX_HTTP_RESPONSE_BYTES;
    const timeoutMs = settings.timeoutMs ?? DEFAULT_HTTP_RESPONSE_TIMEOUT_MS;
    validateLimit(maximumBytes);
    validateTimeout(timeoutMs);
    const fetcher = Object.prototype.hasOwnProperty.call(settings, "fetch") ? settings.fetch : root.fetch;
    const XMLHttpRequestCtor = Object.prototype.hasOwnProperty.call(settings, "XMLHttpRequest")
      ? settings.XMLHttpRequest : root.XMLHttpRequest;
    let fetchError;

    if (typeof fetcher === "function") {
      if (typeof AbortController !== "function") {
        fetchError = new Error("AbortController is unavailable for bounded HTTP requests.");
      } else {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetcher.call(root, url, { signal: controller.signal });
          if (!response?.ok) throw new Error(`HTTP ${response?.status}`);
          const text = await readBoundedResponseText(response, maximumBytes);
          if (controller.signal.aborted) throw new Error("HTTP request timed out.");
          return text;
        } catch (error) {
          if (error?.code === "ERR_RESPONSE_TOO_LARGE") throw error;
          if (controller.signal.aborted) throw new Error("HTTP request timed out.");
          if (error instanceof Error && /^HTTP \d+$/i.test(error.message)
              && settings.fallbackOnHttpError !== true) throw error;
          fetchError = error;
        } finally {
          clearTimeout(timeout);
        }
      }
    }

    const networkError = () => {
      if (typeof settings.networkError === "function") return settings.networkError(fetchError);
      return settings.networkError || fetchError || new Error("Failed to load resource.");
    };
    return readBoundedXhrText(url, maximumBytes, XMLHttpRequestCtor, networkError, timeoutMs);
  }

  registry.httpResponse = Object.freeze({
    MAX_HTTP_RESPONSE_BYTES,
    MAX_HTTP_RESPONSE_CHUNKS,
    DEFAULT_HTTP_RESPONSE_TIMEOUT_MS,
    readBoundedResponseText,
    readBoundedXhrText,
    loadTextResource
  });
})(typeof window !== "undefined" ? window : globalThis);
