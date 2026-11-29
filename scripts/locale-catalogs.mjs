import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { readRegularLocaleFile } from "./locale-input-safety.mjs";

const MAX_LOCALE_CATALOG_EXECUTION_MS = 1_000;

export const generatedLocales = [
  { id: "zh", translate: "zh-CN", label: "简体中文", rtl: false },
  { id: "hi", translate: "hi", label: "हिन्दी", rtl: false },
  { id: "ar", translate: "ar", label: "العربية", rtl: true },
  { id: "fr", translate: "fr", label: "Français", rtl: false },
  { id: "bn", translate: "bn", label: "বাংলা", rtl: false },
  { id: "ru", translate: "ru", label: "Русский", rtl: false },
  { id: "id", translate: "id", label: "Bahasa Indonesia", rtl: false },
  { id: "de", translate: "de", label: "Deutsch", rtl: false },
  { id: "ja", translate: "ja", label: "日本語", rtl: false },
  { id: "ko", translate: "ko", label: "한국어", rtl: false },
  { id: "tr", translate: "tr", label: "Türkçe", rtl: false },
  { id: "vi", translate: "vi", label: "Tiếng Việt", rtl: false },
  { id: "ur", translate: "ur", label: "اردو", rtl: true },
  { id: "it", translate: "it", label: "Italiano", rtl: false },
  { id: "pl", translate: "pl", label: "Polski", rtl: false },
  { id: "fa", translate: "fa", label: "فارسی", rtl: true },
  { id: "th", translate: "th", label: "ไทย", rtl: false }
];

// Catalogs are executable modules, so they are read by running them against a
// stub rather than by parsing them. Keep their evaluation bounded so a broken
// or unexpectedly expensive catalog cannot hang validation indefinitely.
export function evaluateCatalogSource(source, language, englishCatalog = null) {
  let registered = null;
  const i18n = {
    getCatalog: (requested) => (requested === "en" && englishCatalog ? { ...englishCatalog } : {}),
    registerLanguage(id, catalog) {
      if (id !== language) throw new Error(`${language}.js registered its catalog as ${id}`);
      registered = catalog;
    }
  };
  vm.runInNewContext(source, { window: { WebMarsI18n: i18n }, globalThis: { WebMarsI18n: i18n } }, {
    filename: `${language}.js`,
    timeout: MAX_LOCALE_CATALOG_EXECUTION_MS
  });
  if (!registered) throw new Error(`${language}.js did not register a catalog`);
  return registered;
}

export async function loadCatalog(language, englishCatalog = null) {
  const catalogRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../assets/js/i18n");
  const source = (await readRegularLocaleFile(catalogRoot, `${language}.js`)).toString("utf8");
  return evaluateCatalogSource(source, language, englishCatalog);
}

export const technicalTokenSource = /\b(?:webMARS|BackMars|Cloud|MARS|MIPS32?|Mini-C|JavaScript|WASM|COP1|TTY|MMIO|ANSI|C0-S[0-4]|C1-NATIVE|[A-Z][A-Z0-9_]{2,})\b|\{[A-Za-z0-9_]+\}|\$[A-Za-z0-9]+|0x[0-9A-Fa-f]+|https?:\/\/[^\s<]+|mailto:[^\s<]+|&(?:[A-Za-z]+|#\d+|#x[0-9A-Fa-f]+);|`[^`\r\n]+`/.source;

export function shouldTranslate(text) {
  const value = String(text || "").trim();
  if (!value || !/[A-Za-z]/.test(value)) return false;
  if (/^(?:https?:\/\/|mailto:|\.\.?\/)/i.test(value)) return false;
  if (/^[A-Z0-9_$./:+*<>=|&^%!?-]{1,20}$/.test(value)) return false;
  return true;
}

function maskTechnicalText(text) {
  const tokens = [];
  const pattern = new RegExp(technicalTokenSource, "g");
  const masked = String(text).replace(pattern, (token) => {
    const index = tokens.push(token) - 1;
    return `[[[WMTOKEN${String(index).padStart(4, "0")}]]]`;
  });
  return { masked, tokens };
}

export function unmaskTechnicalText(text, tokens) {
  return String(text).replace(/\[{1,4}\s*WMTOKEN(\d{4})\s*\]{1,4}/g, (_match, rawIndex) => (
    tokens[Number(rawIndex)] ?? _match
  ));
}

export function placeholders(value) {
  return [...String(value).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]).sort();
}

export function prepareTranslationBatch(items) {
  const prepared = items.map(maskTechnicalText);
  const payload = prepared.map(({ masked }, index) => {
    if (index === prepared.length - 1) return masked;
    const separator = `[[[WMSEP${String(index).padStart(4, "0")}]]]`;
    return `${masked}\n${separator}\n`;
  }).join("");
  return { prepared, payload };
}
