import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";
import { projectRoot } from "./helpers/engines.mjs";

class MockInput {
  constructor() {
    this.value = "";
    this.listeners = new Map();
    this.customValidity = "";
    this.reportedValidity = false;
  }

  addEventListener(name, handler) { this.listeners.set(name, handler); }
  focus() {}
  setCustomValidity(message) { this.customValidity = message; }
  reportValidity() { this.reportedValidity = true; return !this.customValidity; }
  setSelectionRange() {}
}

class MockTextarea extends MockInput {}

async function createMessagesPane() {
  const source = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const start = source.indexOf("function createMessagesPane(refs, limit) {");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.notEqual(start, -1, "messages pane factory should exist");
  assert.notEqual(end, -1, "messages pane factory should end before another function");

  const context = vm.createContext({
    HTMLInputElement: MockInput,
    HTMLTextAreaElement: MockTextarea,
    translateText: message => message,
    window: { requestAnimationFrame() { return 1; } }
  });
  vm.runInContext(`${source.slice(start, end)}\nthis.createMessagesPane = createMessagesPane;`, context);

  const input = new MockInput();
  const run = new MockTextarea();
  const refs = {
    messages: { runInput: input, run, clearMars: null, clearRun: null, runSend: null },
    tabs: { messages: { getActivePanel: () => "panel-run-io", activate() {} } }
  };
  return { pane: context.createMessagesPane(refs, 4096), input };
}

function submit(input, value) {
  input.value = value;
  let prevented = false;
  input.listeners.get("keydown")({ key: "Enter", preventDefault() { prevented = true; } });
  return prevented;
}

test("Run I/O input queue bounds queued entry count and preserves rejected input", async () => {
  const { pane, input } = await createMessagesPane();
  for (let index = 0; index < 1024; index += 1) assert.equal(submit(input, String(index)), true);
  assert.equal(submit(input, "overflow"), true);
  assert.equal(input.value, "overflow");
  assert.match(input.customValidity, /queue is full/i);
  assert.equal(input.reportedValidity, true);

  for (let index = 0; index < 1024; index += 1) assert.equal(pane.consumeInput(), String(index));
  assert.equal(pane.consumeInput(), null);
});

test("Run I/O input queue bounds retained characters and releases budget after consume", async () => {
  const { pane, input } = await createMessagesPane();
  const largeInput = "x".repeat(1024 * 1024);
  assert.equal(submit(input, largeInput), true);
  assert.equal(submit(input, "next"), true);
  assert.equal(input.value, "next");
  assert.match(input.customValidity, /queue is full/i);
  assert.equal(pane.consumeInput(), largeInput);
  assert.equal(submit(input, "next"), true);
  assert.equal(pane.consumeInput(), "next");
  assert.equal(pane.consumeInput(), null);

  assert.equal(submit(input, "discard me"), true);
  pane.clearInputRequest({ discardQueued: true });
  assert.equal(pane.consumeInput(), null);
  assert.equal(submit(input, "after clear"), true);
  assert.equal(pane.consumeInput(), "after clear");
});
