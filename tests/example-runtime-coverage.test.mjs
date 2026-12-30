import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { loadExampleCatalog, loadScripts, projectRoot } from "./helpers/engines.mjs";

const read = path => readFile(resolve(projectRoot, path), "utf8");
const manifest = JSON.parse(await read("examples/examples.json"));

function messages(source) {
  return Array.from(source.matchAll(/\bPM_TEXT\(\s*"((?:\\.|[^"\\])*)"\s*\)/g), match => match[1]);
}

test.skip("the example picker delivers every marked ParkMgr message and the Piano title in each supported language", async () => {
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/00-mips-assembly.js"]);
  const { stripComment } = WebMarsModules.createMipsAssembly({});
  const sources = new Map();
  for (const file of manifest.examples.find(entry => entry.id === "parkmgr").files) {
    sources.set(file.path, messages(await read("examples/" + file.path)));
  }
  const keys = [...new Set([...sources.values()].flat())].sort();
  assert.ok(keys.includes("Guardar antes de sair?"));
  for (const language of manifest.languages) {
    const strings = JSON.parse(await read(`examples/${language}/runtime-strings.json`));
    if (language !== "pt") assert.deepEqual(Object.keys(strings.parkmgr).sort(), keys, language);
    const catalog = await loadExampleCatalog({
      stripComment,
      getLanguage: () => language,
      getFallbackLanguage: () => "en",
      getAvailableLanguages: () => manifest.languages,
      loadStartupTextResource: read,
      loadTextResource: read
    });
    await catalog.ready;
    const park = await catalog.load(catalog.findById("parkmgr"));
    assert.equal(park.language, language);
    for (const file of park.files) {
      const expected = sources.get(file.logicalPath).map(key => strings.parkmgr[key] ?? key);
      // ParkMgr's byte-addressed DOS display needs one printable ASCII byte per cell.
      for (const text of expected) assert.match(text, /^[ -~]+$/, language + " " + text);
      assert.deepEqual(messages(file.source), expected, language + " " + file.logicalPath);
    }
    const piano = await catalog.load(catalog.findById("mips-piano"));
    assert.equal(piano.language, language);
    const main = piano.files.find(file => file.main).source;
    const title = main.match(/^title:\s*\.asciiz\s+"([^"]+)"/m)?.[1];
    assert.ok(title?.includes("CC0 1.0"), language);
    if (language !== "en") {
      assert.ok(strings["mips-piano"].title, language + " Piano");
      assert.equal(title, strings["mips-piano"].title, language + " Piano");
    }
  }
});
