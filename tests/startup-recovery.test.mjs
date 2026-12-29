import { createWorkspace } from "./helpers/projects.mjs";
import { loadScripts } from "./helpers/engines.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { MAX_STARTUP_PACKAGE_BYTES, readBoundedStartupJson, startWebMars, startupStages } from "../assets/js/startup.mjs";

const read = file => readFile(new URL(`../assets/js/app-modules/${file}`, import.meta.url), "utf8");
const metadataSource = await read("17-mini-c-interface.js");
const compilerSources = new Map(await Promise.all(startupStages.compiler.sources.map(async path => [
  "./" + path, await read(path.split("/").at(-1))
])));
const compiledCompilerSource = [...compilerSources.values()].join("\n;\n");
const bootstrapSource = await read("20-project-bootstrap.js");
const runtime = await read("20-app-runtime.js");

const i18nSource = await read("00-i18n.js");
const settleLoader = () => new Promise(resolve => setImmediate(resolve));
const engine = "./" + startupStages.engine.bundle;
const ui = "./" + startupStages.interface.bundle;
const compiler = "./" + startupStages.compiler.bundle;
const activeCatalog = "./assets/js/i18n/pt.js";
const englishCatalog = "./assets/js/i18n/en.js";

function loaderHarness({ packaged = true, language = "pt", fail = [], held = [], fetchPackage, startupFailed = false } = {}) {
  const scripts = [], preloads = [], events = [], pending = [];
  const listeners = new Map(), timers = new Map();
  const window = {
    navigator: { languages: [language] },
    __webMarsStartupFailed: startupFailed,
    console: { error() {} },
    CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } },
    WebMarsAppVersion: { withVersion: path => `${path}?b=demo-build` },
    addEventListener: (name, listener) => listeners.set(name, listener),
    dispatchEvent(event) { events.push(event); listeners.get(event.type)?.(event); },
    setTimeout(callback) { const key = Symbol(); timers.set(key, callback); return key; },
    clearTimeout: key => timers.delete(key),
    fetch: fetchPackage
  };
  const document = {
    createElement: tag => ({
      tag, style: {},
      remove() {
        const index = pending.findIndex(({ node }) => node === this);
        if (index >= 0) pending.splice(index, 1);
      }
    }),
    querySelector(selector) {
      return selector === 'meta[name="webmars-startup-packages"]'
        ? { content: packaged ? "1" : "" }
        : { appendChild() {} };
    },
    head: { appendChild(node) {
      if (node.tag === "link") {
        assert.equal(node.rel, "preload");
        assert.equal(node.as, "script");
        assert.match(node.href, /\?b=demo-build$/);
        preloads.push(node.href.split("?")[0]);
        return;
      }
      assert.equal(node.tag, "script");
      assert.match(node.src, /\?b=demo-build$/);
      const src = node.src.split("?")[0];
      assert.equal(node.async, src === activeCatalog);
      scripts.push(src);
      pending.push({ src, node });
      queueMicrotask(settleScripts);
    } }
  };
  window.document = document;
  const context = vm.createContext({ window, document, console: window.console });
  const heldScripts = new Set(held);
  let skipCompiler = false;
  function settleScripts() {
    while (pending.length) {
      const index = pending.findIndex(({ src }) => !heldScripts.has(src));
      if (index < 0) return;
      const [{ src, node }] = pending.splice(index, 1);
      if (fail.includes(src)) { node.onerror(); continue; }
      if (src === engine || src.endsWith("/00-i18n.js")) vm.runInContext(i18nSource, context);
      if ([engine, englishCatalog].includes(src)) window.WebMarsI18n.registerLanguage("en", {});
      if (src === activeCatalog) window.WebMarsI18n.registerLanguage("pt", {});
      if (src === ui || src.endsWith("/17-mini-c-interface.js")) vm.runInContext(metadataSource, context);
      if (compilerSources.has(src) && !skipCompiler) {
        vm.runInContext(packaged ? compiledCompilerSource : compilerSources.get(src), context);
      }
      node.onload();
    }
  }
  void startWebMars(window, document);
  return {
    window, scripts, preloads, events, timers,
    release(src, { skipRegistration = false } = {}) {
      skipCompiler = skipRegistration;
      heldScripts.delete(src);
      settleScripts();
    },
    fail(src) { pending.find(item => item.src === src).node.onerror(); }
  };
}

test("a late startup bundle cannot initialize after the splash has failed", async () => {
  const h = loaderHarness({ startupFailed: true });
  await settleLoader();
  assert.deepEqual(h.scripts, []);
  assert.equal(h.window.__marsWebAppBootstrapped, undefined);
  assert.deepEqual(h.events, []);
});

