import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/tty-ansi-terminal.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function appendBoundedInputBytes(");
const helperEnd = source.indexOf("\n\n  host.register(", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "TTY queue helpers must remain available for isolated tests");
const helperSource = source.slice(helperStart, helperEnd);
const context = vm.createContext({});
vm.runInContext(`${helperSource}\nglobalThis.createBoundedInputQueue = createBoundedInputQueue;`, context);

test("TTY input drains in FIFO order with amortized O(1) dequeue and history snapshots", () => {
  const limit = 8192;
  const queue = context.createBoundedInputQueue(limit);
  const initial = Array.from({ length: limit }, (_, index) => index & 0xff);
  assert.equal(queue.enqueue(initial), 0);
  const initialCheckpoint = queue.capture();
  assert.equal(queue.capture().bytes, initialCheckpoint.bytes, "per-step history captures reuse the backing buffer");

  const consumed = [];
  for (let index = 0; index < limit / 2; index += 1) consumed.push(queue.dequeue());
  assert.deepEqual(consumed, initial.slice(0, limit / 2));

  const refill = Array.from({ length: limit / 2 }, (_, index) => (255 - index) & 0xff);
  assert.equal(queue.enqueue(refill), 0);
  assert.equal(queue.length, limit);

  const expected = [...initial.slice(limit / 2), ...refill];
  const refilledCheckpoint = queue.capture();
  assert.deepEqual(Array.from({ length: limit }, () => queue.dequeue()), expected);
  queue.restore(refilledCheckpoint);
  assert.deepEqual(Array.from({ length: limit }, () => queue.dequeue()), expected);
  queue.restore(initialCheckpoint);
  assert.deepEqual(Array.from({ length: limit }, () => queue.dequeue()), initial);
  assert.equal(queue.length, 0);
  assert.equal(queue.dequeue(), null);

  queue.enqueue([10, 20, 30]);
  assert.equal(queue.dequeue(), 10);
  const beforeAppend = queue.capture();
  queue.enqueue([40, 50]);
  queue.restore(beforeAppend);
  assert.equal(queue.length, 2, "rollback truncates appends made after the checkpoint");
  assert.deepEqual([queue.dequeue(), queue.dequeue()], [20, 30], "rollback restores the saved head offset");

  const queueSource = helperSource.slice(helperSource.indexOf("  function createBoundedInputQueue("));
  assert.doesNotMatch(queueSource, /\.shift\s*\(/, "dequeue must not move every remaining byte");
  assert.match(source, /const byte = inputQueue\.dequeue\(\) \| 0;/);
  assert.doesNotMatch(source, /inputQueue\.shift\s*\(/);
  assert.match(source, /inputQueue: inputQueue\.capture\(\)/, "history must use the constant-time checkpoint, not copy pending bytes");
});
