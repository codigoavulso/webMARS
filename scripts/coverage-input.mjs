import { constants } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import { parse, resolve, sep } from "node:path";
import { MAX_COVERAGE_SOURCE_PATH_CHARACTERS, MAX_COVERAGE_SOURCE_PATH_COMPONENTS } from "./coverage-path.mjs";

const MAX_RAW_FILE_BYTES = 16 * 1024 * 1024;
const MAX_RAW_TOTAL_BYTES = 256 * 1024 * 1024;
const MAX_RAW_FILE_COUNT = 8192;
const MAX_RAW_DIRECTORY_ENTRY_COUNT = 16_384;
const READ_CHUNK_BYTES = 1024 * 1024;
const OPEN_FLAGS = constants.O_RDONLY
  | (constants.O_NOFOLLOW || 0)
  | (constants.O_NONBLOCK || 0);

function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino !== 0 && left.ino === right.ino;
}

function isRegularUnlinkedFile(info) {
  return info.isFile() && !info.isSymbolicLink() && info.nlink === 1;
}

async function assertDirectory(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`Refusing coverage input through an unsafe directory: ${path}`);
  }
  return info;
}

async function assertRealDirectoryChain(path) {
  const absolute = resolve(path);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  let info = await assertDirectory(current);
  for (const part of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    info = await assertDirectory(current);
  }
  return info;
}

async function assertDirectoriesUnchanged(directories, expectedInfo, message) {
  const currentInfo = [await assertRealDirectoryChain(directories[0])];
  for (const directory of directories.slice(1)) currentInfo.push(await assertDirectory(directory));
  if (expectedInfo.some((before, index) => !sameIdentity(before, currentInfo[index]))) {
    throw new Error(`${message}: ${directories.at(-1)}`);
  }
}

async function readBoundedFile(path, expectedInfo, maximumBytes, verifyDirectories) {
  const handle = await open(path, OPEN_FLAGS);
  try {
    const openedInfo = await handle.stat();
    if (!isRegularUnlinkedFile(openedInfo) || !sameIdentity(expectedInfo, openedInfo)) {
      throw new Error(`Refusing an unstable or linked coverage input: ${path}`);
    }
    if (openedInfo.size > maximumBytes) {
      throw new Error(`Coverage input exceeds the ${maximumBytes}-byte limit: ${path}`);
    }
    if (typeof verifyDirectories !== "function") {
      throw new TypeError("Coverage input requires a directory identity guard.");
    }
    // The opened descriptor is pinned; verify its parent path before reading
    // so a swapped symlink/junction cannot be used to disclose outside data.
    await verifyDirectories();

    const chunks = [];
    let size = 0;
    let position = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(READ_CHUNK_BYTES, maximumBytes - size + 1));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > maximumBytes) {
        throw new Error(`Coverage input exceeds the ${maximumBytes}-byte limit: ${path}`);
      }
      chunks.push(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return Buffer.concat(chunks, size).toString("utf8");
  } finally {
    await handle.close();
  }
}

export async function collectRawCoverageNames(entries) {
  const names = [];
  let entryCount = 0;
  for await (const entry of entries) {
    entryCount += 1;
    if (entryCount > MAX_RAW_DIRECTORY_ENTRY_COUNT) {
      throw new Error(`Coverage input directory contains more than ${MAX_RAW_DIRECTORY_ENTRY_COUNT} entries.`);
    }
    if (!entry.name.endsWith(".json")) continue;
    names.push(entry.name);
    if (names.length > MAX_RAW_FILE_COUNT) {
      throw new Error(`Coverage input contains more than ${MAX_RAW_FILE_COUNT} JSON files.`);
    }
  }
  return names.sort();
}

export async function readRawCoverageFiles(projectRoot) {
  const root = resolve(projectRoot);
  const coverageDirectory = resolve(root, "coverage");
  const rawDirectory = resolve(coverageDirectory, "raw");
  const directories = [root, coverageDirectory, rawDirectory];
  const directoryInfo = [await assertRealDirectoryChain(root)];
  for (const directory of directories.slice(1)) directoryInfo.push(await assertDirectory(directory));

  const names = await collectRawCoverageNames(await opendir(rawDirectory));

  let totalBytes = 0;
  const files = [];
  for (const name of names) {
    const path = resolve(rawDirectory, name);
    const info = await lstat(path);
    if (!isRegularUnlinkedFile(info)) {
      throw new Error(`Refusing a non-regular or linked coverage input: ${path}`);
    }
    if (info.size > MAX_RAW_FILE_BYTES || totalBytes + info.size > MAX_RAW_TOTAL_BYTES) {
      throw new Error(`Coverage inputs exceed the allowed size: ${path}`);
    }

    const verifyDirectories = () => assertDirectoriesUnchanged(
      directories, directoryInfo, "Coverage input directory changed during reuse"
    );
    const content = await readBoundedFile(path, info, MAX_RAW_FILE_BYTES, verifyDirectories);
    await verifyDirectories();
    const currentFileInfo = await lstat(path);
    if (!isRegularUnlinkedFile(currentFileInfo) || !sameIdentity(info, currentFileInfo)) {
      throw new Error(`Coverage input changed during reuse: ${path}`);
    }

    totalBytes += Buffer.byteLength(content, "utf8");
    if (totalBytes > MAX_RAW_TOTAL_BYTES) {
      throw new Error(`Coverage inputs exceed the ${MAX_RAW_TOTAL_BYTES}-byte limit.`);
    }
    files.push({ name, content });
  }
  return files;
}

export async function readCoverageSource(projectRoot, relativePath) {
  if (typeof relativePath !== "string") throw new TypeError("Coverage source path must be a string.");
  if (relativePath.length > MAX_COVERAGE_SOURCE_PATH_CHARACTERS) {
    throw new Error(`Refusing an unsafe coverage source path: exceeds ${MAX_COVERAGE_SOURCE_PATH_CHARACTERS} characters.`);
  }
  const normalized = relativePath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (!normalized || normalized.startsWith("/") || /[?#:\u0000-\u001f\u007f]/.test(normalized)
      || segments.length > MAX_COVERAGE_SOURCE_PATH_COMPONENTS
      || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error(`Refusing an unsafe coverage source path: ${relativePath}`);
  }

  const root = resolve(projectRoot);
  const directories = [root];
  const directoryInfo = [await assertRealDirectoryChain(root)];
  let directory = root;
  for (const segment of segments.slice(0, -1)) {
    directory = resolve(directory, segment);
    directories.push(directory);
    directoryInfo.push(await assertDirectory(directory));
  }

  const path = resolve(directory, segments.at(-1));
  const info = await lstat(path);
  if (!isRegularUnlinkedFile(info)) {
    throw new Error(`Refusing a non-regular or linked coverage source: ${path}`);
  }
  if (info.size > MAX_RAW_FILE_BYTES) {
    throw new Error(`Coverage source exceeds the ${MAX_RAW_FILE_BYTES}-byte limit: ${path}`);
  }

  const verifyDirectories = () => assertDirectoriesUnchanged(
    directories, directoryInfo, "Coverage source directory changed during read"
  );
  const content = await readBoundedFile(path, info, MAX_RAW_FILE_BYTES, verifyDirectories);
  await verifyDirectories();
  const currentInfo = await lstat(path);
  if (!isRegularUnlinkedFile(currentInfo) || !sameIdentity(info, currentInfo)) {
    throw new Error(`Coverage source changed during read: ${path}`);
  }
  return content;
}
