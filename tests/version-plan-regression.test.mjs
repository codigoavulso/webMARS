import assert from "node:assert/strict";
import test from "node:test";
import { parseVersionArguments, planVersionUpdates } from "../scripts/version-plan.mjs";

test("version CLI rejects unknown or repeated flags instead of silently applying a bump", () => {
  assert.deepEqual(parseVersionArguments(["0.9.0", "--check"]), {
    version: "0.9.0", checkOnly: true
  });
  assert.throws(() => parseVersionArguments(["0.9.0", "--chekc"]), /optional --check/);
  assert.throws(() => parseVersionArguments(["0.9.0", "--check", "--check"]), /optional --check/);
});

test("version preflight rejects a stale later declaration without producing partial updates", () => {
  const sources = new Map([
    ["package.json", '{"version":"0.8.0"}'],
    ["README.md", "# webMARS v0.8.0\n"]
  ]);
  const declarations = [
    { file: "package.json", pattern: /(\"version\":\s*)\"\d+\.\d+\.\d+\"/, replace: '$1"0.9.0"' },
    { file: "README.md", pattern: /^## Highlights in v\d+\.\d+\.\d+$/m, replace: "## Highlights in v0.9.0" }
  ];

  const plan = planVersionUpdates("0.9.0", sources, declarations);
  assert.equal(plan.updates, null);
  assert.deepEqual(plan.problems, ["README.md: no version declaration matched"]);
  assert.equal(sources.get("package.json"), '{"version":"0.8.0"}', "planning must never mutate its input");
});
