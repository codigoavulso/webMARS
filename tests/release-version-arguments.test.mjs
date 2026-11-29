import assert from "node:assert/strict";
import test from "node:test";
import { parseChangelogArguments } from "../scripts/cut-changelog-arguments.mjs";
import { parseVersionArguments } from "../scripts/version-plan.mjs";

test("release version arguments follow strict MAJOR.MINOR.PATCH numeric rules", () => {
  assert.deepEqual(parseVersionArguments(["0.9.0", "--check"]), {
    version: "0.9.0", checkOnly: true
  });
  assert.deepEqual(parseChangelogArguments(["1.20.3"]), {
    version: "1.20.3", checkOnly: false
  });

  for (const invalid of ["01.2.3", "1.02.3", "1.2.03"]) {
    assert.throws(() => parseVersionArguments([invalid]), /semantic version/);
    assert.throws(() => parseChangelogArguments([invalid]), /semantic version/);
  }
});
