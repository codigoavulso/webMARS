import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { extname } from "node:path";
import test from "node:test";
import {
  exampleMessageSites, isExampleSourceFile, preserveExampleOutput
} from "../scripts/example-output-localization.mjs";

function reviewed(source, extension, matches) {
  return Object.fromEntries([...exampleMessageSites(source, extension)]
    .filter(([key]) => matches.test(key))
    .map(([key, rows]) => [key, rows.map(row => row.literal)]));
}

test("locale generation keeps authored Assembly output tied to its unchanged label and English text", () => {
  const original = 'hello: .asciiz "Hello\\n" # sign\npath: .asciiz "state.dat"\n';
  const french = original.replace("Hello", "Salut").replace("state.dat", "etat.dat");
  const index = reviewed(original, ".asm", /^hello\./);
  const added = 'goodbye: .asciiz "Bye"\n' + original.replace("state.dat", "next.dat");
  assert.equal(preserveExampleOutput(added, french, ".asm", index), added.replace("Hello", "Salut"));
  const changedText = original.replace("Hello", "Please wait");
  assert.equal(preserveExampleOutput(changedText, french, ".asm", index), changedText);
  assert.equal(preserveExampleOutput(original, french.replace("\\n", "\\033"), ".asm", index), original);
  const ansi = 'title: .asciiz "\\033[2JOpen"';
  assert.equal(preserveExampleOutput(ansi, 'title: .asciiz "\\033[1JOuvrir"', ".asm",
    reviewed(ansi, ".asm", /^title\./)), ansi);
  assert.equal(preserveExampleOutput(original, "", ".asm", index), original, "first generation seeds the new variant");
  for (const file of ["runtime-strings.json", "shared-comments.json", "future-catalog.json"]) {
    assert.equal(isExampleSourceFile(file), false, file);
  }
});

test("C generation preserves reviewed output across inserted calls and leaves protocols and changed formats canonical", () => {
  const original = 'int f(void){ puts("Open"); puts("Close"); printf("Count=%d\\n", n); open("data.dat"); }';
  const fr = original.replace('"Open"', '"Ouvrir"').replace('"Close"', '"Fermer"')
    .replace("Count=", "Quantit\\xe9=").replace("data.dat", "donnees.dat");
  const index = reviewed(original, ".c", /\b(?:puts|printf)\b/);
  const added = original.replace('puts("Close")', 'puts("Wait"); /* added */ puts(\n"Close")').replace("data.dat", "new.dat");
  const expected = added.replace('"Open"', '"Ouvrir"').replace('"Close"', '"Fermer"').replace("Count=", "Quantit\\xe9=");
  assert.equal(preserveExampleOutput(added, fr, ".c", index), expected);
  assert.equal(preserveExampleOutput(added, expected, ".c", index), expected, "repeat generation");
  const retyped = added.replace("%d", "%s");
  assert.equal(preserveExampleOutput(retyped, fr, ".c", index), expected.replace("Quantit\\xe9=%d", "Count=%s"));
  const incompatible = fr.replace("%d", "%x");
  assert.ok(preserveExampleOutput(original, incompatible, ".c", index).includes("Count=%d"));
  const reordered = original.replace('puts("Open"); puts("Close")', 'puts("Close"); puts("Open")');
  const warnings = [];
  const result = preserveExampleOutput(reordered, fr, ".c", index, key => warnings.push(key));
  assert.ok(result.includes('puts("Close"); puts("Open")'));
  assert.equal(warnings.length, 1);
});

test.skip("regenerating shipped examples retains every reviewed runtime literal", async () => {
  const examples = new URL("../examples/", import.meta.url);
  const read = path => readFile(new URL(path, examples), "utf8");
  const manifest = JSON.parse(await read("examples.json"));
  const index = JSON.parse(await read("../scripts/example-output-sources.json"));
  const paths = (await readdir(new URL("en/", examples), { recursive: true }))
    .filter(isExampleSourceFile).map(path => path.replaceAll("\\", "/"));
  function literals(source, extension) {
    return [...exampleMessageSites(source, extension).values()].flat()
      .sort((a, b) => a.start - b.start).map(site => site.literal);
  }
  const declaredByPath = new Map();
  for (const entry of manifest.examples || []) {
    const langs = entry.languages === "*" ? manifest.languages : (entry.languages || manifest.languages);
    const specs = Array.isArray(entry.files) && entry.files.length ? entry.files : [{ path: entry.path }];
    for (const spec of specs) {
      if (spec?.path) declaredByPath.set(spec.path.replaceAll("\\", "/"), langs);
    }
  }
  for (const path of paths) {
    const source = await read("en/" + path);
    const extension = extname(path);
    const declared = declaredByPath.get(path) || manifest.languages;
    for (const language of declared.filter(id => id !== "en")) {
      const previous = await read(language + "/" + path);
      const generated = preserveExampleOutput(source, previous, extension, index[path]);
      assert.deepEqual(literals(generated, extension), literals(previous, extension), language + "/" + path);
    }
  }
});
