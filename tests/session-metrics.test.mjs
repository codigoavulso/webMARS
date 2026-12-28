import assert from "node:assert/strict";
import test from "node:test";
import { batchHarness, flushMetrics, memoryStorage, responseWithText } from "./helpers/session-metrics.mjs";

test("v4 sends one start only after runtime and script loading both succeed", () => {
  const env = batchHarness();
  assert.equal(env.api.version, 4);
  assert.equal(env.sent.length, 0);
  env.emit("webmars:ready");
  assert.equal(env.sent.length, 0);
  env.elapse(2345);
  env.emit("webmars:scripts-loaded", { detail: { ok: true } });
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].body.phase, "start");
  assert.equal(env.sent[0].body.ready, true);
  assert.deepEqual(env.sent[0].body.totals.startup, { count: 1, total_ms: 2345, max_ms: 2345, bands: { "2_to_3s": 1 } });
  env.ready();
  assert.equal(env.sent.length, 1);
  const reversed = batchHarness();
  reversed.emit("webmars:scripts-loaded", { detail: { ok: true } });
  assert.equal(reversed.sent.length, 0);
  reversed.elapse(3456);
  reversed.emit("webmars:ready");
  assert.equal(reversed.sent.length, 1);
  assert.equal(reversed.sent[0].body.totals.startup.total_ms, 3456);
});

test("actions, resources, durations and errors accumulate without per-action requests", async () => {
  const env = batchHarness();
  env.ready();
  for (let i = 0; i < 5; i++) env.api.track("run_success");
  env.api.track("run_error");
  env.api.track("tool_open", "bitmap-display");
  env.api.track("tool_open", "bitmap-display");
  env.api.track("feature_use", "compile");
  env.api.exampleOpened("lesson01-example");
  env.api.track("manual_chapter_view", "part_3");
  env.api.track("operation_error", "run_memory_read");
  env.api.trackOperationTime("compile_ok", 213);
  env.api.trackOperationTime("compile_ok", 421);
  assert.equal(env.api.track("operation_error", "/private/source.c:13"), false);
  assert.equal(env.api.track("tool_open", "private-project"), false);
  assert.equal(env.api.trackOperationTime("compile_error", -1), false);
  assert.equal(env.api.track("run_fault_group", "address"), false);
  assert.equal(env.sent.length, 1);
  env.run(10000);
  env.emit("pagehide");
  assert.equal(env.sent.length, 2);
  const body = env.sent[1].body;
  assert.equal(body.phase, "close");
  assert.deepEqual(body.totals.actions, { run_success: 5, run_error: 1 });
  assert.deepEqual(body.totals.tools, { "bitmap-display": 2 });
  assert.deepEqual(body.totals.features, { compile: 1 });
  assert.deepEqual(body.totals.examples, { lesson01: 1 });
  assert.deepEqual(body.totals.manual, { part_3: 1 });
  assert.deepEqual(body.totals.errors, { run_memory_read: 1 });
  assert.deepEqual(body.totals.operations.compile_ok, { count: 2, total_ms: 634, max_ms: 421 });
  assert.equal(body.totals.visible_ms, 10000);
  assert.equal(JSON.stringify(body).includes("private"), false);
  assert.equal(Object.hasOwn(body, "usage_hours"), false);
  env.emit("pagehide");
  assert.equal(env.sent.length, 2);
  await flushMetrics();
});

test("hourly batches are cumulative and delayed timers never create a catch-up burst", () => {
  const env = batchHarness();
  env.ready();
  env.api.track("run_success");
  env.run(3599999);
  assert.equal(env.sent.length, 1);
  env.advance(1);
  assert.equal(env.sent.length, 2);
  assert.equal(env.sent.at(-1).body.phase, "hour");
  assert.equal(env.sent.at(-1).body.totals.actions.run_success, 1);
  env.api.track("run_success");
  env.advance(12 * 3600000);
  assert.equal(env.sent.length, 3);
  assert.equal(env.sent.at(-1).body.totals.actions.run_success, 2);
  env.advance(5000);
  assert.equal(env.sent.length, 3);
  env.emit("pagehide");
  assert.deepEqual(env.sent.map(row => row.body.seq), [1, 2, 3, 4]);
  assert.equal(env.sent.at(-1).body.phase, "close");
});

