import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

const { WebMarsModules } = await loadScripts(
  ["assets/js/app-modules/19-http-response.js"],
  { TextDecoder }
);

test("HTTP response streams with excessive empty chunks are cancelled", async () => {
  const maximumChunks = 65_536;
  let chunksRead = 0;
  let cancelled = false;
  const reader = {
    async read() {
      chunksRead += 1;
      return chunksRead <= maximumChunks + 1
        ? { done: false, value: new Uint8Array(0) }
        : { done: true };
    },
    async cancel() { cancelled = true; },
    releaseLock() {}
  };
  const response = {
    headers: { get: () => null },
    body: { getReader: () => reader }
  };

  await assert.rejects(WebMarsModules.httpResponse.readBoundedResponseText(response), {
    code: "ERR_RESPONSE_TOO_LARGE"
  });
  assert.equal(WebMarsModules.httpResponse.MAX_HTTP_RESPONSE_CHUNKS, maximumChunks);
  assert.equal(chunksRead, maximumChunks + 1);
  assert.equal(cancelled, true);
});
