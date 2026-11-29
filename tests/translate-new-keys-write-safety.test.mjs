import assert from "node:assert/strict";
import { lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { atomicWriteCatalog } from "../scripts/translate-new-keys.mjs";

test("new-key translator refuses catalog writes outside the locale catalog directory", async (t) => {
  const outside = await mkdtemp(join(tmpdir(), "webmars-translation-output-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const target = join(outside, "de.js");

  await assert.rejects(atomicWriteCatalog(target, "unexpected"), /unsafe locale catalog output/);
  await assert.rejects(lstat(target), { code: "ENOENT" });
});
