import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("memory stores skip undo lookup and previous-byte reads without an active journal", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
.globl main
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");

  let previousByteReads = 0;
  let undoJournalLookups = 0;
  let memoryChangeCalls = 0;
  const getByte = engine.getByte.bind(engine);
  const getActiveUndoJournals = engine.getActiveUndoJournals.bind(engine);
  const recordMemoryChange = engine.recordMemoryChange.bind(engine);
  engine.getByte = (...args) => {
    previousByteReads += 1;
    return getByte(...args);
  };
  engine.getActiveUndoJournals = (...args) => {
    undoJournalLookups += 1;
    return getActiveUndoJournals(...args);
  };
  engine.recordMemoryChange = (...args) => {
    memoryChangeCalls += 1;
    return recordMemoryChange(...args);
  };

  engine.writeWord(address, 0x12345678);
  assert.equal(previousByteReads, 0, "undo capture does not need the old byte when no journal exists");
  assert.equal(undoJournalLookups, 0, "the store path does not allocate a temporary journal list");
  assert.equal(memoryChangeCalls, 0, "the store path skips per-byte undo calls without a journal");
  assert.equal(engine.readWord(address) >>> 0, 0x12345678);

  engine.setSettings({ maxBacksteps: 4 });
  assert.equal(engine.assemble(`
.data
buffer: .word 0
.text
.globl main
main:
  sw $t1, 0($t0)
  nop
`).ok, true);
  const restoredAddress = engine.program.labels.get("buffer");
  engine.setRegisterValue(8, restoredAddress);
  engine.setRegisterValue(9, 0x76543210);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(memoryChangeCalls, 4, "active history still records every byte before the store");
  assert.equal(engine.readWord(restoredAddress) >>> 0, 0x76543210);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.readWord(restoredAddress), 0, "active history journals still restore prior bytes");
});
