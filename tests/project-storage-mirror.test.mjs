import assert from "node:assert/strict";
import test from "node:test";
import { createProjectStorage, createWorkspace } from "./helpers/projects.mjs";

test("authoritative project writes remain successful when a mirror throws synchronously", () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  const workspace = createWorkspace();
  const project = workspace.createDefaultProjectData({ name: "example", rootPath: "example.p" });
  const library = { projects: [project], activeRootPath: project.rootPath };
  const reports = [];
  const error = new Error("mirror unavailable");
  const fail = () => { throw error; };
  const api = createProjectStorage({
    getStorage: () => storage, getRepository: () => ({ saveProject: fail, mirrorLibrary: fail }),
    onMirrorError: issue => reports.push(issue), workspace
  });

  assert.equal(api.saveProjectData(project), true);
  assert.equal(api.saveProjectLibraryData(library), true);
  assert.equal(api.saveProjectAndLibraryData(project, library), true);
  assert.equal(api.loadProjectData().id, project.id);
  assert.equal(api.loadProjectLibraryData().projects[0].id, project.id);
  assert.deepEqual(reports, [error, error, error]);
});
