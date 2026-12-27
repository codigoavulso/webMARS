import { createProjectStorage, PROJECT_STORAGE_KEY, PROJECT_LIBRARY_STORAGE_KEY } from "./helpers/projects.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import {
  createJavaScriptEngine,
  loadInitialSource,
  loadRuntimeSettings,
  loadScripts,
  projectRoot
} from "./helpers/engines.mjs";

const stylesPath = resolve(projectRoot, "assets/css/styles.css");

const arithmeticProgram = `
.text
main:
  addi $t0, $zero, 5
  addi $t1, $zero, 7
  add  $t2, $t0, $t1
  sll  $t3, $t2, 1
  sw   $t3, 0($sp)
  lw   $s0, 0($sp)
  ori  $v1, $zero, 42
`;

function extractNamedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing function ${name}`);
  const openBrace = source.indexOf(") {", start) + 2;
  let depth = 0;
  for (let index = openBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

test("operation timing measures successful and failed engine calls without changing their result", async () => {
  const source = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const measurements = [];
  let time = 0;
  const measure = vm.runInNewContext(`(${extractNamedFunction(source, "measureUsageOperation")})`, {
    performance: { now: () => time },
    window: { WebMarsUsage: { trackOperationTime: (detail, milliseconds) => measurements.push([detail, milliseconds]) } }
  });
  const success = { ok: true };
  assert.equal(measure("compile", () => { time += 3.3; return success; }), success);
  const failure = { ok: false };
  assert.equal(measure("assemble", () => { time += 4.8; return failure; }), failure);
  assert.throws(() => measure("compile", () => { time += 2; throw new Error("private diagnostic"); }), /private diagnostic/);
  assert.equal(measure("assemble", () => { time += 120001; return success; }), success);
  assert.deepEqual(measurements, [["compile_ok", 3], ["assemble_error", 5], ["compile_error", 2]]);
});

test("assembler diagnostics carry a stable category separate from diagnostic text", async () => {
  const engine = await createJavaScriptEngine();
  for (const [source, code] of [
    [".text\nprivate_op", "assemble_unknown_operator"],
    [".text\nadd $t0", "assemble_operand_count"],
    [".text\nadd $t0, $private_register, $t2", "assemble_operand_format"],
    [".text\nj private_label", "assemble_undefined_symbol"],
    ['.include "private.asm"', "assemble_include"],
    [".text\nprivate_label: nop\nprivate_label: nop", "assemble_duplicate_label"]
  ]) {
    const result = engine.assemble(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].code, code);
  }
});

test("runtime memory settings expose the JavaScript engine limit", async () => {
  const settings = await loadRuntimeSettings();
  assert.equal(settings.MAX_MEMORY_GB, 2);
  assert.equal(settings.MAX_MEMORY_BYTES, 0x7fffffff);
  assert.equal(settings.memoryGbToBytes(1), 1024 ** 3);
  assert.equal(settings.memoryGbToBytes(2), 0x7fffffff);
  assert.equal(settings.memoryGbToBytes(16), 0x7fffffff);

  const engine = await createJavaScriptEngine({ settings: { maxMemoryBytes: 16 * 1024 ** 3 } });
  assert.equal(engine.getSnapshot().maxMemoryBytes, 0x7fffffff);
});

test("runtime address settings reject partial and out-of-range values", async () => {
  const settings = await loadRuntimeSettings();
  const fallback = 0x80000180;

  assert.equal(settings.parseAddressPreference("0x00400000", fallback), 0x00400000);
  assert.equal(settings.parseAddressPreference("4194304", fallback), 0x00400000);
  assert.equal(settings.parseAddressPreference("123abc", fallback), fallback);
  assert.equal(settings.parseAddressPreference("0x123xyz", fallback), fallback);
  assert.equal(settings.parseAddressPreference("4294967296", fallback), fallback);
  assert.equal(settings.parseAddressPreference("-1", fallback), fallback);
  assert.equal(settings.isValidAddressPreference("0xffffffff"), true);
  assert.equal(settings.isValidAddressPreference("123abc"), false);
});

test("JavaScript engine assembles and executes a representative program", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff } });
  const assembled = engine.assemble(arithmeticProgram, { sourceName: "arithmetic.asm" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  const result = engine.go(100);
  const snapshot = engine.getSnapshot();
  const registers = engine.exportRuntimeState({ includeProgram: false }).registers;
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(registers[10], 12);
  assert.equal(registers[11], 24);
  assert.equal(registers[16], 24);
  assert.equal(registers[3], 42);
  assert.equal(engine.readWord(registers[29] >>> 0), 24);
});

test("Bitmap MMIO configuration commits atomically and participates in backstep and state roundtrip", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 100 } });
  const assembled = engine.assemble(`
.text
main:
  li $t0, 0xffff0020
  li $t1, 0x57424d50
  sw $t1, 0($t0)
  li $t1, 1
  sw $t1, 4($t0)
  li $t1, 3
  sw $t1, 8($t0)
  li $t1, 128
  sw $t1, 12($t0)
  li $t1, 64
  sw $t1, 16($t0)
  li $t1, 2
  sw $t1, 20($t0)
  sw $t1, 24($t0)
  li $t1, 0x10020000
  sw $t1, 28($t0)
  li $t1, 1
  sw $t1, 32($t0)
  nop
