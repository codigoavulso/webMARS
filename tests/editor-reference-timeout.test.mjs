import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const editorSource = await readFile(new URL("../assets/js/app-modules/10-ui-editor.js", import.meta.url), "utf8");
const responseReaderSource = await readFile(new URL("../assets/js/app-modules/19-http-response.js", import.meta.url), "utf8");
const loaderSource = editorSource.match(/    function ensureLocalizedReference\(language\) \{[\s\S]*?\n    \}/)?.[0];
const limitDeclaration = editorSource.match(/    const MAX_LOCALIZED_REFERENCE_BYTES = [^;]+;/)?.[0];
const timeoutDeclaration = editorSource.match(/    const LOCALIZED_REFERENCE_TIMEOUT_MS = [^;]+;/)?.[0];

assert.ok(loaderSource, "localized reference loader exists");
assert.ok(limitDeclaration, "reference size limit exists");
assert.ok(timeoutDeclaration, "reference timeout exists");

test("a stalled editor reference fetch aborts and a later request can retry", async () => {
  const timers = [];
  let clearCount = 0;
  let fetchCount = 0;
  let firstSignal;
  const context = vm.createContext({
    AbortController,
    ReadableStream,
    TextDecoder,
    TextEncoder,
    WebMarsModules: {},
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
    clearTimeout() { clearCount += 1; },
    fetch(_url, { signal }) {
      fetchCount += 1;
      if (fetchCount === 1) {
        firstSignal = signal;
        return new Promise((_resolve, reject) => {
          const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        });
      }
      const bytes = new TextEncoder().encode(JSON.stringify({ directives: [{ name: ".word" }] }));
      return Promise.resolve({
        ok: true,
        headers: { get: () => null },
        body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } })
      });
    }
  });
  vm.runInContext(responseReaderSource, context);
  const { ensureLocalizedReference, first } = vm.runInContext(`
    const registry = WebMarsModules;
    ${limitDeclaration}
    ${timeoutDeclaration}
    const localizedReferenceCache = new Map();
    const localizedReferencePending = new Map();
    function localizedReferenceUrl(language) { return language; }
    ${loaderSource}
    ({ ensureLocalizedReference, first: ensureLocalizedReference("en") })
  `, context);

  assert.equal(timers[0]?.delay, 5_000);
  timers[0].callback();
  assert.equal(await first, null);
  assert.equal(firstSignal.aborted, true);
  assert.equal(clearCount, 1);

  const retried = await ensureLocalizedReference("en");
  assert.deepEqual(JSON.parse(JSON.stringify(retried)), { directives: [{ name: ".word" }] });
  assert.equal(fetchCount, 2, "the expired pending request must not poison future lookups");
  assert.equal(clearCount, 2);
});
