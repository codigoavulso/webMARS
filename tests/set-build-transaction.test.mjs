import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readRegularLocaleFile, writeRegularLocaleFile } from "../scripts/locale-input-safety.mjs";
import { stampBuild } from "../scripts/set-build.mjs";

test("build stamping rolls back the version file if cache-reference publication fails", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-stamp-rollback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });

  const versionPath = "assets/js/app-version.js";
  const indexPath = "index.html";
  const originalVersion = 'const APP_BUILD = "202603.14.1200";\n';
  const originalIndex = '<script src="./assets/js/app.js?b=202603.14.1200"></script>\n';
  await writeFile(join(root, versionPath), originalVersion, "utf8");
  await writeFile(join(root, indexPath), originalIndex, "utf8");

  let writes = 0;
  const operations = {
    readFile: (workspace, path) => readRegularLocaleFile(workspace, path),
    async writeFile(workspace, path, contents, encoding) {
      writes += 1;
      if (writes === 2) throw new Error("simulated index publication failure");
      return writeRegularLocaleFile(workspace, path, contents, encoding);
    }
  };
  await assert.rejects(
    stampBuild(new Date("2026-03-14T12:34:00Z"), root, operations),
    /simulated index publication failure/
  );
  assert.equal(await readFile(join(root, versionPath), "utf8"), originalVersion);
  assert.equal(await readFile(join(root, indexPath), "utf8"), originalIndex);
  assert.equal(writes, 3, "rollback should restore the successfully updated version file");
});

test("build rollback preserves a concurrent edit to an already-published target", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-stamp-concurrent-edit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });

  const versionPath = "assets/js/app-version.js";
  const indexPath = "index.html";
  const originalVersion = 'const APP_BUILD = "202603.14.1200";\n';
  const originalIndex = '<script src="./assets/js/app.js?b=202603.14.1200"></script>\n';
  const concurrentVersion = 'const APP_BUILD = "202603.14.1250";\n';
  await writeFile(join(root, versionPath), originalVersion, "utf8");
  await writeFile(join(root, indexPath), originalIndex, "utf8");

  let writes = 0;
  const operations = {
    readFile: (workspace, path) => readRegularLocaleFile(workspace, path),
    async writeFile(workspace, path, contents, encoding) {
      writes += 1;
      if (writes === 2) {
        await writeRegularLocaleFile(workspace, versionPath, concurrentVersion, "utf8");
        throw new Error("simulated index publication failure");
      }
      return writeRegularLocaleFile(workspace, path, contents, encoding);
    }
  };
  await assert.rejects(
    stampBuild(new Date("2026-03-14T12:34:00Z"), root, operations),
    error => error instanceof AggregateError && /rollback operation/.test(error.message)
  );
  assert.equal(await readFile(join(root, versionPath), "utf8"), concurrentVersion);
  assert.equal(await readFile(join(root, indexPath), "utf8"), originalIndex);
  assert.equal(writes, 2, "rollback must not write over the concurrent version");
});
