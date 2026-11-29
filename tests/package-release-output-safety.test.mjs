import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const packageScript = fileURLToPath(new URL("../scripts/package-release.mjs", import.meta.url));

test("release packaging refuses a symlinked output root before writing outside it", async (t) => {
  const sandbox = await mkdtemp(join(tmpdir(), "webmars-release-output-"));
  const outside = join(sandbox, "outside");
  const output = join(sandbox, "dist");
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  await mkdir(outside);
  await writeFile(join(outside, "preserve.txt"), "untouched");
  await symlink(outside, output, process.platform === "win32" ? "junction" : "dir");

  await assert.rejects(run(process.execPath, [packageScript, "--out-dir", output]), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /not a regular directory.*release output root/i);
    return true;
  });
  assert.equal((await lstat(output)).isSymbolicLink(), true);
  assert.deepEqual(await readdir(outside), ["preserve.txt"]);
  assert.equal(await readFile(join(outside, "preserve.txt"), "utf8"), "untouched");
});
