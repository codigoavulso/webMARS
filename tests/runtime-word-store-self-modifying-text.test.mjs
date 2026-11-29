import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("specialized word stores keep dynamic zero-text tracking consistent", async () => {
  const engine = await createJavaScriptEngine({
    settings: { maxBacksteps: 0, selfModifyingCode: true }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main: nop
`).ok, true);

  const textAddress = (engine.program.textRows[0].address + 0x100) >>> 0;
  assert.equal(engine.isTextAddress(textAddress), true);
  assert.equal(engine.program.textRowByAddress.has(textAddress), false);
  engine.writeWord(textAddress, 0);
  assert.equal(engine.zeroTextWords.has(textAddress), true);
  assert.equal(engine.hasDynamicInstruction(textAddress), true);
  assert.equal(engine.readWord(textAddress), 0);

  engine.writeWord(textAddress, 1);
  assert.equal(engine.zeroTextWords.has(textAddress), false);
  assert.equal(engine.hasDynamicInstruction(textAddress), true);
  assert.equal(engine.readWord(textAddress), 1);
});
