import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("andi uses the hot immediate fast path with zero-extended semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const fastPath = dispatch.indexOf('(opcode === "addi" || opcode === "addiu" || opcode === "andi")');
  assert.ok(fastPath >= 0);
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.immediateArithmetic.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.registers[9] = -1;
  engine.executeInstruction("andi $t0, $t1, 0x8001");
  assert.equal(engine.registers[8], 0x8001, "andi uses a zero-extended 16-bit mask");
});
