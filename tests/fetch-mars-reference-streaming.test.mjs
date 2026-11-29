import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildSourceManifest } from "../scripts/fetch-mars-reference.mjs";

test("reference source inventory enforces its entry cap while streaming and keeps stable ordering", async (t) => {
  const script = await readFile(new URL("../scripts/fetch-mars-reference.mjs", import.meta.url), "utf8");
  const start = script.indexOf("export async function buildSourceManifest");
  const end = script.indexOf("export function sourceManifestsMatch", start);
  const implementation = script.slice(start, end);
  const guard = implementation.indexOf("inventory.entries > MAX_REFERENCE_SOURCE_ENTRIES");
  const retain = implementation.indexOf("entries.push(entry)");

  assert.match(implementation, /const directoryStream = await opendir\(directory\);/);
  assert.match(implementation, /for await \(const entry of directoryStream\)/);
  assert.ok(guard >= 0 && retain > guard, "reject over-limit directories before retaining the extra Dirent");
  assert.doesNotMatch(implementation, /await readdir\(directory/);

  const root = await mkdtemp(join(tmpdir(), "webmars-reference-streaming-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "z.txt"), "z");
  await writeFile(join(root, "a.txt"), "a");
  await mkdir(join(root, "sub"));
  await writeFile(join(root, "sub", "b.txt"), "b");

  const paths = (await buildSourceManifest(root)).map((entry) => entry.path);
  assert.deepEqual(paths, ["a.txt", "sub/b.txt", "z.txt"]);
});
