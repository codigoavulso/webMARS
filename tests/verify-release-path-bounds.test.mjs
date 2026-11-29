import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c",
  "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const options = { skip: !python && "release path checks require Python 3.9+" };

test("release archive paths have bounded length and depth", options, () => {
  const valid = Array(65).fill("a").join("/");
  const tooDeep = Array(66).fill("a").join("/");
  const tooLong = `a/${"b".repeat(4096)}`;
  const code = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("verify_release", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
assert len(module.path_parts(sys.argv[2])) == 65
for name in sys.argv[3:]:
    try:
        module.path_parts(name)
    except ValueError:
        continue
    raise AssertionError(f"accepted unbounded release path: {len(name)} characters")
`;
  const result = spawnSync(python, ["-B", "-c", code, verifier, valid, tooDeep, tooLong], {
    encoding: "utf8", timeout: 5000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
