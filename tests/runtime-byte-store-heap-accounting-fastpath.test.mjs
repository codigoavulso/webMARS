import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("raw stores check Map membership only inside the reserved heap", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  const memoryBytes = engine.memoryBytes;
  const has = memoryBytes.has.bind(memoryBytes);
  let membershipChecks = 0;
  memoryBytes.has = (...args) => {
    membershipChecks += 1;
    return has(...args);
  };

  const dataAddress = engine.memoryMap.dataBase >>> 0;
  engine.setByteRaw(dataAddress, 0x44);
  engine.setByteRaw(dataAddress, 0x55);
  assert.equal(membershipChecks, 0, "ordinary data stores do not need heap-accounting lookups");

  const heapAddress = engine.memoryMap.heapBase >>> 0;
  engine.heapPointer = heapAddress + 4;
  engine.setByteRaw(heapAddress, 0xaa);
  assert.equal(engine.reservedHeapMappedBytes, 1);
  engine.setByteRaw(heapAddress, 0xbb);
  assert.equal(engine.reservedHeapMappedBytes, 1, "rewriting a mapped heap byte does not change the count");
  engine.setByteRaw(heapAddress, 0);
  assert.equal(engine.reservedHeapMappedBytes, 0);
  assert.equal(membershipChecks, 3, "heap bytes still compare their mapped state before adjusting accounting");
});
