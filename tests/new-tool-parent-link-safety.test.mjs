import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertScaffoldDirectories } from "../scripts/new-tool-path-safety.mjs";

test("tool scaffolding rejects a workspace reached through a linked parent", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-new-tool-parent-link-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const actualParent = join(parent, "actual");
  const linkedParent = join(parent, "alias");
  const actualRoot = join(actualParent, "workspace");
  await mkdir(join(actualRoot, "tools"), { recursive: true });
  await mkdir(join(actualRoot, "tests"), { recursive: true });
  await mkdir(join(actualRoot, "assets", "js", "app-modules"), { recursive: true });

  try {
    await symlink(actualParent, linkedParent, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`directory links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(
    assertScaffoldDirectories(join(linkedParent, "workspace")),
    /linked or non-directory path: workspace root/
  );
});
