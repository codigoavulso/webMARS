import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("step without snapshots skips snapshot generation and still supports normal snapshots", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  const getSnapshot = engine.getSnapshot.bind(engine);
  let snapshotCalls = 0;
  engine.getSnapshot = (...args) => {
    snapshotCalls += 1;
    return getSnapshot(...args);
  };

  const leanStep = engine.step({ includeSnapshot: false });
  assert.equal(leanStep.ok, true);
  assert.equal(Object.hasOwn(leanStep, "snapshot"), false);
  assert.equal(snapshotCalls, 0);

  const regularStep = engine.step();
  assert.equal(regularStep.ok, true);
  assert.ok(regularStep.snapshot);
  assert.equal(snapshotCalls, 1);
});
