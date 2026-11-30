import assert from "node:assert/strict";
import { mkdtemp, mkdir, link, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  collectSharedExamplePaths, listRegularLocaleFiles, normalizeExampleRelativePath,
  readRegularLocaleFile, writeRegularLocaleFile
} from "../scripts/locale-input-safety.mjs";
import { loadCatalog } from "../scripts/locale-catalogs.mjs";

test("locale input paths reject traversal and collect shared C and Assembly sources", () => {
  assert.equal(normalizeExampleRelativePath("./examples/learn/intro.asm"), "learn/intro.asm");
  assert.equal(normalizeExampleRelativePath("examples/../private.asm"), "");
  assert.equal(normalizeExampleRelativePath("C:\\private.asm"), "");
  assert.deepEqual(collectSharedExamplePaths({ examples: [
    { files: [{ path: "examples/shared.asm", shared: true }, { path: "notes.txt", shared: true }] },
    { files: [{ path: "shared.asm", shared: true }, { path: "park/src/main.c", shared: true },
      { path: "park/src/park.h", shared: true }, { path: "old.c0", shared: true }, { path: "local.c" }] }
  ] }), ["shared.asm", "park/src/main.c", "park/src/park.h", "old.c0"]);
  assert.throws(() => collectSharedExamplePaths({ examples: [
    { files: [{ path: "../../private.asm", shared: true }] }
  ] }), /Unsafe shared example path/);
});

test("catalog loader rejects language values that escape its catalog directory", async () => {
  await assert.rejects(loadCatalog("../../private"), /Unsafe locale input path/);
});

test("locale input reader lists and reads regular files under its root", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-input-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "en");
  await mkdir(join(root, "learn"), { recursive: true });
  await writeFile(join(root, "learn", "intro.asm"), "# safe source\n", "utf8");

  assert.deepEqual(await listRegularLocaleFiles(root), ["learn/intro.asm"]);
  assert.equal((await readRegularLocaleFile(root, "learn/intro.asm")).toString("utf8"), "# safe source\n");
  await assert.rejects(readRegularLocaleFile(root, "../outside.txt"), /Unsafe locale input path/);
});

test("locale input listing rejects excessive directory depth", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-depth-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "en");
  await mkdir(root);
  let current = root;
  for (let depth = 0; depth < 65; depth += 1) {
    current = join(current, "d");
    await mkdir(current);
  }

  await assert.rejects(listRegularLocaleFiles(root), /path exceeds the 64-segment depth limit/);
});

test("locale input reader refuses hard links that could expose another file", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-hardlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "en");
  const outside = join(tempRoot, "private.asm");
  await mkdir(root);
  await writeFile(outside, "private text\n", "utf8");
  try {
    await link(outside, join(root, "linked.asm"));
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`hard links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  await assert.rejects(listRegularLocaleFiles(root), /regular, unlinked file/);
  await assert.rejects(readRegularLocaleFile(root, "linked.asm"), /regular, unlinked file/);
  assert.equal(await readFile(outside, "utf8"), "private text\n");
});

test("locale input reader refuses symbolic links", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-symlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "en");
  const outside = join(tempRoot, "private.asm");
  const outsideDirectory = join(tempRoot, "outside");
  await mkdir(root);
  await mkdir(outsideDirectory);
  await writeFile(outside, "private text\n", "utf8");
  await writeFile(join(outsideDirectory, "private.asm"), "private directory text\n", "utf8");
  try {
    await symlink(outside, join(root, "linked.asm"), "file");
    await symlink(outsideDirectory, join(root, "linked-directory"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`symbolic links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  await assert.rejects(listRegularLocaleFiles(root), /symbolic link/);
  await assert.rejects(readRegularLocaleFile(root, "linked.asm"), /symbolic link/);
  await assert.rejects(readRegularLocaleFile(root, "linked-directory/private.asm"), /real directory/);
});

test("locale output writer creates safe parents and replaces regular files atomically", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-write-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  await mkdir(root);
  await writeFile(join(root, "existing.json"), "old", "utf8");

  await writeRegularLocaleFile(root, "nested/catalog.json", "created", "utf8");
  await writeRegularLocaleFile(root, "existing.json", "replaced", "utf8");
  assert.equal(await readFile(join(root, "nested", "catalog.json"), "utf8"), "created");
  assert.equal(await readFile(join(root, "existing.json"), "utf8"), "replaced");
  await assert.rejects(writeRegularLocaleFile(root, "../outside.json", "escape"), /Unsafe locale output path/);
});

test("locale output writer refuses hard links rather than truncating their other names", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-write-hardlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  const outside = join(tempRoot, "private.json");
  await mkdir(root);
  await writeFile(outside, "private data", "utf8");
  try {
    await link(outside, join(root, "catalog.json"));
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`hard links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  await assert.rejects(writeRegularLocaleFile(root, "catalog.json", "replacement"), /unlinked file/);
  assert.equal(await readFile(outside, "utf8"), "private data");
  assert.equal(await readFile(join(root, "catalog.json"), "utf8"), "private data");
});

test("locale output writer refuses linked target parents", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-locale-write-symlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  const outside = join(tempRoot, "outside");
  const outsideFile = join(tempRoot, "private.json");
  await mkdir(root);
  await mkdir(outside);
  await writeFile(outsideFile, "private data", "utf8");
  try {
    await symlink(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
    await symlink(outsideFile, join(root, "linked-file.json"), "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`directory links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  await assert.rejects(writeRegularLocaleFile(root, "linked/outside.json", "escape"), /real directory/);
  await assert.rejects(writeRegularLocaleFile(root, "linked-file.json", "escape"), /symbolic link/);
  await assert.rejects(readFile(join(outside, "outside.json"), "utf8"), { code: "ENOENT" });
  assert.equal(await readFile(outsideFile, "utf8"), "private data");
});