test("a delayed startup schedules its first hourly report one hour after start", () => {
  const env = batchHarness();
  env.elapse(2 * 3600000);
  env.ready();
  assert.deepEqual(env.sent.map(row => row.body.phase), ["start"]);
  env.advance(5000);
  assert.equal(env.sent.length, 1);
  env.run(3594999);
  assert.equal(env.sent.length, 1);
  env.advance(1);
  assert.deepEqual(env.sent.map(row => row.body.phase), ["start", "hour"]);
});

test("visibility and focus changes sample locally without sending", () => {
  const env = batchHarness();
  env.ready();
  env.input(false);
  env.run(10000);
  assert.equal(env.api.getSnapshot().meta.trusted_input, false);
  assert.equal(env.api.getSnapshot().totals.active_ms, undefined);
  env.input();
  env.run(5000);
  env.focus(false);
  env.run(5000);
  env.visibility("hidden");
  env.run(5000);
  env.visibility("visible");
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  assert.equal(env.sent[1].body.totals.visible_ms, 20000);
  assert.equal(env.sent[1].body.totals.active_ms, 5000);
  assert.equal(env.sent[1].body.meta.trusted_input, true);
});

test("interaction expires after 60000 ms and suspension contributes at most one 5000 ms sample", () => {
  const env = batchHarness();
  env.ready(); env.input(); env.run(65000);
  assert.equal(env.api.getSnapshot().totals.active_ms, 60000);
  assert.equal(env.api.getSnapshot().totals.visible_ms, 65000);
  env.advance(3600000);
  assert.equal(env.api.getSnapshot().totals.visible_ms, 70000);
  assert.equal(env.api.getSnapshot().totals.active_ms, 60000);
});

test("window exposure accumulates locally in milliseconds", () => {
  let hidden = false;
  const pane = { id: "window-messages", dataset: {}, matches: () => hidden,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 100 }), contains: target => target === pane };
  const desktop = { querySelectorAll: () => [pane] };
  const env = batchHarness({ document: { getElementById: () => desktop, elementFromPoint: () => pane } });
  env.ready(); env.advance(1234); hidden = true; env.visibility("visible"); env.run(5000);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  assert.deepEqual(env.sent[1].body.totals.windows_ms, { messages: 1234 });
  assert.equal(env.sent[1].body.totals.visible_ms, 6234);
});

test("a normal short visit has only start and close, including a zero-duration close", () => {
  const env = batchHarness(); env.ready(); env.emit("pagehide");
  assert.deepEqual(env.sent.map(row => row.body.phase), ["start", "close"]);
  assert.equal(env.sent[1].body.seq, 2);
  assert.equal(env.sent[1].request.keepalive, true);
});

test("long operations retain their exact millisecond duration within the protocol limit", () => {
  const env = batchHarness(); env.ready();
  assert.equal(env.api.trackOperationTime("compile_ok", 120001), true);
  assert.equal(env.api.trackOperationTime("assemble_error", 35 * 86400000), true);
  assert.equal(env.api.trackOperationTime("assemble_ok", 35 * 86400000 + 1), false);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  assert.equal(env.sent[1].body.totals.operations.compile_ok.total_ms, 120001);
  assert.equal(env.sent[1].body.totals.operations.assemble_error.max_ms, 35 * 86400000);
});

