import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("ordinary instructions avoid eager branch-link configuration reads", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, delayedBranching: false, maxBacksteps: 0 }
  });
  let delayedBranchingReads = 0;
  Object.defineProperty(engine.settings, "delayedBranching", {
    configurable: true,
    get() {
      delayedBranchingReads += 1;
      return true;
    }
  });
  engine.pc = 0x1000;

  engine.executeInstruction("addiu $t0, $zero, 5");
  assert.equal(engine.registers[8], 5);
  assert.equal(delayedBranchingReads, 0, "non-control instructions must not read delay-slot configuration");

  const branch = engine.executeInstruction("beq $zero, $zero, 1");
  assert.equal(branch.nextPc, 0x1008, "branch offsets remain relative to the following instruction");
  assert.equal(delayedBranchingReads, 0, "non-link branches do not need link-address configuration");

  const jump = engine.executeInstruction("jal 0x2000");
  assert.equal(jump.nextPc, 0x2000);
  assert.equal(engine.registers[31], 0x1008, "delayed calls retain the architectural link address");
  assert.equal(delayedBranchingReads, 1, "link configuration is read only for a link instruction");
});
