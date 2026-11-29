import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("stack visualizer counts written stack words incrementally", async () => {
  const source = await readFile(new URL("../tools/stack-visualizer.js", import.meta.url), "utf8");
  const maximum = Number(source.match(/const MAX_CELLS = (\d+);/)?.[1]);
  const setCell = source.match(/      function setCell\(address, entry\) \{[\s\S]*?\n      \}/)?.[0];
  const recordCell = source.match(/      function recordCell\(delta, address, entry\) \{[\s\S]*?\n      \}/)?.[0];
  const inverseStart = source.indexOf("      function applyInverseDelta(delta)");
  const inverseEnd = source.indexOf("\n      function setCell(address, entry)", inverseStart);
  const vitalsStart = source.indexOf("      function renderVitals()");
  const vitalsEnd = source.indexOf("\n      const MARKER_CHIPS", vitalsStart);

  assert.ok(Number.isSafeInteger(maximum) && maximum > 0);
  assert.ok(setCell && recordCell);
  assert.notEqual(inverseStart, -1);
  assert.notEqual(inverseEnd, -1);
  assert.notEqual(vitalsStart, -1);
  assert.notEqual(vitalsEnd, -1);
  assert.match(source.slice(inverseStart, inverseEnd), /setCell\(address, previous\)/);
  assert.match(source.slice(vitalsStart, vitalsEnd), /value:\s*String\(stackWordCount\)/);
  assert.doesNotMatch(source.slice(vitalsStart, vitalsEnd), /cells\.values\(\)|\.filter\(/);

  const context = vm.createContext({});
  vm.runInContext(`
    const MAX_CELLS = ${maximum};
    let cells = new Map();
    let stackWordCount = 0;
    ${setCell}
    ${recordCell}
    globalThis.observe = () => ({ size: cells.size, stackWordCount, cells: [...cells.entries()] });
    globalThis.insert = (delta, address, entry) => recordCell(delta, address, entry);
    globalThis.restore = (address, entry) => setCell(address, entry);
  `, context);

  const delta = { cells: new Map() };
  context.insert(delta, 0x7fff0000, { stack: true });
  context.insert(delta, 0x7fff0004, { stack: false });
  context.insert(delta, 0x7fff0000, { stack: false });
  assert.equal(context.observe().stackWordCount, 0, "overwriting the last stack word decrements the count");

  for (const [address, previous] of delta.cells) context.restore(address, previous);
  assert.equal(context.observe().size, 0, "backstep restoration removes newly tracked words");
  assert.equal(context.observe().stackWordCount, 0, "backstep restoration keeps the counter in sync");

  context.restore(0x7fff0000, { stack: true });
  context.restore(0x7fff0004, { stack: true });
  context.restore(0x7fff0000, { stack: true });
  assert.equal(context.observe().stackWordCount, 2, "replacing a tracked cell does not double-count it");
});
