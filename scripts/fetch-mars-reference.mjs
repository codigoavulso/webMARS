// Fetches the reference MARS 4.5 release used by the differential suite.
//
// The differential comparison in scripts/differential-mars.mjs is only
// meaningful if everybody runs it against the same MARS build, so this script
// pins the exact artefact by SHA-256 and refuses anything else. The download
// lands in `vendor/`, which is git-ignored: MARS is MIT licensed and could be
// redistributed, but a 4 MB third-party archive does not belong in this
// repository's history or in its release package.
//
// MARS 4.5 (August 2014) by Pete Sanderson and Kenneth Vollmar. The jar bundles
// its own Java sources, which is what makes it usable as a specification and
// not only as an executable.
//
// Usage:
//   node scripts/fetch-mars-reference.mjs             download, verify, extract
//   node scripts/fetch-mars-reference.mjs --verify    check what is already there
//   node scripts/fetch-mars-reference.mjs --status    print machine-readable status

import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, lstat, mkdir, mkdtemp, open, opendir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fetchWithTimeout } from "./translation-http.mjs";

const run = promisify(execFile);
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendorRoot = resolve(projectRoot, "vendor/mars");
const jarPath = resolve(vendorRoot, "Mars4_5.jar");
const extractedRoot = resolve(vendorRoot, "extracted");
const sourceManifestName = ".webmars-reference.json";
export const MAX_REFERENCE_SOURCE_ENTRIES = 32_768;
export const MAX_REFERENCE_SOURCE_FILES = 16_384;
export const MAX_REFERENCE_SOURCE_DEPTH = 64;
export const MAX_REFERENCE_RESPONSE_CHUNKS = 65_536;
export const MAX_REFERENCE_SOURCE_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_REFERENCE_SOURCE_TOTAL_BYTES = 256 * 1024 * 1024;

export const MARS_REFERENCE = Object.freeze({
  name: "MARS",
  version: "4.5",
  released: "2014-08",
  authors: "Pete Sanderson and Kenneth Vollmar",
  licence: "MIT",
  url: "https://dpetersanderson.github.io/Mars4_5.jar",
  homepage: "https://dpetersanderson.github.io/MARS/",
  sha256: "ac340b676ba2b62246b9df77e62f81ad4447bcfd329ab539716bcd09950b7096",
  bytes: 4169142
});

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function pathInfo(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function assertPhysicalDirectory(info, path) {
  if (!info || info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`Reference path must be a real directory: ${path}`);
  }
}

async function assertPhysicalDirectoryChain(path) {
  const absolute = resolve(path);
  const volumeRoot = parse(absolute).root;
  let current = volumeRoot;
  let info = await pathInfo(current);
  assertPhysicalDirectory(info, current);
  for (const segment of absolute.slice(volumeRoot.length).split(sep).filter(Boolean)) {
    current = resolve(current, segment);
    info = await pathInfo(current);
    assertPhysicalDirectory(info, current);
  }
  return info;
}

function assertRegularFile(info, path) {
  if (!info || info.isSymbolicLink() || !info.isFile() || info.nlink !== 1) {
    throw new Error(`Reference path must be a regular, unlinked file: ${path}`);
  }
}

async function ensureVendorRoot(create = false) {
  await assertPhysicalDirectoryChain(projectRoot);
  let directory = projectRoot;
  for (const segment of ["vendor", "mars"]) {
    directory = resolve(directory, segment);
    let info = await pathInfo(directory);
    if (!info && create) {
      try {
        await mkdir(directory);
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
      }
      info = await pathInfo(directory);
    }
    if (!info) return false;
    assertPhysicalDirectory(info, directory);
  }
  return true;
}

