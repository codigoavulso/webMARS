import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("cached byte stores avoid map-presence probes and preserve quota atomicity", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0, maxMemoryBytes: 1 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.writeByte(address, 1);
  assert.equal(engine.getMemoryUsageBytes(), 1);

  const memoryBytes = engine.memoryBytes;
  const originalHas = memoryBytes.has;
  let byteMapHasCalls = 0;
  memoryBytes.has = function (byteAddress) {
    byteMapHasCalls += 1;
    return originalHas.call(this, byteAddress);
  };

  assert.throws(() => engine.writeByte(address + 1, 1), /limit exceeded/i);
  assert.equal(byteMapHasCalls, 0, "cached byte presence is enough to project capacity");
  assert.equal(engine.readWord(address), 1, "a rejected store leaves memory unchanged");
  assert.equal(engine.getMemoryUsageBytes(), 1);

  engine.settings.maxMemoryBytes = 2;
  engine.writeByte(address + 1, 1);
  assert.equal(byteMapHasCalls, 0);
  assert.equal(engine.readWord(address), 0x101);

  assert.throws(() => engine.setByte(address + 2, 1), /limit exceeded/i);
  assert.equal(byteMapHasCalls, 0);
  assert.equal(engine.readWord(address), 0x101);
  engine.settings.maxMemoryBytes = 3;
  engine.setByte(address + 2, 1);
  assert.equal(byteMapHasCalls, 0);
  assert.equal(engine.readWord(address), 0x010101);
  assert.equal(engine.getMemoryUsageBytes(), 3);
});
