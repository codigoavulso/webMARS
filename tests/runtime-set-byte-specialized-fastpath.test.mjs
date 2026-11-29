import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("setByte uses specialized capacity and reservation checks without a one-entry array", async () => {
  const engine = await createJavaScriptEngine({
    settings: { maxBacksteps: 0, selfModifyingCode: true }
  });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
.globl main
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");

  let genericCapacityCalls = 0;
  const ensureMemoryWriteCapacity = engine.ensureMemoryWriteCapacity.bind(engine);
  engine.ensureMemoryWriteCapacity = (...args) => {
    genericCapacityCalls += 1;
    return ensureMemoryWriteCapacity(...args);
  };

  engine.setByte(address, 0xaa);
  assert.equal(engine.readByte(address, false), 0xaa);
  engine.llReservationAddress = address + 4;
  engine.setByte(address + 4, 0xbb);
  assert.equal(engine.llReservationAddress, null);

  const originalLimit = engine.getMaxMemoryBytes();
  engine.setSettings({ maxMemoryBytes: engine.getAccountedMemoryUsageBytes() });
  assert.throws(() => engine.setByte(address + 2, 0xcc), /memory limit exceeded/i);
  assert.equal(engine.readByte(address + 2, false), 0, "capacity failure leaves memory unchanged");
  engine.setSettings({ maxMemoryBytes: originalLimit });

  const dynamicText = (engine.program.textRows[0].address + 0x100) >>> 0;
  engine.setByte(dynamicText, 0);
  assert.equal(engine.zeroTextWords.has(dynamicText), true);
  engine.setByte(dynamicText, 1);
  assert.equal(engine.zeroTextWords.has(dynamicText), false);
  assert.equal(engine.readByte(dynamicText, false), 1);
  assert.equal(genericCapacityCalls, 0, "single-byte writes should not build the generic entry list");
});
