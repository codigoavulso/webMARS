import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";
import { loadScripts, projectRoot } from "./helpers/engines.mjs";

const runtimePath = resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js");
const { WebMarsModules } = await loadScripts([
  "assets/js/app-modules/19-run-scheduler.js",
  "assets/js/app-modules/19-runtime-io.js"
], { AbortController });
const { createRunScheduler } = WebMarsModules.runScheduler;
const { createRuntimeIo } = WebMarsModules.runtimeIo;

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Missing source marker: ${endMarker}`);
  return source.slice(start, end);
}

test("browser syscall hooks wait for Run I/O, and consume only the active popup reply", async () => {
  const replies = [];
  const opened = [];
  const output = [];
  const inputRequests = [];
  let input;
  let cleared = 0;
  let ready = 0;
  const createPopup = (options, dialog, signal) => new Promise(resolve => {
    opened.push({ ...options, id: dialog.windowIdPrefix, signal });
    replies.push(resolve);
  });
  const { hooks, flushRunOutputMessages, hasPopupRequest, discardPendingRequests } = createRuntimeIo({
    messagesPane: {
      consumeInput() { const text = input; input = undefined; return text; },
      requestInput(label, keyboard) { inputRequests.push([label, { ...keyboard }]); },
      clearInputRequest() { cleared++; },
      getRecentRunLines: () => "Earlier output",
      postRun: (text, options) => output.push([text, options?.translate])
    },
    translateText: (template, values = {}) => template.replace(/\{(\w+)\}/g, (_, key) => values[key]),
    runDialogPrompt: createPopup,
    runDialogConfirm: createPopup,
    postRunRaw: (template, { value }) => output.push([template.replace("{value}", value), false]),
    onInputReady: () => { ready++; },
    playMidiTone() {}
  });

  assert.equal(hooks.readInput({ service: 5, kind: "read-int" }).wait, true);
  assert.deepEqual(inputRequests[0], ["Input syscall 5", { inputMode: "numeric", enterKeyHint: "send" }]);
  input = "42";
  assert.equal(hooks.readInput({ service: 5, kind: "read-int", popup: true }).value, "42");
  input = "não";
  assert.equal(hooks.confirmInput({ message: "Proceed?" }).value, 1);
  assert.equal(cleared, 2);

  const first = { service: 52, kind: "input-float", popup: true, label: "First value" };
  const active = { ...first, label: "Next value" };
  assert.equal(hooks.readInput(first).wait, true);
  assert.equal(hasPopupRequest(), true);
  assert.equal(hooks.readInput(first).wait, true);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].inputMode, "decimal");
  assert.equal(opened[0].contextText, "Earlier output");
  assert.equal(hooks.readInput(active).wait, true);
  assert.equal(opened[0].signal.aborted, true);
  replies[0]({ ok: true, value: "99" });
  await Promise.resolve();
  assert.equal(ready, 0);
  assert.equal(hooks.readInput(active).wait, true);
  replies[1]({ ok: true, value: "2.5" });
  await Promise.resolve();
  assert.equal(ready, 1);
  assert.equal(hooks.readInput({ ...active, popup: false }).value, "2.5");
  assert.equal(hasPopupRequest(), false);

  assert.equal(hooks.readInput(active).wait, true);
  replies[2]({ ok: false });
  await Promise.resolve();
  assert.equal(hooks.readInput(active).cancelled, true);

  const message = { service: 55, message: "Done", messageType: 2 };
  assert.equal(hooks.messageDialog(message).wait, true);
  assert.equal(opened[3].id, "window-popup-message");
  replies[3](false);
  await Promise.resolve();
  assert.equal(hooks.messageDialog(message).value, true);
  assert.equal(hooks.messageDialog({ ...message, popup: false }).value, true);
  flushRunOutputMessages([{ text: "raw", translate: false }, "translated"]);
  assert.deepEqual(output, [
    ["**** user input : 2.5\n", false],
    ["Done", false],
    ["raw", false],
    ["translated", undefined]
  ]);

  assert.equal(hooks.readInput(active).wait, true);
  assert.equal(hooks.confirmInput({ popup: true, service: 50, message: "Proceed?" }).wait, true);
  assert.equal(hooks.messageDialog(message).wait, true);
  discardPendingRequests();
  assert.equal(hasPopupRequest(), false);
  assert(opened.slice(4, 7).every(dialog => dialog.signal.aborted));
  assert.equal(hooks.readInput(active).wait, true);
  assert.equal(opened.length, 8);
  const beforeStaleReplies = ready;
  replies[4]({ ok: true, value: "73" });
  replies[5]({ ok: true, value: "yes" });
  replies[6](true);
  await Promise.resolve();
  assert.equal(ready, beforeStaleReplies);
  assert.equal(hooks.readInput(active).wait, true);
  replies[7]({ ok: true, value: "42" });
  await Promise.resolve();
  assert.equal(hooks.readInput(active).value, "42");
});

test("shouldForcePopup opens an input popup even when inline input is preferred", async () => {
  const replies = [];
  const opened = [];
  const inputRequests = [];
  let forcePopup = true;
  let ready = 0;
  const { hooks, hasPopupRequest } = createRuntimeIo({
    messagesPane: {
      consumeInput: () => undefined,
      requestInput(label, keyboard) { inputRequests.push([label, keyboard]); },
      clearInputRequest() {},
      getRecentRunLines: () => "n = ",
      postRun() {}
    },
    translateText: (template, values = {}) => template.replace(/\{(\w+)\}/g, (_, key) => values[key]),
    runDialogPrompt: (options, dialog, signal) => new Promise((resolve) => {
      opened.push({ ...options, id: dialog.windowIdPrefix, signal });
      replies.push(resolve);
    }),
    runDialogConfirm: async () => ({ ok: true }),
    postRunRaw() {},
    onInputReady: () => { ready++; },
    playMidiTone() {},
    shouldForcePopup: () => forcePopup
  });

  const req = { service: 5, kind: "read-int", popup: false, label: "Enter integer" };
  assert.equal(hooks.readInput(req).wait, true);
  assert.equal(hasPopupRequest(), true);
  assert.equal(opened.length, 1);
  assert.equal(inputRequests.length, 0);
  replies[0]({ ok: true, value: "5" });
  await Promise.resolve();
  assert.equal(ready, 1);
  assert.equal(hooks.readInput(req).value, "5");
  assert.equal(hasPopupRequest(), false);

  forcePopup = false;
  assert.equal(hooks.readInput({ ...req, label: "Another integer" }).wait, true);
  assert.equal(opened.length, 1);
  assert.equal(inputRequests.length, 1);
});

test("user Stop cancels a pending sleep, terminates the engine once and consumes the pending memory focus", async () => {
  const source = await readFile(runtimePath, "utf8");
  const resetSource = sourceBetween(
    source,
    "function resetRunScheduling()",
    "\nfunction setAssemblyTag"
  );
  const terminateSource = sourceBetween(
    source,
    "function terminateRunByUser()",
    "\nfunction startRunBenchmark"
  );
  const discardSource = sourceBetween(source, "function discardRunInput()", "\nmessagesPane.setInputSubmittedHandler");
  const calls = [];
  let wake;
  const scheduler = createRunScheduler({
    setTimer(callback, delay) {
      assert.equal(delay, 60_000);
      wake = callback;
      return "long-sleep-timer";
    },
    clearTimer(timer) { calls.push(["clearTimeout", timer]); },
    tick() { assert.fail("A stopped run must never wake."); }
  });
  scheduler.schedule(60_000);
  const lastWriteAddress = 0x10010004;
  const context = vm.createContext({ calls, clearRunTimer: scheduler.clear, lastWriteAddress });

  vm.runInContext(`
    let runActive = true;
    let runStopRequested = true;
    let runLastTickAt = 123;
    let runStepCarry = 7;
    let runPendingMemoryWriteAddress = lastWriteAddress;
    let runLastUiSyncAt = 456;
    let runPausedForInput = true;
    let resumeRunAfterInput = true;
    let synchronizedSnapshot = null;
    let synchronizedOptions = null;
    let benchmarkOutcome = null;
    let benchmarkMetadata = null;
    let engineHalted = false;
    const usageEvents = [];

    const window = { WebMarsUsage: { track(...args) { usageEvents.push(args); } } };
    const messagesPane = {
      clearInputRequest(options) {
        calls.push(["clearInputRequest", options.discardQueued]);
      },
      selectMarsTab() {
        calls.push(["selectMarsTab"]);
      }
    };
    const engine = {
      stop() {
        calls.push(["engine.stop"]);
        engineHalted = true;
        return {
          ok: true,
          done: true,
          haltReason: "user",
          snapshot: { assembled: true, halted: true, steps: 9 }
        };
      }
    };

    function clearInputPauseState() {
      calls.push(["clearInputPauseState"]);
      runPausedForInput = false;
      resumeRunAfterInput = false;
    }
    function discardRunRequests() {
      calls.push(["discardRunRequests"]);
    }
    function resolveStableRuntimeSnapshot(snapshot) {
      calls.push(["resolveStableRuntimeSnapshot"]);
      return snapshot;
    }
    function syncSnapshot(snapshot, options) {
      calls.push(["syncSnapshot"]);
      synchronizedSnapshot = snapshot;
      synchronizedOptions = options;
    }
    function postMarsSystemLine() {
      calls.push(["postMarsSystemLine"]);
    }
    function translateText(value) {
      return value;
    }
    function finishRunBenchmark(outcome, metadata) {
      calls.push(["finishRunBenchmark"]);
      benchmarkOutcome = outcome;
      benchmarkMetadata = metadata;
    }

    ${resetSource}
    ${discardSource}
    ${terminateSource}

    const returned = terminateRunByUser();
    globalThis.observed = {
      returned,
      runActive,
      runStopRequested,
      runLastTickAt,
      runStepCarry,
      runPendingMemoryWriteAddress,
      runLastUiSyncAt,
      runPausedForInput,
      resumeRunAfterInput,
      synchronizedSnapshot,
      synchronizedOptions,
      benchmarkOutcome,
      benchmarkMetadata,
      engineHalted,
      usageEvents
    };
  `, context);

  const observed = context.observed;
  assert.equal(observed.returned.ok, true);
  wake();
  assert.equal(observed.runActive, false);
  assert.equal(observed.runStopRequested, false);
  assert.equal(observed.runLastTickAt, 0);
  assert.equal(observed.runStepCarry, 0);
  assert.equal(observed.runLastUiSyncAt, 0);
  assert.equal(observed.runPausedForInput, false);
  assert.equal(observed.resumeRunAfterInput, false);
  assert.equal(observed.engineHalted, true);
  assert.equal(observed.synchronizedSnapshot.halted, true);
  assert.equal(observed.synchronizedOptions.force, true);
  assert.equal(observed.synchronizedOptions.focusDataAddress, lastWriteAddress);
  assert.equal(observed.runPendingMemoryWriteAddress, null);
  assert.equal(observed.benchmarkOutcome, "user");
  assert.equal(observed.benchmarkMetadata.haltReason, "user");
  assert.equal(JSON.stringify(observed.usageEvents), '[["run_stopped"]]');

  const callNames = calls.map(([name]) => name);
  assert.equal(callNames[0], "clearTimeout");
  assert.equal(callNames.filter((name) => name === "discardRunRequests").length, 1);
  assert.equal(calls.find(([name]) => name === "clearInputRequest")?.[1], true);
  assert.equal(calls[0][1], "long-sleep-timer");
  assert.equal(callNames.filter((name) => name === "engine.stop").length, 1);
  assert.equal(callNames.filter((name) => name === "syncSnapshot").length, 1);
  assert.equal(callNames.filter((name) => name === "postMarsSystemLine").length, 1);
  assert.equal(callNames.filter((name) => name === "finishRunBenchmark").length, 1);
});

test("unlimited execution coalesces messages and discards a paused run's queued task after resume", () => {
  const messages = [];
  const channel = { port1: {}, port2: { postMessage(ticket) { messages.push(ticket); } } };
  let ticks = 0;
  const scheduler = createRunScheduler({
    channel,
    setTimer() { assert.fail("Unlimited execution must yield through the message channel."); },
    clearTimer() { assert.fail("No timer is pending."); },
    tick() {
      ticks += 1;
      if (ticks === 1) scheduler.schedule(0, true);
    }
  });
  scheduler.schedule(0, true);
  scheduler.schedule(0, true);
  assert.equal(messages.length, 1);
  scheduler.clear();
  scheduler.schedule(0, true);
  assert.equal(messages.length, 2);
  channel.port1.onmessage({ data: messages[0] });
  assert.equal(ticks, 0);
  channel.port1.onmessage({ data: messages[1] });
  assert.equal(ticks, 1);
  assert.equal(messages.length, 3);
  channel.port1.onmessage({ data: messages[1] });
  channel.port1.onmessage({ data: messages[2] });
  assert.equal(ticks, 2);
});

test("timed runs and the unlimited fallback ignore a cancelled timeout after resume", () => {
  const timers = [];
  const cancelled = [];
  let ticks = 0;
  const scheduler = createRunScheduler({
    setTimer(callback, delay) { timers.push({ callback, delay }); return timers.length - 1; },
    clearTimer(id) { cancelled.push(id); },
    tick() { ticks += 1; }
  });
  scheduler.schedule(34);
  assert.equal(timers[0].delay, 34);
  scheduler.clear();
  assert.deepEqual(cancelled, [0]);
  scheduler.schedule(0, true);
  assert.equal(timers[1].delay, 0);
  timers[0].callback();
  assert.equal(ticks, 0);
  timers[1].callback();
  assert.equal(ticks, 1);
});

test("Pause and internal stopRunLoop do not terminate the engine", async () => {
  const source = await readFile(runtimePath, "utf8");
  const pauseSource = sourceBetween(source, "  pause() {", "\n  stop() {");
  const stopCommandSource = sourceBetween(source, "  stop() {", "\n  backstep() {");
  const internalStopSource = sourceBetween(
    source,
    "function stopRunLoop()",
    "\nfunction terminateRunByUser"
  );

  assert.doesNotMatch(pauseSource, /engine\.stop|terminateRunByUser/);
  assert.doesNotMatch(internalStopSource, /engine\.stop|terminateRunByUser/);
  assert.match(stopCommandSource, /terminateRunByUser\(\)/);
  assert.doesNotMatch(stopCommandSource, /runStopRequested\s*=\s*true/);

  const calls = [];
  const context = vm.createContext({ calls });
  vm.runInContext(`
    let runActive = true;
    let runPausedForInput = false;
    const engine = {
      getSnapshot() {
        calls.push("engine.getSnapshot");
        return { assembled: true };
      }
    };
    function postMarsMessage() {
      calls.push("postMarsMessage");
    }
    function terminateRunByUser() {
      calls.push("terminateRunByUser");
    }
    const commands = {
      ${stopCommandSource}
    };
    commands.stop();
  `, context);

  assert.deepEqual(calls, ["terminateRunByUser"]);
});
