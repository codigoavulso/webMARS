import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../assets/js/app-modules/19-public-projects.js", import.meta.url), "utf8");
const window = { WebMarsModules: {} };
const context = vm.createContext({ window });
vm.runInContext(source, context);
const projects = window.WebMarsModules.createPublicProjects({
  publicLibrary: {}, workspace: {}, classifyProjectFileContent: () => ({ ok: true }),
  resolveUniqueProjectName: value => value, maxProjectBytes: 1024, translateText: value => value
});

test("public project paths reject DEL and whitespace-padded path segments", () => {
  for (const path of ["src/name\u007f.s", "src/ main.s", " src/main.s", "src/main.s "]) {
    assert.equal(projects.validatePath(path), "", JSON.stringify(path));
  }
  assert.equal(projects.validatePath("src/main file.s"), "src/main file.s");
});

test("public project paths reject excessive input before trimming or splitting it", () => {
  vm.runInContext(`
    globalThis.longStringOperations = [];
    const originalTrim = String.prototype.trim;
    const originalSplit = String.prototype.split;
    String.prototype.trim = function (...args) {
      if (this.length > 256) longStringOperations.push("trim");
      return originalTrim.apply(this, args);
    };
    String.prototype.split = function (...args) {
      if (this.length > 256) longStringOperations.push("split");
      return originalSplit.apply(this, args);
    };
  `, context);

  assert.equal(projects.validatePath(`${"x/".repeat(128)}x`), "");
  assert.deepEqual(Array.from(context.longStringOperations), []);
});