test("reload resumes cumulative counters and sequence without another start", async () => {
  const first = batchHarness(); first.ready(); first.api.track("run_error"); first.advance(1234); first.emit("pagehide");
  await flushMetrics();
  const reload = batchHarness({ navigationType: "reload", sessionStorage: first.sessionStorage, localStorage: first.localStorage, now: first.now() });
  const id = first.api.getSessionId();
  assert.equal(reload.api.getSessionId(), id);
  assert.equal(reload.api.getTransmissions().entries.length, 2);
  reload.ready();
  assert.equal(reload.sent.length, 0);
  reload.api.track("run_error"); reload.advance(1000); reload.emit("pagehide");
  const body = reload.sent[0].body;
  assert.equal(body.seq, 3); assert.equal(body.session, id);
  assert.equal(body.totals.reloads, 1); assert.equal(body.totals.actions.run_error, 2);
  assert.equal(body.totals.visible_ms, 2234);
  assert.equal(body.totals.startup.count, 2);
  assert.equal(reload.api.getTransmissions().entries.length, 3);
});

test("reload before close acknowledgement preserves an unknown outcome without an extra request", async () => {
  const first = batchHarness({ fetch: (_url, request) => JSON.parse(request.body).phase === "close"
    ? new Promise(() => {}) : Promise.resolve({ status: 204 }) });
  first.ready(); await flushMetrics(); first.emit("pagehide");
  assert.equal(first.api.getTransmissions().entries[1].pending, true);
  const reload = batchHarness({ navigationType: "reload", sessionStorage: first.sessionStorage, localStorage: first.localStorage });
  reload.ready();
  const entries = reload.api.getTransmissions().entries;
  assert.equal(entries.length, 2);
  assert.equal(entries[0].status, 204);
  assert.equal(entries[1].pending, false);
  assert.equal(entries[1].status, null);
  assert.equal(entries[1].error, null);
  assert.equal(entries[1].duration_ms, null);
  assert.equal(entries[1].queued, false);
  assert.equal(reload.sent.length, 0);
  assert.equal(reload.api.getSessionId(), first.api.getSessionId());
});

test("reload preserves observed HTTP responses and real failures in the journal", async () => {
  const first = batchHarness(); first.ready(); await flushMetrics(); first.emit("pagehide");
  const key = "webmars-metrics-transmissions-v4";
  const saved = JSON.parse(first.sessionStorage.getItem(key));
  const close = saved.entries[1];
  close.pending = true; close.status = 503; close.response = "Service unavailable";
  const error = { ...close, id: 3, status: null, error: "Network error", queued: true };
  const legacyUnknown = { ...close, id: 4, status: null, response: null, error: null, pending: false, queued: true };
  saved.entries.push(error, legacyUnknown);
  first.sessionStorage.setItem(key, JSON.stringify(saved));
  const reload = batchHarness({ navigationType: "reload", sessionStorage: first.sessionStorage });
  const restored = reload.api.getTransmissions().entries;
  assert.equal(restored[1].pending, false);
  assert.equal(restored[1].status, 503);
  assert.equal(restored[1].response, "Service unavailable");
  assert.equal(restored[2].error, "Network error");
  assert.equal(restored[3].queued, false);
  assert.equal(restored[3].status, null);
  assert.equal(restored[3].error, null);
  assert.equal(reload.sent.length, 0);
});

test("new navigation and back-forward visits reset state even on the same day", () => {
  const first = batchHarness(); first.ready(); first.api.track("run_error"); first.emit("pagehide");
  for (const navigationType of ["navigate", "back_forward"]) {
    const next = batchHarness({ navigationType, sessionStorage: first.sessionStorage, localStorage: first.localStorage });
    assert.notEqual(next.api.getSessionId(), first.api.getSessionId());
    assert.equal(next.api.getTransmissions().entries.length, 0);
    next.ready();
    const current = next.sent[0].body.v === 5 ? next.sent[0].body.reports[0] : next.sent[0].body;
    assert.equal(current.meta.returning, "same_day");
    assert.equal(current.totals.actions, undefined);
  }
  const id = first.api.getSessionId();
  first.emit("pageshow", { persisted: true });
  assert.notEqual(first.api.getSessionId(), id);
  assert.equal(first.api.getTransmissions().entries.length, 1);
  const current = first.sent.at(-1).body.v === 5 ? first.sent.at(-1).body.reports[0] : first.sent.at(-1).body;
  assert.equal(current.phase, "start");
  assert.equal(current.seq, 1);
});

