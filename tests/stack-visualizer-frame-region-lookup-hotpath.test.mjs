import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/stack-visualizer.js", import.meta.url), "utf8");
const lookupStart = source.indexOf("      function createFrameRegionLookup(");
const lookupEnd = source.indexOf("\n      function frameRegions()", lookupStart);
const addressLookupStart = source.indexOf("      function frameForAddress(");
const addressLookupEnd = source.indexOf("\n      function describeSpOffset(", addressLookupStart);
assert.notEqual(lookupStart, -1, "stack render must use a frame-range lookup helper");
assert.notEqual(lookupEnd, -1);
assert.notEqual(addressLookupStart, -1, "single-address lookup must stay independently testable");
assert.notEqual(addressLookupEnd, -1);
const lookupSource = source.slice(lookupStart, lookupEnd);
const addressLookupSource = source.slice(addressLookupStart, addressLookupEnd);

test("stack rendering looks up ordered frame ranges in logarithmic time and preserves fallback order", () => {
  assert.match(lookupSource, /while \(start < end\)/);
  assert.match(source, /const regionLookup = createFrameRegionLookup\(regions\)/);
  assert.match(source, /const region = regionLookup\.find\(address\)/);
  assert.match(source, /function drawWordBlock\([\s\S]*?const region = regionLookup\.find\(address\)/);

  const context = vm.createContext({});
  vm.runInContext(`${lookupSource}\nglobalThis.createFrameRegionLookup = createFrameRegionLookup;`, context);

  const count = 4096;
  let reads = 0;
  const regions = Array.from({ length: count }, (_, index) => {
    const low = 0x100000 - index * 8;
    const high = low + 3;
    return {
      frame: { id: index },
      size: 4,
      get low() { reads += 1; return low; },
      get high() { reads += 1; return high; }
    };
  });
  const lookup = context.createFrameRegionLookup(regions);
  reads = 0;
  const expectedIndex = 3000;
  const address = 0x100000 - expectedIndex * 8 + 2;
  assert.equal(lookup.find(address).frame.id, expectedIndex);
  assert.ok(reads < 40, `one range query should use logarithmic comparisons, observed ${reads} property reads`);
  assert.equal(lookup.find(0x100000 - count * 8), null, "gaps and out-of-range addresses have no frame");

  const overlapping = [
    { frame: { id: "outer" }, size: 11, low: 100, high: 110 },
    { frame: { id: "inner" }, size: 5, low: 104, high: 108 }
  ];
  const fallback = context.createFrameRegionLookup(overlapping);
  assert.equal(fallback.find(106).frame.id, "outer", "forward lookup preserves Array.find semantics");
  assert.equal(fallback.find(106, true).frame.id, "inner", "reverse lookup preserves innermost-frame semantics");

  const invalidSizes = context.createFrameRegionLookup([
    { frame: { id: "missing-size" }, low: 100, high: 110 },
    { frame: { id: "undersized" }, size: 3, low: 100, high: 110 }
  ]);
  assert.equal(invalidSizes.find(106), null, "ranges without a complete word remain excluded");
});

test("single frame lookup avoids constructing a full range index", () => {
  const context = vm.createContext({
    frameRegions: () => [
      { id: "outer", size: 11, low: 100, high: 110 },
      { id: "inner", size: 5, low: 104, high: 108 }
    ],
    createFrameRegionLookup: () => { throw new Error("single lookup must not build a region index"); }
  });
  vm.runInContext(`${addressLookupSource}\nglobalThis.frameForAddress = frameForAddress;`, context);
  assert.equal(context.frameForAddress(106).id, "inner");
  assert.equal(context.frameForAddress(99), null);
});
