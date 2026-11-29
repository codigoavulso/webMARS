import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const options = { skip: !python && "deployment verification requires Python 3.9+" };

test("release unpack rejects oversized member declarations before writing payloads", options, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-release-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const staging = join(root, "staging");
  const generated = spawnSync(python, ["-c", `
import gzip, sys, tarfile
entry = tarfile.TarInfo("assets/oversized.bin")
entry.size = ${128 * 1024 * 1024 + 1}
sys.stdout.buffer.write(gzip.compress(entry.tobuf() + b"\\0" * 1024))
`]);
  assert.equal(generated.status, 0, String(generated.stderr));

  const result = spawnSync(python, [verifier, "unpack", staging,
    "--expect-id", "1".repeat(64), "--expect-manifest", "2".repeat(64)], {
    encoding: "utf8", input: generated.stdout
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Release file exceeds 134217728 bytes/);
  assert.deepEqual(await readdir(staging), []);
});

test("release check rejects an oversized valid build manifest", options, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-release-check-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets"));
  const contents = new Map([
    ["assets/index.css", "body { color: black; }\n"],
    ["build.json", `${JSON.stringify({ id: "3".repeat(64) })}${" ".repeat(64 * 1024 + 1)}`],
    ["index.html", "<title>webMARS</title>\n"]
  ]);
  const lines = [];
  for (const [name, content] of contents) {
    await writeFile(join(root, name), content);
    const digest = createHash("sha256").update(content).digest("hex");
    lines.push(`${digest}  ${name}\n`);
  }
  await writeFile(join(root, "SHA256SUMS"), lines.join(""));

  const result = spawnSync(python, [verifier, "check", root], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /build\.json exceeds the 65536-byte limit/);
});
