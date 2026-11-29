import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  collectTreeFiles, MAX_RELEASE_TREE_DEPTH, MAX_RELEASE_TREE_ENTRIES
} from "../scripts/package-release.mjs";

test("release source scans bound nested depth and total tree entries", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-release-scan-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  let nested = join(root, "assets");
  await mkdir(nested);
  for (let index = 0; index <= MAX_RELEASE_TREE_DEPTH; index += 1) {
    nested = join(nested, `d${index}`);
    await mkdir(nested);
  }
  await assert.rejects(
    collectTreeFiles({ root: "assets", extensions: [".js"] }, root),
    /depth limit/
  );

  const filesRoot = join(root, "bounded");
  await mkdir(filesRoot);
  await writeFile(join(filesRoot, "one.js"), "safe");
  await assert.rejects(
    collectTreeFiles(
      { root: "bounded", extensions: [".js"] },
      root,
      { files: 0, bytes: 0, entries: MAX_RELEASE_TREE_ENTRIES }
    ),
    /entry limit/
  );
});
