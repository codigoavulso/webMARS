import assert from "node:assert/strict";
import test from "node:test";
import { buildBenchmarkRunners } from "../scripts/benchmark.mjs";

test("execution benchmark rejects partial, failed, or exceptional workload runs", async () => {
  let runResult = { ok: true, done: true, haltReason: "exit", stepsExecuted: 8 };
  const engine = {
    program: { textRows: [] },
    assemble() { return { ok: true }; },
    go() { return runResult; }
  };
  const runners = await buildBenchmarkRunners({ createEngine: () => engine, compileMiniC: null });
  const run = runners["execute-tight-loop"];

  let workload = await run();
  assert.equal(workload.measure(), 8, "a complete normal exit remains measurable");

  for (const partial of [
    { ok: true, done: false, haltReason: null, stepsExecuted: 8 },
    { ok: true, done: false, waitingForInput: true, stepsExecuted: 8 },
    { ok: true, done: false, stoppedOnBreakpoint: true, stepsExecuted: 8 },
    { ok: true, done: true, exception: true, haltReason: "exception", stepsExecuted: 8 },
    { ok: true, done: false, stepLimitReached: true, stepsExecuted: 500_000 },
    { ok: false, done: false, stepsExecuted: 0 }
  ]) {
    runResult = partial;
    workload = await run();
    assert.throws(() => workload.measure(), /did not complete normally/);
  }
});
