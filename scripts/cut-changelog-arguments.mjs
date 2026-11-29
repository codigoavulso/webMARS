import { isReleaseVersion } from "./release-version.mjs";

export function parseChangelogArguments(argv) {
  const [version, ...flags] = argv;
  if (!isReleaseVersion(version)) {
    throw new TypeError("A semantic version is required.");
  }
  if (flags.length > 1 || flags.some((flag) => flag !== "--check")) {
    throw new TypeError("Only one optional --check flag is accepted.");
  }
  return { version, checkOnly: flags.includes("--check") };
}
