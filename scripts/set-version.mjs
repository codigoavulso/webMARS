// Sets the application version everywhere it is declared, from one argument.
//
//   node scripts/set-version.mjs 0.6.0
//   node scripts/set-version.mjs 0.6.0 --check
//
// Changelog entries are historical. Only current-version declarations belong here.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVersionArguments, planVersionUpdates } from "./version-plan.mjs";
import { readRegularLocaleFile, writeRegularLocaleFile } from "./locale-input-safety.mjs";

export async function commitVersionPlan(root, plan, sources, operations = {}) {
  const readFile = operations?.readFile || readRegularLocaleFile;
  const writeFile = operations?.writeFile || writeRegularLocaleFile;
  if (typeof readFile !== "function" || typeof writeFile !== "function"
      || !Array.isArray(plan?.changedFiles) || !(plan.updates instanceof Map)
      || !(sources instanceof Map)) {
    throw new TypeError("A version plan, source snapshot, reader and writer are required.");
  }
  const read = (path) => readFile(root, path);
  const write = (path, contents) => writeFile(root, path, contents, "utf8");

  for (const file of plan.changedFiles) {
    const original = sources.get(file);
    if (typeof file !== "string" || typeof original !== "string" || typeof plan.updates.get(file) !== "string") {
      throw new TypeError(`Invalid version update for ${String(file)}.`);
    }
    if ((await read(file)).toString("utf8") !== original) {
      throw new Error(`Version target changed while planning: ${file}`);
    }
  }

  const attempted = [];
  try {
    for (const file of plan.changedFiles) {
      const original = sources.get(file);
      const next = plan.updates.get(file);
      if ((await read(file)).toString("utf8") !== original) {
        throw new Error(`Version target changed while publishing: ${file}`);
      }
      attempted.push({ file, original, next });
      await write(file, next);
    }
  } catch (publicationError) {
    const rollbackErrors = [];
    for (const { file, original, next } of attempted.reverse()) {
      try {
        const current = (await read(file)).toString("utf8");
        if (current === original) continue;
        if (current !== next) {
          throw new Error(`Version target changed during rollback; refusing to overwrite: ${file}`);
        }
        await write(file, original);
      } catch (error) {
        rollbackErrors.push(error);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError(
        [publicationError, ...rollbackErrors],
        `Version update failed and ${rollbackErrors.length} rollback operation(s) could not be safely completed.`
      );
    }
    throw publicationError;
  }
}

async function main() {
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let versionOptions;
try {
  versionOptions = parseVersionArguments(process.argv.slice(2));
} catch {
  console.error("usage: node scripts/set-version.mjs <major.minor.patch> [--check]");
  process.exit(1);
}
const { version, checkOnly } = versionOptions;

// Every declaration, as a pattern that matches any version and a replacement
// that writes this one. A file whose pattern stops matching is reported rather
// than silently skipped, because a silent skip is exactly the failure this
// script exists to prevent.
const declarations = [
  {
    file: "package.json",
    pattern: /("version":\s*)"\d+\.\d+\.\d+"/,
    replace: `$1"${version}"`
  },
  {
    file: "package-lock.json",
    pattern: /("name":\s*"webmars",\s*"version":\s*)"\d+\.\d+\.\d+"/g,
    replace: `$1"${version}"`,
    // The root object and the "" package entry both carry it.
    expect: 2
  },
  {
    file: "assets/js/app-version.js",
    pattern: /(const APP_VERSION = )"\d+\.\d+\.\d+"/,
    replace: `$1"${version}"`
  },
  {
    file: "index.html",
    pattern: /(\?v=)\d+\.\d+\.\d+/g,
    replace: `$1${version}`,
    expect: 2
  },
  {
    file: "README.md",
    pattern: /^# webMARS v\d+\.\d+\.\d+$/m,
    replace: `# webMARS v${version}`
  },
  {
    // The heading only; its bullets describe the release and are written by
    // hand. The "Release Line" list below it is history and is never rewritten.
    file: "README.md",
    pattern: /^## Highlights in v\d+\.\d+\.\d+$/m,
    replace: `## Highlights in v${version}`
  },
  {
    file: "CITATION.cff",
    pattern: /^(version:\s*)"\d+\.\d+\.\d+"$/m,
    replace: `$1"${version}"`
  },
  // Hand-written documents that state which build they describe. The generated
  // reports are not listed: their generators already stamp them from
  // package.json, so they follow this on the next regeneration.
  {
    file: "docs/code-architecture.md",
    pattern: /v\d+\.\d+\.\d+/g,
    replace: `v${version}`,
    expect: 2
  },
  {
    file: "docs/portability.md",
    pattern: /\*\*webMARS \d+\.\d+\.\d+\.\*\*/,
    replace: `**webMARS ${version}.**`
  },
  {
    file: "docs/technical-summary.md",
    pattern: /webMARS \d+\.\d+\.\d+/g,
    replace: `webMARS ${version}`,
    expect: 2
  }
];

const sources = new Map();
for (const declaration of declarations) {
  if (!sources.has(declaration.file)) {
    const contents = await readRegularLocaleFile(projectRoot, declaration.file);
    sources.set(declaration.file, contents.toString("utf8"));
  }
}
const plan = planVersionUpdates(version, sources, declarations);
const { changed, alreadyCorrect, problems } = plan;

if (problems.length) {
  console.error("\nProblems:");
  problems.forEach((line) => console.error(`  ${line}`));
  process.exit(1);
}

if (checkOnly) {
  if (changed > 0) {
    console.error(`\n${changed} file(s) do not declare ${version}.`);
    process.exit(1);
  }
  console.log(`All ${declarations.length} declarations already say ${version}.`);
} else {
  // Publish the release identity as one rollback-safe change set. Each file
  // still uses the shared safe-I/O writer, which atomically replaces a regular
  // unlinked file after revalidating its path chain.
  await commitVersionPlan(projectRoot, plan, sources);
  for (const file of plan.changedFiles) {
    console.log(`set ${file}`);
  }
  console.log(`\n${changed} updated, ${alreadyCorrect} already correct. Version is now ${version}.`);
  console.log("Remaining by hand: the changelog entry in help/<lang>/changelog.html and the release notes in README.md.");
}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
