import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { listSourceFiles } from "../scripts/source-files.mjs";

test("source scans reject symlinks instead of reading outside the scan root", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-source-files-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "source");
  await mkdir(root);
  const outside = join(parent, "private.js");
  await writeFile(outside, "not part of the source tree\n");

  try {
    await symlink(outside, join(root, "linked.js"), "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP"].includes(error?.code)) {
      t.skip(`file symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(listSourceFiles(root), /Symbolic links are not allowed/);
});

test("source scans stop at excessive directory depth without overflowing the stack", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-source-depth-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let nested = root;
  for (let depth = 0; depth < 65; depth += 1) {
    nested = join(nested, "d");
    await mkdir(nested);
  }
  await writeFile(join(nested, "source.js"), "export {}\n", "utf8");

  await assert.rejects(listSourceFiles(root), /64-level depth limit/);
});
