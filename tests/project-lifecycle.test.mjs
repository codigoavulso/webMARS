import { createCloudProjects, createProjectStorage, createWorkspace, validateImportedProject } from "./helpers/projects.mjs";
import { loadScripts } from "./helpers/engines.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile, mkdtemp, writeFile, symlink, unlink, rm } from "node:fs/promises";
import { resolve, join, sep } from "node:path";
import { tmpdir } from "node:os";
import { IDBFactory } from "fake-indexeddb";
import { resolvePublicFile, resolveRequestPath } from "../scripts/serve.mjs";
import { reportStartupFailure } from "../assets/js/startup.mjs";

const projectRoot = resolve(import.meta.dirname, "..");
const runtime = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
const manager = await readFile(resolve(projectRoot, "assets/js/app-modules/21-project-manager.js"), "utf8");
const repository = await readFile(resolve(projectRoot, "assets/js/app-modules/20-project-repository.js"), "utf8");
const { WebMarsModules } = await loadScripts([
  "assets/js/app-modules/19-cloud-client.js",
  "assets/js/app-modules/19-public-library.js"
]);
const LIBRARY = "mars45-web-project-library-v1", ACTIVE = "mars45-web-project-v1", TRASH = "webmars-project-trash-v1";
const sample = (name = "test") => ({ id: name, rootPath: `${name}.p`, name, files: [{ path: "main.s", source: "nop" }] });
const fn = (source, name, indent = "") => {
  const match = source.match(new RegExp(`^${indent}(?:async )?function ${name}\\([\\s\\S]*?^${indent}\\}`, "m"));
  assert.ok(match, name);
  return match[0];
};

class Storage {
  values = new Map();
  failKey = "";
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { if (this.failKey === key) throw new Error("QuotaExceededError"); this.values.set(key, String(value)); }
  removeItem(key) { if (this.failKey === key) throw new Error("QuotaExceededError"); this.values.delete(key); }
}

async function setup(indexedDB = new IDBFactory()) {
  const localStorage = new Storage();
  const project = sample();
  const library = { version: 1, activeRootPath: project.rootPath, projects: [project] };
  localStorage.setItem(LIBRARY, JSON.stringify(library));
  localStorage.setItem(ACTIVE, JSON.stringify(project));
  localStorage.setItem(TRASH, "[]");
  const window = { localStorage, indexedDB: indexedDB ?? undefined };
  vm.runInNewContext(repository, { window, console });
  const repo = window.WebMarsProjectRepository;
  const db = await repo.ready;
  const context = vm.createContext({
    window, console, projectLibraryState: library, PROJECT_LIBRARY_STORAGE_KEY: LIBRARY, PROJECT_STORAGE_KEY: ACTIVE,
    PROJECT_TRASH_STORAGE_KEY: TRASH,
    normalizeProjectLibraryData: value => value, normalizeProjectRootPath: value => value,
    setCloudProjectSyncDocument() {}, deleteCloudProjectsByName() { throw new Error("Remote deletion must never happen"); }
  });
  const workspace = createWorkspace();
  Object.assign(context, createProjectStorage({
    getStorage: () => localStorage, getRepository: () => repo, onMirrorError: console.warn, workspace
  }), { normalizeProjectRootKey: workspace.normalizeProjectRootKey });
  for (const name of ["parseLocalProjectTrash", "hydrateLocalProjectTrash", "removeProjectFromLibrary"]) {
    vm.runInContext(fn(runtime, name), context);
  }
  return { localStorage, project, library, window, repo, db, context };
}

async function readStore(db, name) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, "readonly"), req = tx.objectStore(name).getAll();
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

test("project normalization and Cloud serialization keep only portable preferences", () => {
  const workspace = createWorkspace();
  const { serializeProjectForCloud, deserializeProjectFromCloudDocument } = createCloudProjects(workspace);
  const settings = Object.freeze({ cloudApiBase: "https://instance.example.test/api", delayedBranching: true });
  const legacyProject = { ...sample(), settings };
  for (const project of [
    workspace.normalizeProjectData(legacyProject),
    workspace.createDefaultProjectData({ settings }),
    serializeProjectForCloud(legacyProject).project,
    deserializeProjectFromCloudDocument({ kind: "webmars-project", project: legacyProject })
  ]) {
    assert.equal(Object.hasOwn(project.settings, "cloudApiBase"), false);
    assert.equal(project.settings.delayedBranching, true);
  }
  assert.equal(Object.hasOwn(settings, "cloudApiBase"), true);
});

test("IndexedDB project root keys use locale-independent casing", () => {
  const window = {};
  const context = vm.createContext({ window });
  vm.runInContext('String.prototype.toLocaleLowerCase = function () { return String(this).replace(/I/g, "ı").toLowerCase(); };', context);
  vm.runInContext(repository, context);
  assert.equal(window.WebMarsProjectRepository.projectRoot({ rootPath: "I.p" }), "i.p");
  assert.equal(window.WebMarsProjectRepository.projectRoot({ rootPath: "ı.p" }), "ı.p");
});

