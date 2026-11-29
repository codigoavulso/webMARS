import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("instruction zero-register enforcement skips the register writer when already zero", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const setRegisterValue = engine.setRegisterValue;
  let writes = 0;
  engine.setRegisterValue = function (...args) {
    writes += 1;
    return setRegisterValue.apply(this, args);
  };

  engine.executeInstruction("nop");
  assert.equal(writes, 0);
  assert.equal(engine.registers[0], 0);

  engine.registers[0] = 7;
  engine.executeInstruction("nop");
  assert.equal(writes, 1);
  assert.equal(engine.registers[0], 0);
});
