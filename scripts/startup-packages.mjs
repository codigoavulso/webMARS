import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { brotliCompress, brotliDecompressSync, constants, gzip, gunzipSync } from "node:zlib";

const loaderPath = "assets/js/app.bundle.js";
const enginePath = "assets/js/app-modules/startup-engine.js";
const uiPath = "assets/js/app-modules/startup-ui.js";
const compilerPath = "assets/js/app-modules/17-mini-c-compiler.js";
const resourcesPath = "assets/startup-resources.json";
const englishPath = "assets/js/i18n/en.js";

const startupPaths = new Set([
  loaderPath, enginePath, uiPath, compilerPath, resourcesPath,
  "assets/css/styles.css", "assets/js/app-version.js", "assets/js/build-update.js",
  "assets/js/usage-metrics.js", "assets/js/active-heartbeat.js", "webmars-config.js"
]);

export function isStartupCompressiblePath(path) {
  return startupPaths.has(path)
    || /^assets\/js\/i18n\/[a-z]{2}\.js$/.test(path)
    || /^assets\/js\/app-modules\/startup-ui\.[a-z]{2}\.js$/.test(path);
}

export const startupEncodingSuffixes = Object.freeze({ br: ".br", gzip: ".gz" });

export function isStartupSidecar(path) {
  return Object.values(startupEncodingSuffixes).some(suffix =>
    path.endsWith(suffix) && isStartupCompressiblePath(path.slice(0, -suffix.length)));
}

function scriptPaths(loader, name) {
  const match = loader.match(new RegExp(`\\bconst ${name} = (\\[[\\s\\S]*?\\]);`));
  if (!match) throw new Error(`Missing ${name} in ${loaderPath}`);
  // The development loader uses the same checked-in script order as the build.
  const paths = JSON.parse(match[1].replace(/,\s*\]$/, "]"));
  if (!paths.length || !paths.every(path => /^\.\/assets\/js\/(?:app-modules|reference)\/[\w.-]+\.js$/.test(path))) {
    throw new Error(`Invalid startup script paths in ${name}`);
  }
  return paths.map(path => path.slice(2));
}

function compactEnglish(source) {
  let catalog;
  const WebMarsI18n = { registerLanguage(language, entries) {
    if (language === "en") catalog = entries;
  } };
  runInNewContext(source, { WebMarsI18n }, { filename: englishPath, timeout: 1000 });
  if (!catalog || !Object.keys(catalog).length) throw new Error("Missing English language catalog.");
  // The translator returns the key when the catalog has no entry. The source
  // catalog remains complete for translation generation and coverage checks.
  const overrides = Object.fromEntries(Object.entries(catalog).filter(([key, value]) => key !== value));
  return `window.WebMarsI18n.registerLanguage("en", ${JSON.stringify(overrides)});`;
}

async function resourcePackage(root) {
  const textPaths = ["tools/tools.json", "examples/examples.json", "examples/stable-ids.json", "libs/manifest.json"];
  const entries = await Promise.all(textPaths.map(async path => [path, await readFile(join(root, path), "utf8")]));
  const libraryManifest = JSON.parse(entries.find(([path]) => path === "libs/manifest.json")[1]);
  for (const library of libraryManifest.libraries) {
    if (!/^[\w.-]+\.(c0|h)$/.test(library.path)) throw new Error(`Invalid startup library path: ${library.path}`);
    const path = `libs/${library.path}`;
    entries.push([path, await readFile(join(root, path), "utf8")]);
  }

  const images = (await readdir(join(root, "assets/images")))
    .filter(path => /^(?:\w+16\.png|favicon\.ico)$/.test(path)).sort();
  for (const image of images) {
    const path = `assets/images/${image}`;
    const type = image.endsWith(".png") ? "image/png" : "image/x-icon";
    const bytes = await readFile(join(root, path));
    entries.push([path, `data:${type};base64,${bytes.toString("base64")}`]);
  }
  return Buffer.from(JSON.stringify({ files: Object.fromEntries(entries) }));
}

const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

async function compressionSidecars(path, content, brotliQuality) {
  const [br, gz] = await Promise.all([
    compressBrotli(content, { params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_QUALITY]: brotliQuality
    } }),
    compressGzip(content, { level: 9 })
  ]);
  if (!brotliDecompressSync(br).equals(content) || !gunzipSync(gz).equals(content)) {
    throw new Error(`Compressed startup asset differs from ${path}`);
  }
  return [[`${path}.br`, br], [`${path}.gz`, gz]];
}

export async function generateStartupPackages(root) {
  const brotliQuality = Number(process.env.WEBMARS_BROTLI_QUALITY ?? 11);
  if (!Number.isInteger(brotliQuality) || brotliQuality < 0 || brotliQuality > 11) {
    throw new Error("WEBMARS_BROTLI_QUALITY must be an integer from 0 to 11.");
  }
  const { transform } = await import("esbuild");
  const source = path => readFile(join(root, path), "utf8");
  const loader = await source(loaderPath);
  const engineSources = await Promise.all(scriptPaths(loader, "ENGINE_MODULE_SCRIPTS").map(source));
  const uiSources = await Promise.all(scriptPaths(loader, "APP_MODULE_SCRIPTS").map(source));
  const english = compactEnglish(await source(englishPath));
  const minifyScript = async (path, scripts) => {
    // A classic script preserves the shared top-level bindings used across
    // stages. Adding an ESM or IIFE wrapper would hide those bindings.
    const output = await transform(scripts.join("\n;\n"), {
      sourcefile: path, loader: "js", charset: "utf8", minify: true, keepNames: true,
      legalComments: "inline"
    });
    return Buffer.from(output.code);
  };

  const generated = new Map(await Promise.all([
    minifyScript(enginePath, engineSources).then(content => [enginePath, content]),
    source(compilerPath).then(code => minifyScript(compilerPath, [code])).then(content => [compilerPath, content]),
    resourcePackage(root).then(content => [resourcesPath, content])
  ]));

  const languageManifest = JSON.parse(await source("assets/js/i18n/languages.json"));
  const locales = languageManifest.languages.map(file => {
    if (!/^[a-z]{2}\.js$/.test(file)) throw new Error(`Invalid startup language catalog: ${file}`);
    return `assets/js/i18n/${file}`;
  });
  const ui = await minifyScript(uiPath, uiSources);
  const fallback = Buffer.from(english + "\n");
  generated.set(uiPath, Buffer.concat([fallback, ui]));
  const localized = await Promise.all(locales.filter(path => path !== englishPath).map(async path => {
    const language = path.slice(-5, -3);
    const localizedPath = uiPath.replace(/\.js$/, `.${language}.js`);
    const catalog = await minifyScript(path, [await source(path)]);
    return [localizedPath, Buffer.concat([fallback, catalog, ui])];
  }));
  for (const [path, content] of localized) generated.set(path, content);

  const compressedPaths = new Set([...startupPaths, ...locales, ...localized.map(([path]) => path)]);
  const sidecars = await Promise.all([...compressedPaths].map(async path => {
    const content = generated.get(path) || await readFile(join(root, path));
    return compressionSidecars(path, content, brotliQuality);
  }));
  for (const [path, content] of sidecars.flat()) generated.set(path, content);
  return generated;
}
