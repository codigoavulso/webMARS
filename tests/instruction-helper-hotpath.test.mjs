import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("instruction helper aliases preserve signed immediates and FPU conversion", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, -1
  cvt.w.s $f0, $f2
`).ok, true);
  engine.setFloat32(2, 1.5);

  const immediateStep = engine.step({ includeSnapshot: false });
  assert.equal(immediateStep.ok, true);
  assert.equal(engine.registers[8], -1);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.cop1Registers[0], 2);
});
