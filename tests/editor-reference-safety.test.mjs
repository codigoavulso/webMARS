import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const editorSource = await readFile(new URL("../assets/js/app-modules/10-ui-editor.js", import.meta.url), "utf8");
const responseReaderSource = await readFile(new URL("../assets/js/app-modules/19-http-response.js", import.meta.url), "utf8");
const referenceLoaderSource = editorSource.match(/    function ensureLocalizedReference\(language\) \{[\s\S]*?\n    \}/)?.[0];
const referenceUrlSource = editorSource.match(/    function localizedReferenceUrl\(language\) \{[\s\S]*?\n    \}/)?.[0];
const referenceLimitDeclaration = editorSource.match(/    const MAX_LOCALIZED_REFERENCE_BYTES = [^;]+;/)?.[0];
const referenceTimeoutDeclaration = editorSource.match(/    const LOCALIZED_REFERENCE_TIMEOUT_MS = [^;]+;/)?.[0];
const REFERENCE_LIMIT = vm.runInNewContext(referenceLimitDeclaration?.replace(/^\s*const /, "").replace(/;$/, ""));

assert.ok(referenceLoaderSource, "editor's localized reference loader is available for focused regression coverage");
assert.ok(referenceUrlSource, "editor's localized reference URL helper is available for focused regression coverage");
assert.ok(referenceLimitDeclaration, "localized reference byte limit is explicit");
assert.ok(referenceTimeoutDeclaration, "localized reference timeout is explicit");

function createReferenceLoader(response, requests = []) {
  const context = vm.createContext({
    AbortController, TextDecoder, WebMarsModules: {}, setTimeout, clearTimeout,
    fetch: async (...args) => { requests.push(args); return response; }
  });
  vm.runInContext(responseReaderSource, context);
  return () => vm.runInContext(`
    const registry = WebMarsModules;
    ${referenceLimitDeclaration}
    ${referenceTimeoutDeclaration}
    const localizedReferenceCache = new Map();
    const localizedReferencePending = new Map();
    function localizedReferenceUrl(language) { return language; }
    ${referenceLoaderSource}
    ensureLocalizedReference("en")
  `, context);
}

test("localized editor references are byte-limited and cancel oversized responses", async () => {
  let cancelled = false;
  let jsonCalled = false;
  const oversizedText = JSON.stringify({ basicInstructions: [], padding: "x".repeat(REFERENCE_LIMIT + 1) });
  const oversizedBytes = new TextEncoder().encode(oversizedText);
  const oversizedResponse = new Response(new ReadableStream({
    start(controller) { controller.enqueue(oversizedBytes); controller.close(); },
    cancel() { cancelled = true; }
  }), { headers: { "content-length": String(oversizedBytes.byteLength) } });
  const nativeJson = oversizedResponse.json.bind(oversizedResponse);
  oversizedResponse.json = () => { jsonCalled = true; return nativeJson(); };

  const requests = [];
  const oversizedResult = await createReferenceLoader(oversizedResponse, requests)();
  assert.equal(oversizedResult, null);
  assert.equal(requests[0]?.[1]?.redirect, "error");
  assert.equal(cancelled, true);
  assert.equal(jsonCalled, false);

  const payload = JSON.stringify({ basicInstructions: [{ example: "add $t0, $t1, $t2" }] });
  const chunks = [new TextEncoder().encode(payload)];
  const response = {
    ok: true,
    headers: { get: () => null },
    body: new ReadableStream({ start(controller) { chunks.forEach(chunk => controller.enqueue(chunk)); controller.close(); } })
  };
  const result = await createReferenceLoader(response)();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { basicInstructions: [{ example: "add $t0, $t1, $t2" }] });
});

test("localized editor reference URLs cannot escape the locale directory", async () => {
  const context = vm.createContext({ versionUrl: (path) => path });
  vm.runInContext(`${referenceUrlSource}\nglobalThis.localizedReferenceUrl = localizedReferenceUrl;`, context);
  assert.equal(context.localizedReferenceUrl("fr"), "./help/fr/help-reference.json");
  for (const language of ["../../private", "fr/../../private", "<script>", "en.json", "pt-BR/evil"]) {
    assert.equal(context.localizedReferenceUrl(language), "./help/en/help-reference.json", language);
  }
});
