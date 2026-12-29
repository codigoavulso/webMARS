import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { batchHarness } from "./helpers/session-metrics.mjs";

const ui = await readFile(new URL("../assets/js/app-modules/19-usage-statistics.js", import.meta.url), "utf8");
const httpResponse = await readFile(new URL("../assets/js/app-modules/19-http-response.js", import.meta.url), "utf8");
const definition = name => ui.match(new RegExp(`  function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n  \\}`))[0];
const evaluate = name => vm.runInNewContext(`(${definition(name)})`, { URL });
const nested = name => {
  const match = ui.match(new RegExp(`    (?:async )?function ${name}\\([^\\n]*\\) \\{`));
  assert.ok(match, `Missing ${name}`);
  const lineEnd = ui.indexOf("\n", match.index);
  if (ui.slice(match.index, lineEnd).trimEnd().endsWith("}")) return ui.slice(match.index, lineEnd);
  return ui.slice(match.index, ui.indexOf("\n    }", lineEnd) + 6);
};
function sample(period = "7d", audience = "public") {
  return { schema: 4, period_basis: "reported_activity", window: period, audience, from: "2026-11-18T00:00:00Z", through: "2026-11-19T00:00:00Z", time_zone: "Europe/Lisbon",
    coverage: { since: "2026-11-18T12:00:00Z", activity_since: "2026-11-18T12:00:00Z", activity_complete: true, missing_delta_reports: 0, legacy_included: false }, totals: { sessions: 3, started_sessions: 1, visible_ms: 1000, active_ms: 500 }, timeline: [],
    analysis: { language: [], device: [], source: [], classification: [] }, diagnostics: { startup: {}, operations: [], errors: [], updates: {} },
    resources: { tools: [], features: [], examples: [], windows: [] }, builds: [], manual: { sessions: 0, chapter_views: 0, parts: [] }, collection: {} };
}

test("the session dashboard accepts only schema 4 for the requested period and audience", () => {
  const valid = evaluate("isSessionStatistics"), data = sample();
  assert.equal(valid(data, "7d", "public"), true);
  for (const invalid of [{ ...data, schema: 3 }, { ...data, schema: undefined }, { ...data, builds: null }, { ...data, coverage: null }, { ...data, through: "invalid" }]) assert.equal(valid(invalid, "7d", "public"), false);
  assert.equal(valid(data, "30d", "public"), false);
  assert.equal(valid(data, "7d", "internal"), false);
});

test("statistics cache separates filters, expires at 30 seconds and retains stale values", () => {
  const cache = evaluate("createStatisticsCache")(), data = sample();
  cache.set("7d", "public", data, 1000);
  assert.equal(cache.get("30d", "public", 1001), null);
  assert.equal(cache.get("7d", "internal", 1001), null);
  assert.equal(cache.get("7d", "public", 30999).fresh, true);
  assert.equal(cache.get("7d", "public", 31000).fresh, false);
  assert.equal(cache.get("7d", "public", 31000).data, data);
  for (let i = 0; i < 34; i++) cache.set(String(i), "public", {}, 1000);
  cache.get("7d", "public", 1001); cache.set("new", "public", {}, 1000);
  assert.equal(cache.get("0", "public", 1001), null);
  assert.equal(cache.get("7d", "public", 1001).data, data);
});

test("build statistics sort both deployed build formats", () => {
  const rows = evaluate("buildRows")({ builds: [{ key: "unknown" }, { key: "202611.10.2137" }, { key: "202611102033" }, { key: "202611.13.2140" }] });
  assert.deepEqual(Array.from(rows, row => row.key), ["202611.13.2140", "202611.10.2137", "202611102033", "unknown"]);
});

