import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import vm from "node:vm";

const source = await readFile(new URL("../../assets/js/usage-metrics.js", import.meta.url), "utf8");
const heartbeat = await readFile(new URL("../../assets/js/active-heartbeat.js", import.meta.url), "utf8");
const updater = await readFile(new URL("../../assets/js/build-update.js", import.meta.url), "utf8");
const index = await readFile(new URL("../../index.html", import.meta.url), "utf8");
const bootstrap = index.match(/<script>\s*(\(function bootstrapWebMars\(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/)[1];

export function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key), key: index => [...data.keys()][index] ?? null,
    get length() { return data.size; }, data };
}

export const flushMetrics = () => new Promise(resolve => setImmediate(resolve));

export function responseWithText(status, text = "") {
  const bytes = new TextEncoder().encode(text);
  let delivered = false;
  return {
    status,
    headers: { get: name => name.toLowerCase() === "content-length" ? String(bytes.byteLength) : null },
    body: { getReader: () => ({
      async read() {
        if (delivered || bytes.byteLength === 0) return { done: true };
        delivered = true;
        return { done: false, value: bytes };
      },
      async cancel() {},
      releaseLock() {}
    }) }
  };
}

export function batchHarness(options = {}) {
  let now = options.now ?? 1795046400000;
  let mono = options.monotonic ?? 0;
  const sent = [], beacons = [], timers = [], gets = [], events = new Map(), documentEvents = new Map();
  const localStorage = options.localStorage || memoryStorage();
  const sessionStorage = options.sessionStorage || memoryStorage();
  const add = map => (name, fn) => map.set(name, [...map.get(name) || [], fn]);
  const emit = (map, name, event = {}) => { for (const fn of map.get(name) || []) fn(event); };
  const document = {
    readyState: "loading", visibilityState: "visible", focused: true, hasFocus() { return this.focused; },
    referrer: options.referrer || "", cookie: "", documentElement: { lang: "pt", clientWidth: 400, clientHeight: 300 },
    baseURI: options.url || "https://webmars.test/",
    querySelector: selector => selector.includes("webmars-surface") ? { content: options.surface || "app" }
      : selector.includes("webmars-build-id") && options.artifactId ? { content: options.artifactId } : null,
    getElementById: () => null, addEventListener: add(documentEvents),
    ...options.document
  };
  const window = {
    document, location: new URL(options.url || "https://webmars.test/"), localStorage, sessionStorage,
    navigator: { ...options.navigator }, crypto: webcrypto, TextEncoder,
    WebMarsConfig: { metrics: { enabled: options.enabled ?? true, endpoint: options.endpoint || "/_metrics/events", context: options.context || "public" } },
    WebMarsAppVersion: { build: options.build || "202611.18.2312", id: options.buildId || "b".repeat(64) },
    performance: { now: () => mono, getEntriesByType: name => name === "navigation" ? [{ type: options.navigationType || "navigate" }] : [] },
    matchMedia: () => ({ matches: options.touch === true }), addEventListener: add(events),
    history: { state: null, replaceState(_state, _title, href) { window.location = new URL(href); } },
    dispatchEvent: event => emit(events, event.type, event),
    setInterval: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    setTimeout: () => 1, clearTimeout() {},
    fetch(url, request) {
      if (!request.body) {
        gets.push({ url, request });
        return Promise.resolve({ ok: true, json: async () => ({ id: window.WebMarsAppVersion.id, build: window.WebMarsAppVersion.build }) });
      }
      sent.push({ url, request, body: JSON.parse(request.body) });
      if (options.fetchThrow) throw new Error("network failure");
      if (options.fetch) return options.fetch(url, request);
      return options.failFetch ? Promise.reject(new Error("offline"))
        : Promise.resolve(responseWithText(options.status ?? 204, options.response || ""));
    }
  };
  if (options.beacon) window.navigator.sendBeacon = (url, blob) => {
    beacons.push({ url, blob }); return options.beaconResult !== false;
  };
  if (options.noFetch) window.fetch = undefined;
  if (options.parent) window.parent = options.parent;
  if (options.startupFailed) { window.__webMarsStartupFailed = true; window.__webMarsStartupFailureAtMs = options.failureAt ?? mono; }
  class Clock extends Date { static now() { return now; } }
  class CustomEvent extends Event { constructor(type, options) { super(type); this.detail = options?.detail; } }
  class HTMLElement {}
  const context = vm.createContext({ window, document, URL, Uint8Array, Date: Clock, Event, CustomEvent, HTMLElement, Promise, Blob, TextEncoder, TextDecoder, AbortController });
  let appScript;
  if (options.bootstrapBeforeMetrics) {
    const nodes = new Map();
    document.getElementById = id => nodes.get(id) || null;
    document.createElement = tag => ({ tagName: tag, addEventListener() {} });
    document.body = { appendChild: script => { appScript = script; } };
    vm.runInContext(bootstrap, context);
    if (options.bootstrapFailure) appScript.onerror();
  }
  if (options.updaterBeforeMetrics) vm.runInContext(updater, context);
  vm.runInContext(source, context);
  function domReady() { document.readyState = "complete"; emit(documentEvents, "DOMContentLoaded"); }
  if (options.domReady !== false) domReady();
  const env = {
    window, document, api: window.WebMarsUsage, sent, gets, beacons, timers, events, documentEvents, localStorage, sessionStorage,
    emit: (name, event) => emit(events, name, event),
    documentEmit: (name, event) => emit(documentEvents, name, event), domReady,
    ready() {
      window.__webMarsRuntimeReady = true;
      emit(events, "webmars:ready");
      window.__marsWebAppBootstrapped = true;
      emit(events, "webmars:scripts-loaded", { detail: { ok: true } });
    },
    advance(ms) { now += ms; mono += ms; for (const timer of [...timers]) timer.fn(); },
    elapse(ms) { now += ms; mono += ms; },
    jumpWall(ms) { now += ms; },
    advanceMonotonic(ms) { mono += ms; for (const timer of [...timers]) timer.fn(); },
    run(ms) { while (ms > 0) { const step = Math.min(5000, ms); env.advance(step); ms -= step; } },
    visibility(value) { document.visibilityState = value; emit(documentEvents, "visibilitychange"); },
    focus(value) { document.focused = value; emit(events, value ? "focus" : "blur"); },
    input(trusted = true) { emit(events, "pointerdown", { isTrusted: trusted }); },
    loadHeartbeat() { vm.runInContext(heartbeat, context); },
    now: () => now
  };
  return env;
}
