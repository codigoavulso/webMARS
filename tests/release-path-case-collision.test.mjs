import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertPortableReleasePathSet } from "../scripts/package-release.mjs";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);

test("release path sets reject case and Unicode-normalization aliases", { skip: !python }, async (t) => {
  const aliases = [
    ["assets/Mode.js", "assets/mode.js"],
    ["Assets/first.js", "assets/second.js"],
    ["assets/caf\u00e9.js", "assets/cafe\u0301.js"]
  ];
  for (const paths of aliases) assert.throws(() => assertPortableReleasePathSet(paths), /collide/);
  assert.doesNotThrow(() => assertPortableReleasePathSet(["assets/first.js", "assets/second.js"]));

  const code = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("verify_release", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for names in json.loads(sys.argv[2]):
    prefixes = {}
    try:
        for name in names:
            module.register_portable_path(prefixes, name)
    except ValueError as error:
        assert "collide" in str(error)
    else:
        raise AssertionError(f"accepted portable path aliases: {names!r}")
`;
  const result = spawnSync(python, ["-B", "-c", code, verifier, JSON.stringify(aliases)], {
    encoding: "utf8", timeout: 5000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);

  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-release-path-collision-"));
  const staging = join(tempRoot, "payload");
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const archiveScript = `
import io, sys, tarfile
with tarfile.open(fileobj=sys.stdout.buffer, mode="w:gz") as archive:
    for name, data in (("assets/Mode.js", b"first"), ("assets/mode.js", b"second")):
        entry = tarfile.TarInfo(name)
        entry.size = len(data)
        archive.addfile(entry, io.BytesIO(data))
`;
  const archive = spawnSync(python, ["-B", "-c", archiveScript], { timeout: 5000 });
  assert.ifError(archive.error);
  assert.equal(archive.status, 0, String(archive.stderr));
  const unpacked = spawnSync(python, [verifier, "unpack", staging,
    "--expect-id", "1".repeat(64), "--expect-manifest", "2".repeat(64)], {
    encoding: "utf8", input: archive.stdout, timeout: 5000
  });
  assert.equal(unpacked.status, 1);
  assert.match(unpacked.stderr, /collide/);
});
