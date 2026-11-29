import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/stack-visualizer.js", import.meta.url), "utf8");
const maximum = Number(source.match(/const MAX_TRACKED_FRAMES = (\d+);/)?.[1]);
const deltaStart = source.indexOf("      function createDelta()");
const deltaEnd = source.indexOf("\n      function applyInverseDelta(delta)", deltaStart);
const inverseStart = source.indexOf("      function applyInverseDelta(delta)");
const inverseEnd = source.indexOf("\n      function setCell(address, entry)", inverseStart);
const transferStart = source.indexOf("      function applyTransfer(");
const transferEnd = source.indexOf("\n      // --------------------------------------------------------- execution control", transferStart);
assert.ok(Number.isSafeInteger(maximum) && maximum > 0, "frame tracking must have a finite cap");
assert.notEqual(deltaStart, -1);
assert.notEqual(deltaEnd, -1);
assert.notEqual(inverseStart, -1);
assert.notEqual(inverseEnd, -1);
assert.notEqual(transferStart, -1);
assert.notEqual(transferEnd, -1);
const deltaSource = source.slice(deltaStart, deltaEnd);
const inverseSource = source.slice(inverseStart, inverseEnd);
const transferSource = source.slice(transferStart, transferEnd);

test("stack visualizer bounds recursive call history and restores saturation on backstep", () => {
  assert.match(transferSource, /if \(frameTrackingLimitReached\) return;/);
  assert.match(transferSource, /frames\.length >= MAX_TRACKED_FRAMES/);
  assert.match(source, /frameTrackingLimitReached,\s*narrationAdded/);
  assert.match(source, /frameTrackingLimitReached = delta\.frameTrackingLimitReached/);
  assert.match(source, /frameTrackingLimitReached = false/);

  const context = vm.createContext({});
  vm.runInContext(`
    const MAX_TRACKED_FRAMES = ${maximum};
    let frames = [];
    let frameSeq = 0;
    let frameTrackingLimitReached = false;
    let narration = [];
    let narrationSeq = 0;
    let narrationEpoch = 0;
    let warnCount = 0;
    let spSamples = [];
    let trackedSp = 0;
    let trackedFp = 0;
    let trackedRa = 0;
    let trackedPc = 0;
    let pendingTransfer = null;
    let deepestSp = null;
    let lastWriteAddress = null;
    let renderedNarrationSeq = -1;
    function frameName(address) { return String(address); }
    function pushNarration(delta, entry) {
      narrationSeq += 1;
      narration.push({ seq: narrationSeq, ...entry });
      if (delta) delta.narrationAdded += 1;
      if (entry.kind === "warn") warnCount += 1;
    }
    function t(message) { return message; }
    function toHex32(value) { return (value >>> 0).toString(16); }
    function setCell() {}
    ${deltaSource}
    ${inverseSource}
    ${transferSource}
    globalThis.apply = applyTransfer;
    globalThis.capture = createDelta;
    globalThis.undo = applyInverseDelta;
    globalThis.state = () => ({
      frames: frames.length, frameSeq, saturated: frameTrackingLimitReached, warnCount,
      warnings: narration.filter(entry => entry.kind === "warn").map(entry => entry.text)
    });
  `, context);

  for (let index = 0; index < maximum; index += 1) {
    context.apply({ op: "jal", target: 0x100, returnAddress: 0x104, link: 31, callSite: 0x80 }, context.capture(), index, 0x7fff0000);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(context.state())), {
    frames: maximum,
    frameSeq: maximum,
    saturated: false,
    warnCount: 1,
    warnings: ["Call depth reached {depth}: deep recursion consumes one frame per call and can exhaust the stack."]
  });

  const saturationDelta = context.capture();
  context.apply({ op: "jal", target: 0x100, returnAddress: 0x104, link: 31, callSite: 0x80 }, saturationDelta, maximum, 0x7fff0000);
  const afterLimit = context.state();
  for (let index = 0; index < 10000; index += 1) {
    context.apply({ op: "jal", target: 0x100, returnAddress: 0x104, link: 31, callSite: 0x80 }, context.capture(), maximum + index + 1, 0x7fff0000);
  }
  context.apply({ op: "jr", target: 0x104, returnAddress: 0, link: 0, callSite: 0x100 }, context.capture(), maximum + 10001, 0x7fff0000);
  const finalState = context.state();
  assert.equal(afterLimit.frames, maximum);
  assert.equal(afterLimit.saturated, true);
  assert.equal(afterLimit.warnings.filter((warning) => warning.includes("safety limit")).length, 1);
  assert.equal(finalState.frames, maximum, "later calls and returns do not corrupt the capped frame view");
  assert.equal(finalState.frameSeq, maximum, "untracked calls do not grow frame identifiers");
  assert.equal(finalState.warnings.filter((warning) => warning.includes("safety limit")).length, 1);

  context.undo(saturationDelta);
  const rewoundState = context.state();
  assert.equal(rewoundState.saturated, false, "backstep restores pre-limit tracking state");
  assert.equal(rewoundState.frames, maximum);
  assert.equal(rewoundState.frameSeq, maximum);
  assert.equal(rewoundState.warnings.filter((warning) => warning.includes("safety limit")).length, 0);
});
