import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { startupStages } from "../../assets/js/startup.mjs";

export const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

const coreScripts = [...startupStages.engine.sources, "assets/js/i18n/en.js"];

function createLocalStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(String(key)) ? values.get(String(key)) : null;
    },
    setItem(key, value) {
      values.set(String(key), String(value));
    },
    removeItem(key) {
      values.delete(String(key));
    },
    clear() {
      values.clear();
    }
  };
}

export async function loadScripts(paths, sandbox = {}) {
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  for (const filename of paths) {
    const source = await readFile(resolve(projectRoot, filename), "utf8");
    vm.runInContext(source, context, { filename });
  }
  return context;
}

function createCoreContext(environment = {}) {
  return loadScripts(coreScripts, {
    console,
    localStorage: environment.localStorage || createLocalStorage(),
    setTimeout,
    clearTimeout
  });
}

export async function createJavaScriptEngine(options = {}, environment = {}) {
  const context = await createCoreContext(environment);
  context.__webMarsTestOptions = options;
  return vm.runInContext("createMarsEngine(__webMarsTestOptions)", context);
}

export async function loadMipsHistory() {
  const context = await loadScripts(["assets/js/app-modules/00-mips-history.js"]);
  return context.WebMarsModules.mipsHistory;
}

export async function loadInitialSource() {
  const context = await createCoreContext();
  return vm.runInContext("INITIAL_SOURCE", context);
}

export async function loadExampleCatalog(dependencies) {
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-public-library.js",
    "assets/js/app-modules/19-example-catalog.js"
  ], { URL, URLSearchParams, TextDecoder });
  return WebMarsModules.createExampleCatalog({ publicLibrary: WebMarsModules.publicLibrary, ...dependencies });
}

export async function loadRuntimeSettings() {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-settings.js"]);
  return context.WebMarsModules.runtimeSettings;
}

export async function loadRuntimeBenchmarks() {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-benchmarks.js"]);
  return context.WebMarsModules.runtimeBenchmarks;
}

export async function loadMiniCCompiler() {
  const context = await loadScripts([
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  return context.WebMarsModules?.miniCCompiler || context.MiniCCompiler;
}
