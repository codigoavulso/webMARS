import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const options = { skip: !python && "release verification requires Python 3.9+" };

test("release file digests reject symlinked inputs", options, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-release-file-safety-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const privateFile = join(root, "private.txt");
  const releaseFile = join(root, "asset.js");
  await writeFile(privateFile, "private content that must not be read as a release asset", "utf8");
  try {
    await symlink(privateFile, releaseFile, "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP"].includes(error?.code)) {
      t.skip(`file symlinks are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  const result = spawnSync(python, ["-B", "-c", `
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location("verify_release", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.file_digest(pathlib.Path(sys.argv[2]))
`, verifier, releaseFile], { encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid release file/);
});
