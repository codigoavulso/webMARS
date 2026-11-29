import assert from "node:assert/strict";
import test from "node:test";
import { validateTranslatedBatch } from "../scripts/translate-new-keys.mjs";

test("targeted catalog translation refuses provider-injected HTML elements", () => {
  const prepared = [{ masked: "Open the help page", tokens: [] }];
  assert.equal(
    validateTranslatedBatch("Abrir a ajuda <img src=x onerror=alert(1)>", prepared),
    null
  );
  assert.deepEqual(
    validateTranslatedBatch("Use < Hexadecimal representation", prepared),
    ["Use < Hexadecimal representation"]
  );
});
