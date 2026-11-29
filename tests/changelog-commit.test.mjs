import assert from "node:assert/strict";
import test from "node:test";
import { commitChangelogUpdates } from "../scripts/changelog-commit.mjs";

test("changelog writes wait for a complete plan and roll back on a later write failure", async () => {
  const files = new Map([["en.html", "old en"], ["fr.html", "old fr"]]);
  const updates = new Map([
    ["en.html", { original: "old en", next: "new en" }],
    ["fr.html", { original: "old fr", next: "new fr" }]
  ]);
  let writes = 0;
  const writer = async (path, text) => {
    writes += 1;
    if (path === "fr.html" && text === "new fr") throw new Error("disk full");
    files.set(path, text);
  };

  const operations = {
    async readFile(path) { return files.get(path); },
    writeFile: writer
  };
  await assert.rejects(commitChangelogUpdates(updates, ["de: no unreleased section"], operations), /incomplete/);
  assert.equal(writes, 0, "an incomplete locale plan must not write any changelog");

  files.set("fr.html", "concurrent edit");
  await assert.rejects(commitChangelogUpdates(updates, [], operations), /changed after planning/);
  assert.equal(writes, 0, "a concurrent edit must stop the whole set before the first write");
  files.set("fr.html", "old fr");

  await assert.rejects(commitChangelogUpdates(updates, [], operations), /disk full/);
  assert.deepEqual([...files], [["en.html", "old en"], ["fr.html", "old fr"]]);
});
