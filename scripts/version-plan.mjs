import { lstat } from "node:fs/promises";
import { isReleaseVersion } from "./release-version.mjs";

export async function assertSafeVersionTarget(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) {
    throw new Error(`Version target must be a regular, unlinked, non-symlink file: ${path}`);
  }
  return info;
}

export function parseVersionArguments(argv) {
  const [version, ...flags] = argv;
  if (!isReleaseVersion(version)) {
    throw new TypeError("A semantic version is required.");
  }
  if (flags.length > 1 || flags.some((flag) => flag !== "--check")) {
    throw new TypeError("Only one optional --check flag is accepted.");
  }
  return { version, checkOnly: flags.includes("--check") };
}

export function planVersionUpdates(version, sources, declarations) {
  const planned = new Map(sources);
  const changedFiles = new Set();
  const problems = [];
  let changed = 0;
  let alreadyCorrect = 0;

  for (const declaration of declarations) {
    const source = planned.get(declaration.file);
    if (typeof source !== "string") {
      problems.push(`${declaration.file}: source was not loaded`);
      continue;
    }
    const pattern = new RegExp(declaration.pattern.source, declaration.pattern.flags);
    const matches = source.match(pattern);
    const found = matches ? (pattern.global ? matches.length : 1) : 0;
    if (found === 0) {
      problems.push(`${declaration.file}: no version declaration matched`);
      continue;
    }
    if (declaration.expect && found !== declaration.expect) {
      problems.push(`${declaration.file}: expected ${declaration.expect} declarations, found ${found}`);
      continue;
    }

    const next = source.replace(pattern, declaration.replace);
    if (next === source) {
      alreadyCorrect += 1;
      continue;
    }
    planned.set(declaration.file, next);
    changed += 1;
    changedFiles.add(declaration.file);
  }

  return {
    changed,
    alreadyCorrect,
    changedFiles: [...changedFiles],
    problems,
    updates: problems.length ? null : planned
  };
}
