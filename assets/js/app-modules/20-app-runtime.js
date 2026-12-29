if (typeof window !== "undefined" && window.__webMarsStartupTrace?.marks && typeof window.performance?.now === "function") {
  window.__webMarsStartupTrace.marks.runtime_init_start_ms = Math.round(window.performance.now());
  window.__webMarsStartupTrace.stage = "runtime";
}
const { uiUsable: startupUiUsable, resources: startupResources } = window.WebMarsModules.startup;
const startupResourceFiles = startupResources.files;
const loadStartupTextResource = path => startupResources.readText(path, loadTextResource);

const preferences = loadPreferences();
const runtimeSettings = { ...DEFAULT_SETTINGS };

const moduleRegistry = (typeof window !== "undefined" ? window.WebMarsModules : globalThis.WebMarsModules) || {};
const runtimeCoreStoreModule = moduleRegistry.coreStore;
const runtimeSettingsModule = moduleRegistry.runtimeSettings;
const runtimeBenchmarksModule = moduleRegistry.runtimeBenchmarks;
const publicLibraryModule = moduleRegistry.publicLibrary;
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
const { createBenchmarkCollector, createTaskMonitor } = runtimeBenchmarksModule;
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
runtimeSettings.systemMode = Boolean(preferences.systemMode);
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
const computeWorkerClient = moduleRegistry.computeWorker?.defaultClient || null;
let workerRunSession = null;
let workerTtyDetach = null;
let latestWorkerPerfCounters = null;
const taskMonitor = createTaskMonitor({
  getEngine: () => (latestWorkerPerfCounters
    ? { getPerfCounters: () => latestWorkerPerfCounters }
    : engine),
  getRuntimeInfo: () => ({
    runState: (runActive || workerRunSession) ? "running" : (engine?.halted ? "halted" : "idle"),
    activeTools: typeof toolManager?.getTools === "function"
      ? toolManager.getTools().filter((tool) => tool?.open).length
      : 0
  })
});
let lastTaskSnapshot = null;
let miniBarUnsubscribe = null;

function formatCompactRate(value) {
  const n = Number(value) || 0;
  if (n <= 0) return "0";
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
  return `${Math.round(n)}`;
}

function formatCompactMips(instrPerSec) {
  const n = Number(instrPerSec) || 0;
  if (n <= 0) return "0 i/s";
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)} MIPS`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)} k/s`;
  return `${Math.round(n)} i/s`;
}

