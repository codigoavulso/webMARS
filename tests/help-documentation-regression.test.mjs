import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { loadScripts, projectRoot } from "./helpers/engines.mjs";

const helpBase = resolve(projectRoot, "help");
const helpSystemPath = resolve(projectRoot, "assets", "js", "app-modules", "15-help-system.js");
const locales = [
  "en", "es", "pt", "zh", "hi", "ar", "fr", "bn", "ru", "id",
  "de", "ja", "ko", "tr", "vi", "ur", "it", "pl", "fa", "th"
];

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const { WebMarsModules } = await loadScripts(["assets/js/app-modules/15-help-resources.js"]);
const loadText = path => readFile(resolve(projectRoot, path), "utf8");
const help = WebMarsModules.createHelpResources({ getLanguage: () => "en", loadText });
const htmlFiles = [...new Set([
  ...help.sections.flatMap(section => section.pages.filter(page => page.type === "html").map(page => page.file)),
  "about-card.html"
])];

test("every localized in-app help page exists and uses current branding", async () => {
  const helpSystem = await readFile(helpSystemPath, "utf8");
  const functionalFiles = htmlFiles.filter((file) => file !== "MIPSInstructionSetSong.html");

  assert.ok(htmlFiles.length >= 16, "expected the complete localized help page catalogue");
  assert.match(helpSystem, /const MARS_HELP_TITLE = "webMARS Help"/);
  const workspace = help.getSection("mars");
  assert.equal(workspace.label, "Workspace");
  assert.equal(help.getPage(workspace, "command").label, "Mini-C");
  assert.match(
    helpSystem,
    /WebMarsAppVersion\?\.applyVersionTokens\?\.\(doc\)/,
    "help iframes must replace application-version tokens after loading"
  );

  for (const locale of locales) {
    const helpRoot = resolve(helpBase, locale);
    for (const file of functionalFiles) {
      const path = resolve(helpRoot, file);
      assert.equal(await exists(path), true, `missing ${locale} help page: ${file}`);
      const html = await readFile(path, "utf8");
      assert.match(html, new RegExp(`<html\\b[^>]*lang="${locale}"`, "i"), `${locale}/${file} must declare ${locale}`);
      if (locale === "ar") {
        assert.match(html, /<html\b[^>]*dir="rtl"/i, `ar/${file} must use right-to-left layout`);
      }
      assert.doesNotMatch(
        html,
        /java\s+-jar\s+mars\.jar|J2SE Java Runtime Environment|Java Swing/i,
        `${locale}/${file} contains obsolete Java desktop instructions`
      );
      assert.doesNotMatch(
        html.replaceAll("__WEBMARS_APP_VERSION__", ""),
        /APP_VERSION__/i,
        `${locale}/${file} contains a translated or malformed application-version token`
      );
      if (["about-card.html", "info.html", "MarsHelpLimits.html"].includes(file)) {
        assert.match(
          html,
          /__WEBMARS_APP_VERSION__/,
          `${locale}/${file} must derive the application version at runtime`
        );
      }
    }
  }
});

