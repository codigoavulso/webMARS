import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readDifferentialPrograms } from "../scripts/differential-mars.mjs";

test("differential input snapshots plain assembly and rejects linked programs", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-differential-input-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "programs");
  const outside = join(parent, "outside.asm");
  await mkdir(root);
  await writeFile(join(root, "safe.asm"), ".text\nmain: nop\n", "utf8");
  await writeFile(outside, ".text\nmain: nop\n", "utf8");

  assert.deepEqual(await readDifferentialPrograms(root), [
    { name: "safe.asm", source: ".text\nmain: nop\n" }
  ]);

  try {
    await symlink(outside, join(root, "linked.asm"), "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "UV_ENOENT"].includes(error?.code)) {
      t.skip(`file symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(readDifferentialPrograms(root), /regular, unlinked file/);
});

test("differential input refuses a real corpus reached through a linked ancestor", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-differential-parent-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const realParent = join(parent, "real");
  const root = join(realParent, "programs");
  const linkedParent = join(parent, "alias");
  await mkdir(root, { recursive: true });
  await writeFile(join(root, "safe.asm"), ".text\nmain: nop\n", "utf8");

  try {
    await symlink(realParent, linkedParent, "junction");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "UV_ENOENT"].includes(error?.code)) {
      t.skip(`directory junctions are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(
    readDifferentialPrograms(join(linkedParent, "programs")),
    /real directory|symbolic link/i
  );
});

test("differential runner refuses an empty corpus instead of reporting zero cases as passing", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-differential-empty-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(readDifferentialPrograms(root), /contains no \.asm programs/);
});
