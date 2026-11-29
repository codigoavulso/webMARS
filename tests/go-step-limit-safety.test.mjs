import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("synchronous go rejects unbounded limits and caps very large batches", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  j main
`).ok, true);

  let stepsCalled = 0;
  engine.step = () => {
    stepsCalled += 1;
    return { ok: true, done: false };
  };

  const invalid = engine.go(Infinity);
  assert.equal(invalid.ok, false);
  assert.match(invalid.message, /non-negative integer/);
  assert.equal(stepsCalled, 0);

  const bounded = engine.go(Number.MAX_SAFE_INTEGER);
  assert.equal(stepsCalled, 500000);
  assert.equal(bounded.ok, true);
  assert.equal(bounded.stepLimitReached, true);
});
