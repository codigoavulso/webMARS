import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("assembler emits aligned instruction words through fixed-width accounting", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const checkWordCapacity = engine.ensureMemoryWordWriteCapacity.bind(engine);
  const checkRangeCapacity = engine.ensureMemoryWriteCapacity.bind(engine);
  let wordCapacityChecks = 0;
  let rangeCapacityChecks = 0;
  engine.ensureMemoryWordWriteCapacity = (...args) => {
    wordCapacityChecks += 1;
    return checkWordCapacity(...args);
  };
  engine.ensureMemoryWriteCapacity = (...args) => {
    rangeCapacityChecks += 1;
    return checkRangeCapacity(...args);
  };

  const result = engine.assemble(".text\nmain:\n  addiu $t0, $zero, 1\n");
  assert.equal(result.ok, true, JSON.stringify(result.errors || []));
  assert.equal(wordCapacityChecks, 1);
  assert.equal(rangeCapacityChecks, 0);
  assert.equal(engine.readWord(engine.memoryMap.textBase), 0x24080001);

  const dataAddress = engine.memoryMap.dataBase >>> 0;
  engine.writeAssemblyInstructionWord(dataAddress + 1, 0x12345678);
  assert.equal(rangeCapacityChecks, 1, "unaligned or post-assembly writes retain the generic fallback");
  assert.equal(engine.getByte(dataAddress + 1), 0x78);
  assert.equal(engine.getByte(dataAddress + 4), 0x12);
});
