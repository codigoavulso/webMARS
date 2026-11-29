import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine, loadMipsHistory } from "./helpers/engines.mjs";

test("record reuses the normalized byte estimate for each execution-history entry", async () => {
  const { ExecutionHistory } = await loadMipsHistory();
  const history = new ExecutionHistory();
  let estimatedBytes = 128.9;
  let estimateReads = 0;
  const state = {};
  Object.defineProperty(state, "estimatedBytes", {
    get() {
      estimateReads += 1;
      return estimatedBytes;
    },
    set(value) {
      estimatedBytes = value;
    }
  });

  assert.equal(history.record(state, 2), true);
  assert.equal(estimateReads, 1);
  assert.equal(estimatedBytes, 128);
  assert.equal(history.length, 1);
  assert.equal(history.bytes, 128);

  assert.equal(history.record({ estimatedBytes: 96 }, 1), true);
  assert.equal(history.length, 1, "the history limit still evicts the oldest entry");
  assert.equal(history.bytes, 96, "eviction and insertion keep byte accounting exact");

  const pushed = new ExecutionHistory();
  pushed.push({ estimatedBytes: 12.9 });
  pushed.push({ estimatedBytes: "19" });
  pushed.push({ estimatedBytes: -3 });
  assert.equal(pushed.bytes, 31, "the fast path preserves flooring and invalid-estimate handling");
  pushed.shift();
  assert.equal(pushed.bytes, 19);
});

test("captured safe step counts bypass normalization while unusual counts remain bounded", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 1 } });
  const cases = [
    [42, 42],
    [42.9, 42],
    [-1, 0],
    [Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER]
  ];

  for (const [steps, expected] of cases) {
    const state = engine.captureState();
    state.steps = steps;
    assert.equal(engine.finalizeCapturedState(state).s, expected);
  }
});