test("disk project import validates the descriptor and preserves existing projects", async () => {
  const existing = sample("test");
  const projectLibraryState = { projects: [existing] };
  let nextId = 0;
  const normalizeProjectData = project => ({ ...project, id: project.id || "import-" + ++nextId });
  const context = vm.createContext({
    projectLibraryState, normalizeProjectData, TextEncoder,
    window: { WebMarsProjectManager: { validateImportedProject } },
    findProjectInLibrary: path => projectLibraryState.projects.find(item => item.rootPath.toLowerCase() === path.toLowerCase()),
    resolveUniqueProjectName: name => name + "_1",
    normalizeProjectRootPath: (_, name) => name + ".p"
  });
  vm.runInContext(fn(runtime, "loadProjectDescriptorFromFile") + "\n" + fn(runtime, "prepareImportedProject"), context);
  const descriptor = await context.loadProjectDescriptorFromFile({ text: async () => JSON.stringify({ ...existing, files: [{ path: "main.s", source: "new" }] }) });
  assert.equal(existing.files[0].source, "nop");
  const prepared = context.prepareImportedProject(descriptor);
  assert.equal(prepared.project.rootPath, "test_1.p");
  assert.notEqual(prepared.project.id, existing.id);
  assert.equal(prepared.project.files[0].source, "new");
  assert.equal(prepared.renamed, true);
  const fresh = context.prepareImportedProject(sample("fresh"));
  assert.equal(fresh.project.rootPath, "fresh.p");
  assert.equal(fresh.project.id, "fresh");
  assert.equal(fresh.renamed, false);
  for (const value of ["{}", "[]", "null", "{"]) {
    assert.equal(await context.loadProjectDescriptorFromFile({ text: async () => value }), null);
  }
  for (const path of ["../secret.s", "/absolute.s", "C:/secret.s"]) {
    const unsafe = JSON.stringify({ files: [{ path, source: "nop" }] });
    assert.equal(await context.loadProjectDescriptorFromFile({ text: async () => unsafe }), null);
    assert.throws(() => validateImportedProject(JSON.parse(unsafe)), /Failed to load file/);
  }
  const empty = JSON.stringify({ files: [] });
  assert.ok(await context.loadProjectDescriptorFromFile({ text: async () => empty }));
  assert.doesNotThrow(() => validateImportedProject(JSON.parse(empty)));
  const legacy = JSON.stringify({ files: [{ name: "old.s" }] });
  assert.ok(await context.loadProjectDescriptorFromFile({ text: async () => legacy }));
  const hugeSource = JSON.stringify({ files: [{ path: "large.s", source: "x".repeat(2 * 1024 * 1024 + 1) }] });
  assert.equal(await context.loadProjectDescriptorFromFile({ text: async () => hugeSource }), null);
  assert.throws(() => validateImportedProject(JSON.parse(hugeSource)), /Failed to load file/);
  assert.equal(await context.loadProjectDescriptorFromFile({ text: async () => { throw new Error("read failed"); } }), null);
  let readOversized = false;
  assert.equal(await context.loadProjectDescriptorFromFile({
    size: 8 * 1024 * 1024 + 1,
    text: async () => { readOversized = true; return "{}"; }
  }), null);
  assert.equal(readOversized, false);
  assert.equal(await context.loadProjectDescriptorFromFile({
    size: 1, text: async () => JSON.stringify({ files: [], description: "á".repeat(4 * 1024 * 1024) })
  }), null);
  assert.equal(projectLibraryState.projects.length, 1);
});

test("remote project documents enforce path and tree complexity limits before rendering", () => {
  const context = vm.createContext({ validateImportedProject, t: value => value });
  vm.runInContext(fn(manager, "prepareRemoteProjectDocument", "  "), context);

  const valid = { files: [{ path: "src/main.s", source: "nop" }], folderPaths: ["src"] };
  assert.deepEqual(JSON.parse(JSON.stringify(context.prepareRemoteProjectDocument(valid, valid.files))), {
    files: valid.files,
    folderPaths: valid.folderPaths
  });
  const deeplyNestedPath = `${"a/".repeat(512)}x`;
  assert.throws(() => context.prepareRemoteProjectDocument({ files: [{ path: deeplyNestedPath, source: "nop" }] }, [
    { path: deeplyNestedPath, source: "nop" }
  ]), /Failed to load file/);

  const complexTree = {
    files: Array.from({ length: 4096 }, (_, index) => ({ path: `dir-${index}/a/b/c/d/e/f/g.s`, source: "nop" })),
    folderPaths: Array.from({ length: 4096 }, (_, index) => `empty-${index}`)
  };
  assert.throws(() => context.prepareRemoteProjectDocument(complexTree, complexTree.files), /Failed to load file/);
});

test("project text classification preserves replacement-character corruption thresholds", () => {
  const context = vm.createContext({
    normalizeProjectPath: value => value,
    isSupportedProjectFilePath: value => value.endsWith(".s")
  });
  vm.runInNewContext(fn(runtime, "classifyProjectFileContent"), context);

  assert.equal(context.classifyProjectFileContent("main.s", "\uFFFD".repeat(13)).reason, "corrupted");
  assert.equal(context.classifyProjectFileContent("main.s", "\uFFFD" + "a".repeat(198)).reason, "corrupted");
  assert.equal(context.classifyProjectFileContent("main.s", "\uFFFD".repeat(12) + "a".repeat(2988)).ok, true);
});

test("remote file-map conversion rejects overflow before reading its values", () => {
  const context = vm.createContext({ t: value => value, MAX_PROJECT_FILE_COUNT: 4096 });
  vm.runInNewContext(fn(manager, "projectFilesFromMap", "  "), context);
  const files = {};
  for (let index = 0; index < 4096; index += 1) files[`file-${index}.s`] = "nop";
  let overflowRead = false;
  Object.defineProperty(files, "overflow.s", {
    enumerable: true,
    get() { overflowRead = true; throw new Error("read beyond the project file limit"); }
  });

  assert.throws(() => context.projectFilesFromMap(files), /Failed to load file/);
  assert.equal(overflowRead, false);
});

test("disk project import does not open the incoming project if saving the active project fails", async () => {
  const start = runtime.indexOf('fileInput.addEventListener("change", async (event) => {');
  const end = runtime.indexOf("\nexecutePane.onToggleBreakpoint", start);
  assert.ok(start >= 0 && end > start);
  let handler;
  let openCount = 0;
  let saveCount = 0;
  const messages = [];
  class Input {
    constructor(file) { this.files = [file]; this.value = "selected"; }
  }
  const fileInput = { addEventListener(name, callback) { handler = callback; } };
  const context = vm.createContext({
    fileInput, HTMLInputElement: Input,
    loadProjectDescriptorFromFile: async () => sample("incoming"),
    projectIsOpen: () => true,
    persistProjectNow: () => { saveCount++; return false; },
    prepareImportedProject: () => { throw new Error("must not prepare"); },
    openProjectWorkspace: () => { openCount++; },
    postMarsMessage: (...args) => messages.push(args)
  });
  vm.runInContext(runtime.slice(start, end), context);
  const input = new Input({ name: "incoming.p" });
  await handler({ target: input });
  assert.equal(saveCount, 1);
  assert.equal(openCount, 0);
  assert.equal(input.value, "");
  assert.match(messages[0][0], /Failed to load project descriptor/);
});


