import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scripts = [
  "audit-accessibility.mjs",
  "benchmark.mjs",
  "check-i18n-coverage.mjs",
  "check-static.mjs",
  "cut-changelog.mjs",
  "differential-mars.mjs",
  "generate-locales.mjs",
  "measure-coverage.mjs",
  "mutation-test.mjs",
  "new-tool.mjs",
  "serve.mjs",
  "set-version.mjs"
];

test("CLI scripts only run as their exact entrypoint", async () => {
  for (const script of scripts) {
    const source = await readFile(new URL(`../scripts/${script}`, import.meta.url), "utf8");
    assert.match(
      source,
      /process\.argv\[1\]\s*&&\s*resolve\(process\.argv\[1\]\) === fileURLToPath\(import\.meta\.url\)/,
      `${script} must compare its exact entrypoint path`
    );
  }
});

test("expensive and mutating script bodies are inside the guarded CLI main", async () => {
  for (const script of ["check-static.mjs", "generate-locales.mjs"]) {
    const source = await readFile(new URL(`../scripts/${script}`, import.meta.url), "utf8");
    const mainStart = source.indexOf("async function main() {");
    const cliGuard = source.lastIndexOf("if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {");
    const mainCall = source.lastIndexOf("await main();");

    assert.ok(mainStart >= 0 && cliGuard > mainStart && mainCall > cliGuard,
      `${script} must keep its side effects inside a guarded main`);
  }
});

test("importing the static server does not consume the importing CLI arguments", () => {
  const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
  const serveUrl = new URL("../scripts/serve.mjs", import.meta.url).href;
  const script = [
    'process.argv.push("--port", "--root");',
    `await import(${JSON.stringify(serveUrl)});`,
    'process.stdout.write("import-safe\\n");'
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: projectRoot,
    encoding: "utf8",
    timeout: 5_000
  });

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /import-safe/);
});
