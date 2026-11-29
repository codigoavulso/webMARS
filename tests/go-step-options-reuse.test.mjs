import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("go reuses immutable step options across its hot loop", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  const step = engine.step.bind(engine);
  const optionsSeen = [];
  engine.step = (options) => {
    optionsSeen.push(options);
    return step(options);
  };

  const result = engine.go(2);
  assert.equal(result.stepsExecuted, 2);
  assert.equal(optionsSeen.length, 2);
  assert.strictEqual(optionsSeen[0], optionsSeen[1]);
  assert.equal(Object.isFrozen(optionsSeen[0]), true);
  assert.equal(optionsSeen[0].includeSnapshot, false);
  assert.equal(optionsSeen[0].includeMessage, false);
  assert.equal(optionsSeen[0].deferMessage, true);
});