test("startup diagnostics retain disjoint one-second groups through eight seconds", () => {
  const tables = new Map(), translate = text => text;
  const context = { renderTable: (target, columns, rows) => tables.set(target, { columns, rows }), field: name => name,
    translate, count: value => value ?? "—", milliseconds: value => value == null ? "—" : `${value} ms`, diagnosticLabel: key => key };
  const constants = ui.match(/  const STARTUP_BANDS = \[[\s\S]*?\n  const STARTUP_CONTEXT_LABELS = \{[^\n]+;\n/)[0];
  const render = ui.match(/    function renderDiagnostics\(data\) \{[\s\S]*?\n    \}/)[0];
  vm.createContext(context); vm.runInContext(`${constants}\n${render}`, context);
  context.renderDiagnostics({ diagnostics: { startup: { count: 4, failures: 1, mean_ms: 2100, max_ms: 8000,
    bands: [{ key: "under_1s", count: 2, sessions: 1 }, { key: "8s_or_more", count: 1, sessions: 1 }] } } });
  const table = tables.get("diagnostic-startup-bands");
  assert.deepEqual(Array.from(table.rows, row => row[0]), ["Under 1 second", "1 to under 2 seconds", "2 to under 3 seconds", "3 to under 4 seconds", "4 to under 5 seconds", "5 to under 6 seconds", "6 to under 7 seconds", "7 to under 8 seconds", "8 seconds or more"]);
  assert.equal(table.rows[0][1], 1); assert.equal(table.rows[0][2], 2); assert.equal(table.rows.at(-1)[2], 1);
  assert.equal(tables.get("diagnostic-startup").rows[0][2], "2100 ms");
});

test("startup diagnostics display clean visible timing, percentiles, phases, failures and context", () => {
  const tables = new Map(), notes = new Map(), translate = text => text;
  const field = name => (name.endsWith("-note") ? (notes.get(name) || notes.set(name, { textContent: "" }).get(name)) : name);
  const context = { renderTable: (target, columns, rows) => tables.set(target, { columns, rows }), field,
    translate, count: value => value ?? "—", milliseconds: value => value == null ? "—" : `${value} ms`, diagnosticLabel: key => key };
  const startupConstants = ui.match(/  const STARTUP_BANDS = \[[\s\S]*?\n  const STARTUP_CONTEXT_LABELS = \{[^\n]+;\n/)[0];
  const render = ui.match(/    function renderDiagnostics\(data\) \{[\s\S]*?\n    \}/)[0];
  vm.createContext(context); vm.runInContext(`${startupConstants}\n${render}`, context);
  context.renderDiagnostics({ diagnostics: { startup: {
    count: 3, failures: 1, mean_ms: 1500, max_ms: 1500, ok_hidden: 1, delayed_reports: 1,
    ok_visible: { count: 1, mean_ms: 1500, p50_ms: 1500, p95_ms: 1500, max_ms: 1500 },
    failed_detail: { count: 1, mean_ms: 35203, max_ms: 35203, hidden_count: 0 },
    phases: [{ key: "engine", count: 1, mean_ms: 300, max_ms: 300 }],
    fail_pairs: [{ key: "interface:timeout", count: 1, sessions: 1 }],
    fail_assets: [{ key: "startup_ui", count: 1, sessions: 1 }],
    fail_browsers: [{ key: "chrome_lt93", count: 1, sessions: 1 }],
    cache: [{ key: "cold", count: 2, sessions: 2 }],
    conn: [{ key: "3g", count: 1, sessions: 1 }],
    nav: [{ key: "navigate", count: 2, sessions: 2 }],
    browsers: [{ key: "chrome_130_plus", count: 1, sessions: 1 }],
    bands: [{ key: "1_to_2s", count: 1, sessions: 1 }]
  } } });
  const summary = tables.get("diagnostic-startup").rows;
  assert.equal(summary[1][2], "35203 ms");
  assert.equal(summary[2][0], "App startup (visible tab)");
  assert.equal(summary[3][0], "Startup p50 / p95");
  assert.equal(summary[4][0], "App startup (hidden tab)");
  assert.equal(summary[5][0], "Delayed startup reports");
  assert.equal(tables.get("diagnostic-startup-phases").rows[0][0], "Engine load");
  assert.equal(tables.get("diagnostic-startup-failures").rows[0][0], "Interface load · Timeout");
  assert.equal(tables.get("diagnostic-startup-failures").rows[2][0], "Browser: Chrome < 93");
  assert.equal(tables.get("diagnostic-startup-context").rows.length, 4);
  assert.match(notes.get("diagnostic-startup-note").textContent, /Delayed reports started earlier/);
});

test("startup telemetry isolates failed and hidden startups and ignores extension errors", () => {
  const failEnv = batchHarness({
    monotonic: 35203,
    navigator: { userAgent: "Mozilla/5.0 (Windows NT 6.1) Chrome/87.0.4280.88 Safari/537.36", connection: { effectiveType: "3g" } }
  });
  failEnv.window.__webMarsStartupTrace = {
    stage: "interface", hidden_ever: false, marks: { html_ms: 0 },
    failure: { stage: "interface", reason: "timeout", asset: "startup_ui", at_ms: 35203, hidden_ever: false }
  };
  failEnv.emit("error", { type: "error", filename: "chrome-extension://abcdef/content.js", message: "ext boom" });
  assert.equal(failEnv.api.getSnapshot().totals.startup, undefined);
  failEnv.emit("webmars:startup-failed", { ok: false, failedModule: "./assets/js/app-modules/startup-ui.js" });
  const failSnap = failEnv.api.getSnapshot().totals;
  assert.deepEqual(JSON.parse(JSON.stringify(failSnap.startup)), { count: 1, failed: 1 });
  assert.equal(failSnap.startup_diag.failed.max_ms, 35203);
  assert.deepEqual(JSON.parse(JSON.stringify(failSnap.startup_diag.fail_pairs)), { "interface:timeout": 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(failSnap.startup_diag.fail_assets)), { startup_ui: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(failSnap.startup_diag.fail_browsers)), { chrome_lt93: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(failSnap.startup_diag.conn)), { "3g": 1 });

  const okEnv = batchHarness({
    monotonic: 950,
    navigator: { userAgent: "Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36", connection: { effectiveType: "4g" } }
  });
  okEnv.window.__webMarsStartupTrace = {
    stage: "runtime", hidden_ever: false,
    marks: { html_ms: 0, bundle_load_ms: 100, start_ms: 110, engine_done_ms: 260, i18n_done_ms: 310, recovery_done_ms: 330, runtime_init_start_ms: 780, runtime_ready_ms: 940 }
  };
  okEnv.ready();
  const okSnap = okEnv.api.getSnapshot().totals;
  assert.equal(okSnap.startup.total_ms, 940);
  assert.deepEqual(JSON.parse(JSON.stringify(okSnap.startup.bands)), { under_1s: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(okSnap.startup_diag.ok_visible)), { count: 1, total_ms: 940, max_ms: 940 });
  assert.equal(okSnap.startup_diag.phases.engine.total_ms, 150);
  assert.equal(okSnap.startup_diag.phases.interface.total_ms, 450);
  assert.equal(okSnap.startup_diag.phases.runtime.total_ms, 160);
  assert.deepEqual(JSON.parse(JSON.stringify(okSnap.startup_diag.browsers)), { chrome_130_plus: 1 });

  const hiddenEnv = batchHarness({ monotonic: 48000 });
  hiddenEnv.window.__webMarsStartupTrace = { stage: "runtime", hidden_ever: true, marks: { html_ms: 0 } };
  hiddenEnv.ready();
  const hiddenSnap = hiddenEnv.api.getSnapshot().totals;
  assert.deepEqual(JSON.parse(JSON.stringify(hiddenSnap.startup)), { count: 1 });
  assert.equal(hiddenSnap.startup_diag.ok_hidden, 1);
  assert.equal(hiddenSnap.startup_diag.ok_visible, undefined);
});

test("an accepted beacon is queued and never reported as a server acknowledgement", () => {
  const status = evaluate("transmissionStatus");
  assert.equal(status({ queued: true, transport: "beacon", status: null, pending: false }), "Queued; server response unavailable");
  assert.equal(status({ pending: true }), "Loading...");
  assert.equal(status({ status: 204, pending: false }), "204");
  assert.equal(status({ status: 503 }), "503");
  assert.equal(status({ error: "offline" }), "Error");
});

test("a response not observed before reload is unknown, while observed failures stay visible", () => {
  const status = evaluate("transmissionStatus");
  assert.equal(status({ transport: "fetch", pending: false, queued: false, status: null, error: null, duration_ms: null }), "Server response unavailable");
  // Journals restored by older builds used queued=true for pending fetch.
  assert.equal(status({ transport: "fetch", pending: false, queued: true, status: null, error: null }), "Server response unavailable");
  assert.equal(status({ transport: "fetch", pending: true, status: 503 }), "503");
  assert.equal(status({ transport: "fetch", pending: false, queued: true, error: "Network error" }), "Error");
  assert.equal(status({ transport: "beacon", pending: false, queued: false, error: "Delivery unavailable" }), "Error");
});

test("a mixed recovery response exposes rejected reports despite HTTP 200", () => {
  const status = evaluate("transmissionStatus");
  assert.equal(status({ status: 200, rejected_reports: 1, pending: false }), "Reports rejected");
  assert.equal(status({ status: 200, rejected_reports: 0, pending: false }), "200");
});

test("statistics destinations are restricted to the configured authenticated API", () => {
  const endpoint = evaluate("statisticsUrl"), scope = { location: new URL("https://webmars.test/"), WebMarsConfig: { backMarsApiBase: "https://backmars.test/api" } };
  assert.equal(endpoint(scope).href, "https://backmars.test/api/statistics/metrics");
  assert.equal(endpoint(scope, "http://localhost:5000/api").href, "http://localhost:5000/api/statistics/metrics");
  for (const base of ["http://remote.test/api", "file:///api", "https://user:password@backmars.test/api"]) assert.throws(() => endpoint(scope, base), /Invalid statistics URL/);
  for (const url of ["https://elsewhere.test/api/statistics/metrics", "https://backmars.test/api/other", "https://backmars.test/api/statistics/metrics?role=admin", "https://backmars.test/api/statistics/metrics#fragment"]) {
    scope.WebMarsConfig.metrics = { statisticsEndpoint: url };
    assert.throws(() => endpoint(scope), /Invalid statistics URL/);
  }
});

test("processing history validates reports and bounds server/browser histories independently", () => {
  const report = evaluate("processingReport"), rows = evaluate("processingRows");
  assert.equal(report({ processing: { totals: {}, recent: null } }), null);
  assert.equal(report({ processing: { totals: [], recent: [] } }), null);
  const recent = Array.from({ length: 2005 }, (_, i) => ({ id: i, operation: "session_report", started_at: new Date(5000 - i).toISOString() }));
  const browser = Array.from({ length: 105 }, (_, i) => ({ operation: "client_render", started_at: new Date(6000 + i).toISOString() }));
  const data = report({ through: "2026-11-19T00:00:00Z", processing: { totals: {}, recent } });
  const history = rows(data, browser);
  assert.equal(history.length, 2100);
  assert.equal(history.filter(row => row.source === "server").length, 2000);
  assert.equal(history.filter(row => row.source === "browser").length, 100);
  assert.equal(history[0].operation, "client_render");
  assert.equal(history.at(-1).id, 1999);
  assert.equal(recent[0].source, undefined);
});

function loadHarness(fetch) {
  const fields = { window: { value: "7d" }, audience: { value: "public" } };
  const node = text => ({ textContent: text, children: [text], replaceChildren() { this.textContent = ""; this.children = []; } });
  const tables = [node("private session values"), node("private account values")];
  for (const role of ["kpis-primary", "trend-chart", "status", "coverage", "chart-help", "processing-status", "cloud-period"]) fields[role] = node("private values");
  fields["trend-chart"].onpointermove = fields["trend-chart"].onfocus = fields["trend-chart"].onkeydown = () => "private chart values";
  const state = { request: 0, cloudRequest: 0, processingRequest: 0, activeTab: "overview" }, requests = [], metrics = [], renders = [], events = [], classes = new Set();
  const scope = { location: new URL("https://webmars.test/"), WebMarsConfig: { backMarsApiBase: "https://backmars.test/api", metrics: {} }, WebMarsModules: {},
    dispatchEvent: event => events.push(event.type), fetch: async (url, options) => {
      requests.push({ url, options });
      if (fetch) return fetch(url, options);
      const parsed = new URL(url);
      return { ok: true, status: 200, json: async () => parsed.searchParams.get("part") === "processing"
        ? { processing: { totals: { operations: 5 }, recent: [] } }
        : sample(parsed.searchParams.get("window"), parsed.searchParams.get("audience")) };
    } };
  const context = { state, URL, AbortController, AbortSignal, Event, TextDecoder, setTimeout, clearTimeout, window: scope, scope, isSessionStatistics: evaluate("isSessionStatistics"),
    processingReport: evaluate("processingReport"), getApi: () => scope.WebMarsConfig.backMarsApiBase,
    field: key => fields[key], processingClock: () => 0, recordClientProcess: (...args) => metrics.push(args),
    render: () => renders.push({ data: state.data, loading: state.loading }), renderProcessing() {}, renderTransmissions() {}, loadCloud() { throw Error("Unexpected Cloud request"); },
    clientProcessing: metrics, clientOperations: new Map(), win: { classList: { add: name => classes.add(name), contains: name => classes.has(name) },
      querySelectorAll: selector => { assert.equal(selector, ".usage-stats-table-wrap"); return tables; } }
  };
  vm.createContext(context);
  vm.runInContext(httpResponse, context);
  const readBoundedResponseText = scope.WebMarsModules.httpResponse.readBoundedResponseText;
  scope.WebMarsModules.httpResponse = { readBoundedResponseText(response, maximumBytes) {
    // Most existing unit cases use a minimal JSON-response stub; exercise the
    // real streaming guard for Fetch Response objects and preserve those stubs.
    if (response?.body) return readBoundedResponseText(response, maximumBytes);
    return Promise.resolve(response?.json?.()).then(value => value == null ? "" : JSON.stringify(value));
  } };
  const requestOptions = ui.match(/    function requestOptions\(signal, timeout\) \{[\s\S]*?\n    \}\n/)[0];
  const fetchWithOptions = ui.match(/    const fetchWithOptions = async [\s\S]*?\n    \};\n/)[0];
  vm.runInContext(`${definition("createStatisticsCache")}\n${definition("statisticsUrl")}\nconst statisticsCache=createStatisticsCache(), cloudCache=createStatisticsCache();\n${requestOptions}\n${fetchWithOptions}\nconst statisticsEndpoint=()=>statisticsUrl(scope,getApi());\n${["checkAccess", "stopCloud", "closeRequests", "revoke", "load", "loadProcessing"].map(nested).join("\n")}`, context);
  return { context, state, scope, requests, metrics, renders, fields, tables, events, classes, load: context.load, loadProcessing: context.loadProcessing, revoke: context.revoke };
}

function assertPrivateContentCleared(env) {
  for (const node of env.tables) assert.equal(node.textContent, "");
  for (const role of ["kpis-primary", "trend-chart", "status", "coverage", "chart-help", "processing-status", "cloud-period"]) assert.equal(env.fields[role].textContent, "", role);
  for (const event of ["onpointermove", "onfocus", "onkeydown"]) assert.equal(env.fields["trend-chart"][event], null);
}

test("period changes load only session statistics and reuse fresh app data", async () => {
  const env = loadHarness();
  await env.load(); env.fields.window.value = "30d"; await env.load(); env.fields.window.value = "7d"; await env.load();
  assert.equal(env.requests.length, 2);
  assert.ok(env.requests.every(({ url, options }) => new URL(url).searchParams.get("part") === "sessions"
    && new URL(url).origin === "https://backmars.test" && options.credentials === "include"));
  assert.equal(env.state.data.window, "7d");
  assert.equal(env.metrics.at(-1)[0], "client_cache_hit");
  await env.load(true); assert.equal(env.requests.length, 3);
});

test("usage statistics reject oversized API bodies and cancel the stream", async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("{}")); },
    cancel() { cancelled = true; }
  }), { headers: { "content-length": String(16 * 1024 * 1024 + 1) } });
  const env = loadHarness(async () => response);
  await env.load();
  assert.equal(env.state.error, true);
  assert.equal(cancelled, true);
});

