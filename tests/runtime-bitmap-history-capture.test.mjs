import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

function bitmapConfig(overrides = {}) {
  return {
    protocolVersion: 1,
    target: 0,
    displayWidth: 64,
    displayHeight: 64,
    unitWidth: 1,
    unitHeight: 1,
    baseAddress: 0x1000,
    controlAddress: 0x2000,
    ...overrides
  };
}

test("per-step history capture keeps the immutable bitmap config by reference", async () => {
  const engine = await createJavaScriptEngine();
  let propertyReads = 0;
  const config = bitmapConfig();
  for (const [name, value] of Object.entries(config)) {
    Object.defineProperty(config, name, {
      configurable: true,
      enumerable: true,
      get() { propertyReads += 1; return value; }
    });
  }
  engine.bitmapMmioConfig = config;

  const unchanged = engine.captureState();
  assert.strictEqual(unchanged.bitmapMmioConfig, config);
  assert.equal(propertyReads, 0);
  engine.finalizeCapturedState(unchanged);
  assert.equal(propertyReads, 0);

  const before = bitmapConfig({ displayWidth: 64 });
  engine.bitmapMmioConfig = before;
  const changed = engine.captureState();
  engine.bitmapMmioConfig = bitmapConfig({ displayWidth: 128 });
  const journal = engine.finalizeCapturedState(changed);
  assert.deepEqual({ ...journal.bc }, before);
});
