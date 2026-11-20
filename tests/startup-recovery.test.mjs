import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const read = file => readFile(new URL(`../assets/js/app-modules/${file}`, import.meta.url), "utf8");
const metadataSource = await read("17-mini-c-interface.js");
const compilerSource = await read("17-mini-c-compiler.js");
const bootstrapSource = await read("20-project-bootstrap.js");
const runtime = await read("20-app-runtime.js");
const loaderSource = await readFile(new URL("../assets/js/app.bundle.js", import.meta.url), "utf8");

const i18nSource = await read("00-i18n.js");
const settleLoader = () => new Promise(resolve => setImmediate(resolve));
const engine = "./assets/js/app-modules/startup-engine.js";
const ui = "./assets/js/app-modules/startup-ui.js";
const portugueseUi = "./assets/js/app-modules/startup-ui.pt.js";
const activeCatalog = "./assets/js/i18n/pt.js";
const englishCatalog = "./assets/js/i18n/en.js";

function loaderHarness({ packaged = true, language = "pt", fail = [], held = [] } = {}) {
  const scripts = [], events = [], pending = [];
  const window = {
    navigator: { languages: [language] },
    WebMarsAppVersion: { withVersion: path => `${path}?b=demo-build` },
    dispatchEvent: event => events.push(event)
  };
  const document = {
    createElement: tag => ({ tag, style: {} }),
    querySelector(selector) {
      return selector === 'meta[name="webmars-startup-packages"]'
        ? { content: packaged ? "1" : "" }
        : { appendChild() {} };
    },
    head: { appendChild(node) {
      assert.equal(node.tag, "script");
      assert.equal(node.async, false);
      assert.match(node.src, /\?b=demo-build$/);
      const src = node.src.split("?")[0];
      scripts.push(src);
      pending.push({ src, node });
      queueMicrotask(settleScripts);
    } }
  };
  window.document = document;
  const context = vm.createContext({
    window, document, console: { error() {} },
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } }
  });
  const heldScripts = new Set(held);
  function settleScripts() {
    while (pending.length && !heldScripts.has(pending[0].src)) {
      const { src, node } = pending.shift();
      if (fail.includes(src)) { node.onerror(); continue; }
      if (src === engine || src.endsWith("/00-i18n.js")) vm.runInContext(i18nSource, context);
      if ([englishCatalog, ui, portugueseUi].includes(src)) window.WebMarsI18n.registerLanguage("en", {});
      if ([activeCatalog, portugueseUi].includes(src)) window.WebMarsI18n.registerLanguage("pt", {});
      node.onload();
    }
  }
  vm.runInContext(loaderSource, context);
  return { window, scripts, events, release(src) { heldScripts.delete(src); settleScripts(); } };
}

test("packaged startup waits for the engine then loads one interface package for the active language", async () => {
  const h = loaderHarness({ held: [engine, portugueseUi] });
  assert.deepEqual(h.scripts, [engine]);
  assert.equal(h.events[0].detail.stage, "engine");
  h.release(engine);
  await settleLoader();
  assert.equal(h.events[1].detail.stage, "interface");
  assert.deepEqual(h.scripts, [engine, portugueseUi]);
  assert.equal(h.window.__marsWebAppBootstrapped, undefined);
  h.release(portugueseUi);
  await settleLoader();
  assert.ok(h.window.WebMarsI18n.hasLanguage("pt"));
  assert.equal(h.window.__marsWebAppBootstrapped, true);
  assert.equal(h.events.find(e => e.type === "webmars:scripts-loaded").detail.ok, true);
});