function formatBenchmarkDuration(durationMs) {
  const value = Number(durationMs);
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 0.01) return "<0.01 ms";
  if (value < 10) return `${value.toFixed(2)} ms`;
  if (value < 100) return `${value.toFixed(1)} ms`;
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(value < 10000 ? 2 : 1)} s`;
}

let miniBarLabels = null;
function refreshMiniBarLabels() {
  miniBarLabels = {
    open: translateText("Open HTOP"),
    cpu: translateText("JS CPU (%)"),
    peak: translateText("Peak"),
    mips: translateText("MIPS Throughput"),
    io: translateText("Memory I/O (Reads / Writes)"),
    gfx: translateText("Graphics / Frame Time"),
    local: translateText("100% local — no data leaves this browser.")
  };
}

function updateMiniBarTooltip() {
  const benchmarkRefs = refs.benchmarks;
  const taskSnap = lastTaskSnapshot;
  if (!benchmarkRefs?.root) return;
  if (!miniBarLabels) refreshMiniBarLabels();
  if (!taskSnap) {
    benchmarkRefs.root.title = miniBarLabels.open;
    return;
  }
  const cpuPct = Number(taskSnap.cpu?.percent) || 0;
  const peakCpu = Number(taskSnap.peaks?.cpuPercent) || 0;
  benchmarkRefs.root.title = [
    miniBarLabels.open,
    `${miniBarLabels.cpu}: ${cpuPct.toFixed(1)}% (${miniBarLabels.peak} ${peakCpu.toFixed(1)}%)`,
    `${miniBarLabels.mips}: ${formatCompactMips(taskSnap.throughput?.instrPerSec || 0)}`,
    `${miniBarLabels.io}: R ${formatCompactRate(taskSnap.throughput?.readsPerSec || 0)}/s · W ${formatCompactRate(taskSnap.throughput?.writesPerSec || 0)}/s`,
    `${miniBarLabels.gfx}: ${Number(taskSnap.graphics?.fps) || 0} fps (${(Number(taskSnap.graphics?.frameAvgMs) || 0).toFixed(1)} ms)`,
    miniBarLabels.local
  ].join("\n");
}

function renderTaskMonitorBar(taskSnap) {
  const benchmarkRefs = refs.benchmarks;
  if (!benchmarkRefs?.root || !taskSnap) return;
  lastTaskSnapshot = taskSnap;
  const cpuPct = Number(taskSnap.cpu?.percent) || 0;
  if (benchmarkRefs.barVm) benchmarkRefs.barVm.style.width = `${(Number(taskSnap.cpu?.vm) || 0).toFixed(1)}%`;
  if (benchmarkRefs.barTools) benchmarkRefs.barTools.style.width = `${(Number(taskSnap.cpu?.tools) || 0).toFixed(1)}%`;
  if (benchmarkRefs.barUi) benchmarkRefs.barUi.style.width = `${(Number(taskSnap.cpu?.ui) || 0).toFixed(1)}%`;
  if (benchmarkRefs.barOther) benchmarkRefs.barOther.style.width = `${(Number(taskSnap.cpu?.other) || 0).toFixed(1)}%`;
  if (benchmarkRefs.barLong) benchmarkRefs.barLong.style.width = `${(Number(taskSnap.cpu?.longTask) || 0).toFixed(1)}%`;
  const cpuText = `JS: ${Math.round(cpuPct)}%`;
  if (benchmarkRefs.cpu.textContent !== cpuText) benchmarkRefs.cpu.textContent = cpuText;
  const level = cpuPct >= 75 ? "high" : (cpuPct >= 35 ? "mid" : "low");
  if (benchmarkRefs.cpu.dataset.level !== level) benchmarkRefs.cpu.dataset.level = level;
  if (benchmarkRefs.mips) {
    const mipsText = formatCompactMips(taskSnap.throughput?.instrPerSec || 0);
    if (benchmarkRefs.mips.textContent !== mipsText) benchmarkRefs.mips.textContent = mipsText;
  }
  if (benchmarkRefs.io) {
    const r = formatCompactRate(taskSnap.throughput?.readsPerSec || 0);
    const w = formatCompactRate(taskSnap.throughput?.writesPerSec || 0);
    const ioText = `R:${r} W:${w}`;
    if (benchmarkRefs.io.textContent !== ioText) benchmarkRefs.io.textContent = ioText;
  }
  if (benchmarkRefs.fps) {
    const fps = Number(taskSnap.graphics?.fps) || 0;
    const fpsText = fps > 0 ? `${fps} fps` : "— fps";
    if (benchmarkRefs.fps.textContent !== fpsText) benchmarkRefs.fps.textContent = fpsText;
  }
  benchmarkRefs.root.classList.toggle("active", taskSnap.runState === "running" || cpuPct >= 5);
}

function syncMiniBarSubscription(visible) {
  if (visible && !miniBarUnsubscribe) {
    miniBarUnsubscribe = taskMonitor.subscribe(renderTaskMonitorBar, { emitCurrent: true });
  } else if (!visible && miniBarUnsubscribe) {
    miniBarUnsubscribe();
    miniBarUnsubscribe = null;
  }
}

function renderBenchmarkStatus(snapshot = benchmarkCollector.snapshot()) {
  const benchmarkRefs = refs.benchmarks;
  if (!benchmarkRefs?.root) return;
  const compileSample = snapshot?.metrics?.compile?.last || null;
  const assembleSample = snapshot?.metrics?.assemble?.last || null;
  const activeRunSample = snapshot?.active?.name === "run" ? snapshot.active : null;
  const runSample = activeRunSample || snapshot?.metrics?.run?.last || null;
  const compileDuration = formatBenchmarkDuration(compileSample?.durationMs);
  const assembleDuration = formatBenchmarkDuration(assembleSample?.durationMs);
  const runDuration = formatBenchmarkDuration(runSample?.durationMs);

  benchmarkRefs.compile.textContent = translateText("Compile: {duration}", { duration: compileDuration });
  benchmarkRefs.assemble.textContent = translateText("Assemble: {duration}", { duration: assembleDuration });
  benchmarkRefs.run.textContent = translateText("Run: {duration}", { duration: runDuration });
  if (!lastTaskSnapshot) {
    benchmarkRefs.cpu.textContent = translateText("JS: {percent}", { percent: "—" });
  }
  benchmarkRefs.root.classList.toggle("active", Boolean(snapshot?.active) || (Number(lastTaskSnapshot?.cpu?.percent) || 0) >= 5);
  if (benchmarkRefs.openHtop) {
    const openLabel = translateText("Open HTOP");
    benchmarkRefs.openHtop.title = openLabel;
    benchmarkRefs.openHtop.setAttribute("aria-label", openLabel);
  }
}

benchmarkCollector.subscribe(renderBenchmarkStatus);
renderBenchmarkStatus();
refs.benchmarks?.openHtop?.addEventListener("click", () => {
  openHtop();
});
refs.benchmarks?.root?.addEventListener("click", (event) => {
  if (event.target?.closest?.("#benchmark-open-htop")) return;
  openHtop();
});
refs.benchmarks?.root?.addEventListener("pointerenter", updateMiniBarTooltip);
refs.benchmarks?.root?.addEventListener("focusin", updateMiniBarTooltip);
if (typeof window !== "undefined") {
  window.WebMarsBenchmarks = benchmarkCollector;
  window.WebMarsTaskMonitor = taskMonitor;
}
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
    windowId: `${prefix}-${transientDialogCounter}`
  });
  transientDialogSystems.add(dialogSystem);
  return dialogSystem;
}

async function runTransientDialog(method, options, windowOptions, signal) {
  if (signal?.aborted) return undefined;
  const dialogSystem = createTransientDialogSystem(windowOptions);
  const cancel = () => dialogSystem.close();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await dialogSystem[method](options);
  } finally {
    signal?.removeEventListener("abort", cancel);
    transientDialogSystems.delete(dialogSystem);
    dialogSystem.destroy?.();
  }
}

function runDialogPrompt(options = {}, windowOptions = {}, signal) {
  return runTransientDialog("prompt", options, windowOptions, signal);
}

function runDialogConfirm(options = {}, windowOptions = {}, signal) {
  return runTransientDialog("confirm", options, windowOptions, signal);
}

function runDialogForm(options = {}, windowOptions = {}) {
  return runTransientDialog("form", options, windowOptions);
}
const { PROJECT_SCHEMA_VERSION, PROJECT_LIBRARY_SCHEMA_VERSION, PROJECT_STATE_SLOT_COUNT } = moduleRegistry.projectWorkspace;
const projectWorkspace = moduleRegistry.projectWorkspace.createProjectWorkspace({
  normalizeFilename, initialSource: INITIAL_SOURCE, getCrypto: () => window.crypto
});
const {
  normalizeRestoredFile, buildStartupEditorFiles, resolveStartupActiveFileId,
  normalizeWindowSessionData, normalizeProjectName, normalizeProjectRootKey,
  normalizeProjectRootPath, normalizeProjectPath, splitProjectPathSegments,
  projectPathBasename, projectPathDirname, normalizeProjectFolderPath,
  normalizeProjectFolderPaths, normalizeProjectFiles, normalizeProjectStateSnapshot,
  normalizeProjectStateSlots, normalizeProjectData, normalizeProjectLibraryData,
  createDefaultProjectData, mapProjectFilesToEditorFiles, buildProjectStoreState,
  isPathInsideFolder
} = projectWorkspace;
const projectFiles = moduleRegistry.projectFiles.createProjectFiles({ workspace: projectWorkspace, getPathExtension });
const { PROJECT_STORAGE_KEY, PROJECT_LIBRARY_STORAGE_KEY } = moduleRegistry.projectStorage;
const PROJECT_TRASH_STORAGE_KEY = "webmars-project-trash-v1";
let projectCatalogueWritable = true;
const {
  loadProjectData, loadProjectLibraryData, saveProjectData, saveProjectLibraryData,
  saveProjectAndLibraryData, restoreProjectStorageValue
} = moduleRegistry.projectStorage.createProjectStorage({
  workspace: projectWorkspace,
  getStorage: () => window.localStorage,
  getRepository: () => window.WebMarsProjectRepository,
  trackLibrary: true,
  allowProjectWrites: () => projectCatalogueWritable,
  getOpenProject: () => projectIsOpen() ? projectState : null,
  validateMergedLibrary: library => ensureProjectLibraryQuota(library).ok,
  onLibraryConflict: () => postMarsMessage("[warn] This project changed in another tab. Download your edits before reloading."),
  onMirrorError: (error) => console.warn("Project recovery mirror failed.", error)
});
const cloudProjects = moduleRegistry.cloudProjects.createCloudProjects(projectWorkspace);
const {
  parseTimestampValue,
  deserializeProjectFromCloudDocument, chooseLatestRemoteProjectByName,
  clearCloudProjectSyncDocuments, setCloudProjectSyncDocument,
  getCloudProjectSyncDocument,
  buildProjectCloudSyncSummary
} = cloudProjects;

const { createWorkspaceSession, installWorkspacePersistenceEvents, localStorageKeys: workspaceSessionKeys } =
  moduleRegistry.workspaceSession;
const workspaceSession = createWorkspaceSession({
  getLocalStorage: () => window.localStorage,
  getUpdateStorage: () => window.sessionStorage,
  normalizeFile: normalizeRestoredFile,
  normalizeWindowState: normalizeWindowSessionData,
  readWorkspace() {
    const files = editor.getFiles();
    if (!Array.isArray(files) || !files.length) return null;
    const currentProject = projectIsOpen() ? findProjectInLibrary(projectState.rootPath) : null;
    return {
      files,
      activeFileId: (editor.getActiveFile() || files[0]).id,
      projectRootPath: projectIsOpen() ? projectState.rootPath : "",
      project: currentProject
    };
  },
  readWindowState: () => typeof windowManager.exportSessionWindowState === "function"
    ? windowManager.exportSessionWindowState() : null,
  saveMirror: payload => window.WebMarsProjectRepository?.saveSession?.(payload),
  shouldSuppress: () => suppressPersistenceForResetReload || !projectCatalogueWritable,
  setTimer: (callback, delay) => window.setTimeout(callback, delay),
  clearTimer: timer => window.clearTimeout(timer)
});
const { loadWorkspaceSession, persistWorkspaceSession, scheduleWorkspacePersist, clearBuildUpdateSession } = workspaceSession;

const ABOUT_VISITED_KEY = "mars45-web-about-visited-v1";
const ONLINE_SOURCE_STORAGE_KEY = "mars45-web-online-source-folder-v1";
const ONLINE_SOURCE_MAX_BYTES = Math.max(1024, Math.floor(Number(DEFAULT_SETTINGS?.maxUserStorageBytes) || (1024 * 1024)));
const RESETTABLE_LOCAL_STORAGE_KEYS = Object.freeze([
  ...workspaceSessionKeys,
  ABOUT_VISITED_KEY,
  ONLINE_SOURCE_STORAGE_KEY,
  PROJECT_STORAGE_KEY,
  PROJECT_TRASH_STORAGE_KEY,
  "mars45-web-preferences",
  "webmars-language-v1",
  "mars45-window-layout-history-v1",
  "mars45-window-layout-saved-v1",
  "webmars-vfs-v1"
]);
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
const textEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
const { describeCloudError, normalizeCloudApiBase, createCloudClient } = moduleRegistry.cloudClient;
const cloudClient = createCloudClient({
  getConfiguration: () => ({
    instance: publicLibraryModule.config,
    legacyBase: typeof window.WebMarsCloudConfig === "object" ? window.WebMarsCloudConfig?.baseUrl : "",
    hostname: window.location?.hostname,
    defaultBase: DEFAULT_SETTINGS?.cloudApiBase
  }),
  getApiBase: () => cloudApiBase,
  getContext: () => window.WebMarsUsage?.getContext?.(),
  fetchResponse: (...args) => fetch(...args),
  parseTimestampValue,
  onSessionResult: applyCloudSessionResult
});
const {
  resolveDefaultCloudApiBase, resolveCloudApiBase, cloudRequestJson,
  refreshCloudSession, invalidateSessionCheck, listCloudProjects, loadCloudProject, cloudProjectPath
} = cloudClient;
let cloudApiBase = resolveCloudApiBase(preferences);
let cloudAuthState = "unknown";
let cloudUser = null;
let cloudSessionEpoch = 0;
let projectManagerCloudScope = {};
let cloudLastError = "";
let cloudSyncInFlight = false;
let cloudLastSyncAt = 0;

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
  workspaceSession.cancelScheduledSave();
  if (projectPersistTimer !== null) {
    window.clearTimeout(projectPersistTimer);
    projectPersistTimer = null;
  }
  projectPersistWantsEditorSync = false;
}

const localStartupLibrary = loadProjectLibraryData();
const startupLibraryRecovery = moduleRegistry.startup?.projectLibraryRecovery;
if (!localStartupLibrary && (startupLibraryRecovery?.unverified || startupLibraryRecovery?.hadValidLocal)) {
  // A partial fallback would become authoritative on the next reload and
  // could overwrite projects we could not inspect. Keep the raw key intact.
  projectCatalogueWritable = false;
}
const recoveredStartupLibrary = !localStartupLibrary && startupLibraryRecovery?.library
  ? normalizeProjectLibraryData(startupLibraryRecovery.library) : null;
const buildUpdateSession = window.WebMarsBuildUpdate?.isReload && !localStartupLibrary?.resetToDefault
  ? workspaceSession.loadBuildUpdateSession() : null;
const projectBootstrap = moduleRegistry.projectBootstrap.resolve({
  library: moduleRegistry.projectBootstrap.selectBuildUpdateProject(
    localStartupLibrary || recoveredStartupLibrary, buildUpdateSession, normalizeProjectRootKey
  ),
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
const {
  renameCloudProjectByName, refreshCloudProjectSyncDocuments, saveProjectToCloud, reconcileProjectLibrary,
  isCloudStaleVersionError, isCloudDuplicateNameError, reportCloudSaveConflict
} = moduleRegistry.cloudProjectSync.createCloudProjectSync({
  workspace: projectWorkspace, documents: cloudProjects, client: cloudClient,
  isAuthenticated: () => cloudAuthState === "authenticated",
  getUser: () => cloudUser,
  getSessionEpoch: () => cloudSessionEpoch,
  getLocalProject: getCurrentLocalProjectForCloud,
  getLocalProjects: () => Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [],
  isLocallyDeleted(rootPath) {
    try {
      const trash = parseLocalProjectTrash(window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY));
      return Array.isArray(trash) && trash.some(entry => normalizeProjectRootKey(entry.rootPath) === normalizeProjectRootKey(rootPath));
    } catch { return false; }
  },
  upsertProjectInLibrary, removeProjectFromLibrary, importCloudProjectRecord, resolveCloudProjectConflict,
  refreshTree: () => renderProjectTree(true),
  postMarsMessage, translateText, describeCloudError
});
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

let runActive = false;
let runStopRequested = false;
let runBenchmarkSession = null;
let runLastTickAt = 0;
let runStepCarry = 0;
let runPendingMemoryWriteAddress = null; // Carry writes across batched ticks until the UI can follow them.
let runLastUiSyncAt = 0;
let runPausedForInput = false;
let resumeRunAfterInput = false;
let backstepDepthEstimate = 0;
let allowPageUnload = false;
let suppressPersistenceForResetReload = false;
let pendingLaunchRoutes = 0;
const RUN_LOOP_INTERVAL_MS = 16;
const RUN_LOOP_MAX_IDLE_DELAY_MS = 250;
const RUN_LOOP_MAX_BATCH = 240;
const RUN_LOOP_MAX_BATCH_UNLIMITED = 2048;
const RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE = 24;
const RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST = 256;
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
const { clear: clearRunTimer, schedule: scheduleRunLoop } = moduleRegistry.runScheduler.createRunScheduler({
  channel: typeof window.MessageChannel === "function" ? new window.MessageChannel() : null,
  setTimer: window.setTimeout.bind(window),
  clearTimer: window.clearTimeout.bind(window),
  tick: runLoopTick
});
const { snapshotHasProgramRows, createRuntimeSnapshots } = moduleRegistry.runtimeSnapshots;
const {
  resolveStableRuntimeSnapshot, syncSnapshot: rawSyncSnapshot, resetBaseline: resetSnapshotBaseline, getLastError: getSnapshotSyncError
} = createRuntimeSnapshots({
  readSnapshot: () => engine.getSnapshot(),
  hasAvailableBackstep,
  getPreferences: () => store.getState().preferences || preferences,
  updateControls: syncSnapshotControls,
  executePane,
  registersPane,
  renderStatus: renderSnapshotStatus,
  deliverToTools: (...args) => toolManager.onSnapshot(...args),
  updateStore: snapshot => {
    store.setState({ assembled: snapshot.assembled, halted: snapshot.halted, running: runActive });
  },
  recoverControls: scheduleBackstepButtonRecovery,
  logError: error => {
    if (typeof console !== "undefined" && typeof console.error === "function") console.error(error);
  }
});

let runLoopUiTimeTotal = 0;
function syncSnapshot(snapshot, options) {
  if (!taskMonitor.isActive()) return rawSyncSnapshot(snapshot, options);
  const startedAt = performance.now();
  try {
    return rawSyncSnapshot(snapshot, options);
  } finally {
    const elapsed = Math.max(0, performance.now() - startedAt);
    runLoopUiTimeTotal += elapsed;
    taskMonitor.addTime("ui", elapsed, 1);
  }
}

const MINI_C_DEFAULT_TEMPLATE = miniCCompilerModule.defaultTemplate;
const { normalizeMiniCSubsetPreferenceToken, normalizeMiniCLibraryIdentifier } = moduleRegistry.miniCWorkspace;
const {
  buildMiniCOutput,
  formatMiniCDiagnosticEntry,
  getProjectTreeGlobalLibraryEntries,
  ensureMiniCGlobalLibrariesLoaded,
  resolveMiniCGlobalLibrarySource
} = moduleRegistry.miniCWorkspace.createMiniCWorkspace({
  compiler: miniCCompilerModule,
  loadText: loadStartupTextResource,
  getProjectFiles: () => projectState?.files,
  getEditorFiles: editor.getFiles,
  normalizeProjectPath,
  translateText,
  translateDiagnosticMessage,
  measureCompile: (compile, metadata) => benchmarkCollector.measure(
    "compile", () => taskMonitor.measure("compile", () => measureUsageOperation("compile", compile), 1), metadata
  ),
  reportOutcome: reportMiniCCompileOutcome
});

let lastSuccessfulAssemblyContext = null;
let lastLoadedElf = null;
let elfBuildRequestId = 0;
let elfBuildInProgress = false;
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

editor.setProjectFileNames?.(() => projectIsOpen()
  ? projectState.files.map(file => ({ id: file.id, name: file.path }))
  : []);
editor.setCloseFileRequestHandler?.((fileId) => {
  void commands.closeFile(fileId);
});
editor.setFilesChangeGuard?.((files, _activeFileId, context = {}) => {
  const reason = String(context?.reason || "").trim().toLowerCase();
  if (reason === "activate" || reason === "close" || reason === "closeall" || reason === "rename" || reason === "marksaved" || reason === "markprojectsaved") {
    return true;
  }
  if (!projectIsOpen()) return true;
  const usageBytes = computeProjectFileListUsageBytes(collectProjectFilesFromEditor({ editorFiles: files }));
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
  const send = () => {
    const useNative = typeof AbortSignal?.timeout === "function";
    const controller = !useNative && typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    const signal = useNative ? AbortSignal.timeout(5000) : controller?.signal;
    return cloudRequestJson("/statistics/session", {
      method: "POST", body: { session: token, app_session: appSession }, ...(signal ? { signal } : {})
    }).finally(() => { if (timer !== null) clearTimeout(timer); });
  };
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

function setCloudSessionState(nextState, user = null, errorMessage = "", { sessionCheck = false, sameIdentityUpdate = false } = {}) {
  if (!sessionCheck) invalidateSessionCheck();
  const previousState = cloudAuthState;
  const previousAccountId = cloudUser?.id;
  cloudAuthState = String(nextState || "unknown").trim().toLowerCase() || "unknown";
  cloudUser = user && typeof user === "object" ? { ...user } : null;
  const scopeChanged = (!sessionCheck && !sameIdentityUpdate)
    || previousState !== cloudAuthState || previousAccountId !== cloudUser?.id;
  if (scopeChanged) {
    cloudSessionEpoch++;
    cloudSyncInFlight = false;
    projectManagerCloudScope = {};
  }
  cloudLastError = String(errorMessage || "");
  if (cloudAuthState !== "authenticated" || previousAccountId !== cloudUser?.id) {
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
  if (cloudAuthState !== "authenticated" || previousAccountId !== cloudUser?.id) userMessagingWindow?.revoke?.();
  window.WebMarsNewYear2027?.syncAuth?.(cloudAuthState, cloudUser?.id || null);
  if (scopeChanged) window.dispatchEvent(new CustomEvent("webmars:cloud-session-changed"));
}

function setCloudSyncState(active, errorMessage = "", options = {}) {
  cloudSyncInFlight = active === true;
  cloudLastError = String(errorMessage || "");
  if (options.updateTimestamp === true) {
    cloudLastSyncAt = Date.now();
  }
  updateCloudStoreState();
}

function applyCloudSessionResult(state, user, message, options) {
  setCloudSessionState(state, user, message, { sessionCheck: true });
  if (state === "authenticated") {
    if (options.silent !== true) {
      postMarsMessage("Cloud session ready: {name}.", { name: getCloudUserDisplayName(user) });
    }
    if (options.syncProjects === true) {
      void refreshCloudProjectSyncDocuments({
        render: true,
        postStatus: options.postSyncStatus !== false,
        reason: options.syncReason || "session"
      }).catch(() => {});
    }
  } else if (options.silent !== true) {
    if (state === "anonymous") postMarsMessage("[info] Cloud session is not signed in.");
    else postMarsMessage("[warn] Cloud session check failed: {message}", { message });
  }
  return buildCloudStoreState();
}

function importCloudProjectRecord(projectRecord, options = {}) {
  const fallbackRootPath = String(projectRecord?.name || "project.p").trim() || "project.p";
  const remote = deserializeProjectFromCloudDocument(projectRecord?.project, fallbackRootPath);
  if (!remote) return null;
  const normalized = options.rootPath ? { ...remote, rootPath: options.rootPath } : remote;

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

async function resolveCloudProjectConflict(local, remote, { epoch, previous } = {}) {
  const preview = project => (project.files || []).map(file => `${file.path || file.name}\n${file.source || ""}`).join("\n\n────────\n\n");
  return runDialogForm({
    title: translateText("Project conflict"), width: "900px", height: "640px",
    message: translateText("Choose which version to keep, or keep both under different names."),
    confirmLabel: translateText("Apply"), cancelLabel: translateText("Cancel"),
    sections: [
      { title: translateText("On this device"), className: "cloud-conflict-preview", fields: [{ name: "localPreview", label: local.rootPath, type: "textarea", readOnly: true, value: preview(local) }] },
      { title: translateText("Cloud"), className: "cloud-conflict-preview", fields: [{ name: "cloudPreview", label: remote.rootPath, type: "textarea", readOnly: true, value: preview(remote) }] },
      { title: translateText("Action"), className: "cloud-conflict-choice", fields: [
        { name: "choice", label: translateText("Keep"), type: "select", value: previous?.choice || "both", options: [
          { value: "both", label: translateText("Keep both (rename the local project)") },
          { value: "local", label: translateText("Keep local version (replace cloud)") },
          { value: "cloud", label: translateText("Keep cloud version (replace local)") }
        ] },
        { name: "newName", label: translateText("New project name"), value: previous?.newName || "" }
      ] }
    ],
    beforeResolve: async (values, dialog) => {
      if (epoch !== undefined && epoch !== cloudSessionEpoch) return { close: true, result: { ok: false } };
      if (values.choice !== "both") return { close: true };
      const name = String(values.newName || "").trim();
      const rootPath = normalizeProjectRootPath(name);
      if (!name || /[\\/\x00-\x1f]/.test(name) || findProjectInLibrary(rootPath)) {
        dialog.setMessage(translateText("Choose an unused project name."), "error");
        return { close: false };
      }
      const projects = await listCloudProjects();
      if (epoch !== undefined && epoch !== cloudSessionEpoch) return { close: true, result: { ok: false } };
      if (projects.some(project => normalizeProjectRootKey(normalizeProjectRootPath(project.name)) === normalizeProjectRootKey(rootPath))) {
        dialog.setMessage(translateText("Choose an unused project name."), "error");
        return { close: false };
      }
      return { close: true };
    }
  }, { windowIdPrefix: "window-cloud-project-conflict" });
}

async function cloudSocialSections(intent = "login", configured = null) {
  const providerMeta = {
    google: { name: "Google", host: "accounts.google.com" },
    github: { name: "GitHub", host: "github.com" },
    microsoft: { name: "Microsoft", host: "login.microsoftonline.com" },
    apple: { name: "Apple", host: "appleid.apple.com" },
    facebook: { name: "Facebook", host: "www.facebook.com" },
    discord: { name: "Discord", host: "discord.com" }
  };
  const isCurrentSession = captureCloudAuthScope(intent === "link");
  const useNativeTimeout = typeof AbortSignal?.timeout === "function";
  const providersController = !useNativeTimeout && typeof AbortController === "function" ? new AbortController() : null;
  const providersTimer = providersController ? setTimeout(() => providersController.abort(), 3000) : null;
  const providersSignal = useNativeTimeout ? AbortSignal.timeout(3000) : providersController?.signal;
  try { configured ||= await cloudRequestJson("/auth/providers", { ...(providersSignal ? { signal: providersSignal } : {}) }); }
  catch { return []; }
  finally { if (providersTimer !== null) clearTimeout(providersTimer); }
  if (!isCurrentSession()) return [];
  const providers = (configured?.providers || []).filter((name) => Object.prototype.hasOwnProperty.call(providerMeta, name)
    && (intent !== "link" || !(configured.connected || []).includes(name)));
  if (!providers.length) return [];
  return [{ title: translateText(intent === "link" ? "Linked sign-in methods" : "Continue with an existing account"),
    fields: providers.map((provider) => ({ type: "button", name: `social-${provider}`, icon: provider, socialProvider: provider,
      label: translateText(intent === "link" ? "Link {provider}" : "Continue with {provider}", { provider: providerMeta[provider].name }),
      onClick: (dialog) => isCurrentSession() ? startCloudSocialLogin(provider, intent, dialog) : cancelCloudAuthForm()
    })) }];
}

async function startCloudSocialLogin(provider, intent, dialog) {
  const providerMeta = {
    google: { name: "Google", host: "accounts.google.com" },
    github: { name: "GitHub", host: "github.com" },
    microsoft: { name: "Microsoft", host: "login.microsoftonline.com" },
    apple: { name: "Apple", host: "appleid.apple.com" },
    facebook: { name: "Facebook", host: "www.facebook.com" },
    discord: { name: "Discord", host: "discord.com" }
  };
  const meta = Object.prototype.hasOwnProperty.call(providerMeta, provider) ? providerMeta[provider] : null;
  if (!meta) throw new Error(translateText("Social sign-in failed. Try again."));
  const apiBase = cloudApiBase;
  const isCurrentSession = captureCloudAuthScope();
  const accountId = intent === "link" ? cloudUser?.id : null;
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
    if (!isCurrentSession()) return cancelCloudAuthForm();
    if (typeof start?.state !== "string" || !start.state) throw new Error(translateText("Social sign-in failed. Try again."));
    const target = new URL(start.url);
    if (target.protocol !== "https:" || target.hostname !== meta.host) throw new Error("Invalid sign-in destination.");
    let result = await new Promise((resolve, reject) => {
      cancelPending = resolve;
      const apiOrigin = new URL(apiBase, window.location.href).origin;
      const cancelIfStale = () => { if (!isCurrentSession()) resolve("cancelled"); };
      const listener = (event) => {
        if (!isCurrentSession()) { cancelIfStale(); return; }
        if (event.origin !== apiOrigin || event.source !== popup || event.data?.type !== "webmars-social-auth"
          || event.data?.state !== start.state || event.data?.provider !== provider) return;
        resolve(event.data.status);
      };
      const timer = window.setInterval(() => { if (popup.closed) resolve("cancelled"); }, 700);
      const timeout = window.setTimeout(() => reject(new Error(translateText("Sign-in timed out. Try again."))), 10 * 60 * 1000);
      cleanup = () => {
        window.removeEventListener("message", listener);
        window.removeEventListener("webmars:cloud-session-changed", cancelIfStale);
        window.clearInterval(timer);
        window.clearTimeout(timeout);
      };
      window.addEventListener("message", listener);
      window.addEventListener("webmars:cloud-session-changed", cancelIfStale);
      popup.location.href = target.href;
    });
    if (!isCurrentSession()) return cancelCloudAuthForm();
    if (result === "cancelled") {
      dialog.setMessage(translateText("{provider} sign-in cancelled. You can try again.", { provider: meta.name }), "info");
      return { close: false };
    }
    cleanup();
    popup.close();
    dialog.setCancelHandler?.(null);
    dialog.setBusy?.(true);
    if (result === "merge_required" && intent === "link") {
      const preview = await cloudRequestJson("/auth/merge");
      if (!isCurrentSession()) return cancelCloudAuthForm();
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
          if (!isCurrentSession()) return cancelCloudAuthForm();
          if (!values.password) { form.setMessage(translateText("Fill in all account fields."), "error"); return { close: false }; }
          form.setBusy(true);
          try {
            const payload = await cloudRequestJson("/auth/merge", { method: "POST", body: { confirm: true, password: values.password } });
            if (!isCurrentSession()) return cancelCloudAuthForm();
            if (!isCloudAuthUser(payload?.user) || payload.user.id !== accountId) {
              throw new Error(translateText("Social sign-in failed. Try again."));
            }
            return { result: { ok: true } };
          } catch (error) {
            if (!isCurrentSession()) return cancelCloudAuthForm();
            form.setMessage(cloudAuthError(error), "error");
            return { close: false };
          } finally { form.setBusy(false); }
        }
      }, { windowIdPrefix: "window-cloud-merge" });
      if (!isCurrentSession()) return cancelCloudAuthForm();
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
    if (!isCurrentSession()) return cancelCloudAuthForm();
    if (payload?.authenticated !== true || !isCloudAuthUser(payload.user) || (intent === "link" && payload.user.id !== accountId)) {
      throw new Error(translateText("Social sign-in failed. Try again."));
    }
    if (intent !== "link" && /^user-[a-f0-9]{12}$/i.test(String(payload.user.username || ""))) {
      const chosenUser = await chooseCloudUsername(payload.user, isCurrentSession);
      if (!isCurrentSession()) return cancelCloudAuthForm();
      if (chosenUser) payload.user = chosenUser;
      if (!chosenUser) {
        try { await cloudRequestJson("/logout", { method: "POST" }); } catch {}
        if (!isCurrentSession()) return cancelCloudAuthForm();
        setCloudSessionState("anonymous", null, "");
        dialog.setMessage(translateText("{provider} sign-in cancelled. You can try again.", { provider: meta.name }), "info");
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
    if (!isCurrentSession()) return cancelCloudAuthForm();
    window.WebMarsUsage?.track("login_error", provider);
    throw error;
  } finally {
    cleanup();
    dialog.setCancelHandler?.(null);
    dialog.setBusy?.(false);
    try { popup.close(); } catch {}
  }
}

async function chooseCloudUsername(user, isCurrentSession = captureCloudAuthScope()) {
  let updatedUser = null;
  const usernameResult = await runDialogForm({
    title: translateText("Choose a username"),
    message: translateText("Choose the name that will appear in webMARS."),
    confirmLabel: translateText("Continue"), cancelLabel: translateText("Cancel"),
    width: "430px", height: "220px",
    sections: [{ title: translateText("Username"), fields: [{ name: "username", label: translateText("Username"), autocomplete: "username", value: "" }] }],
    beforeResolve: async (values, form) => {
      if (!isCurrentSession()) return cancelCloudAuthForm();
      const username = String(values?.username || "").trim();
      if (!username) { form.setMessage(translateText("Username is required."), "error"); return { close: false }; }
      form.setBusy(true);
      try {
        const updated = await cloudRequestJson("/me", { method: "PATCH", body: { username } });
        if (!isCurrentSession()) return cancelCloudAuthForm();
        if (!isCloudAuthUser(updated?.user) || updated.user.id !== user?.id) {
          throw new Error(translateText("The service could not be reached."));
        }
        updatedUser = updated.user;
        return { result: { ok: true, value: true } };
      } catch (error) {
        if (!isCurrentSession()) return cancelCloudAuthForm();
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

function cancelCloudAuthForm() {
  return { close: true, result: { ok: false, value: false } };
}

function captureCloudAuthScope(requireSameSession = true) {
  const apiBase = cloudApiBase;
  const epoch = cloudSessionEpoch;
  return () => cloudApiBase === apiBase && (!requireSameSession || cloudSessionEpoch === epoch);
}

function isCloudAuthUser(user) {
  return user != null && typeof user === "object" && Number.isSafeInteger(user.id) && user.id > 0;
}

async function openCloudCredentialsDialog(mode = "login", initial = {}) {
  const apiBase = cloudApiBase;
  const registering = mode === "register";
  const socialSections = await cloudSocialSections();
  if (cloudApiBase !== apiBase) return null;
  const socialFields = socialSections.flatMap((section) => section.fields);
  const socialRows = Math.ceil(socialFields.length / 2);
  const extraSocialHeight = socialRows > 0 ? 28 + socialRows * 38 : 0;
  const fields = [
    ...socialFields,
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
    cancelLabel: translateText("Cancel"), width: "470px", height: `${(registering ? 410 : 310) + extraSocialHeight}px`,
    sections: [{ title: translateText("Account"), layout: "table", fields }],
    beforeResolve: async (values, dialog) => {
      if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
      const epoch = cloudSessionEpoch;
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
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
        if (!isCloudAuthUser(payload?.user)) throw new Error(translateText("Cloud login failed."));
        setCloudSessionState("authenticated", payload.user, "");
        if (registering) window.WebMarsUsage?.track("account_created", "password");
        window.WebMarsUsage?.track("login_success", "password");
        void refreshCloudProjectSyncDocuments({ render: true, postStatus: true, reason: mode }).catch(() => {});
        postMarsMessage(registering ? "Cloud user created: {name}." : "Cloud login successful: {name}.", { name: getCloudUserDisplayName(payload.user) });
        return { result: { ok: true, value: true } };
      } catch (error) {
        if (cancelled) return { close: false };
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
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
  const apiBase = cloudApiBase;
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
            if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
            try {
              await cloudRequestJson("/password-reset/request", { method: "POST", body: { email } });
              if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
              dialog.setMessage(translateText("If this email belongs to an account, a code has been sent. Check your inbox and spam folder."), "info");
            } catch (error) {
              if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
              dialog.setMessage(cloudAuthError(error), "error");
            }
            return { close: false };
          }
        },
        cloudAuthNavigation("change-email", "Change email", "recover")
      ]
    }],
    beforeResolve: async (values, dialog) => {
      if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
      const epoch = cloudSessionEpoch;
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
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
        if (!isCloudAuthUser(payload?.user)) throw new Error(translateText("Cloud login failed."));
        setCloudSessionState("authenticated", payload.user, "");
        void refreshCloudProjectSyncDocuments({ render: true, postStatus: true, reason: "recovery" }).catch(() => {});
        postMarsMessage("Password reset completed. You are signed in.");
      } catch (error) {
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
        dialog.setMessage(Number(error?.status) === 400
          ? translateText("The code is invalid or expired. Try again or request a new code.")
          : cloudAuthError(error), "error");
        return { close: false };
      } finally { dialog.setBusy(false); }
      return undefined;
    }
  }, {
    windowIdPrefix: "window-password-reset-confirm",
    left: "245px",
    top: "125px",
    width: "460px",
    height: "400px"
  });
  if (result?.route === "recover" && cloudApiBase === apiBase) return openCloudPasswordResetDialog(email, options);
  return result?.ok === true;
}

async function openCloudPasswordResetDialog(initialEmail = "", options = {}) {
  const apiBase = cloudApiBase;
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
      if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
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
        if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
      } catch (error) {
        if (cloudApiBase !== apiBase) return cancelCloudAuthForm();
        dialog.setMessage(describeCloudError(error, translateText("Could not request a temporary code.")), "error");
        return { close: false };
      } finally { dialog.setBusy(false); }
      return undefined;
    }
  }, {
    windowIdPrefix: "window-password-reset-request",
    left: "245px",
    top: "135px",
    width: "460px",
    height: "285px"
  });
  if (!result?.ok || cloudApiBase !== apiBase) return false;
  const email = String(result.value?.email || "").trim().toLowerCase();
  return openPasswordResetConfirmDialog(email, options);
}

async function openCloudEmailVerificationDialog(isCurrentSession = () => true) {
  if (!isCurrentSession()) return false;
  if (!await ensureCloudAuthenticated("verifying the account email")) return false;
  if (!isCurrentSession()) return false;
  if (cloudUser?.emailVerified === true) {
    postMarsMessage("Email address is already verified.");
    return true;
  }
  const epoch = cloudSessionEpoch;
  const accountId = cloudUser?.id;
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
            if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
            try {
              await cloudRequestJson("/email-verification/request", { method: "POST", body: {} });
              if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
              dialog.setMessage(translateText("A new code has been sent. It replaces the previous code."), "info");
            } catch (error) {
              if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
              dialog.setMessage(cloudAuthError(error), "error");
            }
            return { close: false };
          } }
      ] }],
    beforeResolve: async (values, dialog) => {
      if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
      const code = String(values?.code || "").trim();
      if (!/^\d{6}$/.test(code)) {
        dialog.setMessage(translateText("Enter the six-digit temporary code."), "error");
        return { close: false };
      }
      dialog.setBusy(true);
      try {
        const payload = await cloudRequestJson("/email-verification/confirm", { method: "POST", body: { code } });
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
        const user = payload?.user;
        if (!isCloudAuthUser(user) || user.id !== accountId || user.emailVerified !== true) {
          throw new Error(translateText("The service could not be reached."));
        }
        setCloudSessionState("authenticated", user, "", { sameIdentityUpdate: true });
        postMarsMessage("Email address verified.");
        return { result: { ok: true, value: true } };
      } catch (error) {
        if (epoch !== cloudSessionEpoch) return cancelCloudAuthForm();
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
  let isValid = !normalized;
  if (normalized) {
    try {
      const parsed = new URL(normalized);
      isValid = (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
    } catch {
      isValid = false;
    }
  }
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

function getCurrentLocalProjectForCloud(rootPath) {
  const project = findProjectInLibrary(rootPath);
  if (!project || !projectIsOpen() || projectState.id !== project.id
      || !isSameProjectRootPath(projectState.rootPath, project.rootPath)) return project;
  const files = collectProjectFilesFromEditor();
  const active = resolveProjectOwnedEditorActiveFile(files, editor.getActiveFile());
  return { ...project, files, activeFileId: active?.id || "" };
}

function saveActiveFileToBrowser(activeFile) {
  const target = activeFile && typeof activeFile === "object" ? activeFile : editor.getActiveFile();
  if (!target) return { ok: false, reason: "missing" };
  return saveOnlineSourceFile(target.name, target.source);
}

function persistOpenProjectLocally(options = {}) {
  if (!projectIsOpen()) return { ok: true, skipped: true };
  const ok = persistProjectNow({ syncFromEditor: true, savedFileId: options.savedFileId });
  return {
    ok,
    skipped: false
  };
}

async function saveActiveProjectToCloud(options = {}) {
  if (!ensureProjectOpenForAction("saving the active project")) return { ok: false, cancelled: true };
  const original = projectState;
  if (!await ensureCloudAuthenticated("saving the active project")) return { ok: false, cancelled: true };
  if (!options.localProject && (!projectIsOpen() || projectState.id !== original.id
      || !isSameProjectRootPath(projectState.rootPath, original.rootPath))) return { ok: false, cancelled: true };
  const epoch = cloudSessionEpoch;

  setCloudSyncState(true, "");
  try {
    const localProject = normalizeProjectData(options.localProject) || syncOpenProjectBeforeCloudAction();
    const remoteProjects = await listCloudProjects({ includeDocuments: true });
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    const result = await saveProjectToCloud(localProject, remoteByName, { epoch });
    window.WebMarsUsage?.track("feature_use", "cloud_save");
    setCloudSyncState(false, "", { updateTimestamp: true });
    renderProjectTree(true);
    if (options.silentSuccess !== true && !result.preservedOriginal) {
      postMarsMessage("Cloud project saved: {name}.", { name: localProject.rootPath });
    }
    return {
      ok: true,
      created: result.created === true,
      name: localProject.rootPath
    };
  } catch (error) {
    if (epoch !== cloudSessionEpoch) return { ok: false, cancelled: true };
    if (error?.name === "AbortError") {
      setCloudSyncState(false, "");
      return { ok: false, cancelled: true };
    }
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
  const mode = ["sync", "push", "pull"].includes(direction) ? direction : "sync";
  if (!normalizedRoot) return { ok: false, cancelled: true };
  const targetId = findProjectInLibrary(normalizedRoot)?.id;
  if (!await ensureCloudAuthenticated(mode === "pull" ? "getting the project from the cloud" : mode === "push" ? "sending the project to the cloud" : "synchronizing the project")) {
    return { ok: false, cancelled: true };
  }
  const epoch = cloudSessionEpoch;

  setCloudSyncState(true, "");
  try {
    if (projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", normalizedRoot)) {
      syncOpenProjectBeforeCloudAction();
    }
    const localProject = normalizeProjectData(findProjectInLibrary(normalizedRoot));
    if (!localProject) throw new Error(translateText("The local project could not be found."));
    if (localProject.id !== targetId) return { ok: false, cancelled: true };

    const remoteProjects = await listCloudProjects({ includeDocuments: true });
    if (epoch !== cloudSessionEpoch) return { ok: false, cancelled: true };
    const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
    const remoteMeta = remoteByName.get(normalizeProjectRootKey(normalizedRoot));

    if (mode !== "pull") {
      const result = await saveProjectToCloud(localProject, remoteByName, { epoch });
      if (mode === "push" || !remoteMeta) {
        if (!result.preservedOriginal) postMarsMessage("Project sent to the cloud: {name}.", { name: normalizedRoot });
        return { ok: true, direction: "push", created: result.created === true };
      }
      return { ok: true, direction: result.direction || "sync", created: result.created === true };
    }

    if (!remoteMeta) {
      postMarsMessage("[info] No cloud project was found with the name '{name}'.", { name: normalizedRoot });
      return { ok: false, missing: true };
    }

    const projectRecord = remoteMeta.project ? remoteMeta : await loadCloudProject(remoteMeta.id);
    const remoteProject = deserializeProjectFromCloudDocument(projectRecord?.project, normalizedRoot);
    if (!remoteProject) throw new Error(translateText("The cloud project is invalid."));

    const latestLocalCopy = () => {
      if (epoch !== cloudSessionEpoch) return null;
      const latest = getCurrentLocalProjectForCloud(normalizedRoot);
      return latest?.id === targetId ? latest : null;
    };
    let reviewed = latestLocalCopy();
    while (reviewed && buildProjectCloudSyncSummary(reviewed, remoteProject).projectTone !== "green") {
      const accepted = await runDialogConfirm({
        title: translateText("Get project from cloud"),
        message: translateText("Replace the local project '{name}' with the cloud version?", { name: normalizedRoot }),
        confirmLabel: translateText("Replace local copy"),
        cancelLabel: translateText("Cancel")
      }, { windowIdPrefix: "window-cloud-pull-project" });
      if (!accepted) return { ok: false, cancelled: true };
      const latest = latestLocalCopy();
      // A later edit must be reviewed before its local copy is replaced.
      if (latest && buildProjectCloudSyncSummary(reviewed, latest).projectTone === "green") break;
      reviewed = latest;
    }
    if (!reviewed) return { ok: false, cancelled: true };
    const imported = importCloudProjectRecord(projectRecord, {
      open: projectIsOpen() && isSameProjectRootPath(projectState?.rootPath || "", normalizedRoot),
      rootPath: reviewed.rootPath
    });
    if (!imported) throw new Error(translateText("The cloud project could not be saved locally."));
    setCloudProjectSyncDocument(normalizedRoot, imported, projectRecord?.etag);
    postMarsMessage("Project received from the cloud: {name}.", { name: normalizedRoot });
    return { ok: true, direction: "pull" };
  } catch (error) {
    if (error?.name === "AbortError" || epoch !== cloudSessionEpoch) return { ok: false, cancelled: true };
    if (isCloudStaleVersionError(error)) reportCloudSaveConflict(normalizedRoot, error);
    else postMarsMessage("[error] Project synchronization failed: {message}", { message: describeCloudError(error, "Cloud synchronization failed.") });
    return { ok: false, message: String(error?.message || error) };
  } finally {
    if (epoch === cloudSessionEpoch) {
      setCloudSyncState(false, "", { updateTimestamp: true });
      renderProjectTree(true);
    }
  }
}

async function syncAllProjectsWithCloud() {
  if (!await ensureCloudAuthenticated("syncing all projects")) return { ok: false, cancelled: true };
  const epoch = cloudSessionEpoch;

  setCloudSyncState(true, "");
  try {
    if (runActive) stopRunLoop();
    syncOpenProjectBeforeCloudAction();
    const counts = await reconcileProjectLibrary(epoch);
    await refreshCloudProjectSyncDocuments({ render: true });
    if (epoch !== cloudSessionEpoch) return { ok: false, cancelled: true };
    setCloudSyncState(false, "", { updateTimestamp: true });
    postMarsMessage("Cloud sync complete: {uploaded} uploaded, {downloaded} downloaded, {skipped} skipped, {conflicted} in conflict.", counts);
    return { ok: true, ...counts };
  } catch (error) {
    if (epoch !== cloudSessionEpoch) return { ok: false, cancelled: true };
    if (error?.name === "AbortError") {
      setCloudSyncState(false, "");
      return { ok: false, cancelled: true };
    }
    const message = describeCloudError(error, "Cloud sync failed.");
    setCloudSyncState(false, message);
    postMarsMessage("[error] Cloud sync failed: {message}", { message });
    return { ok: false, message };
  }
}

function collectProjectFilesFromEditor({ savedFileId, discardFileIds, editorFiles = editor.getFiles() } = {}) {
  const previousFiles = normalizeProjectFiles(projectState?.files);
  const previousById = new Map(previousFiles.map((entry) => [String(entry.id), entry]));
  const previousByPath = new Map(previousFiles.map((entry) => [String(entry.path), entry]));
  const now = Date.now();
  const openFiles = new Map(editorFiles.filter(file => file.projectOwned !== false).map(file => {
      const path = normalizeProjectPath(file.name, "untitled.s");
      const previous = previousById.get(String(file.id)) || previousByPath.get(path);
      const source = String((discardFileIds?.has(file.id) ? file.savedSource : file.source) ?? "");
      const savedSource = file.id === savedFileId ? source : String(file.savedSource ?? source);
      const changed = !previous
        || String(previous.source ?? "") !== source
        || String(previous.savedSource ?? source) !== savedSource;
      const previousRevision = Number(previous?.updatedAt) || 0;
      return [file.id, {
        id: file.id,
        path,
        source,
        savedSource,
        updatedAt: changed ? Math.max(now, previousRevision + 1) : previousRevision || now
      }];
  }));
  // An editor tab may close independently of its project file.
  const files = previousFiles.map(file => {
    const edited = openFiles.get(file.id);
    openFiles.delete(file.id);
    return edited || file;
  });
  return normalizeProjectFiles([...files, ...openFiles.values()]);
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

function parseLocalProjectTrash(raw) {
  try {
    const records = raw === null ? null : JSON.parse(raw);
    return Array.isArray(records) ? records : null;
  } catch { return null; }
}

async function hydrateLocalProjectTrash() {
  try {
    const storage = window.localStorage;
    const snapshot = storage.getItem(PROJECT_TRASH_STORAGE_KEY);
    if (parseLocalProjectTrash(snapshot)) return true;

    const repository = window.WebMarsProjectRepository;
    const hasDatabase = Boolean(await repository?.ready);
    const backup = hasDatabase ? await repository.listProjects({ trash: true }) : null;
    const current = storage.getItem(PROJECT_TRASH_STORAGE_KEY);
    // Another tab may have restored an item or written an empty, authoritative
    // snapshot while IndexedDB was being read. Do not resurrect those items.
    if (parseLocalProjectTrash(current)) return true;
    if (current !== snapshot) return false;
    if (hasDatabase && !Array.isArray(backup)) return false;
    if (!hasDatabase && (current !== null || typeof window.indexedDB !== "undefined")) return false;
    const recovered = (backup || []).map(({ id, project, deletedAt, deletedFrom }) => ({
      ...project, id, deletedAt, deletedFrom
    }));
    storage.setItem(PROJECT_TRASH_STORAGE_KEY, JSON.stringify(recovered));
    return true;
  } catch { return false; }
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
  let previousTrash;
  try {
    previousTrash = window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY);
    const trash = parseLocalProjectTrash(previousTrash);
    if (!trash) return false;
    trash.push({ ...removedProject, id: `trash-${Date.now()}-${Math.random().toString(36).slice(2)}`, deletedAt: Date.now(), deletedFrom: "local" });
    window.localStorage.setItem(PROJECT_TRASH_STORAGE_KEY, JSON.stringify(trash));
  } catch { return false; }
  if (!saveProjectAndLibraryData(candidateActiveProject, candidateLibrary)) {
    restoreProjectStorageValue(PROJECT_TRASH_STORAGE_KEY, previousTrash);
    return false;
  }
  projectLibraryState = candidateLibrary;
  setCloudProjectSyncDocument(removedProject?.rootPath || rootPath, null);
  // This operation is local. Remote deletion requires the Cloud action and
  // its own confirmation; a matching name is never authorization to delete.
  return true;
}

function persistProjectStorageFromLibrary(preferredRootPath = "") {
  const library = loadProjectLibraryData();
  if (!library) return false;
  const projects = library.projects;
  if (!projects.length) {
    try {
      window.localStorage.removeItem(PROJECT_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }
  const preferredKey = normalizeProjectRootKey(preferredRootPath);
  const activeKey = normalizeProjectRootKey(library.activeRootPath);
  if (preferredKey && preferredKey !== activeKey) return true;
  const preferredProject = projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === preferredKey)
    || projects.find((entry) => normalizeProjectRootKey(entry?.rootPath) === activeKey)
    || projects[0];
  return saveProjectData(preferredProject, { mirror: false });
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
  if (nodeType === "project" || nodeType === "folder" || nodeType === "file") {
    return projectFiles.localNodeKey(nodeType, projectRootPath, nodePath);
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
    const entry = projectFiles.findFile(project, path);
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
    translateText("size: {size}", { size: formatStoredSourceUsage(summary.selectedBytes) })
  ];
}

const PROJECT_FILE_MANAGER_ACTIONS = Object.freeze([
  { id: "new-file", label: "New File", icon: "newFile" },
  { id: "new-folder", label: "New Folder", icon: "newFolder" },
  { id: "duplicate", label: "Duplicate", icon: "file" },
  { id: "sync", label: "Synchronize with Cloud", icon: "refresh" },
  { id: "rename", label: "Rename", icon: "rename" },
  { id: "delete", label: "Delete", icon: "trash", danger: true }
]);

function isProjectFileManagerActionEnabled(actionId) {
  const action = String(actionId || "");
  const checkedSelection = getProjectTreeCheckedSelection();
  if (checkedSelection.length) {
    // A checkbox selection spans several nodes, so only bulk-safe actions stay live.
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
  if (action === "duplicate") return !isReadOnly && (selectionType === "file" || selectionType === "project");
  if (action === "sync") {
    return !isReadOnly && Boolean(selection?.rootPath)
      && (selectionType === "project" || selectionType === "folder" || selectionType === "file");
  }
  if (action === "rename" || action === "delete") return !isReadOnly && targetsProjectContent;
  return true;
}

function getProjectFileManagerContextItems(node) {
  if (!node) return [];
  const checked = getProjectTreeCheckedSelection().filter((item) => item && item.readOnly !== true);
  if (checked.length > 0 && (checked.length > 1 || checked[0].key !== node.key)) {
    return [
      { id: "delete", label: translateText("Delete ({count})", { count: checked.length }), icon: "trash", danger: true },
      { id: "clear-selection", label: "Clear selection", icon: "close" }
    ];
  }
  const type = String(node.type || "");
  const readOnly = node.readOnly === true || type.startsWith("libs-");
  const isClosedProject = type === "project"
    && !(projectIsOpen() && isSameProjectRootPath(projectState.rootPath, node.rootPath));
  if (readOnly) {
    const roItems = type === "file" || type === "libs-file"
      ? [{ id: "open", label: "Open", icon: "file" }]
      : [{ id: "toggle", label: "Expand / Collapse", icon: "folder" }];
    if (node.path) roItems.push({ id: "copy-path", label: "Copy Path" });
    return roItems;
  }
  const items = [];
  if (type === "file") {
    items.push(
      { id: "open", label: "Open", icon: "file" },
      { id: "duplicate", label: "Duplicate", icon: "file" },
      { id: "download", label: "Download", icon: "download" },
      { id: "copy-path", label: "Copy Path" }
    );
  } else if (type === "project") {
    if (isClosedProject) items.push({ id: "open", label: "Open", icon: "project" });
    items.push(
      { id: "toggle", label: "Expand / Collapse", icon: "folder" },
      { id: "duplicate", label: "Duplicate", icon: "file" },
      { id: "download", label: "Download", icon: "download" }
    );
  } else {
    items.push({ id: "toggle", label: "Expand / Collapse", icon: "folder" });
    if (node.path) items.push({ id: "copy-path", label: "Copy Path" });
  }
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
  if (action === "clear-selection") {
    clearProjectTreeCheckedSelection();
    return;
  }
  // Toolbar actions carry no node and run against the current selection;
  // context-menu actions target the row they were opened on.
  if (node) setProjectTreeSelection(node);
  const target = node || projectTreeSelectedNode;

  if (action === "open") {
    if (target?.type === "project") {
      const project = findProjectInLibrary(target.rootPath);
      if (project && projectIsOpen()) persistProjectNow({ syncFromEditor: true });
      if (project && openProjectWorkspace(project, { applySettings: true, applyLayout: true })) {
        modeController.setMode("editor");
        windowManager.focus("window-main");
        editor.focus();
        postMarsMessage("Project loaded: {name}.", { name: project.rootPath });
      }
      return;
    }
    activateProjectTreeNode(target);
    return;
  }
  if (action === "toggle") {
    if (!target?.key) return;
    toggleProjectTreeNodeExpanded(target.key);
    renderProjectTree(true);
    return;
  }
  if (action === "duplicate") {
    if (!target || target.readOnly === true) return;
    if (target.type === "file") {
      const folder = getOnlineSourceDirname(normalizeProjectPath(target.path, "untitled.s"));
      const copiedPath = await copyProjectFileToProjectFolder(target.rootPath, target.path, target.rootPath, folder);
      if (copiedPath) postMarsMessage("Copied file to: {path}.", { path: copiedPath });
      return;
    }
    if (target.type === "project") {
      const source = findProjectInLibrary(target.rootPath);
      if (!source) return;
      const baseName = String(source.name || source.rootPath || "project").replace(/\.p$/i, "");
      const uniqueName = resolveUniqueProjectName(`${baseName}_copy`);
      const copy = normalizeProjectData({
        ...source,
        id: "",
        name: uniqueName,
        rootPath: normalizeProjectRootPath(uniqueName, uniqueName),
        isOpen: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
      if (copy && upsertProjectInLibrary(copy, { makeActive: false })) {
        renderProjectTree(true);
        postMarsMessage("Duplicated project: {name}.", { name: copy.rootPath });
      }
      return;
    }
    return;
  }
  if (action === "download") {
    if (!target?.rootPath) return;
    const project = findProjectInLibrary(target.rootPath);
    if (!project) return;
    if (target.type === "file") {
      const entry = projectFiles.findFile(project, target.path);
      if (!entry?.file) return;
      downloadText(projectPathBasename(entry.path), String(entry.file.source ?? ""));
      return;
    }
    if (target.type === "project") {
      const payload = { kind: "webmars-project", version: 2, exportedAt: new Date().toISOString(), project };
      downloadText(
        `${String(project.name || "project").replace(/[^a-z0-9._-]+/gi, "-")}.webmars.json`,
        JSON.stringify(payload, null, 2)
      );
      return;
    }
    return;
  }
  if (action === "copy-path") {
    const value = String(target?.path || target?.rootPath || "").trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      postMarsMessage("Copied path: {path}.", { path: value });
    } catch { /* clipboard unavailable */ }
    return;
  }
  if (action === "new-file") {
    await handleProjectTreeCreateFileAction();
    return;
  }
  if (action === "sync") {
    const rootPath = String(target?.rootPath || "").trim();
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
    onClearSelection: () => clearProjectTreeCheckedSelection(),
    onSelectAll: (nodes) => {
      nodes.forEach((item) => setProjectTreeNodeChecked(item, true));
    },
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
    const files = collectProjectFilesFromEditor(options);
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
  const previousProject = projectState;
  if (projectIsOpen()) projectState = { ...projectState, files: normalized.files, activeFileId: normalized.activeFileId };
  const activeFile = editor.setFiles(files, normalized.activeFileId || files[0].id);
  if (!activeFile) {
    projectState = previousProject;
    return false;
  }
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

  const projectChanged = !projectIsOpen()
    || projectState.id !== normalized.id
    || !isSameProjectRootPath(projectState.rootPath, normalized.rootPath);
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

  const currentEditorFiles = editor.getFiles();
  const projectEditorFiles = mapProjectFilesToEditorFiles(projectState.files, currentEditorFiles);
  const projectIds = new Set(projectEditorFiles.map((entry) => entry.id));
  const preservedExternalFiles = options.replaceExternalFiles === true
    ? []
    : currentEditorFiles.filter((entry) => entry && entry.projectOwned === false && !projectIds.has(entry.id));
  const editorFiles = [...projectEditorFiles, ...preservedExternalFiles];
  const loadedFile = projectEditorFiles.length
    ? editor.setFiles(editorFiles, projectState.activeFileId || projectEditorFiles[0].id)
    : editor.setFiles([{
      id: "project-file-c0",
      name: "src/main.c",
      source: MINI_C_DEFAULT_TEMPLATE,
      savedSource: MINI_C_DEFAULT_TEMPLATE
    }, ...preservedExternalFiles], "project-file-c0");

  if (projectChanged) resetProjectExecution();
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
  const { id, rootPath } = projectState;
  const dirtyFiles = editor.getDirtyFiles();
  const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Close project?"));
  if (!ok || !projectIsOpen() || projectState.id !== id
      || !isSameProjectRootPath(projectState.rootPath, rootPath)) return false;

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
  resetProjectExecution();
  modeController.setMode("project");
  renderProjectTree(true);
  scheduleWorkspacePersist();
  scheduleProjectPersist({ syncFromEditor: false });
  return true;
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
  let replacementCount = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) !== 0xfffd) continue;
    replacementCount += 1;
    if (replacementCount > 12) return { ok: false, reason: "corrupted", path };
  }
  if (replacementCount > 0 && replacementCount / Math.max(1, text.length) > 0.005) {
    return { ok: false, reason: "corrupted", path };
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
  } else if (reason === "too-large") {
    message = "The selected file exceeds the local project storage limit.";
  } else if (reason === "unsupported") {
    title = "Unsupported file type";
    message = translateText("Only {extensions} files can be opened.", {
      extensions: Array.from(SUPPORTED_PROJECT_FILE_EXTENSIONS).sort().join(", ")
    });
  }
  await runDialogConfirm({
    title: translateText(title),
    message: `${reason === "unsupported" ? message : translateText(message)}\n${translateText("File")}: ${name}`,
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
  return `project:${normalizeProjectRootKey(projectRootPath)}:${normalizedPath}`;
}

function findEditorFileByOriginKey(originKey) {
  const normalizedKey = String(originKey || "").trim();
  if (!normalizedKey) return null;
  return editor.getFiles().find((file) => {
    if (file.readOnly && file.sourceKind === "project" && file.sourceProjectPath) {
      // Restored previews can carry older, case-folded origin keys.
      return buildReadOnlyTreeFileOriginKey(file.sourceKind, file.sourceProjectRootPath, file.sourceProjectPath) === normalizedKey;
    }
    return String(file.originKey || "").trim() === normalizedKey;
  }) || null;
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
  const entry = projectFiles.findFile(project, normalizedPath);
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

  const openFile = editor.getFiles().find(file => file.projectOwned !== false && file.id === entry.file.id);
  const activated = openFile
    ? editor.activateFile(openFile.id)
    : editor.openFile(normalizedPath, sourceText, true, {
      id: entry.file.id, savedSource: entry.file.savedSource, sourceProjectPath: normalizedPath
    });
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
  const isOpenProject = projectIsOpen() && isSameProjectRootPath(projectState.rootPath, rootPath);
  const tabs = isOpenProject ? editor.getFiles() : [];
  const working = normalizeProjectData(isOpenProject
    ? { ...sourceProject, files: collectProjectFilesFromEditor({ editorFiles: tabs }) }
    : sourceProject);
  if (!working) return null;
  const result = mutate(working);
  if (!result.ok) return result;
  working.updatedAt = Date.now();
  const normalized = normalizeProjectData(working);
  if (!normalized) return null;

  if (isOpenProject) {
    const previousProjectState = projectState;
    const projectFilesById = new Map(mapProjectFilesToEditorFiles(normalized.files).map(file => [file.id, file]));
    const editorFiles = tabs.flatMap(file => {
      if (file.projectOwned === false) return [file];
      const updated = projectFilesById.get(file.id);
      return updated ? [{ ...updated, undoStack: file.undoStack, redoStack: file.redoStack }] : [];
    });
    const preferredActivePath = String(options.preferredActivePath || editor.getActiveFile()?.name || "");
    const preferredByPath = editorFiles.find((file) => file.name === preferredActivePath);
    const preferredById = editorFiles.find((file) => String(file.id) === String(normalized.activeFileId || ""));
    const nextActiveId = String(preferredByPath?.id || preferredById?.id || editorFiles[0]?.id || "");
    normalized.activeFileId = resolveProjectOwnedEditorActiveFile(normalized.files,
      editorFiles.find(file => file.id === nextActiveId))?.id || "";
    projectState = normalized;
    if (!persistProjectNow({ syncFromEditor: false })) {
      projectState = previousProjectState;
      return null;
    }
    const active = editor.setFiles(editorFiles, nextActiveId);
    modeController.syncForFileName?.(active?.name || "", { activate: false });
    return result;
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
  return result;
}

async function resolveCopyTargetPathWithPrompt(destinationProject, destinationFolderPath, sourceFilePath) {
  const target = projectFiles.copyDestination(destinationProject, destinationFolderPath, sourceFilePath);
  if (target.blocked) return null;
  let { path, occupied, suggestion } = target;
  while (occupied) {
    const candidate = await requestTextDialog(
      "Copy File",
      translateText("A file with this name already exists in destination folder. New file name"),
      suggestion,
      {
        confirmLabel: "Copy",
        cancelLabel: "Cancel"
      }
    );
    if (candidate == null) return null;
    const next = target.candidate(candidate);
    path = next.path;
    occupied = next.occupied;
    suggestion = next.basename;
    if (occupied) {
      postMarsMessage("[warn] A file with that name already exists in destination folder.");
    }
  }

  return path;
}

function moveProjectFileToFolder(projectRootPath, filePath, destinationFolderPath = "") {
  const rootPath = normalizeProjectRootPath(projectRootPath || "project.p");
  const normalizedFilePath = normalizeProjectPath(filePath, "untitled.s");
  const result = applyProjectMutation(rootPath,
    project => projectFiles.moveFile(project, normalizedFilePath, destinationFolderPath),
    { preferredActivePath: normalizedFilePath }
  );
  if (!result?.ok) return null;
  setProjectTreeSelection({
    type: "file",
    rootPath,
    path: result.path,
    readOnly: false
  });
  renderProjectTree(true);
  return result.path;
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
  const sourceEntry = projectFiles.findFile(sourceProject, normalizedSourcePath);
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

  const result = applyProjectMutation(destinationRootPath, project => projectFiles.copyFile(project, sourceEntry.file, targetPath));
  if (!result?.ok) {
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

function createEditorProjectFile(path, source) {
  const name = projectFiles.availableNewFilePath(projectState, path, editor.getFiles());
  if (!name) {
    postMarsMessage("[warn] A file with that name already exists.");
    return null;
  }
  return editor.createFile({ name, source });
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

  const created = createEditorProjectFile(path, resolveNewProjectFileTemplate(path));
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

  const result = applyProjectMutation(rootPath, project => projectFiles.createFolder(project, folderPath));
  if (!result?.ok) {
    if (result?.reason === "exists") postMarsMessage("[warn] Folder already exists: {name}.", { name: folderPath });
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

    const result = applyProjectMutation(rootPath, project => projectFiles.renameFile(project, oldPath, nextPath), {
      preferredActivePath: oldPath
    });
    if (!result?.ok) {
      if (result?.reason === "exists") postMarsMessage("[warn] A file with that name already exists.");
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

  const result = applyProjectMutation(rootPath, project => projectFiles.renameFolder(project, oldFolder, nextFolder));
  if (!result?.ok) {
    if (result?.reason === "exists") postMarsMessage("[warn] A folder with that name already exists.");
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
  resetProjectExecution();
  modeController.setMode("project");
  scheduleWorkspacePersist();
}

async function handleProjectTreeBulkDeleteAction(selectedNodes = []) {
  const plan = projectFiles.buildDeletePlan(selectedNodes);
  if (plan.totalCount <= 0) return;
  if (plan.projects.length && !await hydrateLocalProjectTrash()) {
    postMarsMessage("[error] Failed to save to browser storage.");
    return;
  }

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
    const result = applyProjectMutation(group.rootPath, project => projectFiles.deleteEntries(project, group), {
      preferredActivePath: editor.getActiveFile()?.name || ""
    });
    if (!result?.ok) {
      if (result?.reason === "last-file") hadLastFileWarning = true;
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
    if (!await hydrateLocalProjectTrash()) {
      postMarsMessage("[error] Failed to save to browser storage.");
      return;
    }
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

    if (isOpenSelectedProject) resetProjectStateAfterDeletingOpenProject();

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

    const result = applyProjectMutation(rootPath, project => projectFiles.deleteEntries(project, { files: [filePath] }), {
      preferredActivePath: editor.getActiveFile()?.name || ""
    });
    if (!result?.ok) {
      if (result?.reason === "last-file") postMarsMessage("[warn] Keep at least one file in the project.");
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

  const result = applyProjectMutation(rootPath, project => projectFiles.deleteEntries(project, { folders: [folderPath] }), {
    preferredActivePath: editor.getActiveFile()?.name || ""
  });
  if (!result?.ok) {
    if (result?.reason === "last-file") postMarsMessage("[warn] Keep at least one file in the project.");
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
  if (!text) return text;
  const translated = translateText(text);
  if (translated !== text) return translated;
  const i18nApi = typeof getI18nApi === "function" ? getI18nApi() : globalThis.WebMarsI18n;
  const lang = typeof i18nApi?.getLanguage === "function" ? i18nApi.getLanguage() : "";
  const miniC = globalThis.WebMarsMiniCDiagnosticsI18n;
  return typeof miniC?.translate === "function" ? miniC.translate(text, lang) : text;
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

function clearInputPauseState() {
  runPausedForInput = false;
  resumeRunAfterInput = false;
}

function markPausedForInput(autoResume = false) {
  resetRunScheduling();
  runPausedForInput = true;
  resumeRunAfterInput = autoResume === true;
  syncSnapshot(engine.getSnapshot(), {
    force: true,
    focusDataAddress: runPendingMemoryWriteAddress
  });
  runPendingMemoryWriteAddress = null;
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
  runPendingMemoryWriteAddress = null;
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

const { unlockMidiAudio, playMidiTone } = moduleRegistry.midiAudio.createMidiAudio({
  getAudioContextConstructor: () => window.AudioContext || window.webkitAudioContext
});
function shouldForceRunInputPopup() {
  if (!refs.messages?.runInput) return false;
  const msgsWin = refs.windows?.messages;
  if (msgsWin && (msgsWin.classList.contains("window-hidden") || msgsWin.classList.contains("window-minimized"))) {
    return true;
  }
  return Boolean(
    document.querySelector(".desktop-window.window-maximized:not(.window-hidden):not(.window-minimized):not(.dialog-window)")
  );
}

const {
  hooks: runtimeIoHooks, flushRunOutputMessages, hasPopupRequest: hasRunPopupRequest,
  discardPendingRequests: discardRunRequests
} = moduleRegistry.runtimeIo.createRuntimeIo({
  messagesPane, translateText, runDialogPrompt, runDialogConfirm, postRunRaw,
  onInputReady: tryResumeRunAfterInput, playMidiTone,
  shouldForcePopup: shouldForceRunInputPopup
});
engine.setRuntimeHooks(runtimeIoHooks);

function discardRunInput() {
  clearInputPauseState();
  discardRunRequests();
  messagesPane.clearInputRequest({ discardQueued: true });
}

messagesPane.setInputSubmittedHandler(() => {
  if (!hasRunPopupRequest()) tryResumeRunAfterInput();
});

function applyUiPreferences(nextPreferences) {
  applyThemePreference(nextPreferences.theme);
  refs.root.classList.toggle("hide-labels-window", !nextPreferences.showLabelsWindow);
  refs.root.classList.toggle("split-messages-runio", nextPreferences.splitMessagesRunIo === true);
  refs.benchmarks?.group?.classList.toggle(
    "benchmark-panel-hidden",
    nextPreferences.showBenchmarkPanel !== true
  );
  syncMiniBarSubscription(nextPreferences.showBenchmarkPanel === true);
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
  const fullLabel = formatRunSpeedLabel(index);
  refs.controls.runSpeedLabel.textContent = isMobileRunSpeedDropdownVisible()
    ? translateText("Run speed")
    : fullLabel;
  refs.controls.runSpeedLabel.title = fullLabel;
  syncMobileRunSpeedSelect(index);
  updateNoInteractionUiMode();
}

function applyWorkerFinalState(payload) {
  if (!payload || !engine) return;
  if (payload.registers instanceof Int32Array) {
    for (let i = 0; i < Math.min(engine.registers.length, payload.registers.length); i += 1) {
      engine.registers[i] = payload.registers[i] | 0;
    }
    if (engine.registers.length > 0) engine.registers[0] = 0;
  }
  if (Number.isFinite(payload.pc)) engine.pc = payload.pc >>> 0;
  if (Number.isFinite(payload.steps)) engine.steps = payload.steps;
  if (typeof payload.halted === "boolean") engine.halted = payload.halted;
  if (payload.lastMemoryWriteAddress != null) engine.lastMemoryWriteAddress = payload.lastMemoryWriteAddress >>> 0;
  if (payload.memoryDelta instanceof Uint32Array) {
    engine.memoryWords?.clear?.();
    engine.memoryBytes?.clear?.();
    engine._memPages?.clear?.();
    if (Array.isArray(engine._dirtyMemPages)) engine._dirtyMemPages.length = 0;
    const pairs = payload.memoryDelta;
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const addr = pairs[i] >>> 0;
      const word = pairs[i + 1] | 0;
      if (word !== 0) {
        engine.memoryWords?.set(addr, word);
        if (engine.memoryBytes) {
          const b0 = word & 0xff;
          const b1 = (word >>> 8) & 0xff;
          const b2 = (word >>> 16) & 0xff;
          const b3 = (word >>> 24) & 0xff;
          if (b0 !== 0) engine.memoryBytes.set(addr, b0);
          if (b1 !== 0) engine.memoryBytes.set((addr + 1) >>> 0, b1);
          if (b2 !== 0) engine.memoryBytes.set((addr + 2) >>> 0, b2);
          if (b3 !== 0) engine.memoryBytes.set((addr + 3) >>> 0, b3);
        }
      }
    }
  }
  if (payload.extraState) {
    const extra = payload.extraState;
    if (Number.isFinite(extra.heapPointer)) engine.heapPointer = extra.heapPointer >>> 0;
    if (Number.isFinite(extra.fpuControlStatus)) engine.fpuControlStatus = extra.fpuControlStatus | 0;
    if (extra.cop0 instanceof Int32Array && engine.cop0Registers) {
      engine.cop0Registers.set(extra.cop0.subarray(0, engine.cop0Registers.length));
    }
    if (extra.cop1 instanceof Int32Array && engine.cop1Registers) {
      engine.cop1Registers.set(extra.cop1.subarray(0, engine.cop1Registers.length));
    }
    if (extra.fpuFlags instanceof Uint8Array && engine.fpuConditionFlags) {
      engine.fpuConditionFlags.set(extra.fpuFlags.subarray(0, engine.fpuConditionFlags.length));
    }
  }
  if (payload.perfCounters) {
    engine._perfInstructions = payload.perfCounters.instructions || 0;
    engine._perfCompiledSteps = payload.perfCounters.compiledSteps || 0;
    engine._perfMemReads = payload.perfCounters.memReads || 0;
    engine._perfMemWrites = payload.perfCounters.memWrites || 0;
    engine._perfBytesRead = payload.perfCounters.bytesRead || 0;
    engine._perfBytesWritten = payload.perfCounters.bytesWritten || 0;
    engine._perfSyscalls = payload.perfCounters.syscalls || 0;
    latestWorkerPerfCounters = null;
  }
}

function tryStartWorkerRun(snapshot) {
  if (runtimeSettings.systemMode === true || engine.system?.isAnyActive?.()) return false;
  if (!computeWorkerClient || !computeWorkerClient.isAvailable?.()) return false;
  if (getRunSpeedIndex() !== 40) return false; // only max speed (no interaction)
  if ((Number(snapshot?.steps) || 0) !== 0) return false; // fresh run from assembled state
  if (typeof toolManager.hasRuntimeEventConsumers === "function" && toolManager.hasRuntimeEventConsumers()) return false;
  const memObsCount = engine.memoryAccessObservers?.size || 0;
  let ttyTool = null;
  let ttyMmioBase = null;
  if (memObsCount > 0) {
    // Allow background Worker execution when TTY ANSI Terminal is the sole memory observer.
    if (memObsCount !== 1 || typeof toolManager.getInstance !== "function") return false;
    const candidate = toolManager.getInstance("tty-ansi-terminal");
    if (!candidate?.isConnected?.() || typeof candidate.writeTerminalBytes !== "function" || typeof candidate.attachWorkerBridge !== "function") {
      return false;
    }
    ttyTool = candidate;
    ttyMmioBase = typeof candidate.mmioBase === "function" ? (candidate.mmioBase() >>> 0) : (engine.memoryMap?.mmioBase >>> 0);
  }
  const ctx = buildLastSuccessfulAssemblyContext();
  if (!ctx || typeof ctx.source !== "string") return false;
  const bpList = engine.breakpoints instanceof Set ? Array.from(engine.breakpoints) : [];
  const session = computeWorkerClient.startRun({
    source: ctx.source,
    assembleOptions: {
      sourceName: ctx.sourceName,
      includeMap: ctx.includeMap,
      programArgumentsEnabled: runtimeSettings.programArguments,
      programArguments: runtimeSettings.programArgumentsLine
    },
    settings: { ...runtimeSettings },
    memoryMap: { ...engine.memoryMap },
    breakpoints: bpList,
    ttyMmioBase,
    sliceMs: 8,
    emitIntervalMs: ttyTool ? 16 : 33,
    chunkSteps: 4096
  }, {
    onProgress(data) {
      if (workerRunSession !== session) return;
      if (data.runIo) messagesPane.postRun(data.runIo, { translate: false });
      if (ttyTool && data.txBytes?.length) ttyTool.writeTerminalBytes(data.txBytes);
      if (data.perfCounters) latestWorkerPerfCounters = data.perfCounters;
      if (data.lastMemoryWriteAddress != null) runPendingMemoryWriteAddress = data.lastMemoryWriteAddress >>> 0;
    },
    onEnd(data) {
      if (workerRunSession !== session) return;
      workerRunSession = null;
      if (workerTtyDetach) { workerTtyDetach(); workerTtyDetach = null; }
      latestWorkerPerfCounters = null;
      if (data.runIo) messagesPane.postRun(data.runIo, { translate: false });
      if (ttyTool && data.txBytes?.length) ttyTool.writeTerminalBytes(data.txBytes);
      applyWorkerFinalState(data);
      resetRunScheduling();
      clearInputPauseState();
      if (data.reason === "input") {
        // Hand off seamlessly to the main thread right at the blocking syscall PC
        // so popup/inline Run I/O dialogs work identically to synchronous execution.
        runActive = true;
        runStopRequested = false;
        runLastTickAt = performance.now();
        runStepCarry = 0;
        runLoopTick();
        return;
      }
      syncSnapshot(engine.getSnapshot(), { force: true, focusDataAddress: runPendingMemoryWriteAddress });
      runPendingMemoryWriteAddress = null;
      if (data.reason === "user") {
        postMarsSystemLine("{action}: execution terminated by user.", { action: translateText("Go") });
        messagesPane.selectMarsTab?.();
      } else if (data.reason === "paused") {
        postMarsSystemLine("{action}: execution paused by user: {name}", {
          action: translateText("Go"),
          name: getCurrentProgramName()
        });
        messagesPane.selectMarsTab?.();
      } else if (data.reason === "breakpoint") {
        postMarsSystemLine("{action}: execution paused at breakpoint: {name}", {
          action: translateText("Go"),
          name: getCurrentProgramName()
        });
        messagesPane.selectMarsTab?.();
      } else if (data.reason === "exception" || data.reason === "error") {
        postExecutionError(translateText("Go"), data.message, data.faultGroup, data.faultDetail);
      } else if (data.reason === "normal") {
        postExecutionSuccess(translateText("Go"), data.haltReason);
      }
      finishRunBenchmark(data.reason || "stopped", { haltReason: String(data.haltReason || "") });
    },
    onError(err) {
      if (workerRunSession !== session) return;
      workerRunSession = null;
      if (workerTtyDetach) { workerTtyDetach(); workerTtyDetach = null; }
      latestWorkerPerfCounters = null;
      if (runActive) {
        // Fall back smoothly to main-thread execution on worker failure.
        window.console?.warn?.("[mars-web] Worker run failed, falling back to main thread:", err?.message);
        runLoopTick();
      }
    }
  });
  if (!session) return false;
  workerRunSession = session;
  if (ttyTool) {
    workerTtyDetach = ttyTool.attachWorkerBridge((bytes) => session.sendInput(bytes));
  }
  return true;
}

function resetRunScheduling() {
  if (typeof workerRunSession !== "undefined" && workerRunSession) {
    const active = workerRunSession;
    workerRunSession = null;
    if (typeof workerTtyDetach !== "undefined" && workerTtyDetach) { workerTtyDetach(); workerTtyDetach = null; }
    if (typeof latestWorkerPerfCounters !== "undefined") latestWorkerPerfCounters = null;
    active.stop({ discardState: true });
  }
  clearRunTimer();
  runActive = false;
  runStopRequested = false;
  runLastTickAt = 0;
  runStepCarry = 0;
  runLastUiSyncAt = 0;
}

function setAssemblyTag(kind, text) {
  const tag = refs.status.assemblyTag;
  tag.classList.remove("ok", "warn", "error");
  tag.classList.add(kind);
  tag.textContent = translateText(text);
}

let actionStatusTimer = null;
function announceActionStatus(message) {
  const node = refs.status?.actionStatus;
  if (!node) return;
  const text = String(message || "").trim();
  if (!text) return;
  if (actionStatusTimer !== null) {
    window.clearTimeout(actionStatusTimer);
    actionStatusTimer = null;
  }
  const apply = () => {
    node.textContent = text;
    node.classList.add("visible");
    actionStatusTimer = window.setTimeout(() => {
      node.classList.remove("visible");
      actionStatusTimer = null;
    }, 1800);
  };
  if (node.textContent === text && typeof window.requestAnimationFrame === "function") {
    node.textContent = "";
    window.requestAnimationFrame(apply);
    return;
  }
  apply();
}

function formatCompilerProfileLabel(subset) {
  const raw = subset ?? (store.getState().preferences || preferences)?.miniCSubset ?? "C99";
  const token = normalizeMiniCSubsetPreferenceToken(raw);
  if (token === "C99") return "C99";
  if (token.startsWith("C1")) return "C1";
  if (token.startsWith("C0")) return "C0";
  return token || "C99";
}

function syncButtons(snapshot) {
  const assembled = snapshot?.assembled === true;
  const halted = snapshot?.halted === true;
  const hasProgramRows = snapshotHasProgramRows(snapshot);
  const runBusy = runActive || runPausedForInput;
  const canExecute = assembled && hasProgramRows && !halted;
  const canBackstep = hasAvailableBackstep(snapshot);
  const actionState = getActiveFileActionState();

  const currentPrefs = store.getState().preferences || preferences;
  const activeCProfile = formatCompilerProfileLabel(currentPrefs.miniCSubset || "C99");
  refs.buttons.assemble.disabled = runBusy || !actionState.canAssemble;
  refs.buttons.assemble.title = `${translateText(actionState.canAssemble
    ? "Assemble active assembly source."
    : "Open an assembly source (.s, .asm, .mips) to assemble.")} (F3)`;
  if (refs.buttons.compileC0) {
    refs.buttons.compileC0.disabled = runBusy || !actionState.canCompile;
    refs.buttons.compileC0.title = `${translateText(actionState.canCompile
      ? "Compile active {profile} source."
      : "Open a .c or .c0 source file to compile.", { profile: activeCProfile })} (F4)`;
  }
  refs.buttons.reset.disabled = runBusy || !assembled;
  refs.buttons.reset.title = `${translateText("Reset MIPS memory and registers")} (F12)`;
  refs.buttons.go.disabled = runBusy || !canExecute;
  refs.buttons.go.title = `${translateText("Run the current program")} (F5)`;
  refs.buttons.step.disabled = runBusy || !canExecute;
  refs.buttons.step.title = `${translateText("Run one step at a time")} (F7)`;
  refs.buttons.backstep.disabled = runBusy || !canBackstep;
  refs.buttons.backstep.title = `${translateText("Undo the last step")} (F8)`;
  refs.buttons.pause.disabled = !runActive;
  refs.buttons.pause.title = `${translateText("Pause the currently running program")} (F9)`;
  refs.buttons.stop.disabled = !(runActive || runPausedForInput);
  refs.buttons.stop.title = `${translateText("Stop the currently running program")} (F11)`;
  if (refs.buttons.undo) {
    refs.buttons.undo.disabled = runBusy;
    refs.buttons.undo.title = `${refs.buttons.undo.textContent.trim() || translateText("Undo")} (Ctrl+Z)`;
  }
  if (refs.buttons.redo) {
    refs.buttons.redo.disabled = runBusy;
    refs.buttons.redo.title = `${refs.buttons.redo.textContent.trim() || translateText("Redo")} (Ctrl+Y)`;
  }
  if (refs.buttons.newFile) refs.buttons.newFile.title = `${refs.buttons.newFile.textContent.trim() || translateText("New")} (Ctrl+N)`;
  if (refs.buttons.open) refs.buttons.open.title = `${refs.buttons.open.textContent.trim() || translateText("Open")} (Ctrl+O)`;
  if (refs.buttons.save) refs.buttons.save.title = `${refs.buttons.save.textContent.trim() || translateText("Save")} (Ctrl+S)`;
  syncToolbarRovingTabStop?.();
}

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

function syncSnapshotControls(snapshot) {
  syncBackstepEstimateFromSnapshot(snapshot);
  syncButtons(snapshot);
  lastControlSyncDebug = {
    source: "syncSnapshot",
    steps: Number(snapshot?.steps) || 0,
    backstepDepth: Number(snapshot?.backstepDepth) || 0,
    canBackstep: hasAvailableBackstep(snapshot)
  };
  updateNoInteractionUiMode();
}

function renderSnapshotStatus(snapshot, diff, { displayAddressesHex, suppressPulse }) {
  refs.status.runtimePc.textContent = translateText("PC: {pc}", {
    pc: formatRuntimeAddress(snapshot.pc, snapshot.pcHex, displayAddressesHex)
  });
  refs.status.runtimeSteps.textContent = translateText("steps: {steps}", { steps: snapshot.steps });

  if (!snapshot.assembled) setAssemblyTag("warn", "not assembled");
  else if (snapshot.errors.length) setAssemblyTag("error", "assembly errors");
  else if (snapshot.warnings.length) setAssemblyTag("warn", "assembled with warnings");
  else if (snapshot.halted) setAssemblyTag("warn", "program halted");
  else setAssemblyTag("ok", "assembled");

  if (!suppressPulse) {
    if (snapshot.textRows.some((row) => row.isCurrent) || diff.changedDataAddresses.size) {
      windowManager.pulse("window-main");
    }
    if (diff.changedRegisters.size) windowManager.pulse("window-registers");
  }
}

const marsDiagnosticLocations = new Map();
const MAX_MARS_DIAGNOSTIC_LOCATIONS = 500;

function recordMarsDiagnosticLocation(renderedText, fileName, line, column = 0) {
  const lineNumber = Number.isFinite(line) ? (line | 0) : 0;
  if (lineNumber <= 0) return;
  const location = {
    fileName: normalizeFilename(fileName || ""),
    line: lineNumber,
    column: Number.isFinite(column) && column > 0 ? (column | 0) : 0
  };
  const parts = String(renderedText || "").split(/\r?\n/);
  const keys = [];
  const first = parts.find(part => part.trim())?.trim();
  if (first) keys.push(first);
  parts.forEach(part => {
    const trimmed = part.trim();
    if (/^>\s*\d+\s*\|/.test(trimmed)) keys.push(trimmed);
  });
  for (const key of keys) {
    if (marsDiagnosticLocations.size >= MAX_MARS_DIAGNOSTIC_LOCATIONS) {
      const oldest = marsDiagnosticLocations.keys().next().value;
      if (oldest !== undefined) marsDiagnosticLocations.delete(oldest);
    }
    marsDiagnosticLocations.set(key, location);
  }
}

function jumpToEditorLine(fileName, line, column = 0) {
  const targetLine = Number.isFinite(line) ? (line | 0) : 0;
  if (targetLine <= 0 || !refs.editor) return false;
  if (fileName) {
    const wanted = normalizeFilename(fileName).toLowerCase();
    const match = editor.getFiles().find((file) => {
      const candidate = normalizeFilename(file.name || "").toLowerCase();
      return candidate === wanted || candidate.endsWith(`/${wanted}`);
    });
    if (match && match.id !== editor.getActiveFile()?.id) editor.activateFile(match.id);
  }
  modeController.setMode("editor");
  const source = String(refs.editor.value ?? store.getState().sourceCode ?? "");
  const lines = source.split("\n");
  const clamped = Math.max(1, Math.min(lines.length, targetLine));
  let start = 0;
  for (let index = 0; index < clamped - 1; index += 1) start += lines[index].length + 1;
  const lineText = lines[clamped - 1] || "";
  const end = start + lineText.length;
  refs.editor.focus();
  if (column > 0 && column <= lineText.length + 1) {
    const colStart = start + column - 1;
    refs.editor.setSelectionRange(colStart, end);
  } else {
    refs.editor.setSelectionRange(start, end);
  }
  const lineHeight = Number.parseFloat(getComputedStyle(refs.editor).lineHeight) || 18;
  refs.editor.scrollTop = Math.max(0, (clamped - 4) * lineHeight);
  return true;
}

function jumpFromMarsMessagesField() {
  const field = refs.messages.mars;
  if (!field || !marsDiagnosticLocations.size) return false;
  const text = String(field.value || "");
  if (!text) return false;
  const pos = Math.max(0, Math.min(text.length, Number(field.selectionStart) || 0));
  const lineStart = text.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
  const nextBreak = text.indexOf("\n", pos);
  const lineEnd = nextBreak < 0 ? text.length : nextBreak;
  const clicked = text.slice(lineStart, lineEnd).trim();
  const location = marsDiagnosticLocations.get(clicked);
  if (!location) return false;
  return jumpToEditorLine(location.fileName, location.line, location.column);
}

refs.messages.clearMars?.addEventListener("click", () => {
  marsDiagnosticLocations.clear();
  announceActionStatus(translateText("Mars Messages cleared."));
});
refs.messages.clearRun?.addEventListener("click", () => {
  announceActionStatus(translateText("Run I/O cleared."));
});
refs.messages.mars?.addEventListener("click", () => {
  if (refs.messages.mars.selectionStart === refs.messages.mars.selectionEnd) {
    jumpFromMarsMessagesField();
  }
});
refs.messages.mars?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && jumpFromMarsMessagesField()) event.preventDefault();
});

function reportDiagnostics(result, assemblyContext = null) {
  const fallbackFileName = normalizeFilename(assemblyContext?.activeFile?.name || assemblyContext?.sourceName || "");
  if (result.errors?.length) {
    result.errors.forEach((e) => {
      const rendered = formatDiagnosticMessage("error", e, fallbackFileName);
      const details = extractDiagnosticDetails(e?.message);
      recordMarsDiagnosticLocation(rendered, details.fileName || fallbackFileName, e?.line, e?.column);
      postMarsRaw("{message}\n", { message: rendered });
    });
  }
  if (result.warnings?.length) {
    result.warnings.forEach((w) => {
      const rendered = formatDiagnosticMessage("warning", w, fallbackFileName);
      const details = extractDiagnosticDetails(w?.message);
      recordMarsDiagnosticLocation(rendered, details.fileName || fallbackFileName, w?.line, w?.column);
      postMarsRaw("{message}\n", { message: rendered });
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
  runtimeSettings.systemMode = Boolean(nextPreferences.systemMode);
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
  if (memoryChanged) resetSnapshotBaseline();
  if (projectState && typeof projectState === "object") {
    projectState.settings = { ...nextPreferences };
    scheduleProjectPersist({ syncFromEditor: false });
  }
  syncSnapshot(engine.getSnapshot());
}
function stopRunLoop() {
  resetRunScheduling();
  discardRunInput();
  syncSnapshot(engine.getSnapshot(), { focusDataAddress: runPendingMemoryWriteAddress });
  runPendingMemoryWriteAddress = null;
  finishRunBenchmark("interrupted");
}

function resetProjectExecution() {
  miniCCompileRequestId += 1;
  miniCCompileInProgress = false;
  resetRunScheduling();
  discardRunInput();
  finishRunBenchmark("interrupted");
  engine.reset();
  runPendingMemoryWriteAddress = null;
  backstepDepthEstimate = 0;
  lastSuccessfulAssemblyContext = null;
  lastLoadedElf = null;
  lastSuccessfulAssemblySelection = { fileId: "", sourceName: "" };
  resetSnapshotBaseline();
  syncSnapshot(engine.getSnapshot(), { force: true });
}

function terminateRunByUser() {
  const wasExecuting = runActive || runPausedForInput;
  resetRunScheduling();
  discardRunInput();

  const result = engine.stop();
  if (result?.ok && wasExecuting) window.WebMarsUsage?.track("run_stopped");
  const snapshot = resolveStableRuntimeSnapshot(result?.snapshot);
  syncSnapshot(snapshot, {
    force: true,
    focusDataAddress: runPendingMemoryWriteAddress
  });
  runPendingMemoryWriteAddress = null;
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

  let runOutputMessages = null;
  let waitingForInput = false;
  let deferredDelayMs = 0;
  // This estimate is consumed at UI sync points, so accumulate updates across
  // the tick instead of reparsing the backstep setting for every instruction.
  let deferredBackstepEstimateIncrements = 0;
  let stopReason = "";
  let lastStepResult = null;
  const runtimeEventTraceEnabled = typeof toolManager.hasRuntimeEventConsumers === "function"
    && toolManager.hasRuntimeEventConsumers();
  const toolTraceEnabled = runtimeEventTraceEnabled;
  let toolRuntimeEvents = null;
  {
    const measureVm = typeof taskMonitor !== "undefined" && taskMonitor.isActive();
    const loopStart = performance.now();
    const loopUiStart = measureVm && typeof runLoopUiTimeTotal === "number" ? runLoopUiTimeTotal : 0;
    const interactionActive = typeof document !== "undefined"
      && document.body?.classList?.contains("window-interaction-active") === true;
    const baseTimeBudgetMs = interactive ? RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE : RUN_LOOP_TIME_BUDGET_MS_FAST;
    const timeBudgetMs = interactionActive ? Math.min(2, baseTimeBudgetMs) : baseTimeBudgetMs;
    const cooperativeCheckInterval = interactive
      ? RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE
      : RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST;
    let stepsUntilCooperativeCheck = cooperativeCheckInterval;
    let runClassicLoop = true;
    if (
      !interactive
      && !runtimeEventTraceEnabled
      && speed === RUN_SPEED_UNLIMITED
      && !runStopRequested
      && typeof engine.runFastSlice === "function"
    ) {
      const fastSlice = engine.runFastSlice(timeBudgetMs, () => performance.now(), RUN_LOOP_MAX_BATCH_UNLIMITED);
      if (fastSlice && (fastSlice.executed > 0 || fastSlice.stopped)) {
        if (fastSlice.executed > 0) {
          benchmarkExecutedInstructions += fastSlice.executed;
          deferredBackstepEstimateIncrements += fastSlice.executed;
        }
        if (fastSlice.lastMemoryWriteAddress != null) {
          runPendingMemoryWriteAddress = fastSlice.lastMemoryWriteAddress >>> 0;
        }
        if (fastSlice.lastResult) lastStepResult = fastSlice.lastResult;
        if (fastSlice.stopped || fastSlice.lastResult?.done) {
          stopReason = fastSlice.lastResult?.exception ? "exception" : "normal";
          runStopRequested = true;
          runClassicLoop = false;
        } else if ((performance.now() - loopStart) >= timeBudgetMs) {
          runClassicLoop = false;
        }
      }
    }

    if (runClassicLoop) for (let i = 0; i < stepBudget; i += 1) {
      if (runStopRequested) {
        stopReason = "user";
        break;
      }

      let result;
      if (runtimeEventTraceEnabled) {
        result = engine.step(RUN_STEP_OPTIONS_TRACED);
        if (result?.runtimeEvent) (toolRuntimeEvents ??= []).push(result.runtimeEvent);
      } else {
        result = engine.step(RUN_STEP_OPTIONS_PLAIN);
      }
      lastStepResult = result;
      // The engine's marker is per instruction, while interactive snapshots are batched.
      const memoryWriteAddress = engine.lastMemoryWriteAddress;
      if (memoryWriteAddress != null) runPendingMemoryWriteAddress = memoryWriteAddress >>> 0;
      if (!result.ok) {
        postExecutionError(translateText("Go"), result.message, result.faultGroup, result.faultDetail);
        stopReason = "error";
        runStopRequested = true;
        break;
      }
      if (result.runIo && result.message) {
        (runOutputMessages ??= []).push({ text: result.message, translate: false });
      }

      if (result.waitingForInput) {
        waitingForInput = true;
        break;
      }

      if (!result.stoppedOnBreakpoint) benchmarkExecutedInstructions += 1;

      deferredBackstepEstimateIncrements += 1;

      if (interactive) {
        const nowSync = performance.now();
        const shouldSyncNow =
          result.done
          || result.stoppedOnBreakpoint
          || result.waitingForInput
          || ((nowSync - runLastUiSyncAt) >= RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE);
        if (shouldSyncNow) {
          if (deferredBackstepEstimateIncrements > 0) {
            incrementBackstepEstimate(deferredBackstepEstimateIncrements);
            deferredBackstepEstimateIncrements = 0;
          }
          syncSnapshot(engine.getSnapshot({
            includeTextRows: false,
            includeLabels: false,
            shareMemoryWords: true,
            includeDataRows: false
          }), {
            fastMode: true,
            incrementalRuntime: true,
            suppressPulse: true,
            skipToolSync: toolTraceEnabled,
            focusDataAddress: runPendingMemoryWriteAddress
          });
          runPendingMemoryWriteAddress = null;
          runLastUiSyncAt = performance.now();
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

      stepsUntilCooperativeCheck -= 1;
      if (stepsUntilCooperativeCheck === 0) {
        stepsUntilCooperativeCheck = cooperativeCheckInterval;
        if ((performance.now() - loopStart) >= timeBudgetMs) {
          break;
        }
      }
    }
    if (measureVm) {
      const uiDelta = typeof runLoopUiTimeTotal === "number" ? Math.max(0, runLoopUiTimeTotal - loopUiStart) : 0;
      taskMonitor.addTime("vm", Math.max(0, (performance.now() - loopStart) - uiDelta), benchmarkExecutedInstructions);
    }
  }

  if (deferredBackstepEstimateIncrements > 0) {
    incrementBackstepEstimate(deferredBackstepEstimateIncrements);
    deferredBackstepEstimateIncrements = 0;
  }

  if (toolRuntimeEvents?.length && typeof toolManager.onRuntimeEventBatch === "function") {
    // Only truthy runtimeEvent values are appended above; let the manager reuse this array.
    const measureTools = typeof taskMonitor !== "undefined" && taskMonitor.isActive();
    const toolsStartedAt = measureTools ? performance.now() : 0;
    toolManager.onRuntimeEventBatch(toolRuntimeEvents, true);
    if (measureTools) {
      taskMonitor.addTime("tools", performance.now() - toolsStartedAt, toolRuntimeEvents.length);
    }
  }
  flushRunOutputMessages(runOutputMessages);

  if (waitingForInput) {
    window.WebMarsUsage?.track("feature_use", "input_wait");
    markPausedForInput(true);
    if (!hasRunPopupRequest()) messagesPane.focusRunInput();
    addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, benchmarkExecutedInstructions);
    finishRunBenchmark("input");
    return;
  }

  if (runStopRequested) {
    resetRunScheduling();
    clearInputPauseState();
    syncSnapshot(engine.getSnapshot(), {
      force: true,
      focusDataAddress: runPendingMemoryWriteAddress
    });
    runPendingMemoryWriteAddress = null;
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
    const syncInterval = (toolManager.hasSnapshotConsumers?.() === true)
      ? 33
      : RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION;
    if ((nowSync - runLastUiSyncAt) >= syncInterval) {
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
        skipToolSync: toolTraceEnabled,
        focusDataAddress: runPendingMemoryWriteAddress
      });
      runLastUiSyncAt = performance.now();
    }
  }
  addRunBenchmarkCpu(performance.now() - benchmarkTickStartedAt, benchmarkExecutedInstructions);
  const interactionActiveNow = typeof document !== "undefined"
    && document.body?.classList?.contains("window-interaction-active") === true;
  if (deferredDelayMs > 0) {
    runLoopTick.burstStartAt = 0;
    // A blocking syscall pause is not execution time. Exclude it from the next
    // tick's elapsed interval so the speed controller does not burst through
    // the steps that would have accrued while the program was asleep.
    if (runLastTickAt > 0) runLastTickAt += deferredDelayMs;
    scheduleRunLoop(interactionActiveNow ? Math.max(16, deferredDelayMs) : deferredDelayMs);
  } else if (interactionActiveNow) {
    runLoopTick.burstStartAt = 0;
    // While the user drags or resizes a window, yield one frame so pointer
    // updates and painting stay responsive even at max execution speed.
    scheduleRunLoop(16, false);
  } else if (speed === RUN_SPEED_UNLIMITED) {
    const burstNow = performance.now();
    if (!(runLoopTick.burstStartAt > 0)) runLoopTick.burstStartAt = burstNow;
    if ((burstNow - runLoopTick.burstStartAt) >= 10) {
      runLoopTick.burstStartAt = 0;
      scheduleRunLoop(0, false);
    } else {
      scheduleRunLoop(0, true);
    }
  } else {
    runLoopTick.burstStartAt = 0;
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
  mars: "MARS 4.5 (Classic)",
  light: "Light",
  "solarized-light": "Solarized (Light)",
  dark: "Dark",
  dracula: "Dracula (Dark)",
  "gruvbox-dark": "Gruvbox (Dark)",
  "antigravity-dark": "Antigravity (Dark)"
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

async function openMiniCCompilerPreferencesPanel() {
  const current = store.getState().preferences || preferences;
  const currentSubsetToken = normalizeMiniCSubsetPreferenceToken(current.miniCSubset || "C99");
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
              { value: "C0-S0", label: translateText("C0-S0 (expressions and control flow)") },
              { value: "C0-S1", label: translateText("C0-S1 (S0 + dialogs/files/includes)") },
              { value: "C0-S2", label: translateText("C0-S2 (loop control profile)") },
              { value: "C0-S3", label: translateText("C0-S3 (array-centric profile)") },
              { value: "C0-S4", label: translateText("C0-S4 (full academic C0 layer)") },
              { value: "C1-NATIVE", label: translateText("C1/native (byte-addressed char*, argv, native string helpers)") },
              { value: "C99", label: translateText("C99 (ISO C99 — default)") }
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
  const nextSubset = normalizeMiniCSubsetPreferenceToken(values.miniCSubset || "C99");
  updatePreferencesPatch({
    miniCTargetAbi: nextTargetAbi,
    miniCSubset: nextSubset,
    miniCOpenOutputWindow: parseBooleanPreferenceToken(values.miniCOpenOutputWindow, current.miniCOpenOutputWindow !== false),
    miniCEmitScaffoldingComments: parseBooleanPreferenceToken(values.miniCEmitScaffoldingComments, current.miniCEmitScaffoldingComments !== false)
  }, "Mini-C compiler preferences updated.");
}

const exampleCatalog = moduleRegistry.createExampleCatalog({
  loadStartupTextResource, loadTextResource, getAvailableLanguages, stripComment, translateText,
  getLanguage: () => getI18nApi()?.getLanguage?.() || preferences.language,
  getFallbackLanguage: () => getI18nApi()?.getFallbackLanguage?.(),
  publicLibrary: publicLibraryModule
});

function getExampleDisplayLabel(example) {
  const title = translateText(example.label || example.id);
  return example.minSubset ? `${title} · ${example.minSubset}` : title;
}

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

function prepareImportedProject(project) {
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

async function readSourceFileFromDisk(file, maxBytes = ONLINE_SOURCE_MAX_BYTES) {
  const sourceName = normalizeDiskImportPath(file?.name, "untitled");
  if (!isSupportedProjectFilePath(sourceName)) {
    return {
      ok: false,
      reason: "unsupported",
      path: sourceName
    };
  }
  if (Number.isFinite(file?.size) && file.size > maxBytes) {
    return { ok: false, reason: "too-large", path: sourceName };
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
  const bytes = measureStoredSourceBytes(content);
  if (bytes > maxBytes) {
    return { ok: false, reason: "too-large", path: sourceName };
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
    source: content,
    bytes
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
  const sources = new Map(files.map(file => [file.name, file]));
  if (projectIsOpen() && active.projectOwned !== false) {
    for (const file of collectProjectFilesFromEditor({ editorFiles: files })) {
      const open = sources.get(file.path);
      if (!open || open.projectOwned === false) {
        sources.set(file.path, { ...file, name: file.path, projectOwned: true });
      }
    }
  }
  const activeDirectory = getDirectoryName(active.name);
  const assemblyFiles = runtimeSettings.assembleAll
    ? [...sources.values()].filter((file) => (
        isAssemblySourceFile(file?.name || "")
        && getDirectoryName(file.name) === activeDirectory
      ))
    : [active];
  if (!assemblyFiles.length) return null;
  const includeMap = new Map(Array.from(sources, ([name, file]) => [name, file.source]));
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
  discardRunRequests();
  const result = benchmarkCollector.measure("assemble", () => taskMonitor.measure("assemble", () => measureUsageOperation("assemble", () => engine.assemble(assemblyContext.source, {
    sourceName: assemblyContext.sourceName,
    includeMap: assemblyContext.includeMap,
    programArgumentsEnabled: runtimeSettings.programArguments,
    programArguments: runtimeSettings.programArgumentsLine
  })), 1), {
    trigger: String(trigger || "assemble"),
    sourceName: String(assemblyContext.sourceName || ""),
    sourceCharacters: String(assemblyContext.source || "").length,
    fileCount: Number(assemblyContext.fileCount) || 1
  });
  if (result?.ok) taskMonitor.resetCountersBaseline();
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
    postMarsMessage("[mini-c] Auto-assemble skipped for {profile} source. Use Compile {profile}.", {
      profile: formatCompilerProfileLabel()
    });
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

function isBuildProjectFile(fileName = "") {
  const clean = String(fileName || "").replace(/\\/g, "/").trim();
  const base = clean.split("/").pop() || "";
  return /^(?:Makefile|Kconfig|defconfig|\.config)(?:_\d+)?$/.test(base)
    || base.toLowerCase().endsWith(".ld");
}

function collectWorkspaceVirtualFiles() {
  const files = {};
  const list = Array.isArray(editor.getFiles?.()) ? editor.getFiles() : [];
  const makefileDirs = [];
  list.forEach((file) => {
    const rawPath = String(file?.name || "").replace(/\\/g, "/").replace(/^\.\//, "");
    if (!rawPath) return;
    files[rawPath] = String(file?.source ?? "");
    const parts = rawPath.split("/");
    if (/^Makefile(?:_\d+)?$/.test(parts[parts.length - 1])) {
      makefileDirs.push(parts.slice(0, -1).join("/"));
    }
  });
  if (!Object.prototype.hasOwnProperty.call(files, "Makefile") && makefileDirs.length) {
    // Prefer the Makefile belonging to the active file's project tree when
    // multiple OS projects are open side-by-side in the same workspace.
    const activePath = String(editor.getActiveFile?.()?.name || "").replace(/\\/g, "/").replace(/^\.\//, "");
    let chosenDir = makefileDirs[0];
    let bestLen = -1;
    for (const dir of makefileDirs) {
      if (!dir) continue;
      if ((activePath === dir || activePath.startsWith(`${dir}/`)) && dir.length > bestLen) {
        chosenDir = dir;
        bestLen = dir.length;
      }
    }
    const prefix = chosenDir ? `${chosenDir}/` : "";
    const scoped = {};
    Object.entries(files).forEach(([path, src]) => {
      const rel = (prefix && path.startsWith(prefix)) ? path.slice(prefix.length) : path;
      // Map deduplicated tab names (e.g. Makefile_1, Kconfig_1, defconfig_1, main_1.c)
      // back to canonical build names only when the canonical file is absent.
      const canonical = rel
        .replace(/^(Makefile|Kconfig|defconfig|\.config)_\d+$/, "$1")
        .replace(/^(.+)_\d+(\.(?:c|h|s|asm|ld))$/i, "$1$2");
      if (canonical !== rel && Object.prototype.hasOwnProperty.call(scoped, canonical)) {
        scoped[rel] = src;
      } else {
        scoped[canonical] = src;
      }
    });
    return scoped;
  }
  return files;
}

function getActiveFileActionState() {
  const activeFile = editor.getActiveFile() || null;
  const fileName = activeFile?.name || "";
  const classification = classifyWorkspaceFile(fileName);
  const isBuildProject = Boolean(activeFile && isBuildProjectFile(fileName));
  return {
    activeFile,
    classification,
    isBuildProject,
    canAssemble: Boolean(activeFile && (classification.isAssemblySource || isBuildProject)),
    canCompile: Boolean(activeFile && (classification.isCSource || isBuildProject)),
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

function reportMiniCCompileOutcome(ok, errors, failureStage) {
  window.WebMarsUsage?.track(ok ? "compile_success" : "compile_error");
  if (!ok) {
    const stage = failureStage || "internal";
    const semanticErrors = { MC_MISSING_ENTRY_POINT: "compile_entry_point", MC_SUBSET_MISMATCH: "compile_subset" };
    trackOperationErrors(stage === "semantic" && errors.length
      ? errors.map(error => semanticErrors[error.code] || "compile_semantic")
      : [`compile_${stage}`]);
  }
  window.WebMarsFeedback?.outcome("compile", ok ? null : errors.map(error => [error.line, error.message]));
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

const publicProjects = moduleRegistry.createPublicProjects({
  publicLibrary: publicLibraryModule, workspace: projectWorkspace,
  classifyProjectFileContent, resolveUniqueProjectName, translateText, textEncoder,
  maxProjectBytes: ONLINE_SOURCE_MAX_BYTES,
  getLanguage: () => exampleCatalog.currentLanguage(),
  getVersion: () => String(window.WebMarsAppVersion?.version || "")
});

function materializePublicProject(publication) {
  const project = publicProjects.createLocalCopy(publication);
  flushPendingLocalPersistence();
  if (!openProjectWorkspace(project, { applySettings: false, applyLayout: false })) {
    throw new Error(translateText("The public project could not be saved as a local copy."));
  }
  postMarsMessage("Opened public project '{name}' as an independent local copy.", { name: project.rootPath });
  return project;
}

async function previewPublicPublication(publication) {
  if (!publication || typeof publication !== "object") return false;
  const revision = Number(publication.revision || publication.latestRevision) || 1;
  const url = publicLibraryModule.buildPublicationUrl(publication.slug, publication.revision ?? null);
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
  return previewPublicPublication(await publicProjects.load(slug, revision));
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
  const route = publicProjects.parseLink(result.value);
  if (route?.kind === "foreign") {
    postMarsMessage("[warn] This public link belongs to another webMARS installation.");
    return false;
  }
  if (!route) {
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
  await exampleCatalog.ready;
  if (!exampleCatalog.entries.length) return false;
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
        value: exampleCatalog.entries[0].id,
        options: exampleCatalog.entries.map((example) => ({ value: example.id, label: getExampleDisplayLabel(example) }))
      }]
    }]
  }, { windowIdPrefix: "window-example-link", left: "195px", top: "110px", width: "610px", height: "320px" });
  if (!result?.ok) return false;
  return copyPublicUrl(publicLibraryModule.buildExampleUrl(result.value?.exampleId));
}

function publicationClassificationFields(publication = {}) {
  return [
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
    }
  ];
}

const publicationCloudMismatchMessage = "Select this installation's Cloud server to publish or manage publications.";

function isPublicationCloudSelected() {
  return cloudApiBase === publicLibraryModule.config.backMarsApiBase;
}

function requirePublicationCloud() {
  if (isPublicationCloudSelected()) return true;
  postMarsMessage("[warn] {message}", { message: translateText(publicationCloudMismatchMessage) });
  return false;
}

async function revalidatePublicationSession(isCurrentSession, requiresVerifiedEmail = true) {
  if (!isCurrentSession() || !isPublicationCloudSelected()) return false;
  const state = await refreshCloudSession({ silent: true });
  return state?.authenticated === true && isPublicationCloudSelected() && isCurrentSession()
    && isCloudAuthUser(cloudUser)
    && (!requiresVerifiedEmail || cloudUser?.emailVerified === true);
}

function capturePublicationProject() {
  const { id, rootPath } = projectState || {};
  return () => projectIsOpen() && projectState.id === id && isSameProjectRootPath(projectState.rootPath, rootPath);
}

async function publishActiveProject() {
  if (!ensureProjectOpenForAction("publishing the active project")) return false;
  if (!requirePublicationCloud()) return false;
  const isOriginalProject = capturePublicationProject();
  if (!await ensureCloudAuthenticated("publishing a public project")) return false;
  if (!requirePublicationCloud() || !isCloudAuthUser(cloudUser) || !isOriginalProject()) return false;
  const isCurrentSession = captureCloudAuthScope();
  if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog(isCurrentSession)) return false;
  if (!isCurrentSession() || !isOriginalProject()) return false;
  syncProjectFromEditor(true);
  flushPendingLocalPersistence();
  let publicProject;
  try {
    publicProject = publicProjects.serialize(projectState);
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
        ...publicationClassificationFields(),
        { name: "license", label: translateText("License"), type: "text", value: "CC BY 4.0" },
        { name: "unlisted", label: translateText("Unlisted (available only through its link)"), type: "checkbox", value: false }
      ]
    }]
  }, { windowIdPrefix: "window-public-publish", left: "185px", top: "65px", width: "620px", height: "560px" });
  if (!result?.ok) return false;
  const values = result.value || {};
  try {
    if (!await revalidatePublicationSession(isCurrentSession) || !isCurrentSession()) return false;
    const publication = await publicProjects.publish(values, publicProject);
    const latestUrl = publicLibraryModule.buildPublicationUrl(publication?.slug);
    const pinnedUrl = publicLibraryModule.buildPublicationUrl(publication?.slug, publication?.revision ?? 1);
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

async function editOwnPublication(publication, isCurrentSession) {
  if (!publication || !publication.slug) return false;
  if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog(isCurrentSession)) return false;
  if (!isCurrentSession()) return false;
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
        ...publicationClassificationFields(publication),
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
  if (!await revalidatePublicationSession(isCurrentSession) || !isCurrentSession()) return false;
  await publicProjects.update(publication, values);
  postMarsMessage("Publication '{slug}' updated.", { slug: publication.slug });
  return true;
}

async function manageOwnPublications() {
  if (!requirePublicationCloud()) return false;
  if (!await ensureCloudAuthenticated("managing public projects")) return false;
  if (!requirePublicationCloud()) return false;
  window.WebMarsProjectManager?.open?.("mine");
  return true;
}

async function performOwnPublicationAction({ publication, action, cloudScope }) {
  if (!requirePublicationCloud() || cloudScope !== projectManagerCloudScope
      || cloudAuthState !== "authenticated" || !isCloudAuthUser(cloudUser)) return false;
  const isCurrentSession = captureCloudAuthScope();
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
    if (action === "edit") return await editOwnPublication(publication, isCurrentSession);
    if (action === "archive") {
      if (publication.status === "archived") {
        postMarsMessage("[info] This publication is already archived. Use Edit details and visibility to restore it.");
        return false;
      }
      const confirmed = await requestConfirmDialog("Archive Publication", "Archive this publication? Revision links remain available and the public name stays reserved.", {
        confirmLabel: "Archive", cancelLabel: "Cancel"
      });
      if (!confirmed) return false;
      if (!await revalidatePublicationSession(isCurrentSession, false) || !isCurrentSession()) return false;
      await publicProjects.archive(publication.slug);
      postMarsMessage("Publication archived. Its public name remains reserved permanently.");
      return true;
    }
    if (action === "revision") {
      if (publication.status === "archived") {
        postMarsMessage("[warn] Restore this publication before adding a revision.");
        return false;
      }
      if (!ensureProjectOpenForAction("publishing a new revision")) return false;
      const isOriginalProject = capturePublicationProject();
      if (cloudUser?.emailVerified !== true && !await openCloudEmailVerificationDialog(isCurrentSession)) return false;
      if (!await revalidatePublicationSession(isCurrentSession) || !isCurrentSession() || !isOriginalProject()) return false;
      syncProjectFromEditor(true);
      const project = publicProjects.serialize(projectState);
      const revision = await publicProjects.addRevision(publication.slug, project);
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
    const variant = await exampleCatalog.load(example);
    const files = variant.files.map((file, index) => ({
      id: `example-copy-${Date.now()}-${index + 1}`,
      path: publicProjects.validatePath(file.logicalPath || file.name) || `example_${index + 1}.s`,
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
      await exampleCatalog.ready;
      const example = exampleCatalog.findById(route.id);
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
  const language = exampleCatalog.currentLanguage();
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
    await exampleCatalog.ready;
    return previewAndOpenStableExample(
      exampleCatalog.entries.find((example) => example.id === "lesson01-registers") || exampleCatalog.entries[0]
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

let htopWindow = null;
let htopModulePromise = null;
function openHtop() {
  const existing = moduleRegistry.htop;
  if (typeof existing?.createHtopWindow === "function") {
    openHtopWindow(existing);
    return true;
  }
  if (!htopModulePromise) {
    htopModulePromise = window.WebMarsModules.startup.loadScript("assets/js/app-modules/19-htop.js")
      .then(() => {
        const module = moduleRegistry.htop;
        if (typeof module?.createHtopWindow !== "function") {
          throw new Error("[mars-web] HTOP module did not register.");
        }
        return module;
      })
      .catch((error) => {
        htopModulePromise = null;
        throw error;
      });
  }
  void htopModulePromise.then(openHtopWindow).catch((error) => {
    window.console?.error?.("[mars-web] Could not load HTOP window.", error);
  });
  return true;
}

function openHtopWindow(module) {
  if (!htopWindow) {
    htopWindow = module.createHtopWindow(refs, windowManager, taskMonitor, translateText);
  }
  htopWindow.open();
}

let usageStatisticsWindow = null;
let usageStatisticsModulePromise = null;
function openUsageStatistics() {
  if (cloudAuthState !== "authenticated" || cloudUser?.isAdmin !== true) return false;
  const existing = moduleRegistry.usageStatistics;
  if (typeof existing?.createUsageStatisticsWindow === "function") {
    openUsageStatisticsWindow(existing);
    return true;
  }
  if (!usageStatisticsModulePromise) {
    usageStatisticsModulePromise = window.WebMarsModules.startup.loadScript("assets/js/app-modules/19-usage-statistics.js")
      .then(() => {
        const module = moduleRegistry.usageStatistics;
        if (typeof module?.createUsageStatisticsWindow !== "function") {
          throw new Error("[mars-web] Usage statistics module did not register.");
        }
        return module;
      })
      .catch(error => {
        usageStatisticsModulePromise = null;
        throw error;
      });
  }
  void usageStatisticsModulePromise.then(openUsageStatisticsWindow).catch(error => {
    window.console?.error?.("[mars-web] Could not load usage statistics.", error);
  });
  return true;
}

function openUsageStatisticsWindow(module) {
  if (cloudAuthState !== "authenticated" || cloudUser?.isAdmin !== true) return;
  if (!usageStatisticsWindow) {
    usageStatisticsWindow = module.createUsageStatisticsWindow(refs, windowManager, translateText, () => toolManager.getTools(), () => cloudApiBase);
  }
  usageStatisticsWindow.open();
}

let userMessagingWindow = null;
let userMessagingModulePromise = null;

function openUserMessaging() {
  if (cloudAuthState !== "authenticated" || !cloudUser?.id) return false;
  const existing = moduleRegistry.userMessaging;
  if (typeof existing?.createUserMessagingWindow === "function") {
    openUserMessagingWindow(existing);
    return true;
  }
  if (!userMessagingModulePromise) {
    userMessagingModulePromise = window.WebMarsModules.startup.loadScript("assets/js/app-modules/19-user-messaging.js")
      .then(() => {
        const module = moduleRegistry.userMessaging;
        if (typeof module?.createUserMessagingWindow !== "function") {
          throw new Error("[mars-web] User messaging module did not register.");
        }
        return module;
      })
      .catch((error) => {
        userMessagingModulePromise = null;
        throw error;
      });
  }
  void userMessagingModulePromise.then(openUserMessagingWindow).catch((error) => {
    window.console?.error?.("[mars-web] Could not load user messaging.", error);
    postMarsMessage("[error] Could not open Messages: {message}", {
      message: describeCloudError(error, "Module load failed.")
    });
  });
  return true;
}

async function listUserPrivateProjects() {
  const results = [];
  const seen = new Set();
  const pushItem = (item) => {
    const key = `${item.source}:${item.key}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };
  if (projectIsOpen() && projectState?.rootPath) {
    syncProjectFromEditor(true);
    const snapshot = projectWorkspace.normalizeProjectData(projectState) || projectState;
    pushItem({
      source: "active",
      key: String(projectState.rootPath).toLowerCase(),
      name: String(projectState.name || projectState.rootPath).replace(/\.p$/i, ""),
      label: String(projectState.name || projectState.rootPath),
      sourceLabel: translateText("Open project"),
      project: snapshot
    });
  }
  const localProjects = Array.isArray(projectLibraryState?.projects) ? projectLibraryState.projects : [];
  localProjects.forEach((proj) => {
    if (!proj || !proj.rootPath) return;
    const key = String(proj.rootPath).toLowerCase();
    if (results.some((item) => item.source === "active" && item.key === key)) return;
    pushItem({
      source: "local",
      key,
      name: String(proj.name || proj.rootPath).replace(/\.p$/i, ""),
      label: String(proj.name || proj.rootPath),
      sourceLabel: translateText("Local library"),
      project: proj
    });
  });
  if (cloudAuthState === "authenticated") {
    try {
      const remoteProjects = await listCloudProjects();
      remoteProjects.forEach((proj) => {
        if (!proj || !proj.id) return;
        pushItem({
          source: "cloud",
          key: String(proj.id),
          cloudId: proj.id,
          name: String(proj.name || `cloud-${proj.id}`).replace(/\.p$/i, ""),
          label: String(proj.name || `cloud-${proj.id}`),
          sourceLabel: translateText("Cloud")
        });
      });
    } catch {
      // Keep local projects available even if cloud list fails temporarily.
    }
  }
  return results;
}