test("stale session data stays visible on refresh failure and legacy data is rejected", async () => {
  const env = loadHarness(); await env.load();
  vm.runInContext('statisticsCache.set("7d","public",state.data,Date.now()-31000)', env.context);
  env.context.scope.fetch = async () => ({ ok: true, json: async () => ({ schema: 3, window: "7d", audience: "public" }) });
  await env.load();
  assert.equal(env.state.error, true);
  assert.equal(env.state.data.schema, 4);
  assert.equal(env.renders.at(-2).loading, true);
  assert.equal(env.renders.at(-2).data.schema, 4);
});

test("Processing and Sent metrics do not trigger session, Cloud or Web analysis", async () => {
  const env = loadHarness(); env.state.activeTab = "processing"; await env.load();
  env.state.activeTab = "transmissions"; await env.load();
  assert.equal(env.requests.length, 1);
  assert.equal(new URL(env.requests[0].url).searchParams.get("part"), "processing");
  assert.equal(env.metrics.length, 0);
});

test("denied access clears private session, Cloud and processing caches and closes the window", async () => {
  for (const denied of [401, 403]) {
    const env = loadHarness(); await env.load();
    env.state.cloudData = { private: true }; env.state.processingData = { private: true };
    vm.runInContext('cloudCache.set("7d","public",state.cloudData)', env.context);
    env.scope.fetch = async () => ({ ok: false, status: denied });
    await env.load(true);
    assert.equal(env.state.data, null);
    assert.equal(env.state.cloudData, null);
    assert.equal(env.state.processingData, null);
    assert.equal(vm.runInContext('statisticsCache.get("7d","public")', env.context), null);
    assert.equal(vm.runInContext('cloudCache.get("7d","public")', env.context), null);
    assert.ok(env.classes.has("window-hidden"));
    assert.deepEqual(env.events, ["webmars:statistics-access-denied"]);
    assert.equal(env.state.controller.signal.aborted, true);
    assertPrivateContentCleared(env);
  }
});

