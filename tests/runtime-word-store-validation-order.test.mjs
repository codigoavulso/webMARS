import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("word-store fast path keeps strict-range checks ahead of alignment checks", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  writeWordAtomic(address, value) {");
  const end = source.indexOf("\n  writeWord(address, value) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const atomicStore = source.slice(start, end);
  assert.match(atomicStore, /assertAddressInStrictMemoryModel\(addr, 4, "write"\);\s*if \(addr % 4 !== 0\)/);
  assert.equal((atomicStore.match(/assertAddressInStrictMemoryModel\(/g) || []).length, 1);

  const engine = await createJavaScriptEngine({
    settings: { maxBacksteps: 0, strictMarsCompatibility: true }
  });
  assert.equal(engine.assemble(`
.data
buffer: .word 0
.text
.globl main
main: nop
`).ok, true);
  const base = engine.program.labels.get("buffer");
  assert.throws(() => engine.writeWord(1, 0x12345678), /Strict MARS memory mode rejected/);
  assert.throws(() => engine.writeWord(base + 1, 0x12345678), /Address not aligned on word boundary/);
  assert.equal(engine.readWord(base), 0);
  engine.writeWord(base, 0x12345678);
  assert.equal(engine.readWord(base) >>> 0, 0x12345678);
});
