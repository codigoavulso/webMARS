import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStaticServer } from "../scripts/serve.mjs";

test("disconnecting during a static download closes the source file", { timeout: 10_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "webmars-disconnect-"));
  const server = createStaticServer(root);
  let source;
  t.after(async () => {
    source?.destroy();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  await writeFile(join(root, "index.html"), Buffer.alloc(4 * 1024 * 1024));
  server.once("request", (_request, response) => {
    response.once("pipe", stream => { source = stream; });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const request = get(`http://127.0.0.1:${server.address().port}/`);
  const [response] = await once(request, "response");
  assert.equal(response.statusCode, 200);
  await once(response, "data");
  assert.equal(source.readableEnded, false);
  const fileClosed = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Source file remained open after disconnect")), 5_000);
    source.once("close", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  response.destroy();
  await fileClosed;
  assert.equal(source.fd, null);
});
