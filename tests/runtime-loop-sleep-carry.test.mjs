import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("run-loop sleep delays do not become a burst of accumulated execution steps", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const start = source.indexOf("function runLoopTick() {");
  const end = source.indexOf("\nfunction togglePreference(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  let now = 100;
  let stepCalls = 0;
  const scheduledDelays = [];
  const context = {
    performance: { now: () => now },
    runActive: true,
    runStopRequested: false,
    runLastTickAt: 90,
    runStepCarry: 0,
    runLastUiSyncAt: 0,
    getRunSpeedIndex: () => 0,
    RUN_SPEED_TABLE: [100],
    RUN_SPEED_INDEX_INTERACTION_LIMIT: 0,
    RUN_SPEED_UNLIMITED: Number.POSITIVE_INFINITY,
    RUN_LOOP_INTERVAL_MS: 16,
    RUN_LOOP_MAX_BATCH: 240,
    RUN_LOOP_MAX_BATCH_UNLIMITED: 2048,
    RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE: 24,
    RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST: 8,
    RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE: 7,
    RUN_LOOP_TIME_BUDGET_MS_FAST: 6,
    RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE: Number.POSITIVE_INFINITY,
    RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION: Number.POSITIVE_INFINITY,
    RUN_STEP_OPTIONS_TRACED: {},
    RUN_STEP_OPTIONS_PLAIN: {},
    toolManager: { hasRuntimeEventConsumers: () => false },
    engine: {
      step() {
        stepCalls += 1;
        return { ok: true, done: false, sleepMs: 1000 };
      }
    },
    addRunBenchmarkCpu() {},
    getNextRunLoopDelay: () => 10,
    scheduleRunLoop: (delay) => scheduledDelays.push(delay),
    incrementBackstepEstimate() {},
    flushRunOutputMessages() {}
  };

  vm.runInNewContext(source.slice(start, end), context);
  vm.runInContext("runLoopTick()", context);
  assert.equal(stepCalls, 1, "the first tick reaches the blocking sleep syscall");
  assert.equal(context.runLastTickAt, 1100, "the scheduled sleep is excluded from the next elapsed interval");
  assert.deepEqual(scheduledDelays, [1000]);

  now = 1100;
  vm.runInContext("runLoopTick()", context);
  assert.equal(stepCalls, 1, "waking at the scheduled deadline must not run a catch-up burst");
  assert.equal(context.runStepCarry, 0.1, "only one millisecond of post-wake time accrues at 100 steps/second");
  assert.deepEqual(scheduledDelays, [1000, 10]);
});
