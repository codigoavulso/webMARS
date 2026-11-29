import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";

const helpSystemPath = resolve(projectRoot, "assets/js/app-modules/15-help-system.js");
const source = await readFile(helpSystemPath, "utf8");

test("closing the Document Viewer invalidates an in-flight document open", async () => {
  const openMatch = source.match(
    /    async function openDocument\(([^)]*)\) \{([\s\S]*?)\n    \}/
  );
  assert.ok(openMatch, "openDocument should exist");
  const openSource = `async function openDocument(${openMatch[1]}) {${openMatch[2]}\n}`;
  const cancelMatch = source.match(
    /    function cancelPendingDocumentOpen\(\) \{([\s\S]*?)\n    \}/
  );
  assert.ok(cancelMatch, "pending document opens should have a cancellation function");
  const context = vm.createContext({
    state: { docToken: 0, docTitle: "", docUrl: "" },
    DOC_VIEWER_TITLE: "Document Viewer",
    helpResources: {
      resolvePath(path) {
        return new Promise(resolvePath => pendingResolvers.set(path, resolvePath));
      }
    },
    docTitleNode: { textContent: "" },
    docUrlNode: { value: "" },
    docFrameNode: { src: "" },
    docWin: { id: "help-document" },
    translate: message => message,
    windowManager: { show() {} }
  });
  const pendingResolvers = new Map();
  vm.runInContext(
    `${openSource}\nfunction cancelPendingDocumentOpen() {${cancelMatch[1]}\n}`,
    context
  );

  const pendingOpen = context.openDocument("slow", "Slow document");
  context.cancelPendingDocumentOpen();
  pendingResolvers.get("slow")("./help/en/slow.html");
  await pendingOpen;

  assert.equal(context.state.docTitle, "");
  assert.equal(context.state.docUrl, "");
  assert.equal(context.docFrameNode.src, "");
  assert.match(source, /docCloseButton\.addEventListener\("click", \(\) => \{\s*cancelPendingDocumentOpen\(\);[\s\S]*?windowManager\.hide\(docWin\.id\);/);
  assert.match(source, /docTitleCloseButton\?\.addEventListener\("click", cancelPendingDocumentOpen, \{ capture: true \}\)/);
  assert.match(source, /if \(!docWin\.classList\.contains\("window-hidden"\)\) \{\s*cancelPendingDocumentOpen\(\);[\s\S]*?windowManager\.hide\(docWin\.id\);/);
});
