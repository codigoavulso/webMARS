import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("word stores use the allocation-light atomic path and preserve memory invariants", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  writeWord(address, value) {");
  const end = source.indexOf("\n  readDoubleWords(address) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const wordStore = source.slice(start, end);
  assert.match(wordStore, /this\.writeWordAtomic\(addr, value\)/);
  assert.doesNotMatch(wordStore, /this\.writeBytesAtomic\(addr, \[/);
  const atomicStart = source.indexOf("  writeWordAtomic(address, value) {");
  const atomicEnd = source.indexOf("\n  writeWord(address, value) {", atomicStart);
  assert.notEqual(atomicStart, -1);
  assert.notEqual(atomicEnd, -1);
  assert.match(source.slice(atomicStart, atomicEnd), /ensureMemoryWordWriteCapacity\(addr, word, previousWord \?\? null\)/);

  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 16
.text
.globl main
main:
  ll $t0, 0($s0)
  sc $t1, 0($s0)
`).ok, true);
  const base = engine.program.labels.get("buffer");

  let generalWriterCalls = 0;
  const generalWriter = engine.writeBytesAtomic.bind(engine);
  engine.writeBytesAtomic = (...args) => {
    generalWriterCalls += 1;
    return generalWriter(...args);
  };
  engine.writeWord(base, 0x12345678);
  assert.equal(engine.readWord(base) >>> 0, 0x12345678);
  assert.equal(engine.readByte(base, false), 0x78);
  assert.equal(engine.readByte(base + 3, false), 0x12);

  const originalLimit = engine.getMaxMemoryBytes();
  engine.setSettings({ maxMemoryBytes: engine.getAccountedMemoryUsageBytes() });
  assert.throws(() => engine.writeWord(base + 4, 0x01020304));
  assert.equal(engine.readWord(base + 4), 0, "failed capacity checks must not partially write");
  engine.setSettings({ maxMemoryBytes: originalLimit });

  engine.setRegisterValue(16, base + 8);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.llReservationAddress, base + 8);
  engine.writeWord(base + 8, 0xabcdef01);
  assert.equal(engine.llReservationAddress, null);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[9], 0);
  assert.equal(engine.readWord(base + 8) >>> 0, 0xabcdef01);
  assert.equal(generalWriterCalls, 0);
});
