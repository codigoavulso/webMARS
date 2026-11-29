import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/keyboard-display-mmio.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function shouldProcessResolvedStep(");
const helperEnd = source.indexOf("\n\n  const i18n", helperStart);
assert.notEqual(helperStart, -1, "idle queued input must not force a history update");
assert.notEqual(helperEnd, -1);
const helperSource = source.slice(helperStart, helperEnd);

test("pending keyboard input only creates work when the receiver can accept it", () => {
  assert.match(source, /keyQueue\.length > 0 && !isReadyBitSet\(RECEIVER_CONTROL\)/);
  assert.match(source, /const mayMutate = shouldProcessResolvedStep\(access, countingInstructions, queuedInputCanProgress\)/);

  const context = vm.createContext({});
  vm.runInContext(`${helperSource}\nglobalThis.shouldProcessResolvedStep = shouldProcessResolvedStep;`, context);
  const shouldProcess = context.shouldProcessResolvedStep;

  assert.equal(shouldProcess(null, false, false), false, "idle instruction with a busy receiver is a no-op");
  assert.equal(shouldProcess(null, false, true), true, "queued input progresses when the receiver ready bit is clear");
  assert.equal(shouldProcess({ address: 4 }, false, false), true, "memory access must still be recorded");
  assert.equal(shouldProcess(null, true, false), true, "active transmitter timing must still advance");
});
