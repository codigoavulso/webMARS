import assert from "node:assert/strict";
import test from "node:test";
import { parseArguments } from "../scripts/translate-new-keys.mjs";

test("targeted translation limits reject unsafe integers before selecting keys", () => {
  assert.deepEqual(parseArguments(["--limit", "1"]), {
    apply: false,
    languages: null,
    limit: 1,
    missingOnly: false,
    fromKey: null,
    throughKey: null
  });
  for (const value of ["9007199254740992", "1e100"]) {
    assert.throws(() => parseArguments(["--limit", value]), /positive safe integer/);
  }
});
