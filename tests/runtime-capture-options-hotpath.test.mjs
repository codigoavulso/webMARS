import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("step reuses immutable state-capture options across instructions", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  assert.match(source, /const HISTORY_CAPTURE_OPTIONS = Object\.freeze\(\{ captureMemory: true \}\);/);
  assert.match(source, /const RUNTIME_EVENT_CAPTURE_OPTIONS = Object\.freeze\(\{ captureMemory: false \}\);/);
  assert.match(source, /this\.captureState\(captureHistory \? HISTORY_CAPTURE_OPTIONS : RUNTIME_EVENT_CAPTURE_OPTIONS\)/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t0, $t0, 1
`).ok, true);

  const seenOptions = [];
  const captureState = engine.captureState.bind(engine);
  engine.captureState = (options) => {
    seenOptions.push(options);
    return captureState(options);
  };
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(seenOptions.length, 2);
  assert.strictEqual(seenOptions[0], seenOptions[1]);
  assert.equal(Object.isFrozen(seenOptions[0]), true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[8], 2);
});
