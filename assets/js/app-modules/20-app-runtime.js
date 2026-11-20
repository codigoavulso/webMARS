injectRuntimeStyles();

const startupUiUsable = new Promise((resolve) => {
  if (window.__webMarsUiUsable === true) resolve();
  else window.addEventListener("webmars:ui-usable", resolve, { once: true });
});
const startupResourceFiles = startupUiUsable.then(async () => {
  if (document.querySelector('meta[name="webmars-startup-packages"]')?.content !== "1") return null;
  try {
    const path = "./assets/startup-resources.json";
    const response = await fetch(window.WebMarsAppVersion?.withVersion?.(path) || path);
    if (!response.ok) return null;
    const payload = await response.json();
    const files = payload?.files;
    return files && typeof files === "object" && !Array.isArray(files) ? files : null;
  } catch {
    // Source deployments and missing optional packages use the individual files.
    return null;
  }
});

async function loadStartupTextResource(path) {
  const files = await startupResourceFiles;
  const text = files?.[path.replace(/^\.\//, "")];
  return typeof text === "string" ? text : loadTextResource(path);
}

const preferences = loadPreferences();
const runtimeSettings = { ...DEFAULT_SETTINGS };

const moduleRegistry = (typeof window !== "undefined" ? window.WebMarsModules : globalThis.WebMarsModules) || {};
const runtimeCoreStoreModule = moduleRegistry.coreStore;
const runtimeSettingsModule = moduleRegistry.runtimeSettings;
const runtimeBenchmarksModule = moduleRegistry.runtimeBenchmarks;
const publicLibraryModule = moduleRegistry.publicLibrary;
const usageStatisticsModule = moduleRegistry.usageStatistics;
const miniCCompilerModule = moduleRegistry.miniCInterface;
const fileKindsModule = moduleRegistry.fileKinds;

if (!runtimeCoreStoreModule || typeof runtimeCoreStoreModule.createStore !== "function") {
  throw new Error("[mars-web] coreStore module was not loaded before app runtime.");
}
if (
  !runtimeSettingsModule
  || typeof runtimeSettingsModule.sanitizeMemoryGb !== "function"
  || typeof runtimeSettingsModule.parseAddressPreference !== "function"
  || typeof runtimeSettingsModule.applyThemePreference !== "function"
) {
  throw new Error("[mars-web] runtimeSettings module was not loaded before app runtime.");
}
if (!runtimeBenchmarksModule || typeof runtimeBenchmarksModule.createBenchmarkCollector !== "function") {
  throw new Error("[mars-web] runtimeBenchmarks module was not loaded before app runtime.");
}
if (!publicLibraryModule
  || typeof publicLibraryModule.parseLaunchRoute !== "function"
  || typeof publicLibraryModule.requestJson !== "function"
  || typeof publicLibraryModule.resolveExampleRegistryId !== "function"
  || typeof publicLibraryModule.hasNextPublicationPage !== "function") {
  throw new Error("[mars-web] publicLibrary module was not loaded before app runtime.");
}
if (!usageStatisticsModule || typeof usageStatisticsModule.createUsageStatisticsWindow !== "function") {
  throw new Error("[mars-web] usageStatistics module was not loaded before app runtime.");
}
if (!miniCCompilerModule
  || typeof miniCCompilerModule.load !== "function"
  || typeof miniCCompilerModule.isSourceFile !== "function"
  || typeof miniCCompilerModule.deriveGeneratedAsmName !== "function"
  || typeof miniCCompilerModule.defaultTemplate !== "string"
  || !miniCCompilerModule.defaultTemplate.trim()
) {
  throw new Error("[mars-web] miniCInterface module was not loaded before app runtime.");
}
if (!fileKindsModule
  || typeof fileKindsModule.classifyFileName !== "function"
  || typeof fileKindsModule.isCSourceFile !== "function"
  || typeof fileKindsModule.isCFamilyFile !== "function"
  || typeof fileKindsModule.isAssemblySourceFile !== "function"
) {
  throw new Error("[mars-web] fileKinds module was not loaded before app runtime.");
}

const { createStore: runtimeCreateStore } = runtimeCoreStoreModule;
const { createBenchmarkCollector } = runtimeBenchmarksModule;
const {
  MIN_MEMORY_GB,
  MAX_MEMORY_GB,
  DEFAULT_MEMORY_GB,
  DEFAULT_MAX_BACKSTEPS,
  MIN_MAX_BACKSTEPS,
  MAX_MAX_BACKSTEPS,
  sanitizeMemoryGb,
  sanitizeMaxBacksteps,
  isValidAddressPreference,
  parseAddressPreference,
  memoryGbToBytes,
  getI18nApi,
  applyLanguagePreference,
  getAvailableLanguages,
  getAvailableThemes,
  sanitizeTheme,
  applyThemePreference
} = runtimeSettingsModule;

applyLanguagePreference(preferences.language);
applyThemePreference(preferences.theme);

runtimeSettings.startAtMain = preferences.startAtMain;
runtimeSettings.delayedBranching = preferences.delayedBranching;
runtimeSettings.warningsAreErrors = preferences.warningsAreErrors;
runtimeSettings.assembleOnOpen = preferences.assembleOnOpen;
runtimeSettings.assembleAll = preferences.assembleAll;
runtimeSettings.extendedAssembler = preferences.extendedAssembler;
runtimeSettings.strictMarsCompatibility = preferences.strictMarsCompatibility;
runtimeSettings.selfModifyingCode = preferences.selfModifyingCode;
runtimeSettings.popupSyscallInput = preferences.popupSyscallInput;
runtimeSettings.programArguments = preferences.programArguments;
runtimeSettings.programArgumentsLine = preferences.programArgumentsText || "";
runtimeSettings.maxBacksteps = sanitizeMaxBacksteps(preferences.maxBacksteps, DEFAULT_SETTINGS.maxBacksteps);
runtimeSettings.maxMemoryBytes = memoryGbToBytes(preferences.maxMemoryGb ?? DEFAULT_MEMORY_GB);

const memoryPresets = (typeof MEMORY_CONFIG_PRESETS === "object" && MEMORY_CONFIG_PRESETS) || {};

function resolveMemoryPreset(preferenceState) {
  const preferred = String(preferenceState.memoryConfiguration || "Default");
  const preset = memoryPresets[preferred] || memoryPresets.Default || DEFAULT_MEMORY_MAP;
  return { id: preferred, map: { ...DEFAULT_MEMORY_MAP, ...preset } };
}

const initialMemorySelection = resolveMemoryPreset(preferences);
const initialMemoryMap = {
  ...initialMemorySelection.map,
  exceptionHandlerAddress: parseAddressPreference(
    preferences.exceptionHandlerAddress,
    initialMemorySelection.map.exceptionHandlerAddress ?? DEFAULT_MEMORY_MAP.exceptionHandlerAddress
  )
};

const refs = renderLayout(document.querySelector("#app"));
const benchmarkCollector = createBenchmarkCollector();

function formatBenchmarkDuration(durationMs) {
  const value = Number(durationMs);
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 0.01) return "<0.01 ms";
  if (value < 10) return `${value.toFixed(2)} ms`;
  if (value < 100) return `${value.toFixed(1)} ms`;
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(value < 10000 ? 2 : 1)} s`;
}

function renderBenchmarkStatus(snapshot = benchmarkCollector.snapshot()) {
  const benchmarkRefs = refs.benchmarks;
  if (!benchmarkRefs?.root) return;
  const compileSample = snapshot?.metrics?.compile?.last || null;
  const assembleSample = snapshot?.metrics?.assemble?.last || null;
  const activeRunSample = snapshot?.active?.name === "run" ? snapshot.active : null;
  const runSample = activeRunSample || snapshot?.metrics?.run?.last || null;
  const cpuSample = snapshot?.active || snapshot?.latest || null;
  const compileDuration = formatBenchmarkDuration(compileSample?.durationMs);
  const assembleDuration = formatBenchmarkDuration(assembleSample?.durationMs);
  const runDuration = formatBenchmarkDuration(runSample?.durationMs);
  const cpuPercent = cpuSample && Number.isFinite(cpuSample.cpuPercent)
    ? `${Math.round(cpuSample.cpuPercent)}%`
    : "—";

  benchmarkRefs.compile.textContent = translateText("Compile: {duration}", { duration: compileDuration });
  benchmarkRefs.assemble.textContent = translateText("Assemble: {duration}", { duration: assembleDuration });
  benchmarkRefs.run.textContent = translateText("Run: {duration}", { duration: runDuration });
  benchmarkRefs.cpu.textContent = translateText("JS: {percent}", { percent: cpuPercent });
  benchmarkRefs.root.classList.toggle("active", Boolean(snapshot?.active));

  const latestMetric = cpuSample?.name ? snapshot?.metrics?.[cpuSample.name] : null;
  const averageDuration = latestMetric ? formatBenchmarkDuration(latestMetric.averageDurationMs) : "—";
  const sampleCount = Number(latestMetric?.count) || 0;
  const throughput = Number(runSample?.unitsPerSecond) || 0;
  const details = [
    translateText("Local performance benchmarks; no data leaves this browser."),
    translateText("JavaScript CPU is estimated from instrumented busy time divided by elapsed time."),
    cpuSample
      ? translateText("Latest: {name}, average {average}, {count} sample(s).", {
          name: String(cpuSample.name || "operation"),
          average: averageDuration,
          count: sampleCount
        })
      : translateText("No benchmark samples yet.")
  ];
  if (throughput > 0) {
    details.push(translateText("Execution throughput: {rate} instructions/s.", {
      rate: Math.round(throughput).toLocaleString()
    }));
  }
  benchmarkRefs.root.title = details.join("\n");
  benchmarkRefs.root.setAttribute("aria-label", details.join(" "));
}

benchmarkCollector.subscribe(renderBenchmarkStatus);
renderBenchmarkStatus();
if (typeof window !== "undefined") window.WebMarsBenchmarks = benchmarkCollector;
const windowManager = createWindowManager(refs);
// The unified project manager is loaded before the runtime. Expose only the
// stable desktop handles it needs; editor state and commands remain private to
// this runtime and are reached through typed DOM events below.
if (typeof window !== "undefined") {
  window.WebMarsWindowManager = windowManager;
  window.WebMarsAppRefs = refs;
}
const transientDialogSystems = new Set();
let transientDialogCounter = 0;
const createModernHelpSystem = (typeof window !== "undefined" ? window : globalThis).createMarsJavaStyleHelpSystem;

if (typeof createModernHelpSystem !== "function") {
  throw new Error("[mars-web] Help system module was not loaded before app runtime.");
}

function createTransientDialogSystem(windowOptions = {}) {
  transientDialogCounter += 1;
  const prefix = String(windowOptions.windowIdPrefix || "window-dialog-system").trim() || "window-dialog-system";
  const { windowIdPrefix, ...rest } = windowOptions;
  const dialogSystem = createDialogSystem(windowManager, refs.windows.desktop, {
    ...rest,
    windowId: prefix === "window-dialog-system"
      ? prefix
      : `${prefix}-${transientDialogCounter}`
  });
  transientDialogSystems.add(dialogSystem);
  return dialogSystem;
}

async function runDialogPrompt(options = {}, windowOptions = {}) {
  const dialogSystem = createTransientDialogSystem(windowOptions);
  try {
    return await dialogSystem.prompt(options);
  } finally {
    transientDialogSystems.delete(dialogSystem);
    dialogSystem.destroy?.();
  }
}

async function runDialogConfirm(options = {}, windowOptions = {}) {
  const dialogSystem = createTransientDialogSystem(windowOptions);
  try {
    return await dialogSystem.confirm(options);
  } finally {
    transientDialogSystems.delete(dialogSystem);
    dialogSystem.destroy?.();
  }
}

async function runDialogForm(options = {}, windowOptions = {}) {
  const dialogSystem = createTransientDialogSystem(windowOptions);
  try {
    return await dialogSystem.form(options);
  } finally {
    transientDialogSystems.delete(dialogSystem);
    dialogSystem.destroy?.();
  }
}
const SESSION_STORAGE_KEY = "mars45-web-session-v3";
const LEGACY_SESSION_STORAGE_KEY = "mars45-web-session-v1";
const SESSION_SERVER_DRAFT_KEY = "mars45-web-session-server-draft-v1";
const BUILD_UPDATE_SESSION_KEY = "webmars-build-update-workspace-v1";
const SESSION_SCHEMA_VERSION = 3;
const SESSION_PERSIST_DEBOUNCE_MS = 180;
const SESSION_PERSIST_INTERVAL_MS = 2 * 60 * 1000;
const SESSION_STORAGE_TARGET_MAX_CHARS = 3600000;
const ABOUT_VISITED_KEY = "mars45-web-about-visited-v1";
const ONLINE_SOURCE_STORAGE_KEY = "mars45-web-online-source-folder-v1";
const ONLINE_SOURCE_MAX_BYTES = Math.max(1024, Math.floor(Number(DEFAULT_SETTINGS?.maxUserStorageBytes) || (1024 * 1024)));
const PROJECT_STORAGE_KEY = "mars45-web-project-v1";
const PROJECT_LIBRARY_STORAGE_KEY = "mars45-web-project-library-v1";
const CLOUD_PROJECT_DOCUMENT_KIND = "webmars-project";
const CLOUD_PROJECT_DOCUMENT_VERSION = 1;
const CLOUD_LOCAL_DEV_API_BASE = "http://localhost:5000/api";
const RESETTABLE_LOCAL_STORAGE_KEYS = Object.freeze([
  SESSION_STORAGE_KEY,
  LEGACY_SESSION_STORAGE_KEY,
  SESSION_SERVER_DRAFT_KEY,
  ABOUT_VISITED_KEY,
  ONLINE_SOURCE_STORAGE_KEY,
  PROJECT_STORAGE_KEY,
  PROJECT_LIBRARY_STORAGE_KEY,
  "mars45-web-preferences",
  "webmars-language-v1",
  "mars45-window-layout-history-v1",
  "mars45-window-layout-saved-v1",
  "webmars-vfs-v1"
]);
const PROJECT_SCHEMA_VERSION = 1;
const PROJECT_LIBRARY_SCHEMA_VERSION = 1;
const PROJECT_STATE_SLOT_COUNT = 5;
const C_SOURCE_FILE_EXTENSIONS = normalizeExtensionAliasList(fileKindsModule.cSourceExtensions, [".c", ".c0"]);
const C_HEADER_FILE_EXTENSIONS = normalizeExtensionAliasList(fileKindsModule.cHeaderExtensions, [".h", ".h0"]);
const ASM_SOURCE_FILE_EXTENSIONS = normalizeExtensionAliasList(fileKindsModule.asmSourceExtensions, [".s", ".asm", ".mips"]);
const OPENABLE_TEXT_FILE_EXTENSIONS = normalizeExtensionAliasList(fileKindsModule.openableTextExtensions, [".txt"]);
const SUPPORTED_PROJECT_FILE_EXTENSIONS = new Set([
  ...ASM_SOURCE_FILE_EXTENSIONS,
  ...C_SOURCE_FILE_EXTENSIONS,
  ...C_HEADER_FILE_EXTENSIONS,
  ...OPENABLE_TEXT_FILE_EXTENSIONS
]);
const DEFAULT_PROJECT_C_TEMPLATE = [
  "int main(void) {",
  "  int n = 5;",
  "  int acc = 1;",
  "  while (n > 1) {",
  "    acc = acc * n;",
  "    n = n - 1;",
  "  }",
  "  print_int(acc);",
  "  print_char(10);",
  "  return 0;",
  "}",
  ""
].join("\n");
const textEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
let cloudApiBase = resolveCloudApiBase();
let cloudAuthState = "unknown";
let cloudUser = null;
let cloudLastError = "";
let cloudSyncInFlight = false;
let cloudLastSyncAt = 0;
let cloudSessionRefreshPromise = null;
let cloudProjectSyncRefreshPromise = null;
let cloudProjectSyncRefreshOwner = null;
const cloudProjectSyncDocuments = new Map();
// ETag per project root, so a save can tell the service which version it read.
const cloudProjectVersionTokens = new Map();
// Server clock minus browser clock, refreshed whenever the project list loads.
let cloudServerClockSkewMs = 0;

function resolveDefaultCloudApiBase() {
  const instanceDefault = normalizeCloudApiBase(publicLibraryModule?.config?.backMarsApiBase || "");
  if (instanceDefault) return instanceDefault;
  const configuredDefault = normalizeCloudApiBase(DEFAULT_SETTINGS?.cloudApiBase || "");
  if (typeof window === "undefined" || !window.location) return configuredDefault || CLOUD_LOCAL_DEV_API_BASE;
  const host = String(window.location.hostname || "").trim().toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
    return CLOUD_LOCAL_DEV_API_BASE;
  }
  return configuredDefault || CLOUD_LOCAL_DEV_API_BASE;
}

function normalizeCloudApiBase(value) {
  return String(value || "").trim().replace(/\/+$/g, "");
}

function resolveCloudApiBase(preferenceState = preferences) {
  const scope = typeof window !== "undefined" ? window : globalThis;
  const config = (scope && typeof scope.WebMarsCloudConfig === "object" && scope.WebMarsCloudConfig) || {};
  const preferred = normalizeCloudApiBase(preferenceState?.cloudApiBase || "");
  const configured = normalizeCloudApiBase(publicLibraryModule?.config?.backMarsApiBase || config.baseUrl || "");
  const allowsOverride = publicLibraryModule?.config?.allowBackMarsOverride === true;
  const selected = allowsOverride
    ? (preferred || configured || resolveDefaultCloudApiBase())
    : (configured || resolveDefaultCloudApiBase());
  return normalizeCloudApiBase(selected);
}

function parseTimestampValue(value, fallback = 0) {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric);
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
}

function formatTimestampForDisplay(value) {
  const timestamp = parseTimestampValue(value, 0);
  if (!timestamp) return "unknown";
  try {
    return new Date(timestamp).toLocaleString();
  } catch {
    return String(value || "unknown");
  }
}

function describeCloudError(error, fallback = "Cloud request failed.") {
  if (error && typeof error === "object" && typeof error.message === "string" && error.message.trim()) {
    return error.message.trim();
  }
  return fallback;
}

function formatCloudAttemptProgress(template, url, startedAt) {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Number(startedAt || Date.now())) / 1000));
  return translateText(template, {
    url: String(url || cloudApiBase || ""),
    seconds: elapsedSeconds
  });
}

function startCloudAttemptStatus(dialog, template, url) {
  const startedAt = Date.now();
  const update = () => {
    dialog.setMessage(formatCloudAttemptProgress(template, url, startedAt), "info");
  };
  update();
  const timer = window.setInterval(update, 1000);
  return () => {
    window.clearInterval(timer);
  };
}

function buildCloudStoreState() {
  return {
    apiBase: cloudApiBase,
    authState: cloudAuthState,
    authenticated: cloudAuthState === "authenticated",
    user: cloudUser && typeof cloudUser === "object"
      ? {
        id: Number(cloudUser.id) || 0,
        username: String(cloudUser.username || ""),
        displayName: getCloudUserDisplayName(cloudUser),
        email: String(cloudUser.email || ""),
        emailVerified: cloudUser.emailVerified === true,
        isAdmin: cloudUser.isAdmin === true
      }
      : null,
    syncInFlight: cloudSyncInFlight === true,
    lastSyncAt: Number(cloudLastSyncAt) || 0,
    lastError: String(cloudLastError || "")
  };
}


function showWelcomeOnFirstVisit() {
  let visited = false;
  try {
    visited = window.localStorage.getItem(ABOUT_VISITED_KEY) === "1";
  } catch {
    // Storage can be disabled; the welcome window should still be usable.
  }
  if (visited) return;
  void openWelcomeDialog();
  try {
    window.localStorage.setItem(ABOUT_VISITED_KEY, "1");
  } catch {
    // Continue without first-visit persistence.
  }
}

function normalizeRestoredFile(file, index) {
  if (!file || typeof file !== "object") return null;
  const source = String(file.source ?? "");
  const savedSource = typeof file.savedSource === "string" ? String(file.savedSource) : source;
  return {
    id: String(file.id || `file-restored-${index}`),
    name: normalizeFilename(file.name || `restored_${index + 1}.s`),
    source,
    savedSource,
    projectOwned: file.projectOwned !== false,
    readOnly: file.readOnly === true,
    sourceKind: String(file.sourceKind || (file.projectOwned === false ? "external" : "project")),
    sourceProjectRootPath: String(file.sourceProjectRootPath || ""),
    sourceProjectPath: String(file.sourceProjectPath || file.name || ""),
    originKey: String(file.originKey || ""),
    undoStack: [source],
    redoStack: []
  };
}

function collectSessionExternalEditorFiles(files = [], existingFiles = []) {
  const existingIds = new Set(
    (Array.isArray(existingFiles) ? existingFiles : [])
      .map((file) => String(file?.id || "").trim())
      .filter(Boolean)
  );
  return (Array.isArray(files) ? files : [])
    .filter((file) => file && typeof file === "object" && file.projectOwned === false)
    .filter((file) => {
      const id = String(file.id || "").trim();
      return !id || !existingIds.has(id);
    })
    .map((file, index) => normalizeRestoredFile(file, index))
    .filter(Boolean);
}

function buildStartupEditorFiles(project, restoredSession = null, fallbackFiles = [], { buildUpdate = false } = {}) {
  const restoredFiles = Array.isArray(restoredSession?.files) ? restoredSession.files : [];
  if (project?.isOpen === true) {
    const projectUpdatedAt = Number(project.updatedAt) || 0;
    const sessionUpdatedAt = Number(restoredSession?.updatedAt) || 0;
    const sessionRoot = String(restoredSession?.projectRootPath || "").trim();
    const matchingProject = !sessionRoot || normalizeProjectRootKey(sessionRoot) === normalizeProjectRootKey(project.rootPath);
    const projectSessionFiles = matchingProject ? restoredFiles.filter((file) => file?.projectOwned !== false) : [];
    const projectFiles = mapProjectFilesToEditorFiles(project.files, projectSessionFiles, {
      preferFallbackSource: matchingProject && (buildUpdate || sessionUpdatedAt >= projectUpdatedAt)
    });
    return [
      ...projectFiles,
      ...collectSessionExternalEditorFiles(restoredFiles, projectFiles)
    ];
  }
  return Array.isArray(restoredFiles) && restoredFiles.length ? restoredFiles : fallbackFiles;
}

function resolveStartupActiveFileId(project, restoredSession, files = []) {
  const restoredActiveId = String(restoredSession?.activeFileId || "").trim();
  if (restoredActiveId && files.some((file) => String(file?.id || "") === restoredActiveId)) {
    return restoredActiveId;
  }
  if (project?.isOpen === true) {
    const projectActiveId = String(project?.activeFileId || "").trim();
    if (projectActiveId && files.some((file) => String(file?.id || "") === projectActiveId)) {
      return projectActiveId;
    }
  }
  return String(files[0]?.id || "");
}

function normalizeWindowSessionData(windowState) {
  if (!windowState || typeof windowState !== "object") return null;
  const windows = Array.isArray(windowState.windows)
    ? windowState.windows.filter((entry) => entry && typeof entry === "object")
    : [];
  if (!windows.length) return null;
  return {
    version: Number.isFinite(windowState.version) ? (windowState.version | 0) : 1,
    layoutMode: String(windowState.layoutMode || ""),
    windows
  };
}

function normalizeProjectName(name) {
  const raw = String(name || "").trim();
  if (!raw) return "project";
  return raw.replace(/[\\/:*?"<>|]+/g, "_");
}

function normalizeProjectRootKey(rootPath) {
  return String(rootPath || "").trim().toLowerCase();
}

function normalizeExtensionAliasList(values, fallback) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.from(new Set(
    source
      .map((value) => String(value || "").trim().toLowerCase())
      .filter(Boolean)
      .map((value) => (value.startsWith(".") ? value : `.${value}`))
  ));
}

const classifyWorkspaceFile = (fileName = "") => fileKindsModule.classifyFileName(fileName);
const isCSourceFile = (fileName = "") => fileKindsModule.isCSourceFile(fileName);
const isCFamilyFile = (fileName = "") => fileKindsModule.isCFamilyFile(fileName);
const isAssemblySourceFile = (fileName = "") => fileKindsModule.isAssemblySourceFile(fileName);

function getPathExtension(pathValue) {
  const normalized = String(pathValue || "").trim().toLowerCase();
  const slash = normalized.lastIndexOf("/");
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot);
}

function isSupportedProjectFilePath(pathValue) {
  const extension = getPathExtension(pathValue);
  return SUPPORTED_PROJECT_FILE_EXTENSIONS.has(extension);
}

function normalizeProjectRootPath(rootPath, fallbackName = "project") {
  const safeFallback = `${normalizeProjectName(fallbackName)}.p`;
  const raw = String(rootPath || "").trim().replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
  if (!raw) return safeFallback;
  return /\.p$/i.test(raw) ? raw : `${raw}.p`;
}

function normalizeProjectPath(pathValue, fallbackName = "untitled.s") {
  const raw = String(pathValue || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
  const candidate = raw || fallbackName;
  return normalizeFilename(candidate);
}

function splitProjectPathSegments(pathValue = "") {
  return String(pathValue || "")
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => String(segment || "").trim())
    .filter(Boolean);
}

function joinProjectPathSegments(segments = []) {
  return segments
    .map((segment) => String(segment || "").trim())
    .filter(Boolean)
    .join("/");
}

function projectPathBasename(pathValue = "") {
  const segments = splitProjectPathSegments(pathValue);
  return segments.length ? segments[segments.length - 1] : "";
}

function projectPathDirname(pathValue = "") {
  const segments = splitProjectPathSegments(pathValue);
  if (segments.length <= 1) return "";
  return joinProjectPathSegments(segments.slice(0, -1));
}

function normalizeProjectFolderSegment(value, fallbackValue = "folder") {
  const raw = String(value || "").trim();
  const fallback = String(fallbackValue || "folder").trim() || "folder";
  const candidate = raw || fallback;
  const sanitized = candidate
    .replace(/[\u0000-\u001f]+/g, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || fallback;
}

function normalizeProjectFolderPath(pathValue, fallbackName = "folder") {
  const rawSegments = splitProjectPathSegments(pathValue);
  const fallback = normalizeProjectFolderSegment(fallbackName, "folder");
  const segments = (rawSegments.length ? rawSegments : [fallback])
    .map((segment) => normalizeProjectFolderSegment(segment, fallback))
    .map((segment) => String(segment || "").trim())
    .filter(Boolean);
  return joinProjectPathSegments(segments);
}

function normalizeProjectFolderPaths(paths, files = []) {
  const normalized = new Set();
  (Array.isArray(paths) ? paths : []).forEach((entry, index) => {
    const folderPath = normalizeProjectFolderPath(entry, `folder_${index + 1}`);
    const parts = splitProjectPathSegments(folderPath);
    if (!parts.length) return;
    for (let cursor = 1; cursor <= parts.length; cursor += 1) {
      normalized.add(joinProjectPathSegments(parts.slice(0, cursor)));
    }
  });
  normalizeProjectFiles(files).forEach((file) => {
    const filePath = normalizeProjectPath(file?.path, "untitled.s");
    const parts = splitProjectPathSegments(filePath);
    if (parts.length <= 1) return;
    for (let cursor = 1; cursor < parts.length; cursor += 1) {
      normalized.add(joinProjectPathSegments(parts.slice(0, cursor)));
    }
  });
  return [...normalized].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function normalizeProjectFileEntry(file, index = 0) {
  if (!file || typeof file !== "object") return null;
  const source = String(file.source ?? "");
  const savedSource = typeof file.savedSource === "string" ? String(file.savedSource) : source;
  const path = normalizeProjectPath(file.path || file.name, `src/file_${index + 1}.s`);
  const updatedAtRaw = Number(file.updatedAt);
  const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0
    ? Math.floor(updatedAtRaw)
    : Date.now();
  return {
    id: String(file.id || `project-file-${index + 1}`),
    path,
    source,
    savedSource,
    updatedAt
  };
}

function normalizeProjectFiles(files) {
  const entries = Array.isArray(files) ? files : [];
  const usedPaths = new Set();
  const normalized = [];
  entries.forEach((entry, index) => {
    const next = normalizeProjectFileEntry(entry, index);
    if (!next) return;
    let candidate = next.path;
    let suffix = 1;
    while (usedPaths.has(candidate)) {
      const dot = next.path.lastIndexOf(".");
      const stem = dot > 0 ? next.path.slice(0, dot) : next.path;
      const ext = dot > 0 ? next.path.slice(dot) : "";
      candidate = `${stem}_${suffix}${ext}`;
      suffix += 1;
    }
    usedPaths.add(candidate);
    normalized.push({
      ...next,
      path: candidate
    });
  });
  return normalized;
}

function normalizeProjectStateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return null;
  const files = normalizeProjectFiles(snapshot.files);
  if (!files.length) return null;
  const activeFileId = String(snapshot.activeFileId || files[0].id);
  return {
    files,
    activeFileId,
    preferences: snapshot.preferences && typeof snapshot.preferences === "object"
      ? { ...snapshot.preferences }
      : null,
    windowState: normalizeWindowSessionData(snapshot.windowState),
    layoutState: normalizeWindowSessionData(snapshot.layoutState),
    mode: String(snapshot.mode || "")
  };
}

function normalizeProjectStateSlots(slots) {
  const out = Array.from({ length: PROJECT_STATE_SLOT_COUNT }, () => null);
  if (!Array.isArray(slots)) return out;
  for (let index = 0; index < PROJECT_STATE_SLOT_COUNT; index += 1) {
    const slot = slots[index];
    if (!slot || typeof slot !== "object") continue;
    const snapshot = normalizeProjectStateSnapshot(slot.snapshot);
    if (!snapshot) continue;
    out[index] = {
      label: String(slot.label || "").trim(),
      savedAt: Number(slot.savedAt) || Date.now(),
      snapshot
    };
  }
  return out;
}

function normalizeProjectData(project) {
  if (!project || typeof project !== "object") return null;
  const name = normalizeProjectName(project.name || "project");
  const files = normalizeProjectFiles(project.files);
  const folderPaths = normalizeProjectFolderPaths(project.folderPaths, files);
  const activeFileId = String(project.activeFileId || files[0]?.id || "");
  const existingId = String(project.id || "").trim();
  let id = existingId;
  if (!id) {
    try {
      id = typeof window.crypto?.randomUUID === "function"
        ? window.crypto.randomUUID()
        : `project-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
    } catch {
      id = `project-${Date.now().toString(36)}`;
    }
  }
  return {
    version: Number.isFinite(project.version) ? (project.version | 0) : PROJECT_SCHEMA_VERSION,
    id,
    isOpen: project.isOpen !== false,
    name,
    description: String(project.description || ""),
    rootPath: normalizeProjectRootPath(project.rootPath, name),
    folderPaths,
    files,
    activeFileId,
    settings: project.settings && typeof project.settings === "object"
      ? { ...project.settings }
      : {},
    layout: normalizeWindowSessionData(project.layout),
    states: normalizeProjectStateSlots(project.states),
    createdAt: Number(project.createdAt) || Date.now(),
    updatedAt: Number(project.updatedAt) || Date.now()
  };
}

function normalizeProjectLibraryData(library) {
  const payload = library && typeof library === "object" ? library : {};
  const sourceProjects = Array.isArray(payload.projects) ? payload.projects : [];
  const projects = [];
  const seenRoots = new Set();
  sourceProjects.forEach((entry) => {
    const normalized = normalizeProjectData(entry);
    if (!normalized) return;
    const rootKey = normalizeProjectRootKey(normalized.rootPath);
    if (!rootKey || seenRoots.has(rootKey)) return;
    seenRoots.add(rootKey);
    projects.push(normalized);
  });
  projects.sort((a, b) => String(a.rootPath || "").localeCompare(String(b.rootPath || ""), undefined, { sensitivity: "base" }));
  if (!projects.length) {
    return {
      version: PROJECT_LIBRARY_SCHEMA_VERSION,
      activeRootPath: "",
      projects: []
    };
  }
  const rawActiveRootPath = normalizeProjectRootPath(payload.activeRootPath || projects[0].rootPath, projects[0].name);
  const activeRootKey = normalizeProjectRootKey(rawActiveRootPath);
  const activeProject = projects.find((entry) => normalizeProjectRootKey(entry.rootPath) === activeRootKey) || projects[0];
  return {
    version: Number.isFinite(payload.version) ? (payload.version | 0) : PROJECT_LIBRARY_SCHEMA_VERSION,
    activeRootPath: activeProject.rootPath,
    projects
  };
}

function saveProjectLibraryData(library, options = {}) {
  try {
    window.localStorage.setItem(PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify(library));
    // localStorage is authoritative until the runtime can await IDB commits.
    // Never mirror a partial multi-key write that may still be rolled back.
    if (options.mirror !== false) {
      const mirror = window.WebMarsProjectRepository?.mirrorLibrary?.(library);
      if (mirror && typeof mirror.catch === "function") mirror.catch((error) => console.warn("Project recovery mirror failed.", error));
    }
    return true;
  } catch {
    return false;
  }
}

function loadProjectLibraryData() {
  try {
    const raw = window.localStorage.getItem(PROJECT_LIBRARY_STORAGE_KEY);
    if (!raw) return null;
    return normalizeProjectLibraryData(JSON.parse(raw));
  } catch {
    return null;
  }
}

function saveProjectData(project, options = {}) {
  try {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
    if (options.mirror !== false) {
      const mirror = window.WebMarsProjectRepository?.saveProject?.(project);
      if (mirror && typeof mirror.catch === "function") mirror.catch((error) => console.warn("Project recovery mirror failed.", error));
    }
    return true;
  } catch {
    return false;
  }
}

function readProjectStorageSnapshot() {
  try {
    return {
      project: window.localStorage.getItem(PROJECT_STORAGE_KEY),
      library: window.localStorage.getItem(PROJECT_LIBRARY_STORAGE_KEY)
    };
  } catch {
    return null;
  }
}

function restoreProjectStorageValue(key, value) {
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function saveProjectAndLibraryData(project, library) {
  const previous = readProjectStorageSnapshot();
  if (!previous) return false;
  if (!saveProjectLibraryData(library, { mirror: false })) return false;

  let savedProject = false;
  if (project && typeof project === "object") {
    savedProject = saveProjectData(project, { mirror: false });
  } else {
    try {
      window.localStorage.removeItem(PROJECT_STORAGE_KEY);
      savedProject = true;
    } catch {
      savedProject = false;
    }
  }
  if (savedProject) {
    const mirror = window.WebMarsProjectRepository?.mirrorLibrary?.(library);
    if (mirror && typeof mirror.catch === "function") mirror.catch((error) => console.warn("Project recovery mirror failed.", error));
    return true;
  }

  restoreProjectStorageValue(PROJECT_LIBRARY_STORAGE_KEY, previous.library);
  restoreProjectStorageValue(PROJECT_STORAGE_KEY, previous.project);
  return false;
}

function loadProjectData() {
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    return normalizeProjectData(JSON.parse(raw));
  } catch {
    return null;
  }
}

function clearRecoverableLocalStorageData() {
  let removed = 0;
  try {
    if (!window.localStorage) return 0;
    RESETTABLE_LOCAL_STORAGE_KEYS.forEach((key) => {
      const existing = window.localStorage.getItem(key);
      if (existing == null) return;
      window.localStorage.removeItem(key);
      removed += 1;
    });
  } catch {
    // Ignore storage errors.
  }
  return removed;
}

function enterResetReloadMode() {
  suppressPersistenceForResetReload = true;
  allowPageUnload = true;
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (projectPersistTimer !== null) {
    window.clearTimeout(projectPersistTimer);
    projectPersistTimer = null;
  }
  projectPersistWantsEditorSync = false;
}

function createDefaultProjectData(options = {}) {
  const name = normalizeProjectName(options.name || "project");
  const seedFiles = normalizeProjectFiles(options.files);
  const files = seedFiles.length
    ? seedFiles
    : normalizeProjectFiles([
      {
        id: "project-file-c0",
        path: "src/main.c",
        source: DEFAULT_PROJECT_C_TEMPLATE,
        savedSource: DEFAULT_PROJECT_C_TEMPLATE
      },
      {
        id: "project-file-asm",
        path: "src/main.s",
        source: INITIAL_SOURCE,
        savedSource: INITIAL_SOURCE
      }
    ]);
  const activeFileId = String(options.activeFileId || files[0]?.id || "");
  const folderPaths = normalizeProjectFolderPaths(options.folderPaths, files);
  return normalizeProjectData({
    version: PROJECT_SCHEMA_VERSION,
    isOpen: true,
    name,
    description: String(options.description || ""),
    rootPath: normalizeProjectRootPath(options.rootPath, name),
    folderPaths,
    files,
    activeFileId,
    settings: options.settings && typeof options.settings === "object" ? options.settings : {},
    layout: options.layout || null,
    states: Array.from({ length: PROJECT_STATE_SLOT_COUNT }, () => null),
    updatedAt: Date.now()
  });
}

function mapProjectFilesToEditorFiles(projectFiles, fallbackFiles = [], options = {}) {
  const fallbackByName = new Map(
    (Array.isArray(fallbackFiles) ? fallbackFiles : [])
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => [String(entry.name || ""), entry])
  );
  const rawEntriesByPath = new Map(
    (Array.isArray(projectFiles) ? projectFiles : [])
      .filter((entry) => entry && typeof entry === "object")
      .map((entry, index) => [
        normalizeProjectPath(entry.path || entry.name, `src/file_${index + 1}.s`),
        entry
      ])
  );
  const normalized = normalizeProjectFiles(projectFiles);
  return normalized.map((file, index) => {
    const fallback = fallbackByName.get(file.path);
    const rawEntry = rawEntriesByPath.get(file.path);
    const hasRawSource = Boolean(rawEntry && Object.prototype.hasOwnProperty.call(rawEntry, "source"));
    const hasRawSavedSource = Boolean(rawEntry && Object.prototype.hasOwnProperty.call(rawEntry, "savedSource"));
    const useFallbackSource = options.preferFallbackSource === true && Boolean(fallback);
    const source = useFallbackSource
      ? String(fallback.source ?? "")
      : (hasRawSource ? String(rawEntry.source ?? "") : String(fallback?.source ?? ""));
    const savedSource = useFallbackSource && typeof fallback?.savedSource === "string"
      ? fallback.savedSource
      : (hasRawSavedSource
        ? String(rawEntry.savedSource ?? source)
        : (typeof fallback?.savedSource === "string" ? fallback.savedSource : source));
    return {
      id: String(file.id || `file-project-${index + 1}`),
      name: file.path,
      source,
      savedSource,
      projectOwned: true,
      readOnly: false,
      sourceKind: "project",
      sourceProjectRootPath: "",
      sourceProjectPath: file.path,
      undoStack: [source],
      redoStack: []
    };
  });
}

function buildProjectStoreState(project) {
  const slots = Array.isArray(project?.states)
    ? project.states.map((slot) => (
      slot && typeof slot === "object"
        ? {
          label: String(slot.label || "").trim(),
          savedAt: Number(slot.savedAt) || 0
        }
        : null
    ))
    : Array.from({ length: PROJECT_STATE_SLOT_COUNT }, () => null);
  return {
    isOpen: project?.isOpen === true,
    name: String(project?.name || "project"),
    description: String(project?.description || ""),
    rootPath: String(project?.rootPath || "project.p"),
    states: slots
  };
}

function readWorkspaceSession(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key));
    if (!Array.isArray(parsed?.files)) return null;
    const files = parsed.files.map(normalizeRestoredFile).filter(Boolean);
    if (!files.length) return null;
    const active = files.find((file) => file.id === String(parsed.activeFileId)) || files[0];
    return {
      files,
      activeFileId: active.id,
      active,
      windowState: normalizeWindowSessionData(parsed.windowState),
      projectRootPath: String(parsed.projectRootPath || ""),
      updatedAt: Number(parsed.updatedAt) || 0
    };
  } catch {
    return null;
  }
}

function loadWorkspaceSession() {
  try {
    const storage = window.localStorage;
    return readWorkspaceSession(storage, SESSION_STORAGE_KEY) || readWorkspaceSession(storage, LEGACY_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function loadBuildUpdateSession() {
  if (!window.WebMarsBuildUpdate?.isReload) return null;
  try {
    return readWorkspaceSession(window.sessionStorage, BUILD_UPDATE_SESSION_KEY);
  } catch {
    return null;
  }
}

function selectBuildUpdateProject(library, session) {
  if (!library?.projects?.length || !session) return library;
  const rootKey = normalizeProjectRootKey(session.projectRootPath || library.activeRootPath);
  const active = library.projects.find((project) => normalizeProjectRootKey(project.rootPath) === rootKey);
  if (!active) return library;
  return {
    ...library,
    activeRootPath: active.rootPath,
    projects: library.projects.map((project) => project === active
      ? { ...project, isOpen: Boolean(session.projectRootPath) }
      : project)
  };
}

const buildUpdateSession = loadBuildUpdateSession();
const projectBootstrap = moduleRegistry.projectBootstrap.resolve({
  library: selectBuildUpdateProject(loadProjectLibraryData(), buildUpdateSession),
  project: loadProjectData(),
  session: buildUpdateSession || loadWorkspaceSession(),
  createDefault: options => createDefaultProjectData({ ...options, settings: preferences }),
  normalizeLibrary: normalizeProjectLibraryData,
  rootKey: normalizeProjectRootKey
});
const restoredSession = projectBootstrap.session;
const bootstrapProjectLibrary = projectBootstrap.library;
const bootstrapProject = projectBootstrap.project;
saveProjectAndLibraryData(bootstrapProjectLibrary.projects.length ? bootstrapProject : null, bootstrapProjectLibrary);

const fallbackInitialFileId = restoredSession?.activeFileId || "file-initial";
const initialSource = bootstrapProjectLibrary.projects.length ? INITIAL_SOURCE : "";
const fallbackInitialFiles = restoredSession?.files?.length ? restoredSession.files : [{
  id: fallbackInitialFileId,
  name: bootstrapProjectLibrary.projects.length ? "src/main.s" : "untitled.s",
  source: initialSource,
  savedSource: initialSource,
  projectOwned: bootstrapProjectLibrary.projects.length > 0,
  undoStack: [initialSource],
  redoStack: []
}];
const initialFiles = buildStartupEditorFiles(bootstrapProject, restoredSession, fallbackInitialFiles, {
  buildUpdate: Boolean(buildUpdateSession)
});
const preferredInitialActiveId = resolveStartupActiveFileId(bootstrapProject, restoredSession, initialFiles);
const initialActiveFile = initialFiles.find((file) => file.id === preferredInitialActiveId) || initialFiles[0];

const store = runtimeCreateStore({
  sourceCode: initialActiveFile.source,
  fileName: initialActiveFile.name,
  files: initialFiles,
  activeFileId: initialActiveFile.id,
  assembled: false,
  halted: false,
  running: false,
  preferences,
  project: buildProjectStoreState(bootstrapProject),
  cloud: buildCloudStoreState()
});

const editor = setupEditor(refs, store);
const messagesPane = createMessagesPane(refs, DEFAULT_SETTINGS.maxMessageCharacters);
const postMarsRaw = (template, variables = {}, options = {}) => (
  messagesPane.postMars(translateText(template, variables), { translate: false, ...options })
);
const postMarsMessage = (template, variables = {}, options = {}) => (
  messagesPane.postMars(`${translateText(template, variables)}\n`, { translate: false, ...options })
);
const postMarsSystemLine = (template, variables = {}, options = {}) => {
  const prefix = messagesPane.marsEndsWithNewline?.() === false ? "\n" : "";
  messagesPane.postMars(`${prefix}${translateText(template, variables)}\n`, { translate: false, ...options });
};
const postRunRaw = (template, variables = {}, options = {}) => (
  messagesPane.postRun(translateText(template, variables), { translate: false, ...options })
);
const postRunSystemLine = (template, variables = {}, options = {}) => {
  const prefix = messagesPane.runEndsWithNewline?.() === false ? "\n" : "";
  messagesPane.postRun(`${prefix}${translateText(template, variables)}\n`, { translate: false, ...options });
};
const helpSystem = createModernHelpSystem(refs, messagesPane, windowManager);
const engine = createMarsEngine({ settings: runtimeSettings, memoryMap: initialMemoryMap });
let activeMemoryConfigId = memoryPresets[initialMemorySelection.id] ? initialMemorySelection.id : "Default";
const executePane = createExecutePane(refs, engine);
const registersPane = createRegistersPane(refs);
const toolManager = createToolManager(engine, messagesPane, windowManager, refs.windows.desktop, helpSystem, {
  uiUsable: startupUiUsable,
  loadManifestText: () => loadStartupTextResource("./tools/tools.json")
});
const modeController = createModeController(refs, windowManager);
editor.setActiveFileChangeHandler?.((file) => {
  modeController.syncForFileName?.(file?.name || "");
  Promise.resolve().then(() => {
    refreshRuntimeControls();
  });
});
const browserStorageManager = createBrowserStorageManager(refs, windowManager);
const RUN_SPEED_INDEX_MAX = 40;
const RUN_SPEED_INDEX_INTERACTION_LIMIT = 35;
const RUN_SPEED_UNLIMITED = 40;
const RUN_SPEED_TABLE = [
  0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 1, 2, 3, 4, 5,
  6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
  26, 27, 28, 29, 30, RUN_SPEED_UNLIMITED, RUN_SPEED_UNLIMITED,
  RUN_SPEED_UNLIMITED, RUN_SPEED_UNLIMITED, RUN_SPEED_UNLIMITED
];
const MOBILE_RUN_SPEED_PRESET_INDEXES = Object.freeze([5, 6, 7, 10, 15, 25, 40]);

let runTimer = null;
let runActive = false;
let runStopRequested = false;
let runBenchmarkSession = null;
let runLastTickAt = 0;
let runStepCarry = 0;
let runLastUiSyncAt = 0;
let runPausedForInput = false;
let resumeRunAfterInput = false;
let backstepDepthEstimate = 0;
let allowPageUnload = false;
let suppressPersistenceForResetReload = false;
let pendingLaunchRoutes = 0;
let runScheduleGeneration = 0;
let runImmediateTaskPending = false;
const RUN_LOOP_INTERVAL_MS = 16;
const RUN_LOOP_MAX_IDLE_DELAY_MS = 50;
const RUN_LOOP_MAX_BATCH = 240;
const RUN_LOOP_MAX_BATCH_UNLIMITED = 2048;
const RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE = 24;
const RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST = 8;
const RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE = 7;
const RUN_LOOP_TIME_BUDGET_MS_FAST = 6;
const RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE = 66;
const RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION = 120;
const RUN_STEP_OPTIONS_PLAIN = Object.freeze({
  includeSnapshot: false,
  includeMessage: false,
  includeRuntimeEvent: false
});
const RUN_STEP_OPTIONS_TRACED = Object.freeze({
  includeSnapshot: false,
  includeMessage: false,
  includeRuntimeEvent: true
});
const runLoopTaskChannel = typeof window.MessageChannel === "function"
  ? new window.MessageChannel()
  : null;
if (runLoopTaskChannel) {
  runLoopTaskChannel.port1.onmessage = (event) => {
    if (event.data !== runScheduleGeneration) return;
    runImmediateTaskPending = false;
    if (runActive) runLoopTick();
  };
}
const MINI_C_DEFAULT_TEMPLATE = miniCCompilerModule.defaultTemplate;
// Keep the framebuffer clear of Mini-C globals, which start at 0x10010000.
const MINI_C_BITMAP_DEFAULT_BASE = 0x10020000;
const MINI_C_NATIVE_LIB_BITMAP_RECT = [
  `int _bitmap_base_address = ${MINI_C_BITMAP_DEFAULT_BASE};`,
  "",
  "void bitmap_set_base_address(int baseAddress) {",
  "  if (baseAddress == 0) {",
  "    return;",
  "  }",
  "  _bitmap_base_address = baseAddress;",
  "}",
  "",
  "// webMARS Bitmap MMIO extension; MARS 4.5 ignores these unused words.",
  "void bitmap_configure_target(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress, int target) {",
  "  if (displayWidth <= 0) return;",
  "  if (displayHeight <= 0) return;",
  "  if (unitWidth <= 0) return;",
  "  if (unitHeight <= 0) return;",
  "  if (baseAddress == 0) return;",
  "  if (target < 1 || target > 3) return;",
  "  int* control = (int*)-65504;",
  "  control[0] = 1463962960;",
  "  control[1] = 1;",
  "  control[2] = target;",
  "  control[3] = displayWidth;",
  "  control[4] = displayHeight;",
  "  control[5] = unitWidth;",
  "  control[6] = unitHeight;",
  "  control[7] = baseAddress;",
  "  control[8] = 1;",
  "  _bitmap_base_address = baseAddress;",
  "}",
  "",
  "void bitmap_configure_display(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
  "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 1);",
  "}",
  "",
  "void bitmap_configure_terminal(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
  "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 2);",
  "}",
  "",
  "void bitmap_configure_all(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
  "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 3);",
  "}",
  "",
  "void bitmap_clear_tool_configuration(void) {",
  "  int* control = (int*)-65504;",
  "  control[8] = 2;",
  "}",
  "",
  "int bitmap_get_base_address(void) {",
  "  return _bitmap_base_address;",
  "}",
  "",
  "int* bitmap_framebuffer_base(void) {",
  "  return (int*)_bitmap_base_address;",
  "}",
  "",
  "int bitmap_point_in_bounds(int x, int y, int cols, int rows) {",
  "  if (x < 0) return 0;",
  "  if (y < 0) return 0;",
  "  if (x >= cols) return 0;",
  "  if (y >= rows) return 0;",
  "  return 1;",
  "}",
  "",
  "void bitmap_put_pixel(int x, int y, int cols, int rows, int color) {",
  "  if (bitmap_point_in_bounds(x, y, cols, rows) == 0) return;",
  "  int* fb = bitmap_framebuffer_base();",
  "  fb[y * cols + x] = color;",
  "}",
  "",
  "void bitmap_fill_rect(int x, int y, int width, int height, int cols, int rows, int color) {",
  "  if (width <= 0) return;",
  "  if (height <= 0) return;",
  "  int x0 = x;",
  "  int y0 = y;",
  "  int x1 = x + width;",
  "  int y1 = y + height;",
  "  if (x0 < 0) x0 = 0;",
  "  if (y0 < 0) y0 = 0;",
  "  if (x1 > cols) x1 = cols;",
  "  if (y1 > rows) y1 = rows;",
  "  if (x0 >= x1) return;",
  "  if (y0 >= y1) return;",
  "  int* fb = bitmap_framebuffer_base();",
  "  int span = x1 - x0;",
  "  int yy = y0;",
  "  while (yy < y1) {",
  "    int index = yy * cols + x0;",
  "    int remaining = span;",
  "    while (remaining >= 4) {",
  "      fb[index] = color;",
  "      fb[index + 1] = color;",
  "      fb[index + 2] = color;",
  "      fb[index + 3] = color;",
  "      index = index + 4;",
  "      remaining = remaining - 4;",
  "    }",
  "    while (remaining > 0) {",
  "      fb[index] = color;",
  "      index = index + 1;",
  "      remaining = remaining - 1;",
  "    }",
  "    yy = yy + 1;",
  "  }",
  "}",
  ""
].join("\n");
const MINI_C_NATIVE_LIB_BITMAP_ASCII = [
  "#use <bitmap_rect>",
  "",
  "int bitmap_ascii_normalize(int ch) {",
  "  if (ch >= 97 && ch <= 122) return ch - 32;",
  "  return ch;",
  "}",
  "",
  "int bitmap_ascii_row_bits(int ch, int row) {",
  "  if (row < 0 || row > 6) return 0;",
  "  if (ch == 32) return 0;",
  "",
  "  if (ch == 64) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 23;",
  "    if (row == 3) return 21;",
  "    if (row == 4) return 23;",
  "    if (row == 5) return 16;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 48) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 19;",
  "    if (row == 3) return 21;",
  "    if (row == 4) return 25;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 50) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 1;",
  "    if (row == 3) return 2;",
  "    if (row == 4) return 4;",
  "    if (row == 5) return 8;",
  "    if (row == 6) return 31;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 54) {",
  "    if (row == 0) return 6;",
  "    if (row == 1) return 8;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 65) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 31;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 17;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 66) {",
  "    if (row == 0) return 30;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 30;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 67) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 16;",
  "    if (row == 4) return 16;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 68) {",
  "    if (row == 0) return 30;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 17;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 30;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 69) {",
  "    if (row == 0) return 31;",
  "    if (row == 1) return 16;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 16;",
  "    if (row == 5) return 16;",
  "    if (row == 6) return 31;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 70) {",
  "    if (row == 0) return 31;",
  "    if (row == 1) return 16;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 16;",
  "    if (row == 5) return 16;",
  "    if (row == 6) return 16;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 72) {",
  "    if (row == 0) return 17;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 31;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 17;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 73) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 4;",
  "    if (row == 2) return 4;",
  "    if (row == 3) return 4;",
  "    if (row == 4) return 4;",
  "    if (row == 5) return 4;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 76) {",
  "    if (row == 0) return 16;",
  "    if (row == 1) return 16;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 16;",
  "    if (row == 4) return 16;",
  "    if (row == 5) return 16;",
  "    if (row == 6) return 31;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 77) {",
  "    if (row == 0) return 17;",
  "    if (row == 1) return 27;",
  "    if (row == 2) return 21;",
  "    if (row == 3) return 21;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 17;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 78) {",
  "    if (row == 0) return 17;",
  "    if (row == 1) return 25;",
  "    if (row == 2) return 21;",
  "    if (row == 3) return 19;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 17;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 79) {",
  "    if (row == 0) return 14;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 17;",
  "    if (row == 4) return 17;",
  "    if (row == 5) return 17;",
  "    if (row == 6) return 14;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 80) {",
  "    if (row == 0) return 30;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 16;",
  "    if (row == 5) return 16;",
  "    if (row == 6) return 16;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 82) {",
  "    if (row == 0) return 30;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 30;",
  "    if (row == 4) return 20;",
  "    if (row == 5) return 18;",
  "    if (row == 6) return 17;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 83) {",
  "    if (row == 0) return 15;",
  "    if (row == 1) return 16;",
  "    if (row == 2) return 16;",
  "    if (row == 3) return 14;",
  "    if (row == 4) return 1;",
  "    if (row == 5) return 1;",
  "    if (row == 6) return 30;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 84) {",
  "    if (row == 0) return 31;",
  "    if (row == 1) return 4;",
  "    if (row == 2) return 4;",
  "    if (row == 3) return 4;",
  "    if (row == 4) return 4;",
  "    if (row == 5) return 4;",
  "    if (row == 6) return 4;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 87) {",
  "    if (row == 0) return 17;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 17;",
  "    if (row == 3) return 21;",
  "    if (row == 4) return 21;",
  "    if (row == 5) return 21;",
  "    if (row == 6) return 10;",
  "    return 0;",
  "  }",
  "",
  "  if (ch == 89) {",
  "    if (row == 0) return 17;",
  "    if (row == 1) return 17;",
  "    if (row == 2) return 10;",
  "    if (row == 3) return 4;",
  "    if (row == 4) return 4;",
  "    if (row == 5) return 4;",
  "    if (row == 6) return 4;",
  "    return 0;",
  "  }",
  "",
  "  return 0;",
  "}",
  "",
  "void bitmap_ascii_put_char(int x, int y, int cols, int rows, int ch, int fgColor, int bgColor) {",
  "  int normalized = bitmap_ascii_normalize(ch);",
  "  int* fb = bitmap_framebuffer_base();",
  "  int row = 0;",
  "  while (row < 7) {",
  "    int bits = bitmap_ascii_row_bits(normalized, row);",
    "    int col = 0;",
  "    while (col < 5) {",
  "      int mask = 1 << (4 - col);",
  "      int px = x + col;",
  "      int py = y + row;",
  "      int color = bgColor;",
  "      if ((bits & mask) != 0) color = fgColor;",
  "      if (bitmap_point_in_bounds(px, py, cols, rows) != 0) {",
  "        fb[py * cols + px] = color;",
  "      }",
  "      col = col + 1;",
  "    }",
  "    row = row + 1;",
  "  }",
  "}",
  ""
].join("\n");
const MINI_C_NATIVE_LIBRARY_SOURCES = Object.freeze({
  stdio: "",
  bitmap_rect: MINI_C_NATIVE_LIB_BITMAP_RECT,
  bitmap_ascii: MINI_C_NATIVE_LIB_BITMAP_ASCII
});
const MINI_C_GLOBAL_LIBRARIES_ROOT = "./libs";
const MINI_C_GLOBAL_LIBRARIES_MANIFEST_PATH = `${MINI_C_GLOBAL_LIBRARIES_ROOT}/manifest.json`;
const MINI_C_LIBRARY_EXTENSION_PATTERN = /\.(h0|h|c0|c)$/i;
const MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES = Object.freeze(
  Object.keys(MINI_C_NATIVE_LIBRARY_SOURCES || {}).map((name) => {
    const normalized = String(name || "").trim().toLowerCase();
    return {
      name: normalized.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, ""),
      path: `${normalized}.c0`
    };
  })
);
const miniCGlobalLibrarySources = new Map();
let miniCGlobalLibraryEntries = MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES.map((entry) => ({ ...entry }));
let miniCGlobalLibrariesReady = false;
let miniCGlobalLibrariesPromise = null;

let persistTimer = null;
let lastSuccessfulAssemblyContext = null;
let lastSuccessfulAssemblySelection = {
  fileId: "",
  sourceName: ""
};
let lastTrackedFilesRef = store.getState().files;
let lastTrackedActiveId = store.getState().activeFileId;
let lastTrackedSource = store.getState().sourceCode;
let lastObservedProjectFileSignature = getProjectTreePathSignature(
  (Array.isArray(store.getState().files) ? store.getState().files : [])
    .map((file) => ({ path: String(file?.name || ""), updatedAt: 0 }))
);
let lastObservedProjectActivePath = String(store.getState().fileName || "");
const miniCCompilerState = {
  lastSourceName: "",
  lastGeneratedAsmName: "",
  lastGeneratedAsm: "",
  lastCompilerLog: "",
  lastCompiledAt: 0
};
let miniCCompileRequestId = 0;
let miniCCompileInProgress = false;
let projectLibraryState = normalizeProjectLibraryData(bootstrapProjectLibrary);
let projectState = normalizeProjectData(bootstrapProject) || createDefaultProjectData({ settings: preferences });
let projectPersistTimer = null;
let projectPersistWantsEditorSync = true;
let lastProjectTreePathSignature = "";
let lastProjectTreeActivePath = "";
let lastProjectTreeLibrarySignature = "";
let lastProjectTreeGlobalLibrarySignature = "";
const projectTreeExpandedNodes = new Set();
const projectTreeKnownNodes = new Set();
let projectTreeSelectedNode = null;
const projectTreeCheckedNodes = new Map();
let projectFileManagerViews = [];
let lastProjectTreeActivationInfo = { key: "", at: 0 };

editor.setFilesChangeGuard?.((files, _activeFileId, context = {}) => {
  const reason = String(context?.reason || "").trim().toLowerCase();
  if (reason === "activate" || reason === "close" || reason === "closeall" || reason === "rename" || reason === "marksaved" || reason === "markprojectsaved") {
    return true;
  }
  if (!projectIsOpen()) return true;
  const usageBytes = computeEditorProjectOwnedUsageBytes(files);
  if (usageBytes <= ONLINE_SOURCE_MAX_BYTES) return true;
  postProjectQuotaExceededMessage(usageBytes);
  return false;
});

function projectIsOpen() {
  return projectState?.isOpen === true;
}

function updateProjectStoreState() {
  store.setState({ project: buildProjectStoreState(projectState) });
}

function updateCloudStoreState() {
  store.setState({ cloud: buildCloudStoreState() });
}

let linkedMetricsSession = "";
let linkingMetricsSession = "";
let metricsAccountId = null;
let retriedMetricsOwnership = false;
function linkCloudMetricsSession() {
  if (cloudAuthState !== "authenticated" || !cloudUser?.id) return;
  const token = window.WebMarsUsage?.getAssociationId?.() || window.WebMarsUsage?.getSessionId?.();
  const appSession = window.WebMarsUsage?.getSessionId?.();
  if (!token) return;
  const key = `${cloudApiBase}:${cloudUser.id}:${token}`;
  if (linkedMetricsSession === key || linkingMetricsSession === key) return;
  linkingMetricsSession = key;
  const send = () => cloudRequestJson("/statistics/session", {
    method: "POST", body: { session: token, app_session: appSession }, signal: AbortSignal.timeout(5000)
  });
  void send().catch(async (error) => {
    if (error.status && error.status < 500) throw error;
    await new Promise(resolve => setTimeout(resolve, 5000));
    if (linkingMetricsSession !== key || cloudAuthState !== "authenticated") return false;
    await send();
    return true;
  }).then(result => {
    if (result !== false && linkingMetricsSession === key) {
      linkedMetricsSession = key;
      retriedMetricsOwnership = false;
    }
  }).catch(error => {
    // Another tab may have switched accounts since this token was issued.
    if (error.status === 409 && linkingMetricsSession === key && !retriedMetricsOwnership) {
      retriedMetricsOwnership = true;
      if (typeof window.WebMarsUsage?.rotateAssociation === "function") window.WebMarsUsage.rotateAssociation();
      else window.WebMarsUsage?.rotateSession?.();
    }
  })
    .finally(() => { if (linkingMetricsSession === key) linkingMetricsSession = ""; });
}

function getCloudUserDisplayName(user = cloudUser) {
  const username = String(user?.username || "").trim();
  const email = String(user?.email || "").trim();
  if (/^user-[a-f0-9]{12}$/.test(username) && email.includes("@")) {
    const name = email.slice(0, email.lastIndexOf("@"))
      .split("+")[0].replace(/[._-]+/g, " ").trim();
    if (name) return name.replace(/(^|\s)(\S)/gu, (_, space, letter) => space + letter.toLocaleUpperCase());
  }
  return username || email || "user";
}

function setCloudSessionState(nextState, user = null, errorMessage = "") {
  cloudAuthState = String(nextState || "unknown").trim().toLowerCase() || "unknown";
  cloudUser = user && typeof user === "object" ? { ...user } : null;
  cloudLastError = String(errorMessage || "");
  if (cloudAuthState !== "authenticated") {
    clearCloudProjectSyncDocuments();
    renderProjectTree(true);
  }
  updateCloudStoreState();
  if (cloudAuthState === "authenticated" || cloudAuthState === "anonymous") {
    const nextAccount = cloudUser?.id || null;
    if (metricsAccountId && metricsAccountId !== nextAccount) {
      linkedMetricsSession = "";
      linkingMetricsSession = "";
      retriedMetricsOwnership = false;
      if (typeof window.WebMarsUsage?.rotateAssociation === "function") window.WebMarsUsage.rotateAssociation();
      else window.WebMarsUsage?.rotateSession?.();
    }
    metricsAccountId = nextAccount;
  }
  linkCloudMetricsSession();
  if (cloudAuthState !== "authenticated" || cloudUser?.isAdmin !== true) usageStatisticsWindow?.revoke?.();
  window.dispatchEvent(new CustomEvent("webmars:cloud-session-changed"));
}

function setCloudSyncState(active, errorMessage = "", options = {}) {
  cloudSyncInFlight = active === true;
  cloudLastError = String(errorMessage || "");
  if (options.updateTimestamp === true) {
    cloudLastSyncAt = Date.now();
  }
  updateCloudStoreState();
}

async function cloudRequestJson(path, options = {}) {
  const method = String(options.method || "GET").trim().toUpperCase() || "GET";
  const rawPath = String(path || "").trim();
  const url = /^https?:\/\//i.test(rawPath) ? rawPath : `${cloudApiBase}${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`;
  const headers = {
    Accept: "application/json",
    "X-WebMARS-Context": window.WebMarsUsage?.getContext?.() || "public",
    ...(options.headers && typeof options.headers === "object" ? options.headers : {})
  };
  const hasBody = Object.prototype.hasOwnProperty.call(options, "body");
  if (hasBody && !Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: "include",
      mode: /^https?:\/\//i.test(url) ? "cors" : "same-origin",
      signal: options.signal,
      body: hasBody
        ? (typeof options.body === "string" ? options.body : JSON.stringify(options.body))
        : undefined
    });
  } catch (error) {
    throw new Error(`Could not reach cloud service at ${cloudApiBase}. ${describeCloudError(error, "")}`.trim());
  }

  const rawText = await response.text();
  let payload = null;
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = new Error(String(payload?.error || `HTTP ${response.status}`));
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

async function refreshCloudSession(options = {}) {
  const silent = options.silent === true;
  const syncProjects = options.syncProjects === true;
  if (cloudSessionRefreshPromise) return cloudSessionRefreshPromise;
  cloudSessionRefreshPromise = (async () => {
    try {
      const payload = await cloudRequestJson("/me");
      if (payload?.authenticated === true && payload.user && typeof payload.user === "object") {
        setCloudSessionState("authenticated", payload.user, "");
        if (!silent) {
          postMarsMessage("Cloud session ready: {name}.", { name: getCloudUserDisplayName(payload.user) });
        }
        if (syncProjects) {
          void refreshCloudProjectSyncDocuments({
            render: true,
            postStatus: options.postSyncStatus !== false,
            reason: options.syncReason || "session"
          }).catch(() => {});
        }
      } else {
        setCloudSessionState("anonymous", null, "");
        if (!silent) {
          postMarsMessage("[info] Cloud session is not signed in.");
        }
      }
      return buildCloudStoreState();
    } catch (error) {
      const message = describeCloudError(error, "Cloud session check failed.");
      setCloudSessionState("error", null, message);
      if (!silent) {
        postMarsMessage("[warn] Cloud session check failed: {message}", { message });
      }
      return buildCloudStoreState();
    } finally {
      cloudSessionRefreshPromise = null;
    }
  })();
  return cloudSessionRefreshPromise;
}

function serializeProjectForCloud(project) {
  const normalized = normalizeProjectData(project);
  if (!normalized) return null;
  return {
    kind: CLOUD_PROJECT_DOCUMENT_KIND,
    version: CLOUD_PROJECT_DOCUMENT_VERSION,
    savedAt: new Date().toISOString(),
    project: normalized
  };
}

function deserializeProjectFromCloudDocument(documentPayload, fallbackRootPath = "project.p") {
  let payload = documentPayload;
  if (
    payload
    && typeof payload === "object"
    && String(payload.kind || "").trim() === CLOUD_PROJECT_DOCUMENT_KIND
    && payload.project
    && typeof payload.project === "object"
  ) {
    payload = payload.project;
  }
  if (!payload || typeof payload !== "object") return null;

  let files = Array.isArray(payload.files) ? payload.files : [];
  let activeFileId = String(payload.activeFileId || "");
  if (!files.length && payload.files && typeof payload.files === "object") {
    const fileEntries = Object.entries(payload.files);
    files = fileEntries.map(([path, source], index) => ({
      id: `cloud-file-${index + 1}`,
      path,
      source: String(source ?? ""),
      savedSource: String(source ?? ""),
      updatedAt: parseTimestampValue(payload.updatedAt, Date.now()) || Date.now()
    }));
    const activePath = typeof payload.activeFile === "string" ? normalizeProjectPath(payload.activeFile, "src/main.s") : "";
    const activeEntry = activePath
      ? files.find((entry) => normalizeProjectPath(entry.path, entry.path) === activePath)
      : files[0];
    activeFileId = String(activeEntry?.id || files[0]?.id || "");
  }

  const normalized = normalizeProjectData({
    ...payload,
    rootPath: normalizeProjectRootPath(payload.rootPath || fallbackRootPath, payload.name || fallbackRootPath),
    files,
    activeFileId
  });
  return normalized;
}

function chooseLatestRemoteProjectByName(projects = []) {
  const out = new Map();
  projects.forEach((project) => {
    const key = normalizeProjectRootKey(project?.name || "");
    if (!key) return;
    const existing = out.get(key);
    if (!existing || parseTimestampValue(project.updatedAt, 0) >= parseTimestampValue(existing.updatedAt, 0)) {
      out.set(key, project);
    }
  });
  return out;
}

async function listCloudProjects(options = {}) {
  const startedAt = Date.now();
  const payload = await cloudRequestJson(options.includeDocuments === true ? "/projects?include=documents" : "/projects");
  const receivedAt = Date.now();
  // Local timestamps come from the browser clock and remote ones from the
  // server clock. Comparing them directly let a skewed machine pick the wrong
  // sync direction and overwrite the newer copy, so record the offset and
  // convert before comparing.
  const serverTime = Date.parse(String(payload?.serverTime || ""));
  cloudServerClockSkewMs = Number.isFinite(serverTime)
    ? serverTime - Math.floor((startedAt + receivedAt) / 2)
    : 0;
  return Array.isArray(payload?.projects) ? payload.projects.filter((entry) => entry && typeof entry === "object") : [];
}

function toCloudServerTime(localTimestamp) {
  return parseTimestampValue(localTimestamp, 0) + cloudServerClockSkewMs;
}

async function loadCloudProject(projectId) {
  const payload = await cloudRequestJson(`/projects/${projectId}`);
  return payload?.project && typeof payload.project === "object" ? payload.project : null;
}

async function renameCloudProjectByName(previousRootPath, nextRootPath) {
  if (cloudAuthState !== "authenticated") return false;
  const previousName = String(previousRootPath || "").trim();
  const nextName = String(nextRootPath || "").trim();
  if (!previousName || !nextName || previousName === nextName) return false;
  try {
    const remoteProjects = await listCloudProjects();
    const remote = remoteProjects.find((entry) => (
      normalizeProjectRootKey(entry?.name || "") === normalizeProjectRootKey(previousName)
    ));
    if (!remote || !Number.isFinite(Number(remote.id))) return false;
    let versionToken = String(remote.etag || getCloudProjectVersionToken(previousName) || "").trim();
    if (!versionToken) {
      const current = await loadCloudProject(remote.id);
      versionToken = String(current?.etag || "").trim();
    }
    if (!versionToken) throw new Error(translateText("The cloud service did not provide a project version token."));
    const payload = await cloudRequestJson(`/projects/${remote.id}`, {
      method: "PUT",
      headers: { "If-Match": versionToken },
      body: { name: nextName }
    });
    setCloudProjectSyncDocument(previousName, null);
    setCloudProjectSyncDocument(
      nextName,
      deserializeProjectFromCloudDocument(payload?.project?.project, nextName),
      payload?.project?.etag
    );
    return true;
  } catch (error) {
    const conflict = isCloudStaleVersionError(error) || isCloudDuplicateNameError(error);
    postMarsMessage(
      conflict
        ? "[warn] Could not rename '{from}' in the cloud because its stored version changed or '{to}' already exists."
        : "[warn] Could not rename '{from}' in the cloud: {message}",
      {
        from: previousName,
        to: nextName,
        message: describeCloudError(error, "Cloud request failed.")
      }
    );
    return false;
  }
}

async function refreshCloudProjectSyncDocuments(options = {}) {
  const owner = cloudUser;
  if (cloudProjectSyncRefreshPromise && cloudProjectSyncRefreshOwner === owner) return cloudProjectSyncRefreshPromise;
  const shouldPostStatus = options.postStatus === true;
  const isCurrentSession = () => cloudAuthState === "authenticated" && cloudUser === owner;
  cloudProjectSyncRefreshOwner = owner;
  const refresh = (async () => {
    if (cloudAuthState !== "authenticated") {
      clearCloudProjectSyncDocuments();
      if (options.render !== false) renderProjectTree(true);
      return { ok: true, count: 0 };
    }

    const localProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
    if (!localProjects.length) {
      clearCloudProjectSyncDocuments();
      if (options.render !== false) renderProjectTree(true);
      return { ok: true, count: 0 };
    }

    if (shouldPostStatus) {
      postMarsMessage("Syncing Cloud projects...");
    }

    const remoteProjects = await listCloudProjects();
    if (!isCurrentSession()) return { ok: false, count: 0 };
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    clearCloudProjectSyncDocuments();

    for (let index = 0; index < localProjects.length; index += 1) {
      const localProject = normalizeProjectData(localProjects[index]);
      if (!localProject) continue;
      const remoteMeta = remoteByName.get(normalizeProjectRootKey(localProject.rootPath));
      if (!remoteMeta?.id) continue;
      try {
        const projectRecord = remoteMeta.project
          ? remoteMeta
          : await loadCloudProject(remoteMeta.id);
        if (!isCurrentSession()) return { ok: false, count: 0 };
        const normalizedRemote = deserializeProjectFromCloudDocument(projectRecord?.project, remoteMeta.name || localProject.rootPath);
        setCloudProjectSyncDocument(localProject.rootPath, normalizedRemote, projectRecord?.etag);
      } catch {
        if (!isCurrentSession()) return { ok: false, count: 0 };
        setCloudProjectSyncDocument(localProject.rootPath, null);
      }
    }

    if (options.render !== false) renderProjectTree(true);
    if (shouldPostStatus) {
      postMarsMessage("Cloud project sync finished: {count} project(s) checked.", {
        count: cloudProjectSyncDocuments.size
      });
    }
    return { ok: true, count: cloudProjectSyncDocuments.size };
  })().catch((error) => {
    if (!isCurrentSession()) return { ok: false, count: 0 };
    const message = describeCloudError(error, "Cloud project sync failed.");
    if (shouldPostStatus) {
      postMarsMessage("[warn] Cloud project sync failed: {message}", { message });
    }
    throw error;
  }).finally(() => {
    if (cloudProjectSyncRefreshPromise === refresh) {
      cloudProjectSyncRefreshPromise = null;
      cloudProjectSyncRefreshOwner = null;
    }
  });
  cloudProjectSyncRefreshPromise = refresh;
  return refresh;
}

function importCloudProjectRecord(projectRecord, options = {}) {
  const fallbackRootPath = String(projectRecord?.name || "project.p").trim() || "project.p";
  const normalized = deserializeProjectFromCloudDocument(projectRecord?.project, fallbackRootPath);
  if (!normalized) return null;

  const shouldOpen = options.open === true
    || (projectIsOpen() && isSameProjectRootPath(projectState.rootPath, normalized.rootPath));
  if (shouldOpen) {
    const opened = openProjectWorkspace(normalized, {
      applySettings: false,
      applyLayout: false
    });
    return opened ? normalized : null;
  }

  const makeActive = isSameProjectRootPath(projectLibraryState?.activeRootPath || "", normalized.rootPath);
  const candidateLibrary = buildProjectLibraryCandidate(normalized, { makeActive });
  if (!candidateLibrary || !ensureProjectLibraryQuota(candidateLibrary).ok) return null;
  const persisted = makeActive
    ? saveProjectAndLibraryData(normalized, candidateLibrary)
    : saveProjectLibraryData(candidateLibrary);
  if (!persisted) return null;
  projectLibraryState = candidateLibrary;
  if (!projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", normalized.rootPath)) {
    projectState = normalized;
    updateProjectStoreState();
  }
  renderProjectTree(true);
  scheduleProjectPersist({ syncFromEditor: false });
  return normalized;
}

async function resolveCloudProjectConflict(local, remote) {
  const preview = project => (project.files || []).map(file => `${file.path || file.name}\n${file.source || ""}`).join("\n\n────────\n\n");
  return runDialogForm({
    title: translateText("Project conflict"), width: "900px", height: "640px",
    message: translateText("Choose which version to keep, or keep both under different names."),
    confirmLabel: translateText("Apply"), cancelLabel: translateText("Cancel"),
    sections: [
      { title: translateText("On this device"), className: "cloud-conflict-preview", fields: [{ name: "localPreview", label: local.rootPath, type: "textarea", readOnly: true, value: preview(local) }] },
      { title: translateText("Cloud"), className: "cloud-conflict-preview", fields: [{ name: "cloudPreview", label: remote.rootPath, type: "textarea", readOnly: true, value: preview(remote) }] },
      { title: translateText("Action"), className: "cloud-conflict-choice", fields: [
        { name: "choice", label: translateText("Keep"), type: "select", value: "both", options: [
          { value: "both", label: translateText("Keep both (rename the local project)") },
          { value: "local", label: translateText("Keep local version (replace cloud)") },
          { value: "cloud", label: translateText("Keep cloud version (replace local)") }
        ] },
        { name: "newName", label: translateText("New project name"), value: "" }
      ] }
    ],
    beforeResolve: async (values, dialog) => {
      if (values.choice !== "both") return { close: true };
      const name = String(values.newName || "").trim();
      const projects = await listCloudProjects();
      if (!name || /[\\/\x00-\x1f]/.test(name) || findProjectInLibrary(name)
        || projects.some(project => normalizeProjectRootKey(project.name) === normalizeProjectRootKey(name))) {
        dialog.setMessage(translateText("Choose an unused project name."), "error");
        return { close: false };
      }
      return { close: true };
    }
  }, { windowIdPrefix: "window-cloud-project-conflict" });
}

async function saveProjectToCloud(project, remoteProjectsByName = null, options = {}) {
  const normalized = normalizeProjectData(project);
  if (!normalized) throw new Error("Active project is not valid.");
  const document = serializeProjectForCloud(normalized);
  if (!document) throw new Error("Failed to serialize project for cloud sync.");

  const projectName = normalized.rootPath;
  const existing = remoteProjectsByName instanceof Map
    ? remoteProjectsByName.get(normalizeProjectRootKey(projectName))
    : null;
  if (existing && Number.isFinite(Number(existing.id))) {
    const current = await loadCloudProject(existing.id);
    const currentDocument = deserializeProjectFromCloudDocument(current?.project, projectName);
    if (!currentDocument) throw new Error(translateText("The cloud project is invalid."));
    if (buildProjectCloudSyncSummary(normalized, currentDocument).projectTone === "green") {
      setCloudProjectSyncDocument(projectName, currentDocument, current.etag);
      return { created: false, unchanged: true, project: current };
    }
    const resolution = options.interactive !== false && await resolveCloudProjectConflict(normalized, currentDocument);
    if (!resolution?.ok || !resolution?.value) {
      const error = new Error("Cloud project differs; both copies were preserved.");
      error.status = 412;
      error.payload = { code: "stale_version", project: current };
      throw error;
    }
    if (resolution.value.choice === "both") {
      const copy = normalizeProjectData({ ...normalized, rootPath: String(resolution.value.newName).trim() });
      if (!upsertProjectInLibrary(copy)) throw new Error(translateText("The cloud project could not be saved locally."));
      const result = await saveProjectToCloud(copy, new Map(), options);
      const imported = importCloudProjectRecord(current, { open: false });
      if (!imported) throw new Error(translateText("The cloud project could not be saved locally."));
      setCloudProjectSyncDocument(projectName, imported, current.etag);
      return result;
    }
    if (resolution.value.choice === "cloud") {
      const imported = importCloudProjectRecord(current, { open: false });
      if (!imported) throw new Error(translateText("The cloud project could not be saved locally."));
      setCloudProjectSyncDocument(projectName, imported, current.etag);
      return { created: false, direction: "pull", project: current };
    }
    if (resolution.value.choice !== "local") throw new Error("Invalid conflict resolution.");
    // Send the version this workspace last read. The service answers 412 when
    // the stored copy moved on, which turns a silent overwrite into a reported
    // conflict.
    let versionToken = String(current.etag || "").trim();
    if (!versionToken) {
      const current = await loadCloudProject(existing.id);
      versionToken = String(current?.etag || "").trim();
      const currentDocument = deserializeProjectFromCloudDocument(current?.project, projectName);
      if (currentDocument && versionToken) {
        setCloudProjectSyncDocument(projectName, currentDocument, versionToken);
      }
    }
    if (!versionToken) throw new Error(translateText("The cloud service did not provide a project version token."));
    const payload = await cloudRequestJson(`/projects/${existing.id}`, {
      method: "PUT",
      headers: { "If-Match": versionToken },
      body: {
        name: projectName,
        project: document
      }
    });
    setCloudProjectSyncDocument(
      projectName,
      deserializeProjectFromCloudDocument(payload?.project?.project, projectName),
      payload?.project?.etag
    );
    return {
      created: false,
      project: payload?.project || null
    };
  }

  const payload = await cloudRequestJson("/projects", {
    method: "POST",
    body: {
      name: projectName,
      project: document
    }
  });
  setCloudProjectSyncDocument(
    projectName,
    deserializeProjectFromCloudDocument(payload?.project?.project, projectName),
    payload?.project?.etag
  );
  return {
    created: true,
    project: payload?.project || null
  };
}

function isCloudStaleVersionError(error) {
  return Number(error?.status) === 412 || String(error?.payload?.code || "") === "stale_version";
}

function isCloudDuplicateNameError(error) {
  return Number(error?.status) === 409;
}

// A conflict means somebody else's work is in the way. Keep both copies: the
// remote one is adopted as the new sync baseline so the tree turns amber, and
// the local project is left untouched for the user to merge.
function reportCloudSaveConflict(rootPath, error) {
  const remote = error?.payload?.project;
  if (remote) {
    setCloudProjectSyncDocument(
      rootPath,
      deserializeProjectFromCloudDocument(remote.project, rootPath),
      remote.etag
    );
  }
  postMarsMessage(
    "[warn] '{name}' changed in the cloud since it was loaded; nothing was overwritten. Sync again to review the difference.",
    { name: rootPath }
  );
}

async function chooseCloudProjectId(projects = []) {
  if (!projects.length) return null;
  return new Promise(resolve => {
    const browser = window.WebMarsFileManager.createCollectionWindow(windowManager, refs.windows.desktop, {
      id: `window-cloud-projects-${++transientDialogCounter}`, title: "Open Cloud Project",
      height:"380px",
      closeLabel: "Cancel", key: item => item?.id,
      columns: [{label:"Project", value:item=>item.name}, {label:"Modified", value:item=>window.WebMarsFileManager.formatDate(Date.parse(item.updatedAt)) || "—"},
        {label:"Created", value:item=>window.WebMarsFileManager.formatDate(Date.parse(item.createdAt)) || "—"}],
      details: item => `${item.name}\n${translateText("Modified")}: ${formatTimestampForDisplay(item.updatedAt)}`,
      load: async ({query, offset, limit}) => {
        const filtered = projects.filter(item=>String(item.name || "").toLocaleLowerCase().includes(query.toLocaleLowerCase()));
        return {items:filtered.slice(offset,offset+limit), hasMore:offset+limit<filtered.length};
      }, actions:[{id:"open",label:"Open",primary:true}],
      onAction: (_action,item) => { resolve(Number(item.id)); browser.destroy(); },
      onClose: () => { resolve(null); browser.destroy(); }
    });
    browser.open();
  });
}

async function cloudSocialSections(intent = "login", configured = null) {
  try { configured ||= await cloudRequestJson("/auth/providers", { signal: AbortSignal.timeout(3000) }); }
  catch { return []; }
  const providers = (configured?.providers || []).filter((name) => name === "google"
    && (intent !== "link" || !(configured.connected || []).includes(name)));
  if (!providers.length) return [];
  const providerNames = { google: "Google", facebook: "Facebook" };
  return [{ title: translateText(intent === "link" ? "Linked sign-in methods" : "Continue with an existing account"),
    fields: providers.map((provider) => ({ type: "button", name: `social-${provider}`, icon: "google",
      label: translateText(intent === "link" ? "Link {provider}" : "Continue with {provider}", { provider: providerNames[provider] }),
      onClick: (dialog) => startCloudSocialLogin(provider, intent, dialog)
    })) }];
}

async function startCloudSocialLogin(provider, intent, dialog) {
  const popup = window.open("about:blank", "webmars-cloud-sign-in", "popup,width=520,height=680");
  if (!popup) throw new Error(translateText("Allow the sign-in window to open and try again."));
  dialog.setMessage(translateText("Complete sign-in in the provider window."), "info");
  window.WebMarsUsage?.track("login_start", provider);
  let cleanup = () => {};
  let cancelPending = null;
  let cancelled = false;
  dialog.setBusy?.(true, { allowCancel: true });
  dialog.setCancelHandler?.(() => {
    cancelled = true;
    cleanup();
    try { popup.close(); } catch {}
    cancelPending?.("cancelled");
  });
  try {
    const start = await cloudRequestJson(`/auth/${provider}/start`, { method: "POST",
      body: { intent, context: window.WebMarsUsage?.getContext?.() || "public" } });
    if (cancelled) return { close: false };
    const target = new URL(start.url);
    const allowedHost = provider === "google" ? "accounts.google.com" : "www.facebook.com";
    if (target.protocol !== "https:" || target.hostname !== allowedHost) throw new Error("Invalid sign-in destination.");
    let result = await new Promise((resolve, reject) => {
      cancelPending = resolve;
      const apiOrigin = new URL(cloudApiBase, window.location.href).origin;
      const listener = (event) => {
        if (event.origin !== apiOrigin || event.source !== popup || event.data?.type !== "webmars-social-auth"
          || event.data?.state !== start.state || event.data?.provider !== provider) return;
        resolve(event.data.status);
      };
      const timer = window.setInterval(() => { if (popup.closed) resolve("cancelled"); }, 700);
      const timeout = window.setTimeout(() => reject(new Error(translateText("Sign-in timed out. Try again."))), 10 * 60 * 1000);
      cleanup = () => { window.removeEventListener("message", listener); window.clearInterval(timer); window.clearTimeout(timeout); };
      window.addEventListener("message", listener);
      popup.location.href = target.href;
    });
    if (result === "cancelled") {
      dialog.setMessage(translateText("Google sign-in cancelled. You can try again."), "info");
      return { close: false };
    }
    cleanup();
    popup.close();
    dialog.setCancelHandler?.(null);
    dialog.setBusy?.(true);
    if (result === "merge_required" && intent === "link") {
      cleanup();
      popup.close();
      const preview = await cloudRequestJson("/auth/merge");
      const confirmation = await runDialogForm({
        title: translateText("Merge Cloud accounts"),
        message: translateText("Merge {source} into {target}? Transfer {projects} project(s) and {publications} publication(s). Keep {target}'s password and both sign-ins. Same-name projects stay separate.", {
          source: getCloudUserDisplayName(preview.source), target: preview.target,
          projects: preview.projects, publications: preview.publications
        }),
        confirmLabel: translateText("Merge accounts"), cancelLabel: translateText("Cancel"),
        width: "500px", height: "270px",
        sections: [{ title: preview.target, className: "dialog-form-section-compact", fields: [{
          name: "password", label: translateText("Password"), type: "password", reveal: true, autocomplete: "current-password"
        }] }],
        beforeResolve: async (values, form) => {
          if (!values.password) { form.setMessage(translateText("Fill in all account fields."), "error"); return { close: false }; }
          form.setBusy(true);
          try {
            await cloudRequestJson("/auth/merge", { method: "POST", body: { confirm: true, password: values.password } });
            return { result: { ok: true } };
          } catch (error) {
            form.setMessage(cloudAuthError(error), "error");
            return { close: false };
          } finally { form.setBusy(false); }
        }
      }, { windowIdPrefix: "window-cloud-merge" });
      if (!confirmation?.ok) return { close: false };
      result = "linked";
    }
    if (!["success", "created", "linked"].includes(result)) {
      const messages = {
        existing_account: "An account already uses this email. Sign in to it, then link this provider from the Cloud menu.",
        verified_email_required: "An email is required. Create an account with email first, then link this provider from the Cloud menu.",
        identity_conflict: "This sign-in method is already linked to another account.",
        rate_limited: "Too many attempts. Please wait and try again."
      };
      throw new Error(translateText(messages[result] || "Social sign-in failed. Try again."));
    }
    const payload = await cloudRequestJson("/me");
    if (!payload?.authenticated || !payload?.user) throw new Error(translateText("Social sign-in failed. Try again."));
    if (intent !== "link" && provider === "google" && /^user-[a-f0-9]{12}$/i.test(String(payload.user.username || ""))) {
      const chosenUser = await chooseCloudUsername(payload.user);
      if (chosenUser) payload.user = chosenUser;
      if (!chosenUser) {
        try { await cloudRequestJson("/logout", { method: "POST" }); } catch {}
        setCloudSessionState("anonymous", null, "");
        dialog.setMessage(translateText("Google sign-in cancelled. You can try again."), "info");
        return { close: false };
      }
    }
    setCloudSessionState("authenticated", payload.user, "");
    if (result !== "linked") window.WebMarsUsage?.track("login_success", provider);
    if (result === "created") window.WebMarsUsage?.track("account_created", provider);
    if (result === "linked") window.WebMarsUsage?.track("account_linked", provider);
    void refreshCloudProjectSyncDocuments({ render: true, postStatus: true, reason: "login" }).catch(() => {});
    return { close: true, result: { ok: true, value: true } };
  } catch (error) {
    window.WebMarsUsage?.track("login_error", provider);
    throw error;
  } finally {
    cleanup();
    dialog.setCancelHandler?.(null);
    dialog.setBusy?.(false);
    try { popup.close(); } catch {}
  }
}

async function chooseCloudUsername(user) {
  let updatedUser = null;
  const usernameResult = await runDialogForm({
    title: translateText("Choose a username"),
    message: translateText("Choose the name that will appear in webMARS."),
    confirmLabel: translateText("Continue"), cancelLabel: translateText("Cancel"),
    width: "430px", height: "220px",
    sections: [{ title: translateText("Username"), fields: [{ name: "username", label: translateText("Username"), autocomplete: "username", value: "" }] }],
    beforeResolve: async (values, form) => {
      const username = String(values?.username || "").trim();
      if (!username) { form.setMessage(translateText("Username is required."), "error"); return { close: false }; }
      form.setBusy(true);
      try {
        const updated = await cloudRequestJson("/me", { method: "PATCH", body: { username } });
        updatedUser = updated?.user || { ...user, username };
        return { result: { ok: true, value: true } };
      } catch (error) {
        if (Number(error?.status) === 409) form.setMessage(translateText("Username already exists. Please choose another username and try again."), "error");
        else form.setMessage(describeCloudError(error, "Could not save the username."), "error");
        return { close: false };
      } finally { form.setBusy(false); }
    }
  }, { windowIdPrefix: "window-cloud-username" });
  return usernameResult?.ok ? updatedUser : null;
}

// Navigation returns to this flow so a successful registration or recovery also
// completes the original action that requested sign-in.
async function openCloudAuthDialog(initialMode = "login", initialValues = {}) {
  let mode = initialMode;
  let values = initialValues;
  while (true) {
    if (mode === "recover") {
      if (await openCloudPasswordResetDialog(values.email || values.username || "", { backToLogin: true })) return true;
      mode = "login";
      continue;
    }
    const result = await openCloudCredentialsDialog(mode, values);
    if (result?.route) {
      mode = result.route;
      values = result.values || {};
      continue;
    }
    return result?.ok === true && result?.value === true;
  }
}

function cloudAuthNavigation(name, label, route) {
  return { type: "button", appearance: "text", name, label: translateText(label),
    onClick: (dialog) => {
      let { username = "", email = "" } = dialog.getValues();
      if (route === "register" && username.includes("@") && !email) { email = username; username = ""; }
      if (route === "login" && email) username = email;
      dialog.close({ route, values: { username, email } });
      return { close: false };
    } };
}

function cloudAuthError(error, registering = false) {
  const status = Number(error?.status);
  const field = String(error?.payload?.field || "");
  if (status === 429) return translateText("Too many attempts. Please wait and try again.");
  if (!registering && status === 401) return translateText("The username, email or password is incorrect.");
  if (registering && status === 409) return translateText(field === "username"
    ? "Username already exists. Please choose another username and try again."
    : "An account already uses this email. Sign in or recover your password.");
  if (status === 0 || status >= 500) return translateText("The service could not be reached.");
  return describeCloudError(error, registering ? "Cloud user creation failed." : "Cloud login failed.");
}

async function openCloudCredentialsDialog(mode = "login", initial = {}) {
  const registering = mode === "register";
  const socialSections = await cloudSocialSections();
  const fields = [
    ...socialSections.flatMap((section) => section.fields),
    { name: "username", label: translateText(registering ? "Username" : "Username or email"),
      autocomplete: "username", value: initial.username || "" },
    ...(registering ? [{ name: "email", label: translateText("Email"), inputMode: "email",
      autocomplete: "email", value: initial.email || "" }] : []),
    { name: "password", label: translateText("Password"), type: "password", reveal: true,
      autocomplete: registering ? "new-password" : "current-password",
      help: registering ? translateText("Use at least eight characters.") : "" },
    ...(registering ? [{ name: "repeatPassword", label: translateText("Repeat Password"), type: "password", reveal: true, autocomplete: "new-password" }] : []),
    cloudAuthNavigation(registering ? "sign-in" : "create-account", registering ? "Already have an account? Sign in" : "Create Account", registering ? "login" : "register"),
    cloudAuthNavigation("forgot-password", "Forgot password?", "recover")
  ];
  return runDialogForm({
    title: translateText(registering ? "Create Account" : "Cloud Login"),
    confirmLabel: translateText(registering ? "Create Account" : "Login"),
    cancelLabel: translateText("Cancel"), width: "460px", height: registering ? "440px" : "340px",
    sections: [{ title: translateText("Account"), layout: "table", fields }],
    beforeResolve: async (values, dialog) => {
      const username = String(values?.username || "").trim();
      const email = String(values?.email || "").trim().toLowerCase();
      const password = String(values?.password || "");
      if (!username || !password || (registering && (!email || !values?.repeatPassword))) {
        dialog.setMessage(translateText("Fill in all account fields."), "error");
        return { close: false };
      }
      if (registering && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        dialog.setMessage(translateText("Enter a valid email address."), "error");
        return { close: false };
      }
      if (registering && (password.length < 8 || password !== values.repeatPassword)) {
        dialog.setMessage(translateText("Passwords must match and contain at least eight characters."), "error");
        return { close: false };
      }
      const controller = new AbortController();
      let cancelled = false;
      dialog.setCancelHandler(() => { cancelled = true; controller.abort(); });
      dialog.setBusy(true, { allowCancel: true });
      dialog.setMessage(translateText(registering ? "Creating account..." : "Signing in..."), "info");
      try {
        window.WebMarsUsage?.track("login_start", "password");
        const payload = await cloudRequestJson(registering ? "/register" : "/login", {
          method: "POST", signal: controller.signal,
          body: registering ? { username, email, password } : { username, password }
        });
        if (cancelled) return { close: false };
        if (!payload?.user) throw new Error(translateText("Cloud login failed."));
        setCloudSessionState("authenticated", payload.user, "");
        if (registering) window.WebMarsUsage?.track("account_created", "password");
        window.WebMarsUsage?.track("login_success", "password");
        void refreshCloudProjectSyncDocuments({ render: true, postStatus: true, reason: mode }).catch(() => {});
        postMarsMessage(registering ? "Cloud user created: {name}." : "Cloud login successful: {name}.", { name: getCloudUserDisplayName(payload.user) });
        return { result: { ok: true, value: true } };
      } catch (error) {
        if (cancelled) return { close: false };
        window.WebMarsUsage?.track("login_error", "password");
        dialog.setMessage(cloudAuthError(error, registering), "error");
        return { close: false };
      } finally {
        dialog.setCancelHandler(null);
        dialog.setBusy(false);
      }
    }
  }, { windowIdPrefix: "window-cloud-access", left: "250px", top: "110px", width: "460px", height: registering ? "440px" : "340px" });
}

async function openCloudLoginDialog() {
  return openCloudAuthDialog("login");
}

async function openCloudRegisterDialog() {
  return openCloudAuthDialog("register");
}

async function openPasswordResetConfirmDialog(emailAddress, options = {}) {
  const email = String(emailAddress || "").trim().toLowerCase();
  const result = await runDialogForm({
    title: translateText("Reset Password"),
    message: translateText("If this email belongs to an account, a code has been sent. Check your inbox and spam folder."),
    confirmLabel: translateText("Reset Password"),
    cancelLabel: translateText("Cancel"),
    width: "460px",
    height: "400px",
    sections: [{
      title: translateText("Password recovery"),
      description: email,
      layout: "table",
      fields: [
        {
          name: "code",
          label: translateText("Temporary code"),
          type: "text",
          inputMode: "numeric",
          autocomplete: "one-time-code",
          value: ""
        },
        {
          name: "password",
          label: translateText("New Password"),
          type: "password", reveal: true,
          autocomplete: "new-password",
          value: ""
        },
        {
          name: "repeatPassword",
          label: translateText("Repeat Password"),
          type: "password", reveal: true,
          autocomplete: "new-password",
          value: ""
        },
        {
          type: "button", name: "resend-code", label: translateText("Send a new code"),
          onClick: async (dialog) => {
            try {
              await cloudRequestJson("/password-reset/request", { method: "POST", body: { email } });
              dialog.setMessage(translateText("If this email belongs to an account, a code has been sent. Check your inbox and spam folder."), "info");
            } catch (error) { dialog.setMessage(cloudAuthError(error), "error"); }
            return { close: false };
          }
        },
        cloudAuthNavigation("change-email", "Change email", "recover")
      ]
    }],
    beforeResolve: async (values, dialog) => {
      const code = String(values?.code || "").trim();
      const password = String(values?.password || "");
      const repeatPassword = String(values?.repeatPassword || "");
      if (!/^\d{6}$/.test(code)) {
        dialog.setMessage(translateText("Enter the six-digit temporary code."), "error");
        return { close: false };
      }
      if (password.length < 8 || password !== repeatPassword) {
        dialog.setMessage(translateText("Passwords must match and contain at least eight characters."), "error");
        return { close: false };
      }
      dialog.setBusy(true);
      try {
        const payload = await cloudRequestJson("/password-reset/confirm", {
          method: "POST",
          body: { email, code, password }
        });
        setCloudSessionState("authenticated", payload?.user || { email }, "");
        void refreshCloudProjectSyncDocuments({ render: true, postStatus: true, reason: "recovery" }).catch(() => {});
        postMarsMessage("Password reset completed. You are signed in.");
      } catch (error) {
        dialog.setBusy(false);
        dialog.setMessage(Number(error?.status) === 400
          ? translateText("The code is invalid or expired. Try again or request a new code.")
          : cloudAuthError(error), "error");
        return { close: false };
      }
      return undefined;
    }
  }, {
    windowIdPrefix: "window-password-reset-confirm",
    left: "245px",
    top: "125px",
    width: "460px",
    height: "400px"
  });
  if (result?.route === "recover") return openCloudPasswordResetDialog(email, options);
  return result?.ok === true;
}

async function openCloudPasswordResetDialog(initialEmail = "", options = {}) {
  const result = await runDialogForm({
    title: translateText("Forgot Password"),
    message: translateText("Request a code by email or use one you already have."),
    confirmLabel: translateText("Continue"),
    cancelLabel: translateText(options.backToLogin ? "Back to sign in" : "Cancel"),
    width: "460px",
    height: "285px",
    sections: [{
      title: translateText("Account email"),
      layout: "table",
      fields: [
        {
          name: "email",
          label: translateText("Email"),
          type: "text",
          inputMode: "email",
          autocomplete: "email",
          value: String(initialEmail).includes("@") ? String(initialEmail) : ""
        },
        {
          name: "alreadyHaveCode",
          label: translateText("I already have a temporary code"),
          type: "checkbox",
          value: false
        }
      ]
    }],
    beforeResolve: async (values, dialog) => {
      const email = String(values?.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        dialog.setMessage(translateText("Enter a valid email address."), "error");
        return { close: false };
      }
      if (values?.alreadyHaveCode) return undefined;
      dialog.setBusy(true);
      try {
        await cloudRequestJson("/password-reset/request", {
          method: "POST",
          body: { email }
        });
      } catch (error) {
        dialog.setBusy(false);
        dialog.setMessage(describeCloudError(error, translateText("Could not request a temporary code.")), "error");
        return { close: false };
      }
      return undefined;
    }
  }, {
    windowIdPrefix: "window-password-reset-request",
    left: "245px",
    top: "135px",
    width: "460px",
    height: "285px"
  });
  if (!result?.ok) return false;
  const email = String(result.value?.email || "").trim().toLowerCase();
  return openPasswordResetConfirmDialog(email, options);
}

async function openCloudEmailVerificationDialog() {
  if (!await ensureCloudAuthenticated("verifying the account email")) return false;
  if (cloudUser?.emailVerified === true) {
    postMarsMessage("Email address is already verified.");
    return true;
  }
  const result = await runDialogForm({
    title: translateText("Verify Email"),
    message: translateText("Enter the six-digit code sent to your account email."),
    confirmLabel: translateText("Verify"), cancelLabel: translateText("Cancel"),
    width: "460px", height: "300px",
    sections: [{ title: translateText("Email verification"), description: String(cloudUser?.email || ""),
      layout: "table", fields: [
        { name: "code", label: translateText("Temporary code"), inputMode: "numeric", autocomplete: "one-time-code" },
        { type: "button", name: "resend-code", label: translateText("Send a new code"),
          onClick: async (dialog) => {
            try {
              await cloudRequestJson("/email-verification/request", { method: "POST", body: {} });
              dialog.setMessage(translateText("A new code has been sent. It replaces the previous code."), "info");
            } catch (error) { dialog.setMessage(cloudAuthError(error), "error"); }
            return { close: false };
          } }
      ] }],
    beforeResolve: async (values, dialog) => {
      const code = String(values?.code || "").trim();
      if (!/^\d{6}$/.test(code)) {
        dialog.setMessage(translateText("Enter the six-digit temporary code."), "error");
        return { close: false };
      }
      dialog.setBusy(true);
      try {
        const payload = await cloudRequestJson("/email-verification/confirm", { method: "POST", body: { code } });
        setCloudSessionState("authenticated", payload?.user || cloudUser, "");
        postMarsMessage("Email address verified.");
        return { result: { ok: true, value: true } };
      } catch (error) {
        dialog.setMessage(Number(error?.status) === 400
          ? translateText("The code is invalid or expired. Try again or request a new code.")
          : cloudAuthError(error), "error");
        return { close: false };
      } finally { dialog.setBusy(false); }
    }
  }, { windowIdPrefix: "window-email-verification", left: "250px", top: "130px", width: "460px", height: "300px" });
  return result?.ok === true;
}

async function openCloudServerPreferencesDialog() {
  if (publicLibraryModule?.config?.allowBackMarsOverride !== true) {
    await runDialogConfirm({
      title: translateText("Cloud Server Preferences"),
      message: translateText("Cloud service: {url}", {
        url: publicLibraryModule?.config?.backMarsApiBase || cloudApiBase
      }),
      confirmLabel: translateText("OK"),
      cancelLabel: translateText("Close")
    }, { windowIdPrefix: "window-cloud-server-fixed" });
    return;
  }
  const current = store.getState().preferences || preferences;
  const defaultApiBase = resolveDefaultCloudApiBase();
  const currentApiBase = normalizeCloudApiBase(current.cloudApiBase || "");
  const result = await runDialogForm({
    title: translateText("Cloud Server Preferences"),
    confirmLabel: translateText("OK"),
    cancelLabel: translateText("Cancel"),
    width: "540px",
    height: "270px",
    sections: [
      {
        title: translateText("Server"),
        fields: [
          {
            name: "cloudApiBase",
            label: translateText("Cloud server URL"),
            type: "text",
            inputMode: "url",
            autocomplete: "url",
            value: currentApiBase,
            placeholder: translateText("Leave blank to use the default cloud server.")
          }
        ]
      }
    ]
  }, {
    windowIdPrefix: "window-cloud-server-preferences",
    left: "210px",
    top: "130px",
    width: "540px",
    height: "270px"
  });
  if (!result?.ok) return;

  const rawValue = String(result.value?.cloudApiBase || "").trim();
  const normalized = normalizeCloudApiBase(rawValue);
  const isValid = !normalized || /^https?:\/\//i.test(normalized);
  if (!isValid) {
    postMarsMessage("[warn] Cloud server URL must be blank, or start with http:// or https://.");
    return;
  }

  updatePreferencesPatch({
    cloudApiBase: normalized
  }, translateText("Cloud server updated: {url}.", {
    url: normalized || translateText("default ({url})", { url: defaultApiBase })
  }));
}

async function ensureCloudAuthenticated(actionLabel = "using cloud features") {
  const state = await refreshCloudSession({ silent: true });
  if (state?.authenticated === true) return true;
  postMarsMessage("[info] Cloud login required before {action}.", { action: translateText(actionLabel) });
  return openCloudLoginDialog();
}

function syncOpenProjectBeforeCloudAction() {
  if (!projectIsOpen()) return null;
  syncProjectFromEditor(true);
  persistProjectNow({ syncFromEditor: true });
  return normalizeProjectData(projectState);
}

function saveActiveFileToBrowser(activeFile) {
  const target = activeFile && typeof activeFile === "object" ? activeFile : editor.getActiveFile();
  if (!target) return { ok: false, reason: "missing" };
  return saveOnlineSourceFile(target.name, target.source);
}

function persistOpenProjectLocally() {
  if (!projectIsOpen()) return { ok: true, skipped: true };
  syncProjectFromEditor(true);
  const ok = persistProjectNow({ syncFromEditor: true });
  return {
    ok,
    skipped: false
  };
}

async function saveActiveProjectToCloud(options = {}) {
  if (!ensureProjectOpenForAction("saving the active project")) return { ok: false, cancelled: true };
  if (!await ensureCloudAuthenticated("saving the active project")) return { ok: false, cancelled: true };

  setCloudSyncState(true, "");
  try {
    const localProject = normalizeProjectData(options.localProject) || syncOpenProjectBeforeCloudAction();
    const remoteProjects = await listCloudProjects({ includeDocuments: true });
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    const result = await saveProjectToCloud(localProject, remoteByName);
    window.WebMarsUsage?.track("feature_use", "cloud_save");
    setCloudSyncState(false, "", { updateTimestamp: true });
    renderProjectTree(true);
    if (options.silentSuccess !== true) {
      postMarsMessage("Cloud project saved: {name}.", { name: localProject.rootPath });
    }
    return {
      ok: true,
      created: result.created === true,
      name: localProject.rootPath
    };
  } catch (error) {
    // A stale version or a name clash is somebody else's work in the way, not a
    // service failure: report it as a conflict and keep the local copy intact.
    if (isCloudStaleVersionError(error)) {
      reportCloudSaveConflict(String(options.localProject?.rootPath || projectState?.rootPath || ""), error);
      setCloudSyncState(false, "");
      renderProjectTree(true);
      return { ok: false, conflict: true };
    }
    if (isCloudDuplicateNameError(error)) {
      postMarsMessage("[warn] The cloud already holds a different project named '{name}'.", {
        name: String(projectState?.rootPath || "")
      });
      setCloudSyncState(false, "");
      return { ok: false, conflict: true };
    }
    const message = describeCloudError(error, "Cloud save failed.");
    setCloudSyncState(false, message);
    postMarsMessage("[error] Cloud save failed: {message}", { message });
    return { ok: false, message };
  }
}

async function syncSelectedProjectWithCloud(rootPath, direction = "sync") {
  const normalizedRoot = String(rootPath || "").trim();
  let mode = ["sync", "push", "pull"].includes(direction) ? direction : "sync";
  if (!normalizedRoot) return { ok: false, cancelled: true };
  if (!await ensureCloudAuthenticated(mode === "pull" ? "getting the project from the cloud" : mode === "push" ? "sending the project to the cloud" : "synchronizing the project")) {
    return { ok: false, cancelled: true };
  }

  setCloudSyncState(true, "");
  try {
    if (projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", normalizedRoot)) {
      syncOpenProjectBeforeCloudAction();
    }
    const localProject = normalizeProjectData(findProjectInLibrary(normalizedRoot));
    if (!localProject) throw new Error(translateText("The local project could not be found."));

    const remoteProjects = await listCloudProjects({ includeDocuments: true });
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    const remoteMeta = remoteByName.get(normalizeProjectRootKey(normalizedRoot));

    if (mode === "push") {
      const result = await saveProjectToCloud(localProject, remoteByName);
      postMarsMessage("Project sent to the cloud: {name}.", { name: normalizedRoot });
      setCloudSyncState(false, "", { updateTimestamp: true });
      renderProjectTree(true);
      return { ok: true, direction: "push", created: result.created === true };
    }

    if (!remoteMeta) {
      if (mode === "pull") {
        postMarsMessage("[info] No cloud project was found with the name '{name}'.", { name: normalizedRoot });
        return { ok: false, missing: true };
      }
      const result = await saveProjectToCloud(localProject, remoteByName);
      postMarsMessage("Project sent to the cloud: {name}.", { name: normalizedRoot });
      return { ok: true, direction: "push", created: result.created === true };
    }

    const projectRecord = remoteMeta.project ? remoteMeta : await loadCloudProject(remoteMeta.id);
    const remoteProject = deserializeProjectFromCloudDocument(projectRecord?.project, normalizedRoot);
    if (!remoteProject) throw new Error(translateText("The cloud project is invalid."));

    if (mode === "sync") {
      const result = await saveProjectToCloud(localProject, remoteByName);
      return { ok: true, direction: result.direction || "sync", created: result.created === true };
    }

    if (mode === "pull") {
      const summary = buildProjectCloudSyncSummary(localProject, remoteProject);
      const changed = summary.projectTone !== "green";
      if (changed) {
        const accepted = await runDialogConfirm({
          title: translateText("Get project from cloud"),
          message: translateText("Replace the local project '{name}' with the cloud version?", { name: normalizedRoot }),
          confirmLabel: translateText("Replace local copy"),
          cancelLabel: translateText("Cancel")
        }, { windowIdPrefix: "window-cloud-pull-project" });
        if (!accepted) return { ok: false, cancelled: true };
      }
      const imported = importCloudProjectRecord(projectRecord, {
        open: projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", normalizedRoot)
      });
      if (!imported) throw new Error(translateText("The cloud project could not be saved locally."));
      setCloudProjectSyncDocument(normalizedRoot, imported, projectRecord?.etag);
      postMarsMessage("Project received from the cloud: {name}.", { name: normalizedRoot });
      return { ok: true, direction: "pull" };
    }

    const result = await saveProjectToCloud(localProject, remoteByName);
    postMarsMessage("Project synchronized with the cloud: {name}.", { name: normalizedRoot });
    return { ok: true, direction: "push", created: result.created === true };
  } catch (error) {
    if (isCloudStaleVersionError(error)) reportCloudSaveConflict(normalizedRoot, error);
    else postMarsMessage("[error] Project synchronization failed: {message}", { message: describeCloudError(error, "Cloud synchronization failed.") });
    return { ok: false, message: String(error?.message || error) };
  } finally {
    setCloudSyncState(false, "", { updateTimestamp: true });
    renderProjectTree(true);
  }
}

async function openProjectFromCloud() {
  if (!await ensureCloudAuthenticated("opening a cloud project")) return { ok: false, cancelled: true };
  try {
    if (runActive) stopRunLoop();
    const projects = await listCloudProjects();
    if (!projects.length) {
      postMarsMessage("[warn] No cloud projects available.");
      return { ok: false, empty: true };
    }
    const selectedId = await chooseCloudProjectId(projects);
    if (selectedId == null) return { ok: false, cancelled: true };
    syncOpenProjectBeforeCloudAction();
    const projectRecord = await loadCloudProject(selectedId);
    const imported = importCloudProjectRecord(projectRecord, { open: true });
    if (!imported) throw new Error("Cloud project payload is invalid.");
    setCloudProjectSyncDocument(imported.rootPath, imported, projectRecord?.etag);
    setCloudSyncState(false, "", { updateTimestamp: true });
    renderProjectTree(true);
    window.WebMarsUsage?.track("feature_use", "cloud_load");
    postMarsMessage("Cloud project opened: {name}.", { name: imported.rootPath });
    return { ok: true, name: imported.rootPath };
  } catch (error) {
    const message = describeCloudError(error, "Cloud project open failed.");
    setCloudSyncState(false, message);
    postMarsMessage("[error] Cloud project open failed: {message}", { message });
    return { ok: false, message };
  }
}

async function syncAllProjectsWithCloud() {
  if (!await ensureCloudAuthenticated("syncing all projects")) return { ok: false, cancelled: true };

  setCloudSyncState(true, "");
  try {
    if (runActive) stopRunLoop();
    syncOpenProjectBeforeCloudAction();
    const localProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
    const remoteProjects = await listCloudProjects();
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    let uploaded = 0;
    let downloaded = 0;
    let skipped = 0;
    let conflicted = 0;

    for (let index = 0; index < localProjects.length; index += 1) {
      const localProject = normalizeProjectData(localProjects[index]);
      if (!localProject) {
        skipped += 1;
        continue;
      }

      const remoteKey = normalizeProjectRootKey(localProject.rootPath);
      const remoteMeta = remoteByName.get(remoteKey);
      if (!remoteMeta) {
        await saveProjectToCloud(localProject);
        uploaded += 1;
        continue;
      }

      try {
        const result = await saveProjectToCloud(localProject, remoteByName);
        if (result.unchanged) skipped += 1;
        else if (result.direction === "pull") downloaded += 1;
        else uploaded += 1;
      } catch (error) {
        if (!isCloudStaleVersionError(error) && !isCloudDuplicateNameError(error)) throw error;
        reportCloudSaveConflict(localProject.rootPath, error);
        conflicted += 1;
      }
      remoteByName.delete(remoteKey);
    }

    for (const remoteMeta of remoteByName.values()) {
      // A local deletion is not a remote deletion, nor permission to recreate
      // the removed local copy automatically during a bulk synchronization.
      let locallyDeleted = false;
      try {
        const trash = JSON.parse(window.localStorage.getItem("webmars-project-trash-v1") || "[]");
        locallyDeleted = Array.isArray(trash) && trash.some((entry) => normalizeProjectRootKey(entry.rootPath) === normalizeProjectRootKey(remoteMeta.name));
      } catch { /* no readable tombstone */ }
      if (locallyDeleted) { skipped += 1; continue; }
      const projectRecord = remoteMeta.project
        ? remoteMeta
        : await loadCloudProject(remoteMeta.id);
      const imported = importCloudProjectRecord(projectRecord, { open: false });
      if (imported) downloaded += 1;
      else skipped += 1;
    }

    await refreshCloudProjectSyncDocuments({ render: true });
    setCloudSyncState(false, "", { updateTimestamp: true });
    postMarsMessage("Cloud sync complete: {uploaded} uploaded, {downloaded} downloaded, {skipped} skipped, {conflicted} in conflict.", {
      uploaded,
      downloaded,
      skipped,
      conflicted
    });
    return { ok: true, uploaded, downloaded, skipped, conflicted };
  } catch (error) {
    const message = describeCloudError(error, "Cloud sync failed.");
    setCloudSyncState(false, message);
    postMarsMessage("[error] Cloud sync failed: {message}", { message });
    return { ok: false, message };
  }
}

function collectProjectFilesFromEditor() {
  const previousFiles = normalizeProjectFiles(projectState?.files);
  const previousById = new Map(previousFiles.map((entry) => [String(entry.id), entry]));
  const previousByPath = new Map(previousFiles.map((entry) => [String(entry.path), entry]));
  const now = Date.now();
  return normalizeProjectFiles(
    editor.getFiles()
      .filter((file) => file?.projectOwned !== false)
      .map((file) => {
      const normalizedPath = normalizeProjectPath(file.name, "untitled.s");
      const previous = previousById.get(String(file.id)) || previousByPath.get(normalizedPath);
      const source = String(file.source ?? "");
      const savedSource = String(file.savedSource ?? source);
      const changed = !previous
        || String(previous.source ?? "") !== source
        || String(previous.savedSource ?? source) !== savedSource;
      return {
        id: file.id,
        path: normalizedPath,
        source,
        savedSource,
        updatedAt: changed ? now : Number(previous?.updatedAt || now)
      };
      })
  );
}

function resolveProjectOwnedEditorActiveFile(projectFiles, activeEditorFile) {
  const normalizedFiles = Array.isArray(projectFiles) ? projectFiles : [];
  const activeId = String(activeEditorFile?.id || "");
  if (activeId) {
    const byId = normalizedFiles.find((file) => String(file.id || "") === activeId);
    if (byId) return byId;
  }
  const activeName = String(activeEditorFile?.sourceProjectPath || activeEditorFile?.name || "");
  if (activeName) {
    const normalizedName = normalizeProjectPath(activeName, "untitled.s");
    const byPath = normalizedFiles.find((file) => normalizeProjectPath(file.path, "untitled.s") === normalizedName);
    if (byPath) return byPath;
  }
  const currentActiveId = String(projectState?.activeFileId || "");
  if (currentActiveId) {
    const byCurrent = normalizedFiles.find((file) => String(file.id || "") === currentActiveId);
    if (byCurrent) return byCurrent;
  }
  return normalizedFiles[0] || null;
}

function getProjectTreePathSignature(files) {
  return (Array.isArray(files) ? files : [])
    .map((entry) => `${String(entry?.path || "")}|${Number(entry?.updatedAt || 0)}`)
    .join("\u0001");
}

function getProjectLibrarySignature(library) {
  const projects = Array.isArray(library?.projects) ? library.projects : [];
  return projects.map((project) => {
    const rootPath = String(project?.rootPath || "");
    const updatedAt = Number(project?.updatedAt || 0);
    const fileSignature = getProjectTreePathSignature(project?.files);
    const folderSignature = (Array.isArray(project?.folderPaths) ? project.folderPaths : [])
      .map((entry) => normalizeProjectFolderPath(entry, "folder"))
      .join("\u0001");
    return `${rootPath}|${updatedAt}|${folderSignature}|${fileSignature}`;
  }).join("\u0002");
}

function formatProjectTimestamp(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  try {
    return new Date(timestamp).toLocaleString();
  } catch {
    return "";
  }
}

function countSourceLines(sourceText) {
  const text = String(sourceText ?? "");
  return text.length === 0 ? 1 : text.split("\n").length;
}

function measureProjectSourceBytes(sourceText) {
  return measureStoredSourceBytes(String(sourceText ?? ""));
}

function computeProjectFileListUsageBytes(files = []) {
  return normalizeProjectFiles(files).reduce((total, file) => (
    total + measureProjectSourceBytes(String(file?.source ?? ""))
  ), 0);
}

function computeProjectUsageBytes(project) {
  return computeProjectFileListUsageBytes(project?.files);
}

function computeProjectLibraryUsageBytes(library = projectLibraryState) {
  const projects = Array.isArray(library?.projects) ? library.projects : [];
  return projects.reduce((total, project) => total + computeProjectUsageBytes(project), 0);
}

function buildProjectLibraryCandidate(project, options = {}) {
  const normalizedProject = normalizeProjectData(project);
  if (!normalizedProject) return null;
  const makeActive = options.makeActive !== false;
  const nextProjects = Array.isArray(projectLibraryState?.projects)
    ? projectLibraryState.projects.slice()
    : [];
  const rootKey = normalizeProjectRootKey(normalizedProject.rootPath);
  const existingIndex = nextProjects.findIndex((entry) => normalizeProjectRootKey(entry?.rootPath) === rootKey);
  if (existingIndex >= 0) nextProjects[existingIndex] = normalizedProject;
  else nextProjects.push(normalizedProject);
  return normalizeProjectLibraryData({
    version: projectLibraryState?.version || PROJECT_LIBRARY_SCHEMA_VERSION,
    activeRootPath: makeActive
      ? normalizedProject.rootPath
      : (projectLibraryState?.activeRootPath || normalizedProject.rootPath),
    projects: nextProjects
  });
}

function postProjectQuotaExceededMessage(usedBytes) {
  postMarsMessage("[warn] Browser storage limit exceeded: {used}/{limit}.", {
    used: formatStoredSourceUsage(usedBytes),
    limit: formatStoredSourceUsage(ONLINE_SOURCE_MAX_BYTES)
  });
}

function ensureProjectLibraryQuota(candidateLibrary, options = {}) {
  const usageBytes = computeProjectLibraryUsageBytes(candidateLibrary);
  const ok = usageBytes <= ONLINE_SOURCE_MAX_BYTES;
  if (!ok && options.silent !== true) {
    postProjectQuotaExceededMessage(usageBytes);
  }
  return {
    ok,
    usageBytes,
    maxBytes: ONLINE_SOURCE_MAX_BYTES
  };
}

function computeEditorProjectOwnedUsageBytes(files = []) {
  return (Array.isArray(files) ? files : [])
    .filter((file) => file && typeof file === "object" && file.projectOwned !== false)
    .reduce((total, file) => total + measureProjectSourceBytes(String(file?.source ?? "")), 0);
}

function clearCloudProjectSyncDocuments() {
  cloudProjectSyncDocuments.clear();
  cloudProjectVersionTokens.clear();
}

function setCloudProjectSyncDocument(rootPath, projectDocument = null, versionToken = "") {
  const rootKey = normalizeProjectRootKey(rootPath);
  if (!rootKey) return;
  if (!projectDocument) {
    cloudProjectSyncDocuments.delete(rootKey);
    cloudProjectVersionTokens.delete(rootKey);
    return;
  }
  const normalized = normalizeProjectData(projectDocument);
  if (!normalized) {
    cloudProjectSyncDocuments.delete(rootKey);
    cloudProjectVersionTokens.delete(rootKey);
    return;
  }
  cloudProjectSyncDocuments.set(rootKey, normalized);
  const token = String(versionToken || "").trim();
  if (token) cloudProjectVersionTokens.set(rootKey, token);
  else cloudProjectVersionTokens.delete(rootKey);
}

function getCloudProjectVersionToken(rootPath) {
  const rootKey = normalizeProjectRootKey(rootPath);
  if (!rootKey) return "";
  return cloudProjectVersionTokens.get(rootKey) || "";
}

function getCloudProjectSyncDocument(rootPath) {
  const rootKey = normalizeProjectRootKey(rootPath);
  if (!rootKey) return null;
  return cloudProjectSyncDocuments.get(rootKey) || null;
}

function classifyCloudSyncTone(syncedCount, totalCount, hasRemoteOnly = false) {
  if (totalCount <= 0) return hasRemoteOnly ? "red" : "green";
  if (syncedCount <= 0) return "red";
  if (syncedCount >= totalCount && !hasRemoteOnly) return "green";
  return "orange";
}

function buildProjectCloudSyncSummary(localProject, remoteProject) {
  const localFiles = normalizeProjectFiles(localProject?.files);
  const remoteFiles = normalizeProjectFiles(remoteProject?.files);
  const localFolders = normalizeProjectFolderPaths(localProject?.folderPaths, localFiles);
  const remoteFolders = new Set(normalizeProjectFolderPaths(remoteProject?.folderPaths, remoteFiles));
  const localPaths = new Set(localFiles.map((file) => normalizeProjectPath(file.path, "untitled.s")));
  const remoteByPath = new Map(remoteFiles.map((file) => [
    normalizeProjectPath(file.path, "untitled.s"),
    String(file.source ?? "")
  ]));
  const remoteOnlyPaths = remoteFiles
    .map((file) => normalizeProjectPath(file.path, "untitled.s"))
    .filter((path) => !localPaths.has(path));
  const fileTones = new Map();
  let syncedFiles = 0;

  localFiles.forEach((file) => {
    const path = normalizeProjectPath(file.path, "untitled.s");
    const remoteSource = remoteByPath.get(path);
    const synced = typeof remoteSource === "string" && remoteSource === String(file.source ?? "");
    if (synced) syncedFiles += 1;
    fileTones.set(path, synced ? "green" : "red");
  });

  const folderTones = new Map();
  localFolders.forEach((folderPath) => {
    const localDescendants = localFiles.filter((file) => isPathInsideFolder(file.path, folderPath));
    const syncedDescendants = localDescendants.filter((file) => fileTones.get(normalizeProjectPath(file.path, "untitled.s")) === "green").length;
    const hasRemoteOnly = remoteOnlyPaths.some((path) => isPathInsideFolder(path, folderPath));
    if (!localDescendants.length) {
      folderTones.set(folderPath, remoteFolders.has(folderPath) && !hasRemoteOnly ? "green" : "red");
      return;
    }
    folderTones.set(folderPath, classifyCloudSyncTone(syncedDescendants, localDescendants.length, hasRemoteOnly));
  });

  const remoteOnlyFolders = Array.from(remoteFolders).filter((folderPath) => !localFolders.includes(folderPath));
  const localOnlyFolders = localFolders.filter((folderPath) => !remoteFolders.has(folderPath));
  return {
    projectTone: remoteProject
      ? classifyCloudSyncTone(syncedFiles, localFiles.length, remoteOnlyPaths.length > 0 || remoteOnlyFolders.length > 0 || localOnlyFolders.length > 0)
      : "red",
    fileTones,
    folderTones
  };
}

function getProjectTreeCloudSyncSummary(rootPath = "") {
  const project = findProjectInLibrary(rootPath);
  if (!project) return {
    projectTone: "red",
    fileTones: new Map(),
    folderTones: new Map()
  };
  return buildProjectCloudSyncSummary(project, getCloudProjectSyncDocument(rootPath));
}

function summarizeFileMetrics(files = []) {
  const summary = {
    fileCount: 0,
    totalBytes: 0,
    totalLines: 0,
    latestUpdatedAt: 0
  };
  (Array.isArray(files) ? files : []).forEach((file) => {
    if (!file || typeof file !== "object") return;
    summary.fileCount += 1;
    summary.totalBytes += Number(file.bytes) || 0;
    summary.totalLines += Number(file.lineCount) || 0;
    const updatedAt = Number(file.updatedAt) || 0;
    if (updatedAt > summary.latestUpdatedAt) summary.latestUpdatedAt = updatedAt;
  });
  return summary;
}

function summarizeProjectTreeBranch(node) {
  const summary = {
    fileCount: 0,
    totalBytes: 0,
    totalLines: 0,
    latestUpdatedAt: 0
  };
  if (!node || typeof node !== "object") return summary;

  const filesSummary = summarizeFileMetrics(node.files);
  summary.fileCount += filesSummary.fileCount;
  summary.totalBytes += filesSummary.totalBytes;
  summary.totalLines += filesSummary.totalLines;
  summary.latestUpdatedAt = Math.max(summary.latestUpdatedAt, filesSummary.latestUpdatedAt);

  [...node.folders.values()].forEach((childNode) => {
    const childSummary = summarizeProjectTreeBranch(childNode);
    childNode.summary = childSummary;
    summary.fileCount += childSummary.fileCount;
    summary.totalBytes += childSummary.totalBytes;
    summary.totalLines += childSummary.totalLines;
    summary.latestUpdatedAt = Math.max(summary.latestUpdatedAt, childSummary.latestUpdatedAt);
  });

  node.summary = summary;
  return summary;
}

function buildProjectTreeSelectionSummaryLabel(fileCount = 0) {
  return translateText("files: {count}", { count: Math.max(0, Number(fileCount) || 0) });
}

function findProjectInLibrary(rootPath) {
  const rootKey = normalizeProjectRootKey(rootPath);
  if (!rootKey) return null;
  const projects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  return projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === rootKey) || null;
}

function upsertProjectInLibrary(project, options = {}) {
  const normalizedProject = normalizeProjectData(project);
  if (!normalizedProject) return null;
  const candidateLibrary = buildProjectLibraryCandidate(normalizedProject, options);
  if (!candidateLibrary) return null;
  if (!ensureProjectLibraryQuota(candidateLibrary, { silent: options.silentQuota === true }).ok) return null;
  if (!saveProjectLibraryData(candidateLibrary)) return null;
  projectLibraryState = candidateLibrary;
  return normalizedProject;
}

function replaceProjectInLibrary(previousRootPath, nextProject, options = {}) {
  const normalizedProject = normalizeProjectData(nextProject);
  if (!normalizedProject) return null;
  const previousRootKey = normalizeProjectRootKey(previousRootPath);
  const nextRootKey = normalizeProjectRootKey(normalizedProject.rootPath);
  const sourceProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  const projects = sourceProjects.filter((entry) => {
    const rootKey = normalizeProjectRootKey(entry?.rootPath);
    if (!rootKey) return false;
    if (previousRootKey && rootKey === previousRootKey) return false;
    if (nextRootKey && rootKey === nextRootKey) return false;
    return true;
  });
  projects.push(normalizedProject);
  const previousActiveKey = normalizeProjectRootKey(projectLibraryState?.activeRootPath || "");
  const makeActive = options.makeActive === true || (previousRootKey && previousActiveKey === previousRootKey);
  const candidateLibrary = normalizeProjectLibraryData({
    version: projectLibraryState?.version || PROJECT_LIBRARY_SCHEMA_VERSION,
    activeRootPath: makeActive ? normalizedProject.rootPath : (projectLibraryState?.activeRootPath || normalizedProject.rootPath),
    projects
  });
  if (!ensureProjectLibraryQuota(candidateLibrary, { silent: options.silentQuota === true }).ok) return null;
  if (!saveProjectAndLibraryData(normalizedProject, candidateLibrary)) return null;
  projectLibraryState = candidateLibrary;
  return normalizedProject;
}

function removeProjectFromLibrary(rootPath, options = {}) {
  const rootKey = normalizeProjectRootKey(rootPath);
  const projectId = String(options.projectId || "").trim();
  if (!rootKey && !projectId) return false;
  const sourceProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  const removedProject = sourceProjects.find((entry) => projectId
    ? String(entry?.id || "") === projectId
    : normalizeProjectRootKey(entry?.rootPath) === rootKey);
  const removedRootKey = normalizeProjectRootKey(removedProject?.rootPath || rootPath);
  const projects = sourceProjects.filter((entry) => removedProject
    ? String(entry?.id || "") !== String(removedProject.id || "")
    : normalizeProjectRootKey(entry?.rootPath) !== rootKey);
  if (projects.length === sourceProjects.length) return false;
  const activeRootKey = normalizeProjectRootKey(projectLibraryState?.activeRootPath || "");
  const nextActiveRoot = (
    projects.length
      ? (activeRootKey === removedRootKey ? projects[0].rootPath : (projectLibraryState?.activeRootPath || projects[0].rootPath))
      : ""
  );
  const candidateLibrary = normalizeProjectLibraryData({
    version: projectLibraryState?.version || PROJECT_LIBRARY_SCHEMA_VERSION,
    activeRootPath: nextActiveRoot,
    projects
  });
  const candidateProjects = Array.isArray(candidateLibrary.projects) ? candidateLibrary.projects : [];
  const candidateActiveKey = normalizeProjectRootKey(candidateLibrary.activeRootPath || "");
  const candidateActiveProject = candidateProjects.find((entry) => (
    normalizeProjectRootKey(entry?.rootPath) === candidateActiveKey
  )) || candidateProjects[0] || null;
  // Keep the recovery copy before touching the live catalogue. If quota or
  // storage access prevents this write, deletion must fail without data loss.
  const trashKey = "webmars-project-trash-v1";
  let previousTrash;
  try {
    previousTrash = window.localStorage.getItem(trashKey);
    const trash = previousTrash ? JSON.parse(previousTrash) : [];
    if (!Array.isArray(trash)) return false;
    trash.push({ ...removedProject, id: `trash-${Date.now()}-${Math.random().toString(36).slice(2)}`, deletedAt: Date.now(), deletedFrom: "local" });
    window.localStorage.setItem(trashKey, JSON.stringify(trash));
  } catch { return false; }
  if (!saveProjectAndLibraryData(candidateActiveProject, candidateLibrary)) {
    restoreProjectStorageValue(trashKey, previousTrash);
    return false;
  }
  projectLibraryState = candidateLibrary;
  setCloudProjectSyncDocument(removedProject?.rootPath || rootPath, null);
  // This operation is local. Remote deletion requires the Cloud action and
  // its own confirmation; a matching name is never authorization to delete.
  return true;
}

function persistProjectStorageFromLibrary(preferredRootPath = "") {
  const projects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  if (!projects.length) {
    try {
      window.localStorage.removeItem(PROJECT_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }
  const preferredKey = normalizeProjectRootKey(preferredRootPath);
  const activeKey = normalizeProjectRootKey(projectLibraryState?.activeRootPath || "");
  const preferredProject = projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === preferredKey)
    || projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === activeKey)
    || projects[0];
  return saveProjectData(preferredProject);
}

function activateProjectInLibrary(rootPath, options = {}) {
  const rootKey = normalizeProjectRootKey(rootPath);
  const projects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  if (!rootKey || !projects.length) return false;
  const project = projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === rootKey);
  if (!project) return false;
  const candidateLibrary = normalizeProjectLibraryData({
    ...projectLibraryState,
    activeRootPath: project.rootPath,
    projects
  });
  if (!saveProjectLibraryData(candidateLibrary)) return false;
  const projectNodeKey = getProjectTreeNodeKey("project", project.rootPath);
  projectTreeKnownNodes.add(projectNodeKey);
  // Switching to a project programmatically reveals its contents. A click on
  // the project row must not, or the row-click toggle would be undone by the
  // activation it triggers and the project could never be collapsed.
  if (options.revealContents !== false) projectTreeExpandedNodes.add(projectNodeKey);
  projectLibraryState = candidateLibrary;
  return true;
}

function createProjectTreeBranchNode() {
  return { folders: new Map(), files: [] };
}

function ensureProjectTreeBranchFolder(node, folderName) {
  if (!node.folders.has(folderName)) {
    node.folders.set(folderName, createProjectTreeBranchNode());
  }
  return node.folders.get(folderName);
}

function buildProjectTreeModel(project) {
  const root = createProjectTreeBranchNode();
  const files = normalizeProjectFiles(project?.files);
  const folderPaths = normalizeProjectFolderPaths(project?.folderPaths, files);

  folderPaths.forEach((folderPath) => {
    const parts = splitProjectPathSegments(folderPath);
    if (!parts.length) return;
    let node = root;
    parts.forEach((segment) => {
      node = ensureProjectTreeBranchFolder(node, segment);
    });
  });

  files.forEach((entry) => {
    const path = normalizeProjectPath(entry?.path, "untitled.s");
    const parts = splitProjectPathSegments(path);
    if (!parts.length) return;
    const fileUpdatedAt = Number(entry?.updatedAt || 0) || Date.now();
    const sourceText = String(entry?.source ?? "");
    const bytes = measureProjectSourceBytes(sourceText);
    const lineCount = countSourceLines(sourceText);
    let node = root;
    for (let index = 0; index < parts.length; index += 1) {
      const segment = parts[index];
      const isFile = index === parts.length - 1;
      if (isFile) {
        node.files.push({ name: segment, path, updatedAt: fileUpdatedAt, bytes, lineCount });
      } else {
        node = ensureProjectTreeBranchFolder(node, segment);
      }
    }
  });

  return root;
}

function getProjectTreeGlobalLibraryEntries() {
  const entries = Array.isArray(miniCGlobalLibraryEntries) && miniCGlobalLibraryEntries.length
    ? miniCGlobalLibraryEntries
    : MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES;
  const out = [];
  const seen = new Set();
  entries.forEach((entry) => {
    const normalizedPath = normalizeMiniCLibraryIdentifier(entry?.path || "");
    if (!normalizedPath) return;
    if (!MINI_C_LIBRARY_EXTENSION_PATTERN.test(normalizedPath)) return;
    if (seen.has(normalizedPath)) return;
    seen.add(normalizedPath);
    out.push({
      path: normalizedPath,
      name: normalizedPath.split("/").pop() || normalizedPath
    });
  });
  out.sort((a, b) => String(a.path || "").localeCompare(String(b.path || ""), undefined, { sensitivity: "base" }));
  return out;
}

function buildGlobalLibraryTreeModel() {
  const root = createProjectTreeBranchNode();
  getProjectTreeGlobalLibraryEntries().forEach((entry) => {
    const path = normalizeMiniCLibraryIdentifier(entry.path || "");
    const parts = splitProjectPathSegments(path);
    if (!parts.length) return;
    let node = root;
    for (let index = 0; index < parts.length; index += 1) {
      const segment = parts[index];
      const isFile = index === parts.length - 1;
      if (isFile) {
        const sourceText = resolveMiniCGlobalLibrarySource([path]) || "";
        node.files.push({
          name: segment,
          path,
          updatedAt: 0,
          bytes: measureProjectSourceBytes(sourceText),
          lineCount: countSourceLines(sourceText)
        });
      } else {
        node = ensureProjectTreeBranchFolder(node, segment);
      }
    }
  });
  return root;
}

function getProjectTreeGlobalLibrarySignature() {
  return getProjectTreeGlobalLibraryEntries()
    .map((entry) => entry.path)
    .join("\u0001");
}

function getProjectTreeNodeKey(type, projectRootPath = "", nodePath = "") {
  const nodeType = String(type || "").trim().toLowerCase();
  if (nodeType === "root") return "root:/";
  if (nodeType === "libs-root") return "libs-root:libs";
  if (nodeType === "project") {
    return `project:${normalizeProjectRootKey(projectRootPath)}`;
  }
  if (nodeType === "folder") {
    return `folder:${normalizeProjectRootKey(projectRootPath)}:${normalizeProjectFolderPath(nodePath, "folder").toLowerCase()}`;
  }
  if (nodeType === "file") {
    return `file:${normalizeProjectRootKey(projectRootPath)}:${normalizeProjectPath(nodePath, "untitled.s").toLowerCase()}`;
  }
  if (nodeType === "libs-folder") {
    return `libs-folder:${normalizeMiniCLibraryIdentifier(nodePath)}`;
  }
  if (nodeType === "libs-file") {
    return `libs-file:${normalizeMiniCLibraryIdentifier(nodePath)}`;
  }
  return `${nodeType}:${normalizeProjectRootKey(projectRootPath)}:${String(nodePath || "").trim().toLowerCase()}`;
}

function isProjectTreeNodeExpanded(nodeKey, defaultExpanded = true) {
  const key = String(nodeKey || "").trim();
  if (!key) return false;
  if (projectTreeExpandedNodes.has(key)) return true;
  if (!projectTreeKnownNodes.has(key)) {
    projectTreeKnownNodes.add(key);
    if (defaultExpanded) {
      projectTreeExpandedNodes.add(key);
      return true;
    }
  }
  return false;
}

function toggleProjectTreeNodeExpanded(nodeKey) {
  const key = String(nodeKey || "").trim();
  if (!key) return;
  projectTreeKnownNodes.add(key);
  if (projectTreeExpandedNodes.has(key)) projectTreeExpandedNodes.delete(key);
  else projectTreeExpandedNodes.add(key);
}

function setProjectTreeSelection(selection) {
  if (!selection || typeof selection !== "object") {
    projectTreeSelectedNode = null;
  } else {
    const rawType = String(selection.type || "").trim();
    const rootPath = String(selection.rootPath || "").trim();
    const path = String(selection.path || "").trim();
    // Projects restored from an older file-manager layout may expose their
    // top row as `root`. Once it carries a project path it is the project
    // itself, so keep the same actions and selection identity as `project`.
    const type = rawType === "root" && rootPath ? "project" : rawType;
    projectTreeSelectedNode = {
      key: getProjectTreeNodeKey(type, rootPath, path),
      type,
      rootPath,
      path,
      readOnly: selection.readOnly === true
    };
  }
  refreshProjectFileManagerChrome();
}

function getProjectTreeCheckedSelection() {
  return [...projectTreeCheckedNodes.values()];
}

function isProjectTreeNodeChecked(nodeKey) {
  return projectTreeCheckedNodes.has(String(nodeKey || "").trim());
}

function setProjectTreeNodeChecked(selection, checked) {
  if (!selection || typeof selection !== "object") return;
  const type = String(selection.type || "").trim();
  const rootPath = String(selection.rootPath || "").trim();
  const path = String(selection.path || "").trim();
  const readOnly = selection.readOnly === true;
  const key = getProjectTreeNodeKey(type, rootPath, path);
  if (!key) return;
  if (checked) {
    projectTreeCheckedNodes.set(key, {
      key,
      type,
      rootPath,
      path,
      readOnly
    });
  } else {
    projectTreeCheckedNodes.delete(key);
  }
  refreshProjectFileManagerChrome();
}

function clearProjectTreeCheckedSelection() {
  if (!projectTreeCheckedNodes.size) return;
  projectTreeCheckedNodes.clear();
  refreshProjectFileManagerChrome();
}

function getProjectTreeStatusSelection() {
  if (projectTreeCheckedNodes.size) return getProjectTreeCheckedSelection();
  return projectTreeSelectedNode ? [projectTreeSelectedNode] : [];
}

function collectProjectSelectionFiles(selection) {
  if (!selection || typeof selection !== "object") return [];
  const type = String(selection.type || "").trim();
  const rootPath = String(selection.rootPath || "").trim();
  const path = String(selection.path || "").trim();

  if (type === "file") {
    const project = findProjectInLibrary(rootPath);
    const entry = resolveProjectFileEntry(project, path);
    if (!entry || !entry.file) return [];
    const sourceText = String(entry.file.source ?? "");
    return [{
      key: `project-file:${normalizeProjectRootKey(rootPath)}:${normalizeProjectPath(path, "untitled.s")}`,
      bytes: measureProjectSourceBytes(sourceText),
      lineCount: countSourceLines(sourceText),
      updatedAt: Number(entry.file.updatedAt) || 0
    }];
  }

  if (type === "folder") {
    const project = findProjectInLibrary(rootPath);
    const files = normalizeProjectFiles(project?.files);
    const folderPath = normalizeProjectFolderPath(path, "folder");
    return files
      .filter((entry) => isPathInsideFolder(entry.path, folderPath))
      .map((entry) => {
        const sourceText = String(entry.source ?? "");
        return {
          key: `project-file:${normalizeProjectRootKey(rootPath)}:${normalizeProjectPath(entry.path, "untitled.s")}`,
          bytes: measureProjectSourceBytes(sourceText),
          lineCount: countSourceLines(sourceText),
          updatedAt: Number(entry.updatedAt) || 0
        };
      });
  }

  if (type === "project") {
    const project = findProjectInLibrary(rootPath);
    const files = normalizeProjectFiles(project?.files);
    return files.map((entry) => {
      const sourceText = String(entry.source ?? "");
      return {
        key: `project-file:${normalizeProjectRootKey(rootPath)}:${normalizeProjectPath(entry.path, "untitled.s")}`,
        bytes: measureProjectSourceBytes(sourceText),
        lineCount: countSourceLines(sourceText),
        updatedAt: Number(entry.updatedAt) || 0
      };
    });
  }

  if (type === "libs-file") {
    const sourceText = resolveMiniCGlobalLibrarySource([path]) || "";
    return [{
      key: `libs-file:${normalizeMiniCLibraryIdentifier(path)}`,
      bytes: 0,
      lineCount: countSourceLines(sourceText),
      updatedAt: 0
    }];
  }

  if (type === "libs-folder") {
    const folderPath = normalizeMiniCLibraryIdentifier(path);
    return getProjectTreeGlobalLibraryEntries()
      .filter((entry) => normalizeMiniCLibraryIdentifier(entry.path).startsWith(`${folderPath}/`))
      .map((entry) => {
        const sourceText = resolveMiniCGlobalLibrarySource([entry.path]) || "";
        return {
          key: `libs-file:${normalizeMiniCLibraryIdentifier(entry.path)}`,
          bytes: 0,
          lineCount: countSourceLines(sourceText),
          updatedAt: 0
        };
      });
  }

  if (type === "libs-root") {
    return getProjectTreeGlobalLibraryEntries().map((entry) => {
      const sourceText = resolveMiniCGlobalLibrarySource([entry.path]) || "";
      return {
        key: `libs-file:${normalizeMiniCLibraryIdentifier(entry.path)}`,
        bytes: 0,
        lineCount: countSourceLines(sourceText),
        updatedAt: 0
      };
    });
  }

  return [];
}

function buildProjectTreeStatusSummary() {
  const selectedFiles = new Map();
  getProjectTreeStatusSelection().forEach((selection) => {
    collectProjectSelectionFiles(selection).forEach((file) => {
      selectedFiles.set(file.key, file);
    });
  });

  let selectedBytes = 0;
  selectedFiles.forEach((file) => {
    selectedBytes += Number(file.bytes) || 0;
  });

  return {
    fileCount: selectedFiles.size,
    selectedBytes,
    usedBytes: computeProjectLibraryUsageBytes(projectLibraryState),
    limitBytes: ONLINE_SOURCE_MAX_BYTES
  };
}

function shouldSkipProjectTreeActivation(key) {
  const normalizedKey = String(key || "").trim();
  const now = Date.now();
  if (
    normalizedKey
    && normalizedKey === lastProjectTreeActivationInfo.key
    && (now - lastProjectTreeActivationInfo.at) <= 220
  ) {
    return true;
  }
  lastProjectTreeActivationInfo = {
    key: normalizedKey,
    at: now
  };
  return false;
}

function activateProjectTreeNode(info) {
  if (!info || typeof info !== "object") return;
  if (shouldSkipProjectTreeActivation(info.key)) return;
  if (info.type === "file" && info.rootPath && info.path) {
    void openProjectFileFromTree(info.rootPath, info.path);
    return;
  }
  if (info.type === "project" || info.type === "folder" || info.type === "libs-root" || info.type === "libs-folder") {
    toggleProjectTreeNodeExpanded(info.key);
    renderProjectTree(true);
    return;
  }
  if (info.type === "libs-file" && info.path) {
    void openGlobalLibraryFileFromTree(info.path);
  }
}

function getProjectFileManagerViews() {
  return projectFileManagerViews.filter(Boolean);
}

// Only the toolbar and the status bar depend on the selection, so a selection
// change refreshes those instead of rebuilding every row.
function refreshProjectFileManagerChrome() {
  getProjectFileManagerViews().forEach((view) => view.refreshChrome());
}

function describeProjectSyncTone(tone) {
  if (tone === "green") return translateText("Cloud sync: synced");
  if (tone === "orange") return translateText("Cloud sync: partial");
  return translateText("Cloud sync: not synced");
}

// The shared file manager consumes a plain node tree; these builders project
// the library model and the read-only global libraries onto it.
function buildProjectFileManagerBranchNodes(branch, context, parentPath = "") {
  const folderNodes = [...branch.folders.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([folderName, childBranch]) => {
      const folderPath = parentPath ? `${parentPath}/${folderName}` : folderName;
      const summary = childBranch.summary || summarizeProjectTreeBranch(childBranch);
      const tone = context.syncSummary?.folderTones?.get(folderPath) || "red";
      return {
        key: getProjectTreeNodeKey("folder", context.rootPath, folderPath),
        type: "folder",
        name: folderName,
        path: folderPath,
        rootPath: context.rootPath,
        bytes: summary.totalBytes,
        updatedAt: summary.latestUpdatedAt,
        badge: tone,
        badgeTitle: describeProjectSyncTone(tone),
        title: `${context.rootPath}/${folderPath}`,
        children: buildProjectFileManagerBranchNodes(childBranch, context, folderPath)
      };
    });

  const fileNodes = [...branch.files]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((file) => {
      const tone = context.syncSummary?.fileTones?.get(file.path) || "red";
      return {
        key: getProjectTreeNodeKey("file", context.rootPath, file.path),
        type: "file",
        name: file.name,
        path: file.path,
        rootPath: context.rootPath,
        bytes: file.bytes,
        lineCount: file.lineCount,
        updatedAt: file.updatedAt,
        badge: tone,
        badgeTitle: describeProjectSyncTone(tone),
        draggable: true,
        title: `${context.rootPath}/${file.path}`
      };
    });

  return [...folderNodes, ...fileNodes];
}

function buildGlobalLibraryFileManagerNodes(branch, parentPath = "") {
  const folderNodes = [...branch.folders.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([folderName, childBranch]) => {
      const folderPath = parentPath ? `${parentPath}/${folderName}` : folderName;
      return {
        key: getProjectTreeNodeKey("libs-folder", "", folderPath),
        type: "libs-folder",
        name: folderName,
        path: folderPath,
        readOnly: true,
        checkboxDisabled: true,
        title: `libs/${folderPath}`,
        children: buildGlobalLibraryFileManagerNodes(childBranch, folderPath)
      };
    });

  const fileNodes = [...branch.files]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((file) => ({
      key: getProjectTreeNodeKey("libs-file", "", file.path),
      type: "libs-file",
      name: file.name,
      path: file.path,
      bytes: file.bytes,
      lineCount: file.lineCount,
      readOnly: true,
      checkboxDisabled: true,
      title: `libs/${file.path}`
    }));

  return [...folderNodes, ...fileNodes];
}

function getActiveProjectFileManagerKey() {
  return projectIsOpen()
    ? normalizeProjectRootKey(projectState.rootPath)
    : normalizeProjectRootKey(projectLibraryState?.activeRootPath || "");
}

function isActiveProjectFileManagerNode(node) {
  if (!node) return false;
  if (node.type === "project") {
    return normalizeProjectRootKey(node.rootPath) === getActiveProjectFileManagerKey();
  }
  if (node.type !== "file" || !projectIsOpen()) return false;
  return normalizeProjectRootKey(node.rootPath) === getActiveProjectFileManagerKey()
    && String(editor.getActiveFile()?.name || "") === node.path;
}

function buildProjectFileManagerModel() {
  const projects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  const nodes = projects
    .slice()
    .sort((left, right) => String(left.rootPath || "").localeCompare(
      String(right.rootPath || ""),
      undefined,
      { sensitivity: "base" }
    ))
    .map((project) => {
      const rootPath = String(project.rootPath || "project.p");
      const model = buildProjectTreeModel(project);
      const summary = summarizeProjectTreeBranch(model);
      const syncSummary = getProjectTreeCloudSyncSummary(rootPath);
      return {
        key: getProjectTreeNodeKey("project", rootPath),
        type: "project",
        name: rootPath,
        rootPath,
        bytes: summary.totalBytes,
        updatedAt: Number(project.updatedAt) || summary.latestUpdatedAt,
        badge: syncSummary.projectTone,
        badgeTitle: describeProjectSyncTone(syncSummary.projectTone),
        title: rootPath,
        children: buildProjectFileManagerBranchNodes(model, { rootPath, syncSummary })
      };
    });

  const libraryModel = buildGlobalLibraryTreeModel();
  summarizeProjectTreeBranch(libraryModel);
  nodes.push({
    key: getProjectTreeNodeKey("libs-root", "", "libs"),
    type: "libs-root",
    name: "libs/",
    path: "libs",
    readOnly: true,
    checkboxDisabled: true,
    sortLast: true,
    title: translateText("Global libraries (read-only)"),
    children: buildGlobalLibraryFileManagerNodes(libraryModel)
  });
  return nodes;
}

function getProjectFileManagerStatusCells() {
  const summary = buildProjectTreeStatusSummary();
  return [
    buildProjectTreeSelectionSummaryLabel(summary.fileCount),
    translateText("size: {size}", { size: formatStoredSourceUsage(summary.selectedBytes) }),
    translateText("used: {used} / {limit}", {
      used: formatStoredSourceUsage(summary.usedBytes),
      limit: formatStoredSourceUsage(summary.limitBytes)
    })
  ];
}

const PROJECT_FILE_MANAGER_ACTIONS = Object.freeze([
  { id: "new-file", label: "New File", icon: "newFile" },
  { id: "new-folder", label: "New Folder", icon: "newFolder" },
  { id: "sync", label: "Synchronize with Cloud", icon: "refresh" },
  { id: "rename", label: "Rename", icon: "rename" },
  { id: "delete", label: "Delete", icon: "trash", danger: true }
]);

function isProjectFileManagerActionEnabled(actionId) {
  const action = String(actionId || "");
  const checkedSelection = getProjectTreeCheckedSelection();
  if (checkedSelection.length) {
    // A checkbox selection spans several nodes, so only the bulk-safe action
    // stays live; renaming many files at once has no meaning here.
    if (action !== "delete") return false;
    return checkedSelection.some((selection) => (
      selection
      && selection.readOnly !== true
      && (selection.type === "project" || selection.type === "folder" || selection.type === "file")
    ));
  }

  const selection = projectTreeSelectedNode;
  const selectionType = String(selection?.type || "");
  const isReadOnly = selection?.readOnly === true || selectionType.startsWith("libs-");
  const targetsProjectContent = selectionType === "project"
    || (selectionType === "root" && Boolean(selection?.rootPath))
    || selectionType === "folder"
    || selectionType === "file";

  if (action === "new-file") return projectIsOpen() && (!selectionType || (!isReadOnly && targetsProjectContent));
  if (action === "new-folder") return (!selectionType && projectIsOpen()) || (!isReadOnly && targetsProjectContent);
  if (action === "sync") {
    return !isReadOnly && Boolean(selection?.rootPath)
      && (selectionType === "project" || selectionType === "folder" || selectionType === "file");
  }
  if (action === "rename" || action === "delete") return !isReadOnly && targetsProjectContent;
  return true;
}

function getProjectFileManagerContextItems(node) {
  if (!node) return [];
  const type = String(node.type || "");
  const readOnly = node.readOnly === true || type.startsWith("libs-");
  const items = type === "file" || type === "libs-file"
    ? [{ id: "open", label: "Open", icon: "file" }]
    : [{ id: "toggle", label: "Expand / Collapse", icon: "folder" }];
  if (readOnly) return items;
  return [
    ...items,
    "-",
    { id: "new-file", label: "New File", icon: "newFile", disabled: !projectIsOpen() },
    { id: "new-folder", label: "New Folder", icon: "newFolder" },
    "-",
    { id: "sync", label: "Synchronize with Cloud", icon: "refresh" },
    "-",
    { id: "rename", label: "Rename", icon: "rename" },
    { id: "delete", label: "Delete", icon: "trash", danger: true }
  ];
}

async function handleProjectFileManagerAction(actionId, node) {
  const action = String(actionId || "").trim().toLowerCase();
  // Toolbar actions carry no node and run against the current selection;
  // context-menu actions target the row they were opened on.
  if (node) setProjectTreeSelection(node);

  if (action === "open") {
    activateProjectTreeNode(node);
    return;
  }
  if (action === "toggle") {
    if (!node?.key) return;
    toggleProjectTreeNodeExpanded(node.key);
    renderProjectTree(true);
    return;
  }
  if (action === "new-file") {
    await handleProjectTreeCreateFileAction();
    return;
  }
  if (action === "sync") {
    const rootPath = String(node?.rootPath || projectTreeSelectedNode?.rootPath || "").trim();
    if (rootPath) await window.WebMarsProjectManagerBridge?.sync?.(rootPath, action);
    return;
  }
  await handleProjectTreeAction(action);
}

function handleProjectFileManagerDragStart(node, event) {
  if (!node?.rootPath || !node?.path || !event?.dataTransfer) return;
  event.dataTransfer.effectAllowed = "copyMove";
  event.dataTransfer.setData(
    "text/plain",
    `${node.rootPath}|${normalizeProjectPath(node.path, "untitled.s")}`
  );
}

function resolveProjectFileManagerDropEffect(targetNode, sourceNode) {
  if (!targetNode || !sourceNode) return null;
  if (targetNode.readOnly === true) return null;
  if (targetNode.type !== "project" && targetNode.type !== "folder") return null;
  if (sourceNode.type !== "file") return null;
  return isSameProjectRootPath(targetNode.rootPath, sourceNode.rootPath) ? "move" : "copy";
}

async function handleProjectFileManagerDrop(targetNode, sourceNode) {
  const effect = resolveProjectFileManagerDropEffect(targetNode, sourceNode);
  if (!effect) return;
  const destinationFolder = targetNode.type === "folder"
    ? normalizeProjectFolderPath(targetNode.path, "folder")
    : "";
  const sourcePath = normalizeProjectPath(sourceNode.path, "untitled.s");

  if (effect === "move") {
    const movedPath = moveProjectFileToFolder(sourceNode.rootPath, sourcePath, destinationFolder);
    if (movedPath && movedPath !== sourcePath) {
      postMarsMessage("Moved file to: {path}.", { path: movedPath });
    }
    return;
  }

  const copiedPath = await copyProjectFileToProjectFolder(
    sourceNode.rootPath,
    sourcePath,
    targetNode.rootPath,
    destinationFolder
  );
  if (copiedPath) {
    postMarsMessage("Copied file to: {path}.", { path: copiedPath });
  }
}

function createProjectFileManagerView(host) {
  return createFileManager({
    host,
    label: translateText("Project files"),
    rootLabel: "/",
    features: { checkboxes: true, dragDrop: true },
    actions: PROJECT_FILE_MANAGER_ACTIONS,
    getModel: buildProjectFileManagerModel,
    // Projects open by default only when they are the active one; the global
    // library stays collapsed so it never buries the project it sits beside.
    isExpanded: (node) => isProjectTreeNodeExpanded(
      node.key,
      node.type === "libs-root" ? false : (node.type !== "project" || isActiveProjectFileManagerNode(node))
    ),
    onToggle: (node) => toggleProjectTreeNodeExpanded(node.key),
    isSelected: (node) => projectTreeSelectedNode?.key === node.key || isProjectTreeNodeChecked(node.key),
    isActive: isActiveProjectFileManagerNode,
    isChecked: (node) => isProjectTreeNodeChecked(node.key),
    onSelect: (node) => {
      setProjectTreeSelection(node);
      window.dispatchEvent(new CustomEvent("webmars:project-manager-selection", {
        detail: { rootPath: node.rootPath || "", type: node.type }
      }));
    },
    onActivate: (node) => activateProjectTreeNode(node),
    onCheck: (node, checked) => setProjectTreeNodeChecked(node, checked),
    onAction: (actionId, node) => {
      void handleProjectFileManagerAction(actionId, node);
    },
    isActionEnabled: isProjectFileManagerActionEnabled,
    isActionVisible: (actionId) => isProjectFileManagerActionEnabled(actionId),
    getContextItems: getProjectFileManagerContextItems,
    getStatusCells: getProjectFileManagerStatusCells,
    emptyText: () => translateText("No files in project."),
    onDragStart: handleProjectFileManagerDragStart,
    onDragOver: resolveProjectFileManagerDropEffect,
    onDrop: (targetNode, sourceNode) => {
      void handleProjectFileManagerDrop(targetNode, sourceNode);
    }
  });
}

function renderProjectTree(force = false) {
  const views = getProjectFileManagerViews();
  if (!views.length) return;

  const activeProjectKey = getActiveProjectFileManagerKey();
  const activePath = projectIsOpen() ? String(editor.getActiveFile()?.name || "") : "";
  const librarySignature = getProjectLibrarySignature(projectLibraryState);
  const globalLibrarySignature = getProjectTreeGlobalLibrarySignature();
  if (
    !force
    && librarySignature === lastProjectTreeLibrarySignature
    && globalLibrarySignature === lastProjectTreeGlobalLibrarySignature
    && activePath === lastProjectTreeActivePath
    && activeProjectKey === lastProjectTreePathSignature
  ) {
    return;
  }

  views.forEach((view) => view.render());
  lastProjectTreeGlobalLibrarySignature = globalLibrarySignature;
  lastProjectTreeLibrarySignature = librarySignature;
  lastProjectTreePathSignature = activeProjectKey;
  lastProjectTreeActivePath = activePath;
}

function persistProjectNow(options = {}) {
  if (suppressPersistenceForResetReload) return false;
  const syncFromEditor = options.syncFromEditor !== false;
  if (!projectState || typeof projectState !== "object") return false;
  const wasOpen = projectIsOpen();
  let nextProjectState = normalizeProjectData(projectState) || projectState;

  if (wasOpen && syncFromEditor) {
    const files = collectProjectFilesFromEditor();
    const active = resolveProjectOwnedEditorActiveFile(files, editor.getActiveFile());
    nextProjectState = normalizeProjectData({
      ...nextProjectState,
      files,
      activeFileId: String(active?.id || files[0]?.id || ""),
      settings: {
        ...(store.getState().preferences || preferences)
      }
    }) || nextProjectState;
    if (typeof windowManager.exportSavedLayoutState === "function") {
      const layoutSnapshot = normalizeWindowSessionData(windowManager.exportSavedLayoutState());
      if (layoutSnapshot && String(layoutSnapshot.layoutMode || "").toLowerCase() === "desktop") {
        nextProjectState.layout = layoutSnapshot;
      }
    }
    const candidateLibrary = buildProjectLibraryCandidate(nextProjectState, { makeActive: projectIsOpen() });
    if (candidateLibrary && !ensureProjectLibraryQuota(candidateLibrary).ok) {
      return false;
    }
  }

  const closedProjectExistsInLibrary = Boolean(findProjectInLibrary(nextProjectState.rootPath));
  if (!wasOpen && !closedProjectExistsInLibrary) {
    const projects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
    const activeKey = normalizeProjectRootKey(projectLibraryState?.activeRootPath || "");
    const activeProject = projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === activeKey)
      || projects[0]
      || null;
    if (!saveProjectAndLibraryData(activeProject, projectLibraryState)) return false;
    updateProjectStoreState();
    renderProjectTree();
    return true;
  }

  nextProjectState = normalizeProjectData({
    ...nextProjectState,
    updatedAt: Date.now()
  }) || nextProjectState;
  const candidateLibrary = buildProjectLibraryCandidate(nextProjectState, { makeActive: wasOpen });
  if (!candidateLibrary || !ensureProjectLibraryQuota(candidateLibrary).ok) return false;
  if (!saveProjectAndLibraryData(nextProjectState, candidateLibrary)) return false;

  projectState = nextProjectState;
  projectLibraryState = candidateLibrary;
  if (wasOpen) {
    const projectNodeKey = getProjectTreeNodeKey("project", projectState.rootPath);
    projectTreeKnownNodes.add(projectNodeKey);
    projectTreeExpandedNodes.add(projectNodeKey);
  }
  updateProjectStoreState();
  renderProjectTree();
  return true;
}

function scheduleProjectPersist(options = {}) {
  if (suppressPersistenceForResetReload) return;
  const syncFromEditor = options.syncFromEditor !== false;
  projectPersistWantsEditorSync = projectPersistWantsEditorSync || syncFromEditor;
  if (projectPersistTimer !== null) window.clearTimeout(projectPersistTimer);
  projectPersistTimer = window.setTimeout(() => {
    projectPersistTimer = null;
    const shouldSync = projectPersistWantsEditorSync;
    projectPersistWantsEditorSync = false;
    persistProjectNow({ syncFromEditor: shouldSync });
  }, 240);
}

function syncProjectFromEditor(forceRender = false) {
  if (!projectIsOpen()) {
    renderProjectTree(forceRender);
    return false;
  }
  const files = collectProjectFilesFromEditor();
  const signature = getProjectTreePathSignature(files);
  const previousSignature = getProjectTreePathSignature(projectState?.files);
  const activeEditorFile = editor.getActiveFile();
  const active = resolveProjectOwnedEditorActiveFile(files, activeEditorFile);
  const activePath = String(active?.path || activeEditorFile?.sourceProjectPath || activeEditorFile?.name || "");
  const activeRootKey = normalizeProjectRootKey(projectState?.rootPath || "");
  if (
    !forceRender
    && signature === previousSignature
    && activePath === lastProjectTreeActivePath
    && activeRootKey === lastProjectTreePathSignature
  ) {
    return true;
  }
  const nextProjectState = normalizeProjectData({
    ...projectState,
    files,
    activeFileId: String(active?.id || files[0]?.id || ""),
    updatedAt: Date.now()
  });
  if (!nextProjectState) return false;
  const upserted = upsertProjectInLibrary(nextProjectState, { makeActive: true });
  if (!upserted) return false;
  projectState = nextProjectState;
  renderProjectTree(true);
  return true;
}

function extractVisibleToolIds(windowState) {
  if (!windowState || typeof windowState !== "object") return [];
  const windowsPayload = Array.isArray(windowState.windows) ? windowState.windows : [];
  return Array.from(new Set(
    windowsPayload
      .filter((entry) => entry && typeof entry === "object" && entry.hidden !== true)
      .map((entry) => String(entry.toolId || "").trim())
      .filter(Boolean)
  ));
}

function buildProjectStateSnapshot() {
  const files = collectProjectFilesFromEditor();
  if (!files.length) return null;
  const active = resolveProjectOwnedEditorActiveFile(files, editor.getActiveFile());
  return normalizeProjectStateSnapshot({
    files,
    activeFileId: String(active?.id || files[0].id),
    preferences: {
      ...(store.getState().preferences || preferences)
    },
    windowState: typeof windowManager.exportSessionWindowState === "function"
      ? windowManager.exportSessionWindowState()
      : null,
    layoutState: typeof windowManager.exportSavedLayoutState === "function"
      ? windowManager.exportSavedLayoutState()
      : null,
    mode: modeController.getMode?.() || "editor"
  });
}

function applyProjectStateSnapshot(snapshot) {
  const normalized = normalizeProjectStateSnapshot(snapshot);
  if (!normalized) return false;

  if (normalized.preferences && typeof normalized.preferences === "object") {
    applyPreferences({
      ...(store.getState().preferences || preferences),
      ...normalized.preferences
    });
  }

  const files = mapProjectFilesToEditorFiles(normalized.files);
  if (!files.length) return false;
  const activeFile = editor.setFiles(files, normalized.activeFileId || files[0].id);
  if (normalized.mode) modeController.setMode(normalized.mode);
  else modeController.syncForFileName?.(activeFile?.name || "");

  const stateToolIds = extractVisibleToolIds(normalized.windowState);
  const layoutToolIds = extractVisibleToolIds(normalized.layoutState);
  [...new Set([...stateToolIds, ...layoutToolIds])].forEach((toolId) => toolManager.open(toolId));

  if (normalized.layoutState && typeof windowManager.applySavedLayoutState === "function") {
    windowManager.applySavedLayoutState(normalized.layoutState, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
  }
  if (normalized.windowState && typeof windowManager.applySessionWindowState === "function") {
    windowManager.applySessionWindowState(normalized.windowState, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
  }

  if (projectIsOpen()) {
    projectState.files = normalizeProjectFiles(normalized.files);
    projectState.activeFileId = String(activeFile?.id || normalized.activeFileId || projectState.files[0]?.id || "");
  }

  syncProjectFromEditor(true);
  scheduleWorkspacePersist();
  scheduleProjectPersist({ syncFromEditor: true });
  return true;
}

function ensureProjectOpenForAction(actionLabel = "") {
  if (projectIsOpen()) return true;
  if (actionLabel) {
    postMarsMessage("[warn] No project open. Use New > Project before {action}.", {
      action: translateText(actionLabel)
    });
  } else {
    postMarsMessage("[warn] No project open.");
  }
  return false;
}

function resolveUniqueProjectName(baseName = "project") {
  const seed = normalizeProjectName(baseName || "project");
  const ignoredRootKey = "";
  const existingRoots = new Set(
    (Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [])
      .map((entry) => normalizeProjectRootKey(entry?.rootPath))
      .filter((rootKey) => rootKey && rootKey !== ignoredRootKey)
  );
  let candidate = seed;
  let suffix = 1;
  while (existingRoots.has(normalizeProjectRootKey(normalizeProjectRootPath(candidate, candidate)))) {
    candidate = `${seed}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function resolveUniqueProjectNameExcept(baseName = "project", ignoredRootPath = "") {
  const seed = normalizeProjectName(baseName || "project");
  const ignoredRootKey = normalizeProjectRootKey(ignoredRootPath);
  const existingRoots = new Set(
    (Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [])
      .map((entry) => normalizeProjectRootKey(entry?.rootPath))
      .filter((rootKey) => rootKey && rootKey !== ignoredRootKey)
  );
  let candidate = seed;
  let suffix = 1;
  while (existingRoots.has(normalizeProjectRootKey(normalizeProjectRootPath(candidate, candidate)))) {
    candidate = `${seed}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function createEmptyOpenProject(name = "project") {
  const uniqueName = resolveUniqueProjectName(name);
  const exportedLayout = typeof windowManager.exportSavedLayoutState === "function"
    ? normalizeWindowSessionData(windowManager.exportSavedLayoutState())
    : null;
  const desktopLayout = (
    exportedLayout && String(exportedLayout.layoutMode || "").toLowerCase() === "desktop"
  ) ? exportedLayout : null;
  const next = createDefaultProjectData({
    name: uniqueName,
    files: [],
    activeFileId: "",
    settings: {
      ...(store.getState().preferences || preferences)
    },
    layout: desktopLayout
  });
  next.files = [];
  next.activeFileId = "";
  return normalizeProjectData(next) || next;
}

function ensureProjectForIncomingFiles(nameHint = "project") {
  if (projectIsOpen()) return;
  projectState = createEmptyOpenProject(nameHint);
  projectState.isOpen = true;
  projectState.updatedAt = Date.now();
  upsertProjectInLibrary(projectState, { makeActive: true });
  activateProjectInLibrary(projectState.rootPath);
  updateProjectStoreState();
  modeController.setMode("project");
  windowManager.focus("window-main");
  renderProjectTree(true);
  scheduleProjectPersist({ syncFromEditor: false });
}

function openProjectWorkspace(nextProject, options = {}) {
  const normalized = normalizeProjectData(nextProject);
  if (!normalized) return false;
  normalized.isOpen = true;
  const candidateLibrary = buildProjectLibraryCandidate(normalized, { makeActive: true });
  if (!candidateLibrary || !ensureProjectLibraryQuota(candidateLibrary).ok) return false;
  if (!saveProjectAndLibraryData(normalized, candidateLibrary)) return false;

  projectState = normalized;
  projectLibraryState = candidateLibrary;
  const projectNodeKey = getProjectTreeNodeKey("project", projectState.rootPath);
  projectTreeKnownNodes.add(projectNodeKey);
  projectTreeExpandedNodes.add(projectNodeKey);
  updateProjectStoreState();

  if (options.applySettings === true && projectState.settings && typeof projectState.settings === "object") {
    applyPreferences({
      ...(store.getState().preferences || preferences),
      ...projectState.settings
    });
  }

  const editorFiles = mapProjectFilesToEditorFiles(projectState.files, editor.getFiles());
  const loadedFile = editorFiles.length
    ? editor.setFiles(editorFiles, projectState.activeFileId || editorFiles[0].id)
    : editor.setFiles([{
      id: "project-file-c0",
      name: "src/main.c",
      source: MINI_C_DEFAULT_TEMPLATE,
      savedSource: MINI_C_DEFAULT_TEMPLATE
    }], "project-file-c0");

  modeController.syncForFileName?.(loadedFile?.name || "", { activate: true });

  if (options.applyLayout === true && projectState.layout && typeof windowManager.applySavedLayoutState === "function") {
    const toolIdsToRestore = extractVisibleToolIds(projectState.layout);
    toolIdsToRestore.forEach((toolId) => toolManager.open(toolId));
    windowManager.applySavedLayoutState(projectState.layout, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
  }

  syncProjectFromEditor(true);
  scheduleWorkspacePersist();
  scheduleProjectPersist({ syncFromEditor: true });
  return true;
}

async function closeProjectWorkspace() {
  if (!projectIsOpen()) return false;
  const dirtyFiles = editor.getDirtyFiles();
  const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Close project?"));
  if (!ok) return false;

  const nextProjectState = normalizeProjectData({
    ...projectState,
    isOpen: false,
    settings: {
      ...(store.getState().preferences || preferences)
    },
    updatedAt: Date.now()
  });
  if (!nextProjectState) return false;
  const candidateLibrary = buildProjectLibraryCandidate(nextProjectState, { makeActive: false });
  if (!candidateLibrary || !ensureProjectLibraryQuota(candidateLibrary).ok) return false;
  if (!saveProjectAndLibraryData(nextProjectState, candidateLibrary)) return false;

  projectState = nextProjectState;
  projectLibraryState = candidateLibrary;
  updateProjectStoreState();
  editor.setFiles([{
    id: "project-closed-scratch",
    name: "untitled.s",
    source: "",
    savedSource: ""
  }], "project-closed-scratch");
  modeController.setMode("project");
  renderProjectTree(true);
  scheduleWorkspacePersist();
  scheduleProjectPersist({ syncFromEditor: false });
  return true;
}

function resolveProjectFileEntry(project, filePath) {
  const normalizedPath = normalizeProjectPath(filePath, "untitled.s");
  const files = Array.isArray(project?.files) ? project.files : [];
  for (let index = 0; index < files.length; index += 1) {
    const entry = files[index];
    const entryPath = normalizeProjectPath(entry?.path || entry?.name, `src/file_${index + 1}.s`);
    if (entryPath !== normalizedPath) continue;
    return {
      path: entryPath,
      file: entry
    };
  }
  return null;
}

function classifyProjectFileContent(pathValue, sourceText) {
  const path = normalizeProjectPath(pathValue, "untitled.s");
  if (!isSupportedProjectFilePath(path)) {
    return { ok: false, reason: "unsupported", path };
  }
  const text = String(sourceText ?? "");
  if (text.includes("\u0000")) {
    return { ok: false, reason: "binary", path };
  }
  const replacementMatches = text.match(/\uFFFD/g);
  const replacementCount = replacementMatches ? replacementMatches.length : 0;
  if (replacementCount > 0) {
    const ratio = replacementCount / Math.max(1, text.length);
    if (ratio > 0.005 || replacementCount > 12) {
      return { ok: false, reason: "corrupted", path };
    }
  }
  return { ok: true, reason: "", path };
}

async function showUnsupportedProjectFileDialog(pathValue, reason) {
  const name = String(pathValue || "file");
  let title = "Unsupported file";
  let message = "This file cannot be opened in the editor.";
  if (reason === "binary") {
    title = "Binary file detected";
    message = "The selected file appears to be binary and cannot be opened as text.";
  } else if (reason === "corrupted") {
    title = "Corrupted text detected";
    message = "The selected file appears to be corrupted or encoded in an unsupported format.";
  } else if (reason === "unsupported") {
    title = "Unsupported file type";
    message = `Only ${Array.from(SUPPORTED_PROJECT_FILE_EXTENSIONS).sort().join(", ")} files can be opened.`;
  }
  await runDialogConfirm({
    title: translateText(title),
    message: `${translateText(message)}\n${translateText("File")}: ${name}`,
    confirmLabel: translateText("OK"),
    cancelLabel: translateText("Close")
  }, {
    windowIdPrefix: "window-project-file-open-warning",
    left: "220px",
    top: "140px",
    width: "520px",
    height: "240px"
  });
}

function buildReadOnlyTreeFileName(sourceKind, projectRootPath, filePath) {
  const normalizedPath = normalizeProjectPath(filePath, "untitled.s");
  if (String(sourceKind || "").trim() === "libs") {
    return `libs/${normalizedPath}`;
  }
  const rootPath = normalizeProjectRootPath(projectRootPath || "project.p");
  return `${rootPath} :: ${normalizedPath}`;
}

function buildReadOnlyTreeFileOriginKey(sourceKind, projectRootPath, filePath) {
  const normalizedKind = String(sourceKind || "project").trim().toLowerCase();
  const normalizedPath = normalizeProjectPath(filePath, "untitled.s");
  if (normalizedKind === "libs") {
    return `libs:${normalizeMiniCLibraryIdentifier(normalizedPath)}`;
  }
  return `project:${normalizeProjectRootKey(projectRootPath)}:${normalizedPath.toLowerCase()}`;
}

function findEditorFileByOriginKey(originKey) {
  const normalizedKey = String(originKey || "").trim();
  if (!normalizedKey) return null;
  return editor.getFiles().find((file) => String(file.originKey || "").trim() === normalizedKey) || null;
}

function openReadOnlyTreeFile(options = {}) {
  const sourceKind = String(options.sourceKind || "project").trim().toLowerCase();
  const projectRootPath = String(options.projectRootPath || "").trim();
  const normalizedPath = normalizeProjectPath(options.filePath, "untitled.s");
  const sourceText = String(options.sourceText ?? "");
  const originKey = buildReadOnlyTreeFileOriginKey(sourceKind, projectRootPath, normalizedPath);
  const existing = findEditorFileByOriginKey(originKey);
  if (existing) {
    const activated = editor.activateFile(String(existing.id || ""));
    return activated || existing;
  }
  return editor.openFile(
    buildReadOnlyTreeFileName(sourceKind, projectRootPath, normalizedPath),
    sourceText,
    true,
    {
      readOnly: true,
      projectOwned: false,
      originKey,
      sourceKind,
      sourceProjectRootPath: projectRootPath,
      sourceProjectPath: normalizedPath
    }
  );
}

async function openGlobalLibraryFileFromTree(filePath) {
  const normalizedPath = normalizeProjectPath(filePath, "library.c0");
  const sourceText = resolveMiniCGlobalLibrarySource([normalizedPath]);
  if (sourceText == null) {
    postMarsMessage("[warn] File '{name}' not found in global libraries.", { name: normalizedPath });
    return null;
  }
  const classification = classifyProjectFileContent(normalizedPath, sourceText);
  if (!classification.ok) {
    await showUnsupportedProjectFileDialog(normalizedPath, classification.reason);
    return null;
  }
  const opened = openReadOnlyTreeFile({
    sourceKind: "libs",
    filePath: normalizedPath,
    sourceText
  });
  modeController.syncForFileName?.(opened?.name || normalizedPath, { activate: true });
  modeController.setMode("editor");
  windowManager.focus("window-main");
  editor.focus();
  renderProjectTree(true);
  return opened;
}

async function openProjectFileFromTree(projectRootPath, filePath) {
  const rootPath = normalizeProjectRootPath(projectRootPath || "project.p");
  const normalizedPath = normalizeProjectPath(filePath, "untitled.s");
  const project = findProjectInLibrary(rootPath);
  if (!project) {
    postMarsMessage("[warn] Project '{name}' not found.", { name: rootPath });
    return;
  }
  const entry = resolveProjectFileEntry(project, normalizedPath);
  if (!entry || !entry.file) {
    postMarsMessage("[warn] File '{name}' not found in project.", { name: normalizedPath });
    return;
  }
  const sourceText = String(entry.file.source ?? "");
  const classification = classifyProjectFileContent(normalizedPath, sourceText);
  if (!classification.ok) {
    await showUnsupportedProjectFileDialog(normalizedPath, classification.reason);
    return;
  }

  const editableRootPath = normalizeProjectRootPath(
    projectIsOpen() ? projectState.rootPath : (projectLibraryState?.activeRootPath || project.rootPath),
    projectState?.name || project?.name || "project"
  );
  const editableProject = normalizeProjectRootKey(editableRootPath) === normalizeProjectRootKey(project.rootPath);
  const sameProject = projectIsOpen()
    && normalizeProjectRootKey(projectState.rootPath) === normalizeProjectRootKey(project.rootPath);
  if (!editableProject) {
    const opened = openReadOnlyTreeFile({
      sourceKind: "project",
      projectRootPath: project.rootPath,
      filePath: normalizedPath,
      sourceText
    });
    modeController.syncForFileName?.(opened?.name || normalizedPath, { activate: true });
    modeController.setMode("editor");
    windowManager.focus("window-main");
    editor.focus();
    renderProjectTree(true);
    return;
  }

  if (!sameProject) {
    const opened = openProjectWorkspace(project, {
      applySettings: true,
      applyLayout: true
    });
    if (!opened) {
      postMarsMessage("[error] Failed to open project '{name}'.", { name: project.rootPath });
      return;
    }
    postMarsMessage("Project loaded: {name}.", { name: project.rootPath });
  }

  let activated = editor.activateFileByName?.(normalizedPath);
  if (!activated) {
    activated = editor.openFile(normalizedPath, sourceText, true);
  }
  modeController.syncForFileName?.(activated?.name || normalizedPath, { activate: true });
  modeController.setMode("editor");
  windowManager.focus("window-main");
  editor.focus();
  renderProjectTree(true);
}

function isSameProjectRootPath(a, b) {
  return normalizeProjectRootKey(a) === normalizeProjectRootKey(b);
}

function resolveProjectActionRootPath() {
  const selected = projectTreeSelectedNode;
  if (selected && !selected.readOnly && (selected.type === "project" || selected.type === "folder" || selected.type === "file")) {
    return normalizeProjectRootPath(selected.rootPath || projectState?.rootPath || "project.p");
  }
  if (projectIsOpen()) return normalizeProjectRootPath(projectState.rootPath, projectState.name || "project");
  const activeRoot = String(projectLibraryState?.activeRootPath || "").trim();
  return activeRoot ? normalizeProjectRootPath(activeRoot, "project") : "";
}

function applyProjectMutation(projectRootPath, mutate, options = {}) {
  const rootPath = normalizeProjectRootPath(projectRootPath || "project.p");
  const sourceProject = findProjectInLibrary(rootPath);
  if (!sourceProject) return null;
  const working = normalizeProjectData(sourceProject);
  if (!working) return null;
  const changed = mutate(working);
  if (!changed) return null;
  working.updatedAt = Date.now();
  const normalized = normalizeProjectData(working);
  if (!normalized) return null;

  const isOpenProject = projectIsOpen() && isSameProjectRootPath(projectState.rootPath, rootPath);
  if (isOpenProject) {
    const previousProjectState = projectState;
    const editorFiles = mapProjectFilesToEditorFiles(normalized.files, editor.getFiles());
    const preferredActivePath = String(options.preferredActivePath || editor.getActiveFile()?.name || "");
    const preferredByPath = editorFiles.find((file) => file.name === preferredActivePath);
    const preferredById = editorFiles.find((file) => String(file.id) === String(normalized.activeFileId || ""));
    const nextActiveId = String(preferredByPath?.id || preferredById?.id || editorFiles[0]?.id || "");
    normalized.activeFileId = nextActiveId;
    projectState = normalized;
    if (!persistProjectNow({ syncFromEditor: false })) {
      projectState = previousProjectState;
      return null;
    }
    const active = editor.setFiles(editorFiles, nextActiveId);
    projectState.activeFileId = String(active?.id || editorFiles[0]?.id || "");
    modeController.syncForFileName?.(active?.name || "", { activate: false });
    return projectState;
  }

  const makeActive = isSameProjectRootPath(projectLibraryState?.activeRootPath || "", rootPath);
  const candidateLibrary = buildProjectLibraryCandidate(normalized, { makeActive });
  if (!candidateLibrary || !ensureProjectLibraryQuota(candidateLibrary).ok) return null;
  const persisted = makeActive
    ? saveProjectAndLibraryData(normalized, candidateLibrary)
    : saveProjectLibraryData(candidateLibrary);
  if (!persisted) return null;
  projectLibraryState = candidateLibrary;
  if (!projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", rootPath)) {
    projectState = normalized;
    updateProjectStoreState();
  }
  renderProjectTree(true);
  return normalized;
}

function isPathInsideFolder(pathValue, folderPath) {
  const normalizedPath = normalizeProjectPath(pathValue, "untitled.s");
  const normalizedFolder = normalizeProjectFolderPath(folderPath, "folder");
  return normalizedPath.startsWith(`${normalizedFolder}/`);
}

function resolveUniqueProjectFilePath(project, desiredPath, ignorePath = "") {
  const normalizedDesired = normalizeProjectPath(desiredPath, "untitled.s");
  const normalizedIgnore = ignorePath ? normalizeProjectPath(ignorePath, "untitled.s") : "";
  const existing = new Set(
    normalizeProjectFiles(project?.files)
      .map((entry) => normalizeProjectPath(entry.path, "untitled.s"))
      .filter((entry) => entry && entry !== normalizedIgnore)
  );
  if (!existing.has(normalizedDesired)) return normalizedDesired;

  const dot = normalizedDesired.lastIndexOf(".");
  const stem = dot > 0 ? normalizedDesired.slice(0, dot) : normalizedDesired;
  const ext = dot > 0 ? normalizedDesired.slice(dot) : "";
  let suffix = 1;
  let candidate = normalizedDesired;
  while (existing.has(candidate)) {
    candidate = `${stem}_${suffix}${ext}`;
    suffix += 1;
  }
  return candidate;
}

function normalizeProjectFileBasename(nameValue, fallbackFilePath = "untitled.s") {
  const raw = String(nameValue || "").trim().replace(/\\/g, "/");
  const rawBase = raw.split("/").filter(Boolean).pop() || "";
  const fallbackPath = normalizeProjectPath(fallbackFilePath, "untitled.s");
  const fallbackBase = projectPathBasename(fallbackPath) || "untitled.s";
  const fallbackExt = getPathExtension(fallbackBase);
  let candidate = rawBase || fallbackBase;
  if (!getPathExtension(candidate) && fallbackExt) {
    candidate = `${candidate}${fallbackExt}`;
  }
  return projectPathBasename(normalizeProjectPath(candidate, fallbackBase));
}

function buildProjectFileCopyId(existingFiles = []) {
  const existingIds = new Set(
    (Array.isArray(existingFiles) ? existingFiles : [])
      .map((entry) => String(entry?.id || "").trim())
      .filter(Boolean)
  );
  let id = "";
  do {
    id = `project-file-copy-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
  } while (existingIds.has(id));
  return id;
}

async function resolveCopyTargetPathWithPrompt(destinationProject, destinationFolderPath, sourceFilePath) {
  const destinationFolder = String(destinationFolderPath || "").trim()
    ? normalizeProjectFolderPath(destinationFolderPath, "folder")
    : "";
  const sourceBase = projectPathBasename(normalizeProjectPath(sourceFilePath, "untitled.s"));
  const existing = new Set(
    normalizeProjectFiles(destinationProject?.files)
      .map((entry) => normalizeProjectPath(entry.path, "untitled.s"))
  );
  const makeTargetPath = (baseName) => (
    destinationFolder
      ? normalizeProjectPath(`${destinationFolder}/${baseName}`, sourceBase)
      : normalizeProjectPath(baseName, sourceBase)
  );

  let targetPath = makeTargetPath(sourceBase);
  if (!existing.has(targetPath)) return targetPath;

  const dot = sourceBase.lastIndexOf(".");
  const stem = dot > 0 ? sourceBase.slice(0, dot) : sourceBase;
  const ext = dot > 0 ? sourceBase.slice(dot) : "";
  let suggestedBase = `${stem}_copy${ext}`;

  while (existing.has(targetPath)) {
    const candidate = await requestTextDialog(
      "Copy File",
      translateText("A file with this name already exists in destination folder. New file name"),
      suggestedBase,
      {
        confirmLabel: "Copy",
        cancelLabel: "Cancel"
      }
    );
    if (candidate == null) return null;
    const nextBase = normalizeProjectFileBasename(candidate, sourceBase);
    targetPath = makeTargetPath(nextBase);
    suggestedBase = nextBase;
    if (existing.has(targetPath)) {
      postMarsMessage("[warn] A file with that name already exists in destination folder.");
    }
  }

  return targetPath;
}

function moveProjectFileToFolder(projectRootPath, filePath, destinationFolderPath = "") {
  const rootPath = normalizeProjectRootPath(projectRootPath || "project.p");
  const normalizedFilePath = normalizeProjectPath(filePath, "untitled.s");
  const destinationFolder = String(destinationFolderPath || "").trim()
    ? normalizeProjectFolderPath(destinationFolderPath, "folder")
    : "";
  const basename = projectPathBasename(normalizedFilePath);
  const targetPathRaw = destinationFolder ? `${destinationFolder}/${basename}` : basename;

  let resolvedTargetPath = "";
  const updated = applyProjectMutation(rootPath, (project) => {
    const files = normalizeProjectFiles(project.files);
    const index = files.findIndex((entry) => normalizeProjectPath(entry.path, "untitled.s") === normalizedFilePath);
    if (index < 0) return false;
    const uniqueTarget = resolveUniqueProjectFilePath(project, targetPathRaw, normalizedFilePath);
    if (uniqueTarget === normalizedFilePath) return false;
    files[index] = {
      ...files[index],
      path: uniqueTarget,
      updatedAt: Date.now()
    };
    project.files = files;
    resolvedTargetPath = uniqueTarget;
    return true;
  }, {
    preferredActivePath: normalizedFilePath
  });

  if (!updated || !resolvedTargetPath) return null;
  setProjectTreeSelection({
    type: "file",
    rootPath,
    path: resolvedTargetPath,
    readOnly: false
  });
  renderProjectTree(true);
  return resolvedTargetPath;
}

async function copyProjectFileToProjectFolder(sourceProjectRootPath, sourceFilePath, destinationProjectRootPath, destinationFolderPath = "") {
  const sourceRootPath = normalizeProjectRootPath(sourceProjectRootPath || "project.p");
  const destinationRootPath = normalizeProjectRootPath(destinationProjectRootPath || "project.p");
  const normalizedSourcePath = normalizeProjectPath(sourceFilePath, "untitled.s");

  const sourceProject = findProjectInLibrary(sourceRootPath);
  if (!sourceProject) {
    postMarsMessage("[warn] Source project '{name}' not found.", { name: sourceRootPath });
    return null;
  }
  const sourceEntry = resolveProjectFileEntry(sourceProject, normalizedSourcePath);
  if (!sourceEntry || !sourceEntry.file) {
    postMarsMessage("[warn] File '{name}' not found in source project.", { name: normalizedSourcePath });
    return null;
  }

  const destinationProject = findProjectInLibrary(destinationRootPath);
  if (!destinationProject) {
    postMarsMessage("[warn] Destination project '{name}' not found.", { name: destinationRootPath });
    return null;
  }

  const targetPath = await resolveCopyTargetPathWithPrompt(
    destinationProject,
    destinationFolderPath,
    sourceEntry.path
  );
  if (!targetPath) return null;

  const copiedSource = String(sourceEntry.file.source ?? "");
  const copiedSavedSource = typeof sourceEntry.file.savedSource === "string"
    ? String(sourceEntry.file.savedSource)
    : copiedSource;
  const updated = applyProjectMutation(destinationRootPath, (project) => {
    const files = normalizeProjectFiles(project.files);
    if (files.some((entry) => normalizeProjectPath(entry.path, "untitled.s") === targetPath)) {
      return false;
    }
    const id = buildProjectFileCopyId(files);
    files.push({
      id,
      path: targetPath,
      source: copiedSource,
      savedSource: copiedSavedSource,
      updatedAt: Date.now()
    });
    project.files = files;
    return true;
  });

  if (!updated) {
    postMarsMessage("[warn] Failed to copy file to destination project.");
    return null;
  }

  setProjectTreeSelection({
    type: "file",
    rootPath: destinationRootPath,
    path: targetPath,
    readOnly: false
  });
  renderProjectTree(true);
  return targetPath;
}

// The folder a new node lands in: the selected folder, the folder holding the
// selected file, or the project root when nothing useful is selected.
function resolveProjectTreeTargetFolder() {
  const selected = projectTreeSelectedNode;
  if (!selected || selected.readOnly) return "";
  if (selected.type === "folder") return normalizeProjectFolderPath(selected.path, "folder");
  if (selected.type === "file") return projectPathDirname(normalizeProjectPath(selected.path, "untitled.s"));
  return "";
}

function resolveNewProjectFileTemplate(path) {
  const extension = getPathExtension(path);
  if (C_SOURCE_FILE_EXTENSIONS.includes(extension)) return MINI_C_DEFAULT_TEMPLATE;
  if (C_HEADER_FILE_EXTENSIONS.includes(extension)) return "";
  if (ASM_SOURCE_FILE_EXTENSIONS.includes(extension)) return "# new MIPS file\n.text\nmain:\n";
  return "";
}

async function handleProjectTreeCreateFileAction() {
  if (!ensureProjectOpenForAction("creating files")) return;
  if (runActive) stopRunLoop();

  const baseFolder = resolveProjectTreeTargetFolder();
  const suggested = baseFolder ? `${baseFolder}/untitled.c` : "src/untitled.c";
  const candidate = await requestTextDialog("New File", "File name", suggested, {
    confirmLabel: "Create",
    cancelLabel: "Cancel"
  });
  if (candidate == null) return;
  const trimmed = String(candidate || "").trim();
  if (!trimmed) return;

  const path = normalizeProjectPath(
    trimmed.includes("/") ? trimmed : (baseFolder ? `${baseFolder}/${trimmed}` : trimmed),
    "untitled.s"
  );
  if (!SUPPORTED_PROJECT_FILE_EXTENSIONS.has(getPathExtension(path))) {
    postMarsMessage("[warn] Unsupported file type: {name}.", { name: path });
    return;
  }

  const created = editor.createFile({ name: path, source: resolveNewProjectFileTemplate(path) });
  if (!created) return;
  modeController.syncForFileName?.(created.name || path, { activate: true });
  windowManager.focus("window-main");
  editor.focus();
  postMarsMessage("New file created: {name}.", { name: created.name });
  syncProjectFromEditor(true);
  scheduleProjectPersist({ syncFromEditor: true });
  setProjectTreeSelection({
    type: "file",
    rootPath: normalizeProjectRootPath(projectState.rootPath, projectState.name || "project"),
    path: created.name || path,
    readOnly: false
  });
  renderProjectTree(true);
}

async function handleProjectTreeCreateFolderAction() {
  const rootPath = resolveProjectActionRootPath();
  if (!rootPath) {
    postMarsMessage("[warn] No project selected.");
    return;
  }

  const baseFolder = resolveProjectTreeTargetFolder();
  const suggested = baseFolder ? `${baseFolder}/new_folder` : "new_folder";
  const candidate = await requestTextDialog("New Folder", "Folder name", suggested, {
    confirmLabel: "Create",
    cancelLabel: "Cancel"
  });
  if (candidate == null) return;
  const trimmed = String(candidate || "").trim();
  if (!trimmed) return;

  const folderPath = normalizeProjectFolderPath(
    trimmed.includes("/")
      ? trimmed
      : (baseFolder ? `${baseFolder}/${trimmed}` : trimmed),
    "new_folder"
  );

  let reason = "";
  const updated = applyProjectMutation(rootPath, (project) => {
    const allFolders = new Set(normalizeProjectFolderPaths(project.folderPaths, project.files));
    if (allFolders.has(folderPath)) {
      reason = "exists";
      return false;
    }
    project.folderPaths = [
      ...(Array.isArray(project.folderPaths) ? project.folderPaths : []),
      folderPath
    ];
    return true;
  });
  if (!updated) {
    if (reason === "exists") {
      postMarsMessage("[warn] Folder already exists: {name}.", { name: folderPath });
    }
    return;
  }
  setProjectTreeSelection({
    type: "folder",
    rootPath,
    path: folderPath,
    readOnly: false
  });
  renderProjectTree(true);
  postMarsMessage("Folder created: {name}.", { name: folderPath });
}

async function handleProjectTreeRenameAction() {
  const selected = projectTreeSelectedNode;
  if (!selected || selected.readOnly || (selected.type !== "project" && selected.type !== "file" && selected.type !== "folder")) {
    return;
  }
  const rootPath = normalizeProjectRootPath(selected.rootPath || "project.p");
  if (selected.type === "project") {
    const project = findProjectInLibrary(rootPath);
    if (!project) {
      postMarsMessage("[warn] Project '{name}' not found.", { name: rootPath });
      return;
    }
    const defaultName = normalizeProjectName(project.name || String(project.rootPath || "").replace(/\.p$/i, "") || "project");
    const candidate = await requestTextDialog("Rename Project", "Project name", defaultName, {
      confirmLabel: "Rename",
      cancelLabel: "Cancel"
    });
    if (candidate == null) return;
    const requestedName = normalizeProjectName(candidate);
    if (!requestedName) return;
    const uniqueName = resolveUniqueProjectNameExcept(requestedName, rootPath);
    const nextRootPath = normalizeProjectRootPath(uniqueName, uniqueName);
    if (nextRootPath === rootPath && uniqueName === defaultName) return;

    const renamedOpenProject = projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", rootPath);
    const nextProject = normalizeProjectData({
      ...(renamedOpenProject ? projectState : project),
      name: uniqueName,
      rootPath: nextRootPath,
      updatedAt: Date.now()
    });
    if (!nextProject) return;

    const replaced = replaceProjectInLibrary(rootPath, nextProject, {
      makeActive: isSameProjectRootPath(projectLibraryState?.activeRootPath || "", rootPath)
    });
    if (!replaced) {
      postMarsMessage("[error] Failed to save to browser storage.");
      return;
    }

    if (renamedOpenProject) {
      projectState = nextProject;
      updateProjectStoreState();
    }

    setProjectTreeSelection({
      type: "project",
      rootPath: nextRootPath,
      path: "",
      readOnly: false
    });
    renderProjectTree(true);
    await renameCloudProjectByName(rootPath, nextRootPath);
    if (uniqueName !== requestedName) {
      postMarsMessage("[warn] Project name already exists. Renamed to '{name}' instead.", { name: nextRootPath });
    } else {
      postMarsMessage("Project renamed: {from} -> {to}.", { from: rootPath, to: nextRootPath });
    }
    return;
  }

  if (selected.type === "file") {
    const oldPath = normalizeProjectPath(selected.path, "untitled.s");
    const parentPath = projectPathDirname(oldPath);
    const defaultName = projectPathBasename(oldPath);
    const candidate = await requestTextDialog("Rename File", "New file name", defaultName, {
      confirmLabel: "Rename",
      cancelLabel: "Cancel"
    });
    if (candidate == null) return;
    const trimmed = String(candidate || "").trim();
    if (!trimmed) return;
    const nextPath = normalizeProjectPath(
      trimmed.includes("/")
        ? trimmed
        : (parentPath ? `${parentPath}/${trimmed}` : trimmed),
      defaultName
    );
    if (nextPath === oldPath) return;

    let reason = "";
    const updated = applyProjectMutation(rootPath, (project) => {
      const files = normalizeProjectFiles(project.files);
      const index = files.findIndex((entry) => normalizeProjectPath(entry.path, "untitled.s") === oldPath);
      if (index < 0) {
        reason = "missing";
        return false;
      }
      const exists = files.some((entry, cursor) => (
        cursor !== index && normalizeProjectPath(entry.path, "untitled.s") === nextPath
      ));
      if (exists) {
        reason = "exists";
        return false;
      }
      files[index] = {
        ...files[index],
        path: nextPath,
        updatedAt: Date.now()
      };
      project.files = files;
      return true;
    }, {
      preferredActivePath: oldPath
    });
    if (!updated) {
      if (reason === "exists") postMarsMessage("[warn] A file with that name already exists.");
      return;
    }
    setProjectTreeSelection({
      type: "file",
      rootPath,
      path: nextPath,
      readOnly: false
    });
    renderProjectTree(true);
    postMarsMessage("Renamed file: {from} -> {to}.", { from: oldPath, to: nextPath });
    return;
  }

  const oldFolder = normalizeProjectFolderPath(selected.path, "folder");
  const oldBaseName = projectPathBasename(oldFolder);
  const parentFolder = projectPathDirname(oldFolder);
  const candidate = await requestTextDialog("Rename Folder", "New folder name", oldBaseName, {
    confirmLabel: "Rename",
    cancelLabel: "Cancel"
  });
  if (candidate == null) return;
  const trimmed = String(candidate || "").trim();
  if (!trimmed) return;
  const nextFolder = normalizeProjectFolderPath(
    trimmed.includes("/")
      ? trimmed
      : (parentFolder ? `${parentFolder}/${trimmed}` : trimmed),
    oldBaseName
  );
  if (nextFolder === oldFolder) return;
  if (nextFolder.startsWith(`${oldFolder}/`)) {
    postMarsMessage("[warn] Folder cannot be renamed into its own child.");
    return;
  }

  let reason = "";
  const updated = applyProjectMutation(rootPath, (project) => {
    const allFolders = normalizeProjectFolderPaths(project.folderPaths, project.files);
    if (allFolders.includes(nextFolder)) {
      reason = "exists";
      return false;
    }
    const files = normalizeProjectFiles(project.files).map((entry) => {
      const currentPath = normalizeProjectPath(entry.path, "untitled.s");
      if (!isPathInsideFolder(currentPath, oldFolder)) return entry;
      const suffix = currentPath.slice(oldFolder.length + 1);
      return {
        ...entry,
        path: normalizeProjectPath(`${nextFolder}/${suffix}`, projectPathBasename(currentPath)),
        updatedAt: Date.now()
      };
    });
    const folderPaths = (Array.isArray(project.folderPaths) ? project.folderPaths : [])
      .map((folderPath) => {
        const normalizedFolder = normalizeProjectFolderPath(folderPath, "folder");
        if (normalizedFolder === oldFolder) return nextFolder;
        if (!normalizedFolder.startsWith(`${oldFolder}/`)) return normalizedFolder;
        const suffix = normalizedFolder.slice(oldFolder.length + 1);
        return normalizeProjectFolderPath(`${nextFolder}/${suffix}`, suffix || "folder");
      });
    project.files = files;
    project.folderPaths = folderPaths;
    return true;
  });
  if (!updated) {
    if (reason === "exists") postMarsMessage("[warn] A folder with that name already exists.");
    return;
  }
  setProjectTreeSelection({
    type: "folder",
    rootPath,
    path: nextFolder,
    readOnly: false
  });
  renderProjectTree(true);
  postMarsMessage("Renamed folder: {from} -> {to}.", { from: oldFolder, to: nextFolder });
}

function buildProjectTreeBulkDeletePlan(selectedNodes = []) {
  const deduped = new Map();
  (Array.isArray(selectedNodes) ? selectedNodes : []).forEach((selection) => {
    if (!selection || typeof selection !== "object") return;
    if (selection.readOnly === true) return;
    const type = String(selection.type || "").trim();
    if (type !== "project" && type !== "folder" && type !== "file") return;
    const rootPath = normalizeProjectRootPath(selection.rootPath || "project.p");
    const path = type === "project"
      ? ""
      : (type === "folder"
        ? normalizeProjectFolderPath(selection.path, "folder")
        : normalizeProjectPath(selection.path, "untitled.s"));
    const key = getProjectTreeNodeKey(type, rootPath, path);
    deduped.set(key, {
      key,
      type,
      rootPath,
      path,
      readOnly: false
    });
  });

  const projects = [];
  const selectedProjectKeys = new Set();
  deduped.forEach((selection) => {
    if (selection.type !== "project") return;
    const rootKey = normalizeProjectRootKey(selection.rootPath);
    if (selectedProjectKeys.has(rootKey)) return;
    selectedProjectKeys.add(rootKey);
    projects.push(selection.rootPath);
  });

  const grouped = new Map();
  deduped.forEach((selection) => {
    if (selection.type === "project") return;
    const rootKey = normalizeProjectRootKey(selection.rootPath);
    if (selectedProjectKeys.has(rootKey)) return;
    if (!grouped.has(rootKey)) {
      grouped.set(rootKey, {
        rootPath: selection.rootPath,
        folders: [],
        files: []
      });
    }
    if (selection.type === "folder") grouped.get(rootKey).folders.push(selection.path);
    if (selection.type === "file") grouped.get(rootKey).files.push(selection.path);
  });

  grouped.forEach((group) => {
    const folderPaths = Array.from(new Set(group.folders))
      .sort((left, right) => left.length - right.length);
      group.folders = folderPaths.filter((folderPath, index) => (
        !folderPaths.slice(0, index).some((ancestorPath) => folderPath.startsWith(`${ancestorPath}/`))
      ));
    group.files = Array.from(new Set(group.files)).filter((filePath) => (
      !group.folders.some((folderPath) => isPathInsideFolder(filePath, folderPath))
    ));
  });

  const totalCount = projects.length + [...grouped.values()].reduce((total, group) => (
    total + group.folders.length + group.files.length
  ), 0);
  return {
    projects,
    grouped,
    totalCount
  };
}

function resetProjectStateAfterDeletingOpenProject() {
  const libraryProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  const fallbackProject = libraryProjects.find((entry) => (
    normalizeProjectRootKey(entry?.rootPath) === normalizeProjectRootKey(projectLibraryState?.activeRootPath || "")
  )) || libraryProjects[0] || null;
  if (fallbackProject) {
    projectState = normalizeProjectData({
      ...fallbackProject,
      isOpen: false,
      settings: {
        ...(store.getState().preferences || preferences)
      },
      updatedAt: Date.now()
    }) || projectState;
  } else {
    projectState = normalizeProjectData({
      version: PROJECT_SCHEMA_VERSION,
      isOpen: false,
      name: "project",
      description: "",
      rootPath: normalizeProjectRootPath("project", "project"),
      folderPaths: [],
      files: [],
      activeFileId: "",
      settings: {
        ...(store.getState().preferences || preferences)
      },
      layout: null,
      states: Array.from({ length: PROJECT_STATE_SLOT_COUNT }, () => null),
      updatedAt: Date.now()
    }) || projectState;
  }
  updateProjectStoreState();
  editor.setFiles([{
    id: "project-closed-scratch",
    name: "untitled.s",
    source: "",
    savedSource: ""
  }], "project-closed-scratch");
  modeController.setMode("project");
  scheduleWorkspacePersist();
}

async function handleProjectTreeBulkDeleteAction(selectedNodes = []) {
  const plan = buildProjectTreeBulkDeletePlan(selectedNodes);
  if (plan.totalCount <= 0) return;

  const deletingOpenProject = plan.projects.some((rootPath) => (
    projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", rootPath)
  ));
  const confirmMessage = translateText("Delete {count} selected item(s)?", { count: plan.totalCount });
  const ok = deletingOpenProject
    ? await confirmCloseDirtyFiles(editor.getDirtyFiles(), confirmMessage)
    : await requestConfirmDialog("Delete", confirmMessage, {
      confirmLabel: "Delete",
      cancelLabel: "Cancel"
    });
  if (!ok) return;

  let deletedCount = 0;
  let removedOpenProject = false;
  let hadLastFileWarning = false;

  plan.projects.forEach((rootPath) => {
    if (removeProjectFromLibrary(rootPath)) {
      if (projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", rootPath)) removedOpenProject = true;
      deletedCount += 1;
    }
  });

  plan.grouped.forEach((group) => {
    let reason = "";
    const updated = applyProjectMutation(group.rootPath, (project) => {
      const files = normalizeProjectFiles(project.files);
      const previousFolderCount = Array.isArray(project.folderPaths) ? project.folderPaths.length : 0;
      const nextFiles = files.filter((entry) => {
        const normalizedPath = normalizeProjectPath(entry.path, "untitled.s");
        if (group.files.includes(normalizedPath)) return false;
        if (group.folders.some((folderPath) => isPathInsideFolder(normalizedPath, folderPath))) return false;
        return true;
      });
      const removedFileCount = files.length - nextFiles.length;
      if (removedFileCount > 0 && nextFiles.length <= 0) {
        reason = "last-file";
        return false;
      }
      const nextFolders = (Array.isArray(project.folderPaths) ? project.folderPaths : [])
        .filter((entry) => {
          const normalizedFolder = normalizeProjectFolderPath(entry, "folder");
          return !group.folders.some((folderPath) => (
            normalizedFolder === folderPath || normalizedFolder.startsWith(`${folderPath}/`)
          ));
        });
      const removedActive = files.some((entry) => (
        String(entry.id || "") === String(project.activeFileId || "")
        && (
          group.files.includes(normalizeProjectPath(entry.path, "untitled.s"))
          || group.folders.some((folderPath) => isPathInsideFolder(entry.path, folderPath))
        )
      ));
      if (removedActive) project.activeFileId = String(nextFiles[0]?.id || "");
      project.files = nextFiles;
      project.folderPaths = nextFolders;
      return removedFileCount > 0 || nextFolders.length !== previousFolderCount;
    }, {
      preferredActivePath: editor.getActiveFile()?.name || ""
    });
    if (!updated) {
      if (reason === "last-file") hadLastFileWarning = true;
      return;
    }
    deletedCount += group.files.length + group.folders.length;
  });

  if (removedOpenProject) {
    resetProjectStateAfterDeletingOpenProject();
  }

  if (!persistProjectStorageFromLibrary(projectLibraryState?.activeRootPath || "")) {
    postMarsMessage("[error] Failed to save to browser storage.");
    return;
  }
  clearProjectTreeCheckedSelection();
  setProjectTreeSelection(null);
  renderProjectTree(true);
  if (hadLastFileWarning) {
    postMarsMessage("[warn] Keep at least one file in the project.");
  }
  postMarsMessage("Deleted {count} selected item(s).", { count: deletedCount });
}

async function handleProjectTreeDeleteAction() {
  const checkedSelection = getProjectTreeCheckedSelection();
  if (checkedSelection.length) {
    await handleProjectTreeBulkDeleteAction(checkedSelection);
    return;
  }
  const selected = projectTreeSelectedNode;
  if (!selected || selected.readOnly || (selected.type !== "project" && selected.type !== "file" && selected.type !== "folder")) {
    return;
  }
  const rootPath = normalizeProjectRootPath(selected.rootPath || "project.p");
  if (selected.type === "project") {
    const project = findProjectInLibrary(rootPath);
    if (!project) {
      postMarsMessage("[warn] Project '{name}' not found.", { name: rootPath });
      return;
    }
    const isOpenSelectedProject = projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", rootPath);
    const confirmMessage = translateText("Delete project '{name}'?", { name: rootPath });
    const ok = isOpenSelectedProject
      ? await confirmCloseDirtyFiles(editor.getDirtyFiles(), confirmMessage)
      : await requestConfirmDialog("Delete Project", confirmMessage, {
        confirmLabel: "Delete",
        cancelLabel: "Cancel"
      });
    if (!ok) return;

    const removed = removeProjectFromLibrary(rootPath);
    if (!removed) return;

    if (isOpenSelectedProject) {
      const libraryProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
      const fallbackProject = libraryProjects.find((entry) => (
        normalizeProjectRootKey(entry?.rootPath) === normalizeProjectRootKey(projectLibraryState?.activeRootPath || "")
      )) || libraryProjects[0] || null;
      if (fallbackProject) {
        projectState = normalizeProjectData({
          ...fallbackProject,
          isOpen: false,
          settings: {
            ...(store.getState().preferences || preferences)
          },
          updatedAt: Date.now()
        }) || projectState;
      } else {
        projectState = normalizeProjectData({
          version: PROJECT_SCHEMA_VERSION,
          isOpen: false,
          name: "project",
          description: "",
          rootPath: normalizeProjectRootPath("project", "project"),
          folderPaths: [],
          files: [],
          activeFileId: "",
          settings: {
            ...(store.getState().preferences || preferences)
          },
          layout: null,
          states: Array.from({ length: PROJECT_STATE_SLOT_COUNT }, () => null),
          updatedAt: Date.now()
        }) || projectState;
      }
      updateProjectStoreState();
      editor.setFiles([{
        id: "project-closed-scratch",
        name: "untitled.s",
        source: "",
        savedSource: ""
      }], "project-closed-scratch");
      modeController.setMode("project");
      scheduleWorkspacePersist();
    }

    if (!persistProjectStorageFromLibrary(projectLibraryState?.activeRootPath || "")) {
      postMarsMessage("[error] Failed to save to browser storage.");
      return;
    }
    setProjectTreeSelection(null);
    renderProjectTree(true);
    postMarsMessage("Project deleted: {name}.", { name: rootPath });
    return;
  }

  if (selected.type === "file") {
    const filePath = normalizeProjectPath(selected.path, "untitled.s");
    const confirm = await requestConfirmDialog("Delete File", translateText("Delete '{name}'?", { name: filePath }), {
      confirmLabel: "Delete",
      cancelLabel: "Cancel"
    });
    if (!confirm) return;

    let reason = "";
    const updated = applyProjectMutation(rootPath, (project) => {
      const files = normalizeProjectFiles(project.files);
      const index = files.findIndex((entry) => normalizeProjectPath(entry.path, "untitled.s") === filePath);
      if (index < 0) {
        reason = "missing";
        return false;
      }
      if (files.length <= 1) {
        reason = "last-file";
        return false;
      }
      const removed = files[index];
      const nextFiles = files.filter((_, cursor) => cursor !== index);
      if (String(project.activeFileId || "") === String(removed.id || "")) {
        project.activeFileId = String(nextFiles[0]?.id || "");
      }
      project.files = nextFiles;
      return true;
    }, {
      preferredActivePath: editor.getActiveFile()?.name || ""
    });
    if (!updated) {
      if (reason === "last-file") postMarsMessage("[warn] Keep at least one file in the project.");
      return;
    }
    setProjectTreeSelection(null);
    renderProjectTree(true);
    postMarsMessage("Deleted file: {name}.", { name: filePath });
    return;
  }

  const folderPath = normalizeProjectFolderPath(selected.path, "folder");
  const confirm = await requestConfirmDialog(
    "Delete Folder",
    translateText("Delete folder '{name}' and contained files?", { name: folderPath }),
    {
    confirmLabel: "Delete",
    cancelLabel: "Cancel"
    }
  );
  if (!confirm) return;

  let reason = "";
  const updated = applyProjectMutation(rootPath, (project) => {
    const files = normalizeProjectFiles(project.files);
    const filesToRemove = files.filter((entry) => isPathInsideFolder(entry.path, folderPath));
    const remainingCount = files.length - filesToRemove.length;
    if (filesToRemove.length > 0 && remainingCount <= 0) {
      reason = "last-file";
      return false;
    }
    const nextFiles = files.filter((entry) => !isPathInsideFolder(entry.path, folderPath));
    const nextFolders = (Array.isArray(project.folderPaths) ? project.folderPaths : [])
      .filter((entry) => {
        const normalizedFolder = normalizeProjectFolderPath(entry, "folder");
        return normalizedFolder !== folderPath && !normalizedFolder.startsWith(`${folderPath}/`);
      });
    const previousFolderCount = Array.isArray(project.folderPaths) ? project.folderPaths.length : 0;
    const removedActive = filesToRemove.some((entry) => String(entry.id || "") === String(project.activeFileId || ""));
    if (removedActive) project.activeFileId = String(nextFiles[0]?.id || "");
    project.files = nextFiles;
    project.folderPaths = nextFolders;
    return filesToRemove.length > 0 || nextFolders.length !== previousFolderCount;
  }, {
    preferredActivePath: editor.getActiveFile()?.name || ""
  });
  if (!updated) {
    if (reason === "last-file") postMarsMessage("[warn] Keep at least one file in the project.");
    return;
  }
  setProjectTreeSelection(null);
  renderProjectTree(true);
  postMarsMessage("Deleted folder: {name}.", { name: folderPath });
}

async function handleProjectTreeAction(action) {
  const normalizedAction = String(action || "").trim().toLowerCase();
  if (normalizedAction === "new-folder") {
    await handleProjectTreeCreateFolderAction();
    return;
  }
  if (normalizedAction === "rename") {
    await handleProjectTreeRenameAction();
    return;
  }
  if (normalizedAction === "delete") {
    await handleProjectTreeDeleteAction();
  }
}

projectFileManagerViews = [refs.project?.mainTree, refs.project?.toolTree]
  .filter((host) => host instanceof HTMLElement)
  .map((host) => createProjectFileManagerView(host));

renderProjectTree(true);

function buildServerDraftPayload(payload) {
  const files = Array.isArray(payload?.files) ? payload.files : [];
  const windowState = payload?.windowState && typeof payload.windowState === "object" ? payload.windowState : null;
  const windowEntries = Array.isArray(windowState?.windows) ? windowState.windows : [];
  const openToolIds = windowEntries
    .filter((entry) => entry && typeof entry === "object" && entry.hidden !== true && String(entry.toolId || "").trim().length)
    .map((entry) => String(entry.toolId || "").trim());
  return {
    version: 1,
    updatedAt: payload?.updatedAt || Date.now(),
    activeFileId: payload?.activeFileId || "",
    files: files.map((file) => ({
      id: String(file.id || ""),
      name: String(file.name || ""),
      bytes: String(file.source || "").length
    })),
    windows: {
      total: windowEntries.length,
      openToolIds
    }
  };
}

function getCurrentProgramName() {
  const active = editor.getActiveFile?.();
  return normalizeFilename(active?.name || store.getState().fileName || "untitled.s");
}

function describeAssemblySources(assemblyContext) {
  if (!assemblyContext) return getCurrentProgramName();
  if (assemblyContext.fileCount <= 1) {
    return normalizeFilename(assemblyContext.activeFile?.name || assemblyContext.sourceName || getCurrentProgramName());
  }
  const names = (Array.isArray(assemblyContext.sourceFiles) ? assemblyContext.sourceFiles : [])
    .map((file) => normalizeFilename(file?.name || ""))
    .filter(Boolean);
  return names.join(", ");
}

function extractDiagnosticDetails(message) {
  const raw = String(message ?? "").trim();
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(raw);
  if (match) {
    return {
      fileName: String(match[1] || "").trim(),
      message: String(match[2] || "").trim() || raw
    };
  }
  return { fileName: "", message: raw };
}

// Assembler and Mini-C diagnostics are produced deep inside the core modules
// as plain English literals. Translating them here, at the display boundary,
// keeps those emitters free of i18n plumbing: a message with no catalog entry
// falls through unchanged, exactly as it behaved before.
// Safari still only exposes the webkit-prefixed Fullscreen API, so both
// spellings are tried before giving up.
function isFullScreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

async function toggleFullScreen() {
  try {
    if (isFullScreenActive()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    const target = document.documentElement;
    if (target.requestFullscreen) await target.requestFullscreen({ navigationUI: "hide" });
    else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
    else postMarsMessage("[warn] Full screen is not available in this browser.");
  } catch (error) {
    // A refused request is normal: browsers require a user gesture.
    postMarsMessage("[warn] Full screen request was refused: {message}", {
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

function translateDiagnosticMessage(message) {
  const text = String(message ?? "").trim();
  return text ? translateText(text) : text;
}

function formatDiagnosticMessage(kind, diagnostic, fallbackFileName = "") {
  const details = extractDiagnosticDetails(diagnostic?.message);
  const fileName = details.fileName || String(fallbackFileName || "").trim();
  const line = Number.isFinite(diagnostic?.line) ? (diagnostic.line | 0) : 0;
  if (fileName && line > 0) {
    return translateText("{kind} in {fileName} line {line}: {message}", {
      kind: kind === "error" ? translateText("Error") : translateText("Warning"),
      fileName,
      line,
      message: translateDiagnosticMessage(details.message)
    });
  }
  if (fileName) {
    return translateText("{kind} in {fileName}: {message}", {
      kind: kind === "error" ? translateText("Error") : translateText("Warning"),
      fileName,
      message: translateDiagnosticMessage(details.message)
    });
  }
  if (line > 0) {
    return translateText("{kind} line {line}: {message}", {
      kind: kind === "error" ? translateText("Error") : translateText("Warning"),
      line,
      message: translateDiagnosticMessage(details.message)
    });
  }
  return translateText("{kind}: {message}", {
    kind: kind === "error" ? translateText("Error") : translateText("Warning"),
    message: translateDiagnosticMessage(details.message)
  });
}

function postExecutionSuccess(actionLabel, haltReason) {
  if (haltReason === "user") {
    window.WebMarsUsage?.track("run_input_cancelled");
    postMarsSystemLine("{action}: execution terminated by user.", { action: actionLabel });
    messagesPane.selectMarsTab?.();
    return;
  }
  if (haltReason === "cliff") {
    window.WebMarsUsage?.track("run_fallthrough");
    postMarsSystemLine(
      actionLabel === translateText("Step")
        ? "{action}: execution terminated due to null instruction."
        : "{action}: execution terminated by null instruction.",
      { action: actionLabel }
    );
    postRunSystemLine("-- program is finished running (dropped off bottom) --");
    messagesPane.selectRunTab?.();
    return;
  }

  // A normal runtime exit is activation, not a verified exercise solution.
  if (haltReason === "exit") {
    window.WebMarsFeedback?.outcome("run", null);
    window.WebMarsUsage?.track("run_success");
  }
  postMarsSystemLine("{action}: execution completed successfully.", { action: actionLabel });
  postRunSystemLine("-- program is finished running --");
  messagesPane.selectRunTab?.();
}

function postExecutionError(actionLabel, message, faultGroup, faultDetail = "run_other") {
  window.WebMarsFeedback?.outcome("run", message || "run_error");
  window.WebMarsUsage?.track("run_error");
  window.WebMarsUsage?.track("run_fault_group", faultGroup || "other");
  window.WebMarsUsage?.track("operation_error", faultDetail);
  if (message) {
    postMarsRaw("{message}\n", {
      message: formatDiagnosticMessage("error", { line: 0, message })
    });
  }
  postMarsSystemLine("{action}: execution terminated with errors.", { action: actionLabel });
  messagesPane.selectMarsTab?.();
}

let audioContext = null;
const MIDI_MAX_ACTIVE_VOICES = 32;
const activeMidiVoices = [];

// General MIDI groups instruments in sixteen families of eight patches. Web
// Audio does not ship a SoundFont, so each family gets a small subtractive
// synthesis voice instead of pretending every patch is the same sine wave.
// The patch within a family also changes detune and filter colour slightly.
const MIDI_FAMILY_PROFILES = Object.freeze([
  { waves: ["triangle", "sine"], harmonic: 2, mix: [0.78, 0.22], attack: 0.004, decay: 0.18, sustain: 0.28, release: 0.16, cutoff: 5200 }, // Piano
  { waves: ["sine", "triangle"], harmonic: 3, mix: [0.68, 0.32], attack: 0.002, decay: 0.12, sustain: 0.18, release: 0.22, cutoff: 7600 }, // Chromatic percussion
  { waves: ["square", "sine"], harmonic: 2, mix: [0.30, 0.70], attack: 0.025, decay: 0.08, sustain: 0.78, release: 0.18, cutoff: 4200 }, // Organ
  { waves: ["triangle", "sawtooth"], harmonic: 2, mix: [0.72, 0.28], attack: 0.003, decay: 0.15, sustain: 0.30, release: 0.12, cutoff: 3600 }, // Guitar
  { waves: ["square", "triangle"], harmonic: 0.5, mix: [0.34, 0.66], attack: 0.008, decay: 0.12, sustain: 0.62, release: 0.12, cutoff: 1500 }, // Bass
  { waves: ["sawtooth", "triangle"], harmonic: 1, mix: [0.46, 0.54], attack: 0.12, decay: 0.14, sustain: 0.72, release: 0.34, cutoff: 4300, spread: 7 }, // Strings
  { waves: ["sawtooth", "sine"], harmonic: 1, mix: [0.42, 0.58], attack: 0.09, decay: 0.16, sustain: 0.70, release: 0.38, cutoff: 5000, spread: 5 }, // Ensemble
  { waves: ["sawtooth", "square"], harmonic: 1, mix: [0.66, 0.34], attack: 0.035, decay: 0.10, sustain: 0.68, release: 0.20, cutoff: 2800 }, // Brass
  { waves: ["square", "triangle"], harmonic: 2, mix: [0.64, 0.36], attack: 0.018, decay: 0.08, sustain: 0.64, release: 0.16, cutoff: 3300 }, // Reed
  { waves: ["sine", "triangle"], harmonic: 2, mix: [0.76, 0.24], attack: 0.035, decay: 0.06, sustain: 0.76, release: 0.22, cutoff: 6800 }, // Pipe
  { waves: ["sawtooth", "square"], harmonic: 2, mix: [0.62, 0.38], attack: 0.006, decay: 0.08, sustain: 0.66, release: 0.12, cutoff: 7200, spread: 4 }, // Synth lead
  { waves: ["sawtooth", "triangle"], harmonic: 1, mix: [0.38, 0.62], attack: 0.22, decay: 0.20, sustain: 0.68, release: 0.55, cutoff: 3900, spread: 10 }, // Synth pad
  { waves: ["sine", "sawtooth"], harmonic: 1.5, mix: [0.55, 0.45], attack: 0.05, decay: 0.18, sustain: 0.46, release: 0.45, cutoff: 6200, spread: 14 }, // Synth effects
  { waves: ["triangle", "square"], harmonic: 2, mix: [0.74, 0.26], attack: 0.004, decay: 0.14, sustain: 0.32, release: 0.18, cutoff: 4700 }, // Ethnic
  { waves: ["triangle", "sine"], harmonic: 4, mix: [0.58, 0.42], attack: 0.001, decay: 0.08, sustain: 0.12, release: 0.10, cutoff: 8000 }, // Percussive
  { waves: ["square", "sawtooth"], harmonic: 1.25, mix: [0.50, 0.50], attack: 0.012, decay: 0.12, sustain: 0.48, release: 0.30, cutoff: 6000, spread: 18 } // Sound effects
]);

function ensureAudioContext() {
  if (audioContext) return audioContext;
  if (typeof window === "undefined") return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (typeof AudioCtor !== "function") return null;
  try {
    audioContext = new AudioCtor();
  } catch {
    audioContext = null;
  }
  return audioContext;
}

function unlockMidiAudio() {
  const context = ensureAudioContext();
  if (context?.state === "suspended" && typeof context.resume === "function") {
    context.resume().catch(() => {});
  }
  return context;
}

function stopOldestMidiVoice(context) {
  while (activeMidiVoices.length && activeMidiVoices[0].stopAt <= context.currentTime) {
    activeMidiVoices.shift();
  }
  if (activeMidiVoices.length < MIDI_MAX_ACTIVE_VOICES) return;
  const oldest = activeMidiVoices.shift();
  oldest?.oscillators?.forEach((oscillator) => {
    try { oscillator.stop(context.currentTime + 0.005); } catch { /* already stopped */ }
  });
}

function playMidiTone(payload) {
  const context = unlockMidiAudio();
  if (!context) return;

  const pitch = payload.pitch | 0;
  const instrument = Math.max(0, Math.min(127, payload.instrument | 0));
  const durationMs = Math.max(16, payload.duration | 0);
  const volume = Math.max(0, Math.min(127, payload.volume | 0)) / 127;
  const frequency = 440 * Math.pow(2, (pitch - 69) / 12);

  if (!Number.isFinite(frequency) || frequency <= 0) return;

  stopOldestMidiVoice(context);
  const profile = MIDI_FAMILY_PROFILES[Math.floor(instrument / 8)] || MIDI_FAMILY_PROFILES[0];
  const patchVariant = instrument & 7;
  const duration = durationMs / 1000;
  const startAt = context.currentTime + 0.003;
  const stopAt = startAt + duration;
  const attackEnd = Math.min(stopAt, startAt + Math.min(profile.attack, duration * 0.35));
  const decayEnd = Math.min(stopAt, attackEnd + Math.min(profile.decay, duration * 0.35));
  const releaseStart = Math.max(decayEnd, stopAt - Math.min(profile.release, duration * 0.40));
  const peak = volume * 0.22;
  const sustain = peak * profile.sustain;

  const output = context.createGain();
  output.gain.setValueAtTime(0, startAt);
  output.gain.linearRampToValueAtTime(peak, attackEnd);
  output.gain.linearRampToValueAtTime(sustain, decayEnd);
  output.gain.setValueAtTime(sustain, releaseStart);
  output.gain.linearRampToValueAtTime(0, stopAt);

  let destination = context.destination;
  let filter = null;
  if (typeof context.createBiquadFilter === "function") {
    filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(
      Math.max(240, Math.min(18000, profile.cutoff * (0.86 + patchVariant * 0.04))),
      startAt
    );
    filter.Q.setValueAtTime(0.7 + patchVariant * 0.12, startAt);
    filter.connect(destination);
    destination = filter;
  }
  output.connect(destination);

  const oscillators = profile.waves.map((wave, index) => {
    const oscillator = context.createOscillator();
    const voiceGain = context.createGain();
    const ratio = index === 0 ? 1 : profile.harmonic;
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency * ratio, startAt);
    if (oscillator.detune) {
      const spread = Number(profile.spread) || 0;
      oscillator.detune.setValueAtTime(index === 0 ? -spread : spread + (patchVariant - 3.5), startAt);
    }
    voiceGain.gain.setValueAtTime(profile.mix[index] ?? 0.5, startAt);
    oscillator.connect(voiceGain);
    voiceGain.connect(output);
    oscillator.start(startAt);
    oscillator.stop(stopAt + 0.01);
    return oscillator;
  });

  const voice = { oscillators, output, filter, stopAt: stopAt + 0.01 };
  activeMidiVoices.push(voice);
  let ended = 0;
  oscillators.forEach((oscillator) => {
    oscillator.addEventListener("ended", () => {
      ended += 1;
      if (ended < oscillators.length) return;
      const index = activeMidiVoices.indexOf(voice);
      if (index >= 0) activeMidiVoices.splice(index, 1);
      try { output.disconnect(); } catch { /* already disconnected */ }
      try { filter?.disconnect(); } catch { /* already disconnected */ }
    }, { once: true });
  });
}

function parseConfirmChoice(value, fallback = 2) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["y", "yes", "1", "true", "ok", "sim", "s"].includes(normalized)) return 0;
  if (["n", "no", "0", "false", "nao", "não"].includes(normalized)) return 1;
  if (["", "cancel", "c", "2", "esc", "escape"].includes(normalized)) return 2;
  return fallback;
}

const popupDialogState = {
  input: null,
  confirm: null,
  message: null
};
function flushRunOutputMessages(entries) {
  if (!Array.isArray(entries) || !entries.length) return;
  entries.forEach((entry) => {
    if (entry && typeof entry === "object") {
      messagesPane.postRun(entry.text || "", { translate: entry.translate !== false });
      return;
    }
    messagesPane.postRun(entry || "");
  });
}

function clearInputPauseState() {
  runPausedForInput = false;
  resumeRunAfterInput = false;
}

function markPausedForInput(autoResume = false) {
  clearRunTimer();
  runActive = false;
  runStopRequested = false;
  runLastTickAt = 0;
  runStepCarry = 0;
  runLastUiSyncAt = 0;
  runPausedForInput = true;
  resumeRunAfterInput = autoResume === true;
  syncSnapshot(engine.getSnapshot(), { force: true });
}

function tryResumeRunAfterInput() {
  if (!runPausedForInput || runActive) return;
  if (!resumeRunAfterInput) {
    const snapshot = engine.getSnapshot();
    clearInputPauseState();
    refreshRuntimeControls(snapshot);
    return;
  }
  const snapshot = engine.getSnapshot();
  if (!snapshot.assembled || snapshot.halted) {
    clearInputPauseState();
    refreshRuntimeControls(snapshot);
    return;
  }
  runPausedForInput = false;
  runStopRequested = false;
  runActive = true;
  runLastTickAt = performance.now();
  runStepCarry = 0;
  runLastUiSyncAt = 0;
  if (typeof toolManager.hasSnapshotConsumers === "function" && toolManager.hasSnapshotConsumers()) {
    toolManager.onSnapshot(snapshot);
  }
  refreshRuntimeControls(snapshot);
  startRunBenchmark("resume", snapshot);
  runLoopTick();
}

function echoPopupInput(value) {
  if (value == null) return;
  postRunRaw("**** user input : {value}\n", { value: String(value) });
}

function getPopupRunIoContext() {
  const recent = messagesPane.getRecentRunLines?.(3) || "";
  return recent.trim().length ? recent : "";
}

function getRuntimeInputKeyboard(kind = "") {
  const normalizedKind = String(kind || "").trim().toLowerCase();
  if (normalizedKind === "read-int" || normalizedKind === "input-int") {
    return { inputMode: "numeric", enterKeyHint: "send" };
  }
  if (
    normalizedKind === "read-float"
    || normalizedKind === "read-double"
    || normalizedKind === "input-float"
    || normalizedKind === "input-double"
  ) {
    return { inputMode: "decimal", enterKeyHint: "send" };
  }
  return { inputMode: "text", enterKeyHint: "send" };
}

function consumePopupPrompt(request, label, fallback) {
  const key = `input:${request.service || ""}:${label}:${fallback}`;
  if (!popupDialogState.input || popupDialogState.input.key !== key) {
    const ticket = {
      key,
      ready: false,
      value: null
    };
    popupDialogState.input = ticket;
    void runDialogPrompt({
      title: translateText("Input syscall {service}", { service: request.service || "" }).trim(),
      message: label || translateText("Input"),
      contextText: getPopupRunIoContext(),
      contextLabel: "",
      defaultValue: fallback,
      ...getRuntimeInputKeyboard(request.kind),
      confirmLabel: translateText("Send"),
      cancelLabel: translateText("Cancel")
    }, {
      windowIdPrefix: "window-popup-input"
    }).then((result) => {
      if (popupDialogState.input !== ticket) return;
      ticket.ready = true;
      ticket.value = result?.ok ? String(result.value ?? "") : null;
      ticket.cancelled = !result?.ok;
      tryResumeRunAfterInput();
    });
    return { wait: true, message: translateText("[input] Waiting for popup input: {label}", { label: label || translateText("input") }) };
  }

  if (!popupDialogState.input.ready) {
    return { wait: true, message: translateText("[input] Waiting for popup input: {label}", { label: label || translateText("input") }) };
  }

  const value = popupDialogState.input.value;
  const cancelled = popupDialogState.input.cancelled === true;
  popupDialogState.input = null;
  echoPopupInput(value);
  if (cancelled) return { cancelled: true };
  return { value };
}

function consumePopupConfirm(request, message) {
  const key = `confirm:${request.service || ""}:${message}`;
  if (!popupDialogState.confirm || popupDialogState.confirm.key !== key) {
    const ticket = {
      key,
      ready: false,
      value: 2
    };
    popupDialogState.confirm = ticket;
    void runDialogPrompt({
      title: translateText("Confirm syscall {service}", { service: request.service || "" }).trim(),
      message: translateText("{message}\n\nType: yes, no, or cancel", { message }),
      defaultValue: "yes",
      confirmLabel: translateText("Send"),
      cancelLabel: translateText("Cancel")
    }, {
      windowIdPrefix: "window-popup-confirm"
    }).then((result) => {
      if (popupDialogState.confirm !== ticket) return;
      ticket.ready = true;
      ticket.value = result?.ok ? parseConfirmChoice(result.value, 2) : 2;
      tryResumeRunAfterInput();
    });
    return { wait: true, message: translateText("[input] Waiting for popup confirmation: {message}", { message }) };
  }

  if (!popupDialogState.confirm.ready) {
    return { wait: true, message: translateText("[input] Waiting for popup confirmation: {message}", { message }) };
  }

  const value = popupDialogState.confirm.value;
  popupDialogState.confirm = null;
  return { value };
}

function consumePopupMessage(request) {
  const message = String(request?.message || "");
  const messageType = Number.isFinite(request?.messageType) ? (request.messageType | 0) : -1;
  const key = `message:${request?.service || ""}:${messageType}:${message}`;

  if (!popupDialogState.message || popupDialogState.message.key !== key) {
    const ticket = {
      key,
      ready: false,
      value: true
    };
    popupDialogState.message = ticket;

    const typeLabel = messageType === 1 ? "Error"
      : messageType === 2 ? "Information"
        : messageType === 3 ? "Warning"
          : messageType === 4 ? "Question"
            : "Message";

    void runDialogConfirm({
      title: translateText("{typeLabel} syscall {service}", {
        typeLabel: translateText(typeLabel),
        service: request?.service || ""
      }).trim(),
      message,
      confirmLabel: translateText("OK"),
      cancelLabel: translateText("Close")
    }, {
      windowIdPrefix: "window-popup-message"
    }).then(() => {
      if (popupDialogState.message !== ticket) return;
      ticket.ready = true;
      ticket.value = true;
      tryResumeRunAfterInput();
    });

    return { wait: true, message: translateText("[dialog] Waiting for message dialog close: {typeLabel}", {
      typeLabel: translateText(typeLabel)
    }) };
  }

  if (!popupDialogState.message.ready) {
    return { wait: true, message: translateText("[dialog] Waiting for message dialog close.") };
  }

  const value = popupDialogState.message.value;
  popupDialogState.message = null;
  return { value };
}

engine.setRuntimeHooks({
  readInput(request) {
    const fallback = typeof request.fallback === "string" ? request.fallback : "";
    const label = translateText(
      String(request.label || "Input syscall {service}"),
      { service: request.service || "" }
    ).trim();

    if (request.popup) {
      return consumePopupPrompt(request, label, fallback);
    }

    const queued = messagesPane.consumeInput();
    if (queued == null) {
      messagesPane.requestInput(
        label || translateText("input"),
        getRuntimeInputKeyboard(request.kind)
      );
      return { wait: true, message: translateText("[input] Waiting for Run I/O input: {label}", {
        label: label || translateText("input")
      }) };
    }

    messagesPane.clearInputRequest();
    return { value: queued };
  },

  confirmInput(request) {
    const message = request.message == null ? translateText("Confirm?") : String(request.message);

    if (request.popup) {
      return consumePopupConfirm(request, message);
    }

    const queued = messagesPane.consumeInput();
    if (queued == null) {
      messagesPane.requestInput(
        translateText("{message} [yes/no/cancel]", { message }),
        { inputMode: "text", enterKeyHint: "send" }
      );
      return { wait: true, message: translateText("[input] Waiting for confirmation in Run I/O: {message}", { message }) };
    }

    messagesPane.clearInputRequest();
    return { value: parseConfirmChoice(queued, 2) };
  },

  messageDialog(request) {
    if (request?.popup !== false) {
      return consumePopupMessage(request || {});
    }
    messagesPane.postRun(String(request?.message || ""), { translate: false });
    return { value: true };
  },

  sleep(request) {
    const milliseconds = Math.max(0, Number(request?.milliseconds ?? 0) | 0);
    return { milliseconds };
  },

  midi(payload) {
    playMidiTone(payload || {});
    return { ok: true };
  }
});

messagesPane.setInputSubmittedHandler(() => {
  tryResumeRunAfterInput();
});

function applyUiPreferences(nextPreferences) {
  applyThemePreference(nextPreferences.theme);
  refs.root.classList.toggle("hide-labels-window", !nextPreferences.showLabelsWindow);
  refs.root.classList.toggle("split-messages-runio", nextPreferences.splitMessagesRunIo === true);
  refs.benchmarks?.group?.classList.toggle(
    "benchmark-panel-hidden",
    nextPreferences.showBenchmarkPanel !== true
  );
  const menuPosition = String(nextPreferences.menuPosition || "top").trim().toLowerCase();
  refs.root.classList.toggle("menu-at-bottom", menuPosition === "bottom");

  if (refs.execute.dataHexAddresses) {
    refs.execute.dataHexAddresses.checked = nextPreferences.displayAddressesHex;
    refs.execute.dataHexAddresses.dispatchEvent(new Event("change"));
  }

  if (refs.execute.dataHexValues) {
    refs.execute.dataHexValues.checked = nextPreferences.displayValuesHex;
    refs.execute.dataHexValues.dispatchEvent(new Event("change"));
  }

  const editorFontSize = Math.max(9, Math.min(22, Number(nextPreferences.editorFontSize) || 12));
  const editorLineHeight = Math.max(1, Math.min(2.2, Number(nextPreferences.editorLineHeight) || 1.25));
  refs.editor.style.fontSize = `${editorFontSize}px`;
  refs.editor.style.lineHeight = `${editorLineHeight}`;
  // The text area itself is transparent: the visible text is the highlight
  // overlay, and the gutter and overlay copy their metrics from the text area.
  // Refresh them now instead of waiting for the next keystroke or reload.
  editor.refreshStatus();

  refs.root.classList.toggle("disable-text-highlight", !nextPreferences.highlightTextUpdates);
  refs.root.classList.toggle("disable-data-highlight", !nextPreferences.highlightDataUpdates);
  refs.root.classList.toggle("disable-register-highlight", !nextPreferences.highlightRegisterUpdates);
}

function normalizeRunSpeedIndex(value) {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return RUN_SPEED_INDEX_MAX;
  return Math.max(0, Math.min(RUN_SPEED_INDEX_MAX, Math.round(raw)));
}

function getClosestMobileRunSpeedIndex(index) {
  let closest = MOBILE_RUN_SPEED_PRESET_INDEXES[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  MOBILE_RUN_SPEED_PRESET_INDEXES.forEach((presetIndex) => {
    const distance = Math.abs(presetIndex - index);
    if (distance < bestDistance) {
      bestDistance = distance;
      closest = presetIndex;
    }
  });
  return closest;
}

function syncMobileRunSpeedSelect(index) {
  const select = refs.controls.runSpeedSelectMobile;
  if (!select) return;
  const normalized = normalizeRunSpeedIndex(index);
  const selected = MOBILE_RUN_SPEED_PRESET_INDEXES.includes(normalized)
    ? normalized
    : getClosestMobileRunSpeedIndex(normalized);
  select.value = String(selected);
}

function getRunSpeedIndex() {
  return normalizeRunSpeedIndex(refs.controls.runSpeedSlider?.value ?? RUN_SPEED_INDEX_MAX);
}

function setRunSpeedIndex(index) {
  const normalized = normalizeRunSpeedIndex(index);
  if (refs.controls.runSpeedSlider) {
    refs.controls.runSpeedSlider.value = String(normalized);
  }
  return normalized;
}

function formatRunSpeedLabel(index) {
  if (index <= RUN_SPEED_INDEX_INTERACTION_LIMIT) {
    const value = RUN_SPEED_TABLE[index];
    const display = value < 1 ? `${value}` : `${Math.trunc(value)}`;
    return translateText("Run speed {display} inst/sec", { display });
  }
  return translateText("Run speed at max (no interaction)");
}

function isNoInteractionMode(index = getRunSpeedIndex()) {
  return index > RUN_SPEED_INDEX_INTERACTION_LIMIT;
}

function updateNoInteractionUiMode() {
  refs.root.classList.toggle("run-no-interaction", runActive && isNoInteractionMode());
}

let lastControlSyncDebug = null;
let lastControlSyncError = null;
let backstepButtonRecoveryPending = false;
let runtimeControlRecoveryTimer = null;

function refreshRuntimeControls(snapshot = null) {
  const effectiveSnapshot = snapshot ?? engine.getSnapshot();
  lastControlSyncDebug = {
    source: snapshot ? "provided" : "engine",
    steps: Number(effectiveSnapshot?.steps) || 0,
    backstepDepth: Number(effectiveSnapshot?.backstepDepth) || 0,
    canBackstep: hasAvailableBackstep(effectiveSnapshot)
  };
  syncButtons(effectiveSnapshot);
  updateNoInteractionUiMode();
}

function scheduleBackstepButtonRecovery(snapshot = null) {
  if (!refs?.buttons?.backstep) return;
  if (backstepButtonRecoveryPending) return;
  backstepButtonRecoveryPending = true;
  Promise.resolve().then(() => {
    backstepButtonRecoveryPending = false;
    const runBusy = runActive || runPausedForInput;
    if (runBusy) {
      refs.buttons.backstep.disabled = true;
      return;
    }
    const effectiveSnapshot = snapshot && typeof snapshot === "object"
      ? snapshot
      : engine.getSnapshot({
          includeTextRows: false,
          includeLabels: false,
          includeDataRows: false,
          includeRegisters: false,
          includeMemoryWords: false
        });
    refs.buttons.backstep.disabled = !hasAvailableBackstep(effectiveSnapshot);
  });
}

function scheduleRuntimeControlRecovery(maxAttempts = 8, delayMs = 25) {
  if (typeof window === "undefined") return;
  if (runtimeControlRecoveryTimer !== null) {
    window.clearTimeout(runtimeControlRecoveryTimer);
    runtimeControlRecoveryTimer = null;
  }

  let attempts = 0;
  const runRecovery = () => {
    attempts += 1;
    refreshRuntimeControls();
    const liveSnapshot = engine.getSnapshot();
    const desiredBackstepDisabled = (runActive || runPausedForInput) || !hasAvailableBackstep(liveSnapshot);
    if (refs?.buttons?.backstep?.disabled !== desiredBackstepDisabled && attempts < maxAttempts) {
      runtimeControlRecoveryTimer = window.setTimeout(runRecovery, Math.max(0, delayMs | 0));
      return;
    }
    runtimeControlRecoveryTimer = null;
  };

  runtimeControlRecoveryTimer = window.setTimeout(runRecovery, 0);
}

function isMobileRunSpeedDropdownVisible() {
  const select = refs.controls.runSpeedSelectMobile;
  if (!select || typeof window === "undefined") return false;
  return window.getComputedStyle(select).display !== "none";
}

function updateRunSpeedLabel() {
  const index = getRunSpeedIndex();
  refs.controls.runSpeedLabel.textContent = isMobileRunSpeedDropdownVisible()
    ? translateText("Run speed")
    : formatRunSpeedLabel(index);
  syncMobileRunSpeedSelect(index);
  updateNoInteractionUiMode();
}

function clearRunTimer() {
  runScheduleGeneration += 1;
  runImmediateTaskPending = false;
  if (runTimer !== null) {
    window.clearTimeout(runTimer);
    runTimer = null;
  }
}

function scheduleRunLoop(delayMs, preferImmediateTask = false) {
  if (preferImmediateTask && runLoopTaskChannel) {
    if (runImmediateTaskPending) return;
    runImmediateTaskPending = true;
    runLoopTaskChannel.port2.postMessage(runScheduleGeneration);
    return;
  }
  runTimer = window.setTimeout(() => {
    runTimer = null;
    runLoopTick();
  }, Math.max(0, Number(delayMs) || 0));
}

function shouldPostRunLoopMessage(result) {
  if (!result || !result.message) return false;
  if (result.done || result.stoppedOnBreakpoint || result.waitingForInput) return true;
  return result.messageCode !== "executed-line";
}

function setAssemblyTag(kind, text) {
  const tag = refs.status.assemblyTag;
  tag.classList.remove("ok", "warn", "error");
  tag.classList.add(kind);
  tag.textContent = translateText(text);
}

function snapshotHasProgramRows(snapshot) {
  if (!snapshot || snapshot.assembled !== true) return false;
  const declaredCount = Number(snapshot.textRowCount);
  if (Number.isFinite(declaredCount)) return declaredCount > 0;
  return Array.isArray(snapshot.textRows) && snapshot.textRows.length > 0;
}

function syncButtons(snapshot) {
  const assembled = snapshot?.assembled === true;
  const halted = snapshot?.halted === true;
  const hasProgramRows = snapshotHasProgramRows(snapshot);
  const runBusy = runActive || runPausedForInput;
  const canExecute = assembled && hasProgramRows && !halted;
  const canBackstep = hasAvailableBackstep(snapshot);
  const actionState = getActiveFileActionState();

  refs.buttons.assemble.disabled = runBusy || !actionState.canAssemble;
  refs.buttons.assemble.title = translateText(actionState.canAssemble
    ? "Assemble active assembly source."
    : "Open an assembly source (.s, .asm, .mips) to assemble.");
  if (refs.buttons.compileC0) {
    refs.buttons.compileC0.disabled = runBusy || !actionState.canCompile;
    refs.buttons.compileC0.title = translateText(actionState.canCompile
      ? "Compile active C0 source."
      : "Open a .c or .c0 source file to compile.");
  }
  refs.buttons.reset.disabled = runBusy || !assembled;
  refs.buttons.go.disabled = runBusy || !canExecute;
  refs.buttons.step.disabled = runBusy || !canExecute;
  refs.buttons.backstep.disabled = runBusy || !canBackstep;
  refs.buttons.pause.disabled = !runActive;
  refs.buttons.stop.disabled = !(runActive || runPausedForInput);
  if (refs.buttons.undo) refs.buttons.undo.disabled = runBusy;
  if (refs.buttons.redo) refs.buttons.redo.disabled = runBusy;
}

let previousSnapshot = null;

function getBackstepHistoryLimit() {
  const parsed = Number(runtimeSettings?.maxBacksteps);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.max(0, Math.floor(parsed));
}

function clampBackstepEstimate(value) {
  const limit = getBackstepHistoryLimit();
  if (limit <= 0) return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(limit, Math.floor(parsed));
}

function incrementBackstepEstimate(delta = 1) {
  const parsed = Number(delta);
  if (!Number.isFinite(parsed) || parsed <= 0) return;
  backstepDepthEstimate = clampBackstepEstimate(backstepDepthEstimate + parsed);
}

function decrementBackstepEstimate(delta = 1) {
  const parsed = Number(delta);
  if (!Number.isFinite(parsed) || parsed <= 0) return;
  backstepDepthEstimate = clampBackstepEstimate(Math.max(0, backstepDepthEstimate - parsed));
}

function syncBackstepEstimateFromSnapshot(snapshot) {
  if (snapshot?.assembled !== true || getBackstepHistoryLimit() <= 0) {
    backstepDepthEstimate = 0;
    return;
  }

  const snapshotDepth = clampBackstepEstimate(Number(snapshot?.backstepDepth) || 0);
  if (snapshotDepth > 0) {
    backstepDepthEstimate = snapshotDepth;
    return;
  }

  if ((Number(snapshot?.steps) || 0) === 0) {
    backstepDepthEstimate = 0;
    return;
  }

  backstepDepthEstimate = clampBackstepEstimate(backstepDepthEstimate);
}

function hasAvailableBackstep(snapshot) {
  const assembled = snapshot?.assembled === true;
  const hasProgramRows = snapshotHasProgramRows(snapshot);
  if (!assembled || !hasProgramRows) return false;
  const backstepDepth = Number(snapshot?.backstepDepth) || 0;
  if (backstepDepth > 0) return true;
  return getBackstepHistoryLimit() > 0 && clampBackstepEstimate(backstepDepthEstimate) > 0;
}

function updateBackstepButtonImmediate(enabled) {
  if (!refs?.buttons?.backstep) return;
  const runBusy = runActive || runPausedForInput;
  refs.buttons.backstep.disabled = runBusy || enabled !== true;
}

function chooseFresherSnapshot(preferredSnapshot = null, liveSnapshot = null) {
  const preferred = preferredSnapshot && typeof preferredSnapshot === "object" ? preferredSnapshot : null;
  const live = liveSnapshot && typeof liveSnapshot === "object" ? liveSnapshot : null;
  if (!preferred) return live;
  if (!live) return preferred;

  const preferredSteps = Number(preferred.steps) || 0;
  const liveSteps = Number(live.steps) || 0;
  if (liveSteps !== preferredSteps) {
    return liveSteps > preferredSteps ? live : preferred;
  }

  const preferredBackstepDepth = Number(preferred.backstepDepth) || 0;
  const liveBackstepDepth = Number(live.backstepDepth) || 0;
  if (liveBackstepDepth !== preferredBackstepDepth) {
    return liveBackstepDepth > preferredBackstepDepth ? live : preferred;
  }

  const preferredRows = Array.isArray(preferred.textRows) ? preferred.textRows.length : 0;
  const liveRows = Array.isArray(live.textRows) ? live.textRows.length : 0;
  if (liveRows !== preferredRows) {
    return liveRows > preferredRows ? live : preferred;
  }

  return preferred;
}

function resolveStableRuntimeSnapshot(preferredSnapshot = null, options = {}) {
  let resolved = chooseFresherSnapshot(preferredSnapshot, engine.getSnapshot());
  const expectBackstep = options.expectBackstep === true;
  if (!expectBackstep || hasAvailableBackstep(resolved)) {
    return resolved;
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    resolved = chooseFresherSnapshot(resolved, engine.getSnapshot());
    if (hasAvailableBackstep(resolved)) return resolved;
  }

  return resolved;
}

function computeSnapshotDiff(snapshot, options = {}) {
  const changedRegisters = new Set();
  const changedDataAddresses = new Set();
  const fastMode = options.fastMode === true;
  const skipDiff = options.skipDiff === true;

  if (skipDiff) {
    return { changedRegisters, changedDataAddresses };
  }

  if (!previousSnapshot) {
    return { changedRegisters, changedDataAddresses };
  }

  const previousRegisters = new Map(previousSnapshot.registers.map((register) => [String(register.index), register.value]));
  snapshot.registers.forEach((register) => {
    const key = String(register.index);
    const before = previousRegisters.get(key);
    if (before !== register.value) {
      changedRegisters.add(key);
      changedRegisters.add(register.name);
    }
  });

  if (fastMode) {
    if (Number.isFinite(snapshot.lastMemoryWriteAddress)) {
      changedDataAddresses.add(snapshot.lastMemoryWriteAddress >>> 0);
    }
    return { changedRegisters, changedDataAddresses };
  }

  const previousSteps = Number(previousSnapshot.steps) || 0;
  const currentSteps = Number(snapshot?.steps) || 0;
  const previousData = previousSnapshot.memoryWords ?? new Map();
  const currentData = snapshot.memoryWords ?? new Map();
  const lastWriteAddress = Number.isFinite(snapshot?.lastMemoryWriteAddress)
    ? (snapshot.lastMemoryWriteAddress >>> 0)
    : null;

  if (lastWriteAddress != null) {
    const before = previousData.get(lastWriteAddress) ?? 0;
    const after = currentData.get(lastWriteAddress) ?? 0;
    if (before !== after) changedDataAddresses.add(lastWriteAddress);
    return { changedRegisters, changedDataAddresses };
  }

  if (currentSteps > previousSteps) {
    return { changedRegisters, changedDataAddresses };
  }

  const candidateAddresses = new Set([...previousData.keys(), ...currentData.keys()]);
  candidateAddresses.forEach((address) => {
    const before = previousData.get(address) ?? 0;
    const after = currentData.get(address) ?? 0;
    if (before !== after) changedDataAddresses.add(address >>> 0);
  });

  return { changedRegisters, changedDataAddresses };
}

function createSnapshotDiffBaseline(snapshot, options = {}) {
  const fastMode = options.fastMode === true;
  const previousMemoryWords = previousSnapshot?.memoryWords instanceof Map
    ? previousSnapshot.memoryWords
    : new Map();

  return {
    steps: Number(snapshot?.steps) || 0,
    registers: Array.isArray(snapshot.registers)
      ? snapshot.registers.map((register) => ({ ...register }))
      : [],
    memoryWords: fastMode
      ? previousMemoryWords
      : (snapshot.memoryWords instanceof Map ? new Map(snapshot.memoryWords) : new Map())
  };
}

// A snapshot that claims to carry the program but arrives without rows would blank
// the Text Segment even though the engine still holds the assembled program, so the
// engine itself is asked again before anything is rendered.
function withProgramRows(snapshot) {
  if (!snapshot || snapshot.assembled !== true) return snapshot;
  if (snapshot.textRowsIncluded === false) return snapshot;
  if (Array.isArray(snapshot.textRows) && snapshot.textRows.length > 0) return snapshot;
  try {
    const authoritative = engine.getSnapshot();
    if (Array.isArray(authoritative?.textRows) && authoritative.textRows.length > 0) {
      return chooseFresherSnapshot(snapshot, authoritative);
    }
  } catch {
    // Falling back to the delivered snapshot is always safe.
  }
  return snapshot;
}

function syncSnapshot(snapshot, options = {}) {
  snapshot = withProgramRows(snapshot);
  const skipHeavyRender = options.skipHeavyRender === true;
  const noInteraction = options.noInteraction === true;
  const suppressPulse = options.suppressPulse === true;
  const skipToolSync = options.skipToolSync === true;
  const preservePreviousSnapshot = options.preservePreviousSnapshot === true;
  let syncError = null;
  const captureSyncError = (error) => {
    const message = error instanceof Error ? (error.stack || error.message) : String(error);
    if (!syncError) syncError = message;
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error(error);
    }
  };
  const diff = computeSnapshotDiff(snapshot, {
    ...options,
    skipDiff: skipHeavyRender
  });
  const currentPreferences = store.getState().preferences || preferences;

  syncBackstepEstimateFromSnapshot(snapshot);
  syncButtons(snapshot);
  lastControlSyncDebug = {
    source: "syncSnapshot",
    steps: Number(snapshot?.steps) || 0,
    backstepDepth: Number(snapshot?.backstepDepth) || 0,
    canBackstep: hasAvailableBackstep(snapshot)
  };
  updateNoInteractionUiMode();

  if (!skipHeavyRender) {
    try {
      executePane.render(snapshot, {
        changedDataAddresses: diff.changedDataAddresses,
        focusDataAddress: snapshot.lastMemoryWriteAddress,
        disableHighlights: noInteraction,
        disableAutoScroll: noInteraction,
        displayAddressesHex: currentPreferences.displayAddressesHex === true
      });
    } catch (error) {
      captureSyncError(error);
    }
    try {
      registersPane.render(snapshot, diff.changedRegisters, {
        disableHighlights: noInteraction,
        disableAutoScroll: noInteraction,
        displayValuesHex: currentPreferences.displayValuesHex === true,
        incrementalRuntime: options.incrementalRuntime === true
      });
    } catch (error) {
      captureSyncError(error);
    }
  }

  try {
    refs.status.runtimePc.textContent = translateText("PC: {pc}", {
      pc: formatRuntimeAddress(snapshot.pc, snapshot.pcHex, currentPreferences.displayAddressesHex === true)
    });
    refs.status.runtimeSteps.textContent = translateText("steps: {steps}", { steps: snapshot.steps });

    if (!snapshot.assembled) setAssemblyTag("warn", "not assembled");
    else if (snapshot.errors.length) setAssemblyTag("error", "assembly errors");
    else if (snapshot.warnings.length) setAssemblyTag("warn", "assembled with warnings");
    else if (snapshot.halted) setAssemblyTag("warn", "program halted");
    else setAssemblyTag("ok", "assembled");

    if (!suppressPulse && !skipHeavyRender) {
      if (snapshot.textRows.some((row) => row.isCurrent) || diff.changedDataAddresses.size) {
        windowManager.pulse("window-main");
      }
      if (diff.changedRegisters.size) windowManager.pulse("window-registers");
    }
  } catch (error) {
    captureSyncError(error);
  }

  try {
    if (!skipToolSync) toolManager.onSnapshot(snapshot);
    else toolManager.onSnapshot(snapshot, { snapshotOnly: true });
    store.setState({ assembled: snapshot.assembled, halted: snapshot.halted, running: runActive });
  } catch (error) {
    captureSyncError(error);
  }
  try {
    if (!preservePreviousSnapshot) previousSnapshot = createSnapshotDiffBaseline(snapshot, options);
  } catch (error) {
    captureSyncError(error);
  }
  lastControlSyncError = syncError;
  scheduleBackstepButtonRecovery(snapshot);
}

function reportDiagnostics(result, assemblyContext = null) {
  const fallbackFileName = normalizeFilename(assemblyContext?.activeFile?.name || assemblyContext?.sourceName || "");
  if (result.errors?.length) {
    result.errors.forEach((e) => {
      postMarsRaw("{message}\n", {
        message: formatDiagnosticMessage("error", e, fallbackFileName)
      });
    });
  }
  if (result.warnings?.length) {
    result.warnings.forEach((w) => {
      postMarsRaw("{message}\n", {
        message: formatDiagnosticMessage("warning", w, fallbackFileName)
      });
    });
  }
}

function applyPreferences(nextPreferences) {
  const previousLanguage = store.getState().preferences?.language || "en";
  const previousCloudApiBase = cloudApiBase;
  store.setState({ preferences: nextPreferences });
  savePreferences(nextPreferences);
  applyLanguagePreference(nextPreferences.language);
  runtimeSettings.startAtMain = nextPreferences.startAtMain;
  runtimeSettings.delayedBranching = nextPreferences.delayedBranching;
  runtimeSettings.warningsAreErrors = nextPreferences.warningsAreErrors;
  runtimeSettings.assembleOnOpen = nextPreferences.assembleOnOpen;
  runtimeSettings.assembleAll = nextPreferences.assembleAll;
  runtimeSettings.extendedAssembler = nextPreferences.extendedAssembler;
  runtimeSettings.strictMarsCompatibility = nextPreferences.strictMarsCompatibility;
  runtimeSettings.selfModifyingCode = nextPreferences.selfModifyingCode;
  runtimeSettings.popupSyscallInput = nextPreferences.popupSyscallInput;
  runtimeSettings.programArguments = nextPreferences.programArguments;
  runtimeSettings.programArgumentsLine = nextPreferences.programArgumentsText || "";
  runtimeSettings.maxBacksteps = sanitizeMaxBacksteps(nextPreferences.maxBacksteps, runtimeSettings.maxBacksteps);
  runtimeSettings.maxMemoryBytes = memoryGbToBytes(nextPreferences.maxMemoryGb ?? DEFAULT_MEMORY_GB);
  cloudApiBase = resolveCloudApiBase(nextPreferences);

  if (typeof engine.setSettings === "function") {
    engine.setSettings(runtimeSettings);
  }

  if (typeof engine.trimExecutionHistory === "function") {
    engine.trimExecutionHistory();
  } else if (Array.isArray(engine.executionHistory)) {
    const limit = runtimeSettings.maxBacksteps;
    if (limit <= 0) {
      engine.executionHistory.length = 0;
    } else if (engine.executionHistory.length > limit) {
      engine.executionHistory.splice(0, engine.executionHistory.length - limit);
    }
  }
  if (typeof engine.getMemoryUsageBytes === "function") {
    const currentUsage = typeof engine.getAccountedMemoryUsageBytes === "function"
      ? engine.getAccountedMemoryUsageBytes()
      : engine.getMemoryUsageBytes();
    if (Number.isFinite(currentUsage) && currentUsage > runtimeSettings.maxMemoryBytes) {
      postMarsMessage("[warn] Current memory usage exceeds configured limit; new allocations may fail until usage decreases.");
    }
  }

  const selectedMemory = resolveMemoryPreset(nextPreferences);
  const memoryConfigId = memoryPresets[selectedMemory.id] ? selectedMemory.id : (memoryPresets.Default ? "Default" : selectedMemory.id);
  const exceptionHandlerAddress = parseAddressPreference(
    nextPreferences.exceptionHandlerAddress,
    selectedMemory.map.exceptionHandlerAddress ?? DEFAULT_MEMORY_MAP.exceptionHandlerAddress
  );

  const currentMemory = engine.memoryMap || {};
  const memoryChanged =
    activeMemoryConfigId !== memoryConfigId
    || (currentMemory.textBase >>> 0) !== (selectedMemory.map.textBase >>> 0)
    || (currentMemory.dataBase >>> 0) !== (selectedMemory.map.dataBase >>> 0)
    || (currentMemory.heapBase >>> 0) !== (selectedMemory.map.heapBase >>> 0)
    || (currentMemory.stackPointer >>> 0) !== ((selectedMemory.map.stackPointer ?? selectedMemory.map.stackBase) >>> 0)
    || (currentMemory.exceptionHandlerAddress >>> 0) !== (exceptionHandlerAddress >>> 0);

  if (memoryChanged) {
    activeMemoryConfigId = memoryConfigId;
    engine.setMemoryMap({
      ...selectedMemory.map,
      exceptionHandlerAddress
    });
  }

  applyUiPreferences(nextPreferences);
  if (cloudApiBase !== previousCloudApiBase) {
    setCloudSessionState("unknown", null, "");
    void refreshCloudSession({ silent: false });
  } else {
    updateCloudStoreState();
  }
  if ((nextPreferences.language || "en") !== previousLanguage) {
    refs.refreshTranslations?.();
    messagesPane.refreshTranslations?.();
    editor.refreshStatus?.();
    updateRunSpeedLabel();
  }
  if (memoryChanged) previousSnapshot = null;
  if (projectState && typeof projectState === "object") {
    projectState.settings = { ...nextPreferences };
    scheduleProjectPersist({ syncFromEditor: false });
  }
  syncSnapshot(engine.getSnapshot());
}
function stopRunLoop() {
  clearRunTimer();
  runActive = false;
  runStopRequested = false;
  runLastTickAt = 0;
  runStepCarry = 0;
  runLastUiSyncAt = 0;
  clearInputPauseState();
  messagesPane.clearInputRequest();
  syncSnapshot(engine.getSnapshot());
  finishRunBenchmark("interrupted");
}

function terminateRunByUser() {
  const wasExecuting = runActive || runPausedForInput;
  clearRunTimer();
  runActive = false;
  runStopRequested = false;
  runLastTickAt = 0;
  runStepCarry = 0;
  runLastUiSyncAt = 0;
  clearInputPauseState();
  messagesPane.clearInputRequest();

  const result = engine.stop();
  if (result?.ok && wasExecuting) window.WebMarsUsage?.track("run_stopped");
  const snapshot = resolveStableRuntimeSnapshot(result?.snapshot);
  syncSnapshot(snapshot, { force: true });
  postMarsSystemLine("{action}: execution terminated by user.", { action: translateText("Go") });
  messagesPane.selectMarsTab?.();
  finishRunBenchmark("user", { haltReason: "user" });
  return result;
}

function startRunBenchmark(trigger = "go", snapshot = null) {
  if (runBenchmarkSession) finishRunBenchmark("restarted");
  const runtimeSnapshot = snapshot && typeof snapshot === "object" ? snapshot : engine.getSnapshot();
  runBenchmarkSession = benchmarkCollector.start("run", {
    trigger: String(trigger || "go"),
    programName: getCurrentProgramName(),
    startStep: Number(runtimeSnapshot?.steps) || 0
  });
}

function addRunBenchmarkCpu(cpuMs, executedInstructions = 0) {
  if (!runBenchmarkSession) return;
  benchmarkCollector.addCpu(runBenchmarkSession, cpuMs, executedInstructions);
}

function finishRunBenchmark(outcome = "completed", metadata = {}) {
  if (!runBenchmarkSession) return null;
  const session = runBenchmarkSession;
  runBenchmarkSession = null;
  const snapshot = engine.getSnapshot({
    includeTextRows: false,
    includeLabels: false,
    includeDataRows: false,
    includeRegisters: false,
    shareMemoryWords: true
  });
  return benchmarkCollector.finish(session, {
    outcome,
    metadata: {
      ...metadata,
      endStep: Number(snapshot?.steps) || 0
    }
  });
}

function executeRunStepWithRuntimeEvent(engineInstance, captureRuntimeEvent = false) {
  const result = engineInstance.step(
    captureRuntimeEvent ? RUN_STEP_OPTIONS_TRACED : RUN_STEP_OPTIONS_PLAIN
  );
  return {
    result,
    runtimeEvent: captureRuntimeEvent ? (result?.runtimeEvent ?? null) : null
  };
}

function getNextRunLoopDelay(speed, now = performance.now()) {
  if (speed === RUN_SPEED_UNLIMITED || !Number.isFinite(speed) || speed <= 0) {
    return RUN_LOOP_INTERVAL_MS;
  }
  const elapsedSinceTick = runLastTickAt > 0 ? Math.max(0, now - runLastTickAt) : 0;
  const projectedCarry = runStepCarry + ((speed * elapsedSinceTick) / 1000);
  const remainingSteps = Math.max(0, 1 - projectedCarry);
  const delay = Math.ceil((remainingSteps * 1000) / speed);
  return Math.max(1, Math.min(RUN_LOOP_MAX_IDLE_DELAY_MS, delay));
}

function runLoopTick() {
  if (!runActive) return;

  const benchmarkTickStartedAt = performance.now();
  let benchmarkExecutedInstructions = 0;

  const speedIndex = getRunSpeedIndex();
  const speed = RUN_SPEED_TABLE[speedIndex];
  const interactive = speedIndex <= RUN_SPEED_INDEX_INTERACTION_LIMIT;
  const now = performance.now();
  const elapsedMs = runLastTickAt > 0 ? Math.max(1, now - runLastTickAt) : RUN_LOOP_INTERVAL_MS;
  runLastTickAt = now;

  let stepBudget = 0;
  if (speed === RUN_SPEED_UNLIMITED) {
    stepBudget = RUN_LOOP_MAX_BATCH_UNLIMITED;
  } else {
    runStepCarry += (speed * elapsedMs) / 1000;
    stepBudget = Math.floor(runStepCarry);
    if (stepBudget > 0) {
      runStepCarry -= stepBudget;
    }
    stepBudget = Math.min(RUN_LOOP_MAX_BATCH, stepBudget);
  }

  if (stepBudget <= 0) {
    addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, 0);
    scheduleRunLoop(getNextRunLoopDelay(speed));
    return;
  }

  const runOutputMessages = [];
  let waitingForInput = false;
  let deferredDelayMs = 0;
  let stopReason = "";
  let lastStepResult = null;
  const runtimeEventTraceEnabled = typeof toolManager.hasRuntimeEventConsumers === "function"
    && toolManager.hasRuntimeEventConsumers();
  const toolTraceEnabled = runtimeEventTraceEnabled;
  const toolRuntimeEvents = [];
  {
    const loopStart = performance.now();
    const timeBudgetMs = interactive ? RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE : RUN_LOOP_TIME_BUDGET_MS_FAST;
    const cooperativeCheckInterval = interactive
      ? RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE
      : RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST;

    for (let i = 0; i < stepBudget; i += 1) {
      if (runStopRequested) {
        stopReason = "user";
        break;
      }

      let result;
      if (runtimeEventTraceEnabled) {
        const tracedStep = executeRunStepWithRuntimeEvent(engine, true);
        result = tracedStep.result;
        if (tracedStep.runtimeEvent) toolRuntimeEvents.push(tracedStep.runtimeEvent);
      } else {
        result = engine.step(RUN_STEP_OPTIONS_PLAIN);
      }
      lastStepResult = result;
      if (!result.ok) {
        postExecutionError(translateText("Go"), result.message, result.faultGroup, result.faultDetail);
        stopReason = "error";
        runStopRequested = true;
        break;
      }
      if (result.runIo && result.message) {
        runOutputMessages.push({ text: result.message, translate: false });
      }

      if (result.waitingForInput) {
        waitingForInput = true;
        break;
      }

      if (!result.stoppedOnBreakpoint) benchmarkExecutedInstructions += 1;

      incrementBackstepEstimate(1);

      if (interactive) {
        const nowSync = performance.now();
        const shouldSyncNow =
          result.done
          || result.stoppedOnBreakpoint
          || result.waitingForInput
          || ((nowSync - runLastUiSyncAt) >= RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE);
        if (shouldSyncNow) {
          syncSnapshot(engine.getSnapshot({
            includeTextRows: false,
            includeLabels: false,
            shareMemoryWords: true,
            includeDataRows: false
          }), {
            fastMode: true,
            incrementalRuntime: true,
            suppressPulse: true,
            skipToolSync: toolTraceEnabled
          });
          runLastUiSyncAt = nowSync;
        }
      }

      if (result.stoppedOnBreakpoint) {
        stopReason = "breakpoint";
        runStopRequested = true;
        break;
      }

      if (result.done) {
        stopReason = result.exception ? "exception" : "normal";
        runStopRequested = true;
        break;
      }

      if (result.sleepMs > 0) {
        deferredDelayMs = Math.max(deferredDelayMs, result.sleepMs | 0);
        break;
      }

      if (((i + 1) % cooperativeCheckInterval) === 0 && (performance.now() - loopStart) >= timeBudgetMs) {
        break;
      }
    }
  }

  if (toolRuntimeEvents.length && typeof toolManager.onRuntimeEventBatch === "function") {
    toolManager.onRuntimeEventBatch(toolRuntimeEvents);
  }
  flushRunOutputMessages(runOutputMessages);

  if (waitingForInput) {
    window.WebMarsUsage?.track("feature_use", "input_wait");
    markPausedForInput(true);
    messagesPane.focusRunInput();
    addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, benchmarkExecutedInstructions);
    finishRunBenchmark("input");
    return;
  }

  if (runStopRequested) {
    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runLastTickAt = 0;
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    clearInputPauseState();
    syncSnapshot(engine.getSnapshot(), { force: true });
    if (stopReason === "user") {
      window.WebMarsUsage?.track("run_stopped");
      postMarsSystemLine("{action}: execution terminated by user.", { action: translateText("Go") });
      messagesPane.selectMarsTab?.();
    } else if (stopReason === "breakpoint") {
      window.WebMarsUsage?.track("feature_use", "breakpoint");
      postMarsSystemLine("{action}: execution paused at breakpoint: {name}", {
        action: translateText("Go"),
        name: getCurrentProgramName()
      });
      messagesPane.selectMarsTab?.();
    } else if (stopReason === "exception") {
      postExecutionError(translateText("Go"), lastStepResult?.message, lastStepResult?.faultGroup, lastStepResult?.faultDetail);
    } else if (stopReason === "normal") {
      postExecutionSuccess(translateText("Go"), lastStepResult?.haltReason);
    }
    addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, benchmarkExecutedInstructions);
    finishRunBenchmark(stopReason || "stopped", {
      haltReason: String(lastStepResult?.haltReason || "")
    });
    return;
  }

  if (!interactive) {
    const nowSync = performance.now();
    if ((nowSync - runLastUiSyncAt) >= RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION) {
      syncSnapshot(engine.getSnapshot({
        includeTextRows: false,
        includeLabels: false,
        includeDataRows: false,
        includeRegisters: false,
        shareMemoryWords: true
      }), {
        skipHeavyRender: true,
        fastMode: true,
        suppressPulse: true,
        noInteraction: true,
        preservePreviousSnapshot: true,
        skipToolSync: toolTraceEnabled
      });
      runLastUiSyncAt = nowSync;
    }
  }
  addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, benchmarkExecutedInstructions);
  if (deferredDelayMs > 0) {
    scheduleRunLoop(deferredDelayMs);
  } else if (speed === RUN_SPEED_UNLIMITED) {
    scheduleRunLoop(0, true);
  } else {
    scheduleRunLoop(getNextRunLoopDelay(speed));
  }
}
function togglePreference(key, label) {
  const current = store.getState().preferences;
  const next = { ...current, [key]: !current[key] };
  applyPreferences(next);
  postMarsMessage("Setting updated: {label} = {value}.", {
    label: translateText(label),
    value: next[key]
  });
}

function updatePreferencesPatch(patch, successMessage = "") {
  const current = store.getState().preferences;
  const next = { ...current, ...patch };
  applyPreferences(next);
  if (successMessage) postMarsMessage(successMessage);
}

async function openLanguagePreferencesDialog() {
  const current = store.getState().preferences;
  const languages = getAvailableLanguages();
  const menu = languages
    .map((language, index) => `${index + 1}: ${describeLanguageOption(language)}`)
    .join("\n");
  const raw = await requestTextDialog(
    "Language",
    translateText("Language\n{menu}\n\nChoose language number or code", { menu }),
    current.language || "en"
  );
  if (raw == null) return;

  const trimmed = raw.trim();
  let selected = languages.find((language) => language.toLowerCase() === trimmed.toLowerCase()) || "";
  if (!selected) {
    const numeric = Number.parseInt(trimmed, 10);
    if (Number.isFinite(numeric) && numeric >= 1 && numeric <= languages.length) {
      selected = languages[numeric - 1];
    }
  }

  if (!selected) {
    postMarsMessage("[warn] Unknown language.");
    return;
  }

  updatePreferencesPatch({ language: selected }, translateText("Language updated: {language}.", { language: selected }));
}

async function requestTextDialog(title, message, defaultValue = "", options = {}) {
  const result = await runDialogPrompt({
    title: translateText(title),
    message: translateText(message),
    defaultValue,
    confirmLabel: translateText(options.confirmLabel || "OK"),
    cancelLabel: translateText(options.cancelLabel || "Cancel"),
    placeholder: translateText(options.placeholder || "")
  }, {
    windowIdPrefix: "window-dialog-system"
  });
  if (!result?.ok) return null;
  return String(result.value ?? "");
}

async function requestConfirmDialog(title, message, options = {}) {
  return runDialogConfirm({
    title: translateText(title),
    message: translateText(message),
    confirmLabel: translateText(options.confirmLabel || "OK"),
    cancelLabel: translateText(options.cancelLabel || "Cancel")
  }, {
    windowIdPrefix: "window-dialog-system"
  });
}

function parseBooleanPreferenceToken(value, fallback = false) {
  if (typeof value === "boolean") return value;
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["1", "true", "yes", "y", "sim", "s", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "nao", "não", "off"].includes(normalized)) return false;
  return fallback;
}

const THEME_OPTION_LABELS = {
  system: "System",
  light: "Light",
  dark: "Dark"
};

// Endonyms, never translated: someone stranded in a language they cannot read
// has to recognize their own on sight. The code stays visible as the anchor.
const LANGUAGE_ENDONYMS = {
  en: "English",
  es: "Español",
  pt: "Português",
  zh: "简体中文",
  hi: "हिन्दी",
  ar: "العربية",
  fr: "Français",
  bn: "বাংলা",
  ru: "Русский",
  id: "Bahasa Indonesia",
  de: "Deutsch",
  ja: "日本語",
  ko: "한국어",
  tr: "Türkçe",
  vi: "Tiếng Việt",
  ur: "اردو",
  it: "Italiano",
  pl: "Polski",
  fa: "فارسی",
  th: "ไทย"
};

function describeLanguageOption(language) {
  const code = String(language || "").trim();
  const endonym = LANGUAGE_ENDONYMS[code.toLowerCase()];
  return endonym ? `${endonym} (${code})` : code;
}

async function openInterfacePreferencesPanel() {
  const current = store.getState().preferences;
  const languages = getAvailableLanguages();
  const themes = getAvailableThemes();
  const result = await runDialogForm({
    title: translateText("Interface Preferences"),
    confirmLabel: translateText("Apply"),
    cancelLabel: translateText("Cancel"),
    width: "660px",
    layout: "columns",
    sections: [
      {
        title: translateText("Appearance"),
        layout: "table",
        fields: [
          {
            name: "theme",
            label: translateText("Theme"),
            type: "select",
            value: sanitizeTheme(current.theme),
            options: themes.map((theme) => ({
              value: theme,
              label: translateText(THEME_OPTION_LABELS[theme] || theme)
            }))
          },
          {
            name: "language",
            label: translateText("Language"),
            type: "select",
            value: current.language || "en",
            options: languages.map((language) => ({ value: language, label: describeLanguageOption(language) }))
          }
        ]
      },
      {
        title: translateText("Layout"),
        layout: "table",
        fields: [
          {
            name: "menuPosition",
            label: translateText("Menu position"),
            type: "select",
            value: (String(current.menuPosition || "top").trim().toLowerCase() === "bottom") ? "bottom" : "top",
            options: [
              { value: "top", label: translateText("Top") },
              { value: "bottom", label: translateText("Bottom") }
            ]
          },
          {
            name: "showBenchmarkPanel",
            label: translateText("Show performance benchmarks"),
            type: "checkbox",
            value: current.showBenchmarkPanel === true
          }
        ]
      },
      {
        title: translateText("Editor"),
        layout: "table",
        fields: [
          {
            name: "editorFontSize",
            label: translateText("Editor font size"),
            type: "number",
            min: 9,
            max: 22,
            step: 1,
            value: String(current.editorFontSize ?? 12)
          },
          {
            name: "editorLineHeight",
            label: translateText("Editor line height"),
            type: "number",
            min: 1,
            max: 2.2,
            step: 0.05,
            value: String(current.editorLineHeight ?? 1.25)
          },
          {
            name: "editorAutoIndent",
            label: translateText("Auto-indent on Enter"),
            type: "checkbox",
            value: current.editorAutoIndent !== false
          }
        ]
      },
      {
        title: translateText("Highlighting"),
        layout: "table",
        fields: [
          {
            name: "highlightTextUpdates",
            label: translateText("Highlight text updates"),
            type: "checkbox",
            value: current.highlightTextUpdates === true
          },
          {
            name: "highlightDataUpdates",
            label: translateText("Highlight data updates"),
            type: "checkbox",
            value: current.highlightDataUpdates === true
          },
          {
            name: "highlightRegisterUpdates",
            label: translateText("Highlight register updates"),
            type: "checkbox",
            value: current.highlightRegisterUpdates === true
          }
        ]
      }
    ]
  }, {
    windowIdPrefix: "window-interface-preferences",
    left: "120px",
    top: "90px"
  });
  if (!result?.ok) return;

  const values = result.value || {};
  const selectedLanguage = languages.includes(String(values.language || "").trim())
    ? String(values.language || "").trim()
    : (current.language || "en");
  const parsedFont = Number(values.editorFontSize);
  const parsedLineHeight = Number(values.editorLineHeight);
  const parsedMenuPosition = String(values.menuPosition || current.menuPosition || "top").trim().toLowerCase() === "bottom"
    ? "bottom"
    : "top";
  if (!Number.isFinite(parsedFont) || !Number.isFinite(parsedLineHeight)) {
    postMarsMessage("[warn] Invalid editor preferences.");
    return;
  }

  updatePreferencesPatch({
    language: selectedLanguage,
    theme: sanitizeTheme(values.theme, current.theme),
    menuPosition: parsedMenuPosition,
    showBenchmarkPanel: parseBooleanPreferenceToken(values.showBenchmarkPanel, current.showBenchmarkPanel),
    editorFontSize: Math.max(9, Math.min(22, parsedFont)),
    editorLineHeight: Math.max(1, Math.min(2.2, parsedLineHeight)),
    editorAutoIndent: parseBooleanPreferenceToken(values.editorAutoIndent, current.editorAutoIndent !== false),
    highlightTextUpdates: parseBooleanPreferenceToken(values.highlightTextUpdates, current.highlightTextUpdates),
    highlightDataUpdates: parseBooleanPreferenceToken(values.highlightDataUpdates, current.highlightDataUpdates),
    highlightRegisterUpdates: parseBooleanPreferenceToken(values.highlightRegisterUpdates, current.highlightRegisterUpdates)
  }, "Interface preferences updated.");
}

function resolveRuntimeMemoryPreferenceSelection(values = {}, context = {}) {
  const ids = Array.isArray(context.ids) ? context.ids : [];
  const activeConfigId = String(context.activeConfigId || "Default");
  const selectedId = ids.includes(String(values.memoryConfiguration || "").trim())
    ? String(values.memoryConfiguration || "").trim()
    : activeConfigId;
  const defaultMemoryMap = (context.defaultMemoryMap && typeof context.defaultMemoryMap === "object")
    ? context.defaultMemoryMap
    : {};
  const presets = (context.presets && typeof context.presets === "object")
    ? context.presets
    : {};
  const selectedMap = { ...defaultMemoryMap, ...(presets[selectedId] || {}) };
  const originalExceptionText = String(context.originalExceptionText || "").trim();
  const exceptionRaw = String(values.exceptionHandlerAddress || "").trim();
  const memoryChanged = selectedId !== activeConfigId;
  const shouldUsePresetException = memoryChanged && (!exceptionRaw || exceptionRaw === originalExceptionText);
  const exceptionSource = shouldUsePresetException
    ? toHex(selectedMap.exceptionHandlerAddress ?? defaultMemoryMap.exceptionHandlerAddress ?? 0)
    : (exceptionRaw || originalExceptionText);

  return {
    selectedId,
    selectedMap,
    exceptionSource
  };
}

function validateRuntimeMemoryDialogSelection(values, dialog, context = {}) {
  const selection = resolveRuntimeMemoryPreferenceSelection(values, context);
  if (isValidAddressPreference(selection.exceptionSource)) return null;

  const warning = "Exception handler address must be a 32-bit decimal or hexadecimal address.";
  dialog?.setMessage?.(translateText(warning), "error");
  postMarsMessage(`[warn] ${warning}`);
  return { close: false };
}

async function openRuntimeMemoryPreferencesPanel() {
  const ids = Object.keys(memoryPresets);
  if (!ids.length) {
    postMarsMessage("[warn] No memory presets available.");
    return;
  }

  const current = store.getState().preferences;
  const defaultMemoryGb = sanitizeMemoryGb(current.maxMemoryGb, DEFAULT_MEMORY_GB);
  const defaultBacksteps = sanitizeMaxBacksteps(current.maxBacksteps, DEFAULT_MAX_BACKSTEPS);
  const runtimeMemoryMap = (engine.memoryMap && typeof engine.memoryMap === "object")
    ? engine.memoryMap
    : (initialMemoryMap && typeof initialMemoryMap === "object" ? initialMemoryMap : DEFAULT_MEMORY_MAP);
  const fallbackAddress = parseAddressPreference(
    current.exceptionHandlerAddress,
    runtimeMemoryMap.exceptionHandlerAddress ?? DEFAULT_MEMORY_MAP.exceptionHandlerAddress
  );
  const originalExceptionText = current.exceptionHandlerAddress || toHex(fallbackAddress);
  const selectionContext = {
    ids,
    activeConfigId: activeMemoryConfigId || "Default",
    originalExceptionText,
    presets: memoryPresets,
    defaultMemoryMap: DEFAULT_MEMORY_MAP
  };
  const result = await runDialogForm({
    title: translateText("Runtime & Memory Preferences"),
    confirmLabel: translateText("Apply"),
    cancelLabel: translateText("Cancel"),
    width: "540px",
    sections: [
      {
        title: translateText("Memory Configuration"),
        layout: "table",
        fields: [
          {
            name: "exceptionHandlerAddress",
            label: translateText("Exception handler address"),
            type: "text",
            value: originalExceptionText
          },
          {
            name: "memoryConfiguration",
            label: translateText("Memory configuration"),
            type: "select",
            value: activeMemoryConfigId || "Default",
            options: ids.map((id) => ({
              value: id,
              label: memoryPresets[id].label || id
            }))
          }
        ]
      },
      {
        title: translateText("Memory Limits"),
        layout: "table",
        fields: [
          {
            name: "maxMemoryGb",
            label: translateText("Maximum memory (GB)"),
            type: "number",
            min: MIN_MEMORY_GB,
            max: MAX_MEMORY_GB,
            step: 0.25,
            value: String(defaultMemoryGb)
          },
          {
            name: "maxBacksteps",
            label: translateText("Maximum backsteps"),
            type: "number",
            min: MIN_MAX_BACKSTEPS,
            max: MAX_MAX_BACKSTEPS,
            step: 1,
            value: String(defaultBacksteps)
          }
        ]
      }
    ],
    beforeResolve: (values, dialog) => validateRuntimeMemoryDialogSelection(values, dialog, selectionContext)
  }, {
    windowIdPrefix: "window-runtime-memory-preferences",
    left: "210px",
    top: "130px"
  });
  if (!result?.ok) return;

  const values = result.value || {};
  const {
    selectedId,
    selectedMap,
    exceptionSource
  } = resolveRuntimeMemoryPreferenceSelection(values, selectionContext);
  if (!isValidAddressPreference(exceptionSource)) {
    postMarsMessage("[warn] Exception handler address must be a 32-bit decimal or hexadecimal address.");
    return;
  }
  const parsedException = parseAddressPreference(
    exceptionSource,
    selectedMap.exceptionHandlerAddress ?? fallbackAddress
  );
  const parsedMemoryGb = sanitizeMemoryGb(values.maxMemoryGb, defaultMemoryGb);
  const parsedBacksteps = sanitizeMaxBacksteps(values.maxBacksteps, defaultBacksteps);
  updatePreferencesPatch({
    exceptionHandlerAddress: toHex(parsedException),
    memoryConfiguration: selectedId,
    maxMemoryGb: parsedMemoryGb,
    maxBacksteps: parsedBacksteps
  }, "Runtime and memory preferences updated.");
}

function normalizeMiniCSubsetPreferenceToken(value) {
  const raw = String(value || "C1-NATIVE").trim().toUpperCase();
  if (!raw) return "C1-NATIVE";
  if (raw === "C0-S1-") return "C0-S1";
  if (raw === "C0-S2-") return "C0-S2";
  if (raw === "C0-S3-") return "C0-S3";
  if (raw === "C0-S4-") return "C0-S4";
  if (raw === "C1" || raw === "C1-" || raw === "C1-NATIVE-" || raw === "C1/NATIVE" || raw === "C1_NATIVE") {
    return "C1-NATIVE";
  }
  return raw;
}

function isMiniCNativeSubset(value) {
  return normalizeMiniCSubsetPreferenceToken(value) === "C1-NATIVE";
}

async function openMiniCCompilerPreferencesPanel() {
  const current = store.getState().preferences || preferences;
  const currentSubsetToken = normalizeMiniCSubsetPreferenceToken(current.miniCSubset || "C1-NATIVE");
  const result = await runDialogForm({
    title: translateText("Mini-C Compiler Preferences"),
    confirmLabel: translateText("Apply"),
    cancelLabel: translateText("Cancel"),
    width: "560px",
    sections: [
      {
        title: translateText("Compilation Target"),
        fields: [
          {
            name: "miniCTargetAbi",
            label: translateText("Target ABI"),
            type: "select",
            value: String(current.miniCTargetAbi || "o32").toLowerCase(),
            options: [
              { value: "o32", label: translateText("MIPS O32 (recommended)") }
            ]
          },
          {
            name: "miniCSubset",
            label: translateText("Subset profile"),
            type: "select",
            value: currentSubsetToken,
            options: [
              { value: "C0-S0", label: translateText("C0-S0 (phase 2 baseline)") },
              { value: "C0-S1", label: translateText("C0-S1 (S0 + dialogs/files/includes)") },
              { value: "C0-S2", label: translateText("C0-S2 (loop control profile)") },
              { value: "C0-S3", label: translateText("C0-S3 (array-centric profile)") },
              { value: "C0-S4", label: translateText("C0-S4 (full academic C0 layer)") },
              { value: "C1-NATIVE", label: translateText("C1/native (byte-addressed char*, argv, native string helpers)") }
            ]
          }
        ]
      },
      {
        title: translateText("Output"),
        fields: [
          {
            name: "miniCOpenOutputWindow",
            label: translateText("Open Mini-C output window after compile"),
            type: "checkbox",
            value: current.miniCOpenOutputWindow !== false
          },
          {
            name: "miniCEmitScaffoldingComments",
            label: translateText("Emit scaffold comments in generated ASM"),
            type: "checkbox",
            value: current.miniCEmitScaffoldingComments !== false
          }
        ]
      }
    ]
  }, {
    windowIdPrefix: "window-mini-c-preferences",
    left: "210px",
    top: "120px"
  });
  if (!result?.ok) return;

  const values = result.value || {};
  const nextTargetAbi = String(values.miniCTargetAbi || "o32").toLowerCase() === "o32" ? "o32" : "o32";
  const nextSubset = normalizeMiniCSubsetPreferenceToken(values.miniCSubset || "C1-NATIVE");
  updatePreferencesPatch({
    miniCTargetAbi: nextTargetAbi,
    miniCSubset: nextSubset,
    miniCOpenOutputWindow: parseBooleanPreferenceToken(values.miniCOpenOutputWindow, current.miniCOpenOutputWindow !== false),
    miniCEmitScaffoldingComments: parseBooleanPreferenceToken(values.miniCEmitScaffoldingComments, current.miniCEmitScaffoldingComments !== false)
  }, "Mini-C compiler preferences updated.");
}

function normalizeLanguageCode(language) {
  return String(language || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
}

function expandLanguageVariants(language) {
  const normalized = normalizeLanguageCode(language);
  if (!normalized) return [];
  const base = normalized.split("-")[0];
  return normalized === base ? [normalized] : [normalized, base];
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  values.forEach((value) => {
    const normalized = String(value || "").trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    out.push(normalized);
  });
  return out;
}

function normalizeExampleLanguageList(value) {
  if (!Array.isArray(value)) return [];
  return uniqueStrings(value.flatMap((entry) => expandLanguageVariants(entry)));
}

function normalizeExampleRelativePath(path) {
  const normalized = String(path || "").trim().replace(/\\/g, "/");
  if (!normalized) return "";
  if (normalized.startsWith("./examples/")) return normalized.slice("./examples/".length);
  if (normalized.startsWith("examples/")) return normalized.slice("examples/".length);
  if (normalized.startsWith("/examples/")) return normalized.slice("/examples/".length);
  return normalized.replace(/^\.?\//, "");
}

function toExampleResourcePath(path) {
  const normalized = normalizeExampleRelativePath(path);
  return normalized ? `./examples/${normalized}` : "./examples/";
}

function getExampleFileName(path) {
  const normalized = normalizeExampleRelativePath(path);
  return normalized.split("/").pop() || normalized || "example.asm";
}

function normalizeExampleFileEntry(entry, fallbackPath) {
  if (typeof entry === "string") {
    const relativePath = normalizeExampleRelativePath(entry);
    if (!relativePath) return null;
    return {
      path: relativePath,
      name: relativePath,
      main: false,
      shared: false
    };
  }
  if (!entry || typeof entry !== "object") return null;
  const rawPath = String(entry.path || entry.file || entry.name || fallbackPath || "").trim();
  const relativePath = normalizeExampleRelativePath(rawPath);
  if (!relativePath) return null;
  const displayName = String(entry.name || relativePath).trim() || relativePath;
  return {
    path: relativePath,
    name: displayName,
    main: entry.main === true,
    // Language-neutral include: never looked for under a language folder.
    shared: entry.shared === true
  };
}

function normalizeExampleFiles(entry, fallbackPath) {
  const entries = Array.isArray(entry?.files) && entry.files.length
    ? entry.files
    : [fallbackPath];
  const files = entries
    .map((fileEntry) => normalizeExampleFileEntry(fileEntry, fallbackPath))
    .filter(Boolean);
  if (!files.length) return [];
  if (!files.some((file) => file.main)) {
    files[0] = { ...files[0], main: true };
  }
  return files;
}

function getCurrentExampleLanguage() {
  const i18n = getI18nApi();
  return normalizeLanguageCode(i18n?.getLanguage?.() || preferences.language || DEFAULT_EXAMPLE_LANGUAGE) || DEFAULT_EXAMPLE_LANGUAGE;
}

function buildExampleLanguageOrder(example) {
  const i18n = getI18nApi();
  const current = getCurrentExampleLanguage();
  const fallback = normalizeLanguageCode(i18n?.getFallbackLanguage?.() || exampleManifestState.defaultLanguage || DEFAULT_EXAMPLE_LANGUAGE);
  const manifestLanguages = normalizeExampleLanguageList(exampleManifestState.languages);
  const exampleLanguages = normalizeExampleLanguageList(example?.languages);
  const appLanguages = getAvailableLanguages().flatMap((language) => expandLanguageVariants(language));
  return uniqueStrings([
    ...expandLanguageVariants(current),
    ...expandLanguageVariants(fallback),
    ...expandLanguageVariants(exampleManifestState.defaultLanguage),
    DEFAULT_EXAMPLE_LANGUAGE,
    ...exampleLanguages,
    ...manifestLanguages,
    ...appLanguages
  ]);
}

function buildExampleVariantCacheKey(example) {
  return `${example?.id || example?.path || example?.label || "example"}::${getCurrentExampleLanguage()}`;
}

function getExampleDisplayLabel(example) {
  const title = translateText(example.label || example.id);
  return example.minSubset ? `${title} · ${example.minSubset}` : title;
}

const sharedExampleCommentCatalogs = new Map();

async function loadSharedExampleComments(language) {
  if (!language || language === DEFAULT_EXAMPLE_LANGUAGE) return null;
  if (sharedExampleCommentCatalogs.has(language)) return sharedExampleCommentCatalogs.get(language);
  try {
    const catalog = JSON.parse(await loadTextResource(`./examples/${language}/shared-comments.json`));
    sharedExampleCommentCatalogs.set(language, catalog);
    return catalog;
  } catch {
    return null;
  }
}

function localizeSharedAssembly(source, catalog) {
  return source.replace(/[^\r\n]+/g, (line) => {
    // Follow the assembler's quote rules so a "#" inside a string stays data.
    const code = stripComment(line);
    if (code.length === line.length) return line;
    const comment = line.slice(code.length + 1);
    const original = comment.trim();
    if (!Object.hasOwn(catalog, original)) return line;
    const translation = catalog[original];
    if (typeof translation !== "string" || /[\r\n]/.test(translation)) return line;
    return `${code}#${comment.match(/^\s*/)[0]}${translation}`;
  });
}

async function loadExampleVariant(example, language) {
  const files = Array.isArray(example?.files) ? example.files : [];
  const sharedComments = files.some((file) => file.shared === true)
    ? await loadSharedExampleComments(language) : null;
  const loadedFiles = [];
  for (const file of files) {
    const logicalPath = normalizeExampleRelativePath(file.path);
    const sharedPath = toExampleResourcePath(file.path);
    // A file the manifest marks as shared has no localized copy anywhere, so
    // asking for one is a guaranteed 404.
    let candidatePath = language && file.shared !== true
      ? `./examples/${language}/${logicalPath}`
      : sharedPath;
    let source;
    try {
      source = await loadTextResource(candidatePath);
    } catch (error) {
      // A shared include with no localized copy must not discard the whole
      // localized variant: MARS-OS keeps its translated shell and takes the
      // language-neutral kernel from the root.
      if (!language || candidatePath === sharedPath) throw error;
      candidatePath = sharedPath;
      source = await loadTextResource(candidatePath);
    }
    if (sharedComments && file.shared === true && /\.(?:asm|s)$/i.test(logicalPath)) {
      source = localizeSharedAssembly(source, sharedComments);
    }
    loadedFiles.push({
      path: candidatePath,
      source,
      logicalPath: normalizeExampleRelativePath(file.path),
      name: String(file.name || normalizeExampleRelativePath(file.path)).trim() || normalizeExampleRelativePath(file.path) || getExampleFileName(file.path),
      main: file.main === true
    });
  }
  return {
    language: language || null,
    files: loadedFiles
  };
}

async function loadLocalizedExample(example) {
  const cacheKey = buildExampleVariantCacheKey(example);
  const cached = exampleVariantCache.get(cacheKey);
  if (cached) {
    try {
      return await loadExampleVariant(example, cached.language);
    } catch {
      exampleVariantCache.delete(cacheKey);
    }
  }

  const attempted = [];
  // Only entries that declare a localized copy are probed per language. Without
  // this, every shared example fired one 404 per language before falling back
  // to the root file it was always going to use.
  const languages = normalizeExampleLanguageList(example?.languages).length
    ? buildExampleLanguageOrder(example)
    : [];
  for (const language of languages) {
    try {
      const variant = await loadExampleVariant(example, language);
      exampleVariantCache.set(cacheKey, { language });
      return variant;
    } catch (error) {
      attempted.push(error);
    }
  }

  try {
    const legacyVariant = await loadExampleVariant(example, null);
    exampleVariantCache.set(cacheKey, { language: null });
    return legacyVariant;
  } catch (error) {
    attempted.push(error);
  }

  throw attempted[attempted.length - 1] || new Error(translateText("Failed to load file."));
}

function normalizeExampleEntry(entry) {
  if (!entry) return null;
  if (typeof entry === "string") {
    const fileName = entry.trim();
    if (!fileName) return null;
    const relativePath = normalizeExampleRelativePath(fileName);
    return {
      label: fileName,
      path: toExampleResourcePath(relativePath),
      relativePath,
      category: DEFAULT_EXAMPLE_CATEGORY,
      minSubset: "",
      languages: [],
      files: normalizeExampleFiles({}, relativePath),
      id: relativePath || fileName
    };
  }
  if (typeof entry !== "object") return null;
  const rawPath = String(entry.path || entry.file || entry.name || "").trim();
  if (!rawPath) return null;
  const relativePath = normalizeExampleRelativePath(rawPath);
  const path = toExampleResourcePath(relativePath);
  const label = String(entry.label || entry.name || rawPath).trim() || (path.split("/").pop() || path);
  const category = String(entry.category || DEFAULT_EXAMPLE_CATEGORY).trim() || DEFAULT_EXAMPLE_CATEGORY;
  const minSubset = String(entry.minSubset || "").trim().toUpperCase();
  const languages = normalizeExampleLanguageList(entry.languages);
  const files = normalizeExampleFiles(entry, relativePath);
  return {
    label,
    path,
    relativePath,
    category,
    minSubset,
    languages,
    files,
    id: String(entry.id || relativePath || label).trim() || relativePath || label
  };
}

const runtimeExampleFiles = EXAMPLE_FILES
  .map((entry) => normalizeExampleEntry(entry))
  .filter(Boolean);
let stableExampleRegistryEntries = [];

function mergeExampleEntries(entries) {
  entries.forEach((entry) => {
    const normalized = normalizeExampleEntry(entry);
    if (!normalized) return;
    const existingIndex = runtimeExampleFiles.findIndex((example) => example.path === normalized.path);
    if (existingIndex >= 0) {
      runtimeExampleFiles[existingIndex] = {
        ...runtimeExampleFiles[existingIndex],
        ...normalized
      };
      return;
    }
    runtimeExampleFiles.push(normalized);
  });
}

async function discoverExampleFiles() {
  try {
    const text = await loadStartupTextResource("./examples/examples.json");
    const manifest = JSON.parse(text);
    if (manifest && typeof manifest === "object" && !Array.isArray(manifest)) {
      const defaultLanguage = normalizeLanguageCode(manifest.defaultLanguage);
      if (defaultLanguage) exampleManifestState.defaultLanguage = defaultLanguage;
      const languages = normalizeExampleLanguageList(manifest.languages);
      exampleManifestState.languages = uniqueStrings([
        exampleManifestState.defaultLanguage || DEFAULT_EXAMPLE_LANGUAGE,
        ...languages
      ]);
    }
    const entries = Array.isArray(manifest)
      ? manifest
      : (Array.isArray(manifest?.examples) ? manifest.examples : []);
    if (entries.length) {
      mergeExampleEntries(entries);
    }
  } catch {
    // Optional manifest file.
  }
  try {
    const registryText = await loadStartupTextResource("./examples/stable-ids.json");
    stableExampleRegistryEntries = publicLibraryModule.normalizeExampleRegistry(JSON.parse(registryText));
  } catch {
    // The registry was introduced after the examples manifest. Existing
    // deployments without it can still open active examples from that manifest.
    stableExampleRegistryEntries = [];
  }
}

const exampleManifestReady = discoverExampleFiles();
const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = "";
fileInput.multiple = true;
fileInput.hidden = true;
document.body.appendChild(fileInput);

function normalizeDiskImportPath(pathValue, fallbackName = "untitled") {
  const raw = String(pathValue || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
  return raw || fallbackName;
}

async function loadProjectDescriptorFromFile(file) {
  try {
    const maxBytes = 8 * 1024 * 1024;
    if (Number.isFinite(file?.size) && file.size > maxBytes) return null;
    const descriptorText = await file.text();
    if (new TextEncoder().encode(descriptorText).length > maxBytes) return null;
    const parsed = JSON.parse(descriptorText);
    window.WebMarsProjectManager.validateImportedProject(parsed, { allowLegacyFiles: true });
    return normalizeProjectData(parsed);
  } catch {
    return null;
  }
}

function prepareDiskImportedProject(project) {
  const existing = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  const renamed = Boolean(findProjectInLibrary(project.rootPath));
  const name = renamed ? resolveUniqueProjectName(String(project.rootPath).replace(/\.p$/i, "")) : project.name;
  const rootPath = renamed ? normalizeProjectRootPath("", name) : project.rootPath;
  const idAlreadyUsed = existing.some((item) => item.id && item.id === project.id);
  return {
    project: normalizeProjectData({ ...project, id: idAlreadyUsed ? "" : project.id, name, rootPath }),
    renamed
  };
}

async function readSourceFileFromDisk(file) {
  const sourceName = normalizeDiskImportPath(file?.name, "untitled");
  if (!isSupportedProjectFilePath(sourceName)) {
    return {
      ok: false,
      reason: "unsupported",
      path: sourceName
    };
  }
  let content = "";
  try {
    content = await file.text();
  } catch {
    return {
      ok: false,
      reason: "corrupted",
      path: sourceName
    };
  }
  const classification = classifyProjectFileContent(sourceName, content);
  if (!classification.ok) {
    return {
      ok: false,
      reason: classification.reason,
      path: sourceName
    };
  }
  return {
    ok: true,
    path: normalizeFilename(sourceName),
    source: content
  };
}

function buildAssemblyContext(options = {}) {
  const files = editor.getFiles();
  const activeByEditor = editor.getActiveFile() || files[0] || null;
  const normalizeAssemblyPath = (name) => String(name || "").replace(/\\/g, "/");
  const normalizeAssemblyKey = (name) => normalizeAssemblyPath(name).trim().toLowerCase();
  const getDirectoryName = (name) => {
    const normalized = normalizeAssemblyPath(name);
    const cut = normalized.lastIndexOf("/");
    return cut >= 0 ? normalized.slice(0, cut) : "";
  };
  const preferredFileId = String(options.preferredFileId || "").trim();
  const preferredSourceName = String(options.preferredSourceName || "").trim();
  let active = activeByEditor;
  if (preferredFileId) {
    active = files.find((file) => String(file?.id || "") === preferredFileId) || active;
  }
  if (preferredSourceName) {
    const preferredKey = normalizeAssemblyKey(preferredSourceName);
    active = files.find((file) => normalizeAssemblyKey(file?.name || "") === preferredKey) || active;
  }
  if (!active || !isAssemblySourceFile(active.name)) return null;
  const activeDirectory = getDirectoryName(active.name);
  const assemblyFiles = runtimeSettings.assembleAll
    ? files.filter((file) => (
        isAssemblySourceFile(file?.name || "")
        && getDirectoryName(file.name) === activeDirectory
      ))
    : [active];
  if (!assemblyFiles.length) return null;
  const includeMap = new Map();
  files.forEach((file) => {
    includeMap.set(file.name, file.source);
  });
  engine.setSourceFiles(includeMap);

  if (runtimeSettings.assembleAll) {
    const mergedSource = assemblyFiles
      .map((file) => `# -- file: ${file.name}\n${file.source}`)
      .join("\n\n");
    return {
      source: mergedSource,
      sourceName: active.name,
      includeMap,
      fileCount: assemblyFiles.length,
      activeFile: active,
      sourceFiles: assemblyFiles.map((file) => ({ ...file }))
    };
  }

  return {
    source: active.source,
    sourceName: active.name,
    includeMap,
    fileCount: 1,
    activeFile: active,
    sourceFiles: [{ ...active }]
  };
}

function measureUsageOperation(stage, operation) {
  const startedAt = performance.now();
  let succeeded = false;
  try {
    const result = operation();
    succeeded = result?.ok === true;
    return result;
  } finally {
    const elapsed = performance.now() - startedAt;
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= 120000) {
      window.WebMarsUsage?.trackOperationTime?.(`${stage}_${succeeded ? "ok" : "error"}`, Math.round(elapsed));
    }
  }
}

function trackOperationErrors(details) {
  for (const detail of new Set(details)) window.WebMarsUsage?.track("operation_error", detail);
}

function runBenchmarkedAssembly(assemblyContext, trigger = "assemble") {
  const result = benchmarkCollector.measure("assemble", () => measureUsageOperation("assemble", () => engine.assemble(assemblyContext.source, {
    sourceName: assemblyContext.sourceName,
    includeMap: assemblyContext.includeMap,
    programArgumentsEnabled: runtimeSettings.programArguments,
    programArguments: runtimeSettings.programArgumentsLine
  })), {
    trigger: String(trigger || "assemble"),
    sourceName: String(assemblyContext.sourceName || ""),
    sourceCharacters: String(assemblyContext.source || "").length,
    fileCount: Number(assemblyContext.fileCount) || 1
  });
  window.WebMarsFeedback?.outcome("assemble", result?.ok ? null : result?.errors?.map(error => [error.line, error.message]) || "assemble_error");
  window.WebMarsUsage?.track(result?.ok ? "assemble_success" : "assemble_error");
  if (!result?.ok) {
    const errors = result?.errors;
    trackOperationErrors(errors?.length ? errors.map(error => error.code || "assemble_other") : ["assemble_other"]);
  }
  return result;
}

function assembleFromEditor(options = {}) {
  const assemblyContext = buildAssemblyContext(options);
  if (!assemblyContext) return { result: null, assemblyContext: null };
  const result = runBenchmarkedAssembly(assemblyContext, options.benchmarkTrigger || "assemble");
  return { result, assemblyContext };
}

function maybeAssembleAfterOpen() {
  const active = editor.getActiveFile();
  if (!active) return;
  if (isMiniCSourceFile(active.name)) {
    postMarsMessage("[mini-c] Auto-assemble skipped for C0 source. Use Compile C0.");
    return;
  }
  if (!isAssemblySourceFile(active.name)) return;
  if (store.getState().preferences.assembleOnOpen) {
    commands.assemble();
  }
}

function formatRuntimeAddress(address, addressHex, displayAddressesHex) {
  if (displayAddressesHex !== false) {
    if (typeof addressHex === "string" && addressHex.trim().length) return addressHex;
    return toHex(Number.isFinite(address) ? (address >>> 0) : 0);
  }
  return `${Number.isFinite(address) ? (address >>> 0) : 0}`;
}

function isMiniCSourceFile(fileName = "") {
  return miniCCompilerModule.isSourceFile(fileName);
}

function getActiveFileActionState() {
  const activeFile = editor.getActiveFile() || null;
  const classification = classifyWorkspaceFile(activeFile?.name || "");
  return {
    activeFile,
    classification,
    canAssemble: Boolean(activeFile && classification.isAssemblySource),
    canCompile: Boolean(activeFile && classification.isCSource),
    isCFamily: Boolean(activeFile && classification.isCFamily)
  };
}

function rememberSuccessfulAssemblyContext(assemblyContext) {
  if (!assemblyContext?.activeFile) return;
  lastSuccessfulAssemblyContext = {
    source: String(assemblyContext.source || ""),
    sourceName: String(assemblyContext.sourceName || assemblyContext.activeFile.name || ""),
    includeMapEntries: Array.from(assemblyContext.includeMap?.entries?.() ?? [])
      .map(([name, source]) => [String(name || ""), String(source || "")]),
    fileCount: Number(assemblyContext.fileCount || 0),
    activeFile: { ...assemblyContext.activeFile },
    sourceFiles: (Array.isArray(assemblyContext.sourceFiles) ? assemblyContext.sourceFiles : [])
      .map((file) => ({ ...file }))
  };
  lastSuccessfulAssemblySelection = {
    fileId: String(assemblyContext.activeFile.id || ""),
    sourceName: String(assemblyContext.sourceName || assemblyContext.activeFile.name || "")
  };
}

function buildLastSuccessfulAssemblyContext() {
  if (!lastSuccessfulAssemblyContext) return null;
  const includeMap = new Map(
    (Array.isArray(lastSuccessfulAssemblyContext.includeMapEntries) ? lastSuccessfulAssemblyContext.includeMapEntries : [])
      .map(([name, source]) => [String(name || ""), String(source || "")])
  );
  engine.setSourceFiles(includeMap);
  return {
    source: String(lastSuccessfulAssemblyContext.source || ""),
    sourceName: String(lastSuccessfulAssemblyContext.sourceName || ""),
    includeMap,
    fileCount: Number(lastSuccessfulAssemblyContext.fileCount || 0),
    activeFile: lastSuccessfulAssemblyContext.activeFile ? { ...lastSuccessfulAssemblyContext.activeFile } : null,
    sourceFiles: (Array.isArray(lastSuccessfulAssemblyContext.sourceFiles) ? lastSuccessfulAssemblyContext.sourceFiles : [])
      .map((file) => ({ ...file }))
  };
}

function deriveMiniCGeneratedAsmName(fileName = "untitled.c") {
  return String(miniCCompilerModule.deriveGeneratedAsmName(fileName) || "program.generated.s");
}

function normalizeMiniCIncludePath(pathValue = "") {
  const raw = String(pathValue || "").trim().replace(/\\/g, "/");
  if (!raw.length) return "";
  const parts = [];
  raw.split("/").forEach((segment) => {
    const part = String(segment || "").trim();
    if (!part || part === ".") return;
    if (part === "..") {
      if (parts.length) parts.pop();
      return;
    }
    parts.push(part);
  });
  return parts.join("/");
}

function miniCIncludeDirname(pathValue = "") {
  const normalized = normalizeMiniCIncludePath(pathValue);
  const splitIndex = normalized.lastIndexOf("/");
  return splitIndex >= 0 ? normalized.slice(0, splitIndex) : "";
}

function miniCIncludeJoin(baseDir = "", relativePath = "") {
  const base = normalizeMiniCIncludePath(baseDir);
  const rel = normalizeMiniCIncludePath(relativePath);
  if (!base) return rel;
  if (!rel) return base;
  return normalizeMiniCIncludePath(`${base}/${rel}`);
}

function normalizeMiniCLibraryIdentifier(value = "") {
  return normalizeMiniCIncludePath(value).toLowerCase();
}

function registerMiniCGlobalLibrarySource(identifier = "", sourceText = "") {
  const normalized = normalizeMiniCLibraryIdentifier(identifier);
  if (!normalized) return;
  const source = String(sourceText ?? "");
  const withoutExtension = normalized.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
  const leafWithExtension = normalized.split("/").pop() || "";
  const leaf = withoutExtension.split("/").pop() || "";
  if (normalized) miniCGlobalLibrarySources.set(normalized, source);
  if (withoutExtension) miniCGlobalLibrarySources.set(withoutExtension, source);
  if (leafWithExtension) miniCGlobalLibrarySources.set(leafWithExtension, source);
  if (leaf) miniCGlobalLibrarySources.set(leaf, source);
}

function resolveMiniCGlobalLibrarySource(aliasCandidates = []) {
  const seen = new Set();
  for (let index = 0; index < aliasCandidates.length; index += 1) {
    const raw = String(aliasCandidates[index] || "").trim();
    if (!raw) continue;
    const normalized = normalizeMiniCLibraryIdentifier(raw);
    if (!normalized) continue;
    const withoutExtension = normalized.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
    const leafWithExtension = normalized.split("/").pop() || "";
    const leaf = withoutExtension.split("/").pop() || "";
    const lookupKeys = [normalized, withoutExtension, leafWithExtension, leaf];
    for (let cursor = 0; cursor < lookupKeys.length; cursor += 1) {
      const key = String(lookupKeys[cursor] || "").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!miniCGlobalLibrarySources.has(key)) continue;
      return String(miniCGlobalLibrarySources.get(key) || "");
    }
  }
  return null;
}

function normalizeMiniCGlobalLibraryManifestEntries(manifestPayload) {
  const entries = Array.isArray(manifestPayload)
    ? manifestPayload
    : (Array.isArray(manifestPayload?.libraries) ? manifestPayload.libraries : []);
  const normalizedEntries = [];
  const seen = new Set();

  entries.forEach((entry) => {
    const rawPath = typeof entry === "string"
      ? entry
      : String(entry?.path || entry?.file || entry?.name || "");
    let path = normalizeMiniCIncludePath(rawPath);
    if (!path) return;
    path = path.replace(/^(?:\.\/)+/, "");
    path = path.replace(/^libs?\//i, "");
    if (!MINI_C_LIBRARY_EXTENSION_PATTERN.test(path)) {
      path = `${path}.c0`;
    }
    const normalizedPath = normalizeMiniCLibraryIdentifier(path);
    if (!normalizedPath) return;

    const rawName = typeof entry === "object" && entry
      ? String(entry.name || "")
      : "";
    const fallbackName = normalizedPath.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "").split("/").pop() || "";
    const normalizedName = normalizeMiniCLibraryIdentifier(rawName || fallbackName).replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
    const key = `${normalizedName}|${normalizedPath}`;
    if (seen.has(key)) return;
    seen.add(key);
    normalizedEntries.push({
      name: normalizedName || fallbackName,
      path: normalizedPath
    });
  });

  return normalizedEntries;
}

function invalidateMiniCGlobalLibrariesCache() {
  miniCGlobalLibrarySources.clear();
  miniCGlobalLibraryEntries = MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES.map((entry) => ({ ...entry }));
  miniCGlobalLibrariesReady = false;
  miniCGlobalLibrariesPromise = null;
}

async function ensureMiniCGlobalLibrariesLoaded(forceReload = false) {
  if (forceReload) invalidateMiniCGlobalLibrariesCache();
  if (miniCGlobalLibrariesReady) return miniCGlobalLibrarySources;
  if (miniCGlobalLibrariesPromise) return miniCGlobalLibrariesPromise;

  miniCGlobalLibrariesPromise = (async () => {
    let entries = [];
    try {
      const manifestText = await loadStartupTextResource(MINI_C_GLOBAL_LIBRARIES_MANIFEST_PATH);
      const manifestPayload = JSON.parse(manifestText);
      entries = normalizeMiniCGlobalLibraryManifestEntries(manifestPayload);
    } catch {
      entries = [];
    }
    if (!entries.length) entries = MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES.map((entry) => ({ ...entry }));
    miniCGlobalLibraryEntries = entries.map((entry) => ({
      name: normalizeMiniCLibraryIdentifier(entry.name || "").replace(MINI_C_LIBRARY_EXTENSION_PATTERN, ""),
      path: normalizeMiniCLibraryIdentifier(entry.path || "")
    }));

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const relativePath = normalizeMiniCIncludePath(entry.path || "");
      if (!relativePath) continue;
      const resourcePath = `${MINI_C_GLOBAL_LIBRARIES_ROOT}/${relativePath}`;
      try {
        const source = await loadStartupTextResource(resourcePath);
        registerMiniCGlobalLibrarySource(relativePath, source);
        registerMiniCGlobalLibrarySource(entry.name, source);
      } catch {
        // Keep fallback libraries available when server-side resources are missing.
      }
    }

    miniCGlobalLibrariesReady = true;
    return miniCGlobalLibrarySources;
  })().finally(() => {
    miniCGlobalLibrariesPromise = null;
  });

  return miniCGlobalLibrariesPromise;
}

function collectMiniCIncludeSourceMap() {
  const normalizedMap = new Map();
  const projectFiles = Array.isArray(projectState?.files) ? projectState.files : [];
  projectFiles.forEach((file, index) => {
    const key = normalizeMiniCIncludePath(
      normalizeProjectPath(file?.path || file?.name, `src/file_${index + 1}.s`)
    );
    if (!key) return;
    normalizedMap.set(key, String(file?.source ?? ""));
  });
  editor.getFiles().forEach((file) => {
    const key = normalizeMiniCIncludePath(file?.name || "");
    if (!key) return;
    normalizedMap.set(key, String(file?.source || ""));
  });
  return normalizedMap;
}

function buildMiniCUseLibrarySources(includeSourceMap = null, subset = "C1-NATIVE") {
  const sourceMap = includeSourceMap instanceof Map
    ? includeSourceMap
    : collectMiniCIncludeSourceMap();
  const librarySources = {};
  const setLibraryAlias = (alias, sourceText) => {
    const normalizedAlias = normalizeMiniCLibraryIdentifier(alias).replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
    if (!normalizedAlias) return;
    const source = String(sourceText ?? "");
    librarySources[normalizedAlias] = source;
    const leaf = normalizedAlias.split("/").pop() || "";
    if (leaf) librarySources[leaf] = source;
  };

  sourceMap.forEach((sourceText, pathValue) => {
    const normalizedPath = normalizeMiniCIncludePath(pathValue || "");
    if (!/\.(h0|h|c0|c)$/i.test(normalizedPath)) return;
    const basePath = normalizedPath.replace(/\.(h0|h|c0|c)$/i, "");
    const fileName = basePath.split("/").pop() || "";
    const source = String(sourceText ?? "");
    if (basePath) setLibraryAlias(basePath, source);
    if (fileName) setLibraryAlias(fileName, source);
  });

  // Built-in fallback libraries keep priority over project/user sources when names collide.
  Object.keys(MINI_C_NATIVE_LIBRARY_SOURCES || {}).forEach((name) => {
    const key = String(name || "").trim().toLowerCase();
    if (!key) return;
    setLibraryAlias(key, MINI_C_NATIVE_LIBRARY_SOURCES[key]);
  });

  // Global libraries from ./libs override fallback implementations.
  miniCGlobalLibrarySources.forEach((sourceText, key) => {
    setLibraryAlias(key, sourceText);
  });

  if (isMiniCNativeSubset(subset) && miniCGlobalLibrarySources.has("string_native")) {
    const nativeStringSource = String(miniCGlobalLibrarySources.get("string_native") || "");
    setLibraryAlias("string", nativeStringSource);
    setLibraryAlias("string.h", nativeStringSource);
  }

  return librarySources;
}

function createMiniCIncludeResolver(sourceName = "", includeSourceMap = null) {
  const normalizedMap = includeSourceMap instanceof Map
    ? includeSourceMap
    : collectMiniCIncludeSourceMap();

  const readFromCandidates = (candidates = []) => {
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = normalizeMiniCIncludePath(candidates[i]);
      if (!candidate) continue;
      if (!normalizedMap.has(candidate)) continue;
      return { sourceName: candidate, source: normalizedMap.get(candidate) };
    }
    return null;
  };

  const pathsByLeaf = new Map();
  normalizedMap.forEach((_source, key) => {
    const leaf = key.split("/").pop() || "";
    if (!leaf) return;
    const list = pathsByLeaf.get(leaf) || [];
    list.push(key);
    pathsByLeaf.set(leaf, list);
  });

  const readUniqueLeafCandidate = (leafCandidates = []) => {
    for (let i = 0; i < leafCandidates.length; i += 1) {
      const leaf = String(leafCandidates[i] || "").trim();
      if (!leaf) continue;
      const matches = pathsByLeaf.get(leaf) || [];
      if (matches.length !== 1) continue;
      const match = matches[0];
      if (!normalizedMap.has(match)) continue;
      return { sourceName: match, source: normalizedMap.get(match) };
    }
    return null;
  };

  const builtInLibraries = new Set(
    Object.keys(MINI_C_NATIVE_LIBRARY_SOURCES || {}).map((entry) => String(entry || "").trim().toLowerCase())
  );

  return ({ kind, target, fromSourceName }) => {
    const resolvedKind = String(kind || "").trim().toLowerCase();
    const normalizedTarget = normalizeMiniCIncludePath(target || "");
    if (!normalizedTarget) return null;
    const normalizedFrom = normalizeMiniCIncludePath(fromSourceName || sourceName || "");

    if (resolvedKind === "lib") {
      const libraryBase = normalizedTarget.replace(/\.(h0|h|c0|c)$/i, "").toLowerCase();
      const libSuffixes = [".h0", ".c0", ".h", ".c"];
      const libPrefixes = ["", "lib/", "libs/", "include/", "src/", "src/lib/", "src/libs/"];
      const libCandidates = [
        ...libSuffixes.map((suffix) => `${libraryBase}${suffix}`),
        ...libPrefixes.flatMap((prefix) => libSuffixes.map((suffix) => `${prefix}${libraryBase}${suffix}`))
      ];
      const resolved = readFromCandidates(libCandidates);
      if (resolved) return resolved;
      const leafResolved = readUniqueLeafCandidate(libSuffixes.map((suffix) => `${libraryBase}${suffix}`));
      if (leafResolved) return leafResolved;
      const globalSource = resolveMiniCGlobalLibrarySource([
        libraryBase,
        ...libCandidates
      ]);
      if (typeof globalSource === "string") {
        return {
          sourceName: `<${libraryBase}>`,
          source: globalSource
        };
      }
      if (builtInLibraries.has(libraryBase)) {
        return {
          sourceName: `<${libraryBase}>`,
          source: String(MINI_C_NATIVE_LIBRARY_SOURCES[libraryBase] || "")
        };
      }
      return null;
    }

    const fromDir = miniCIncludeDirname(normalizedFrom);
    const directCandidates = [normalizedTarget];
    if (fromDir) directCandidates.push(miniCIncludeJoin(fromDir, normalizedTarget));
    if (!/\.[a-z0-9]+$/i.test(normalizedTarget)) {
      const extensionCandidates = [".c0", ".c", ".h0", ".h"];
      extensionCandidates.forEach((suffix) => {
        directCandidates.push(`${normalizedTarget}${suffix}`);
        if (fromDir) directCandidates.push(miniCIncludeJoin(fromDir, `${normalizedTarget}${suffix}`));
      });
    }
    return readFromCandidates(directCandidates);
  };
}

function formatMiniCDiagnosticEntry(diagnostic, index = 0) {
  const isObjectDiagnostic = diagnostic && typeof diagnostic === "object";
  const line = Number.isFinite(diagnostic?.line) ? diagnostic.line : 0;
  const column = Number.isFinite(diagnostic?.column) ? diagnostic.column : 0;
  const phase = String(isObjectDiagnostic && diagnostic.phase ? diagnostic.phase : "mini-c");
  const message = translateDiagnosticMessage(typeof diagnostic === "string"
    ? diagnostic
    : String((isObjectDiagnostic && diagnostic.message) || "Unknown Mini-C compiler error."));
  const marker = `E${index + 1}`;
  const output = [];
  if (line > 0 && column > 0) output.push(`[${marker}] [${phase}] ${line}:${column} ${message}`);
  else if (line > 0) output.push(`[${marker}] [${phase}] ${line}:1 ${message}`);
  else output.push(`[${marker}] [${phase}] ${message}`);

  const suggestionValue = isObjectDiagnostic ? diagnostic.suggestion : null;
  if (suggestionValue && typeof suggestionValue === "object") {
    const suggestionCode = String(suggestionValue.code || "").trim();
    const suggestionMessage = translateDiagnosticMessage(suggestionValue.message);
    const suggestionAction = translateDiagnosticMessage(suggestionValue.action);
    if (suggestionCode || suggestionMessage) {
      const suggestionWord = translateText("suggestion");
      const suggestionLabel = suggestionCode ? `${suggestionWord}[${suggestionCode}]` : suggestionWord;
      output.push(`    ${suggestionLabel}: ${suggestionMessage || suggestionAction}`);
    }
    if (suggestionAction && suggestionAction !== suggestionMessage) {
      output.push(`    ${translateText("action")}: ${suggestionAction}`);
    }
  } else if (typeof suggestionValue === "string" && suggestionValue.trim().length) {
    output.push(`    ${translateText("suggestion")}: ${translateDiagnosticMessage(suggestionValue)}`);
  }

  const snippet = isObjectDiagnostic && typeof diagnostic.snippet === "string"
    ? diagnostic.snippet
    : "";
  if (snippet.trim().length) {
    output.push(`    ${translateText("snippet")}:`);
    snippet.split("\n").forEach((lineText) => output.push(`      ${lineText}`));
  }

  return output.join("\n");
}

async function buildMiniCOutput(activeFile, sourceText, compilerPreferences, options = {}) {
  const sourceName = String(activeFile?.name || "untitled.c");
  const source = String(sourceText || "");
  const targetAbi = String(compilerPreferences?.miniCTargetAbi || "o32").toLowerCase() === "o32" ? "o32" : "o32";
  const subset = normalizeMiniCSubsetPreferenceToken(compilerPreferences?.miniCSubset || "C1-NATIVE");
  const emitComments = compilerPreferences?.miniCEmitScaffoldingComments !== false;
  const generatedAsmName = deriveMiniCGeneratedAsmName(sourceName);

  let compileResult = null;
  try {
    const compiler = await miniCCompilerModule.load();
    await ensureMiniCGlobalLibrariesLoaded();
    if (typeof options.isCurrent === "function" && !options.isCurrent()) return null;
    const includeSourceMap = collectMiniCIncludeSourceMap();
    const includeResolver = createMiniCIncludeResolver(sourceName, includeSourceMap);
    const useLibrarySources = buildMiniCUseLibrarySources(includeSourceMap, subset);
    compileResult = benchmarkCollector.measure("compile", () => measureUsageOperation("compile", () => compiler.compile(source, {
      sourceName,
      subset,
      targetAbi,
      emitComments,
      includeResolver,
      useLibrarySources
    })), {
      sourceName,
      sourceCharacters: source.length,
      subset,
      targetAbi
    });
  } catch (error) {
    const message = (error && typeof error === "object" && typeof error.message === "string")
      ? error.message
      : String(error || "Unknown Mini-C compiler error.");
    const diagnostic = { message, line: 0, column: 0, phase: "mini-c" };
    compileResult = {
      ok: false,
      sourceName,
      generatedAsmName,
      asm: "",
      subset,
      targetAbi,
      logs: [],
      warnings: [],
      failureStage: "internal",
      errors: [diagnostic]
    };
  }

  const normalized = compileResult && typeof compileResult === "object" ? compileResult : {};
  const ok = normalized.ok === true;
  window.WebMarsUsage?.track(ok ? "compile_success" : "compile_error");
  const warnings = Array.isArray(normalized.warnings) ? normalized.warnings : [];
  const errors = Array.isArray(normalized.errors) ? normalized.errors : [];
  if (!ok) {
    const stage = normalized.failureStage || "internal";
    const semanticErrors = { MC_MISSING_ENTRY_POINT: "compile_entry_point", MC_SUBSET_MISMATCH: "compile_subset" };
    trackOperationErrors(stage === "semantic" && errors.length
      ? errors.map(error => semanticErrors[error.code] || "compile_semantic")
      : [`compile_${stage}`]);
  }
  window.WebMarsFeedback?.outcome("compile", ok ? null : errors.map(error => [error.line, error.message]));
  const logLines = [];
  const logs = Array.isArray(normalized.logs) ? normalized.logs : [];

  logs.forEach((entry) => {
    const line = String(entry || "").trim();
    if (line) logLines.push(line);
  });

  if (warnings.length) {
    if (logLines.length) logLines.push("");
    logLines.push(`Warnings (${warnings.length}):`);
    warnings.forEach((warning, index) => {
      logLines.push(formatMiniCDiagnosticEntry(warning, index));
    });
  }

  if (errors.length) {
    if (logLines.length) logLines.push("");
    logLines.push(`Errors (${errors.length}):`);
    errors.forEach((error, index) => {
      logLines.push(formatMiniCDiagnosticEntry(error, index));
    });
  }

  if (!logLines.length) {
    logLines.push(ok ? "Mini-C compile succeeded." : "Mini-C compile failed.");
  }

  return {
    ok,
    sourceName: String(normalized.sourceName || sourceName),
    generatedAsmName: String(normalized.generatedAsmName || generatedAsmName),
    targetAbi: String(normalized.targetAbi || targetAbi),
    subset: String(normalized.subset || subset),
    asm: ok ? String(normalized.asm || "") : "",
    log: `${logLines.join("\n")}\n`,
    warnings,
    errors
  };
}

function writeMiniCCompilerOutput(logText = "", asmText = "") {
  if (refs.miniC?.log) refs.miniC.log.value = String(logText || "");
  if (refs.miniC?.asm) refs.miniC.asm.value = String(asmText || "");
  refs.tabs.miniC?.activate?.("panel-mini-c-log");
}

function resetMiniCOutputWindowChoice() {
  if (refs.miniC?.dontShowAgain) refs.miniC.dontShowAgain.checked = false;
}

function shouldDisableMiniCOutputWindowFromChoice() {
  return refs.miniC?.dontShowAgain?.checked === true;
}

function revealMiniCCompilerWindow() {
  resetMiniCOutputWindowChoice();
  const windowId = "window-mini-c";
  if (typeof windowManager.show === "function") windowManager.show(windowId);
  if (typeof windowManager.focus === "function") windowManager.focus(windowId);
}

function hideMiniCCompilerWindow(options = {}) {
  const persistChoice = options.persistChoice !== false;
  if (persistChoice && shouldDisableMiniCOutputWindowFromChoice()) {
    const currentPreferences = store.getState().preferences || preferences;
    if (currentPreferences.miniCOpenOutputWindow !== false) {
      applyPreferences({
        ...currentPreferences,
        miniCOpenOutputWindow: false
      });
    }
  }
  resetMiniCOutputWindowChoice();
  if (typeof windowManager.hide === "function") windowManager.hide("window-mini-c");
}

function describePublicLibraryError(error, fallback = "Public library request failed.") {
  return describeCloudError(error, fallback);
}

async function copyPublicUrl(url, successMessage = "Link copied to the clipboard.") {
  const value = String(url || "").trim();
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(value);
    postMarsMessage(successMessage);
    return true;
  } catch {
    await runDialogPrompt({
      title: translateText("Copy Link"),
      message: translateText("Copy this stable URL:"),
      defaultValue: value,
      confirmLabel: translateText("Close"),
      cancelLabel: translateText("Close"),
      inputMode: "url",
      autocomplete: "url"
    }, { windowIdPrefix: "window-public-link" });
    return false;
  }
}

function validateIncomingPublicPath(pathValue) {
  const raw = String(pathValue || "").trim();
  if (!raw || raw.startsWith("/") || raw.startsWith("\\") || /^[a-z]:/i.test(raw)) return "";
  if (raw.includes("\u0000") || /[\u0000-\u001f]/.test(raw)) return "";
  const normalized = raw.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.length > 8 || segments.some((segment) => !segment || segment === "." || segment === "..")) return "";
  if (normalized.length > 256) return "";
  return normalized;
}

function materializePublicProject(publication) {
  const payload = publication?.project;
  if (!payload || typeof payload !== "object"
    || String(payload.kind || "") !== "webmars-public-project"
    || Number(payload.version) !== 1) {
    throw new Error(translateText("This publication does not contain a supported public project."));
  }
  const rawFiles = Array.isArray(payload.files) ? payload.files : [];
  if (!rawFiles.length || rawFiles.length > 128) {
    throw new Error(translateText("This publication contains an invalid number of files."));
  }
  const usedPaths = new Set();
  let totalBytes = 0;
  const files = rawFiles.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(translateText("This publication contains an invalid file."));
    const path = validateIncomingPublicPath(entry.path);
    const source = String(entry.source ?? "");
    const classification = classifyProjectFileContent(path, source);
    const pathKey = path.toLowerCase();
    if (!path || !classification.ok || usedPaths.has(pathKey)) {
      throw new Error(translateText("This publication contains an unsafe or unsupported file."));
    }
    usedPaths.add(pathKey);
    const bytes = textEncoder ? textEncoder.encode(source).byteLength : source.length;
    if (bytes > 512 * 1024) throw new Error(translateText("A published file is too large to open safely."));
    totalBytes += bytes;
    if (totalBytes > ONLINE_SOURCE_MAX_BYTES) {
      throw new Error(translateText("This publication is larger than the local project limit."));
    }
    return {
      id: `public-copy-${Date.now()}-${index + 1}`,
      path,
      source,
      savedSource: source,
      updatedAt: Date.now()
    };
  });
  const requestedActivePath = validateIncomingPublicPath(payload.activeFilePath);
  const activeIndex = Math.max(0, files.findIndex((file) => file.path.toLowerCase() === requestedActivePath.toLowerCase()));
  const seedName = normalizeProjectName(publication?.slug || payload.name || "public-project").replace(/\.p$/i, "");
  const uniqueName = resolveUniqueProjectName(seedName);
  const project = createDefaultProjectData({
    name: uniqueName,
    description: String(payload.description || publication?.description || "").slice(0, 2000),
    rootPath: `${uniqueName}.p`,
    files,
    activeFileId: files[activeIndex]?.id || files[0].id,
    settings: {},
    layout: null
  });
  flushPendingLocalPersistence();
  if (!openProjectWorkspace(project, { applySettings: false, applyLayout: false })) {
    throw new Error(translateText("The public project could not be saved as a local copy."));
  }
  postMarsMessage("Opened public project '{name}' as an independent local copy.", { name: project.rootPath });
  return project;
}

function serializeProjectForPublication(project) {
  const normalized = normalizeProjectData(project);
  if (!normalized) throw new Error(translateText("Active project is not valid."));
  const files = normalizeProjectFiles(normalized.files).map((file) => {
    const path = validateIncomingPublicPath(file.path);
    const source = String(file.source ?? "");
    const classification = classifyProjectFileContent(path, source);
    if (!path || !classification.ok) {
      throw new Error(translateText("The active project contains an unsafe or unsupported file."));
    }
    return { path, source };
  });
  if (!files.length) throw new Error(translateText("The active project has no files to publish."));
  const activeFile = normalized.files.find((file) => String(file.id) === String(normalized.activeFileId));
  return {
    kind: "webmars-public-project",
    version: 1,
    name: normalized.name,
    description: normalized.description,
    files,
    activeFilePath: validateIncomingPublicPath(activeFile?.path) || files[0].path
  };
}

async function previewPublicPublication(publication) {
  if (!publication || typeof publication !== "object") return false;
  const revision = Number(publication.revision || publication.latestRevision) || 1;
  const url = publicLibraryModule.buildPublicationUrl(publication.slug, publication.revision || null);
  const details = [
    String(publication.title || publication.slug || "Public project"),
    `${translateText("Author")}: ${String(publication.author?.username || "unknown")}`,
    `${translateText("Revision")}: ${revision}`,
    `${translateText("License")}: ${String(publication.license || "unspecified")}`,
    String(publication.description || ""),
    String(publication.instructions || ""),
    url
  ].filter(Boolean).join("\n\n");
  const open = await runDialogConfirm({
    title: translateText("Public Project"),
    message: details,
    confirmLabel: translateText("Open as Local Copy"),
    cancelLabel: translateText("Cancel")
  }, {
    windowIdPrefix: "window-public-preview",
    left: "190px",
    top: "90px",
    width: "620px",
    height: "480px"
  });
  if (!open) return false;
  try {
    materializePublicProject(publication);
    return true;
  } catch (error) {
    postMarsMessage("[error] Could not open the public project: {message}", {
      message: describePublicLibraryError(error, "Invalid public project.")
    });
    return false;
  }
}

async function loadAndPreviewPublication(slug, revision = null) {
  const path = publicLibraryModule.publicationApiPath(slug, revision);
  if (!path) throw new Error(translateText("Invalid public project link."));
  const payload = await publicLibraryModule.requestJson(path, { authenticated: false });
  return previewPublicPublication(payload?.publication);
}

function browsePublicLibrary() {
  window.WebMarsProjectManager?.open?.("public");
  return true;
}

async function openPublicLinkDialog() {
  const result = await runDialogPrompt({
    title: translateText("Open Public Link"),
    message: translateText("Paste a /p/ link or enter its public name."),
    defaultValue: "",
    confirmLabel: translateText("Open"),
    cancelLabel: translateText("Cancel"),
    inputMode: "url",
    autocomplete: "url"
  }, { windowIdPrefix: "window-public-open-link" });
  if (!result?.ok) return false;
  const raw = String(result.value || "").trim();
  let route = null;
  try {
    if (/^https?:\/\//i.test(raw)) {
      const supplied = new URL(raw);
      const configured = new URL(publicLibraryModule.config.publicBaseUrl);
      if (supplied.origin !== configured.origin) {
        postMarsMessage("[warn] This public link belongs to another webMARS installation.");
        return false;
      }
      route = publicLibraryModule.parseLaunchRoute(supplied);
    } else {
      const token = raw.replace(/^#?\/?p\//i, "");
      const parsed = publicLibraryModule.parsePublicationToken(token);
      route = parsed ? { kind: "publication", ...parsed } : null;
    }
  } catch {
    route = null;
  }
  if (!route || route.kind !== "publication" || !route.slug) {
    postMarsMessage("[warn] Invalid public project link.");
    return false;
  }
  try {
    return await loadAndPreviewPublication(route.slug, route.revision);
  } catch (error) {
    postMarsMessage("[error] Could not open public link: {message}", {
      message: describePublicLibraryError(error)
    });
    return false;
  }
}

async function copyBuiltInExampleLink() {
  await exampleManifestReady;
  if (!runtimeExampleFiles.length) return false;
  const result = await runDialogForm({
    title: translateText("Built-in Example Link"),
    message: translateText("Choose an example and copy its stable link."),
    confirmLabel: translateText("Copy Link"),
    cancelLabel: translateText("Cancel"),
    width: "610px",
    height: "320px",
    sections: [{
      title: translateText("Examples"),
      fields: [{
        name: "exampleId",
        label: translateText("Example"),
        type: "select",
        value: runtimeExampleFiles[0].id,
        options: runtimeExampleFiles.map((example) => ({ value: example.id, label: getExampleDisplayLabel(example) }))
      }]
    }]
  }, { windowIdPrefix: "window-example-link", left: "195px", top: "110px", width: "610px", height: "320px" });
  if (!result?.ok) return false;
  return copyPublicUrl(publicLibraryModule.buildExampleUrl(result.value?.exampleId));
}

async function publishActiveProject() {
  if (!ensureProjectOpenForAction("publishing the active project")) return false;
  if (!await ensureCloudAuthenticated("publishing a public project")) return false;
  if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog()) return false;
  syncProjectFromEditor(true);
  flushPendingLocalPersistence();
  let publicProject;
  try {
    publicProject = serializeProjectForPublication(projectState);
  } catch (error) {
    postMarsMessage("[error] Project cannot be published: {message}", {
      message: describePublicLibraryError(error)
    });
    return false;
  }
  const baseName = String(projectState?.name || "project")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "project";
  const result = await runDialogForm({
    title: translateText("Publish Project"),
    message: translateText("Choose a permanent public name. Published revisions cannot be edited."),
    confirmLabel: translateText("Publish"),
    cancelLabel: translateText("Cancel"),
    width: "620px",
    height: "560px",
    sections: [{
      title: translateText("Public details"),
      layout: "table",
      fields: [
        { name: "slug", label: translateText("Public name"), type: "text", value: baseName, autocomplete: "off" },
        { name: "title", label: translateText("Title"), type: "text", value: projectState?.name || baseName },
        { name: "description", label: translateText("Description"), type: "textarea", value: projectState?.description || "" },
        { name: "tags", label: translateText("Tags (comma separated)"), type: "text", value: "mips" },
        {
          name: "kind", label: translateText("Kind"), type: "select", value: "example",
          options: [
            { value: "example", label: translateText("Example") },
            { value: "exercise", label: translateText("Exercise") },
            { value: "solution", label: translateText("Solution") },
            { value: "lab", label: translateText("Lab") },
            { value: "library", label: translateText("Library") }
          ]
        },
        {
          name: "difficulty", label: translateText("Difficulty"), type: "select", value: "beginner",
          options: [
            { value: "beginner", label: translateText("Beginner") },
            { value: "intermediate", label: translateText("Intermediate") },
            { value: "advanced", label: translateText("Advanced") },
            { value: "mixed", label: translateText("Mixed") }
          ]
        },
        { name: "license", label: translateText("License"), type: "text", value: "CC BY 4.0" },
        { name: "unlisted", label: translateText("Unlisted (available only through its link)"), type: "checkbox", value: false }
      ]
    }]
  }, { windowIdPrefix: "window-public-publish", left: "185px", top: "65px", width: "620px", height: "560px" });
  if (!result?.ok) return false;
  const values = result.value || {};
  const body = {
    slug: String(values.slug || "").trim().toLowerCase(),
    title: String(values.title || "").trim(),
    description: String(values.description || "").trim(),
    instructions: "",
    tags: String(values.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean),
    language: getCurrentExampleLanguage(),
    difficulty: String(values.difficulty || "beginner"),
    kind: String(values.kind || "example"),
    license: String(values.license || "unspecified").trim() || "unspecified",
    status: values.unlisted === true ? "unlisted" : "published",
    webmarsVersion: String(window.WebMarsAppVersion?.version || ""),
    project: publicProject
  };
  try {
    const payload = await publicLibraryModule.requestJson("/publications", { method: "POST", body });
    const publication = payload?.publication;
    const latestUrl = publicLibraryModule.buildPublicationUrl(publication?.slug);
    const pinnedUrl = publicLibraryModule.buildPublicationUrl(publication?.slug, publication?.revision || 1);
    await copyPublicUrl(latestUrl, "Public project link copied to the clipboard.");
    await runDialogConfirm({
      title: translateText("Project Published"),
      message: `${translateText("Latest revision URL")}: ${latestUrl}\n\n${translateText("Pinned revision URL")}: ${pinnedUrl}`,
      confirmLabel: translateText("OK"),
      cancelLabel: translateText("Close")
    }, { windowIdPrefix: "window-public-published", width: "620px", height: "300px" });
    return true;
  } catch (error) {
    const message = Number(error?.status) === 409
      ? translateText("That public name has already been claimed. Choose another name.")
      : describePublicLibraryError(error, "Project publication failed.");
    postMarsMessage("[error] Project publication failed: {message}", { message });
    return false;
  }
}

async function editOwnPublication(publication) {
  if (!publication || !publication.slug) return false;
  if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog()) return false;
  const result = await runDialogForm({
    title: translateText("Edit Publication"),
    message: translateText("Public names and past revisions stay unchanged. Publishing or unlisting restores archived items."),
    confirmLabel: translateText("Save Changes"),
    cancelLabel: translateText("Cancel"),
    width: "650px",
    height: "450px",
    sections: [{
      title: `${translateText("Public details")} — ${publication.slug}`,
      layout: "table",
      fields: [
        { name: "title", label: translateText("Title"), type: "text", value: publication.title || publication.slug },
        { name: "description", label: translateText("Description"), type: "textarea", value: publication.description || "" },
        { name: "instructions", label: translateText("Instructions"), type: "textarea", value: publication.instructions || "" },
        { name: "tags", label: translateText("Tags (comma separated)"), type: "text", value: Array.isArray(publication.tags) ? publication.tags.join(", ") : "" },
        {
          name: "kind", label: translateText("Kind"), type: "select", value: publication.kind || "example",
          options: [
            { value: "example", label: translateText("Example") },
            { value: "exercise", label: translateText("Exercise") },
            { value: "solution", label: translateText("Solution") },
            { value: "lab", label: translateText("Lab") },
            { value: "library", label: translateText("Library") }
          ]
        },
        {
          name: "difficulty", label: translateText("Difficulty"), type: "select", value: publication.difficulty || "beginner",
          options: [
            { value: "beginner", label: translateText("Beginner") },
            { value: "intermediate", label: translateText("Intermediate") },
            { value: "advanced", label: translateText("Advanced") },
            { value: "mixed", label: translateText("Mixed") }
          ]
        },
        { name: "license", label: translateText("License"), type: "text", value: publication.license || "unspecified" },
        {
          name: "status", label: translateText("Visibility"), type: "select",
          value: publication.status === "unlisted" ? "unlisted" : "published",
          options: [
            { value: "published", label: translateText("Published (listed in the Public Library)") },
            { value: "unlisted", label: translateText("Unlisted (available only through its link)") }
          ]
        }
      ]
    }]
  }, { windowIdPrefix: "window-public-edit", left: "170px", top: "50px", width: "650px", height: "450px" });
  if (!result?.ok) return false;
  const values = result.value || {};
  await publicLibraryModule.requestJson(`/publications/${encodeURIComponent(publication.slug)}`, {
    method: "PUT",
    body: {
      slug: publication.slug,
      title: String(values.title || "").trim(),
      description: String(values.description || "").trim(),
      instructions: String(values.instructions || "").trim(),
      tags: String(values.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean),
      language: String(publication.language || getCurrentExampleLanguage()),
      difficulty: String(values.difficulty || "beginner"),
      kind: String(values.kind || "example"),
      license: String(values.license || "unspecified").trim() || "unspecified",
      status: String(values.status || "published")
    }
  });
  postMarsMessage("Publication '{slug}' updated.", { slug: publication.slug });
  return true;
}

async function manageOwnPublications() {
  if (!await ensureCloudAuthenticated("managing public projects")) return false;
  window.WebMarsProjectManager?.open?.("mine");
  return true;
}

async function performOwnPublicationAction({publication,action}) {
  try {
    if (action === "copy-latest") {
      if (publication.status === "archived") {
        postMarsMessage("[warn] The latest link is unavailable while this publication is archived. Copy its pinned revision or restore it first.");
        return false;
      }
      return copyPublicUrl(publicLibraryModule.buildPublicationUrl(publication.slug));
    }
    if (action === "copy-pinned") return copyPublicUrl(publicLibraryModule.buildPublicationUrl(publication.slug, publication.latestRevision));
    if (action === "open") return loadAndPreviewPublication(
      publication.slug,
      publication.status === "archived" ? publication.latestRevision : null
    );
    if (action === "edit") return editOwnPublication(publication);
    if (action === "archive") {
      if (publication.status === "archived") {
        postMarsMessage("[info] This publication is already archived. Use Edit details and visibility to restore it.");
        return false;
      }
      const confirmed = await requestConfirmDialog("Archive Publication", "Archive this publication? Revision links remain available and the public name stays reserved.", {
        confirmLabel: "Archive", cancelLabel: "Cancel"
      });
      if (!confirmed) return false;
      await publicLibraryModule.requestJson(`/publications/${encodeURIComponent(publication.slug)}`, { method: "DELETE" });
      postMarsMessage("Publication archived. Its public name remains reserved permanently.");
      return true;
    }
    if (action === "revision") {
      if (publication.status === "archived") {
        postMarsMessage("[warn] Restore this publication before adding a revision.");
        return false;
      }
      if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog()) return false;
      if (!ensureProjectOpenForAction("publishing a new revision")) return false;
      syncProjectFromEditor(true);
      const project = serializeProjectForPublication(projectState);
      const created = await publicLibraryModule.requestJson(`/publications/${encodeURIComponent(publication.slug)}/revisions`, {
        method: "POST",
        body: { project, webmarsVersion: String(window.WebMarsAppVersion?.version || "") }
      });
      const revision = created?.publication?.revision;
      const url = publicLibraryModule.buildPublicationUrl(publication.slug, revision);
      await copyPublicUrl(url, "Pinned revision link copied to the clipboard.");
      postMarsMessage("Published immutable revision {revision} of '{slug}'.", { revision, slug: publication.slug });
      return true;
    }
  } catch (error) {
    postMarsMessage("[error] Could not manage publications: {message}", {
      message: describePublicLibraryError(error)
    });
    throw error;
  }
  return false;
}

async function previewAndOpenStableExample(example) {
  if (!example) return false;
  const accepted = await runDialogConfirm({
    title: translateText("Built-in Example"),
    message: `${getExampleDisplayLabel(example)}\n\n${publicLibraryModule.buildExampleUrl(example.id)}`,
    confirmLabel: translateText("Open as New Project"),
    cancelLabel: translateText("Cancel")
  }, { windowIdPrefix: "window-example-preview", width: "580px", height: "280px" });
  if (!accepted) return false;
  try {
    const variant = await loadLocalizedExample(example);
    const files = variant.files.map((file, index) => ({
      id: `example-copy-${Date.now()}-${index + 1}`,
      path: validateIncomingPublicPath(file.logicalPath || file.name) || `example_${index + 1}.s`,
      source: String(file.source || ""),
      savedSource: String(file.source || ""),
      updatedAt: Date.now()
    }));
    const mainIndex = Math.max(0, variant.files.findIndex((file) => file.main === true));
    const name = resolveUniqueProjectName(example.id || "example");
    const project = createDefaultProjectData({
      name,
      rootPath: `${name}.p`,
      files,
      activeFileId: files[mainIndex]?.id || files[0]?.id,
      settings: {},
      layout: null
    });
    flushPendingLocalPersistence();
    const opened = openProjectWorkspace(project, { applySettings: false, applyLayout: false });
    if (opened) window.WebMarsUsage?.exampleOpened(example.id);
    return opened;
  } catch (error) {
    postMarsMessage("[error] Failed to load example: {message}", {
      message: describePublicLibraryError(error, "Failed to load file.")
    });
    return false;
  }
}

async function handleLaunchRoute(route = publicLibraryModule.parseLaunchRoute(window.location)) {
  if (!route) return false;
  pendingLaunchRoutes += 1;
  try {
    if (route.kind === "invalid") {
      postMarsMessage("[warn] Invalid stable webMARS link.");
      return true;
    }
    if (route.kind === "example") {
      await exampleManifestReady;
      let resolvedId = route.id;
      if (stableExampleRegistryEntries.length) {
        const registryResolution = publicLibraryModule.resolveExampleRegistryId(route.id, stableExampleRegistryEntries);
        if (registryResolution.status !== "active") {
          postMarsMessage("[warn] Built-in example link not found: {id}.", { id: route.id });
          return true;
        }
        resolvedId = registryResolution.id;
      }
      const example = runtimeExampleFiles.find((entry) => String(entry.id || "").toLowerCase() === resolvedId);
      if (!example) {
        postMarsMessage("[warn] Built-in example link not found: {id}.", { id: route.id });
        return true;
      }
      await previewAndOpenStableExample(example);
      return true;
    }
    if (route.kind === "publication") {
      try {
        await loadAndPreviewPublication(route.slug, route.revision);
      } catch (error) {
        postMarsMessage("[error] Public project link failed: {message}", {
          message: describePublicLibraryError(error, "Publication not found.")
        });
      }
      return true;
    }
    return false;
  } finally {
    pendingLaunchRoutes -= 1;
  }
}

function openTeacherKitDocument() {
  const language = getCurrentExampleLanguage();
  const localized = ["pt", "es", "en"].includes(language) ? language : "en";
  helpSystem.openDocument(`./help/${localized}/TeacherKit.html`, translateText("Teacher Kit"));
}

async function openWelcomeDialog() {
  const result = await runDialogForm({
    title: translateText("Welcome to webMARS"),
    confirmLabel: translateText("Continue"),
    cancelLabel: translateText("Close"),
    width: "500px",
    height: "220px",
    sections: [{
      className: "dialog-form-section-compact",
      fields: [{
        name: "action",
        label: translateText("Start here"),
        type: "select",
        value: "first-example",
        options: [
          { value: "first-example", label: translateText("Open the first example") },
          { value: "open-file", label: translateText("Open a MARS file") },
          { value: "new-project", label: translateText("Create a project") },
          { value: "teachers", label: translateText("For teachers") },
          { value: "manual", label: translateText("Open the Manual") },
          { value: "continue", label: translateText("Continue to webMARS") }
        ]
      }]
    }]
  }, {
    windowIdPrefix: "window-help-welcome",
    left: "190px",
    top: "95px",
    width: "500px",
    height: "220px"
  });
  if (!result?.ok) return false;
  const action = String(result.value?.action || "continue");
  if (action === "first-example") {
    await exampleManifestReady;
    return previewAndOpenStableExample(
      runtimeExampleFiles.find((example) => example.id === "lesson01-registers") || runtimeExampleFiles[0]
    );
  }
  if (action === "open-file") {
    commands.openFileFromDisk();
    return true;
  }
  if (action === "new-project") {
    await commands.newProject();
    return true;
  }
  if (action === "teachers") {
    openTeacherKitDocument();
    return true;
  }
  if (action === "manual") {
    helpSystem.openManual(publicLibraryModule?.config?.manualUrl || "./manual/");
    return true;
  }
  return true;
}

let usageStatisticsWindow = null;
function openUsageStatistics() {
  if (cloudAuthState !== "authenticated" || cloudUser?.isAdmin !== true) return false;
  if (!usageStatisticsWindow) {
    usageStatisticsWindow = usageStatisticsModule.createUsageStatisticsWindow(refs, windowManager, translateText, () => toolManager.getTools(), () => cloudApiBase);
  }
  usageStatisticsWindow.open();
  return true;
}

const commands = {
  newFile() {
    if (!projectIsOpen()) {
      void commands.newProject();
      return;
    }
    commands.newSFile();
  },

  async newProject() {
    if (runActive) stopRunLoop();
    const defaultName = normalizeProjectName(projectState?.name || "project");
    const rawName = await requestTextDialog("New Project", "Project name", defaultName, {
      confirmLabel: "Create",
      cancelLabel: "Cancel"
    });
    if (rawName == null) return;

    if (projectIsOpen()) {
      const dirtyFiles = editor.getDirtyFiles();
      const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Create new project?"));
      if (!ok) return;
    }

    const requestedName = normalizeProjectName(rawName);
    const name = resolveUniqueProjectName(requestedName);
    const exportedLayout = typeof windowManager.exportSavedLayoutState === "function"
      ? normalizeWindowSessionData(windowManager.exportSavedLayoutState())
      : null;
    const desktopLayout = (
      exportedLayout && String(exportedLayout.layoutMode || "").toLowerCase() === "desktop"
    ) ? exportedLayout : null;
    const createdProject = createDefaultProjectData({
      name,
      files: [
        {
          id: "project-file-c0",
          path: "src/main.c",
          source: MINI_C_DEFAULT_TEMPLATE,
          savedSource: MINI_C_DEFAULT_TEMPLATE
        },
        {
          id: "project-file-asm",
          path: "src/main.s",
          source: INITIAL_SOURCE,
          savedSource: INITIAL_SOURCE
        }
      ],
      activeFileId: "project-file-c0",
      settings: {
        ...(store.getState().preferences || preferences)
      },
      layout: desktopLayout
    });
    const opened = openProjectWorkspace(createdProject, { applySettings: false, applyLayout: false });
    if (!opened) {
      postMarsMessage("[error] Failed to create project.");
      return;
    }
    modeController.setMode("c0");
    windowManager.focus("window-main");
    editor.focus();
    if (name !== requestedName) {
      postMarsMessage("[warn] Project name already exists. Created '{name}' instead.", { name: createdProject.rootPath });
    }
    postMarsMessage("Project created: {name}.", { name: createdProject.rootPath });
  },

  newSFile() {
    if (!ensureProjectOpenForAction("creating files")) return;
    if (runActive) stopRunLoop();
    const created = editor.createFile({
      name: "src/untitled.s",
      source: "# new MIPS file\n.text\nmain:\n"
    });
    if (!created) return;
    modeController.setMode("edit");
    windowManager.focus("window-editor");
    editor.focus();
    postMarsMessage("Created '{name}'.", { name: created.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: true });
  },

  newC0File() {
    if (!ensureProjectOpenForAction("creating files")) return;
    if (runActive) stopRunLoop();
    const created = editor.createFile({
      name: "src/untitled.c",
      source: MINI_C_DEFAULT_TEMPLATE
    });
    if (!created) return;
    modeController.setMode("edit");
    windowManager.focus("window-editor");
    editor.focus();
    postMarsMessage("Created '{name}'.", { name: created.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: true });
  },

  openFileFromDisk() {
    if (runActive) stopRunLoop();
    fileInput.value = "";
    fileInput.click();
  },

  async openFileFromBrowserStorage() {
    if (runActive) stopRunLoop();
    const selection = await browserStorageManager.openForLoad();
    if (!selection?.file) return;
    const path = normalizeDiskImportPath(selection.file.name, "untitled.s");
    const classification = classifyProjectFileContent(path, selection.file.source);
    if (!classification.ok) {
      await showUnsupportedProjectFileDialog(path, classification.reason);
      postMarsMessage("[warn] Skipped unsupported file '{name}'.", { name: path });
      return;
    }
    ensureProjectForIncomingFiles("project");
    const opened = editor.openFile(path, selection.file.source, true);
    if (!opened) return;
    modeController.syncForFileName?.(opened?.name || path, { activate: true });
    windowManager.focus("window-main");
    editor.focus();
    postMarsMessage("Opened '{name}' from browser storage.", { name: opened.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: true });
    maybeAssembleAfterOpen();
  },

  openFile() {
    if (runActive) stopRunLoop();
    fileInput.value = "";
    fileInput.click();
  },

  async cloudRefreshSession() {
    await refreshCloudSession({
      silent: false,
      syncProjects: true,
      postSyncStatus: true,
      syncReason: "session refresh"
    });
  },

  async cloudLogin() {
    if (cloudAuthState === "authenticated" && cloudUser) {
      postMarsMessage("Cloud session ready: {name}.", { name: getCloudUserDisplayName(cloudUser) });
      return true;
    }
    return openCloudLoginDialog();
  },

  async cloudRegister() {
    if (cloudAuthState === "authenticated" && cloudUser) {
      postMarsMessage("[info] Cloud session already active: {name}.", { name: getCloudUserDisplayName(cloudUser) });
      return true;
    }
    return openCloudRegisterDialog();
  },

  async cloudPasswordReset() {
    return openCloudPasswordResetDialog();
  },

  async cloudLinkProvider() {
    if (!await ensureCloudAuthenticated("using cloud features")) return false;
    let configured;
    try { configured = await cloudRequestJson("/auth/providers"); }
    catch (error) {
      await runDialogForm({ title: translateText("Linked sign-in methods"), message: cloudAuthError(error),
        sections: [], hideConfirm: true, cancelLabel: translateText("Close"), width: "460px", height: "220px" });
      return false;
    }
    const sections = await cloudSocialSections("link", configured);
    const linked = (configured.connected || []).includes("google");
    return runDialogForm({ title: translateText("Linked sign-in methods"),
      message: translateText(linked ? "Google is linked. Use Google or your existing sign-in method to access this account."
        : sections.length ? "Link Google to sign in to this account with either method. If Google already has an account, you can merge it here."
          : "Social sign-in is unavailable."),
      sections: [{ title: getCloudUserDisplayName(cloudUser), description: String(cloudUser?.email || ""),
        className: "dialog-form-section-compact", fields: [
          ...(/^user-[a-f0-9]{12}$/i.test(String(cloudUser?.username || "")) ? [{
            type: "button", name: "choose-username", label: translateText("Choose a username"),
            onClick: async () => {
              const user = await chooseCloudUsername(cloudUser);
              if (!user) return { close: false };
              setCloudSessionState("authenticated", user, "");
              return { close: true, result: { ok: true, value: true } };
            }
          }] : []), {
          type: "button", name: "reset-password", label: translateText("Reset Password"),
          onClick: async () => {
            const ok = await openCloudPasswordResetDialog(cloudUser?.email || "");
            return ok ? { close: true, result: { ok: true, value: true } } : { close: false };
          }
        }] }, ...sections],
      hideConfirm: true, cancelLabel: translateText("Close"), width: "460px", height: "300px" });
  },

  async cloudVerifyEmail() {
    return openCloudEmailVerificationDialog();
  },

  async cloudLogout() {
    if (cloudAuthState !== "authenticated") {
      postMarsMessage("[info] Cloud session is not signed in.");
      return true;
    }
    try {
      await cloudRequestJson("/logout", { method: "POST", body: {} });
      setCloudSessionState("anonymous", null, "");
      postMarsMessage("Cloud logout complete.");
      return true;
    } catch (error) {
      const message = describeCloudError(error, "Cloud logout failed.");
      setCloudSessionState("error", null, message);
      postMarsMessage("[error] Cloud logout failed: {message}", { message });
      return false;
    }
  },

  async cloudOpenProject() {
    window.WebMarsProjectManager?.open?.("cloud");
    return true;
  },

  async cloudSaveProject() {
    return saveActiveProjectToCloud();
  },

  async cloudSyncProject() {
    if (!projectIsOpen()) return false;
    return syncSelectedProjectWithCloud(projectState.rootPath);
  },

  async cloudSyncAllProjects() {
    return syncAllProjectsWithCloud();
  },

  async publicBrowse() {
    return browsePublicLibrary();
  },

  async publicOpenLink() {
    return openPublicLinkDialog();
  },

  async publicCopyExampleLink() {
    return copyBuiltInExampleLink();
  },

  async publicPublish() {
    return publishActiveProject();
  },

  async publicManage() {
    return manageOwnPublications();
  },

  async closeFile() {
    if (runActive) stopRunLoop();
    const active = editor.getActiveFile();
    if (!active) return;
    if (active && editor.isActiveDirty()) {
      const ok = await confirmCloseDirtyFiles([active], translateText("Close '{name}'?", { name: active.name }));
      if (!ok) return;
    }

    const result = editor.closeActive();
    if (!result) return;
    modeController.setMode("edit");
    windowManager.focus("window-editor");
    editor.focus();
    postMarsMessage("Closed '{name}'.", { name: result.closed.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: projectIsOpen() });
  },

  async closeAllFiles() {
    if (!ensureProjectOpenForAction("closing files")) return;
    if (runActive) stopRunLoop();
    const dirtyFiles = editor.getDirtyFiles();
    const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Close all files?"));
    if (!ok) return;

    const result = editor.closeAll();
    modeController.setMode("edit");
    windowManager.focus("window-editor");
    editor.focus();
    postMarsMessage("Closed {count} file(s).", { count: result.closedCount });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: true });
  },

  openProjectManager() {
    window.WebMarsProjectManager?.open?.();
  },
  async closeProject() {
    if (runActive) stopRunLoop();
    const closed = await closeProjectWorkspace();
    if (!closed) return;
    postMarsMessage("Project closed.");
  },

  saveFileToDisk() {
    const active = editor.getActiveFile();
    if (!active) return;
    downloadText(normalizeFilename(active.name), active.source);
    editor.markActiveSaved();
    postMarsMessage("Saved '{name}'.", { name: normalizeFilename(active.name) });
  },

  async saveFileToDiskAs() {
    const active = editor.getActiveFile();
    if (!active) return;

    const candidate = await requestTextDialog("Save as", "Save as", normalizeFilename(active.name), {
      confirmLabel: "Save",
      cancelLabel: "Cancel"
    });
    if (candidate == null) return;

    const fileName = normalizeFilename(candidate);
    const renamed = editor.renameActive(fileName);
    const target = renamed ?? editor.getActiveFile();
    if (!target) return;
    downloadText(target.name, target.source);
    editor.markActiveSaved();
    postMarsMessage("Saved as '{name}'.", { name: target.name });
  },

  saveFile() {
    const active = editor.getActiveFile();
    if (!active) return;
    if (active.readOnly === true) {
      postMarsMessage("[warn] Read-only files cannot be saved.");
      return;
    }

    const browserResult = saveActiveFileToBrowser(active);
    if (!browserResult.ok) {
      if (browserResult.reason === "quota") {
        postMarsMessage("[warn] Browser storage limit exceeded: {used}/{limit}.", {
          used: formatStoredSourceUsage(browserResult.usageBytes),
          limit: formatStoredSourceUsage(browserResult.maxBytes)
        });
        return;
      }
      postMarsMessage("[error] Failed to save to browser storage.");
      return;
    }

    editor.markActiveSaved();
    const localProjectSave = persistOpenProjectLocally();
    if (!localProjectSave.ok) {
      postMarsMessage("[warn] Active file '{name}' was saved to browser storage, but the project could not be persisted.", {
        name: browserResult.file.name
      });
      return;
    }

    postMarsMessage("Saved active file '{name}' to browser storage ({used}/{limit}).", {
      name: browserResult.file.name,
      used: formatStoredSourceUsage(browserResult.usageBytes),
      limit: formatStoredSourceUsage(browserResult.maxBytes)
    });
    if (projectIsOpen()) {
      postMarsMessage("Project saved: {name}.", { name: projectState.rootPath });
    }
  },

  async saveProjectWorkspace() {
    if (!ensureProjectOpenForAction("saving the project")) return { ok: false, cancelled: true };
    const localProjectSave = persistOpenProjectLocally();
    if (!localProjectSave.ok) return { ok: false, message: "quota" };
    editor.markProjectOwnedSaved?.();
    const finalizedProjectSave = persistOpenProjectLocally();
    if (!finalizedProjectSave.ok) return { ok: false, message: "quota" };
    window.WebMarsUsage?.track("feature_use", "project_save");
    postMarsMessage("Project saved: {name}.", { name: projectState.rootPath });
    return { ok: true, name: projectState.rootPath };
  },

  saveFileAs() {
    return commands.saveFileToDiskAs();
  },

  dumpMemory() {
    const snapshot = engine.getSnapshot({ includeProgram: false });
    const words = Array.isArray(snapshot?.memoryWords) ? snapshot.memoryWords.slice() : [];
    words.sort((left, right) => Number(left?.[0] || 0) - Number(right?.[0] || 0));
    const lines = [
      `# webMARS memory dump (${new Date().toISOString()})`,
      `# words: ${words.length}`,
      "# address        hex         signed",
      ...words.map(([address, value]) => {
        const addr = (Number(address) >>> 0).toString(16).padStart(8, "0");
        const hex = (Number(value) >>> 0).toString(16).padStart(8, "0");
        return `0x${addr}  0x${hex}  ${Number(value) | 0}`;
      })
    ];
    downloadText("memory-dump.txt", `${lines.join("\n")}\n`);
    postMarsMessage(`Memory dumped to file (${words.length} word(s)).`);
  },

  dumpRunIo() {
    downloadText("run-io.txt", refs.messages.run.value || refs.messages.run.textContent || "");
    postMarsMessage("Run I/O dumped to file.");
  },

  assemble() {
    const actionState = getActiveFileActionState();
    if (runActive || runPausedForInput) return;
    if (actionState.activeFile && isMiniCSourceFile(actionState.activeFile.name)) {
      postMarsMessage("[warn] Active file appears to be C0. Use Compile C0 before Assemble.");
      return;
    }

    const assemblyContext = buildAssemblyContext();
    if (!assemblyContext) {
      postMarsMessage("[warn] Open an assembly source (.s/.asm/.mips) before assembling.");
      refreshRuntimeControls();
      return;
    }

    modeController.setMode("execute");
    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runLastTickAt = 0;
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    backstepDepthEstimate = 0;
    clearInputPauseState();
    windowManager.focusForExecution("window-text"); windowManager.focusForExecution("window-data");
    postMarsSystemLine("{action}: assembling {sources}", {
      action: translateText("Assemble"),
      sources: describeAssemblySources(assemblyContext)
    });
    window.WebMarsUsage?.track("feature_use", "assemble");
    const result = runBenchmarkedAssembly(assemblyContext, "assemble");
    reportDiagnostics(result, assemblyContext);

    if (!result.ok) {
      setAssemblyTag("error", "assembly failed");
      postMarsSystemLine("{action}: operation completed with errors.", { action: translateText("Assemble") });
    } else {
      rememberSuccessfulAssemblyContext(assemblyContext);
      postMarsSystemLine("{action}: operation completed successfully.", { action: translateText("Assemble") });
    }

    syncSnapshot(engine.getSnapshot());
  },
  async compileC0() {
    const compileRequestId = ++miniCCompileRequestId;
    miniCCompileInProgress = true;
    try {
      if (runActive || runPausedForInput) return;
      const active = editor.getActiveFile();
      if (!active) {
        postMarsMessage("[warn] No active source file.");
        return;
      }
      if (!isMiniCSourceFile(active.name)) {
        postMarsMessage("[warn] Active file is not a C0 source (.c/.c0): {name}.", {
          name: active.name
        });
        postMarsMessage("Use 'New C0 File' or open a .c/.c0 file before compiling.");
        return;
      }

      const source = String(active.source || "");
      if (!source.trim()) {
        postMarsMessage("[warn] C0 source is empty.");
        return;
      }

      const currentPreferences = store.getState().preferences || preferences;
      window.WebMarsUsage?.track("feature_use", "compile");
      const output = await buildMiniCOutput(active, source, currentPreferences, {
        isCurrent: () => compileRequestId === miniCCompileRequestId
      });
      if (compileRequestId !== miniCCompileRequestId) return;
      if (!output) return;
      miniCCompilerState.lastSourceName = output.sourceName;
      miniCCompilerState.lastGeneratedAsmName = output.generatedAsmName;
      miniCCompilerState.lastGeneratedAsm = output.asm;
      miniCCompilerState.lastCompilerLog = output.log;
      miniCCompilerState.lastCompiledAt = Date.now();
      writeMiniCCompilerOutput(output.log, output.asm);

      if (currentPreferences.miniCOpenOutputWindow !== false || output.ok !== true) {
        revealMiniCCompilerWindow();
      }

      if (output.ok !== true) {
        const errorCount = Array.isArray(output.errors) ? output.errors.length : 1;
        postMarsMessage("Compile C0 failed: {count} error(s).", { count: errorCount });
        postMarsMessage("[mini-c] Compilation failed for '{name}'.", { name: output.sourceName });
        (output.errors || []).slice(0, 8).forEach((diagnostic, index) => {
          postMarsMessage("[mini-c] {entry}", { entry: formatMiniCDiagnosticEntry(diagnostic, index) });
        });
        return;
      }

      postMarsMessage("Compile C0: output generated as '{name}'.", { name: output.generatedAsmName });
      postMarsMessage("[mini-c] {source} -> {target} ({subset}/{abi})", {
        source: output.sourceName,
        target: output.generatedAsmName,
        subset: output.subset,
        abi: output.targetAbi.toUpperCase()
      });
      if (Array.isArray(output.warnings) && output.warnings.length) {
        postMarsMessage("[mini-c] Compilation finished with {count} warning(s).", {
          count: output.warnings.length
        });
      }
      if (currentPreferences.miniCOpenOutputWindow === false) {
        commands.openMiniCAsmAsFile({ closeMiniCWindow: true });
      }
    } catch (error) {
      if (compileRequestId !== miniCCompileRequestId) return;
      const message = error instanceof Error ? error.message : String(error || "Unknown compile error.");
      postMarsMessage("[error] Compile C0 failed unexpectedly: {message}", { message });
    } finally {
      if (compileRequestId === miniCCompileRequestId) miniCCompileInProgress = false;
    }
  },
  step() {
    // Creating/resuming the context inside the click gesture avoids a second
    // browser permission gesture when the stepped instruction later emits MIDI.
    unlockMidiAudio();
    modeController.setMode("execute");
    windowManager.focusForExecution("window-text"); windowManager.focusForExecution("window-data");
    const snapshot = engine.getSnapshot();
    if (!snapshot.assembled) {
      postMarsMessage("The program must be assembled before it can be run.");
      return;
    }
    if (snapshot.halted) {
      postMarsMessage("You must reset before you can execute the program again.");
      return;
    }
    window.WebMarsUsage?.track("feature_use", "step");
    messagesPane.selectRunTab?.();
    const captureRuntimeEvent = typeof toolManager.hasRuntimeEventConsumers === "function"
      && toolManager.hasRuntimeEventConsumers();
    const result = benchmarkCollector.measure("step", () => engine.step({
      includeRuntimeEvent: captureRuntimeEvent
    }), {
      programName: getCurrentProgramName()
    });
    if (!result.ok) {
      postExecutionError(translateText("Step"), result.message, result.faultGroup, result.faultDetail);
      return;
    }

    if (result.runIo && result.message) {
      messagesPane.postRun(result.message, { translate: false });
    }
    if (result.waitingForInput) {
      window.WebMarsUsage?.track("feature_use", "input_wait");
      runPausedForInput = true;
      resumeRunAfterInput = false;
    } else {
      clearInputPauseState();
      incrementBackstepEstimate(1);
    }
    scheduleRuntimeControlRecovery();
    if (result.runtimeEvent && typeof toolManager.onRuntimeEventBatch === "function") {
      toolManager.onRuntimeEventBatch([result.runtimeEvent]);
    }
    const nextSnapshot = resolveStableRuntimeSnapshot(result.snapshot, { expectBackstep: true });
    syncSnapshot(nextSnapshot, {
      force: result.runIo === true || result.waitingForInput === true
    });
    refreshRuntimeControls(nextSnapshot);
    updateBackstepButtonImmediate(getBackstepHistoryLimit() > 0 && clampBackstepEstimate(backstepDepthEstimate) > 0);

    if (result.waitingForInput) {
      messagesPane.focusRunInput();
      return;
    }
    if (result.stoppedOnBreakpoint) window.WebMarsUsage?.track("feature_use", "breakpoint");
    if (result.done) {
      if (result.exception) {
        postExecutionError(translateText("Step"), result.message, result.faultGroup, result.faultDetail);
      } else {
        postExecutionSuccess(translateText("Step"), result.haltReason);
      }
    }
  },  go() {
    // Browsers only allow audio to start from a user gesture. Prime the native
    // context on Run so syscall 31/33 can sound later with no extra dialog.
    unlockMidiAudio();
    modeController.setMode("execute");
    windowManager.focusForExecution("window-text"); windowManager.focusForExecution("window-data");
    if (runActive) return;
    const snapshot = engine.getSnapshot();
    if (!snapshot.assembled) {
      postMarsMessage("The program must be assembled before it can be run.");
      return;
    }
    if (snapshot.halted) {
      postMarsMessage("You must reset before you can execute the program again.");
      return;
    }
    clearInputPauseState();
    window.WebMarsUsage?.track("feature_use", "run");
    runStopRequested = false;
    runActive = true;
    runLastTickAt = performance.now();
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    syncButtons(snapshot);
    if (typeof toolManager.hasSnapshotConsumers === "function" && toolManager.hasSnapshotConsumers()) {
      toolManager.onSnapshot(snapshot);
    }
    updateNoInteractionUiMode();
    postMarsSystemLine("{action}: running {name}", {
      action: translateText("Go"),
      name: getCurrentProgramName()
    }, { activate: false });
    messagesPane.selectRunTab?.();
    startRunBenchmark("go", snapshot);
    runLoopTick();
  },
  pause() {
    if (!runActive) {
      postMarsMessage("[warn] Runtime is not running.");
      return;
    }
    window.WebMarsUsage?.track("feature_use", "pause");
    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runLastTickAt = 0;
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    clearInputPauseState();
    syncSnapshot(engine.getSnapshot(), { force: true });
    postMarsSystemLine("{action}: execution paused by user: {name}", {
      action: translateText("Go"),
      name: getCurrentProgramName()
    });
    messagesPane.selectMarsTab?.();
    finishRunBenchmark("paused");
  },
  stop() {
    if (!runActive && !runPausedForInput) {
      const snapshot = engine.getSnapshot();
      if (!snapshot.assembled) {
        postMarsMessage("[warn] No assembled program to stop.");
        return;
      }
    }

    terminateRunByUser();
  },
  backstep() {
    modeController.setMode("execute");
    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runLastTickAt = 0;
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    clearInputPauseState();
    windowManager.focusForExecution("window-text"); windowManager.focusForExecution("window-data");
    const snapshot = engine.getSnapshot();
    if (!snapshotHasProgramRows(snapshot)) {
      refreshRuntimeControls(snapshot);
      return;
    }
    const result = benchmarkCollector.measure("backstep", () => engine.backstep(), {
      programName: getCurrentProgramName()
    });
    if (!result.ok) {
      backstepDepthEstimate = 0;
      scheduleRuntimeControlRecovery();
      refreshRuntimeControls(snapshot);
      postMarsMessage("[warn] {message}", { message: result.message });
      return;
    }
    window.WebMarsUsage?.track("feature_use", "backstep");
    decrementBackstepEstimate(1);
    scheduleRuntimeControlRecovery();
    if (result.runtimeEvent && typeof toolManager.onBackstep === "function") {
      toolManager.onBackstep(result.runtimeEvent);
    }
    const nextSnapshot = resolveStableRuntimeSnapshot(result.snapshot);
    syncSnapshot(nextSnapshot);
    refreshRuntimeControls(nextSnapshot);
    updateBackstepButtonImmediate(hasAvailableBackstep(nextSnapshot));
  },
  reset() {
    modeController.setMode("execute");
    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runLastTickAt = 0;
    runStepCarry = 0;
    runLastUiSyncAt = 0;
    backstepDepthEstimate = 0;
    clearInputPauseState();
    benchmarkCollector.measure("reset", () => engine.reset(), {
      programName: getCurrentProgramName()
    });
    messagesPane.clearInputRequest();

    let assemblyContext = buildLastSuccessfulAssemblyContext();
    let assembleResult = null;
    if (assemblyContext) {
      assembleResult = runBenchmarkedAssembly(assemblyContext, "reset");
    } else {
      const activeFile = editor.getActiveFile();
      const preferredAssemblyTarget = (activeFile && isAssemblySourceFile(activeFile.name))
        ? {
          preferredFileId: String(activeFile.id || ""),
            preferredSourceName: String(activeFile.name || ""),
            benchmarkTrigger: "reset"
          }
        : { ...lastSuccessfulAssemblySelection, benchmarkTrigger: "reset" };
      ({ result: assembleResult, assemblyContext } = assembleFromEditor(preferredAssemblyTarget));
    }
    if (assemblyContext && assembleResult) {
      reportDiagnostics(assembleResult, assemblyContext);
      if (!assembleResult.ok) {
        postMarsRaw("Unable to reset.  Please close file then re-open and re-assemble.\n");
      } else {
        rememberSuccessfulAssemblyContext(assemblyContext);
        window.WebMarsUsage?.track("feature_use", "reset");
        postRunSystemLine("{action}: reset completed.", { action: translateText("Reset") });
        messagesPane.selectRunTab?.();
      }
    }

    syncSnapshot(engine.getSnapshot());
  },
  clearBreakpoints() {
    engine.clearBreakpoints?.();
    syncSnapshot(engine.getSnapshot());
    postMarsMessage(translateText("Breakpoint {state}: {address}.", { state: "cleared", address: "all" }));
  },
  toggleAllBreakpoints() {
    const enabled = engine.toggleAllBreakpoints?.() !== false;
    syncSnapshot(engine.getSnapshot());
    postMarsMessage(translateText("Breakpoint {state}: {address}.", {
      state: enabled ? "enabled" : "disabled",
      address: "all"
    }));
  },
  undo() {
    modeController.setMode("edit");
    if (editor.undo()) editor.focus();
  },
  redo() {
    modeController.setMode("edit");
    if (editor.redo()) editor.focus();
  },
  cut() { refs.editor.focus(); document.execCommand("cut"); },
  copy() { refs.editor.focus(); document.execCommand("copy"); },
  paste() { refs.editor.focus(); document.execCommand("paste"); },

  selectAll() {
    refs.editor.focus();
    refs.editor.select();
  },
  openMiniCAsmAsFile(options = {}) {
    const asm = String(miniCCompilerState.lastGeneratedAsm || "").trim();
    if (!asm) {
      postMarsMessage("[warn] No generated Mini-C output to open.");
      return;
    }
    ensureProjectForIncomingFiles("project");
    const fileName = miniCCompilerState.lastGeneratedAsmName || "program.generated.s";
    const opened = editor.openFile(fileName, `${miniCCompilerState.lastGeneratedAsm}`, true);
    if (!opened) return;
    modeController.setMode("edit");
    windowManager.focus("window-editor");
    editor.focus();
    if (options.closeMiniCWindow !== false) hideMiniCCompilerWindow();
    postMarsMessage("Opened generated ASM as '{name}'.", { name: opened.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: true });
  },
  async copyMiniCAsm() {
    const asm = String(miniCCompilerState.lastGeneratedAsm || "");
    if (!asm.trim()) {
      postMarsMessage("[warn] No generated Mini-C output to copy.");
      return;
    }
    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(asm);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && refs.miniC?.asm) {
      refs.miniC.asm.focus();
      refs.miniC.asm.select();
      copied = document.execCommand("copy") === true;
    }
    if (copied) postMarsMessage("Generated ASM copied to clipboard.");
    else postMarsMessage("[warn] Could not copy generated ASM to clipboard.");
  },
  clearMiniCOutput() {
    miniCCompilerState.lastSourceName = "";
    miniCCompilerState.lastGeneratedAsmName = "";
    miniCCompilerState.lastGeneratedAsm = "";
    miniCCompilerState.lastCompilerLog = "";
    miniCCompilerState.lastCompiledAt = 0;
    writeMiniCCompilerOutput("", "");
    postMarsMessage("Mini-C output cleared.");
  },
  async find() {
    const query = await requestTextDialog("Find", "Find text", "");
    if (!query) return;

    const source = store.getState().sourceCode;
    const start = refs.editor.selectionEnd ?? 0;
    let idx = source.indexOf(query, start);
    if (idx < 0) idx = source.indexOf(query);

    if (idx < 0) {
      postMarsMessage("[warn] '{query}' not found.", { query });
      return;
    }

    refs.editor.focus();
    refs.editor.setSelectionRange(idx, idx + query.length);
    postMarsMessage("Found '{query}' at offset {offset}.", { query, offset: idx });
  },
  toggleShowLabelsWindow() { togglePreference("showLabelsWindow", "Show Labels Window (symbol table)"); },
  async toggleProgramArguments() {
    const current = store.getState().preferences;
    if (current.programArguments) {
      updatePreferencesPatch({
        programArguments: false
      }, translateText("Setting updated: {label} = {value}.", {
        label: translateText("Program arguments provided to MIPS program"),
        value: false
      }));
      return;
    }

    const args = await requestTextDialog(
      "Program Arguments",
      "Program arguments provided to MIPS program",
      current.programArgumentsText || "",
      {
        placeholder: translateText("arg1 arg2 \"arg with spaces\"")
      }
    );
    if (args == null) return;

    updatePreferencesPatch({
      programArguments: true,
      programArgumentsText: String(args)
    });
    postMarsMessage("Program arguments enabled: {args}.", {
      args: String(args || "").trim() || '""'
    });
  },
  togglePopupSyscallInput() { togglePreference("popupSyscallInput", "Popup dialog for input syscalls"); },
  toggleEditorAutoIndent() { togglePreference("editorAutoIndent", "Auto-indent on Enter"); },
  toggleSplitMessagesRunIo() { togglePreference("splitMessagesRunIo", "Separate Mars Messages from Run I/O"); },
  toggleAddressDisplayBase() { togglePreference("displayAddressesHex", "Addresses displayed in hexadecimal"); },
  toggleValueDisplayBase() { togglePreference("displayValuesHex", "Values displayed in hexadecimal"); },
  toggleAssembleOnOpen() { togglePreference("assembleOnOpen", "Assemble file upon opening"); },
  toggleAssembleAll() { togglePreference("assembleAll", "Assemble all files in directory"); },
  toggleWarningsAreErrors() { togglePreference("warningsAreErrors", "Assembler warnings are considered errors"); },
  toggleStartAtMain() { togglePreference("startAtMain", "Initialize Program Counter to global 'main' if defined"); },
  toggleExtendedAssembler() { togglePreference("extendedAssembler", "Permit extended (pseudo) instructions and formats"); },
  toggleDelayedBranching() { togglePreference("delayedBranching", "Delayed branching"); },
  toggleStrictMarsCompatibility() { togglePreference("strictMarsCompatibility", "Strict MARS 4.5 compatibility mode"); },
  toggleSelfModifyingCode() { togglePreference("selfModifyingCode", "Self-modifying code"); },
  toggleMiniCOutputWindow() { togglePreference("miniCOpenOutputWindow", "Open Mini-C output window after compile"); },
  showCloudServerPreferences() { openCloudServerPreferencesDialog(); },
  async clearLocalData() {
    const confirmed = await requestConfirmDialog(
      "Reset Local Data",
      translateText("Delete localStorage data and loaded states, then restart with a clean default project?"),
      {
        confirmLabel: "Delete and Restart",
        cancelLabel: "Cancel"
      }
    );
    if (!confirmed) return;

    clearRunTimer();
    runActive = false;
    runStopRequested = false;
    runPausedForInput = false;
    resumeRunAfterInput = false;
    messagesPane.clearInputRequest();

    enterResetReloadMode();
    const removedCount = clearRecoverableLocalStorageData();
    postMarsMessage("Cleared local data entries: {count}. Restarting...", { count: removedCount });
    window.setTimeout(() => {
      window.location.reload();
    }, 40);
  },
  async manageProjectStates() {
    if (!ensureProjectOpenForAction("managing state slots")) return;
    const slotOptions = Array.from({ length: PROJECT_STATE_SLOT_COUNT }, (_entry, index) => {
      const slot = projectState.states?.[index];
      const label = slot?.label ? `#${index + 1} - ${slot.label}` : `#${index + 1}`;
      return {
        value: String(index + 1),
        label
      };
    });
    const result = await runDialogForm({
      title: translateText("Store/Load state"),
      message: translateText("Saves files, preferences and layout, not execution progress."),
      confirmLabel: translateText("Apply"),
      cancelLabel: translateText("Cancel"),
      width: "500px",
      height: "330px",
      sections: [
        {
          title: translateText("Action"),
          fields: [
            {
              name: "action",
              label: translateText("Action"),
              type: "select",
              value: "store",
              options: [
                { value: "store", label: translateText("Store") },
                { value: "load", label: translateText("Load") }
              ]
            },
            {
              name: "slot",
              label: translateText("Slot"),
              type: "select",
              value: "1",
              options: slotOptions
            },
            {
              name: "label",
              label: translateText("Label"),
              type: "text",
              value: ""
            }
          ]
        }
      ]
    }, {
      windowIdPrefix: "window-project-states",
      left: "230px",
      top: "130px",
      width: "500px",
      height: "330px"
    });
    if (!result?.ok) return;

    const values = result.value || {};
    const action = String(values.action || "store").trim().toLowerCase() === "load" ? "load" : "store";
    const parsedSlot = Number.parseInt(String(values.slot || "1"), 10);
    const slotIndex = Math.max(0, Math.min(PROJECT_STATE_SLOT_COUNT - 1, (Number.isFinite(parsedSlot) ? parsedSlot : 1) - 1));
    if (action === "store") {
      const snapshot = buildProjectStateSnapshot();
      if (!snapshot) {
        postMarsMessage("[warn] Failed to capture project state.");
        return;
      }
      const rawLabel = String(values.label || "").trim();
      const label = rawLabel || new Date().toLocaleString();
      const previousProjectState = projectState;
      const nextStates = normalizeProjectStateSlots(projectState.states);
      nextStates[slotIndex] = {
        label,
        savedAt: Date.now(),
        snapshot
      };
      projectState = normalizeProjectData({
        ...projectState,
        states: nextStates
      }) || projectState;
      if (!persistProjectNow({ syncFromEditor: true })) {
        projectState = previousProjectState;
        postMarsMessage("[error] Failed to save to browser storage.");
        return;
      }
      postMarsMessage("State stored in slot {slot}.", { slot: slotIndex + 1 });
      return;
    }

    const slot = Array.isArray(projectState.states) ? projectState.states[slotIndex] : null;
    if (!slot || !slot.snapshot) {
      postMarsMessage("[warn] Slot {slot} is empty.", { slot: slotIndex + 1 });
      return;
    }
    const loaded = applyProjectStateSnapshot(slot.snapshot);
    if (!loaded) {
      postMarsMessage("[error] Failed to load slot {slot}.", { slot: slotIndex + 1 });
      return;
    }
    postMarsMessage("State loaded from slot {slot}.", { slot: slotIndex + 1 });
  },
  resetLayout() {
    if (typeof windowManager.resetBaseLayoutToDefault !== "function") return;
    windowManager.resetBaseLayoutToDefault();
    postMarsMessage("Layout reset to default.");
    scheduleWorkspacePersist();
    scheduleProjectPersist({ syncFromEditor: false });
  },
  saveLayout() {
    if (typeof windowManager.saveLayoutToStorage !== "function") return;
    const result = windowManager.saveLayoutToStorage();
    if (!result?.saved || !result.snapshot) {
      postMarsMessage("[error] Failed to save layout.");
      return;
    }
    postMarsMessage("Layout saved ({count} window(s)).", {
      count: Array.isArray(result.snapshot.windows) ? result.snapshot.windows.length : 0
    });
    scheduleWorkspacePersist();
    scheduleProjectPersist({ syncFromEditor: false });
  },
  loadLayout() {
    const supportsLoad = typeof windowManager.loadLayoutFromStorage === "function";
    const supportsApply = typeof windowManager.applySavedLayoutState === "function";
    if (!supportsLoad || !supportsApply) return;

    const loaded = windowManager.loadLayoutFromStorage({
      skipLayoutRefresh: true,
      skipDesktopPersist: true
    });
    if (!loaded?.loaded || !loaded.snapshot) {
      if (typeof windowManager.resetBaseLayoutToDefault === "function") {
        windowManager.resetBaseLayoutToDefault();
      }
      postMarsMessage("[warn] No saved layout found. Default layout loaded.");
      scheduleWorkspacePersist();
      scheduleProjectPersist({ syncFromEditor: false });
      return;
    }

    const toolIdsToRestore = Array.from(new Set(
      loaded.snapshot.windows
        .filter((entry) => entry && typeof entry === "object" && entry.hidden !== true)
        .map((entry) => String(entry.toolId || "").trim())
        .filter(Boolean)
    ));
    toolIdsToRestore.forEach((toolId) => toolManager.open(toolId));

    windowManager.applySavedLayoutState(loaded.snapshot, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
    if (toolIdsToRestore.length) {
      window.setTimeout(() => {
        windowManager.applySavedLayoutState(loaded.snapshot, {
          skipLayoutRefresh: false,
          skipDesktopPersist: true
        });
        persistWorkspaceSession();
      }, 420);
    }

    postMarsMessage("Saved layout loaded ({count} window(s)).", {
      count: Array.isArray(loaded.snapshot.windows) ? loaded.snapshot.windows.length : 0
    });
    scheduleWorkspacePersist();
    scheduleProjectPersist({ syncFromEditor: false });
  },

  showInterfacePreferences() { openInterfacePreferencesPanel(); },
  showRuntimeMemoryPreferences() { openRuntimeMemoryPreferencesPanel(); },
  showMiniCCompilerPreferences() { openMiniCCompilerPreferencesPanel(); },
  openTool(toolId) { toolManager.open(toolId); },
  revealWindow(windowId, toolId = "") {
    const windowIdText = String(windowId || "").trim();
    const toolIdText = String(toolId || "").trim();
    if (toolIdText) toolManager.open(toolIdText);
    const revealOptions = { show: true, scroll: true, behavior: "smooth" };
    const revealed = typeof windowManager.reveal === "function"
      ? windowManager.reveal(windowIdText, revealOptions)
      : false;

    if (revealed) return;
    if (!windowIdText) return;

    if (typeof windowManager.show === "function") windowManager.show(windowIdText);
    if (typeof windowManager.focus === "function") windowManager.focus(windowIdText);

    const node = document.getElementById(windowIdText);
    const stacked = refs.root?.classList?.contains("desktop-stacked") === true
      || refs.windows?.desktop?.classList?.contains("desktop-stacked") === true;
    if (stacked && node instanceof HTMLElement) {
      node.scrollIntoView({ behavior: "smooth", block: "start", inline: "nearest" });
    }
  },
  getViewMenuItems() {
    const entries = typeof windowManager.getWindowEntries === "function"
      ? windowManager.getWindowEntries()
      : [];
    const actions = [
      { label: "Full screen", command: "toggleFullScreen", check: () => isFullScreenActive() },
      "-",
      { label: "Reset layout", command: "resetLayout" },
      { label: "Save layout", command: "saveLayout" },
      { label: "Load layout", command: "loadLayout" }
    ];
    if (!entries.length) return actions;

    const nativeOrder = ["window-main", "window-messages", "window-registers", "window-project"];
    const alwaysHiddenIds = new Set(["window-help-doc"]);

    const listedEntries = entries.filter((entry) => {
      if (!entry || alwaysHiddenIds.has(String(entry.id || ""))) return false;
      if (nativeOrder.includes(String(entry.id || ""))) return true;
      // For non-base windows, list only when they are actually open.
      return entry.hidden !== true;
    });
    if (!listedEntries.length) return actions;

    const fixedOrder = ["window-browser-storage", "window-help", "window-help-about"];

    const score = (entry) => {
      const nativeIndex = nativeOrder.indexOf(entry.id);
      if (nativeIndex >= 0) return nativeIndex;
      const fixedIndex = fixedOrder.indexOf(entry.id);
      if (fixedIndex >= 0) return 10 + fixedIndex;
      if (entry.kind === "tool") return 30;
      return 20;
    };

    const sorted = [...listedEntries].sort((a, b) => {
      const scoreDelta = score(a) - score(b);
      if (scoreDelta !== 0) return scoreDelta;
      return String(a.title || a.id).localeCompare(String(b.title || b.id));
    });

    const windowItems = sorted.map((entry) => ({
      label: entry.title || entry.id,
      command: () => commands.revealWindow(entry.id, entry.toolId || ""),
      check: () => entry.hidden !== true
    }));
    return [...actions, "-", ...windowItems];
  },

  getExampleMenuItems() {
    const categoryOrder = [
      ...EXAMPLE_CATEGORY_ORDER,
      ...runtimeExampleFiles
        .map((example) => example.category)
        .filter((category, index, values) => category && !EXAMPLE_CATEGORY_ORDER.includes(category) && values.indexOf(category) === index)
    ];

    return categoryOrder
      .map((category) => {
        const items = runtimeExampleFiles
          .filter((example) => example.category === category)
          .map((example) => ({
            label: getExampleDisplayLabel(example),
            command: () => commands.openExample(example)
          }));
        if (!items.length) return null;
        return {
          label: category,
          submenu: items
        };
      })
      .filter(Boolean);
  },

  async openExample(example) {
    if (runActive) stopRunLoop();
    try {
      ensureProjectForIncomingFiles("project");
      const variant = await loadLocalizedExample(example);
      const files = Array.isArray(variant?.files) ? variant.files : [];
      const mainFile = files.find((file) => file.main) || files[0];
      if (!mainFile) throw new Error(translateText("Failed to load file."));
      const openedFiles = files.map((file) => editor.openFile(file.name, file.source, file === mainFile)).filter(Boolean);
      const opened = openedFiles.find((file) => file.name === mainFile.name) || openedFiles[0];
      if (!opened) throw new Error(translateText("Browser storage limit exceeded: {used}/{limit}.", {
        used: formatStoredSourceUsage(computeProjectLibraryUsageBytes(projectLibraryState)),
        limit: formatStoredSourceUsage(ONLINE_SOURCE_MAX_BYTES)
      }));
      modeController.syncForFileName?.(opened?.name || mainFile.name, { activate: true });
      windowManager.focus("window-editor");
      editor.focus();
      postMarsMessage("Opened example '{name}'.", { name: opened.name });
      window.WebMarsUsage?.exampleOpened(example.id);
      syncProjectFromEditor(true);
      scheduleProjectPersist({ syncFromEditor: true });
      maybeAssembleAfterOpen();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      postMarsMessage("[error] Failed to open example '{label}': {message}", {
        label: getExampleDisplayLabel(example),
        message
      });
    }
  },

  toggleFullScreen() { void toggleFullScreen(); },


  helpHub() { helpSystem.open("mips", "basic"); window.WebMarsUsage?.track("feature_use", "help"); },
  helpManual() { helpSystem.openManual(publicLibraryModule?.config?.manualUrl || "./manual/"); window.WebMarsUsage?.track("feature_use", "help"); },
  helpWelcome() { return openWelcomeDialog(); },
  helpTeacherKit() { openTeacherKitDocument(); window.WebMarsUsage?.track("feature_use", "teacher_kit"); },
  helpMipsPdf() { helpSystem.openDocument("./help/mipsref.pdf", "MIPS Reference PDF"); },
  helpUsageStatistics() { openUsageStatistics(); },
  helpFeedback() { void window.WebMarsFeedback?.open(); },
  helpAbout() { helpSystem.openAbout(); }
};

// Project manager actions are deliberately routed through the existing runtime
// so opening a row updates the active editor, project tree and persistence in
// one transaction instead of creating a second project state.
window.addEventListener("webmars:project-open", async (event) => {
  const item = event.detail?.item;
  if (!item) return;
  try {
    if (item.location === "local") {
      const project = normalizeProjectData(item.source);
      if (!project || !openProjectWorkspace(project, { applySettings: true, applyLayout: true })) {
        throw new Error(translateText("[error] Failed to open project '{name}'.", { name: item.name }));
      }
      windowManager.focus("window-main");
      postMarsMessage("Project loaded: {name}.", { name: project.name });
      return;
    }
    if (item.location === "cloud") {
      const record = await loadCloudProject(item.source?.id ?? item.source?.numericId);
      const imported = importCloudProjectRecord(record, { open: true });
      if (!imported) throw new Error(translateText("[error] Failed to open project '{name}'.", { name: item.name }));
      postMarsMessage("Project loaded: {name}.", { name: imported.name });
      return;
    }
  } catch (error) {
    postMarsMessage("[error] Failed to load example: {message}", { message: String(error?.message || error) });
  }
});
window.addEventListener("webmars:project-copy-public", (event) => {
  const publication = event.detail?.item?.source;
  if (!publication) return;
  try {
    const project = materializePublicProject(publication);
    if (!project || !openProjectWorkspace(project, { applySettings: false, applyLayout: false })) {
      throw new Error(translateText("Failed to load file."));
    }
    postMarsMessage("Opened public project '{name}' as an independent local copy.", { name: project.name });
  } catch (error) {
    postMarsMessage("[error] Failed to load example: {message}", { message: String(error?.message || error) });
  }
});
window.addEventListener("webmars:project-new", () => { void commands.newProject(); });
window.addEventListener("webmars:project-manager-show", () => {
  modeController.setMode("project");
  windowManager.focus("window-main");
  renderProjectTree(true);
});
window.WebMarsProjectManagerBridge = {
  importLocal(project) {
    // Manager imports share the runtime quota checks and live catalogue.
    if (findProjectInLibrary(project.rootPath)) return false;
    return Boolean(upsertProjectInLibrary(project));
  },
  restoreLocal(project, trashId) {
    if (findProjectInLibrary(project.rootPath)) return false;
    const trashKey = "webmars-project-trash-v1";
    let previous;
    try {
      previous = window.localStorage.getItem(trashKey);
      const trash = previous ? JSON.parse(previous) : [];
      if (!Array.isArray(trash) || !trash.some((entry) => entry.id === trashId)) return false;
      window.localStorage.setItem(trashKey, JSON.stringify(trash.filter((entry) => entry.id !== trashId)));
    } catch { return false; }
    if (!upsertProjectInLibrary(project)) {
      restoreProjectStorageValue(trashKey, previous);
      return false;
    }
    renderProjectTree(true);
    return true;
  },
  async sync(rootPath, direction = "sync") {
    return syncSelectedProjectWithCloud(rootPath, direction);
  },
  async action(action, item) {
    if (item.location === "mine") return performOwnPublicationAction({ publication: item.source, action });
    if (item.location !== "cloud") return false;
    const id = Number(item.source?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    if (action === "rename") {
      const name = await requestTextDialog("Rename", "Name", item.name, { confirmLabel: "Rename", cancelLabel: "Cancel" });
      if (!name || name === item.name) return false;
      await cloudRequestJson(`/projects/${id}`, { method: "PUT", headers: { "If-Match": item.source.etag }, body: { name } });
      return true;
    }
    if (action === "delete") {
      const confirmed = await requestConfirmDialog("Delete Project", translateText("Delete project '{name}'?", { name: item.name }), { confirmLabel: "Delete", cancelLabel: "Cancel" });
      if (!confirmed) return false;
      await cloudRequestJson(`/v2/projects/${id}/trash`, { method: "POST", headers: { "If-Match": item.source.etag } });
      return true;
    }
    return false;
  },
  login: () => commands.cloudLogin()
};
window.WebMarsProjectManager?.mount?.();

// Double-tapping the mobile View tab asks for full screen; the mode bar has no
// access to the command table, so it announces the intent instead.
window.addEventListener("webmars:toggle-fullscreen", () => {
  void toggleFullScreen();
});

function getEditorTabContextState(fileId = "") {
  const normalizedFileId = String(fileId || "").trim();
  const files = editor.getFiles();
  const file = files.find((entry) => String(entry?.id || "") === normalizedFileId) || null;
  const dirty = Boolean(file && String(file.source ?? "") !== String(file.savedSource ?? ""));
  return { file, canSave: Boolean(file && !file.readOnly && dirty) };
}

function activateEditorTabContextFile(fileId = "") {
  const normalizedFileId = String(fileId || "").trim();
  if (!normalizedFileId) return editor.getActiveFile() || null;
  const active = editor.activateFile(normalizedFileId) || editor.getActiveFile() || null;
  modeController.syncForFileName?.(active?.name || "", { activate: true });
  return active;
}

async function runEditorTabContextCommand(fileId, action) {
  const state = getEditorTabContextState(fileId);
  if (!state.file || (action !== "close" && !state.canSave)) return;
  if (activateEditorTabContextFile(state.file.id)?.id !== state.file.id) return;
  if (action !== "close") commands.saveFile();
  if (action !== "save") await commands.closeFile();
}

const menuSystem = createMenuSystem(refs, commands, () => store.getState(), toolManager);
const contextMenu = window.WebMarsFileManager;

function contextAction(label, run, disabled = false) {
  return { label, run, disabled };
}

function contextButton(label, button) {
  return button && contextAction(label, () => button.click(), button.disabled);
}

async function copyContextText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    postMarsMessage("Clipboard access was blocked.");
  }
}

async function editContextSelection(field, action) {
  const doc = field.ownerDocument;
  field.focus({ preventScroll: true });
  const { value, selectionStart: start, selectionEnd: end } = field;
  if (action !== "paste" && doc.execCommand(action)) return;

  try {
    const clipboard = doc.defaultView.navigator.clipboard;
    if (action === "copy" || action === "cut") {
      if (start == null) throw new Error("Selection is not exposed");
      await clipboard.writeText(value.slice(start, end));
      if (action === "copy") return;
    }
    const text = action === "paste" ? await clipboard.readText() : "";
    if (!field.isConnected || field.disabled || field.readOnly || doc.activeElement !== field
      || field.value !== value || field.selectionStart !== start || field.selectionEnd !== end) return;
    const command = action === "cut" ? "delete" : "insertText";
    if (!doc.execCommand(command, false, text)) {
      if (start == null) throw new Error("Selection is not exposed");
      field.setRangeText(text, start, end, "end");
      field.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    }
  } catch {
    postMarsMessage("Clipboard access was blocked.");
  }
}

function getTextContextActions(field) {
  const actions = [];
  const editable = !field.readOnly && !field.disabled;
  const canCopy = field.type !== "password"
    && (field.selectionStart == null ? Boolean(field.value) : field.selectionStart !== field.selectionEnd);
  if (field === refs.editor) {
    const file = editor.getActiveFile();
    actions.push(
      contextAction("Undo", commands.undo, !editable || (file?.undoStack?.length ?? 0) < 2),
      contextAction("Redo", commands.redo, !editable || !file?.redoStack?.length),
      "-"
    );
  }
  actions.push(
    contextAction("Cut", () => editContextSelection(field, "cut"), !editable || !canCopy),
    contextAction("Copy", () => editContextSelection(field, "copy"), !canCopy)
  );
  if (editable) actions.push(contextAction("Paste", () => editContextSelection(field, "paste")));
  actions.push(contextAction("Select All", () => { field.focus(); field.select(); }, !field.value));
  if (field === refs.editor) actions.push(contextAction("Find", commands.find));
  const clear = field === refs.messages.mars ? refs.messages.clearMars
    : field === refs.messages.run ? refs.messages.clearRun : null;
  if (clear) actions.push("-", contextAction("Clear", () => clear.click(), !field.value));
  return actions;
}

function getWindowContextActions(win) {
  if (!win) return [];
  const min = win.querySelector('[data-win-action="min"]');
  const max = win.querySelector('[data-win-action="max"]');
  const close = win.querySelector('[data-win-action="close"]');
  return [
    contextButton(win.classList.contains("window-minimized") ? "Restore" : "Minimize", min?.getClientRects().length ? min : null),
    contextButton(win.classList.contains("window-maximized") ? "Restore" : "Maximize", max?.getClientRects().length ? max : null),
    contextButton("Close", close?.getClientRects().length ? close : null)
  ].filter(Boolean);
}

function getAppContextActions(target, frame) {
  const tab = target.closest("#editor-file-tabs [data-file-id]");
  if (tab) {
    const fileId = tab.dataset.fileId;
    const state = getEditorTabContextState(fileId);
    if (state.file) return [
      contextAction("Close", () => runEditorTabContextCommand(fileId, "close")),
      contextAction("Save", () => runEditorTabContextCommand(fileId, "save"), !state.canSave),
      contextAction("Save and Close", () => runEditorTabContextCommand(fileId, "saveAndClose"), !state.canSave)
    ];
  }

  const field = target.closest("textarea, input");
  if (field && (typeof field.selectionStart === "number" || field.type === "email") && !field.disabled) {
    return getTextContextActions(field);
  }
  if (target.closest("#editor-surface")) return getTextContextActions(refs.editor);

  const toolbarGroup = target.closest(".toolbar-file-group, .toolbar-run-group");
  if (toolbarGroup) {
    return [...toolbarGroup.querySelectorAll("button.tool-btn")]
      .filter((button) => button.getClientRects().length)
      .map((button) => contextButton(button.textContent.trim(), button));
  }

  const anchor = target.closest("a[href]");
  const selection = target.ownerDocument.getSelection()?.toString();
  const cell = target.closest("td");
  const text = selection || cell?.textContent.trim() || target.closest("#labels-list li")?.textContent.trim();
  const actions = text ? [contextAction("Copy", () => copyContextText(text))] : [];
  if (anchor && /^(https?:|mailto:)$/.test(anchor.protocol)) {
    const url = anchor.href;
    actions.push(contextAction("Open", () => anchor.click()), contextAction("Copy Link", () => copyContextText(url)));
  }
  const win = (frame || target).closest(".desktop-window");
  if (target.closest(".window-titlebar")) return getWindowContextActions(win);

  const instruction = target.closest("tr[data-text-address]");
  if (instruction) {
    actions.push(contextAction("Copy Address", () => copyContextText(toHex(Number(instruction.dataset.textAddress)))));
    const breakpoint = instruction.querySelector("[data-breakpoint-address]");
    if (breakpoint) actions.push(contextButton("Toggle Breakpoint", breakpoint));
  }
  if (target.closest(".execute-text-window")) {
    actions.push(contextAction("Clear all breakpoints", commands.clearBreakpoints, !refs.execute.textBody.querySelector("[data-breakpoint-address]:checked")));
  }
  if (target.closest(".execute-data-window")) {
    if (cell?.hasAttribute("data-data-address")) {
      actions.push(contextAction("Copy Address", () => copyContextText(toHex(Number(cell.dataset.dataAddress)))));
    }
    actions.push(
      contextButton("Previous page", refs.execute.dataNavPrev),
      contextButton("Next page", refs.execute.dataNavNext),
      contextAction("Dump Memory...", commands.dumpMemory)
    );
  }
  const messages = target.closest("#panel-mars-messages, #panel-run-io");
  if (messages) {
    actions.push(contextButton("Clear", messages.querySelector(".messages-clear-btn")));
  }
  const button = target.closest("button");
  if (button && button.closest(".toolbar, .menu-bar, .subtabs") && button.getClientRects().length) {
    const label = button.getAttribute("aria-label") || button.textContent.trim() || button.title;
    if (label) actions.push(contextButton(label, button));
  }
  if (win?.classList.contains("tool-window") || frame) actions.push(...getWindowContextActions(win));
  if (!actions.some(Boolean)) {
    if (!win || target.closest("#main-panel-project")) {
      actions.push(contextAction("New Project", commands.newProject), contextAction("Open from Disk...", commands.openFileFromDisk));
    }
    actions.push(contextAction("Help", commands.helpHub), contextAction("Open the Manual", commands.helpManual));
  }
  return actions.filter(Boolean);
}

function openAppContextMenu(event, frame = null) {
  const target = event.target;
  if (target?.nodeType !== 1 || !refs.root.contains(frame || target)) return;
  menuSystem.hide();
  if (event.defaultPrevented) return;

  const actions = getAppContextActions(target, frame);
  if (!actions.some((action) => action !== "-" && !action.disabled)) {
    actions.push(contextAction("Help", commands.helpHub));
  }
  const position = contextMenu.contextMenuPosition(event, target);
  if (frame) {
    const bounds = frame.getBoundingClientRect();
    position.x += bounds.left + frame.clientLeft;
    position.y += bounds.top + frame.clientTop;
  }
  const invoker = target.closest("textarea, input, button, a[href], [tabindex]") || target.ownerDocument.activeElement;
  event.preventDefault();
  contextMenu.openContextMenu(actions.map((action, id) => action === "-" ? "-" : {
    id: String(id), label: translateText(action.label), disabled: action.disabled
  }), position, (id) => { void actions[id].run(); }, "", invoker);
}

function handleAppContextKey(event, frame = null) {
  if (event.defaultPrevented || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return;
  const target = event.target;
  if (target?.nodeType !== 1 || !refs.root.contains(frame || target)) return;
  if (frame) {
    openAppContextMenu(event, frame);
  } else if (!target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))) {
    event.preventDefault();
  }
}

document.addEventListener("contextmenu", (event) => openAppContextMenu(event));
document.addEventListener("keydown", (event) => handleAppContextKey(event));
document.addEventListener("load", (event) => {
  const frame = event.target;
  if (!(frame instanceof HTMLIFrameElement) || !refs.root.contains(frame)) return;
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.addEventListener("pointerdown", () => contextMenu.closeContextMenu(), true);
  doc.addEventListener("scroll", () => contextMenu.closeContextMenu(), true);
  doc.addEventListener("contextmenu", (frameEvent) => openAppContextMenu(frameEvent, frame));
  doc.addEventListener("keydown", (frameEvent) => handleAppContextKey(frameEvent, frame));
}, true);

getI18nApi()?.subscribe?.(() => {
  refs.refreshTranslations?.();
  messagesPane.refreshTranslations?.();
  editor.refreshStatus?.();
  transientDialogSystems.forEach((dialog) => dialog.refreshTranslations?.());
  helpSystem.refreshTranslations?.();
  browserStorageManager.refreshTranslations?.();
  publicLibraryBrowser?.refreshTranslations();
  ownPublicationsBrowser?.refreshTranslations();
  usageStatisticsWindow?.refreshTranslations();
  updateRunSpeedLabel();
  renderBenchmarkStatus();
  menuSystem.hide();
  previousSnapshot = null;
  syncSnapshot(engine.getSnapshot(), { suppressPulse: true });
});

function buildWorkspaceSessionPersistenceCandidates(basePayload) {
  const withoutWindowState = {
    ...basePayload,
    windowState: null
  };
  const withoutRedundantSavedSources = {
    ...withoutWindowState,
    files: withoutWindowState.files.map((file) => {
      if (file.savedSource !== file.source) return { ...file };
      const { savedSource: _savedSource, ...recoveryFile } = file;
      return recoveryFile;
    })
  };
  const minimalRecoveryPayload = {
    ...withoutWindowState,
    files: withoutWindowState.files.map((file) => {
      const { savedSource: _savedSource, ...recoveryFile } = file;
      return recoveryFile;
    })
  };

  return [basePayload, withoutWindowState, withoutRedundantSavedSources, minimalRecoveryPayload];
}

function captureWorkspaceSession() {
  const files = editor.getFiles();
  if (!Array.isArray(files) || !files.length) return null;
  const active = editor.getActiveFile() || files[0];
  return {
    version: SESSION_SCHEMA_VERSION,
    updatedAt: Date.now(),
    projectRootPath: projectIsOpen() ? projectState.rootPath : "",
    activeFileId: active.id,
    files: files.map((file) => ({
      id: file.id,
      name: file.name,
      source: file.source,
      savedSource: typeof file.savedSource === "string" ? file.savedSource : file.source,
      readOnly: file?.readOnly === true,
      projectOwned: file?.projectOwned !== false,
      sourceKind: String(file?.sourceKind || ""),
      sourceProjectRootPath: String(file?.sourceProjectRootPath || ""),
      sourceProjectPath: String(file?.sourceProjectPath || file?.name || ""),
      originKey: String(file?.originKey || "")
    })),
    windowState: typeof windowManager.exportSessionWindowState === "function"
      ? windowManager.exportSessionWindowState()
      : null
  };
}

function persistWorkspaceSession(snapshot) {
  if (suppressPersistenceForResetReload) return false;
  try {
    const basePayload = snapshot || captureWorkspaceSession();
    if (!basePayload) return false;
    const candidates = buildWorkspaceSessionPersistenceCandidates(basePayload);
    const attemptedPayloads = new Set();

    for (let i = 0; i < candidates.length; i += 1) {
      const payload = candidates[i];
      const serialized = JSON.stringify(payload);
      if (attemptedPayloads.has(serialized)) continue;
      attemptedPayloads.add(serialized);
      if (serialized.length > SESSION_STORAGE_TARGET_MAX_CHARS) continue;
      try {
        window.localStorage.setItem(SESSION_STORAGE_KEY, serialized);
        window.localStorage.setItem(SESSION_SERVER_DRAFT_KEY, JSON.stringify(buildServerDraftPayload(payload)));
        const mirror = window.WebMarsProjectRepository?.saveSession?.(payload);
        if (mirror && typeof mirror.catch === "function") mirror.catch(() => {});
        return true;
      } catch {
        // Try the next smaller candidate.
      }
    }
  } catch {
    // Ignore storage issues.
  }
  return false;
}

if (typeof window !== "undefined") {
  window.WebMarsSessionServerBridge = {
    exportDraft() {
      persistWorkspaceSession();
      try {
        const raw = window.localStorage.getItem(SESSION_SERVER_DRAFT_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    async testUpload(url = `${resolveCloudApiBase()}/webmars/session`) {
      const draft = this.exportDraft();
      if (!draft) {
        return { ok: false, status: 0, message: "No session draft available." };
      }
      try {
        const response = await fetch(String(url), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft)
        });
        return {
          ok: response.ok,
          status: response.status,
          message: response.ok ? "Upload accepted." : `Upload failed: HTTP ${response.status}.`
        };
      } catch (error) {
        return {
          ok: false,
          status: 0,
          message: error instanceof Error ? error.message : String(error)
        };
      }
    }
  };
  window.WebMarsCloudBridge = {
    getState() {
      return buildCloudStoreState();
    },
    async refreshSession() {
      return refreshCloudSession({ silent: false });
    },
    async saveActiveProject() {
      return saveActiveProjectToCloud();
    },
    async syncAllProjects() {
      return syncAllProjectsWithCloud();
    }
  };
}

function scheduleWorkspacePersist() {
  if (suppressPersistenceForResetReload) return;
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    persistWorkspaceSession();
  }, SESSION_PERSIST_DEBOUNCE_MS);
}

store.subscribe((state) => {
  if (state.files === lastTrackedFilesRef && state.activeFileId === lastTrackedActiveId && state.sourceCode === lastTrackedSource) return;
  lastTrackedFilesRef = state.files;
  lastTrackedActiveId = state.activeFileId;
  lastTrackedSource = state.sourceCode;
  scheduleWorkspacePersist();

  const nextSignature = getProjectTreePathSignature(
    (Array.isArray(state.files) ? state.files : [])
      .map((file) => ({ path: String(file?.name || ""), updatedAt: 0 }))
  );
  const nextActivePath = String(state.fileName || "");
  const structureChanged = nextSignature !== lastObservedProjectFileSignature
    || nextActivePath !== lastObservedProjectActivePath;
  lastObservedProjectFileSignature = nextSignature;
  lastObservedProjectActivePath = nextActivePath;

  if (projectIsOpen()) {
    if (structureChanged) {
      syncProjectFromEditor(true);
    }
    scheduleProjectPersist({ syncFromEditor: true });
  } else {
    if (!structureChanged) return;
    renderProjectTree(true);
    scheduleProjectPersist({ syncFromEditor: false });
  }
});

refs.buttons.newFile.addEventListener("click", commands.newFile);
refs.buttons.open.addEventListener("click", commands.openFile);
refs.buttons.save.addEventListener("click", commands.saveFile);
refs.buttons.undo.addEventListener("click", commands.undo);
refs.buttons.redo.addEventListener("click", commands.redo);
refs.buttons.assemble.addEventListener("click", commands.assemble);
if (refs.buttons.compileC0) refs.buttons.compileC0.addEventListener("click", () => { void commands.compileC0(); });
refs.buttons.go.addEventListener("click", commands.go);
refs.buttons.step.addEventListener("click", commands.step);
refs.buttons.backstep.addEventListener("click", commands.backstep);
refs.buttons.reset.addEventListener("click", commands.reset);
refs.buttons.pause.addEventListener("click", commands.pause);
refs.buttons.stop.addEventListener("click", commands.stop);
// Tools that drive execution use the same commands as the toolbar buttons.
toolManager.setRuntimeControls?.({
  isRunning: () => runActive === true,
  go: () => commands.go(),
  step: () => commands.step(),
  backstep: () => commands.backstep(),
  pause: () => commands.pause(),
  stop: () => commands.stop(),
  reset: () => commands.reset()
});
if (refs.miniC?.close) refs.miniC.close.addEventListener("click", () => { hideMiniCCompilerWindow(); });
if (refs.miniC?.openAsm) refs.miniC.openAsm.addEventListener("click", commands.openMiniCAsmAsFile);
if (refs.miniC?.copyAsm) refs.miniC.copyAsm.addEventListener("click", () => { void commands.copyMiniCAsm(); });
if (refs.miniC?.clear) refs.miniC.clear.addEventListener("click", commands.clearMiniCOutput);

refs.controls.runSpeedSlider.addEventListener("input", updateRunSpeedLabel);
refs.controls.runSpeedSlider.addEventListener("change", updateRunSpeedLabel);
if (refs.controls.runSpeedSelectMobile) {
  refs.controls.runSpeedSelectMobile.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    setRunSpeedIndex(target.value);
    updateRunSpeedLabel();
  });
}

fileInput.addEventListener("change", async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.files || !target.files.length) return;

  const files = [...target.files];
  const descriptorFiles = files.filter((file) => /\.p$/i.test(String(file?.name || "").trim()));
  if (files.length === 1 && descriptorFiles.length === 1) {
    const importedProject = await loadProjectDescriptorFromFile(descriptorFiles[0]);
    if (!importedProject) {
      await showUnsupportedProjectFileDialog(String(descriptorFiles[0]?.name || "project.p"), "corrupted");
      postMarsMessage("[warn] Failed to load project descriptor '{name}'.", { name: descriptorFiles[0].name });
      target.value = "";
      return;
    }
    if (projectIsOpen() && !persistProjectNow({ syncFromEditor: true })) {
      postMarsMessage("[warn] Failed to load project descriptor '{name}'.", { name: descriptorFiles[0].name });
      target.value = "";
      return;
    }
    const prepared = prepareDiskImportedProject(importedProject);
    const opened = openProjectWorkspace(prepared.project, {
      applySettings: true,
      applyLayout: true
    });
    if (opened) {
      window.WebMarsUsage?.track("feature_use", "project_import");
      if (prepared.renamed) {
        postMarsMessage("[warn] Project name already exists. Created '{name}' instead.", { name: prepared.project.rootPath });
      }
      postMarsMessage("Project loaded: {name}.", { name: prepared.project.rootPath });
      target.value = "";
      return;
    }
    postMarsMessage("[warn] Failed to load project descriptor '{name}'.", { name: descriptorFiles[0].name });
    target.value = "";
    return;
  }
  if (descriptorFiles.length > 0) {
    postMarsMessage("[warn] Ignored {count} project descriptor file(s). Open .p files separately.", {
      count: descriptorFiles.length
    });
  }

  const sourceCandidates = files.filter((file) => !/\.p$/i.test(String(file?.name || "").trim()));
  const acceptedSources = [];
  for (let index = 0; index < sourceCandidates.length; index += 1) {
    const file = sourceCandidates[index];
    const result = await readSourceFileFromDisk(file);
    if (!result.ok) {
      await showUnsupportedProjectFileDialog(result.path || file.name, result.reason);
      postMarsMessage("[warn] Skipped unsupported file '{name}'.", { name: result.path || file.name });
      continue;
    }
    acceptedSources.push(result);
  }
  if (!acceptedSources.length) {
    target.value = "";
    renderProjectTree(true);
    return;
  }

  ensureProjectForIncomingFiles("project");
  for (let index = 0; index < acceptedSources.length; index += 1) {
    const sourceFile = acceptedSources[index];
    const activate = index === acceptedSources.length - 1;
    const opened = editor.openFile(sourceFile.path, sourceFile.source, activate);
    if (!opened) break;
    postMarsMessage("Opened '{name}'.", { name: sourceFile.path });
  }

  modeController.syncForFileName?.(editor.getActiveFile()?.name || "", { activate: true });
  windowManager.focus("window-main");
  editor.focus();
  syncProjectFromEditor(true);
  scheduleProjectPersist({ syncFromEditor: true });
  if (store.getState().preferences.assembleOnOpen) maybeAssembleAfterOpen();
  target.value = "";
});
executePane.onToggleBreakpoint((address) => {
  const enabled = engine.toggleBreakpoint(address);
  postMarsMessage("Breakpoint {state}: {address}.", {
    state: translateText(enabled ? "added" : "removed"),
    address: toHex(address)
  });
  syncSnapshot(engine.getSnapshot());
});
registersPane.onToggleCop1Flag((flagIndex, flagValue) => {
  if (runActive) return;
  const index = Number(flagIndex) | 0;
  if (index < 0 || index > 7) return;
  const value = flagValue ? 1 : 0;

  let updated = false;
  if (typeof engine.setConditionFlag === "function") {
    try {
      engine.setConditionFlag(index, value);
      updated = true;
    } catch {
      updated = false;
    }
  }

  if (!updated && typeof engine.exportRuntimeState === "function" && typeof engine.importRuntimeState === "function") {
    try {
      const state = engine.exportRuntimeState({
        includeProgram: false,
        includeExecutionPlan: false,
        includeBreakpoints: true
      });
      if (state && typeof state === "object") {
        const nextFlags = Array.isArray(state.fpuFlags) ? state.fpuFlags.slice(0, 8) : Array.from({ length: 8 }, () => 0);
        while (nextFlags.length < 8) nextFlags.push(0);
        nextFlags[index] = value;
        state.fpuFlags = nextFlags;
        engine.importRuntimeState(state, { preserveHistory: true, preserveExecutionHistory: true });
        updated = true;
      }
    } catch {
      updated = false;
    }
  }

  if (!updated) return;
  postMarsMessage("COP1 condition flag {index} set to {value}.", {
    index,
    value
  });
  syncSnapshot(engine.getSnapshot());
});

window.addEventListener("keydown", async (event) => {
  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase();
    if (key === "n") { event.preventDefault(); void commands.newFile(); }
    if (key === "o") { event.preventDefault(); void commands.openFile(); }
    if (key === "w") { event.preventDefault(); void commands.closeFile(); }
    if (key === "s" && event.shiftKey) { event.preventDefault(); void commands.saveFileAs(); }
    if (key === "s" && !event.shiftKey) { event.preventDefault(); void commands.saveFile(); }
    if (key === "f") { event.preventDefault(); void commands.find(); }
    if (key === "a") { event.preventDefault(); void commands.selectAll(); }
    if (key === "d") { event.preventDefault(); void commands.dumpMemory(); }
    if (key === "k") { event.preventDefault(); void commands.clearBreakpoints(); }
    if (key === "t") { event.preventDefault(); void commands.toggleAllBreakpoints(); }
    if (key === "z" && !event.shiftKey) { event.preventDefault(); void commands.undo(); }
    if (key === "y" || (key === "z" && event.shiftKey)) { event.preventDefault(); void commands.redo(); }
    if (key === "r") {
      event.preventDefault();
      const dirtyFiles = editor.getDirtyFiles();
      const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Reload page?"));
      if (!ok) return;
      flushPendingLocalPersistence();
      allowPageUnload = true;
      window.location.reload();
      return;
    }
  }

  if (event.key === "F1") { event.preventDefault(); void commands.helpHub(); }
  if (event.key === "F3") { event.preventDefault(); void commands.assemble(); }
  if (event.key === "F4") { event.preventDefault(); void commands.compileC0(); }
  if (event.key === "F5") { event.preventDefault(); void commands.go(); }
  if (event.key === "F7") { event.preventDefault(); void commands.step(); }
  // Backstep had no shortcut while its forward counterpart did, so stepping
  // through a program meant reaching for the mouse the moment you went one
  // instruction too far. F8 is the key MARS binds it to.
  if (event.key === "F8") { event.preventDefault(); void commands.backstep(); }
  if (event.key === "F9") { event.preventDefault(); void commands.pause(); }
  if (event.key === "F11") { event.preventDefault(); void commands.stop(); }
  if (event.key === "F12") { event.preventDefault(); void commands.reset(); }
  if (event.key === "Escape") {
    menuSystem.hide();
  }
});

function flushPendingLocalPersistence(snapshot) {
  if (suppressPersistenceForResetReload) return false;
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (projectPersistTimer !== null) {
    window.clearTimeout(projectPersistTimer);
    projectPersistTimer = null;
  }
  projectPersistWantsEditorSync = false;
  const workspaceSaved = persistWorkspaceSession(snapshot);
  const projectSaved = !projectIsOpen() || persistProjectNow({ syncFromEditor: true });
  return workspaceSaved && projectSaved;
}

function clearBuildUpdateSession() {
  try {
    window.sessionStorage.removeItem(BUILD_UPDATE_SESSION_KEY);
  } catch {
    // The snapshot is only read for a navigation initiated by the updater.
  }
}

function reloadForBuildUpdate(navigate) {
  if (allowPageUnload || suppressPersistenceForResetReload || runActive || runPausedForInput
      || transientDialogSystems.size || cloudSyncInFlight || pendingLaunchRoutes || miniCCompileInProgress) return false;
  try {
    const snapshot = captureWorkspaceSession();
    if (!snapshot || !flushPendingLocalPersistence(snapshot)) return false;
    // A different tab can change the shared autosave before this tab restarts.
    window.sessionStorage.setItem(BUILD_UPDATE_SESSION_KEY, JSON.stringify(snapshot));
    allowPageUnload = true;
    navigate();
    return true;
  } catch {
    allowPageUnload = false;
    clearBuildUpdateSession();
    return false;
  }
}

window.WebMarsBuildUpdateRuntime = Object.freeze({ reload: reloadForBuildUpdate });

function handleBeforeUnload(event) {
  if (suppressPersistenceForResetReload || allowPageUnload) return;
  flushPendingLocalPersistence();
  if (!editor.hasDirtyFiles()) return;
  event.preventDefault();
  event.returnValue = "";
}

function handlePageHidePersist() {
  if (suppressPersistenceForResetReload || allowPageUnload) return;
  flushPendingLocalPersistence();
}

function handleVisibilityPersist() {
  if (document.visibilityState !== "hidden") return;
  if (suppressPersistenceForResetReload || allowPageUnload) return;
  flushPendingLocalPersistence();
}

function handlePeriodicPersist() {
  if (suppressPersistenceForResetReload || allowPageUnload) return;
  flushPendingLocalPersistence();
}

window.addEventListener("beforeunload", handleBeforeUnload);
window.addEventListener("pagehide", handlePageHidePersist);
document.addEventListener("visibilitychange", handleVisibilityPersist);
window.setInterval(() => {
  handlePeriodicPersist();
}, SESSION_PERSIST_INTERVAL_MS);

const startupPreferences = (
  projectIsOpen()
  && projectState.settings
  && typeof projectState.settings === "object"
  && Object.keys(projectState.settings).length
)
  ? { ...preferences, ...projectState.settings }
  : preferences;
if (startupPreferences !== preferences) {
  applyPreferences(startupPreferences);
} else {
  applyUiPreferences(preferences);
}
updateRunSpeedLabel();
if (!restoredSession && !projectIsOpen()) {
  editor.setSource(initialSource);
} else {
  editor.refreshStatus();
  if (restoredSession?.files?.length) {
    postMarsMessage("Workspace restored ({count} file(s)).", { count: restoredSession.files.length });
  } else if (projectIsOpen()) {
    postMarsMessage("Project loaded: {name}.", { name: projectState.rootPath });
  }
}

const restoredWindowState = normalizeWindowSessionData(restoredSession?.windowState);
if (restoredWindowState && typeof windowManager.applySessionWindowState === "function") {
  windowManager.applySessionWindowState(restoredWindowState);
  const restoredHelpWindow = restoredWindowState.windows.find((entry) => (
    entry
    && typeof entry === "object"
    && entry.hidden !== true
    && String(entry.id || "") === "window-help"
  ));
  if (restoredHelpWindow) {
    helpSystem.open();
  }
  if (restoredWindowState.windows.some((entry) => entry?.id === "window-help-manual" && entry.hidden !== true)) {
    helpSystem.openManual(publicLibraryModule?.config?.manualUrl || "./manual/");
  }
  const restoredAboutWindow = restoredWindowState.windows.find((entry) => (
    entry
    && typeof entry === "object"
    && entry.hidden !== true
    && String(entry.id || "") === "window-help-about"
  ));
  if (restoredAboutWindow) {
    helpSystem.openAbout();
  }
  const toolIdsToRestore = Array.from(new Set(
    restoredWindowState.windows
      .filter((entry) => entry && typeof entry === "object" && entry.hidden !== true)
      .map((entry) => String(entry.toolId || "").trim())
      .filter(Boolean)
  ));
  toolIdsToRestore.forEach((toolId) => {
    toolManager.open(toolId);
  });
  if (toolIdsToRestore.length) {
    window.setTimeout(() => {
      windowManager.applySessionWindowState(restoredWindowState);
      persistWorkspaceSession();
    }, 420);
  }
}

const startupSavedLayout = typeof windowManager.loadLayoutFromStorage === "function"
  ? windowManager.loadLayoutFromStorage({
      skipLayoutRefresh: true,
      skipDesktopPersist: true
    })
  : { loaded: false, snapshot: null };
if (startupSavedLayout?.loaded && startupSavedLayout.snapshot && typeof windowManager.applySavedLayoutState === "function") {
  const toolIdsToRestoreFromLayout = Array.from(new Set(
    startupSavedLayout.snapshot.windows
      .filter((entry) => entry && typeof entry === "object" && entry.hidden !== true)
      .map((entry) => String(entry.toolId || "").trim())
      .filter(Boolean)
  ));
  toolIdsToRestoreFromLayout.forEach((toolId) => {
    toolManager.open(toolId);
  });
  windowManager.applySavedLayoutState(startupSavedLayout.snapshot, {
    skipLayoutRefresh: false,
    skipDesktopPersist: true
  });
  if (toolIdsToRestoreFromLayout.length) {
    window.setTimeout(() => {
      windowManager.applySavedLayoutState(startupSavedLayout.snapshot, {
        skipLayoutRefresh: false,
        skipDesktopPersist: true
      });
      persistWorkspaceSession();
    }, 420);
  }
} else if (projectState?.layout && typeof windowManager.applySavedLayoutState === "function") {
  const toolIdsToRestoreFromProjectLayout = extractVisibleToolIds(projectState.layout);
  toolIdsToRestoreFromProjectLayout.forEach((toolId) => {
    toolManager.open(toolId);
  });
  windowManager.applySavedLayoutState(projectState.layout, {
    skipLayoutRefresh: false,
    skipDesktopPersist: true
  });
  if (toolIdsToRestoreFromProjectLayout.length) {
    window.setTimeout(() => {
      windowManager.applySavedLayoutState(projectState.layout, {
        skipLayoutRefresh: false,
        skipDesktopPersist: true
      });
      persistWorkspaceSession();
    }, 420);
  }
}

modeController.setMode(projectIsOpen() ? "edit" : "project");
syncSnapshot(engine.getSnapshot());
if (restoredSession && store.getState().preferences.assembleOnOpen) {
  maybeAssembleAfterOpen();
}
persistWorkspaceSession();
persistProjectNow({ syncFromEditor: projectIsOpen() });
if (window.WebMarsBuildUpdate?.isReload) {
  clearBuildUpdateSession();
} else {
  void handleLaunchRoute().then((handled) => {
    if (!handled) showWelcomeOnFirstVisit();
  });
}
window.addEventListener("popstate", () => {
  void handleLaunchRoute();
});
window.addEventListener("hashchange", () => {
  void handleLaunchRoute();
});
window.addEventListener("webmars:metrics-session", linkCloudMetricsSession);
window.addEventListener("webmars:metrics-association", linkCloudMetricsSession);
window.addEventListener("webmars:statistics-access-denied", () => {
  if (cloudUser?.isAdmin === true) {
    cloudUser = { ...cloudUser, isAdmin: false };
    updateCloudStoreState();
  }
  usageStatisticsWindow?.revoke?.();
  void refreshCloudSession({ silent: true });
});
window.WebMarsFeedback = moduleRegistry.feedback?.create({
  translate: translateText, dialog: runDialogForm, getApi: () => cloudApiBase,
  getProjectKey: () => projectIsOpen() ? String(projectState.id || projectState.rootPath) : "",
  getProject: () => projectIsOpen() ? {
    name: projectState.rootPath,
    files: collectProjectFilesFromEditor().map(({path, source}) => ({path, source}))
  } : null
});
void startupResourceFiles.then(applyStartupIcons);
void startupUiUsable.then(() => {
  void toolManager.loadManifest();
  void ensureMiniCGlobalLibrariesLoaded()
    .then(() => renderProjectTree(true))
    .catch(() => {
      // The local project remains available if the library catalog is missing.
    });
  void refreshCloudSession({
    silent: true,
    syncProjects: true,
    postSyncStatus: false,
    syncReason: "startup"
  });
});
if (typeof window !== "undefined") {
  window.__webMarsRuntimeReady = true;
  try {
    window.dispatchEvent(new CustomEvent("webmars:ready"));
  } catch {
    window.dispatchEvent(new Event("webmars:ready"));
  }
}

if (typeof window !== "undefined") {
  window.WebMarsRuntimeDebug = {
    getSnapshot(options = {}) {
      return engine.getSnapshot(options);
    },
    getBenchmarks() {
      return benchmarkCollector.snapshot();
    },
    clearBenchmarks() {
      benchmarkCollector.clear();
      return benchmarkCollector.snapshot();
    },
    readByte(address) {
      try {
        return engine.readByte(Number(address) >>> 0, false) & 0xff;
      } catch {
        return null;
      }
    },
    readWord(address) {
      try {
        return engine.readWord(Number(address) >>> 0) | 0;
      } catch {
        return null;
      }
    },
    getPreferences() {
      return { ...(store.getState().preferences || {}) };
    },
    setPreferences(patch = {}) {
      const currentPreferences = store.getState().preferences || {};
      const nextPreferences = { ...currentPreferences, ...(patch && typeof patch === "object" ? patch : {}) };
      applyPreferences(nextPreferences);
      return { ...(store.getState().preferences || {}) };
    },
    getWindowState(windowId = "window-mini-c") {
      const element = document.getElementById(String(windowId || ""));
      return {
        id: String(windowId || ""),
        exists: element instanceof HTMLElement,
        hidden: element instanceof HTMLElement ? element.classList.contains("window-hidden") : true
      };
    },
    getButtonState() {
      return {
        compileDisabled: refs.buttons.compileC0?.disabled === true,
        assembleDisabled: refs.buttons.assemble?.disabled === true,
        goDisabled: refs.buttons.go?.disabled === true,
        stepDisabled: refs.buttons.step?.disabled === true,
        backstepDisabled: refs.buttons.backstep?.disabled === true,
        resetDisabled: refs.buttons.reset?.disabled === true,
        pauseDisabled: refs.buttons.pause?.disabled === true,
        stopDisabled: refs.buttons.stop?.disabled === true
      };
    },
    getRunFlags() {
      return {
        runActive,
        runPausedForInput,
        resumeRunAfterInput
      };
    },
    getControlInputs() {
      const snapshot = engine.getSnapshot();
      const assembled = snapshot?.assembled === true;
      const halted = snapshot?.halted === true;
      const hasProgramRows = snapshotHasProgramRows(snapshot);
      const runBusy = runActive || runPausedForInput;
      const canExecute = assembled && hasProgramRows && !halted;
      const canBackstep = hasAvailableBackstep(snapshot);
      return {
        assembled,
        halted,
        hasProgramRows,
        runBusy,
        canAssemble: getActiveFileActionState().canAssemble,
        canCompile: getActiveFileActionState().canCompile,
        canExecute,
        canBackstep,
        backstepDepth: Number(snapshot?.backstepDepth) || 0
      };
    },
    getControlDomState() {
      const liveBackstep = document.getElementById("btn-backstep");
      const livePause = document.getElementById("btn-pause");
      const liveStop = document.getElementById("btn-stop");
      return {
        backstepCount: document.querySelectorAll("#btn-backstep").length,
        pauseCount: document.querySelectorAll("#btn-pause").length,
        stopCount: document.querySelectorAll("#btn-stop").length,
        refBackstepDisabled: refs.buttons.backstep?.disabled === true,
        liveBackstepDisabled: liveBackstep?.disabled === true,
        refBackstepConnected: refs.buttons.backstep?.isConnected === true,
        liveBackstepConnected: liveBackstep?.isConnected === true,
        sameBackstepNode: liveBackstep === refs.buttons.backstep,
        refPauseDisabled: refs.buttons.pause?.disabled === true,
        livePauseDisabled: livePause?.disabled === true,
        samePauseNode: livePause === refs.buttons.pause,
        refStopDisabled: refs.buttons.stop?.disabled === true,
        liveStopDisabled: liveStop?.disabled === true,
        sameStopNode: liveStop === refs.buttons.stop
      };
    },
    getLastControlSyncDebug() {
      return lastControlSyncDebug ? { ...lastControlSyncDebug } : null;
    },
    getBackstepRuntimeDebug() {
      return {
        maxBacksteps: Number(runtimeSettings?.maxBacksteps) || 0,
        backstepDepthEstimate
      };
    },
    getLastControlSyncError() {
      return lastControlSyncError;
    },
    setEditorFiles(files, activeFileId = "") {
      const normalizedFiles = (Array.isArray(files) ? files : []).map((file, index) => ({
        id: String(file?.id || `debug-file-${index + 1}`),
        name: normalizeFilename(file?.name || `debug_${index + 1}.txt`),
        source: String(file?.source ?? ""),
        savedSource: typeof file?.savedSource === "string" ? String(file.savedSource) : String(file?.source ?? ""),
        readOnly: file?.readOnly === true,
        projectOwned: file?.projectOwned !== false,
        sourceKind: String(file?.sourceKind || ""),
        sourceProjectRootPath: String(file?.sourceProjectRootPath || ""),
        sourceProjectPath: String(file?.sourceProjectPath || file?.name || ""),
        originKey: String(file?.originKey || "")
      }));
      const active = editor.setFiles(normalizedFiles, activeFileId);
      modeController.syncForFileName?.(active?.name || "", { activate: true });
      refreshRuntimeControls();
      return {
        activeFile: active ? { ...active } : null,
        files: editor.getFiles()
      };
    },
    setProjectLibrary(payload = {}) {
      const source = payload && typeof payload === "object" && payload.library && typeof payload.library === "object"
        ? payload.library
        : payload;
      const normalizedLibrary = normalizeProjectLibraryData(source);
      projectLibraryState = normalizedLibrary;
      saveProjectLibraryData(projectLibraryState);
      projectTreeExpandedNodes.clear();
      projectTreeKnownNodes.clear();
      projectTreeCheckedNodes.clear();
      projectTreeSelectedNode = null;

      const requestedOpenRoot = String(payload?.openRootPath || "").trim();
      const projectToOpen = requestedOpenRoot
        ? findProjectInLibrary(requestedOpenRoot)
        : null;
      if (projectToOpen) {
        openProjectWorkspace(projectToOpen, {
          applySettings: false,
          applyLayout: false
        });
      } else {
        const activeProject = findProjectInLibrary(projectLibraryState?.activeRootPath || "") || projectLibraryState.projects[0] || null;
        if (activeProject) {
          projectState = normalizeProjectData({
            ...activeProject,
            isOpen: false,
            settings: {
              ...(store.getState().preferences || preferences)
            },
            updatedAt: Number(activeProject.updatedAt) || Date.now()
          }) || projectState;
          updateProjectStoreState();
        }
        editor.setFiles([{
          id: "project-debug-scratch",
          name: "untitled.s",
          source: "",
          savedSource: ""
        }], "project-debug-scratch");
        modeController.setMode("project");
        renderProjectTree(true);
      }
      return this.getProjectTreeDebug();
    },
    getProjectTreeDebug() {
      return {
        activeRootPath: String(projectLibraryState?.activeRootPath || ""),
        isOpen: projectIsOpen(),
        selected: projectTreeSelectedNode ? { ...projectTreeSelectedNode } : null,
        checked: getProjectTreeCheckedSelection().map((entry) => ({ ...entry })),
        mainStatus: (() => {
          const [selected, size, usage] = getProjectFileManagerStatusCells();
          return { selected, size, usage };
        })(),
        syncDocuments: Array.from(cloudProjectSyncDocuments.entries()).map(([rootKey, project]) => ({
          rootKey,
          rootPath: String(project?.rootPath || ""),
          fileCount: normalizeProjectFiles(project?.files).length
        })),
        openFiles: editor.getFiles().map((file) => ({
          id: String(file?.id || ""),
          name: String(file?.name || ""),
          readOnly: file?.readOnly === true,
          projectOwned: file?.projectOwned !== false,
          originKey: String(file?.originKey || "")
        }))
      };
    },
    getEditorFiles() {
      return editor.getFiles();
    },
    setCloudProjectSyncDocuments(payload = {}) {
      clearCloudProjectSyncDocuments();
      Object.entries(payload && typeof payload === "object" ? payload : {}).forEach(([rootPath, project]) => {
        setCloudProjectSyncDocument(rootPath, project && typeof project === "object" ? project : null);
      });
      renderProjectTree(true);
      return this.getProjectTreeDebug();
    },
    persistWorkspaceSession() {
      persistWorkspaceSession();
      return true;
    },
    getStoredWorkspaceSession() {
      return loadWorkspaceSession();
    },
    getStartupEditorFiles() {
      const restored = loadWorkspaceSession();
      const fallbackId = restored?.activeFileId || "debug-file-startup";
      const fallbackFiles = restored?.files || [{
        id: fallbackId,
        name: "src/main.s",
        source: INITIAL_SOURCE,
        savedSource: INITIAL_SOURCE,
        undoStack: [INITIAL_SOURCE],
        redoStack: []
      }];
      const project = projectState && typeof projectState === "object" ? projectState : null;
      const files = buildStartupEditorFiles(project, restored, fallbackFiles);
      const activeFileId = resolveStartupActiveFileId(project, restored, files);
      return {
        files: files.map((file) => ({ ...file })),
        activeFileId
      };
    },
    openTool(toolId) {
      const normalized = String(toolId || "").trim();
      if (!normalized) return false;
      toolManager.open(normalized);
      return true;
    },
    refreshControls() {
      refreshRuntimeControls();
      return this.getButtonState();
    }
  };
}
