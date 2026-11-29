import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("halfword reads use unsigned cached-word keys in kernel memory", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const address = engine.memoryMap.kernelDataBase >>> 0;
  engine.writeWord(address, 0x89abcdef);

  const getByte = engine.getByte;
  let byteReads = 0;
  engine.getByte = function (...args) {
    byteReads += 1;
    return getByte.apply(this, args);
  };

  assert.equal(engine.readHalf(address, false), 0xcdef);
  assert.equal(engine.readHalf(address + 2, false), 0x89ab);
  assert.equal(engine.readHalf(address + 2, true), -0x7655);
  assert.equal(byteReads, 0, "both halves should be extracted from the cached word");
});
