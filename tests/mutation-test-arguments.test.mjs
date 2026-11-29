import assert from "node:assert/strict";
import test from "node:test";
import { parseMutationTestArguments } from "../scripts/mutation-test-arguments.mjs";

const mutantIds = ["core-signextend-off", "pipeline-forwarding-ignored"];

test("mutation-test CLI rejects a missing or invalid mutant ID before running slices", () => {
  assert.throws(() => parseMutationTestArguments(["--id"], mutantIds), /--id requires a mutant ID/);
  assert.throws(() => parseMutationTestArguments(["--id", "--no-write"], mutantIds), /--id requires a mutant ID/);
  assert.throws(() => parseMutationTestArguments(["--id", "unknown"], mutantIds), /Unknown mutant ID/);
  assert.throws(() => parseMutationTestArguments(["--id", mutantIds[0], "--id", mutantIds[1]], mutantIds), /only once/);
});

test("mutation-test CLI selects the requested mutant and preserves report options", () => {
  assert.deepEqual(parseMutationTestArguments([], mutantIds), { only: null, write: true });
  assert.deepEqual(parseMutationTestArguments(["--id", mutantIds[0]], mutantIds), {
    only: mutantIds[0], write: true
  });
  assert.deepEqual(parseMutationTestArguments(["--no-write", "--id", mutantIds[1]], mutantIds), {
    only: mutantIds[1], write: false
  });
  assert.throws(() => parseMutationTestArguments(["--unknown"], mutantIds), /Unknown mutation-test argument/);
});
