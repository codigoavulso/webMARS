import assert from "node:assert/strict";
import test from "node:test";
import { readExactResponseBody } from "../scripts/fetch-mars-reference.mjs";

test("reference downloads enforce the pinned byte limit while streaming", async () => {
  const expected = Buffer.from([1, 2, 3, 4]);
  assert.deepEqual(
    await readExactResponseBody(new Response(expected), expected.length),
    expected
  );

  let cancelled = false;
  const oversized = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5]));
    },
    cancel() { cancelled = true; }
  }));
  await assert.rejects(readExactResponseBody(oversized, 4), /exceeds expected size/);
  assert.equal(cancelled, true, "the response stream should be cancelled on overflow");

  await assert.rejects(
    readExactResponseBody(new Response(new Uint8Array([1, 2])), 3),
    /Downloaded size mismatch/
  );
});
