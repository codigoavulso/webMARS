import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { isPublicReleasePath } from "../scripts/package-release.mjs";

const verifier = fileURLToPath(new URL("../scripts/verify-release.py", import.meta.url));
const python = ["python3", "python"].find(command => spawnSync(command, ["-c", "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const pythonOptions = { skip: !python && "release path checks require Python 3.9+" };
const invalidPaths = [
  "assets/NUL.js", "assets/CON.txt", "assets/COM1.js", "assets/LPT9.json", "assets/COM¹.js", "assets/NUL .txt",
  "assets/trailing.", "assets/trailing ", "assets/has?.js", "assets/has<.js", "assets/has|.js"
];

test("release path policies reject Windows device aliases and non-portable components", pythonOptions, () => {
  for (const path of invalidPaths) assert.equal(isPublicReleasePath(path), false, path);
  assert.equal(isPublicReleasePath("assets/js/app.js"), true);

  const code = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("verify_release", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for name in json.loads(sys.argv[2]):
    try:
        module.path_parts(name)
    except ValueError:
        continue
    raise AssertionError(f"accepted non-portable release path: {name!r}")
assert module.path_parts("assets/js/app.js") == ["assets", "js", "app.js"]
`;
  const result = spawnSync(python, ["-B", "-c", code, verifier, JSON.stringify(invalidPaths)], {
    encoding: "utf8", timeout: 5000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
