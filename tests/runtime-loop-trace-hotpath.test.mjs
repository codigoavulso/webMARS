import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("run loop handles traced step results directly without a per-step wrapper", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  assert.match(source, /result = engine\.step\(RUN_STEP_OPTIONS_TRACED\);\s*if \(result\?\.runtimeEvent\) \(toolRuntimeEvents \?\?= \[\]\)\.push\(result\.runtimeEvent\);/);
  assert.doesNotMatch(source, /executeRunStepWithRuntimeEvent/);
});
