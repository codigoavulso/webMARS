import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const snapshotsPath = new URL("../assets/js/app-modules/19-runtime-snapshots.js", import.meta.url);

test("aligned runtime register rows diff without allocating a temporary Map", async () => {
  const source = await readFile(snapshotsPath, "utf8");
  const diffStart = source.indexOf("function computeSnapshotDiff(");
  const baselineStart = source.indexOf("function createSnapshotDiffBaseline(", diffStart);
  assert.notEqual(diffStart, -1);
  assert.notEqual(baselineStart, -1);
  assert.doesNotMatch(source.slice(diffStart, baselineStart), /snapshot\.registers\.forEach/);
  const context = vm.createContext({});
  vm.runInContext(`
    let mapAllocations = 0;
    const NativeMap = Map;
    globalThis.Map = class CountingMap extends NativeMap {
      constructor(...args) {
        super(...args);
        mapAllocations += 1;
      }
    };
    globalThis.getMapAllocations = () => mapAllocations;
    globalThis.resetMapAllocations = () => { mapAllocations = 0; };
  `, context);
  vm.runInContext(source, context);
  vm.runInContext(`
    const renderedChanges = [];
    const loggedErrors = [];
    let currentSnapshot = null;
    const sync = WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
      readSnapshot: () => currentSnapshot,
      hasAvailableBackstep: () => false,
      getPreferences: () => ({}),
      updateControls() {},
      executePane: { render() {} },
      registersPane: { render(_snapshot, changed) { renderedChanges.push([...changed]); } },
      renderStatus() {},
      deliverToTools() {},
      updateStore() {},
      recoverControls() {},
      logError(error) { loggedErrors.push(error?.message || String(error)); }
    });
    const registerRow = (index, name, value) => {
      const row = { index, name, value };
      Object.defineProperty(row, "unused", {
        enumerable: true,
        get() { throw new Error("snapshot baseline must copy only register index and value"); }
      });
      return row;
    };
    const snapshot = (steps, pc, zero, registers = null) => ({
      assembled: false,
      halted: false,
      steps,
      backstepDepth: 0,
      backstepHistoryStartStep: 0,
      backstepHistoryBytes: 0,
      backstepHistoryBudgetBytes: 0,
      memoryUsageBytes: 0,
      maxMemoryBytes: 0,
      pc,
      pcHex: "0x0",
      textRowsIncluded: false,
      textRowCount: 0,
      textRows: [],
      dataRows: [],
      labelsIncluded: false,
      labels: [],
      registers: registers || [registerRow("pc", "$pc", pc), registerRow(0, "$zero", zero)],
      memoryWords: new Map(),
      lastMemoryWriteAddress: null,
      bitmapMmioConfig: null,
      pendingExternalInterrupt: 0,
      cop0: [],
      cop1: [],
      fpuFlags: [],
      fpuControlStatus: 0,
      warnings: [],
      errors: []
    });
    const fastOptionsWithoutEnumeration = () => {
      const options = { fastMode: true };
      Object.defineProperty(options, "unused", {
        enumerable: true,
        get() { throw new Error("snapshot diff must not clone unrelated render options"); }
      });
      return options;
    };

    currentSnapshot = snapshot(1, 0, 1);
    const initialRegisters = currentSnapshot.registers;
    let initialRegisterReads = 0;
    Object.defineProperty(currentSnapshot, "registers", {
      enumerable: true,
      get() {
        initialRegisterReads += 1;
        return initialRegisters;
      }
    });
    sync.syncSnapshot(currentSnapshot, { fastMode: true });
    globalThis.initialRegisterReads = initialRegisterReads;
    currentSnapshot = snapshot(2, 4, 0);
    resetMapAllocations();
    sync.syncSnapshot(currentSnapshot, fastOptionsWithoutEnumeration());
    globalThis.aligned = {
      mapAllocations: getMapAllocations(),
      changed: renderedChanges[1],
      loggedErrors
    };

    currentSnapshot = snapshot(3, 8, 2, [
      registerRow(0, "$zero", 2),
      registerRow("pc", "$pc", 8)
    ]);
    resetMapAllocations();
    sync.syncSnapshot(currentSnapshot, fastOptionsWithoutEnumeration());
    globalThis.reordered = {
      mapAllocations: getMapAllocations(),
      changed: renderedChanges[2]
    };
  `, context);

  assert.equal(context.aligned.mapAllocations, 0);
  assert.equal(context.initialRegisterReads, 1, "baseline creation reads the snapshot register array once");
  assert.deepEqual(JSON.parse(JSON.stringify(context.aligned.changed)), ["pc", "$pc", "0", "$zero"]);
  assert.deepEqual(JSON.parse(JSON.stringify(context.aligned.loggedErrors)), []);
  assert.equal(context.reordered.mapAllocations, 1, "reordered rows retain the keyed compatibility fallback");
  assert.deepEqual(JSON.parse(JSON.stringify(context.reordered.changed)), ["0", "$zero", "pc", "$pc"]);
});

