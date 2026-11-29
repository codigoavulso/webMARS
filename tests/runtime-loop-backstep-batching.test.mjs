import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("run loop batches backstep-estimate updates between instruction snapshots", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("function runLoopTick() {");
  const end = source.indexOf("\nfunction togglePreference(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const runLoop = source.slice(start, end);

  assert.doesNotMatch(runLoop, /incrementBackstepEstimate\(1\)/);
  assert.match(runLoop, /deferredBackstepEstimateIncrements \+= 1;/);
  assert.match(runLoop, /if \(deferredBackstepEstimateIncrements > 0\) \{\s*incrementBackstepEstimate\(deferredBackstepEstimateIncrements\);\s*deferredBackstepEstimateIncrements = 0;\s*\}\s*syncSnapshot\(engine\.getSnapshot/);
  assert.match(runLoop, /if \(deferredBackstepEstimateIncrements > 0\) \{\s*incrementBackstepEstimate\(deferredBackstepEstimateIncrements\);\s*deferredBackstepEstimateIncrements = 0;\s*\}\s*if \(toolRuntimeEvents/);
});
