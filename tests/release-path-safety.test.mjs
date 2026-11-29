import assert from "node:assert/strict";
import test from "node:test";
import { isPublicReleasePath } from "../scripts/package-release.mjs";

test("release serving rejects paths the portable verifier cannot represent", () => {
  for (const path of [
    "assets/has:colon.js",
    "assets/has\u0001control.js",
    "assets/has\u007fdelete.js"
  ]) {
    assert.equal(isPublicReleasePath(path), false, `must reject ${JSON.stringify(path)}`);
  }
  assert.equal(isPublicReleasePath("assets/js/app.js"), true);
  if (process.platform === "win32") assert.equal(isPublicReleasePath("assets\\js\\app.js"), true);
});
