import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { brotliCompress, brotliDecompressSync, constants, gzip, gunzipSync } from "node:zlib";
import { englishCatalogPath, resourcePackagePath, startupStages } from "../assets/js/startup.mjs";

const loaderPath = "assets/js/app.bundle.js";
const startupModulePath = "assets/js/startup.mjs";

const startupPaths = new Set([
  loaderPath, resourcePackagePath, ...Object.values(startupStages).map(stage => stage.bundle),
  "assets/js/app-modules/19-usage-statistics.js",
  "assets/js/app-modules/19-user-messaging.js",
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

function compactEnglish(source) {
  let catalog;
  const WebMarsI18n = { registerLanguage(language, entries) {
    if (language === "en") catalog = entries;
  } };
  runInNewContext(source, { WebMarsI18n }, { filename: englishCatalogPath, timeout: 1000 });
  if (!catalog || !Object.keys(catalog).length) throw new Error("Missing English language catalog.");
  // The translator returns the key when the catalog has no entry. The source
  // catalog remains complete for translation generation and coverage checks.
  const overrides = Object.fromEntries(Object.entries(catalog).filter(([key, value]) => key !== value));
  return `window.WebMarsI18n.registerLanguage("en", ${JSON.stringify(overrides)});`;
}

function resourcePackage(files, bytes) {
  const textPaths = ["tools/tools.json", "examples/examples.json", "examples/stable-ids.json", "libs/manifest.json"];
  const entries = textPaths.map(path => [path, bytes(path).toString("utf8")]);
  const libraryManifest = JSON.parse(entries.find(([path]) => path === "libs/manifest.json")[1]);
  for (const library of libraryManifest.libraries) {
    if (!/^[\w.-]+\.(c0|h)$/.test(library.path)) throw new Error(`Invalid startup library path: ${library.path}`);
    const path = `libs/${library.path}`;
    entries.push([path, bytes(path).toString("utf8")]);
  }

  const images = [...files.keys()]
    .filter(path => /^assets\/images\/(?:\w+16\.png|favicon\.ico)$/.test(path)).sort();
  for (const path of images) {
    const type = path.endsWith(".png") ? "image/png" : "image/x-icon";
    entries.push([path, `data:${type};base64,${bytes(path).toString("base64")}`]);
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

export async function generateStartupPackages(files) {
  const brotliQuality = Number(process.env.WEBMARS_BROTLI_QUALITY ?? 11);
  if (!Number.isInteger(brotliQuality) || brotliQuality < 0 || brotliQuality > 11) {
    throw new Error("WEBMARS_BROTLI_QUALITY must be an integer from 0 to 11.");
  }
  const { transform } = await import("esbuild");
  function bytes(path) {
    const content = files.get(path);
    if (!content) throw new Error(`Missing startup input: ${path}`);
    return content;
  }
  const source = path => bytes(path).toString("utf8");
  const startupBytes = bytes(startupModulePath);
  // Resolve the plan from the release snapshot used to generate the loader.
  const { startupStages: stages } = await import(`data:text/javascript;base64,${startupBytes.toString("base64")}`);
  const engineSources = stages.engine.sources.map(source);
  engineSources.push(compactEnglish(source(englishCatalogPath)));
  const minifyScript = async (path, scripts) => {
    // A classic script preserves the shared top-level bindings used across
    // stages. Adding an ESM or IIFE wrapper would hide those bindings.
    const output = await transform(scripts.join("\n;\n"), {
      sourcefile: path, loader: "js", charset: "utf8", minify: true, keepNames: true,
      legalComments: "inline"
    });
    return Buffer.from(output.code);
  };

  // Production retains one loader request. The ES module and its testable
  // exports are compiled into a private classic script for the HTML shell.
  const loader = transform(`${startupBytes.toString("utf8")}\nvoid startWebMars(window, document);\n`, {
    sourcefile: startupModulePath, loader: "js", format: "iife", charset: "utf8", minify: true
  });
  const generated = new Map(await Promise.all([
    loader.then(output => [loaderPath, Buffer.from(output.code)]),
    minifyScript(stages.engine.bundle, engineSources).then(content => [stages.engine.bundle, content]),
    minifyScript(stages.interface.bundle, stages.interface.sources.map(source)).then(content => [stages.interface.bundle, content]),
    minifyScript(stages.compiler.bundle, stages.compiler.sources.map(source)).then(content => [stages.compiler.bundle, content]),
    [resourcePackagePath, resourcePackage(files, bytes)]
  ]));

  const languageManifest = JSON.parse(source("assets/js/i18n/languages.json"));
  const locales = languageManifest.languages.map(file => {
    if (!/^[a-z]{2}\.js$/.test(file)) throw new Error(`Invalid startup language catalog: ${file}`);
    return `assets/js/i18n/${file}`;
  });
  const compressedPaths = new Set([...startupPaths, ...locales]);
  const sidecars = await Promise.all([...compressedPaths].map(path =>
    compressionSidecars(path, generated.get(path) || bytes(path), brotliQuality)));
  for (const [path, content] of sidecars.flat()) generated.set(path, content);
  return generated;
}
