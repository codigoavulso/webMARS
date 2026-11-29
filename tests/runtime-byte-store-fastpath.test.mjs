import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("byte stores avoid the general array writer while preserving capacity, LL/SC, and text tracking", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const writeStart = source.indexOf("  writeByte(address, value) {");
  const writeEnd = source.indexOf("\n  readHalf(address, signed = true) {", writeStart);
  assert.notEqual(writeStart, -1);
  assert.notEqual(writeEnd, -1);
  const byteWriter = source.slice(writeStart, writeEnd);
  assert.match(byteWriter, /this\.writeByteAtomic\(addr, value\)/);
  assert.doesNotMatch(byteWriter, /this\.writeBytesAtomic\(addr, \[/);

  const engine = await createJavaScriptEngine({
    settings: { maxBacksteps: 0, selfModifyingCode: true }
  });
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
  engine.writeByte(base + 1, 0xab);
  assert.equal(engine.readWord(base) >>> 0, 0x0000ab00);

  const originalLimit = engine.getMaxMemoryBytes();
  engine.setSettings({ maxMemoryBytes: engine.getAccountedMemoryUsageBytes() });
  assert.throws(() => engine.writeByte(base + 2, 0xcd));
  assert.equal(engine.readByte(base + 2, false), 0, "failed capacity checks must not write");
  engine.setSettings({ maxMemoryBytes: originalLimit });

  engine.setRegisterValue(16, base);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  engine.writeByte(base + 2, 0xcd);
  assert.equal(engine.llReservationAddress, null);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[9], 0);
  assert.equal(engine.readWord(base) >>> 0, 0x00cdab00);

  const dynamicText = (engine.program.textRows[0].address + 0x100) >>> 0;
  engine.writeByte(dynamicText + 1, 0);
  assert.equal(engine.zeroTextWords.has(dynamicText), true);
  assert.equal(engine.hasDynamicInstruction(dynamicText), true);
  engine.writeByte(dynamicText + 1, 1);
  assert.equal(engine.zeroTextWords.has(dynamicText), false);
  assert.equal(engine.hasDynamicInstruction(dynamicText), true);
  assert.equal(generalWriterCalls, 0);
});
