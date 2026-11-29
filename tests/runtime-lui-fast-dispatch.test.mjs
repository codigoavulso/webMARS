import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("lui dispatch precedes ISA group probes and preserves immediate semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const fastPath = dispatch.indexOf('if (opcode === "lui" && tokens.length >= 3)');
  assert.ok(fastPath >= 0);
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.arithmetic.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  engine.executeInstruction("lui $t0, 0x1234");
  engine.executeInstruction("lui $t1, 0xffff");
  engine.executeInstruction("lui $zero, 0xffff");
  assert.equal(engine.registers[8], 0x12340000);
  assert.equal(engine.registers[9], -0x10000);
  assert.equal(engine.registers[0], 0);
});
