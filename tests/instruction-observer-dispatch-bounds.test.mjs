import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("instruction observers added during dispatch wait for the next instruction", async () => {
  const engine = await createJavaScriptEngine();
  let primaryCalls = 0;
  let lateCalls = 0;
  let removeLateObserver = () => {};

  const removePrimaryObserver = engine.registerInstructionObserver(() => {
    primaryCalls += 1;
    if (primaryCalls === 1) {
      removeLateObserver = engine.registerInstructionObserver(() => {
        lateCalls += 1;
      });
    }
  });

  engine.notifyInstructionObservers({ type: "instruction" });
  assert.equal(primaryCalls, 1);
  assert.equal(lateCalls, 0);

  engine.notifyInstructionObservers({ type: "instruction" });
  assert.equal(primaryCalls, 2);
  assert.equal(lateCalls, 1);

  removePrimaryObserver();
  removeLateObserver();
  assert.equal(engine.instructionObserverCount, 0);
});

test("instruction observers added after removing a pending observer wait for the next instruction", async () => {
  const engine = await createJavaScriptEngine();
  let primaryCalls = 0;
  let pendingCalls = 0;
  let addedCalls = 0;
  let removePendingObserver = () => {};
  let removeAddedObserver = () => {};

  const removePrimaryObserver = engine.registerInstructionObserver(() => {
    primaryCalls += 1;
    if (primaryCalls === 1) {
      removePendingObserver();
      removeAddedObserver = engine.registerInstructionObserver(() => {
        addedCalls += 1;
      });
    }
  });
  removePendingObserver = engine.registerInstructionObserver(() => {
    pendingCalls += 1;
  });

  engine.notifyInstructionObservers({ type: "instruction" });
  assert.equal(primaryCalls, 1);
  assert.equal(pendingCalls, 0);
  assert.equal(addedCalls, 0);

  engine.notifyInstructionObservers({ type: "instruction" });
  assert.equal(primaryCalls, 2);
  assert.equal(pendingCalls, 0);
  assert.equal(addedCalls, 1);

  removePrimaryObserver();
  removeAddedObserver();
  assert.equal(engine.instructionObserverCount, 0);
});
