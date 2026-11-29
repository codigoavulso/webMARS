import assert from "node:assert/strict";
import { once } from "node:events";
import { link, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { brotliCompressSync } from "node:zlib";
import { collectTreeFiles } from "../scripts/package-release.mjs";
import { createStaticServer, resolvePublicFile } from "../scripts/serve.mjs";

test("static file resolution applies the public policy before looking up private paths", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-static-policy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manual = join(root, "manual");
  await mkdir(manual);
  await writeFile(join(manual, "index.html"), "<title>Manual</title>");
  await writeFile(join(root, "private-notes.txt"), "development notes");

  assert.equal(await resolvePublicFile(join(root, "private-notes.txt"), root), null);
  assert.equal(await resolvePublicFile(join(root, "not-published.txt"), root), null);
  assert.ok((await resolvePublicFile(manual, root)).fileStats.isFile());
  await assert.rejects(resolvePublicFile(join(root, "assets", "js", "missing.js"), root), { code: "ENOENT" });
});

test("public serving and release packaging reject hard links to non-public files", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "webmars-hardlink-policy-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "site");
  const packageRoot = join(parent, "package");
  const privateFile = join(parent, "private.js");
  const assetDirectory = join(root, "assets", "js");
  const publicFile = join(assetDirectory, "leaked.js");
  const packageFile = join(packageRoot, "assets", "leaked.js");
  const startupFile = join(assetDirectory, "app-modules", "startup-ui.pt.js");
  const privateCompressed = join(parent, "private.js.br");
  const sidecar = startupFile + ".br";
  await mkdir(join(assetDirectory, "app-modules"), { recursive: true });
  await mkdir(join(packageRoot, "assets"), { recursive: true });
  await writeFile(privateFile, "globalThis.privateData = true;");
  await writeFile(startupFile, "window.publicStartup = true;");
  await writeFile(join(root, "build.json"), JSON.stringify({ id: "a".repeat(64) }));
  await writeFile(privateCompressed, brotliCompressSync("private startup payload"));

  try {
    await link(privateFile, publicFile);
    await link(privateFile, packageFile);
    await link(privateCompressed, sidecar);
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(error?.code)) {
      t.skip(`hard links are unavailable: ${error.code}`);
      return;
    }
    throw error;
  }

  assert.equal(await resolvePublicFile(publicFile, root), null);
  await assert.rejects(
    collectTreeFiles({ root: "assets", extensions: [".js"] }, packageRoot),
    /Hard-linked release input is not allowed/
  );

  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/assets/js/app-modules/startup-ui.pt.js?b=${"a".repeat(64)}`, {
    headers: { "Accept-Encoding": "br, identity;q=0" }
  });
  assert.equal(response.status, 406);
  await response.arrayBuffer();
});
