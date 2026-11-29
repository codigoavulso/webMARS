import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("buffer-writing syscalls skip per-byte observer work when there are no consumers", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  engine.setRuntimeHooks({ readInput: () => "abc" });
  const source = `
.data
buffer: .space 8
.text
.globl main
main:
  la $a0, buffer
  li $a1, 6
  li $v0, 8
  syscall
`;
  const assembled = engine.assemble(source);
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  let observerCalls = 0;
  const notifyMemoryObservers = engine.notifyMemoryObservers.bind(engine);
  engine.notifyMemoryObservers = (...args) => {
    observerCalls += 1;
    return notifyMemoryObservers(...args);
  };

  let syscallResult = null;
  for (let index = 0; index < 16; index += 1) {
    const result = engine.step({ includeSnapshot: false, includeRuntimeEvent: false });
    assert.equal(result.ok, true);
    if (result.executedInstruction === "syscall") {
      syscallResult = result;
      break;
    }
  }

  assert.ok(syscallResult, "the read-string syscall should execute");
  assert.equal(observerCalls, 0);
  const address = engine.program.labels.get("buffer");
  assert.deepEqual(
    Array.from({ length: 5 }, (_, index) => engine.readByte(address + index, false)),
    [97, 98, 99, 10, 0]
  );

  assert.equal(engine.assemble(source).ok, true);
  const observedValues = [];
  const stopObserving = engine.registerMemoryObserver({
    start: address,
    end: address + 4,
    onWrite: (event) => observedValues.push(event.value)
  });
  observerCalls = 0;
  syscallResult = null;
  for (let index = 0; index < 16; index += 1) {
    const result = engine.step({ includeSnapshot: false, includeRuntimeEvent: false });
    assert.equal(result.ok, true);
    if (result.executedInstruction === "syscall") {
      syscallResult = result;
      break;
    }
  }
  stopObserving();

  assert.ok(syscallResult, "the observed read-string syscall should execute");
  assert.equal(observerCalls, 5);
  assert.deepEqual(observedValues, [97, 98, 99, 10, 0]);
});
