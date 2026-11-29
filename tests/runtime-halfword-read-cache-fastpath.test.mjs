import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("halfword reads extract cached words without two byte-map lookups", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .space 8
.text
.globl main
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");
  engine.writeWord(address, 0x89abcdef);

  let byteLookups = 0;
  const getByte = engine.getByte.bind(engine);
  engine.getByte = (...args) => {
    byteLookups += 1;
    return getByte(...args);
  };

  assert.equal(engine.readHalf(address, false), 0xcdef);
  assert.equal(engine.readHalf(address + 2, false), 0x89ab);
  assert.equal(engine.readHalf(address + 2, true), -0x7655);
  assert.equal(byteLookups, 0, "both halfwords should come from the synchronized word cache");

  byteLookups = 0;
  engine.writeHalf(address + 2, 0x1234);
  const writeRebuildLookups = byteLookups;
  assert.equal(engine.readHalf(address + 2, false), 0x1234);
  assert.equal(byteLookups, writeRebuildLookups, "a cached halfword read adds no byte lookups after the store");
});
