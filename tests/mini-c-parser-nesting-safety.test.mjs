import assert from "node:assert/strict";
import test from "node:test";
import { loadMiniCCompiler } from "./helpers/engines.mjs";

test("Mini-C parser reports excessive recursive nesting instead of overflowing", async () => {
  const compiler = await loadMiniCCompiler();
  const depth = 192;
  const cases = [
    `int main(void) { return ${"(".repeat(depth)}1${")".repeat(depth)}; }`,
    `int main(void) { return ${"!".repeat(depth)}1; }`,
    `int main(void) { int x; x = ${Array(depth).fill("x").join(" = ")} = 1; return x; }`,
    `int main(void) { int a[1] = ${"{".repeat(depth)}0${"}".repeat(depth)}; return 0; }`,
    `int main(void) { ${"{".repeat(depth)}return 0;${"}".repeat(depth)} }`
  ];

  for (const source of cases) {
    const result = compiler.compile(source, {
      sourceName: "deep-nesting.c",
      subset: "C1-NATIVE",
      useLibrarySources: {}
    });
    assert.equal(result.ok, false);
    assert.equal(result.failureStage, "syntax");
    assert.match(result.errors.map(error => error.message).join("\n"), /Maximum parser nesting depth \(128\) exceeded/);
  }
});
