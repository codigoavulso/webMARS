import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("ordinary instructions reuse the immutable empty execution result", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {");
  const end = source.indexOf("\n  resolveValue(token) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const executeInstruction = source.slice(start, end);
  assert.match(source, /const EMPTY_INSTRUCTION_RESULT = Object\.freeze\(\{\}\);/);
  assert.match(executeInstruction, /return EMPTY_INSTRUCTION_RESULT;/);
  assert.doesNotMatch(executeInstruction, /return \{\};/);

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  nop
  addiu $t0, $zero, 1
  li $v0, 10
  syscall
`).ok, true);

  const returned = [];
  const execute = engine.executeInstruction.bind(engine);
  engine.executeInstruction = (...args) => {
    const result = execute(...args);
    returned.push(result);
    return result;
  };
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(returned.length, 2);
  assert.strictEqual(returned[0], returned[1]);
  assert.equal(Object.isFrozen(returned[0]), true);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).registers[8], 1);
});
