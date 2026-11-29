import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("a missing sparse word-cache entry returns zero without four byte lookups", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
zeroWord: .word 0
nonzeroWord: .word 0x12345678
.text
.globl main
main:
  nop
`).ok, true);

  const address = engine.program.labels.get("zeroWord");
  const nativeGetByte = engine.getByte;
  let byteReads = 0;
  engine.getByte = function (byteAddress) {
    byteReads += 1;
    return nativeGetByte.call(this, byteAddress);
  };

  assert.equal(engine.readWord(address), 0);
  assert.equal(engine.readWord(engine.program.labels.get("nonzeroWord")), 0x12345678);
  assert.equal(byteReads, 0);
});
