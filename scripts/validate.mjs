import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { testFiles } from "./run-tests.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

export function runValidation() {
  for (const args of [["scripts/check-static.mjs"], ["--test", ...testFiles]]) {
    const result = spawnSync(process.execPath, args, { cwd: projectRoot, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  console.log("[validate] Build checks and tests passed.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runValidation();
