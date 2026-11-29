import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { atomicReplaceFile, buildSourceManifest } from "../scripts/fetch-mars-reference.mjs";
import { fetchWithTimeout } from "../scripts/translation-http.mjs";

test("reference source manifest rejects a linked root", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-reference-root-link-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const actualRoot = join(tempRoot, "actual");
  const linkedRoot = join(tempRoot, "linked");
  await mkdir(actualRoot);
  await writeFile(join(actualRoot, "private.txt"), "outside source tree", "utf8");
  try {
    await symlink(actualRoot, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`directory links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(buildSourceManifest(linkedRoot), /real directory/);
});

test("reference manifest builder refuses a reserved manifest alias", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-reference-manifest-link-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const root = join(tempRoot, "extracted");
  const outsideManifest = join(tempRoot, "outside.json");
  await mkdir(root);
  await writeFile(outsideManifest, "preserve this file", "utf8");
  try {
    await link(outsideManifest, join(root, ".webmars-reference.json"));
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`hard links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(buildSourceManifest(root), /reserved manifest path/);
  assert.equal(await readFile(outsideManifest, "utf8"), "preserve this file");
});

test("reference replacement refuses a symbolic-link destination parent", async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "webmars-reference-output-link-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const outside = join(tempRoot, "outside");
  const linked = join(tempRoot, "linked");
  await mkdir(outside);
  try {
    await symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "UV_ENOENT"].includes(error.code)) {
      t.skip(`directory links unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  await assert.rejects(atomicReplaceFile(join(linked, "reference.jar"), Buffer.from("new")), /real directory/);
  assert.deepEqual(await readdir(outside), []);
});

test("reference download aborts a stalled fetch using a simulated transport", async () => {
  let requestSignal;
  const fakeFetch = (_input, options) => new Promise((_resolve, reject) => {
    requestSignal = options.signal;
    options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
  });

  await assert.rejects(fetchWithTimeout("https://unit.test/reference.jar", {}, 10, fakeFetch), { name: "TimeoutError" });
  assert.equal(requestSignal.aborted, true);
});

test("reference download deadline also aborts a stalled response body", async () => {
  let requestSignal;
  const fakeFetch = (_input, options) => {
    requestSignal = options.signal;
    return Promise.resolve(new Response(new ReadableStream({
      start(controller) {
        options.signal.addEventListener("abort", () => controller.error(options.signal.reason), { once: true });
      }
    })));
  };

  const response = await fetchWithTimeout("https://unit.test/reference.jar", {}, 10, fakeFetch);
  await assert.rejects(response.body.getReader().read(), { name: "TimeoutError" });
  assert.equal(requestSignal.aborted, true);
});
