import { createCloudProjects, createProjectSync, createWorkspace } from "./helpers/projects.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadScripts } from "./helpers/engines.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimePath = resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js");

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("cloud sync detects unsynced empty folders and empty projects with no cloud copy", () => {
  const { buildProjectCloudSyncSummary: compare } = createCloudProjects(createWorkspace());
  const project = { files: [{ path: "main.s", source: "nop" }], folderPaths: ["empty"] };
  const remote = { files: [{ path: "main.s", source: "nop" }], folderPaths: [] };
  assert.notEqual(compare(project, remote).projectTone, "green");
  assert.notEqual(compare(remote, project).projectTone, "green");
  assert.notEqual(compare({ files: [], folderPaths: ["empty"] }, { files: [], folderPaths: [] }).projectTone, "green");
  assert.equal(compare({ files: [], folderPaths: [] }, null).projectTone, "red");
  assert.equal(compare(project, project).projectTone, "green");
});

test("legacy cloud file maps round-trip through the current project envelope", () => {
  const cloud = createCloudProjects(createWorkspace());
  const project = cloud.deserializeProjectFromCloudDocument({
    name: "lab", files: { "src/one.s": "nop", "src/two.s": "syscall" },
    activeFile: "src/two.s", updatedAt: "2025-01-02T00:00:00Z"
  }, "lab.p");
  assert.equal(project.rootPath, "lab.p");
  assert.equal(project.activeFileId, project.files[1].id);
  assert.equal(project.files[1].savedSource, "syscall");
  assert.equal(project.files[1].updatedAt, Date.parse("2025-01-02T00:00:00Z"));
  assert.deepEqual(Array.from(project.folderPaths), ["src"]);
  const envelope = cloud.serializeProjectForCloud(project);
  assert.equal(envelope.kind, "webmars-project");
  assert.equal(envelope.version, 1);
  assert.deepEqual(cloud.deserializeProjectFromCloudDocument(envelope), project);
});

test("legacy cloud file maps stop at the project limit without reading overflow values", () => {
  const cloud = createCloudProjects(createWorkspace());
  const files = {};
  for (let index = 0; index < 4096; index += 1) files[`file-${index}.s`] = "nop";
  let overflowRead = false;
  Object.defineProperty(files, "overflow.s", {
    enumerable: true,
    get() { overflowRead = true; throw new Error("read beyond the project file limit"); }
  });

  const project = cloud.deserializeProjectFromCloudDocument({ name: "bounded", files });
  assert.equal(project.files.length, 4096);
  assert.equal(overflowRead, false);
});

test("the cached cloud document and its version token change together", () => {
  const cloud = createCloudProjects(createWorkspace());
  const project = { id: "lab", rootPath: "Lab.p", files: [{ path: "main.s", source: "nop" }] };
  cloud.setCloudProjectSyncDocument("Lab.p", project, "rev1");
  assert.equal(cloud.getCloudProjectVersionToken("lab.p"), "rev1");
  assert.equal(cloud.getCloudProjectSyncDocument("LAB.P").id, "lab");
  assert.equal(cloud.describeDocuments()[0].fileCount, 1);
  cloud.setCloudProjectSyncDocument("LAB.P", project);
  assert.equal(cloud.size, 1);
  assert.equal(cloud.getCloudProjectVersionToken("lab.p"), "");
  cloud.clearCloudProjectSyncDocuments();
  assert.equal(cloud.getCloudProjectSyncDocument("lab.p"), null);
  assert.equal(cloud.size, 0);
});

function project(rootPath, source) {
  return { id: rootPath, rootPath, files: [{ path: "src/main.s", source }] };
}

const local = project("Example.p", "local code");
const remote = { id: 1, name: "EXAMPLE.P", etag: "reviewed", project: project("EXAMPLE.P", "cloud code") };

test("cancelling a conflict or disabling its dialog preserves both copies", async () => {
  for (const interactive of [true, false]) {
    let prompts = 0;
    const { sync, documents } = createProjectSync({
      client: { loadCloudProject: async () => remote, cloudRequestJson() { assert.fail("Unexpected write"); } },
      resolveCloudProjectConflict: async () => { prompts++; return null; }
    });
    const byName = documents.chooseLatestRemoteProjectByName([remote]);
    await assert.rejects(sync.saveProjectToCloud(local, byName, { interactive }), error => (
      error.status === 412 && error.payload.code === "stale_version" && error.payload.project === remote
    ));
    assert.equal(documents.size, 0);
    assert.equal(prompts, interactive ? 1 : 0);
  }
});

