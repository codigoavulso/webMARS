import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

const corePath = new URL("../assets/js/app-modules/00-core.js", import.meta.url);

test("step finalization uses the active memory-capture null sentinel", async () => {
  const source = await readFile(corePath, "utf8");
  const start = source.indexOf("  step(options = {})");
  const end = source.indexOf("\n  go(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const step = source.slice(start, end);

  assert.match(step, /runtimeMemoryAccesses\s*=\s*this\.activeRuntimeMemoryAccesses !== null/);
  assert.doesNotMatch(step, /Array\.isArray\(this\.activeRuntimeMemoryAccesses\)/);
});

test("runtime memory events are preserved and the capture sentinel resets after a step", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
word: .word 7
.text
.globl main
main:
  lw $t0, word
  lw $t1, word
`).ok, true);

  const ordinaryStep = engine.step({ includeSnapshot: false });
  assert.equal(ordinaryStep.ok, true);
  assert.equal(ordinaryStep.runtimeEvent, null);
  assert.equal(engine.activeRuntimeMemoryAccesses, null);

  const tracedStep = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(tracedStep.ok, true);
  assert.equal(tracedStep.runtimeEvent.memoryAccesses.length, 1);
  assert.equal(tracedStep.runtimeEvent.memoryAccesses[0].kind, "read");
  assert.equal(tracedStep.runtimeEvent.memoryAccesses[0].size, 4);
  assert.equal(engine.activeRuntimeMemoryAccesses, null);
});
