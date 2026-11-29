import assert from "node:assert/strict";
import test from "node:test";
import {
  accountReleaseFile, MAX_RELEASE_FILE_BYTES, MAX_RELEASE_FILES, MAX_RELEASE_TOTAL_FILE_BYTES
} from "../scripts/package-release.mjs";

test("release inventory applies individual, count and aggregate-byte quotas", () => {
  assert.throws(() => accountReleaseFile({ size: MAX_RELEASE_FILE_BYTES + 1 }, "oversized.js",
    { files: 0, bytes: 0 }), /Release file exceeds/);
  assert.throws(() => accountReleaseFile({ size: 1 }, "next.js",
    { files: MAX_RELEASE_FILES, bytes: 0 }), /inventory exceeds/);
  assert.throws(() => accountReleaseFile({ size: 1 }, "next.js",
    { files: 0, bytes: MAX_RELEASE_TOTAL_FILE_BYTES }), /total bytes/);
});
