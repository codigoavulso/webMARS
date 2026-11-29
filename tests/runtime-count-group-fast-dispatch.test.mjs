import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("clz/clo dispatch before trap groups and retain leading-bit counts", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const countProbe = dispatch.indexOf("EXECUTION_OPCODE_GROUPS.count.has(opcode)");
  assert.ok(countProbe >= 0);
  assert.ok(countProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));
  assert.ok(countProbe < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapImmediate.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.registers[9] = 0x00f00000;
  engine.executeInstruction("clz $t0, $t1");
  assert.equal(engine.registers[8], 8);
  engine.registers[9] = 0xff00ffff | 0;
  engine.executeInstruction("clo $t0, $t1");
  assert.equal(engine.registers[8], 8);
});
