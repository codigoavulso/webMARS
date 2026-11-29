import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("BGEZAL and BLTZAL link only when their branch condition is true", async () => {
  const cases = [
    { opcode: "bgezal", notTaken: -1, taken: 0 },
    { opcode: "bltzal", notTaken: 0, taken: -1 }
  ];

  for (const delayedBranching of [false, true]) {
    for (const { opcode, notTaken, taken } of cases) {
      for (const [sourceValue, shouldTake] of [[notTaken, false], [taken, true]]) {
        const engine = await createJavaScriptEngine({
          settings: { startAtMain: true, delayedBranching }
        });
        assert.equal(engine.assemble(`
.text
main:
  li     $ra, 99
  li     $t0, ${sourceValue}
branch:
  ${opcode} $t0, target
  addiu  $s0, $zero, 7
target:
  nop
`, { sourceName: `${opcode}-${shouldTake ? "taken" : "not-taken"}.s` }).ok, true);

        assert.equal(engine.step({ includeSnapshot: false }).ok, true);
        assert.equal(engine.step({ includeSnapshot: false }).ok, true);
        const branchAddress = engine.pc >>> 0;
        const branch = engine.step({ includeSnapshot: false });

        assert.equal(branch.ok, true, `${opcode}, value=${sourceValue}, delayed=${delayedBranching}`);
        const expectedLink = shouldTake
          ? (branchAddress + (delayedBranching ? 8 : 4)) >>> 0
          : 99;
        assert.equal(
          engine.registers[31] >>> 0,
          expectedLink,
          `${opcode} link result, value=${sourceValue}, delayed=${delayedBranching}`
        );
        const expectedPc = shouldTake && !delayedBranching
          ? (branchAddress + 8) >>> 0
          : (branchAddress + 4) >>> 0;
        assert.equal(
          engine.pc >>> 0,
          expectedPc,
          `${opcode} branch result, value=${sourceValue}, delayed=${delayedBranching}`
        );
      }
    }
  }
});
