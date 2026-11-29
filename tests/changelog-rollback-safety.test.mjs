import assert from "node:assert/strict";
import test from "node:test";
import { commitChangelogUpdates } from "../scripts/changelog-commit.mjs";

test("changelog rollback preserves a concurrent edit instead of overwriting it", async () => {
  const files = new Map([["en.html", "old en"], ["fr.html", "old fr"]]);
  const updates = new Map([
    ["en.html", { original: "old en", next: "new en" }],
    ["fr.html", { original: "old fr", next: "new fr" }]
  ]);
  const operations = {
    async readFile(path) { return files.get(path); },
    async writeFile(path, text) {
      if (path === "fr.html" && text === "new fr") {
        files.set("en.html", "human edit made during publication");
        throw new Error("simulated later write failure");
      }
      files.set(path, text);
    }
  };

  await assert.rejects(
    commitChangelogUpdates(updates, [], operations),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.errors[0].message, /simulated later write failure/);
      assert.match(error.errors[1].message, /changed during rollback; refusing to overwrite/);
      return true;
    }
  );
  assert.equal(files.get("en.html"), "human edit made during publication");
  assert.equal(files.get("fr.html"), "old fr");
});
