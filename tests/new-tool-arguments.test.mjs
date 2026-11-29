import assert from "node:assert/strict";
import test from "node:test";
import { parseNewToolArguments } from "../scripts/new-tool-arguments.mjs";

test("new-tool arguments fail closed on typos, duplicates, and missing values", () => {
  assert.deepEqual(parseNewToolArguments(["--id", "my-tool", "--label", "My Tool", "--dry-run"]), {
    id: "my-tool", label: "My Tool", dryRun: true
  });
  assert.throws(
    () => parseNewToolArguments(["--id", "my-tool", "--label", "My Tool", "--dryrun"]),
    /Unknown argument/,
    "a misspelled dry-run flag must not fall through to real writes"
  );
  assert.throws(() => parseNewToolArguments(["--id", "one", "--id", "two", "--label", "Tool"]), /once/);
  assert.throws(() => parseNewToolArguments(["--id", "--label", "Tool"]), /requires a value/);
});
