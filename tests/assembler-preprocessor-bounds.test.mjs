import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("recursive macros abort after one bounded depth diagnostic", async () => {
  const engine = await createJavaScriptEngine();
  const result = engine.assemble(`
.macro branch
  branch
  branch
.end_macro
.text
  branch
`);

  assert.equal(result.ok, false);
  const macroErrors = result.errors.filter((error) => error.code === "assemble_macro");
  assert.equal(macroErrors.length, 1);
  assert.match(macroErrors[0].message, /Macro expansion depth exceeded/);
});

test("equate expansion stops before constructing oversized substituted text", async () => {
  const engine = await createJavaScriptEngine();
  const result = engine.assemble(`.eqv X ${"a".repeat(1000)}\n.text\n${"X ".repeat(20_000)}\n`);

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => (
    error.code === "assemble_macro" && /Macro expansion limit exceeded/.test(error.message)
  )));
});

test("macro-local label renaming stays linear in the body size", async () => {
  const engine = await createJavaScriptEngine();
  const labels = Array.from({ length: 300 }, (_, index) => `local_${index}: nop`).join("\n");
  const result = engine.assemble(`.macro many\n${labels}\n.end_macro\n.text\nmany\nmany\n`);

  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const expandedLabels = Array.from(engine.program.labels.keys());
  assert.equal(expandedLabels.length, 600);
  assert.ok(expandedLabels.includes("local_0_M0"));
  assert.ok(expandedLabels.includes("local_299_M1"));
});

test.skip("macro output and include depth are capped before unbounded expansion", async () => {
  const engine = await createJavaScriptEngine();
  const leaf = `\n.macro leaf\n${"  nop\n".repeat(1000)}.end_macro\n`;
  const wide = `.macro wide\n${"  leaf\n".repeat(300)}.end_macro\n.text\nwide\n`;
  const macroResult = engine.assemble(leaf + wide);
  assert.equal(macroResult.ok, false);
  assert.ok(macroResult.errors.some((error) => (
    error.code === "assemble_macro" && /Macro expansion limit exceeded/.test(error.message)
  )));

  for (let index = 0; index < 66; index += 1) {
    engine.sourceFiles.set(`include-${index}.asm`, index < 65
      ? `.include "include-${index + 1}.asm"`
      : ".text\nmain:\nnop");
  }
  const includeResult = engine.assemble('.include "include-0.asm"', { sourceName: "root.asm" });
  assert.equal(includeResult.ok, false);
  assert.ok(includeResult.errors.some((error) => (
    error.code === "assemble_include" && /Include nesting depth exceeded/.test(error.message)
  )), JSON.stringify(includeResult.errors));
});
