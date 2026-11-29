import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("strict memory range cache refreshes when a memory map is edited in place", async () => {
  const engine = await createJavaScriptEngine({ settings: { strictMarsCompatibility: true } });
  engine.assertAddressInStrictMemoryModel(0x10010000, 1, "read");

  engine.memoryMap.textBase = 0x20000000;
  engine.memoryMap.dataSegmentBase = 0x10020000;

  assert.throws(
    () => engine.assertAddressInStrictMemoryModel(0x10010000, 1, "read"),
    /strict MARS memory mode rejected/i
  );
  assert.doesNotThrow(() => engine.assertAddressInStrictMemoryModel(0x10020000, 1, "read"));
});
