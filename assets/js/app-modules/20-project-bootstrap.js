// Pure startup policy shared by the runtime and recovery regression tests.
(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  function sessionProjectFiles(files) {
    return (Array.isArray(files) ? files : [])
      .filter(file => file && typeof file === "object" && file.projectOwned !== false)
      .map(file => ({ id: String(file.id || ""), path: String(file.sourceProjectPath || file.name || ""),
        source: String(file.source ?? ""), savedSource: typeof file.savedSource === "string" ? file.savedSource : String(file.source ?? "") }))
      .filter(file => file.path.trim().length);
  }
  function resolve({ library, project, session, createDefault, normalizeLibrary, rootKey }) {
    // The explicit reset tombstone is authoritative over both recovery stores
    // and any pre-reset editor drafts still available through a reload.
    if (library?.resetToDefault === true && Array.isArray(library.projects) && library.projects.length === 0) {
      library = project = session = null;
    }
    // A valid catalogue, even an empty one, supersedes older active/session
    // snapshots. Otherwise reloading after deletion resurrects removed work.
    if (library && Array.isArray(library.projects)) {
      const projects = library.projects;
      const active = projects.find(entry => rootKey(entry.rootPath) === rootKey(library.activeRootPath)) || projects[0];
      if (active) return { library, project: active, session };
      const placeholder = { ...createDefault({ files: [] }), isOpen: false, files: [], folderPaths: [], activeFileId: "" };
      const recoverable = (session?.files || []).filter(file => file.projectOwned === false
        || typeof session?.projectId === "string" && file.draft === true);
      return { library, project: placeholder, session: session ? { ...session, files: recoverable,
        activeFileId: recoverable.some(file => file.id === session.activeFileId) ? session.activeFileId : recoverable[0]?.id || "" } : null };
    }
    // First run and migration of pre-catalogue sessions retain the old path.
    const fallback = project || createDefault({ files: sessionProjectFiles(session?.files), activeFileId: session?.activeFileId || "" });
    return { library: normalizeLibrary({ version: 1, activeRootPath: fallback.rootPath, projects: [fallback] }), project: fallback, session };
  }
  function selectBuildUpdateProject(library, session, rootKey) {
    if (!library?.projects?.length || !session) return library;
    const key = rootKey(session.projectRootPath || library.activeRootPath);
    const active = library.projects.find(project => rootKey(project.rootPath) === key);
    if (!active) return library;
    return {
      ...library,
      activeRootPath: active.rootPath,
      projects: library.projects.map(project => project === active
        ? { ...project, isOpen: Boolean(session.projectRootPath) }
        : project)
    };
  }

  registry.projectBootstrap = Object.freeze({ resolve, selectBuildUpdateProject });
})();
