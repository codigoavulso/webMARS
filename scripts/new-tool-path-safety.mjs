import { lstat } from "node:fs/promises";
import { parse, resolve, sep } from "node:path";

const scaffoldDirectories = [
  "tools",
  "tests",
  "assets",
  "assets/js",
  "assets/js/app-modules"
];

async function assertRealDirectory(path, label) {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`Refusing to scaffold through a missing directory: ${label}`);
    }
    throw error;
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`Refusing to scaffold through a linked or non-directory path: ${label}`);
  }
}

async function assertRealDirectoryChain(path, label) {
  const absolute = resolve(path);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  await assertRealDirectory(current, label);
  for (const part of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    await assertRealDirectory(current, label);
  }
}

export async function assertScaffoldDirectories(root) {
  const absoluteRoot = resolve(root);
  await assertRealDirectoryChain(absoluteRoot, "workspace root");

  const checked = new Set();
  for (const directory of scaffoldDirectories) {
    let parent = absoluteRoot;
    for (const part of directory.split(/[\\/]/)) {
      parent = resolve(parent, part);
      const relativePath = parent.slice(absoluteRoot.length).replace(/^[\\/]+/, "");
      if (checked.has(relativePath)) continue;
      checked.add(relativePath);
      await assertRealDirectory(parent, relativePath);
    }
  }
}
