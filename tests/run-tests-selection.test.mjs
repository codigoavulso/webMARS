import assert from "node:assert/strict";
import test from "node:test";
import { buildTestArguments } from "../scripts/run-tests.mjs";

test("test runner uses an explicit suite selection without appending the full suite", () => {
  const selected = ["tests/one.test.mjs"];
  const allSuites = ["tests/one.test.mjs", "tests/two.test.mjs"];
  assert.deepEqual(buildTestArguments(selected, allSuites), selected);
});

test("test runner keeps the full default suite when only Node test options are supplied", () => {
  const allSuites = ["tests/one.test.mjs", "tests/two.test.mjs"];
  const options = ["--test-name-pattern=focused case"];
  assert.deepEqual(buildTestArguments(options, allSuites), [...options, ...allSuites]);
});

test("test runner accepts test options alongside an explicit subset", () => {
  const args = ["--test-reporter=spec", "tests/one.test.mjs"];
  assert.deepEqual(buildTestArguments(args, ["tests/one.test.mjs", "tests/two.test.mjs"]), args);
});
