// Stamp each delivered change; serving and packaging never change the build.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRegularLocaleFile, writeRegularLocaleFile } from "./locale-input-safety.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function formatBuildNumber(date = new Date(), timeZone = "Europe/Lisbon") {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}${fields.month}.${fields.day}.${fields.hour}${fields.minute}`;
}

export async function stampBuild(date = new Date(), root = projectRoot) {
  const versionPath = "assets/js/app-version.js";
  const indexPath = "index.html";
  // Plan both changes before writing either file. The shared safe-I/O helpers
  // reject symlinks, hard links, unsafe parents and unstable file identities.
  const source = (await readRegularLocaleFile(root, versionPath)).toString("utf8");
  const index = (await readRegularLocaleFile(root, indexPath)).toString("utf8");
  const declarations = [...source.matchAll(/^[ \t]*const[ \t]+APP_BUILD[ \t]*=/gm)];
  const buildPattern = /^([ \t]*)const APP_BUILD = "(?:\d{12}|\d{6}\.\d{2}\.\d{4})";[ \t]*(\r?)$/m;
  if (declarations.length !== 1 || !buildPattern.test(source)) {
    throw new Error(`Expected exactly one valid APP_BUILD declaration, found ${declarations.length}`);
  }
  const build = formatBuildNumber(date);
  const stampedSource = source.replace(buildPattern, (_match, indent, lineEnding) => (
    `${indent}const APP_BUILD = "${build}";${lineEnding}`
  ));
  const assetStamp = /(\b(?:href|src)="\.\/(?:webmars-config\.js|assets\/[^"]*?)(?:\?|&amp;)b=)(?:\d{6}\.\d{2}\.\d{4}|\d{12})(?=")/g;
  const stampedIndex = index.replace(assetStamp, (_, prefix) => prefix + build);

  const updates = [
    [versionPath, source, stampedSource],
    [indexPath, index, stampedIndex]
  ].filter(([, original, next]) => original !== next);
  // Recheck all inputs before the first mutation so edits made during planning
  // are preserved rather than silently overwritten.
  for (const [path, original] of updates) {
    const current = (await readRegularLocaleFile(root, path)).toString("utf8");
    if (current !== original) throw new Error(`Build stamp target changed while planning: ${path}`);
  }
  for (const [path, _original, next] of updates) {
    await writeRegularLocaleFile(root, path, next, "utf8");
  }
  return build;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(`Build ${await stampBuild()}`);
}
