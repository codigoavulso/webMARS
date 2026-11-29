import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("word stores update the derived word cache directly without rereading bytes", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
.globl main
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");

  let cacheRebuilds = 0;
  const syncWordCache = engine.syncWordCache.bind(engine);
  engine.syncWordCache = (...args) => {
    cacheRebuilds += 1;
    return syncWordCache(...args);
  };

  engine.writeWord(address, 0x89abcdef);
  assert.equal(engine.memoryWords.get(address), 0x89abcdef | 0, "cached words retain the signed representation");
  assert.equal(engine.readWord(address), 0x89abcdef | 0);
  assert.equal(engine.readByte(address, false), 0xef);
  assert.equal(engine.readByte(address + 3, false), 0x89);

  engine.writeWord(address, 0);
  assert.equal(engine.memoryWords.has(address), false, "zero words remain absent from the sparse word cache");
  assert.equal(engine.readWord(address), 0);
  assert.equal(cacheRebuilds, 0, "aligned stores must not reread their bytes to rebuild the cache");
});
