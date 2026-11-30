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

test("the parking example exposes its simulator sources and keeps native build inputs private", () => {
  assert.equal(isPublicReleasePath("examples/parkmgr/src/main.c"), true);
  assert.equal(isPublicReleasePath("examples/parkmgr/src/park.h"), true);
  assert.equal(isPublicReleasePath("examples/parkmgr/build/generated.c"), false);
  assert.equal(isPublicReleasePath("examples/ParkMgr/build/generated.c"), false);
  assert.equal(isPublicReleasePath("examples/parkmgr/tests/checks.c"), false);
});
