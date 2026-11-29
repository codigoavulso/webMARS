import assert from "node:assert/strict";
import test from "node:test";
import { MAX_REFERENCE_RESPONSE_CHUNKS, readExactResponseBody } from "../scripts/fetch-mars-reference.mjs";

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

test("reference downloads cap highly fragmented streams even below the byte limit", async () => {
  let reads = 0;
  let cancelled = false;
  const reader = {
    async read() {
      reads += 1;
      return reads <= MAX_REFERENCE_RESPONSE_CHUNKS + 1
        ? { done: false, value: new Uint8Array([0]) }
        : { done: true };
    },
    async cancel() { cancelled = true; },
    releaseLock() {}
  };

  await assert.rejects(
    readExactResponseBody({ body: { getReader: () => reader } }, MAX_REFERENCE_RESPONSE_CHUNKS + 2),
    /chunk limit/
  );
  assert.equal(reads, MAX_REFERENCE_RESPONSE_CHUNKS + 1);
  assert.equal(cancelled, true, "the response stream should be cancelled on fragmentation overflow");
});