test("disk import persists the active editor before opening a unique copy", async () => {
  const start = runtime.indexOf('fileInput.addEventListener("change", async (event) => {');
  const end = runtime.indexOf("\nexecutePane.onToggleBreakpoint", start);
  let handler;
  const previous = sample("test");
  previous.files[0].source = "before editing";
  const projectLibraryState = { projects: [previous] };
  const imported = { ...sample("test"), files: [{ path: "main.s", source: "imported" }] };
  let opened;
  class Input { constructor() { this.files = [{ name: "test.p" }]; this.value = "selected"; } }
  const fileInput = { addEventListener(name, callback) { handler = callback; } };
  const context = vm.createContext({
    fileInput, HTMLInputElement: Input, projectLibraryState,
    normalizeProjectData: project => ({ ...project, id: project.id || "independent" }),
    findProjectInLibrary: path => projectLibraryState.projects.find(item => item.rootPath.toLowerCase() === path.toLowerCase()),
    resolveUniqueProjectName: name => name + "_1",
    normalizeProjectRootPath: (_, name) => name + ".p",
    loadProjectDescriptorFromFile: async () => imported,
    projectIsOpen: () => true,
    persistProjectNow(options) {
      assert.equal(options.syncFromEditor, true);
      projectLibraryState.projects[0].files[0].source = "latest editor content";
      return true;
    },
    openProjectWorkspace(project) {
      opened = project;
      projectLibraryState.projects.push(project);
      return true;
    },
    postMarsMessage() {}, window: { WebMarsUsage: { track() {} } }
  });
  vm.runInContext(fn(runtime, "prepareImportedProject") + "\n" + runtime.slice(start, end), context);
  const input = new Input();
  await handler({ target: input });
  assert.equal(projectLibraryState.projects[0].files[0].source, "latest editor content");
  assert.equal(opened.rootPath, "test_1.p");
  assert.equal(opened.id, "independent");
  assert.equal(opened.files[0].source, "imported");
  assert.equal(input.value, "");
});

test("manager Cloud open must keep the current editor when local persistence fails", async () => {
  const start = runtime.indexOf('window.addEventListener("webmars:project-open", async (event) => {');
  const end = runtime.indexOf('\nwindow.addEventListener("webmars:project-copy-public"', start);
  assert.ok(start >= 0 && end > start);
  let handler;
  let saves = 0;
  const messages = [];
  const cloudScope = {};
  const context = vm.createContext({
    window: { addEventListener(_type, callback) { handler = callback; } },
    projectManagerCloudScope: cloudScope,
    cloudProjectPath: WebMarsModules.cloudClient.cloudProjectPath,
    requestProjectManagerCloudJson: async () => ({ project: { project: sample("incoming") } }),
    deserializeProjectFromCloudDocument: project => project,
    projectIsOpen: () => true,
    persistProjectNow(options) { assert.equal(options.syncFromEditor, true); saves++; return false; },
    prepareImportedProject: () => assert.fail("Must not allocate an imported project"),
    openProjectWorkspace: () => assert.fail("Must not switch the editor"),
    translateText: value => value,
    postMarsMessage: (...args) => messages.push(args)
  });
  vm.runInContext(runtime.slice(start, end), context);
  await handler({ detail: { item: { location: "cloud", cloudScope, source: { id: 1 } } } });
  assert.equal(saves, 1);
  assert.match(messages[0][1].message, /Failed to open project/);
});

test("opening an imported project with exhausted quota preserves the active project", () => {
  const active = sample("active");
  let writeCount = 0;
  const context = vm.createContext({
    projectState: active,
    projectLibraryState: { projects: [active], activeRootPath: active.rootPath },
    normalizeProjectData: value => ({ ...value }),
    buildProjectLibraryCandidate: project => ({ projects: [active, project], activeRootPath: project.rootPath }),
    ensureProjectLibraryQuota: () => ({ ok: false }),
    saveProjectAndLibraryData: () => { writeCount++; return true; }
  });
  vm.runInContext(fn(runtime, "openProjectWorkspace"), context);
  assert.equal(context.openProjectWorkspace(sample("incoming")), false);
  assert.equal(writeCount, 0);
  assert.equal(context.projectState, active);
  assert.equal(context.projectLibraryState.projects.length, 1);
});

test("failed active-project write rolls back the catalogue without mirroring rejected data", async () => {
  const h = await setup();
  h.localStorage.failKey = ACTIVE;
  h.context.next = sample("new");
  h.context.nextLibrary = { projects: [h.context.next], activeRootPath: "new.p" };
  assert.equal(vm.runInContext("saveProjectAndLibraryData(next, nextLibrary)", h.context), false);
  await h.repo.mirrorLibrary();
  assert.equal(JSON.parse(h.localStorage.getItem(LIBRARY)).projects[0].id, "test");
  assert.equal((await readStore(h.db, "projects"))[0].id, "test");
});

async function setupTwoProjectTabs() {
  const { localStorage, db, repo } = await setup();
  const workspace = createWorkspace();
  const project = workspace.normalizeProjectData(sample("shared"));
  const libraryWith = (...projects) => workspace.normalizeProjectLibraryData({
    activeRootPath: project.rootPath, projects
  });
  const conflicts = [];
  const tabs = ["first", "second"].map(tab => createProjectStorage({
    getStorage: () => localStorage, getRepository: () => repo, onMirrorError: console.warn,
    workspace, trackLibrary: true, getOpenProject: () => project,
    onLibraryConflict: () => conflicts.push(tab)
  }));
  for (const tab of tabs) assert.equal(tab.saveProjectAndLibraryData(project, libraryWith(project)), true);
  return { localStorage, db, repo, project, libraryWith, tabs, conflicts };
}

test("a stale save adopts the merged catalogue only after the active project and mirror can commit", async () => {
  const { localStorage, db, repo, project, libraryWith, tabs: [first, second], conflicts } = await setupTwoProjectTabs();
  const imported = sample("recent");
  assert.equal(first.saveProjectLibraryData(libraryWith(project, imported)), true);
  await repo.mirrorLibrary();
  const original = localStorage.getItem(LIBRARY);
  const originalActive = localStorage.getItem(ACTIVE);
  const edited = { ...project, files: [{ ...project.files[0], source: "second-tab edit" }] };
  const candidate = libraryWith(edited);

  localStorage.failKey = ACTIVE;
  assert.equal(second.saveProjectAndLibraryData(edited, candidate), false);
  assert.equal(candidate.projects.length, 1);
  assert.equal(localStorage.getItem(LIBRARY), original);
  assert.equal(localStorage.getItem(ACTIVE), originalActive);
  assert.equal((await readStore(db, "projects")).find(entry => entry.id === "shared").project.files[0].source, "nop");

  localStorage.failKey = "";
  assert.equal(second.saveProjectAndLibraryData(edited, candidate), true);
  assert.deepEqual(Array.from(candidate.projects, entry => entry.id), ["recent", "shared"]);
  assert.equal(JSON.parse(localStorage.getItem(ACTIVE)).files[0].source, "second-tab edit");
  await repo.mirrorLibrary();
  assert.deepEqual((await readStore(db, "projects")).map(entry => entry.id), ["recent", "shared"]);
  assert.deepEqual(conflicts, []);
});

