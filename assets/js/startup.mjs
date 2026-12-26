const modules = "assets/js/app-modules/";
const references = "assets/js/reference/";

// Classic scripts inside each stage still share bindings. This is the single
// ordered plan for development, packaging and the startup compatibility tests.
export const startupStages = {
  engine: {
    bundle: modules + "startup-engine.js",
    sources: [
      modules + "00-i18n.js",
      references + "pseudo-ops.generated.js",
      references + "instructions.generated.js",
      references + "syscalls.generated.js",
      modules + "00-core-store.js",
      modules + "00-mips-assembly.js",
      modules + "00-mips-history.js",
      modules + "00-mips-runtime-state.js",
      modules + "00-mips-syscalls.js",
      modules + "00-core.js",
      modules + "20-project-repository.js"
    ]
  },
  interface: {
    bundle: modules + "startup-ui.js",
    sources: [
      modules + "05-layout-config.js",
      modules + "09-ui-translation.js",
      modules + "10-ui.js",
      modules + "10-ui-editor.js",
      modules + "11-ui-file-manager.js",
      modules + "12-ui-tool-manager.js",
      modules + "13-ui-menu-system.js",
      modules + "15-help-resources.js",
      modules + "15-help-system.js",
      modules + "17-mini-c-interface.js",
      modules + "19-mini-c-workspace.js",
      modules + "20-project-bootstrap.js",
      modules + "18-runtime-browser-storage.js",
      modules + "19-runtime-settings.js",
      modules + "19-runtime-benchmarks.js",
      modules + "19-http-response.js",
      modules + "19-public-library.js",
      modules + "19-public-projects.js",
      modules + "19-example-catalog.js",
      modules + "19-project-workspace.js",
      modules + "19-project-files.js",
      modules + "19-project-storage.js",
      modules + "19-workspace-session.js",
      modules + "19-cloud-projects.js",
      modules + "19-cloud-client.js",
      modules + "19-cloud-project-sync.js",
      modules + "19-midi-audio.js",
      modules + "19-runtime-io.js",
      modules + "19-run-scheduler.js",
      modules + "19-runtime-snapshots.js",
      modules + "21-project-manager.js",
      modules + "20-feedback.js",
      modules + "20-app-runtime.js"
    ]
  },
  compiler: {
    bundle: modules + "17-mini-c-compiler.js",
    sources: [
      modules + "17-mini-c-preprocessor.js",
      modules + "17-mini-c-syntax.js",
      modules + "17-mini-c-codegen.js",
      modules + "17-mini-c-compiler.js"
    ]
  }
};

export const englishCatalogPath = "assets/js/i18n/en.js";
export const resourcePackagePath = "assets/startup-resources.json";
export const MAX_STARTUP_PACKAGE_BYTES = 16 * 1024 * 1024;
const MAX_STARTUP_PACKAGE_CHUNKS = 65_536;
const RESOURCE_PACKAGE_TIMEOUT_MS = 5_000;
const LANGUAGE_STARTUP_TIMEOUT_MS = 5_000;
const PROJECT_RECOVERY_TIMEOUT_MS = 2_500;
const SCRIPT_LOAD_TIMEOUT_MS = 30_000;

