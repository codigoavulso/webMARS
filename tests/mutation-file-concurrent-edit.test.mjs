import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readMutationFile, writeMutationFile } from "../scripts/mutation-file-safety.mjs";

test("mutation restoration preserves a concurrent edit to the same inode", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-mutation-concurrent-edit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source.js");
  await writeFile(source, "original source", "utf8");

  const original = readMutationFile(source);
  writeMutationFile(source, "temporary mutation", original.identity);
  writeMutationFile(source, original.content, original.identity);
  assert.equal(await readFile(source, "utf8"), "original source");

  writeMutationFile(source, "temporary mutation", original.identity);
  await writeFile(source, "concurrent user edit", "utf8");

  assert.throws(() => writeMutationFile(source, original.content, original.identity), /changed/);
  assert.equal(await readFile(source, "utf8"), "concurrent user edit");
});
