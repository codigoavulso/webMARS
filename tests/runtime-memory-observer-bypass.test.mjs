import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("word memory operations skip observer dispatch when no consumer is active", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
word: .word 7
.text
.globl main
main:
  lw $t0, word
  lw $t1, word
`).ok, true);

  const address = engine.program.labels.get("word");
  const dispatch = engine.notifyMemoryObservers.bind(engine);
  let dispatches = 0;
  let reads = 0;
  let writes = 0;
  engine.notifyMemoryObservers = (...args) => {
    dispatches += 1;
    return dispatch(...args);
  };

  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(dispatches, 0);

  const unregister = engine.registerMemoryObserver({
    start: address,
    end: address + 3,
    onRead: () => { reads += 1; },
    onWrite: () => { writes += 1; }
  });
  const traced = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(traced.ok, true);
  assert.equal(traced.runtimeEvent.memoryAccesses[0].kind, "read");
  assert.equal(dispatches, 1);
  assert.equal(reads, 1);

  engine.writeWord(address, 9);
  assert.equal(dispatches, 2);
  assert.equal(writes, 1);
  unregister();
});
