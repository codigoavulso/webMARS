import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("large writable ranges skip byte-by-byte text checks and preserve exact overlap errors", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  assertWritableAddress(address, byteLength = 1) {");
  const end = source.indexOf("\n  getMemoryUsageBytes() {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const check = source.slice(start, end);
  assert.match(check, /size > 1[\s\S]*?findFirstTextAddressInRange/);
  assert.ok(
    check.indexOf("findFirstTextAddressInRange") < check.indexOf("for (let i = 0; i < size"),
    "multi-byte ranges must exit through interval checks before the single-byte fallback loop"
  );

  const engine = await createJavaScriptEngine({ settings: { selfModifyingCode: false } });

  assert.doesNotThrow(() => engine.assertWritableAddress(0x10010000, 1024 * 1024));
  assert.throws(
    () => engine.assertWritableAddress(0x003ffffc, 8),
    (error) => error.badAddress === 0x00400000 && /0x00400000/i.test(error.message)
  );
  assert.throws(
    () => engine.assertWritableAddress(0x003ffffe, 4),
    (error) => error.badAddress === 0x00400000
  );

  engine.memoryMap.textBase = 0;
  assert.throws(
    () => engine.assertWritableAddress(0xfffffffe, 4),
    (error) => error.badAddress === 0 && /0x00000000/i.test(error.message)
  );
});
