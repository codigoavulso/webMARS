import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cleanWorkspace } from "../scripts/clean-workspace.mjs";

test("cleanup validates package metadata before removing generated files", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-clean-package-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "workspace");
  const outside = join(parent, "external-package.json");
  const protectedFile = join(root, "coverage", "raw", "keep.json");
  await mkdir(join(root, "coverage", "raw"), { recursive: true });
  await writeFile(outside, JSON.stringify({ version: "0.8.0" }), "utf8");
  await writeFile(protectedFile, "preserve this generated data", "utf8");
  try {
    await symlink(outside, join(root, "package.json"), process.platform === "win32" ? "file" : undefined);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP"].includes(error?.code)) {
      t.skip(`file symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(cleanWorkspace(root, { apply: true }), /package metadata.*regular, unlinked file/i);
  assert.equal(await lstat(protectedFile).then((info) => info.isFile()), true);

  await unlink(join(root, "package.json"));
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.8.0" }), "utf8");
  const plan = await cleanWorkspace(root);
  assert.equal(plan.version, "0.8.0");
  assert.equal(await lstat(protectedFile).then((info) => info.isFile()), true);

  await writeFile(join(root, "package.json"), " ".repeat(1024 * 1024 + 1), "utf8");
  await assert.rejects(cleanWorkspace(root), /package metadata exceeds 1048576 bytes/i);
  assert.equal(await lstat(protectedFile).then((info) => info.isFile()), true);
});
