import assert from "node:assert/strict";
import test from "node:test";
import { readBoundedJson } from "../scripts/read-bounded-json.mjs";

test("JSON response streams with excessive tiny chunks are cancelled", async () => {
  const maximumChunks = 65_536;
  let chunksRead = 0;
  let cancelled = false;
  const reader = {
    async read() {
      chunksRead += 1;
      if (chunksRead <= maximumChunks + 1) {
        return { done: false, value: Uint8Array.of(0x20) };
      }
      if (chunksRead === maximumChunks + 2) {
        return { done: false, value: Uint8Array.of(0x7b, 0x7d) };
      }
      return { done: true };
    },
    async cancel() { cancelled = true; },
    releaseLock() {}
  };
  const response = {
    headers: { get: () => null },
    body: { getReader: () => reader }
  };

  await assert.rejects(readBoundedJson(response, 70_000), {
    code: "ERR_RESPONSE_TOO_LARGE"
  });
  assert.equal(chunksRead, maximumChunks + 1);
  assert.equal(cancelled, true);
});