async function loadUserPrivateProject(item) {
  if (!item) throw new Error(translateText("Active project is not valid."));
  if (item.source === "active") {
    syncProjectFromEditor(true);
    return projectState;
  }
  if (item.source === "local") {
    return item.project;
  }
  if (item.source === "cloud" && item.cloudId) {
    const remote = await loadCloudProject(item.cloudId);
    const deserialized = deserializeProjectFromCloudDocument(remote?.project || remote, `${item.name || "project"}.p`);
    if (!deserialized) throw new Error(translateText("Could not load cloud project."));
    return deserialized;
  }
  throw new Error(translateText("Active project is not valid."));
}

function importUserPrivateProjectAttachment(attachment, msg) {
  const rawProject = attachment?.project;
  if (!rawProject || typeof rawProject !== "object") {
    throw new Error(translateText("Invalid private project attachment."));
  }
  let importedProject = null;
  if (String(rawProject.kind || "") === "webmars-public-project" && Number(rawProject.version) === 1) {
    importedProject = publicProjects.createLocalCopy({
      slug: attachment.name || rawProject.name || "shared-project",
      description: attachment.description || rawProject.description || "",
      project: rawProject
    });
  } else {
    const normalized = deserializeProjectFromCloudDocument(rawProject, `${attachment.name || "shared-project"}.p`);
    if (!normalized) throw new Error(translateText("Invalid private project attachment."));
    const seedName = projectWorkspace.normalizeProjectName(attachment.name || normalized.name || "shared-project").replace(/\.p$/i, "");
    const uniqueName = resolveUniqueProjectName(seedName);
    const serialized = publicProjects.serialize({ ...normalized, name: uniqueName, rootPath: `${uniqueName}.p` });
    importedProject = publicProjects.createLocalCopy({
      slug: uniqueName,
      description: serialized.description || "",
      project: serialized
    });
  }
  flushPendingLocalPersistence();
  if (!openProjectWorkspace(importedProject, { applySettings: false, applyLayout: false })) {
    throw new Error(translateText("The project could not be saved to your private library."));
  }
  persistOpenProjectLocally();
  postMarsMessage("Imported shared project '{name}' into your private library.", { name: importedProject.rootPath });
  return importedProject;
}

