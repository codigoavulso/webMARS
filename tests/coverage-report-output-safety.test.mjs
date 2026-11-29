import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeCoverageReport } from "../scripts/coverage-output.mjs";

test("coverage report safely atomically replaces a regular file", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-coverage-report-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  await mkdir(join(root, "docs"), { recursive: true });
  const target = join(root, "docs", "coverage-report.md");
  await writeFile(target, "old report", "utf8");

  await writeCoverageReport(root, "new report\n");
  assert.equal(await readFile(target, "utf8"), "new report\n");
});

test("coverage report refuses hard-linked targets without changing the other name", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-coverage-report-hardlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  const docs = join(root, "docs");
  const outside = join(tempRoot, "private.md");
  await mkdir(docs, { recursive: true });
  await writeFile(outside, "preserve this content", "utf8");
  try {
    await link(outside, join(docs, "coverage-report.md"));
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`hard links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(writeCoverageReport(root, "overwrite"), /unsafe coverage report target/);
  assert.equal(await readFile(outside, "utf8"), "preserve this content");
  assert.equal(await readFile(join(docs, "coverage-report.md"), "utf8"), "preserve this content");
});

test("coverage report refuses a symbolic-link target", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-coverage-report-symlink-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  const docs = join(root, "docs");
  const outside = join(tempRoot, "private.md");
  await mkdir(docs, { recursive: true });
  await writeFile(outside, "preserve this content", "utf8");
  try {
    await symlink(outside, join(docs, "coverage-report.md"), "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`file links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(writeCoverageReport(root, "overwrite"), /unsafe coverage report target/);
  assert.equal(await readFile(outside, "utf8"), "preserve this content");
});

test("coverage report refuses a linked docs directory", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-coverage-report-junction-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "project");
  const outside = join(tempRoot, "outside");
  await mkdir(root);
  await mkdir(outside);
  try {
    await symlink(outside, join(root, "docs"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`directory links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(writeCoverageReport(root, "overwrite"), /unsafe docs directory/);
  await assert.rejects(readFile(join(outside, "coverage-report.md"), "utf8"), { code: "ENOENT" });
});
