import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function quotePosixShellArgument(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error("Usage: node scripts/quote-shell-arg.mjs <argument>");
    process.exitCode = 2;
  } else {
    process.stdout.write(quotePosixShellArgument(process.argv[2]));
  }
}
