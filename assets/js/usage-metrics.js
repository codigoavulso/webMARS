/* Automatic first-party statistics. Never pass editor/runtime data here. */
(function installUsageMetrics(scope) {
  "use strict";
  if (scope.WebMarsUsage?.version === 4) return;
  const config = scope.WebMarsConfig?.metrics;
  // Only shipped product resource identifiers may leave this boundary.
  const TOOLS = new Set(["bht-simulator", "bitmap-display", "bitmap-terminal-tool", "cache-simulator", "digital-lab-sim", "float-representation", "instruction-counter", "instruction-statistics", "intro-to-tools", "keyboard-display-mmio", "mars-bot", "memory-reference-visualization", "mips-xray", "example-register-watch", "pipeline-lab", "scavenger-hunt", "screen-magnifier", "stack-visualizer", "system-clock", "tty-ansi-terminal"]);
  const WINDOW_CATEGORIES = new Set(["help", "settings", "editor", "execute", "messages", "registers", "project_manager",
    ...Array.from(TOOLS, id => `tool_${id}`)]);
  const NATIVE_WINDOWS = { "window-messages": "messages", "window-registers": "registers", "window-project-manager": "project_manager" };
  const MAIN_PANELS = { "main-panel-editor": "editor", "main-panel-execute": "execute", "main-panel-project": "project_manager" };
  const WINDOW_PROBE_POINTS = [0.17, 0.5, 0.83];
  const OPERATION_TIMES = new Set(["compile_ok", "compile_error", "assemble_ok", "assemble_error"]);
  const OPERATION_ERRORS = new Set([
    "compile_include", "compile_lexical", "compile_syntax", "compile_semantic", "compile_subset", "compile_entry_point", "compile_codegen", "compile_internal",
    "assemble_include", "assemble_macro", "assemble_unknown_operator", "assemble_operand_count", "assemble_operand_format", "assemble_undefined_symbol",
    "assemble_duplicate_label", "assemble_directive", "assemble_memory_limit", "assemble_encoding", "assemble_program_arguments", "assemble_warning_as_error", "assemble_other",
    "run_memory_read", "run_memory_write", "run_instruction_fetch", "run_invalid_input", "run_unsupported_syscall", "run_syscall", "run_reserved_instruction",
    "run_overflow", "run_divide_by_zero", "run_break_instruction", "run_trap", "run_interrupt", "run_other"
  ]);
  const FEATURES = new Set(["step", "backstep", "run", "compile", "assemble", "reset", "pause", "breakpoint", "input_wait", "project_manager", "project_save", "project_import", "cloud_save", "cloud_load", "help", "teacher_kit"]);
  const SURFACES = new Set(["overview", "learn", "teach", "stack", "pipeline", "minic", "privacy", "app", "manual"]);
  const ACTIONS = new Set(["assemble_success", "assemble_error",
    "compile_success", "compile_error", "run_success", "run_error", "run_stopped", "run_fallthrough",
    "run_input_cancelled", "login_start", "login_success", "login_error", "account_created", "account_linked"]);
  const AUTH_EVENTS = new Set(["login_start", "login_success", "login_error", "account_created", "account_linked"]);
  const LANGUAGES = new Set("en pt es zh hi ar fr bn ru id de ja ko tr vi ur it pl fa th".split(" "));
  const EXAMPLES = new Set(["other", ...Array.from({ length: 15 }, (_, index) => "lesson" + String(index + 1).padStart(2, "0"))]);
  const MANUAL_PARTS = new Set(Array.from({ length: 8 }, (_, index) => "part_" + (index + 1)));
  const STARTUP_BANDS = ["under_1s", "1_to_2s", "2_to_3s", "3_to_4s", "4_to_5s", "5_to_6s", "6_to_7s", "7_to_8s", "8s_or_more"];
  const STARTUP_STAGES = ["pre_bundle", "bundle", "engine", "i18n", "recovery", "interface", "runtime", "unknown"];
  const STARTUP_REASONS = ["timeout", "script_load", "module_import", "js_type_error", "js_reference_error", "js_syntax_error", "js_range_error", "js_security_error", "js_other_error", "unhandled_rejection", "unknown"];
  const STARTUP_ASSETS = ["index", "app_bundle", "startup_mjs", "startup_engine", "startup_ui", "i18n", "styles", "config", "version", "build_update", "metrics", "resources", "external", "unknown"];
  const STARTUP_PHASES = ["ttfb", "bundle", "engine", "i18n", "recovery", "interface", "runtime"];
  const STARTUP_CACHE = ["cold", "warm", "mixed", "unknown"];
  const STARTUP_NAV = ["navigate", "reload", "back_forward", "prerender", "unknown"];
  const STARTUP_CONN = ["slow_2g", "2g", "3g", "4g", "offline", "unknown"];
  const STARTUP_BROWSERS = ["chrome_lt93", "chrome_93_109", "chrome_110_129", "chrome_130_plus", "firefox_lt104", "firefox_104_plus", "safari_lt15_4", "safari_15_4_plus", "other"];
  const STARTUP_STAGE_SET = new Set(STARTUP_STAGES);
  const STARTUP_REASON_SET = new Set(STARTUP_REASONS);
  const STARTUP_ASSET_SET = new Set(STARTUP_ASSETS);
  const STARTUP_FAIL_PAIRS = STARTUP_STAGES.flatMap(stage => STARTUP_REASONS.map(reason => `${stage}:${reason}`));
  const STARTUP_FAIL_PAIR_SET = new Set(STARTUP_FAIL_PAIRS);
  const DAY = 86400000;
  const HOUR = 3600000;
  const SAMPLE_MS = 5000;
  const INPUT_IDLE_MS = 60000;
  const MAX_COUNT = 2147483647;
  const MAX_MS = Number.MAX_SAFE_INTEGER;
  const MAX_DURATION_MS = 35 * DAY;
  const MAX_BODY_BYTES = 48 * 1024;
  const MAX_RESPONSE_BYTES = 48 * 1024;
  const MAX_JOURNAL_BYTES = 256 * 1024;
  const MAX_OUTBOX_RECORD_CHARS = MAX_BODY_BYTES + 4096;
  const MAX_SESSION_RECORD_CHARS = 32 * 1024;
  const MAX_BUILD_MARKER_CHARS = 4096;
  const MAX_OUTBOX_SESSIONS = 20;
  const MAX_OUTBOX_BYTES = 512 * 1024;
  const MAX_RECOVERY_REPORTS = 8;
  const document = scope.document;
  const surfaceValue = document.querySelector('meta[name="webmars-surface"]')?.content || "app";
  const surface = SURFACES.has(surfaceValue) ? surfaceValue : "app";
  const manual = surface === "manual";
  const prefix = manual ? "webmars-manual-metrics" : "webmars-metrics";
  const SESSION_KEY = prefix + "-session-v4";
  const JOURNAL_KEY = prefix + "-transmissions-v4";
  const VISIT_KEY = prefix + "-last-visit-v1";
  const CONTEXT_KEY = "webmars-metrics-context-v1";
  const OUTBOX_PREFIX = prefix + "-pending-v4:";
  const sourceKinds = new Set(["direct", "search", "social", "internal", "other"]);
  const returnKinds = new Set(["new", "same_day", "days_1_6", "days_7_30", "older"]);
  function storage(name) { try { return scope[name]; } catch { return null; } }
  const local = storage("localStorage"), tab = storage("sessionStorage");
  function read(store, key) { try { return store?.getItem(key); } catch { return null; } }
  function write(store, key, value) { try { store?.setItem(key, value); } catch { /* Memory-only collection is sufficient. */ } }
  function remove(store, key) { try { store?.removeItem(key); } catch {} }
  function parseBounded(value, maximumCharacters) {
    if (typeof value !== "string" || value.length > maximumCharacters) return null;
    try { return JSON.parse(value); } catch { return null; }
  }
  async function readBoundedResponseText(response) {
    const body = response?.body;
    const contentLength = response?.headers?.get?.("content-length");
    const tooLarge = () => {
      const error = new RangeError(`Metrics response exceeds the ${MAX_RESPONSE_BYTES}-byte limit.`);
      error.code = "ERR_RESPONSE_TOO_LARGE";
      return error;
    };
    if (typeof contentLength === "string" && /^\d+$/.test(contentLength)
        && Number(contentLength) > MAX_RESPONSE_BYTES) {
      try { await body?.cancel(); } catch { /* preserve the size-limit error */ }
      throw tooLarge();
    }
    if (!body || typeof body.getReader !== "function") {
      throw new TypeError("Metrics response has no readable body.");
    }
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunkSize = value?.byteLength;
        if (!Number.isSafeInteger(chunkSize) || chunkSize < 0) {
          throw new TypeError("Metrics response stream yielded a non-byte chunk.");
        }
        if (size + chunkSize > MAX_RESPONSE_BYTES) throw tooLarge();
        size += chunkSize;
        chunks.push(decoder.decode(value, { stream: true }));
      }
      chunks.push(decoder.decode());
      return chunks.join("");
    } catch (error) {
      try { await reader.cancel(error); } catch { /* preserve the original error */ }
      throw error;
    } finally {
      reader.releaseLock();
    }
  }
  function integer(value, maximum = MAX_MS) { return Number.isSafeInteger(value) && value >= 0 && value <= maximum; }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function emit(name) { try { scope.dispatchEvent?.(new Event(name)); } catch { /* UI diagnostics are optional. */ } }
  function bytes(value) {
    try { if (scope.TextEncoder) return new scope.TextEncoder().encode(value).length; } catch {}
    return value.length * 3;
  }
  const memoryOutbox = new Map();
  function validPendingReport(report) {
    if (!report || report.v !== 4 || !/^[a-f0-9]{32}$/.test(report.session || "") || !integer(report.seq)
        || !["start", "hour", "close"].includes(report.phase) || !integer(report.started_ms) || !integer(report.sent_ms)
        || report.started_ms > report.sent_ms || typeof report.ready !== "boolean" || (!report.ready && report.phase !== "close")) return false;
    if (Object.keys(report).some(key => !["v", "session", "seq", "phase", "started_ms", "sent_ms", "ready", "meta", "totals"].includes(key))) return false;
    const meta = report.meta;
    if (!meta || Object.keys(meta).length !== 9 || !/^(?:[0-9]{12}|[0-9]{6}\.[0-9]{2}\.[0-9]{4}|unknown)$/.test(meta.build || "")
        || !LANGUAGES.has(meta.language) && meta.language !== "other"
        || !["touch", "pointer"].includes(meta.device) || !["public", "internal", "test"].includes(meta.context)
        || !["none", "webdriver"].includes(meta.automation) || !sourceKinds.has(meta.source)
        || !returnKinds.has(meta.returning) || !["app", "manual"].includes(meta.surface) || typeof meta.trusted_input !== "boolean") return false;
    const totals = report.totals || {};
    if (typeof totals !== "object" || Array.isArray(totals)) return false;
    return JSON.stringify(totals) === JSON.stringify(cleanTotals(totals));
  }
  function preferredPending(key, first, second) {
    const valid = value => value?.endpoint === endpoint && integer(value.saved_at)
      && validPendingReport(value.report) && key === OUTBOX_PREFIX + value.report.session;
    if (!valid(first)) return second;
    if (!valid(second)) return first;
    if (first.report.seq !== second.report.seq) return first.report.seq > second.report.seq ? first : second;
    const latest = first.saved_at >= second.saved_at ? first : second;
    return { ...latest, rejected: first.rejected === true || second.rejected === true };
  }
  function storedPending() {
    const found = new Map(memoryOutbox);
    try {
      for (let index = 0; index < local.length; index++) {
        const key = local.key(index);
        if (typeof key === "string" && key.startsWith(OUTBOX_PREFIX)) {
          found.set(key, preferredPending(key, found.get(key), parseBounded(read(local, key), MAX_OUTBOX_RECORD_CHARS)));
        }
      }
    } catch { /* Storage can be unavailable; current-document recovery still works. */ }
    const now = Date.now(), result = [];
    for (const [key, value] of found) {
      const report = value?.report;
      const valid = value?.endpoint === endpoint && integer(value?.saved_at) && validPendingReport(report)
        && key === OUTBOX_PREFIX + report.session
        && value.saved_at >= now - MAX_DURATION_MS && bytes(JSON.stringify(report)) <= MAX_BODY_BYTES;
      if (valid) result.push({ key, ...value });
      else { remove(local, key); memoryOutbox.delete(key); }
    }
    result.sort((first, second) => second.saved_at - first.saved_at);
    let total = 0;
    return result.filter((value, index) => {
      total += bytes(JSON.stringify(value));
      if (index < MAX_OUTBOX_SESSIONS && total <= MAX_OUTBOX_BYTES) return true;
      remove(local, value.key); memoryOutbox.delete(value.key); return false;
    });
  }
  function persistReport(report) {
    const key = OUTBOX_PREFIX + report.session;
    const value = { endpoint, saved_at: Math.max(0, Date.now()), report: clone(report), rejected: false };
    memoryOutbox.set(key, value);
    write(local, key, JSON.stringify(value));
    storedPending();
  }
  function settleReports(reports, rejected = false) {
    for (const report of reports) {
      const key = OUTBOX_PREFIX + report.session;
      const value = preferredPending(key, memoryOutbox.get(key), parseBounded(read(local, key), MAX_OUTBOX_RECORD_CHARS));
      // An old acknowledgement must not discard a more recent cumulative report.
      if (value?.endpoint !== endpoint || value.report?.seq !== report.seq) continue;
      if (rejected) {
        const quarantined = { ...value, rejected: true };
        memoryOutbox.set(key, quarantined); write(local, key, JSON.stringify(quarantined));
      } else { remove(local, key); memoryOutbox.delete(key); }
    }
  }
  function recoveryEnvelope(report) {
    const reports = [report];
    const pending = storedPending().filter(value => !value.rejected && value.report.session !== report.session)
      .sort((first, second) => first.saved_at - second.saved_at);
    for (const value of pending) {
      if (reports.length >= MAX_RECOVERY_REPORTS) break;
      const candidate = { v: 5, reports: [...reports, value.report] };
      if (bytes(JSON.stringify(candidate)) <= MAX_BODY_BYTES) reports.push(value.report);
    }
    return reports.length === 1 ? report : { v: 5, reports };
  }
  let endpoint = null;
  try {
    const candidate = new URL(config?.endpoint || "", scope.location.href);
    if (config?.enabled === true && candidate.origin === scope.location.origin && !candidate.search && !candidate.hash
        && !candidate.username && !candidate.password && candidate.href.length <= 2048) endpoint = candidate.href;
  } catch { /* A bad configuration disables collection. */ }
  let context = ["internal", "test"].includes(config?.context) ? config.context
    : read(local, CONTEXT_KEY) === "internal" ? "internal" : "public";
  const enabled = Boolean(endpoint && (surface === "app" || manual));
  const unsupported = () => false;
  const emptyAPI = {
    version: 4, track: unsupported, trackBuildUpdate: async () => true, trackOperationTime: unsupported,
    trackHeartbeat: unsupported, trackHeartbeatMs: unsupported, exampleOpened: unsupported,
    getSessionId: () => null, getAssociationId: () => null, rotateAssociation: () => null,
    getContext: () => context, setContext: unsupported, rotateSession: () => null,
    getTransmissions: () => ({ entries: [] }), clearTransmissions() {}, getSnapshot: () => null
  };
  // The Manual hosted inside the app contributes chapters to the app visit,
  // without counting its iframe as another visible session or sending requests.
  if (manual) {
    let parentUsage;
    try { if (scope.parent && scope.parent !== scope && scope.parent.location.origin === scope.location.origin) parentUsage = scope.parent.WebMarsUsage; } catch {}
    if (parentUsage?.version === 4 && typeof parentUsage.track === "function") {
      scope.WebMarsUsage = Object.freeze({ ...emptyAPI,
        track: (event, detail) => event === "manual_chapter_view" && MANUAL_PARTS.has(detail)
          ? parentUsage.track(event, detail) : false,
        getSessionId: () => parentUsage.getSessionId(),
        getAssociationId: () => parentUsage.getAssociationId?.(),
        getContext: () => parentUsage.getContext(),
        getTransmissions: () => parentUsage.getTransmissions()
      });
      return;
    }
  }
  if (!enabled) { scope.WebMarsUsage = Object.freeze(emptyAPI); return; }

  function sourceCategory() {
    try {
      const host = new URL(document.referrer).hostname.toLowerCase();
      if (host === scope.location.hostname) return "internal";
      if (/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(host)) return "search";
      if (/(^|\.)(youtube\.com|youtu\.be|reddit\.com|linkedin\.com|facebook\.com|instagram\.com|t\.co|x\.com)$/.test(host)) return "social";
      return "other";
    } catch { return "direct"; }
  }
  function cleanMap(value, allowed, maximum = MAX_COUNT) {
    const result = {};
    if (value && typeof value === "object") {
      for (const key of allowed) if (integer(value[key], maximum) && value[key] > 0) result[key] = value[key];
    }
    return result;
  }
  function cleanMeasure(value, failed = false) {
    const result = {};
    for (const key of ["count", ...(failed ? ["failed"] : []), "total_ms", "max_ms"]) {
      if (integer(value?.[key], key === "count" || key === "failed" ? MAX_COUNT : MAX_DURATION_MS) && value[key] > 0) result[key] = value[key];
    }
    if (result.failed > (result.count || 0)) result.failed = result.count || 0;
    if (failed) {
      const bands = cleanMap(value?.bands, STARTUP_BANDS);
      if (Object.keys(bands).length) result.bands = bands;
    }
    return result;
  }
  function cleanSimpleMeasure(value, includeHidden = false) {
    const result = {};
    for (const key of ["count", "total_ms", "max_ms", ...(includeHidden ? ["hidden_count"] : [])]) {
      const cap = key === "count" || key === "hidden_count" ? MAX_COUNT : MAX_DURATION_MS;
      if (integer(value?.[key], cap) && value[key] > 0) result[key] = value[key];
    }
    if (result.max_ms > (result.total_ms || 0)) delete result.max_ms;
    return result;
  }
  function cleanStartupDiag(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const result = {};
    const okVisible = cleanSimpleMeasure(value.ok_visible);
    if (Object.keys(okVisible).length) result.ok_visible = okVisible;
    if (integer(value.ok_hidden, MAX_COUNT) && value.ok_hidden > 0) result.ok_hidden = value.ok_hidden;
    const failed = cleanSimpleMeasure(value.failed, true);
    if (Object.keys(failed).length) result.failed = failed;
    const phases = {};
    if (value.phases && typeof value.phases === "object" && !Array.isArray(value.phases)) {
      for (const phase of STARTUP_PHASES) {
        const measure = cleanSimpleMeasure(value.phases[phase]);
        if (Object.keys(measure).length) phases[phase] = measure;
      }
    }
    if (Object.keys(phases).length) result.phases = phases;
    for (const [key, allowed] of [
      ["cache", STARTUP_CACHE], ["nav", STARTUP_NAV], ["conn", STARTUP_CONN], ["browsers", STARTUP_BROWSERS],
      ["fail_stages", STARTUP_STAGES], ["fail_reasons", STARTUP_REASONS], ["fail_assets", STARTUP_ASSETS],
      ["fail_browsers", STARTUP_BROWSERS], ["fail_pairs", STARTUP_FAIL_PAIRS]
    ]) {
      const map = cleanMap(value[key], allowed);
      if (Object.keys(map).length) result[key] = map;
    }
    return result;
  }
  function cleanTotals(value = {}) {
    const totals = {};
    for (const key of ["visible_ms", "active_ms", "reloads"]) {
      if (integer(value[key], key === "reloads" ? MAX_COUNT : MAX_DURATION_MS) && value[key] > 0) totals[key] = value[key];
    }
    for (const [key, allowed, maximum] of [
      ["actions", ACTIONS, MAX_COUNT], ["tools", TOOLS, MAX_COUNT], ["features", FEATURES, MAX_COUNT],
      ["examples", EXAMPLES, MAX_COUNT], ["windows_ms", WINDOW_CATEGORIES, MAX_DURATION_MS],
      ["errors", OPERATION_ERRORS, MAX_COUNT], ["manual", MANUAL_PARTS, MAX_COUNT]
    ]) {
      const map = cleanMap(value[key], allowed, maximum);
      if (Object.keys(map).length) totals[key] = map;
    }
    const startup = cleanMeasure(value.startup, true);
    if (Object.keys(startup).length) totals.startup = startup;
    const startupDiag = cleanStartupDiag(value.startup_diag);
    if (Object.keys(startupDiag).length) totals.startup_diag = startupDiag;
    const operations = {};
    for (const key of OPERATION_TIMES) {
      const measure = cleanMeasure(value.operations?.[key]);
      if (Object.keys(measure).length) operations[key] = measure;
    }
    if (Object.keys(operations).length) totals.operations = operations;
    const updates = cleanMap(value.updates, ["attempted", "completed"]);
    if (Object.keys(updates).length) totals.updates = updates;
    return totals;
  }
  function randomId() {
    const random = new Uint8Array(16);
    try { scope.crypto.getRandomValues(random); } catch { return null; }
    return Array.from(random, value => value.toString(16).padStart(2, "0")).join("");
  }
  function freshSession(now) {
    const id = randomId();
    if (!id) return null;
    const storedLast = read(local, VISIT_KEY);
    const last = typeof storedLast === "string" && storedLast.length <= 32 ? Number(storedLast) : NaN;
    const days = last > 0 && last <= now ? Math.floor((now - last) / DAY) : null;
    write(local, VISIT_KEY, String(now));
    return {
      id, association: randomId() || id,
      started_ms: now, seq: 0, start_sent: false, ready: false, next_hour_ms: now + HOUR, hour_remaining_ms: HOUR,
      source: sourceCategory(), returning: days === null ? "new" : days === 0 ? "same_day"
        : days < 7 ? "days_1_6" : days < 31 ? "days_7_30" : "older",
      trusted_input: false, totals: {}, seen_updates: []
    };
  }
  function restoredSession(now) {
    const value = parseBounded(read(tab, SESSION_KEY), MAX_SESSION_RECORD_CHARS);
    if (!value || !/^[a-f0-9]{32}$/.test(value.id) || !integer(value.started_ms)
        || !integer(value.seq) || value.seq === MAX_MS || !sourceKinds.has(value.source) || !returnKinds.has(value.returning)) return null;
    return {
      id: value.id, association: /^[a-f0-9]{32}$/.test(value.association || "") ? value.association : value.id,
      started_ms: value.started_ms, seq: value.seq,
      start_sent: value.start_sent === true, ready: value.ready === true,
      next_hour_ms: integer(value.next_hour_ms) ? value.next_hour_ms : now + HOUR,
      hour_remaining_ms: integer(value.hour_remaining_ms, HOUR) ? value.hour_remaining_ms
        : Math.min(HOUR, Math.max(0, (value.next_hour_ms || now + HOUR) - now)),
      source: value.source, returning: value.returning, trusted_input: value.trusted_input === true,
      totals: cleanTotals(value.totals),
      seen_updates: Array.isArray(value.seen_updates) ? value.seen_updates.filter(key =>
        /^(attempted|completed):[a-f0-9]{32}$/.test(key)).slice(-256) : []
    };
  }
  let navigationType;
  try { navigationType = scope.performance?.getEntriesByType?.("navigation")?.[0]?.type; } catch {}
  function isBuildReload() {
    try {
      const directTarget = new URL(scope.location.href).searchParams.get("__webmars_update");
      const marker = parseBounded(read(tab, "webmars:build-update"), MAX_BUILD_MARKER_CHARS);
      // The synchronous updater cleans its URL before this deferred script runs.
      const handoff = scope.WebMarsBuildUpdate?.arrival;
      const target = directTarget || (scope.WebMarsBuildUpdate?.isReload === true && handoff?.to === marker?.to
        && handoff?.from === marker?.from && handoff?.id === marker?.id && handoff?.createdAt === marker?.createdAt ? handoff.to : null);
      const artifact = document.querySelector('meta[name="webmars-build-id"]')?.content || scope.WebMarsAppVersion?.id;
      return /^[a-f0-9]{64}$/.test(target || "") && marker?.to === target && artifact === target
        && /^[a-f0-9]{64}$/.test(marker.from || "") && marker.from !== marker.to
        && (marker.id === null || /^[a-f0-9]{32}$/.test(marker.id || ""))
        && Number.isFinite(marker.createdAt) && marker.createdAt <= Date.now() && Date.now() - marker.createdAt < DAY;
    } catch { return false; }
  }
  let session = navigationType === "reload" || isBuildReload() ? restoredSession(Date.now()) : null;
  const resumed = Boolean(session);
  session ||= freshSession(Date.now());
  if (!session) { scope.WebMarsUsage = Object.freeze(emptyAPI); return; }
  let entries = [], journalSequence = 0;
  function save() { write(tab, SESSION_KEY, JSON.stringify(session)); }
  function trimJournal() {
    while (entries.length > 100 || (entries.length && bytes(JSON.stringify(entries)) > MAX_JOURNAL_BYTES)) entries.shift();
  }
  function saveJournal() {
    trimJournal();
    write(tab, JOURNAL_KEY, JSON.stringify({ session: session.id, entries }));
  }
  function journalChanged() { saveJournal(); emit("webmars:transmissions"); }
  const previousJournal = resumed ? parseBounded(read(tab, JOURNAL_KEY), MAX_JOURNAL_BYTES) : null;
  if (previousJournal?.session === session.id && Array.isArray(previousJournal.entries)) {
    entries = previousJournal.entries.filter(entry => entry && integer(entry.id) && entry.destination === endpoint
      && ((entry.payload?.v === 4 && entry.payload.session === session.id)
        || (entry.payload?.v === 5 && Array.isArray(entry.payload.reports)
          && entry.payload.reports.some(report => report?.session === session.id)))).slice(-100);
    for (const entry of entries) {
      // The previous document can disappear before observing the response.
      // Keep any known HTTP result; an unobserved result is not a failure or
      // evidence that fetch was accepted into a browser delivery queue.
      entry.pending = false;
      if (entry.transport === "fetch") entry.queued = false;
    }
    journalSequence = entries.reduce((maximum, entry) => Math.max(maximum, entry.id), 0);
  }
  function add(target, key, amount = 1, maximum = MAX_COUNT) {
    target[key] = Math.min(maximum, (target[key] || 0) + amount);
  }
  function countMap(name, key, amount = 1, maximum = MAX_COUNT) {
    const map = session.totals[name] || (session.totals[name] = {});
    add(map, key, amount, maximum);
  }
  if (resumed) add(session.totals, "reloads");
  save();
  saveJournal();

  let documentClosed = false;
  let runtimeReady = scope.__webMarsRuntimeReady === true;
  let scriptsReady = scope.__marsWebAppBootstrapped === true;
  let startupMeasured = false;
  let startupFailed = scope.__webMarsStartupFailed === true;
  let documentReady = false;
  let lastInput = null;
  const monoStartFallback = Date.now();
  const monotonic = () => (scope.performance && typeof scope.performance.now === "function")
    ? scope.performance.now()
    : (Date.now() - monoStartFallback);
  let hourlyDeadline = monotonic() + session.hour_remaining_ms;
  const visible = () => document.visibilityState === "visible";
  const focused = () => document.hasFocus?.() === true;
  let previousMono = monotonic();
  let previousVisible = visible();
  let previousFocused = focused();
  let previousWindows = new Set();

  function visibleWindows() {
    const result = new Set();
    if (surface !== "app" || !documentReady || !visible() || typeof document.elementFromPoint !== "function") return result;
    const desktop = document.getElementById?.("mars-desktop");
    if (!desktop) return result;
    const viewport = scope.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? document.documentElement.clientWidth);
    const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
    for (const win of desktop.querySelectorAll(".desktop-window")) {
      if (win.matches(".window-hidden, .window-minimized, [hidden]")) continue;
      let target = win, category = NATIVE_WINDOWS[win.id];
      if (win.id === "window-main") {
        target = win.querySelector(".main-tab-panel.active");
        category = MAIN_PANELS[target?.id];
      } else if (/^window-help(?:-(?:about|doc|manual|welcome-\d+))?$/.test(win.id)) category = "help";
      else if (/^window-(?:interface|runtime-memory|mini-c|cloud-server)-preferences(?:-\d+)?$/.test(win.id)) category = "settings";
      else if (win.id === "window-tool-" + win.dataset.toolId && TOOLS.has(win.dataset.toolId)) category = "tool_" + win.dataset.toolId;
      if (!WINDOW_CATEGORIES.has(category) || result.has(category)
          || target.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
      const rect = target.getBoundingClientRect();
      const x = Math.max(left, rect.left), y = Math.max(top, rect.top);
      const width = Math.min(right, rect.right) - x, height = Math.min(bottom, rect.bottom) - y;
      if (width > 0 && height > 0 && WINDOW_PROBE_POINTS.some(row => WINDOW_PROBE_POINTS.some(column =>
        target.contains(document.elementFromPoint(x + width * column, y + height * row))))) result.add(category);
    }
    return result;
  }
  function sample() {
    const at = monotonic();
    const elapsed = Math.max(0, Math.min(SAMPLE_MS, at - previousMono));
    previousMono = at;
    if (!documentClosed && previousVisible && elapsed > 0) {
      const milliseconds = Math.round(elapsed);
      add(session.totals, "visible_ms", milliseconds, MAX_DURATION_MS);
      if (previousFocused && lastInput !== null) {
        const active = Math.max(0, Math.min(at, lastInput + INPUT_IDLE_MS) - Math.max(at - elapsed, lastInput));
        if (active > 0) add(session.totals, "active_ms", Math.round(active), MAX_DURATION_MS);
      }
      for (const category of previousWindows) countMap("windows_ms", category, milliseconds, MAX_DURATION_MS);
    }
    previousVisible = visible();
    previousFocused = focused();
    previousWindows = documentClosed ? new Set() : visibleWindows();
    session.hour_remaining_ms = Math.min(HOUR, Math.max(0, Math.round(hourlyDeadline - at)));
    save();
  }
  function metadata() {
    const language = String(scope.WebMarsI18n?.getLanguage?.() || document.documentElement.lang || "en").split("-")[0];
    const build = scope.WebMarsAppVersion?.build;
    return {
      build: /^(?:[0-9]{12}|[0-9]{6}\.[0-9]{2}\.[0-9]{4})$/.test(build || "") ? build : "unknown",
      language: LANGUAGES.has(language) ? language : "other",
      device: scope.matchMedia?.("(pointer: coarse)")?.matches ? "touch" : "pointer",
      context, automation: scope.navigator?.webdriver === true ? "webdriver" : "none",
      source: session.source, returning: session.returning, surface,
      trusted_input: session.trusted_input === true
    };
  }
  function recordAttempt(payload, body, transport, beaconOnly = false, report = payload) {
    const sessionId = session.id, started = monotonic();
    const entry = { id: ++journalSequence, at: Date.now(), destination: endpoint, method: "POST",
      payload, phase: report.phase, recovered_reports: payload.v === 5 ? payload.reports.length - 1 : 0,
      duration_ms: null, status: null, response: null, error: null,
      pending: !beaconOnly, queued: false, transport };
    entries.push(entry);
    journalChanged();
    const finish = () => {
      entry.duration_ms = Math.max(0, Math.round(monotonic() - started));
      entry.pending = false;
      if (session.id === sessionId) journalChanged();
    };
    if (beaconOnly) {
      try {
        entry.queued = scope.navigator?.sendBeacon?.(endpoint, new Blob([body], { type: "application/json" })) === true;
        if (!entry.queued) entry.error = "Delivery unavailable";
      } catch { entry.error = "Delivery unavailable"; }
      finish();
      return;
    }
    let request;
    try {
      request = scope.fetch(endpoint, { method: "POST", credentials: "omit", mode: "cors", redirect: "error",
        referrerPolicy: "no-referrer", cache: "no-store", keepalive: report.phase === "close",
        headers: { "Content-Type": "application/json" }, body });
    } catch { request = Promise.reject(new Error("Network error")); }
    Promise.resolve(request).then(response => {
      entry.status = Number.isInteger(response?.status) ? response.status : null;
      const reports = payload.v === 5 ? payload.reports : [payload];
      if (response?.status === 204) settleReports(reports);
      if (response?.status !== 204 && typeof response?.body?.getReader === "function") {
        return readBoundedResponseText(response).then(text => {
          entry.response = String(text).slice(0, 2048);
          if (payload.v !== 5) {
            if (response.status === 400 || response.status === 413 || response.status === 422) {
              settleReports(reports, true);
              entry.rejected_reports = reports.length;
              entry.error = "Reports rejected";
            }
            return;
          }
          if (response.status !== 200) return;
          const result = parseBounded(text, MAX_RESPONSE_BYTES);
          if (!Array.isArray(result?.accepted) || !Array.isArray(result?.rejected)) {
            entry.error = "Invalid delivery acknowledgement"; return;
          }
          const matching = values => reports.filter(report => values.some(value => value?.session === report.session && value.seq === report.seq));
          settleReports(matching(result.accepted));
          const rejected = matching(result.rejected.filter(value => value?.status === 400));
          settleReports(rejected, true);
          entry.rejected_reports = rejected.length;
          if (rejected.length) entry.error = "Reports rejected";
        });
      }
    }).catch(error => {
      entry.error ||= error?.code === "ERR_RESPONSE_TOO_LARGE" ? "Response too large" : "Network error";
      if (entry.status === null && report.phase === "close" && session.id === sessionId
          && typeof scope.navigator?.sendBeacon === "function") {
        recordAttempt(payload, body, "beacon", true, report);
      }
    }).finally(finish);
  }
  function sendBatch(phase) {
    if (phase === "start" && (session.start_sent || !documentReady)) return false;
    if (session.seq >= MAX_MS) return false;
    sample();
    const now = Math.max(session.started_ms, Date.now());
    session.seq += 1;
    if (phase === "start") session.start_sent = true;
    if (phase === "start" || phase === "hour") {
      session.next_hour_ms = now + HOUR;
      session.hour_remaining_ms = HOUR;
      hourlyDeadline = monotonic() + HOUR;
    }
    // Persist before attempting delivery: a reload must never reuse a sequence.
    save();
    const payload = {
      v: 4, session: session.id, seq: session.seq, phase,
      started_ms: session.started_ms, sent_ms: now, ready: session.ready === true,
      meta: metadata(), totals: cleanTotals(session.totals)
    };
    persistReport(payload);
    const wire = recoveryEnvelope(payload);
    const body = JSON.stringify(wire);
    if (bytes(body) > MAX_BODY_BYTES) return false;
    if (typeof scope.fetch === "function") recordAttempt(wire, body, "fetch", false, payload);
    else if (phase === "close") recordAttempt(wire, body, "beacon", true, payload);
    return true;
  }
  function browserBucket() {
    const ua = String(scope.navigator?.userAgent || "");
    const chrome = /(?:Chrome|CriOS)\/(\d+)/.exec(ua);
    if (chrome) {
      const major = Number(chrome[1]);
      if (major < 93) return "chrome_lt93";
      if (major < 110) return "chrome_93_109";
      if (major < 130) return "chrome_110_129";
      return "chrome_130_plus";
    }
    const firefox = /Firefox\/(\d+)/.exec(ua);
    if (firefox) return Number(firefox[1]) < 104 ? "firefox_lt104" : "firefox_104_plus";
    const safari = /Version\/(\d+)\.(\d+).*Safari\//.exec(ua);
    if (safari) {
      const major = Number(safari[1]), minor = Number(safari[2]);
      return major < 15 || (major === 15 && minor < 4) ? "safari_lt15_4" : "safari_15_4_plus";
    }
    return "other";
  }
  function startupCacheBucket() {
    try {
      const entries = scope.performance?.getEntriesByType?.("resource") || [];
      let seen = 0, cached = 0, transferred = 0;
      for (const entry of entries) {
        const name = String(entry?.name || "");
        if (!/startup-engine\.js|startup-ui\.js|app\.bundle\.js|styles\.css|\/i18n\/[a-z]{2}\.js/.test(name)) continue;
        if (!Number.isFinite(entry?.decodedBodySize) || entry.decodedBodySize <= 0) continue;
        seen += 1;
        if (entry.transferSize === 0) cached += 1;
        else transferred += 1;
      }
      if (!seen) return "unknown";
      if (cached === seen) return "warm";
      if (transferred === seen) return "cold";
      return "mixed";
    } catch { return "unknown"; }
  }
  function startupNavBucket() {
    return STARTUP_NAV.includes(navigationType) ? navigationType : "unknown";
  }
  function startupConnBucket() {
    if (scope.navigator?.onLine === false) return "offline";
    const eff = String(scope.navigator?.connection?.effectiveType || "").toLowerCase();
    if (eff === "slow-2g") return "slow_2g";
    if (eff === "2g" || eff === "3g" || eff === "4g") return eff;
    return "unknown";
  }
  function isExtensionStartupEvent(event) {
    const ext = /^(?:chrome|moz|ms-browser|safari(?:-web)?)-extension:\/\//i;
    if (event?.type === "error" && ext.test(String(event?.filename || ""))) return true;
    if (event?.type === "unhandledrejection") {
      const stack = String(event?.reason?.stack || "");
      const match = stack.match(/(?:chrome|moz|ms-browser|safari(?:-web)?)-extension:\/\/[^\s)]+/i);
      if (match && !stack.includes(scope.location?.origin || "")) return true;
    }
    return false;
  }
  function recordSimpleMeasure(target, milliseconds, hidden = false) {
    add(target, "count");
    if (hidden) add(target, "hidden_count");
    if (milliseconds > 0) {
      add(target, "total_ms", milliseconds, MAX_DURATION_MS);
      target.max_ms = Math.max(target.max_ms || 0, milliseconds);
    }
  }
  function recordStartupPhases(diag, trace, readyMs) {
    const marks = trace?.marks || {};
    let ttfb = null;
    try {
      const nav = scope.performance?.getEntriesByType?.("navigation")?.[0];
      if (nav && Number.isFinite(nav.responseStart) && Number.isFinite(nav.requestStart) && nav.responseStart >= nav.requestStart) {
        ttfb = Math.round(nav.responseStart - nav.requestStart);
      }
    } catch {}
    const span = (from, to) => (Number.isFinite(from) && Number.isFinite(to) && to >= from) ? Math.round(to - from) : null;
    const htmlMs = Number.isFinite(marks.html_ms) ? marks.html_ms : null;
    const bundleMs = span(htmlMs, marks.bundle_load_ms);
    const engineMs = span(marks.start_ms, marks.engine_done_ms);
    const i18nMs = span(marks.engine_done_ms, marks.i18n_done_ms);
    const recoveryMs = span(marks.i18n_done_ms, marks.recovery_done_ms);
    const uiEndMs = Number.isFinite(marks.runtime_init_start_ms)
      ? marks.runtime_init_start_ms
      : (Number.isFinite(marks.interface_done_ms) ? marks.interface_done_ms : marks.runtime_ready_ms);
    const interfaceMs = span(marks.recovery_done_ms, uiEndMs);
    const runtimeStartMs = Number.isFinite(marks.runtime_init_start_ms) ? marks.runtime_init_start_ms : marks.interface_done_ms;
    const runtimeEndMs = Number.isFinite(marks.runtime_ready_ms) ? marks.runtime_ready_ms : readyMs;
    const runtimeMs = span(runtimeStartMs, runtimeEndMs);
    const entries = { ttfb, bundle: bundleMs, engine: engineMs, i18n: i18nMs, recovery: recoveryMs, interface: interfaceMs, runtime: runtimeMs };
    for (const phase of STARTUP_PHASES) {
      const duration = entries[phase];
      if (duration === null || duration < 0 || duration > MAX_DURATION_MS) continue;
      const phases = diag.phases || (diag.phases = {});
      recordSimpleMeasure(phases[phase] || (phases[phase] = {}), duration);
    }
  }
  function recordStartup(ok) {
    if (startupMeasured || surface !== "app") return;
    startupMeasured = true;
    const trace = scope.__webMarsStartupTrace;
    const hidden = (trace && trace.hidden_ever === true) || document.visibilityState !== "visible";
    const failureAt = scope.__webMarsStartupFailureAtMs;
    const marks = trace && trace.marks;
    const readyMark = marks && Number.isFinite(marks.usable_ms)
      ? marks.usable_ms
      : (marks && Number.isFinite(marks.runtime_ready_ms) ? marks.runtime_ready_ms : null);
    const measured = !ok
      ? (Number.isFinite(failureAt) ? failureAt : monotonic())
      : (readyMark !== null ? readyMark : monotonic());
    const milliseconds = Math.max(0, Math.min(MAX_DURATION_MS, Math.round(measured)));
    const browser = browserBucket();
    const stats = session.totals.startup || (session.totals.startup = {});
    add(stats, "count");
    if (!ok) {
      add(stats, "failed");
    } else if (!hidden) {
      const bands = stats.bands || (stats.bands = {});
      add(bands, STARTUP_BANDS[Math.min(8, Math.floor(milliseconds / 1000))]);
      add(stats, "total_ms", milliseconds, MAX_DURATION_MS);
      stats.max_ms = Math.max(stats.max_ms || 0, milliseconds);
    }
    const diag = session.totals.startup_diag || (session.totals.startup_diag = {});
    add(diag.cache || (diag.cache = {}), startupCacheBucket());
    add(diag.nav || (diag.nav = {}), startupNavBucket());
    add(diag.conn || (diag.conn = {}), startupConnBucket());
    add(diag.browsers || (diag.browsers = {}), browser);
    if (ok) {
      if (hidden) add(diag, "ok_hidden");
      else {
        recordSimpleMeasure(diag.ok_visible || (diag.ok_visible = {}), milliseconds);
        recordStartupPhases(diag, trace, milliseconds);
      }
    } else {
      recordSimpleMeasure(diag.failed || (diag.failed = {}), milliseconds, hidden);
      const failure = (trace && trace.failure) || {};
      const stage = STARTUP_STAGE_SET.has(failure.stage) ? failure.stage : (STARTUP_STAGE_SET.has(trace && trace.stage) ? trace.stage : "unknown");
      const reason = STARTUP_REASON_SET.has(failure.reason) ? failure.reason : "unknown";
      const asset = STARTUP_ASSET_SET.has(failure.asset) ? failure.asset : "unknown";
      const pair = `${stage}:${reason}`;
      add(diag.fail_stages || (diag.fail_stages = {}), stage);
      add(diag.fail_reasons || (diag.fail_reasons = {}), reason);
      add(diag.fail_assets || (diag.fail_assets = {}), asset);
      add(diag.fail_browsers || (diag.fail_browsers = {}), browser);
      if (STARTUP_FAIL_PAIR_SET.has(pair)) add(diag.fail_pairs || (diag.fail_pairs = {}), pair);
    }
    save();
  }
  let observing = false;
  function observeWindows() {
    if (observing || surface !== "app" || typeof scope.MutationObserver !== "function") return;
    const desktop = document.getElementById?.("mars-desktop");
    if (!desktop) return;
    observing = true;
    const observer = new scope.MutationObserver(records => {
      if (records.some(record => record.type === "childList")) observe();
      sample();
    });
    function observe() {
      observer.disconnect();
      observer.observe(desktop, { childList: true });
      for (const node of desktop.querySelectorAll(".desktop-window, #window-main .main-tab-panel")) {
        observer.observe(node, { attributes: true, attributeFilter: ["class", "hidden"] });
      }
    }
    observe();
  }
  function markReady() {
    if (documentReady || (surface === "app" && (startupFailed || !runtimeReady || !scriptsReady))) return;
    if (surface === "app") recordStartup(true);
    documentReady = true;
    session.ready = true;
    previousWindows = visibleWindows();
    observeWindows();
    save();
    sendBatch("start");
  }
  function track(event, detail = "none") {
    if (documentClosed) return false;
    if (manual && event !== "manual_chapter_view" && event !== "page_view") return false;
    if (event === "manual_chapter_view") {
      if (!MANUAL_PARTS.has(detail)) return false;
      countMap("manual", detail);
    } else if (event === "tool_open" || event === "feature_use") {
      if (!(event === "tool_open" ? TOOLS : FEATURES).has(detail)) return false;
      countMap(event === "tool_open" ? "tools" : "features", detail);
    } else if (event === "example_open") {
      countMap("examples", EXAMPLES.has(detail) ? detail : "other");
    } else if (event === "operation_error") {
      if (!OPERATION_ERRORS.has(detail)) return false;
      countMap("errors", detail);
    } else if (ACTIONS.has(event)) {
      if (AUTH_EVENTS.has(event) && !["password", "google", "github", "microsoft", "discord", "apple", "facebook"].includes(detail)) return false;
      countMap("actions", event);
    } else return false;
    save();
    return true;
  }
  function trackOperationTime(detail, milliseconds) {
    if (documentClosed || !OPERATION_TIMES.has(detail) || !integer(milliseconds, MAX_DURATION_MS)) return false;
    const ops = session.totals.operations || (session.totals.operations = {});
    const stats = ops[detail] || (ops[detail] = {});
    add(stats, "count");
    add(stats, "total_ms", milliseconds, MAX_DURATION_MS);
    stats.max_ms = Math.max(stats.max_ms || 0, milliseconds);
    save();
    return true;
  }
  async function trackBuildUpdate(phase, transition) {
    if (documentClosed || !["attempted", "completed"].includes(phase)) return false;
    const id = transition?.id, from = transition?.from, to = transition?.to;
    if (!/^[a-f0-9]{32}$/.test(id || "") || !/^[a-f0-9]{64}$/.test(from || "")
        || !/^[a-f0-9]{64}$/.test(to || "") || from === to
        || (phase === "attempted" ? from : to) !== scope.WebMarsAppVersion?.id) return false;
    const key = phase + ":" + id;
    if (!session.seen_updates.includes(key)) {
      session.seen_updates.push(key);
      session.seen_updates = session.seen_updates.slice(-256);
      countMap("updates", phase);
      save();
    }
    return true;
  }
  function closeVisit() {
    if (documentClosed) return false;
    sample();
    documentClosed = true;
    previousWindows.clear();
    return sendBatch("close");
  }
  function newVisit() {
    const next = freshSession(Date.now());
    if (!next) return false;
    session = next;
    entries = [];
    journalSequence = 0;
    documentClosed = false;
    lastInput = null;
    previousMono = monotonic();
    previousVisible = visible();
    previousFocused = focused();
    previousWindows = visibleWindows();
    save();
    journalChanged();
    emit("webmars:metrics-session");
    if (documentReady) {
      session.ready = true;
      sendBatch("start");
    }
    return true;
  }
  function setContext(value) {
    if (!["public", "internal"].includes(value) || config?.context === "test") return false;
    context = value;
    write(local, CONTEXT_KEY, value);
    try { document.cookie = "webmars_metrics_context=" + value + "; Path=/; SameSite=Lax; Max-Age=31536000" + (scope.location.protocol === "https:" ? "; Secure" : ""); } catch {}
    save();
    return true;
  }
  scope.WebMarsUsage = Object.freeze({
    version: 4, track, trackBuildUpdate, trackOperationTime,
    trackHeartbeat: value => Number.isFinite(value) && value >= 0,
    trackHeartbeatMs: value => integer(value),
    exampleOpened(id) {
      const lesson = /^lesson(0[1-9]|1[0-5])(?:-|$)/.exec(String(id));
      return track("example_open", lesson ? "lesson" + lesson[1] : "other");
    },
    getSessionId: () => session.id,
    getAssociationId: () => session.association,
    rotateAssociation() {
      const next = randomId();
      if (next) { session.association = next; save(); emit("webmars:metrics-association"); }
      return session.association;
    },
    getContext: () => context, setContext,
    rotateSession(options) {
      if (options?.newVisit === true) { closeVisit(); newVisit(); }
      return session.id;
    },
    getTransmissions: () => ({ entries: clone(entries) }),
    clearTransmissions() { entries = []; journalChanged(); },
    getSnapshot: () => ({ session: session.id, started_ms: session.started_ms, ready: session.ready,
      meta: metadata(), totals: cleanTotals(session.totals) })
  });

  let lastInputSampleAt = 0;
  function input(event) {
    if (event.isTrusted !== true || documentClosed) return;
    const at = monotonic();
    lastInput = at;
    if (!session.trusted_input) {
      session.trusted_input = true;
      save();
    }
    // Avoid synchronous multi-window layout hit-testing and sessionStorage writes on every keystroke.
    if (at - lastInputSampleAt >= 2000) {
      lastInputSampleAt = at;
      sample();
    }
  }
  scope.addEventListener("pointerdown", input, { capture: true, passive: true });
  scope.addEventListener("keydown", input, { capture: true, passive: true });
  scope.addEventListener("focus", sample);
  scope.addEventListener("blur", sample);
  document.addEventListener("visibilitychange", sample);
  document.addEventListener("click", event => {
    if (event.target?.closest?.("a[data-launch-app]")) track("launch_app");
  });
  scope.addEventListener("storage", event => {
    if (event.key === CONTEXT_KEY && ["public", "internal"].includes(event.newValue)) setContext(event.newValue);
  });
  scope.addEventListener("webmars:ready", () => { runtimeReady = true; markReady(); });
  scope.addEventListener("webmars:scripts-loaded", event => {
    if (typeof event.detail?.ok !== "boolean") return;
    scriptsReady = event.detail.ok;
    if (event.detail.ok) markReady();
    else startupFailure(event, true);
  });
  function isBenignStartupError(event) {
    const message = String(event?.message || event?.reason?.message || event?.reason || "");
    const name = String(event?.reason?.name || event?.error?.name || "");
    return /ResizeObserver loop/i.test(message) || name === "AbortError";
  }
  function startupFailure(event, explicit = false) {
    if (surface !== "app" || documentReady) return;
    if (isExtensionStartupEvent(event) || isBenignStartupError(event)) return;
    startupFailed = true;
    scriptsReady = false;
    // Only explicit startup failures (bundle/module load or startup timeout)
    // may poison window.__webMarsStartupFailed and abort startWebMars().
    if (explicit) scope.__webMarsStartupFailed = true;
    if (!Number.isFinite(scope.__webMarsStartupFailureAtMs)) scope.__webMarsStartupFailureAtMs = monotonic();
    recordStartup(false);
    // Persist a close-phase failure snapshot to the localStorage outbox so crashes
    // before pagehide still recover on the next visit, while keeping network delivery
    // strictly close-only (sent once on pagehide with the same seq key).
    if (session.seq < MAX_MS) {
      const now = Math.max(session.started_ms, Date.now());
      persistReport({
        v: 4, session: session.id, seq: session.seq + 1, phase: "close",
        started_ms: session.started_ms, sent_ms: now, ready: false,
        meta: metadata(), totals: cleanTotals(session.totals)
      });
    }
  }
  scope.addEventListener("webmars:startup-failed", event => startupFailure(event, true));
  scope.addEventListener("error", event => startupFailure(event, false));
  scope.addEventListener("unhandledrejection", event => startupFailure(event, false));
  scope.addEventListener("pagehide", closeVisit);
  scope.addEventListener("pageshow", event => {
    if (event.persisted === true) newVisit();
  });
  scope.setInterval(() => {
    if (documentClosed) return;
    sample();
    if (documentReady && session.start_sent && session.ready && monotonic() >= hourlyDeadline) sendBatch("hour");
  }, SAMPLE_MS);
  if (manual) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", markReady, { once: true });
    else markReady();
  } else if (startupFailed) {
    startupFailure();
  } else if (runtimeReady && scriptsReady) {
    recordStartup(true);
    markReady();
  }
  emit("webmars:metrics-session");
})(window);