test("automatic build reload requires a fresh matching transition marker", async () => {
  const first = batchHarness(); first.ready(); first.api.track("run_success");
  const marker = { id: "a".repeat(32), from: "b".repeat(64), to: "c".repeat(64), createdAt: first.now() };
  first.sessionStorage.setItem("webmars:build-update", JSON.stringify(marker));
  assert.equal(await first.api.trackBuildUpdate("attempted", marker), true);
  assert.equal(await first.api.trackBuildUpdate("attempted", marker), true);
  assert.equal(first.sent.length, 1);
  first.emit("pagehide");
  const options = { sessionStorage: first.sessionStorage, localStorage: first.localStorage,
    url: "https://webmars.test/?__webmars_update=" + marker.to, artifactId: marker.to, buildId: marker.to };
  const arrived = batchHarness(options);
  assert.equal(arrived.api.getSessionId(), first.api.getSessionId());
  arrived.ready();
  assert.equal(await arrived.api.trackBuildUpdate("completed", marker), true);
  arrived.emit("pagehide");
  assert.deepEqual(arrived.sent[0].body.totals.updates, { attempted: 1, completed: 1 });
  assert.equal(arrived.sent[0].body.totals.reloads, 1);
  assert.notEqual(batchHarness({ ...options, artifactId: "d".repeat(64) }).api.getSessionId(), first.api.getSessionId());
});

test("the actual synchronous updater preserves the deferred metrics handoff after cleaning the URL", async () => {
  const first = batchHarness(); first.ready(); await flushMetrics();
  first.api.track("run_error"); first.api.track("operation_error", "run_overflow");
  const marker = { id: "a".repeat(32), from: "b".repeat(64), to: "c".repeat(64), createdAt: first.now() };
  first.sessionStorage.setItem("webmars:build-update", JSON.stringify(marker));
  first.emit("pagehide"); await flushMetrics();
  const arrived = batchHarness({ updaterBeforeMetrics: true, sessionStorage: first.sessionStorage,
    localStorage: first.localStorage, url: "https://webmars.test/?__webmars_update=" + marker.to,
    artifactId: marker.to, buildId: marker.to });
  assert.equal(new URL(arrived.window.location.href).searchParams.has("__webmars_update"), false);
  assert.equal(arrived.window.WebMarsBuildUpdate.isReload, true);
  assert.equal(arrived.api.getSessionId(), first.api.getSessionId());
  assert.equal(arrived.api.getSnapshot().totals.actions.run_error, 1);
  assert.equal(arrived.api.getSnapshot().totals.errors.run_overflow, 1);
  arrived.ready(); await flushMetrics();
  assert.equal(arrived.sent.length, 0);
  assert.equal(arrived.api.getSnapshot().totals.updates.completed, 1);
  assert.equal(arrived.api.getSnapshot().totals.reloads, 1);
});

