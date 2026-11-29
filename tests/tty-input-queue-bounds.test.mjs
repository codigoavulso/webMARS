import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../tools/tty-ansi-terminal.js", import.meta.url), "utf8");
const start = source.indexOf("  function appendBoundedInputBytes(");
const end = source.indexOf("\n\n  host.register(", start);
assert.ok(start >= 0 && end > start, "TTY input helpers must remain available for isolated tests");
const context = vm.createContext({});
vm.runInContext(`${source.slice(start, end)}\nglobalThis.appendBoundedInputBytes = appendBoundedInputBytes;\nglobalThis.encodeTerminalInput = encodeTerminalInput;`, context);

test("TTY input queue and pasted-text encoding stay within the configured bound", () => {
  const queue = [0xfe, 0xff];
  const discarded = context.appendBoundedInputBytes(queue, [0x101, 0x102, 0x103], 4);
  assert.deepEqual(Array.from(queue), [0xfe, 0xff, 1, 2]);
  assert.equal(discarded, 1);
  assert.equal(context.appendBoundedInputBytes(queue, [7, 8], 4), 2);
  assert.equal(queue.length, 4);

  const pasted = context.encodeTerminalInput("a\r\nb\nc", true, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(pasted)), { bytes: [97, 13, 10, 98], truncated: true });
  assert.deepEqual(JSON.parse(JSON.stringify(context.encodeTerminalInput("\r\n", true, 1))), {
    bytes: [], truncated: true
  });
  const plainLf = context.encodeTerminalInput("a\r\nb\nc", false, 5);
  assert.deepEqual(JSON.parse(JSON.stringify(plainLf)), { bytes: [97, 13, 98, 13, 99], truncated: false });
  const oversized = context.encodeTerminalInput("x".repeat(100_000), true, 8192);
  assert.equal(oversized.bytes.length, 8192);
  assert.equal(oversized.truncated, true);
});
