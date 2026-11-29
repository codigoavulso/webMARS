(function registerProjectWorkspace(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  const PROJECT_SCHEMA_VERSION = 1;
  const PROJECT_LIBRARY_SCHEMA_VERSION = 1;
  const PROJECT_STATE_SLOT_COUNT = 5;
  const MAX_PROJECT_FILE_COUNT = 4096;
  const MAX_PROJECT_PATH_LENGTH = 1024;
  const MAX_PROJECT_PATH_SEGMENTS = 32 * 1024;
  const MAX_WINDOW_SESSION_SCAN = 2048;
  const MAX_WINDOW_SESSION_ENTRIES = 512;
  const MAX_WINDOW_SESSION_ID_LENGTH = 256;
  const MAX_WINDOW_SESSION_TOOL_ID_LENGTH = 128;
  const MAX_WINDOW_SESSION_NUMBER = 10_000_000;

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

  function createProjectWorkspace({ normalizeFilename, initialSource, getCrypto }) {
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
      if (typeof restoredSession?.projectId === "string") {
        return restoreTrackedEditorFiles(project, restoredSession, restoredFiles, fallbackFiles);
      }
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

    function restoreTrackedEditorFiles(project, session, restoredFiles, fallbackFiles) {
      const open = project?.isOpen === true;
      const matchingProject = open && project.id === session.projectId
        && normalizeProjectRootKey(project.rootPath) === normalizeProjectRootKey(session.projectRootPath);
      const committedById = new Map((matchingProject ? project.files : []).map(file => [file.id, file]));
      const recoverable = [];
      const detached = [];
      for (const file of restoredFiles) {
        if (file.projectOwned === false || file.draft !== true) continue;
        const committed = committedById.get(file.id);
        if (committed && committed.path === file.name && file.projectFileUpdatedAt > 0
            && committed.updatedAt === file.projectFileUpdatedAt) {
          recoverable.push({
            ...file,
            savedSource: file.savedSource === file.source ? committed.savedSource : file.savedSource
          });
        } else if (!committed || committed.source !== file.source) {
          detached.push(file);
        }
      }
      const openTabIds = matchingProject && session.hasTabSelection
        ? new Set(restoredFiles.filter(file => file.projectOwned !== false).map(file => file.id)) : null;
      const projectFiles = open
        ? mapProjectFilesToEditorFiles(
          openTabIds ? project.files.filter(file => openTabIds.has(file.id)) : project.files,
          recoverable, { preferFallbackSource: true }
        )
        : [];
      const files = [...projectFiles, ...collectSessionExternalEditorFiles(restoredFiles, projectFiles)];
      const usedIds = new Set(files.map(file => file.id));
      const usedNames = new Set(files.map(file => file.name));
      for (const file of detached) {
        let id = `recovered-${file.id}`;
        let name = `recovered-${projectPathBasename(file.name)}`;
        while (usedIds.has(id)) id = `recovered-${id}`;
        while (usedNames.has(name)) name = `recovered-${name}`;
        usedIds.add(id);
        usedNames.add(name);
        files.push({
          ...file,
          id,
          name,
          projectOwned: false,
          sourceKind: "recovered",
          sourceProjectRootPath: session.projectRootPath
        });
      }
      if (files.length) return files;
      const externalFallback = fallbackFiles.filter(file => file.projectOwned === false);
      return externalFallback.length ? externalFallback : [
        normalizeRestoredFile({ id: "file-startup-scratch", name: "untitled.s", projectOwned: false }, 0)
      ];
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
      const windows = [];
      if (Array.isArray(windowState.windows)) {
        const entries = windowState.windows.slice(0, MAX_WINDOW_SESSION_SCAN);
        for (const entry of entries) {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
          const id = typeof entry.id === "string" ? entry.id.trim() : "";
          if (!id || id.length > MAX_WINDOW_SESSION_ID_LENGTH) continue;

          const normalized = {
            id,
            kind: entry.kind === "tool" ? "tool" : "native",
            toolId: typeof entry.toolId === "string" && entry.toolId.length <= MAX_WINDOW_SESSION_TOOL_ID_LENGTH
              ? entry.toolId
              : "",
            hidden: entry.hidden === true,
            minimized: entry.minimized === true,
            maximized: entry.maximized === true,
            stackedMaximized: entry.stackedMaximized === true
          };
          for (const field of ["left", "top", "width", "height", "zIndex", "stackedHeight", "stackedExpandedHeight"]) {
            const value = entry[field];
            if (typeof value !== "number" && typeof value !== "string") continue;
            if (typeof value === "string" && (!value.trim() || value.length > 32)) continue;
            const number = Number(value);
            if (Number.isFinite(number) && Math.abs(number) <= MAX_WINDOW_SESSION_NUMBER) normalized[field] = number;
          }
          windows.push(normalized);
          if (windows.length >= MAX_WINDOW_SESSION_ENTRIES) break;
        }
      }
      if (!windows.length) return null;
      return {
        version: Number.isFinite(windowState.version) ? (windowState.version | 0) : 1,
        layoutMode: typeof windowState.layoutMode === "string" ? windowState.layoutMode.slice(0, 32) : "",
        windows
      };
    }

    function normalizeProjectName(name) {
      const raw = String(name || "").slice(0, MAX_PROJECT_PATH_LENGTH).trim();
      if (!raw) return "project";
      return raw.replace(/[\\/:*?"<>|]+/g, "_");
    }

    function normalizeProjectRootKey(rootPath) {
      return String(rootPath || "").trim().toLowerCase();
    }

    function normalizeProjectRootPath(rootPath, fallbackName = "project") {
      const fallbackNamePath = joinProjectPathSegments(
        splitProjectPathSegments(normalizeProjectName(fallbackName))
      ).slice(0, MAX_PROJECT_PATH_LENGTH - 2) || "project";
      const safeFallback = `${fallbackNamePath}.p`;
      const raw = String(rootPath || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
      if (!raw || raw.length > MAX_PROJECT_PATH_LENGTH || /^[a-z]:/i.test(raw)) return safeFallback;
      const candidate = joinProjectPathSegments(splitProjectPathSegments(raw));
      if (!candidate) return safeFallback;
      const normalized = /\.p$/i.test(candidate) ? candidate : `${candidate}.p`;
      return normalized.length <= MAX_PROJECT_PATH_LENGTH ? normalized : safeFallback;
    }

    function normalizeProjectPath(pathValue, fallbackName = "untitled.s") {
      const raw = String(pathValue || "")
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\.\/+/, "")
        .replace(/^\/+/, "");
      const fallbackSource = String(fallbackName || "untitled.s");
      const fallbackInput = fallbackSource.length <= MAX_PROJECT_PATH_LENGTH ? fallbackSource : "untitled.s";
      const fallback = joinProjectPathSegments(splitProjectPathSegments(fallbackInput)) || "untitled.s";
      if (raw.length > MAX_PROJECT_PATH_LENGTH) return normalizeFilename(fallback);
      const candidate = joinProjectPathSegments(splitProjectPathSegments(raw)) || fallback;
      if (candidate.length > MAX_PROJECT_PATH_LENGTH) {
        return normalizeFilename(fallback.length <= MAX_PROJECT_PATH_LENGTH ? fallback : "untitled.s");
      }
      return normalizeFilename(candidate);
    }

    function splitProjectPathSegments(pathValue = "") {
      const rawSegments = String(pathValue || "")
        .trim()
        .replace(/\\/g, "/")
        .split("/")
        .map((segment) => String(segment || "").trim())
        .filter(Boolean);
      const segments = [];
      for (const segment of rawSegments) {
        if (segment === ".") continue;
        if (segment === "..") {
          if (segments.length) segments.pop();
          continue;
        }
        segments.push(segment);
      }
      return segments;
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
      const raw = String(pathValue || "");
      if (raw.length > MAX_PROJECT_PATH_LENGTH) {
        return normalizeProjectFolderSegment(fallbackName, "folder");
      }
      const rawSegments = splitProjectPathSegments(raw);
      const fallback = normalizeProjectFolderSegment(fallbackName, "folder");
      const segments = (rawSegments.length ? rawSegments : [fallback])
        .map((segment) => normalizeProjectFolderSegment(segment, fallback))
        .map((segment) => String(segment || "").trim())
        .filter(Boolean);
      return joinProjectPathSegments(segments);
    }

    function normalizeProjectFolderPaths(paths, files = []) {
      const normalized = new Set();
      let totalPathSegments = 0;
      const folderEntries = Array.isArray(paths) ? paths.slice(0, MAX_PROJECT_FILE_COUNT) : [];
      folderEntries.forEach((entry, index) => {
        const raw = String(entry || "");
        if (raw.length > MAX_PROJECT_PATH_LENGTH) return;
        const folderPath = normalizeProjectFolderPath(raw, `folder_${index + 1}`);
        const parts = splitProjectPathSegments(folderPath);
        if (!parts.length || totalPathSegments + parts.length > MAX_PROJECT_PATH_SEGMENTS) return;
        totalPathSegments += parts.length;
        for (let cursor = 1; cursor <= parts.length; cursor += 1) {
          normalized.add(joinProjectPathSegments(parts.slice(0, cursor)));
        }
      });
      const fileEntries = Array.isArray(files) ? files.slice(0, MAX_PROJECT_FILE_COUNT) : [];
      normalizeProjectFiles(fileEntries).forEach((file) => {
        const filePath = normalizeProjectPath(file?.path, "untitled.s");
        const parts = splitProjectPathSegments(filePath);
        if (parts.length <= 1 || totalPathSegments + parts.length > MAX_PROJECT_PATH_SEGMENTS) return;
        totalPathSegments += parts.length;
        for (let cursor = 1; cursor < parts.length; cursor += 1) {
          normalized.add(joinProjectPathSegments(parts.slice(0, cursor)));
        }
      });
      return [...normalized].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    }

    function normalizeProjectFileEntry(file, index = 0, fallbackId = `project-file-${index + 1}`) {
      if (!file || typeof file !== "object") return null;
      const source = String(file.source ?? "");
      const savedSource = typeof file.savedSource === "string" ? String(file.savedSource) : source;
      const path = normalizeProjectPath(file.path || file.name, `src/file_${index + 1}.s`);
      const updatedAtRaw = Number(file.updatedAt);
      const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0
        ? Math.floor(updatedAtRaw)
        : Date.now();
      return {
        id: String(file.id || fallbackId),
        path,
        source,
        savedSource,
        updatedAt
      };
    }

    function normalizeProjectFiles(files) {
      const sourceFiles = Array.isArray(files) ? files.slice(0, MAX_PROJECT_FILE_COUNT) : [];
      const reservedIds = new Set(sourceFiles
        .filter(file => file && typeof file === "object" && file.id)
        .map(file => String(file.id)));
      const usedIds = new Set();
      const usedPaths = new Set();
      const normalized = [];
      let totalPathSegments = 0;
      sourceFiles.forEach((source, index) => {
        let fallbackId = `project-file-${index + 1}`;
        if (!source?.id) {
          for (let suffix = 1; reservedIds.has(fallbackId) || usedIds.has(fallbackId); suffix += 1) {
            fallbackId = `project-file-${index + 1}_${suffix}`;
          }
        }
        const next = normalizeProjectFileEntry(source, index, fallbackId);
        if (!next) return;
        if (String(source.path || source.name || "").length > MAX_PROJECT_PATH_LENGTH) return;
        const pathSegments = splitProjectPathSegments(next.path).length;
        if (totalPathSegments + pathSegments > MAX_PROJECT_PATH_SEGMENTS) return;
        totalPathSegments += pathSegments;
        let id = next.id;
        if (usedIds.has(id)) {
          for (let suffix = 1; reservedIds.has(id) || usedIds.has(id); suffix += 1) id = `${next.id}_${suffix}`;
        }
        usedIds.add(id);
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
          id,
          path: candidate
        });
      });
      return normalized;
    }

    function selectActiveFileId(files, requested) {
      const id = String(requested ?? "");
      return files.find(file => file.id === id)?.id ?? files[0]?.id ?? "";
    }

    function normalizeProjectStateSnapshot(snapshot) {
      if (!snapshot || typeof snapshot !== "object") return null;
      const files = normalizeProjectFiles(snapshot.files);
      if (!files.length) return null;
      const activeFileId = selectActiveFileId(files, snapshot.activeFileId);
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

    function normalizeProjectSettings(settings) {
      const portable = settings && typeof settings === "object" ? { ...settings } : {};
      // BackMars is selected by the instance or the user, never by a project.
      delete portable.cloudApiBase;
      return portable;
    }

    function normalizeProjectData(project) {
      if (!project || typeof project !== "object") return null;
      const name = normalizeProjectName(project.name || "project");
      const files = normalizeProjectFiles(project.files);
      const folderPaths = normalizeProjectFolderPaths(project.folderPaths, files);
      const activeFileId = selectActiveFileId(files, project.activeFileId);
      const existingId = String(project.id || "").trim();
      let id = existingId;
      if (!id) {
        try {
          const crypto = getCrypto();
          id = typeof crypto?.randomUUID === "function"
            ? crypto.randomUUID()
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
        settings: normalizeProjectSettings(project.settings),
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
            source: initialSource,
            savedSource: initialSource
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

    function isPathInsideFolder(pathValue, folderPath) {
      const normalizedPath = normalizeProjectPath(pathValue, "untitled.s");
      const normalizedFolder = normalizeProjectFolderPath(folderPath, "folder");
      return normalizedPath.startsWith(`${normalizedFolder}/`);
    }

    return Object.freeze({
      normalizeRestoredFile, buildStartupEditorFiles, resolveStartupActiveFileId,
      normalizeWindowSessionData, normalizeProjectName, normalizeProjectRootKey,
      normalizeProjectRootPath, normalizeProjectPath, splitProjectPathSegments,
      projectPathBasename, projectPathDirname, normalizeProjectFolderPath,
      normalizeProjectFolderPaths, normalizeProjectFiles,
      normalizeProjectStateSnapshot, normalizeProjectStateSlots,
      normalizeProjectData, normalizeProjectLibraryData, createDefaultProjectData,
      mapProjectFilesToEditorFiles, buildProjectStoreState, isPathInsideFolder
    });
  }

  registry.projectWorkspace = Object.freeze({
    createProjectWorkspace, PROJECT_SCHEMA_VERSION, PROJECT_LIBRARY_SCHEMA_VERSION, PROJECT_STATE_SLOT_COUNT
  });
})(typeof window !== "undefined" ? window : globalThis);
