import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("remaining arithmetic opcodes dispatch before trap-group probes", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const arithmeticProbe = dispatch.indexOf("EXECUTION_OPCODE_GROUPS.arithmetic.has(opcode)");
  assert.ok(arithmeticProbe >= 0);
  assert.ok(arithmeticProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));
  assert.ok(arithmeticProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapImmediate.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.registers[9] = 0xf0f0f0f0 | 0;
  engine.registers[10] = 0x0ff00ff0;
  engine.executeInstruction("and $t0, $t1, $t2");
  assert.equal(engine.registers[8] >>> 0, 0x00f000f0);
  engine.executeInstruction("nor $t0, $t1, $t2");
  assert.equal(engine.registers[8] >>> 0, 0x000f000f);
});
