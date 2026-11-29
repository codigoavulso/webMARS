import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("public API requests abort after the default timeout and clear the timer", async () => {
  const timers = [];
  let clearCount = 0;
  let requestOptions;
  const context = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-public-library.js"
  ], {
    URL,
    URLSearchParams,
    TextDecoder,
    AbortController,
    location: {
      origin: "https://app.example",
      href: "https://app.example/"
    },
    WebMarsConfig: { backMarsApiBase: "https://api.example/api" },
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
    clearTimeout() { clearCount += 1; },
    fetch(_url, options) {
      requestOptions = options;
      if (!options.signal) return Promise.reject(new Error("request did not receive an abort signal"));
      return new Promise((_resolve, reject) => {
        const abort = () => reject(Object.assign(new Error("request aborted"), { name: "AbortError" }));
        if (options.signal.aborted) abort();
        else options.signal.addEventListener("abort", abort, { once: true });
      });
    }
  });
  const library = context.WebMarsModules.publicLibrary;
  const request = library.requestJson("/publications", { authenticated: false });

  assert.equal(timers[0]?.delay, 60_000);
  assert.ok(requestOptions.signal, "the fetch must receive the managed signal");
  timers[0].callback();
  await assert.rejects(request, error => error.cause?.name === "AbortError");
  assert.equal(requestOptions.signal.aborted, true);
  assert.equal(clearCount, 1);
});
