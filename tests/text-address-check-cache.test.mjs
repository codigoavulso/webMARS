import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("cached text-address checks track in-place memory-map changes", async () => {
  const engine = await createJavaScriptEngine({ settings: { selfModifyingCode: false } });
  const originalTextBase = engine.memoryMap.textBase;
  assert.throws(() => engine.assertWritableAddress(originalTextBase, 4), /self-modifying code is disabled/i);

  engine.memoryMap.textBase = 0x20000000;
  assert.doesNotThrow(() => engine.assertWritableAddress(originalTextBase, 4));
  assert.throws(() => engine.assertWritableAddress(engine.memoryMap.textBase, 4), /self-modifying code is disabled/i);
});
