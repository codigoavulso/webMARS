import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("add/addu fast dispatch preserves wraparound and overflow semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const fastPath = dispatch.indexOf('(opcode === "add" || opcode === "addu" || opcode === "sub" || opcode === "subu")');
  assert.ok(fastPath >= 0);
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.arithmetic.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.registers[9] = 5;
  engine.registers[10] = 7;
  engine.executeInstruction("add $t0, $t1, $t2");
  assert.equal(engine.registers[8], 12);

  engine.registers[9] = 0x7fffffff;
  engine.registers[10] = 1;
  engine.executeInstruction("addu $t0, $t1, $t2");
  assert.equal(engine.registers[8], -0x80000000, "addu wraps to signed 32-bit register representation");

  const overflow = engine.executeInstruction("add $t0, $t1, $t2");
  assert.equal(overflow.exception, true, "add retains signed-overflow exceptions");
});
