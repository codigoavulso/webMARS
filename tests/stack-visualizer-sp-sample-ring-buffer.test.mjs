import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/stack-visualizer.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function createBoundedRingBuffer(");
const helperEnd = source.indexOf("\n  function toHex32(", helperStart);
assert.notEqual(helperStart, -1, "stack sampling must use a bounded ring buffer");
assert.notEqual(helperEnd, -1);
const helperSource = source.slice(helperStart, helperEnd);

test("stack pointer samples stay bounded and undo restores overwritten history", () => {
  assert.match(source, /let spSamples = createBoundedRingBuffer\(MAX_SP_SAMPLES\)/);
  assert.match(source, /const removed = spSamples\.push\(/);
  assert.match(source, /for \(let index = 0; index < delta\.spAdded; index \+= 1\) spSamples\.pop\(\)/);
  assert.doesNotMatch(source, /spSamples\.shift\(/, "the hot path must not shift the full sample window");

  const context = vm.createContext({});
  vm.runInContext(`${helperSource}\nglobalThis.createBoundedRingBuffer = createBoundedRingBuffer;`, context);
  const ring = context.createBoundedRingBuffer(3);
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  const d = { id: "d" };
  const e = { id: "e" };

  assert.equal(ring.length, 0);
  assert.equal(ring.push(a), undefined);
  ring.push(b);
  ring.push(c);
  const shifted = [ring.push(d), ring.push(e)];
  assert.equal(shifted[0], a);
  assert.equal(shifted[1], b);
  assert.equal(ring.length, 3);
  assert.equal(ring.map((sample) => sample.id).join(","), "c,d,e");
  assert.equal(ring.get(0), c);
  assert.equal(ring.at(-1), e);

  ring.pop();
  ring.pop();
  ring.unshift(...shifted);
  assert.equal(ring.map((sample) => sample.id).join(","), "a,b,c", "inverse deltas restore both dropped samples in order");
  assert.throws(() => context.createBoundedRingBuffer(0), { name: "RangeError" });
});