test("revocation retires a pending successful response instead of restoring private data", async () => {
  let finish;
  const env = loadHarness(() => new Promise(resolve => { finish = resolve; }));
  const loading = env.load();
  env.revoke();
  finish({ ok: true, status: 200, json: async () => sample() });
  await loading;
  assert.equal(env.state.data, null);
  assert.equal(vm.runInContext('statisticsCache.get("7d","public")', env.context), null);
  assert.ok(env.classes.has("window-hidden"));
  assertPrivateContentCleared(env);
});

test("Cloud demand requires the Cloud tab, completed session data and a supported period", () => {
  const state = { activeTab: "overview", loading: false, error: false, data: sample("30d") }, fields = { window: { value: "30d" }, audience: { value: "public" } };
  const classes = new Set();
  const wanted = vm.runInNewContext(`(${ui.match(/    function cloudWanted\(\) \{[^\n]+\}/)[0]})`, { state, field: key => fields[key], document: { visibilityState: "visible" }, win: { classList: { contains: key => classes.has(key) } }, CLOUD_AUDIENCES: new Set(["public", "internal", "test", "all"]) });
  assert.equal(wanted(), false); state.activeTab = "cloud"; assert.equal(wanted(), true);
  state.loading = true; assert.equal(wanted(), false); state.loading = false;
  classes.add("window-hidden"); assert.equal(wanted(), false); classes.clear();
  fields.window.value = "7d"; assert.equal(wanted(), false);
});

