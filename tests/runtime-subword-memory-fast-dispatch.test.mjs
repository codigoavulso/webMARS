import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("byte/halfword memory instructions dispatch early and retain sign/width semantics", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  assert.notEqual(start, -1);
  const dispatch = source.slice(start);
  const fastPath = dispatch.indexOf('(opcode === "lb" || opcode === "lbu" || opcode === "sb" || opcode === "lh" || opcode === "lhu" || opcode === "sh")');
  assert.ok(fastPath >= 0);
  assert.ok(fastPath < dispatch.indexOf("EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode)"));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0 }
  });
  const address = engine.memoryMap.dataBase >>> 0;
  engine.registers[9] = address;
  engine.writeWord(address, 0);

  engine.registers[8] = 0x1234;
  engine.executeInstruction("sb $t0, 1($t1)");
  engine.executeInstruction("lhu $t0, 0($t1)");
  assert.equal(engine.registers[8], 0x3400);

  engine.registers[8] = 0xabcd;
  engine.executeInstruction("sh $t0, 2($t1)");
  assert.equal(engine.readWord(address) >>> 0, 0xabcd3400);
  engine.executeInstruction("lb $t0, 3($t1)");
  assert.equal(engine.registers[8], -0x55);
  engine.executeInstruction("lbu $t0, 3($t1)");
  assert.equal(engine.registers[8], 0xab);
});
