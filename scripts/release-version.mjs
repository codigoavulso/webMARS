// These maintenance commands accept a plain MAJOR.MINOR.PATCH version, not
// prerelease/build metadata. SemVer numeric identifiers cannot have leading
// zeroes (except the value zero itself).
export function isReleaseVersion(value) {
  return typeof value === "string" && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value);
}
