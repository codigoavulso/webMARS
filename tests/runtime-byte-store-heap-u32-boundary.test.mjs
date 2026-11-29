import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("raw byte stores count only addresses below the normalized heap pointer", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  const heapBase = engine.memoryMap.heapBase >>> 0;
  const heapLimit = heapBase + 2;
  engine.heapPointer = heapLimit;

  engine.setByteRaw(heapBase, 0xaa);
  engine.setByteRaw(heapBase + 1, 0xbb);
  engine.setByteRaw(heapLimit, 0xcc);
  assert.equal(engine.reservedHeapMappedBytes, 2, "heap reservation end is exclusive");
  assert.equal(engine.getAccountedMemoryUsageBytes(), engine.getHeapReservationBytes() + 1);

  engine.setByteRaw(heapBase, 0);
  assert.equal(engine.reservedHeapMappedBytes, 1);
  assert.equal(engine.getAccountedMemoryUsageBytes(), engine.getHeapReservationBytes() + 1);
});
