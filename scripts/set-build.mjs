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

export async function stampBuild(date = new Date(), root = projectRoot, operations = {}) {
  const readFile = operations?.readFile || readRegularLocaleFile;
  const writeFile = operations?.writeFile || writeRegularLocaleFile;
  if (typeof readFile !== "function" || typeof writeFile !== "function") {
    throw new TypeError("Build stamping requires a reader and a writer.");
  }
  const read = (path) => readFile(root, path);
  const write = (path, contents) => writeFile(root, path, contents, "utf8");
  const versionPath = "assets/js/app-version.js";
  const indexPath = "index.html";
  // Plan both changes before writing either file. The shared safe-I/O helpers
  // reject symlinks, hard links, unsafe parents and unstable file identities.
  const source = (await read(versionPath)).toString("utf8");
  const index = (await read(indexPath)).toString("utf8");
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
  if (!index.match(assetStamp)?.length) {
    throw new Error("Expected at least one cache-stamped asset reference in index.html");
  }
  const stampedIndex = index.replace(assetStamp, (_, prefix) => prefix + build);

  const updates = [
    [versionPath, source, stampedSource],
    [indexPath, index, stampedIndex]
  ].filter(([, original, next]) => original !== next);
  // Recheck all inputs before the first mutation so edits made during planning
  // are preserved rather than silently overwritten.
  for (const [path, original] of updates) {
    const current = (await read(path)).toString("utf8");
    if (current !== original) throw new Error(`Build stamp target changed while planning: ${path}`);
  }

  const attempted = [];
  try {
    for (const [path, original, next] of updates) {
      if ((await read(path)).toString("utf8") !== original) {
        throw new Error(`Build stamp target changed while publishing: ${path}`);
      }
      attempted.push({ path, original, next });
      await write(path, next);
    }
  } catch (publicationError) {
    const rollbackErrors = [];
    for (const { path, original, next } of attempted.reverse()) {
      try {
        const current = (await read(path)).toString("utf8");
        if (current === original) continue;
        if (current !== next) {
          throw new Error(`Build stamp target changed during rollback; refusing to overwrite: ${path}`);
        }
        await write(path, original);
      } catch (error) {
        rollbackErrors.push(error);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError(
        [publicationError, ...rollbackErrors],
        `Build stamping failed and ${rollbackErrors.length} rollback operation(s) could not be safely completed.`
      );
    }
    throw publicationError;
  }
  return build;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(`Build ${await stampBuild()}`);
}
