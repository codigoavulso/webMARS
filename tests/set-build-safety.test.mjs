import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stampBuild } from "../scripts/set-build.mjs";

test("build stamping rejects a linked target before changing any build metadata", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-stamp-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets", "js"), { recursive: true });

  const versionPath = join(root, "assets", "js", "app-version.js");
  const indexPath = join(root, "index.html");
  const outsidePath = join(root, "protected-index.html");
  const originalVersion = 'const APP_BUILD = "202603.14.1200";\n';
  const protectedContents = "do not overwrite";
  await writeFile(versionPath, originalVersion, "utf8");
  await writeFile(outsidePath, protectedContents, "utf8");
  try {
    await symlink(outsidePath, indexPath, process.platform === "win32" ? "file" : undefined);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip("file symlinks are unavailable");
      return;
    }
    throw error;
  }

  await assert.rejects(
    stampBuild(new Date("2026-03-14T12:34:00Z"), root),
    /symbolic link/
  );
  assert.equal(await readFile(versionPath, "utf8"), originalVersion);
  assert.equal(await readFile(outsidePath, "utf8"), protectedContents);
  assert.equal((await lstat(indexPath)).isSymbolicLink(), true);
});
