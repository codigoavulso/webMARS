import { readRegularLocaleFile, writeRegularLocaleFile } from "./locale-input-safety.mjs";

function assertDocumentationReportName(fileName) {
  if (typeof fileName !== "string" || !/^[a-z0-9][a-z0-9-]*\.md$/i.test(fileName)) {
    throw new TypeError("Documentation report name must be a simple Markdown filename.");
  }
}

export async function readDocumentationReport(root, fileName) {
  assertDocumentationReportName(fileName);
  return (await readRegularLocaleFile(root, "docs/" + fileName)).toString("utf8");
}

export async function writeDocumentationReport(root, fileName, contents) {
  assertDocumentationReportName(fileName);
  if (typeof contents !== "string") {
    throw new TypeError("Documentation report contents must be a string.");
  }
  return writeRegularLocaleFile(root, "docs/" + fileName, contents, "utf8");
}
