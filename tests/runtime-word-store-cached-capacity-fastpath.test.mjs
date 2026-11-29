import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("cached word stores avoid byte-map probes and still enforce capacity atomically", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0, maxMemoryBytes: 1 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.writeWord(address, 1);
  assert.equal(engine.getMemoryUsageBytes(), 1);

  const memoryBytes = engine.memoryBytes;
  const originalHas = memoryBytes.has;
  let byteMapHasCalls = 0;
  memoryBytes.has = function (byteAddress) {
    byteMapHasCalls += 1;
    return originalHas.call(this, byteAddress);
  };

  assert.throws(() => engine.writeWord(address, 0x101), /limit exceeded/i);
  assert.equal(byteMapHasCalls, 0, "cached bytes are enough to project quota growth");
  assert.equal(engine.readWord(address), 1, "a rejected store leaves the old word intact");
  assert.equal(engine.getMemoryUsageBytes(), 1);

  engine.settings.maxMemoryBytes = 2;
  engine.writeWord(address, 0x101);
  assert.equal(byteMapHasCalls, 0);
  assert.equal(engine.readWord(address), 0x101);
  assert.equal(engine.getMemoryUsageBytes(), 2);
});
