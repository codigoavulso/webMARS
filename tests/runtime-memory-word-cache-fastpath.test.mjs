import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("atomic byte writes sync only their contiguous dirty words", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
main: nop
`).ok, true);
  const base = engine.program.labels.get("buffer");

  engine.writeBytesAtomic(base + 3, [0x11, 0x22, 0x33]);

  assert.equal(engine.readWord(base) >>> 0, 0x11000000);
  assert.equal(engine.readWord(base + 4) >>> 0, 0x00003322);
  assert.equal(engine.getMemoryUsageBytes(), 3);
});
