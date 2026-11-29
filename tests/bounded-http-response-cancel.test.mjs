import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

const { WebMarsModules } = await loadScripts(
  ["assets/js/app-modules/19-http-response.js"],
  { TextDecoder }
);

async function settleWithin(promise, milliseconds = 50) {
  let timer;
  try {
    return await Promise.race([
      promise.then(value => ({ status: "resolved", value }), error => ({ status: "rejected", error })),
      new Promise(resolve => { timer = setTimeout(() => resolve({ status: "pending" }), milliseconds); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test("HTTP response size failures do not wait for a stalled stream cancellation", async () => {
  let bodyCancelCalled = false;
  const declaredLengthResponse = {
    headers: { get: () => "2" },
    body: {
      cancel() {
        bodyCancelCalled = true;
        return new Promise(() => {});
      }
    }
  };
  const declaredResult = await settleWithin(
    WebMarsModules.httpResponse.readBoundedResponseText(declaredLengthResponse, 1)
  );
  assert.equal(declaredResult.status, "rejected");
  assert.equal(declaredResult.error.code, "ERR_RESPONSE_TOO_LARGE");
  assert.equal(bodyCancelCalled, true);

  let readerCancelCalled = false;
  let released = false;
  const reader = {
    async read() { return { done: false, value: Uint8Array.of(1, 2) }; },
    cancel() {
      readerCancelCalled = true;
      return new Promise(() => {});
    },
    releaseLock() { released = true; }
  };
  const streamedResponse = {
    headers: { get: () => null },
    body: { getReader: () => reader }
  };
  const streamedResult = await settleWithin(
    WebMarsModules.httpResponse.readBoundedResponseText(streamedResponse, 1)
  );
  assert.equal(streamedResult.status, "rejected");
  assert.equal(streamedResult.error.code, "ERR_RESPONSE_TOO_LARGE");
  assert.equal(readerCancelCalled, true);
  assert.equal(released, true);
});
