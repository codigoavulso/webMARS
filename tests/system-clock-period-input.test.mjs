import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}()`);
  assert.notEqual(start, -1, `${name} must exist`);
  const openingBrace = source.indexOf("{", start);
  let depth = 0;
  for (let index = openingBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`${name} is unterminated`);
}

test("System Clock parses numeric exponent input and rejects fractional periods", async () => {
  const source = await readFile(resolve(projectRoot, "tools/system-clock.js"), "utf8");
  const periodFromUi = extractFunction(source, "periodFromUi");
  const parse = (value) => vm.runInNewContext(`(${periodFromUi})`, {
    periodInput: { value },
    DEFAULT_PERIOD: 1000
  })();

  assert.equal(parse("1e3"), 1000, "HTML number exponent syntax must not be truncated to one");
  assert.equal(parse("4294967296"), 0xffff_ffff, "the period must stay within the 32-bit register");
  assert.equal(parse("1.5"), 1000, "fractional steps are invalid");
  assert.equal(parse(""), 1000, "an empty field uses the default");
});
