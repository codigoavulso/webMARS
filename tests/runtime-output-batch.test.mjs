import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("runtime output flushes a tick through the pane's batch path", async () => {
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-runtime-io.js"
  ]);
  const batches = [];
  let individualPosts = 0;
  const { flushRunOutputMessages } = WebMarsModules.runtimeIo.createRuntimeIo({
    messagesPane: {
      postRunBatch(entries) { batches.push(entries); },
      postRun() { individualPosts += 1; }
    },
    translateText: (text) => text,
    runDialogPrompt() {},
    runDialogConfirm() {},
    postRunRaw() {},
    onInputReady() {},
    playMidiTone() {}
  });
  const entries = [
    { text: "a", translate: false },
    { text: "b", translate: false },
    { text: "translated" }
  ];

  flushRunOutputMessages(entries);

  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0], entries);
  assert.equal(individualPosts, 0);
});
