import assert from "node:assert/strict";
import test from "node:test";
import { validateImportedProject } from "./helpers/projects.mjs";

test("project imports bound names and reject ambiguous or traversing root paths", () => {
  const project = { files: [{ path: "main.s", source: "nop" }] };
  for (const invalid of [
    { name: "x".repeat(1025) },
    { rootPath: "x".repeat(1025) },
    { rootPath: "../outside.p" },
    { rootPath: "course/../outside.p" },
    { rootPath: "course//project.p" },
    { rootPath: "/absolute/project.p" },
    { rootPath: "course/ project.p" },
    { name: "bad\u007fname" }
  ]) {
    assert.throws(() => validateImportedProject({ ...project, ...invalid }), /Failed to load file/);
  }

  assert.doesNotThrow(() => validateImportedProject({
    ...project,
    name: "Course project",
    rootPath: "course/Week 1/project.p"
  }));
});
