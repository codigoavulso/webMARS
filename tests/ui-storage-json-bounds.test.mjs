import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../assets/js/app-modules/10-ui.js", import.meta.url), "utf8");
const parserStart = source.indexOf("function parseBoundedStorageJson(");
const parserEnd = source.indexOf("\n}\n", parserStart) + 2;
const layoutStart = source.indexOf("  function normalizeSavedLayoutSnapshot(");
const layoutEnd = source.indexOf("\n  function isNativeLayoutModeCompatible(", layoutStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart && layoutStart >= 0 && layoutEnd > layoutStart);

let parseCalls = 0;
const context = vm.createContext({
  MAX_SAVED_LAYOUT_WINDOWS: 256,
  JSON: { parse(value) { parseCalls += 1; return JSON.parse(value); } }
});
vm.runInContext(`${source.slice(parserStart, parserEnd)}\n${source.slice(layoutStart, layoutEnd)}\nglobalThis.parseBoundedStorageJson = parseBoundedStorageJson;\nglobalThis.normalizeSavedLayoutSnapshot = normalizeSavedLayoutSnapshot;`, context);

test("UI storage JSON is bounded before parsing and saved layouts cap restored windows", () => {
  assert.equal(context.parseBoundedStorageJson(" ".repeat(65), 64), null);
  assert.equal(parseCalls, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(context.parseBoundedStorageJson('{"version":1}', 64))), { version: 1 });
  assert.equal(parseCalls, 1);

  const snapshot = context.normalizeSavedLayoutSnapshot({ windows: Array.from({ length: 300 }, (_, index) => ({ id: String(index) })) });
  assert.equal(snapshot.windows.length, 256);

  assert.match(source, /parseBoundedStorageJson\(raw, MAX_LOCAL_LAYOUT_JSON_CHARS\)/);
  assert.match(source, /parseBoundedStorageJson\(rawPrefs, MAX_LOCAL_PREFERENCES_JSON_CHARS\)/);
});