test("skip-heavy snapshot sync reuses an empty diff without allocating Sets", async () => {
  const source = await readFile(snapshotsPath, "utf8");
  const context = vm.createContext({});
  vm.runInContext(`
    let setAllocations = 0;
    const NativeSet = Set;
    globalThis.Set = class CountingSet extends NativeSet {
      constructor(...args) {
        super(...args);
        setAllocations += 1;
      }
    };
    globalThis.getSetAllocations = () => setAllocations;
    globalThis.resetSetAllocations = () => { setAllocations = 0; };
  `, context);
  vm.runInContext(source, context);
  vm.runInContext(`
    const diffs = [];
    const sync = WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
      readSnapshot: () => null,
      hasAvailableBackstep: () => false,
      getPreferences: () => ({}),
      updateControls() {},
      executePane: { render() {} },
      registersPane: { render() {} },
      renderStatus(_snapshot, diff) { diffs.push(diff); },
      deliverToTools() {},
      updateStore() {},
      recoverControls() {},
      logError() {}
    });
    const snapshot = { assembled: false, steps: 0, registers: [], memoryWords: new Map(), textRows: [] };
    resetSetAllocations();
    sync.syncSnapshot(snapshot, { skipHeavyRender: true, preservePreviousSnapshot: true });
    sync.syncSnapshot(snapshot, { skipHeavyRender: true, preservePreviousSnapshot: true });
    globalThis.observed = {
      allocations: getSetAllocations(),
      sameDiff: diffs[0] === diffs[1],
      sizes: diffs.map((diff) => [diff.changedRegisters.size, diff.changedDataAddresses.size])
    };
  `, context);

  assert.equal(context.observed.allocations, 0);
  assert.equal(context.observed.sameDiff, true);
  assert.deepEqual(JSON.parse(JSON.stringify(context.observed.sizes)), [[0, 0], [0, 0]]);
});

test("snapshot register baselines preserve sparse register rows", async () => {
  const source = await readFile(snapshotsPath, "utf8");
  const context = vm.createContext({});
  vm.runInContext(source, context);
  vm.runInContext(`
    const loggedErrors = [];
    const renderedChanges = [];
    let currentSnapshot = null;
    const sync = WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
      readSnapshot: () => currentSnapshot,
      hasAvailableBackstep: () => false,
      getPreferences: () => ({}),
      updateControls() {},
      executePane: { render() {} },
      registersPane: { render(_snapshot, changed) { renderedChanges.push([...changed]); } },
      renderStatus() {},
      deliverToTools() {},
      updateStore() {},
      recoverControls() {},
      logError(error) { loggedErrors.push(error?.message || String(error)); }
    });
    const row = (index, name, value) => ({ index, name, value });
    const snapshot = (steps, value) => {
      const registers = new Array(3);
      registers[0] = row("pc", "$pc", 0);
      registers[2] = row(1, "$at", value);
      return {
        assembled: false,
        halted: false,
        steps,
        backstepDepth: 0,
        backstepHistoryStartStep: 0,
        backstepHistoryBytes: 0,
        backstepHistoryBudgetBytes: 0,
        memoryUsageBytes: 0,
        maxMemoryBytes: 0,
        pc: 0,
        pcHex: "0x0",
        textRowsIncluded: false,
        textRowCount: 0,
        textRows: [],
        dataRows: [],
        labelsIncluded: false,
        labels: [],
        registers,
        memoryWords: new Map(),
        lastMemoryWriteAddress: null,
        bitmapMmioConfig: null,
        pendingExternalInterrupt: 0,
        cop0: [],
        cop1: [],
        fpuFlags: [],
        fpuControlStatus: 0,
        warnings: [],
        errors: []
      };
    };
    currentSnapshot = snapshot(1, 1);
    sync.syncSnapshot(currentSnapshot, { fastMode: true });
    currentSnapshot = snapshot(2, 2);
    sync.syncSnapshot(currentSnapshot, { fastMode: true });
    globalThis.observed = { loggedErrors, changed: renderedChanges[1] };
  `, context);

  assert.deepEqual(JSON.parse(JSON.stringify(context.observed.loggedErrors)), []);
  assert.deepEqual(JSON.parse(JSON.stringify(context.observed.changed)), ["1", "$at"]);
});