function processingLoadHarness(fetch) {
  const env = loadHarness(fetch);
  return { ...env, load: env.loadProcessing };
}

test("processing inspection makes one global GET without generating processing events", async () => {
  const env = processingLoadHarness(async () => ({ ok: true, json: async () => ({ through: "2026-11-19T00:00:00Z", processing: { totals: { operations: 5 }, recent: [] } }) }));
  await env.load(); assert.equal(env.requests.length, 1); assert.equal(env.requests[0].url, "https://backmars.test/api/statistics/metrics?window=60m&part=processing");
  assert.equal(env.requests[0].options.method, undefined); assert.equal(env.state.processingData.totals.operations, 5);
  assert.equal(env.requests[0].options.credentials, "include");
  env.scope.WebMarsConfig.metrics.statisticsEndpoint = "https://elsewhere.test/metrics"; await env.load();
  assert.equal(env.requests.length, 1); assert.equal(env.state.processingError, true); assert.equal(env.state.processingData.totals.operations, 5);
});

test("superseded processing responses cannot replace newer telemetry", async () => {
  let finish, count = 0; const response = operations => ({ ok: true, json: async () => ({ processing: { totals: { operations }, recent: [] } }) });
  const env = processingLoadHarness(() => ++count === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(response(2)));
  const first = env.load(); await env.load(); finish(response(1)); await first;
  assert.equal(env.requests[0].options.signal.aborted, true); assert.equal(env.state.processingData.totals.operations, 2);
});

