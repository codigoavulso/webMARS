import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { FunctionCoverageProfiles } from "../scripts/measure-coverage.mjs";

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

test("coverage preserves detailed function profiles independently of file order and block overlap", () => {
  const range = (startOffset, endOffset, count) => ({ startOffset, endOffset, count });
  const fn = (functionName, ...ranges) => ({ functionName, isBlockCoverage: true, ranges });
  const first = fn("run", range(0, 40, 1), range(10, 20, 0), range(25, 30, 1));
  const second = fn("run", range(0, 40, 1), range(10, 20, 0), range(25, 30, 2));
  // Positive counts at index 1 belong to a different interval. Crediting
  // them to [10,20) would overstate coverage in the selected layout.
  const overlapping = fn("run", range(0, 40, 1), range(15, 22, 1), range(29, 35, 0));
  const coarse = fn("run", range(0, 40, 10));
  const helper = fn("helper", range(50, 60, 1));
  const moreDetail = fn("helper", range(50, 60, 1), range(52, 54, 0));
  const alternative = fn("other", range(70, 80, 1));
  const leftBranch = fn("both", range(80, 95, 1), range(81, 83, 1), range(88, 89, 0));
  const rightBranch = fn("both", range(80, 95, 1), range(81, 83, 0), range(88, 89, 1));
  const runs = [[coarse, helper], [leftBranch, first, moreDetail], [overlapping, alternative], [second, rightBranch]];
  const expected = [
    fn("run", range(0, 40, 2), range(10, 20, 0), range(25, 30, 3)),
    moreDetail,
    alternative,
    fn("both", range(80, 95, 2), range(81, 83, 1), range(88, 89, 1))
  ];
  for (const order of [runs, [...runs].reverse(), [runs[2], runs[3], runs[0], runs[1]]]) {
    const profiles = new FunctionCoverageProfiles();
    for (const functions of order) profiles.add(functions);
    assert.deepEqual(profiles.functions(), expected);
  }
});
