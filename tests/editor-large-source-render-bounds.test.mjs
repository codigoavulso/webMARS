import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const editorSource = await readFile(new URL("../assets/js/app-modules/10-ui-editor.js", import.meta.url), "utf8");
const styleSource = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");
const characterLimit = editorSource.match(/    const MAX_EDITOR_DECORATION_CHARACTERS = [^;]+;/)?.[0];
const lineLimit = editorSource.match(/    const MAX_EDITOR_DECORATION_LINES = [^;]+;/)?.[0];
const metricsHelper = editorSource.match(/    function editorLineMetrics\(source, offset = source\.length\) \{[\s\S]*?\n    \}/)?.[0];
const plainTextHelper = editorSource.match(/    function usesPlainTextEditor\(source, lineCount\) \{[\s\S]*?\n    \}/)?.[0];

assert.ok(characterLimit && lineLimit && metricsHelper && plainTextHelper,
  "large-source rendering bounds are explicit and testable");

test("large editor documents use bounded decorations and allocation-light line metrics", () => {
  const context = vm.createContext({});
  vm.runInContext(`
    ${characterLimit}
    ${lineLimit}
    ${metricsHelper}
    ${plainTextHelper}
    globalThis.measure = editorLineMetrics;
    globalThis.plain = usesPlainTextEditor;
  `, context);

  const newlineHeavySource = "\n".repeat(100_000);
  const metrics = JSON.parse(JSON.stringify(context.measure(newlineHeavySource, 50_000)));
  assert.deepEqual(metrics, { lineCount: 100_001, line: 50_001, column: 1, lineStart: 50_000 });
  assert.equal(context.plain(newlineHeavySource, metrics.lineCount), true);
  assert.equal(context.plain("x".repeat(256 * 1024 + 1), 1), true);
  assert.equal(context.plain("nop\n", 2), false);

  const decorations = editorSource.match(/    function updateEditorDecorations\(text, lineCount\) \{[\s\S]*?\n    \}/)?.[0];
  const status = editorSource.match(/    function updateStatus\(\) \{[\s\S]*?\n    \}/)?.[0];
  const caretMove = editorSource.match(/    function moveEditorCaret\(key, repetitions = 1, extend = false\) \{[\s\S]*?\n    \}/)?.[0];
  const rectangle = editorSource.match(/    function rectangularRanges\(source, start, end\) \{[\s\S]*?\n    \}/)?.[0];
  assert.match(decorations || "", /usesPlainTextEditor\(safeText, totalLines\)/);
  assert.match(decorations || "", /editorHighlight\.textContent = ""/);
  assert.doesNotMatch(decorations || "", /safeText\.split\("\\n"\)/);
  assert.match(status || "", /editorLineMetrics\(text, editor\.selectionStart \?\? text\.length\)/);
  assert.doesNotMatch(status || "", /text\.split\("\\n"\)/);
  assert.ok(caretMove, "vertical caret movement is available for focused behavior checks");
  assert.doesNotMatch(caretMove, /source\.split\("\\n"\)/);
  assert.doesNotMatch(rectangle || "", /source\.split\("\\n"\)/);
  assert.match(styleSource, /\.editor-surface\.editor-plain-text-mode #source-editor \{ color: var\(--text\); \}/);

  function moveCaret(source, offset, key, repetitions = 1) {
    const editor = {
      value: source,
      selectionStart: offset,
      selectionEnd: offset,
      setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
    };
    const movementContext = vm.createContext({ editor });
    vm.runInContext(`${caretMove}\nglobalThis.moveCaret = moveEditorCaret;`, movementContext);
    movementContext.moveCaret(key, repetitions);
    return editor.selectionStart;
  }
  const source = "abc\ndefg\nz";
  assert.equal(moveCaret(source, 7, "ArrowUp"), 3);
  assert.equal(moveCaret(source, 2, "ArrowDown"), 6);
  assert.equal(moveCaret(source, 1, "ArrowUp", 5), 1);
  assert.equal(moveCaret(source, source.length, "ArrowDown", 5), source.length);
});
