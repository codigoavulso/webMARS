import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stampBuild } from "../scripts/set-build.mjs";

test("build stamping refuses to update APP_BUILD when index has no cache-stamped assets", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-stamp-no-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });

  const versionPath = join(root, "assets", "js", "app-version.js");
  const indexPath = join(root, "index.html");
  const originalVersion = 'const APP_BUILD = "202603.14.1200";\n';
  const originalIndex = '<script src="./assets/js/app.js"></script>\n';
  await writeFile(versionPath, originalVersion, "utf8");
  await writeFile(indexPath, originalIndex, "utf8");

  await assert.rejects(
    stampBuild(new Date("2026-03-14T12:34:00Z"), root),
    /cache-stamped asset reference/
  );
  assert.equal(await readFile(versionPath, "utf8"), originalVersion);
  assert.equal(await readFile(indexPath, "utf8"), originalIndex);

  const stampedInput = '<script src="./assets/js/app.js?b=202603.14.1200"></script>\n';
  await writeFile(indexPath, stampedInput, "utf8");
  assert.equal(await stampBuild(new Date("2026-03-14T12:34:00Z"), root), "202603.14.1234");
  assert.equal(await readFile(versionPath, "utf8"), 'const APP_BUILD = "202603.14.1234";\n');
  assert.equal(
    await readFile(indexPath, "utf8"),
    '<script src="./assets/js/app.js?b=202603.14.1234"></script>\n'
  );
});
