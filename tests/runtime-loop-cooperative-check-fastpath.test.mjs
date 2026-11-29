import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("run loop uses a countdown instead of modulo for cooperative time checks", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("function runLoopTick() {");
  const end = source.indexOf("\nfunction togglePreference(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const runLoop = source.slice(start, end);

  assert.match(runLoop, /let stepsUntilCooperativeCheck = cooperativeCheckInterval;/);
  assert.match(runLoop, /stepsUntilCooperativeCheck -= 1;\s*if \(stepsUntilCooperativeCheck === 0\) \{\s*stepsUntilCooperativeCheck = cooperativeCheckInterval;\s*if \(\(performance\.now\(\) - loopStart\) >= timeBudgetMs\) \{\s*break;/);
  assert.doesNotMatch(runLoop, /\(\(i \+ 1\) % cooperativeCheckInterval\)/);
});
