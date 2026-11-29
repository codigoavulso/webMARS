import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("sub/subu fast dispatch preserves wraparound and overflow semantics", async () => {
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
  engine.registers[9] = 10;
  engine.registers[10] = 3;
  engine.executeInstruction("sub $t0, $t1, $t2");
  assert.equal(engine.registers[8], 7);

  engine.registers[9] = -0x80000000;
  engine.registers[10] = 1;
  engine.executeInstruction("subu $t0, $t1, $t2");
  assert.equal(engine.registers[8], 0x7fffffff);

  const overflow = engine.executeInstruction("sub $t0, $t1, $t2");
  assert.equal(overflow.exception, true, "sub retains signed-overflow exceptions");
});
