import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_BENCHMARK_REPETITIONS,
  collectWorkloadSamples,
  normalizeRepetitions,
  parseBenchmarkArguments
} from "../scripts/benchmark.mjs";

test("benchmark iteration counts are safe integers with a practical upper bound", async () => {
  assert.equal(normalizeRepetitions(5), 5);
  assert.equal(normalizeRepetitions(String(MAX_BENCHMARK_REPETITIONS)), MAX_BENCHMARK_REPETITIONS);
  for (const invalid of [MAX_BENCHMARK_REPETITIONS + 1, Number.MAX_SAFE_INTEGER, "9007199254740992", "1e100"]) {
    assert.throws(() => normalizeRepetitions(invalid), /no greater than/);
    assert.throws(() => parseBenchmarkArguments(["--repetitions", String(invalid)]), /no greater than/);
  }

  await assert.rejects(
    collectWorkloadSamples(async () => ({ measure() { return 1; } }), { warmupRuns: Number.MAX_SAFE_INTEGER }),
    /warmupRuns must be a non-negative integer no greater than/
  );
});
