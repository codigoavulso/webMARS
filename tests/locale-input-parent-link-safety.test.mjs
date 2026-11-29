import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readRegularLocaleFile, writeRegularLocaleFile } from "../scripts/locale-input-safety.mjs";

test("locale file operations reject roots reached through linked parents", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-locale-parent-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const actualParent = join(parent, "actual");
  const linkedParent = join(parent, "alias");
  const actualRoot = join(actualParent, "workspace");
  const localeFile = join(actualRoot, "catalog", "example.txt");
  await mkdir(join(actualRoot, "catalog"), { recursive: true });
  await writeFile(localeFile, "preserve locale source", "utf8");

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
  const [read, write] = await Promise.allSettled([
    readRegularLocaleFile(linkedRoot, "catalog/example.txt"),
    writeRegularLocaleFile(linkedRoot, "catalog/example.txt", "must not overwrite")
  ]);
  assert.equal(read.status, "rejected");
  assert.match(read.reason.message, /Locale input root must be a real directory/);
  assert.equal(write.status, "rejected");
  assert.match(write.reason.message, /Locale input root must be a real directory/);
  assert.equal(await readFile(localeFile, "utf8"), "preserve locale source");
});
