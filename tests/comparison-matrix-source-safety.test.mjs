import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collectEvidenceSources, readEvidenceSource } from "../scripts/generate-comparison-matrix.mjs";

test("comparison-matrix evidence collection fails instead of silently omitting a source root", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-matrix-sources-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const missing = join(root, "missing-tests");

  await assert.rejects(
    collectEvidenceSources([{ path: missing, kind: "test" }]),
    { code: "ENOENT" }
  );

  const empty = join(root, "empty-tests");
  await mkdir(empty);
  assert.deepEqual(await collectEvidenceSources([{ path: empty, kind: "test" }]), []);

  const sourceFile = join(empty, "example.mjs");
  await writeFile(sourceFile, "12345", "utf8");
  await assert.rejects(readEvidenceSource(sourceFile, 4), /exceeds the 4-byte limit/);
  assert.equal(await readEvidenceSource(sourceFile, 5), "12345");
});
