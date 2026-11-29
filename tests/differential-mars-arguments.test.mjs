import assert from "node:assert/strict";
import test from "node:test";
import { parseDifferentialArguments } from "../scripts/differential-mars.mjs";

test("differential runner rejects malformed or unknown flags before running or writing", () => {
  const programs = ["arithmetic.s", "branches.asm"];
  assert.deepEqual(parseDifferentialArguments([], programs), { write: true, only: null });
  assert.deepEqual(parseDifferentialArguments(["--no-write", "--only", "arithmetic.s"], programs), {
    write: false,
    only: "arithmetic.s"
  });
  for (const args of [
    ["--unknown"], ["--only"], ["--only", "missing.asm"], ["--only", "arithmetic.s", "--only", "branches.asm"],
    ["--no-write", "--no-write"]
  ]) {
    assert.throws(() => parseDifferentialArguments(args, programs), /Unknown differential|requires|only once/);
  }
});