function openUserMessagingWindow(module) {
  if (cloudAuthState !== "authenticated" || !cloudUser?.id) return;
  if (!userMessagingWindow) {
    userMessagingWindow = module.createUserMessagingWindow({
      refs,
      windowManager,
      translate: translateText,
      runDialogForm,
      runDialogConfirm,
      announceActionStatus,
      postMarsMessage,
      cloudRequestJson,
      publicLibrary: publicLibraryModule,
      getCurrentUser: () => cloudUser,
      getExamples: () => exampleCatalog.entries,
      listPrivateProjects: listUserPrivateProjects,
      loadPrivateProject: loadUserPrivateProject,
      serializePrivateProject: (project) => publicProjects.serialize(project),
      openPublicProject: (slug, revision) => loadAndPreviewPublication(slug, revision),
      openExample: async (exampleId) => {
        await exampleCatalog.ready;
        const example = exampleCatalog.findById(exampleId);
        if (!example) {
          postMarsMessage("[warn] Built-in example link not found: {id}.", { id: exampleId });
          return false;
        }
        return previewAndOpenStableExample(example);
      },
      importPrivateProject: (attachment, msg) => importUserPrivateProjectAttachment(attachment, msg)
    });
  }
  userMessagingWindow.open();
}

function isCurrentEditingWorkspace(workspace) {
  return projectState.id === workspace.id && projectState.isOpen === workspace.isOpen
    && isSameProjectRootPath(projectState.rootPath, workspace.rootPath);
}

