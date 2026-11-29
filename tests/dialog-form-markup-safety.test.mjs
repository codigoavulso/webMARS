import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { resolve } from "node:path";
import { projectRoot } from "./helpers/engines.mjs";

test("dialog section class names are escaped before HTML insertion", async () => {
  const source = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const start = source.indexOf("  function renderForm(activeDialog)");
  const end = source.indexOf("  function collectFormValues()", start);
  assert.notEqual(start, -1, "dialog form renderer should exist");
  assert.notEqual(end, -1, "dialog form value collector should follow the renderer");

  const renderer = source.slice(start, end);
  assert.match(renderer, /const sectionClassName = String\(section\?\.className \|\| ""\)\.trim\(\);/);
  assert.match(renderer, /<section class="\$\{escapeHtml\(sectionClasses\)\}">/);
});
