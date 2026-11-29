import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { changelogFileOperations, changelogPath } from "../scripts/changelog-files.mjs";

test("changelog file operations refuse linked language directories", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-changelog-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const helpDirectory = join(root, "help");
  const externalDirectory = join(root, "external");
  await mkdir(helpDirectory);
  await mkdir(externalDirectory);
  const protectedFile = join(externalDirectory, "changelog.html");
  const original = "<h2>preserve external content</h2>";
  await writeFile(protectedFile, original, "utf8");

  try {
    await symlink(externalDirectory, join(helpDirectory, "fr"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip("directory symlinks are unavailable");
      return;
    }
    throw error;
  }

  const path = changelogPath("fr");
  const operations = changelogFileOperations(root);
  await assert.rejects(operations.readFile(path), /real directory/);
  await assert.rejects(operations.writeFile(path, "<h2>changed</h2>"), /real directory/);
  assert.equal(await readFile(protectedFile, "utf8"), original);
  assert.throws(() => changelogPath("../escape"), /language id/);
});