test("global exceptions, promise rejection and early bundle network failure count as startup failures", () => {
  for (const name of ["error", "unhandledrejection"]) {
    const failed = batchHarness(); failed.elapse(2456);
    failed.emit(name, { message: "private source text", reason: new Error("private source text") });
    failed.ready(); failed.emit("pagehide");
    assert.equal(failed.sent.length, 1);
    assert.equal(failed.sent[0].body.ready, false);
    assert.deepEqual(failed.sent[0].body.totals.startup, { count: 1, failed: 1 });
    assert.deepEqual(failed.sent[0].body.totals.startup_diag.failed, { count: 1, total_ms: 2456, max_ms: 2456 });
    assert.doesNotMatch(JSON.stringify(failed.sent), /private source text/);
  }
  const early = batchHarness({ bootstrapBeforeMetrics: true, bootstrapFailure: true, monotonic: 3123 });
  early.ready(); early.emit("pagehide");
  assert.equal(early.sent.length, 1);
  assert.equal(early.sent[0].body.ready, false);
  assert.equal(early.sent[0].body.totals.startup.failed, 1);
  assert.equal(early.sent[0].body.totals.startup.max_ms, undefined);
  assert.equal(early.sent[0].body.totals.startup_diag.failed.max_ms, 3123);
  const started = batchHarness(); started.ready(); started.emit("error"); started.emit("pagehide");
  assert.equal(started.sent[1].body.totals.startup.failed, undefined);
});

test("wall-clock changes do not alter hourly cadence, trusted input or reload identity", async () => {
  const env = batchHarness(); env.ready(); await flushMetrics(); env.input();
  env.jumpWall(12 * 3600000); env.advanceMonotonic(5000);
  assert.equal(env.sent.length, 1);
  assert.equal(env.api.getSnapshot().totals.active_ms, 5000);
  env.jumpWall(-24 * 3600000); env.advanceMonotonic(5000);
  assert.equal(env.sent.length, 1);
  assert.equal(env.api.getSnapshot().totals.active_ms, 10000);
  env.emit("pagehide"); await flushMetrics();
  const reload = batchHarness({ navigationType: "reload", sessionStorage: env.sessionStorage,
    localStorage: env.localStorage, now: env.now() }); reload.ready();
  assert.equal(reload.api.getSessionId(), env.api.getSessionId());
  reload.advanceMonotonic(3589999); assert.equal(reload.sent.length, 0);
  reload.advanceMonotonic(1); assert.equal(reload.sent.length, 1);
  assert.equal(reload.sent[0].body.phase, "hour");
});

test("a failed close is recovered inside the next visit's single start request", async () => {
  const first = batchHarness({ status: 503 }); first.ready(); first.api.track("run_error");
  first.api.track("operation_error", "run_overflow"); first.emit("pagehide"); await flushMetrics();
  const next = batchHarness({ localStorage: first.localStorage }); next.ready();
  assert.equal(next.sent.length, 1);
  const envelope = next.sent[0].body;
  assert.equal(envelope.v, 5); assert.equal(envelope.reports.length, 2);
  assert.equal(envelope.reports[0].phase, "start");
  assert.equal(envelope.reports[1].phase, "close");
  assert.equal(envelope.reports[1].session, first.api.getSessionId());
  assert.equal(envelope.reports[1].totals.actions.run_error, 1);
  assert.equal(envelope.reports[1].totals.errors.run_overflow, 1);
  assert.notEqual(next.api.getSessionId(), first.api.getSessionId());
  const journal = next.api.getTransmissions().entries;
  assert.equal(journal.length, 1); assert.equal(journal[0].payload.v, 5);
  assert.equal(journal[0].phase, "start"); assert.equal(journal[0].recovered_reports, 1);
  await flushMetrics();
  assert.equal([...first.localStorage.data.keys()].filter(key => key.includes("-pending-v4:")).length, 0);
  next.emit("pagehide");
  assert.equal(next.sent.length, 2); assert.equal(next.sent[1].body.v, 4);
});

test("an unacknowledged beacon remains recoverable without a retry timer", async () => {
  const first = batchHarness({ beacon: true, noFetch: true }); first.ready(); first.api.track("run_error"); first.emit("pagehide");
  assert.equal(first.beacons.length, 1);
  first.advance(12 * 3600000); assert.equal(first.beacons.length, 1);
  const next = batchHarness({ localStorage: first.localStorage }); next.ready();
  assert.equal(next.sent.length, 1); assert.equal(next.sent[0].body.v, 5);
  assert.equal(next.sent[0].body.reports[1].totals.actions.run_error, 1);
  await flushMetrics();
});

