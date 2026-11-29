import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stampBuild } from "../scripts/set-build.mjs";

test("build stamping rejects ambiguous declarations and updates a single valid one", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-stamp-duplicate-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });

  const versionPath = join(root, "assets", "js", "app-version.js");
  const indexPath = join(root, "index.html");
  const originalVersion = [
    'const APP_BUILD = "202603.14.1200";',
    'const APP_BUILD = "202603.14.1201";',
    ""
  ].join("\n");
  const originalIndex = '<script src="./assets/js/app.js?b=202603.14.1200"></script>\n';
  await writeFile(versionPath, originalVersion, "utf8");
  await writeFile(indexPath, originalIndex, "utf8");

  await assert.rejects(
    stampBuild(new Date("2026-03-14T12:34:00Z"), root),
    /exactly one valid APP_BUILD declaration, found 2/
  );
  assert.equal(await readFile(versionPath, "utf8"), originalVersion);
  assert.equal(await readFile(indexPath, "utf8"), originalIndex);

  await writeFile(versionPath, '  const APP_BUILD = "202603.14.1200";\n', "utf8");
  const build = await stampBuild(new Date("2026-03-14T12:34:00Z"), root);
  assert.equal(build, "202603.14.1234");
  assert.equal(await readFile(versionPath, "utf8"), '  const APP_BUILD = "202603.14.1234";\n');
  assert.equal(await readFile(indexPath, "utf8"), '<script src="./assets/js/app.js?b=202603.14.1234"></script>\n');

  await writeFile(versionPath, '  const APP_BUILD = "202603.14.1234";\r\n', "utf8");
  await writeFile(indexPath, '<script src="./assets/js/app.js?b=202603.14.1234"></script>\r\n', "utf8");
  const crlfBuild = await stampBuild(new Date("2026-03-14T12:35:00Z"), root);
  assert.equal(crlfBuild, "202603.14.1235");
  assert.equal(await readFile(versionPath, "utf8"), '  const APP_BUILD = "202603.14.1235";\r\n');
  assert.equal(await readFile(indexPath, "utf8"), '<script src="./assets/js/app.js?b=202603.14.1235"></script>\r\n');
});
