import assert from "node:assert/strict";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

const scriptSource = await readFile(new URL("../scripts/new-tool.mjs", import.meta.url), "utf8");
const transactionSource = scriptSource.match(/async function writeScaffoldTransaction\(operations\) \{[\s\S]*?\n\}/)?.[0];
const ownershipSource = scriptSource.match(/async function assertScaffoldRollbackOwnership\(operation\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(transactionSource && ownershipSource, "the scaffold transaction and rollback ownership helpers exist");
const { writeScaffoldTransaction } = vm.runInNewContext(
  `${ownershipSource}\n${transactionSource}\n({ writeScaffoldTransaction })`,
  { writeFile, rm, lstat, readFile }
);

test("scaffold rollback preserves a concurrent edit to a created file", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-new-tool-rollback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "generated.js");
  const created = { path, next: "generated scaffold", create: true };
  const collision = { path, next: "other scaffold", create: true };
  let step = 0;
  const operations = {
    [Symbol.iterator]() {
      return {
        next() {
          if (step === 0) {
            step += 1;
            return { done: false, value: created };
          }
          if (step === 1) {
            step += 1;
            writeFileSync(path, "concurrent edit", "utf8");
            return { done: false, value: collision };
          }
          return { done: true };
        }
      };
    }
  };

  await assert.rejects(writeScaffoldTransaction(operations));
  assert.equal(await readFile(path, "utf8"), "concurrent edit");
});

test("scaffold rollback preserves a concurrent edit to an updated catalog", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-new-tool-catalog-rollback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "tools.json");
  await writeFile(path, "original catalog", "utf8");
  const update = { path, next: "updated catalog", original: "original catalog", create: false };
  const collision = { path, next: "other catalog", create: true };
  let step = 0;
  const operations = {
    [Symbol.iterator]() {
      return {
        next() {
          if (step === 0) {
            step += 1;
            return { done: false, value: update };
          }
          if (step === 1) {
            step += 1;
            writeFileSync(path, "concurrent edit", "utf8");
            return { done: false, value: collision };
          }
          return { done: true };
        }
      };
    }
  };

  await assert.rejects(writeScaffoldTransaction(operations));
  assert.equal(await readFile(path, "utf8"), "concurrent edit");
});
