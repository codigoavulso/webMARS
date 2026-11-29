import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cancelResponseBody, fetchTranslationWithTimeout, MAX_RETRY_AFTER_MS, retryAfterDelayMs } from "../scripts/translation-http.mjs";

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

test("Retry-After HTTP dates are converted to bounded delays", () => {
  const now = Date.parse("Wed, 21 Oct 2015 07:27:50 GMT");
  assert.equal(retryAfterDelayMs("Wed, 21 Oct 2015 07:28:00 GMT", now), 10_000);
  assert.equal(retryAfterDelayMs("Wed, 21 Oct 2015 07:27:49 GMT", now), 0);
  assert.equal(retryAfterDelayMs("Wed, 21 Oct 2015 08:28:00 GMT", now), MAX_RETRY_AFTER_MS);
});

test("discarding a failed translation response cancels its unread body without affecting retry logic", async () => {
  let cancelled = false;
  cancelResponseBody({
    body: {
      cancel() {
        cancelled = true;
        return Promise.reject(new Error("stream cleanup failed"));
      }
    }
  });
  await Promise.resolve();
  assert.equal(cancelled, true);
  assert.doesNotThrow(() => cancelResponseBody({ body: { cancel() { throw new Error("locked"); } } }));
});

test("every retrying translation client cancels non-success response bodies", async () => {
  for (const script of ["generate-locales.mjs", "cut-changelog.mjs", "translate-new-keys.mjs"]) {
    const source = await readFile(new URL(`../scripts/${script}`, import.meta.url), "utf8");
    assert.match(source, /\bcancelResponseBody\b/, `${script} must import/use response cleanup`);
    const failureBranch = source.indexOf("if (!response.ok)");
    const cleanup = source.indexOf("cancelResponseBody(response)", failureBranch);
    const throwAfterCleanup = source.indexOf("throw", cleanup);
    assert.ok(failureBranch >= 0 && cleanup > failureBranch && throwAfterCleanup > cleanup,
      `${script} must cancel a failed response before entering retry handling`);
  }
});
