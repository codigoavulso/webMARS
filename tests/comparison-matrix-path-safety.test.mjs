import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readDocumentationReport, writeDocumentationReport } from "../scripts/write-documentation-report.mjs";

test("comparison matrix report operations refuse a linked destination", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-matrix-report-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "docs"));
  const protectedFile = join(root, "protected-matrix.md");
  const reportLink = join(root, "docs", "comparison-matrix.md");
  const original = "preserve external matrix";
  await writeFile(protectedFile, original, "utf8");
  try {
    await symlink(protectedFile, reportLink, process.platform === "win32" ? "file" : undefined);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip("file symlinks are unavailable");
      return;
    }
    throw error;
  }

  await assert.rejects(readDocumentationReport(root, "comparison-matrix.md"), /symbolic link/);
  await assert.rejects(writeDocumentationReport(root, "comparison-matrix.md", "new matrix"), /symbolic link/);
  assert.equal(await readFile(protectedFile, "utf8"), original);
});
