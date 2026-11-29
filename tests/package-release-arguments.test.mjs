import assert from "node:assert/strict";
import test from "node:test";
import { parsePackageReleaseArguments } from "../scripts/package-release.mjs";

test("release packaging rejects unknown or duplicate options before building artifacts", () => {
  assert.deepEqual(parsePackageReleaseArguments([], "env-output"), { outputPath: "env-output" });
  assert.deepEqual(parsePackageReleaseArguments(["--out-dir", "custom-output"], "env-output"), {
    outputPath: "custom-output"
  });
  assert.deepEqual(parsePackageReleaseArguments([], ""), { outputPath: null });
  for (const args of [["--unknown"], ["--out-dir"], ["--out-dir", "one", "--out-dir", "two"]]) {
    assert.throws(() => parsePackageReleaseArguments(args, ""), /Unknown package-release|Missing directory|only once/);
  }
});
