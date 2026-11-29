import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { validateImportedProject } from "./helpers/projects.mjs";
import { loadScripts } from "./helpers/engines.mjs";

const managerSource = await readFile(new URL("../assets/js/app-modules/21-project-manager.js", import.meta.url), "utf8");
const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-public-library.js"]);
const detailFunctions = [
  /  function esc\(value\) \{[\s\S]*?\n  \}/,
  /  function prepareRemoteProjectDocument\(project, files\) \{[\s\S]*?\n  \}/,
  /  function publicationApiPath\(slug, revision\) \{[\s\S]*?\n  \}/,
  /  async function loadPublication\(item, signal\) \{[\s\S]*?\n  \}/,
  /    function cancelDetails\(\) \{[\s\S]*?\n    \}/,
  /    async function browseFiles\(node\) \{[\s\S]*?\n    \}/
].map(pattern => managerSource.match(pattern)[0]).join("\n");

test("public and owned publications expand with numeric revisions and recover from errors", async () => {
  for (const location of ["public", "mine"]) {
    const inspector = {};
    const calls = [];
    const context = vm.createContext({
      root: {
        escapeHtml: value => value.replaceAll("<", "&lt;"),
        WebMarsModules: { publicLibrary: WebMarsModules.publicLibrary }
      },
      AbortController, detailController: null, validateImportedProject,
      qs: () => inspector, t: String, expanded: new Set(), documents: new Map(),
      state: { error: "previous failure" }, remoteView: { render() {} },
      requestJson: async (path, options) => {
        calls.push([path, options.credentials]);
        return { publication: { title: "Example", revision: 2, project: { files: [{ path: "main.s", source: "nop" }] } } };
      },
      describeError: error => { throw error; },
      node: { key: location, type: "project", name: "Example", item: { location, path: "example", source: {} } }
    });
    await vm.runInContext(detailFunctions + "\nbrowseFiles(node)", context);
    assert.equal(context.expanded.has(location), true);
    assert.equal(context.documents.get(location).files[0].path, "main.s");
    assert.match(inspector.innerHTML, /r2/);
    assert.equal(context.state.error, "");
    assert.deepEqual(calls, [["/publications/example", location === "public" ? "omit" : "include"]]);
  }
});

test("cancelled detail reads cannot change the inspector or cache even if the response arrives", async () => {
  for (const fail of [false, true]) {
    const inspector = { hidden: false };
    let settle;
    let signal;
    const context = vm.createContext({
      root: { WebMarsModules: { publicLibrary: WebMarsModules.publicLibrary } },
      AbortController, detailController: null, validateImportedProject,
      qs: () => inspector, t: String, expanded: new Set(), documents: new Map(),
      state: { error: "" }, remoteView: { render() { assert.fail("A late response rendered"); } },
      requestJson: (_path, options) => new Promise((resolve, reject) => {
        signal = options.signal;
        settle = fail ? () => reject(new Error("late failure")) : () => resolve({
          publication: { title: "Expired", project: { files: [{ path: "old.s", source: "nop" }] } }
        });
      }),
      describeError: error => error.message,
      node: { key: "old", type: "project", name: "Expired", item: { location: "public", path: "old", source: {} } }
    });
    const pending = vm.runInContext(detailFunctions + "\nbrowseFiles(node)", context);
    vm.runInContext("cancelDetails()", context);
    assert.equal(signal.aborted, true);
    settle();
    await pending;
    assert.equal(inspector.hidden, true);
    assert.equal(context.documents.size, 0);
    assert.equal(context.expanded.size, 0);
    assert.equal(context.state.error, "");
  }
});

test("status refreshes preserve mounted project controls and their listeners", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/11-ui-file-manager.js", import.meta.url), "utf8");
  const renderStatus = source.match(/    function renderStatus\(\) \{[\s\S]*?\n    \}/)?.[0];
  assert.ok(renderStatus);
  const controls = { connected: true, clicks: 0, click() { this.clicks++; } };
  const cells = { innerHTML: "" };
  const status = {
    children: [cells, controls],
    set innerHTML(value) { this.children = []; controls.connected = false; }
  };
  let count = 1;
  const context = vm.createContext({
    features: { status: true }, statusNode: status, statusCellsNode: cells,
    callback: () => [`Projects: ${count}`], esc: String
  });
  vm.runInContext(`${renderStatus}; renderStatus();`, context);
  count = 2;
  vm.runInContext("renderStatus();", context);
  assert.match(cells.innerHTML, /Projects: 2/);
  assert.equal(controls.connected, true);
  assert.equal(status.children[1], controls);
  controls.click();
  assert.equal(controls.clicks, 1);
});