function unchangedTabSinceReview(current, reviewed) {
  return current?.id === reviewed.id && current.name === reviewed.name
    && current.source === reviewed.source && current.savedSource === reviewed.savedSource;
}

function persistTabClose(files) {
  const owned = files.filter(file => file.projectOwned !== false);
  if (!projectIsOpen() || !owned.length) return true;
  return persistProjectNow({ discardFileIds: new Set(owned.map(file => file.id)) });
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
    const created = createEditorProjectFile("src/untitled.s", "# new MIPS file\n.text\nmain:\n");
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
    const created = createEditorProjectFile("src/untitled.c", MINI_C_DEFAULT_TEMPLATE);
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
    const isCurrentSession = captureCloudAuthScope();
    const account = cloudUser;
    let configured;
    try { configured = await cloudRequestJson("/auth/providers"); }
    catch (error) {
      if (!isCurrentSession()) return false;
      await runDialogForm({ title: translateText("Linked sign-in methods"), message: cloudAuthError(error),
        sections: [], hideConfirm: true, cancelLabel: translateText("Close"), width: "460px", height: "220px" });
      return false;
    }
    if (!isCurrentSession()) return false;
    const sections = await cloudSocialSections("link", configured);
    if (!isCurrentSession()) return false;
    const providerLabels = { google: "Google", github: "GitHub", microsoft: "Microsoft", apple: "Apple", facebook: "Facebook", discord: "Discord" };
    const connectedSet = new Set(configured.connected || []);
    const allConfigured = (configured.providers || []).filter((name) => Object.prototype.hasOwnProperty.call(providerLabels, name));
    const connectedNames = (configured.connected || []).map((name) => providerLabels[name] || name);
    const linkMessage = connectedNames.length
      ? translateText("Connected: {providers}.", { providers: connectedNames.join(", ") })
      : (allConfigured.length
        ? translateText("Link an external account to sign in to this account with either method.")
        : translateText("Social sign-in is unavailable."));
    const providerSections = allConfigured.length
      ? [{
          title: translateText("Linked sign-in methods"),
          fields: allConfigured.map((provider) => {
            const isConnected = connectedSet.has(provider);
            const label = providerLabels[provider];
            if (isConnected) {
              return {
                type: "button",
                name: `social-connected-${provider}`,
                icon: provider,
                socialProvider: provider,
                connected: true,
                disabled: true,
                label: translateText("{provider} · Linked", { provider: label }),
                onClick: () => ({ close: false })
              };
            }
            return {
              type: "button",
              name: `social-${provider}`,
              icon: provider,
              socialProvider: provider,
              label: translateText("Link {provider}", { provider: label }),
              onClick: (dialog) => isCurrentSession() ? startCloudSocialLogin(provider, "link", dialog) : cancelCloudAuthForm()
            };
          })
        }]
      : [];
    const providerRows = Math.ceil(allConfigured.length / 2);
    return runDialogForm({ title: translateText("Linked sign-in methods"),
      message: linkMessage,
      sections: [{ title: getCloudUserDisplayName(account), description: String(account?.email || ""),
        className: "dialog-form-section-compact", fields: [
          ...(/^user-[a-f0-9]{12}$/i.test(String(account?.username || "")) ? [{
            type: "button", name: "choose-username", label: translateText("Choose a username"),
            onClick: async () => {
              if (!isCurrentSession()) return cancelCloudAuthForm();
              const user = await chooseCloudUsername(account, isCurrentSession);
              if (!isCurrentSession()) return cancelCloudAuthForm();
              if (!user) return { close: false };
              setCloudSessionState("authenticated", user, "");
              return { close: true, result: { ok: true, value: true } };
            }
          }] : []), {
          type: "button", name: "reset-password", label: translateText("Reset Password"),
          onClick: async () => {
              if (!isCurrentSession()) return cancelCloudAuthForm();
              const ok = await openCloudPasswordResetDialog(account?.email || "");
            return ok ? { close: true, result: { ok: true, value: true } } : { close: false };
          }
        }] }, ...providerSections],
      hideConfirm: true, cancelLabel: translateText("Close"), width: "470px", height: `${250 + providerRows * 40}px` });
  },

  async cloudVerifyEmail() {
    return openCloudEmailVerificationDialog();
  },

  async cloudLogout() {
    if (cloudAuthState !== "authenticated") {
      postMarsMessage("[info] Cloud session is not signed in.");
      return true;
    }
    const epoch = cloudSessionEpoch;
    try {
      await cloudRequestJson("/logout", { method: "POST", body: {} });
      if (epoch !== cloudSessionEpoch) return false;
      setCloudSessionState("anonymous", null, "");
      postMarsMessage("Cloud logout complete.");
      return true;
    } catch (error) {
      if (epoch !== cloudSessionEpoch) return false;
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

  async cloudOpenMessages() {
    if (!await ensureCloudAuthenticated("exchanging messages")) return false;
    return openUserMessaging();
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

  async closeFile(fileId = "") {
    const workspace = projectState;
    const requestedId = typeof fileId === "string" ? fileId.trim() : "";
    const activeBefore = editor.getActiveFile();
    const reviewed = requestedId
      ? editor.getFiles().find(file => file.id === requestedId)
      : activeBefore;
    if (!reviewed) return false;
    const wasActive = Boolean(activeBefore && reviewed.id === activeBefore.id);
    if (reviewed.source !== reviewed.savedSource) {
      const ok = await confirmCloseDirtyFiles([reviewed], translateText("Close '{name}'?", { name: reviewed.name }));
      if (!ok) return false;
    }

    if (!isCurrentEditingWorkspace(workspace)) return false;
    const target = editor.getFiles().find(file => file.id === reviewed.id);
    if (!unchangedTabSinceReview(target, reviewed) || !persistTabClose([target])) return false;
    if (wasActive && runActive) stopRunLoop();
    const result = editor.closeFile(target.id);
    if (!result) return false;
    if (wasActive) {
      modeController.setMode("edit");
      windowManager.focus("window-main");
      editor.focus();
    }
    postMarsMessage("Closed '{name}'.", { name: result.closed.name });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: projectIsOpen() });
    return true;
  },

  async closeOtherFiles(keepFileId = "") {
    const workspace = projectState;
    const files = editor.getFiles();
    const keepId = typeof keepFileId === "string" && keepFileId.trim()
      ? keepFileId.trim()
      : String(editor.getActiveFile()?.id || "");
    const keep = files.find(file => file.id === keepId);
    if (!keep) return false;
    const toClose = files.filter(file => file.id !== keep.id);
    if (!toClose.length) return true;
    const dirtyFiles = toClose.filter(file => file.source !== file.savedSource);
    const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Close other files?"));
    if (!ok) return false;

    if (!isCurrentEditingWorkspace(workspace)) return false;
    const current = editor.getFiles();
    if (current.length !== files.length || !current.every((file, index) => unchangedTabSinceReview(file, files[index]))) {
      return false;
    }
    const currentToClose = current.filter(file => file.id !== keep.id);
    if (!persistTabClose(currentToClose)) return false;
    const closingActive = currentToClose.some(file => file.id === editor.getActiveFile()?.id);
    if (closingActive && runActive) stopRunLoop();
    const result = editor.closeOthers(keep.id);
    if (!result) return false;
    if (closingActive) {
      modeController.setMode("edit");
      windowManager.focus("window-main");
      editor.focus();
    }
    postMarsMessage("Closed {count} file(s).", { count: result.closed.length });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: projectIsOpen() });
    return true;
  },

  async closeAllFiles() {
    const workspace = projectState;
    const files = editor.getFiles();
    if (!files.length) return false;
    const dirtyFiles = files.filter(file => file.source !== file.savedSource);
    const ok = await confirmCloseDirtyFiles(dirtyFiles, translateText("Close all files?"));
    if (!ok) return false;

    if (!isCurrentEditingWorkspace(workspace)) return false;
    const current = editor.getFiles();
    if (current.length !== files.length || !current.every((file, index) => unchangedTabSinceReview(file, files[index]))
      || !persistTabClose(current)) return false;
    if (runActive) stopRunLoop();
    const result = editor.closeAll();
    modeController.setMode("edit");
    windowManager.focus("window-main");
    editor.focus();
    postMarsMessage("Closed {count} file(s).", { count: result.closedCount });
    syncProjectFromEditor(true);
    scheduleProjectPersist({ syncFromEditor: projectIsOpen() });
    return true;
  },

  openProjectManager() {
    window.WebMarsProjectManager?.open?.();
  },
  async closeProject() {
    const closed = await closeProjectWorkspace();
    if (!closed) return;
    postMarsMessage("Project closed.");
  },

  saveFileToDisk() {
    const active = editor.getActiveFile();
    if (!active) return;
    downloadText(normalizeFilename(active.name), active.source);
    editor.markFileSaved(active.id);
    postMarsMessage("Saved '{name}'.", { name: normalizeFilename(active.name) });
  },

  async saveFileToDiskAs() {
    const workspace = projectState;
    const active = editor.getActiveFile();
    if (!active) return;

    const candidate = await requestTextDialog("Save as", "Save as", normalizeFilename(active.name), {
      confirmLabel: "Save",
      cancelLabel: "Cancel"
    });
    if (candidate == null || !isCurrentEditingWorkspace(workspace)) return;

    const fileName = normalizeFilename(candidate);
    const original = editor.getFiles().find(file => file.id === active.id && file.name === active.name);
    if (!original) return;
    const target = original.readOnly ? { ...original, name: fileName } : editor.renameFile(original.id, fileName);
    if (!target) return;
    downloadText(target.name, target.source);
    if (!target.readOnly) editor.markFileSaved(target.id);
    postMarsMessage("Saved as '{name}'.", { name: target.name });
  },

  saveFile() {
    const active = editor.getActiveFile();
    if (!active) return false;
    if (active.readOnly === true) {
      postMarsMessage("[warn] Read-only files cannot be saved.");
      return false;
    }

    const browserResult = saveActiveFileToBrowser(active);
    if (!browserResult.ok) {
      if (browserResult.reason === "quota") {
        postMarsMessage("[warn] Browser storage limit exceeded: {used}/{limit}.", {
          used: formatStoredSourceUsage(browserResult.usageBytes),
          limit: formatStoredSourceUsage(browserResult.maxBytes)
        });
        return false;
      }
      postMarsMessage("[error] Failed to save to browser storage.");
      return false;
    }

    const localProjectSave = persistOpenProjectLocally({ savedFileId: active.id });
    if (!localProjectSave.ok) {
      postMarsMessage("[warn] Active file '{name}' was saved to browser storage, but the project could not be persisted.", {
        name: browserResult.file.name
      });
      return false;
    }
    editor.markFileSaved(active.id);

    postMarsMessage("Saved active file '{name}' to browser storage ({used}/{limit}).", {
      name: browserResult.file.name,
      used: formatStoredSourceUsage(browserResult.usageBytes),
      limit: formatStoredSourceUsage(browserResult.maxBytes)
    });
    announceActionStatus(translateText("Saved '{name}'.", { name: browserResult.file.name }));
    if (projectIsOpen()) {
      postMarsMessage("Project saved: {name}.", { name: projectState.rootPath });
    }
    return true;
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
    postMarsMessage("Memory dumped to file ({count} word(s)).", { count: words.length });
  },

  dumpRunIo() {
    downloadText("run-io.txt", refs.messages.run.value || refs.messages.run.textContent || "");
    postMarsMessage("Run I/O dumped to file.");
  },

  assemble() {
    const actionState = getActiveFileActionState();
    if (runActive || runPausedForInput) return;
    if (actionState.isBuildProject) {
      void commands.buildProjectElf();
      return;
    }
    if (actionState.activeFile && isMiniCSourceFile(actionState.activeFile.name)) {
      postMarsMessage("[warn] Active file appears to be {profile}. Use Compile {profile} before Assemble.", {
        profile: formatCompilerProfileLabel()
      });
      return;
    }

    const assemblyContext = buildAssemblyContext();
    if (!assemblyContext) {
      postMarsMessage("[warn] Open an assembly source (.s/.asm/.mips) before assembling.");
      refreshRuntimeControls();
      return;
    }

    lastLoadedElf = null;
    modeController.setMode("execute");
    resetRunScheduling();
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
  async buildProjectElf() {
    if (runActive || runPausedForInput || elfBuildInProgress) return;
    const requestId = ++elfBuildRequestId;
    elfBuildInProgress = true;
    try {
      const virtualFiles = collectWorkspaceVirtualFiles();
      if (!Object.prototype.hasOwnProperty.call(virtualFiles, "Makefile")) {
        postMarsMessage("[warn] No Makefile found in the open workspace.");
        return;
      }
      try {
        await miniCCompilerModule.load();
      } catch (error) {
        if (requestId !== elfBuildRequestId) return;
        postMarsMessage("[error] Failed to load Mini-C compiler: {message}", {
          message: error instanceof Error ? error.message : String(error)
        });
        return;
      }
      if (requestId !== elfBuildRequestId || runActive || runPausedForInput) return;
      const toolchainBuild = window.WebMarsModules?.toolchainBuild;
      if (!toolchainBuild || typeof toolchainBuild.buildProject !== "function") {
        postMarsMessage("[error] Internal ELF / Makefile toolchain module is not loaded.");
        return;
      }
      const currentPreferences = store.getState().preferences || preferences;
      const result = toolchainBuild.buildProject(virtualFiles, {
        subset: currentPreferences.miniCSubset || "C99"
      });
      if (!result?.ok || !result.elf) {
        setAssemblyTag("error", "build failed");
        postMarsMessage("[error] Project ELF build failed.");
        (result?.errors || []).slice(0, 8).forEach((err) => {
          const prefix = err?.file || err?.object ? `${err.file || err.object}: ` : "";
          postMarsRaw(`[build] ${prefix}${err?.message || String(err)}\n`);
          if (Array.isArray(err?.errors)) {
            err.errors.slice(0, 4).forEach((inner) => {
              postMarsRaw(`  - ${inner?.message || String(inner)}\n`);
            });
          }
        });
        return;
      }
      const targetName = result.target || "kernel.elf";
      const loadResult = engine.loadElf(result.elf, { sourceName: targetName });
      if (!loadResult?.ok) {
        setAssemblyTag("error", "build failed");
        postMarsMessage("[error] Failed to load ELF image '{name}': {message}", {
          name: targetName,
          message: loadResult?.errors?.[0]?.message || "Unknown ELF error"
        });
        return;
      }
      lastLoadedElf = {
        elf: result.elf,
        target: targetName,
        entryPoint: loadResult.entryPoint >>> 0
      };
      lastSuccessfulAssemblyContext = null;
      modeController.setMode("execute");
      resetRunScheduling();
      backstepDepthEstimate = 0;
      clearInputPauseState();
      windowManager.focusForExecution("window-text");
      windowManager.focusForExecution("window-data");
      postMarsMessage("ELF build succeeded: {target} (entry {entry}, {instructions} instruction(s), {symbols} symbol(s)).", {
        target: targetName,
        entry: toHex(loadResult.entryPoint >>> 0),
        instructions: loadResult.instructionCount | 0,
        symbols: loadResult.symbolCount | 0
      });
      syncSnapshot(engine.getSnapshot());
    } finally {
      if (requestId === elfBuildRequestId) elfBuildInProgress = false;
    }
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
      if (isBuildProjectFile(active.name)) {
        await commands.buildProjectElf();
        return;
      }
      const currentPreferences = store.getState().preferences || preferences;
      const requestedProfile = formatCompilerProfileLabel(currentPreferences.miniCSubset || "C99");
      if (!isMiniCSourceFile(active.name)) {
        postMarsMessage("[warn] Active file is not a {profile} source (.c/.c0): {name}.", {
          profile: requestedProfile,
          name: active.name
        });
        postMarsMessage("Open or create a .c/.c0 file before compiling with {profile}.", {
          profile: requestedProfile
        });
        return;
      }

      const source = String(active.source || "");
      if (!source.trim()) {
        postMarsMessage("[warn] {profile} source is empty.", { profile: requestedProfile });
        return;
      }

      window.WebMarsUsage?.track("feature_use", "compile");
      const isCurrent = () => compileRequestId === miniCCompileRequestId
        && editor.getFiles().some(file => file.id === active.id && file.name === active.name && file.source === source);
      const output = await buildMiniCOutput(active, source, currentPreferences, { isCurrent });
      if (!output || !isCurrent()) return;
      const effectiveProfile = formatCompilerProfileLabel(output.subset || currentPreferences.miniCSubset || "C99");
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
        postMarsMessage("Compile {profile} failed: {count} error(s).", {
          profile: effectiveProfile,
          count: errorCount
        });
        postMarsMessage("[mini-c] Compilation failed for '{name}'.", { name: output.sourceName });
        (output.errors || []).slice(0, 8).forEach((diagnostic, index) => {
          const entry = formatMiniCDiagnosticEntry(diagnostic, index);
          const rendered = translateText("[mini-c] {entry}", { entry });
          recordMarsDiagnosticLocation(
            rendered,
            diagnostic?.file || diagnostic?.fileName || output.sourceName,
            diagnostic?.line,
            diagnostic?.column
          );
          postMarsMessage("[mini-c] {entry}", { entry });
        });
        return;
      }

      postMarsMessage("Compile {profile}: output generated as '{name}'.", {
        profile: effectiveProfile,
        name: output.generatedAsmName
      });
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
      postMarsMessage("[error] Compile {profile} failed unexpectedly: {message}", {
        profile: formatCompilerProfileLabel(),
        message
      });
    } finally {
      if (compileRequestId === miniCCompileRequestId) miniCCompileInProgress = false;
    }
  },
  step() {
    if (runActive || runPausedForInput) return;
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
    const result = benchmarkCollector.measure("step", () => taskMonitor.measure("vm", () => engine.step({
      includeRuntimeEvent: captureRuntimeEvent
    }), 1), {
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
      taskMonitor.measure("tools", () => toolManager.onRuntimeEventBatch([result.runtimeEvent]), 1);
    }
    const nextSnapshot = resolveStableRuntimeSnapshot(result.snapshot, { expectBackstep: true });
    syncSnapshot(nextSnapshot, {
      force: result.runIo === true || result.waitingForInput === true
    });
    refreshRuntimeControls(nextSnapshot);
    updateBackstepButtonImmediate(getBackstepHistoryLimit() > 0 && clampBackstepEstimate(backstepDepthEstimate) > 0);

    if (result.waitingForInput) {
      if (!hasRunPopupRequest()) messagesPane.focusRunInput();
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
  },
  go() {
    if (runActive || runPausedForInput) return;
    // Browsers only allow audio to start from a user gesture. Prime the native
    // context on Run so syscall 31/33 can sound later with no extra dialog.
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
    clearInputPauseState();
    window.WebMarsUsage?.track("feature_use", "run");
    runStopRequested = false;
    runActive = true;
    runPendingMemoryWriteAddress = null;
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
    if (!tryStartWorkerRun(snapshot)) runLoopTick();
  },
  pause() {
    if (!runActive) {
      postMarsMessage("[warn] Runtime is not running.");
      return;
    }
    window.WebMarsUsage?.track("feature_use", "pause");
    if (workerRunSession) {
      workerRunSession.pause();
      return;
    }
    resetRunScheduling();
    clearInputPauseState();
    syncSnapshot(engine.getSnapshot(), {
      force: true,
      focusDataAddress: runPendingMemoryWriteAddress
    });
    runPendingMemoryWriteAddress = null;
    postMarsSystemLine("{action}: execution paused by user: {name}", {
      action: translateText("Go"),
      name: getCurrentProgramName()
    });
    messagesPane.selectMarsTab?.();
    finishRunBenchmark("paused");
  },
  stop() {
    if (typeof workerRunSession !== "undefined" && workerRunSession) {
      workerRunSession.stop();
      return;
    }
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
    if (runActive || runPausedForInput) return;
    modeController.setMode("execute");
    resetRunScheduling();
    runPendingMemoryWriteAddress = null;
    clearInputPauseState();
    windowManager.focusForExecution("window-text"); windowManager.focusForExecution("window-data");
    const snapshot = engine.getSnapshot();
    if (!snapshotHasProgramRows(snapshot)) {
      refreshRuntimeControls(snapshot);
      return;
    }
    const result = benchmarkCollector.measure("backstep", () => taskMonitor.measure("vm", () => engine.backstep(), 1), {
      programName: getCurrentProgramName()
    });
    if (!result.ok) {
      backstepDepthEstimate = 0;
      scheduleRuntimeControlRecovery();
      refreshRuntimeControls(snapshot);
      postMarsMessage("[warn] {message}", { message: result.message });
      return;
    }
    discardRunInput();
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
    if (runActive || runPausedForInput) return;
    modeController.setMode("execute");
    resetRunScheduling();
    runPendingMemoryWriteAddress = null;
    backstepDepthEstimate = 0;
    discardRunInput();
    benchmarkCollector.measure("reset", () => engine.reset(), {
      programName: getCurrentProgramName()
    });
    taskMonitor.resetCountersBaseline();
    if (lastLoadedElf?.elf) {
      const loadResult = engine.loadElf(lastLoadedElf.elf, { sourceName: lastLoadedElf.target || "kernel.elf" });
      if (!loadResult?.ok) {
        postMarsRaw("Unable to reset.  Please close file then re-open and re-assemble.\n");
      } else {
        window.WebMarsUsage?.track("feature_use", "reset");
        postRunSystemLine("{action}: reset completed.", { action: translateText("Reset") });
        announceActionStatus(translateText("Reset completed."));
        messagesPane.selectRunTab?.();
      }
      const nextSnapshot = engine.getSnapshot();
      syncSnapshot(nextSnapshot);
      refreshRuntimeControls(nextSnapshot);
      return;
    }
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
        announceActionStatus(translateText("Reset completed."));
        messagesPane.selectRunTab?.();
      }
    }

    syncSnapshot(engine.getSnapshot());
  },
  clearBreakpoints() {
    engine.clearBreakpoints?.();
    syncSnapshot(engine.getSnapshot());
    const message = translateText("All breakpoints cleared.");
    postMarsMessage(message);
    announceActionStatus(message);
  },
  toggleAllBreakpoints() {
    const enabled = engine.toggleAllBreakpoints?.() !== false;
    syncSnapshot(engine.getSnapshot());
    const message = translateText(enabled ? "All breakpoints enabled." : "All breakpoints disabled.");
    postMarsMessage(message);
    announceActionStatus(message);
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
  toggleSystemMode() {
    const current = store.getState().preferences;
    const enabling = !current.systemMode;
    const next = {
      ...current,
      systemMode: enabling,
      ...(enabling ? { strictMarsCompatibility: false } : {})
    };
    applyPreferences(next);
    postMarsMessage("Setting updated: {label} = {value}.", {
      label: translateText("MIPS32 System Mode (MMU, Timer, PIC, UART, Disk)"),
      value: next.systemMode
    });
    syncSnapshot(engine.getSnapshot());
  },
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
    discardRunInput();

    enterResetReloadMode();
    // Free recoverable localStorage entries BEFORE writing the reset marker so
    // resetting still succeeds when localStorage is at full quota.
    const removedCount = clearRecoverableLocalStorageData();
    try {
      window.localStorage.setItem(PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify({ projects: [], resetToDefault: true }));
    } catch {
      postMarsMessage("[error] Failed to save to browser storage.");
      return;
    }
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
    const preferredCategories = ["Tools", "Math", "Learn", "Lessons", "Tests"];
    const categoryOrder = [
      ...preferredCategories,
      ...exampleCatalog.entries
        .map((example) => example.category)
        .filter((category, index, values) => category && !preferredCategories.includes(category) && values.indexOf(category) === index)
    ];

    return categoryOrder
      .map((category) => {
        const items = exampleCatalog.entries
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
    if (runActive || runPausedForInput) {
      stopRunLoop();
      clearInputPauseState();
      discardRunInput();
    }
    lastLoadedElf = null;
    try {
      ensureProjectForIncomingFiles("project");
      const variant = await exampleCatalog.load(example);
      const files = Array.isArray(variant?.files) ? variant.files : [];
      const mainFile = files.find((file) => file.main) || files[0];
      if (!mainFile) throw new Error(translateText("Failed to load file."));
      const existingByName = new Map(
        (Array.isArray(editor.getFiles?.()) ? editor.getFiles() : []).map((entry) => [String(entry?.name || ""), entry])
      );
      const openedFiles = files.map((file) => {
        const existing = existingByName.get(file.name);
        if (existing) {
          if (file === mainFile) editor.selectFile?.(existing.id);
          return existing;
        }
        return editor.openFile(file.name, file.source, file === mainFile);
      }).filter(Boolean);
      const opened = openedFiles.find((file) => file.name === mainFile.name) || openedFiles[0];
      if (!opened) throw new Error(translateText("Browser storage limit exceeded: {used}/{limit}.", {
        used: formatStoredSourceUsage(computeProjectLibraryUsageBytes(projectLibraryState)),
        limit: formatStoredSourceUsage(ONLINE_SOURCE_MAX_BYTES)
      }));
      modeController.syncForFileName?.(opened?.name || mainFile.name, { activate: true });
      if (example?.systemMode === true) {
        const current = store.getState().preferences;
        if (!current.systemMode || current.strictMarsCompatibility) {
          applyPreferences({
            ...current,
            systemMode: true,
            strictMarsCompatibility: false
          });
        }
      }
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
  helpHtop() { openHtop(); },
  helpUsageStatistics() { openUsageStatistics(); },
  helpFeedback() { void window.WebMarsFeedback?.open(); },
  helpAbout() { helpSystem.openAbout(); }
};

// Project manager actions are deliberately routed through the existing runtime
// so opening a row updates the active editor, project tree and persistence in
// one transaction instead of creating a second project state.
async function requestProjectManagerCloudJson(path, scope, options = {}) {
  if (scope !== projectManagerCloudScope) throw new DOMException("Cloud session changed", "AbortError");
  try {
    return await cloudRequestJson(path, options);
  } finally {
    if (scope !== projectManagerCloudScope) throw new DOMException("Cloud session changed", "AbortError");
  }
}

window.addEventListener("webmars:project-open", async (event) => {
  const item = event.detail?.item;
  if (!item) return;
  try {
    if (item.location === "local") {
      const project = normalizeProjectData(item.source);
      if (project && projectIsOpen()) persistProjectNow({ syncFromEditor: true });
      if (!project || !openProjectWorkspace(project, { applySettings: true, applyLayout: true })) {
        throw new Error(translateText("[error] Failed to open project '{name}'.", { name: item.name }));
      }
      windowManager.focus("window-main");
      postMarsMessage("Project loaded: {name}.", { name: project.name });
      return;
    }
    if (item.location === "cloud") {
      const payload = await requestProjectManagerCloudJson(
        cloudProjectPath(item.source?.id ?? item.source?.numericId), item.cloudScope
      );
      if (item.cloudScope !== projectManagerCloudScope) return;
      const record = payload?.project;
      const remote = deserializeProjectFromCloudDocument(record?.project, record?.name);
      const fail = () => new Error(translateText("[error] Failed to open project '{name}'.", { name: item.name }));
      if (!remote || (projectIsOpen() && !persistProjectNow({ syncFromEditor: true }))) throw fail();

      // Opening from Cloud is not an explicit pull. Preserve the existing
      // local project and never use a remote ID as a local storage key.
      const { project, renamed } = prepareImportedProject({ ...remote, id: "" });
      if (!openProjectWorkspace(project, { applySettings: false, applyLayout: false })) throw fail();
      if (renamed) {
        postMarsMessage("[warn] Project name already exists. Created '{name}' instead.", { name: project.rootPath });
      }
      postMarsMessage("Project loaded: {name}.", { name: project.name });
      return;
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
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
  getCloudScope: () => projectManagerCloudScope,
  getPublicationScope() {
    if (!isPublicationCloudSelected()) {
      const error = new Error(translateText(publicationCloudMismatchMessage));
      error.code = "publication-cloud-mismatch";
      throw error;
    }
    return projectManagerCloudScope;
  },
  requestCloudJson: requestProjectManagerCloudJson,
  hydrateLocalTrash: hydrateLocalProjectTrash,
  importLocal(project) {
    // Manager imports share the runtime quota checks and live catalogue.
    if (findProjectInLibrary(project.rootPath)) return false;
    return Boolean(upsertProjectInLibrary(project));
  },
  restoreLocal(project, trashId) {
    if (findProjectInLibrary(project.rootPath)) return false;
    let previous;
    let nextTrash;
    try {
      previous = window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY);
      const trash = parseLocalProjectTrash(previous);
      if (!trash || !trash.some((entry) => entry?.id === trashId)) return false;
      nextTrash = trash.filter((entry) => entry?.id !== trashId);
    } catch { return false; }
    // Add back to the live catalogue BEFORE shrinking/removing from trash so a
    // failed write or quota error can never lose the project from both stores.
    if (!upsertProjectInLibrary(project)) return false;
    try {
      window.localStorage.setItem(PROJECT_TRASH_STORAGE_KEY, JSON.stringify(nextTrash));
    } catch { /* project is safely restored in library; stale trash entry can be retried */ }
    renderProjectTree(true);
    return true;
  },
  getLocalStorageQuota() {
    const usedBytes = computeProjectLibraryUsageBytes(projectLibraryState);
    let trashBytes = 0;
    try {
      const trash = parseLocalProjectTrash(window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY)) || [];
      trashBytes = trash.reduce((sum, entry) => sum + computeProjectUsageBytes(entry), 0);
    } catch { /* ignore unreadable trash */ }
    return {
      usedBytes,
      trashBytes,
      maxBytes: ONLINE_SOURCE_MAX_BYTES
    };
  },
  deleteTrashLocal(trashId) {
    let previous;
    try {
      previous = window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY);
      const trash = parseLocalProjectTrash(previous);
      if (!trash || !trash.some((entry) => entry?.id === trashId)) return false;
      const next = trash.filter((entry) => entry?.id !== trashId);
      window.localStorage.setItem(PROJECT_TRASH_STORAGE_KEY, JSON.stringify(next));
      try {
        window.WebMarsProjectRepository?.mirrorLibrary?.()?.catch?.(() => {});
      } catch { /* mirror is best-effort */ }
      return true;
    } catch {
      if (previous !== undefined) restoreProjectStorageValue(PROJECT_TRASH_STORAGE_KEY, previous);
      return false;
    }
  },
  emptyTrashLocal() {
    let previous;
    try {
      previous = window.localStorage.getItem(PROJECT_TRASH_STORAGE_KEY);
      window.localStorage.setItem(PROJECT_TRASH_STORAGE_KEY, "[]");
      try {
        window.WebMarsProjectRepository?.mirrorLibrary?.()?.catch?.(() => {});
      } catch { /* mirror is best-effort */ }
      return true;
    } catch {
      if (previous !== undefined) restoreProjectStorageValue(PROJECT_TRASH_STORAGE_KEY, previous);
      return false;
    }
  },
  duplicateLocal(project) {
    if (!project || typeof project !== "object") return false;
    return Boolean(upsertProjectInLibrary(project));
  },
  async importSourceFiles(files) {
    if (!Array.isArray(files) || !files.length) return false;
    let openedAny = false;
    for (const file of files) {
      const read = await readSourceFileFromDisk(file);
      if (!read?.ok) continue;
      const importPath = String(read.path || normalizeDiskImportPath(file?.name, "untitled.s"));
      const sourceText = typeof read.source === "string" ? read.source : (typeof read.text === "string" ? read.text : "");
      if (projectIsOpen()) {
        const safePath = normalizeProjectPath(importPath, "untitled.s");
        const target = projectFiles.availableNewFilePath(projectState, safePath, editor.getFiles()) || safePath;
        const opened = editor.openFile(target, sourceText, true, { projectOwned: true, sourceProjectPath: target });
        if (opened) openedAny = true;
      } else {
        const opened = editor.openFile(importPath, sourceText, true, { projectOwned: false });
        if (opened) openedAny = true;
      }
    }
    if (openedAny) {
      if (projectIsOpen()) {
        syncProjectFromEditor(true);
        scheduleProjectPersist({ syncFromEditor: true });
      }
      modeController.setMode("editor");
      windowManager.focus("window-main");
      editor.focus();
    }
    return openedAny;
  },
  confirmAction(title, message, options = {}) {
    return requestConfirmDialog(title, message, options);
  },
  async sync(rootPath, direction = "sync") {
    return syncSelectedProjectWithCloud(rootPath, direction);
  },
  async action(action, item) {
    if (item.location === "mine") return performOwnPublicationAction({ publication: item.source, action, cloudScope: item.cloudScope });
    if (item.location !== "cloud") return false;
    if (item.cloudScope !== projectManagerCloudScope) return false;
    const id = Number(item.source?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const projectPath = cloudProjectPath(id);
    if (action === "rename") {
      const name = await requestTextDialog("Rename", "Name", item.name, { confirmLabel: "Rename", cancelLabel: "Cancel" });
      if (!name || name === item.name) return false;
      await requestProjectManagerCloudJson(projectPath, item.cloudScope, {
        method: "PUT", headers: { "If-Match": item.source.etag }, body: { name }
      });
      return true;
    }
    if (action === "delete") {
      const confirmed = await requestConfirmDialog("Delete Project", translateText("Delete project '{name}'?", { name: item.name }), { confirmLabel: "Delete", cancelLabel: "Cancel" });
      if (!confirmed) return false;
      await requestProjectManagerCloudJson(`/v2${projectPath}/trash`, item.cloudScope, {
        method: "POST", headers: { "If-Match": item.source.etag }
      });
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
  if (action === "closeAll") {
    await commands.closeAllFiles();
    return;
  }
  const state = getEditorTabContextState(fileId);
  if (!state.file) return;
  if (action === "close") {
    await commands.closeFile(state.file.id);
    return;
  }
  if (action === "closeOthers") {
    await commands.closeOtherFiles(state.file.id);
    return;
  }
  if (!state.canSave) return;
  if (activateEditorTabContextFile(state.file.id)?.id !== state.file.id) return;
  const saved = commands.saveFile();
  if (action === "saveAndClose" && saved === true) {
    await commands.closeFile(state.file.id);
  }
}

const menuSystem = createMenuSystem(refs, commands, () => store.getState(), toolManager);
const contextMenu = window.WebMarsFileManager;

const TOOLBAR_BUTTON_SHORTCUTS = Object.freeze({
  "btn-new": "Ctrl+N",
  "btn-open": "Ctrl+O",
  "btn-save": "Ctrl+S",
  "btn-undo": "Ctrl+Z",
  "btn-redo": "Ctrl+Y",
  "btn-assemble": "F3",
  "btn-compile-c0": "F4",
  "btn-go": "F5",
  "btn-step": "F7",
  "btn-backstep": "F8",
  "btn-pause": "F9",
  "btn-stop": "F11",
  "btn-reset": "F12"
});

function contextAction(label, run, disabled = false, shortcut = "") {
  return { label, run, disabled, shortcut };
}

function contextButton(label, button, shortcut = "") {
  const resolvedShortcut = shortcut || TOOLBAR_BUTTON_SHORTCUTS[button?.id] || "";
  return button && contextAction(label, () => button.click(), button.disabled, resolvedShortcut);
}

async function copyContextText(text) {
  try {
    await navigator.clipboard.writeText(text);
    announceActionStatus(translateText("Copied."));
  } catch {
    postMarsMessage("Clipboard access was blocked.");
  }
}

async function editContextSelection(field, action) {
  const doc = field.ownerDocument;
  field.focus({ preventScroll: true });
  const { value, selectionStart: start, selectionEnd: end } = field;
  if (action !== "paste" && doc.execCommand(action)) {
    if (action === "copy") announceActionStatus(translateText("Copied."));
    else if (action === "cut") announceActionStatus(translateText("Cut."));
    return;
  }

  try {
    const clipboard = doc.defaultView.navigator.clipboard;
    if (action === "copy" || action === "cut") {
      if (start == null) throw new Error("Selection is not exposed");
      await clipboard.writeText(value.slice(start, end));
      if (action === "copy") {
        announceActionStatus(translateText("Copied."));
        return;
      }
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
    if (action === "cut") announceActionStatus(translateText("Cut."));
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
      contextAction("Undo", commands.undo, !editable || (file?.undoStack?.length ?? 0) < 2, "Ctrl+Z"),
      contextAction("Redo", commands.redo, !editable || !file?.redoStack?.length, "Ctrl+Y"),
      "-"
    );
  }
  actions.push(
    contextAction("Cut", () => editContextSelection(field, "cut"), !editable || !canCopy, "Ctrl+X"),
    contextAction("Copy", () => editContextSelection(field, "copy"), !canCopy, "Ctrl+C")
  );
  if (editable) actions.push(contextAction("Paste", () => editContextSelection(field, "paste"), false, "Ctrl+V"));
  actions.push(contextAction("Select All", () => { field.focus(); field.select(); }, !field.value, "Ctrl+A"));
  if (field === refs.editor) actions.push(contextAction("Find", commands.find, false, "Ctrl+F"));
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
    const hasOthers = editor.getFiles().length > 1;
    if (state.file) return [
      contextAction("Close", () => runEditorTabContextCommand(fileId, "close"), false, "Ctrl+W"),
      contextAction("Close Others", () => runEditorTabContextCommand(fileId, "closeOthers"), !hasOthers),
      contextAction("Close All", () => runEditorTabContextCommand(fileId, "closeAll"), false),
      contextAction("Save", () => runEditorTabContextCommand(fileId, "save"), !state.canSave, "Ctrl+S"),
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
    actions.push(contextAction("Clear all breakpoints", commands.clearBreakpoints, !refs.execute.textBody.querySelector("[data-breakpoint-address]:checked"), "Ctrl+K"));
  }
  if (target.closest(".execute-data-window")) {
    if (cell?.hasAttribute("data-data-address")) {
      actions.push(contextAction("Copy Address", () => copyContextText(toHex(Number(cell.dataset.dataAddress)))));
    }
    actions.push(
      contextButton("Previous page", refs.execute.dataNavPrev),
      contextButton("Next page", refs.execute.dataNavNext),
      contextAction("Dump Memory...", commands.dumpMemory, false, "Ctrl+D")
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
      actions.push(
        contextAction("New Project", commands.newProject, false, "Ctrl+N"),
        contextAction("Open from Disk...", commands.openFileFromDisk, false, "Ctrl+O")
      );
    }
    actions.push(contextAction("Help", commands.helpHub, false, "F1"), contextAction("Open the Manual", commands.helpManual));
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
  const isTextField = invoker instanceof HTMLTextAreaElement || invoker instanceof HTMLInputElement;
  const isPointerOpen = event.button === 2 || Boolean(event.clientX || event.clientY);
  const preserveFocus = isTextField && isPointerOpen && invoker === target.ownerDocument.activeElement;
  const hasEditorSelection = invoker === refs.editor && refs.editor.selectionStart !== refs.editor.selectionEnd;
  let editorBlurHandler = null;
  if (hasEditorSelection) {
    const selStart = refs.editor.selectionStart;
    const selEnd = refs.editor.selectionEnd;
    if (!preserveFocus) {
      editor.setPreservedSelection?.(selStart, selEnd);
    } else {
      editorBlurHandler = () => editor.setPreservedSelection?.(selStart, selEnd);
      refs.editor.addEventListener("blur", editorBlurHandler, { once: true });
    }
  }
  const onClose = hasEditorSelection ? () => {
    if (editorBlurHandler) refs.editor.removeEventListener("blur", editorBlurHandler);
    editor.clearPreservedSelection?.();
  } : null;
  event.preventDefault();
  contextMenu.openContextMenu(actions.map((action, id) => action === "-" ? "-" : {
    id: String(id),
    label: translateText(action.label),
    disabled: action.disabled,
    shortcut: action.shortcut || ""
  }), position, (id) => { void actions[id].run(); }, "", invoker, { preserveFocus, onClose });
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
  doc.addEventListener("pointerdown", () => {
    contextMenu.closeContextMenu();
    menuSystem.hide();
  }, true);
  doc.addEventListener("scroll", () => contextMenu.closeContextMenu(), true);
  doc.addEventListener("contextmenu", (frameEvent) => openAppContextMenu(frameEvent, frame));
  doc.addEventListener("keydown", (frameEvent) => handleAppContextKey(frameEvent, frame));
}, true);

getI18nApi()?.subscribe?.(() => {
  refs.refreshTranslations?.();
  windowManager.refreshControlLabels?.();
  messagesPane.refreshTranslations?.();
  editor.refreshStatus?.();
  transientDialogSystems.forEach((dialog) => dialog.refreshTranslations?.());
  helpSystem.refreshTranslations?.();
  browserStorageManager.refreshTranslations?.();
  usageStatisticsWindow?.refreshTranslations();
  userMessagingWindow?.refreshTranslations();
  htopWindow?.refreshTranslations();
  refreshMiniBarLabels();
  updateRunSpeedLabel();
  renderBenchmarkStatus();
  menuSystem.hide();
  resetSnapshotBaseline();
  syncSnapshot(engine.getSnapshot(), { suppressPulse: true });
});

if (typeof window !== "undefined") {
  window.WebMarsSessionServerBridge = {
    exportDraft: workspaceSession.exportServerDraft,
    async testUpload(url = `${resolveCloudApiBase(preferences)}/webmars/session`) {
      const draft = this.exportDraft();
      if (!draft) {
        return { ok: false, status: 0, message: "No session draft available." };
      }
      const useNativeUploadTimeout = typeof AbortSignal?.timeout === "function";
      const uploadController = !useNativeUploadTimeout && typeof AbortController === "function" ? new AbortController() : null;
      const uploadTimer = uploadController ? setTimeout(() => uploadController.abort(), 8000) : null;
      const uploadSignal = useNativeUploadTimeout ? AbortSignal.timeout(8000) : uploadController?.signal;
      try {
        const response = await fetch(String(url), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
          redirect: "error",
          ...(uploadSignal ? { signal: uploadSignal } : {})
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
      } finally {
        if (uploadTimer !== null) clearTimeout(uploadTimer);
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

let syncToolbarRovingTabStop = null;
(() => {
  const toolbar = refs.root.querySelector(".toolbar");
  if (!toolbar || typeof HTMLElement === "undefined" || "focusGroup" in HTMLElement.prototype) return;
  const getItems = () => [...toolbar.querySelectorAll("button.tool-btn")].filter((button) => (
    !button.disabled && button.getClientRects().length > 0
  ));
  let activeButton = null;
  syncToolbarRovingTabStop = () => {
    const items = getItems();
    if (!items.length) return;
    if (!activeButton || !items.includes(activeButton)) activeButton = items[0];
    items.forEach((button) => { button.tabIndex = button === activeButton ? 0 : -1; });
  };
  toolbar.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !target.classList.contains("tool-btn")) return;
    activeButton = target;
    syncToolbarRovingTabStop();
  });
  toolbar.addEventListener("keydown", (event) => {
    if (!(event.target instanceof HTMLButtonElement) || !event.target.classList.contains("tool-btn")) return;
    const items = getItems();
    const index = items.indexOf(event.target);
    if (index < 0 || !items.length) return;
    const rtl = getComputedStyle(toolbar).direction === "rtl";
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + (rtl ? -1 : 1) + items.length) % items.length;
    else if (event.key === "ArrowLeft") nextIndex = (index + (rtl ? 1 : -1) + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    activeButton = items[nextIndex];
    syncToolbarRovingTabStop();
    activeButton.focus({ preventScroll: true });
  });
  syncToolbarRovingTabStop();
})();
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
    const prepared = prepareImportedProject(importedProject);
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
  let remainingBytes = ONLINE_SOURCE_MAX_BYTES;
  for (const file of sourceCandidates) {
    const result = await readSourceFileFromDisk(file, remainingBytes);
    if (!result.ok) {
      await showUnsupportedProjectFileDialog(result.path || file.name, result.reason);
      postMarsMessage("[warn] Skipped unsupported file '{name}'.", { name: result.path || file.name });
      continue;
    }
    remainingBytes -= result.bytes;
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
  if (event.defaultPrevented || event.isComposing) return;
  if (event.ctrlKey || event.metaKey) {
    const key = String(event.key || "").toLowerCase();
    if (!key) return;
    const target = event.target;
    const nativeTextField = target instanceof HTMLElement && target !== refs.editor
      && (target.matches("input, textarea") || target.isContentEditable);
    if (key === "n") { event.preventDefault(); void commands.newFile(); }
    if (key === "o") { event.preventDefault(); void commands.openFile(); }
    if (key === "w") { event.preventDefault(); void commands.closeFile(); }
    if (key === "s" && event.shiftKey) { event.preventDefault(); void commands.saveFileAs(); }
    if (key === "s" && !event.shiftKey) { event.preventDefault(); void commands.saveFile(); }
    if (key === "f") { event.preventDefault(); void commands.find(); }
    if (key === "a" && !nativeTextField) { event.preventDefault(); void commands.selectAll(); }
    if (key === "d") { event.preventDefault(); void commands.dumpMemory(); }
    if (key === "k") { event.preventDefault(); void commands.clearBreakpoints(); }
    if (key === "t") { event.preventDefault(); void commands.toggleAllBreakpoints(); }
    if (!nativeTextField) {
      if (key === "z" && !event.shiftKey) { event.preventDefault(); void commands.undo(); }
      if (key === "y" || (key === "z" && event.shiftKey)) { event.preventDefault(); void commands.redo(); }
    }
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
    if (!event.defaultPrevented) menuSystem.hide();
  }
});

function flushPendingLocalPersistence(snapshot) {
  if (suppressPersistenceForResetReload) return false;
  workspaceSession.cancelScheduledSave();
  if (projectPersistTimer !== null) {
    window.clearTimeout(projectPersistTimer);
    projectPersistTimer = null;
  }
  projectPersistWantsEditorSync = false;
  const workspaceSaved = persistWorkspaceSession(snapshot);
  const projectSaved = !projectIsOpen() || persistProjectNow({ syncFromEditor: true });
  return workspaceSaved && projectSaved;
}

window.WebMarsBuildUpdateRuntime = Object.freeze({
  reload: navigate => workspaceSession.reloadForBuildUpdate(navigate, {
    canReload: () => !allowPageUnload && !suppressPersistenceForResetReload && !runActive && !runPausedForInput
      && !transientDialogSystems.size && !cloudSyncInFlight && !pendingLaunchRoutes && !miniCCompileInProgress,
    flush: flushPendingLocalPersistence,
    allowUnload: value => { allowPageUnload = value; }
  })
});

installWorkspacePersistenceEvents({
  browser: window,
  document,
  flush: flushPendingLocalPersistence,
  shouldSkip: () => suppressPersistenceForResetReload || allowPageUnload,
  hasDirtyFiles: () => editor.hasDirtyFiles()
});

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
  if (toolIdsToRestore.length) {
    Promise.allSettled(toolIdsToRestore.map((toolId) => toolManager.open(toolId, { passive: true }))).then(() => {
      windowManager.applySessionWindowState(restoredWindowState);
      persistWorkspaceSession();
    });
  }
} else {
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
    windowManager.applySavedLayoutState(startupSavedLayout.snapshot, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
    if (toolIdsToRestoreFromLayout.length) {
      Promise.allSettled(toolIdsToRestoreFromLayout.map((toolId) => toolManager.open(toolId, { passive: true }))).then(() => {
        windowManager.applySavedLayoutState(startupSavedLayout.snapshot, {
          skipLayoutRefresh: false,
          skipDesktopPersist: true
        });
        persistWorkspaceSession();
      });
    }
  } else if (projectState?.layout && typeof windowManager.applySavedLayoutState === "function") {
    const toolIdsToRestoreFromProjectLayout = extractVisibleToolIds(projectState.layout);
    windowManager.applySavedLayoutState(projectState.layout, {
      skipLayoutRefresh: false,
      skipDesktopPersist: true
    });
    if (toolIdsToRestoreFromProjectLayout.length) {
      Promise.allSettled(toolIdsToRestoreFromProjectLayout.map((toolId) => toolManager.open(toolId, { passive: true }))).then(() => {
        windowManager.applySavedLayoutState(projectState.layout, {
          skipLayoutRefresh: false,
          skipDesktopPersist: true
        });
        persistWorkspaceSession();
      });
    }
  }
}

modeController.setMode(projectIsOpen() ? "edit" : "project");
syncSnapshot(engine.getSnapshot());
if (restoredSession && store.getState().preferences.assembleOnOpen) {
  maybeAssembleAfterOpen();
}
persistWorkspaceSession();
persistProjectNow({ syncFromEditor: projectIsOpen() });
if (!projectCatalogueWritable) {
  console.warn("Project catalogue recovery is unverified; project and workspace writes are paused until reload.");
  postMarsMessage("[error] Failed to save to browser storage.");
}
if (window.WebMarsBuildUpdate?.isReload) {
  if (projectCatalogueWritable) clearBuildUpdateSession();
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
  userMessagingWindow?.revoke?.();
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
      return engine.getSnapshot({ ...options, shareMemoryWords: false });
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
      return getSnapshotSyncError();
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
      saveProjectLibraryData(projectLibraryState, { replace: true });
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
        syncDocuments: cloudProjects.describeDocuments(),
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