test("packaged startup preloads the shared UI while downloading the active catalog, executing the catalog first", async () => {
  const h = loaderHarness({ held: [engine, activeCatalog, ui] });
  assert.deepEqual(h.scripts, [engine]);
  assert.equal(h.events[0].detail.stage, "engine");
  h.release(engine);
  await settleLoader();
  assert.deepEqual(h.events.filter(event => event.type === "webmars:startup-stage")
    .map(event => event.detail.stage), ["engine", "interface"]);
  assert.deepEqual(h.scripts, [engine, activeCatalog]);
  assert.deepEqual(h.preloads, [ui]);
  assert.equal(h.window.__marsWebAppBootstrapped, undefined);
  h.release(activeCatalog);
  await settleLoader();
  assert.deepEqual(h.scripts, [engine, activeCatalog, ui]);
  assert.ok(h.window.WebMarsI18n.hasLanguage("pt"));
  assert.equal(h.window.__marsWebAppBootstrapped, undefined);
  h.release(ui);
  await settleLoader();
  assert.ok(h.window.WebMarsI18n.hasLanguage("pt"));
  assert.equal(h.window.__marsWebAppBootstrapped, true);
  assert.equal(h.events.find(e => e.type === "webmars:scripts-loaded").detail.ok, true);
});

test("a stalled language catalog releases startup and applies its translations when it arrives", async () => {
  for (const packaged of [false, true]) {
    const h = loaderHarness({ packaged, held: [activeCatalog] });
    await settleLoader();
    assert.equal(h.window.__marsWebAppBootstrapped, undefined);
    assert.equal(h.timers.size, 1);
    h.timers.values().next().value();
    await settleLoader();

    assert.equal(h.window.__marsWebAppBootstrapped, true);
    assert.equal(h.window.WebMarsI18n.hasLanguage("en"), true);
    assert.equal(h.window.WebMarsI18n.hasLanguage("pt"), false);
    assert.equal(h.timers.size, 0);
    h.release(activeCatalog);
    assert.equal(h.window.WebMarsI18n.hasLanguage("pt"), true);
    assert.equal(h.scripts.filter(src => src === activeCatalog).length, 1);
  }
});

test("packaged startup uses the built-in English fallback if the active catalog fails", async () => {
  for (const language of ["en", "pt"]) {
    const h = loaderHarness({ language, fail: [activeCatalog] });
    await settleLoader();
    assert.deepEqual(h.scripts, language === "en" ? [engine, ui] : [engine, activeCatalog, ui]);
    assert.equal(h.window.WebMarsI18n.hasLanguage("en"), true);
    assert.equal(h.window.WebMarsI18n.hasLanguage("pt"), false);
    assert.equal(h.window.__marsWebAppBootstrapped, true);
    assert.ok(!h.events.some(e => e.type === "webmars:startup-failed"));
  }
});

test("packaged startup reports a terminal failure and does not request interface after engine failure", async () => {
  for (const src of [engine, ui]) {
    const h = loaderHarness({ language: "en", fail: [src] });
    await settleLoader();
    assert.deepEqual(h.scripts, src === engine ? [engine] : [engine, ui]);
    assert.equal(h.window.__marsWebAppBootstrapped, undefined);
    assert.equal(h.events.filter(e => e.type === "webmars:startup-failed").length, 1);
    assert.equal(h.events.find(e => e.type === "webmars:scripts-loaded").detail.failedModule, src);
  }
});

test("a stalled required script reports a startup failure instead of leaving the app loading", async () => {
  for (const [packaged, src] of [[true, engine], [true, ui], [false, englishCatalog]]) {
    const h = loaderHarness({ packaged, language: "en", held: [src] });
    await settleLoader();
    assert.equal(h.scripts.at(-1), src);
    assert.equal(h.timers.size, 1);
    h.timers.values().next().value();
    await settleLoader();

    assert.equal(h.window.__marsWebAppBootstrapped, undefined);
    assert.equal(h.timers.size, 0);
    assert.equal(h.scripts.at(-1), src);
    assert.equal(h.events.filter(event => event.type === "webmars:startup-failed").length, 1);
    const detail = h.events.find(event => event.type === "webmars:scripts-loaded").detail;
    assert.equal(detail.ok, false);
    assert.equal(detail.failedModule, src);
    assert.equal(detail.reason, "timeout");
    assert.equal(detail.stage, src === engine ? "engine" : (src === ui ? "interface" : "i18n"));
  }
});