test("a stale editor cannot overwrite changed project contents or replace an authoritative empty catalogue", async () => {
  const { localStorage, db, repo, project, libraryWith, tabs: [first, second], conflicts } = await setupTwoProjectTabs();
  const editing = source => ({ ...project, files: [{ ...project.files[0], source }] });
  const before = editing("first edit");
  const after = editing("stale edit");
  const candidate = libraryWith(after);
  assert.equal(first.saveProjectAndLibraryData(before, libraryWith(before)), true);
  assert.equal(second.saveProjectAndLibraryData(after, candidate), false);
  assert.equal(second.saveProjectAndLibraryData(after, candidate), false);
  assert.equal(JSON.parse(localStorage.getItem(ACTIVE)).files[0].source, "first edit");
  assert.deepEqual(conflicts, ["second"]);

  assert.equal(first.saveProjectAndLibraryData(null, libraryWith()), true);
  assert.equal(second.saveProjectAndLibraryData(after, candidate), false);
  assert.deepEqual(JSON.parse(localStorage.getItem(LIBRARY)).projects, []);
  assert.equal(localStorage.getItem(ACTIVE), null);
  await repo.mirrorLibrary();
  assert.deepEqual(await readStore(db, "projects"), []);
});

async function loadProjectFiles(workspace) {
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-project-files.js"]);
  const getPathExtension = vm.runInNewContext("(" + fn(runtime, "getPathExtension") + ")");
  return WebMarsModules.projectFiles.createProjectFiles({ workspace, getPathExtension });
}

test("local file copy and move preserve edits and recheck an occupied destination", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const source = { id: "src", path: "src/main.S", source: "unsaved", savedSource: "saved" };
  const project = workspace.normalizeProjectData({
    ...sample(),
    files: [
      source,
      { id: "target", path: "target/main.S", source: "original" },
      { id: "dup", path: "target/main_1.S", source: "original" }
    ],
    activeFileId: source.id
  });
  const destination = operations.copyDestination(project, "target", source.path);
  assert.equal(destination.path, "target/main.S");
  assert.equal(destination.occupied, true);
  assert.equal(destination.suggestion, "main_copy.S");
  const candidate = destination.candidate("ignored\\edited");
  assert.equal(candidate.path, "target/edited.s");
  assert.equal(candidate.occupied, false);

  // A second copy may finish while the name dialog is open.
  assert.equal(operations.copyFile(project, source, candidate.path).ok, true);
  const before = JSON.stringify(project);
  assert.equal(operations.copyFile(project, source, candidate.path).reason, "exists");
  assert.equal(JSON.stringify(project), before);
  const copied = operations.findFile(project, candidate.path).file;
  assert.equal(copied.source, "unsaved");
  assert.equal(copied.savedSource, "saved");
  assert.notEqual(copied.id, source.id);

  assert.equal(operations.moveFile(project, source.path, "target").path, "target/main_2.S");
  assert.equal(project.activeFileId, source.id);
  assert.equal(operations.findFile(project, "target/main_2.S").file.id, source.id);
  assert.equal(operations.renameFile(project, "target/main_2.S", "target/main.S").reason, "exists");
});

test("folder mutations preserve adjacent folders and keep one file per project", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const project = workspace.normalizeProjectData({
    ...sample(),
    files: [
      { id: "first", path: "src/nested/main.s", source: "nop" },
      { id: "keep", path: "src-old/fallback.s", source: "syscall" }
    ],
    folderPaths: ["src/empty", "src-old"],
    activeFileId: "first"
  });
  assert.equal(operations.createFolder(project, "src").reason, "exists");
  assert.equal(operations.renameFolder(project, "src", "src/nested").reason, "descendant");
  assert.equal(operations.renameFolder(project, "src", "code").ok, true);
  const paths = managerPaths => Array.from(managerPaths);
  assert.deepEqual(paths(project.files.map(file => file.path)), ["code/nested/main.s", "src-old/fallback.s"]);
  assert.ok(project.folderPaths.includes("code/empty"));
  assert.ok(project.folderPaths.includes("src-old"));

  const plan = operations.buildDeletePlan([
    { type: "project", rootPath: "Other" },
    { type: "file", rootPath: "other.p", path: "other.s" },
    { type: "folder", rootPath: "TEST.p", path: "code/nested" },
    { type: "folder", rootPath: "test.p", path: "code" },
    { type: "file", rootPath: "test.p", path: "code/nested/main.s" },
    { type: "file", rootPath: "test.p", path: "src-old/fallback.s", readOnly: true }
  ]);
  assert.deepEqual(Array.from(plan.projects), ["Other.p"]);
  assert.equal(plan.totalCount, 2);
  const deletion = plan.grouped.get("test.p");
  assert.deepEqual(Array.from(deletion.folders), ["code"]);
  assert.deepEqual(Array.from(deletion.files), []);
  assert.equal(operations.deleteEntries(project, deletion).ok, true);
  assert.equal(project.activeFileId, "keep");
  assert.deepEqual(paths(project.files.map(file => file.path)), ["src-old/fallback.s"]);
  const before = JSON.stringify(project);
  assert.equal(operations.deleteEntries(project, { folders: ["src-old"] }).reason, "last-file");
  assert.equal(JSON.stringify(project), before);
});

test("folder creation and rename cannot use a file as a directory", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const project = workspace.normalizeProjectData({ ...sample(), folderPaths: ["src/empty"] });
  const before = JSON.stringify(project);
  for (const destination of ["main.s", "main.s/nested"]) {
    assert.equal(operations.createFolder(project, destination).reason, "exists");
    assert.equal(operations.renameFolder(project, "src", destination).reason, "exists");
  }
  assert.equal(operations.renameFolder(project, "missing", "new").reason, "missing");
  assert.equal(JSON.stringify(project), before);
  assert.equal(operations.renameFolder(project, "src", "code").ok, true);
  assert.ok(project.folderPaths.includes("code/empty"));
});

test("copy, rename and move protect file and folder destination namespaces", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const project = workspace.normalizeProjectData({
    ...sample(),
    files: [{ id: "source", path: "src/main.s", source: "nop" }, { id: "blocker", path: "notes.txt", source: "notes" }],
    folderPaths: ["target/main.s", "target/main_1.s"]
  });
  const source = operations.findFile(project, "src/main.s").file;
  const before = JSON.stringify(project);
  assert.equal(operations.copyDestination(project, "target", source.path).occupied, true);
  assert.equal(operations.copyDestination(project, "notes.txt", source.path).blocked, true);
  for (const path of ["target/main.s", "notes.txt/main.s"]) {
    assert.equal(operations.copyFile(project, source, path).reason, "exists");
    assert.equal(operations.renameFile(project, source.path, path).reason, "exists");
  }
  assert.equal(operations.moveFile(project, source.path, "notes.txt").reason, "exists");
  assert.equal(JSON.stringify(project), before);
  assert.equal(operations.moveFile(project, source.path, "target").path, "target/main_2.s");
});

