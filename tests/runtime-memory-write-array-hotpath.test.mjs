import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("atomic memory writes fast-path ordinary arrays and preserve iterable inputs", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 16
.text
main: nop
`).ok, true);
  const base = engine.program.labels.get("buffer");

  engine.writeBytesAtomic(base + 3, [0x123, 0x1ff, 0x100]);
  assert.equal(engine.readByte(base + 3, false), 0x23);
  assert.equal(engine.readByte(base + 4, false), 0xff);
  assert.equal(engine.readByte(base + 5, false), 0x00);

  const customIterable = [0, 0];
  customIterable[Symbol.iterator] = function* byteValues() {
    yield 0x1ab;
    yield 0x2cd;
  };
  engine.writeBytesAtomic(base + 8, customIterable);
  assert.equal(engine.readByte(base + 8, false), 0xab);
  assert.equal(engine.readByte(base + 9, false), 0xcd);

  engine.writeBytesAtomic(base + 12, new Uint8Array([0x34, 0x56]));
  assert.equal(engine.readByte(base + 12, false), 0x34);
  assert.equal(engine.readByte(base + 13, false), 0x56);
});
