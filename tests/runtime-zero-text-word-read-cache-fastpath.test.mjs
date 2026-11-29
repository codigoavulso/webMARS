import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("readWord returns marked zero text words without four sparse-byte reads", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, selfModifyingCode: true, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(".text\n.globl main\nmain:\n  nop\n").ok, true);
  const address = ((engine.memoryMap.textBase >>> 0) + 0x100) >>> 0;
  engine.writeWord(address, 0);
  assert.equal(engine.zeroTextWords.has(address), true);
  assert.equal(engine.memoryWords.has(address), false);

  const getByte = engine.getByte;
  let byteReads = 0;
  engine.getByte = function (...args) {
    byteReads += 1;
    return getByte.apply(this, args);
  };

  assert.equal(engine.readWord(address), 0);
  assert.equal(byteReads, 0, "the explicit zero-text marker makes byte composition redundant");
});