test("all local links and assets in localized help resolve", async () => {
  for (const locale of locales) {
    for (const file of htmlFiles) {
      const path = resolve(helpBase, locale, file);
      const html = await readFile(path, "utf8");
      const refs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)].map((match) => match[1]);
      for (const ref of refs) {
        if (/^(?:https?:|mailto:|tel:|#|data:|javascript:)/i.test(ref)) continue;
        const cleanRef = ref.split(/[?#]/, 1)[0];
        assert.equal(
          await exists(resolve(dirname(path), cleanRef)),
          true,
          `${locale}/${file} references missing local resource: ${ref}`
        );
      }
    }
  }
});

test("localized pages preserve the English document structure", async () => {
  const files = htmlFiles.filter((file) => file !== "MIPSInstructionSetSong.html");
  const structuralTags = ["h1", "h2", "h3", "table", "pre"];

  for (const file of files) {
    const english = await readFile(resolve(helpBase, "en", file), "utf8");
    const englishCounts = structuralTags.map((tag) => (
      english.match(new RegExp(`<${tag}\\b`, "gi")) || []
    ).length);

    for (const locale of locales.filter((language) => language !== "en")) {
      const localized = await readFile(resolve(helpBase, locale, file), "utf8");
      const localizedCounts = structuralTags.map((tag) => (
        localized.match(new RegExp(`<${tag}\\b`, "gi")) || []
      ).length);
      assert.deepEqual(localizedCounts, englishCounts, `${locale}/${file} structure differs from English`);
    }
  }
});

test("localized reference metadata has parity and points at active JavaScript sources", async () => {
  const references = new Map();
  for (const locale of locales) {
    const resources = WebMarsModules.createHelpResources({ getLanguage: () => locale, loadText });
    const reference = await resources.getReference();
    assert.deepEqual(JSON.parse(JSON.stringify(reference)), JSON.parse(await loadText(`./help/${locale}/help-reference.json`)));
    for (const page of htmlFiles) assert.equal(await resources.resolvePath(page), `./help/${locale}/${page}`);
    references.set(locale, reference);
    assert.equal(reference.source.basicInstructions, "../../assets/js/reference/instructions.generated.js");
    assert.equal(reference.source.extendedInstructions, "../../assets/js/reference/pseudo-ops.generated.js");
    assert.equal(reference.source.directives, "../../assets/js/app-modules/00-core.js");
  }

  const english = references.get("en");
  for (const locale of locales) {
    const reference = references.get(locale);
    assert.equal(reference.basicInstructions.length, english.basicInstructions.length, `${locale} basic instruction count`);
    assert.equal(reference.extendedInstructions.length, english.extendedInstructions.length, `${locale} pseudo instruction count`);
    assert.equal(reference.directives.length, english.directives.length, `${locale} directive count`);
  }
});

test("help resolves locale directories and preserves already-resolved document URLs", async () => {
  let language = "pt-BR";
  let requests = 0;
  const resources = WebMarsModules.createHelpResources({ getLanguage: () => language, async loadText(path) {
    assert.equal(path, "./help/languages.json");
    requests += 1;
    return '\uFEFF{"defaultLanguage":"en","languages":["en",{"lang":"pt-PT","path":"portugues"}]}';
  } });
  const absolute = "https://school.example/lab/help/fr/info.html?b=123#details";
  assert.equal(await resources.resolvePath(absolute), absolute);
  assert.equal(await resources.resolvePath("./help/fr/info.html?b=123#details", { alreadyResolved: true }), "./help/fr/info.html?b=123#details");
  assert.equal(await resources.resolvePath("./manual/index.html#inicio"), "./manual/index.html#inicio");
  assert.equal(requests, 0);
  assert.equal(await resources.resolvePath("./help/en/info.html#details"), "./help/portugues/info.html#details");
  language = "pt-PT";
  assert.equal(await resources.resolvePath("help\\en\\SyscallHelp.html"), "./help/portugues/SyscallHelp.html");
  language = "unknown";
  assert.equal(await resources.resolvePath("info.html"), "./help/en/info.html");
  assert.equal(requests, 1);
  const section = resources.getSection("nonexistent");
  assert.equal(section.id, "webmars");
  assert.equal(resources.getPage(section, "nonexistent").id, "info");
});

test("help links block active schemes and isolate external named windows", async () => {
  const helpSystem = await readFile(helpSystemPath, "utf8");
  const classifierSource = helpSystem.match(/  function classifyHelpLink\(anchor, resolvedUrl\) \{[\s\S]*?\n  \}/)?.[0];
  const openerSource = helpSystem.match(/  function openExternalHelpLink\(resolvedUrl, anchor\) \{[\s\S]*?\n  \}/)?.[0];
  assert.ok(classifierSource, "help link classification is available");
  assert.ok(openerSource, "external help link handling is available");
  assert.match(helpSystem, /const disposition = classifyHelpLink\(anchor, resolved\);/);
  assert.match(helpSystem, /if \(disposition !== "internal"\) \{/);
  assert.match(helpSystem, /if \(disposition === "external"\) openExternalHelpLink\(resolved, anchor\);/);

  const context = vm.createContext({
    URL,
    HTMLAnchorElement: class HTMLAnchorElement {
      constructor({ target = "", download = false } = {}) { this.target = target; this.download = download; }
      getAttribute(name) { return name === "target" ? this.target : null; }
      hasAttribute(name) { return name === "download" && this.download; }
    },
    window: {
      location: { origin: "https://webmars.example", href: "https://webmars.example/help/en/info.html" },
      open(href, target, features) {
        this.lastOpen = { href, target, features };
        return { focus() {} };
      }
    }
  });
  vm.runInContext(`${classifierSource}\n${openerSource}`, context);
  const classify = context.classifyHelpLink;
  const Anchor = context.HTMLAnchorElement;

  assert.equal(classify(new Anchor(), new URL("javascript:alert(1)")), "blocked");
  assert.equal(classify(new Anchor(), new URL("data:text/html,hello")), "blocked");
  assert.equal(classify(new Anchor(), new URL("file:///tmp/private.txt")), "blocked");
  assert.equal(classify(new Anchor(), new URL("https://webmars.example/help/en/info.html")), "internal");
  assert.equal(classify(new Anchor(), new URL("https://outside.example/")), "external");
  assert.equal(classify(new Anchor({ target: "report-window" }), new URL("https://outside.example/")), "external");
  assert.equal(classify(new Anchor(), new URL("mailto:help@example.test")), "external");

  context.openExternalHelpLink(new URL("https://outside.example/"), new Anchor({ target: "report-window" }));
  assert.equal(context.window.lastOpen.target, "report-window");
  assert.equal(context.window.lastOpen.features, "noopener,noreferrer");
  assert.equal(context.openExternalHelpLink(new URL("javascript:alert(1)"), new Anchor()), false);
});

test("concurrent help requests cache each locale and use the root reference when its copy fails", async () => {
  let language = "en";
  const calls = [];
  const resources = WebMarsModules.createHelpResources({ getLanguage: () => language, async loadText(path) {
    calls.push(path);
    if (path.endsWith("languages.json")) return '{"languages":["en","fr"]}';
    if (path.includes("/fr/")) return "malformed";
    return JSON.stringify({ source: path });
  } });
  const [first, concurrent] = await Promise.all([resources.getReference(), resources.getReference()]);
  assert.equal(first, concurrent);
  assert.equal(first.source, "./help/en/help-reference.json");
  language = "fr";
  const fallback = await resources.getReference();
  assert.equal(fallback.source, "./help/help-reference.json");
  assert.equal(await resources.getReference(), fallback);
  assert.deepEqual(calls, ["./help/languages.json", "./help/en/help-reference.json", "./help/fr/help-reference.json", "./help/help-reference.json"]);

  const offline = WebMarsModules.createHelpResources({ getLanguage: () => "fr", async loadText() { throw new Error("offline"); } });
  assert.equal(await offline.resolvePath("info.html"), "./help/en/info.html");
  assert.deepEqual(JSON.parse(JSON.stringify(await offline.getReference())), { basicInstructions: [], extendedInstructions: [], directives: [] });
});

test("localized syscall help covers standard and webMARS library services", async () => {
  for (const locale of locales) {
    const html = await readFile(resolve(helpBase, locale, "SyscallHelp.html"), "utf8");
    for (const service of [1, 9, 17, 30, 44, 50, 59, 60, 64, 69, 73, 84, 92, 100, 103]) {
      assert.match(
        html,
        new RegExp(`(?:>|–|-)${service}(?:<|–|-)`),
        `${locale} missing syscall service or range containing ${service}`
      );
    }
  }
});

test("localized product information derives its tool count from the shipped manifest", async () => {
  const manifest = JSON.parse(await readFile(resolve(projectRoot, "tools", "tools.json"), "utf8"));
  const expectedCount = manifest.tools.length;
  for (const locale of locales) {
    const html = await readFile(resolve(helpBase, locale, "info.html"), "utf8");
    const declared = html.match(/data-tool-count="(\d+)"/);
    assert.ok(declared, `${locale}/info.html must expose its claimed tool count`);
    assert.equal(Number(declared[1]), expectedCount, `${locale}/info.html has a stale tool count`);
  }
});

test("localized help labels are integrated into every UI catalog", async () => {
  const expected = {
    es: ["Ayuda de webMARS", "Espacio de trabajo", "Primeros pasos", "Ejecutar y depurar", "Límites y compatibilidad", "Soporte"],
    pt: ["Ajuda do webMARS", "Área de trabalho", "Começar", "Executar e depurar", "Limites e compatibilidade", "Suporte"]
  };

  for (const [locale, translations] of Object.entries(expected)) {
    const catalog = await readFile(resolve(projectRoot, "assets", "js", "i18n", `${locale}.js`), "utf8");
    for (const translation of translations) {
      assert.ok(catalog.includes(`"${translation}"`), `${locale} catalog is missing '${translation}'`);
    }
  }

  const helpLabels = [
    "webMARS Help",
    "Workspace",
    "Getting Started",
    "Run & Debug",
    "Limits & Compatibility",
    "Support"
  ];
  for (const locale of locales.filter((language) => !["en", "es", "pt"].includes(language))) {
    let catalog = null;
    const i18n = { registerLanguage(_language, registered) { catalog = registered; } };
    const source = await readFile(resolve(projectRoot, "assets", "js", "i18n", `${locale}.js`), "utf8");
    vm.runInNewContext(source, { window: { WebMarsI18n: i18n }, globalThis: { WebMarsI18n: i18n } });
    for (const label of helpLabels) {
      assert.ok(catalog?.[label]?.trim(), `${locale} catalog is missing '${label}'`);
      assert.notEqual(catalog[label], label, `${locale} catalog still uses English for '${label}'`);
    }
    assert.match(catalog["webMARS Help"], /webMARS/, `${locale} must preserve the webMARS brand`);
  }

  const manifest = JSON.parse(await readFile(resolve(helpBase, "languages.json"), "utf8"));
  assert.deepEqual(
    manifest.languages.map(({ id, label, dir }) => ({ id, label, dir })),
    [
      { id: "en", label: "English", dir: "en" },
      { id: "es", label: "Español", dir: "es" },
      { id: "pt", label: "Português", dir: "pt" },
      { id: "zh", label: "简体中文", dir: "zh" },
      { id: "hi", label: "हिन्दी", dir: "hi" },
      { id: "ar", label: "العربية", dir: "ar" },
      { id: "fr", label: "Français", dir: "fr" },
      { id: "bn", label: "বাংলা", dir: "bn" },
      { id: "ru", label: "Русский", dir: "ru" },
      { id: "id", label: "Bahasa Indonesia", dir: "id" },
      { id: "de", label: "Deutsch", dir: "de" },
      { id: "ja", label: "日本語", dir: "ja" },
      { id: "ko", label: "한국어", dir: "ko" },
      { id: "tr", label: "Türkçe", dir: "tr" },
      { id: "vi", label: "Tiếng Việt", dir: "vi" },
      { id: "ur", label: "اردو", dir: "ur" },
      { id: "it", label: "Italiano", dir: "it" },
      { id: "pl", label: "Polski", dir: "pl" },
      { id: "fa", label: "فارسی", dir: "fa" },
      { id: "th", label: "ไทย", dir: "th" }
    ]
  );
});

test("all 20 localized help sets document C99 as default without stray C0 menu labels", async () => {
  for (const locale of locales) {
    const cmdHtml = await readFile(resolve(helpBase, locale, "MarsHelpCommand.html"), "utf8");
    const introHtml = await readFile(resolve(helpBase, locale, "MarsHelpIntro.html"), "utf8");
    const ideHtml = await readFile(resolve(helpBase, locale, "MarsHelpIDE.html"), "utf8");
    const infoHtml = await readFile(resolve(helpBase, locale, "info.html"), "utf8");
    assert.match(cmdHtml, /<code>C99<\/code>/, `${locale}/MarsHelpCommand.html must document C99`);
    assert.match(introHtml, /C99/, `${locale}/MarsHelpIntro.html must mention C99`);
    assert.match(infoHtml, /C99/, `${locale}/info.html must mention C99`);
    for (const [name, html] of [["MarsHelpCommand.html", cmdHtml], ["MarsHelpIntro.html", introHtml], ["MarsHelpIDE.html", ideHtml]]) {
      assert.equal(/<b>[^<]*C0[^<]*<\/b>/.test(html), false, `${locale}/${name} still contains a stray C0 menu label`);
    }
  }
});
