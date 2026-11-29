import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("execution reuses the cached history policy until settings invalidate it", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  const getPolicy = engine.getBackstepHistoryPolicy.bind(engine);
  let policyLookups = 0;
  engine.getBackstepHistoryPolicy = () => {
    policyLookups += 1;
    return getPolicy();
  };

  assert.equal(engine.prepareExecutionHistoryCapture(), false);
  assert.equal(engine.prepareExecutionHistoryCapture(), false);
  assert.equal(policyLookups, 1, "a warm policy cache avoids repeated lookup calls");

  engine.setSettings({ maxBacksteps: 2 });
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.executionHistory.length, 1);
  assert.equal(policyLookups, 2, "a settings change invalidates and rebuilds the policy");
  assert.equal(engine.prepareExecutionHistoryCapture(), true);
  assert.equal(policyLookups, 2);

  engine.setSettings({ maxBacksteps: 0 });
  assert.equal(engine.prepareExecutionHistoryCapture(), false);
  assert.equal(engine.executionHistory.length, 0);
  assert.equal(policyLookups, 3);
});
