import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readCoverageSource, readRawCoverageFiles } from "../scripts/coverage-input.mjs";

test("coverage readers reject junctions in ancestors of projectRoot", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "webmars-coverage-ancestor-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const realBase = join(temporary, "real");
  const projectRoot = join(realBase, "project");
  const alias = join(temporary, "alias");
  const sourcePath = join(projectRoot, "assets", "js", "module.js");
  const rawDirectory = join(projectRoot, "coverage", "raw");
  await mkdir(join(projectRoot, "assets", "js"), { recursive: true });
  await mkdir(rawDirectory, { recursive: true });
  await writeFile(sourcePath, "export const local = true;\n", "utf8");
  await writeFile(join(rawDirectory, "coverage.json"), "{\"result\":[]}\n", "utf8");

  try {
    await symlink(realBase, alias, "junction");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP"].includes(error?.code)) {
      t.skip(`junctions are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  const aliasedProjectRoot = join(alias, "project");
  await assert.rejects(
    readCoverageSource(aliasedProjectRoot, "assets/js/module.js"),
    /unsafe directory/
  );
  await assert.rejects(readRawCoverageFiles(aliasedProjectRoot), /unsafe directory/);
});
