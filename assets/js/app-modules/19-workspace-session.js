(function registerWorkspaceSession(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  const SESSION_KEY = "mars45-web-session-v3";
  const LEGACY_SESSION_KEY = "mars45-web-session-v1";
  const SERVER_DRAFT_KEY = "mars45-web-session-server-draft-v1";
  const BUILD_UPDATE_KEY = "webmars-build-update-workspace-v1";
  const SCHEMA_VERSION = 3;
  const PERSIST_DEBOUNCE_MS = 180;
  const PERSIST_INTERVAL_MS = 2 * 60 * 1000;
  const STORAGE_TARGET_MAX_CHARS = 3600000;
  const MAX_RESTORED_SESSION_FILES = 4096;
  const localStorageKeys = Object.freeze([SESSION_KEY, LEGACY_SESSION_KEY, SERVER_DRAFT_KEY]);

  function recoveryCandidates(snapshot) {
    const withoutWindowState = { ...snapshot, windowState: null };
    const omitSavedSource = ({ savedSource, ...file }) => file;
    return [
      snapshot,
      withoutWindowState,
      {
        ...withoutWindowState,
        files: snapshot.files.map(file => file.savedSource === file.source ? omitSavedSource(file) : file)
      },
      { ...withoutWindowState, files: snapshot.files.map(omitSavedSource) }
    ];
  }

  function buildServerDraft(payload, now) {
    const files = Array.isArray(payload?.files) ? payload.files : [];
    const windows = Array.isArray(payload?.windowState?.windows) ? payload.windowState.windows : [];
    return {
      version: 1,
      updatedAt: payload?.updatedAt || now(),
      activeFileId: payload?.activeFileId || "",
      files: files.map(file => ({
        id: String(file.id || ""),
        name: String(file.name || ""),
        bytes: String(file.source || "").length
      })),
      windows: {
        total: windows.length,
        openToolIds: windows.filter(entry => entry && typeof entry === "object"
          && entry.hidden !== true && String(entry.toolId || "").trim().length)
          .map(entry => String(entry.toolId || "").trim())
      }
    };
  }

  function createWorkspaceSession({
    getLocalStorage, getUpdateStorage, readWorkspace, readWindowState, normalizeFile, normalizeWindowState,
    saveMirror, shouldSuppress, setTimer, clearTimer, now = () => Date.now()
  }) {
    let timer = null;

    function readSession(storage, key) {
      try {
        const raw = storage.getItem(key);
        if (typeof raw !== "string" || raw.length > STORAGE_TARGET_MAX_CHARS) return null;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed?.files) || parsed.files.length > MAX_RESTORED_SESSION_FILES) return null;
        const files = parsed.files.map((entry, index) => {
          const file = normalizeFile(entry, index);
          if (!file || typeof parsed.projectId !== "string") return file;
          return {
            ...file,
            draft: entry.draft === true,
            projectFileUpdatedAt: Number(entry.projectFileUpdatedAt) || 0
          };
        }).filter(Boolean);
        if (!files.length) return null;
        const active = files.find(file => file.id === String(parsed.activeFileId)) || files[0];
        return {
          files,
          activeFileId: active.id,
          active,
          windowState: normalizeWindowState(parsed.windowState),
          projectRootPath: String(parsed.projectRootPath || ""),
          projectId: typeof parsed.projectId === "string" ? parsed.projectId : undefined,
          hasTabSelection: parsed.hasTabSelection === true,
          updatedAt: Number(parsed.updatedAt) || 0
        };
      } catch {
        return null;
      }
    }

    function loadWorkspaceSession() {
      try {
        const storage = getLocalStorage();
        return readSession(storage, SESSION_KEY) || readSession(storage, LEGACY_SESSION_KEY);
      } catch {
        return null;
      }
    }

    function loadBuildUpdateSession() {
      try {
        return readSession(getUpdateStorage(), BUILD_UPDATE_KEY);
      } catch {
        return null;
      }
    }

    function capture() {
      const workspace = readWorkspace();
      if (!workspace) return null;
      const { files, activeFileId, projectRootPath, project } = workspace;
      const committedFiles = new Map((project?.files || []).map(file => [file.id, file]));
      return {
        version: SCHEMA_VERSION,
        updatedAt: now(),
        projectRootPath,
        projectId: project?.id ?? "",
        hasTabSelection: true,
        activeFileId,
        files: files.map(file => ({
          id: file.id,
          name: file.name,
          source: file.source,
          savedSource: typeof file.savedSource === "string" ? file.savedSource : file.source,
          draft: typeof file.savedSource === "string" && file.source !== file.savedSource,
          projectFileUpdatedAt: committedFiles.get(file.id)?.updatedAt || 0,
          readOnly: file?.readOnly === true,
          projectOwned: file?.projectOwned !== false,
          sourceKind: String(file?.sourceKind || ""),
          sourceProjectRootPath: String(file?.sourceProjectRootPath || ""),
          sourceProjectPath: String(file?.sourceProjectPath || file?.name || ""),
          originKey: String(file?.originKey || "")
        })),
        windowState: readWindowState()
      };
    }

    function persistWorkspaceSession(snapshot) {
      if (shouldSuppress()) return false;
      try {
        const payload = snapshot || capture();
        if (!payload) return false;
        const attempted = new Set();
        for (const candidate of recoveryCandidates(payload)) {
          const serialized = JSON.stringify(candidate);
          if (attempted.has(serialized) || serialized.length > STORAGE_TARGET_MAX_CHARS) continue;
          attempted.add(serialized);
          const storage = getLocalStorage();
          try {
            storage.setItem(SESSION_KEY, serialized);
          } catch {
            // Under storage pressure, retry without layout or redundant source.
            continue;
          }
          // Auxiliary copies must not trigger a downgrade of a saved snapshot.
          try {
            storage.setItem(SERVER_DRAFT_KEY, JSON.stringify(buildServerDraft(candidate, now)));
          } catch { /* The recovery snapshot has already been saved. */ }
          try {
            const mirror = saveMirror(candidate);
            if (mirror && typeof mirror.catch === "function") mirror.catch(() => {});
          } catch { /* A mirror is optional. */ }
          return true;
        }
      } catch {
        // Workspace state remains available in the editor.
      }
      return false;
    }

    function exportServerDraft() {
      if (shouldSuppress()) return null;
      try {
        // Export the current workspace, never a saved draft from another tab.
        const snapshot = capture();
        return snapshot ? buildServerDraft(snapshot, now) : null;
      } catch {
        return null;
      }
    }

    function cancelScheduledSave() {
      if (timer === null) return;
      clearTimer(timer);
      timer = null;
    }

    function scheduleWorkspacePersist() {
      if (shouldSuppress()) return;
      cancelScheduledSave();
      timer = setTimer(() => {
        timer = null;
        persistWorkspaceSession();
      }, PERSIST_DEBOUNCE_MS);
    }

    function clearBuildUpdateSession() {
      try {
        getUpdateStorage().removeItem(BUILD_UPDATE_KEY);
      } catch {
        // The snapshot is only read for a navigation initiated by the updater.
      }
    }

    function reloadForBuildUpdate(navigate, { canReload, flush, allowUnload }) {
      if (!canReload()) return false;
      try {
        const snapshot = capture();
        if (!snapshot) return false;
        const serialized = JSON.stringify(snapshot);
        if (serialized.length > STORAGE_TARGET_MAX_CHARS || !flush(snapshot)) return false;
        // Keep this tab's full snapshot separate from the shared local autosave.
        getUpdateStorage().setItem(BUILD_UPDATE_KEY, serialized);
        allowUnload(true);
        navigate();
        return true;
      } catch {
        allowUnload(false);
        clearBuildUpdateSession();
        return false;
      }
    }

    return Object.freeze({
      loadWorkspaceSession, loadBuildUpdateSession, clearBuildUpdateSession,
      persistWorkspaceSession, scheduleWorkspacePersist, cancelScheduledSave,
      exportServerDraft, reloadForBuildUpdate
    });
  }

  function installWorkspacePersistenceEvents({ browser, document, flush, shouldSkip, hasDirtyFiles }) {
    function saveIfActive() {
      if (!shouldSkip()) flush();
    }
    browser.addEventListener("beforeunload", event => {
      if (shouldSkip()) return;
      flush();
      if (!hasDirtyFiles()) return;
      event.preventDefault();
      event.returnValue = "";
    });
    browser.addEventListener("pagehide", saveIfActive);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") saveIfActive();
    });
    browser.setInterval(saveIfActive, PERSIST_INTERVAL_MS);
  }

  registry.workspaceSession = Object.freeze({
    createWorkspaceSession, installWorkspacePersistenceEvents, localStorageKeys
  });
})(typeof window !== "undefined" ? window : globalThis);
