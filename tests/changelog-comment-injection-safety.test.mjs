import assert from "node:assert/strict";
import test from "node:test";
import { hasUnmaskedHtmlElement } from "../scripts/changelog-translation-safety.mjs";

test("translation safety rejects unterminated HTML comments but permits escaped text", () => {
  assert.equal(hasUnmaskedHtmlElement("Texto traduzido<!--"), true);
  assert.equal(hasUnmaskedHtmlElement("Texto traduzido &lt;!--"), false);
});
