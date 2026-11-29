import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("new-tool refuses linked scaffold directories before they can redirect writes", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-new-tool-path-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "workspace");
  const outside = join(parent, "outside-tests");
  await Promise.all([
    mkdir(join(root, "scripts"), { recursive: true }),
    mkdir(join(root, "tools"), { recursive: true }),
    mkdir(join(root, "tests"), { recursive: true }),
    mkdir(join(root, "assets", "js", "app-modules"), { recursive: true }),
    mkdir(outside, { recursive: true })
  ]);
  const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));
  await Promise.all(["new-tool.mjs", "new-tool-arguments.mjs", "new-tool-path-safety.mjs"].map((name) =>
    copyFile(join(scripts, name), join(root, "scripts", name))));
  const manifestPath = join(root, "tools", "tools.json");
  const managerPath = join(root, "assets", "js", "app-modules", "12-ui-tool-manager.js");
  const manifest = JSON.stringify({ tools: [{ id: "existing", label: "Existing", script: "./tools/existing.js" }] });
  const manager = 'const catalog = [\n    { id: "existing", label: "Existing", script: "./tools/existing.js" },\n];\n';
  await Promise.all([
    writeFile(manifestPath, manifest, "utf8"),
    writeFile(managerPath, manager, "utf8")
  ]);

  const protectedFile = join(outside, "keep.txt");
  await writeFile(protectedFile, "preserve this file", "utf8");
  await rm(join(root, "tests"), { recursive: true });
  try {
    await symlink(outside, join(root, "tests"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP"].includes(error?.code)) {
      t.skip(`directory links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  const result = spawnSync(process.execPath, [
    join(root, "scripts", "new-tool.mjs"), "--id", "would-write", "--label", "Would Write"
  ], { cwd: root, encoding: "utf8" });
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /tests/);
  await assert.rejects(readFile(join(root, "tools", "would-write.js")), { code: "ENOENT" });
  await assert.rejects(readFile(join(outside, "tool-would-write.test.mjs")), { code: "ENOENT" });
  assert.equal(await readFile(manifestPath, "utf8"), manifest);
  assert.equal(await readFile(managerPath, "utf8"), manager);
  assert.equal(await readFile(protectedFile, "utf8"), "preserve this file");
});