async function openRegularFile(path) {
  const before = await lstat(path);
  assertRegularFile(before, path);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
  const handle = await open(path, flags);
  try {
    const opened = await handle.stat();
    assertRegularFile(opened, path);
    if (opened.dev !== before.dev || opened.ino !== before.ino) {
      throw new Error(`Reference file changed while opening: ${path}`);
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function readRegularFile(path, maximumBytes = 16 * 1024 * 1024) {
  const handle = await openRegularFile(path);
  try {
    const chunks = [];
    let size = 0;
    while (true) {
      const chunk = Buffer.alloc(Math.min(64 * 1024, maximumBytes - size + 1));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > maximumBytes) throw new Error(`Reference file exceeds ${maximumBytes} bytes: ${path}`);
      chunks.push(chunk.subarray(0, bytesRead));
    }
    return Buffer.concat(chunks, size);
  } finally {
    await handle.close();
  }
}

export async function hashFile(path, maximumBytes = MAX_REFERENCE_SOURCE_FILE_BYTES) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
    throw new TypeError("Reference file byte limit must be a non-negative safe integer.");
  }
  const before = await lstat(path);
  assertRegularFile(before, path);
  if (before.size < 0 || before.size > maximumBytes) {
    throw new Error(`Reference file exceeds ${maximumBytes} bytes: ${path}`);
  }
  const handle = await openRegularFile(path);
  try {
    const opened = await handle.stat();
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) {
      throw new Error(`Reference file changed while opening: ${path}`);
    }
    const digest = createHash("sha256");
    let size = 0;
    while (true) {
      const chunk = Buffer.alloc(1024 * 1024);
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > maximumBytes) throw new Error(`Reference file exceeds ${maximumBytes} bytes: ${path}`);
      digest.update(chunk.subarray(0, bytesRead));
    }
    const after = await handle.stat();
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
      throw new Error(`Reference file changed while reading: ${path}`);
    }
    return digest.digest("hex");
  } finally {
    await handle.close();
  }
}

