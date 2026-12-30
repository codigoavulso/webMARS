import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { createJavaScriptEngine, loadExampleCatalog, loadMiniCCompiler, loadScripts, projectRoot } from "./helpers/engines.mjs";
import { attachTtyHarness } from "./helpers/tty.mjs";

const read = path => readFile(resolve(projectRoot, path), "utf8");

test("MARS-OS keeps localized ROM prose, spreadsheet formulas and BASIC syntax for every catalog language", async () => {
  const { languages, defaultLanguage } = JSON.parse(await read("examples/examples.json"));
  function text(source, label) {
    const value = source.match(new RegExp('^' + label + ':\\s*\\.asciiz\\s*("(?:\\\\.|[^"\\\\])*")', "m"));
    assert.ok(value, label);
    return JSON.parse(value[1]);
  }
  const base = await read(`examples/${defaultLanguage}/mips.asm`);
  const formulas = source => text(source, "rom_sheet_text").split("\n").filter(line => line.includes(":="));
  const program = source => text(source, "rom_basic_text").trimEnd().split("\n").map(line => {
    assert.ok(line.length < 64, "a ROM BASIC instruction must fit in BAS_LINE_CAP");
    return line.match(/^\d+ [A-Z]+/)?.[0];
  });
  for (const language of languages) {
    const source = await read(`examples/${language}/mips.asm`);
    assert.ok(text(source, "desktop_start").length <= 11, language + " Start button");
    assert.deepEqual(formulas(source), formulas(base), language);
    assert.deepEqual(program(source), program(base), language);
    if (language === defaultLanguage) continue;
    for (const label of ["about_l3", "help_l2", "desktop_help_text", "rom_readme_text", "rom_motd_text"]) {
      assert.notEqual(text(source, label), text(base, label), language + " " + label);
    }
  }
});

async function openExample(id, language) {
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/00-mips-assembly.js"]);
  const { stripComment } = WebMarsModules.createMipsAssembly({});
  const catalog = await loadExampleCatalog({
    getLanguage: () => language,
    getFallbackLanguage: () => "en",
    getAvailableLanguages: () => ["en", language],
    loadStartupTextResource: read,
    loadTextResource: read,
    stripComment
  });
  await catalog.ready;
  const project = await catalog.load(catalog.findById(id));
  assert.equal(project.language, language);
  return project.files;
}

test("the Arabic C and Chinese Assembly greetings reach Run I/O in the simulator's supported character set", async () => {
  const cases = [
    { language: "ar", id: "hello-world", expected: "Marhaban min C ala webMARS!" },
    { language: "zh", id: "hello-world-runio", expected: "ni hao, webMARS! yun xing kong zhi tai gong zuo zheng chang." }
  ];
  for (const { language, id, expected } of cases) {
    const files = await openExample(id, language);
    const main = files.find(file => file.main);
    let asm = main.source;
    if (main.name.endsWith(".c")) {
      const compiler = await loadMiniCCompiler();
      const compiled = compiler.compile(main.source, { sourceName: main.name, subset: "C0-S1" });
      assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));
      asm = compiled.asm;
    }
    const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
    const result = engine.assemble(asm, { sourceName: id + ".asm" });
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    let output = "";
    for (let step = 0; step < 2000 && !engine.halted; ++step) {
      const next = engine.step({ includeSnapshot: false });
      assert.ok(next.ok && !next.exception && !next.waitingForInput, next.message);
      if (next.runIo) output += next.message;
    }
    assert.ok(engine.halted);
    assert.equal(output, expected + "\n");
  }
});

test.skip("the French MARS-OS catalog project boots its translated desktop and runs the translated ROM", async () => {
  const files = await openExample("mips", "fr");
  const main = files.find(file => file.main);
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 0 } });
  engine.setSourceFiles(files);
  const program = engine.assemble(main.source, { sourceName: main.name });
  assert.equal(program.ok, true, JSON.stringify(program.errors?.slice(0, 3)));
  const tty = attachTtyHarness(engine, "tcat motd\rbasic demo.bas\rRUN\rBYE\rshutdown\r");
  try {
    let halted = false;
    for (let step = 0; step < 1000000; ++step) {
      const result = engine.step({ includeSnapshot: false });
      assert.ok(result.ok && !result.exception && !result.waitingForInput, result.message);
      if (result.done) { halted = true; break; }
    }
    assert.ok(halted, "the localized session should shut down normally");
    assert.equal(tty.remainingInput, 0);
    const output = tty.output;
    assert.match(output, /\[ Accueil \]/);
    assert.match(output, /Comprendre la machine en la construisant\./);
    assert.match(output, /TOTAL ELEVE/);
    assert.match(output, /TERMINE/);
  } finally {
    tty.detach();
  }
});
