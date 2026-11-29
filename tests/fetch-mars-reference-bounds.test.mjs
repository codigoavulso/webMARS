import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildSourceManifest,
  hashFile,
  MAX_REFERENCE_SOURCE_DEPTH
} from "../scripts/fetch-mars-reference.mjs";

test("reference source inventory refuses excessive directory depth", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-reference-depth-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let nested = root;
  for (let depth = 0; depth <= MAX_REFERENCE_SOURCE_DEPTH; depth += 1) {
    nested = join(nested, "d");
    await mkdir(nested);
  }

  await assert.rejects(buildSourceManifest(root), /depth limit/);
});

test("reference file hashing checks its byte budget before reading", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-reference-file-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source.txt");
  await writeFile(source, "four");

  await assert.rejects(hashFile(source, 3), /exceeds 3 bytes/);
  assert.match(await hashFile(source, 4), /^[a-f0-9]{64}$/);
});
