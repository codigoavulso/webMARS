import assert from "node:assert/strict";
import test from "node:test";
import { parseFetchMarsArguments } from "../scripts/fetch-mars-reference.mjs";

test("MARS reference flags are validated before status, download, or extraction", () => {
  assert.deepEqual(parseFetchMarsArguments([]), { verifyOnly: false, statusOnly: false });
  assert.deepEqual(parseFetchMarsArguments(["--verify"]), { verifyOnly: true, statusOnly: false });
  assert.deepEqual(parseFetchMarsArguments(["--status"]), { verifyOnly: false, statusOnly: true });
  for (const args of [["--unknown"], ["--verify", "--verify"], ["--verify", "--status"]]) {
    assert.throws(() => parseFetchMarsArguments(args), /Unknown argument|at most one/);
  }
});
