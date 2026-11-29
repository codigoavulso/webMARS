import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspace } from "./helpers/projects.mjs";

const workspace = createWorkspace();

test("project path normalization rejects oversized persisted paths before tree expansion", () => {
  const oversized = `a/${"b/".repeat(20_000)}file.s`;
  assert.equal(workspace.normalizeProjectPath(oversized, "safe.s"), "safe.s");
  assert.equal(workspace.normalizeProjectFolderPath(oversized, "safe-folder"), "safe-folder");
  assert.equal(JSON.stringify(workspace.normalizeProjectFolderPaths([oversized, "src/lib"], [])),
    JSON.stringify(["src", "src/lib"]));
  assert.equal(JSON.stringify(workspace.normalizeProjectFiles([{ path: oversized, source: "nop" }])), "[]");
});

test("project file and folder normalization caps entry counts at the import limit", () => {
  const files = Array.from({ length: 4_097 }, (_, index) => ({ path: `src/file-${index}.s`, source: "nop" }));
  const folders = Array.from({ length: 4_097 }, (_, index) => `empty-${index}`);
  assert.equal(workspace.normalizeProjectFiles(files).length, 4_096);
  assert.equal(workspace.normalizeProjectFolderPaths(folders, []).length, 4_096);
});
