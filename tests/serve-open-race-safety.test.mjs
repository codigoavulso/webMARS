import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openResolvedPublicFile, resolvePublicFile } from "../scripts/serve.mjs";

test("static server streams the same regular file that was authorized", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-serve-open-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = join(root, "assets", "js", "public.js");
  await mkdir(join(root, "assets", "js"), { recursive: true });
  await writeFile(target, "globalThis.publicValue = true;", "utf8");
  const authorized = await resolvePublicFile(target, root);
  assert.ok(authorized);

  const handle = await openResolvedPublicFile(authorized);
  try {
    assert.equal(await handle.readFile("utf8"), "globalThis.publicValue = true;");
  } finally {
    await handle.close();
  }
});

test("static server rejects a symlink substituted after path authorization", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-serve-swap-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = join(root, "assets", "js", "public.js");
  const privateFile = join(root, "private.js");
  await mkdir(join(root, "assets", "js"), { recursive: true });
  await writeFile(target, "public source", "utf8");
  await writeFile(privateFile, "private source", "utf8");
  const authorized = await resolvePublicFile(target, root);
  assert.ok(authorized);

  await rm(target);
  try {
    await symlink(privateFile, target, "file");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error?.code)) {
      t.skip(`file symlinks unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(openResolvedPublicFile(authorized));
  assert.equal(await readFile(privateFile, "utf8"), "private source");
});
