import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspace } from "./helpers/projects.mjs";

const workspace = createWorkspace();

test("project virtual paths resolve dot segments without escaping their root", () => {
  assert.equal(workspace.normalizeProjectRootPath("../outside.p", "safe"), "outside.p");
  assert.equal(workspace.normalizeProjectRootPath("group/../../outside", "safe"), "outside.p");
  assert.equal(workspace.normalizeProjectRootPath("group/./project.p", "safe"), "group/project.p");
  assert.equal(workspace.normalizeProjectRootPath("C:outside.p", "safe"), "safe.p");
  assert.equal(workspace.normalizeProjectRootPath("x".repeat(10_000), "safe"), "safe.p");
  assert.equal(workspace.normalizeProjectData({ name: "x".repeat(1_000_000) }).name.length, 1024);
  assert.equal(workspace.normalizeProjectPath("../secret.s"), "secret.s");
  assert.equal(workspace.normalizeProjectPath("src/../../secret.s"), "secret.s");
  assert.equal(workspace.normalizeProjectPath("./src/./main.s"), "src/main.s");
  assert.equal(workspace.normalizeProjectPath(`${"a/../".repeat(10_000)}secret.s`, "safe.s"), "safe.s");
  assert.equal(workspace.normalizeProjectFolderPath("../outside"), "outside");
  assert.equal(workspace.normalizeProjectFolderPath("src/../../outside"), "outside");

  const files = workspace.normalizeProjectFiles([
    { id: "escaped", path: "../outside/main.s", source: "nop" }
  ]);
  assert.equal(files[0]?.path, "outside/main.s");
  assert.equal(workspace.isPathInsideFolder("../outside/main.s", "outside"), true);
  assert.equal(workspace.isPathInsideFolder("../outside/main.s", ".."), false);
});