test("processing pages load on demand, deduplicate rows and retain the next history cursor", async () => {
  const newer = { id: 10, started_at: "2026-11-19T14:00:00Z", operation: "app_query" };
  const older = { id: 8, started_at: "2026-11-19T13:00:00Z", operation: "session_report" };
  let page = 0;
  const env = processingLoadHarness(async () => ({ ok: true, status: 200, json: async () => ({ processing: {
    totals: { operations: 12 }, recent: page++ === 0 ? [newer] : [newer, older], history: { next_before: page === 1 ? 9 : 7 }
  } }) }));
  await env.load();
  assert.equal(env.requests.length, 1);
  assert.equal(new URL(env.requests[0].url).searchParams.has("before"), false);
  await env.load(true);
  assert.equal(new URL(env.requests[1].url).searchParams.get("before"), "9");
  assert.deepEqual(Array.from(env.state.processingData.recent, row => row.id), [10, 8]);
  assert.equal(env.state.processingData.history.next_before, 7);
  assert.equal(env.metrics.length, 0);
  env.state.processingData.history.next_before = null;
  await env.load(true);
  assert.equal(env.requests.length, 2);
});

test("processing access revocation clears both its historical data and other private caches", async () => {
  const env = processingLoadHarness(async () => ({ ok: false, status: 403 }));
  env.state.processingData = { recent: [{ id: 1 }], history: { next_before: 1 } };
  env.state.data = sample(); env.state.cloudData = { private: true };
  await env.load();
  assert.equal(env.state.processingData, null);
  assert.equal(env.state.data, null);
  assert.equal(env.state.cloudData, null);
  assert.ok(env.classes.has("window-hidden"));
  assert.deepEqual(env.events, ["webmars:statistics-access-denied"]);
  assertPrivateContentCleared(env);
});

