import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("runtime events shared with tools are immutable, including delta arrays", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
value: .word 1
.text
.globl main
main:
  lw $t0, value
  nop
`).ok, true);

  let result = null;
  for (let index = 0; index < 16; index += 1) {
    result = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
    assert.equal(result.ok, true);
    if (result.runtimeEvent.memoryAccesses.length > 0) break;
  }
  const event = result.runtimeEvent;
  assert.equal(Object.isFrozen(event), true);
  assert.equal(Object.isFrozen(event.instructionTokens), true);
  assert.equal(Object.isFrozen(event.instructionOperands), true);
  assert.equal(Object.isFrozen(event.registerChanges), true);
  assert.equal(Object.isFrozen(event.cop0Changes), true);
  assert.equal(Object.isFrozen(event.cop1Changes), true);
  assert.equal(Object.isFrozen(event.fpuFlagChanges), true);
  assert.equal(Object.isFrozen(event.memoryAccesses), true);
  assert.equal(event.memoryAccesses.length, 1);
  assert.equal(Object.isFrozen(event.memoryAccesses[0]), true);

  assert.throws(() => { event.memoryAccesses[0].value = 99; }, TypeError);
  assert.throws(() => { event.registerChanges[0] = -1; }, TypeError);
  assert.equal(event.memoryAccesses[0].value, 1);
  assert.equal(engine.registers[8], 1);
});
