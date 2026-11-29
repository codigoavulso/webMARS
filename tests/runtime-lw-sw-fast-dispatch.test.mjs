import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("common lw/sw instructions dispatch before general ISA group probes", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const fastPath = dispatch.indexOf('(opcode === "lw" || opcode === "sw")');
  assert.ok(fastPath >= 0);
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.registers[9] = address;
  engine.writeWord(address, 0x13579bdf);

  engine.executeInstruction("lw $t0, 0($t1)");
  assert.equal(engine.registers[8] >>> 0, 0x13579bdf);

  engine.registers[8] = 0x2468ace0;
  engine.executeInstruction("sw $t0, 0($t1)");
  assert.equal(engine.readWord(address) >>> 0, 0x2468ace0);
});
