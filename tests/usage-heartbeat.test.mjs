import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { batchHarness } from "./helpers/session-metrics.mjs";

test("v4 owns local sampling and the legacy heartbeat creates no timers or requests", () => {
  const env = batchHarness();
  const timers = env.timers.length;
  env.loadHeartbeat();
  assert.equal(env.timers.length, timers);
  env.ready();
  env.run(5 * 60000);
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].body.phase, "start");
  assert.equal(env.api.getSnapshot().totals.visible_ms, 300000);
  env.emit("pagehide");
  assert.equal(env.sent.length, 2);
  assert.ok(env.sent.every(row => row.url.endsWith("/_metrics/events") && row.body.v === 4 && !Object.hasOwn(row.body, "event")));
});

test("hidden or unfocused pages never send heartbeat or active-time events", () => {
  const env = batchHarness();
  env.loadHeartbeat(); env.ready(); env.input();
  env.run(5000);
  env.visibility("hidden"); env.run(120000);
  env.visibility("visible"); env.focus(false); env.run(5000);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  assert.equal(env.sent[1].body.totals.visible_ms, 10000);
  assert.equal(env.sent[1].body.totals.active_ms, 5000);
});

test("disabled metrics never start a legacy heartbeat", () => {
  const env = batchHarness({ enabled: false });
  env.loadHeartbeat(); env.ready(); env.run(3600000); env.emit("pagehide");
  assert.equal(env.timers.length, 0);
  assert.equal(env.sent.length, 0);
});

test("the app retains the guarded compatibility file and disables legacy configuration", async () => {
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const config = await readFile(new URL("../webmars-config.js", import.meta.url), "utf8");
  assert.match(index, /src="\.\/assets\/js\/active-heartbeat\.js\?b=\d{6}\.\d{2}\.\d{4}"/);
  assert.match(config, /heartbeat:\s*Object\.freeze\(\{\s*enabled:\s*false/);
});
