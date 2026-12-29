(function projectManagerModule(root) {
  "use strict";

  const LOCAL_LIBRARY_KEY = "mars45-web-project-library-v1";
  const LOCAL_PROJECT_KEY = "mars45-web-project-v1";
  const TRASH_KEY = "webmars-project-trash-v1";
  const MANAGER_ID = "window-project-manager";
  const LOCATIONS = Object.freeze([
    { id: "local", label: "On this device", icon: "▣" },
    { id: "cloud", label: "Cloud", icon: "☁" },
    { id: "public", label: "Public library", icon: "▤" },
    { id: "mine", label: "My publications", icon: "◈" },
    { id: "trash", label: "Recycle bin", icon: "♲" }
  ]);

  const t = (value, vars) => typeof root.WebMarsI18n?.t === "function"
    ? root.WebMarsI18n.t(value, vars)
    : String(value ?? "");

  function esc(value) {
    if (typeof root.escapeHtml === "function") return root.escapeHtml(String(value ?? ""));
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function stableId(prefix, value) {
    let hash = 2166136261;
    for (const ch of String(value || "")) {
      hash ^= ch.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return `${prefix}-${(hash >>> 0).toString(36)}`;
  }

  const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
  const MAX_PROJECT_FILE_COUNT = 4096;
  const MAX_PROJECT_METADATA_PATH_LENGTH = 1024;
  const MAX_PROJECT_PATH_SEGMENTS = 32 * 1024;

  function localRootPath(value) {
    const raw = String(value || "imported-project").trim().replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
    return /\.p$/i.test(raw) ? raw : `${raw}.p`;
  }

  function prepareLocalCopy(source, library) {
    const roots = new Set(library.map((entry) => localRootPath(entry.rootPath || entry.name).toLowerCase()));
    const ids = new Set(library.map((entry) => String(entry.id || "")));
    const stem = localRootPath(source.rootPath || source.name).replace(/\.p$/i, "");
    let candidate = `${stem}.p`, suffix = 2;
    while (roots.has(candidate.toLowerCase())) candidate = `${stem} (${suffix++}).p`;
    const baseId = root.crypto?.randomUUID?.() || stableId("local", candidate);
    let id = baseId;
    while (ids.has(id)) id = `${baseId}-${suffix++}`;
    const copy = { ...source, id, name: candidate.replace(/\.p$/i, ""), rootPath: candidate, isOpen: false, updatedAt: Date.now() };
    delete copy.deletedAt;
    delete copy.deletedFrom;
    return copy;
  }

  function validateImportedProject(source, options = {}) {
    if (!source || typeof source !== "object" || Array.isArray(source) || !Array.isArray(source.files)
      || source.files.length > MAX_PROJECT_FILE_COUNT
      || (source.folderPaths != null && (!Array.isArray(source.folderPaths) || source.folderPaths.length > MAX_PROJECT_FILE_COUNT))) throw new Error(t("Failed to load file."));
    for (const field of ["name", "rootPath"]) {
      if (source[field] == null) continue;
      const value = String(source[field]);
      if (value.length > MAX_PROJECT_METADATA_PATH_LENGTH || /[\x00-\x1f\x7f]/.test(value)) {
        throw new Error(t("Failed to load file."));
      }
    }
    if (source.rootPath != null && String(source.rootPath).trim()) {
      const rootPath = String(source.rootPath).trim().replaceAll("\\", "/");
      const rootSegments = rootPath.split("/");
      if (rootPath.startsWith("/") || /^[a-z]:/i.test(rootPath)
        || rootSegments.some((segment) => !segment.trim() || segment !== segment.trim() || [".", ".."].includes(segment))) {
        throw new Error(t("Failed to load file."));
      }
    }
    let totalPathSegments = 0;
    for (const folder of source.folderPaths ?? []) {
      if (typeof folder !== "string" || folder.length > 1024 || /[\x00-\x1f\x7f]/.test(folder)) {
        throw new Error(t("Failed to load file."));
      }
      const path = folder.trim().replaceAll("\\", "/");
      const parts = path.split("/");
      totalPathSegments += parts.length;
      if (totalPathSegments > MAX_PROJECT_PATH_SEGMENTS || path.startsWith("/") || /^[a-z]:/i.test(path)
          || parts.some(part => !part.trim() || [".", ".."].includes(part.trim()))) {
        throw new Error(t("Failed to load file."));
      }
    }
    let total = 0;
    for (const file of source.files) {
      if (!file || typeof file !== "object" || Array.isArray(file)) throw new Error(t("Failed to load file."));
      const path = String(file?.path || file?.name || "").replace(/\\/g, "/");
      const pathParts = path.split("/");
      totalPathSegments += pathParts.length;
      if ((!path && !options.allowLegacyFiles) || path.length > 1024 || path.startsWith("/") || /^[a-z]:/i.test(path)
        || totalPathSegments > MAX_PROJECT_PATH_SEGMENTS
        || (path && pathParts.some((part) => !part.trim() || part !== part.trim() || [".", ".."].includes(part.trim())))
        || /[\x00-\x1f\x7f]/.test(path)
        || (!options.allowLegacyFiles && typeof file.source !== "string")) throw new Error(t("Failed to load file."));
      const size = new TextEncoder().encode(String(file.source ?? "")).length;
      total += size;
      if (size > 2 * 1024 * 1024 || total > MAX_IMPORT_BYTES) throw new Error(t("Failed to load file."));
    }
  }

  function prepareRemoteProjectDocument(project, files) {
    if (!project || typeof project !== "object" || Array.isArray(project)) {
      throw new Error(t("Failed to load file."));
    }
    const candidate = { ...project, files };
    validateImportedProject(candidate, { allowLegacyFiles: true });
    return { files, folderPaths: candidate.folderPaths ?? [] };
  }

  function projectFilesFromMap(files) {
    if (!files || typeof files !== "object" || Array.isArray(files)) {
      throw new Error(t("Failed to load file."));
    }
    const entries = [];
    for (const path in files) {
      if (!Object.prototype.hasOwnProperty.call(files, path)) continue;
      if (entries.length >= MAX_PROJECT_FILE_COUNT) throw new Error(t("Failed to load file."));
      entries.push({ path, source: files[path] });
    }
    return entries;
  }

  function localProject(entry, index = 0) {
    if (!entry || typeof entry !== "object") return null;
    const rootPath = String(entry.rootPath || entry.name || `project-${index + 1}`).trim() || `project-${index + 1}`;
    const files = Array.isArray(entry.files) ? entry.files : [];
    const projectId = String(entry.id || stableId("local", rootPath));
    return {
      id: projectId,
      kind: "local",
      location: "local",
      name: String(entry.name || rootPath.replace(/\.p$/i, "") || "project"),
      path: rootPath,
      description: String(entry.description || ""),
      fileCount: files.length,
      updatedAt: Number(entry.updatedAt) || 0,
      createdAt: Number(entry.createdAt) || 0,
      source: entry,
      writable: true
    };
  }

  function readLocalProjects() {
    try {
      const raw = root.localStorage?.getItem(LOCAL_LIBRARY_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const projects = Array.isArray(parsed?.projects) ? parsed.projects : [];
      if (Array.isArray(parsed?.projects)) return projects.map(localProject).filter(Boolean);
      const current = root.localStorage?.getItem(LOCAL_PROJECT_KEY);
      const active = current ? localProject(JSON.parse(current)) : null;
      return active ? [active] : [];
    } catch {
      return [];
    }
  }

  async function readLocalProjectsAsync() {
    // Match the synchronous runtime's committed catalogue, even when empty.
    try { if (Array.isArray(JSON.parse(root.localStorage?.getItem(LOCAL_LIBRARY_KEY))?.projects)) return readLocalProjects(); } catch { /* recovery below */ }
    if (root.WebMarsModules?.startup?.projectLibraryRecovery?.unverified) return readLocalProjects();
    const repository = root.WebMarsProjectRepository;
    if (repository?.ready && typeof repository.listProjects === "function") {
      try {
        await repository.ready;
        const records = await repository.listProjects();
        if (records.length) return records.map((entry, index) => localProject({ ...(entry.project || entry), id: entry.id }, index)).filter(Boolean);
      } catch { /* the legacy snapshot remains the recovery path */ }
    }
    return readLocalProjects();
  }

  function readTrash() {
    try {
      const parsed = JSON.parse(root.localStorage?.getItem(TRASH_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter(item => item && typeof item === "object" && !Array.isArray(item))
        .map((item, index) => ({ ...localProject(item, index), deletedAt: item.deletedAt,
        deletedFrom: item.deletedFrom, kind: "trash", location: "trash", writable: true })) : [];
    } catch {
      return [];
    }
  }

  async function readTrashAsync() {
    try { if (Array.isArray(JSON.parse(root.localStorage?.getItem(TRASH_KEY)))) return readTrash(); } catch { /* recovery below */ }
    const repository = root.WebMarsProjectRepository;
    if (repository?.ready && typeof repository.listProjects === "function") {
      try {
        await repository.ready;
        const records = await repository.listProjects({ trash: true });
        if (records.length) return records.map((entry, index) => ({ ...localProject({ ...(entry.project || entry), id: entry.id }, index), deletedAt: entry.deletedAt, deletedFrom: entry.deletedFrom, kind: "trash", location: "trash", writable: true })).filter(Boolean);
      } catch { /* the legacy snapshot remains the recovery path */ }
    }
    return readTrash();
  }

  function apiBase() {
    return String(root.WebMarsModules?.publicLibrary?.config?.backMarsApiBase || root.WebMarsConfig?.backMarsApiBase || "").replace(/\/$/, "");
  }

  function cloudProjectApiPath(id) {
    const makePath = root.WebMarsModules?.cloudClient?.cloudProjectPath;
    if (typeof makePath !== "function") throw new Error("Cloud project path validator is unavailable.");
    return makePath(id);
  }

  function publicationApiPath(slug, revision) {
    const makePath = root.WebMarsModules?.publicLibrary?.publicationApiPath;
    const path = typeof makePath === "function" ? makePath(slug, revision) : "";
    if (!path) throw new Error(t("Failed to load file."));
    return path;
  }

  async function requestJson(path, { signal, cloudScope, ...options } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) controller.abort();
    try {
      if (cloudScope) {
        return await root.WebMarsProjectManagerBridge.requestCloudJson(path, cloudScope, {
          ...options, signal: controller.signal
        });
      }
      const base = apiBase();
      if (!base) throw new Error("O serviço Cloud não está configurado.");
      const response = await fetch(`${base}${path}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        ...options,
        redirect: "error",
        signal: controller.signal
      });
      let payload = null;
      try {
        const readBoundedResponseText = root.WebMarsModules?.httpResponse?.readBoundedResponseText;
        if (typeof readBoundedResponseText !== "function") throw new Error("Bounded HTTP response reader is unavailable.");
        const rawText = await readBoundedResponseText(response);
        if (rawText) payload = JSON.parse(rawText);
      } catch { /* status below is authoritative */ }
      if (!response.ok) {
        const error = new Error(String(payload?.error || payload?.message || `HTTP ${response.status}`));
        error.status = response.status;
        throw error;
      }
      if (!payload || typeof payload !== "object") throw new Error(t("Failed to load file."));
      return payload;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async function loadPublication(item, signal) {
    if (item.source?.project) return item.source;
    const path = publicationApiPath(item.path);
    const pinned = item.location === "mine" && item.source?.latestRevision
      ? publicationApiPath(item.path, item.source.latestRevision) : null;
    const options = { signal, cloudScope: item.cloudScope, credentials: item.location === "mine" ? "include" : "omit" };
    if (pinned && item.source.status === "archived") return (await requestJson(pinned, options)).publication;
    try { return (await requestJson(path, options)).publication; }
    catch (error) {
      if (!pinned || ![404, 410].includes(error.status)) throw error;
      return (await requestJson(pinned, options)).publication;
    }
  }

  function ensureStyles() {
    if (document.getElementById("project-manager-styles")) return;
    const style = document.createElement("style");
    style.id = "project-manager-styles";
    style.textContent = `
      #${MANAGER_ID} { width:100%; height:100%; min-width:0; min-height:0; container-type:inline-size; }
      #${MANAGER_ID} > .window-titlebar { display:none; }
      #${MANAGER_ID} .pm-content { display:grid; grid-template-columns: 174px minmax(0,1fr); grid-template-rows:auto minmax(0,1fr) auto auto; height:100%; min-height:0; padding:0; overflow:hidden; background:var(--surface-sunken); color:var(--text); }
      #${MANAGER_ID} .pm-toolbar { grid-column:1/-1; display:flex; align-items:center; gap:8px; padding:4px 6px; min-height:30px; font-size:12px; border-bottom:1px solid var(--line-soft); background:var(--surface-raised); }
      #${MANAGER_ID} .pm-toolbar input { flex:1 1 260px; min-width:120px; background:var(--surface); color:var(--text); border:1px solid var(--line); border-radius:3px; padding:6px 8px; }
      #${MANAGER_ID} .pm-toolbar select, #${MANAGER_ID} .pm-toolbar button { min-height:24px; font:inherit; }
      #${MANAGER_ID} .pm-filters { position:absolute; z-index:20; bottom:calc(100% + 4px); right:0; display:flex; flex-wrap:wrap; gap:6px; width:min(360px, calc(100vw - 24px)); padding:9px; border:1px solid var(--line); border-radius:4px; box-shadow:0 8px 24px rgba(0,0,0,.32); background:var(--surface-raised); }
      #${MANAGER_ID} .pm-filters[hidden] { display:none; }
      #${MANAGER_ID} .pm-filters select { min-width:92px; background:var(--surface); color:var(--text); border:1px solid var(--line); padding:4px 6px; }
      #${MANAGER_ID} .pm-filter-wrap { position:relative; display:none; }
      #${MANAGER_ID} .pm-filter-wrap[data-visible="true"] { display:block; }
      #${MANAGER_ID} .pm-filter-actions { display:flex; justify-content:flex-end; gap:6px; width:100%; margin-top:2px; }
      #${MANAGER_ID} .pm-locations { grid-column:1; grid-row:2; padding:8px 6px; border-right:1px solid var(--line-soft); overflow:auto; contain:layout style paint; }
      #${MANAGER_ID} .pm-location { width:100%; display:flex; align-items:center; gap:6px; border:0; border-radius:3px; padding:8px 7px; font:inherit; font-size:12px; color:var(--text); background:transparent; text-align:left; cursor:pointer; }
      #${MANAGER_ID} .pm-location > span:nth-child(2) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      #${MANAGER_ID} .pm-location:hover { background:var(--surface-hover); }
      #${MANAGER_ID} .pm-location[aria-current="true"] { background:var(--accent); color:var(--text-on-accent); font-weight:600; }
      #${MANAGER_ID} .pm-location-count { margin-left:auto; opacity:.7; font-size:11px; }
      #${MANAGER_ID} .pm-list { grid-column:2; grid-row:2; min-width:0; overflow:auto; }
      #${MANAGER_ID} .pm-remote-host { grid-column:2; grid-row:2; height:100%; min-width:0; min-height:0; overflow:hidden; contain:layout style paint; }
      #${MANAGER_ID} .pm-file-area { grid-column:2/-1; grid-row:2; min-width:0; min-height:0; overflow:hidden; contain:layout style paint; }
      #${MANAGER_ID} .pm-quota { display:inline-flex; align-items:center; gap:6px; font-size:11px; color:var(--text-muted); margin-left:4px; white-space:nowrap; }
      #${MANAGER_ID} .pm-quota[hidden] { display:none; }
      #${MANAGER_ID} .pm-quota-bar { appearance:none; border:1px solid color-mix(in srgb, var(--text) 18%, transparent); inline-size:86px; block-size:8px; border-radius:999px; overflow:clip; background:color-mix(in srgb, var(--text) 11%, var(--surface-muted)); --pm-quota-fill:var(--accent); }
      #${MANAGER_ID} .pm-quota[data-level="warn"] .pm-quota-bar { --pm-quota-fill:var(--warning, #d97706); }
      #${MANAGER_ID} .pm-quota[data-level="danger"] .pm-quota-bar { --pm-quota-fill:var(--error, #dc2626); }
      #${MANAGER_ID} .pm-quota-bar::-webkit-progress-bar { background:transparent; }
      #${MANAGER_ID} .pm-quota-bar::-webkit-progress-value { background:var(--pm-quota-fill); border-radius:999px; transition:inline-size 0.25s ease; }
      #${MANAGER_ID} .pm-quota-bar::-moz-progress-bar { background:var(--pm-quota-fill); border-radius:999px; }
      @media (prefers-reduced-motion: reduce) { #${MANAGER_ID} .pm-quota-bar::-webkit-progress-value { transition:none; } }
      #${MANAGER_ID} .pm-dropzone { position:absolute; inset:6px; z-index:40; display:flex; align-items:center; justify-content:center; padding:18px; border:2px dashed var(--accent); border-radius:8px; background:color-mix(in srgb, var(--surface-raised) 92%, var(--accent) 8%); color:var(--text-heading, var(--text)); font-weight:600; font-size:14px; text-align:center; pointer-events:none; }
      #${MANAGER_ID} .pm-dropzone[hidden] { display:none; }
      #${MANAGER_ID} .pm-inspector-head { display:flex; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap; }
      #${MANAGER_ID} .pm-inspector-head strong { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      #${MANAGER_ID} .pm-inspector-meta { font-size:11px; color:var(--text-muted); white-space:nowrap; }
      #${MANAGER_ID} .pm-inspector-btn { min-height:22px; padding:1px 8px; font-size:11px; }
      #${MANAGER_ID} .pm-state-overlay { grid-column:2; grid-row:2; align-self:center; justify-self:center; z-index:8; display:flex; flex-direction:column; align-items:center; gap:10px; max-width:340px; padding:20px 24px; text-align:center; color:var(--text-muted); font-size:13px; background:var(--surface-raised); border:1px solid var(--line-soft); border-radius:8px; box-shadow:0 6px 20px rgba(0,0,0,.12); }
      #${MANAGER_ID} .pm-state-overlay[hidden] { display:none; }
      #${MANAGER_ID} .pm-state-overlay .pm-state-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; }
      #${MANAGER_ID} .pm-state-overlay button { min-height:28px; padding:4px 14px; font-size:12px; cursor:pointer; }
      #${MANAGER_ID} .pm-spinner { width:20px; height:20px; border:2px solid color-mix(in srgb, var(--text) 18%, transparent); border-top-color:var(--accent); border-radius:50%; animation:pm-spin 0.8s linear infinite; }
      @keyframes pm-spin { to { transform:rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { #${MANAGER_ID} .pm-spinner { animation:none; opacity:0.65; } }
      #${MANAGER_ID} .pm-content { position:relative; }
      #${MANAGER_ID}:has(.pm-state-overlay:not([hidden])) .fm-empty { visibility:hidden; }
      @container (max-width:520px) { #${MANAGER_ID} .pm-state-overlay { grid-column:1; grid-row:3; } }
      #${MANAGER_ID} .pm-file-area > .project-tree-host { height:100%; min-height:0; }
      #${MANAGER_ID} [hidden] { display:none !important; }
      #${MANAGER_ID} .pm-list table { width:100%; border-collapse:collapse; table-layout:fixed; }
      #${MANAGER_ID} .pm-list th, #${MANAGER_ID} .pm-list td { padding:8px 9px; border-bottom:1px solid var(--line-soft); text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      #${MANAGER_ID} .pm-list th { position:sticky; top:0; z-index:1; background:var(--surface-strong); font-size:11px; }
      #${MANAGER_ID} .pm-list tr { cursor:pointer; }
      #${MANAGER_ID} .pm-list tr:hover { background:var(--surface-hover); }
      #${MANAGER_ID} .pm-list tr[aria-selected="true"] { background:color-mix(in srgb, var(--accent) 28%, transparent); outline:1px solid var(--accent); outline-offset:-1px; }
      #${MANAGER_ID} .pm-list th:nth-child(1), #${MANAGER_ID} .pm-list td:nth-child(1) { width:36%; }
      #${MANAGER_ID} .pm-list th:nth-child(2), #${MANAGER_ID} .pm-list td:nth-child(2) { width:22%; }
      #${MANAGER_ID} .pm-list th:nth-child(3), #${MANAGER_ID} .pm-list td:nth-child(3) { width:18%; }
      #${MANAGER_ID} .pm-list th:nth-child(4), #${MANAGER_ID} .pm-list td:nth-child(4) { width:24%; }
      #${MANAGER_ID} .pm-inspector { grid-column:2; grid-row:3; max-height:190px; border-top:1px solid var(--line-soft); padding:8px; overflow:auto; font-size:12px; }
      #${MANAGER_ID} .pm-inspector pre { white-space:pre; overflow:auto; max-height:150px; font-size:12px; }
      #${MANAGER_ID} .pm-status { display:none; }
      #${MANAGER_ID} .pm-list { display:none; }
      #${MANAGER_ID} .pm-filters select { font-size:11px; min-height:22px; }
      #${MANAGER_ID} .pm-inspector h3 { margin:0 0 10px; font-size:15px; overflow-wrap:anywhere; }
      #${MANAGER_ID} .pm-inspector dl { display:grid; grid-template-columns:90px 1fr; gap:7px 10px; margin:0; font-size:12px; }
      #${MANAGER_ID} .pm-inspector dt { color:var(--text-muted); }
      #${MANAGER_ID} .pm-inspector dd { margin:0; overflow-wrap:anywhere; }
      #${MANAGER_ID} .pm-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:16px; }
      #${MANAGER_ID} .pm-actions button { flex:1 1 110px; min-height:30px; }
      #${MANAGER_ID} .pm-status { grid-column:1/-1; }
      #${MANAGER_ID} .pm-status-actions { position:relative; display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; gap:5px; }
      #${MANAGER_ID} .fm-status { flex-wrap:wrap; gap:6px; }
      #${MANAGER_ID} [data-fm-status-cells] { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
      #${MANAGER_ID} .pm-status-actions { margin-left:auto; }
      #${MANAGER_ID} .pm-status-actions button { min-height:24px; font:inherit; }
      #${MANAGER_ID} .pm-page { display:flex; align-items:center; gap:8px; }
      #${MANAGER_ID} .pm-page button { min-height:24px; }
      #${MANAGER_ID} .pm-empty { padding:28px 18px; color:var(--text-muted); }
      #${MANAGER_ID} .pm-error { padding:12px 16px; color:var(--error); }
      @container (max-width:760px) { #${MANAGER_ID} .pm-content { grid-template-columns:160px minmax(0,1fr); } }
      @container (max-width:520px) { #${MANAGER_ID} .pm-content { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto minmax(0,1fr) auto auto; } #${MANAGER_ID} .pm-locations { grid-column:1; grid-row:2; display:flex; overflow:auto; padding:3px; border-right:0; border-bottom:1px solid var(--line-soft); } #${MANAGER_ID} .pm-location { width:auto; min-width:max-content; padding:6px; } #${MANAGER_ID} .pm-list, #${MANAGER_ID} .pm-file-area, #${MANAGER_ID} .pm-remote-host { grid-column:1; grid-row:3; } #${MANAGER_ID} .pm-inspector { grid-column:1; grid-row:4; } #${MANAGER_ID} .pm-status { grid-row:5; } }
      @media (max-width:799px) and (max-height:360px) {
        .desktop-stacked #window-main:has(#main-panel-project.active) > .window-titlebar { display:none !important; }
        .desktop-stacked #window-main .mode-tabs { min-height:28px; height:28px; }
        #${MANAGER_ID}[data-location="local"] .pm-toolbar { display:none; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-body { padding:0; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main > .fm-toolbar { gap:3px; padding:2px 3px; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main > .fm-toolbar :is([data-fm-up], .fm-crumb, .fm-search, .fm-btn) { min-height:28px; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-status { display:flex; flex-wrap:nowrap; align-items:center; min-width:0; padding:2px 4px; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-status > [data-fm-status-cells],
        #${MANAGER_ID}[data-location="local"] #project-tree-main .pm-refresh,
        #${MANAGER_ID}[data-location="local"] #project-tree-main .pm-export { display:none !important; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main .pm-status-actions { flex-wrap:nowrap; justify-content:flex-end; gap:4px; }
        #${MANAGER_ID}[data-location="local"] #project-tree-main .pm-status-actions button { min-height:28px; }
        @media (max-height:320px) {
          #${MANAGER_ID}[data-location="local"] #project-tree-main > .fm-toolbar { grid-template-columns:auto minmax(0,1fr) auto; grid-template-rows:30px; align-items:center; }
          #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-toolbar > [data-fm-up] { grid-area:1 / 1 / 2 / 2; }
          #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-breadcrumb { display:none; }
          #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-search { display:flex; grid-area:1 / 2 / 2 / 3; min-height:28px; }
          #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-actions { grid-area:1 / 3 / 2 / 4; gap:2px; }
          #${MANAGER_ID}[data-location="local"] #project-tree-main .fm-actions .fm-btn { min-width:28px; min-height:28px; padding:1px 4px; }
        }
      }
    `;
    document.head.append(style);
  }

  function createManager() {
    ensureStyles();
    const panel = root.WebMarsAppRefs?.mode?.panelProject || document.querySelector("#main-panel-project");
    if (!panel) return null;
    const fileTree = panel.querySelector("#project-tree-main");
    const win = document.createElement("section");
    win.id = MANAGER_ID;
    win.className = "project-manager-embedded";
    win.innerHTML = `<div class="window-titlebar"><span class="window-title"></span><div class="window-controls"><button class="win-btn" data-win-action="min" type="button">_</button><button class="win-btn" data-win-action="max" type="button">[]</button><button class="win-btn win-btn-close" data-win-action="close" type="button">x</button></div></div><div class="window-content pm-content"><div class="pm-toolbar"><strong class="pm-heading"></strong><input class="pm-search" type="search" maxlength="120" autocomplete="off"><input class="pm-file-input" type="file" accept=".json,.webmars,.p" hidden></div><nav class="pm-locations" aria-label="Project locations"></nav><div class="pm-list"><table><thead><tr><th>Name</th><th>Location</th><th>Files</th><th>Modified</th></tr></thead><tbody></tbody></table><div class="pm-empty" hidden></div><div class="pm-error" hidden></div></div><div class="pm-state-overlay" hidden></div><aside class="pm-inspector" aria-live="polite"></aside><div class="pm-dropzone" hidden></div><div class="pm-status"><span class="pm-status-text"></span><div class="pm-status-actions"><div class="pm-filter-wrap"><button class="pm-filter-toggle" type="button" aria-expanded="false"></button><div class="pm-filters" hidden><select class="pm-kind" aria-label="Kind"></select><select class="pm-language" aria-label="Language"><option value="">All</option><option value="en">en</option><option value="pt">pt</option><option value="es">es</option><option value="fr">fr</option></select><select class="pm-difficulty" aria-label="Difficulty"></select><select class="pm-sort" aria-label="Sort by"></select><div class="pm-filter-actions"><button class="pm-filter-clear" type="button"></button><button class="pm-filter-apply" type="button"></button></div></div></div><button class="pm-refresh" type="button"></button><button class="pm-duplicate" type="button" hidden></button><button class="pm-empty-trash" type="button" hidden></button><button class="pm-import" type="button"></button><button class="pm-export" type="button"></button><button class="pm-new" type="button"></button><span class="pm-quota" hidden><progress class="pm-quota-bar" max="100" value="0" aria-label="Storage usage"></progress><span class="pm-quota-text"></span></span><span class="pm-page"></span></div></div></div>`;
    panel.append(win);
    const fileArea = document.createElement("div");
    fileArea.className = "pm-file-area";
    if (fileTree) fileArea.append(fileTree);
    win.querySelector(".pm-content").append(fileArea);

    const state = { location: "local", query: "", filters: { kind: "", language: "", difficulty: "", sort: "updated", order: "desc" }, items: [], selected: null, loading: false, error: "", request: 0, timer: null, offset: 0, hasMore: false };
    const qs = (selector) => win.querySelector(selector);
    const locationsNode = qs(".pm-locations");
    const body = qs("tbody");
    const filtersNode = qs(".pm-filters");
    const filterWrap = qs(".pm-filter-wrap");
    const remoteHost = document.createElement("div");
    remoteHost.className = "pm-remote-host project-tree-host";
    qs(".pm-content").append(remoteHost);
    let selectedNode = null;
    let detailController = null;
    const expanded = new Set();
    const documents = new Map();

    function cancelDetails() {
      detailController?.abort();
      detailController = null;
      qs(".pm-inspector").hidden = true;
    }

    function selectRemoteNode(node) {
      if (selectedNode?.key !== node.key) cancelDetails();
      selectedNode = node;
      state.selected = node.item;
    }
    function documentNodes(item, project) {
      const branches = new Map();
      const nodes = [];
      function folder(path) {
        if (!path) return nodes;
        if (branches.has(path)) return branches.get(path).children;
        const parts = path.split("/"); const name = parts.pop();
        const node = { key: `${item.id}:folder:${path}`, type: "folder", name, path, item, readOnly: true, children: [] };
        folder(parts.join("/")).push(node); branches.set(path, node);
        return node.children;
      }
      for (const path of project?.folderPaths || []) folder(String(path));
      for (const [index, file] of (project?.files || []).entries()) {
        const path = String(file.path || file.name || `file-${index + 1}`);
        const parts = path.split("/"); const name = parts.pop();
        const source = String(file.source || "");
        folder(parts.join("/")).push({
          key: `${item.id}:file:${path}`, type: "file", name, path, readOnly: true,
          item, source, bytes: new TextEncoder().encode(source).length,
          lineCount: source.split("\n").length
        });
      }
      return nodes;
    }
    const remoteConfig = {
      host: remoteHost, label: t("Projects"), rootLabel: "/", remoteSearch: true,
      features: { checkboxes: false, dragDrop: false },
      toggleFoldersOnRowClick: false,
      actions: [],
      getModel: () => state.items.map((item) => ({
        key: item.id, type: "project", name: item.name, path: item.path,
        updatedAt: item.updatedAt, bytes: Number(item.source?.sizeBytes) || undefined,
        readOnly: item.location === "public" || item.location === "mine",
        item,
        title: [item.name, item.source?.author?.username, item.description].filter(Boolean).join(" — "),
        children: documentNodes(item, documents.get(item.id))
      })),
      isExpanded: (node) => expanded.has(node.key),
      isSelected: (node) => selectedNode?.key === node.key,
      onSelect: (node) => { selectRemoteNode(node); remoteView.refreshChrome(); },
      onToggle: (node) => { void browseFiles(node); },
      onActivate: (node) => { selectRemoteNode(node); void browseFiles(node); },
      onSearch: (query) => {
        cancelDetails(); state.query = query;
        clearTimeout(state.timer); state.timer = setTimeout(() => void load(), 300);
      },
      isActionEnabled: (id) => Boolean(selectedNode) && !state.loading && !state.error
        && (selectedNode.type === "project" || id === "details"),
      isActionVisible: (id) => Boolean(selectedNode) && !state.loading && !state.error
        && (selectedNode.type === "project" || id === "details"),
      onAction: (id, node) => { if (node) selectRemoteNode(node); void performAction(id); },
      getContextItems: (node) => node.type !== "project"
        ? [{ id: "details", label: "Open" }]
        : remoteConfig.actions.filter((action) => action.id !== "archive" || node.item.source.status !== "archived"),
      emptyText: () => state.loading ? t("Loading...") : state.error || t(state.query || Object.values(state.filters).slice(0, 3).some(Boolean) ? "No data for these filters." : state.location === "public" ? "No public projects yet." : "This folder is empty."),
      getStatusCells: () => [state.loading ? t("Loading...") : state.error || `${t("Projects")}: ${state.items.length}`]
    };
    const remoteView = root.createFileManager(remoteConfig);

    function applyLocationVisibility() {
      const local = state.location === "local";
      remoteConfig.rootLabel = t(labelForLocation(state.location));
      fileArea.hidden = !local;
      remoteHost.hidden = local;
    }

    function mountStatusActions() {
      const host = state.location === "local" ? fileTree : remoteHost;
      const status = host?.querySelector?.("[data-fm-status]");
      const actions = qs(".pm-status-actions");
      actions?.querySelectorAll("button").forEach((button) => button.classList.add("fm-btn"));
      if (status && actions && actions.parentElement !== status) status.append(actions);
    }
    const statusObserver = new MutationObserver(() => mountStatusActions());
    if (fileTree) statusObserver.observe(fileTree, { childList: true, subtree: true });
    statusObserver.observe(remoteHost, { childList: true, subtree: true });

    async function browseFiles(node) {
      cancelDetails();
      const controller = new AbortController();
      detailController = controller;
      const isCurrent = () => detailController === controller;
      try {
        if (node.type === "folder") {
          if (expanded.has(node.key)) expanded.delete(node.key); else expanded.add(node.key);
          remoteView.render(); return;
        }
        if (node.type === "file") {
          const inspector = qs(".pm-inspector");
          inspector.hidden = false;
          const meta = `${node.lineCount} ${t("lines")} · ${formatBytesCompact(node.bytes)}`;
          inspector.innerHTML = `<div class="pm-inspector-head"><strong>${esc(node.path)}</strong><span class="pm-inspector-meta">${esc(meta)}</span><button type="button" class="fm-btn pm-inspector-btn pm-inspector-copy">${esc(t("Copy"))}</button><button type="button" class="fm-btn pm-inspector-btn pm-inspector-close" aria-label="${esc(t("Close"))}">\u00d7</button></div><pre>${esc(node.source)}</pre>`;
          inspector.querySelector?.(".pm-inspector-close")?.addEventListener("click", () => { inspector.hidden = true; });
          inspector.querySelector?.(".pm-inspector-copy")?.addEventListener("click", async (event) => {
            const btn = event.currentTarget;
            try {
              await navigator.clipboard.writeText(node.source);
              btn.textContent = t("Copied!");
              setTimeout(() => { btn.textContent = t("Copy"); }, 1200);
            } catch { /* ignore clipboard denial */ }
          });
          return;
        }
        if (expanded.has(node.key)) { expanded.delete(node.key); remoteView.render(); return; }
        if (!documents.has(node.key)) {
          const item = node.item;
          let project;
          let metadata = null;
          if (item.location === "cloud") {
            const result = await requestJson(cloudProjectApiPath(item.source.id), {
              cloudScope: item.cloudScope, signal: controller.signal
            });
            project = result?.project?.project;
            if (project?.project) project = project.project;
          } else if (["public", "mine"].includes(item.location)) {
            metadata = await loadPublication(item, controller.signal);
            project = metadata?.project;
          } else project = item.source;
          if (!isCurrent()) return;
          let files = project?.files;
          if (files && !Array.isArray(files)) files = projectFilesFromMap(files);
          if (!Array.isArray(files)) throw new Error(t("Failed to load file."));
          documents.set(node.key, { ...prepareRemoteProjectDocument(project, files), metadata });
        }
        const metadata = documents.get(node.key)?.metadata;
        if (metadata) {
          const inspector = qs(".pm-inspector");
          inspector.hidden = false;
          const meta = `${t("Author")}: ${metadata.author?.username || "—"} · ${t("Language")}: ${metadata.language || "—"} · r${metadata.revision || metadata.latestRevision || ""}`;
          const codeText = metadata.instructions || "";
          inspector.innerHTML = `<div class="pm-inspector-head"><strong>${esc(metadata.title || node.name)}</strong><span class="pm-inspector-meta">${esc(meta)}</span>${codeText ? `<button type="button" class="fm-btn pm-inspector-btn pm-inspector-copy">${esc(t("Copy"))}</button>` : ""}<button type="button" class="fm-btn pm-inspector-btn pm-inspector-close" aria-label="${esc(t("Close"))}">\u00d7</button></div>${metadata.description ? `<p>${esc(metadata.description)}</p>` : ""}${codeText ? `<pre>${esc(codeText)}</pre>` : ""}`;
          inspector.querySelector?.(".pm-inspector-close")?.addEventListener("click", () => { inspector.hidden = true; });
          if (codeText) {
            inspector.querySelector?.(".pm-inspector-copy")?.addEventListener("click", async (event) => {
              const btn = event.currentTarget;
              try {
                await navigator.clipboard.writeText(codeText);
                btn.textContent = t("Copied!");
                setTimeout(() => { btn.textContent = t("Copy"); }, 1200);
              } catch { /* ignore clipboard denial */ }
            });
          }
        }
        state.error = "";
        expanded.add(node.key); remoteView.render();
      } catch (error) {
        if (!isCurrent()) return;
        state.error = describeError(error); remoteView.render();
      } finally {
        if (isCurrent()) detailController = null;
      }
    }

    function describeError(error) {
      state.authRequired = error?.status === 401;
      if (state.authRequired) return t("Not signed in");
      if (error?.code === "publication-cloud-mismatch") return error.message;
      return t("The service could not be reached.");
    }

    async function performAction(id) {
      const item = state.selected;
      if (!item) return;
      const request = state.request;
      try {
        if (id === "open") { openSelected(); return; }
        if (id === "details") { await browseFiles(selectedNode); return; }
        if (id === "download") { await exportSelected(); return; }
        if (id === "restore") { await restore(item); return; }
        if (id === "delete-permanent") { await deleteTrashItem(item); return; }
        if (id === "duplicate") { await duplicateSelected(); return; }
        if (["rename", "delete", "edit", "archive", "revision", "copy-latest", "copy-pinned"].includes(id)) {
          const changed = await root.WebMarsProjectManagerBridge?.action?.(id, item);
          if (changed && request === state.request) await load();
        }
      } catch (error) {
        if (request !== state.request || error?.name === "AbortError") return;
        state.error = describeError(error); renderList();
      }
    }

    function setOptions(select, options, selected) {
      select.replaceChildren(...options.map(([value, label]) => {
        const option = document.createElement("option");
        option.value = value; option.textContent = label; option.selected = value === selected;
        return option;
      }));
    }

    function configureFilters() {
      setOptions(qs(".pm-kind"), [["", `${t("Kind")}: ${t("All")}`], ["example", t("Example")], ["exercise", t("Exercise")], ["solution", t("Solution")], ["lab", t("Lab")], ["library", t("Library")]], state.filters.kind);
      setOptions(qs(".pm-difficulty"), [["", `${t("Difficulty")}: ${t("All")}`], ["beginner", t("Beginner")], ["intermediate", t("Intermediate")], ["advanced", t("Advanced")], ["mixed", t("Mixed")]], state.filters.difficulty);
      setOptions(qs(".pm-sort"), [["updated:desc", t("Updated")], ["title:asc", t("Title")], ["author:asc", t("Author")]], `${state.filters.sort}:${state.filters.order}`);
      const supportsFilters = ["public", "mine"].includes(state.location);
      filterWrap.dataset.visible = String(supportsFilters);
      if (!supportsFilters) {
        filtersNode.hidden = true;
        qs(".pm-filter-toggle").setAttribute("aria-expanded", "false");
      }
      const local = state.location === "local";
      win.dataset.location = state.location;
      applyLocationVisibility();
      qs(".pm-list").hidden = true;
      qs(".pm-inspector").hidden = true;
      qs(".pm-search").hidden = true;
      qs(".pm-new").hidden = !local;
      qs(".pm-import").hidden = !local;
      qs(".pm-export").hidden = !local;
      qs(".pm-duplicate").hidden = !local;
      qs(".pm-empty-trash").hidden = state.location !== "trash";
      remoteConfig.rootLabel = t(labelForLocation(state.location));
      remoteConfig.actions = state.location === "trash"
        ? [
            { id: "restore", label: "Restore", icon: "back" },
            { id: "delete-permanent", label: "Delete permanently", icon: "trash", danger: true }
          ]
        : [{ id: "open", label: state.location === "cloud" ? "Open" : "Open as Local Copy", icon: "file" }, { id: "details", label: "Project files", icon: "folder" }, { id: "download", label: "Download", icon: "download" }];
      if (state.location === "cloud") remoteConfig.actions.push({ id: "rename", label: "Rename", icon: "rename" }, { id: "delete", label: "Delete", icon: "trash", danger: true });
      if (state.location === "mine") remoteConfig.actions.push(
        { id: "edit", label: "Edit", icon: "rename" },
        { id: "revision", label: "Publish active project as new revision" },
        { id: "copy-latest", label: "Copy latest URL" },
        { id: "copy-pinned", label: "Copy pinned revision URL" },
        { id: "archive", label: "Archive", icon: "trash", danger: true }
      );
      remoteView.render();
      applyLocationVisibility();
      mountStatusActions();
    }

    function notify(kind, detail) {
      try { root.dispatchEvent(new CustomEvent(`webmars:project-${kind}`, { detail })); } catch { /* old browsers */ }
    }

    function labelForLocation(id) { return LOCATIONS.find((entry) => entry.id === id)?.label || id; }
    function formatDate(value) {
      const timestamp = Number(value);
      if (!timestamp) return "—";
      try { return new Date(timestamp).toLocaleString(root.WebMarsI18n?.getLanguage?.() || undefined, { dateStyle: "medium", timeStyle: "short" }); } catch { return new Date(timestamp).toISOString(); }
    }

    function renderLocations() {
      locationsNode.replaceChildren();
      for (const location of LOCATIONS) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pm-location";
        button.dataset.location = location.id;
        button.setAttribute("aria-current", String(state.location === location.id));
        const count = state.location === location.id && !state.loading && !state.error ? state.items.length : "";
        button.innerHTML = `<span aria-hidden="true">${location.icon}</span><span>${esc(t(location.label))}</span><span class="pm-location-count">${count}</span>`;
        button.addEventListener("click", () => {
          state.location = location.id; state.query = ""; selectedNode = null;
          qs(".pm-search").value = "";
          renderLocations();
          remoteView.clearQuery?.(); remoteView.setCurrentFolderKey?.("");
          try { configureFilters(); void load(); }
          catch (error) { state.error = describeError(error); renderList(); }
        });
        locationsNode.append(button);
      }
    }

    function renderInspector() {
      if (!state.selected) qs(".pm-inspector").hidden = true;
    }

    function renderList() {
      applyLocationVisibility();
      body.replaceChildren();
      qs(".pm-empty").hidden = Boolean(state.loading || state.error || state.items.length);
      qs(".pm-empty").textContent = state.query ? t("No data for these filters.") : t("No files in project.");
      qs(".pm-error").hidden = !state.error;
      qs(".pm-error").textContent = state.error;
      qs(".pm-status-text").textContent = state.loading ? t("Loading...") : state.error || `${t("Projects")}: ${state.items.length}`;
      const page = qs(".pm-page");
      page.replaceChildren();
      if (state.authRequired) {
        const login = document.createElement("button");
        login.type = "button"; login.textContent = t("Cloud Login");
        login.addEventListener("click", async () => { await root.WebMarsProjectManagerBridge?.login?.(); void load(); });
        page.append(login);
      }
      if (state.hasMore) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = t("Next page");
        button.disabled = state.loading;
        button.addEventListener("click", () => void loadMore());
        page.append(button);
      }
      renderLocations();
      remoteView.render();
      mountStatusActions();
      renderStateOverlay();
      qs(".pm-export").disabled = !state.selected || state.loading;
      qs(".pm-duplicate").disabled = !state.selected || state.loading || state.location !== "local";
      qs(".pm-empty-trash").disabled = state.loading || state.location !== "trash" || state.items.length === 0;
      renderQuotaMeter();
    }

    function renderStateOverlay() {
      const overlay = qs(".pm-state-overlay");
      if (!overlay) return;
      if (state.location === "local") {
        overlay.hidden = true;
        return;
      }
      if (state.loading && state.items.length === 0) {
        overlay.hidden = false;
        overlay.innerHTML = `<div class="pm-spinner" aria-hidden="true"></div><span>${esc(t("Loading..."))}</span>`;
        return;
      }
      if (state.authRequired) {
        overlay.hidden = false;
        overlay.innerHTML = `<span>${esc(t("Sign in to Cloud to view and sync your projects."))}</span><div class="pm-state-actions"><button type="button" class="fm-btn pm-overlay-login">${esc(t("Cloud Login"))}</button></div>`;
        overlay.querySelector(".pm-overlay-login")?.addEventListener("click", async () => {
          await root.WebMarsProjectManagerBridge?.login?.();
          void load();
        });
        return;
      }
      if (state.error) {
        overlay.hidden = false;
        overlay.innerHTML = `<span>${esc(state.error)}</span><div class="pm-state-actions"><button type="button" class="fm-btn pm-overlay-retry">${esc(t("Try again"))}</button></div>`;
        overlay.querySelector(".pm-overlay-retry")?.addEventListener("click", () => void load());
        return;
      }
      overlay.hidden = true;
    }

    function formatBytesCompact(bytes) {
      const value = Math.max(0, Number(bytes) || 0);
      if (value < 1024) return `${value} B`;
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
      return `${(value / (1024 * 1024)).toFixed(2)} MB`;
    }

    function renderQuotaMeter() {
      const meter = qs(".pm-quota");
      if (!meter) return;
      const showQuota = state.location === "local" || state.location === "trash";
      meter.hidden = !showQuota;
      if (!showQuota) return;
      const info = root.WebMarsProjectManagerBridge?.getLocalStorageQuota?.();
      if (!info || !(info.maxBytes > 0)) {
        meter.hidden = true;
        return;
      }
      const bar = meter.querySelector(".pm-quota-bar");
      const text = meter.querySelector(".pm-quota-text");
      bar.setAttribute("aria-label", t("Storage usage"));
      if (state.location === "trash") {
        const trashPct = Math.min(100, Math.round((info.trashBytes / info.maxBytes) * 100));
        bar.value = info.trashBytes > 0 ? Math.max(2, trashPct) : 0;
        meter.dataset.level = trashPct >= 95 ? "danger" : (trashPct >= 80 ? "warn" : "ok");
        text.textContent = `${t("Recycle bin")}: ${formatBytesCompact(info.trashBytes)}`;
        meter.title = `${t("Recycle bin")}: ${formatBytesCompact(info.trashBytes)} / ${formatBytesCompact(info.maxBytes)}`;
        return;
      }
      const pct = Math.min(100, Math.round((info.usedBytes / info.maxBytes) * 100));
      bar.value = info.usedBytes > 0 ? Math.max(2, pct) : 0;
      meter.dataset.level = pct >= 95 ? "danger" : (pct >= 80 ? "warn" : "ok");
      text.textContent = `${formatBytesCompact(info.usedBytes)} / ${formatBytesCompact(info.maxBytes)}`;
      meter.title = `${t("Storage usage")}: ${pct}% (${formatBytesCompact(info.usedBytes)} / ${formatBytesCompact(info.maxBytes)})`;
    }

    async function confirmDestructiveAction(title, message, confirmLabel) {
      const bridgeConfirm = root.WebMarsProjectManagerBridge?.confirmAction;
      if (typeof bridgeConfirm === "function") {
        return Boolean(await bridgeConfirm(title, message, { confirmLabel, cancelLabel: "Cancel" }));
      }
      return typeof root.confirm === "function" ? root.confirm(message) : false;
    }

    async function deleteTrashItem(item) {
      if (!item || item.location !== "trash") return;
      const ok = await confirmDestructiveAction(
        t("Delete permanently"),
        t("Permanently delete '{name}' from the recycle bin? This cannot be undone.", { name: item.name }),
        "Delete"
      );
      if (!ok) return;
      const request = state.request;
      if (!await root.WebMarsProjectManagerBridge?.hydrateLocalTrash?.()) return;
      if (!root.WebMarsProjectManagerBridge?.deleteTrashLocal?.(item.id)) {
        if (request === state.request && state.location === "trash") {
          state.error = t("Failed to delete project.");
          renderList();
        }
        return;
      }
      if (request === state.request && state.location === "trash") void load();
    }

    async function emptyTrash() {
      if (state.location !== "trash" || !state.items.length) return;
      const ok = await confirmDestructiveAction(
        t("Empty recycle bin"),
        t("Permanently delete all {count} project(s) in the recycle bin? This cannot be undone.", { count: state.items.length }),
        "Delete"
      );
      if (!ok) return;
      const request = state.request;
      if (!root.WebMarsProjectManagerBridge?.emptyTrashLocal?.()) {
        if (request === state.request && state.location === "trash") {
          state.error = t("Failed to delete project.");
          renderList();
        }
        return;
      }
      if (request === state.request && state.location === "trash") void load();
    }

    async function duplicateSelected() {
      const item = state.selected;
      if (!item || item.location !== "local" || !item.source) return;
      const library = (await readLocalProjectsAsync()).map((entry) => entry.source);
      const copy = prepareLocalCopy(item.source, library);
      if (!root.WebMarsProjectManagerBridge?.duplicateLocal?.(copy)) {
        state.error = t("Failed to save to browser storage.");
        renderList();
        return;
      }
      void load();
    }

    async function loadCloud(offset = 0) {
      const cloudScope = root.WebMarsProjectManagerBridge.getCloudScope();
      const payload = await requestJson(`/v2/projects?limit=50&offset=${offset}${state.query.trim() ? `&q=${encodeURIComponent(state.query.trim())}` : ""}`, {
        signal: state.controller?.signal, cloudScope
      });
      if (!Array.isArray(payload?.projects)) throw new Error(t("Failed to load file."));
      const projects = payload.projects;
      return { items: projects.map((entry, index) => ({ id: `cloud-${entry.id ?? index + offset}`, kind: "cloud", location: "cloud", name: String(entry.name || `project-${index + 1 + offset}`), path: String(entry.name || ""), description: String(entry.description || ""), fileCount: Array.isArray(entry.files) ? entry.files.length : Number(entry.fileCount) || 0, updatedAt: Date.parse(entry.updatedAt || entry.updated_at || "") || Number(entry.updatedAt) || 0, source: entry, writable: true, cloudScope })), hasMore: Boolean(payload?.hasMore), nextOffset: Number.isFinite(Number(payload?.nextOffset)) ? Number(payload.nextOffset) : offset + projects.length };
    }

    async function loadPublic(owned = false, offset = 0) {
      const params = new URLSearchParams({ limit: "50", offset: String(offset) });
      const query = state.query.trim();
      if (query) params.set("q", query);
      for (const key of ["kind", "language", "difficulty"]) if (state.filters[key]) params.set(key, state.filters[key]);
      params.set("sort", state.filters.sort); params.set("order", state.filters.order);
      const path = `${owned ? "/publications/mine" : "/publications"}?${params.toString()}`;
      const cloudScope = owned ? root.WebMarsProjectManagerBridge.getPublicationScope() : undefined;
      const payload = await requestJson(path, { signal: state.controller?.signal, cloudScope, credentials: owned ? "include" : "omit" });
      if (!Array.isArray(payload?.publications)) throw new Error(t("Failed to load file."));
      const publications = payload.publications;
      return { items: publications.map((entry, index) => ({ id: `${owned ? "mine" : "public"}-${entry.slug || index + offset}`, kind: "publication", location: owned ? "mine" : "public", name: String(entry.title || entry.slug || "publication"), path: String(entry.slug || ""), description: String(entry.description || ""), fileCount: Number(entry.fileCount) || (Array.isArray(entry.project?.files) ? entry.project.files.length : 0), updatedAt: Date.parse(entry.updatedAt || entry.updated_at || "") || 0, source: entry, writable: owned, cloudScope })), hasMore: Boolean(payload?.hasMore), nextOffset: offset + publications.length };
    }

    async function load() {
      const request = ++state.request;
      state.controller?.abort(); state.controller = new AbortController();
      cancelDetails();
      expanded.clear(); documents.clear();
      selectedNode = null;
      state.loading = true; state.error = ""; state.authRequired = false; state.items = []; state.selected = null; renderList(); renderInspector();
      try {
        state.offset = 0;
        state.hasMore = false;
        let items;
        if (state.location === "local") items = await readLocalProjectsAsync();
        else if (state.location === "trash") items = await readTrashAsync();
        else {
          const remote = state.location === "cloud" ? await loadCloud(0) : await loadPublic(state.location === "mine", 0);
          if (request !== state.request) return;
          items = remote.items;
          state.hasMore = remote.hasMore;
          state.offset = remote.nextOffset;
        }
        if (request !== state.request) return;
        if (state.location === "local" || state.location === "trash") {
          const query = state.query.trim().toLocaleLowerCase();
          if (query) items = items.filter((item) => [item.name, item.path, item.description].some((value) => String(value || "").toLocaleLowerCase().includes(query)));
          items.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }));
        }
        state.items = items; state.selected = null; state.loading = false; renderList(); renderInspector();
      } catch (error) {
        if (request !== state.request) return;
        state.loading = false; state.error = describeError(error); renderList(); renderInspector();
      }
    }

    async function loadMore() {
      if (state.loading || !state.hasMore || state.location === "local" || state.location === "trash") return;
      const request = state.request;
      state.loading = true; renderList();
      try {
        const remote = state.location === "cloud" ? await loadCloud(state.offset) : await loadPublic(state.location === "mine", state.offset);
        if (request !== state.request) return;
        state.items = state.items.concat(remote.items);
        state.hasMore = remote.hasMore;
        state.offset = remote.nextOffset;
        state.loading = false;
        renderList();
        renderInspector();
      } catch (error) {
        if (request !== state.request) return;
        state.loading = false;
        state.error = describeError(error);
        renderList();
      }
    }

    function openSelected() {
      const item = state.selected;
      if (!item) return;
      if (item.location === "public" || item.location === "mine") {
        cancelDetails();
        const controller = new AbortController();
        detailController = controller;
        const isCurrent = () => detailController === controller;
        void (async () => {
          try {
            const payload = await loadPublication(item, controller.signal);
            if (!isCurrent()) return;
            if (!payload?.project) throw new Error(t("This publication does not contain a supported public project."));
            notify("copy-public", { item: { ...item, source: payload } });
          } catch (error) {
            if (!isCurrent()) return;
            state.error = `${t("The service could not be reached.")} ${String(error?.message || error)}`;
            renderList();
          } finally {
            if (isCurrent()) detailController = null;
          }
        })();
        return;
      }
      if (item.location === "trash") return;
      notify("open", { item });
    }

    async function restore(item) {
      if (!item || item.location !== "trash") return;
      const request = state.request;
      if (!await root.WebMarsProjectManagerBridge?.hydrateLocalTrash?.()) {
        if (request === state.request && state.location === "trash") {
          state.error = t("Could not restore the project."); renderList();
        }
        return;
      }
      const library = (await readLocalProjectsAsync()).map((entry) => entry.source);
      const current = readTrash().find(entry => entry.id === item.id);
      if (!current || !root.WebMarsProjectManagerBridge?.restoreLocal?.(prepareLocalCopy(current.source, library), current.id)) {
        if (request === state.request && state.location === "trash") {
          state.error = t("Could not restore the project."); renderList();
        }
        return;
      }
      if (request === state.request && state.location === "trash") {
        state.location = "local";
        void load();
      } else if (state.location === "trash" || state.location === "local") {
        // The restore is a user-initiated storage action, so let it finish, but
        // refresh the current local view without overriding newer navigation.
        void load();
      }
    }

    function startBlobDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function exportSelected() {
      const item = state.selected;
      if (!item) return;
      const request = state.request;
      try {
        let project = item.source;
        if (item.location === "cloud") {
          const record = await requestJson(cloudProjectApiPath(item.source?.id ?? item.source?.numericId), {
            cloudScope: item.cloudScope, signal: state.controller?.signal
          });
          project = record?.project?.project || record?.project;
        } else if ((item.location === "public" || item.location === "mine") && !project?.project) {
          project = await loadPublication(item);
        }
        if (project?.project && typeof project.project === "object") project = project.project;
        if (!project || typeof project !== "object" || !Array.isArray(project.files)) throw new Error(t("Failed to load file."));
        const payload = { kind: "webmars-project", version: 2, exportedAt: new Date().toISOString(), project };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        startBlobDownload(blob, `${String(item.name || "project").replace(/[^a-z0-9._-]+/gi, "-")}.webmars.json`);
        notify("export", { item });
      } catch (error) {
        if (request !== state.request || error?.name === "AbortError") return;
        state.error = `${t("The service could not be reached.")} ${String(error?.message || error)}`;
        renderList();
      }
    }

    async function importFile(file) {
      if (!file) return;
      try {
        if (!Number.isFinite(file.size) || file.size > MAX_IMPORT_BYTES) throw new Error(t("Failed to load file."));
        const text = await file.text();
        if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error(t("Failed to load file."));
        const parsed = JSON.parse(text);
        const source = parsed?.project && typeof parsed.project === "object" ? parsed.project : parsed;
        validateImportedProject(source);
        const library = (await readLocalProjectsAsync()).map((entry) => entry.source);
        const imported = prepareLocalCopy(source, library);
        if (!root.WebMarsProjectManagerBridge?.importLocal?.(imported)) throw new Error(t("Failed to save to browser storage."));
        const item = localProject(imported);
        state.location = "local";
        notify("open", { item });
        await load();
      } catch (error) {
        state.error = `${t("Failed to load file.")} ${String(error?.message || error)}`;
        renderList();
      }
    }

    function refreshTranslations() {
    qs(".window-title").textContent = t("Projects");
    qs(".pm-heading").textContent = t("Projects");
    qs(".pm-search").placeholder = t("Search");
    qs(".pm-search").setAttribute("aria-label", t("Search"));
    qs(".pm-refresh").textContent = t("Refresh");
    qs(".pm-duplicate").textContent = t("Duplicate");
    qs(".pm-empty-trash").textContent = t("Empty recycle bin");
    qs(".pm-dropzone").textContent = t("Drop project or source files here to import");
    qs(".pm-import").textContent = t("Open from Disk...");
    qs(".pm-export").textContent = t("Download");
    qs(".pm-new").textContent = t("New Project");
    qs(".pm-filter-toggle").textContent = t("Filter results");
    qs(".pm-filter-clear").textContent = t("Clear");
    qs(".pm-filter-apply").textContent = t("Apply");
    configureFilters();
    qs(".pm-list thead th:nth-child(1)").textContent = t("Name");
    qs(".pm-list thead th:nth-child(2)").textContent = t("Location");
    qs(".pm-list thead th:nth-child(3)").textContent = t("Files");
    qs(".pm-list thead th:nth-child(4)").textContent = t("Modified");
    qs(".pm-locations").setAttribute("aria-label", t("Projects"));
    qs(".pm-language option[value='']").textContent = `${t("Language")}: ${t("All")}`;
    qs(".pm-kind").setAttribute("aria-label", t("Kind"));
    qs(".pm-language").setAttribute("aria-label", t("Language"));
    qs(".pm-difficulty").setAttribute("aria-label", t("Difficulty"));
    qs(".pm-sort").setAttribute("aria-label", t("Sort by"));
    qs(".pm-quota-bar")?.setAttribute("aria-label", t("Storage usage"));
    renderList(); renderInspector();
    }
    refreshTranslations();
    root.WebMarsI18n?.subscribe?.(refreshTranslations);
    qs(".pm-refresh").addEventListener("click", () => void load());
    qs(".pm-duplicate").addEventListener("click", () => void duplicateSelected());
    qs(".pm-empty-trash").addEventListener("click", () => void emptyTrash());
    qs(".pm-import").addEventListener("click", () => qs(".pm-file-input").click());
    qs(".pm-export").addEventListener("click", exportSelected);
    qs(".pm-file-input").addEventListener("change", () => {
      const input = qs(".pm-file-input");
      const file = input.files?.[0];
      input.value = "";
      void importFile(file);
    });
    qs(".pm-new").addEventListener("click", () => notify("new", { location: state.location }));
    qs(".pm-filter-toggle").addEventListener("click", () => {
      const open = filtersNode.hidden;
      filtersNode.hidden = !open;
      qs(".pm-filter-toggle").setAttribute("aria-expanded", String(open));
    });
    qs(".pm-filter-clear").addEventListener("click", () => {
      state.filters.kind = ""; state.filters.language = ""; state.filters.difficulty = "";
      configureFilters();
    });
    qs(".pm-filter-apply").addEventListener("click", () => {
      filtersNode.hidden = true;
      qs(".pm-filter-toggle").setAttribute("aria-expanded", "false");
      void load();
    });
    qs(".pm-search").addEventListener("input", () => { state.query = qs(".pm-search").value; clearTimeout(state.timer); state.timer = setTimeout(() => void load(), 180); });
    for (const selector of [".pm-kind", ".pm-language", ".pm-difficulty", ".pm-sort"]) {
      qs(selector).addEventListener("change", () => {
        const value = qs(selector).value;
        if (selector === ".pm-sort") {
          const [sort, order] = value.split(":"); state.filters.sort = sort; state.filters.order = order || "desc";
        } else state.filters[selector.slice(4)] = value;
      });
    }
    document.addEventListener("pointerdown", (event) => {
      if (!filterWrap.contains(event.target)) {
        filtersNode.hidden = true;
        qs(".pm-filter-toggle").setAttribute("aria-expanded", "false");
      }
    });
    root.addEventListener("webmars:project-manager-selection", (event) => {
      if (state.location !== "local") return;
      const path = String(event.detail?.rootPath || "").toLocaleLowerCase();
      // The unified file manager identifies a project root as `project`. Older
      // restored layouts can still report the same row as `root`; both refer
      // to the project itself and must keep the project actions available.
      const type = String(event.detail?.type || "").toLocaleLowerCase();
      const isProjectRoot = type === "project" || (type === "root" && Boolean(path));
      state.selected = isProjectRoot
        ? state.items.find((item) => String(item.path || "").toLocaleLowerCase() === path) || null
        : null;
      qs(".pm-export").disabled = !state.selected;
      qs(".pm-duplicate").disabled = !state.selected || state.loading;
    });
    let dragDepth = 0;
    const dropzone = qs(".pm-dropzone");
    const hasDraggedFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    win.addEventListener("dragenter", (event) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      dragDepth += 1;
      dropzone.hidden = false;
    });
    win.addEventListener("dragover", (event) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    win.addEventListener("dragleave", (event) => {
      if (!hasDraggedFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropzone.hidden = true;
    });
    win.addEventListener("drop", (event) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      dropzone.hidden = true;
      const dropped = Array.from(event.dataTransfer?.files || []);
      if (!dropped.length) return;
      const projectFiles = dropped.filter((f) => /\.(?:webmars\.json|json|p)$/i.test(f.name));
      const sourceFiles = dropped.filter((f) => /\.(?:s|asm|mips|c|c0|h|h0|txt)$/i.test(f.name));
      if (projectFiles.length) void importFile(projectFiles[0]);
      else if (sourceFiles.length) void root.WebMarsProjectManagerBridge?.importSourceFiles?.(sourceFiles);
    });
    root.addEventListener("webmars:cloud-session-changed", () => {
      if (["cloud", "mine"].includes(state.location)) void load();
    });
    void load();
    return { open(location) { if (LOCATIONS.some((entry) => entry.id === location)) state.location = location; configureFilters(); root.dispatchEvent(new CustomEvent("webmars:project-manager-show")); void load(); }, reload: load, element: win };
  }

  let manager = null;
  function mount() {
    manager ||= createManager();
    return manager;
  }

  function open(location) {
    const current = mount();
    if (!current) return current;
    current.open(location);
    root.WebMarsUsage?.track("feature_use", "project_manager");
    return current;
  }

  root.WebMarsProjectManager = Object.freeze({ mount, open, validateImportedProject, reload: () => manager?.reload?.() });
})(typeof window !== "undefined" ? window : globalThis);
