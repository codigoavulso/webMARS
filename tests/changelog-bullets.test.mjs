import assert from "node:assert/strict";
import test from "node:test";
import { newChangelogBullets } from "../scripts/changelog-bullets.mjs";

test("changelog cut refuses carried translations that cannot align with English", () => {
  assert.deepEqual(
    newChangelogBullets(["new", "old one", "old two"], ["translated one", "translated two"]),
    ["new"]
  );
  assert.throws(
    () => newChangelogBullets(["one", "two"], ["translated one", "translated two", "orphan"]),
    { name: "RangeError", message: "Localized changelog has more carried bullets than English." }
  );
});
