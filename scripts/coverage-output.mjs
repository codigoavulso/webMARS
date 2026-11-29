import { randomUUID } from "node:crypto";
import { lstat, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { parse, resolve, sep } from "node:path";

async function existingPathInfo(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function assertRealDirectoryChain(path, message) {
  const absolute = resolve(path);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  let info = await lstat(current);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`${message}: ${absolute}`);
  }
  for (const part of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`${message}: ${absolute}`);
    }
  }
  return info;
}

// Coverage collection replaces its raw V8 output on each run. Refuse links
// and unexpected file types before the recursive removal so an intermediate
// junction cannot redirect cleanup outside the project.
export async function resetCoverageOutput(projectRoot) {
  const root = resolve(projectRoot);
  const coverageDirectory = resolve(root, "coverage");
  const rawDirectory = resolve(coverageDirectory, "raw");

  await assertRealDirectoryChain(root, "Refusing to reset coverage through an unsafe workspace root");

  const coverageInfo = await existingPathInfo(coverageDirectory);
  if (coverageInfo?.isSymbolicLink() || (coverageInfo && !coverageInfo.isDirectory())) {
    throw new Error(`Refusing to reset coverage through an unsafe path: ${coverageDirectory}`);
  }
  if (!coverageInfo) await mkdir(coverageDirectory);

  const rawInfo = await existingPathInfo(rawDirectory);
  if (rawInfo?.isSymbolicLink() || (rawInfo && !rawInfo.isDirectory())) {
    throw new Error(`Refusing to reset coverage through an unsafe path: ${rawDirectory}`);
  }
  if (rawInfo) await rm(rawDirectory, { recursive: true, force: true });
  await mkdir(rawDirectory);
  return rawDirectory;
}

function assertCoverageReportTarget(info, path) {
  if (info && (info.isSymbolicLink() || !info.isFile() || info.nlink !== 1)) {
    throw new Error(`Refusing unsafe coverage report target: ${path}`);
  }
}

function samePathIdentity(left, right) {
  return left === null ? right === null : Boolean(right && left.dev === right.dev && left.ino === right.ino);
}

export async function writeCoverageReport(projectRoot, source) {
  const root = resolve(projectRoot);
  const rootInfo = await assertRealDirectoryChain(root, "Refusing coverage report through an unsafe workspace root");
  const docsDirectory = resolve(root, "docs");
  const docsInfo = await lstat(docsDirectory);
  if (!docsInfo.isDirectory() || docsInfo.isSymbolicLink()) {
    throw new Error(`Refusing coverage report through an unsafe docs directory: ${docsDirectory}`);
  }

  const destination = resolve(docsDirectory, "coverage-report.md");
  const original = await existingPathInfo(destination);
  assertCoverageReportTarget(original, destination);
  const temporary = resolve(docsDirectory, `.coverage-report-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, source, {
      encoding: "utf8", flag: "wx", mode: original ? original.mode & 0o777 : 0o666
    });
    const currentRoot = await lstat(root);
    const currentDocs = await lstat(docsDirectory);
    if (currentRoot.isSymbolicLink() || currentRoot.dev !== rootInfo.dev || currentRoot.ino !== rootInfo.ino
        || currentDocs.isSymbolicLink() || !currentDocs.isDirectory()
        || currentDocs.dev !== docsInfo.dev || currentDocs.ino !== docsInfo.ino) {
      throw new Error("Coverage report directory changed while writing.");
    }
    const current = await existingPathInfo(destination);
    assertCoverageReportTarget(current, destination);
    if (!samePathIdentity(original, current)) throw new Error("Coverage report target changed while writing.");
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
