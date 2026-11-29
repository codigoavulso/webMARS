import assert from "node:assert/strict";
import test from "node:test";
import { readBoundedJson } from "../scripts/read-bounded-json.mjs";

test("translation JSON reads are bounded and cancel oversized response streams", async () => {
  assert.deepEqual(await readBoundedJson(new Response('{"translated":"ok"}'), 64), {
    translated: "ok"
  });

  let cancelled = false;
  const oversized = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5]));
    },
    cancel() { cancelled = true; }
  }));
  await assert.rejects(readBoundedJson(oversized, 4), {
    code: "ERR_RESPONSE_TOO_LARGE"
  });
  assert.equal(cancelled, true);
});
