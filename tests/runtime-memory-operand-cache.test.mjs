import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("memory instructions cache parsed address operands while using current base-register values", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  assert.match(source, /resolvePreparedMemoryAddress\(token, preparedInstruction = null\)/);
  assert.match(source, /preparedInstruction\.memoryAddressOperandResolved !== true/);
  assert.match(source, /resolvePreparedMemoryAddress\(tokens\[2\], preparedInstruction\)/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.data
buffer: .space 32
.text
.globl main
main:
  la $s0, buffer
  li $t0, 5
loop:
  sll $t2, $t0, 2
  addu $t1, $s0, $t2
  sw $t0, 0($t1)
  lw $t3, 0($t1)
  addi $t0, $t0, -1
  bgtz $t0, loop
  li $v0, 10
  syscall
`).ok, true);

  let operandParses = 0;
  const resolveOperand = engine.resolveExecutionMemoryOperand.bind(engine);
  engine.resolveExecutionMemoryOperand = (token) => {
    operandParses += 1;
    return resolveOperand(token);
  };
  const result = engine.go(100);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(operandParses, 2, "one parse for each static load/store instruction");
  const registers = engine.exportRuntimeState({ includeProgram: false }).registers;
  assert.equal(registers[11], 1);
});
