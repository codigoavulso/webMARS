(() => {
  const scope = typeof window !== "undefined" ? window : globalThis;
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});
  const WINDOWS = [["60m", "Last 60 minutes"], ["6h", "Last 6 hours"], ["24h", "Last 24 hours"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
  const TABS = [["overview", "Overview"], ["analysis", "Analysis"], ["diagnostics", "Diagnostics"], ["resources", "Resources"],
    ["builds", "Builds"], ["manual", "Manual"], ["cloud", "Cloud"], ["transmissions", "Sent metrics"], ["processing", "Processing"]];
  const CLOUD_AUDIENCES = new Set(["public", "internal", "test", "all"]);
  const PRIMARY_METRICS = [["sessions", "Sessions with reports"], ["interacting_sessions", "Sessions with interaction"], ["visible_ms", "Visible time"], ["errors", "Error"]];
  const WINDOW_LABELS = { help: "Help", settings: "Settings", editor: "Editor", execute: "Execute", messages: "Messages", registers: "Registers", project_manager: "Project Manager" };
  const FEATURE_LABELS = { run: "Go", compile: "Compile", assemble: "Assemble", step: "Step", backstep: "Backstep", reset: "Reset", pause: "Pause",
    breakpoint: "Breakpoint", input_wait: "Input", project_manager: "Project Manager", project_save: "Save Project", project_import: "Import project",
    cloud_save: "Save Project", cloud_load: "Open Cloud Project...", help: "Help", teacher_kit: "Teacher Kit..." };
  const MANUAL_PARTS = ["Getting started", "Environment", "Programming", "Reference", "Explore", "Services and settings", "Learn and maintain", "Appendices"];
  const REPORT_PHASES = { start: "Start report", hour: "Hourly report", close: "Close report" };
  const STARTUP_BANDS = [["under_1s", "Under 1 second"], ["1_to_2s", "1 to under 2 seconds"], ["2_to_3s", "2 to under 3 seconds"],
    ["3_to_4s", "3 to under 4 seconds"], ["4_to_5s", "4 to under 5 seconds"], ["5_to_6s", "5 to under 6 seconds"],
    ["6_to_7s", "6 to under 7 seconds"], ["7_to_8s", "7 to under 8 seconds"], ["8s_or_more", "8 seconds or more"]];
  const STARTUP_PHASE_LABELS = { ttfb: "Server response (TTFB)", bundle: "Bundle download", engine: "Engine load", i18n: "Language catalog", recovery: "Project recovery", interface: "Interface load", runtime: "Runtime init" };
  const STARTUP_STAGE_LABELS = { pre_bundle: "Pre-bundle", bundle: "Bundle download", engine: "Engine load", i18n: "Language catalog", recovery: "Project recovery", interface: "Interface load", runtime: "Runtime init", unknown: "Unknown" };
  const STARTUP_REASON_LABELS = { timeout: "Timeout", script_load: "Script load error", module_import: "Module import error", js_type_error: "TypeError", js_reference_error: "ReferenceError", js_syntax_error: "SyntaxError", js_range_error: "RangeError", js_security_error: "SecurityError", js_other_error: "Runtime error", unhandled_rejection: "Unhandled rejection", unknown: "Unknown" };
  const STARTUP_BROWSER_LABELS = { chrome_lt93: "Chrome < 93", chrome_93_109: "Chrome 93-109", chrome_110_129: "Chrome 110-129", chrome_130_plus: "Chrome 130+", firefox_lt104: "Firefox < 104", firefox_104_plus: "Firefox 104+", safari_lt15_4: "Safari < 15.4", safari_15_4_plus: "Safari 15.4+", other: "Other" };
  const STARTUP_CONTEXT_LABELS = { cold: "Cold", warm: "Warm", mixed: "Mixed", navigate: "Navigate", reload: "Reload", back_forward: "Back/Forward", prerender: "Prerender", offline: "Offline", slow_2g: "Slow 2G", "2g": "2G", "3g": "3G", "4g": "4G", unknown: "Unknown" };
  const ERROR_DETAILS = {
    include: "Include files", lexical: "Lexical analysis", syntax: "Syntax", semantic: "Semantic analysis",
    subset: "Language subset", entry_point: "Entry point", codegen: "Code generation", internal: "Internal error",
    macro: "Macros", unknown_operator: "Unknown operator", operand_count: "Operand count", operand_format: "Operand format",
    undefined_symbol: "Undefined symbol", duplicate_label: "Duplicate label", directive: "Directives", memory_limit: "Memory limit",
    encoding: "Instruction encoding", program_arguments: "Program arguments", warning_as_error: "Warning treated as error",
    memory_read: "Memory read", memory_write: "Memory write", instruction_fetch: "Instruction fetch", invalid_input: "Invalid input",
    unsupported_syscall: "Unsupported system call", syscall: "System call", reserved_instruction: "Reserved instruction",
    overflow: "Arithmetic overflow", divide_by_zero: "Division by zero", break_instruction: "BREAK instruction",
    trap: "Trap", interrupt: "Interrupt", other: "Other"
  };
  const PROCESSING_OPERATIONS = {
    session_report: "Session report", event_ingest: "Metrics reception", legacy_heartbeat_ingest: "Metrics reception", compaction: "Sample consolidation",
    maintenance: "Maintenance", prune: "Maintenance", retention: "Maintenance",
    app_query: "Statistics query", query: "Statistics query", public_statistics: "Statistics query",
    web_query: "Web statistics", web_statistics: "Web statistics",
    app_cache_hit: "Cache reuse", app_cache_shared: "Shared calculations",
    client_load: "Statistics loading", client_render: "Interface rendering", client_cache_hit: "Cache reuse", http_rejection: "HTTP request"
  };
  function createStatisticsCache(limit = 35, maxAge = 30000) {
    const entries = new Map();
    const key = (period, audience) => `${period}:${audience}`;
    return {
      get(period, audience, now = Date.now()) {
        const id = key(period, audience), entry = entries.get(id);
        if (!entry) return null;
        entries.delete(id); entries.set(id, entry);
        const age = now - entry.at;
        return { data: entry.data, fresh: age >= 0 && age < maxAge };
      },
      set(period, audience, data, now = Date.now()) {
        const id = key(period, audience);
        entries.delete(id); entries.set(id, { data, at: now });
        while (entries.size > limit) entries.delete(entries.keys().next().value);
      },
      clear() { entries.clear(); }
    };
  }
  function processingReport(payload) {
    const data = payload?.processing || payload;
    if (!data || !Array.isArray(data.recent) || !data.totals || typeof data.totals !== "object" || Array.isArray(data.totals)) return null;
    return { ...data, through: payload.through || data.through };
  }
  function processingRows(data, client = []) {
    return [...(data?.recent || []).filter(row => row && typeof row === "object").slice(0, 2000).map(row => ({ ...row, source: "server" })),
      ...client.slice(-100).map(row => ({ ...row, source: "browser" }))]
      .sort((first, second) => Date.parse(second.started_at) - Date.parse(first.started_at));
  }

  function isSessionStatistics(data, period, audience) {
    return Boolean(data?.schema === 4 && data.window === period && data.audience === audience && data.totals
      && data.coverage && Array.isArray(data.timeline) && data.analysis && data.diagnostics && data.resources
      && Array.isArray(data.builds) && data.manual && data.collection && Number.isFinite(Date.parse(data.through)));
  }

  function buildRows(data) {
    const value = key => /^(?:\d{12}|\d{6}\.\d{2}\.\d{4})$/.test(key) ? Number(key.replaceAll(".", "")) : 0;
    return [...(data?.builds || [])].sort((a, b) => value(b.key) - value(a.key));
  }

  function transmissionStatus(entry) {
    if (entry.rejected_reports > 0) return "Reports rejected";
    if (typeof entry.status === "number") return String(entry.status);
    if (entry.pending) return "Loading...";
    if (entry.error) return "Error";
    if (entry.queued && entry.transport === "beacon") return "Queued; server response unavailable";
    return "Server response unavailable";
  }

  function statisticsUrl(scope, apiBase) {
    const api = new URL(apiBase || scope.WebMarsConfig?.backMarsApiBase || "/api", scope.location.origin);
    if (api.protocol !== "https:" && !(api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname))) throw new Error("Invalid statistics URL");
    api.pathname = api.pathname.replace(/\/$/, "") + "/statistics/metrics";
    api.search = ""; api.hash = "";
    const configured = scope.WebMarsConfig?.metrics?.statisticsEndpoint;
    const endpoint = configured ? new URL(configured, scope.location.origin) : api;
    if (endpoint.origin !== api.origin || endpoint.pathname !== api.pathname || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error("Invalid statistics URL");
    return endpoint;
  }

  function createUsageStatisticsWindow(refs, windowManager, translate, getTools = () => [], getApi = () => scope.WebMarsConfig?.backMarsApiBase || "/api") {
    const win = document.createElement("section");
    win.id = "window-usage-statistics";
    win.className = "desktop-window window-hidden tool-window dialog-window mobile-panel-window usage-stats-window";
    Object.assign(win.style, { left: "84px", top: "48px", width: "1120px", height: "680px", minWidth: "280px", minHeight: "280px" });
    const panel = (label, role, secondaryRole = "") => `<section class="usage-stats-panel"><h3 data-stat-label="${label}"></h3><div class="usage-stats-table-wrap" data-stat-role="${role}"></div>${secondaryRole ? `<div class="usage-stats-table-wrap" data-stat-role="${secondaryRole}"></div>` : ""}</section>`;
    win.innerHTML = `<div class="window-titlebar"><span class="window-title" data-stat-label="Usage statistics"></span><div class="window-controls">
      <button class="win-btn" data-win-action="min" type="button">_</button><button class="win-btn" data-win-action="max" type="button">[]</button><button class="win-btn win-btn-close" data-win-action="close" type="button">x</button></div></div>
      <div class="window-content usage-stats-content">
      <div class="usage-stats-toolbar usage-stats-controls"><label><span data-stat-label="Period"></span><select data-stat-role="window"></select></label>
      <label><span data-stat-label="Audience"></span><select data-stat-role="audience"></select></label><button class="tool-btn" type="button" data-stat-role="refresh" data-stat-label="Refresh"></button>
      <button class="tool-btn" type="button" data-stat-role="export" data-stat-label="Export CSV"></button><p class="usage-stats-status" data-stat-role="status" role="status"></p></div>
      <div class="usage-stats-tabs" role="tablist">${TABS.map(([id, label], index) => `<button type="button" class="tool-btn" role="tab" data-stat-tab="${id}" aria-controls="usage-stats-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-stat-label="${label}"></button>`).join("")}</div>
      <section data-stat-view="overview" id="usage-stats-overview" role="tabpanel"><p class="usage-stats-note" data-stat-label="These statistics cover the new collection format only."></p><p class="usage-stats-note" data-stat-label="Activity reported in the selected period, including sessions started earlier."></p>
      <p class="usage-stats-note" data-stat-role="coverage"></p><div class="usage-stats-kpis usage-stats-kpis-primary" data-stat-role="kpis-primary"></div>
      <section class="usage-stats-panel"><h3 data-stat-label="Activity over time"></h3><svg data-stat-role="trend-chart" class="usage-stats-chart" role="img" tabindex="0" aria-keyshortcuts="ArrowLeft ArrowRight Home End"></svg>
      <p data-stat-role="chart-help" class="usage-stats-note" aria-live="polite"></p><details><summary data-stat-label="Show values"></summary><div class="usage-stats-table-wrap" data-stat-role="trend-table"></div></details></section>
      ${panel("Observed results", "overview-totals")}${panel("Collection reports", "collection")}</section>
      <section data-stat-view="analysis" id="usage-stats-analysis" role="tabpanel" hidden>${panel("Languages", "analysis-language")}${panel("Input devices", "analysis-device")}${panel("Sources", "analysis-source")}${panel("Traffic classification", "analysis-classification")}</section>
      <section data-stat-view="diagnostics" id="usage-stats-diagnostics" role="tabpanel" hidden>${panel("App startup", "diagnostic-startup", "diagnostic-startup-bands")}<p class="usage-stats-note" data-stat-role="diagnostic-startup-note"></p>${panel("Startup phase timing", "diagnostic-startup-phases")}${panel("Startup failure causes", "diagnostic-startup-failures")}${panel("Startup context", "diagnostic-startup-context")}${panel("Operation duration", "diagnostic-operations")}${panel("Detailed errors", "diagnostic-errors")}${panel("Automatic updates", "diagnostic-updates")}</section>
      <section data-stat-view="resources" id="usage-stats-resources" role="tabpanel" hidden>${panel("Tools", "resources-tools")}${panel("Features", "resources-features")}${panel("Examples", "resources-examples")}${panel("Visible window time", "resources-windows")}</section>
      <section data-stat-view="builds" id="usage-stats-builds" role="tabpanel" hidden>${panel("Builds", "builds-table")}</section>
      <section data-stat-view="manual" id="usage-stats-manual" role="tabpanel" hidden>${panel("Manual", "manual-totals")}${panel("Part", "manual-parts")}</section>
      <section data-stat-view="cloud" id="usage-stats-cloud" role="tabpanel" hidden><section class="usage-stats-panel"><h3 data-stat-label="Server-confirmed Cloud activity"></h3><p class="usage-stats-note" data-stat-role="cloud-period"></p>
      <button class="tool-btn" data-stat-role="cloud-24h" data-stat-label="Last 24 hours" hidden></button><div class="usage-stats-table-wrap" data-stat-role="cloud-activity"></div></section></section>
      <section data-stat-view="transmissions" id="usage-stats-transmissions" class="usage-stats-panel" role="tabpanel" hidden><p class="usage-stats-note" data-stat-label="Requests sent by this browser in the current metrics session. Times are in milliseconds."></p><div class="usage-stats-table-wrap" data-stat-role="transmissions"></div></section>
      <section data-stat-view="processing" id="usage-stats-processing" class="usage-stats-panel" role="tabpanel" hidden><p class="usage-stats-note" data-stat-label="Server work covers the last 24 hours and survives restarts."></p>
      <p class="usage-stats-note" data-stat-label="Processing times can overlap and must not be added to the request duration."></p><p class="usage-stats-note" data-stat-role="processing-status"></p>
      <div class="usage-stats-table-wrap" data-stat-role="processing-totals"></div><details><summary data-stat-label="Processing"></summary><div class="usage-stats-table-wrap" data-stat-role="processing-operations"></div></details>
      <h3 data-stat-label="Recent operations"></h3><label><span data-stat-label="Processing"></span> <select data-stat-role="processing-operation"></select></label><div class="usage-stats-table-wrap" data-stat-role="processing-recent"></div><button class="tool-btn" type="button" data-stat-role="processing-earlier" data-stat-label="Load earlier processing" hidden></button></section></div>`;
    refs.windows.desktop.appendChild(win); windowManager.registerWindow(win);
    const field = name => win.querySelector(`[data-stat-role="${name}"]`);
    const state = { data: null, activeTab: "overview", loading: false, error: false, request: 0, controller: null,
      cloudData: null, cloudPending: false, cloudRequest: 0, cloudController: null,
      processingData: null, processingLoading: false, processingError: false, processingController: null, processingRequest: 0 };
    const statisticsCache = createStatisticsCache(), cloudCache = createStatisticsCache(12, 30000);
    const clientProcessing = [], clientOperations = new Map();
    const processingClock = () => scope.performance?.now?.() ?? Date.now();
    function recordClientProcess(operation, started, detail = {}) {
      const duration_ms = Math.max(0, Math.round((processingClock() - started) * 100) / 100);
      const row = { operation, duration_ms, started_at: new Date().toISOString(), status: "ok", ...detail };
      clientProcessing.push(row);
      if (clientProcessing.length > 100) clientProcessing.shift();
      const aggregate = clientOperations.get(operation) || { operation, operations: 0, failed: 0, total_duration_ms: 0, max_duration_ms: 0, cache_hits: 0 };
      aggregate.operations += 1;
      aggregate.failed += row.status === "error" ? 1 : 0;
      aggregate.total_duration_ms = Math.round((aggregate.total_duration_ms + duration_ms) * 100) / 100;
      aggregate.max_duration_ms = Math.max(aggregate.max_duration_ms, duration_ms);
      aggregate.cache_hits += row.cache === "hit" ? 1 : 0;
      clientOperations.set(operation, aggregate);
    }
    const locale = () => scope.WebMarsI18n?.getLanguage?.() || document.documentElement.lang || "en";
    const number = value => new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(Number(value) || 0);
    const count = value => value == null ? "—" : number(value);
    const milliseconds = value => value == null ? "—" : `${number(value)} ms`;
    const usageDuration = value => value == null ? "—" : value < 1000 ? milliseconds(value) : value < 60000 ? `${number(value / 1000)} s` : value < 3600000 ? `${number(value / 60000)} min` : `${number(value / 3600000)} h`;
    const el = (tag, className, value) => { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = String(value); return node; };
    const audienceLabel = key => translate({ public: "Public traffic", human: "Probable human", unknown: "Unclassified", internal: "Internal usage", test: "Tests", all: "All traffic", automated: "Probable automation" }[key] || key);
    function options(select, values) { for (const [value, label] of values) { const node = el("option"); node.value = value; node.dataset.statLabel = label; select.appendChild(node); } }
    options(field("window"), WINDOWS); field("window").value = "7d";
    options(field("audience"), [["public", "Public traffic"], ["human", "Probable human"], ["unknown", "Unclassified"], ["internal", "Internal usage"], ["test", "Tests"], ["automated", "Probable automation"], ["all", "All traffic"]]);
    options(field("processing-operation"), [["all", "All"], ...Object.entries(PROCESSING_OPERATIONS)]);
    function dateTime(value, timeZone = state.data?.time_zone) { const date = new Date(value); return Number.isFinite(+date) ? new Intl.DateTimeFormat(locale(), { dateStyle: "short", timeStyle: "short", timeZone }).format(date) : "—"; }
    function renderTable(target, columns, rows) {
      if (!rows.length) { target.textContent = translate("No data for these filters."); return; }
      const table = el("table", "usage-stats-table"), head = el("thead"), heading = el("tr"), body = el("tbody");
      for (const label of columns) { const cell = el("th", "", translate(label)); cell.scope = "col"; heading.appendChild(cell); }
      head.appendChild(heading);
      for (const values of rows) { const row = el("tr"); values.forEach((value, index) => { const cell = el(index ? "td" : "th"); if (!index) cell.scope = "row"; if (value instanceof Node) cell.appendChild(value); else cell.textContent = String(value ?? "—"); row.appendChild(cell); }); body.appendChild(row); }
      table.append(head, body); target.replaceChildren(table);
    }
    const toolLabel = key => getTools().find(tool => tool.id === key)?.label || key;
    const windowLabel = key => key.startsWith("tool_") ? toolLabel(key.slice(5)) : translate(WINDOW_LABELS[key] || key);
    function diagnosticLabel(key) {
      const [stage, ...rest] = String(key).split("_");
      const name = { compile: "Compile", assemble: "Assemble", run: "Execute" }[stage];
      const detail = rest.join("_");
      return name ? `${translate(name)} · ${translate({ ok: "OK", error: "Error", ...ERROR_DETAILS }[detail] || detail)}` : key;
    }
    function renderTimeline(data) {
      const rows = data?.timeline || [], target = field("trend-chart");
      target.replaceChildren(); target.setAttribute("viewBox", "0 0 800 200"); target.setAttribute("aria-label", translate("Activity over time"));
      field("chart-help").textContent = "";
      renderTable(field("trend-table"), ["Period", "Sessions", "Visible presence", "Interaction time", "Error"], rows.map(row => [dateTime(row.from), count(row.sessions), usageDuration(row.visible_ms), usageDuration(row.active_ms), count(row.errors)]));
      if (!rows.length) return;
      const maximum = Math.max(1, ...rows.map(row => row.sessions || 0)), stride = 750 / rows.length;
      const svg = (tag, attributes) => { const node = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); return node; };
      let selected = rows.length - 1;
      const inspect = index => { selected = Math.max(0, Math.min(rows.length - 1, index)); const row = rows[selected]; field("chart-help").textContent = `${dateTime(row.from)} · ${translate("Sessions")}: ${count(row.sessions)} · ${translate("Visible presence")}: ${usageDuration(row.visible_ms)}`; };
      rows.forEach((row, index) => { const height = 150 * (row.sessions || 0) / maximum; const bar = svg("rect", { x: 30 + index * stride, y: 165 - height, width: Math.max(1, stride * .8), height, class: "usage-stats-bar" }); bar.addEventListener("pointerdown", () => inspect(index)); bar.addEventListener("pointerenter", () => inspect(index)); target.appendChild(bar); });
      for (const index of [...new Set([0, Math.floor(rows.length / 2), rows.length - 1])]) { const text = svg("text", { x: Math.max(45, Math.min(750, 30 + index * stride)), y: 190, "text-anchor": "middle", class: "usage-stats-axis-label" }); text.textContent = dateTime(rows[index].from); target.appendChild(text); }
      target.onkeydown = event => { const indices = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: rows.length - 1 }; if (event.key in indices) { event.preventDefault(); inspect(indices[event.key]); } }; inspect(selected);
    }
    function renderOverview(data) {
      const totals = data?.totals || {};
      field("kpis-primary").replaceChildren(...PRIMARY_METRICS.map(([key, label]) => { const card = el("div", "usage-stats-kpi"); card.append(el("span", "", translate(label)), el("strong", "", key.endsWith("_ms") ? usageDuration(totals[key]) : count(totals[key]))); return card; }));
      const coverage = data?.coverage || {};
      field("coverage").textContent = [coverage.since ? `${translate("Collected since")} · ${dateTime(coverage.since)}` : "",
        coverage.activity_since ? `${translate("Activity detail available since")} · ${dateTime(coverage.activity_since)}` : "",
        coverage.missing_delta_reports ? translate("Partial activity data: {count} older reports have no interval detail.", { count: count(coverage.missing_delta_reports) }) : ""].filter(Boolean).join(" · ");
      renderTimeline(data);
      renderTable(field("overview-totals"), ["Measure", "Value"], [[translate("Sessions started"), count(totals.started_sessions)], [translate("Interaction time"), usageDuration(totals.active_ms)], [translate("Successful runs"), count(totals.successful_runs)], [translate("Close received"), count(totals.close_received_sessions)], [translate("Without close received"), count(totals.unconfirmed_close_sessions)]]);
      const collection = data?.collection || {};
      renderTable(field("collection"), ["Collection reports", "Count"], [[translate("All"), count(collection.reports)], [translate(REPORT_PHASES.start), count(collection.start_reports)], [translate(REPORT_PHASES.hour), count(collection.hour_reports)], [translate(REPORT_PHASES.close), count(collection.close_reports)]]);
    }
    function renderAnalysis(data) {
      for (const key of ["language", "device", "source", "classification"]) {
        const label = value => key === "classification" ? audienceLabel(value) : key === "device" ? translate({ touch: "Touch", pointer: "Pointer" }[value] || value) : key === "source" ? translate({ direct: "Direct", search: "Search engines", social: "Social networks", internal: "Internal navigation", other: "Other" }[value] || value) : value;
        renderTable(field(`analysis-${key}`), ["Group by", "Sessions"], (data?.analysis?.[key] || []).map(row => [label(row.key), count(row.sessions)]));
      }
    }
    function renderDiagnostics(data) {
      const diagnostics = data?.diagnostics || {}, startup = diagnostics.startup || {}, updates = diagnostics.updates || {};
      const okVisible = startup.ok_visible || null, failedDetail = startup.failed_detail || null;
      const summaryRows = [
        [translate("App startup"), count(startup.count), milliseconds(startup.mean_ms), milliseconds(startup.max_ms)],
        [translate("Startup failed"), count(startup.failures), failedDetail?.count ? milliseconds(failedDetail.mean_ms) : "—", failedDetail?.count ? milliseconds(failedDetail.max_ms) : "—"]
      ];
      if (okVisible?.count) {
        summaryRows.push([translate("App startup (visible tab)"), count(okVisible.count), milliseconds(okVisible.mean_ms), milliseconds(okVisible.max_ms)]);
        summaryRows.push([translate("Startup p50 / p95"), count(okVisible.count), milliseconds(okVisible.p50_ms), milliseconds(okVisible.p95_ms)]);
      }
      if (startup.ok_hidden) summaryRows.push([translate("App startup (hidden tab)"), count(startup.ok_hidden), "—", "—"]);
      if (startup.delayed_reports) summaryRows.push([translate("Delayed startup reports"), count(startup.delayed_reports), "—", "—"]);
      renderTable(field("diagnostic-startup"), ["Measure", "Count", "Mean", "Maximum"], summaryRows);
      const noteEl = field("diagnostic-startup-note");
      if (noteEl) noteEl.textContent = startup.delayed_reports ? translate("Delayed reports started earlier: {count}", { count: count(startup.delayed_reports) }) : "";
      const bands = new Map((startup.bands || []).map(row => [row.key, row]));
      renderTable(field("diagnostic-startup-bands"), ["Measure", "Sessions", "Count"], STARTUP_BANDS.map(([key, label]) => [translate(label), count(bands.get(key)?.sessions), count(bands.get(key)?.count)]));
      const phaseRows = (startup.phases || []).map(row => [translate(STARTUP_PHASE_LABELS[row.key] || row.key), count(row.count), milliseconds(row.mean_ms), milliseconds(row.max_ms)]);
      if (field("diagnostic-startup-phases")) renderTable(field("diagnostic-startup-phases"), ["Measure", "Count", "Mean", "Maximum"], phaseRows);
      const failureRows = [
        ...(startup.fail_pairs || []).map(row => {
          const [stage, reason] = String(row.key).split(":");
          return [`${translate(STARTUP_STAGE_LABELS[stage] || stage)} · ${translate(STARTUP_REASON_LABELS[reason] || reason)}`, count(row.count), count(row.sessions)];
        }),
        ...(startup.fail_assets || []).map(row => [`${translate("File")}: ${row.key}`, count(row.count), count(row.sessions)]),
        ...(startup.fail_browsers || []).map(row => [`${translate("Browser")}: ${translate(STARTUP_BROWSER_LABELS[row.key] || row.key)}`, count(row.count), count(row.sessions)])
      ];
      if (field("diagnostic-startup-failures")) renderTable(field("diagnostic-startup-failures"), ["Measure", "Count", "Sessions"], failureRows);
      const contextRows = [
        ...(startup.cache || []).map(row => [`${translate("Cache")}: ${translate(STARTUP_CONTEXT_LABELS[row.key] || row.key)}`, count(row.count), count(row.sessions)]),
        ...(startup.conn || []).map(row => [`${translate("Connection")}: ${translate(STARTUP_CONTEXT_LABELS[row.key] || row.key)}`, count(row.count), count(row.sessions)]),
        ...(startup.nav || []).map(row => [`${translate("Navigation")}: ${translate(STARTUP_CONTEXT_LABELS[row.key] || row.key)}`, count(row.count), count(row.sessions)]),
        ...(startup.browsers || []).map(row => [`${translate("Browser")}: ${translate(STARTUP_BROWSER_LABELS[row.key] || row.key)}`, count(row.count), count(row.sessions)])
      ];
      if (field("diagnostic-startup-context")) renderTable(field("diagnostic-startup-context"), ["Measure", "Count", "Sessions"], contextRows);
      renderTable(field("diagnostic-operations"), ["Action", "Count", "Mean", "Maximum"], (diagnostics.operations || []).map(row => [diagnosticLabel(row.key), count(row.count), milliseconds(row.mean_ms), milliseconds(row.max_ms)]));
      renderTable(field("diagnostic-errors"), ["Measure", "Count", "Sessions"], (diagnostics.errors || []).map(row => [diagnosticLabel(row.key), count(row.count), count(row.sessions)]));
      renderTable(field("diagnostic-updates"), ["Measure", "Count"], [[translate("Update reloads requested"), count(updates.attempted)], [translate("Updates confirmed"), count(updates.completed)]]);
    }
    function renderResources(data) {
      for (const kind of ["tools", "features", "examples"]) renderTable(field(`resources-${kind}`), ["Resources", "Count", "Sessions"], (data?.resources?.[kind] || []).map(row => [kind === "tools" ? toolLabel(row.key) : translate(FEATURE_LABELS[row.key] || row.key), count(row.uses), count(row.sessions)]));
      renderTable(field("resources-windows"), ["Measure", "Visible time", "Sessions"], (data?.resources?.windows || []).map(row => [windowLabel(row.key), usageDuration(row.milliseconds), count(row.sessions)]));
    }
    function renderManual(data) {
      const manual = data?.manual || {};
      renderTable(field("manual-totals"), ["Sessions", "Chapter views"], [[count(manual.sessions), count(manual.chapter_views)]]);
      renderTable(field("manual-parts"), ["Part", "Chapter views", "Sessions"], (manual.parts || []).map(row => {
        const partName = MANUAL_PARTS[Number(row.key.replace("part_", "")) - 1];
        return [partName ? translate(partName) : row.key, count(row.views), count(row.sessions)];
      }));
    }
    function renderCloud() {
      const period = field("window").value;
      field("cloud-24h").hidden = ["60m", "24h", "30d"].includes(period);
      field("cloud-period").textContent = state.cloudData ? `${translate("Updated")} · ${dateTime(state.cloudData.through * 1000)}` : "";
      if (!state.cloudData) { field("cloud-activity").textContent = translate(state.cloudPending ? "Loading..." : "Cloud activity is unavailable for this filter or installation."); return; }
      renderTable(field("cloud-activity"), ["Measure", "Value"], [[translate("Active Cloud accounts"), count(state.cloudData.active_accounts)], ...(state.cloudData.events || []).map(row => [String(row.event).replaceAll("_", " "), count(row.count)])]);
    }
    function render() {
      const local = state.activeTab === "transmissions" || state.activeTab === "processing";
      field("window").disabled = local; field("audience").disabled = local; field("refresh").disabled = state.activeTab === "transmissions"; field("export").disabled = local || state.loading || !state.data;
      if (state.activeTab === "transmissions") { renderTransmissions(); return; }
      if (state.activeTab === "processing") { renderProcessing(); return; }
      const data = state.data, started = processingClock();
      field("status").textContent = state.loading ? `${translate(data ? "Refreshing..." : "Loading...")}${data ? ` · ${translate("Updated")} · ${dateTime(data.through)}` : ""}` : state.error ? translate("Statistics are unavailable on this installation.") : data ? `${translate("Updated")} · ${dateTime(data.through)}` : "";
      try {
        if (state.activeTab === "overview") renderOverview(data);
        else if (state.activeTab === "analysis") renderAnalysis(data);
        else if (state.activeTab === "diagnostics") renderDiagnostics(data);
        else if (state.activeTab === "resources") renderResources(data);
        else if (state.activeTab === "builds") renderTable(field("builds-table"), ["Build", "Sessions", "Updated sessions"], buildRows(data).map(row => [row.key === "unknown" ? "—" : row.key, count(row.sessions), count(row.updated_sessions)]));
        else if (state.activeTab === "manual") renderManual(data);
        else if (state.activeTab === "cloud") renderCloud();
      } finally { recordClientProcess("client_render", started, { window: data?.window, audience: data?.audience }); }
    }
    function requestOptions(signal, timeout) {
      let controller = null;
      let timer = null;
      let onAbort = null;
      if (typeof AbortController === "function") {
        controller = new AbortController();
        if (signal?.aborted) controller.abort();
        else if (signal && typeof signal.addEventListener === "function") {
          onAbort = () => controller.abort();
          signal.addEventListener("abort", onAbort, { once: true });
        }
        timer = setTimeout(() => controller.abort(), timeout);
      }
      const options = {
        credentials: "include", mode: "cors", referrerPolicy: "no-referrer", cache: "no-store", redirect: "error",
        ...(controller ? { signal: controller.signal } : {})
      };
      options._cleanup = () => {
        if (timer !== null) clearTimeout(timer);
        if (onAbort && signal && typeof signal.removeEventListener === "function") signal.removeEventListener("abort", onAbort);
      };
      return options;
    }
    const fetchWithOptions = async (url, signal, timeout) => {
      const options = requestOptions(signal, timeout);
      const cleanup = options._cleanup;
      delete options._cleanup;
      try { return await scope.fetch(url, options); } finally { cleanup(); }
    };
    const statisticsEndpoint = () => statisticsUrl(scope, getApi());
    function checkAccess(response) {
      if (response.status === 401 || response.status === 403) {
        revoke();
        scope.dispatchEvent(new Event("webmars:statistics-access-denied"));
        throw new Error("Statistics access denied");
      }
    }
    function stopCloud() { state.cloudRequest += 1; state.cloudController?.abort(); state.cloudController = null; state.cloudPending = false; }
    function cloudWanted() { return state.activeTab === "cloud" && !state.loading && !state.error && state.data?.window === field("window").value && state.data?.audience === field("audience").value && ["60m", "24h", "30d"].includes(field("window").value) && CLOUD_AUDIENCES.has(field("audience").value) && document.visibilityState === "visible" && !win.classList.contains("window-hidden") && !win.classList.contains("window-minimized"); }
    async function loadCloud(force = false) {
      if (!cloudWanted()) { stopCloud(); return; }
      const period = field("window").value, audience = field("audience").value, cached = cloudCache.get(period, audience);
      if (cached) state.cloudData = cached.data;
      if (cached?.fresh && !force) { renderCloud(); return; }
      if (state.cloudPending && !force) return;
      stopCloud(); const request = ++state.cloudRequest; state.cloudController = new AbortController(); state.cloudPending = true; renderCloud();
      try { const api = new URL(getApi(), scope.location.origin); if (api.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(api.hostname)) return; api.pathname = api.pathname.replace(/\/$/, "") + "/statistics"; api.searchParams.set("window", period); api.searchParams.set("context", audience);
        const response = await fetchWithOptions(api.href, state.cloudController.signal, 3000); checkAccess(response); if (!response.ok) return;
        const readBoundedResponseText = scope.WebMarsModules?.httpResponse?.readBoundedResponseText;
        if (typeof readBoundedResponseText !== "function") throw new Error("Bounded HTTP response reader is unavailable.");
        const rawText = await readBoundedResponseText(response); const data = rawText ? JSON.parse(rawText) : null;
        if (request === state.cloudRequest && cloudWanted() && data.context === audience && Array.isArray(data.events)) { state.cloudData = data; cloudCache.set(period, audience, data); }
      } catch { /* Cloud is optional. */ } finally { if (request === state.cloudRequest) { state.cloudPending = false; renderCloud(); } }
    }
    async function load(force = false) {
      if (state.activeTab === "processing") return loadProcessing();
      if (state.activeTab === "transmissions") { renderTransmissions(); return; }
      const started = processingClock(), period = field("window").value, audience = field("audience").value, cached = statisticsCache.get(period, audience), cacheHit = Boolean(cached?.fresh && !force);
      const request = ++state.request; state.controller?.abort(); state.controller = new AbortController(); stopCloud();
      state.data = cached?.data || (state.data?.window === period && state.data?.audience === audience ? state.data : null);
      state.cloudData = cloudCache.get(period, audience)?.data || null; state.loading = !cacheHit; state.error = false; let outcome = "ok";
      render();
      try { if (cacheHit) return; const endpoint = statisticsEndpoint(); endpoint.searchParams.set("window", period); endpoint.searchParams.set("audience", audience); endpoint.searchParams.set("part", "sessions");
        const response = await fetchWithOptions(endpoint.href, state.controller.signal, 15000); checkAccess(response); if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const readBoundedResponseText = scope.WebMarsModules?.httpResponse?.readBoundedResponseText;
        if (typeof readBoundedResponseText !== "function") throw new Error("Bounded HTTP response reader is unavailable.");
        const rawText = await readBoundedResponseText(response); const data = rawText ? JSON.parse(rawText) : null; if (request !== state.request) return;
        if (!isSessionStatistics(data, period, audience)) throw new Error("Invalid session statistics response"); state.data = data; statisticsCache.set(period, audience, data);
      } catch { outcome = "error"; if (request === state.request) state.error = true; }
      finally { recordClientProcess(cacheHit ? "client_cache_hit" : "client_load", started, { window: period, audience, cache: cacheHit ? "hit" : "miss", status: request === state.request ? outcome : "skipped" }); if (request === state.request) { state.loading = false; render(); if (state.activeTab === "cloud") void loadCloud(force); } }
    }
    async function loadProcessing(earlier = false) {
      if (earlier && (!state.processingData?.history?.next_before || state.processingLoading)) return;
      const request = ++state.processingRequest;
      state.processingController?.abort();
      state.processingController = new AbortController();
      state.processingLoading = true;
      state.processingError = false;
      renderProcessing();
      try {
        const endpoint = statisticsEndpoint();
        endpoint.searchParams.set("window", "60m");
        endpoint.searchParams.set("part", "processing");
        if (earlier) endpoint.searchParams.set("before", state.processingData.history.next_before);
        const response = await fetchWithOptions(endpoint.href, state.processingController.signal, 5000);
        checkAccess(response);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const readBoundedResponseText = scope.WebMarsModules?.httpResponse?.readBoundedResponseText;
        if (typeof readBoundedResponseText !== "function") throw new Error("Bounded HTTP response reader is unavailable.");
        const rawText = await readBoundedResponseText(response); const data = processingReport(rawText ? JSON.parse(rawText) : null);
        if (!data) throw new Error("Invalid processing response");
        if (request === state.processingRequest) {
          const previous = earlier ? state.processingData.recent : [];
          const recent = [...new Map([...previous, ...data.recent].map(row => [`${row.id}:${row.started_at}`, row])).values()].slice(0, 2000);
          state.processingData = { ...data, recent };
        }
      } catch {
        if (request === state.processingRequest) state.processingError = true;
      } finally {
        if (request === state.processingRequest) {
          state.processingLoading = false;
          renderProcessing();
        }
      }
    }
    function renderProcessing() {
      const data = state.processingData, rows = processingRows(data, clientProcessing), filter = field("processing-operation").value;
      const status = state.processingLoading ? translate("Loading...") : state.processingError || data?.persistence_failures > 0 ? translate("Processing records are unavailable.") : data?.through ? `${translate("Updated")} · ${dateTime(data.through)}` : "";
      field("status").textContent = status; field("processing-status").textContent = `${status}${data?.since ? ` · ${translate("Collected since")} · ${dateTime(data.since)}` : ""}${data?.edge_rejections?.coverage_since ? ` · ${translate("Proxy rejections")} · ${translate("Collected since")} · ${dateTime(data.edge_rejections.coverage_since)}` : ""}`;
      const byOperation = [...(data?.by_operation || []).map(row => ({ ...row, source: "server" })), ...[...clientOperations.values()].map(row => ({ ...row, source: "browser" }))];
      const source = row => translate(row.source === "browser" ? "Browser" : "Server"), label = key => translate(PROCESSING_OPERATIONS[key] || String(key).replaceAll("_", " "));
      renderTable(field("processing-totals"), ["Source", "Operations", "Error", "Total duration", "Cache hits"], data ? [[translate("Server"), count(data.totals.operations), count(data.totals.failed), milliseconds(data.totals.total_duration_ms), count(data.totals.cache_hits)], [translate("Collector rejections"), count((data.by_operation || []).filter(row => row.operation === "http_rejection").reduce((sum, row) => sum + row.operations, 0)), "—", "—", "—"], [translate("Reports rejected"), count(data.totals.reports_rejected), "—", "—", "—"], [`${translate("Proxy rejections")}${data.edge_rejections?.partial ? ` · ${translate("Partial interval")}` : ""}`, count(data.edge_rejections?.available ? data.edge_rejections.total : null), "—", "—", "—"]] : []);
      const engine = row => ["legacy", "projected", "packed"].includes(row.engine) ? translate("Legacy metrics") : ["sessions_v4", "activity_v4"].includes(row.engine) ? translate("Sessions") : ["v4", "v5"].includes(row.engine) ? translate("Session report") : row.engine === "web" ? translate("Web statistics") : "—";
      renderTable(field("processing-operations"), ["Processing", "Source", "Engine", "Operations", "Total duration", "Maximum"], byOperation.map(row => [label(row.operation), source(row), engine(row), count(row.operations), milliseconds(row.total_duration_ms), milliseconds(row.max_duration_ms)]));
      renderTable(field("processing-recent"), ["Time", "Source", "Processing", "Engine", "Duration", "Status", "Rows read", "Rows consolidated"], rows.filter(row => filter === "all" || row.operation === filter).map(row => [dateTime(row.started_at), source(row), label(row.operation), engine(row), milliseconds(row.duration_ms), row.http_status ? String(row.http_status) : translate(row.status === "error" ? "Error" : row.status === "skipped" ? "Skipped" : "OK"), count(row.rows_read), count(row.rows_compacted)]));
      field("processing-earlier").hidden = !data?.history?.has_more || (data?.recent?.length || 0) >= 2000;
      field("processing-earlier").disabled = state.processingLoading;
    }
    function renderTransmissions() {
      field("status").textContent = "";
      const opened = new Set([...field("transmissions").querySelectorAll("details[open]")].map(node => node.dataset.transmission));
      const rows = [...(scope.WebMarsUsage?.getTransmissions?.().entries || [])].reverse().map(entry => {
        const detail = el("details"); detail.dataset.transmission = String(entry.id); detail.open = opened.has(String(entry.id)); detail.appendChild(el("summary", "", translate(REPORT_PHASES[entry.phase || entry.payload?.phase] || entry.payload?.event || entry.method)));
        detail.append(el("p", "", translate("Request content")), el("pre", "", JSON.stringify(entry.payload, null, 2)), el("p", "", translate("Server response")), el("pre", "", entry.error || entry.response || "—"));
        return [dateTime(entry.at), detail, entry.destination, milliseconds(entry.duration_ms), translate(transmissionStatus(entry))];
      });
      renderTable(field("transmissions"), ["Time", "Event", "Destination", "Duration", "Status"], rows);
    }
    function refreshTranslations() { win.querySelectorAll("[data-stat-label]").forEach(node => { node.textContent = translate(node.dataset.statLabel); }); render(); }
    field("window").addEventListener("change", () => { void load(); }); field("audience").addEventListener("change", () => { void load(); }); field("refresh").addEventListener("click", () => { void load(true); });
    field("processing-operation").addEventListener("change", renderProcessing);
    field("processing-earlier").addEventListener("click", () => { void loadProcessing(true); });
    field("cloud-24h").addEventListener("click", () => { field("window").value = "24h"; void load(); });
    scope.addEventListener("webmars:transmissions", () => { if (state.activeTab === "transmissions" && !win.classList.contains("window-hidden")) renderTransmissions(); });
    const tabs = [...win.querySelectorAll("[data-stat-tab]")];
    function selectTab(tab) {
      state.activeTab = tab.dataset.statTab; stopCloud();
      if (["processing", "transmissions"].includes(state.activeTab)) { state.request += 1; state.controller?.abort(); state.loading = false; }
      if (state.activeTab !== "processing") { state.processingRequest += 1; state.processingController?.abort(); state.processingLoading = false; }
      tabs.forEach(button => { const selected = button === tab; button.setAttribute("aria-selected", String(selected)); button.tabIndex = selected ? 0 : -1; });
      win.querySelectorAll("[data-stat-view]").forEach(panel => { panel.hidden = panel.dataset.statView !== state.activeTab; }); render();
      if (state.activeTab === "processing") void loadProcessing(); else if (state.activeTab === "cloud" && state.data) void loadCloud(); else if (state.activeTab !== "transmissions" && !state.data && !state.loading) void load();
    }
    tabs.forEach((tab, index) => { tab.id = `usage-stats-tab-${tab.dataset.statTab}`; win.querySelector(`[data-stat-view="${tab.dataset.statTab}"]`).setAttribute("aria-labelledby", tab.id); tab.addEventListener("click", () => selectTab(tab)); tab.addEventListener("keydown", event => { const indices = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }; if (event.key in indices) { event.preventDefault(); selectTab(tabs[indices[event.key]]); tabs[indices[event.key]].focus(); } }); });
    field("export").addEventListener("click", () => {
      if (!state.data || state.loading) return; const data = state.data;
      const rows = [["schema", data.schema, "window", data.window, "audience", data.audience], ["from", data.from, "through", data.through, "coverage_since", data.coverage.since, "activity_since", data.coverage.activity_since, "missing_delta_reports", data.coverage.missing_delta_reports, "interpretation", "reported_activity"], ["metric", "value"], ...Object.entries(data.totals), ["interval", "sessions", "visible_ms", "active_ms", "errors"], ...data.timeline.map(row => [row.from, row.sessions, row.visible_ms, row.active_ms, row.errors]), ["build", "sessions", "updated_sessions"], ...buildRows(data).map(row => [row.key, row.sessions, row.updated_sessions]), ["resource", "key", "uses", "sessions", "milliseconds"], ...["tools", "features", "examples", "windows"].flatMap(kind => (data.resources[kind] || []).map(row => [kind, row.key, row.uses, row.sessions, row.milliseconds])), ["error", "count", "sessions"], ...(data.diagnostics.errors || []).map(row => [row.key, row.count, row.sessions]), ["operation", "count", "mean_ms", "max_ms"], ...(data.diagnostics.operations || []).map(row => [row.key, row.count, row.mean_ms, row.max_ms]), ["manual_part", "views", "sessions"], ...(data.manual.parts || []).map(row => [row.key, row.views, row.sessions])];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`; const blob = new Blob(["\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob), link = el("a"); link.href = url; link.download = `webmars-${data.window}-${data.audience}.csv`; link.click(); scope.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    function closeRequests() { state.request += 1; state.controller?.abort(); state.loading = false; state.processingRequest += 1; state.processingController?.abort(); state.processingLoading = false; stopCloud(); }
    function revoke() {
      closeRequests(); statisticsCache.clear(); cloudCache.clear(); state.data = null; state.cloudData = null; state.processingData = null; clientProcessing.length = 0; clientOperations.clear();
      win.querySelectorAll(".usage-stats-table-wrap").forEach(node => node.replaceChildren());
      field("kpis-primary").replaceChildren();
      const chart = field("trend-chart"); chart.replaceChildren(); chart.onpointermove = chart.onfocus = chart.onkeydown = null;
      for (const role of ["status", "coverage", "chart-help", "processing-status", "cloud-period"]) field(role).textContent = "";
      if (typeof windowManager !== "undefined" && typeof windowManager?.hide === "function") windowManager.hide(win.id);
      else win.classList.add("window-hidden");
    }
    win.querySelector('[data-win-action="close"]').addEventListener("click", closeRequests); win.querySelector('[data-win-action="min"]').addEventListener("click", stopCloud);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") stopCloud(); });
    scope.setInterval(() => { if (document.visibilityState === "visible" && !win.classList.contains("window-hidden") && !win.classList.contains("window-minimized") && state.activeTab !== "transmissions" && !state.loading && !state.processingLoading) void load(); }, 60000);
    let width = 0; const observer = new ResizeObserver(entries => { const next = Math.round(entries[0]?.contentRect.width || 0); if (next > 0 && next !== width) { width = next; render(); } }); observer.observe(win);
    refreshTranslations();
    return { open() { windowManager.show(win.id); render(); void load(); }, refreshTranslations, revoke };
  }
  registry.usageStatistics = Object.freeze({ createUsageStatisticsWindow });
})();
