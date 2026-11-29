import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const options = { skip: !python && "release verification requires Python 3.9+" };
const MAX_RELEASE_FILES = 16_384;

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("release verification caps checksum entries before expanding their paths", options, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-release-checksum-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const build = `${JSON.stringify({ id: "3".repeat(64) })}\n`;
  const index = "<title>webMARS</title>\n";
  await writeFile(join(root, "build.json"), build);
  await writeFile(join(root, "index.html"), index);
  const lines = [
    `${sha256(build)}  build.json`,
    `${sha256(index)}  index.html`,
    ...Array.from({ length: MAX_RELEASE_FILES - 1 }, (_unused, index) => (
      `${"0".repeat(64)}  unused/${String(index).padStart(5, "0")}.bin`
    ))
  ];
  await writeFile(join(root, "SHA256SUMS"), `${lines.join("\n")}\n`);

  const result = spawnSync(python, ["-B", verifier, "check", root], {
    encoding: "utf8", timeout: 10_000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SHA256SUMS exceeds 16384 file entries/);
});