test("an old acknowledgement cannot discard a newer pending report for that visit", async () => {
  const replies = [];
  const env = batchHarness({ fetch: () => new Promise(resolve => replies.push(resolve)) });
  env.ready(); env.api.track("run_error"); env.emit("pagehide");
  const key = "webmars-metrics-pending-v4:" + env.api.getSessionId();
  replies[0]({ status: 204 }); await flushMetrics();
  assert.equal(JSON.parse(env.localStorage.getItem(key)).report.seq, 2);
  replies[1]({ status: 204 }); await flushMetrics();
  assert.equal(env.localStorage.getItem(key), null);
});

test("a stale disk report cannot replace newer in-memory errors when storage quota is exhausted", async () => {
  const replies = [];
  const env = batchHarness({ fetch: () => new Promise(resolve => replies.push(resolve)) });
  env.ready();
  const originalWrite = env.localStorage.setItem;
  env.localStorage.setItem = (key, value) => {
    if (key.includes("-pending-v4:")) throw new Error("quota");
    originalWrite(key, value);
  };
  env.api.track("run_error"); env.api.track("operation_error", "run_overflow"); env.emit("pagehide");
  // The old start succeeds after the newer close exists only in memory. Its
  // acknowledgement must not erase that newer snapshot, even though disk still
  // contains the acknowledged sequence.
  replies[0]({ status: 204 }); await flushMetrics();
  replies[1]({ status: 503 }); await flushMetrics();
  env.emit("pageshow", { persisted: true });
  const wire = env.sent.at(-1).body;
  assert.equal(wire.v, 5);
  assert.equal(wire.reports[1].seq, 2);
  assert.equal(wire.reports[1].totals.actions.run_error, 1);
  assert.equal(wire.reports[1].totals.errors.run_overflow, 1);
  assert.equal(env.sent.length, 3);
});

test("partial batch acknowledgements clear only accepted reports and quarantine invalid reports", async () => {
  const old = batchHarness({ status: 503 }); old.ready(); old.emit("pagehide"); await flushMetrics();
  const next = batchHarness({ localStorage: old.localStorage, fetch: (_url, request) => {
    const [current, previous] = JSON.parse(request.body).reports;
    const body = JSON.stringify({ accepted: [{ session: current.session, seq: current.seq }],
      rejected: [{ session: previous.session, seq: previous.seq, status: 400 }] });
    return Promise.resolve(responseWithText(200, body));
  } }); next.ready(); await flushMetrics();
  const entry = next.api.getTransmissions().entries[0];
  assert.equal(entry.status, 200); assert.equal(entry.rejected_reports, 1); assert.equal(entry.error, "Reports rejected");
  const oldKey = "webmars-metrics-pending-v4:" + old.api.getSessionId();
  assert.equal(JSON.parse(old.localStorage.getItem(oldKey)).rejected, true);
  assert.equal(old.localStorage.getItem("webmars-metrics-pending-v4:" + next.api.getSessionId()), null);
  const third = batchHarness({ localStorage: old.localStorage }); third.ready();
  assert.equal(third.sent[0].body.v, 4);
});

test("the recovery queue and each batch stay bounded across many failed visits", async () => {
  const shared = memoryStorage();
  for (let index = 0; index < 28; index++) {
    const visit = batchHarness({ localStorage: shared, status: 503, now: 1795046400000 + index * 1000 });
    visit.ready(); visit.api.track("run_error"); visit.emit("pagehide"); await flushMetrics();
    assert.equal(visit.sent.length, 2);
    assert.ok(visit.sent.every(row => (row.body.reports?.length || 1) <= 8 && Buffer.byteLength(row.request.body) <= 48 * 1024));
  }
  const pending = [...shared.data.entries()].filter(([key]) => key.includes("-pending-v4:"));
  assert.equal(pending.length, 20);
  assert.ok(pending.reduce((total, [, value]) => total + Buffer.byteLength(value), 0) <= 512 * 1024);
});

