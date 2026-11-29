import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const testOptions = { skip: !python && "deployment verification requires Python 3.9+" };
const id = "1".repeat(64);
const hash = data => createHash("sha256").update(data).digest("hex");

function verify(args, input) {
  const result = spawnSync(python, [verifier, ...args], { encoding: "utf8", input });
  assert.ifError(result.error);
  return result;
}

async function fixture(t) {
  const temporary = await mkdtemp(join(tmpdir(), "webmars-deploy-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const root = join(temporary, "package");
  await mkdir(join(root, "assets"), { recursive: true });
  const contents = new Map([
    ["assets/fixture.css", "body { color: black; }\n"],
    ["build.json", JSON.stringify({ id, build: "202611.22.1200" })],
    ["index.html", "<title>webMARS</title>\n"]
  ]);
  async function write() {
    const lines = [];
    for (const [name, bytes] of contents) {
      await writeFile(join(root, name), bytes);
      lines.push(`${hash(bytes)}  ${name}\n`);
    }
    const manifest = lines.join("");
    await writeFile(join(root, "SHA256SUMS"), manifest);
    return hash(manifest);
  }
  return { temporary, root, contents, write, digest: await write() };
}

test("deployment verifies the exact regular-file inventory and reports its identity", testOptions, async t => {
  const { root, digest } = await fixture(t);
  const valid = verify(["check", root]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stdout, `${id} ${digest}\n`);

  const extra = join(root, "extra.txt");
  await writeFile(extra, "unlisted note\n");
  assert.match(verify(["check", root]).stderr, /inventory differs.*extra\.txt/);
  await rm(extra);
  await mkdir(join(root, "empty"));
  assert.match(verify(["check", root]).stderr, /inventory differs.*empty/);
  await rmdir(join(root, "empty"));
  await link(join(root, "index.html"), extra);
  assert.match(verify(["check", root]).stderr, /Unsupported release entry/);
});

test("deployment detects missing, modified and invalidly identified files", testOptions, async t => {
  const { root, contents, write } = await fixture(t);
  await rm(join(root, "assets", "fixture.css"));
  assert.match(verify(["check", root]).stderr, /missing.*fixture\.css/);
  await writeFile(join(root, "assets", "fixture.css"), "modified note\n");
  assert.match(verify(["check", root]).stderr, /Checksum mismatch.*fixture\.css/);
  contents.set("build.json", JSON.stringify({ id: "not a build ID" }));
  await write();
  assert.match(verify(["check", root]).stderr, /Invalid ID/);
});

test("deployment staging requires the locally verified build ID and manifest", testOptions, async t => {
  const { root, temporary, digest, contents, write } = await fixture(t);
  function archive() {
    const result = spawnSync(python, ["-c", `
import sys, tarfile
with tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz") as archive:
    archive.add(sys.argv[1], arcname=".")`, root]);
    assert.ifError(result.error);
    assert.equal(result.status, 0, String(result.stderr));
    return result.stdout;
  }
  const expected = ["--expect-id", id, "--expect-manifest", digest];
  const staging = join(temporary, "staging");
  const archiveBytes = archive();
  const unpacked = verify(["unpack", staging, ...expected], archiveBytes);
  assert.equal(unpacked.status, 0, unpacked.stderr);
  assert.equal(await readFile(join(staging, "assets", "fixture.css"), "utf8"), contents.get("assets/fixture.css"));

  const wrongId = verify(["unpack", join(temporary, "staging-wrong-id"),
    "--expect-id", "2".repeat(64), "--expect-manifest", digest], archive());
  assert.equal(wrongId.status, 1);
  assert.match(wrongId.stderr, /Build ID differs/);

  const interrupted = verify(["unpack", join(temporary, "staging-interrupted"), ...expected],
    archiveBytes.subarray(0, -1));
  assert.equal(interrupted.status, 1);
  assert.match(interrupted.stderr, /end-of-stream/);

  contents.set("index.html", "<title>Another release</title>\n");
  await write();
  const changed = verify(["unpack", join(temporary, "staging-changed"), ...expected], archive());
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /Checksum manifest differs/);
});
