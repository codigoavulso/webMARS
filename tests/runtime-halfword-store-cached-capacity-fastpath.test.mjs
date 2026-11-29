import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("cached halfword stores avoid byte-map probes and enforce quota atomically", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0, maxMemoryBytes: 1 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.writeHalf(address, 1);
  assert.equal(engine.getMemoryUsageBytes(), 1);

  const memoryBytes = engine.memoryBytes;
  const originalHas = memoryBytes.has;
  let byteMapHasCalls = 0;
  memoryBytes.has = function (byteAddress) {
    byteMapHasCalls += 1;
    return originalHas.call(this, byteAddress);
  };

  assert.throws(() => engine.writeHalf(address, 0x101), /limit exceeded/i);
  assert.equal(byteMapHasCalls, 0, "cached word bytes are enough to project quota growth");
  assert.equal(engine.readHalf(address, false), 1, "a rejected halfword store leaves memory unchanged");
  assert.equal(engine.getMemoryUsageBytes(), 1);

  engine.settings.maxMemoryBytes = 2;
  engine.writeHalf(address, 0x101);
  assert.equal(byteMapHasCalls, 0);
  assert.equal(engine.readHalf(address, false), 0x101);
  assert.equal(engine.getMemoryUsageBytes(), 2);
});
