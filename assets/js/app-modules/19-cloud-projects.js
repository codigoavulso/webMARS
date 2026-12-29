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
      const compactFiles = normalized.files.map((file) => {
        if (typeof file.savedSource === "string" && file.savedSource === String(file.source ?? "")) {
          const { savedSource, ...rest } = file;
          return rest;
        }
        return file;
      });
      return {
        kind: CLOUD_PROJECT_DOCUMENT_KIND,
        version: CLOUD_PROJECT_DOCUMENT_VERSION,
        savedAt: new Date().toISOString(),
        project: { ...normalized, files: compactFiles }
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
    const recordStamps = new Map();
    let nextRecordStamp = 0;

    function bumpRecordStamp(key) {
      nextRecordStamp += 1;
      recordStamps.set(key, nextRecordStamp);
    }

    function clearCloudProjectSyncDocuments() {
      for (const key of records.keys()) bumpRecordStamp(key);
      records.clear();
    }

    function pruneCloudProjectSyncDocuments(activeRootKeys) {
      const keep = activeRootKeys instanceof Set ? activeRootKeys : new Set(activeRootKeys || []);
      for (const key of records.keys()) {
        if (!keep.has(key)) {
          bumpRecordStamp(key);
          records.delete(key);
        }
      }
    }

    function setCloudProjectSyncDocument(rootPath, project, versionToken = "") {
      const key = normalizeProjectRootKey(rootPath);
      if (!key) return;
      const normalized = project && normalizeProjectData(project);
      bumpRecordStamp(key);
      if (normalized) records.set(key, { project: normalized, versionToken: String(versionToken || "").trim() });
      else records.delete(key);
    }

    function getCloudProjectSyncStamp(rootPath) {
      return recordStamps.get(normalizeProjectRootKey(rootPath)) || 0;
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
      const localPaths = new Set();
      const remoteByPath = new Map();
      for (let i = 0; i < remoteFiles.length; i += 1) {
        const rf = remoteFiles[i];
        remoteByPath.set(normalizeProjectPath(rf.path, "untitled.s"), String(rf.source ?? ""));
      }
      const fileTones = new Map();
      const folderTotals = new Map();
      const folderSynced = new Map();
      const folderHasRemoteOnly = new Set();
      let syncedFiles = 0;

      const markAncestorFolders = (filePath, cb) => {
        let slash = filePath.lastIndexOf("/");
        while (slash > 0) {
          const folder = filePath.slice(0, slash);
          cb(folder);
          slash = folder.lastIndexOf("/");
        }
      };

      for (let i = 0; i < localFiles.length; i += 1) {
        const file = localFiles[i];
        const path = normalizeProjectPath(file.path, "untitled.s");
        localPaths.add(path);
        const remoteSource = remoteByPath.get(path);
        const synced = typeof remoteSource === "string" && remoteSource === String(file.source ?? "");
        if (synced) syncedFiles += 1;
        fileTones.set(path, synced ? "green" : "red");
        markAncestorFolders(path, (folder) => {
          folderTotals.set(folder, (folderTotals.get(folder) || 0) + 1);
          if (synced) folderSynced.set(folder, (folderSynced.get(folder) || 0) + 1);
        });
      }

      let remoteOnlyCount = 0;
      remoteByPath.forEach((_src, path) => {
        if (localPaths.has(path)) return;
        remoteOnlyCount += 1;
        markAncestorFolders(path, (folder) => folderHasRemoteOnly.add(folder));
      });

      const folderTones = new Map();
      let localOnlyFolderCount = 0;
      for (let i = 0; i < localFolders.length; i += 1) {
        const folderPath = localFolders[i];
        if (!remoteFolders.has(folderPath)) localOnlyFolderCount += 1;
        const total = folderTotals.get(folderPath) || 0;
        const hasRemoteOnly = folderHasRemoteOnly.has(folderPath);
        if (total === 0) {
          folderTones.set(folderPath, remoteFolders.has(folderPath) && !hasRemoteOnly ? "green" : "red");
        } else {
          folderTones.set(folderPath, classifyCloudSyncTone(folderSynced.get(folderPath) || 0, total, hasRemoteOnly));
        }
      }

      let remoteOnlyFolderCount = 0;
      remoteFolders.forEach((folderPath) => {
        if (!localFolders.includes(folderPath)) remoteOnlyFolderCount += 1;
      });
      return {
        projectTone: remoteProject
          ? classifyCloudSyncTone(syncedFiles, localFiles.length, remoteOnlyCount > 0 || remoteOnlyFolderCount > 0 || localOnlyFolderCount > 0)
          : "red",
        fileTones,
        folderTones
      };
    }

    return Object.freeze({
      get size() { return records.size; },
      parseTimestampValue, serializeProjectForCloud,
      deserializeProjectFromCloudDocument, chooseLatestRemoteProjectByName,
      clearCloudProjectSyncDocuments, pruneCloudProjectSyncDocuments, setCloudProjectSyncDocument,
      getCloudProjectVersionToken, getCloudProjectSyncStamp, getCloudProjectSyncDocument,
      buildProjectCloudSyncSummary, describeDocuments
    });
  }

  registry.cloudProjects = Object.freeze({ createCloudProjects });
})(typeof window !== "undefined" ? window : globalThis);
