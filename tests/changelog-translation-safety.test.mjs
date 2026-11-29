import assert from "node:assert/strict";
import test from "node:test";
import { hasUnmaskedHtmlElement } from "../scripts/changelog-translation-safety.mjs";

test("changelog translation rejects new HTML elements but keeps escaped text and tokens", () => {
  assert.equal(hasUnmaskedHtmlElement("Texto [[[[WMTOKEN0000]]]] normal &lt;tag&gt;"), false);
  assert.equal(hasUnmaskedHtmlElement("<script>alert(1)</script>"), true);
  assert.equal(hasUnmaskedHtmlElement("<IMG src=x onerror=alert(1)>"), true);
  assert.equal(hasUnmaskedHtmlElement("</li><svg/onload=alert(1)><li>"), true);
});
