import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, opendir, rename, rm, writeFile } from "node:fs/promises";
import { parse, resolve, sep } from "node:path";

const MAX_LOCALE_INPUT_BYTES = 16 * 1024 * 1024;
const MAX_LOCALE_PATH_DEPTH = 64;
const MAX_LOCALE_ENTRY_COUNT = 32 * 1024;
const MAX_LOCALE_FILE_COUNT = 16 * 1024;
const MAX_LOCALE_TOTAL_BYTES = 256 * 1024 * 1024;

function checkedSegments(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return null;
  const segments = normalized.split("/");
  if (/[?#:\u0000-\u001f\u007f]/.test(normalized)
      || segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  return segments;
}

export function normalizeExampleRelativePath(value) {
  if (typeof value !== "string") return "";
  const normalized = value.trim().replace(/\\/g, "/");
  if (!normalized) return "";
  const relative = normalized.replace(/^(?:\.\/|\/)?examples\/|^\.\//, "");
  const segments = checkedSegments(relative);
  if (!segments || /%/.test(relative)) return "";
  return segments.join("/");
}

export function collectSharedExamplePaths(manifest) {
  if (!manifest || !Array.isArray(manifest.examples)) {
    throw new Error("Invalid examples manifest: examples must be an array.");
  }
  const paths = new Set();
  for (const example of manifest.examples) {
    if (!example || typeof example !== "object") continue;
    for (const file of Array.isArray(example.files) ? example.files : []) {
      if (!file || typeof file !== "object" || file.shared !== true) continue;
      const path = normalizeExampleRelativePath(file.path);
      if (!path) throw new Error("Unsafe shared example path in examples manifest.");
      if (/\.(?:asm|s|c|c0|h)$/i.test(path)) paths.add(path);
    }
  }
  return [...paths];
}

async function inspectRoot(root) {
  const absolute = resolve(root);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  let info = await lstat(current);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`Locale input root must be a real directory: ${root}`);
  }
  for (const part of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, part);
    info = await lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error(`Locale input root must be a real directory: ${root}`);
    }
  }
  return info;
}

async function inspectOutputTarget(path, relativePath) {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  if (info.isSymbolicLink()) throw new Error(`Locale output cannot be a symbolic link: ${relativePath}`);
  if (!info.isFile() || info.nlink !== 1) {
    throw new Error(`Locale output must be a regular, unlinked file: ${relativePath}`);
  }
  return info;
}

function sameIdentity(left, right) {
  return left === null ? right === null : Boolean(right && left.dev === right.dev && left.ino === right.ino);
}

async function inspectDirectoryChain(root, segments, create) {
  const chain = [await inspectRoot(root)];
  let directory = root;
  for (const segment of segments) {
    directory = resolve(directory, segment);
    let info;
    try {
      info = await lstat(directory);
    } catch (error) {
      if (error?.code !== "ENOENT" || !create) throw error;
      try {
        await mkdir(directory);
      } catch (mkdirError) {
        if (mkdirError?.code !== "EEXIST") throw mkdirError;
      }
      info = await lstat(directory);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error(`Locale output parent must be a real directory: ${directory}`);
    }
    chain.push(info);
  }
  return { directory, chain };
}

async function assertSameDirectoryChain(root, segments, expectedChain) {
  const { chain } = await inspectDirectoryChain(root, segments, false);
  if (chain.length !== expectedChain.length
      || chain.some((info, index) => info.dev !== expectedChain[index].dev || info.ino !== expectedChain[index].ino)) {
    throw new Error("Locale output directory changed while writing.");
  }
}

function assertRegularFile(info, path) {
  if (info.isSymbolicLink()) {
    throw new Error(`Locale input cannot be a symbolic link: ${path}`);
  }
  if (!info.isFile() || info.nlink !== 1) {
    throw new Error(`Locale input must be a regular, unlinked file: ${path}`);
  }
  if (info.size > MAX_LOCALE_INPUT_BYTES) {
    throw new Error(`Locale input exceeds ${MAX_LOCALE_INPUT_BYTES} bytes: ${path}`);
  }
}

