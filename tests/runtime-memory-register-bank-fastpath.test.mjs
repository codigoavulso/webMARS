import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("integer lw/sw do not resolve an unused floating-point register", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.registers[9] = address;
  engine.writeWord(address, 0x13579bdf);

  const resolveFloat = engine.resolvePreparedFloatRegisterOperand;
  let floatRegisterResolutions = 0;
  engine.resolvePreparedFloatRegisterOperand = function (...args) {
    floatRegisterResolutions += 1;
    return resolveFloat.apply(this, args);
  };

  engine.executeInstruction("lw $t0, 0($t1)");
  assert.equal(engine.registers[8] >>> 0, 0x13579bdf);
  assert.equal(floatRegisterResolutions, 0, "lw only resolves the integer register bank");

  engine.registers[8] = 0x2468ace0;
  engine.executeInstruction("sw $t0, 0($t1)");
  assert.equal(engine.readWord(address) >>> 0, 0x2468ace0);
  assert.equal(floatRegisterResolutions, 0, "sw only resolves the integer register bank");
});
