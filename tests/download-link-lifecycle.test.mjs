import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const uiSource = await readFile(new URL("../assets/js/app-modules/10-ui.js", import.meta.url), "utf8");
const managerSource = await readFile(new URL("../assets/js/app-modules/21-project-manager.js", import.meta.url), "utf8");

function extractFunction(source, expression, label) {
  const result = source.match(expression)?.[0];
  assert.ok(result, `${label} helper is available`);
  return result;
}

function assertDownloadRevocationIsDeferred(source, functionName, invoke) {
  const events = [];
  const timers = [];
  const link = {
    click() { events.push("click"); },
    remove() { events.push("remove"); }
  };
  const context = vm.createContext({
    Blob: class Blob {
      constructor(parts, options) { this.parts = parts; this.options = options; }
    },
    URL: {
      createObjectURL() { events.push("create"); return "blob:download"; },
      revokeObjectURL(url) { events.push(`revoke:${url}`); }
    },
    document: {
      body: { appendChild() { events.push("append"); } },
      createElement() { return link; }
    },
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; }
  });
  vm.runInContext(`${source}\nglobalThis.__download = ${functionName};`, context);
  invoke(context.__download);
  assert.ok(events.includes("click"), `${functionName} starts the browser download`);
  assert.equal(events.some(event => event.startsWith("revoke:")), false,
    `${functionName} must not revoke its object URL during the click task`);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 1000);
  timers[0].callback();
  assert.deepEqual(events.filter(event => event.startsWith("revoke:")), ["revoke:blob:download"]);
}

test("download object URLs remain valid after click dispatch", () => {
  const downloadText = extractFunction(uiSource,
    /function downloadText\(filename, content\) \{[\s\S]*?\n\}/,
    "text download");
  const startBlobDownload = extractFunction(managerSource,
    /function startBlobDownload\(blob, filename\) \{[\s\S]*?\n    \}/,
    "project export");
  const exportSelected = extractFunction(managerSource,
    /async function exportSelected\(\) \{[\s\S]*?\n    \}/,
    "project export action");

  assert.match(exportSelected, /startBlobDownload\(blob,/);
  assertDownloadRevocationIsDeferred(downloadText, "downloadText", fn => fn("program.s", "main: nop"));
  assertDownloadRevocationIsDeferred(startBlobDownload, "startBlobDownload", fn => fn({}, "project.webmars.json"));
});