test("source startup loads each module once and keeps the catalogs ahead of the interface", async () => {
  const h = loaderHarness({ packaged: false });
  await settleLoader();
  assert.equal(h.scripts.filter(src => src === "./assets/js/app-modules/00-core.js").length, 1);
  assert.equal(h.scripts.length, new Set(h.scripts).size);
  assert.ok(h.scripts.indexOf(englishCatalog) < h.scripts.indexOf(activeCatalog));
  assert.ok(h.scripts.indexOf(activeCatalog) < h.scripts.indexOf("./assets/js/app-modules/10-ui.js"));
  assert.equal(h.scripts.at(-1), "./assets/js/app-modules/20-app-runtime.js");
  assert.equal(h.window.__marsWebAppBootstrapped, true);
});

test("editor metadata loads without fetching the compiler, then shares a lazy load", async () => {
  for (const packaged of [false, true]) {
    const compilePaths = packaged ? [compiler] : [...compilerSources.keys()];
    const h = loaderHarness({ packaged, held: compilePaths });
    await settleLoader();
    const { miniCInterface: metadata } = h.window.WebMarsModules;
    assert.ok(compilePaths.every(path => !h.scripts.includes(path)));
    assert.equal(metadata.isSourceFile("main.C0"), true);
    assert.equal(metadata.deriveGeneratedAsmName("src/main.c"), "main.generated.s");
    const first = metadata.load(), second = metadata.load();
    assert.equal(first, second);
    for (const path of compilePaths) {
      assert.equal(h.scripts.at(-1), path);
      h.release(path);
      await settleLoader();
    }
    const loaded = await first;
    const result = loaded.compile("int main(void) { return 0; }", { sourceName: "main.c" });
    assert.equal(result.ok, true);
    assert.equal(await metadata.load(), loaded);
    assert.deepEqual(h.scripts.slice(-compilePaths.length), compilePaths);
  }
});

test("failed or timed out compiler loads can be retried without restarting the app", async () => {
  for (const reason of ["network", "timeout", "missing-registration"]) {
    const h = loaderHarness({ held: [compiler] });
    await settleLoader();
    const { miniCInterface: metadata } = h.window.WebMarsModules;
    const failed = metadata.load();
    if (reason === "network") h.fail(compiler);
    else if (reason === "timeout") h.timers.values().next().value();
    else h.release(compiler, { skipRegistration: true });
    await assert.rejects(failed, /Failed to load file/);
    assert.equal(h.timers.size, 0);
    const retried = metadata.load();
    h.release(compiler);
    assert.equal((await retried).defaultTemplate, metadata.defaultTemplate);
    assert.equal(h.scripts.filter(src => src === compiler).length, 2);
  }
});

function resolveBootstrap(options) {
  const sandbox = {};
  sandbox.window = sandbox;
  vm.runInNewContext(bootstrapSource, sandbox);
  return sandbox.WebMarsModules.projectBootstrap.resolve({
    rootKey: value => String(value || "").toLowerCase(),
    createDefault: () => ({ rootPath: "project.p", isOpen: true, files: [{ path: "main.s", source: "default" }] }),
    normalizeLibrary: value => value,
    ...options
  });
}

test("a valid empty catalogue does not resurrect deleted projects from active or session snapshots", () => {
  const result = resolveBootstrap({ library: { projects: [], activeRootPath: "" },
    project: { rootPath: "deleted.p", files: [{ source: "deleted code" }] },
    session: { activeFileId: "old", files: [{ id: "old", name: "old.s", source: "deleted code", projectOwned: true }] }
  });
  assert.equal(result.library.projects.length, 0);
  assert.equal(result.project.isOpen, false);
  assert.equal(result.project.files.length, 0);
  assert.equal(result.session.files.length, 0);
  const context = vm.createContext({ ...result, bootstrapProject: result.project, bootstrapProjectLibrary: result.library,
    restoredSession: result.session, buildUpdateSession: null, INITIAL_SOURCE: "must not resurrect" });
  Object.assign(context, createWorkspace());
  const start = runtime.indexOf("const fallbackInitialFileId"), end = runtime.indexOf("\nconst store =", start);
  vm.runInContext(runtime.slice(start, end), context);
  assert.equal(vm.runInContext("initialActiveFile.source", context), "");
  assert.equal(vm.runInContext("initialActiveFile.projectOwned", context), false);
});

test("empty project catalogue retains independent editor files and their active selection", () => {
  const external = { id: "external", source: "independent", projectOwned: false };
  const result = resolveBootstrap({ library: { projects: [] }, session: { activeFileId: "old", files: [{ id: "old" }, external] } });
  assert.equal(result.session.files[0], external);
  assert.equal(result.session.activeFileId, "external");
});

