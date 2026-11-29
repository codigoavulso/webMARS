import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("interpreter opcode dispatch reuses groups and preserves common integer execution", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  const end = source.indexOf("\n  resolveValue(token) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const executeInstruction = source.slice(start, end);
  assert.match(source, /const EXECUTION_OPCODE_GROUPS = Object\.freeze\(\{/);
  assert.doesNotMatch(executeInstruction, /\[[^\]\r\n]*\]\.includes\(opcode\)/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.data
value: .word 0
.text
.globl main
main:
  li $t0, 5
loop:
  addi $t0, $t0, -1
  bgtz $t0, loop
  sw $t0, value
  lw $t1, value
  li $v0, 10
  syscall
`).ok, true);

  const result = engine.go(30);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  const registers = engine.exportRuntimeState({ includeProgram: false }).registers;
  assert.equal(registers[8], 0);
  assert.equal(registers[9], 0);
});
