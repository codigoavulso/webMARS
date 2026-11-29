import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("direct write entries preserve reservation invalidation and atomic capacity checks", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .word 0
.text
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");
  engine.llReservationAddress = address + 1;
  engine.writeBytesAtomic(address + 1, [0xaa, 0xbb]);
  assert.equal(engine.llReservationAddress, null);
  assert.equal(engine.readByte(address + 1, false), 0xaa);
  assert.equal(engine.readByte(address + 2, false), 0xbb);

  const bounded = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 3, maxBacksteps: 0, selfModifyingCode: false }
  });
  assert.throws(() => bounded.writeBytesAtomic(0x10010000, [1, 2, 3, 4]), /memory limit exceeded/i);
  assert.equal(bounded.readWord(0x10010000) >>> 0, 0);
  assert.equal(bounded.getMemoryUsageBytes(), 0);
});
