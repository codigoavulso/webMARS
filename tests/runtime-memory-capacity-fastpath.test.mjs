import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("capacity validation continues past unchanged byte entries", async () => {
  const engine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 1, maxBacksteps: 0, selfModifyingCode: false }
  });
  const base = 0x10010000;

  engine.writeBytesAtomic(base, [0, 1]);
  assert.equal(engine.getMemoryUsageBytes(), 1);
  assert.throws(() => engine.writeBytesAtomic(base + 4, [0, 2, 3]), /memory limit exceeded/i);
  assert.equal(engine.getMemoryUsageBytes(), 1);
  assert.equal(engine.readWord(base + 4) >>> 0, 0);
});
