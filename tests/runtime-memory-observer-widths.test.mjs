import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("memory observers still receive all aligned access widths", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 16
.text
main: nop
`).ok, true);
  const base = engine.program.labels.get("buffer");
  const reads = [];
  const writes = [];
  const unregister = engine.registerMemoryObserver({
    start: base,
    end: base + 15,
    onRead: (access) => reads.push(access.size),
    onWrite: (access) => writes.push(access.size)
  });

  engine.readByte(base);
  engine.readHalf(base);
  engine.readWord(base);
  engine.readDoubleWords(base);
  engine.writeByte(base, 1);
  engine.writeHalf(base + 2, 2);
  engine.writeWord(base + 4, 3);
  engine.writeDoubleWords(base + 8, 4, 5);
  unregister();

  assert.deepEqual(reads, [1, 2, 4, 4, 4]);
  assert.deepEqual(writes, [1, 2, 4, 4, 4]);
});
