import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../tools/tty-ansi-terminal.js", import.meta.url), "utf8");
const limit = Number(source.match(/const MAX_CSI_SEQUENCE_BYTES = (\d+);/)?.[1]);
const cellStart = source.indexOf("  function createCell()");
const cellEnd = source.indexOf("\n\n  // Pointer motion is lossy", cellStart);
const coreStart = source.indexOf("      function cloneCell(");
const coreEnd = source.indexOf("\n      function updateMetrics()", coreStart);
assert.ok(Number.isSafeInteger(limit) && limit > 0, "CSI sequence limit must be explicit");
assert.ok(cellStart >= 0 && cellEnd > cellStart, "TTY cell factory must remain available for focused tests");
assert.ok(coreStart >= 0 && coreEnd > coreStart, "TTY terminal core must remain available for focused tests");

function createTerminal() {
  const context = vm.createContext({});
  vm.runInContext(`
    const MAX_CSI_SEQUENCE_BYTES = ${limit};
    const TERMINAL_GEOMETRY = { columns: 80, rows: 25 };
    const DEC_SPECIAL_GRAPHICS = Object.freeze({});
    const CP437_BOX_DRAWING = Object.freeze({});
    const encodingSelect = { value: "ansi" };
    const mouseMotionCoalescer = { reset() {} };
    const activeMousePointers = new Map();
    const history = { ensure() { return null; } };
    let terminalState = null;
    let savedCursor = { row: 0, col: 0 };
    let activeHistoryStep = null;
    let suppressHistory = true;
    let dirtyAll = false;
    let dirty = new Set();
    let inputQueue = [];
    let observerReadCount = 0;
    let observerWriteCount = 0;
    let snapshotReadCount = 0;
    let snapshotWriteCount = 0;
    let polledTxCount = 0;
    let crlfTranslationEnabled = false;
    function getSnapshotStep() { return 0; }
    function captureMmioState() { return {}; }
    function scheduleRender() {}
    ${source.slice(cellStart, cellEnd)}
    ${source.slice(coreStart, coreEnd)}
    resetTerminalState();
    globalThis.feed = text => String(text).split("").forEach(character => processTerminalByte(character.charCodeAt(0)));
    globalThis.readTerminal = () => cloneTerminalState(terminalState);
  `, context);
  return context;
}

test("an unterminated oversized CSI sequence is discarded without growing terminal history state", () => {
  const terminal = createTerminal();
  terminal.feed("\x1b[" + "1".repeat(limit * 100));
  let state = terminal.readTerminal();
  assert.equal(state.parserState, "csi-discard");
  assert.equal(state.csiBuffer.length, 0);

  terminal.feed("mZ");
  state = terminal.readTerminal();
  assert.equal(state.parserState, "normal");
  assert.equal(state.csiBuffer, "");
  assert.equal(state.cells[0].ch, "Z", "bytes after the discarded CSI terminator remain visible");
});

test("ESC cancels an incomplete CSI before starting the next escape sequence", () => {
  const terminal = createTerminal();
  terminal.feed("\x1b[1\x1b[31mZ");
  const state = terminal.readTerminal();

  assert.equal(state.parserState, "normal");
  assert.equal(state.csiBuffer, "");
  assert.equal(state.currentFg, 1, "the CSI after ESC must be parsed independently");
  assert.equal(state.currentBold, false, "parameters from the cancelled CSI must be discarded");
  assert.equal(state.cells[0].ch, "Z");
});
