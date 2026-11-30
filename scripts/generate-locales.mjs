import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
  generatedLocales, loadCatalog, placeholders, prepareTranslationBatch, shouldTranslate,
  technicalTokenSource, unmaskTechnicalText
} from "./locale-catalogs.mjs";
import { readBoundedJson } from "./read-bounded-json.mjs";
import { cancelResponseBody, fetchTranslationWithTimeout } from "./translation-http.mjs";
import {
  collectSharedExamplePaths, listRegularLocaleFiles, readRegularLocaleFile, writeRegularLocaleFile
} from "./locale-input-safety.mjs";
import { isExampleSourceFile, preserveExampleOutput } from "./example-output-localization.mjs";

async function main() {
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceLanguage = "en";
const uiOverrides = {
  zh: { Bench: "性能测试", Assemble: "汇编", Go: "继续运行", Step: "单步执行", Backstep: "撤销单步" },
  hi: { Run: "चलाएँ", Bench: "प्रदर्शन परीक्षण", Assemble: "असेंबल करें", Go: "चलाएँ", Step: "एक चरण", Backstep: "पिछला चरण" },
  ar: { Bench: "اختبار الأداء", Compile: "ترجمة", Assemble: "تجميع", Go: "تشغيل", Step: "خطوة واحدة", Backstep: "خطوة للخلف" },
  fr: { View: "Affichage", Run: "Exécuter", Bench: "Performances", Go: "Continuer", Step: "Pas à pas", Backstep: "Revenir d’un pas" },
  bn: { Bench: "কর্মক্ষমতা পরীক্ষা", Assemble: "অ্যাসেম্বল", Go: "চালান", Step: "এক ধাপ", Backstep: "এক ধাপ পিছনে" },
  ru: { View: "Вид", Run: "Выполнение", Bench: "Тесты производительности", Go: "Продолжить", Backstep: "Шаг назад" },
  id: { File: "Berkas", Bench: "Uji kinerja", Assemble: "Rakit", Go: "Jalankan", Backstep: "Langkah mundur" },
  de: { File: "Datei", Run: "Ausführen", Bench: "Leistungstest", Assemble: "Assemblieren", Go: "Fortsetzen", Step: "Einzelschritt", Backstep: "Schritt zurück" },
  ja: { Run: "実行", Bench: "ベンチマーク", Assemble: "アセンブル", Go: "続行", Step: "ステップ実行", Backstep: "ステップ戻し" },
  ko: { Run: "실행", Bench: "벤치마크", Assemble: "어셈블", Go: "계속 실행", Step: "한 단계 실행", Backstep: "한 단계 뒤로" },
  tr: { Run: "Çalıştır", Bench: "Başarım testi", Assemble: "Assemble et", Go: "Sürdür", Step: "Tek adım", Backstep: "Bir adım geri" },
  vi: { Run: "Chạy", Bench: "Đo hiệu năng", Assemble: "Dịch hợp ngữ", Go: "Tiếp tục chạy", Step: "Chạy từng bước", Backstep: "Lùi một bước" },
  ur: { File: "فائل", Run: "چلائیں", Bench: "کارکردگی جانچ", Assemble: "اسمبل کریں", Go: "جاری رکھیں", Step: "ایک قدم", Backstep: "ایک قدم پیچھے" },
  it: { Run: "Esegui", Bench: "Prestazioni", Assemble: "Assembla", Go: "Continua", Step: "Passo singolo", Backstep: "Passo indietro" },
  pl: { Run: "Uruchom", Bench: "Test wydajności", Assemble: "Asembluj", Go: "Kontynuuj", Step: "Krok", Backstep: "Krok wstecz" },
  fa: { File: "پرونده", Run: "اجرا", Bench: "آزمون کارایی", Assemble: "اسمبل", Go: "ادامه", Step: "یک گام", Backstep: "یک گام به عقب" },
  th: { Run: "รัน", Bench: "ทดสอบประสิทธิภาพ", Assemble: "แอสเซมเบิล", Go: "ทำงานต่อ", Step: "ทีละขั้น", Backstep: "ย้อนกลับหนึ่งขั้น" }
};

const protectedTechnicalText = new RegExp(technicalTokenSource);

const cachePath = join(tmpdir(), "webmars-generated-locales-cache.json");
let cache = {};
let cacheContents;
try {
  cacheContents = (await readRegularLocaleFile(tmpdir(), basename(cachePath))).toString("utf8");
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
if (cacheContents) {
  try {
    const parsed = JSON.parse(cacheContents);
    cache = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    cache = {};
  }
}

// Windows virus scanners, editors and file watchers hold brief locks on files
// the generator has just written, which surfaces as a transient open failure.
// Retrying a few times keeps a full run from dying thousands of files in.
const transientWriteCodes = new Set(["UNKNOWN", "EBUSY", "EPERM", "EACCES"]);

async function writeFileWithRetry(path, data, encoding) {
  const absolutePath = resolve(path);
  let root = projectRoot;
  let relativePath = relative(projectRoot, absolutePath);
  if (absolutePath === resolve(cachePath)) {
    root = tmpdir();
    relativePath = basename(cachePath);
  } else if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${sep}`)
      || isAbsolute(relativePath)) {
    throw new Error(`Locale output is outside the project: ${absolutePath}`);
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      await writeRegularLocaleFile(root, relativePath, data, encoding || "utf8");
      return;
    } catch (error) {
      if (attempt >= 6 || !transientWriteCodes.has(error?.code)) throw error;
      await delay(200 * (2 ** attempt));
    }
  }
}

function technicalTokens(text) {
  return String(text).match(new RegExp(technicalTokenSource, "g")) || [];
}

async function translateWithLiteralTechnicalTokens(source, target) {
  const parts = String(source).split(new RegExp(`(${technicalTokenSource})`, "g"));
  const prose = [];
  const locations = [];
  parts.forEach((part, index) => {
    if (!part || technicalTokens(part).length === 1 && technicalTokens(part)[0] === part) return;
    const match = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const body = match?.[2] || "";
    if (!shouldTranslate(body)) return;
    prose.push(body);
    locations.push({ index, prefix: match[1], suffix: match[3] });
  });
  const localized = prose.length ? await translateBatch(prose, target) : [];
  locations.forEach((location, index) => {
    parts[location.index] = `${location.prefix}${localized[index]}${location.suffix}`;
  });
  return parts.join("");
}

function translatedPayload(response) {
  if (!Array.isArray(response?.[0])) return "";
  return response[0].map((entry) => String(entry?.[0] ?? "")).join("");
}

async function requestTranslation(text, target, attempt = 0) {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", sourceLanguage);
  url.searchParams.set("tl", target);
  url.searchParams.set("dt", "t");
  url.searchParams.set("q", text);
  try {
    const response = await fetchTranslationWithTimeout(url, {
      headers: { "User-Agent": "webMARS locale generator" }
    });
    if (!response.ok) {
      cancelResponseBody(response);
      throw new Error(`HTTP ${response.status}`);
    }
    const translated = translatedPayload(await readBoundedJson(response));
    if (!translated) throw new Error("empty translation response");
    await delay(70);
    return translated;
  } catch (error) {
    if (error?.code === "ERR_RESPONSE_TOO_LARGE") throw error;
    if (attempt >= 5) throw error;
    await delay(500 * (2 ** attempt));
    return requestTranslation(text, target, attempt + 1);
  }
}

async function translateBatch(items, target) {
  const { prepared, payload } = prepareTranslationBatch(items);
  const translated = await requestTranslation(payload, target);
  const parts = translated.split(/\s*\[\[\[\s*WMSEP\d{4}\s*\]\]\]\s*/g);
  if (parts.length !== items.length) {
    const output = [];
    for (const item of items) output.push(await translateBatch([item], target));
    return output.flat();
  }
  return parts.map((part, index) => unmaskTechnicalText(part, prepared[index].tokens).trim());
}

async function translateMany(values, target) {
  const output = new Array(values.length);
  const pending = [];
  values.forEach((rawValue, index) => {
    const value = String(rawValue ?? "");
    const key = protectedTechnicalText.test(value)
      ? `technical-v2\u0000${target}\u0000${value}`
      : `${target}\u0000${value}`;
    if (!shouldTranslate(value)) output[index] = value;
    else if (Object.hasOwn(cache, key)) output[index] = cache[key];
    else pending.push({ index, key, value });
  });

  let cursor = 0;
  while (cursor < pending.length) {
    const batch = [];
    let characters = 0;
    while (cursor < pending.length) {
      const candidate = pending[cursor];
      const added = candidate.value.length + 32;
      if (batch.length && characters + added > 3200) break;
      batch.push(candidate);
      characters += added;
      cursor += 1;
    }
    const translated = await translateBatch(batch.map((item) => item.value), target);
    batch.forEach((item, index) => {
      const value = translated[index] || item.value;
      output[item.index] = value;
      cache[item.key] = value;
    });
    await writeFileWithRetry(cachePath, `${JSON.stringify(cache)}\n`, "utf8");
    process.stdout.write(`  ${target}: ${cursor}/${pending.length}\r`);
  }
  if (pending.length) process.stdout.write("\n");
  let repairedCache = false;
  for (let index = 0; index < values.length; index += 1) {
    const sourceTokens = technicalTokens(values[index]);
    if (!sourceTokens.length) continue;
    const translatedTokens = technicalTokens(output[index]);
    if (/WM(?:TOKEN|SEP)\d*/i.test(output[index]) || JSON.stringify(translatedTokens) !== JSON.stringify(sourceTokens)) {
      output[index] = await translateWithLiteralTechnicalTokens(values[index], target);
      cache[`technical-v2\u0000${target}\u0000${String(values[index])}`] = output[index];
      repairedCache = true;
    }
  }
  if (repairedCache) await writeFileWithRetry(cachePath, `${JSON.stringify(cache)}\n`, "utf8");
  return output;
}

async function repairMessagePlaceholders(source, translated, target) {
  if (JSON.stringify(placeholders(source)) === JSON.stringify(placeholders(translated))) {
    return translated;
  }
  const parts = String(source).split(/(\{[A-Za-z0-9_]+\})/g);
  const prose = parts.filter((part) => part && !/^\{[A-Za-z0-9_]+\}$/.test(part));
  const localizedProse = await translateMany(prose, target);
  let proseIndex = 0;
  return parts.map((part) => (
    /^\{[A-Za-z0-9_]+\}$/.test(part) ? part : (part ? localizedProse[proseIndex++] : part)
  )).join("");
}

async function generateUiCatalog(locale, englishCatalog) {
  const entries = Object.entries(englishCatalog);
  const translated = await translateMany(entries.map(([, value]) => value), locale.translate);
  for (let index = 0; index < entries.length; index += 1) {
    translated[index] = await repairMessagePlaceholders(entries[index][1], translated[index], locale.translate);
  }
  const localized = Object.fromEntries(entries.map(([key], index) => [key, translated[index]]));
  Object.assign(localized, uiOverrides[locale.id] || {});
  const json = JSON.stringify(localized, null, 2).replace(/^\{/u, "  {").replace(/\n\}$/u, "\n  }");
  const source = `(() => {\n  const i18n = typeof window !== "undefined" ? window.WebMarsI18n : globalThis.WebMarsI18n;\n  if (!i18n || typeof i18n.registerLanguage !== "function") return;\n\n  i18n.registerLanguage(${JSON.stringify(locale.id)},${json.slice(2)});\n})();\n`;
  await writeFileWithRetry(resolve(projectRoot, `assets/js/i18n/${locale.id}.js`), source, "utf8");
}

function tokenizeHtml(html) {
  return html.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) || [];
}

function escapeHtmlText(value) {
  return String(value ?? "").replace(/[&<>]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;"
  })[character]);
}

async function translateHtml(html, locale) {
  const tokens = tokenizeHtml(html);
  const translatable = [];
  const locations = [];
  const skipped = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.startsWith("<")) {
      const closing = token.match(/^<\/\s*([A-Za-z0-9-]+)/)?.[1]?.toLowerCase();
      const opening = token.match(/^<\s*([A-Za-z0-9-]+)/)?.[1]?.toLowerCase();
      if (closing && skipped.at(-1) === closing) skipped.pop();
      if (opening && ["code", "pre", "script", "style"].includes(opening) && !/^<\s*\//.test(token)) skipped.push(opening);
      continue;
    }
    if (skipped.length) continue;
    const match = token.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const body = match?.[2] || "";
    if (!shouldTranslate(body)) continue;
    translatable.push(body);
    locations.push({ index, prefix: match[1], suffix: match[3] });
  }
  const translated = await translateMany(translatable, locale.translate);
  locations.forEach((location, index) => {
    tokens[location.index] = `${location.prefix}${escapeHtmlText(translated[index])}${location.suffix}`;
  });
  let output = tokens.join("");
  output = output.replace(/<html\b([^>]*)\blang="en"([^>]*)>/i, (_match, before, after) => (
    `<html${before}lang="${locale.id}"${locale.rtl ? ' dir="rtl"' : ""}${after}>`
  ));
  return output;
}

const STYLESHEET_NAME = "webmars-help.css";

function useSharedStylesheet(html) {
  return html.replace(
    new RegExp(`href="${STYLESHEET_NAME.replace(".", "\\.")}"`, "g"),
    `href="../en/${STYLESHEET_NAME}"`
  );
}

async function generateHelp(locale) {
  const englishRoot = resolve(projectRoot, "help/en");
  const targetRoot = resolve(projectRoot, `help/${locale.id}`);
  for (const relativePath of await listRegularLocaleFiles(englishRoot)) {
    if (relativePath.includes("/")) continue;
    const entryName = relativePath;
    const targetPath = resolve(targetRoot, entryName);
    if (entryName === "help-reference.json") continue;
    // The stylesheet is identical in every locale, so one copy serves them all
    // and the translated pages point back at it. Copies drift: a redesign has
    // to reach twenty directories, and any missed one silently keeps the old
    // look. es and pt already shared it before the generator existed.
    if (entryName === STYLESHEET_NAME) continue;
    if (extname(entryName).toLowerCase() !== ".html" || entryName === "MIPSInstructionSetSong.html") {
      await writeFileWithRetry(targetPath, await readRegularLocaleFile(englishRoot, relativePath));
      continue;
    }
    const html = (await readRegularLocaleFile(englishRoot, relativePath)).toString("utf8");
    const localized = await translateHtml(html, locale);
    await writeFileWithRetry(targetPath, useSharedStylesheet(localized), "utf8");
  }

  const reference = JSON.parse((await readRegularLocaleFile(englishRoot, "help-reference.json")).toString("utf8"));
  const entries = [
    ...(reference.basicInstructions || []),
    ...(reference.extendedInstructions || []),
    ...(reference.directives || [])
  ];
  const translated = await translateMany(entries.map((entry) => entry.description), locale.translate);
  entries.forEach((entry, index) => {
    entry.description = translated[index];
  });
  await writeFileWithRetry(resolve(targetRoot, "help-reference.json"), `${JSON.stringify(reference, null, 2)}\n`, "utf8");
}

// A '#' inside a string literal is data, not a comment: MARS-OS draws one as
// the resize handle and names it in its own hint strings. Scanning past quoted
// spans keeps the translator from eating the closing quote.
function assemblyCommentStart(line) {
  let quote = "";
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "#") return index;
  }
  return -1;
}

function commentSegments(source, extension) {
  const segments = [];
  if ([".asm", ".s"].includes(extension)) {
    let offset = 0;
    for (const line of source.split(/(?<=\n)/)) {
      const marker = assemblyCommentStart(line);
      if (marker >= 0) {
        const raw = line.slice(marker + 1).replace(/[\r\n]+$/, "");
        if (shouldTranslate(raw)) segments.push({
          start: offset + marker + 1, end: offset + marker + 1 + raw.length, text: raw, singleLine: true
        });
      }
      offset += line.length;
    }
    return segments;
  }

  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === "\"" || character === "'") {
      const quote = character;
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") index += 2;
        else if (source[index++] === quote) break;
      }
      continue;
    }
    if (character !== "/" || index + 1 >= source.length) {
      index += 1;
      continue;
    }

    const next = source[index + 1];
    if (next === "/") {
      const start = index + 2;
      let end = start;
      while (end < source.length && !/[\r\n\u2028\u2029]/.test(source[end])) end += 1;
      const text = source.slice(start, end);
      if (!/^\s*@/.test(text) && shouldTranslate(text)) {
        segments.push({ start, end, text, singleLine: true });
      }
      index = end;
      continue;
    }
    if (next === "*") {
      const start = index + 2;
      const close = source.indexOf("*/", start);
      if (close < 0) break;
      const body = source.slice(start, close);
      let localOffset = 0;
      for (const line of body.split(/(?<=\n)/)) {
        const content = line.replace(/[\r\n]+$/, "");
        const prefix = content.match(/^\s*\*?\s*/)?.[0] || "";
        const text = content.slice(prefix.length);
        if (shouldTranslate(text)) {
          const segmentStart = start + localOffset + prefix.length;
          segments.push({ start: segmentStart, end: segmentStart + text.length, text, blockComment: true });
        }
        localOffset += line.length;
      }
      index = close + 2;
      continue;
    }
    index += 1;
  }
  return segments;
}

function sanitizeCommentTranslation(value, segment) {
  let sanitized = String(value ?? "");
  if (segment.singleLine) sanitized = sanitized.replace(/[\r\n\u2028\u2029]+/g, " ");
  if (segment.blockComment) sanitized = sanitized.replace(/\*\//g, "* /");
  return sanitized;
}

async function translateExampleSource(source, extension, locale) {
  const segments = commentSegments(source, extension);
  if (!segments.length) return source;
  const translated = await translateMany(segments.map((segment) => segment.text), locale.translate);
  let output = source;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    output = `${output.slice(0, segment.start)}${sanitizeCommentTranslation(translated[index], segment)}${output.slice(segment.end)}`;
  }
  return output;
}

async function collectSharedCommentIds() {
  const examplesRoot = resolve(projectRoot, "examples");
  const manifest = JSON.parse((await readRegularLocaleFile(examplesRoot, "examples.json")).toString("utf8").replace(/^\uFEFF/, ""));
  const sharedFiles = collectSharedExamplePaths(manifest);
  const comments = new Set();
  for (const path of sharedFiles) {
    const source = (await readRegularLocaleFile(examplesRoot, path)).toString("utf8");
    for (const segment of commentSegments(source, extname(path).toLowerCase())) {
      if (segment.singleLine) comments.add(segment.text.trim());
    }
  }
  const ids = Object.fromEntries([...comments].map(text => [
    text, createHash("sha256").update(text).digest("base64url").slice(0, 10)
  ]));
  if (new Set(Object.values(ids)).size !== comments.size) throw new Error("Duplicate shared comment ID.");
  return ids;
}

async function generateExamples(locale, commentIds, outputSources) {
  const englishRoot = resolve(projectRoot, "examples/en");
  const targetRoot = resolve(projectRoot, `examples/${locale.id}`);
  for (const relativePath of await listRegularLocaleFiles(englishRoot)) {
    // Language-specific catalogs are data owned by their locale. The
    // shared-comment catalog below is merged separately.
    if (!isExampleSourceFile(relativePath)) continue;
    const targetPath = resolve(targetRoot, ...relativePath.split("/"));
    const extension = extname(relativePath).toLowerCase();
    const source = (await readRegularLocaleFile(englishRoot, relativePath)).toString("utf8");
    let previous = "";
    try {
      previous = (await readRegularLocaleFile(targetRoot, relativePath)).toString("utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const localized = preserveExampleOutput(source, previous, extension, outputSources[relativePath],
      key => console.warn(`Review changed example output: ${locale.id}/${relativePath} (${key})`));
    await writeFileWithRetry(targetPath, await translateExampleSource(localized, extension, locale), "utf8");
  }

  const catalogPath = resolve(targetRoot, "shared-comments.json");
  let existing = {};
  try {
    existing = JSON.parse((await readRegularLocaleFile(targetRoot, "shared-comments.json")).toString("utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const byId = {};
  const missing = [];
  for (const [text, id] of Object.entries(commentIds)) {
    const translation = existing.byId?.[id] ?? existing[text];
    if (typeof translation === "string") byId[id] = translation;
    else missing.push(text);
  }
  const translated = await translateMany(missing, locale.translate);
  missing.forEach((text, index) => { byId[commentIds[text]] = translated[index]; });
  await writeFileWithRetry(catalogPath, `${JSON.stringify({ byId }, null, 2)}\n`, "utf8");
}

async function updateLanguageManifests() {
  const allLocales = [
    { id: "en", label: "English", dir: "en" },
    { id: "es", label: "Español", dir: "es" },
    { id: "pt", label: "Português", dir: "pt" },
    ...generatedLocales.map(({ id, label }) => ({ id, label, dir: id }))
  ];
  await writeFileWithRetry(
    resolve(projectRoot, "assets/js/i18n/languages.json"),
    `${JSON.stringify({ languages: allLocales.map(({ id }) => `${id}.js`) }, null, 2)}\n`,
    "utf8"
  );
  await writeFileWithRetry(
    resolve(projectRoot, "help/languages.json"),
    `${JSON.stringify({ defaultLanguage: "en", languages: allLocales }, null, 2)}\n`,
    "utf8"
  );
  const examplesPath = resolve(projectRoot, "examples/examples.json");
  const manifest = JSON.parse((await readRegularLocaleFile(resolve(projectRoot, "examples"), "examples.json")).toString("utf8").replace(/^\uFEFF/, ""));
  manifest.sharedCommentIndex = "shared-comment-keys.json";
  const previousLanguages = manifest.languages;
  manifest.languages = allLocales.map(({ id }) => id);
  for (const example of manifest.examples || []) {
    if (Array.isArray(example.languages) && JSON.stringify(example.languages) === JSON.stringify(previousLanguages)) {
      example.languages = "*";
    }
  }
  await writeFileWithRetry(examplesPath, `${JSON.stringify(manifest, null, 4)}\n`, "utf8");
}

const englishCatalog = await loadCatalog("en");
const outputSources = JSON.parse((await readRegularLocaleFile(resolve(projectRoot, "scripts"), "example-output-sources.json")).toString("utf8"));
const commentIds = await collectSharedCommentIds();
await writeFileWithRetry(resolve(projectRoot, "examples/shared-comment-keys.json"), `${JSON.stringify(commentIds, null, 2)}\n`, "utf8");
for (const locale of generatedLocales) {
  console.log(`Generating ${locale.id} (${locale.label})...`);
  await generateUiCatalog(locale, englishCatalog);
  await generateHelp(locale);
  await generateExamples(locale, commentIds, outputSources);
}
await updateLanguageManifests();
console.log("Locale generation complete.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
