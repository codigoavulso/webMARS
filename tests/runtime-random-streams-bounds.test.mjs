import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("random syscalls and imported state enforce the random-stream bound", async () => {
  const syscalls = await readFile(new URL("../assets/js/app-modules/00-mips-syscalls.js", import.meta.url), "utf8");
  const maximum = Number(syscalls.match(/const MAX_RANDOM_STREAMS = ([\d_]+);/)?.[1]?.replaceAll("_", ""));
  assert.ok(Number.isSafeInteger(maximum) && maximum > 0);

  const engine = await createJavaScriptEngine();
  engine.randomStreams = new Map(Array.from({ length: maximum }, (_unused, index) => [index, index]));

  engine.registers[4] = -1;
  engine.registers[5] = 12345;
  engine.registers[2] = 40;
  const seededNewStream = engine.executeSyscall();
  assert.equal(seededNewStream.exception, true);
  assert.match(seededNewStream.message, /random stream/i);
  assert.equal(engine.randomStreams.size, maximum, "a failed seed must not grow the map");

  engine.registers[4] = maximum - 1;
  engine.registers[2] = 40;
  const reseededExistingStream = engine.executeSyscall();
  assert.equal(reseededExistingStream.exception, undefined, "existing streams remain usable at the limit");
  assert.equal(engine.randomStreams.size, maximum);

  engine.registers[4] = -2;
  engine.registers[2] = 41;
  const generatedNewStream = engine.executeSyscall();
  assert.equal(generatedNewStream.exception, true, "random generation must not create an over-limit stream");
  assert.equal(engine.randomStreams.size, maximum);

  const snapshot = engine.exportRuntimeState();
  snapshot.randomStreams = Array.from({ length: maximum + 1 }, (_unused, index) => [index, index]);
  assert.equal(engine.importRuntimeState(snapshot), false, "oversized imported maps must be rejected");
  assert.equal(engine.randomStreams.size, maximum, "a rejected import must preserve current state");
});
