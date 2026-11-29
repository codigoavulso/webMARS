import assert from "node:assert/strict";
import test from "node:test";
import { fetchTranslationWithTimeout, MAX_RETRY_AFTER_MS, retryAfterDelayMs } from "../scripts/translation-http.mjs";

test("translation fetch aborts a stalled endpoint without making a network request", async () => {
  let receivedSignal;
  const fakeFetch = (_input, options) => new Promise((_resolve, reject) => {
    receivedSignal = options.signal;
    options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
  });

  await assert.rejects(
    fetchTranslationWithTimeout("https://unit.test/translate", {}, 10, fakeFetch),
    { name: "TimeoutError" }
  );
  assert.equal(receivedSignal.aborted, true);
});

test("Retry-After delays are finite and capped", () => {
  assert.equal(retryAfterDelayMs("2"), 2_000);
  assert.equal(retryAfterDelayMs(String(MAX_RETRY_AFTER_MS * 10)), MAX_RETRY_AFTER_MS);
  assert.equal(retryAfterDelayMs("Infinity"), 0);
  assert.equal(retryAfterDelayMs("-1"), 0);
});