`, { sourceName: "bitmap-mmio.asm" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  for (let index = 0; index < 40 && !engine.getBitmapMmioConfig(); index += 1) {
    assert.equal(engine.step().ok, true);
  }
  assert.deepEqual({ ...engine.getBitmapMmioConfig() }, {
    protocolVersion: 1,
    target: 3,
    displayWidth: 128,
    displayHeight: 64,
    unitWidth: 2,
    unitHeight: 2,
    baseAddress: 0x10020000,
    controlAddress: 0xffff0020
  });
  assert.deepEqual(
    { ...engine.getSnapshot().bitmapMmioConfig },
    { ...engine.getBitmapMmioConfig() }
  );

  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.getBitmapMmioConfig(), null);
  assert.equal(engine.step().ok, true);
  assert.equal(engine.getBitmapMmioConfig()?.displayWidth, 128);

  const exported = engine.exportRuntimeState();
  const restored = await createJavaScriptEngine();
  restored.importRuntimeState(exported);
  assert.deepEqual(
    { ...restored.getBitmapMmioConfig() },
    { ...engine.getBitmapMmioConfig() }
  );
});

test("Bitmap MMIO ignores incomplete or unsafe configurations and supports explicit clear", async () => {
  const engine = await createJavaScriptEngine();
  const addresses = engine.getBitmapMmioAddresses();

  engine.writeWord(addresses.version, 1);
  engine.writeWord(addresses.target, 1);
  engine.writeWord(addresses.displayWidth, 64);
  engine.writeWord(addresses.displayHeight, 64);
  engine.writeWord(addresses.unitWidth, 1);
  engine.writeWord(addresses.unitHeight, 1);
  engine.writeWord(addresses.framebuffer, 0x10010000);
  engine.writeWord(addresses.command, 1);
  assert.equal(engine.getBitmapMmioConfig(), null, "missing signature must not commit");

  engine.writeWord(addresses.signature, 0x57424d50);
  engine.writeWord(addresses.framebuffer, addresses.signature);
  engine.writeWord(addresses.command, 1);
  assert.equal(engine.getBitmapMmioConfig(), null, "framebuffer must not overlap the control block");

  engine.writeWord(addresses.framebuffer, 0x10010000);
  engine.writeWord(addresses.command, 1);
  assert.equal(engine.getBitmapMmioConfig()?.baseAddress, 0x10010000);
  engine.writeWord(addresses.command, 2);
  assert.equal(engine.getBitmapMmioConfig(), null);
});

test("JavaScript assembler reports invalid instructions without crashing", async () => {
  const engine = await createJavaScriptEngine();
  const result = engine.assemble(".text\nmain:\n  definitely_not_mips $t0, $t1", { sourceName: "invalid.asm" });
  assert.equal(result.ok, false);
  assert.ok(Array.isArray(result.errors));
  assert.ok(result.errors.length > 0);
});

test("the shipped starter program executes successfully", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = await loadInitialSource();
  const assembled = engine.assemble(source, { sourceName: "starter.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  const result = engine.go(100);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.notEqual(result.exception, true);
});

test("runtime settings update without resetting an assembled program", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 100, maxMemoryBytes: 0x7fffffff }
  });
  const assembled = engine.assemble(arithmeticProgram, { sourceName: "settings.s" });
  assert.equal(assembled.ok, true);
  const stepped = engine.step();
  assert.equal(stepped.ok, true);
  const before = engine.getSnapshot();

  engine.setSettings({ maxBacksteps: 0, maxMemoryBytes: 512 * 1024 * 1024 });
  const after = engine.getSnapshot();
  assert.equal(after.assembled, true);
  assert.equal(after.steps, before.steps);
  assert.equal(after.pc, before.pc);
  assert.equal(after.backstepDepth, 0);
  assert.equal(after.maxMemoryBytes, 512 * 1024 * 1024);
});

test("browser bootstrap and preferences expose no WASM backend", async () => {
  const [bundle, ui, runtimeSettingsSource] = await Promise.all([
    readFile(resolve(projectRoot, "assets/js/startup.mjs"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/19-runtime-settings.js"), "utf8")
  ]);
  assert.doesNotMatch(bundle, /wasm|hybrid/i);
  assert.doesNotMatch(ui, /experimental JS \+ C\+\+|Runtime Engines/);
  assert.doesNotMatch(runtimeSettingsSource, /BACKEND_MODE|sanitizeBackendMode/);
});

test("window titlebar separators render inside the grid edge for Firefox", async () => {
  const css = await readFile(stylesPath, "utf8");
  const titlebarRule = css.match(/\.window-titlebar\s*\{(?<body>[^}]+)\}/)?.groups?.body || "";
  const separatorRule = css.match(/\.window-titlebar::after\s*\{(?<body>[^}]+)\}/)?.groups?.body || "";
  const toolTitlebarRule = css.match(/\.tool-window \.window-titlebar\s*\{(?<body>[^}]+)\}/)?.groups?.body || "";

  assert.match(titlebarRule, /--window-titlebar-separator:\s*var\(--titlebar-line\);/);
  assert.match(titlebarRule, /position:\s*relative;/);
  assert.match(titlebarRule, /border-bottom:\s*1px solid transparent;/);
  assert.match(separatorRule, /bottom:\s*0;/);
  assert.match(separatorRule, /height:\s*1px;/);
  assert.match(separatorRule, /background:\s*var\(--window-titlebar-separator\);/);
  assert.match(toolTitlebarRule, /--window-titlebar-separator:\s*var\(--flat-line\);/);
});

test("opening a window makes it the active mobile panel", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const activateMobilePanel = extractNamedFunction(ui, "activateMobilePanelForEntry");
  const showWindow = extractNamedFunction(ui, "show");

  assert.match(activateMobilePanel, /if \(!isStackedMode\(\) \|\| !entry \|\| isHiddenEntry\(entry\)\) return false;/);
  assert.match(activateMobilePanel, /if \(entry\.kind !== "native" && !isStackedToolEntry\(entry\)\) return false;/);
  assert.match(activateMobilePanel, /mobileActivePanelId = entry\.id;/);
  assert.ok(
    showWindow.indexOf("activateMobilePanelForEntry(entry);") < showWindow.indexOf("scheduleSharedSplitterRefresh();"),
    "show must select the newly opened mobile panel before refreshing the layout"
  );
});

test("Cloud, Settings and other shared dialogs participate in the mobile window system", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const css = await readFile(stylesPath, "utf8");

  assert.match(
    ui,
    /desktop-window window-hidden tool-window dialog-window mobile-panel-window/,
    "shared dialogs must opt into mobile panel selection and tabs"
  );
  assert.match(
    css,
    /\.interaction-dialog \.dialog-window-content \{\s+display: grid;\s+grid-template-rows: minmax\(0, 1fr\) auto auto;/,
    "the input and footer must have rows outside the scrollable body"
  );
  assert.match(
    css,
    /\.dialog-body \{[^}]*align-content: start;[^}]*overflow: auto;/,
    "the shared body must keep short forms packed and scroll long content"
  );
  assert.match(ui, /class="dialog-body">[\s\S]*?data-dialog-role="message"[\s\S]*?data-dialog-role="form"[\s\S]*?<\/div>\s*<div class="dialog-entry" hidden>[\s\S]*?<\/div>\s*<div class="dialog-actions">/);
});

test("mobile window tabs offer close only for closable windows", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const getCloseControl = extractNamedFunction(ui, "getWindowCloseControl");
  const closeMobilePanel = extractNamedFunction(ui, "closeMobilePanelEntry");
  const renderTabs = extractNamedFunction(ui, "renderMobilePanelTabs");

  assert.match(getCloseControl, /querySelector\('\[data-win-action="close"\]'\)/);
  assert.match(getCloseControl, /control\.disabled \|\| control\.hidden \|\| control\.getAttribute\("aria-disabled"\) === "true"/);
  assert.match(closeMobilePanel, /if \(!closeControl\) return false;/);
  assert.match(closeMobilePanel, /closeControl\.click\(\);/);
  assert.match(renderTabs, /tab\.dataset\.closable = isClosable \? "true" : "false";/);
  assert.match(renderTabs, /tab\.addEventListener\("contextmenu", \(event\) => \{/);
  assert.match(renderTabs, /event\.preventDefault\(\);/);
  assert.match(renderTabs, /if \(isClosable\) items\.push\(\{ id: "close"/);
  assert.match(renderTabs, /if \(id === "close"\) closeMobilePanelEntry\(entry\);/);
});

test("repeatedly measuring a fitted dialog keeps its position inside a bordered desktop", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const desktopRect = { left: 10, top: 20 };
  const readWindowMetrics = vm.runInNewContext(`(${extractNamedFunction(ui, "readWindowMetrics")})`, {
    desktop: { clientLeft: 1, clientTop: 1 },
    getDesktopRect: () => desktopRect,
    isStackedMode: () => false
  });
  const win = {
    style: { left: "120px", top: "90px", width: "520px", height: "430px" },
    classList: { contains: (name) => name === "interaction-dialog" },
    offsetHeight: 235,
    getBoundingClientRect() {
      return {
        left: desktopRect.left + 1 + parseFloat(this.style.left),
        top: desktopRect.top + 1 + parseFloat(this.style.top),
        width: 460,
        height: 235
      };
    }
  };
  for (let click = 0; click < 3; click += 1) {
    const metrics = readWindowMetrics({ element: win });
    assert.deepEqual({ ...metrics }, { left: 120, top: 90, width: 460, height: 235 });
    win.style.left = `${metrics.left}px`;
    win.style.top = `${metrics.top}px`;
  }
  win.style.height = "";
  assert.deepEqual({ ...readWindowMetrics({ element: win }) }, { left: 120, top: 90, width: 460, height: 235 });
});

test("manual memory navigation survives both a repaint and new writes until the next assembly", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const data = 0x10010000;
  const heap = 0x10040000;
  const makeControl = () => ({
    listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
    querySelector() { return null; }
  });
  const execute = {
    dataBaseSelect: { ...makeControl(), value: "data" },
    dataNavNext: makeControl(),
    textBody: { ...makeControl(), querySelectorAll: () => [], closest: () => null },
    dataBody: { ...makeControl(), closest: () => null },
    labelsList: {}
  };
  const createExecutePane = vm.runInNewContext(`(${extractNamedFunction(ui, "createExecutePane")})`, {
    DEFAULT_MEMORY_MAP: { dataBase: data, heapBase: heap },
    document: { querySelector: () => null },
    window: { addEventListener() {} },
    HTMLElement: class {},
    escapeHtml: String,
    translateText: String,
    toHex: (value) => value.toString(16)
  });
  const pane = createExecutePane({ execute, root: { querySelector: () => null } });
  const write = (address, runtimeRevision = 1) => pane.render(
    { runtimeRevision, textRows: [], labels: [] },
    { changedDataAddresses: new Set([address]), focusDataAddress: address }
  );
  const pageStart = () => Number(execute.dataBody.innerHTML.match(/data-row-address="(\d+)"/)[1]);

  write(data + 0x240);
  assert.equal(pageStart(), data + 0x200);
  execute.dataBaseSelect.value = "heap";
  execute.dataBaseSelect.listeners.change();
  assert.equal(pageStart(), heap);
  execute.dataNavNext.listeners.click();
  assert.equal(pageStart(), heap + 0x200);
  write(data + 0x480);
  assert.equal(execute.dataBaseSelect.value, "heap");
  assert.equal(pageStart(), heap + 0x200);
  write(heap + 0x210);
  assert.match(execute.dataBody.innerHTML, /updated-cell/);
  write(data + 0x480, 2);
  assert.equal(pageStart(), data + 0x400);
});

test("execution text rows escape untrusted machine-code display values", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const makeControl = () => ({
    listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; }
  });
  const execute = {
    dataBaseSelect: { ...makeControl(), value: "data" },
    dataNavNext: makeControl(),
    dataNavPrev: makeControl(),
    textBody: makeControl(),
    dataBody: makeControl(),
    labelsList: {}
  };
  const createExecutePane = vm.runInNewContext(`(${extractNamedFunction(ui, "createExecutePane")})`, {
    DEFAULT_MEMORY_MAP: { dataBase: 0x10010000, heapBase: 0x10040000, stackBase: 0x7ffffffc, mmioBase: 0xffff0000 },
    document: { querySelector: () => null },
    window: { addEventListener() {}, innerWidth: 1200 },
    HTMLElement: class {},
    escapeHtml: value => String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    })[character]),
    translateText: String,
    toHex: value => `0x${Number(value).toString(16)}`,
    formatProgramAddress: (address, addressHex) => addressHex || `0x${Number(address).toString(16)}`
  });
  const pane = createExecutePane({ execute, root: { querySelector: () => null } });
  pane.render({
    runtimeRevision: 1,
    textRows: [{ address: 0x00400000, addressHex: "0x00400000", code: "<img src=x onerror=alert(1)>", basic: "nop", source: "nop" }],
    labels: [], memoryWords: new Map()
  });

  assert.match(execute.textBody.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(execute.textBody.innerHTML, /<img src=x/);
});

test("mobile titlebars show only close for closable windows", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const css = await readFile(stylesPath, "utf8");
  const registerWindow = extractNamedFunction(ui, "registerWindow");

  assert.match(registerWindow, /const closable = Boolean\(win\.querySelector\('\[data-win-action="close"\]'\)\);/);
  assert.match(registerWindow, /win\.classList\.toggle\("window-closable", closable\);/);
  assert.match(registerWindow, /\bclosable,\s+element: win,/);
  assert.match(css, /\.desktop\.desktop-stacked \.desktop-window \.window-controls \{\s+display: none !important;/);
  assert.match(css, /\.desktop\.desktop-stacked \.desktop-window\.window-closable \.window-controls \{\s+display: flex !important;/);
  assert.match(css, /\.window-closable \.window-controls \[data-win-action="min"\],[\s\S]*?\[data-win-action="max"\] \{\s+display: none !important;/);
  assert.match(css, /\.window-closable \.window-controls \[data-win-action="close"\] \{[\s\S]*?display: inline-flex !important;/);
});

test("mobile bars keep a compact minimum and grow when text needs more room", async () => {
  const css = await readFile(stylesPath, "utf8");

  assert.match(css, /\.mobile-modes \{[\s\S]*?min-height: 42px;[\s\S]*?overflow-x: auto;/);
  assert.doesNotMatch(css, /\.mobile-modes \{[^}]*\s(?:height|max-height): 42px;/);
  assert.match(css, /\[data-mobile-mode\] \.menu-bar,[\s\S]*?min-height: 42px;[\s\S]*?flex-wrap: nowrap;[\s\S]*?overflow-x: auto;/);
  assert.doesNotMatch(css, /\[data-mobile-mode\] \.menu-bar,[^}]*\s(?:height|max-height): 42px;/);
  assert.match(css, /\.menu-bar \{\s+display: flex;\s+flex-wrap: nowrap;[\s\S]*?overflow-x: auto;/);
  assert.match(css, /\.toolbar \{\s+display: flex;\s+flex-wrap: nowrap;[\s\S]*?overflow-x: auto;/);
  assert.match(css, /\.menu-bar \.menu-item \{[\s\S]*?flex: 0 0 auto;[\s\S]*?white-space: nowrap;/);
  assert.match(css, /\.mobile-modes::-webkit-scrollbar,[\s\S]*?\.panel-tabs::-webkit-scrollbar \{\s+display: none;/);
});

test("mobile layout follows the visual viewport while the Android keyboard is open", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const css = await readFile(stylesPath, "utf8");
  const html = await readFile(resolve(projectRoot, "index.html"), "utf8");
  const syncViewport = extractNamedFunction(ui, "syncVisualViewport");
  const scheduleViewport = extractNamedFunction(ui, "scheduleVisualViewportSync");

  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(syncViewport, /window\.visualViewport/);
  assert.match(syncViewport, /--visual-viewport-height/);
  assert.match(syncViewport, /keyboardInset >= 96/);
  assert.match(syncViewport, /mobile-keyboard-visible/);
  assert.match(syncViewport, /scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/);
  assert.match(scheduleViewport, /requestAnimationFrame\(\(\) => syncVisualViewport\(true\)\)/);
  assert.match(ui, /window\.visualViewport\?\.addEventListener\("resize", scheduleVisualViewportSync\)/);
  assert.match(ui, /window\.visualViewport\?\.addEventListener\("scroll", scheduleVisualViewportSync\)/);
  assert.match(css, /\.shell \{\s+height: var\(--visual-viewport-height, 100dvh\);/);
  assert.match(
    css,
    /html\.mobile-keyboard-visible \.mobile-modes,[\s\S]*?html\.mobile-keyboard-visible \.panel-tabs \{\s+display: none !important;/,
    "non-essential mobile chrome should collapse while typing"
  );
});

test("desktop toolbar stays on one row and sheds file actions when constrained", async () => {
  const [css, { WebMarsLayoutConfig }] = await Promise.all([
    readFile(stylesPath, "utf8"),
    loadScripts(["assets/js/app-modules/05-layout-config.js"])
  ]);
  const { STACKED_BREAKPOINT_PX, STACKED_MAX_WIDTH_PX } = WebMarsLayoutConfig;

  assert.match(css, /\.toolbar \{\s+padding: 4px 5px;[\s\S]*?flex-wrap: nowrap;[\s\S]*?overflow-x: hidden;[\s\S]*?overflow-y: hidden;/);
  const desktopRule = css.match(/@media \(min-width: (\d+)px\) and \(max-width: 1400px\) \{\s+\.toolbar-file-group \{ display: none; \}/);
  assert.equal(Number(desktopRule?.[1]), STACKED_BREAKPOINT_PX);
  assert.ok(css.includes(`@media (max-width: ${STACKED_MAX_WIDTH_PX}px) {`));
  assert.match(css, /@media \(max-width: 1250px\) \{\s+\.toolbar-speed-group \{[\s\S]*?flex: 1 1 190px;[\s\S]*?grid-template-columns: minmax\(150px, 1fr\);[\s\S]*?min-width: 150px;/);
  assert.doesNotMatch(css, /\.toolbar-speed-group \{ min-width: 100%;/);
  assert.doesNotMatch(css, /\.toolbar-benchmark-group \{ min-width: 100%; width: 100%; \}/);
});

test("toolbar icons retain their deployment base and build version when loaded as files", async () => {
  const properties = new Map();
  const favicon = new Map();
  const buttons = new Map(["btn-open", "btn-assemble"].map(id => [
    id, { style: { setProperty(name, value) { properties.set(id, [name, value]); } } }
  ]));
  const document = {
    baseURI: "https://example.org/mips/",
    documentElement: { classList: { add() {} } },
    getElementById(id) {
      return id === "webmars-favicon" ? { setAttribute: favicon.set.bind(favicon) } : buttons.get(id);
    }
  };
  const { applyStartupIcons, WebMarsAppVersion } = await loadScripts([
    "assets/js/app-version.js",
    "assets/js/app-modules/10-ui.js"
  ], { document, URL });
  const image = await readFile(resolve(projectRoot, "assets/images/Assemble16.png"));
  const packaged = "data:image/png;base64," + image.toString("base64");
  applyStartupIcons({ "assets/images/Assemble16.png": packaged });

  const [, open] = properties.get("btn-open");
  const openUrl = new URL(JSON.parse(open.slice(4, -1)));
  assert.equal(openUrl.pathname, "/mips/assets/images/Open16.png");
  assert.equal(openUrl.searchParams.get("v"), WebMarsAppVersion.version);
  assert.equal(openUrl.searchParams.get("b"), WebMarsAppVersion.build);
  assert.deepEqual(properties.get("btn-assemble"), ["--toolbar-icon", 'url("' + packaged + '")']);
  assert.equal(new URL(favicon.get("href")).pathname, "/mips/assets/images/favicon.ico");
});

test("large visual tools use vertical, full-width layouts in mobile mode", async () => {
  const [bht, bitmapTerminal, floatRepresentation, memoryReference, mipsXray] = await Promise.all([
    readFile(resolve(projectRoot, "tools/bht-simulator.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/bitmap-terminal-tool.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/float-representation.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/memory-reference-visualization.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/mips-xray.js"), "utf8")
  ]);

  assert.match(bht, /\.desktop-stacked \.bht-main \{[\s\S]*?grid-template-columns:minmax\(0, 1fr\);[\s\S]*?grid-template-rows:auto minmax\(150px, 1fr\);/);
  assert.match(bht, /\.desktop-stacked \.bht-table-wrap \{ width:100%; \}/);

  assert.match(bitmapTerminal, /\.desktop-stacked \.bt-main \{[\s\S]*?grid-template-columns:minmax\(0, 1fr\);[\s\S]*?grid-template-rows:auto minmax\(150px, 1fr\);/);
  assert.match(bitmapTerminal, /\.desktop-stacked \.bt-controls \{[\s\S]*?grid-template-columns:repeat\(2, minmax\(0, 1fr\)\);/);

  assert.match(floatRepresentation, /\.desktop-stacked \.float-tool h2 \{ font-size:21px;/);
  assert.match(floatRepresentation, /\.desktop-stacked \.float-bin-row \{[\s\S]*?grid-template-columns:36px 82px minmax\(0, 1fr\);/);
  assert.match(floatRepresentation, /\.desktop-stacked \.float-dec-row \{[\s\S]*?grid-template-columns:minmax\(0, 1fr\);/);

  assert.match(memoryReference, /\.desktop-stacked \.mv-main \{[\s\S]*?grid-template-columns:minmax\(0, 1fr\);[\s\S]*?grid-template-rows:auto minmax\(150px, 1fr\);/);
  assert.match(memoryReference, /\.desktop-stacked \.mv-canvas-wrap \{[\s\S]*?width:100%;/);

  assert.match(mipsXray, /\.desktop-stacked \.xray-main \{[\s\S]*?grid-template-columns:minmax\(0, 1fr\);[\s\S]*?grid-template-rows:auto minmax\(160px, 1fr\);/);
  assert.match(mipsXray, /\.desktop-stacked \.xray-side \{[\s\S]*?order:1;/);
  assert.match(mipsXray, /\.desktop-stacked \.xray-image-wrap \{[\s\S]*?order:2;[\s\S]*?width:100%;/);
});

test("assembly state belongs to the Control toolbar instead of Run speed", async () => {
  const ui = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const css = await readFile(stylesPath, "utf8");
  const runGroupStart = ui.indexOf('<div class="toolbar-group toolbar-run-group">');
  const speedGroupStart = ui.indexOf('<div class="toolbar-group toolbar-speed-group">');
  const benchmarkGroupStart = ui.indexOf('<div class="toolbar-group toolbar-benchmark-group');
  const runGroup = ui.slice(runGroupStart, speedGroupStart);
  const speedGroup = ui.slice(speedGroupStart, benchmarkGroupStart);

  assert.ok(runGroupStart >= 0 && speedGroupStart > runGroupStart && benchmarkGroupStart > speedGroupStart);
  assert.match(runGroup, /id="assembly-status"/);
  assert.doesNotMatch(speedGroup, /id="assembly-status"/);
  assert.match(speedGroup, /id="run-speed-label"/);
  assert.match(speedGroup, /id="run-speed-slider"/);
  assert.match(speedGroup, /id="run-speed-select-mobile"/);
  assert.match(css, /\.toolbar-speed-group \{\s+display: inline-grid;\s+grid-template-columns: auto minmax\(188px, 210px\);/);
});

test("editor font preferences reach the visible overlay without a reload", async () => {
  const [css, editorSource, runtimeSource] = await Promise.all([
    readFile(stylesPath, "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/10-ui-editor.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8")
  ]);

  // The text area is transparent, so the overlay and gutter own the visible
  // metrics. Applying the preference must refresh them in the same turn.
  assert.match(css, /#source-editor \{[^}]*color: transparent;/);
  const applyUiPreferences = runtimeSource.match(
    /function applyUiPreferences\(nextPreferences\) \{(?<body>[\s\S]*?)\n\}/
  )?.groups?.body || "";
  assert.match(applyUiPreferences, /refs\.editor\.style\.fontSize = `\$\{editorFontSize\}px`;/);
  assert.match(applyUiPreferences, /refs\.editor\.style\.lineHeight = `\$\{editorLineHeight\}`;/);
  assert.ok(
    applyUiPreferences.indexOf("editor.refreshStatus();")
      > applyUiPreferences.indexOf("refs.editor.style.lineHeight"),
    "applyUiPreferences must refresh the editor after applying the new metrics"
  );

  // refreshStatus has to be the public entry point that redraws decorations.
  const refreshStatus = editorSource.match(/refreshStatus\(\) \{(?<body>[^}]*)\}/)?.groups?.body || "";
  assert.match(refreshStatus, /updateStatus\(\);/);
  const sourceText = ".text\nnop\nnop";
  const redraws = [];
  vm.runInNewContext(`
    ${extractNamedFunction(editorSource, "editorLineMetrics")}
    ${extractNamedFunction(editorSource, "updateStatus")}
    updateStatus();
  `, {
    editor: { value: sourceText, selectionStart: 6 },
    status: { lines: {}, caret: {} },
    translateText: (message) => message,
    updateEditorDecorations: (...args) => redraws.push(args)
  });
  assert.deepEqual(redraws, [[sourceText, 3]]);

  // The gutter has to be measured with the editor font, not fixed-width digits.
  const decorations = extractNamedFunction(editorSource, "updateEditorDecorations");
  assert.match(decorations, /measureEditorTextWidth\(lastLineLabel\)/);
  assert.doesNotMatch(decorations, /12 \+ digits \* 8/);
  assert.match(editorSource, /function measureEditorTextWidth\(sample\) \{[\s\S]*?measureText\(String\(sample \?\? ""\)\)\.width;/);
});

test("the browser installs one workspace persistence lifecycle", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");

  assert.equal(
    (runtimeSource.match(/\ninstallWorkspacePersistenceEvents\(\{/g) || []).length,
    1
  );
  assert.doesNotMatch(runtimeSource, /window\.addEventListener\("beforeunload"/);
  assert.doesNotMatch(runtimeSource, /window\.onbeforeunload\s*=/);
});

test("local saves stay local and reload persistence flushes the active project", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const saveFileStart = runtimeSource.indexOf("\n  saveFile() {");
  const saveProjectStart = runtimeSource.indexOf("\n  async saveProjectWorkspace()", saveFileStart);
  const saveCommandsEnd = runtimeSource.indexOf("\n  saveFileAs()", saveProjectStart);

  assert.ok(saveFileStart >= 0 && saveProjectStart > saveFileStart && saveCommandsEnd > saveProjectStart);
  assert.doesNotMatch(runtimeSource.slice(saveFileStart, saveCommandsEnd), /saveActiveProjectToCloud|ensureCloudAuthenticated/);
  assert.doesNotMatch(runtimeSource, /\nvoid refreshCloudSession\(\{ silent: true \}\);/);
  assert.doesNotMatch(runtimeSource, /promptStartupRecoveryChoiceIfNeeded|STARTUP_RECOVERY_SKIP_SESSION_KEY/);
  assert.match(runtimeSource, /function flushPendingLocalPersistence\(snapshot\)/);
  assert.match(runtimeSource, /persistProjectNow\(\{ syncFromEditor: true \}\);/);
});

test("project persistence rolls back when localStorage rejects either transactional write", async () => {
  function runFailure(failingKey) {
    const values = new Map([
      [PROJECT_STORAGE_KEY, JSON.stringify({ name: "old-project" })],
      [PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify({ projects: [{ name: "old-project" }] })]
    ]);
    const localStorage = {
      getItem(key) {
        return values.get(String(key)) ?? null;
      },
      setItem(key, value) {
        if (String(key) === failingKey) {
          throw new DOMException("quota", "QuotaExceededError");
        }
        values.set(String(key), String(value));
      },
      removeItem(key) {
        values.delete(String(key));
      }
    };
    const persistence = createProjectStorage({ getStorage: () => localStorage, getRepository: () => null });
    const result = persistence.saveProjectAndLibraryData({ name: "new-project" }, { projects: [{ name: "new-project" }] });
    return { result, values };
  }

  const firstWriteFailure = runFailure(PROJECT_LIBRARY_STORAGE_KEY);
  assert.equal(firstWriteFailure.result, false);
  assert.deepEqual(JSON.parse(firstWriteFailure.values.get(PROJECT_STORAGE_KEY)), { name: "old-project" });
  assert.deepEqual(JSON.parse(firstWriteFailure.values.get(PROJECT_LIBRARY_STORAGE_KEY)), { projects: [{ name: "old-project" }] });

  const secondWriteFailure = runFailure(PROJECT_STORAGE_KEY);
  assert.equal(secondWriteFailure.result, false);
  assert.deepEqual(JSON.parse(secondWriteFailure.values.get(PROJECT_STORAGE_KEY)), { name: "old-project" });
  assert.deepEqual(JSON.parse(secondWriteFailure.values.get(PROJECT_LIBRARY_STORAGE_KEY)), { projects: [{ name: "old-project" }] });
});

test("project mutations and state slots only report success after persistence succeeds", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");

  assert.match(runtimeSource, /if \(!saveProjectLibraryData\(candidateLibrary\)\) return null;/);
  assert.match(runtimeSource, /if \(!saveProjectAndLibraryData\(normalizedProject, candidateLibrary\)\) return null;/);
  assert.match(runtimeSource, /if \(!saveProjectAndLibraryData\(candidateActiveProject, candidateLibrary\)\) \{\s*restoreProjectStorageValue\(PROJECT_TRASH_STORAGE_KEY, previousTrash\);\s*return false;/);
  assert.match(runtimeSource, /if \(!saveProjectAndLibraryData\(nextProjectState, candidateLibrary\)\) return false;/);
  assert.match(runtimeSource, /if \(!persistProjectNow\(\{ syncFromEditor: false \}\)\) \{\s*projectState = previousProjectState;\s*return null;/);
  assert.match(runtimeSource, /if \(!persistProjectNow\(\{ syncFromEditor: true \}\)\) \{\s*projectState = previousProjectState;\s*postMarsMessage\("\[error\] Failed to save to browser storage\."\);\s*return;\s*\}\s*postMarsMessage\("State stored in slot \{slot\}\."/);
});

test("rename, delete, close and editor sync commit storage before publishing state", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const renameStart = runtimeSource.indexOf("async function handleProjectTreeRenameAction()");
  const renameEnd = runtimeSource.indexOf("async function handleProjectTreeDeleteAction()", renameStart);
  const renameSource = runtimeSource.slice(renameStart, renameEnd);
  const closeSource = extractNamedFunction(runtimeSource, "closeProjectWorkspace");
  const syncSource = extractNamedFunction(runtimeSource, "syncProjectFromEditor");

  assert.match(renameSource, /const replaced = replaceProjectInLibrary\(/);
  assert.doesNotMatch(renameSource, /saveProjectData\(projectState\)|persistProjectStorageFromLibrary\(nextRootPath\)/);
  assert.ok(
    closeSource.indexOf("saveProjectAndLibraryData(nextProjectState, candidateLibrary)")
      < closeSource.indexOf("projectState = nextProjectState"),
    "close must persist before replacing projectState"
  );
  assert.match(syncSource, /const upserted = upsertProjectInLibrary\(nextProjectState, \{ makeActive: true \}\);/);
  assert.match(syncSource, /if \(!upserted\) return false;\s*projectState = nextProjectState;/);
  assert.match(
    runtimeSource,
    /if \(!persistProjectStorageFromLibrary\(projectLibraryState\?\.activeRootPath \|\| ""\)\) \{\s*postMarsMessage\("\[error\] Failed to save to browser storage\."\);\s*return;\s*\}/
  );
});

test("editor synchronization keeps the previous project state when library persistence fails", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const syncSource = extractNamedFunction(runtimeSource, "syncProjectFromEditor");
  const sandbox = {
    projectIsOpen: () => true,
    renderProjectTree: () => {},
    collectProjectFilesFromEditor: () => [{ id: "new", path: "src/new.s", source: "new" }],
    getProjectTreePathSignature: () => "changed",
    resolveProjectOwnedEditorActiveFile: (files) => files[0],
    normalizeProjectRootKey: (value) => String(value || ""),
    normalizeProjectData: (value) => ({ ...value }),
    upsertProjectInLibrary: () => null,
    editor: {
      getActiveFile: () => ({ id: "new", name: "src/new.s" })
    },
    lastProjectTreeActivePath: "",
    lastProjectTreePathSignature: ""
  };
  vm.runInNewContext(
    `let projectState = { rootPath: "demo.p", files: [{ id: "old", path: "src/old.s", source: "old" }], activeFileId: "old", updatedAt: 1 };
${syncSource}
globalThis.before = JSON.stringify(projectState);
globalThis.result = syncProjectFromEditor(true);
globalThis.after = JSON.stringify(projectState);`,
    sandbox
  );

  assert.equal(sandbox.result, false);
  assert.equal(sandbox.after, sandbox.before);
});

test("Mini-C compilation reuses loaded libraries, reads current buffers and skips stale requests", async () => {
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/17-mini-c-interface.js",
    "assets/js/app-modules/19-mini-c-workspace.js"
  ]);
  const reads = [];
  const outcomes = [];
  let finishManifest;
  const manifestReady = new Promise(resolve => { finishManifest = resolve; });
  let compilations = 0;
  const miniC = WebMarsModules.miniCWorkspace.createMiniCWorkspace({
    compiler: {
      deriveGeneratedAsmName: WebMarsModules.miniCInterface.deriveGeneratedAsmName,
      async load() {
        return {
          compile(source, options) {
            compilations += 1;
            const { includeResolver, useLibrarySources, subset } = options;
            assert.equal(includeResolver({
              kind: "file", target: "helper.h", fromSourceName: options.sourceName
            }).source, "unsaved helper");
            assert.equal(includeResolver({ kind: "lib", target: "string.h" }).source, "project string");
            const native = subset === "C1-NATIVE";
            assert.equal(useLibrarySources.string.source, native ? "native string" : "global string");
            assert.equal(useLibrarySources.string.sourceName, native ? "<libs/compat/string_native.h>" : "<libs/string.c0>");
            assert.equal(source, "active source");
            return { ok: true, asm: "nop" };
          }
        };
      }
    },
    async loadText(path) {
      reads.push(path);
      if (path.endsWith("/manifest.json")) {
        await manifestReady;
        return JSON.stringify({ libraries: ["libs/string.c0", { name: "string_native", path: "compat/string_native.h" }] });
      }
      if (path.endsWith("/compat/string_native.h")) return "native string";
      return "global string";
    },
    getProjectFiles: () => [{ path: "src/helper.h", source: "saved helper" }, { path: "lib/string.h", source: "project string" }],
    getEditorFiles: () => [{ name: "src/helper.h", source: "unsaved helper" }],
    normalizeProjectPath: path => path,
    translateText: value => value,
    translateDiagnosticMessage: value => value,
    measureCompile: operation => operation(),
    reportOutcome: (ok) => outcomes.push(ok)
  });
  const active = { name: "src/main.c0" };
  const preload = miniC.ensureMiniCGlobalLibrariesLoaded();
  const stale = miniC.buildMiniCOutput(active, "stale source", {}, { isCurrent: () => false });
  const latest = miniC.buildMiniCOutput(active, "active source", { miniCSubset: "C1_NATIVE" });
  finishManifest();
  assert.equal(await stale, null);
  assert.equal((await latest).asm, "nop");
  await preload;
  assert.equal(miniC.resolveMiniCGlobalLibrarySource(["STRING_NATIVE"]), "native string");
  const strict = await miniC.buildMiniCOutput(active, "active source", { miniCSubset: "C0-S4-" });
  assert.equal(strict.subset, "C0-S4");
  assert.equal(strict.generatedAsmName, "main.generated.s");
  assert.equal(strict.asm, "nop");
  assert.equal(compilations, 2);
  assert.deepEqual(outcomes, [true, true]);
  assert.deepEqual(reads, ["./libs/manifest.json", "./libs/string.c0", "./libs/compat/string_native.h"]);
});

test("the Mini-C command publishes output from its latest request", async () => {
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  assert.match(runtimeSource, /let miniCCompileRequestId = 0;/);
  assert.match(runtimeSource, /const compileRequestId = \+\+miniCCompileRequestId;/);
  assert.match(
    runtimeSource,
    /const isCurrent = \(\) => compileRequestId === miniCCompileRequestId[\s\S]*?if \(!output \|\| !isCurrent\(\)\) return;[\s\S]*?miniCCompilerState\.lastSourceName = output\.sourceName;/
  );
  assert.match(
    runtimeSource,
    /catch \(error\) \{\s*if \(compileRequestId !== miniCCompileRequestId\) return;/
  );
});

test("mobile inputs expose semantic keyboards across the app and tools", async () => {
  const uiSource = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const runtimeSource = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const bitmapTerminalSource = await readFile(resolve(projectRoot, "tools/bitmap-terminal-tool.js"), "utf8");
  const floatRepresentationSource = await readFile(resolve(projectRoot, "tools/float-representation.js"), "utf8");
  const keyboardDisplaySource = await readFile(resolve(projectRoot, "tools/keyboard-display-mmio.js"), "utf8");

  assert.match(uiSource, /id="source-editor"[^>]*inputmode="text"[^>]*enterkeyhint="enter"/);
  assert.match(uiSource, /id="run-input-field"[^>]*inputmode="text"[^>]*enterkeyhint="send"/);
  assert.match(uiSource, /inputmode="\$\{escapeHtml\(inputMode\)\}"/);
  assert.match(uiSource, /enterkeyhint="\$\{escapeHtml\(enterKeyHint\)\}"/);
  assert.match(uiSource, /inputNode\.inputMode = active\.inputMode \|\| "text";/);
  assert.match(runtimeSource, /name: "email"[\s\S]*?inputMode: "email"[\s\S]*?autocomplete: "email"/);
  assert.match(runtimeSource, /name: "cloudApiBase"[\s\S]*?inputMode: "url"/);
  assert.match(bitmapTerminalSource, /data-bt="kb-input"[^>]*inputmode="text"[^>]*enterkeyhint="send"/);
  assert.match(floatRepresentationSource, /data-fr="sign"[^>]*inputmode="numeric"/);
  assert.match(floatRepresentationSource, /data-fr="dec"[^>]*inputmode="decimal"/);
  assert.match(keyboardDisplaySource, /data-kd="keyboard"[^>]*inputmode="text"[^>]*enterkeyhint="send"/);
});

test("mobile scrolling is contained and disables document pull-to-refresh", async () => {
  const css = await readFile(stylesPath, "utf8");

  assert.match(css, /html, body \{\s*overflow: hidden;\s*overscroll-behavior: none;/);
  assert.match(css, /\.window-content,[\s\S]*?textarea \{\s*overscroll-behavior: contain;/);
  assert.doesNotMatch(css, /overscroll-behavior: auto;/);
});

test("Registers owns its scroll area when the mobile viewport becomes short", async () => {
  const css = await readFile(stylesPath, "utf8");

  assert.match(
    css,
    /#window-registers \.subtab-panel\.active \{\s*display: grid;\s*grid-template-rows: minmax\(0, 1fr\);\s*min-height: 0;\s*overflow: hidden;/
  );
  assert.match(
    css,
    /#window-registers \.register-body \{[\s\S]*?overflow: auto;[\s\S]*?overscroll-behavior: contain;[\s\S]*?touch-action: pan-x pan-y;/
  );
  assert.match(
    css,
    /\.desktop\.desktop-stacked #window-registers \.window-content \{\s*touch-action: pan-x pan-y;/
  );
});

// An unrecognised directive must be rejected, not silently skipped: a typo like
// `.wrod` would otherwise assemble into a program with missing data. This was a
// surviving mutant in docs/mutation-report.md before the test existed.
test("the assembler rejects directives it does not recognise", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });

  const rejected = engine.assemble(`
.data
value: .wrod 42
.text
main:
  li $v0, 10
  syscall
`, { sourceName: "unknown-directive.s" });
  assert.equal(rejected.ok, false, "an unknown directive must fail assembly");
  const diagnostics = (rejected.errors || []).map((entry) => entry.message).join(" | ");
  assert.match(diagnostics, /\.wrod/, "the diagnostic must name the offending directive");
  assert.equal(rejected.errors[0].line, 3, "the diagnostic must point at the offending line");

  // The same program with the directive spelled correctly still assembles, so
  // the check rejects the typo rather than the surrounding syntax.
  const accepted = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(accepted.assemble(`
.data
value: .word 42
.text
main:
  li $v0, 10
  syscall
`, { sourceName: "known-directive.s" }).ok, true);
});