test("committed catalogue takes precedence over an older active project; legacy sessions still migrate", () => {
  const project = { rootPath: "current.p", files: [{ source: "current" }] };
  const result = resolveBootstrap({ library: { activeRootPath: "current.p", projects: [project] }, project: { rootPath: "deleted.p" } });
  assert.equal(result.project, project);
  assert.equal(result.library.projects.length, 1);
  const legacy = { rootPath: "legacy.p" };
  assert.equal(resolveBootstrap({ project: legacy }).library.projects[0], legacy);
  let migrated;
  resolveBootstrap({ session: { files: [{ id: "local", name: "display.c", sourceProjectPath: "src/main.c", source: "unsaved", savedSource: "saved" },
    { id: "external", name: "external.s", source: "external", projectOwned: false }, null] },
    createDefault: options => { migrated = options; return { rootPath: "project.p", ...options }; }
  });
  assert.equal(migrated.files.length, 1);
  assert.equal(migrated.files[0].path, "src/main.c");
  assert.equal(migrated.files[0].savedSource, "saved");
});

test("startup never overlays another project's newer session on a same-named file", () => {
  const workspace = createWorkspace();
  const project = { isOpen: true, rootPath: "second.p", updatedAt: 1, files: [{ name: "main.s", source: "second project" }] };
  const draft = { projectRootPath: "first.p", updatedAt: 2, files: [
    { name: "main.s", source: "first project", projectOwned: true },
    { name: "external.s", source: "independent", projectOwned: false }
  ] };
  assert.deepEqual(Array.from(workspace.buildStartupEditorFiles(project, draft), item => item.source), ["second project", "independent"]);
  draft.projectRootPath = "SECOND.P";
  assert.equal(workspace.buildStartupEditorFiles(project, draft)[0].source, "first project");
  project.updatedAt = 3;
  assert.equal(workspace.buildStartupEditorFiles(project, draft)[0].source, "second project");
  assert.equal(workspace.buildStartupEditorFiles(project, draft, [], { buildUpdate: true })[0].source, "first project");
  delete draft.projectRootPath;
  assert.equal(workspace.buildStartupEditorFiles(project, draft)[0].source, "second project");
});

test("tracked recovery restores a dirty draft only on its original project and file revision", () => {
  const workspace = createWorkspace();
  const project = workspace.normalizeProjectData({
    id: "current-project", rootPath: "shared.p", updatedAt: 1,
    files: [{ id: "file", path: "main.s", source: "committed", savedSource: "committed", updatedAt: 4 }]
  });
  const file = { id: "file", name: "main.s", source: "draft", savedSource: "committed",
    draft: true, projectFileUpdatedAt: 4 };
  const session = { projectId: project.id, projectRootPath: project.rootPath, files: [file] };
  const restore = (target, draft = session) => workspace.buildStartupEditorFiles(target, draft);
  assert.deepEqual(Array.from(restore(project), entry => entry.source), ["draft"]);
  assert.equal(restore(project)[0].savedSource, "committed");

  const changed = { ...project, files: [{ ...project.files[0], source: "another tab", updatedAt: 5 }] };
  const restored = restore(changed);
  assert.deepEqual(Array.from(restored, entry => entry.source), ["another tab", "draft"]);
  assert.equal(restored[1].projectOwned, false);
  assert.notEqual(restored[1].id, file.id);
  assert.deepEqual(Array.from(restore({ ...project, id: "recreated" }), entry => entry.source), ["committed", "draft"]);
  assert.deepEqual(Array.from(restore(changed, { ...session, files: [{ ...file, draft: false }] }),
    entry => entry.source), ["another tab"]);

  const empty = resolveBootstrap({ library: { projects: [] }, session });
  const independent = restore(empty.project, empty.session);
  assert.deepEqual(Array.from(independent, entry => entry.source), ["draft"]);
  assert.equal(independent[0].projectOwned, false);
});

test("tracked recovery retains closed project files without opening their editor tabs", () => {
  const workspace = createWorkspace();
  const project = workspace.normalizeProjectData({
    id: "project", rootPath: "work.p",
    files: [{ id: "open", path: "open.s", source: "nop" }, { id: "closed", path: "closed.s", source: "keep" }]
  });
  const restored = workspace.buildStartupEditorFiles(project, {
    projectId: project.id, projectRootPath: project.rootPath, hasTabSelection: true,
    files: [{ id: "open", name: "open.s", source: "nop" }]
  });
  assert.deepEqual(Array.from(restored, file => file.id), ["open"]);
  assert.deepEqual(Array.from(project.files, file => file.id), ["open", "closed"]);
});

