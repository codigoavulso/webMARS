import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readRegularLocaleFile, writeRegularLocaleFile } from "../scripts/locale-input-safety.mjs";
import { commitVersionPlan } from "../scripts/set-version.mjs";

async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "webmars-version-transaction-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets"), { recursive: true });
  const originals = new Map([
    ["assets/version.txt", "version 1.0.0\n"],
    ["index.html", '<script src="app.js?v=1.0.0"></script>\n']
  ]);
  const updates = new Map([
    ["assets/version.txt", "version 1.0.1\n"],
    ["index.html", '<script src="app.js?v=1.0.1"></script>\n']
  ]);
  for (const [path, text] of originals) await writeFile(join(root, path), text, "utf8");
  return { root, originals, plan: { changedFiles: [...updates.keys()], updates } };
}

function safeIo(overrideWrite) {
  return {
    readFile: (root, path) => readRegularLocaleFile(root, path),
    writeFile: overrideWrite || ((root, path, contents, encoding) => (
      writeRegularLocaleFile(root, path, contents, encoding)
    ))
  };
}

test("version publication rolls back earlier files after a later write fails", async (t) => {
  const { root, originals, plan } = await createFixture(t);
  let writes = 0;
  const operations = safeIo(async (workspace, path, contents, encoding) => {
    writes += 1;
    if (writes === 2) throw new Error("simulated second version write failure");
    return writeRegularLocaleFile(workspace, path, contents, encoding);
  });

  await assert.rejects(
    commitVersionPlan(root, plan, originals, operations),
    /simulated second version write failure/
  );
  for (const [path, original] of originals) {
    assert.equal(await readFile(join(root, path), "utf8"), original);
  }
  assert.equal(writes, 3, "rollback should restore the successfully published first file");
});

test("version rollback does not overwrite an intervening edit", async (t) => {
  const { root, originals, plan } = await createFixture(t);
  const concurrentVersion = "version 1.0.2\n";
  let writes = 0;
  const operations = safeIo(async (workspace, path, contents, encoding) => {
    writes += 1;
    if (writes === 2) {
      await writeRegularLocaleFile(workspace, "assets/version.txt", concurrentVersion, "utf8");
      throw new Error("simulated second version write failure");
    }
    return writeRegularLocaleFile(workspace, path, contents, encoding);
  });

  await assert.rejects(
    commitVersionPlan(root, plan, originals, operations),
    error => error instanceof AggregateError && /rollback operation/.test(error.message)
  );
  assert.equal(await readFile(join(root, "assets/version.txt"), "utf8"), concurrentVersion);
  assert.equal(await readFile(join(root, "index.html"), "utf8"), originals.get("index.html"));
  assert.equal(writes, 2, "rollback must not replace the concurrent version");
});
