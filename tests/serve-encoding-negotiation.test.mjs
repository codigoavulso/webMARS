import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { createStaticServer, MAX_BUILD_MANIFEST_BYTES } from "../scripts/serve.mjs";

test("static serving honors the default identity preference over lower-quality compressed variants", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-encoding-quality-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const asset = "assets/js/app-modules/startup-ui.pt.js";
  const assetPath = join(root, asset);
  const content = "window.encodingPreference = 'identity';";
  const id = "b".repeat(64);
  await mkdir(join(root, "assets/js/app-modules"), { recursive: true });
  await Promise.all([
    writeFile(join(root, "build.json"), JSON.stringify({ id })),
    writeFile(assetPath, content),
    writeFile(assetPath + ".br", brotliCompressSync(content)),
    writeFile(assetPath + ".gz", gzipSync(content))
  ]);

  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/${asset}?b=${id}`, {
    headers: { "Accept-Encoding": "br;q=0.5, gzip;q=0.2" }
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-encoding"), null);
  assert.equal(response.headers.get("vary"), "Accept-Encoding");
  assert.equal(await response.text(), content);
});

test("static serving rejects a valid but oversized build manifest", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-build-manifest-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const asset = "assets/js/app-modules/startup-ui.pt.js";
  const id = "c".repeat(64);
  const assetPath = join(root, asset);
  await mkdir(join(root, "assets/js/app-modules"), { recursive: true });
  const validPrefix = Buffer.from(JSON.stringify({ id }));
  await Promise.all([
    writeFile(join(root, "build.json"), Buffer.concat([
      validPrefix,
      Buffer.alloc(MAX_BUILD_MANIFEST_BYTES + 1, 0x20)
    ])),
    writeFile(assetPath, "const releaseAsset = true;")
  ]);

  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/${asset}?b=${id}`);
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "Build resource unavailable");
});