test("authentication tokens can rotate independently while reload preserves the app visit", () => {
  const env = batchHarness(); env.ready(); const visit = env.api.getSessionId(), before = env.api.getAssociationId();
  const after = env.api.rotateAssociation();
  assert.notEqual(after, before); assert.match(after, /^[a-f0-9]{32}$/);
  assert.equal(env.api.getSessionId(), visit); assert.equal(env.sent.length, 1);
  const reload = batchHarness({ navigationType: "reload", sessionStorage: env.sessionStorage, localStorage: env.localStorage });
  assert.equal(reload.api.getAssociationId(), after); assert.equal(reload.api.getSessionId(), visit);
});

test("context and account-hook changes preserve the visit and do not send", () => {
  const env = batchHarness(); env.ready(); const id = env.api.getSessionId();
  assert.equal(env.api.setContext("internal"), true);
  assert.equal(env.api.rotateSession(), id);
  assert.equal(env.api.getSessionId(), id);
  assert.equal(env.sent.length, 1);
  env.emit("storage", { key: "webmars-metrics-context-v1", newValue: "public" });
  env.emit("pagehide");
  assert.equal(env.sent[1].body.meta.context, "public");
  assert.equal(env.sent[1].body.session, id);
});

test("failed startup is close-only while abandonment does not fabricate a failure", () => {
  const failed = batchHarness(); failed.elapse(5678);
  failed.emit("webmars:scripts-loaded", { detail: { ok: false, failedModule: "/private.js" } });
  assert.equal(failed.sent.length, 0);
  failed.emit("pagehide");
  assert.equal(failed.sent.length, 1);
  assert.equal(failed.sent[0].body.ready, false);
  assert.deepEqual(failed.sent[0].body.totals.startup, { count: 1, failed: 1 });
  assert.deepEqual(failed.sent[0].body.totals.startup_diag.failed, { count: 1, total_ms: 5678, max_ms: 5678 });
  assert.equal(JSON.stringify(failed.sent[0].body).includes("private"), false);
  const abandoned = batchHarness(); abandoned.emit("pagehide");
  assert.equal(abandoned.sent[0].body.ready, false);
  assert.equal(abandoned.sent[0].body.totals.startup, undefined);
});

test("standalone Manual batches itself; embedded Manual forwards chapters without network", () => {
  const manual = batchHarness({ surface: "manual", domReady: false });
  manual.api.track("manual_chapter_view", "part_2");
  assert.equal(manual.sent.length, 0);
  manual.domReady(); manual.emit("pagehide");
  assert.deepEqual(manual.sent.map(row => row.body.phase), ["start", "close"]);
  assert.equal(manual.sent[0].body.meta.surface, "manual");
  assert.deepEqual(manual.sent[1].body.totals.manual, { part_2: 1 });
  const app = batchHarness(); app.ready();
  const iframe = batchHarness({ surface: "manual", parent: app.window });
  iframe.api.track("manual_chapter_view", "part_4"); iframe.emit("pagehide");
  assert.equal(iframe.sent.length, 0);
  assert.equal(iframe.api.getSessionId(), app.api.getSessionId());
  assert.equal(app.api.getSnapshot().totals.manual.part_4, 1);
});

