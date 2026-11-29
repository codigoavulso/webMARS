import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("halfword stores avoid the generic array writer and preserve atomic memory semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  writeHalf(address, value) {");
  const end = source.indexOf("\n  readWord(address) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const halfWriter = source.slice(start, end);
  assert.match(halfWriter, /this\.writeHalfAtomic\(addr, value\)/);
  assert.doesNotMatch(halfWriter, /this\.writeBytesAtomic\(addr, \[/);
  assert.match(halfWriter, /ensureMemoryHalfWriteCapacity\(addr, half, cachedWord \?\? null\)/);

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
  engine.writeHalf(base, 0xabcd);
  assert.equal(engine.readHalf(base, false), 0xabcd);
  assert.equal(engine.readWord(base) >>> 0, 0x0000abcd);

  const originalLimit = engine.getMaxMemoryBytes();
  engine.setSettings({ maxMemoryBytes: engine.getAccountedMemoryUsageBytes() });
  assert.throws(() => engine.writeHalf(base + 2, 0x1234));
  assert.equal(engine.readHalf(base + 2, false), 0, "failed capacity checks must not partially write");
  engine.setSettings({ maxMemoryBytes: originalLimit });

  engine.setRegisterValue(16, base + 4);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  engine.writeHalf(base + 4, 0xbeef);
  assert.equal(engine.llReservationAddress, null);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[9], 0);
  assert.equal(engine.readWord(base + 4) >>> 0, 0x0000beef);

  engine.llReservationAddress = base;
  engine.writeHalf(base + 2, 0x1234);
  assert.equal(engine.llReservationAddress, null, "a store in the upper half of the reserved word invalidates it");
  engine.llReservationAddress = base;
  engine.writeHalf(base + 4, 0x5678);
  assert.equal(engine.llReservationAddress, base, "a store to the following word leaves the reservation intact");
  engine.llReservationAddress = base + 1;
  engine.writeHalf(base, 0x9abc);
  assert.equal(engine.llReservationAddress, null, "overlapping restored reservations are invalidated even if unaligned");

  const dynamicText = (engine.program.textRows[0].address + 0x100) >>> 0;
  engine.writeHalf(dynamicText, 0);
  assert.equal(engine.zeroTextWords.has(dynamicText), true);
  engine.writeHalf(dynamicText, 1);
  assert.equal(engine.zeroTextWords.has(dynamicText), false);
  assert.equal(generalWriterCalls, 0);
});