export async function readBoundedStartupJson(response, maximumBytes = MAX_STARTUP_PACKAGE_BYTES) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new TypeError("Startup package response limit must be a positive safe integer.");
  }
  const body = response?.body;
  const contentLength = response?.headers?.get?.("content-length");
  if (typeof contentLength === "string" && /^\d+$/.test(contentLength)
      && Number(contentLength) > maximumBytes) {
    try { await body?.cancel(); } catch { /* preserve the size-limit error */ }
    throw new RangeError(`Startup package exceeds the ${maximumBytes}-byte limit.`);
  }
  if (!body || typeof body.getReader !== "function") {
    throw new TypeError("Startup package has no readable response body.");
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let bytes = 0;
  let chunkCount = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (chunkCount >= MAX_STARTUP_PACKAGE_CHUNKS) {
        throw new RangeError(`Startup package contains more than ${MAX_STARTUP_PACKAGE_CHUNKS} chunks.`);
      }
      chunkCount += 1;
      const size = value?.byteLength;
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new TypeError("Startup package stream yielded a non-byte chunk.");
      }
      if (bytes + size > maximumBytes) {
        throw new RangeError(`Startup package exceeds the ${maximumBytes}-byte limit.`);
      }
      bytes += size;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join(""));
  } catch (error) {
    try { await reader.cancel(error); } catch { /* preserve the original error */ }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function createStartupResources({
  uiUsable, loadPackage, setTimer = setTimeout, clearTimer = clearTimeout
}) {
  const files = uiUsable.then(async () => {
    const controller = new AbortController();
    let timer;
    try {
      const deadline = new Promise(resolve => {
        timer = setTimer(() => {
          resolve(null);
          controller.abort();
        }, RESOURCE_PACKAGE_TIMEOUT_MS);
      });
      const payload = await Promise.race([loadPackage(controller.signal), deadline]);
      const files = payload?.files;
      return files && typeof files === "object" && !Array.isArray(files) ? files : null;
    } catch {
      return null;
    } finally {
      if (timer !== undefined) clearTimer(timer);
    }
  });
  return {
    files,
    async readText(path, loadIndividualFile) {
      const text = (await files)?.[path.replace(/^\.\//, "")];
      return typeof text === "string" ? text : loadIndividualFile(path);
    }
  };
}

export function createCompilerLoader({ scripts, loadScript, getCompiler, loadError }) {
  let pending;
  return function loadCompiler() {
    const existing = getCompiler();
    if (typeof existing?.compile === "function") return Promise.resolve(existing);
    if (pending) return pending;

    pending = (async () => {
      for (const script of scripts) await loadScript(script);
      const compiler = getCompiler();
      if (typeof compiler?.compile !== "function") throw loadError();
      return compiler;
    })().catch(() => { throw loadError(); }).finally(() => { pending = null; });
    return pending;
  };
}

function scriptUrl(scope, path) {
  const url = `./${path}`;
  return scope.WebMarsAppVersion?.withVersion?.(url) || url;
}

function loadClassicScript(scope, document, path) {
  const src = scriptUrl(scope, path);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    let timer;
    function settle(loaded) {
      if (timer !== undefined) scope.clearTimeout(timer);
      script.onload = script.onerror = null;
      if (loaded) resolve();
      else {
        script.remove();
        reject(`./${path}`);
      }
    }
    script.onload = () => settle(true);
    script.onerror = () => settle(false);
    timer = scope.setTimeout(script.onerror, SCRIPT_LOAD_TIMEOUT_MS);
    document.head.appendChild(script);
  });
}

async function waitForActiveLanguage(scope, i18n, language) {
  const timedOut = Symbol("language-startup-timeout");
  let timer;
  try {
    const deadline = new Promise(resolve => {
      timer = scope.setTimeout(() => resolve(timedOut), LANGUAGE_STARTUP_TIMEOUT_MS);
    });
    // A late catalog can still be registered and repaint the usable UI.
    const result = await Promise.race([i18n.ensureLanguage(language), deadline]);
    if (result === timedOut) {
      scope.console?.warn?.("[mars-web] Active language catalog did not load before the startup deadline.");
      return false;
    }
    return result === true;
  } finally {
    if (timer !== undefined) scope.clearTimeout(timer);
  }
}

async function resolveProjectRecovery(scope, pending) {
  let timer;
  try {
    const deadline = new Promise(resolve => {
      timer = scope.setTimeout(() => resolve({ unverified: true }), PROJECT_RECOVERY_TIMEOUT_MS);
    });
    return await Promise.race([pending, deadline]);
  } finally {
    if (timer !== undefined) scope.clearTimeout(timer);
  }
}

function dispatch(scope, name, detail) {
  try {
    scope.dispatchEvent(new scope.CustomEvent(name, { detail }));
  } catch {
    scope.dispatchEvent(new scope.Event(name));
  }
}

export function reportStartupFailure(scope, document, failedModule) {
  scope.console.error(`[mars-web] Failed to load module: ${failedModule}`);
  const message = document.createElement("pre");
  message.textContent = `MARS web loader error: failed to load ${failedModule}`;
  message.style.color = "#8b0000";
  message.style.padding = "8px";
  (document.querySelector("#app") || document.body).appendChild(message);
  dispatch(scope, "webmars:startup-failed", { failedModule });
  dispatch(scope, "webmars:scripts-loaded", { ok: false, failedModule });
}

export async function startWebMars(scope, document) {
  if (scope.__marsWebAppBootstrapped || scope.__webMarsStartupFailed === true || scope.WebMarsModules?.startup) return;
  const packaged = document.querySelector('meta[name="webmars-startup-packages"]')?.content === "1";
  const stagePaths = stage => packaged ? [stage.bundle] : stage.sources;
  const loadScript = path => loadClassicScript(scope, document, path);
  const registry = scope.WebMarsModules ||= {};
  const uiUsable = new Promise(resolve => {
    if (scope.__webMarsUiUsable === true) resolve();
    else scope.addEventListener("webmars:ui-usable", resolve, { once: true });
  });
  const resources = createStartupResources({
    uiUsable,
    setTimer: (callback, delay) => scope.setTimeout(callback, delay),
    clearTimer: timer => scope.clearTimeout(timer),
    async loadPackage(signal) {
      if (!packaged) return null;
      const path = `./${resourcePackagePath}`;
      const response = await scope.fetch(scope.WebMarsAppVersion?.withVersion?.(path) || path, { signal });
      return response.ok ? readBoundedStartupJson(response) : null;
    }
  });
  const loadCompiler = createCompilerLoader({
    scripts: stagePaths(startupStages.compiler),
    loadScript,
    getCompiler: () => registry.miniCCompiler,
    loadError: () => new Error(scope.WebMarsI18n?.t?.("Failed to load file.") || "Failed to load file.")
  });
  registry.startup = { uiUsable, resources, loadCompiler, loadScript };

  try {
    dispatch(scope, "webmars:startup-stage", { stage: "engine" });
    for (const path of stagePaths(startupStages.engine)) await loadScript(path);
    const repository = scope.WebMarsProjectRepository;
    const pendingRecovery = repository?.recoverStartupLibrary();
    const recovery = pendingRecovery && resolveProjectRecovery(scope, pendingRecovery);

    dispatch(scope, "webmars:startup-stage", { stage: "interface" });
    const i18n = scope.WebMarsI18n;
    if (!packaged) await loadScript(englishCatalogPath);
    const language = i18n.getLanguage();
    const hasLanguage = i18n.hasLanguage(language);
    if (packaged && !hasLanguage) {
      // The release shell preloads this bundle in the head. This fallback
      // covers direct loader use when the active catalog still needs loading.
      const preload = document.createElement("link");
      preload.rel = "preload";
      preload.as = "script";
      preload.href = scriptUrl(scope, startupStages.interface.bundle);
      document.head.appendChild(preload);
    }
    if (!hasLanguage) await waitForActiveLanguage(scope, i18n, language);
    // The runtime consumes this recovery result synchronously while seeding
    // project state. The head preloads let its bundle download in parallel
    // without starting writable state from an unverified empty catalogue.
    if (repository) registry.startup.projectLibraryRecovery = recovery ? await recovery : { hadValidLocal: true };
    for (const path of stagePaths(startupStages.interface)) await loadScript(path);
  } catch (error) {
    const failedModule = typeof error === "string" ? error : String(error?.message || error);
    reportStartupFailure(scope, document, failedModule);
    return;
  }
  scope.__marsWebAppBootstrapped = true;
  dispatch(scope, "webmars:scripts-loaded", { ok: true });
}
