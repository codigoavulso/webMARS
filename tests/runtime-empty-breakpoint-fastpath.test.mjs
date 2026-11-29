import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("step skips breakpoint lookup when the breakpoint set is empty", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  const hasBreakpoint = engine.breakpoints.has.bind(engine.breakpoints);
  let lookups = 0;
  engine.breakpoints.has = (address) => {
    lookups += 1;
    return hasBreakpoint(address);
  };

  const first = engine.step({ includeSnapshot: false });
  assert.equal(first.ok, true);
  assert.equal(lookups, 0);

  engine.breakpoints.add(engine.pc >>> 0);
  const second = engine.step({ includeSnapshot: false });
  assert.equal(second.stoppedOnBreakpoint, true);
  assert.equal(lookups, 1);
});
