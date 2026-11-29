import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("release input opens do not block if a checked file is swapped for a FIFO", async () => {
  const scriptPath = new URL("../scripts/package-release.mjs", import.meta.url);
  const source = await readFile(scriptPath, "utf8");
  const start = source.indexOf("async function readReleaseInput(");
  const end = source.indexOf("\nasync function assertRegularDirectory", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const reader = source.slice(start, end);

  assert.match(reader, /constants\.O_NOFOLLOW\s*\|\|\s*0/);
  assert.match(reader, /constants\.O_NONBLOCK\s*\|\|\s*0/);
});
