import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("tight-loop opcodes bypass lower-priority ISA group probes without changing results", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const firstGroupProbe = dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)");
  assert.ok(firstGroupProbe > 0);
  for (const fastPath of [
    /opcode === "addi" \|\| opcode === "addiu"/,
    /\(opcode === "beq" \|\| opcode === "bne"\)/,
    /\(opcode === "j" \|\| opcode === "jal"\)/
  ]) {
    const match = dispatch.match(fastPath);
    assert.ok(match && match.index < firstGroupProbe,
      `${fastPath} should dispatch before general opcode groups`);
  }

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, delayedBranching: false, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 5
  addiu $t1, $zero, 0
loop:
  addi $t1, $t1, 1
  addi $t0, $t0, -1
  beq $t0, $zero, done
  j loop
done:
  li $v0, 10
  syscall
`).ok, true);

  const result = engine.go(100);
  assert.equal(result.done, true);
  assert.equal(engine.registers[8], 0);
  assert.equal(engine.registers[9], 5);
});
