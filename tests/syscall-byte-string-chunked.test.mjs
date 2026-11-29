import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("buffer-output syscall preserves byte values across conversion chunks", async () => {
  const length = 0x4000 + 3;
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(`
.data
buffer: .space ${length}
.text
.globl main
main:
  li $v0, 15
  li $a0, 1
  la $a1, buffer
  li $a2, ${length}
  syscall
`);
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  const address = engine.program.labels.get("buffer") >>> 0;
  const bytes = new Uint8Array(length);
  bytes[0] = 0x80;
  bytes[0x3fff] = 0xff;
  bytes[0x4000] = 0x41;
  for (const index of [0, 0x3fff, 0x4000]) engine.writeByte(address + index, bytes[index]);

  let output = null;
  for (let step = 0; step < 24; step += 1) {
    const result = engine.step({ includeSnapshot: false, includeMessage: false });
    if (result.runIo) {
      output = result.message;
      break;
    }
    if (result.done) break;
  }

  const expected = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  assert.equal(output, expected);
});
