import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

const corePath = new URL("../assets/js/app-modules/00-core.js", import.meta.url);

test("instruction notification payloads are only built when observers exist", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
`).ok, true);

  const notify = engine.notifyInstructionObservers.bind(engine);
  let notificationCalls = 0;
  engine.notifyInstructionObservers = (detail) => {
    notificationCalls += 1;
    return notify(detail);
  };

  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(notificationCalls, 0);

  const observed = [];
  const unsubscribe = engine.registerInstructionObserver((detail) => observed.push(detail));
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  unsubscribe();

  assert.equal(notificationCalls, 1);
  assert.equal(observed.length, 1);
  assert.equal(observed[0].type, "instruction");
});

test("active instruction observer dispatch skips redundant Set checks", async () => {
  const source = await readFile(corePath, "utf8");
  const start = source.indexOf("  notifyInstructionObservers(");
  const end = source.indexOf("\n  notifyMemoryObservers(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const dispatch = source.slice(start, end);

  assert.equal([...source.matchAll(/this\.instructionObservers\s*=/g)].length, 1);
  assert.match(source, /if \(this\.instructionObservers\.size > 0\)\s*\{\s*this\.notifyInstructionObservers\(/);
  assert.match(dispatch, /const observers = this\.instructionObservers;/);
  assert.match(dispatch, /observers\.forEach\(/);
  assert.doesNotMatch(dispatch, /instanceof Set|\.size/);
});
