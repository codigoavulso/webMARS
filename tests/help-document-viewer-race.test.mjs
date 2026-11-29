import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";

const helpSystemPath = resolve(projectRoot, "assets/js/app-modules/15-help-system.js");
const source = await readFile(helpSystemPath, "utf8");
const rendererMatch = source.match(
  /    async function openDocument\(([^\n]*)\) \{([\s\S]*?)\n    \}/
);
assert.ok(rendererMatch, "Document Viewer navigation should be available");
const rendererSource = `async function openDocument(${rendererMatch[1]}) {${rendererMatch[2]}\n}`;

test("the most recently selected help document wins if URL resolution completes out of order", async () => {
  const resolutions = new Map();
  const context = vm.createContext({
    state: { docToken: 0, docTitle: "", docUrl: "" },
    DOC_VIEWER_TITLE: "Document Viewer",
    helpResources: {
      resolvePath(path) {
        return new Promise(resolvePath => resolutions.set(path, resolvePath));
      }
    },
    docTitleNode: { textContent: "" },
    docUrlNode: { value: "" },
    docFrameNode: { src: "" },
    docWin: { id: "help-document" },
    translate: message => message,
    windowManager: { show() {} }
  });
  vm.runInContext(rendererSource, context);

  const olderSelection = context.openDocument("older", "Older document");
  const latestSelection = context.openDocument("latest", "Latest document");
  resolutions.get("latest")("./help/en/latest.html");
  await latestSelection;
  resolutions.get("older")("./help/en/older.html");
  await olderSelection;

  assert.equal(context.state.docTitle, "Latest document");
  assert.equal(context.state.docUrl, "./help/en/latest.html");
  assert.equal(context.docTitleNode.textContent, "Latest document");
  assert.equal(context.docUrlNode.value, "./help/en/latest.html");
  assert.equal(context.docFrameNode.src, "./help/en/latest.html");
  assert.equal(context.state.docToken, 2);
});
