import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readCoverageSource } from "../scripts/coverage-input.mjs";

test("coverage source reader accepts local files and rejects traversal", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });
  await writeFile(join(root, "assets", "js", "module.js"), "export const local = true;\n", "utf8");

  assert.equal(await readCoverageSource(root, "assets/js/module.js"), "export const local = true;\n");
  await assert.rejects(readCoverageSource(root, "assets/js/../../private.js"), /unsafe coverage source path/);
});

test("coverage source reader refuses hard links rather than reading outside data", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-source-hardlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outside = join(root, "private.js");
  const targetDirectory = join(root, "tools");
  const target = join(targetDirectory, "module.js");
  await mkdir(targetDirectory);
  await writeFile(outside, "private source", "utf8");
  try {
    await link(outside, target);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`hard links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(readCoverageSource(root, "tools/module.js"), /non-regular or linked coverage source/);
  assert.equal(await readFile(outside, "utf8"), "private source");
});

test("coverage source reader refuses symbolic links", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-source-symlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outside = join(root, "private.js");
  const target = join(root, "module.js");
  await writeFile(outside, "private source", "utf8");
  try {
    await symlink(outside, target, "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error?.code)) {
      t.skip(`file links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(readCoverageSource(root, "module.js"), /non-regular or linked coverage source/);
  assert.equal(await readFile(outside, "utf8"), "private source");
});
