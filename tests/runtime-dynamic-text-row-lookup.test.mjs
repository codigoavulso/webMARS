import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("dynamic instructions without source rows do not scan assembled rows per step", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, selfModifyingCode: true, maxBacksteps: 0 }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  li $v0, 10
  syscall
`).ok, true);

  const dynamicAddress = 0x00401000;
  assert.equal(engine.program.textRowByAddress.has(dynamicAddress), false);
  engine.writeWord(dynamicAddress, 0x2408002a); // addiu $t0, $zero, 42
  engine.pc = dynamicAddress;

  let linearScans = 0;
  const find = engine.program.textRows.find.bind(engine.program.textRows);
  engine.program.textRows.find = (...args) => {
    linearScans += 1;
    return find(...args);
  };

  const result = engine.step({ includeSnapshot: false });
  assert.equal(result.ok, true);
  assert.equal(result.executedAddress, dynamicAddress);
  assert.equal(engine.registers[8], 42);
  assert.equal(linearScans, 0, "a miss in the address map should not trigger an O(program-size) scan");
});
