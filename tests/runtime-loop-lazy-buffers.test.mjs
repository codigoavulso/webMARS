import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("run loop allocates output and trace buffers only when it has entries", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");

  assert.match(source, /let runOutputMessages = null;/);
  assert.match(source, /\(runOutputMessages \?\?= \[\]\)\.push\(\{ text: result\.message, translate: false \}\);/);
  assert.match(source, /let toolRuntimeEvents = null;/);
  assert.match(source, /if \(result\?\.runtimeEvent\) \(toolRuntimeEvents \?\?= \[\]\)\.push\(result\.runtimeEvent\);/);
  assert.match(source, /if \(toolRuntimeEvents\?\.length && typeof toolManager\.onRuntimeEventBatch/);
  assert.doesNotMatch(source, /const (?:runOutputMessages|toolRuntimeEvents) = \[\];/);
});
