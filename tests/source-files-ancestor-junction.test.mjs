import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { listSourceFiles } from "../scripts/source-files.mjs";

test("source scans reject a junction in an ancestor of the scan root", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "webmars-source-ancestor-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const realRoot = join(temporary, "real");
  const sourceRoot = join(realRoot, "source");
  const junction = join(temporary, "alias");
  await mkdir(sourceRoot, { recursive: true });
  await writeFile(join(sourceRoot, "main.js"), "export {};\n", "utf8");

  try {
    await symlink(realRoot, junction, "junction");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP"].includes(error?.code)) {
      t.skip(`junctions are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(
    listSourceFiles(join(junction, "source")),
    /Source scan root is not a regular directory/
  );
});
