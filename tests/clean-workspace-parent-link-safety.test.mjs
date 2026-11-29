import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cleanWorkspace } from "../scripts/clean-workspace.mjs";

test("cleanup rejects a workspace reached through a linked parent", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-clean-parent-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const actualParent = join(parent, "actual");
  const linkedParent = join(parent, "alias");
  const actualRoot = join(actualParent, "workspace");
  const protectedFile = join(actualRoot, "coverage", "raw", "keep.json");
  await mkdir(join(actualRoot, "coverage", "raw"), { recursive: true });
  await writeFile(join(actualRoot, "package.json"), JSON.stringify({ version: "0.8.0" }), "utf8");
  await writeFile(protectedFile, "preserve through parent link", "utf8");

  try {
    await symlink(actualParent, linkedParent, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`directory links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(cleanWorkspace(join(linkedParent, "workspace"), { apply: true }), /unsafe workspace root/);
  assert.equal(await readFile(protectedFile, "utf8"), "preserve through parent link");
});
