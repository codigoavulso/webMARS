import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readCoverageSource } from "../scripts/coverage-input.mjs";
import { normalizeCoveragePath } from "../scripts/coverage-path.mjs";

test("coverage source paths reject excessive length and depth before traversal", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-path-bounds-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tooDeep = Array(66).fill("a").join("/");
  const tooLong = `assets/${"a".repeat(4090)}`;

  for (const path of [tooDeep, tooLong]) {
    assert.equal(normalizeCoveragePath(path, root), "", `normalizer should reject ${path.length} characters`);
    await assert.rejects(readCoverageSource(root, path), /unsafe coverage source path/);
  }
});
