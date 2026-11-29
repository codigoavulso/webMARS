import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("runtime snapshots detach diagnostic arrays and entries from engine state", async () => {
  const engine = await createJavaScriptEngine();
  engine.program.warnings = [{ line: 1, message: "keep warning" }];
  engine.program.errors = [{ line: 2, code: "keep_error", message: "keep error" }];

  const snapshot = engine.getSnapshot();
  snapshot.warnings[0].message = "mutated warning";
  snapshot.warnings.push({ line: 3, message: "added warning" });
  snapshot.errors[0].message = "mutated error";
  snapshot.errors.pop();

  assert.deepEqual(engine.program.warnings, [{ line: 1, message: "keep warning" }]);
  assert.deepEqual(engine.program.errors, [{ line: 2, code: "keep_error", message: "keep error" }]);
});
