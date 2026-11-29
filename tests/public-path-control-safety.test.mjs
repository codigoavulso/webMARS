import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../assets/js/app-modules/19-public-projects.js", import.meta.url), "utf8");
const window = { WebMarsModules: {} };
vm.runInNewContext(source, vm.createContext({ window }));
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
