import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { normalizeCoveragePath } from "../scripts/coverage-path.mjs";

test("coverage source paths reject traversal and external absolute paths", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars coverage path-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const source = resolve(root, "assets/js/app-modules/example.js");
  assert.equal(normalizeCoveragePath(source, root), "assets/js/app-modules/example.js");
  assert.equal(normalizeCoveragePath(pathToFileURL(source).href, root), "assets/js/app-modules/example.js");
  if (process.platform === "win32") {
    const lowerDrive = source.replace(/^([A-Z]):/, (_match, drive) => `${drive.toLowerCase()}:`);
    assert.equal(normalizeCoveragePath(lowerDrive, root), "assets/js/app-modules/example.js");
  }
  assert.equal(normalizeCoveragePath("assets/js/../../../../private.js", root), "");
  assert.equal(normalizeCoveragePath("assets\\js\\..\\..\\private.js", root), "");
  assert.equal(normalizeCoveragePath("../assets/js/private.js", root), "");
  assert.equal(normalizeCoveragePath(resolve(root, "../private.js"), root), "");
});
