import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resetCoverageOutput, writeCoverageReport } from "../scripts/coverage-output.mjs";

test("coverage output refuses roots reached through linked parents", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-coverage-parent-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const actualParent = join(parent, "actual");
  const linkedParent = join(parent, "alias");
  const actualRoot = join(actualParent, "workspace");
  const rawFile = join(actualRoot, "coverage", "raw", "keep.json");
  const reportFile = join(actualRoot, "docs", "coverage-report.md");
  await mkdir(join(actualRoot, "coverage", "raw"), { recursive: true });
  await mkdir(join(actualRoot, "docs"), { recursive: true });
  await writeFile(rawFile, "preserve raw coverage", "utf8");
  await writeFile(reportFile, "preserve report", "utf8");

  try {
    await symlink(actualParent, linkedParent, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`directory links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  const linkedRoot = join(linkedParent, "workspace");
  await assert.rejects(resetCoverageOutput(linkedRoot), /unsafe workspace root/);
  await assert.rejects(writeCoverageReport(linkedRoot, "overwrite"), /unsafe workspace root/);
  assert.equal(await readFile(rawFile, "utf8"), "preserve raw coverage");
  assert.equal(await readFile(reportFile, "utf8"), "preserve report");
});