test("Cloud recycling sends the selected item's version", async () => {
  const source = await readFile(runtimePath, "utf8");
  const request = source.match(/^async function requestProjectManagerCloudJson\([\s\S]*?\n\}/m)[0];
  const action = source.match(/^  async action\(action, item\) \{[\s\S]*?\n  \}/m)[0];
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-cloud-client.js"]);
  const scope = {};
  const calls = [];
  const context = vm.createContext({
    projectManagerCloudScope: scope, DOMException,
    cloudProjectPath: WebMarsModules.cloudClient.cloudProjectPath,
    translateText: String, requestConfirmDialog: async () => true,
    async cloudRequestJson(path, options) {
      calls.push([path, options.method, options.headers["If-Match"]]);
    }
  });
  const bridge = vm.runInContext(request + "\n({" + action + "})", context);
  const item = { location: "cloud", cloudScope: scope, source: { id: 7, etag: "reviewed" } };
  assert.equal(await bridge.action("delete", item), true);
  context.projectManagerCloudScope = {};
  assert.equal(await bridge.action("delete", item), false);
  assert.deepEqual(calls, [["/v2/projects/7/trash", "POST", "reviewed"]]);
  assert.doesNotMatch(source, /function deleteCloudProjectsByName\(/);
});

test("conflict choices commit in order and use the same version the user reviewed", async () => {
  for (const choice of ["both", "local", "cloud"]) {
    const events = [];
    const { sync, documents } = createProjectSync({
      client: {
        loadCloudProject: async () => remote,
        async cloudRequestJson(path, options) {
          events.push(options.method);
          assert.equal(path, choice === "both" ? "/projects" : "/projects/1");
          assert.equal(options.headers?.["If-Match"], choice === "both" ? undefined : "reviewed");
          assert.equal(options.body.name, choice === "both" ? "separate-copy.p" : "Example.p");
          assert.equal(options.body.project.project.files[0].source, "local code");
          return { project: { ...remote, name: options.body.name, project: options.body.project, etag: "committed" } };
        }
      },
      resolveCloudProjectConflict: async () => ({ ok: true, value: { choice, newName: "separate-copy" } }),
      upsertProjectInLibrary(copy) { events.push("save-local-copy"); assert.equal(copy.rootPath, "separate-copy.p"); return copy; },
      importCloudProjectRecord(record, options) {
        events.push("import-reviewed"); assert.equal(record, remote); assert.equal(options.open, false);
        assert.equal(options.rootPath, local.rootPath);
        return record.project;
      }
    });
    const result = await sync.saveProjectToCloud(local, documents.chooseLatestRemoteProjectByName([remote]));
    assert.deepEqual(events, choice === "both" ? ["save-local-copy", "POST", "import-reviewed"] : choice === "local" ? ["PUT"] : ["import-reviewed"]);
    assert.equal(result.created, choice === "both");
    assert.equal(documents.getCloudProjectVersionToken("EXAMPLE.P"), choice === "local" ? "committed" : "reviewed");
    if (choice === "both") assert.equal(documents.getCloudProjectVersionToken("separate-copy.p"), "committed");
    if (choice === "cloud") assert.equal(result.direction, "pull");
  }
});

test("a project replaced under the same name while reviewing cannot be overwritten", async () => {
  let current = local;
  let reviews = 0;
  const { sync, documents } = createProjectSync({
    getLocalProject: () => current,
    client: { loadCloudProject: async () => remote, cloudRequestJson() { assert.fail("Unexpected upload"); } },
    resolveCloudProjectConflict: async () => {
      reviews++;
      current = { ...local, id: "replacement" };
      return { ok: true, value: { choice: "both", newName: "copy" } };
    },
    upsertProjectInLibrary() { assert.fail("Unexpected local copy"); },
    importCloudProjectRecord() { assert.fail("Unexpected replacement"); }
  });
  await assert.rejects(sync.saveProjectToCloud(local, documents.chooseLatestRemoteProjectByName([remote])),
    error => error.name === "AbortError");
  assert.equal(reviews, 1);
  assert.equal(documents.size, 0);
});

test("a failed local save, missing version or rejected write cannot commit a conflict resolution", async () => {
  for (const failure of ["local quota", "missing token", "concurrent write"]) {
    const attempted = [];
    const record = failure === "missing token" ? { ...remote, etag: "" } : remote;
    const { sync, documents } = createProjectSync({
      client: {
        loadCloudProject: async () => record,
        async cloudRequestJson(path, options) {
          attempted.push(options.method);
          throw Object.assign(new Error("stale"), { status: 412 });
        }
      },
      resolveCloudProjectConflict: async () => ({ ok: true, value: { choice: failure === "local quota" ? "both" : "local", newName: "copy" } }),
      upsertProjectInLibrary: () => null, importCloudProjectRecord() { assert.fail("Must not replace the local original"); }
    });
    await assert.rejects(sync.saveProjectToCloud(local, documents.chooseLatestRemoteProjectByName([record])),
      failure === "missing token" ? /version token/ : failure === "local quota" ? /saved locally/ : /stale/);
    assert.deepEqual(attempted, failure === "concurrent write" ? ["PUT"] : []);
    assert.equal(documents.size, 0);
  }
});

test("conflict dialog defaults to keeping both and rejects duplicate names", async () => {
  const source = await readFile(runtimePath, "utf8");
  const resolver = source.match(/async function resolveCloudProjectConflict\([\s\S]*?\n\}/)[0];
  const { normalizeProjectRootKey, normalizeProjectRootPath } = createWorkspace();
  let form;
  const context = vm.createContext({
    translateText: value => value, runDialogForm: async options => { form = options; return null; },
    listCloudProjects: async () => [{ name: "Taken" }],
    normalizeProjectRootKey, normalizeProjectRootPath, findProjectInLibrary: name => name === "local.p",
    local: { rootPath: "example", files: [{ path: "main.s", source: "local code" }] },
    remote: { rootPath: "example", files: [{ path: "main.s", source: "remote code" }] }
  });
  await vm.runInContext(`${resolver}; resolveCloudProjectConflict(local, remote)`, context);
  assert.equal(form.sections[0].fields[0].readOnly, true);
  assert.match(form.sections[0].fields[0].value, /local code/);
  assert.match(form.sections[1].fields[0].value, /remote code/);
  assert.equal(form.sections[2].fields[0].value, "both");
  for (const newName of ["", "TAKEN", "Taken.p", "local", "local.p", "folder/name"]) {
    const result = await form.beforeResolve({ choice: "both", newName }, { setMessage() {} });
    assert.equal(result.close, false);
  }
  assert.equal((await form.beforeResolve({ choice: "both", newName: "fresh" }, {})).close, true);
});

test("status refresh uses supplied documents and fetches only missing ones", async () => {
  const requested = [];
  const { sync, documents } = createProjectSync({
    getLocalProjects: () => [local, project("second.p", "code")],
    client: {
      listCloudProjects: async () => [remote, { id: 2, name: "second.p" }],
      loadCloudProject: async id => { requested.push(id); return { project: project("second.p", "code"), etag: "v2" }; }
    }
  });
  assert.equal((await sync.refreshCloudProjectSyncDocuments()).count, 2);
  assert.deepEqual(requested, [2]);
  assert.equal(documents.getCloudProjectVersionToken("example.p"), "reviewed");
  assert.equal(documents.getCloudProjectVersionToken("SECOND.P"), "v2");
});

test("status refresh from a previous session cannot replace the cache for the same user", async () => {
  let epoch = 1;
  const owner = { id: 7 };
  const requests = [];
  const { sync, documents } = createProjectSync({
    getUser: () => owner,
    getSessionEpoch: () => epoch,
    getLocalProjects: () => [local],
    client: { listCloudProjects: () => new Promise(resolve => requests.push(resolve)) }
  });
  const prior = sync.refreshCloudProjectSyncDocuments();
  epoch++;
  const current = sync.refreshCloudProjectSyncDocuments();
  assert.equal(requests.length, 2);
  requests[1]([{ ...remote, etag: "current" }]);
  assert.equal((await current).ok, true);
  requests[0]([{ ...remote, etag: "obsolete" }]);
  assert.equal((await prior).ok, false);
  assert.equal(documents.getCloudProjectVersionToken("example.p"), "current");
});

test("rename requires authentication and a version, and updates the cached identity after confirmation", async () => {
  let authenticated = false, token = "";
  const calls = [];
  const { sync, documents } = createProjectSync({
    isAuthenticated: () => authenticated,
    client: {
      listCloudProjects: async () => { calls.push("list"); return [{ ...remote, etag: "" }]; },
      loadCloudProject: async () => { calls.push("read"); return { ...remote, etag: token }; },
      async cloudRequestJson(path, options) {
        calls.push("update");
        assert.equal(path, "/projects/1");
        assert.equal(options.method, "PUT");
        assert.equal(options.headers["If-Match"], "current");
        assert.deepEqual({ ...options.body }, { name: "new.p" });
        return { project: { project: project("new.p", "code"), etag: "renamed" } };
      }
    }
  });
  assert.equal(await sync.renameCloudProjectByName("example.p", "new.p"), false);
  assert.deepEqual(calls, []);
  documents.setCloudProjectSyncDocument("example.p", remote.project);
  authenticated = true;
  assert.equal(await sync.renameCloudProjectByName("example.p", "new.p"), false);
  assert.ok(documents.getCloudProjectSyncDocument("example.p"));
  assert.deepEqual(calls, ["list", "read"]);
  token = "current";
  assert.equal(await sync.renameCloudProjectByName("example.p", "new.p"), true);
  assert.equal(documents.getCloudProjectSyncDocument("example.p"), null);
  assert.equal(documents.getCloudProjectVersionToken("new.p"), "renamed");
});

test("rename cannot send a write or update the cache after the Cloud session changes", async () => {
  const scenarios = {
    list: ["list"],
    read: ["list", "read"],
    write: ["list", "read", "write"],
    "write error": ["list", "read", "write error"]
  };
  for (const [pendingStep, expectedCalls] of Object.entries(scenarios)) {
    const waiting = deferred(), resume = deferred();
    const calls = [], messages = [];
    let epoch = 1;
    const renamed = { project: { project: project("new.p", "previous account code"), etag: "renamed" } };
    const list = [{ ...remote, etag: "" }];
    const complete = async (step, result) => {
      calls.push(step);
      if (pendingStep === step) {
        waiting.resolve();
        await resume.promise;
      }
      if (step === "write error") throw new Error("Previous account request failed.");
      return result;
    };
    const { sync, documents } = createProjectSync({
      getSessionEpoch: () => epoch,
      postMarsMessage: message => messages.push(message),
      client: {
        listCloudProjects: () => complete("list", list),
        loadCloudProject: () => complete("read", remote),
        cloudRequestJson: () => complete(pendingStep === "write error" ? "write error" : "write", renamed)
      }
    });
    const rename = sync.renameCloudProjectByName("example.p", "new.p");
    await waiting.promise;
    epoch++;
    documents.setCloudProjectSyncDocument("example.p", project("example.p", "current account code"), "current");
    resume.resolve();

    assert.equal(await rename, false, pendingStep);
    assert.deepEqual(calls, expectedCalls);
    assert.equal(documents.getCloudProjectVersionToken("example.p"), "current");
    assert.equal(documents.getCloudProjectSyncDocument("new.p"), null);
    assert.deepEqual(messages, []);
  }
});

test("bulk sync accounts for uploads, downloads, unchanged files, conflicts and deleted local projects", async () => {
  const writes = [], imports = [];
  const unchanged = { id: 2, name: "same.p", project: project("same.p", "same"), etag: "v2" };
  const fresh = { id: 3, name: "other.p", project: project("other.p", "new") };
  const deleted = { id: 4, name: "deleted.p" };
  const { sync, documents } = createProjectSync({
    getLocalProjects: () => [null, local, project("new.p", "new"), unchanged.project],
    isLocallyDeleted: name => name === "deleted.p",
    resolveCloudProjectConflict: async () => null,
    importCloudProjectRecord: record => { imports.push(record.id); return record.project; },
    client: {
      listCloudProjects: async () => [remote, unchanged, fresh, deleted],
      loadCloudProject: async id => [remote, unchanged].find(record => record.id === id),
      cloudRequestJson: async (path, options) => { writes.push([path, options.method]); return { project: { project: options.body.project } }; }
    }
  });
  assert.deepEqual({ ...await sync.reconcileProjectLibrary() }, { uploaded: 1, downloaded: 1, skipped: 3, conflicted: 1 });
  assert.deepEqual(writes, [["/projects", "POST"]]);
  assert.deepEqual(imports, [3]);
  assert.equal(documents.getCloudProjectVersionToken("example.p"), "reviewed");
});

test("bulk sync protects a local project imported while either cloud request is pending", async () => {
  for (const pendingRequest of ["list", "document"]) {
    const localProject = project("Fresh.p", "newly imported local work");
    const remoteRecord = { id: 6, name: "FRESH.P", project: project("FRESH.P", "older cloud copy"), etag: "older" };
    let localProjects = [];
    const list = deferred();
    const document = deferred();
    const loadingDocument = deferred();
    const { sync, documents } = createProjectSync({
      getLocalProjects: () => localProjects,
      getLocalProject: pendingRequest === "document"
        ? rootPath => localProjects.find(entry => entry.rootPath.toLowerCase() === rootPath.toLowerCase())
        : undefined,
      isLocallyDeleted: () => false,
      importCloudProjectRecord() { assert.fail("Bulk sync would overwrite a newly imported project"); },
      client: {
        listCloudProjects: () => list.promise,
        loadCloudProject(id) {
          assert.equal(id, remoteRecord.id);
          loadingDocument.resolve();
          return document.promise;
        }
      }
    });

    const reconciliation = sync.reconcileProjectLibrary();
    if (pendingRequest === "document") {
      // A name in the catalogue can differ from the document's actual import path.
      list.resolve([{ id: remoteRecord.id, name: "Catalogue-name.p" }]);
      await loadingDocument.promise;
    }
    localProjects = [localProject];
    if (pendingRequest === "list") list.resolve([remoteRecord]);
    else document.resolve(remoteRecord);

    assert.deepEqual({ ...await reconciliation }, { uploaded: 0, downloaded: 0, skipped: 0, conflicted: 1 });
    assert.equal(localProjects[0].files[0].source, "newly imported local work");
    assert.equal(documents.getCloudProjectSyncDocument("fresh.p").files[0].source, "older cloud copy");
    assert.equal(documents.getCloudProjectVersionToken("Fresh.p"), "older");
  }
});

test("bulk sync rechecks local deletion and the current session after fetching a document", async () => {
  for (const change of ["delete", "sign-out"]) {
    const loading = deferred();
    const document = deferred();
    let deleted = false;
    let epoch = 1;
    const { sync } = createProjectSync({
      getLocalProjects: () => [],
      getSessionEpoch: () => epoch,
      isLocallyDeleted: name => deleted && name === remote.name,
      importCloudProjectRecord() { assert.fail("Stale cloud document was imported"); },
      client: {
        listCloudProjects: async () => [{ id: remote.id, name: remote.name }],
        loadCloudProject() { loading.resolve(); return document.promise; }
      }
    });
    const reconciliation = sync.reconcileProjectLibrary();
    await loading.promise;
    if (change === "delete") deleted = true;
    else epoch += 1;
    document.resolve(remote);
    if (change === "delete") {
      assert.deepEqual({ ...await reconciliation }, { uploaded: 0, downloaded: 0, skipped: 1, conflicted: 0 });
    } else {
      await assert.rejects(reconciliation, { name: "AbortError" });
    }
  }
});

test("cloud project identity follows the client's case-insensitive project keys", () => {
  const { chooseLatestRemoteProjectByName } = createCloudProjects(createWorkspace());
  const older = { name: "EXAMPLE.P", updatedAt: 100 };
  const newer = { name: "example.p", updatedAt: 200 };
  const projects = chooseLatestRemoteProjectByName([newer, older, { name: "" }]);
  assert.equal(projects.size, 1);
  assert.equal(projects.get("example.p"), newer);
});

test("the Cloud Save command uploads the active project", async () => {
  const source = await readFile(runtimePath, "utf8");
  assert.match(
    source,
    /async cloudSaveProject\(\) \{\s*return saveActiveProjectToCloud\(\);\s*\}/,
    "Cloud > Save Project must not call the local-only workspace save command"
  );
});

test("cloud conflict choice 'both' rolls back the local copy if POST fails", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/19-cloud-project-sync.js", import.meta.url), "utf8");
  assert.match(source, /catch\s*\(error\)\s*\{\s*if\s*\(typeof removeProjectFromLibrary === "function"\)\s*\{\s*try\s*\{\s*removeProjectFromLibrary\(rootPath\);/);
  const runtimeSource = await readFile(runtimePath, "utf8");
  assert.match(runtimeSource, /upsertProjectInLibrary,\s*removeProjectFromLibrary,\s*importCloudProjectRecord/);
});