test("the resource package waits for usable UI and shares one versioned request", async () => {
  const requests = [];
  let finishPackage;
  const h = loaderHarness({
    fetchPackage(path) {
      requests.push(path);
      return new Promise(resolve => { finishPackage = resolve; });
    }
  });
  const { resources } = h.window.WebMarsModules.startup;
  function loadIndividualFile(path) {
    requests.push(path);
    return "individual file";
  }
  const index = resources.readText("./examples/examples.json", loadIndividualFile);
  const library = resources.readText("./libs/manifest.json", loadIndividualFile);
  await settleLoader();
  assert.deepEqual(requests, []);

  h.window.dispatchEvent({ type: "webmars:ui-usable" });
  await settleLoader();
  assert.deepEqual(requests, ["./assets/startup-resources.json?b=demo-build"]);

  finishPackage(new Response(JSON.stringify({ files: { "examples/examples.json": "packed index" } })));
  assert.deepEqual(await Promise.all([index, library]), ["packed index", "individual file"]);
  assert.deepEqual(requests, ["./assets/startup-resources.json?b=demo-build", "./libs/manifest.json"]);
  assert.equal(h.timers.size, 0);
});

test("oversized startup resource JSON is cancelled before parsing", async () => {
  let cancelled = false;
  let delivered = false;
  const response = {
    headers: { get: () => null },
    body: { getReader: () => ({
      async read() {
        if (delivered) return { done: true };
        delivered = true;
        return { done: false, value: new Uint8Array(MAX_STARTUP_PACKAGE_BYTES + 1) };
      },
      async cancel() { cancelled = true; },
      releaseLock() {}
    }) }
  };
  await assert.rejects(readBoundedStartupJson(response), /Startup package exceeds/);
  assert.equal(cancelled, true);
});

test("startup resource streams with excessive empty chunks are cancelled", async () => {
  const maximumChunks = 65_536;
  let chunksRead = 0;
  let cancelled = false;
  const response = {
    headers: { get: () => null },
    body: { getReader: () => ({
      async read() {
        chunksRead += 1;
        return chunksRead <= maximumChunks + 1
          ? { done: false, value: new Uint8Array(0) }
          : { done: true };
      },
      async cancel() { cancelled = true; },
      releaseLock() {}
    }) }
  };

  await assert.rejects(
    readBoundedStartupJson(response, 1),
    /Startup package contains more than 65536 chunks/
  );
  assert.equal(chunksRead, maximumChunks + 1);
  assert.equal(cancelled, true);
});

test("a stalled resource package aborts and all consumers fall back to individual assets", async () => {
  let receivedSignal;
  let finishBody;
  const h = loaderHarness({
    async fetchPackage(_path, { signal }) {
      receivedSignal = signal;
      return {
        ok: true,
        headers: { get: () => null },
        body: { getReader: () => {
          let waiting = false;
          return {
            read() {
              if (waiting) return Promise.resolve({ done: true });
              waiting = true;
              return new Promise(resolve => {
                finishBody = value => resolve({ done: false,
                  value: new TextEncoder().encode(JSON.stringify(value)) });
              });
            },
            async cancel() {},
            releaseLock() {}
          };
        } }
      };
    }
  });
  const { resources } = h.window.WebMarsModules.startup;
  const requested = [];
  const fallback = path => {
    requested.push(path);
    return path;
  };
  const first = resources.readText("./libs/manifest.json", fallback);
  const second = resources.readText("./tools/tools.json", fallback);
  h.window.dispatchEvent({ type: "webmars:ui-usable" });
  await settleLoader();
  assert.equal(receivedSignal.aborted, false);
  assert.deepEqual(requested, []);
  assert.equal(h.timers.size, 1);
  h.timers.values().next().value();
  assert.equal(await resources.files, null);
  assert.equal(receivedSignal.aborted, true);
  assert.deepEqual(await Promise.all([first, second]), ["./libs/manifest.json", "./tools/tools.json"]);
  assert.equal(h.timers.size, 0);

  finishBody({ files: { "libs/manifest.json": "late and obsolete" } });
  assert.equal(await resources.readText("./libs/manifest.json", fallback), "./libs/manifest.json");
});

const { createWorkspaceSession, installWorkspacePersistenceEvents } = (
  await loadScripts(["assets/js/app-modules/19-workspace-session.js"])
).WebMarsModules.workspaceSession;

const CURRENT_SESSION_KEY = "mars45-web-session-v3";
const LEGACY_SESSION_KEY = "mars45-web-session-v1";
const DRAFT_KEY = "mars45-web-session-server-draft-v1";
const UPDATE_KEY = "webmars-build-update-workspace-v1";

