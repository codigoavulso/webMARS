import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";

const generator = await readFile(resolve(import.meta.dirname, "../scripts/generate-locales.mjs"), "utf8");

function extractFunction(name) {
  const match = generator.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?^\\}`, "m"));
  assert.ok(match, `expected ${name} in the locale generator`);
  return match[0];
}

function createContext(translate) {
  const context = vm.createContext({
    shouldTranslate: value => String(value).trim().length > 0,
    translateMany: async values => values.map((value, index) => translate(value, index))
  });
  const functions = [
    "tokenizeHtml", "escapeHtmlText", "translateHtml", "assemblyCommentStart",
    "commentSegments", "sanitizeCommentTranslation", "translateExampleSource"
  ];
  vm.runInContext(functions.map(extractFunction).join("\n"), context);
  return context;
}

test("translated HTML text cannot introduce markup", async () => {
  const context = createContext(() => "<script>alert(1)</script>&");
  const html = await context.translateHtml("<html lang=\"en\"><body><p>Original text</p></body></html>", {
    translate: "pt", id: "pt", rtl: false
  });
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;&amp;/);
  assert.doesNotMatch(html, /<script>alert/);
});

test("translated single-line assembly comments cannot create instructions", async () => {
  const context = createContext(() => "\naddiu $v0, $zero, 99");
  const source = "# Original comment\nnop\n";
  const output = await context.translateExampleSource(source, ".asm", { translate: "pt" });
  assert.equal(output.split("\n").length, source.split("\n").length);
  assert.match(output, /^# .*addiu \$v0/m);
  assert.doesNotMatch(output, /^\s*addiu \$v0/m);
});

test("C comment translation stays within comments and ignores comment markers in strings", async () => {
  const context = createContext(text => text.includes("Block")
    ? `translated ${text} */\nreturn 99;` : `translated ${text}`);
  const source = 'const char *url = "https://example.test"; // Original comment\n/* Block comment */\n';
  const output = await context.translateExampleSource(source, ".c", { translate: "pt" });
  assert.match(output, /"https:\/\/example\.test"/);
  assert.equal((output.match(/\*\//g) || []).length, 1, "translated block-comment text must not close the comment early");
  assert.match(output, /return 99;\*\//);
});
