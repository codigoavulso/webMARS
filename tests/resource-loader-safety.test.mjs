import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const [responseReaderSource, storageSource, helpSource] = await Promise.all([
  readFile(new URL("assets/js/app-modules/19-http-response.js", root), "utf8"),
  readFile(new URL("assets/js/app-modules/18-runtime-browser-storage.js", root), "utf8"),
  readFile(new URL("assets/js/app-modules/15-help-system.js", root), "utf8")
]);
const storageLoaderSource = storageSource.match(/async function loadTextResource\(path\) \{[\s\S]*?\n\}/)?.[0];
const helpLoaderSource = helpSource.match(/  function loadTextResource\(path\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(storageLoaderSource, "workspace resource loader is available for regression coverage");
assert.ok(helpLoaderSource, "help resource loader is available for regression coverage");

function createOversizedResponse({ onCancel, onText } = {}) {
  return {
    ok: true,
    status: 200,
    headers: { get: name => name.toLowerCase() === "content-length" ? String(16 * 1024 * 1024 + 1) : null },
    body: { async cancel() { onCancel?.(); } },
    async text() { onText?.(); return "should not be buffered"; }
  };
}

function executeLoader(loaderSource, { response, xhrFactory } = {}) {
  const context = vm.createContext({
    AbortController, TextDecoder, setTimeout, clearTimeout,
    fetch: async () => response,
    XMLHttpRequest: xhrFactory,
    WebMarsAppVersion: { withVersion: path => path },
    WebMarsModules: {}
  });
  context.window = context;
  context.globalScope = context;
  vm.runInContext(responseReaderSource, context);
  return vm.runInContext(`${loaderSource}\nloadTextResource("./fixture.txt")`, context);
}

test("static text loaders reject and cancel oversized fetch responses without falling back", async () => {
  for (const loaderSource of [storageLoaderSource, helpLoaderSource]) {
    let cancelled = false;
    let textRead = false;
    let xhrCreated = false;
    class XhrMustNotRun { constructor() { xhrCreated = true; } }
    const response = createOversizedResponse({ onCancel: () => { cancelled = true; }, onText: () => { textRead = true; } });

    await assert.rejects(executeLoader(loaderSource, { response, xhrFactory: XhrMustNotRun }), {
      code: "ERR_RESPONSE_TOO_LARGE"
    });
    assert.equal(cancelled, true);
    assert.equal(textRead, false);
    assert.equal(xhrCreated, false);
  }
});

test("XHR fallback aborts oversized transfers and enforces UTF-8 byte length", async () => {
  const context = vm.createContext({ TextDecoder, WebMarsModules: {} });
  vm.runInContext(responseReaderSource, context);
  const api = context.WebMarsModules.httpResponse;
  let aborted = false;
  class OversizedXhr {
    open() {}
    send() { this.onprogress({ loaded: 9 }); }
    abort() { aborted = true; }
  }
  await assert.rejects(api.loadTextResource("./large.txt", {
    maximumBytes: 8,
    fetch: null,
    XMLHttpRequest: OversizedXhr
  }), { code: "ERR_RESPONSE_TOO_LARGE" });
  assert.equal(aborted, true);

  class SmallXhr {
    status = 200;
    responseText = "éé";
    open() {}
    getResponseHeader() { return null; }
    send() { this.onload(); }
  }
  assert.equal(await api.loadTextResource("./small.txt", {
    maximumBytes: 4,
    fetch: null,
    XMLHttpRequest: SmallXhr
  }), "éé");
});

test("resource fetches and XHR fallback both have enforced timeouts", async () => {
  const timers = [];
  let xhrCreated = false;
  const context = vm.createContext({
    AbortController,
    TextDecoder,
    WebMarsModules: {},
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout() {},
    fetch(_url, { signal }) {
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }
  });
  vm.runInContext(responseReaderSource, context);
  const api = context.WebMarsModules.httpResponse;
  class UnexpectedXhr { constructor() { xhrCreated = true; } }
  const fetchRequest = api.loadTextResource("./stalled.txt", {
    timeoutMs: 500,
    XMLHttpRequest: UnexpectedXhr
  });
  assert.equal(timers[0]?.delay, 500);
  timers[0].callback();
  await assert.rejects(fetchRequest, /timed out/i);
  assert.equal(xhrCreated, false, "a timed-out fetch must not start an unbounded fallback");

  let xhr;
  class TimedXhr {
    constructor() { xhr = this; }
    open() {}
    send() { this.ontimeout(); }
  }
  await assert.rejects(api.loadTextResource("./stalled-xhr.txt", {
    fetch: null,
    XMLHttpRequest: TimedXhr,
    timeoutMs: 750
  }), /timed out/i);
  assert.equal(xhr.timeout, 750);
});
