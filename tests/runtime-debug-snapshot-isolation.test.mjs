import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("public runtime debug snapshots cannot request the live memory Map", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("window.WebMarsRuntimeDebug = {");
  const end = source.indexOf("\n  };", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const debugApi = source.slice(start, end);

  assert.match(
    debugApi,
    /getSnapshot\(options = \{\}\)\s*\{\s*return engine\.getSnapshot\(\{\s*\.\.\.options,\s*shareMemoryWords:\s*false\s*\}\);\s*\}/
  );
});