test("new project files reserve folders and open tab names before choosing a suffix", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const project = workspace.normalizeProjectData({ ...sample(), folderPaths: ["src/untitled.s"] });
  const tabs = [{ name: "src/untitled_1.s", projectOwned: false }, { name: "new.s" }, { name: "main.s" }];
  assert.equal(operations.availableNewFilePath(project, "src/untitled.s", tabs), "src/untitled_2.s");
  assert.equal(operations.availableNewFilePath(project, "main.s/child.s", tabs), null);
  assert.equal(operations.availableNewFilePath(project, "new.s/child.s", tabs), null);
  assert.equal(operations.availableNewFilePath(project, "main_1.s", tabs), "main_1.s");
});

test("normalizing duplicate file IDs preserves every source and reserves existing IDs", () => {
  const workspace = createWorkspace();
  const project = workspace.normalizeProjectData({
    ...sample(), activeFileId: "shared", files: [
      { id: "shared", path: "main.s", source: "nop" },
      { id: "shared", path: "second.s", source: "syscall" },
      { id: "shared_1", path: "notes.txt", source: "notes" }
    ]
  });
  assert.equal(project.activeFileId, "shared");
  assert.deepEqual(Array.from(project.files, file => file.id), ["shared", "shared_2", "shared_1"]);
  assert.deepEqual(Array.from(project.files, file => file.source), ["nop", "syscall", "notes"]);
  assert.deepEqual(workspace.normalizeProjectFiles(project.files), project.files);
});

test("generated file IDs do not shadow explicit project file IDs", () => {
  const workspace = createWorkspace();
  const project = workspace.normalizeProjectData({
    ...sample(), activeFileId: "project-file-1", files: [
      { path: "legacy.s", source: "legacy" },
      { id: "project-file-1", path: "explicit.s", source: "explicit" }
    ]
  });
  assert.deepEqual(Array.from(project.files, file => file.id), ["project-file-1_1", "project-file-1"]);
  assert.equal(project.activeFileId, "project-file-1");
  assert.equal(project.files[1].source, "explicit");
});

test("projects and saved states fall back from missing active file IDs", () => {
  const workspace = createWorkspace();
  const files = [{ id: "first", path: "main.s", source: "nop" }, { id: "second", path: "second.s", source: "" }];
  const project = workspace.normalizeProjectData({ ...sample(), files, activeFileId: "deleted", states: [
    { snapshot: { files, activeFileId: "deleted" } },
    { snapshot: { files, activeFileId: "second" } }
  ] });
  assert.equal(project.activeFileId, "first");
  assert.equal(project.states[0].snapshot.activeFileId, "first");
  assert.equal(project.states[1].snapshot.activeFileId, "second");
  assert.equal(workspace.normalizeProjectData({ ...project, files: [] }).activeFileId, "");
});

test("case-distinct paths keep independent tree keys and bulk delete selections", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  assert.equal(operations.localNodeKey("project", "TEST.p"), operations.localNodeKey("project", "test.p"));
  assert.notEqual(operations.localNodeKey("folder", "TEST.p", "src"), operations.localNodeKey("folder", "test.p", "Src"));
  const project = workspace.normalizeProjectData({
    ...sample(),
    files: [
      { id: "lower", path: "main.s", source: "nop" },
      { id: "upper", path: "Main.s", source: "syscall" },
      { id: "keep", path: "keep.s", source: "nop" }
    ]
  });
  const plan = operations.buildDeletePlan([
    { type: "file", rootPath: "test.p", path: "main.s" },
    { type: "file", rootPath: "TEST.p", path: "Main.s" }
  ]);
  assert.equal(plan.totalCount, 2);
  assert.equal(operations.deleteEntries(project, plan.grouped.get("test.p")).ok, true);
  assert.deepEqual(Array.from(project.files, file => file.path), ["keep.s"]);
});

test("an open project's file mutation reaches the editor only after storage commits", async () => {
  const workspace = createWorkspace();
  const operations = await loadProjectFiles(workspace);
  const project = workspace.normalizeProjectData(sample());
  const tabs = workspace.mapProjectFilesToEditorFiles(project.files);
  const calls = [];
  let writable = false;
  const context = vm.createContext({
    ...workspace,
    projectState: project,
    findProjectInLibrary: () => project,
    projectIsOpen: () => true,
    isSameProjectRootPath: (a, b) => a === b,
    collectProjectFilesFromEditor: () => project.files,
    resolveProjectOwnedEditorActiveFile: (files, tab) => files.find(file => file.id === tab?.id),
    persistProjectNow(options) { calls.push(["save", options.syncFromEditor]); return writable; },
    editor: {
      getFiles: () => tabs,
      getActiveFile: () => tabs[0],
      setFiles(files, id) {
        const active = files.find(file => file.id === id);
        calls.push(["editor", active.name]);
        return active;
      }
    },
    modeController: { syncForFileName(name) { calls.push(["mode", name]); } }
  });
  vm.runInContext(fn(runtime, "applyProjectMutation"), context);
  const rename = draft => operations.renameFile(draft, "main.s", "renamed.s");
  assert.equal(context.applyProjectMutation(project.rootPath, rename), null);
  assert.equal(context.projectState, project);
  assert.equal(project.files[0].path, "main.s");
  assert.deepEqual(calls, [["save", false]]);

  writable = true;
  assert.equal(context.applyProjectMutation(project.rootPath, rename).path, "renamed.s");
  assert.equal(context.projectState.files[0].path, "renamed.s");
  assert.equal(context.projectState.activeFileId, project.activeFileId);
  assert.deepEqual(calls.slice(1), [["save", false], ["editor", "renamed.s"], ["mode", "renamed.s"]]);
});

test("normal local deletion creates recoverable data and never deletes the cloud copy", async () => {
  const h = await setup();
  assert.equal(vm.runInContext('removeProjectFromLibrary("test.p", { deleteFromCloud: true })', h.context), true);
  await h.repo.mirrorLibrary();
  assert.equal((await h.repo.listProjects()).length, 0);
  assert.equal((await readStore(h.db, "projects")).length, 0);
  const trash = await h.repo.listProjects({ trash: true });
  assert.equal(trash.length, 1);
  assert.equal(trash[0].project.files[0].source, "nop");
  assert.equal((await readStore(h.db, "trash"))[0].project.files[0].source, "nop");
});

