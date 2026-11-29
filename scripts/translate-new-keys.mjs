// Translates only the catalog entries that are still English.
//
// `generate-locales.mjs` rewrites every catalog, every help page and every
// example from scratch. That is the right tool for adding a language and the
// wrong one for adding a string: a full run also re-translates entries that
// have since been corrected by hand, so a feature that adds ten keys can
// silently degrade thousands.
//
// This script does the narrow job instead. It finds the keys a generated
// catalog still answers in English, translates those, and splices them back
// into the existing file without touching a single other line. Hand-maintained
// catalogs (es, pt) are never touched at all.
//
//   node scripts/translate-new-keys.mjs              # report only
//   node scripts/translate-new-keys.mjs --apply      # translate and write
//   node scripts/translate-new-keys.mjs --apply --language de
//   node scripts/translate-new-keys.mjs --apply --missing-only
//   node scripts/translate-new-keys.mjs --apply --from-key "Usage statistics" --through-key "Example"
//
// The translation endpoint is the same one `generate-locales.mjs` uses, and
// the same masking protects placeholders, register names and product names
// from being translated into something the runtime cannot substitute.

import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
  generatedLocales, loadCatalog, placeholders, prepareTranslationBatch, shouldTranslate, unmaskTechnicalText
} from "./locale-catalogs.mjs";
import { readBoundedJson } from "./read-bounded-json.mjs";
import { readRegularLocaleFile, writeRegularLocaleFile } from "./locale-input-safety.mjs";
import { cancelResponseBody, fetchTranslationWithTimeout, retryAfterDelayMs } from "./translation-http.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceLanguage = "en";

// Catalogs written by hand. A missing translation here is a decision for a
// person, not for a machine.
const handMaintained = new Set(["en", "es", "pt"]);

export function parseArguments(argv) {
  const options = { apply: false, languages: null, limit: Infinity, missingOnly: false, fromKey: null, throughKey: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--apply") {
      options.apply = true;
      continue;
    }
    if (argument === "--missing-only") {
      options.missingOnly = true;
      continue;
    }
    if (argument === "--from-key" || argument === "--through-key") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new TypeError(`${argument} requires a value`);
      options[argument === "--from-key" ? "fromKey" : "throughKey"] = value;
      index += 1;
      continue;
    }
    if (argument === "--language") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new TypeError("--language requires a value");
      options.languages = value.split(",").map((entry) => entry.trim()).filter(Boolean);
      if (!options.languages.length) throw new TypeError("--language requires at least one language id");
      index += 1;
      continue;
    }
    if (argument === "--limit") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new TypeError("--limit requires a value");
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new TypeError("--limit must be a positive safe integer");
      }
      options.limit = parsed;
      index += 1;
      continue;
    }
    throw new TypeError(`Unknown argument: ${argument}`);
  }
  return options;
}

// A value identical to the English one is either an untranslated entry or a
// string that reads the same in both languages. Translating the second kind
// again is harmless; leaving the first kind is what this script exists to fix.
function untranslatedKeys(catalog, english) {
  return Object.keys(english).filter((key) => {
    const value = catalog[key];
    if (typeof value !== "string") return true;
    if (value !== english[key]) return false;
    return shouldTranslate(english[key]);
  });
}

function translatedPayload(response) {
  if (Array.isArray(response) && response.every((entry) => typeof entry === "string")) {
    return response.join("");
  }
  if (!Array.isArray(response?.[0])) return "";
  return response[0].map((entry) => String(entry?.[0] ?? "")).join("");
}

let primaryThrottledUntil = 0;

async function requestTranslation(text, target, attempt = 0) {
  const useAlternate = Date.now() < primaryThrottledUntil || attempt % 2 === 1;
  const url = new URL(useAlternate
    ? "https://clients5.google.com/translate_a/t"
    : "https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", useAlternate ? "dict-chrome-ex" : "gtx");
  url.searchParams.set("sl", sourceLanguage);
  url.searchParams.set("tl", target);
  if (!useAlternate) url.searchParams.set("dt", "t");
  url.searchParams.set("q", text);
  try {
    const response = await fetchTranslationWithTimeout(url, { headers: { "User-Agent": "webMARS locale generator" } });
    if (!response.ok) {
      cancelResponseBody(response);
      if (!useAlternate && response.status === 429) {
        primaryThrottledUntil = Date.now() + 10 * 60 * 1000;
      }
      const error = new Error(`HTTP ${response.status}`);
      error.retryAfterMs = retryAfterDelayMs(response.headers.get("retry-after"));
      throw error;
    }
    const translated = translatedPayload(await readBoundedJson(response));
    if (!translated) throw new Error("empty translation response");
    // The public endpoint throttles bursts even when the aggregate request
    // volume is small. A modest pause keeps release-time catalogue updates
    // reliable without changing the translation provider or requiring a key.
    await delay(1_000);
    return translated;
  } catch (error) {
    if (error?.code === "ERR_RESPONSE_TOO_LARGE") throw error;
    if (attempt >= 5) throw error;
    const switchingEndpoint = !useAlternate && /^HTTP 429$/.test(String(error?.message || ""));
    const retryDelay = switchingEndpoint
      ? 250
      : (error?.retryAfterMs || Math.min(30_000, 2_000 * (2 ** attempt)));
    await delay(retryDelay);
    return requestTranslation(text, target, attempt + 1);
  }
}