export async function listRegularLocaleFiles(root) {
  await inspectRoot(root);
  const files = [];
  const directories = [{ path: root, prefix: "" }];
  let entryCount = 0;
  let totalBytes = 0;
  while (directories.length) {
    const current = directories.pop();
    const stream = await opendir(current.path);
    for await (const entry of stream) {
      entryCount += 1;
      if (entryCount > MAX_LOCALE_ENTRY_COUNT) {
        throw new Error(`Locale input contains more than ${MAX_LOCALE_ENTRY_COUNT} entries.`);
      }
      const relativePath = current.prefix ? `${current.prefix}/${entry.name}` : entry.name;
      const segments = checkedSegments(relativePath);
      if (!segments) throw new Error(`Unsafe locale input path: ${relativePath}`);
      if (segments.length > MAX_LOCALE_PATH_DEPTH) {
        throw new Error(`Locale input path exceeds the ${MAX_LOCALE_PATH_DEPTH}-segment depth limit: ${relativePath}`);
      }
      const path = resolve(current.path, entry.name);
      const info = await lstat(path);
      if (info.isSymbolicLink()) throw new Error(`Locale input cannot be a symbolic link: ${relativePath}`);
      if (info.isDirectory()) {
        directories.push({ path, prefix: relativePath });
      } else {
        assertRegularFile(info, relativePath);
        if (files.length >= MAX_LOCALE_FILE_COUNT || totalBytes + info.size > MAX_LOCALE_TOTAL_BYTES) {
          throw new Error(`Locale input exceeds the ${MAX_LOCALE_FILE_COUNT}-file or ${MAX_LOCALE_TOTAL_BYTES}-byte aggregate limit.`);
        }
        totalBytes += info.size;
        files.push(segments.join("/"));
      }
    }
  }
  return files;
}

export async function readRegularLocaleFile(root, relativePath) {
  const segments = checkedSegments(relativePath);
  if (!segments) throw new Error(`Unsafe locale input path: ${String(relativePath)}`);
  if (segments.length > MAX_LOCALE_PATH_DEPTH) {
    throw new Error(`Locale input path exceeds the ${MAX_LOCALE_PATH_DEPTH}-segment depth limit: ${relativePath}`);
  }
  const { directory: parent, chain } = await inspectDirectoryChain(root, segments.slice(0, -1), false);
  const path = resolve(parent, segments.at(-1));
  const before = await lstat(path);
  assertRegularFile(before, relativePath);

  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
  const handle = await open(path, flags);
  let content;
  try {
    const opened = await handle.stat();
    assertRegularFile(opened, relativePath);
    if (opened.dev !== before.dev || opened.ino !== before.ino) {
      throw new Error(`Locale input changed while opening: ${relativePath}`);
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const chunk = Buffer.alloc(Math.min(64 * 1024, MAX_LOCALE_INPUT_BYTES - total + 1));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      total += bytesRead;
      if (total > MAX_LOCALE_INPUT_BYTES) {
        throw new Error(`Locale input exceeds ${MAX_LOCALE_INPUT_BYTES} bytes: ${relativePath}`);
      }
      chunks.push(chunk.subarray(0, bytesRead));
    }
    content = Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }

  await assertSameDirectoryChain(root, segments.slice(0, -1), chain);
  const current = await lstat(path);
  assertRegularFile(current, relativePath);
  if (!sameIdentity(before, current)) {
    throw new Error(`Locale input changed during read: ${relativePath}`);
  }
  return content;
}

export async function writeRegularLocaleFile(root, relativePath, data, encoding = "utf8") {
  const segments = checkedSegments(relativePath);
  if (!segments) throw new Error(`Unsafe locale output path: ${String(relativePath)}`);
  const { directory, chain } = await inspectDirectoryChain(root, segments.slice(0, -1), true);
  const path = resolve(directory, segments.at(-1));
  const original = await inspectOutputTarget(path, relativePath);
  const temporary = resolve(directory, `.webmars-locale-${randomUUID()}.tmp`);
  try {
    const mode = original ? original.mode & 0o777 : 0o666;
    await writeFile(temporary, data, { encoding, flag: "wx", mode });
    await assertSameDirectoryChain(root, segments.slice(0, -1), chain);
    const current = await inspectOutputTarget(path, relativePath);
    if (!sameIdentity(original, current)) {
      throw new Error(`Locale output changed while writing: ${relativePath}`);
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
