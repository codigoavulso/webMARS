import assert from "node:assert/strict";
import test from "node:test";
import { buildTestArguments } from "../scripts/run-tests.mjs";

test("test runner distinguishes option values from explicit test-file selections", () => {
  const allSuites = ["tests/one.test.mjs", "tests/two.test.mjs"];
  const options = ["--test-name-pattern", "focused case", "--test-reporter", "spec"];
  assert.deepEqual(buildTestArguments(options, allSuites), [...options, ...allSuites]);

  const selected = [...options, "tests/one.test.mjs"];
  assert.deepEqual(buildTestArguments(selected, allSuites), selected);
});