function sessionFixture(overrides = {}) {
  const values = new Map();
  const tabValues = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const sessionStorage = {
    getItem: key => tabValues.get(key) ?? null,
    setItem: (key, value) => tabValues.set(key, value),
    removeItem: key => tabValues.delete(key)
  };
  const { normalizeRestoredFile, normalizeWindowSessionData } = createWorkspace();
  const files = [
    { id: "dirty", name: "src/main.s", source: "uncommitted changes", savedSource: "original" },
    { id: "clean", name: "notes.txt", source: "notes", savedSource: "notes", projectOwned: false }
  ];
  const windowState = { windows: [{ id: "window-tool-timer", toolId: "timer" }] };
  const timers = new Map(), mirrors = [];
  const service = createWorkspaceSession({
    getLocalStorage: () => localStorage,
    getUpdateStorage: () => sessionStorage,
    readWorkspace: () => ({ files, activeFileId: "dirty", projectRootPath: "class.p" }),
    readWindowState: () => windowState,
    normalizeFile: normalizeRestoredFile,
    normalizeWindowState: normalizeWindowSessionData,
    saveMirror: payload => mirrors.push(payload),
    shouldSuppress: () => false,
    setTimer: (fn, delay) => {
      const key = Symbol();
      timers.set(key, { fn, delay });
      return key;
    },
    clearTimer: key => timers.delete(key),
    now: () => 521,
    ...overrides
  });
  return { service, values, tabValues, localStorage, sessionStorage, timers, mirrors };
}

test("workspace restore rejects oversized and overpopulated snapshots before normalizing", () => {
  const h = sessionFixture();
  const fallback = {
    files: [{ id: "fallback", name: "fallback.s", source: "nop" }],
    activeFileId: "fallback"
  };
  h.localStorage.setItem(LEGACY_SESSION_KEY, JSON.stringify(fallback));

  const current = {
    files: [{ id: "oversized", name: "oversized.s", source: "nop" }],
    activeFileId: "oversized"
  };
  h.localStorage.setItem(CURRENT_SESSION_KEY, " ".repeat(3_600_001) + JSON.stringify(current));
  assert.equal(h.service.loadWorkspaceSession().files[0].id, "fallback");

  const files = Array.from({ length: 4097 }, (_, index) => ({
    id: "overflow-" + index, name: "file-" + index + ".s", source: "nop"
  }));
  h.localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify({ files, activeFileId: files[0].id }));
  assert.equal(h.service.loadWorkspaceSession().files[0].id, "fallback");

  const largeSource = "x".repeat(3_600_001);
  const largeSession = sessionFixture({
    readWorkspace: () => ({
      files: [{ id: "large", name: "large.s", source: largeSource, savedSource: "" }],
      activeFileId: "large",
      projectRootPath: "large.p",
      project: { id: "large", files: [] }
    })
  });
  let flushCalled = false;
  let navigated = false;
  assert.equal(largeSession.service.reloadForBuildUpdate(() => { navigated = true; }, {
    canReload: () => true,
    flush: () => { flushCalled = true; return true; },
    allowUnload() {}
  }), false);
  assert.equal(flushCalled, false);
  assert.equal(navigated, false);
  assert.equal(largeSession.tabValues.has(UPDATE_KEY), false);
});

test("workspace recovery accepts an older session when the current snapshot is unusable", () => {
  const h = sessionFixture();
  h.localStorage.setItem(LEGACY_SESSION_KEY, JSON.stringify({
    files: [{ id: "legacy", name: "legacy.asm", source: "nop" }],
    activeFileId: "deleted",
    updatedAt: "456"
  }));
  h.localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify({ files: [] }));
  const earlier = h.service.loadWorkspaceSession();
  assert.equal(earlier.activeFileId, "legacy");
  assert.equal(earlier.updatedAt, 456);
  assert.equal(earlier.files[0].savedSource, "nop");

  assert.equal(h.service.persistWorkspaceSession(), true);
  assert.equal(h.service.loadWorkspaceSession().updatedAt, 521);
  assert.equal(h.service.loadWorkspaceSession().files[0].savedSource, "original");
  assert.equal(h.service.loadBuildUpdateSession(), null);
});

