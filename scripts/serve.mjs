import { constants } from "node:fs";
import { lstat, open, stat, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, extname, resolve, sep, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { BUILD_ID_PATTERN, BUILD_MANIFEST, isPublicReleasePath } from "./package-release.mjs";
import { isStartupCompressiblePath, isStartupSidecar, startupEncodingSuffixes } from "./startup-packages.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const MAX_BUILD_MANIFEST_BYTES = 64 * 1024;
const isCliEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const host = process.env.HOST || "127.0.0.1";
const portArgumentIndex = isCliEntrypoint ? process.argv.indexOf("--port") : -1;
const rawPort = portArgumentIndex >= 0 ? process.argv[portArgumentIndex + 1] : process.env.PORT;
const normalizedPort = String(rawPort || "8080").trim();
const port = portArgumentIndex >= 0 && !rawPort
  ? Number.NaN
  : /^\d+$/.test(normalizedPort) ? Number(normalizedPort) : Number.NaN;

if (isCliEntrypoint && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  console.error(`[serve] Invalid port: ${rawPort}`);
  process.exit(1);
}

const mimeTypes = new Map([
  [".asm", "text/plain; charset=utf-8"],
  [".c", "text/plain; charset=utf-8"],
  [".c0", "text/plain; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".h", "text/plain; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".ld", "text/plain; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".pdf", "application/pdf"],
  [".png", "image/png"],
  [".s", "text/plain; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".xml", "application/xml; charset=utf-8"]
]);

function sendText(response, status, message) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(message);
}

export function resolveRequestPath(requestUrl, root = projectRoot) {
  const requestPath = decodeURIComponent(new URL(requestUrl || "/", "http://localhost").pathname);
  const relativePath = requestPath.replace(/^[/\\]+/, "") || "index.html";
  const target = resolve(root, relativePath);
  if (target !== root && !target.startsWith(`${root}${sep}`)) return null;
  if (relativePath.split(/[/\\]/).some((part) => part.startsWith("."))) return null;
  return target;
}

export async function resolvePublicFile(target, root = projectRoot) {
  const index = resolve(target, "index.html");
  if (!isPublicReleasePath(relative(root, target)) && !isPublicReleasePath(relative(root, index))) return null;
  const requestedStats = await stat(target);
  if (requestedStats.isDirectory()) target = index;
  if (!isPublicReleasePath(relative(root, target))) return null;
  const actual = await realpath(target);
  const actualRoot = await realpath(root);
  if (!actual.startsWith(`${actualRoot}${sep}`) || !isPublicReleasePath(relative(actualRoot, actual))) return null;
  const fileStats = await stat(actual);
  return fileStats.isFile() && fileStats.nlink === 1 ? { target: actual, fileStats } : null;
}

export async function openResolvedPublicFile(file) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
  const handle = await open(file.target, flags);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1
        || opened.dev !== file.fileStats.dev || opened.ino !== file.fileStats.ino
        || opened.size !== file.fileStats.size) {
      throw new Error(`Public file changed after authorization: ${file.target}`);
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export function isStableAppRoute(requestUrl) {
  const pathname = decodeURIComponent(new URL(requestUrl || "/", "http://localhost").pathname);
  return /^\/(?:e\/[a-z0-9][a-z0-9-]{0,79}|p\/[a-z0-9]+(?:-[a-z0-9]+)*(?:@[1-9]\d*)?)\/?$/.test(pathname);
}

async function readArtifactId(root) {
  let handle;
  try {
    const file = await resolvePublicFile(resolve(root, BUILD_MANIFEST), root);
    if (!file || file.fileStats.size > MAX_BUILD_MANIFEST_BYTES) return null;
    handle = await openResolvedPublicFile(file);
    const contents = Buffer.alloc(MAX_BUILD_MANIFEST_BYTES + 1);
    let size = 0;
    while (size < contents.length) {
      const result = await handle.read(contents, size, contents.length - size, null);
      if (result.bytesRead === 0) break;
      size += result.bytesRead;
    }
    if (size > MAX_BUILD_MANIFEST_BYTES) return null;
    const manifest = JSON.parse(contents.subarray(0, size).toString("utf8"));
    return BUILD_ID_PATTERN.test(manifest?.id || "") ? manifest.id : null;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

function acceptedEncodings(header = "") {
  const qualities = new Map();
  for (const range of header.split(",")) {
    const [coding, qvalue] = range.trim().toLowerCase().split(/\s*;\s*/);
    const weight = qvalue === undefined ? 1 : Number(qvalue.match(/^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/)?.[1]);
    if (coding && Number.isFinite(weight)) qualities.set(coding, weight);
  }
  return qualities;
}

function identityQuality(qualities) {
  const identity = qualities.get("identity");
  // Identity is acceptable by default unless explicitly excluded, including
  // through a zero-quality wildcard without an identity override.
  return identity ?? (qualities.get("*") === 0 ? 0 : 1);
}

async function startupRepresentation(file, header) {
  const qualities = acceptedEncodings(header);
  const wildcard = qualities.get("*");
  const candidates = Object.entries(startupEncodingSuffixes).map(([coding, suffix]) => ({
    coding, suffix, weight: qualities.get(coding) ?? wildcard ?? 0
  }));
  candidates.push({ coding: "identity", weight: identityQuality(qualities) });
  candidates.sort((left, right) => right.weight - left.weight);

  for (const { coding, suffix, weight } of candidates) {
    if (weight === 0) break;
    if (coding === "identity") return file;
    const target = file.target + suffix;
    try {
      const fileStats = await lstat(target);
      if (fileStats.isFile() && fileStats.nlink === 1) return { target, fileStats, encoding: coding };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return null;
}

async function serveRequest(request, response, documentRoot) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    sendText(response, 405, "Method not allowed");
    return;
  }

  let root;
  let openedHandle;
  try {
    // Resolve an active-release symlink once. Every subsequent lookup for
    // this request uses that same release even if the symlink moves.
    root = await realpath(documentRoot);
  } catch {
    sendText(response, 404, "Not found");
    return;
  }

  let target;
  try {
    target = isStableAppRoute(request.url)
      ? resolve(root, "index.html")
      : resolveRequestPath(request.url, root);
  } catch {
    sendText(response, 400, "Invalid request path");
    return;
  }

  if (!target) {
    sendText(response, 403, "Forbidden");
    return;
  }

  if (isStartupSidecar(relative(root, target).replaceAll(sep, "/"))) {
    sendText(response, 404, "Not found");
    return;
  }

  try {
    const publicFile = await resolvePublicFile(target, root);
    if (!publicFile) { sendText(response, 403, "Forbidden"); return; }
    target = publicFile.target;
    const path = relative(root, target).replaceAll(sep, "/");
    const acceptEncoding = request.headers["accept-encoding"];
    const encodingQualities = acceptedEncodings(acceptEncoding);
    response.setHeader("Vary", "Accept-Encoding");
    const build = new URL(request.url, "http://localhost").searchParams.get("b") || "";
    const versionedPath = path === "webmars-config.js" || /^(?:assets|examples|help|libs|tools)\//.test(path);
    const immutable = versionedPath && BUILD_ID_PATTERN.test(build);
    if (immutable) {
      if (build !== await readArtifactId(root)) {
        sendText(response, 404, "Build resource unavailable");
        return;
      }
    }

    let representation = publicFile;
    if (isStartupCompressiblePath(path)) {
      representation = await startupRepresentation(publicFile, acceptEncoding);
      if (!representation) {
        sendText(response, 406, "No acceptable content encoding");
        return;
      }
    } else if (identityQuality(encodingQualities) === 0) {
      sendText(response, 406, "No acceptable content encoding");
      return;
    }
    openedHandle = await openResolvedPublicFile(representation);
    if (response.destroyed) return;
    if (immutable) response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    if (representation.encoding) response.setHeader("Content-Encoding", representation.encoding);
    const lowerExt = extname(target).toLowerCase();
    const baseName = basename(target);
    const contentType = mimeTypes.get(lowerExt)
      || (["Makefile", "Kconfig", "defconfig"].includes(baseName) ? "text/plain; charset=utf-8" : "application/octet-stream");
    const headers = {
      "Content-Length": representation.fileStats.size,
      "Content-Type": contentType
    };
    if (request.method === "HEAD") {
      response.writeHead(200, headers);
      response.end();
      return;
    }
    response.writeHead(200, headers);
    await pipeline(openedHandle.createReadStream(), response);
  } catch {
    if (!response.headersSent && !response.destroyed) sendText(response, 404, "Not found");
    else if (!response.destroyed) response.destroy();
  } finally {
    await openedHandle?.close().catch(() => {});
  }
}

export function createStaticServer(root = projectRoot) {
  const documentRoot = resolve(root);
  return createServer((request, response) => serveRequest(request, response, documentRoot));
}

const rootArgumentIndex = isCliEntrypoint ? process.argv.indexOf("--root") : -1;
const rawRoot = rootArgumentIndex < 0 ? projectRoot : process.argv[rootArgumentIndex + 1];
if (isCliEntrypoint && (!rawRoot || rawRoot.startsWith("--"))) {
  console.error("[serve] --root requires a deployment directory.");
  process.exit(1);
}
export const server = createStaticServer(rawRoot && !rawRoot.startsWith("--") ? rawRoot : projectRoot);
server.on("error", (error) => {
  console.error(`[serve] ${error.message}`);
  process.exitCode = 1;
});

if (isCliEntrypoint) {
  server.listen(port, host, () => {
    console.log(`[serve] webMARS: http://${host}:${port}`);
  });
}
