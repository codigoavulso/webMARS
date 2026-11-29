import { readRegularLocaleFile, writeRegularLocaleFile } from "./locale-input-safety.mjs";

export function changelogPath(language) {
  if (typeof language !== "string" || !/^[a-z]{2,3}$/i.test(language)) {
    throw new TypeError("Changelog language must be a short language id.");
  }
  return "help/" + language + "/changelog.html";
}

export async function readChangelogFile(root, relativePath) {
  return (await readRegularLocaleFile(root, relativePath)).toString("utf8");
}

export function changelogFileOperations(root) {
  return {
    async readFile(relativePath) {
      return (await readRegularLocaleFile(root, relativePath)).toString("utf8");
    },
    async writeFile(relativePath, contents) {
      return writeRegularLocaleFile(root, relativePath, contents, "utf8");
    }
  };
}
