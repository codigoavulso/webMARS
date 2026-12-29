(function registerProjectStorage(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const PROJECT_STORAGE_KEY = "mars45-web-project-v1";
  const PROJECT_LIBRARY_STORAGE_KEY = "mars45-web-project-library-v1";

  function createProjectStorage({
    getStorage, getRepository, onMirrorError, workspace,
    trackLibrary = false, getOpenProject = () => null, validateMergedLibrary = () => true, onLibraryConflict = () => {},
    allowProjectWrites = () => true
  }) {
    let observedLibrary = null;
    let observedRaw = null;
    let reportedConflict;

    function projectsByRoot(library) {
      return new Map(library.projects.map(project => [workspace.normalizeProjectRootKey(project.rootPath), project]));
    }

    function compactFileForStorage(file) {
      if (!file || typeof file !== "object") return file;
      if (typeof file.savedSource === "string" && file.savedSource === String(file.source ?? "")) {
        const { savedSource, ...rest } = file;
        return rest;
      }
      return file;
    }

    function compactProjectForStorage(project) {
      if (!project || typeof project !== "object") return project;
      if (!Array.isArray(project.files)) return project;
      let changed = false;
      const files = project.files.map((file) => {
        const compacted = compactFileForStorage(file);
        if (compacted !== file) changed = true;
        return compacted;
      });
      return changed ? { ...project, files } : project;
    }

    function compactLibraryForStorage(library) {
      if (!library || typeof library !== "object" || !Array.isArray(library.projects)) return library;
      let changed = false;
      const projects = library.projects.map((project) => {
        const compacted = compactProjectForStorage(project);
        if (compacted !== project) changed = true;
        return compacted;
      });
      return changed ? { ...library, projects } : library;
    }

    function projectContents(project) {
      if (!project) return null;
      // Starting or focusing another tab can change its editor and window state
      // without changing the underlying project.
      const { updatedAt, isOpen, activeFileId, settings, layout, files, ...contents } = project;
      return JSON.stringify({
        ...contents,
        files: files.map(({ updatedAt, ...file }) => compactFileForStorage(file))
      });
    }

    function reportConflict(raw) {
      if (reportedConflict === raw) return;
      reportedConflict = raw;
      onLibraryConflict();
    }

    function rebaseLibrary(library, raw, replace) {
      if (!trackLibrary || replace || !observedLibrary || raw === observedRaw) return library;
      const persisted = raw === null ? { projects: [] } : JSON.parse(raw);
      if (!Array.isArray(persisted?.projects)) return null;
      const latest = workspace.normalizeProjectLibraryData(persisted);
      const original = projectsByRoot(observedLibrary);
      const requested = projectsByRoot(library);
      const current = projectsByRoot(latest);
      const keyFor = workspace.normalizeProjectRootKey;
      const openKey = keyFor(getOpenProject()?.rootPath);
      if (openKey && original.has(openKey)
        && projectContents(original.get(openKey)) !== projectContents(current.get(openKey))) return null;

      for (const key of new Set([...original.keys(), ...requested.keys()])) {
        const before = original.get(key);
        const after = requested.get(key);
        if (JSON.stringify(before) === JSON.stringify(after)) continue;
        if (projectContents(before) !== projectContents(current.get(key))) return null;
        if (after) current.set(key, after);
        else current.delete(key);
      }

      const selected = keyFor(library.activeRootPath);
      const keepSelection = selected !== keyFor(observedLibrary.activeRootPath);
      if (keepSelection && selected && !current.has(selected)) return null;
      return workspace.normalizeProjectLibraryData({
        version: latest.version,
        activeRootPath: keepSelection ? library.activeRootPath : latest.activeRootPath,
        projects: [...current.values()]
      });
    }

    function prepareLibrary(library, raw, options) {
      let prepared;
      try { prepared = rebaseLibrary(library, raw, options.replace === true); }
      catch { prepared = null; }
      if (!prepared) reportConflict(raw);
      if (prepared && prepared !== library && !validateMergedLibrary(prepared)) return null;
      return prepared;
    }

    function acknowledgeLibrary(library, committed, committedRaw = null) {
      if (!trackLibrary) return;
      const raw = typeof committedRaw === "string"
        ? committedRaw
        : JSON.stringify(compactLibraryForStorage(committed));
      observedLibrary = workspace.normalizeProjectLibraryData(JSON.parse(raw));
      observedRaw = raw;
      reportedConflict = undefined;
      // Runtime adopts this candidate as the in-memory catalogue after a save.
      if (library !== committed) Object.assign(library, committed);
    }

    function mirror(method, value) {
      try {
        const pending = getRepository()?.[method]?.(value);
        if (pending && typeof pending.catch === "function") pending.catch(onMirrorError);
      } catch (error) {
        // A synchronous mirror failure does not undo the authoritative write.
        onMirrorError(error);
      }
    }

    function load(key, normalize) {
      try {
        const raw = getStorage().getItem(key);
        return raw ? normalize(JSON.parse(raw)) : null;
      } catch {
        return null;
      }
    }

    function save(key, value, mirrorMethod, options) {
      let serialized;
      try {
        const compacted = key === PROJECT_LIBRARY_STORAGE_KEY
          ? compactLibraryForStorage(value)
          : (key === PROJECT_STORAGE_KEY ? compactProjectForStorage(value) : value);
        serialized = JSON.stringify(compacted);
        getStorage().setItem(key, serialized);
      } catch {
        return false;
      }
      if (options.mirror !== false) mirror(mirrorMethod, value);
      return serialized;
    }

    function saveProjectLibraryData(library, options = {}) {
      if (!allowProjectWrites()) return false;
      let raw;
      try { raw = trackLibrary ? getStorage().getItem(PROJECT_LIBRARY_STORAGE_KEY) : null; }
      catch { return false; }
      const committed = prepareLibrary(library, raw, options);
      if (!committed) return false;
      const serialized = save(PROJECT_LIBRARY_STORAGE_KEY, committed, "mirrorLibrary", { mirror: false });
      if (!serialized) return false;
      acknowledgeLibrary(library, committed, serialized);
      if (options.mirror !== false) mirror("mirrorLibrary", committed);
      return true;
    }

    function saveProjectData(project, options = {}) {
      if (!allowProjectWrites()) return false;
      return Boolean(save(PROJECT_STORAGE_KEY, project, "saveProject", options));
    }

    function restoreProjectStorageValue(key, value) {
      try {
        if (value == null) getStorage().removeItem(key);
        else getStorage().setItem(key, value);
        return true;
      } catch {
        return false;
      }
    }

    function saveProjectAndLibraryData(project, library) {
      if (!allowProjectWrites()) return false;
      let previousProject, previousLibrary;
      try {
        const storage = getStorage();
        previousProject = storage.getItem(PROJECT_STORAGE_KEY);
        previousLibrary = storage.getItem(PROJECT_LIBRARY_STORAGE_KEY);
      } catch {
        return false;
      }
      const committed = prepareLibrary(library, previousLibrary, {});
      if (!committed) return false;
      const serializedLibrary = save(PROJECT_LIBRARY_STORAGE_KEY, committed, "mirrorLibrary", { mirror: false });
      if (!serializedLibrary) return false;
      // localStorage is authoritative. Mirror only after both writes commit.
      const active = committed !== library
        ? projectsByRoot(committed).get(workspace.normalizeProjectRootKey(committed.activeRootPath))
        : project;
      const saved = active && typeof active === "object"
        ? saveProjectData(active, { mirror: false })
        : restoreProjectStorageValue(PROJECT_STORAGE_KEY, null);
      if (saved) {
        acknowledgeLibrary(library, committed, serializedLibrary);
        mirror("mirrorLibrary", committed);
        return true;
      }
      restoreProjectStorageValue(PROJECT_LIBRARY_STORAGE_KEY, previousLibrary);
      restoreProjectStorageValue(PROJECT_STORAGE_KEY, previousProject);
      return false;
    }

    return Object.freeze({
      loadProjectData: () => load(PROJECT_STORAGE_KEY, workspace.normalizeProjectData),
      loadProjectLibraryData: () => load(PROJECT_LIBRARY_STORAGE_KEY, (value) => {
        if (!Array.isArray(value?.projects)) return null;
        const library = workspace.normalizeProjectLibraryData(value);
        return value.resetToDefault === true && value.projects.length === 0
          ? { ...library, resetToDefault: true } : library;
      }),
      saveProjectData, saveProjectLibraryData, saveProjectAndLibraryData, restoreProjectStorageValue
    });
  }

  registry.projectStorage = Object.freeze({ createProjectStorage, PROJECT_STORAGE_KEY, PROJECT_LIBRARY_STORAGE_KEY });
})(typeof window !== "undefined" ? window : globalThis);
