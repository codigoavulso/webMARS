import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("taken and untaken static branches reuse cached control targets", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  assert.match(source, /resolvePreparedBranchTarget\(token, nextPc, preparedInstruction = null\)/);
  assert.match(source, /resolvePreparedJumpTarget\(token, preparedInstruction = null\)/);
  assert.match(source, /resolvePreparedBranchTarget\(tokens\[3\], \(this\.pc \+ 4\) >>> 0, preparedInstruction\)/);
  assert.match(source, /resolvePreparedJumpTarget\(tokens\[1\], preparedInstruction\)/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  li $t0, 8
  li $t1, 0
loop:
  beq $t0, $zero, done
  addiu $t1, $t1, 1
  addiu $t0, $t0, -1
  j loop
done:
  li $v0, 10
  syscall
`).ok, true);

  let branchTargetCalls = 0;
  let labelLookupCalls = 0;
  const resolveBranch = engine.branchTarget.bind(engine);
  const resolveLabel = engine.resolveLabelAddress.bind(engine);
  engine.branchTarget = (...args) => {
    branchTargetCalls += 1;
    return resolveBranch(...args);
  };
  engine.resolveLabelAddress = (...args) => {
    labelLookupCalls += 1;
    return resolveLabel(...args);
  };

  const result = engine.go(100);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(branchTargetCalls, 1);
  assert.equal(labelLookupCalls, 2, "one lookup for the branch and one for the jump");
  const registers = engine.exportRuntimeState({ includeProgram: false }).registers;
  assert.equal(registers[8], 0);
  assert.equal(registers[9], 8);
});
