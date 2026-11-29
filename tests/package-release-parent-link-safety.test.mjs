import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ensureSafeReleaseOutputDirectory } from "../scripts/package-release.mjs";

test("release packaging refuses a symlinked output ancestor before creating output", async (t) => {
  const sandbox = await mkdtemp(join(tmpdir(), "webmars-release-parent-link-"));
  const actualParent = join(sandbox, "actual");
  const linkedParent = join(sandbox, "linked");
  const output = join(linkedParent, "dist");
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  await mkdir(actualParent);
  try {
    await symlink(actualParent, linkedParent, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error?.code)) {
      t.skip(`directory symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(ensureSafeReleaseOutputDirectory(output), /not a regular directory.*release output root/i);
  assert.deepEqual(await readdir(actualParent), []);
});
