import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeAccessibilityReport } from "../scripts/audit-accessibility.mjs";
import { writeDocumentationReport } from "../scripts/write-documentation-report.mjs";

test("accessibility report refuses a linked destination without changing its target", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-a11y-report-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "docs"));
  const protectedFile = join(root, "protected-report.md");
  const reportLink = join(root, "docs", "accessibility.md");
  const original = "preserve external report";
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

  await assert.rejects(writeAccessibilityReport(root, "new report"), /symbolic link/);
  assert.equal(await readFile(protectedFile, "utf8"), original);
});

test("shared documentation report writer rejects linked targets and path traversal", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-doc-report-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "docs"));
  const protectedFile = join(root, "protected-report.md");
  const reportLink = join(root, "docs", "mutation-report.md");
  const original = "preserve external report";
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

  await assert.rejects(writeDocumentationReport(root, "mutation-report.md", "new report"), /symbolic link/);
  await assert.rejects(writeDocumentationReport(root, "../protected-report.md", "new report"), /simple Markdown filename/);
  assert.equal(await readFile(protectedFile, "utf8"), original);
});
