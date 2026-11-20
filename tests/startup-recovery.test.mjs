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

const settleLoader = () => new Promise(resolve => setImmediate(resolve));
const languageManifest = "./assets/js/i18n/languages.json";
const earlyModule = "./assets/js/app-modules/00-core.js";
const lastModule = "./assets/js/app-modules/20-app-runtime.js";

function loaderHarness({ fetch: fetchOverride, brokenScript = null } = {}) {
  const scripts = [], requests = [], events = [], timers = new Map();
  let time = 0, timerId = 0;
  const window = {
    WebMarsI18n: { getLanguage: () => "pt" },
    WebMarsAppVersion: { withVersion: path => path },
    dispatchEvent: event => events.push(event),
    setTimeout(callback, delay) { timers.set(++timerId, { callback, at: time + delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    fetch(src, options) {
      requests.push({ src, options });
      return fetchOverride?.(src, options, requests) ?? Promise.resolve(new Response(
        src === languageManifest ? JSON.stringify({ languages: ["en.js", "pt.js"] }) : "/* script */"
      ));
    }
  };
  const document = {
    createElement: tag => ({ tag, style: {} }),
    querySelector: () => ({ appendChild() {} }),
    head: { appendChild(node) {
      assert.equal(node.tag, "script");
      assert.equal(node.async, false);
      scripts.push(node.src);
      queueMicrotask(() => node.src === brokenScript ? node.onerror() : node.onload());
    } }
  };
  vm.runInNewContext(loaderSource, { window, document, Blob, AbortController,
    console: { error() {} },
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } }
  });
  return { window, scripts, requests, events, timers,
    async advance(ms) {
      time += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= time) { timers.delete(id); timer.callback(); }
      }
      await settleLoader();
    }
  };
}

test("startup downloads ahead, evaluates dependencies in order and stops on a module failure", async () => {
  for (const brokenScript of [null, earlyModule]) {
    const env = loaderHarness({ brokenScript });
    assert.ok(env.requests.some(request => request.src === lastModule));
    assert.equal(env.scripts.length, 0);
    await settleLoader();
    assert.ok(env.scripts.indexOf("./assets/js/i18n/pt.js") < env.scripts.indexOf(earlyModule));
    if (brokenScript) {
      assert.equal(env.scripts.at(-1), brokenScript);
      assert.equal(env.window.__marsWebAppBootstrapped, undefined);
      assert.equal(env.events.find(event => event.type === "webmars:scripts-loaded").detail.ok, false);
    } else {
      assert.equal(env.scripts.at(-1), lastModule);
      assert.equal(env.window.__marsWebAppBootstrapped, true);
      assert.equal(env.events.filter(event => event.type === "webmars:scripts-loaded").length, 1);
    }
    assert.equal(env.timers.size, 0);
  }
});

function abortedDownload(signal) {
  return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
}

test("startup skips a request after 4000 ms and retries only after normal downloads finish", async () => {
  let finishNormal;
  const env = loaderHarness({ fetch(src, options, requests) {
    const attempts = requests.filter(row => row.src === src).length;
    if (src === earlyModule && attempts === 1) return abortedDownload(options.signal);
    if (src === lastModule && attempts === 1) return new Promise(resolve => { finishNormal = resolve; });
  } });
  await settleLoader();
  await env.advance(3999);
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 1);
  finishNormal(new Response("normal download completed"));
  await settleLoader();
  await env.advance(1);
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 2);
  assert.equal(env.requests.findLast(row => row.src === earlyModule).options.cache, "reload");
  assert.equal(env.scripts.filter(src => src === earlyModule).length, 1);
  assert.equal(env.window.__marsWebAppBootstrapped, true);
});

test("startup defers HTTP failures until the remaining normal downloads finish", async () => {
  let finishNormal;
  const env = loaderHarness({ fetch(src, options, requests) {
    if (src === earlyModule && requests.filter(row => row.src === src).length === 1) {
      return Promise.resolve(new Response("", { status: 503 }));
    }
    if (src === lastModule) return new Promise(resolve => { finishNormal = resolve; });
  } });
  await settleLoader();
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 1);
  finishNormal(new Response("normal"));
  await settleLoader();
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 2);
  assert.equal(env.window.__marsWebAppBootstrapped, true);
});

test("body progress keeps a slow download alive beyond 4000 ms", async () => {
  let stream;
  const env = loaderHarness({ fetch(src, options) {
    if (src === earlyModule) return Promise.resolve(new Response(new ReadableStream({
      start(controller) {
        stream = controller;
        options.signal.addEventListener("abort", () => controller.error(new Error("aborted")));
      }
    })));
  } });
  await settleLoader();
  for (let index = 0; index < 3; index++) {
    await env.advance(3000);
    stream.enqueue(new Uint8Array([32]));
    await settleLoader();
  }
  stream.close();
  await settleLoader();
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 1);
  assert.equal(env.window.__marsWebAppBootstrapped, true);
});

test("a stalled body is skipped even when its response headers arrived", async () => {
  let aborted = false;
  const env = loaderHarness({ fetch(src, options, requests) {
    if (src === earlyModule && requests.filter(row => row.src === src).length === 1) {
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        options.signal.addEventListener("abort", () => {
          aborted = true;
          controller.error(new Error("aborted"));
        });
      } })));
    }
  } });
  await settleLoader();
  await env.advance(4000);
  assert.equal(aborted, true);
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 2);
  assert.equal(env.window.__marsWebAppBootstrapped, true);
});

test("persistent module failures stop evaluation and report one startup failure", async () => {
  const env = loaderHarness({ fetch(src, options) {
    if (src === earlyModule) return abortedDownload(options.signal);
  } });
  await settleLoader();
  await env.advance(4000);
  assert.equal(env.requests.filter(row => row.src === earlyModule).length, 2);
  await env.advance(10000);
  assert.equal(env.window.__marsWebAppBootstrapped, undefined);
  assert.ok(!env.scripts.includes(earlyModule));
  assert.ok(!env.scripts.includes(lastModule));
  assert.equal(env.events.filter(event => event.type === "webmars:startup-failed").length, 1);
  assert.equal(env.timers.size, 0);
});

test("an unavailable language manifest is retried and retains the English fallback", async () => {
  const env = loaderHarness({ fetch(src) {
    if (src === languageManifest) return Promise.resolve(new Response("", { status: 503 }));
  } });
  await settleLoader();
  assert.equal(env.requests.filter(row => row.src === languageManifest).length, 2);
  assert.ok(env.scripts.includes("./assets/js/i18n/en.js"));
  assert.ok(!env.scripts.includes("./assets/js/i18n/pt.js"));
  assert.equal(env.window.__marsWebAppBootstrapped, true);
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
