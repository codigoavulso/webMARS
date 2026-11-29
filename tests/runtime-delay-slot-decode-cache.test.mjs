import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("delay-slot decode membership uses the shared opcode set and preserves branch semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  assert.match(source, /delaySlot: new Set\(\["beq", "bne"/);
  assert.match(source, /hasDelaySlot: EXECUTION_OPCODE_GROUPS\.delaySlot\.has\(opcode\)/);
  assert.doesNotMatch(source, /hasDelaySlot: \["beq", "bne"/);

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, delayedBranching: true }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 0
  beq $zero, $zero, done
  addiu $t0, $t0, 1
done:
  li $v0, 10
  syscall
`).ok, true);

  const result = engine.go(20);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[8], 1);
});