test("packaged startup uses the English interface package if the localized package fails", async () => {
  for (const language of ["en", "pt"]) {
    const h = loaderHarness({ language, fail: [portugueseUi] });
    await settleLoader();
    assert.deepEqual(h.scripts, language === "en" ? [engine, ui] : [engine, portugueseUi, ui]);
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

function lazyCompiler() {
  const scripts = [], timers = new Map();
  const sandbox = { URL, console, setTimeout(callback) { timers.set(1, callback); return 1; }, clearTimeout(id) { timers.delete(id); },
    WebMarsAppVersion: { withVersion: path => `${path}?v=0.6.5` },
    document: { currentScript: { src: "https://example.test/mips/assets/js/app-modules/17-mini-c-interface.js?v=0.6.5" },
      createElement: () => ({ remove() { this.removed = true; } }), head: { appendChild(script) { scripts.push(script); } } }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(metadataSource, context);
  return { context, sandbox, scripts, timers, metadata: sandbox.WebMarsModules.miniCInterface };
}

test("editor metadata loads without fetching the compiler; concurrent requests share one load", async () => {
  const h = lazyCompiler();
  assert.equal(h.scripts.length, 0);
  assert.equal(h.metadata.isSourceFile("main.C0"), true);
  assert.equal(h.metadata.deriveGeneratedAsmName("src/main.c"), "main.generated.s");
  const first = h.metadata.load(), second = h.metadata.load();
  assert.equal(first, second);
  assert.equal(h.scripts.length, 1);
  assert.equal(h.scripts[0].src, "https://example.test/mips/assets/js/app-modules/17-mini-c-compiler.js?v=0.6.5");
  vm.runInContext(compilerSource, h.context);
  h.scripts[0].onload();
  const compiler = await first;
  const result = compiler.compile("int main(void) { return 0; }", { sourceName: "main.c" });
  assert.equal(result.ok, true);
  assert.equal(await h.metadata.load(), compiler);
  assert.equal(h.scripts.length, 1);
});

test("failed or timed out compiler loads can be retried without restarting the app", async () => {
  for (const reason of ["network", "timeout", "missing-registration"]) {
    const h = lazyCompiler();
    const failed = h.metadata.load();
    if (reason === "network") h.scripts[0].onerror();
    else if (reason === "timeout") h.timers.get(1)();
    else h.scripts[0].onload();
    await assert.rejects(failed, /Failed to load file/);
    assert.equal(h.scripts[0].removed, true);
    const retried = h.metadata.load();
    vm.runInContext(compilerSource, h.context);
    h.scripts[1].onload();
    assert.equal((await retried).defaultTemplate, h.metadata.defaultTemplate);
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
  for (const name of ["buildStartupEditorFiles", "resolveStartupActiveFileId"]) {
    vm.runInContext(runtime.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, "m"))[0], context);
  }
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
  const context = vm.createContext({
    normalizeProjectRootKey: value => String(value || "").toLowerCase(),
    mapProjectFilesToEditorFiles(files, fallback, { preferFallbackSource }) {
      return files.map(file => ({
        ...file,
        source: preferFallbackSource ? fallback.find(item => item.name === file.name)?.source ?? file.source : file.source
      }));
    },
    collectSessionExternalEditorFiles(files) {
      return files.filter(file => file.projectOwned === false);
    }
  });
  const code = runtime.match(/^function buildStartupEditorFiles\([\s\S]*?^\}/m)[0];
  vm.runInContext(code, context);
  const project = { isOpen: true, rootPath: "second.p", updatedAt: 1, files: [{ name: "main.s", source: "second project" }] };
  const draft = { projectRootPath: "first.p", updatedAt: 2, files: [
    { name: "main.s", source: "first project", projectOwned: true },
    { name: "external.s", source: "independent", projectOwned: false }
  ] };
  assert.deepEqual(Array.from(context.buildStartupEditorFiles(project, draft), item => item.source), ["second project", "independent"]);
  draft.projectRootPath = "SECOND.P";
  assert.equal(context.buildStartupEditorFiles(project, draft)[0].source, "first project");
  project.updatedAt = 3;
  assert.equal(context.buildStartupEditorFiles(project, draft)[0].source, "second project");
  assert.equal(context.buildStartupEditorFiles(project, draft, [], { buildUpdate: true })[0].source, "first project");
  delete draft.projectRootPath;
  assert.equal(context.buildStartupEditorFiles(project, draft)[0].source, "second project");
});

test("the resource package waits for usable UI and shares one versioned request", async () => {
  const startupResourceCode = runtime.slice(
    runtime.indexOf("const startupUiUsable"),
    runtime.indexOf("const preferences = loadPreferences();")
  );
  const requests = [];
  let showUi;
  let finishPackage;
  const readResource = vm.runInNewContext(`${startupResourceCode}\nloadStartupTextResource;`, {
    window: {
      addEventListener(name, listener) {
        assert.equal(name, "webmars:ui-usable");
        showUi = listener;
      },
      WebMarsAppVersion: { withVersion: (path) => `${path}?b=build` }
    },
    document: { querySelector: () => ({ content: "1" }) },
    fetch(path) {
      requests.push(path);
      return new Promise((resolve) => { finishPackage = resolve; });
    },
    loadTextResource(path) {
      requests.push(path);
      return "individual file";
    }
  });

  const index = readResource("./examples/examples.json");
  const library = readResource("./libs/manifest.json");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests, []);

  showUi();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests, ["./assets/startup-resources.json?b=build"]);

  finishPackage(new Response(JSON.stringify({ files: { "examples/examples.json": "packed index" } })));
  assert.deepEqual(await Promise.all([index, library]), ["packed index", "individual file"]);
  assert.deepEqual(requests, ["./assets/startup-resources.json?b=build", "./libs/manifest.json"]);
});

test("an automatic reload requires an idle workspace and a confirmed recovery snapshot", () => {
  const snapshot = { files: [{ source: "uncommitted changes", savedSource: "original" }] };
  const saved = new Map();
  const env = vm.createContext({
    allowPageUnload: false, suppressPersistenceForResetReload: false, runActive: false, runPausedForInput: false,
    cloudSyncInFlight: false, pendingLaunchRoutes: 0, miniCCompileInProgress: false, transientDialogSystems: new Set(),
    BUILD_UPDATE_SESSION_KEY: "snapshot",
    window: { sessionStorage: {
      setItem(key, value) { saved.set(key, value); },
      removeItem(key) { saved.delete(key); }
    } },
    captureWorkspaceSession: () => snapshot,
    flushPendingLocalPersistence: () => false
  });
  for (const name of ["clearBuildUpdateSession", "reloadForBuildUpdate"]) {
    vm.runInContext(runtime.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, "m"))[0], env);
  }
  const unexpected = () => assert.fail("must not navigate");
  assert.equal(env.reloadForBuildUpdate(unexpected), false);
  assert.equal(env.allowPageUnload, false);
  assert.equal(saved.size, 0);
  env.flushPendingLocalPersistence = value => value === snapshot;
  env.runPausedForInput = true;
  assert.equal(env.reloadForBuildUpdate(unexpected), false);
  env.runPausedForInput = false;
  env.pendingLaunchRoutes = 1;
  assert.equal(env.reloadForBuildUpdate(unexpected), false);
  env.pendingLaunchRoutes = 0;
  env.window.sessionStorage.setItem = () => { throw new Error("quota"); };
  assert.equal(env.reloadForBuildUpdate(unexpected), false);
  env.window.sessionStorage.setItem = (key, value) => saved.set(key, value);
  assert.equal(env.reloadForBuildUpdate(() => { throw new Error("navigation failed"); }), false);
  assert.equal(env.allowPageUnload, false);
  assert.equal(saved.size, 0);
  let navigationStarted = false;
  assert.equal(env.reloadForBuildUpdate(() => {
    navigationStarted = true;
    assert.equal(env.allowPageUnload, true);
    assert.deepEqual(JSON.parse(saved.get("snapshot")), snapshot);
  }), true);
  assert.equal(navigationStarted, true);
  assert.equal(env.reloadForBuildUpdate(unexpected), false);
});
