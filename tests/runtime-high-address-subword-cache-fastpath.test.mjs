import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("subword stores keep cached word keys unsigned in kernel memory", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const address = engine.memoryMap.kernelDataBase >>> 0;
  engine.writeWord(address, 0x01020304);
  assert.equal(engine.memoryWords.has(address), true);

  const memoryBytes = engine.memoryBytes;
  const originalHas = memoryBytes.has;
  let byteMapHasCalls = 0;
  memoryBytes.has = function (byteAddress) {
    byteMapHasCalls += 1;
    return originalHas.call(this, byteAddress);
  };

  engine.writeByte(address + 1, 0x7f);
  assert.equal(engine.readWord(address) >>> 0, 0x01027f04);
  assert.equal(byteMapHasCalls, 0, "byte stores must find the cached word using its uint32 key");

  engine.writeHalf(address + 2, 0x89ab);
  assert.equal(engine.readWord(address) >>> 0, 0x89ab7f04);
  assert.equal(byteMapHasCalls, 0, "halfword stores must find the cached word using its uint32 key");
  assert.equal(engine.memoryWords.has(address), true);
});
