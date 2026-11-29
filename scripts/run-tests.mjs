import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const testFiles = readdirSync(resolve(root, "tests"), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
  .map((entry) => `tests/${entry.name}`)
  .sort();
if (!testFiles.length) throw new Error("No test suites found in tests/");

const optionsWithSeparateValues = new Set([
  "--test-concurrency", "--test-coverage-branches", "--test-coverage-exclude",
  "--test-coverage-functions", "--test-coverage-include", "--test-coverage-lines",
  "--test-global-setup", "--test-isolation", "--test-name-pattern", "--test-random-seed",
  "--test-reporter", "--test-reporter-destination", "--test-rerun-failures",
  "--test-shard", "--test-skip-pattern", "--experimental-test-tag-filter", "--test-timeout"
]);

// When paths are supplied, treat them as an explicit selection instead of
// appending the default full suite. This keeps `npm test -- tests/foo.test.mjs`
// useful for focused local runs and prevents unexpectedly running every suite.
export function buildTestArguments(args, availableFiles) {
  let hasExplicitFiles = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--") {
      hasExplicitFiles ||= index + 1 < args.length;
      break;
    }
    if (!argument.startsWith("-")) {
      hasExplicitFiles = true;
      continue;
    }
    const option = argument.split("=", 1)[0];
    if (!argument.includes("=") && optionsWithSeparateValues.has(option)) index += 1;
  }
  return hasExplicitFiles ? [...args] : [...args, ...availableFiles];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = spawnSync(process.execPath, ["--test", ...buildTestArguments(process.argv.slice(2), testFiles)], {
    cwd: root,
    stdio: "inherit"
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
