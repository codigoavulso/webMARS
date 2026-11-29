import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { copyFixtureScripts } from "./helpers/script-fixture.mjs";

const run = promisify(execFile);

test("version bump refuses a hard-linked target before changing any declaration", async (t) => {
  const sandbox = await mkdtemp(join(tmpdir(), "webmars-version-hardlink-"));
  try {
    const fixtures = await prepareVersionFixture(sandbox);

    const target = resolve(sandbox, "docs/technical-summary.md");
    const alias = resolve(sandbox, "protected-technical-summary.md");
    try {
      await link(target, alias);
    } catch (error) {
      if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
        t.skip(`hard links are unavailable: ${error.code}`);
        return;
      }
      throw error;
    }

    const error = await run(process.execPath, ["scripts/set-version.mjs", "0.9.0"], { cwd: sandbox, timeout: 30000 })
      .then(() => null, (failure) => failure);
    assert.ok(error, "the version bump must reject a hard-linked target");
    assert.match(error.stderr, /regular, unlinked file/);
    for (const [file, contents] of Object.entries(fixtures)) assert.equal(await readFile(resolve(sandbox, file), "utf8"), contents);
    assert.equal(await readFile(alias, "utf8"), fixtures["docs/technical-summary.md"]);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("version bump refuses a symlinked parent before changing any declaration", async (t) => {
  const sandbox = await mkdtemp(join(tmpdir(), "webmars-version-parent-link-"));
  try {
    const externalDocs = resolve(sandbox, "external-docs");
    const fixtures = await prepareVersionFixture(sandbox, externalDocs);

    try {
      await symlink(externalDocs, resolve(sandbox, "docs"), process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
        t.skip(`directory symlinks are unavailable: ${error.code}`);
        return;
      }
      throw error;
    }

    const error = await run(process.execPath, ["scripts/set-version.mjs", "0.9.0"], { cwd: sandbox, timeout: 30000 })
      .then(() => null, (failure) => failure);
    assert.ok(error, "the version bump must reject a symlinked parent");
    assert.match(error.stderr, /real directory/);
    for (const [file, contents] of Object.entries(fixtures)) {
      assert.equal(await readFile(resolve(sandbox, file), "utf8"), contents);
    }
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

async function prepareVersionFixture(sandbox, docsRoot = resolve(sandbox, "docs")) {
  const version = "0.8.0";
  const fixtures = {
    "package.json": JSON.stringify({ name: "webmars", version }),
    "package-lock.json": JSON.stringify({ name: "webmars", version, packages: { "": { name: "webmars", version } } }),
    "assets/js/app-version.js": `const APP_VERSION = "${version}";`,
    "index.html": `one?v=${version} two?v=${version}`,
    "README.md": `# webMARS v${version}\n\n## Highlights in v${version}\n`,
    "CITATION.cff": `version: "${version}"\n`,
    "docs/code-architecture.md": `webMARS v${version}, then v${version}\n`,
    "docs/portability.md": `**webMARS ${version}.**\n`,
    "docs/technical-summary.md": `webMARS ${version}, and webMARS ${version}\n`
  };
  await copyFixtureScripts(sandbox);
  for (const [file, contents] of Object.entries(fixtures)) {
    const destination = file.startsWith("docs/")
      ? resolve(docsRoot, file.slice("docs/".length))
      : resolve(sandbox, file);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents, "utf8");
  }
  return fixtures;
}
