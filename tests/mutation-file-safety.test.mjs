import assert from "node:assert/strict";
import { link, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readMutationFile, writeMutationFile } from "../scripts/mutation-file-safety.mjs";

test("mutation writes are restricted to the original unlinked regular file", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-mutation-file-safety-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source.js");
  const outside = join(root, "outside.js");
  const linked = join(root, "linked.js");
  const hardlinked = join(root, "hardlinked.js");
  await writeFile(source, "original source", "utf8");
  await writeFile(outside, "outside content", "utf8");

  const original = readMutationFile(source);
  writeMutationFile(source, "temporary mutation", original.identity);
  assert.equal(await readFile(source, "utf8"), "temporary mutation");
  writeMutationFile(source, original.content, original.identity);
  assert.equal(await readFile(source, "utf8"), "original source");

  const outsideIdentity = readMutationFile(outside).identity;
  try {
    await symlink(outside, linked, "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "UV_ENOENT"].includes(error?.code)) {
      t.skip(`file symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  assert.throws(() => readMutationFile(linked), /linked or non-regular/);
  assert.throws(() => writeMutationFile(linked, "must not escape", outsideIdentity), /linked or non-regular/);
  assert.equal(await readFile(outside, "utf8"), "outside content");

  try {
    await link(outside, hardlinked);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) return;
    throw error;
  }
  assert.throws(() => readMutationFile(hardlinked), /linked or non-regular/);
  assert.throws(() => writeMutationFile(hardlinked, "must not escape", outsideIdentity), /linked or non-regular/);
  assert.equal(await readFile(outside, "utf8"), "outside content");
});
