import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("runtime memory reset diffs do not materialize a union of memory keys", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/19-runtime-snapshots.js", import.meta.url), "utf8");
  const context = vm.createContext({});
  vm.runInContext(`
    const NativeMap = Map;
    globalThis.Map = class GuardedMap extends NativeMap {
      keys() { throw new Error("snapshot diff must not materialize both key iterators"); }
    };
  `, context);
  vm.runInContext(source, context);
  vm.runInContext(`
    const diffs = [];
    const errors = [];
    const sync = WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
      readSnapshot: () => null,
      hasAvailableBackstep: () => false,
      getPreferences: () => ({}),
      updateControls() {},
      executePane: { render(_snapshot, options) { diffs.push([...options.changedDataAddresses]); } },
      registersPane: { render() {} },
      renderStatus() {},
      deliverToTools() {},
      updateStore() {},
      recoverControls() {},
      logError(error) { errors.push(error.message); }
    });
    const address = 0x10010000;
    const snapshot = (steps, memoryWords) => ({
      assembled: false, steps, registers: [], memoryWords, textRows: []
    });
    sync.syncSnapshot(snapshot(5, new Map([[address, 7]])));
    sync.syncSnapshot(snapshot(0, new Map()));
    globalThis.result = { diffs, errors, lastError: sync.getLastError() };
  `, context);

  assert.deepEqual(JSON.parse(JSON.stringify(context.result.diffs)), [[], [0x10010000]]);
  assert.deepEqual(JSON.parse(JSON.stringify(context.result.errors)), []);
  assert.equal(context.result.lastError, null);
});
