import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("tool delivery failure does not prevent snapshot state from reaching the store", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"]);
  const calls = [];
  const errors = [];
  const runtime = context.WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
    readSnapshot: () => null,
    hasAvailableBackstep: () => false,
    getPreferences: () => ({}),
    updateControls() {},
    executePane: { render() {} },
    registersPane: { render() {} },
    renderStatus() {},
    deliverToTools() {
      calls.push("tools");
      throw new Error("tool delivery failed");
    },
    updateStore(snapshot) {
      calls.push(["store", snapshot.steps]);
    },
    recoverControls() {},
    logError(error) { errors.push(error.message); }
  });
  const snapshot = {
    assembled: false,
    steps: 3,
    registers: [],
    memoryWords: new Map(),
    textRows: [],
    labels: []
  };

  assert.doesNotThrow(() => runtime.syncSnapshot(snapshot));
  assert.deepEqual(calls, ["tools", ["store", 3]]);
  assert.deepEqual(errors, ["tool delivery failed"]);
  assert.match(runtime.getLastError(), /tool delivery failed/);
});
