import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("control callback failures are logged without aborting snapshot synchronization", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"]);
  const calls = [];
  const loggedErrors = [];
  const runtime = context.WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
    readSnapshot: () => null,
    hasAvailableBackstep: () => false,
    getPreferences: () => ({}),
    updateControls() {
      calls.push("controls");
      throw new Error("controls failed");
    },
    executePane: { render() { calls.push("execute"); } },
    registersPane: { render() { calls.push("registers"); } },
    renderStatus() { calls.push("status"); },
    deliverToTools() { calls.push("tools"); },
    updateStore() { calls.push("store"); },
    recoverControls() {
      calls.push("recover");
      throw new Error("recovery failed");
    },
    logError(error) {
      loggedErrors.push(error.message);
      throw new Error("logger failed");
    }
  });
  const snapshot = {
    assembled: false,
    steps: 0,
    registers: [],
    memoryWords: new Map(),
    textRows: [],
    labels: []
  };

  assert.doesNotThrow(() => runtime.syncSnapshot(snapshot));
  assert.deepEqual(calls, ["controls", "execute", "registers", "status", "tools", "store", "recover"]);
  assert.deepEqual(loggedErrors, ["controls failed", "recovery failed"]);
  assert.match(runtime.getLastError(), /controls failed/);
});
