import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

const DECODED_INSTRUCTION_CACHE_LIMIT = 16_384;

test("decoded instruction cache stays bounded across distinct dynamic text addresses", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, selfModifyingCode: true, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(".text\n.globl main\nmain: nop\n").ok, true);

  const firstAddress = ((engine.memoryMap.textBase >>> 0) + 0x100) >>> 0;
  for (let index = 0; index <= DECODED_INSTRUCTION_CACHE_LIMIT; index += 1) {
    engine.writeWord((firstAddress + index * 4) >>> 0, 0);
  }

  engine.pc = firstAddress;
  for (let index = 0; index <= DECODED_INSTRUCTION_CACHE_LIMIT; index += 1) {
    const result = engine.step({ includeSnapshot: false });
    assert.equal(result.ok, true, `dynamic instruction ${index} should execute`);
  }

  assert.equal(engine.decodedInstructionCache.size, DECODED_INSTRUCTION_CACHE_LIMIT);
});