test("statistics polling pauses for hidden documents, minimized windows and Sent metrics", () => {
  const callback = ui.match(/    scope\.setInterval\(\(\) => \{([^\n]+)\}, 60000\);/)[1];
  const classes = new Set(); let calls = 0;
  const context = { document: { visibilityState: "visible" }, win: { classList: { contains: key => classes.has(key) } }, state: { activeTab: "overview", loading: false, processingLoading: false }, load: () => { calls += 1; } };
  const tick = vm.runInNewContext(`(() => {${callback}})`, context); tick();
  classes.add("window-hidden"); tick(); classes.clear(); classes.add("window-minimized"); tick(); classes.clear();
  context.document.visibilityState = "hidden"; tick(); context.document.visibilityState = "visible"; context.state.activeTab = "transmissions"; tick();
  assert.equal(calls, 1); context.state.activeTab = "processing"; tick(); assert.equal(calls, 2);
});

test("execution distinguishes normal exit, fall-through, cancellation, and structured faults", async () => {
  const runtime = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = runtime.indexOf("function postExecutionSuccess(");
  const end = runtime.indexOf("function clearInputPauseState(", start);
  assert.ok(start >= 0 && end > start);
  const events = [];
  const context = { window: { WebMarsUsage: { track: (...args) => events.push(args) } }, translateText: (s) => s, postMarsSystemLine() {}, postRunSystemLine() {}, postMarsRaw() {}, formatDiagnosticMessage() {}, messagesPane: {} };
  vm.createContext(context);
  vm.runInContext(runtime.slice(start, end), context);
  vm.runInContext('postExecutionSuccess("Go", "cliff"); postExecutionSuccess("Step", "user"); postExecutionSuccess("Go")', context);
  assert.deepEqual(events, [["run_fallthrough"], ["run_input_cancelled"]]);
  vm.runInContext('postExecutionSuccess("Step", "exit"); postExecutionError("Go", "private-error", "address", "run_memory_read"); postExecutionError("Step", "another message")', context);
  assert.deepEqual(events.slice(2), [["run_success"], ["run_error"], ["run_fault_group", "address"], ["operation_error", "run_memory_read"],
    ["run_error"], ["run_fault_group", "other"], ["operation_error", "run_other"]]);
});

test("metrics accept all configured social auth providers, limit keepalive to close, and version the manual", async () => {
  const metricsSource = await readFile(new URL("../assets/js/usage-metrics.js", import.meta.url), "utf8");
  for (const provider of ["password", "google", "github", "microsoft", "discord", "facebook", "apple"]) {
    assert.ok(metricsSource.includes(`"${provider}"`), `missing auth provider ${provider}`);
  }
  assert.match(metricsSource, /keepalive:\s*report\.phase\s*===\s*"close"/);
  const manualHtml = await readFile(new URL("../manual/index.html", import.meta.url), "utf8");
  assert.match(manualHtml, /<script src="\.\.\/assets\/js\/app-version\.js"><\/script>/);
});
