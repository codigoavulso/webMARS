import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("step history capture uses a primitive mode and respects the configured limit", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 2 }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  assert.equal(engine.prepareExecutionHistoryCapture(), true);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.executionHistory.length, 1);

  engine.setSettings({ maxBacksteps: 0 });
  assert.equal(engine.prepareExecutionHistoryCapture(), false);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.executionHistory.length, 0);
});