test("delete and restore round trip preserves code, handles a reused name and rolls back failed restore", async () => {
  const h = await setup();
  vm.runInContext('removeProjectFromLibrary("test.p")', h.context);
  const other = { ...sample("other"), deletedAt: 123, deletedFrom: "local" };
  h.localStorage.setItem(TRASH, JSON.stringify([...JSON.parse(h.localStorage.getItem(TRASH)), other]));
  assert.equal(await h.repo.mirrorLibrary(), true);
  const managerContext = vm.createContext({ root: h.window, TRASH_KEY: TRASH });
  for (const name of ["stableId", "localProject", "readTrash", "localRootPath", "prepareLocalCopy"]) {
    vm.runInContext(fn(manager, name, "  "), managerContext);
  }
  const removed = vm.runInContext("readTrash()[0]", managerContext);
  assert.equal(removed.source.files[0].source, "nop");
  h.context.normalizeProjectData = value => value;
  h.context.ensureProjectLibraryQuota = () => ({ ok: true });
  h.context.renderProjectTree = () => {};
  h.context.PROJECT_LIBRARY_SCHEMA_VERSION = 1;
  for (const name of ["buildProjectLibraryCandidate", "upsertProjectInLibrary", "findProjectInLibrary"]) {
    vm.runInContext(fn(runtime, name), h.context);
  }
  const restore = runtime.match(/  restoreLocal\(project, trashId\) \{[\s\S]*?\n  \},/)[0]
    .replace("  restoreLocal(", "function restoreLocal(").slice(0, -1);
  vm.runInContext(restore, h.context);
  h.context.newProject = { ...sample(), files: [{ path: "main.s", source: "new code" }] };
  vm.runInContext("upsertProjectInLibrary(newProject)", h.context);
  managerContext.source = removed.source;
  managerContext.library = h.context.projectLibraryState.projects;
  h.context.recovered = vm.runInContext("prepareLocalCopy(source, library)", managerContext);
  h.context.trashId = removed.id;
  h.localStorage.setItem(TRASH, "{");
  assert.equal(await h.context.hydrateLocalProjectTrash(), true);
  h.localStorage.failKey = LIBRARY;
  assert.equal(vm.runInContext("restoreLocal(recovered, trashId)", h.context), false);
  assert.equal((await h.repo.listProjects({ trash: true })).length, 2);
  h.localStorage.failKey = "";
  assert.equal(vm.runInContext("restoreLocal(recovered, trashId)", h.context), true);
  await h.repo.mirrorLibrary();
  const projects = await readStore(h.db, "projects");
  assert.equal(projects.length, 2);
  assert.equal(projects.find(p => p.rootKey === "test.p").project.files[0].source, "new code");
  assert.equal(projects.find(p => p.rootKey === "test (2).p").project.files[0].source, "nop");
  assert.deepEqual((await readStore(h.db, "trash")).map(entry => entry.id), [other.id]);
});

test("a deletion after hydrating missing trash preserves all earlier recovery copies", async () => {
  const h = await setup();
  const backups = [54, 81].map(deletedAt => ({ ...sample(`prior-${deletedAt}`), deletedAt, deletedFrom: "local" }));
  h.localStorage.setItem(TRASH, JSON.stringify(backups));
  assert.equal(await h.repo.mirrorLibrary(), true);
  h.localStorage.removeItem(TRASH);
  assert.equal(h.context.removeProjectFromLibrary("test.p"), false);
  assert.equal(await h.context.hydrateLocalProjectTrash(), true);
  assert.equal(h.context.removeProjectFromLibrary("test.p"), true);
  assert.equal(await h.repo.mirrorLibrary(), true);
  assert.deepEqual((await readStore(h.db, "trash")).map(row => row.project.rootPath).sort(), ["prior-54.p", "prior-81.p", "test.p"]);
  assert.equal((await readStore(h.db, "projects")).length, 0);
});

test("hydration does not revive trash when another tab committed an empty list", async () => {
  const h = await setup();
  h.localStorage.removeItem(TRASH);
  let started, release;
  const read = new Promise(resolve => { started = resolve; });
  const backup = new Promise(resolve => { release = resolve; });
  h.window.WebMarsProjectRepository = {
    ready: Promise.resolve(h.db),
    listProjects() { started(); return backup; }
  };
  const hydrate = h.context.hydrateLocalProjectTrash();
  await read;
  h.localStorage.setItem(TRASH, "[]");
  release([{ id: "old", project: sample("old") }]);
  assert.equal(await hydrate, true);
  assert.equal(h.localStorage.getItem(TRASH), "[]");
});

test("failed trash hydration never creates an authoritative empty snapshot", async () => {
  const h = await setup();
  const previous = { ...sample("old"), deletedAt: 123 };
  h.localStorage.setItem(TRASH, JSON.stringify([previous]));
  assert.equal(await h.repo.mirrorLibrary(), true);
  h.localStorage.setItem(TRASH, "{");
  h.localStorage.failKey = TRASH;
  assert.equal(await h.context.hydrateLocalProjectTrash(), false);
  assert.equal(h.localStorage.getItem(TRASH), "{");
  h.localStorage.failKey = "";
  h.window.WebMarsProjectRepository = { ready: Promise.resolve(null) };
  assert.equal(await h.context.hydrateLocalProjectTrash(), false);
  assert.equal(h.context.removeProjectFromLibrary("test.p"), false);
  assert.deepEqual((await readStore(h.db, "trash")).map(row => row.id), [previous.id]);
  assert.deepEqual((await readStore(h.db, "projects")).map(row => row.id), [h.project.id]);
});

test("trash quota and active-write failures leave the live project available", async () => {
  for (const failingKey of [TRASH, ACTIVE]) {
    const h = await setup();
    h.localStorage.failKey = failingKey;
    assert.equal(vm.runInContext('removeProjectFromLibrary("test.p")', h.context), false);
    assert.equal((await h.repo.listProjects()).length, 1);
    assert.equal((await h.repo.listProjects({ trash: true })).length, 0);
  }
});

test("damaged catalogue entries do not hide valid projects or become recovery records", async () => {
  const h = await setup();
  const deleted = { ...sample("deleted"), deletedAt: 1 };
  h.localStorage.setItem(LIBRARY, JSON.stringify({ projects: [null, h.project, "invalid"] }));
  h.localStorage.setItem(TRASH, JSON.stringify([null, deleted, "invalid"]));

  assert.deepEqual(Array.from(await h.repo.listProjects(), row => row.id), [h.project.id]);
  assert.deepEqual(Array.from(await h.repo.listProjects({ trash: true }), row => row.id), [deleted.id]);
  assert.equal(await h.repo.mirrorLibrary(), true);
  assert.deepEqual((await readStore(h.db, "projects")).map(row => row.id), [h.project.id]);
  assert.deepEqual((await readStore(h.db, "trash")).map(row => row.id), [deleted.id]);
});

