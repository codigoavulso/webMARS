import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("cloud API requests abort at the default deadline and preserve caller signals", async () => {
  let timeoutCallback;
  let timeoutDuration;
  let clearedTimeout;
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-cloud-client.js"
  ], {
    URL,
    TextDecoder,
    AbortController,
    setTimeout(callback, duration) {
      timeoutCallback = callback;
      timeoutDuration = duration;
      return 17;
    },
    clearTimeout(id) { clearedTimeout = id; }
  });

  const api = WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api",
    getContext: () => "",
    fetchResponse: async (_url, options) => new Promise((_resolve, reject) => {
      assert.equal(options.signal.aborted, false);
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const request = api.cloudRequestJson("/projects");
  assert.equal(timeoutDuration, 30_000);
  timeoutCallback();
  await assert.rejects(request, { code: "ETIMEDOUT" });
  assert.equal(clearedTimeout, 17);

  const bodyApi = WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api",
    getContext: () => "",
    fetchResponse: async (_url, options) => new Response(new ReadableStream({
      start(controller) {
        options.signal.addEventListener("abort", () => controller.error(new Error("aborted")), { once: true });
      }
    }))
  });
  const bodyRequest = bodyApi.cloudRequestJson("/projects");
  timeoutCallback();
  await assert.rejects(bodyRequest, { code: "ETIMEDOUT" });

  const callerController = new AbortController();
  let forwardedSignal;
  const cancellableApi = WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api",
    getContext: () => "",
    fetchResponse: async (_url, options) => new Promise((_resolve, reject) => {
      forwardedSignal = options.signal;
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const callerRequest = cancellableApi.cloudRequestJson("/projects", { signal: callerController.signal });
  assert.notEqual(forwardedSignal, callerController.signal);
  callerController.abort();
  await assert.rejects(callerRequest, error => error.code !== "ETIMEDOUT");
  assert.equal(clearedTimeout, 17);

  const timedParent = new AbortController();
  const parentTimeoutRequest = cancellableApi.cloudRequestJson("/projects", { signal: timedParent.signal });
  timeoutCallback();
  await assert.rejects(parentTimeoutRequest, { code: "ETIMEDOUT" });
  assert.equal(clearedTimeout, 17);
});
