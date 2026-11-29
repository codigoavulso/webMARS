import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("Run keeps the most recent write address until the batched UI sync", async () => {
  const runtimeSource = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const snapshotsSource = await readFile(new URL("../assets/js/app-modules/19-runtime-snapshots.js", import.meta.url), "utf8");
  const start = runtimeSource.indexOf("function runLoopTick() {");
  const end = runtimeSource.indexOf("\nfunction togglePreference(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const address = 0x10010000;
  const observedSyncs = [];
  const times = [1000, 1000, 1000, 1010, 1010, 1050, 1050, 1050, 1070, 1070];
  let timeIndex = 0;
  let stepCalls = 0;
  const context = {
    performance: { now: () => times[Math.min(timeIndex++, times.length - 1)] },
    runActive: true,
    runStopRequested: false,
    runLastTickAt: 950,
    runStepCarry: 0,
    runLastUiSyncAt: 950,
    runPendingMemoryWriteAddress: null,
    getRunSpeedIndex: () => 0,
    RUN_SPEED_TABLE: [20],
    RUN_SPEED_INDEX_INTERACTION_LIMIT: 0,
    RUN_SPEED_UNLIMITED: 40,
    RUN_LOOP_INTERVAL_MS: 16,
    RUN_LOOP_MAX_BATCH: 240,
    RUN_LOOP_MAX_BATCH_UNLIMITED: 2048,
    RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_INTERACTIVE: 24,
    RUN_LOOP_COOPERATIVE_CHECK_INTERVAL_FAST: 8,
    RUN_LOOP_TIME_BUDGET_MS_INTERACTIVE: 7,
    RUN_LOOP_TIME_BUDGET_MS_FAST: 6,
    RUN_LOOP_UI_SYNC_INTERVAL_MS_INTERACTIVE: 66,
    RUN_LOOP_TOOL_SYNC_INTERVAL_MS_NO_INTERACTION: 120,
    RUN_STEP_OPTIONS_TRACED: {},
    RUN_STEP_OPTIONS_PLAIN: {},
    toolManager: { hasRuntimeEventConsumers: () => false },
    engine: {
      lastMemoryWriteAddress: null,
      step() {
        stepCalls += 1;
        this.lastMemoryWriteAddress = stepCalls === 1 ? address : null;
        return { ok: true, done: false, sleepMs: 0, runIo: false };
      },
      getSnapshot() {
        return {
          steps: stepCalls,
          lastMemoryWriteAddress: this.lastMemoryWriteAddress,
          memoryWords: new Map([[address, 7]]),
          registers: [],
          textRows: [],
          labels: []
        };
      }
    },
    syncSnapshot(_snapshot, options) { observedSyncs.push(options); },
    addRunBenchmarkCpu() {},
    getNextRunLoopDelay: () => 10,
    scheduleRunLoop() {},
    incrementBackstepEstimate() {},
    flushRunOutputMessages() {}
  };

  vm.runInNewContext(runtimeSource.slice(start, end), context);
  vm.runInContext("runLoopTick()", context);
  assert.equal(stepCalls, 1);
  assert.equal(observedSyncs.length, 0, "the first tick has not reached the UI sync deadline");
  assert.equal(context.runPendingMemoryWriteAddress, address);
  vm.runInContext("runLoopTick()", context);
  assert.equal(stepCalls, 2, "the next tick should execute a non-writing instruction");
  assert.equal(observedSyncs.length, 1);
  assert.equal(observedSyncs[0].focusDataAddress, address);

  const snapshotContext = vm.createContext({ address });
  vm.runInContext(snapshotsSource, snapshotContext);
  vm.runInContext(`
    const rendered = [];
    const runtime = WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
      readSnapshot: () => null,
      hasAvailableBackstep: () => false,
      getPreferences: () => ({}),
      updateControls() {},
      executePane: { render(_snapshot, options) {
        rendered.push({ changed: [...options.changedDataAddresses], focus: options.focusDataAddress });
      } },
      registersPane: { render() {} },
      renderStatus() {},
      deliverToTools() {},
      updateStore() {},
      recoverControls() {},
      logError() {}
    });
    const snapshot = (steps, memoryWords) => ({
      assembled: false, steps, registers: [], memoryWords,
      textRows: [], labels: [], lastMemoryWriteAddress: null
    });
    runtime.syncSnapshot(snapshot(0, new Map()), { fastMode: true });
    runtime.syncSnapshot(snapshot(2, new Map([[address, 7]])), {
      fastMode: true, focusDataAddress: address
    });
    globalThis.renderedChanges = rendered;
  `, snapshotContext);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshotContext.renderedChanges[1])), {
    changed: [address],
    focus: address
  });
});
