import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("low-speed Run avoids unnecessary 50 ms idle polling", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("function getNextRunLoopDelay");
  const end = source.indexOf("\nfunction runLoopTick", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const idleDelay = /const RUN_LOOP_MAX_IDLE_DELAY_MS = (\d+);/.exec(source)?.[1];
  assert.equal(idleDelay, "250");

  const context = vm.createContext({});
  vm.runInContext(`
    const RUN_SPEED_UNLIMITED = 40;
    const RUN_LOOP_INTERVAL_MS = 16;
    const RUN_LOOP_MAX_IDLE_DELAY_MS = ${idleDelay};
    let runLastTickAt = 1000;
    let runStepCarry = 0;
    const performance = { now: () => 1000 };
    ${source.slice(start, end)}
    globalThis.delays = [
      getNextRunLoopDelay(0.05, 1000),
      getNextRunLoopDelay(1, 1000),
      getNextRunLoopDelay(20, 1000),
      getNextRunLoopDelay(30, 1000)
    ];
  `, context);

  assert.deepEqual([...context.delays], [250, 250, 50, 34]);
});