function markerIndexes(value, prefix) {
  const pattern = new RegExp(`${prefix}\\s*(\\d{4})`, "g");
  return [...String(value).matchAll(pattern)].map((match) => Number(match[1]));
}

export function validateTranslatedBatch(translated, prepared) {
  const expectedSeparators = prepared.slice(0, -1).map((_item, index) => index);
  const actualSeparators = markerIndexes(translated, "WMSEP");
  if (actualSeparators.length !== expectedSeparators.length
    || actualSeparators.some((value, index) => value !== expectedSeparators[index])) {
    return null;
  }

  const parts = String(translated).split(/\s*\[\[\[\s*WMSEP\d{4}\s*\]\]\]\s*/g);
  if (parts.length !== prepared.length) return null;
  // Catalog values are later consumed by UI code, including some HTML-backed
  // views. Translation output is untrusted: never let a provider add markup to
  // a string that was sent as plain text. A single unsafe item is retried and
  // then left in English by translateBatch rather than written to the catalog.
  if (parts.some((part) => /<\/?[a-z][^>]*>/i.test(part))) return null;
  const tokensPreserved = parts.every((part, index) => {
    const actual = markerIndexes(part, "WMTOKEN").sort((left, right) => left - right);
    const expected = prepared[index].tokens.map((_token, tokenIndex) => tokenIndex);
    return actual.length === expected.length
      && actual.every((value, tokenIndex) => value === expected[tokenIndex]);
  });
  return tokensPreserved ? parts : null;
}

async function translateBatch(items, target) {
  const { prepared, payload } = prepareTranslationBatch(items);
  const translated = await requestTranslation(payload, target);
  const parts = validateTranslatedBatch(translated, prepared);
  // A batch the endpoint split differently is retried one string at a time
  // rather than guessed at: a misaligned batch would assign each translation to
  // the wrong key, which is worse than leaving them all in English.
  if (!parts) {
    if (items.length === 1) {
      // Public translation endpoints occasionally rewrite a protected marker
      // inside a long sentence. Keep that source entry intact and continue
      // translating the rest of the catalog instead of aborting the run.
      console.warn(`  skipped: translation response changed a protected token in ${JSON.stringify(items[0])}`);
      return [items[0]];
    }
    const output = [];
    for (const item of items) output.push(...await translateBatch([item], target));
    return output;
  }
  return parts.map((part, index) => unmaskTechnicalText(part, prepared[index].tokens).trim());
}

export function escapeForSource(value) {
  // JSON string escaping covers quotes, backslashes, newlines and every other
  // control character that cannot safely appear in a JavaScript string literal.
  return JSON.stringify(String(value)).slice(1, -1);
}

// Rewrites the value of one key in place. Anchoring on the exact source line
// keeps every other entry, comment and blank line byte-identical.
export function replaceEntry(source, key, value) {
  const escapedKey = escapeForSource(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^(\\s*)"${escapedKey}"\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"(,?)$`, "m");
  if (!pattern.test(source)) return null;
  return source.replace(pattern, (_match, indentation, comma) => (
    `${indentation}"${escapeForSource(key)}": "${escapeForSource(value)}"${comma}`
  ));
}

// Adds a key that does not exist in an older generated catalogue. This is
// deliberately separate from replaceEntry: existing hand-reviewed lines stay
// byte-identical, while a newly introduced English key can be translated and
// appended without regenerating the entire language file.
export function appendEntry(source, key, value) {
  const closingPattern = /(\r?\n)([ \t]*)\}\);[ \t]*(\r?\n)\}\)\(\);[ \t]*(?:\r?\n)?$/;
  const closing = closingPattern.exec(source);
  if (!closing || closing.index === undefined) return null;

  const body = source.slice(0, closing.index);
  const entryPattern = /^([ \t]*"(?:[^"\\]|\\.)*"[ \t]*:[ \t]*"(?:[^"\\]|\\.)*")([ \t]*)(,?)[ \t]*$/gm;
  const entries = [...body.matchAll(entryPattern)];
  const last = entries.at(-1);
  if (!last || last.index === undefined) return null;

  const lastEnd = last.index + last[0].length;
  const withComma = last[3]
    ? body
    : `${body.slice(0, last.index)}${last[1]},${last[2]}${body.slice(lastEnd)}`;
  const indentation = /^([ \t]*)/.exec(last[0])?.[1] || "    ";
  const entry = `${indentation}"${escapeForSource(key)}": "${escapeForSource(value)}"`;
  return `${withComma}${closing[1]}${entry}${source.slice(closing.index)}`;
}

