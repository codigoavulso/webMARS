import assert from "node:assert/strict";
import test from "node:test";
import { buildBenchmarkRunners } from "../scripts/benchmark.mjs";

test("benchmark workload counters do not add full snapshots to timed work", async () => {
  const engines = [];
  const createEngine = async () => {
    const record = { snapshotReads: 0, observer: null, goLimit: null };
    const engine = {
      program: { textRows: [] },
      assemble() {
        this.program.textRows = Array.from({ length: 7 }, () => ({}));
        return { ok: true };
      },
      go(limit) {
        record.goLimit = limit;
        for (let index = 0; index < 130; index += 1) record.observer?.({});
        return { ok: true, done: true, haltReason: "exit", stepsExecuted: 130 };
      },
      getSnapshot() {
        record.snapshotReads += 1;
        return { steps: 999, textRows: [] };
      },
      registerInstructionObserver(observer) {
        record.observer = observer;
        return () => { record.observer = null; };
      }
    };
    engines.push(record);
    return engine;
  };

  const runners = await buildBenchmarkRunners({ createEngine, compileMiniC: null });
  const assembly = await runners["assemble-small"]();
  assert.equal(assembly.measure(), 7);
  assert.equal(engines[0].snapshotReads, 0);

  const execution = await runners["execute-tight-loop"]();
  assert.equal(execution.measure(), 130);
  assert.equal(engines[1].snapshotReads, 0);

  const withTool = await runners["execute-with-tool"]();
  assert.equal(withTool.measure(), 130);
  assert.equal(engines[2].snapshotReads, 2);
  assert.equal(engines[2].goLimit, engines[1].goLimit);
  await withTool.cleanup();
});