test("workspace saves keep unsaved code and use the smallest needed fallback under quota pressure", () => {
  const h = sessionFixture();
  let discardAllSavedSources = false;
  const attempts = [];
  h.localStorage.setItem = (key, value) => {
    if (key === CURRENT_SESSION_KEY) {
      const snapshot = JSON.parse(value);
      attempts.push(snapshot);
      if (snapshot.windowState || "savedSource" in snapshot.files[1]
          || discardAllSavedSources && "savedSource" in snapshot.files[0]) {
        throw new Error("quota");
      }
    }
    h.values.set(key, value);
  };

  assert.equal(h.service.persistWorkspaceSession(), true);
  assert.equal(attempts.length, 3);
  const smaller = JSON.parse(h.values.get(CURRENT_SESSION_KEY));
  assert.equal(smaller.windowState, null);
  assert.equal(smaller.files[0].savedSource, "original");
  assert.equal(smaller.files[0].source, "uncommitted changes");
  assert.equal(smaller.files[1].savedSource, undefined);
  assert.equal(JSON.stringify(h.mirrors[0]), JSON.stringify(smaller));
  assert.deepEqual(JSON.parse(h.values.get(DRAFT_KEY)).files, [
    { id: "dirty", name: "src/main.s", bytes: "uncommitted changes".length },
    { id: "clean", name: "notes.txt", bytes: "notes".length }
  ]);

  discardAllSavedSources = true;
  assert.equal(h.service.persistWorkspaceSession(), true);
  const smallest = JSON.parse(h.values.get(CURRENT_SESSION_KEY));
  assert.equal(smallest.files[0].savedSource, undefined);
  assert.equal(smallest.files[0].source, "uncommitted changes");
  assert.equal(h.service.loadWorkspaceSession().files[0].draft, true);
});

test("optional draft storage and mirroring failures do not downgrade workspace recovery", () => {
  for (const failedCopy of ["draft", "mirror", "both"]) {
    let stored = 0, mirrored = 0;
    const h = sessionFixture({ saveMirror: () => {
      mirrored++;
      if (failedCopy !== "draft") throw new Error("mirror unavailable");
    } });
    h.localStorage.setItem = (key, value) => {
      if (key === CURRENT_SESSION_KEY) stored++;
      if (key === DRAFT_KEY && failedCopy !== "mirror") throw new Error("quota");
      h.values.set(key, value);
    };
    assert.equal(h.service.persistWorkspaceSession(), true, failedCopy);
    assert.equal(stored, 1, failedCopy);
    assert.equal(mirrored, 1, failedCopy);
    const snapshot = JSON.parse(h.values.get(CURRENT_SESSION_KEY));
    assert.ok(snapshot.windowState, failedCopy);
    assert.equal(snapshot.files[0].savedSource, "original", failedCopy);
    assert.equal(snapshot.files[0].source, "uncommitted changes", failedCopy);
  }
});

test("workspace draft export uses current metadata without writing or reading a saved draft", () => {
  let suppress = false;
  const unavailable = () => { throw new Error("storage unavailable"); };
  const h = sessionFixture({ getLocalStorage: unavailable, shouldSuppress: () => suppress });
  h.values.set(DRAFT_KEY, JSON.stringify({ activeFileId: "other-tab" }));
  const exported = h.service.exportServerDraft();
  assert.equal(exported.activeFileId, "dirty");
  assert.equal(exported.files[0].name, "src/main.s");
  assert.equal(exported.files[0].source, undefined);
  assert.equal(h.mirrors.length, 0);
  assert.equal(JSON.parse(h.values.get(DRAFT_KEY)).activeFileId, "other-tab");
  suppress = true;
  assert.equal(h.service.exportServerDraft(), null);
});

test("workspace capture records the last committed file revision beside an unsaved draft", () => {
  const project = { id: "project", files: [{ id: "file", updatedAt: 200 }] };
  const h = sessionFixture({
    readWorkspace: () => ({
      project, projectRootPath: "project.p", activeFileId: "file",
      files: [{ id: "file", name: "main.s", source: "edited", savedSource: "committed" }]
    })
  });
  assert.equal(h.service.persistWorkspaceSession(), true);
  const { projectId, files: [file] } = h.service.loadWorkspaceSession();
  assert.equal(projectId, project.id);
  assert.equal(file.projectFileUpdatedAt, 200);
  assert.equal(file.draft, true);
  assert.equal(file.source, "edited");
});

test("workspace autosave coalesces rapid edits and can be cancelled before reset", () => {
  let suppress = false;
  const h = sessionFixture({ shouldSuppress: () => suppress });
  h.service.scheduleWorkspacePersist();
  const first = [...h.timers.keys()][0];
  h.service.scheduleWorkspacePersist();
  assert.equal(h.timers.size, 1);
  assert(!h.timers.has(first));
  const next = [...h.timers.keys()][0];
  assert.equal(h.timers.get(next).delay, 180);
  h.service.cancelScheduledSave();
  assert.equal(h.timers.size, 0);
  assert(!h.values.has(CURRENT_SESSION_KEY));
  suppress = true;
  h.service.scheduleWorkspacePersist();
  assert.equal(h.timers.size, 0);
  assert.equal(h.service.persistWorkspaceSession(), false);
});

