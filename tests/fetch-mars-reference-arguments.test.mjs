import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseFetchMarsArguments } from "../scripts/fetch-mars-reference.mjs";

const fetchScriptPath = new URL("../scripts/fetch-mars-reference.mjs", import.meta.url);

test("MARS reference flags are validated before status, download, or extraction", () => {
  assert.deepEqual(parseFetchMarsArguments([]), { verifyOnly: false, statusOnly: false });
  assert.deepEqual(parseFetchMarsArguments(["--verify"]), { verifyOnly: true, statusOnly: false });
  assert.deepEqual(parseFetchMarsArguments(["--status"]), { verifyOnly: false, statusOnly: true });
  for (const args of [["--unknown"], ["--verify", "--verify"], ["--verify", "--status"]]) {
    assert.throws(() => parseFetchMarsArguments(args), /Unknown argument|at most one/);
  }
});

test("MARS reference operations only start when the exact script is the entrypoint", async () => {
  const source = await readFile(fetchScriptPath, "utf8");
  assert.match(
    source,
    /if \(process\.argv\[1\] && resolve\(process\.argv\[1\]\) === fileURLToPath\(import\.meta\.url\)\)\s*\{/
  );
  assert.doesNotMatch(source, /import\.meta\.url\.endsWith\(/);
});
