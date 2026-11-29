(function registerProjectFiles(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function createProjectFiles({ workspace, getPathExtension }) {
    const {
      normalizeProjectRootPath, normalizeProjectRootKey, normalizeProjectPath, normalizeProjectFiles,
      normalizeProjectFolderPath, normalizeProjectFolderPaths, projectPathBasename, isPathInsideFolder
    } = workspace;

    function findFile(project, filePath) {
      const path = normalizeProjectPath(filePath);
      const files = Array.isArray(project?.files) ? project.files : [];
      for (const [index, file] of files.entries()) {
        if (normalizeProjectPath(file?.path || file?.name, `src/file_${index + 1}.s`) === path) {
          return { path, file };
        }
      }
      return null;
    }

    function pathInFolder(folder, basename) {
      return folder ? `${folder}/${basename}` : basename;
    }

    function normalizeOptionalFolder(path) {
      return String(path || "").trim() ? normalizeProjectFolderPath(path) : "";
    }

    function splitName(name) {
      const dot = name.lastIndexOf(".");
      return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    }

    function occupiedFolderPaths(project) {
      return normalizeProjectFolderPaths(project?.folderPaths, project?.files);
    }

    function fileHasParent(files, path) {
      return files.some(file => isPathInsideFolder(path, file.path));
    }

    function availableNewFilePath(project, path, editorFiles = []) {
      const openProjectPaths = editorFiles.filter(file => file.projectOwned !== false)
        .map(file => normalizeProjectPath(file.name));
      const paths = new Set([...normalizeProjectFiles(project?.files).map(file => file.path), ...openProjectPaths]);
      const files = [...paths].map(path => ({ path }));
      if (fileHasParent(files, path)) return null;
      const occupied = new Set([
        ...files.map(file => file.path), ...editorFiles.map(file => file.name),
        ...normalizeProjectFolderPaths(project?.folderPaths, files)
      ]);
      const [stem, extension] = splitName(path);
      let candidate = path;
      for (let suffix = 1; occupied.has(candidate); suffix += 1) candidate = stem + "_" + suffix + extension;
      return candidate;
    }

    function copyDestination(project, folderPath, filePath) {
      const folder = normalizeOptionalFolder(folderPath);
      const basename = projectPathBasename(normalizeProjectPath(filePath));
      const files = normalizeProjectFiles(project?.files);
      const paths = new Set([...files.map(file => file.path), ...occupiedFolderPaths(project)]);
      const blocked = !!folder && folderConflictsWithFile(files, folder);
      const [stem, extension] = splitName(basename);
      const fallbackExtension = getPathExtension(basename);

      function candidate(name) {
        const entered = String(name || "").trim().replace(/\\/g, "/");
        let nextBase = entered.split("/").filter(Boolean).pop() || basename;
        if (!getPathExtension(nextBase) && fallbackExtension) nextBase += fallbackExtension;
        nextBase = projectPathBasename(normalizeProjectPath(nextBase, basename));
        const path = normalizeProjectPath(pathInFolder(folder, nextBase), basename);
        return { path, basename: nextBase, occupied: paths.has(path) };
      }

      const path = normalizeProjectPath(pathInFolder(folder, basename), basename);
      return { path, blocked, occupied: paths.has(path), suggestion: `${stem}_copy${extension}`, candidate };
    }

    function copyFile(project, file, path) {
      const files = normalizeProjectFiles(project.files);
      if (files.some(entry => entry.path === path) || occupiedFolderPaths(project).includes(path)
          || fileHasParent(files, path)) return { ok: false, reason: "exists" };
      const ids = new Set(files.map(entry => String(entry.id || "").trim()).filter(Boolean));
      let id;
      do {
        id = `project-file-copy-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
      } while (ids.has(id));

      const source = String(file.source ?? "");
      files.push({
        id, path, source, savedSource: typeof file.savedSource === "string" ? file.savedSource : source,
        updatedAt: Date.now()
      });
      project.files = files;
      return { ok: true, path };
    }

    function renameFile(project, oldPath, targetPath, { makeUnique = false } = {}) {
      const files = normalizeProjectFiles(project.files);
      const index = files.findIndex(file => normalizeProjectPath(file.path) === oldPath);
      if (index < 0) return { ok: false, reason: "missing" };
      if (fileHasParent(files, targetPath)) return { ok: false, reason: "exists" };
      const occupied = new Set([
        ...files.filter((_, position) => position !== index).map(file => file.path),
        ...occupiedFolderPaths(project)
      ]);

      let path = targetPath;
      if (makeUnique) {
        const [stem, extension] = splitName(path);
        for (let suffix = 1; occupied.has(path); suffix += 1) {
          path = `${stem}_${suffix}${extension}`;
        }
      } else if (occupied.has(path)) {
        return { ok: false, reason: "exists" };
      }
      if (path === oldPath) return { ok: false, reason: "unchanged" };
      files[index] = { ...files[index], path, updatedAt: Date.now() };
      project.files = files;
      return { ok: true, path };
    }

    function moveFile(project, oldPath, destinationFolderPath) {
      const folder = normalizeOptionalFolder(destinationFolderPath);
      const targetPath = normalizeProjectPath(pathInFolder(folder, projectPathBasename(oldPath)));
      return renameFile(project, oldPath, targetPath, { makeUnique: true });
    }

    function folderConflictsWithFile(files, path) {
      return files.some(file => file.path === path) || fileHasParent(files, path);
    }

    function createFolder(project, path) {
      if (normalizeProjectFolderPaths(project.folderPaths, project.files).includes(path)
          || folderConflictsWithFile(normalizeProjectFiles(project.files), path)) {
        return { ok: false, reason: "exists" };
      }
      project.folderPaths = [...(Array.isArray(project.folderPaths) ? project.folderPaths : []), path];
      return { ok: true, path };
    }

    function renameFolder(project, oldPath, path) {
      if (path === oldPath) return { ok: false, reason: "unchanged" };
      if (path.startsWith(oldPath + "/")) return { ok: false, reason: "descendant" };
      const folders = normalizeProjectFolderPaths(project.folderPaths, project.files);
      if (!folders.includes(oldPath)) return { ok: false, reason: "missing" };
      const files = normalizeProjectFiles(project.files);
      if (folders.includes(path) || folderConflictsWithFile(files, path)) {
        return { ok: false, reason: "exists" };
      }
      project.files = files.map(file => {
        const currentPath = normalizeProjectPath(file.path);
        if (!isPathInsideFolder(currentPath, oldPath)) return file;
        const suffix = currentPath.slice(oldPath.length + 1);
        return { ...file, path: normalizeProjectPath(pathInFolder(path, suffix), projectPathBasename(currentPath)), updatedAt: Date.now() };
      });
      project.folderPaths = (Array.isArray(project.folderPaths) ? project.folderPaths : []).map(folder => {
        const normalized = normalizeProjectFolderPath(folder);
        if (normalized === oldPath) return path;
        if (!normalized.startsWith(oldPath + "/")) return normalized;
        const suffix = normalized.slice(oldPath.length + 1);
        return normalizeProjectFolderPath(pathInFolder(path, suffix), suffix || "folder");
      });
      return { ok: true, path };
    }

    function localNodeKey(type, rootPath, path) {
      const key = type + ":" + normalizeProjectRootKey(rootPath);
      if (type === "project") return key;
      const normalized = normalizeSelectedPath(type, path);
      return key + ":" + normalized;
    }

    function buildDeletePlan(selectedNodes = []) {
      const unique = new Map();
      for (const selection of Array.isArray(selectedNodes) ? selectedNodes : []) {
        if (!selection || typeof selection !== "object" || selection.readOnly === true) continue;
        const type = String(selection.type || "").trim();
        if (type !== "project" && type !== "folder" && type !== "file") continue;
        const rootPath = normalizeProjectRootPath(selection.rootPath || "project.p");
        const path = type === "project" ? "" : normalizeSelectedPath(type, selection.path);
        unique.set(localNodeKey(type, rootPath, path), { type, rootPath, path });
      }

      const projects = [];
      const projectKeys = new Set();
      for (const { type, rootPath } of unique.values()) {
        if (type !== "project") continue;
        projects.push(rootPath);
        projectKeys.add(normalizeProjectRootKey(rootPath));
      }

      const grouped = new Map();
      for (const { type, rootPath, path } of unique.values()) {
        const key = normalizeProjectRootKey(rootPath);
        if (type === "project" || projectKeys.has(key)) continue;
        if (!grouped.has(key)) grouped.set(key, { rootPath, folders: [], files: [] });
        const group = grouped.get(key);
        if (type === "folder") group.folders.push(path);
        else group.files.push(path);
      }

      let totalCount = projects.length;
      for (const group of grouped.values()) {
        group.folders.sort((a, b) => a.length - b.length);
        group.folders = group.folders.filter((folder, index, all) => (
          !all.slice(0, index).some(parent => folder.startsWith(parent + "/"))
        ));
        group.files = group.files.filter(file => !group.folders.some(folder => isPathInsideFolder(file, folder)));
        totalCount += group.folders.length + group.files.length;
      }
      return { projects, grouped, totalCount };
    }

    function normalizeSelectedPath(type, path) {
      return type === "folder" ? normalizeProjectFolderPath(path) : normalizeProjectPath(path);
    }

    function deleteEntries(project, { files = [], folders = [] }) {
      const projectFiles = normalizeProjectFiles(project.files);
      const remainingFiles = projectFiles.filter(file => (
        !files.includes(normalizeProjectPath(file.path))
        && !folders.some(folder => isPathInsideFolder(file.path, folder))
      ));
      if (projectFiles.length && !remainingFiles.length) return { ok: false, reason: "last-file" };
      const projectFolders = Array.isArray(project.folderPaths) ? project.folderPaths : [];
      const remainingFolders = projectFolders.filter(folder => {
        const path = normalizeProjectFolderPath(folder);
        return !folders.some(parent => path === parent || path.startsWith(parent + "/"));
      });
      if (projectFiles.length === remainingFiles.length && projectFolders.length === remainingFolders.length) {
        return { ok: false, reason: "unchanged" };
      }

      const activeId = String(project.activeFileId || "");
      if (projectFiles.some(file => String(file.id || "") === activeId && !remainingFiles.includes(file))) {
        project.activeFileId = String(remainingFiles[0]?.id || "");
      }
      project.files = remainingFiles;
      project.folderPaths = remainingFolders;
      return { ok: true };
    }

    return Object.freeze({
      findFile, availableNewFilePath, copyDestination, copyFile, moveFile, renameFile, createFolder, renameFolder,
      localNodeKey, buildDeletePlan, deleteEntries
    });
  }

  registry.projectFiles = Object.freeze({ createProjectFiles });
})(typeof window !== "undefined" ? window : globalThis);
