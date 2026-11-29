import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("fetching a known zero dynamic-text word skips sparse byte lookups", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, selfModifyingCode: true, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main: nop
`).ok, true);

  const dynamicAddress = (engine.program.textRows[0].address + 0x100) >>> 0;
  engine.writeWord(dynamicAddress, 0);
  assert.equal(engine.zeroTextWords.has(dynamicAddress), true);
  engine.pc = dynamicAddress;

  let byteLookups = 0;
  const getByte = engine.getByte.bind(engine);
  engine.getByte = (...args) => {
    byteLookups += 1;
    return getByte(...args);
  };

  const result = engine.step({ includeSnapshot: false });
  assert.equal(result.ok, true);
  assert.equal(result.executedAddress, dynamicAddress);
  assert.equal(result.machineWord, 0);
  assert.equal(byteLookups, 0, "the zero-text marker already proves all four sparse bytes are zero");
});
