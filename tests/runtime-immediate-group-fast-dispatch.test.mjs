import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("remaining immediate opcodes dispatch before trap-group probes", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const immediateProbe = dispatch.indexOf("EXECUTION_OPCODE_GROUPS.immediateArithmetic.has(opcode)");
  assert.ok(immediateProbe >= 0);
  assert.ok(immediateProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));
  assert.ok(immediateProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapImmediate.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.registers[9] = 0x1234;
  engine.executeInstruction("ori $t0, $t1, 0x8000");
  assert.equal(engine.registers[8] >>> 0, 0x9234);

  engine.registers[9] = 1;
  engine.executeInstruction("sltiu $t0, $t1, -1");
  assert.equal(engine.registers[8], 1, "sltiu compares against the sign-extended immediate as unsigned");
});
