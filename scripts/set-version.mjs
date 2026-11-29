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
  // Recheck the entire write set before mutation to preserve edits made while
  // planning. Each write then revalidates the path chain and atomically replaces
  // a regular, unlinked file rather than following a swapped link.
  for (const file of plan.changedFiles) {
    const current = (await readRegularLocaleFile(projectRoot, file)).toString("utf8");
    if (current !== sources.get(file)) {
      throw new Error(`Version target changed while planning: ${file}`);
    }
  }
  for (const file of plan.changedFiles) {
    await writeRegularLocaleFile(projectRoot, file, plan.updates.get(file), "utf8");
    console.log(`set ${file}`);
  }
  console.log(`\n${changed} updated, ${alreadyCorrect} already correct. Version is now ${version}.`);
  console.log("Remaining by hand: the changelog entry in help/<lang>/changelog.html and the release notes in README.md.");
}
