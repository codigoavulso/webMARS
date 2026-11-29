import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

const corePath = new URL("../assets/js/app-modules/00-core.js", import.meta.url);

test("runtime tracing keeps an immutable empty sentinel until the first memory access", async () => {
  const source = await readFile(corePath, "utf8");
  const notifyStart = source.indexOf("  notifyMemoryObservers(");
  const notifyEnd = source.indexOf("\n  setSourceFiles(", notifyStart);
  const stepStart = source.indexOf("  step(options = {})");
  const stepEnd = source.indexOf("\n  go(", stepStart);
  assert.notEqual(notifyStart, -1);
  assert.notEqual(notifyEnd, -1);
  assert.notEqual(stepStart, -1);
  assert.notEqual(stepEnd, -1);

  assert.match(source.slice(notifyStart, notifyEnd), /if \(accesses === EMPTY_RUNTIME_EVENT_LIST\)\s*\{\s*accesses = \[\];/);
  assert.match(source.slice(stepStart, stepEnd), /this\.activeRuntimeMemoryAccesses = includeRuntimeEvent \? EMPTY_RUNTIME_EVENT_LIST : null/);
});

test("register-only traced instructions do not allocate a memory-access array", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
`).ok, true);

  let captureStayedLazy = false;
  const executeInstruction = engine.executeInstruction.bind(engine);
  engine.executeInstruction = (...args) => {
    captureStayedLazy = Array.isArray(engine.activeRuntimeMemoryAccesses)
      && Object.isFrozen(engine.activeRuntimeMemoryAccesses)
      && engine.activeRuntimeMemoryAccesses.length === 0;
    return executeInstruction(...args);
  };

  const result = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(result.ok, true);
  assert.equal(captureStayedLazy, true);
  assert.equal(result.runtimeEvent.memoryAccesses.length, 0);
  assert.equal(engine.activeRuntimeMemoryAccesses, null);
});

test("the first traced memory access materializes and records the access list", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
word: .word 7
.text
.globl main
main:
  lw $t0, word
`).ok, true);

  let materialized = false;
  let notificationCalls = 0;
  const notifyMemoryObservers = engine.notifyMemoryObservers.bind(engine);
  engine.notifyMemoryObservers = (...args) => {
    notificationCalls += 1;
    const result = notifyMemoryObservers(...args);
    materialized = Array.isArray(engine.activeRuntimeMemoryAccesses)
      && !Object.isFrozen(engine.activeRuntimeMemoryAccesses);
    return result;
  };

  let result = null;
  for (let index = 0; index < 8; index += 1) {
    result = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
    assert.equal(result.ok, true);
    if (result.runtimeEvent.memoryAccesses.length > 0) break;
  }
  assert.ok(notificationCalls > 0);
  assert.equal(materialized, true, `calls=${notificationCalls}; memoryAccesses=${result.runtimeEvent.memoryAccesses.length}`);
  assert.equal(result.runtimeEvent.memoryAccesses.length, 1);
  assert.equal(result.runtimeEvent.memoryAccesses[0].kind, "read");
  assert.equal(result.runtimeEvent.memoryAccesses[0].size, 4);
  assert.equal(engine.activeRuntimeMemoryAccesses, null);
});
