import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("byte and halfword stores patch cached words without rebuilding from bytes", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
.globl main
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");
  engine.writeWord(address, 0x11223344);

  let cacheRebuilds = 0;
  const syncWordCache = engine.syncWordCache.bind(engine);
  engine.syncWordCache = (...args) => {
    cacheRebuilds += 1;
    return syncWordCache(...args);
  };

  engine.writeByte(address + 1, 0xaa);
  assert.equal(engine.readWord(address), 0x1122aa44 | 0);
  engine.setByte(address, 0xbb);
  assert.equal(engine.readWord(address), 0x1122aabb | 0);
  engine.writeHalf(address + 2, 0x89ab);
  assert.equal(engine.readWord(address), 0x89abaabb | 0);
  assert.equal(cacheRebuilds, 0, "cached subword writes should not reread all four bytes");

  engine.writeWord(address, 0);
  engine.writeByte(address, 1);
  assert.equal(engine.readWord(address), 1);
  assert.equal(cacheRebuilds, 1, "a cache miss still rebuilds from authoritative sparse bytes");
});
