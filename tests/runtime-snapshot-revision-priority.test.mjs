import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("live snapshot from a new machine revision outranks stale higher step counts", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"]);
  const snapshots = context.WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
    readSnapshot: () => liveSnapshot
  });
  const staleSnapshot = {
    assembled: true,
    runtimeRevision: 8,
    steps: 900,
    backstepDepth: 0,
    textRows: [{ address: 0x00400000 }]
  };
  const liveSnapshot = {
    assembled: true,
    runtimeRevision: 9,
    steps: 0,
    backstepDepth: 0,
    textRows: [{ address: 0x00400000 }]
  };

  assert.equal(snapshots.resolveStableRuntimeSnapshot(staleSnapshot), liveSnapshot);

  const sameRevisionSnapshot = { ...liveSnapshot, steps: 4 };
  assert.equal(snapshots.resolveStableRuntimeSnapshot(sameRevisionSnapshot), sameRevisionSnapshot);
});
