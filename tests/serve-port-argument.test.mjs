import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("static server rejects --port without a value instead of using the default port", () => {
  const result = spawnSync(process.execPath, [resolve(projectRoot, "scripts/serve.mjs"), "--port"], {
    cwd: projectRoot,
    encoding: "utf8",
    timeout: 5_000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid port/);
});
