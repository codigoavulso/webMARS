import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStaticServer } from "../scripts/serve.mjs";

test("static server honors identity exclusion for files without compressed variants", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-serve-identity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "manual"));
  await writeFile(join(root, "manual", "index.html"), "<title>Manual</title>", "utf8");

  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));

  const url = `http://127.0.0.1:${server.address().port}/manual/index.html`;
  const excluded = await fetch(url, { headers: { "Accept-Encoding": "identity;q=0" } });
  assert.equal(excluded.status, 406);
  assert.equal(excluded.headers.get("vary"), "Accept-Encoding");
  await excluded.arrayBuffer();

  const accepted = await fetch(url);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.headers.get("vary"), "Accept-Encoding");
  assert.equal(await accepted.text(), "<title>Manual</title>");
});
