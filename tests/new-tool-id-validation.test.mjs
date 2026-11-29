import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidNewToolId,
  MAX_NEW_TOOL_ID_LENGTH,
  toCamelToolId,
  toPascalToolId
} from "../scripts/new-tool-arguments.mjs";

test("tool ids reject empty segments and produce safe generated identifiers", () => {
  assert.equal(isValidNewToolId("sample-widget"), true);
  assert.equal(isValidNewToolId("bitmap-3d-view"), true);
  assert.equal(isValidNewToolId("a".repeat(MAX_NEW_TOOL_ID_LENGTH)), true);
  assert.equal(isValidNewToolId("a".repeat(MAX_NEW_TOOL_ID_LENGTH + 1)), false);
  assert.equal(toCamelToolId("bitmap-3d-view"), "bitmap3dView");
  assert.equal(toPascalToolId("bitmap-3d-view"), "Bitmap3dView");

  for (const invalid of ["sample-", "sample--widget", "-sample", "BadWidget", "3d-widget"]) {
    assert.equal(isValidNewToolId(invalid), false, `${invalid} must be rejected`);
    assert.throws(() => toCamelToolId(invalid), /valid tool id/);
  }
});
