import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("memory observers added during dispatch wait for the next access", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  const address = engine.memoryMap.dataBase >>> 0;
  let primaryCalls = 0;
  let lateCalls = 0;
  let removeLateObserver = () => {};

  const removePrimaryObserver = engine.registerMemoryObserver({
    start: address,
    end: address,
    onWrite() {
      primaryCalls += 1;
      if (primaryCalls === 1) {
        removeLateObserver = engine.registerMemoryObserver({
          start: address,
          end: address,
          onWrite() { lateCalls += 1; }
        });
      }
    }
  });

  engine.writeByte(address, 1);
  assert.equal(primaryCalls, 1);
  assert.equal(lateCalls, 0);

  engine.writeByte(address, 2);
  assert.equal(primaryCalls, 2);
  assert.equal(lateCalls, 1);

  removePrimaryObserver();
  removeLateObserver();
  assert.equal(engine.memoryAccessObserverCount, 0);
});

test("memory observers added after removing a pending observer wait for the next access", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  const address = engine.memoryMap.dataBase >>> 0;
  let primaryCalls = 0;
  let pendingCalls = 0;
  let addedCalls = 0;
  let removePendingObserver = () => {};
  let removeAddedObserver = () => {};

  const removePrimaryObserver = engine.registerMemoryObserver({
    start: address,
    end: address,
    onWrite() {
      primaryCalls += 1;
      if (primaryCalls === 1) {
        removePendingObserver();
        removeAddedObserver = engine.registerMemoryObserver({
          start: address,
          end: address,
          onWrite() { addedCalls += 1; }
        });
      }
    }
  });
  removePendingObserver = engine.registerMemoryObserver({
    start: address,
    end: address,
    onWrite() { pendingCalls += 1; }
  });

  engine.writeByte(address, 1);
  assert.equal(primaryCalls, 1);
  assert.equal(pendingCalls, 0);
  assert.equal(addedCalls, 0);

  engine.writeByte(address, 2);
  assert.equal(primaryCalls, 2);
  assert.equal(pendingCalls, 0);
  assert.equal(addedCalls, 1);

  removePrimaryObserver();
  removeAddedObserver();
  assert.equal(engine.memoryAccessObserverCount, 0);
});
