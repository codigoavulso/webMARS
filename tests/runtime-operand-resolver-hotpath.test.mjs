import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("instruction operand resolvers are shared methods and preserve register/FPU execution", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  const end = source.indexOf("\n  resolveValue(token) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const executeInstruction = source.slice(start, end);
  assert.doesNotMatch(executeInstruction, /const (?:reg|freg|imm) = \(index\) =>/);
  assert.match(executeInstruction, /this\.resolvePreparedRegisterOperand\(tokens, registerOperands, \d+\)/);
  assert.match(executeInstruction, /this\.resolvePreparedFloatRegisterOperand\(tokens, floatRegisterOperands, \d+\)/);
  assert.match(executeInstruction, /this\.resolvePreparedImmediateOperand\(tokens, immediateOperands, \d+\)/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 6
  mtc1 $t0, $f0
  cvt.s.w $f2, $f0
  add.s $f4, $f2, $f2
  mfc1 $t1, $f4
  li $v0, 10
  syscall
`).ok, true);

  const result = engine.go(30);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[9] >>> 0, 0x41400000);
});
