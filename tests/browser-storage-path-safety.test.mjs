import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/app-modules/18-runtime-browser-storage.js", import.meta.url), "utf8");
const pathFunctions = [
  source.match(/function normalizeOnlineSourceFolderPath\(path\) \{[\s\S]*?\n\}/)?.[0],
  source.match(/function normalizeOnlineSourcePath\(path\) \{[\s\S]*?\n\}/)?.[0]
];
assert.ok(pathFunctions.every(Boolean), "browser-storage path normalizers are available for focused tests");

test("browser-storage paths reject traversal, controls and pathological depth", () => {
  const context = vm.createContext({
    MAX_ONLINE_SOURCE_PATH_LENGTH: 1024,
    MAX_ONLINE_SOURCE_PATH_SEGMENTS: 64,
    normalizeFilename: (name) => String(name || "untitled.s")
  });
  vm.runInContext(`${pathFunctions.join("\n")}\nglobalThis.normalizePath = normalizeOnlineSourcePath;`, context);

  assert.equal(context.normalizePath("folder/sub/file.s"), "folder/sub/file.s");
  assert.equal(context.normalizePath("folder//./sub/file.s"), "folder/sub/file.s");
  assert.equal(context.normalizePath(""), "untitled.s");
  for (const invalid of [
    "../escape.s",
    "folder/../escape.s",
    "folder\\..\\escape.s",
    "folder/line\nbreak.s",
    `${Array.from({ length: 65 }, (_, index) => `d${index}`).join("/")}/file.s`,
    `${"x".repeat(1025)}.s`
  ]) {
    assert.equal(context.normalizePath(invalid), "", invalid);
  }
});