test("without IndexedDB the trash and active catalogues stay distinct, including empty lists", async () => {
  const h = await setup(null);
  assert.equal(h.db, null);
  h.localStorage.removeItem(TRASH);
  assert.equal(await h.context.hydrateLocalProjectTrash(), true);
  assert.equal(h.localStorage.getItem(TRASH), "[]");
  h.localStorage.setItem(TRASH, JSON.stringify([{ ...sample("deleted"), deletedAt: 1 }]));
  assert.equal((await h.repo.listProjects({ trash: true }))[0].project.rootPath, "deleted.p");
  h.localStorage.setItem(LIBRARY, JSON.stringify({ projects: [] }));
  assert.equal((await h.repo.listProjects()).length, 0);
});

test("request success followed by transaction abort rejects project and session writes", async () => {
  for (const operation of ["project", "session"]) {
    const h = await setup();
    const transact = h.db.transaction.bind(h.db);
    h.db.transaction = (...args) => {
      const tx = transact(...args);
      const objectStore = tx.objectStore.bind(tx);
      tx.objectStore = name => {
        const store = objectStore(name), put = store.put.bind(store);
        store.put = value => { const req = put(value); req.addEventListener("success", () => tx.abort()); return req; };
        return store;
      };
      return tx;
    };
    await assert.rejects(operation === "project" ? h.repo.saveProject(sample("aborted")) : h.repo.saveSession({ files: [] }));
  }
});

test("queued mirrors read only the latest committed catalogue and replace old root IDs atomically", async () => {
  const h = await setup();
  const stale = h.repo.mirrorLibrary({ projects: [sample("stale")] });
  const replacement = { ...sample(), id: "replacement-id" };
  h.localStorage.setItem(LIBRARY, JSON.stringify({ projects: [replacement] }));
  await stale;
  assert.equal((await readStore(h.db, "projects"))[0].id, "replacement-id");
  h.localStorage.setItem(LIBRARY, JSON.stringify({ projects: [] }));
  await h.repo.mirrorLibrary();
  assert.equal((await readStore(h.db, "projects")).length, 0);
});

test("project mirrors preserve recoverable trash until there is a valid replacement snapshot", async () => {
  const h = await setup();
  const deleted = { ...sample("deleted"), deletedAt: 123, deletedFrom: "local" };
  h.localStorage.setItem(TRASH, JSON.stringify([deleted]));
  assert.equal(await h.repo.mirrorLibrary(), true);

  for (const [index, invalid] of [null, "{", "{}"].entries()) {
    if (invalid === null) h.localStorage.removeItem(TRASH);
    else h.localStorage.setItem(TRASH, invalid);
    const project = sample(`new-${index}`);
    h.localStorage.setItem(LIBRARY, JSON.stringify({ projects: [project] }));
    assert.equal(await h.repo.mirrorLibrary(), true);
    assert.deepEqual((await readStore(h.db, "projects")).map(row => row.id), [project.id]);
    const recovered = await h.repo.listProjects({ trash: true });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].id, deleted.id);
    assert.equal(recovered[0].deletedAt, deleted.deletedAt);
    assert.equal(recovered[0].project.files[0].source, deleted.files[0].source);
  }

  h.localStorage.setItem(TRASH, "[]");
  assert.equal(await h.repo.mirrorLibrary(), true);
  assert.equal((await readStore(h.db, "trash")).length, 0);
});

test("import and restore allocate normalized free roots and unused identities", () => {
  const context = vm.createContext({ root: { crypto: { randomUUID: () => "occupied-id" } } });
  vm.runInContext(["stableId", "localRootPath", "prepareLocalCopy"].map(name => fn(manager, name, "  ")).join("\n"), context);
  context.library = [{ ...sample("TEST"), id: "occupied-id" }, sample("test (2)")];
  for (const name of ["test", "test.p", "TEST.P"]) {
    context.source = { name, rootPath: name, files: sample().files, deletedAt: 1 };
    const copy = vm.runInContext("prepareLocalCopy(source, library)", context);
    assert.equal(copy.rootPath.toLowerCase(), "test (3).p");
    assert.notEqual(copy.id, "occupied-id");
    assert.equal(copy.deletedAt, undefined);
  }
});

test("import rejects oversized files before reading and malformed paths before persisting", async () => {
  const context = vm.createContext({ MAX_IMPORT_BYTES: 8 * 1024 * 1024, validateImportedProject, TextEncoder, t: value => value,
    state: {}, renderList() {}, file: { size: 9 * 1024 * 1024, text() { throw new Error("must not read"); } } });
  vm.runInContext(fn(manager, "importFile", "    "), context);
  await vm.runInContext("importFile(file)", context);
  assert.doesNotMatch(context.state.error, /must not read/);
  assert.ok(context.state.error);
  for (const path of ["../secret.s", "/absolute.s", "C:/secret.s"]) {
    assert.throws(() => validateImportedProject({ files: [{ path, source: "nop" }] }), /Failed to load file/);
  }
});

test("loose source imports enforce the byte limit before reading or classifying text", async () => {
  let reads = 0, classifications = 0;
  const context = vm.createContext({
    ONLINE_SOURCE_MAX_BYTES: 4,
    normalizeDiskImportPath: value => value,
    normalizeFilename: value => value,
    isSupportedProjectFilePath: path => path.endsWith(".s"),
    measureStoredSourceBytes: text => new TextEncoder().encode(text).length,
    classifyProjectFileContent: () => { classifications++; return { ok: true }; }
  });
  vm.runInContext(fn(runtime, "readSourceFileFromDisk"), context);
  const read = (size, source, maxBytes) => {
    context.file = { name: "main.s", size, async text() { reads++; return source; } };
    context.maxBytes = maxBytes;
    return vm.runInContext("readSourceFileFromDisk(file, maxBytes)", context);
  };
  assert.equal((await read(5, "nop")).reason, "too-large");
  assert.equal(reads, 0);
  assert.equal((await read(undefined, "éé!")).reason, "too-large");
  assert.equal(classifications, 0);
  const accepted = await read(4, "éé");
  assert.equal(accepted.ok, true);
  assert.equal(accepted.bytes, 4);
  const readsBefore = reads;
  assert.equal((await read(1, "!", 4 - accepted.bytes)).reason, "too-large");
  assert.equal(reads, readsBefore);
  assert.equal(classifications, 1);
});

test("project descriptor import validates explicit folder paths before normalization", () => {
  const validate = folderPaths => validateImportedProject({ files: [{ path: "main.s", source: "nop" }], folderPaths });
  for (const folderPaths of [false, "docs", [42], [""], ["docs//notes"], ["docs/./notes"], ["x".repeat(1025)]]) {
    assert.throws(() => validate(folderPaths), /Failed to load file/);
  }
  assert.doesNotThrow(() => validate(["docs", "course/Week 1", "assets\\images"]));
  assert.doesNotThrow(() => validate(undefined));
});

