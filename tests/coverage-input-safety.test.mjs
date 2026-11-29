import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collectRawCoverageNames, readRawCoverageFiles } from "../scripts/coverage-input.mjs";

test("coverage reuse refuses hard-linked raw JSON instead of reading outside data", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-coverage-input-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const raw = join(root, "coverage", "raw");
  const privateFile = join(root, "private.json");
  const linkedFile = join(raw, "coverage.json");
  const normalFile = join(raw, "normal.json");
  const source = JSON.stringify({ result: [] });
  await mkdir(raw, { recursive: true });
  await writeFile(privateFile, source, "utf8");
  await writeFile(normalFile, source, "utf8");
  assert.deepEqual(await readRawCoverageFiles(root), [{ name: "normal.json", content: source }]);
  try {
    await link(privateFile, linkedFile);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`Hard links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(readRawCoverageFiles(root), /non-regular or linked coverage input/);
  assert.equal(await readFile(privateFile, "utf8"), source);
});

test("coverage directory enumeration stops at bounded entry and JSON-file counts", async () => {
  async function* entries(count, nameForIndex) {
    for (let index = 0; index < count; index += 1) yield { name: nameForIndex(index) };
  }

  await assert.rejects(
    collectRawCoverageNames(entries(20_000, (index) => `extra-${index}.txt`)),
    /more than 16384 entries/
  );
  await assert.rejects(
    collectRawCoverageNames(entries(9_000, (index) => `coverage-${index}.json`)),
    /more than 8192 JSON files/
  );
  assert.deepEqual(await collectRawCoverageNames(entries(3, (index) => `coverage-${2 - index}.json`)), [
    "coverage-0.json", "coverage-1.json", "coverage-2.json"
  ]);
});
