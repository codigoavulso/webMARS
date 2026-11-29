import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("go builds one runtime snapshot after its instruction loop", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 10
loop:
  addiu $t0, $t0, -1
  bne $t0, $zero, loop
  nop
  li $v0, 10
  syscall
`);
  assert.equal(assembled.ok, true);

  const getSnapshot = engine.getSnapshot.bind(engine);
  let snapshotCalls = 0;
  engine.getSnapshot = (...args) => {
    snapshotCalls += 1;
    return getSnapshot(...args);
  };

  const result = engine.go(100);
  assert.equal(result.done, true);
  assert.ok(result.snapshot);
  assert.ok(result.stepsExecuted > 1);
  assert.equal(snapshotCalls, 1);
});

test("go preserves the final ordinary instruction message when formatting is deferred", async () => {
  const source = `
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`;
  const expectedEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(expectedEngine.assemble(source).ok, true);
  const expected = expectedEngine.step({ includeSnapshot: false }).message;

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(source).ok, true);
  const result = engine.go(1);

  assert.equal(result.message, expected);
  assert.equal(result.stepLimitReached, true);
});
