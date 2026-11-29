import { loadScripts } from "./engines.mjs";

const { WebMarsModules, WebMarsProjectManager } = await loadScripts([
  "assets/js/app-modules/19-project-workspace.js",
  "assets/js/app-modules/19-project-storage.js",
  "assets/js/app-modules/19-cloud-projects.js",
  "assets/js/app-modules/19-cloud-project-sync.js",
  "assets/js/app-modules/21-project-manager.js"
], { TextEncoder });

export const { validateImportedProject } = WebMarsProjectManager;
export const { createCloudProjects } = WebMarsModules.cloudProjects;
export const { createProjectStorage, PROJECT_STORAGE_KEY, PROJECT_LIBRARY_STORAGE_KEY } = WebMarsModules.projectStorage;

export function createWorkspace(options = {}) {
  return WebMarsModules.projectWorkspace.createProjectWorkspace({
    normalizeFilename: value => value, initialSource: "nop", getCrypto: () => ({ randomUUID: () => "fixture-project" }), ...options
  });
}

export function createProjectSync(dependencies) {
  const workspace = createWorkspace();
  const documents = createCloudProjects(workspace);
  const sync = WebMarsModules.cloudProjectSync.createCloudProjectSync({
    workspace, documents,
    isAuthenticated: () => true, getUser: () => null,
    refreshTree() {}, postMarsMessage() {}, translateText: value => value,
    describeCloudError: error => error.message,
    ...dependencies
  });
  return { sync, documents };
}
