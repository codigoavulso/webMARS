import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  cleanWorkspace,
  MAX_CLEANUP_DIRECTORY_ENTRIES,
  planWorkspaceCleanup
} from "../scripts/clean-workspace.mjs";

test("cleanup refuses a linked workspace root without deleting its target data", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-clean-root-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const actualRoot = join(parent, "actual-workspace");
  const linkedRoot = join(parent, "workspace-alias");
  const protectedFile = join(actualRoot, "coverage", "raw", "keep.json");
  await mkdir(join(actualRoot, "coverage", "raw"), { recursive: true });
  await writeFile(join(actualRoot, "package.json"), JSON.stringify({ version: "0.8.0" }));
  await writeFile(protectedFile, "preserve this data", "utf8");
  try {
    await symlink(actualRoot, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP"].includes(error?.code)) {
      t.skip(`directory links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(cleanWorkspace(linkedRoot, { apply: true }), /unsafe workspace root/);
  assert.equal(await readFile(protectedFile, "utf8"), "preserve this data");
});

test("cleanup refuses a directory masquerading as a release archive", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-clean-archive-type-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveDirectory = join(root, "dist", "webmars-0.7.0.zip");
  const protectedFile = join(archiveDirectory, "keep.txt");
  await mkdir(archiveDirectory, { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.8.0" }), "utf8");
  await writeFile(protectedFile, "preserve this unexpected directory", "utf8");

  await assert.rejects(
    cleanWorkspace(root, { apply: true }),
    /unexpected cleanup target type/
  );
  assert.equal(await readFile(protectedFile, "utf8"), "preserve this unexpected directory");
});

test("cleanup rejects excessive generated-directory depth before removing anything", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-clean-depth-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.8.0" }), "utf8");
  let nested = join(root, "tmp", "pdfs");
  await mkdir(nested, { recursive: true });
  for (let depth = 0; depth < 65; depth += 1) {
    nested = join(nested, "d");
    await mkdir(nested);
  }
  const protectedFile = join(nested, "keep.pdf");
  await writeFile(protectedFile, "preserve", "utf8");

  await assert.rejects(cleanWorkspace(root, { apply: true }), /64-level depth limit/);
  assert.equal(await readFile(protectedFile, "utf8"), "preserve");
});

test.skip("cleanup bounds the initial release-directory inventory", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-clean-inventory-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const distribution = join(root, "dist");
  await mkdir(distribution);
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.8.0" }), "utf8");
  for (let index = 0; index <= MAX_CLEANUP_DIRECTORY_ENTRIES; index += 1) {
    await mkdir(join(distribution, `unrelated-${index}`));
  }

  await assert.rejects(
    planWorkspaceCleanup(root),
    new RegExp(`directory contains more than ${MAX_CLEANUP_DIRECTORY_ENTRIES} entries`)
  );
  assert.equal((await readdir(distribution)).length, MAX_CLEANUP_DIRECTORY_ENTRIES + 1);
});
