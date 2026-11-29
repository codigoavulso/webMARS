import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("stack observer filters non-stack addresses before building segment classifications", async () => {
  const source = await readFile(new URL("../tools/stack-visualizer.js", import.meta.url), "utf8");
  const helper = source.match(/      function isPotentialStackAddress\(address\) \{[\s\S]*?\n      \}/)?.[0];
  assert.ok(helper);

  const context = vm.createContext({ stackBase: 0x7ffffffc });
  vm.runInContext(`
    function memoryMap() { return { stackBase }; }
    ${helper}
    globalThis.isPotentialStackAddress = isPotentialStackAddress;
  `, context);
  assert.equal(context.isPotentialStackAddress(0x7fc00000), true);
  assert.equal(context.isPotentialStackAddress(0x7fffffff), true);
  assert.equal(context.isPotentialStackAddress(0x7fbfffff), false);
  assert.equal(context.isPotentialStackAddress(0x80000000), false);

  const start = source.indexOf("if (typeof engine.registerMemoryObserver === \"function\") {");
  const end = source.indexOf("\n        releaseObservers = () => {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const observer = source.slice(start, end);
  assert.match(observer, /isPotentialStackAddress\(access\.address\)\s*&&\s*isStackAddress\(access\.address\)/);
  assert.match(observer, /isPotentialStackAddress\(firstWord\)\s*&&\s*isStackAddress\(firstWord\)/);
});
