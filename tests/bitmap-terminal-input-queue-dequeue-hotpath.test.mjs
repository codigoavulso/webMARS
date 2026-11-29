import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/bitmap-terminal-tool.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function createCursorQueue(");
const helperEnd = source.indexOf("\n\n  const BASE_OPTIONS", helperStart);
assert.notEqual(helperStart, -1, "framebuffer keyboard input must use a cursor queue");
assert.notEqual(helperEnd, -1);
const helperSource = source.slice(helperStart, helperEnd);

test("bitmap terminal keyboard queue keeps FIFO with amortized constant-time dequeue", () => {
  assert.match(source, /let keyQueue = createCursorQueue\(\)/);
  assert.match(source, /const next = keyQueue\.shift\(\)/);
  assert.match(source, /keyQueue\.clear\(\)/, "reset clears both queued values and the head cursor");
  assert.doesNotMatch(helperSource, /values\.shift\(/, "dequeue must not reindex the remaining array each time");

  const context = vm.createContext({});
  vm.runInContext(`${helperSource}\nglobalThis.createCursorQueue = createCursorQueue;`, context);
  const queue = context.createCursorQueue();
  for (let value = 0; value < 2048; value += 1) queue.push(value);
  assert.equal(queue.length, 2048);
  for (let value = 0; value < 1024; value += 1) assert.equal(queue.shift(), value);
  for (let value = 2048; value < 3072; value += 1) queue.push(value);
  assert.equal(queue.length, 2048);
  for (let value = 1024; value < 3072; value += 1) assert.equal(queue.shift(), value);
  assert.equal(queue.length, 0);
  assert.equal(queue.shift(), undefined);

  queue.push(9);
  queue.clear();
  assert.equal(queue.length, 0);
  assert.equal(queue.shift(), undefined);
});
