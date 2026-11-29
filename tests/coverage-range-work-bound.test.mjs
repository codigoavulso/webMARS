import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("coverage range reduction bounds range count and byte work", async () => {
  const source = await readFile(new URL("../scripts/measure-coverage.mjs", import.meta.url), "utf8");
  const start = source.indexOf("function buildByteCoverage(");
  const end = source.indexOf("\n}\n\n// Comments and blank lines", start) + 2;
  assert.ok(start >= 0 && end > start, "coverage reducer is available for a focused test");
  assert.match(source, /MAX_COVERAGE_RANGE_COUNT\s*=\s*250_000/);
  assert.match(source, /MAX_COVERAGE_RANGE_BYTE_WORK\s*=\s*64\s*\*\s*1024\s*\*\s*1024/);

  const context = vm.createContext({
    MAX_COVERAGE_RANGE_COUNT: 250_000,
    MAX_COVERAGE_RANGE_BYTE_WORK: 64 * 1024 * 1024
  });
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.buildByteCoverage = buildByteCoverage;`, context);

  const fullRange = { startOffset: 0, endOffset: 8, count: 1 };
  assert.throws(
    () => context.buildByteCoverage(8, [{ ranges: [fullRange, fullRange] }], 8, 10),
    /range-work limit/
  );
  assert.throws(
    () => context.buildByteCoverage(0, [{ ranges: [fullRange, fullRange] }], 100, 1),
    /range count limit/
  );
});
