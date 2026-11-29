import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

const corePath = new URL("../assets/js/app-modules/00-core.js", import.meta.url);

test("runtime memory access tracing remains intact with shared empty fallback", async () => {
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

  const tracedStep = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(tracedStep.ok, true);
  assert.equal(tracedStep.runtimeEvent.memoryAccesses.length, 1);
  assert.equal(tracedStep.runtimeEvent.memoryAccesses[0].kind, "read");
  assert.equal(tracedStep.runtimeEvent.memoryAccesses[0].size, 4);
});

test("runtime memory access capture uses its null sentinel in the per-access hot path", async () => {
  const source = await readFile(corePath, "utf8");
  const start = source.indexOf("  notifyMemoryObservers(");
  const end = source.indexOf("\n  setSourceFiles(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const hotPath = source.slice(start, end);

  assert.match(hotPath, /if \(this\.activeRuntimeMemoryAccesses !== null\)/);
  assert.doesNotMatch(hotPath, /Array\.isArray\(this\.activeRuntimeMemoryAccesses\)/);
});

test("runtime memory observer dispatch uses the stable Set without a type recheck", async () => {
  const source = await readFile(corePath, "utf8");
  const start = source.indexOf("  notifyMemoryObservers(");
  const end = source.indexOf("\n  setSourceFiles(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const hotPath = source.slice(start, end);

  assert.match(source, /this\.memoryAccessObservers = new Set\(\)/);
  assert.equal([...source.matchAll(/this\.memoryAccessObservers\s*=/g)].length, 1);
  assert.match(hotPath, /const observers = this\.memoryAccessObservers;/);
  assert.match(hotPath, /if \(observers\.size === 0\) return;/);
  assert.match(hotPath, /observers\.forEach\(/);
  assert.doesNotMatch(hotPath, /memoryAccessObservers instanceof Set/);
});