export async function atomicWriteCatalog(path, source) {
  const catalogRoot = resolve(projectRoot, "assets/js/i18n");
  const absolutePath = resolve(path);
  const relativePath = relative(catalogRoot, absolutePath);
  if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${sep}`)
      || isAbsolute(relativePath) || !/^[a-z]{2}\.js$/.test(relativePath)) {
    throw new Error(`Refusing unsafe locale catalog output: ${absolutePath}`);
  }
  await writeRegularLocaleFile(catalogRoot, relativePath, source, "utf8");
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  const english = await loadCatalog("en");
  const englishKeys = Object.keys(english);
  let selectedKeys = englishKeys;
  if (options.fromKey !== null || options.throughKey !== null) {
    const first = englishKeys.indexOf(options.fromKey);
    const last = englishKeys.indexOf(options.throughKey);
    if (first < 0 || last < first) throw new TypeError("--from-key and --through-key must name an ordered catalog range");
    selectedKeys = englishKeys.slice(first, last + 1);
  }
  const targets = generatedLocales.filter((locale) => (
    !handMaintained.has(locale.id)
    && (!options.languages || options.languages.includes(locale.id))
  ));

// A misspelled --language used to select nothing and report success, so a run
// meant for one catalog quietly did no work at all.
  if (options.languages) {
    const known = new Set(generatedLocales.map((locale) => locale.id));
    const unknown = options.languages.filter((id) => !known.has(id));
    if (unknown.length) {
      const reviewed = unknown.filter((id) => handMaintained.has(id));
      console.error(`Unknown language(s): ${unknown.join(", ")}`);
      if (reviewed.length) {
        console.error(`${reviewed.join(", ")} are maintained by hand and are never translated by this script.`);
      }
      console.error(`Available: ${generatedLocales.map((locale) => locale.id).join(", ")}`);
      throw new TypeError(`Unknown language(s): ${unknown.join(", ")}`);
    }
  }

  let totalPending = 0;
  let totalWritten = 0;
  const skipped = [];

  for (const locale of targets) {
    const catalog = await loadCatalog(locale.id, english);
    const pending = (options.missingOnly
      ? selectedKeys.filter((key) => typeof catalog[key] !== "string")
      : untranslatedKeys(catalog, english).filter((key) => selectedKeys.includes(key))
    ).slice(0, options.limit);
    totalPending += pending.length;
    if (!pending.length) {
      console.log(`${locale.id}: up to date`);
      continue;
    }
    if (!options.apply) {
      console.log(`${locale.id}: ${pending.length} untranslated`);
      continue;
    }

  // Batched by character count, the same way the generator batches, so one
  // request carries many strings without exceeding what the endpoint accepts.
    const translations = new Map();
    let cursor = 0;
    while (cursor < pending.length) {
      const batch = [];
      let characters = 0;
      while (cursor < pending.length) {
        const candidate = english[pending[cursor]];
        const added = candidate.length + 32;
        if (batch.length && characters + added > 3000) break;
        batch.push(pending[cursor]);
        characters += added;
        cursor += 1;
      }
      const values = await translateBatch(batch.map((key) => english[key]), locale.translate);
      batch.forEach((key, index) => translations.set(key, values[index] || english[key]));
    }

    const catalogPath = resolve(projectRoot, "assets", "js", "i18n", `${locale.id}.js`);
    let source = (await readRegularLocaleFile(resolve(projectRoot, "assets/js/i18n"), `${locale.id}.js`)).toString("utf8");
    let written = 0;
    for (const key of pending) {
      const value = translations.get(key);
      if (!value || value === english[key]) continue;
    // A translation that dropped or invented a placeholder would break string
    // substitution at runtime, so it is refused rather than written.
      if (placeholders(value).join("|") !== placeholders(english[key]).join("|")) {
        skipped.push(`${locale.id}: placeholders changed for ${JSON.stringify(key)}`);
        continue;
      }
      const next = replaceEntry(source, key, value) ?? appendEntry(source, key, value);
      if (next === null) {
        skipped.push(`${locale.id}: could not update catalogue entry for ${JSON.stringify(key)}`);
        continue;
      }
      source = next;
      written += 1;
    }
    await atomicWriteCatalog(catalogPath, source);
    totalWritten += written;
    console.log(`${locale.id}: translated ${written} of ${pending.length}`);
  }

  if (skipped.length) {
    console.log("\nLeft in English:");
    skipped.forEach((line) => console.log(`  ${line}`));
  }
  console.log(options.apply
    ? `\nTranslated ${totalWritten} entries across ${targets.length} catalog(s).`
    : `\n${totalPending} untranslated entries across ${targets.length} catalog(s). Re-run with --apply.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
