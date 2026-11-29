import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("cached text-address checks use numeric range comparisons and honor segment edges", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("function createTextAddressCheck(memoryMap) {");
  const end = source.indexOf("\nfunction findFirstTextAddressInRange", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const checker = source.slice(start, end);
  assert.doesNotMatch(checker, /unsignedRangeContains|BigInt/);
  assert.match(checker, /addr >= start && addr < start \+ size/);

  const engine = await createJavaScriptEngine();
  assert.equal(engine.isTextAddress(0x003fffff), false);
  assert.equal(engine.isTextAddress(0x00400000), true);
  assert.equal(engine.isTextAddress(0x0fffffff), true);
  assert.equal(engine.isTextAddress(0x10000000), false);
  assert.equal(engine.isTextAddress(0x7fffffff), false);
  assert.equal(engine.isTextAddress(0x80000000), true);
  assert.equal(engine.isTextAddress(0x90000000), false);

  engine.memoryMap.textBase = 0xffffffff;
  assert.equal(engine.isTextAddress(0xffffffff), true);
  assert.equal(engine.isTextAddress(0), false);
});
