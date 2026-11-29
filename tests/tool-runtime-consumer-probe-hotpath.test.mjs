import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const managerPath = new URL("../assets/js/app-modules/12-ui-tool-manager.js", import.meta.url);

test("runtime-event consumer probe avoids a temporary active-tools Map and stops at the first live consumer", async () => {
  const source = await readFile(managerPath, "utf8");
  const start = source.indexOf("function isRuntimeToolActive(");
  const end = source.indexOf("\nfunction deliverToolSnapshotBatch(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const helperSource = source.slice(start, end);
  assert.match(source, /hasRuntimeEventConsumers\(\)\s*\{\s*return hasActiveRuntimeEventConsumer\(instances\);\s*\}/);
  assert.doesNotMatch(helperSource, /new Map|activeInstances/);

  const context = vm.createContext({ Map: class UnexpectedAllocation { constructor() { throw new Error("temporary map"); } } });
  vm.runInContext(`${helperSource}\nglobalThis.probe = hasActiveRuntimeEventConsumer;`, context);
  const visited = [];
  const tools = [
    { runtimeEventConsumer: false, isRuntimeActive() { visited.push("non-consumer"); return true; } },
    { runtimeEventConsumer: true, isRuntimeActive() { visited.push("hidden"); return false; } },
    { runtimeEventConsumer: true, isRuntimeActive() { visited.push("broken"); throw new Error("broken tool"); } },
    { runtimeEventConsumer: true, isRuntimeActive() { visited.push("live"); return true; } },
    { runtimeEventConsumer: true, isRuntimeActive() { visited.push("after-live"); return true; } }
  ];
  const instances = { values: () => tools.values() };

  assert.equal(context.probe(instances), true);
  assert.deepEqual(visited, ["hidden", "broken", "live"]);

  visited.length = 0;
  tools.splice(3);
  assert.equal(context.probe(instances), false);
  assert.deepEqual(visited, ["hidden", "broken"]);

  tools.push({ runtimeEventConsumer: true });
  assert.equal(context.probe(instances), true, "consumers without an activity callback remain active");
});

test("runtime-event batches filter active consumers without materializing an intermediate Map", async () => {
  const source = await readFile(managerPath, "utf8");
  const start = source.indexOf("function isRuntimeToolActive(");
  const end = source.indexOf("\nfunction createInstructionCounterEvents(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const deliveryHelpers = source.slice(start, end);
  assert.doesNotMatch(deliveryHelpers, /new Map/);
  assert.doesNotMatch(deliveryHelpers, /const createDelivery\s*=/, "batch consumers should not pay for an unused delivery-factory closure");
  assert.match(source, /onRuntimeEventBatch\(events, eventsAreFiltered = false\)\s*\{\s*if \(!Array\.isArray\(events\) \|\| events\.length === 0\) return;\s*deliverToolRuntimeEventBatch\(instances, events, reportSnapshotFailure, eventsAreFiltered === true\);/);
  const managerBatch = source.match(/onRuntimeEventBatch\(events, eventsAreFiltered = false\)\s*\{[\s\S]*?\n    \},/)?.[0] || "";
  assert.doesNotMatch(managerBatch, /filter\(Boolean\)/);
  const appRuntime = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  assert.match(appRuntime, /if \(result\?\.runtimeEvent\) \(toolRuntimeEvents \?\?= \[\]\)\.push\(result\.runtimeEvent\);/);
  assert.match(appRuntime, /toolManager\.onRuntimeEventBatch\(toolRuntimeEvents, true\);/);

  const context = vm.createContext({});
  vm.runInContext(`${deliveryHelpers}\nglobalThis.dispatchBatch = deliverToolRuntimeEventBatch;`, context);
  vm.runInContext(`
    const delivered = [];
    let nonConsumerActivityChecks = 0;
    const instances = new Map([
      ["hidden", { runtimeEventConsumer: true, isRuntimeActive: () => false, onRuntimeEvent: () => delivered.push("hidden") }],
      ["broken", { runtimeEventConsumer: true, isRuntimeActive() { throw new Error("broken tool"); }, onRuntimeEvent: () => delivered.push("broken") }],
      ["live", {
        runtimeEventConsumer: true,
        onRuntimeEventBatch: (events) => delivered.push(events[0].stepAfter)
      }],
      ["legacy", {
        runtimeEventConsumer: true,
        onRuntimeEvent(event, delivery) {
          delivered.push([event.stepAfter, delivery.batchSize, delivery.isLast, delivery.retainHistory]);
        }
      }],
      ["snapshot-only", { runtimeEventConsumer: false, isRuntimeActive() { nonConsumerActivityChecks += 1; return true; }, onRuntimeEvent: () => delivered.push("snapshot-only") }]
    ]);
    dispatchBatch(instances, [null, { type: "instruction", stepAfter: 7 }, false]);
    const noFilterEvents = new (class extends Array {
      filter() { throw new Error("trusted event batches must not allocate a filtered copy"); }
    })();
    noFilterEvents.push({ type: "instruction", stepAfter: 8 });
    const beforeTrustedBatch = delivered.length;
    dispatchBatch(instances, noFilterEvents, undefined, true);
    globalThis.observedDelivery = { delivered, nonConsumerActivityChecks, beforeTrustedBatch };
  `, context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.observedDelivery.delivered)), [7, [7, 1, true, true], 8, [8, 1, true, true]]);
  assert.equal(context.observedDelivery.nonConsumerActivityChecks, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(context.observedDelivery.delivered.slice(context.observedDelivery.beforeTrustedBatch))), [8, [8, 1, true, true]]);
});

