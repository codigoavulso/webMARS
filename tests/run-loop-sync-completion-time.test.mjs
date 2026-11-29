import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("Run throttles UI sync from completion of a slow snapshot", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("function runLoopTick() {");
  const end = source.indexOf("\nfunction togglePreference(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  function createContext({ speed, index, syncInterval, elapsed = 100, syncCost = 100 }) {
    let now = 1000;
    let syncs = 0;
    let steps = 0;
    const context = {
      performance: { now: () => now },
      runActive: true,
      runStopRequested: false,
      runLastTickAt: now - elapsed,
      runStepCarry: 0,
      runLastUiSyncAt: 0,
      runPendingMemoryWriteAddress: null,
      getRunSpeedIndex: () => index,
      RUN_SPEED_TABLE: [30, ...Array.from({ length: 40 }, () => speed)],
      RUN_SPEED_INDEX_INTERACTION_LIMIT: 0,
      RUN_SPEED_UNLIMITED: Number.POSITIVE_INFINITY,
      RUN_LOOP_INTERVAL_MS: 16,
      RUN_LOOP_MAX_BATCH: 240,
      RUN_LOOP_MAX_BATCH_UNLIMITED: 2048,
      RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE: 24,
      RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST: 8,
      RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE: 7,
      RUN_LOOP_TIME_BUDGET_MS_FAST: 6,
      RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE: syncInterval,
      RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION: syncInterval,
      RUN_STEP_OPTIONS_TRACED: {},
      RUN_STEP_OPTIONS_PLAIN: {},
      toolManager: { hasRuntimeEventConsumers: () => false },
      engine: {
        lastMemoryWriteAddress: null,
        step() {
          steps += 1;
          return { ok: true, done: false, sleepMs: 0 };
        },
        getSnapshot() { return { steps }; }
      },
      syncSnapshot() { syncs += 1; now += syncCost; },
      addRunBenchmarkCpu() {},
      getNextRunLoopDelay: () => 10,
      scheduleRunLoop() {},
      incrementBackstepEstimate() {},
      flushRunOutputMessages() {},
      get syncs() { return syncs; },
      get steps() { return steps; }
    };
    vm.runInNewContext(source.slice(start, end), context);
    return { context, tick: () => vm.runInContext("runLoopTick()", context) };
  }

  const interactive = createContext({ speed: 30, index: 0, syncInterval: 66 });
  interactive.tick();
  assert.equal(interactive.context.steps, 3);
  assert.equal(interactive.context.syncs, 1,
    "a sync taking longer than its interval must not trigger another sync on the next instruction");

  const unlimited = createContext({ speed: Number.POSITIVE_INFINITY, index: 1, syncInterval: 120, syncCost: 200 });
  unlimited.tick();
  unlimited.tick();
  assert.equal(unlimited.context.syncs, 1,
    "a slow non-interactive sync must not be repeated at every fast run-loop tick");
});