export async function atomicReplaceFile(path, bytes, root = projectRoot) {
  path = resolve(path);
  root = resolve(root);
  const relativeTarget = relative(root, path);
  if (!relativeTarget || relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`) || isAbsolute(relativeTarget)) {
    throw new Error(`Reference replacement target must be inside its trusted root: ${path}`);
  }

  // Check every directory component from the trusted root to the target's
  // parent. lstat(parent) alone follows a linked ancestor (for example,
  // vendor -> another directory, with a real mars/ below that link).
  await assertPhysicalDirectoryChain(root);
  let currentDirectory = root;
  const parentSegments = relative(root, dirname(path)).split(sep).filter(Boolean);
  for (const segment of parentSegments) {
    currentDirectory = resolve(currentDirectory, segment);
    assertPhysicalDirectory(await pathInfo(currentDirectory), currentDirectory);
  }
  const target = await pathInfo(path);
  if (target && (target.isSymbolicLink() || !target.isFile() || target.nlink !== 1)) {
    throw new Error(`Refusing to replace an unsafe reference target: ${path}`);
  }
  // Stage beside the target so a single rename publishes the complete file.
  const directory = await mkdtemp(`${path}.tmp-`);
  try {
    const staged = resolve(directory, "download");
    await writeFile(staged, bytes);
    await rename(staged, path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function buildSourceManifest(root, { allowReservedManifest = false } = {}) {
  root = resolve(root);
  await assertPhysicalDirectoryChain(root);
  const files = [];
  const inventory = { entries: 0, files: 0, bytes: 0 };
  async function visit(directory, depth) {
    const entries = [];
    const directoryStream = await opendir(directory);
    for await (const entry of directoryStream) {
      inventory.entries += 1;
      if (inventory.entries > MAX_REFERENCE_SOURCE_ENTRIES) {
        throw new Error(`Reference source tree exceeds ${MAX_REFERENCE_SOURCE_ENTRIES} entries.`);
      }
      entries.push(entry);
    }
    entries.sort((left, right) => left.name.localeCompare(right.name, "en"));
    for (const entry of entries) {
      const path = resolve(directory, entry.name);
      const name = relative(root, path).split(sep).join("/");
      if (entry.isSymbolicLink()) throw new Error(`Extracted reference contains a symbolic link: ${name}`);
      if (name === sourceManifestName) {
        if (!allowReservedManifest) throw new Error(`Extracted reference contains a reserved manifest path: ${name}`);
        assertRegularFile(await lstat(path), path);
        continue;
      }
      if (entry.isDirectory()) {
        if (depth >= MAX_REFERENCE_SOURCE_DEPTH) {
          throw new Error(`Reference source tree exceeds the ${MAX_REFERENCE_SOURCE_DEPTH}-level depth limit.`);
        }
        assertPhysicalDirectory(await lstat(path), path);
        await visit(path, depth + 1);
      } else if (entry.isFile()) {
        const info = await lstat(path);
        assertRegularFile(info, path);
        if (info.size < 0 || info.size > MAX_REFERENCE_SOURCE_FILE_BYTES) {
          throw new Error(`Reference source file exceeds ${MAX_REFERENCE_SOURCE_FILE_BYTES} bytes: ${name}`);
        }
        inventory.files += 1;
        inventory.bytes += info.size;
        if (inventory.files > MAX_REFERENCE_SOURCE_FILES) {
          throw new Error(`Reference source tree exceeds ${MAX_REFERENCE_SOURCE_FILES} files.`);
        }
        if (inventory.bytes > MAX_REFERENCE_SOURCE_TOTAL_BYTES) {
          throw new Error(`Reference source tree exceeds ${MAX_REFERENCE_SOURCE_TOTAL_BYTES} total bytes.`);
        }
        files.push({ path: name, sha256: await hashFile(path) });
      } else {
        throw new Error(`Extracted reference contains an unsupported entry: ${name}`);
      }
    }
  }
  await visit(root, 0);
  return files;
}

export function sourceManifestsMatch(expected, actual) {
  if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length !== actual.length) return false;
  return expected.every((entry, index) => (
    entry?.path === actual[index]?.path
    && /^[0-9a-f]{64}$/.test(String(entry?.sha256 || ""))
    && entry.sha256 === actual[index]?.sha256
  ));
}

async function verifyExtractedSources() {
  try {
    const rootInfo = await pathInfo(extractedRoot);
    assertPhysicalDirectory(rootInfo, extractedRoot);
    const manifest = JSON.parse((await readRegularFile(resolve(extractedRoot, sourceManifestName))).toString("utf8"));
    if (manifest.schema !== "webmars.reference-sources/1") {
      return { valid: false, problem: "source manifest schema is missing or unsupported" };
    }
    if (manifest.jarSha256 !== MARS_REFERENCE.sha256) {
      return { valid: false, problem: "source manifest belongs to a different reference jar" };
    }
    if (!(await pathInfo(resolve(extractedRoot, "mars/MarsLaunch.java")))) {
      return { valid: false, problem: "mars/MarsLaunch.java is absent" };
    }
    const actual = await buildSourceManifest(extractedRoot, { allowReservedManifest: true });
    if (!sourceManifestsMatch(manifest.files, actual)) {
      return { valid: false, problem: "extracted source list or checksum differs from its verified manifest" };
    }
    return { valid: true, problem: null, files: actual.length };
  } catch (error) {
    return { valid: false, problem: error?.message || String(error) };
  }
}

// Java is optional: the specification checks read the extracted sources, and
// only the behavioural comparison needs a JVM.
export async function findJava() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(resolve(process.env.JAVA_HOME, "bin/java"));
  candidates.push("java");
  for (const root of ["C:/Program Files/Eclipse Adoptium", "C:/Program Files/Java", "C:/Program Files/Microsoft"]) {
    try {
      for (const entry of await readdir(root)) {
        candidates.push(resolve(root, entry, "bin/java.exe"));
      }
    } catch {
      // The directory is absent on non-Windows hosts; that is not an error.
    }
  }
  for (const candidate of candidates) {
    try {
      const { stderr, stdout } = await run(candidate, ["-version"], { timeout: 30000 });
      const banner = String(stderr || stdout).split("\n")[0].trim();
      return { path: candidate, banner };
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

export async function referenceStatus() {
  const vendorExists = await ensureVendorRoot();
  const jarInfo = vendorExists ? await pathInfo(jarPath) : null;
  if (jarInfo) assertRegularFile(jarInfo, jarPath);
  const extractedInfo = vendorExists ? await pathInfo(extractedRoot) : null;
  if (extractedInfo) assertPhysicalDirectory(extractedInfo, extractedRoot);
  const sourceInfo = extractedInfo ? await pathInfo(resolve(extractedRoot, "mars/MarsLaunch.java")) : null;
  if (sourceInfo) assertRegularFile(sourceInfo, resolve(extractedRoot, "mars/MarsLaunch.java"));
  const jarPresent = Boolean(jarInfo);
  const sourcesPresent = Boolean(sourceInfo);
  const java = await findJava();
  const sha256 = jarPresent ? await hashFile(jarPath) : null;
  const hashMatches = sha256 === MARS_REFERENCE.sha256;
  const sourceVerification = hashMatches
    ? await verifyExtractedSources()
    : { valid: false, problem: jarPresent ? "reference jar checksum mismatch" : "reference jar is absent" };
  return {
    jarPath,
    extractedRoot,
    jarPresent,
    sourcesPresent,
    sourcesVerified: sourceVerification.valid,
    sourceProblem: sourceVerification.problem,
    sha256,
    hashMatches,
    java,
    ready: hashMatches && sourceVerification.valid,
    canRun: Boolean(java) && hashMatches
  };
}

export async function readExactResponseBody(response, expectedBytes) {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) {
    throw new TypeError("Expected download size must be a non-negative safe integer.");
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    throw new Error("Download response has no readable body.");
  }

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let chunkCount = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunkCount += 1;
      if (chunkCount > MAX_REFERENCE_RESPONSE_CHUNKS) {
        throw new Error(`Download exceeds the ${MAX_REFERENCE_RESPONSE_CHUNKS}-chunk limit.`);
      }
      if (size + value.byteLength > expectedBytes) {
        throw new Error(`Download exceeds expected size of ${expectedBytes} bytes.`);
      }
      chunks.push(Buffer.from(value));
      size += value.byteLength;
    }
  } catch (error) {
    try { await reader.cancel(error); } catch { /* preserve the original read/size error */ }
    throw error;
  } finally {
    reader.releaseLock();
  }

  if (size !== expectedBytes) {
    throw new Error(`Downloaded size mismatch: expected ${expectedBytes} bytes, received ${size}.`);
  }
  return Buffer.concat(chunks, size);
}

async function download() {
  await ensureVendorRoot();
  process.stdout.write(`Downloading ${MARS_REFERENCE.url} (${MARS_REFERENCE.bytes} bytes)...\n`);
  const response = await fetchWithTimeout(MARS_REFERENCE.url, {}, 120_000);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  const bytes = await readExactResponseBody(response, MARS_REFERENCE.bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== MARS_REFERENCE.sha256) {
    // Refusing beats warning: a differential run against an unknown build
    // produces differences nobody can interpret.
    throw new Error(
      `Checksum mismatch.\n  expected ${MARS_REFERENCE.sha256}\n  received ${sha256}\n` +
      "The upstream artefact changed. Verify the new build before updating MARS_REFERENCE."
    );
  }
  await ensureVendorRoot(true);
  await atomicReplaceFile(jarPath, bytes);
  process.stdout.write(`Verified SHA-256 ${sha256}\n`);
}

// A jar is a zip. Node has no unzip, so use whatever the host provides; both
// branches produce the same tree.
async function extract() {
  await ensureVendorRoot(true);
  const extractors = [
    ["unzip", (destination) => ["-q", "-o", jarPath, "-d", destination]],
    ["tar", (destination) => ["-xf", jarPath, "-C", destination]],
    ["powershell", (destination) => [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "& { param([string]$archive, [string]$destination) Expand-Archive -LiteralPath $archive -DestinationPath $destination -Force }",
      jarPath,
      destination
    ]]
  ];
  for (const [command, makeArgs] of extractors) {
    const temporaryRoot = await mkdtemp(resolve(vendorRoot, "extracting-"));
    try {
      await run(command, makeArgs(temporaryRoot), { timeout: 180000, maxBuffer: 32 * 1024 * 1024 });
      if (!(await exists(resolve(temporaryRoot, "mars/MarsLaunch.java")))) {
        throw new Error(`${command} did not produce mars/MarsLaunch.java`);
      }
      const files = await buildSourceManifest(temporaryRoot);
      await writeFile(resolve(temporaryRoot, sourceManifestName), `${JSON.stringify({
        schema: "webmars.reference-sources/1",
        jarSha256: MARS_REFERENCE.sha256,
        files
      }, null, 2)}\n`, { encoding: "utf8", flag: "wx" });

      const backupRoot = resolve(vendorRoot, `.extracted-backup-${process.pid}-${Date.now()}`);
      const previousRoot = await pathInfo(extractedRoot);
      if (previousRoot) assertPhysicalDirectory(previousRoot, extractedRoot);
      const hadPrevious = Boolean(previousRoot);
      if (hadPrevious) await rename(extractedRoot, backupRoot);
      try {
        await rename(temporaryRoot, extractedRoot);
      } catch (error) {
        if (hadPrevious && !(await exists(extractedRoot))) await rename(backupRoot, extractedRoot);
        throw error;
      }
      if (hadPrevious) await rm(backupRoot, { recursive: true, force: true });
      return command;
    } catch {
      // Try the next extractor.
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }
  throw new Error("Could not extract the jar: no working unzip, tar or PowerShell found.");
}

async function main() {
  let options;
  try {
    options = parseFetchMarsArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`[fetch:mars] ${error.message}`);
    console.error("Usage: node scripts/fetch-mars-reference.mjs [--verify | --status]");
    process.exitCode = 2;
    return;
  }
  const { verifyOnly, statusOnly } = options;

  let status = await referenceStatus();
  if (statusOnly) {
    process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    return;
  }

  if (!status.hashMatches && !verifyOnly) {
    await download();
    status = await referenceStatus();
  }

  if (!status.jarPresent) {
    process.stderr.write("The reference jar is absent. Run without --verify to download it.\n");
    process.exitCode = 1;
    return;
  }

  if (!status.hashMatches) {
    process.stderr.write(`Checksum mismatch: expected ${MARS_REFERENCE.sha256}, found ${status.sha256}.\n`);
    process.exitCode = 1;
    return;
  }

  if (!status.sourcesVerified && verifyOnly) {
    process.stderr.write(`Extracted reference sources are not verified: ${status.sourceProblem}. Run without --verify to refresh them.\n`);
    process.exitCode = 1;
    return;
  }
  if (!status.sourcesVerified) {
    const extractor = await extract();
    process.stdout.write(`Extracted with ${extractor}\n`);
    const sourceVerification = await verifyExtractedSources();
    if (!sourceVerification.valid) throw new Error(`Fresh extraction failed verification: ${sourceVerification.problem}`);
  }

  const sources = (await readdir(resolve(extractedRoot, "mars"))).filter((name) => name.endsWith(".java"));
  process.stdout.write(`MARS ${MARS_REFERENCE.version} ready: ${sources.length} Java sources in mars/, `);
  process.stdout.write(status.java ? `Java found (${status.java.banner}).\n` : "no Java found - behavioural comparison unavailable.\n");
}

export function parseFetchMarsArguments(args) {
  if (!Array.isArray(args)) throw new TypeError("Arguments must be an array.");
  let mode = null;
  for (const argument of args) {
    if (argument !== "--verify" && argument !== "--status") {
      throw new TypeError(`Unknown argument: ${String(argument)}`);
    }
    if (mode !== null) {
      throw new TypeError("Choose at most one of --verify or --status.");
    }
    mode = argument;
  }
  return { verifyOnly: mode === "--verify", statusOnly: mode === "--status" };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