test("the local journal reports fetch status and beacon delivery as unconfirmed", async () => {
  const env = batchHarness({ beacon: true, fetch: (_url, request) => JSON.parse(request.body).phase === "close"
    ? Promise.reject(new Error("offline")) : Promise.resolve({ status: 204 }) });
  env.ready(); await flushMetrics(); env.emit("pagehide"); await flushMetrics();
  const journal = env.api.getTransmissions().entries;
  assert.equal(journal[0].status, 204);
  assert.equal(journal[1].error, "Network error");
  assert.equal(journal[2].transport, "beacon");
  assert.equal(journal[2].status, null); assert.equal(journal[2].queued, true); assert.equal(journal[2].pending, false);
  assert.equal(journal[2].payload.seq, journal[1].payload.seq);
  assert.equal(env.beacons.length, 1);
});

test("journal and payload budgets stay bounded through long visits", async () => {
  const env = batchHarness({ status: 503, response: "x".repeat(30000) }); env.ready();
  for (let hour = 0; hour < 110; hour++) env.advance(3600000);
  await flushMetrics();
  const journal = env.api.getTransmissions().entries;
  assert.ok(journal.length <= 100);
  assert.ok(Buffer.byteLength(JSON.stringify(journal)) <= 256 * 1024);
  assert.ok(journal.every(row => !row.pending && row.status === 503 && row.response.length <= 2048));
  assert.ok(env.sent.every(row => Buffer.byteLength(row.request.body) <= 48 * 1024));
});

test("an oversized metrics acknowledgement is cancelled and not retained", async () => {
  let cancelled = false;
  let delivered = false;
  const response = {
    status: 200,
    headers: { get: () => null },
    body: { getReader: () => ({
      async read() {
        if (delivered) return { done: true };
        delivered = true;
        return { done: false, value: new Uint8Array(48 * 1024 + 1) };
      },
      async cancel() { cancelled = true; },
      releaseLock() {}
    }) }
  };
  const env = batchHarness({ fetch: () => Promise.resolve(response) });
  env.ready();
  await flushMetrics();
  const entry = env.api.getTransmissions().entries[0];
  assert.equal(cancelled, true);
  assert.equal(entry.status, 200);
  assert.equal(entry.response, null);
  assert.equal(entry.error, "Response too large");
});

test("an oversized close acknowledgement does not resend the accepted report as a beacon", async () => {
  let cancelled = false;
  let delivered = false;
  const oversized = {
    status: 200,
    headers: { get: () => null },
    body: { getReader: () => ({
      async read() {
        if (delivered) return { done: true };
        delivered = true;
        return { done: false, value: new Uint8Array(48 * 1024 + 1) };
      },
      async cancel() { cancelled = true; },
      releaseLock() {}
    }) }
  };
  const env = batchHarness({ beacon: true, fetch: (_url, request) => JSON.parse(request.body).phase === "close"
    ? Promise.resolve(oversized) : Promise.resolve(responseWithText(204)) });
  env.ready();
  await flushMetrics();
  env.emit("pagehide");
  await flushMetrics();
  const close = env.api.getTransmissions().entries.find(entry => entry.phase === "close");
  assert.equal(cancelled, true);
  assert.equal(close.error, "Response too large");
  assert.equal(env.beacons.length, 0);
});

test("unavailable storage never breaks batched collection and marketing pages emit nothing", () => {
  const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } };
  const env = batchHarness({ localStorage: blocked, sessionStorage: blocked });
  env.ready(); env.api.track("run_success"); env.emit("pagehide");
  assert.equal(env.sent.length, 2);
  for (const surface of ["overview", "learn", "teach", "privacy", "pipeline", "stack", "minic"]) {
    const page = batchHarness({ surface }); page.ready(); page.api.track("run_success"); page.emit("pagehide");
    assert.equal(page.sent.length, 0); assert.equal(page.api.getSessionId(), null);
  }
  const disabled = batchHarness({ enabled: false }); disabled.ready(); disabled.emit("pagehide");
  assert.equal(disabled.sent.length, 0);
  const crossOrigin = batchHarness({ endpoint: "https://other.test/events" }); crossOrigin.ready(); crossOrigin.emit("pagehide");
  assert.equal(crossOrigin.sent.length, 0);
});
