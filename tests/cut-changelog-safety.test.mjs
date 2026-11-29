import assert from "node:assert/strict";
import test from "node:test";
import { parseChangelogArguments } from "../scripts/cut-changelog-arguments.mjs";
import { readBoundedJson } from "../scripts/read-bounded-json.mjs";

test("changelog options fail closed and translation responses are bounded", async () => {
  assert.deepEqual(parseChangelogArguments(["0.9.0", "--check"]), {
    version: "0.9.0", checkOnly: true
  });
  assert.throws(() => parseChangelogArguments(["0.9.0", "--chekc"]), /optional --check/);
  assert.throws(() => parseChangelogArguments(["0.9.0", "--check", "--check"]), /optional --check/);

  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5]));
    },
    cancel() { cancelled = true; }
  }));
  await assert.rejects(readBoundedJson(response, 4), { code: "ERR_RESPONSE_TOO_LARGE" });
  assert.equal(cancelled, true);
});
