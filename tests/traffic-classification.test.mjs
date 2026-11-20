import assert from "node:assert/strict";
import test from "node:test";
import { batchHarness, flushMetrics } from "./helpers/session-metrics.mjs";

test("trusted input changes pending session evidence without a separate request", async () => {
  const env = batchHarness({ navigator: { webdriver: true } });
  env.ready();
  assert.equal(env.sent[0].body.v, 4);
  assert.equal(env.sent[0].body.meta.automation, "webdriver");
  assert.equal(env.sent[0].body.meta.trusted_input, false);
  env.input(false);
  assert.equal(env.api.getSnapshot().meta.trusted_input, false);
  env.input(true);
  env.run(5000);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  await flushMetrics();
  assert.equal(env.sent[1].body.meta.trusted_input, true);
  assert.equal(env.sent[1].body.meta.automation, "webdriver");
  assert.equal(env.sent[1].body.totals.active_ms, 5000);
});

test("an internal marker changes pending classification and preserves the visit across authentication", () => {
  const env = batchHarness();
  env.ready();
  const session = env.api.getSessionId();
  assert.equal(env.api.setContext("internal"), true);
  assert.equal(env.api.getSessionId(), session);
  assert.equal(env.api.rotateSession(), session);
  assert.equal(env.sent.length, 1);
  assert.equal(env.api.getSnapshot().meta.context, "internal");
  assert.equal(env.localStorage.getItem("webmars-metrics-context-v1"), "internal");
  assert.equal(env.api.setContext("account@example.com"), false);
  env.emit("pagehide");
  assert.equal(env.sent[1].body.meta.context, "internal");
});

test("a test deployment cannot be relabelled as public", () => {
  const env = batchHarness({ context: "test" });
  assert.equal(env.api.setContext("public"), false);
  env.ready();
  assert.equal(env.sent[0].body.meta.context, "test");
});

test("account activity accumulates as fixed counters without provider identities", () => {
  const env = batchHarness();
  env.ready();
  assert.equal(env.api.track("login_success", "google"), true);
  assert.equal(env.api.track("account_created", "password"), true);
  assert.equal(env.api.track("account_created", "person@example.com"), false);
  assert.equal(env.api.track("account_created", "12345"), false);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  const body = env.sent[1].body;
  assert.equal(body.totals.actions.login_success, 1);
  assert.equal(body.totals.actions.account_created, 1);
  assert.doesNotMatch(JSON.stringify(body), /google|password|person@/);
});

test("the internal marker follows another tab without a classification request", () => {
  const env = batchHarness();
  env.ready();
  const session = env.api.getSessionId();
  env.emit("storage", { key: "webmars-metrics-context-v1", newValue: "internal" });
  assert.equal(env.api.getContext(), "internal");
  assert.equal(env.api.getSessionId(), session);
  assert.equal(env.sent.length, 1);
  env.emit("pagehide");
  assert.equal(env.sent[1].body.meta.context, "internal");
});