test("browser lifecycle saves on exit and respects dirty and paused persistence states", () => {
  const listeners = new Map();
  const browser = {
    addEventListener: (name, callback) => { assert(!listeners.has(name)); listeners.set(name, callback); },
    setInterval: (callback, delay) => { assert.equal(delay, 120_000); listeners.set("timer", callback); }
  };
  const document = { visibilityState: "visible", addEventListener: browser.addEventListener };
  let skip = false, dirty = false, writes = 0, blocked = false;
  installWorkspacePersistenceEvents({
    browser, document, shouldSkip: () => skip, hasDirtyFiles: () => dirty, flush: () => { writes++; }
  });
  const event = { preventDefault: () => { blocked = true; } };
  listeners.get("beforeunload")(event);
  assert.equal(writes, 1);
  assert.equal(blocked, false);
  listeners.get("visibilitychange")();
  assert.equal(writes, 1);
  document.visibilityState = "hidden";
  listeners.get("visibilitychange")();
  listeners.get("pagehide")();
  listeners.get("timer")();
  assert.equal(writes, 4);

  dirty = true;
  listeners.get("beforeunload")(event);
  assert.equal(writes, 5);
  assert.equal(blocked, true);
  assert.equal(event.returnValue, "");

  skip = true;
  blocked = false;
  for (const handler of listeners.values()) handler(event);
  assert.equal(writes, 5);
  assert.equal(blocked, false);
});

test("an automatic reload requires an idle workspace and a confirmed recovery snapshot", () => {
  const h = sessionFixture();
  const env = vm.createContext({
    allowPageUnload: false, suppressPersistenceForResetReload: false, runActive: false, runPausedForInput: false,
    cloudSyncInFlight: false, pendingLaunchRoutes: 0, miniCCompileInProgress: false, transientDialogSystems: new Set(),
    window: {}, workspaceSession: h.service, flushPendingLocalPersistence: () => false
  });
  const start = runtime.indexOf("window.WebMarsBuildUpdateRuntime =");
  vm.runInContext(runtime.slice(start, runtime.indexOf("installWorkspacePersistenceEvents(", start)), env);
  const { reload } = env.window.WebMarsBuildUpdateRuntime;
  const unexpected = () => assert.fail("must not navigate");
  assert.equal(reload(unexpected), false);
  assert.equal(env.allowPageUnload, false);
  assert.equal(h.tabValues.size, 0);
  env.flushPendingLocalPersistence = value => h.service.persistWorkspaceSession(value);
  env.runPausedForInput = true;
  assert.equal(reload(unexpected), false);
  env.runPausedForInput = false;
  env.pendingLaunchRoutes = 1;
  assert.equal(reload(unexpected), false);
  env.pendingLaunchRoutes = 0;
  h.sessionStorage.setItem = () => { throw new Error("quota"); };
  assert.equal(reload(unexpected), false);
  h.sessionStorage.setItem = (key, value) => h.tabValues.set(key, value);
  assert.equal(reload(() => { throw new Error("navigation failed"); }), false);
  assert.equal(env.allowPageUnload, false);
  assert.equal(h.tabValues.size, 0);
  let navigationStarted = false;
  assert.equal(reload(() => {
    navigationStarted = true;
    assert.equal(env.allowPageUnload, true);
    assert.deepEqual(JSON.parse(h.tabValues.get(UPDATE_KEY)), JSON.parse(h.values.get(CURRENT_SESSION_KEY)));
    assert.equal(h.service.loadBuildUpdateSession().files[0].source, "uncommitted changes");
  }), true);
  assert.equal(navigationStarted, true);
  assert.equal(reload(unexpected), false);
});

test("first-visit project recovery timeout stays bounded below one second", async () => {
  const startupSource = await readFile(new URL("../assets/js/startup.mjs", import.meta.url), "utf8");
  const match = startupSource.match(/const PROJECT_RECOVERY_TIMEOUT_MS = ([\d_]+);/);
  assert.ok(match, "PROJECT_RECOVERY_TIMEOUT_MS must be defined in startup.mjs");
  const timeoutMs = Number(match[1].replaceAll("_", ""));
  assert.ok(Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= 1000, `Expected <= 1000ms, got ${timeoutMs}ms`);
});
