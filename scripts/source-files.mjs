import { lstat, opendir } from "node:fs/promises";
import { join, parse, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ignored = new Set([".git", "dist", "node_modules", "test-results"]);
const localOutputs = new Set([".openclaw", "coverage", "output", "tmp", "vendor"]);
const MAX_SOURCE_ENTRY_COUNT = 32_768;
const MAX_SOURCE_DEPTH = 64;

async function assertRealDirectoryChain(path) {
  const absolute = resolve(path);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  let info = await lstat(current);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`Source scan root is not a regular directory: ${absolute}`);
  }
  for (const part of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`Source scan root is not a regular directory: ${absolute}`);
    }
  }
  return absolute;
}

export async function listSourceFiles(directory = projectRoot) {
  const scanRoot = await assertRealDirectoryChain(directory);
  const files = [];
  const isWorkspaceRoot = scanRoot === projectRoot;
  const pending = [{ path: scanRoot, depth: 0 }];
  let entryCount = 0;
  while (pending.length) {
    const { path: currentPath, depth } = pending.pop();
    const currentInfo = await lstat(currentPath);
    if (!currentInfo.isDirectory() || currentInfo.isSymbolicLink()) {
      throw new Error(`Source scan directory is not a regular directory: ${currentPath}`);
    }
    const entries = await opendir(currentPath);
    for await (const entry of entries) {
      entryCount += 1;
      if (entryCount > MAX_SOURCE_ENTRY_COUNT) {
        throw new Error(`Source scan exceeds the ${MAX_SOURCE_ENTRY_COUNT}-entry limit: ${scanRoot}`);
      }
      if (ignored.has(entry.name) || (isWorkspaceRoot && currentPath === scanRoot && localOutputs.has(entry.name))) continue;
      const path = join(currentPath, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in source scans: ${path}`);
      if (entry.isDirectory()) {
        if (depth >= MAX_SOURCE_DEPTH) {
          throw new Error(`Source scan exceeds the ${MAX_SOURCE_DEPTH}-level depth limit: ${path}`);
        }
        pending.push({ path, depth: depth + 1 });
      } else if (entry.isFile()) files.push(path);
      else throw new Error(`Unsupported filesystem entry in source scans: ${path}`);
    }
  }
  return files;
}
