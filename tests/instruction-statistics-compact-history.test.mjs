import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/instruction-statistics.js", import.meta.url), "utf8");
const helperStart = source.indexOf("  function undoInstructionStatisticsCount(");
const helperEnd = source.indexOf("\n\n  // Original MARS tool", helperStart);
assert.notEqual(helperStart, -1, "instruction statistics should undo counters from compact deltas");
assert.notEqual(helperEnd, -1);
const helperSource = source.slice(helperStart, helperEnd);

test("instruction statistics history stores only the affected category and reverses it", () => {
  assert.match(source, /history\.record\(step, \{ category \}\)/);
  assert.match(source, /undoInstructionStatisticsCount\(total, counters, delta\.category\)/);
  assert.doesNotMatch(source, /counters:\s*\{\s*\.\.\.counters\s*\}/,
    "each instruction must not copy the full category counter object");

  const context = vm.createContext({});
  vm.runInContext(`${helperSource}\nglobalThis.undoInstructionStatisticsCount = undoInstructionStatisticsCount;`, context);
  const counters = { ALU: 0, Jump: 0, Branch: 0, Memory: 0, Other: 0 };
  let total = 0;
  const categories = ["ALU", "ALU", "Jump", "Memory", "Other"];
  for (const category of categories) {
    counters[category] += 1;
    total += 1;
  }
  for (const category of [...categories].reverse()) {
    total = context.undoInstructionStatisticsCount(total, counters, category);
  }
  assert.equal(total, 0);
  assert.deepEqual(counters, { ALU: 0, Jump: 0, Branch: 0, Memory: 0, Other: 0 });
  assert.equal(context.undoInstructionStatisticsCount(total, counters, "unknown"), total,
    "an invalid stored category must not corrupt aggregate totals");
});
