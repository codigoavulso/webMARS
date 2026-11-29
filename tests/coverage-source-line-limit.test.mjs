import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  assertCoverageSourceLineLimit,
  MAX_COVERAGE_SOURCE_LINES
} from "../scripts/measure-coverage.mjs";

test("coverage sources reject newline-heavy files before line-array allocation", async () => {
  assert.equal(assertCoverageSourceLineLimit("first\nsecond\n"), 3);
  assert.equal(assertCoverageSourceLineLimit(""), 1);
  assert.equal(assertCoverageSourceLineLimit("\n".repeat(MAX_COVERAGE_SOURCE_LINES - 1)), MAX_COVERAGE_SOURCE_LINES);
  assert.throws(
    () => assertCoverageSourceLineLimit("\n".repeat(MAX_COVERAGE_SOURCE_LINES)),
    { name: "RangeError", code: "ERR_COVERAGE_SOURCE_LINE_LIMIT" }
  );

  const source = await readFile(new URL("../scripts/measure-coverage.mjs", import.meta.url), "utf8");
  const measureFile = source.match(/function measureFile\(source, functions\) \{[\s\S]*?\n\}/)?.[0];
  assert.match(measureFile || "", /assertCoverageSourceLineLimit\(source\)/);
});
