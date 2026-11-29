import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("zero instruction fetches skip the empty dynamic-text marker lookup", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0, startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  nop
  nop
`).ok, true);

  const markers = engine.zeroTextWords;
  assert.equal(markers.size, 0);
  const nativeHas = markers.has;
  let lookups = 0;
  markers.has = function (value) {
    lookups += 1;
    return nativeHas.call(this, value);
  };
  const nativeGetByte = engine.getByte;
  let byteReads = 0;
  engine.getByte = function (address) {
    byteReads += 1;
    return nativeGetByte.call(this, address);
  };

  const result = engine.step({ includeSnapshot: false });
  assert.equal(result.ok, true);
  assert.equal(result.executedAddress, engine.program.textRows[0].address);
  assert.equal(lookups, 0);
  assert.equal(byteReads, 0);
});
