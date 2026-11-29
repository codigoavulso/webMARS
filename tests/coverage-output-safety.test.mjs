import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resetCoverageOutput } from "../scripts/coverage-output.mjs";

test("coverage reset refuses a linked parent and safely replaces local raw data", async () => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-output-"));
  try {
    const outside = join(root, "outside");
    const coverage = join(root, "coverage");
    const protectedFile = join(outside, "raw", "keep.txt");
    await mkdir(join(outside, "raw"), { recursive: true });
    await writeFile(protectedFile, "preserve", "utf8");
    await symlink(outside, coverage, process.platform === "win32" ? "junction" : "dir");

    await assert.rejects(resetCoverageOutput(root), /unsafe path/);
    assert.equal(await readFile(protectedFile, "utf8"), "preserve");

    await rm(coverage, { force: true });
    const staleFile = join(coverage, "raw", "stale.json");
    await mkdir(join(coverage, "raw"), { recursive: true });
    await writeFile(staleFile, "old coverage", "utf8");
    const output = await resetCoverageOutput(root);
    assert.equal(output, join(coverage, "raw"));
    await assert.rejects(lstat(staleFile), { code: "ENOENT" });
    assert.equal((await lstat(output)).isDirectory(), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("coverage reset refuses a linked workspace root", async () => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-coverage-root-"));
  try {
    const target = join(parent, "target");
    const linkedRoot = join(parent, "linked-root");
    const protectedFile = join(target, "coverage", "raw", "keep.json");
    await mkdir(join(target, "coverage", "raw"), { recursive: true });
    await writeFile(protectedFile, "preserve", "utf8");
    await symlink(target, linkedRoot, process.platform === "win32" ? "junction" : "dir");

    await assert.rejects(resetCoverageOutput(linkedRoot), /unsafe workspace root/);
    assert.equal(await readFile(protectedFile, "utf8"), "preserve");
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
