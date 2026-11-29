import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("snapshot rendering continues with default preferences when preference lookup fails", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"]);
  const calls = [];
  const errors = [];
  let executeOptions = null;
  let registerOptions = null;
  const runtime = context.WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
    readSnapshot: () => null,
    hasAvailableBackstep: () => false,
    getPreferences() { throw new Error("preferences unavailable"); },
    updateControls() { calls.push("controls"); },
    executePane: { render(_snapshot, options) { calls.push("execute"); executeOptions = options; } },
    registersPane: { render(_snapshot, _changed, options) { calls.push("registers"); registerOptions = options; } },
    renderStatus() { calls.push("status"); },
    deliverToTools() { calls.push("tools"); },
    updateStore() { calls.push("store"); },
    recoverControls() { calls.push("recover"); },
    logError(error) { errors.push(error.message); }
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
  assert.equal(executeOptions.displayAddressesHex, false);
  assert.equal(registerOptions.displayValuesHex, false);
  assert.deepEqual(errors, ["preferences unavailable"]);
  assert.match(runtime.getLastError(), /preferences unavailable/);
});
