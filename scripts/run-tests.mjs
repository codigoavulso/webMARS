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

// When paths are supplied, treat them as an explicit selection instead of
// appending the default full suite. This keeps `npm test -- tests/foo.test.mjs`
// useful for focused local runs and prevents unexpectedly running every suite.
export function buildTestArguments(args, availableFiles) {
  const hasExplicitFiles = args.some((argument) => !argument.startsWith("-"));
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
