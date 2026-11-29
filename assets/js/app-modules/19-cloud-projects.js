(function registerCloudProjects(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const CLOUD_PROJECT_DOCUMENT_KIND = "webmars-project";
  const CLOUD_PROJECT_DOCUMENT_VERSION = 1;
  const MAX_CLOUD_PROJECT_FILE_COUNT = 4096;

  function createCloudProjects(workspace) {
    const {
      normalizeProjectRootKey, normalizeProjectRootPath, normalizeProjectPath,
      normalizeProjectFolderPaths, normalizeProjectFiles, normalizeProjectData,
      isPathInsideFolder
    } = workspace;

    function parseTimestampValue(value, fallback = 0) {
      const numeric = Number(value);
      if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric);
      const parsed = Date.parse(String(value || ""));
      return Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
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
        const fileEntries = [];
        for (const path in payload.files) {
          if (!Object.prototype.hasOwnProperty.call(payload.files, path)) continue;
          if (fileEntries.length >= MAX_CLOUD_PROJECT_FILE_COUNT) break;
          fileEntries.push([path, payload.files[path]]);
        }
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

    // The document and the ETag describe the same remote revision.
    const records = new Map();

    function clearCloudProjectSyncDocuments() {
      records.clear();
    }

    function setCloudProjectSyncDocument(rootPath, project, versionToken = "") {
      const key = normalizeProjectRootKey(rootPath);
      if (!key) return;
      const normalized = project && normalizeProjectData(project);
      if (normalized) records.set(key, { project: normalized, versionToken: String(versionToken || "").trim() });
      else records.delete(key);
    }

    function getCloudProjectVersionToken(rootPath) {
      return records.get(normalizeProjectRootKey(rootPath))?.versionToken || "";
    }

    function getCloudProjectSyncDocument(rootPath) {
      return records.get(normalizeProjectRootKey(rootPath))?.project || null;
    }

    function describeDocuments() {
      return Array.from(records, ([rootKey, { project }]) => ({
        rootKey, rootPath: String(project.rootPath || ""), fileCount: normalizeProjectFiles(project.files).length
      }));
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

    return Object.freeze({
      get size() { return records.size; },
      parseTimestampValue, serializeProjectForCloud,
      deserializeProjectFromCloudDocument, chooseLatestRemoteProjectByName,
      clearCloudProjectSyncDocuments, setCloudProjectSyncDocument,
      getCloudProjectVersionToken, getCloudProjectSyncDocument,
      buildProjectCloudSyncSummary, describeDocuments
    });
  }

  registry.cloudProjects = Object.freeze({ createCloudProjects });
})(typeof window !== "undefined" ? window : globalThis);
