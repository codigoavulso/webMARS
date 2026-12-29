import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const projectRoot = resolve(import.meta.dirname, "..");
const editorSource = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui-editor.js"), "utf8");
const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
const stylesSource = await readFile(resolve(projectRoot, "assets/css/styles.css"), "utf8");

function makeElement(tagName = "div") {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  return {
    tagName: tagName.toUpperCase(),
    className: "",
    type: "",
    value: "",
    textContent: "",
    title: "",
    readOnly: false,
    scrollTop: 0,
    scrollLeft: 0,
    clientWidth: 400,
    scrollWidth: 400,
    clientHeight: 300,
    scrollHeight: 300,
    selectionStart: 0,
    selectionEnd: 0,
    dataset: {},
    style: {},
    children,
    classList: {
      set: new Set(),
      toggle(name, force) {
        if (force === undefined) {
          if (this.set.has(name)) this.set.delete(name);
          else this.set.add(name);
        } else if (force) this.set.add(name);
        else this.set.delete(name);
      },
      contains(name) { return this.set.has(name); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) { children.push(child); return child; },
    set innerHTML(val) { if (val === "") children.length = 0; },
    get innerHTML() { return ""; },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    focus() {},
    getContext() { return null; },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    removeEventListener() {},
    querySelector() { return null; },
    closest() { return null; }
  };
}

function createEditorHarness(initialFiles = []) {
  const state = {
    files: initialFiles,
    activeFileId: initialFiles[0]?.id || "",
    sourceCode: initialFiles[0]?.source || "",
    fileName: initialFiles[0]?.name || "untitled.s"
  };
  const store = {
    getState() { return state; },
    setState(patch) { Object.assign(state, patch); }
  };
  const editorTabs = makeElement("div");
  const refs = {
    editor: makeElement("textarea"),
    editorSurface: makeElement("div"),
    editorSelectionLayer: makeElement("div"),
    editorHighlight: makeElement("div"),
    editorGutter: makeElement("div"),
    editorGutterLines: makeElement("div"),
    editorTabs,
    status: { lines: makeElement("span"), caret: makeElement("span") }
  };
  const windowObj = {
    WebMarsModules: {},
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({ fontFamily: "monospace", fontSize: "12px", lineHeight: "15px" }),
    addEventListener() {},
    removeEventListener() {}
  };
  const context = vm.createContext({
    window: windowObj,
    globalThis: windowObj,
    document: {
      createElement: (tag) => makeElement(tag),
      addEventListener() {},
      removeEventListener() {}
    },
    HTMLElement: function HTMLElement() {},
    AbortController,
    setTimeout,
    clearTimeout,
    console
  });
  vm.runInContext(editorSource, context);
  const editor = windowObj.WebMarsModules.createEditor(refs, store, {}, {
    normalizeFilename: (name) => String(name || "untitled.s").trim(),
    escapeHtml: (s) => String(s),
    translateText: (template, params = {}) => template.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    getI18n: () => null,
    getInstructionReference: () => [],
    versionUrl: (u) => u
  });
  return { editor, state, editorTabs };
}

test("empty project-owned files are not discarded when opening another file", () => {
  const { editor } = createEditorHarness([
    { id: "p1", name: "src/empty.s", source: "", savedSource: "", projectOwned: true }
  ]);
  const opened = editor.openFile("src/main.s", "nop\n", true, { id: "p2", projectOwned: true });
  assert.equal(opened.id, "p2");
  const ids = editor.getFiles().map((f) => f.id);
  assert.deepEqual([...ids], ["p1", "p2"]);
});

test("empty scratch file is replaced when opening a real file", () => {
  const { editor } = createEditorHarness([
    { id: "scratch1", name: "untitled.s", source: "", savedSource: "", projectOwned: false }
  ]);
  editor.openFile("src/main.s", "nop\n", true, { id: "p1", projectOwned: true });
  const ids = editor.getFiles().map((f) => f.id);
  assert.deepEqual([...ids], ["p1"]);
});

test("closing a background tab preserves the active tab", () => {
  const { editor } = createEditorHarness([
    { id: "a", name: "a.s", source: "nop\n", savedSource: "nop\n", projectOwned: true },
    { id: "b", name: "b.s", source: "li $v0, 10\n", savedSource: "li $v0, 10\n", projectOwned: true },
    { id: "c", name: "c.s", source: "syscall\n", savedSource: "syscall\n", projectOwned: true }
  ]);
  editor.activateFile("a");
  const res = editor.closeFile("c");
  assert.equal(res.closed.id, "c");
  assert.equal(res.fallbackCreated, false);
  assert.equal(res.remaining, 2);
  assert.equal(editor.getActiveFile().id, "a");
  assert.deepEqual(editor.getFiles().map((f) => f.id), ["a", "b"]);
});

test("closing the last tab creates a scratch untitled.s file", () => {
  const { editor } = createEditorHarness([
    { id: "only", name: "only.s", source: "nop\n", savedSource: "nop\n", projectOwned: true }
  ]);
  const res = editor.closeFile("only");
  assert.equal(res.closed.id, "only");
  assert.equal(res.fallbackCreated, true);
  assert.equal(res.remaining, 1);
  assert.equal(editor.getActiveFile().name, "untitled.s");
  assert.equal(editor.getActiveFile().projectOwned, false);
});

test("closeOthers keeps only the requested tab and reports closed tabs", () => {
  const { editor } = createEditorHarness([
    { id: "a", name: "a.s", source: "nop\n", savedSource: "nop\n", projectOwned: true },
    { id: "b", name: "b.s", source: "nop\n", savedSource: "nop\n", projectOwned: true },
    { id: "c", name: "c.s", source: "nop\n", savedSource: "nop\n", projectOwned: true }
  ]);
  const res = editor.closeOthers("b");
  assert.deepEqual([...res.closed.map((f) => f.id)], ["a", "c"]);
  assert.equal(res.kept.id, "b");
  assert.equal(editor.getActiveFile().id, "b");
  assert.deepEqual([...editor.getFiles().map((f) => f.id)], ["b"]);
});

test("renderTabs renders accessible non-nested tab label and close button", () => {
  const { editorTabs } = createEditorHarness([
    { id: "a", name: "main.s", source: "nop\n", savedSource: "nop\n", projectOwned: true }
  ]);
  assert.equal(editorTabs.getAttribute("role"), "tablist");
  assert.equal(editorTabs.children.length, 1);
  const tab = editorTabs.children[0];
  assert.equal(tab.tagName, "DIV");
  assert.equal(tab.children.length, 2);
  assert.equal(tab.children[0].tagName, "BUTTON");
  assert.equal(tab.children[0].getAttribute("role"), "tab");
  assert.equal(tab.children[0].getAttribute("aria-selected"), "true");
  assert.equal(tab.children[1].tagName, "BUTTON");
  assert.equal(tab.children[1].dataset.closeFileId, "a");
});

test("runtime tab close contracts: no project gate on closeAllFiles, focus window-main, saveAndClose checks save result", () => {
  const closeAllMatch = runtimeSource.match(/async closeAllFiles\(\)\s*\{[\s\S]*?\n  \},/);
  assert.ok(closeAllMatch, "closeAllFiles exists");
  assert.doesNotMatch(closeAllMatch[0], /ensureProjectOpenForAction/, "closeAllFiles must work without an open project");
  assert.match(closeAllMatch[0], /windowManager\.focus\("window-main"\)/);

  const closeFileMatch = runtimeSource.match(/async closeFile\(fileId = ""\)\s*\{[\s\S]*?\n  \},/);
  assert.ok(closeFileMatch, "closeFile exists");
  assert.match(closeFileMatch[0], /windowManager\.focus\("window-main"\)/);
  assert.match(closeFileMatch[0], /if \(wasActive\)/, "closing a background tab must not steal focus");

  const ctxCmdMatch = runtimeSource.match(/async function runEditorTabContextCommand[\s\S]*?\n\}/);
  assert.ok(ctxCmdMatch, "runEditorTabContextCommand exists");
  assert.match(ctxCmdMatch[0], /saved === true/, "saveAndClose must verify save succeeded before closing");
  assert.match(stylesSource, /\.editor-file-tab-close/);
});
