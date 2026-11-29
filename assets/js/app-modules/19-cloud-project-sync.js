(function registerCloudProjectSync(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function createCloudProjectSync({
    workspace, documents, client, isAuthenticated, getUser, getLocalProjects, isLocallyDeleted,
    getSessionEpoch = () => 0, getLocalProject,
    upsertProjectInLibrary, importCloudProjectRecord, resolveCloudProjectConflict,
    refreshTree, postMarsMessage, translateText, describeCloudError
  }) {
    const { normalizeProjectData, normalizeProjectRootKey } = workspace;
    const {
      serializeProjectForCloud, deserializeProjectFromCloudDocument, chooseLatestRemoteProjectByName,
      clearCloudProjectSyncDocuments, setCloudProjectSyncDocument, getCloudProjectVersionToken,
      buildProjectCloudSyncSummary
    } = documents;
    const { listCloudProjects, loadCloudProject, cloudProjectPath, cloudRequestJson } = client;
    let pendingRefresh = null;
    let refreshOwner = null;
    let refreshEpoch = null;

    function projectApiPath(id) {
      if (typeof cloudProjectPath === "function") return cloudProjectPath(id);
      // Keep injected/legacy clients safe too; production uses the shared helper.
      if (!(typeof id === "string" || (typeof id === "number" && Number.isFinite(id)))) {
        throw new TypeError("Cloud project ID must be a string or finite number.");
      }
      const value = String(id);
      if (!value || value !== value.trim() || value === "." || value === ".."
        || /[\\/\\\\\u0000-\u001f\u007f]/.test(value)) {
        throw new TypeError("Cloud project ID must be a single safe path segment.");
      }
      return `/projects/${encodeURIComponent(value)}`;
    }

    function rememberProject(rootPath, record) {
      const project = deserializeProjectFromCloudDocument(record?.project, rootPath);
      setCloudProjectSyncDocument(rootPath, project, record?.etag);
    }

    async function renameCloudProjectByName(previousRootPath, nextRootPath) {
      if (!isAuthenticated()) return false;
      const epoch = getSessionEpoch();
      const isCurrentSession = () => getSessionEpoch() === epoch && isAuthenticated();
      const previousName = String(previousRootPath || "").trim();
      const nextName = String(nextRootPath || "").trim();
      if (!previousName || !nextName || previousName === nextName) return false;
      try {
        const remoteProjects = await listCloudProjects();
        if (!isCurrentSession()) return false;
        const remote = remoteProjects.find((entry) => (
          normalizeProjectRootKey(entry?.name || "") === normalizeProjectRootKey(previousName)
        ));
        if (!remote || !Number.isFinite(Number(remote.id))) return false;
        let versionToken = String(remote.etag || getCloudProjectVersionToken(previousName) || "").trim();
        if (!versionToken) {
          const current = await loadCloudProject(remote.id);
          if (!isCurrentSession()) return false;
          versionToken = String(current?.etag || "").trim();
        }
        if (!versionToken) throw new Error(translateText("The cloud service did not provide a project version token."));
        const payload = await cloudRequestJson(projectApiPath(remote.id), {
          method: "PUT",
          headers: { "If-Match": versionToken },
          body: { name: nextName }
        });
        if (!isCurrentSession()) return false;
        setCloudProjectSyncDocument(previousName, null);
        rememberProject(nextName, payload?.project);
        return true;
      } catch (error) {
        if (!isCurrentSession()) return false;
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
      const owner = getUser();
      const epoch = getSessionEpoch();
      if (pendingRefresh && refreshOwner === owner && refreshEpoch === epoch) return pendingRefresh;
      const shouldPostStatus = options.postStatus === true;
      const isCurrentSession = () => isAuthenticated() && getUser() === owner && getSessionEpoch() === epoch;
      refreshOwner = owner;
      refreshEpoch = epoch;
      const refresh = (async () => {
        const localProjects = isAuthenticated() ? getLocalProjects() : [];
        if (!localProjects.length) {
          clearCloudProjectSyncDocuments();
          if (options.render !== false) refreshTree();
          return { ok: true, count: 0 };
        }

        if (shouldPostStatus) {
          postMarsMessage("Syncing Cloud projects...");
        }

        const remoteProjects = await listCloudProjects();
        if (!isCurrentSession()) return { ok: false, count: 0 };
        const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
        clearCloudProjectSyncDocuments();

        for (const entry of localProjects) {
          const localProject = normalizeProjectData(entry);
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

        if (options.render !== false) refreshTree();
        if (shouldPostStatus) {
          postMarsMessage("Cloud project sync finished: {count} project(s) checked.", {
            count: documents.size
          });
        }
        return { ok: true, count: documents.size };
      })().catch((error) => {
        if (!isCurrentSession()) return { ok: false, count: 0 };
        const message = describeCloudError(error, "Cloud project sync failed.");
        if (shouldPostStatus) {
          postMarsMessage("[warn] Cloud project sync failed: {message}", { message });
        }
        throw error;
      }).finally(() => {
        if (pendingRefresh === refresh) {
          pendingRefresh = null;
          refreshOwner = null;
          refreshEpoch = null;
        }
      });
      pendingRefresh = refresh;
      return refresh;
    }

    function cancelledTransfer() {
      return Object.assign(new Error("Cloud project transfer cancelled."), { name: "AbortError" });
    }

    function requireSession(epoch) {
      if (getSessionEpoch() !== epoch) throw cancelledTransfer();
    }

    function latestLocalProject(project) {
      if (!getLocalProject) return project;
      const latest = normalizeProjectData(getLocalProject(project.rootPath));
      return latest?.id === project.id ? latest : null;
    }

    function findLocalImportTarget(rootPath) {
      if (getLocalProject) return getLocalProject(rootPath);
      const key = normalizeProjectRootKey(rootPath);
      return getLocalProjects().find(project => normalizeProjectRootKey(project?.rootPath) === key);
    }

    function localRevision(project) {
      const { updatedAt, isOpen, activeFileId, layout, settings, files, ...contents } = project;
      return JSON.stringify({ ...contents, files: files.map(({ updatedAt, ...file }) => file) });
    }

    function remoteConflict(record) {
      const error = new Error("Cloud project differs; both copies were preserved.");
      error.status = 412;
      error.payload = { code: "stale_version", project: record };
      return error;
    }

    async function writeProject(project, path, options, epoch) {
      requireSession(epoch);
      const name = project.rootPath;
      const payload = await cloudRequestJson(path, { ...options, body: { name, project: serializeProjectForCloud(project) } });
      requireSession(epoch);
      rememberProject(name, payload?.project);
      return { created: options.method === "POST", project: payload?.project || null };
    }

    async function saveProjectToCloud(project, remoteProjectsByName = null, options = {}) {
      const epoch = options.epoch ?? getSessionEpoch();
      requireSession(epoch);
      const normalized = normalizeProjectData(project);
      if (!normalized) throw new Error("Active project is not valid.");

      const projectName = normalized.rootPath;
      const existing = remoteProjectsByName instanceof Map
        ? remoteProjectsByName.get(normalizeProjectRootKey(projectName))
        : null;
      if (!existing || !Number.isFinite(Number(existing.id))) {
        const latest = latestLocalProject(normalized);
        if (!latest) throw cancelledTransfer();
        return writeProject(latest, "/projects", { method: "POST" }, epoch);
      }
      const current = await loadCloudProject(existing.id);
      requireSession(epoch);
      const currentDocument = deserializeProjectFromCloudDocument(current?.project, projectName);
      if (!currentDocument) throw new Error(translateText("The cloud project is invalid."));
      let reviewed = latestLocalProject(normalized);
      let resolution;
      while (reviewed) {
        if (buildProjectCloudSyncSummary(reviewed, currentDocument).projectTone === "green") {
          setCloudProjectSyncDocument(projectName, currentDocument, current.etag);
          return { created: false, unchanged: true, project: current };
        }
        resolution = options.interactive !== false && await resolveCloudProjectConflict(reviewed, currentDocument, {
          epoch, previous: resolution?.value
        });
        requireSession(epoch);
        if (!resolution?.ok || !resolution?.value) throw remoteConflict(current);
        const latest = latestLocalProject(reviewed);
        if (latest && localRevision(latest) === localRevision(reviewed)) break;
        reviewed = latest;
      }
      if (!reviewed) throw cancelledTransfer();
      if (resolution.value.choice === "both" || resolution.value.choice === "cloud") {
        let result = { created: false, direction: "pull", project: current };
        if (resolution.value.choice === "both") {
          const rootPath = workspace.normalizeProjectRootPath(resolution.value.newName);
          const copy = normalizeProjectData({
            ...reviewed, rootPath, id: "", isOpen: false,
            name: workspace.normalizeProjectName(rootPath.replace(/\.p$/i, "")), createdAt: 0, updatedAt: 0
          });
          if (getLocalProject?.(rootPath)) throw Object.assign(new Error("Project already exists."), { status: 409 });
          if (!upsertProjectInLibrary(copy, { makeActive: false })) throw new Error(translateText("The cloud project could not be saved locally."));
          result = await writeProject(copy, "/projects", { method: "POST" }, epoch);
          const latest = latestLocalProject(reviewed);
          const latestCopy = latestLocalProject(copy);
          if (!latest || !latestCopy || localRevision(latest) !== localRevision(reviewed)
            || localRevision(latestCopy) !== localRevision(copy)) {
            postMarsMessage("[warn] The Cloud copy '{copy}' was saved. The local project '{name}' was left unchanged.", {
              copy: copy.rootPath, name: projectName
            });
            return { ...result, direction: "push", preservedOriginal: true };
          }
        }
        const imported = importCloudProjectRecord(current, { open: false, rootPath: projectName });
        if (!imported) throw new Error(translateText("The cloud project could not be saved locally."));
        setCloudProjectSyncDocument(projectName, imported, current.etag);
        return result;
      }
      if (resolution.value.choice !== "local") throw new Error("Invalid conflict resolution.");
      // Send the version this workspace last read. The service answers 412 when
      // the stored copy moved on, which turns a silent overwrite into a reported
      // conflict.
      let versionToken = String(current.etag || "").trim();
      if (!versionToken) {
        const current = await loadCloudProject(existing.id);
        requireSession(epoch);
        versionToken = String(current?.etag || "").trim();
        const latestRemote = deserializeProjectFromCloudDocument(current?.project, projectName);
        if (!latestRemote || buildProjectCloudSyncSummary(currentDocument, latestRemote).projectTone !== "green") {
          throw remoteConflict(current);
        }
        const latest = latestLocalProject(reviewed);
        if (!latest || localRevision(latest) !== localRevision(reviewed)) throw cancelledTransfer();
      }
      if (!versionToken) throw new Error(translateText("The cloud service did not provide a project version token."));
      return writeProject(reviewed, projectApiPath(existing.id), {
        method: "PUT", headers: { "If-Match": versionToken }
      }, epoch);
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
      if (remote) rememberProject(rootPath, remote);
      postMarsMessage(
        "[warn] '{name}' changed in the cloud since it was loaded; nothing was overwritten. Sync again to review the difference.",
        { name: rootPath }
      );
    }

    async function reconcileProjectLibrary(epoch = getSessionEpoch()) {
      requireSession(epoch);
      const localProjects = getLocalProjects();
      const remoteProjects = await listCloudProjects();
      requireSession(epoch);
      const remoteByName = chooseLatestRemoteProjectByName(remoteProjects);
      let uploaded = 0;
      let downloaded = 0;
      let skipped = 0;
      let conflicted = 0;

      for (const entry of localProjects) {
        const localProject = normalizeProjectData(entry);
        if (!localProject) {
          skipped += 1;
          continue;
        }

        const remoteKey = normalizeProjectRootKey(localProject.rootPath);
        const remoteMeta = remoteByName.get(remoteKey);
        if (!remoteMeta) {
          await saveProjectToCloud(localProject, null, { epoch });
          uploaded += 1;
          continue;
        }

        try {
          const result = await saveProjectToCloud(localProject, remoteByName, { epoch });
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
        if (isLocallyDeleted(remoteMeta.name)) { skipped += 1; continue; }
        requireSession(epoch);
        const projectRecord = remoteMeta.project
          ? remoteMeta
          : await loadCloudProject(remoteMeta.id);
        requireSession(epoch);
        const fallbackRootPath = String(projectRecord?.name || "project.p").trim() || "project.p";
        const remoteProject = deserializeProjectFromCloudDocument(projectRecord?.project, fallbackRootPath);
        if (!remoteProject || isLocallyDeleted(remoteMeta.name) || isLocallyDeleted(remoteProject.rootPath)) {
          skipped += 1;
          continue;
        }
        const existingLocal = findLocalImportTarget(remoteProject.rootPath);
        if (existingLocal) {
          setCloudProjectSyncDocument(remoteProject.rootPath, remoteProject, projectRecord.etag);
          if (buildProjectCloudSyncSummary(existingLocal, remoteProject).projectTone === "green") skipped += 1;
          else conflicted += 1;
          continue;
        }
        const imported = importCloudProjectRecord(projectRecord, { open: false, rootPath: remoteProject.rootPath });
        if (imported) downloaded += 1;
        else skipped += 1;
      }
      return { uploaded, downloaded, skipped, conflicted };
    }

    return Object.freeze({
      renameCloudProjectByName, refreshCloudProjectSyncDocuments, saveProjectToCloud, reconcileProjectLibrary,
      isCloudStaleVersionError, isCloudDuplicateNameError, reportCloudSaveConflict
    });
  }

  registry.cloudProjectSync = Object.freeze({ createCloudProjectSync });
})(typeof window !== "undefined" ? window : globalThis);
