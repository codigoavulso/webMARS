import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("hot register-bank equality uses the typed-array value directly", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const setStart = source.indexOf("  setRegisterValue(index, value) {");
  const setEnd = source.indexOf("\n  setCop0Value(", setStart);
  const zeroStart = source.indexOf("  forceZeroRegister() {");
  const zeroEnd = source.indexOf("\n  toSigned64(", zeroStart);
  assert.notEqual(setStart, -1);
  assert.notEqual(setEnd, -1);
  assert.notEqual(zeroStart, -1);
  assert.notEqual(zeroEnd, -1);
  const setRegisterValue = source.slice(setStart, setEnd);
  const forceZeroRegister = source.slice(zeroStart, zeroEnd);

  assert.match(setRegisterValue, /this\.registers\[normalizedIndex\] === next/);
  assert.doesNotMatch(setRegisterValue, /this\.registers\[normalizedIndex\]\s*\|\s*0/);
  assert.match(forceZeroRegister, /this\.registers\[0\] !== 0/);
  assert.doesNotMatch(forceZeroRegister, /this\.registers\[0\]\s*\|\s*0/);

  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  let writes = 0;
  const record = engine.recordIndexedUndo;
  engine.recordIndexedUndo = function (...args) {
    writes += 1;
    return record.apply(this, args);
  };
  engine.setRegisterValue(8, 0);
  assert.equal(writes, 0);
  engine.setRegisterValue(8, 5);
  engine.setRegisterValue(8, 5);
  assert.equal(writes, 1);
  assert.equal(engine.registers[8], 5);

  engine.registers[0] = 7;
  engine.forceZeroRegister();
  assert.equal(engine.registers[0], 0);
});
