import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/keyboard-display-mmio.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function shouldProcessResolvedStep(");
const helperEnd = source.indexOf("\n\n  const i18n", helperStart);
assert.notEqual(helperStart, -1, "keyboard input queue operations must be independently testable");
assert.notEqual(helperEnd, -1);
const helperSource = source.slice(helperStart, helperEnd);

test("keyboard queue uses a growable deque and undo reverses only changed operations", () => {
  assert.match(source, /let keyQueue = createKeyQueue\(\)/);
  assert.match(source, /applyInverseKeyQueueChanges\(keyQueue, delta\.keyQueueChanges\)/);
  assert.match(source, /recordKeyQueueChange\(delta, "enqueue", byte\)/);
  assert.match(source, /recordKeyQueueChange\(delta, "dequeue", value\)/);
  assert.doesNotMatch(source, /keyQueue:\s*keyQueue\.slice\(\)/, "history must not clone the entire queue per step");

  const context = vm.createContext({});
  vm.runInContext(`${helperSource}\nglobalThis.createKeyQueue = createKeyQueue;\nglobalThis.recordKeyQueueChange = recordKeyQueueChange;\nglobalThis.applyInverseKeyQueueChanges = applyInverseKeyQueueChanges;`, context);
  const queue = context.createKeyQueue(4);
  for (let value = 1; value <= 4; value += 1) queue.push(value);
  assert.equal(queue.shift(), 1);
  assert.equal(queue.shift(), 2);
  queue.push(5);
  queue.push(6);
  queue.push(7);
  queue.unshift(2);
  assert.equal(queue.pop(), 7);
  assert.deepEqual(
    Array.from({ length: queue.length }, (_, index) => queue.get(index)),
    [2, 3, 4, 5, 6]
  );

  const delta = {};
  queue.push(8);
  context.recordKeyQueueChange(delta, "enqueue", 8);
  const removed = queue.shift();
  context.recordKeyQueueChange(delta, "dequeue", removed);
  context.applyInverseKeyQueueChanges(queue, delta.keyQueueChanges);
  assert.deepEqual(
    Array.from({ length: queue.length }, (_, index) => queue.get(index)),
    [2, 3, 4, 5, 6],
    "undo restores a dequeued key and removes an enqueue in reverse order"
  );

  const immediate = context.createKeyQueue(2);
  const immediateDelta = {};
  immediate.push(65);
  context.recordKeyQueueChange(immediateDelta, "enqueue", 65);
  context.recordKeyQueueChange(immediateDelta, "dequeue", immediate.shift());
  context.applyInverseKeyQueueChanges(immediate, immediateDelta.keyQueueChanges);
  assert.equal(immediate.length, 0, "enqueue followed by immediate delivery leaves the original queue unchanged on undo");
});