test("snapshot dispatch filters active tools directly instead of building a filtered Map", async () => {
  const source = await readFile(managerPath, "utf8");
  const start = source.indexOf("function isRuntimeToolActive(");
  const end = source.indexOf("\nfunction createToolRuntimeEventDelivery(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const snapshotHelpers = source.slice(start, end);
  assert.match(source, /onSnapshot\(snapshot, options = \{\}\)\s*\{\s*if \(!snapshot\) return;\s*latestSnapshot = snapshot;\s*deliverSnapshots\(\s*\[snapshot\],\s*instances,\s*options\.snapshotOnly === true \? isActiveRuntimeSnapshotConsumer : isRuntimeToolActive\s*\);/);

  const context = vm.createContext({});
  vm.runInContext(`${snapshotHelpers}\nglobalThis.dispatchSnapshots = deliverToolSnapshotBatch;`, context);
  vm.runInContext(`
    const received = [];
    const instances = new Map([
      ["active-snapshot", { snapshotConsumer: true, runtimeEventConsumer: false, isRuntimeActive: () => true, onSnapshot: () => received.push("active") }],
      ["event-consumer", { snapshotConsumer: true, runtimeEventConsumer: true, isRuntimeActive: () => true, onSnapshot: () => received.push("event") }],
      ["hidden", { snapshotConsumer: true, runtimeEventConsumer: false, isRuntimeActive: () => false, onSnapshot: () => received.push("hidden") }],
      ["broken", { snapshotConsumer: true, runtimeEventConsumer: false, isRuntimeActive() { throw new Error("broken tool"); }, onSnapshot: () => received.push("broken") }]
    ]);
    const singleSnapshot = new (class extends Array {
      filter() { throw new Error("single-snapshot delivery must not allocate a filtered copy"); }
    })();
    singleSnapshot.push({ steps: 1 });
    dispatchSnapshots(instances, singleSnapshot, () => {}, isActiveRuntimeSnapshotConsumer);
    globalThis.observedSnapshots = received;
  `, context);
  assert.deepEqual([...context.observedSnapshots], ["active"]);
});

test("legacy runtime-event delivery reads stepAfter once per event", async () => {
  const source = await readFile(managerPath, "utf8");
  const start = source.indexOf("function isRuntimeToolActive(");
  const end = source.indexOf("\nfunction createInstructionCounterEvents(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const deliveryHelpers = source.slice(start, end);
  const context = vm.createContext({});
  vm.runInContext(`${deliveryHelpers}\nglobalThis.dispatchBatch = deliverToolRuntimeEventBatch;`, context);
  vm.runInContext(`
    let stepReads = 0;
    const event = {
      historyStartStep: 0,
      get stepAfter() {
        stepReads += 1;
        return 1;
      }
    };
    const instances = new Map([[
      "legacy",
      { runtimeEventConsumer: true, onRuntimeEvent(_event, delivery) {
        globalThis.observedDelivery = [delivery.retainHistory, delivery.batchIndex, delivery.isLast];
      } }
    ]]);
    dispatchBatch(instances, [event]);
    globalThis.observedStepReads = stepReads;
  `, context);

  assert.equal(context.observedStepReads, 1);
  assert.deepEqual([...context.observedDelivery], [true, 0, true]);
});
