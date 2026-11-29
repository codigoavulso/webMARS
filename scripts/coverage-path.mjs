import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_COVERAGE_SOURCE_PATH_CHARACTERS = 4096;
export const MAX_COVERAGE_SOURCE_PATH_COMPONENTS = 65;
const MAX_COVERAGE_INPUT_PATH_CHARACTERS = 32_768;

// Coverage JSON can be reused from a writable local directory. Accept only
// project-relative script names after resolving file URLs; never let a raw
// V8 URL become an arbitrary source path for the report generator to read.
export function normalizeCoveragePath(url, projectRoot) {
  let path = String(url || "");
  if (path.length > MAX_COVERAGE_INPUT_PATH_CHARACTERS) return "";
  try {
    if (path.startsWith("file://")) path = fileURLToPath(new URL(path));
  } catch {
    return "";
  }

  path = path.replace(/\\/g, "/");
  const root = resolve(projectRoot).replace(/\\/g, "/").replace(/\/+$/, "");
  const rootPrefix = `${root}/`;
  const pathPrefix = process.platform === "win32" ? path.toLowerCase() : path;
  const normalizedRootPrefix = process.platform === "win32" ? rootPrefix.toLowerCase() : rootPrefix;
  if (pathPrefix.startsWith(normalizedRootPrefix)) path = path.slice(rootPrefix.length);
  else if (path.startsWith("/") || /^[a-z]:\//i.test(path)) return "";

  if (!path || path.length > MAX_COVERAGE_SOURCE_PATH_CHARACTERS) return "";
  const segments = path.split("/");
  if (segments.length > MAX_COVERAGE_SOURCE_PATH_COMPONENTS
      || segments.some(segment => !segment || segment === "." || segment === "..")) return "";
  return path;
}
