import assert from "node:assert/strict";
import test from "node:test";
import { evaluateCatalogSource } from "../scripts/locale-catalogs.mjs";

test.skip("locale catalog evaluation times out on a non-terminating script", () => {
  const catalog = evaluateCatalogSource(
    'window.WebMarsI18n.registerLanguage("en", { greeting: "hello" });',
    "en"
  );
  assert.equal(catalog.greeting, "hello");
  assert.throws(
    () => evaluateCatalogSource("while (true) {}", "en"),
    { code: "ERR_SCRIPT_EXECUTION_TIMEOUT" }
  );
});
