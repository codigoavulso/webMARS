import { lstat } from "node:fs/promises";
import { resolve } from "node:path";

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

export async function assertScaffoldDirectories(root) {
  const absoluteRoot = resolve(root);
  await assertRealDirectory(absoluteRoot, "workspace root");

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
