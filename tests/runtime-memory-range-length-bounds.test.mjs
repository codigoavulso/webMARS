import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("memory range validation does not wrap large byte lengths to one byte", async () => {
  const engine = await createJavaScriptEngine({
    settings: { strictMarsCompatibility: true, selfModifyingCode: false }
  });

  assert.throws(
    () => engine.assertAddressInStrictMemoryModel(0x10010000, 0x80000000, "read"),
    /strict MARS memory mode rejected/i
  );
  assert.throws(
    () => engine.assertWritableAddress(0x10010000, 0x80000000),
    /self-modifying code is disabled/i
  );
});
