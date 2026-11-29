import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("zero-valued data reads skip the empty dynamic-text marker lookup", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
zeroWord: .word 0
.text
.globl main
main:
  nop
`).ok, true);

  const address = engine.program.labels.get("zeroWord");
  const markers = engine.zeroTextWords;
  const nativeHas = markers.has;
  let lookups = 0;
  markers.has = function (value) {
    lookups += 1;
    return nativeHas.call(this, value);
  };

  assert.equal(engine.readWord(address), 0);
  assert.equal(lookups, 0);
});