test("project descriptor import rejects file paths that normalize ambiguously", () => {
  const validate = path => validateImportedProject({ files: [{ path, source: "nop" }] });
  for (const path of [
    "src//main.s", "src/./main.s", "src/.. /secret.s", "src/ /main.s", "src/main.s ", "src/\u007f.s"
  ]) {
    assert.throws(() => validate(path), /Failed to load file/);
  }
  assert.doesNotThrow(() => validate("src/week 1/main.s"));
});

test("archived publications use the same pinned loader for browsing, opening and exporting", async () => {
  const calls = [];
  const context = vm.createContext({
    root: { WebMarsModules: { publicLibrary: WebMarsModules.publicLibrary } },
    requestJson: async path => { calls.push(path); return { publication: { project: sample() } }; }
  });
  vm.runInContext(fn(manager, "publicationApiPath", "  ") + "\n" + fn(manager, "loadPublication", "  "), context);
  context.item = { location: "mine", path: "example", source: { status: "archived", latestRevision: 3 } };
  await vm.runInContext("loadPublication(item)", context);
  assert.equal(calls[0], "/publications/example/revisions/3");
  for (const name of ["browseFiles", "openSelected", "exportSelected"]) assert.match(fn(manager, name, "    "), /loadPublication\(item[,)]/);
});

test("development server serves public modules and refuses internal or external symlink files", async () => {
  assert.equal(resolveRequestPath("/.git/config"), null);
  assert.equal(await resolvePublicFile(resolve(projectRoot, "package.json")), null);
  assert.ok(await resolvePublicFile(resolve(projectRoot, "manual/content/index.mjs")));
  const scratch = await mkdtemp(join(tmpdir(), "webmars-server-security-"));
  const link = resolve(projectRoot, "assets", `security-test-${process.pid}`);
  try {
    await writeFile(join(scratch, "secret.js"), "private");
    // Windows directory junctions do not require symlink privileges.
    await symlink(scratch, link, "junction");
    assert.equal(await resolvePublicFile(join(link, "secret.js")), null);
  } finally {
    await unlink(link).catch(() => {});
    assert.ok(resolve(scratch).startsWith(`${resolve(tmpdir())}${sep}webmars-server-security-`));
    await rm(scratch, { recursive: true, force: true });
  }
});

test("fatal module failures remain visible with a working reload button", async () => {
  const html = await readFile(resolve(projectRoot, "index.html"), "utf8");
  const bootstrap = html.match(/\(function bootstrapWebMars\(\) \{[\s\S]*?\}\)\(\);/)[0];
  class Element {
    children = []; textContent = ""; style = {}; classList = { add() { throw new Error("Fatal loader must not be hidden"); } };
    appendChild(child) { this.children.push(child); }
    addEventListener(name, callback) { this[name] = callback; }
  }
  const elements = new Map(["webmars-loader", "webmars-loader-title", "webmars-loader-text"].map(id => [id, new Element()]));
  const listeners = new Map(), timers = new Map();
  let reloads = 0;
  const window = {
    performance: { now: () => 123 },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    console: { error() {} },
    addEventListener(name, callback) { listeners.set(name, callback); },
    dispatchEvent(event) { listeners.get(event.type)?.(event); },
    setTimeout(callback) { timers.set(1, callback); return 1; }, clearTimeout(id) { timers.delete(id); },
    location: { reload() { reloads++; } }
  };
  const document = {
    getElementById(id) { return elements.get(id) || elements.get("webmars-loader").children.find(child => child.id === id); },
    createElement: () => new Element(), body: new Element(), querySelector: () => new Element()
  };
  const context = vm.createContext({ window, document, HTMLElement: Element, CustomEvent: window.CustomEvent });
  vm.runInContext(bootstrap, context);
  reportStartupFailure(window, document, "broken.js");
  assert.match(elements.get("webmars-loader-text").textContent, /broken.js/);
  assert.equal(window.__webMarsStartupFailed, true);
  assert.equal(window.__webMarsStartupFailureAtMs, 123);
  assert.equal(timers.size, 0);
  window.dispatchEvent({ type: "webmars:ready" });
  window.dispatchEvent({ type: "webmars:scripts-loaded", detail: { ok: true } });
  assert.notEqual(window.__webMarsUiUsable, true);
  const retry = document.getElementById("webmars-loader-retry");
  assert.ok(retry);
  retry.click();
  assert.equal(reloads, 1);
});

test("a stalled application bundle reaches a visible failure instead of leaving the splash spinning", async () => {
  const html = await readFile(resolve(projectRoot, "index.html"), "utf8");
  const bootstrap = html.match(/\(function bootstrapWebMars\(\) \{[\s\S]*?\}\)\(\);/)[0];
  class Element {
    children = []; textContent = ""; style = {}; removed = false;
    classList = { add() {} };
    appendChild(child) { this.children.push(child); }
    addEventListener(name, callback) { this[name] = callback; }
    remove() { this.removed = true; }
  }
  const loader = new Element();
  const elements = new Map([["webmars-loader", loader], ["webmars-loader-title", new Element()], ["webmars-loader-text", new Element()]]);
  const listeners = new Map(), timers = new Map(), scripts = [];
  let nextTimer = 0;
  let reloads = 0;
  const window = {
    performance: { now: () => 123 },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    console: { error() {} },
    addEventListener(name, callback) { listeners.set(name, callback); },
    dispatchEvent(event) { listeners.get(event.type)?.(event); },
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    location: { reload() { reloads++; } }
  };
  const body = new Element();
  body.appendChild = script => scripts.push(script);
  const document = {
    getElementById(id) { return elements.get(id) || loader.children.find(child => child.id === id); },
    createElement: () => new Element(), body, querySelector: () => new Element()
  };
  const context = vm.createContext({ window, document, HTMLElement: Element, CustomEvent: window.CustomEvent });
  vm.runInContext(bootstrap, context);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, "./assets/js/app.bundle.js");
  const bundleDeadline = [...timers.values()].find(timer => timer.delay === 30_000);
  assert.ok(bundleDeadline, "application bundle has a bounded network wait");
  bundleDeadline.callback();
  assert.equal(window.__webMarsStartupFailed, true);
  assert.match(elements.get("webmars-loader-text").textContent, /Failed to load application modules/);
  assert.equal(scripts[0].removed, true);
  assert.equal(timers.size, 0);
  const retry = document.getElementById("webmars-loader-retry");
  assert.ok(retry);
  retry.click();
  assert.equal(reloads, 1);
});
