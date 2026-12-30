import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";
import { loadScripts, projectRoot } from "./helpers/engines.mjs";
import { loadCore, pipelineLabPath } from "./helpers/pipeline.mjs";

const managerPath = resolve(projectRoot, "assets/js/app-modules/12-ui-tool-manager.js");
const runtimePath = resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js");
const uiPath = resolve(projectRoot, "assets/js/app-modules/10-ui.js");

test("a failed tool script can be retried without retaining a failed placeholder", async () => {
  const source = await readFile(managerPath, "utf8");
  const loader = sourceBetween(source, "  function loadScript(path)", "  function normalizeManifestTool");
  const ensure = sourceBetween(source, "  const toolScriptLoads = new Map()", "  async function loadManifest");
  const scripts = new Map();
  let attempts = 0;
  const registry = { definitions: new Map() };
  const definition = { id: "retry", label: "Retry", script: "./tools/retry.js" };
  const document = {
    createElement() {
      const script = { dataset: {}, remove() { scripts.delete(script.dataset.marsToolScript); } };
      return script;
    },
    querySelector(selector) {
      const path = selector.match(/data-mars-tool-script="(.+?)"/)?.[1];
      return scripts.get(path) || null;
    },
    head: {
      appendChild(script) {
        attempts++;
        scripts.set(script.dataset.marsToolScript, script);
        queueMicrotask(() => {
          if (attempts === 1) script.onerror();
          else {
            registry.definitions.set("retry", { create() {}, label: "Retry" });
            script.onload();
          }
        });
      }
    }
  };
  const context = vm.createContext({
    document, window: {}, registry, toolEntries: [definition], queueMicrotask,
    upsertEntries(entries) { Object.assign(definition, entries[0]); }
  });
  vm.runInContext(loader + "\n" + ensure + "\nthis.loadTool = ensureToolScript;", context);
  assert.equal(await context.loadTool("retry"), false);
  assert.equal(scripts.size, 0);
  assert.equal(await context.loadTool("retry"), true);
  assert.equal(attempts, 2);
  assert.equal(typeof definition.factory, "function");
});

test("tool manifests can load only the same-origin script assigned to a valid tool id", async () => {
  const source = await readFile(managerPath, "utf8");
  const normalizer = sourceBetween(source,
    "  function normalizeManifestTool(raw)",
    "  // Tool modules are fetched when a tool is first opened");
  const context = vm.createContext({});
  vm.runInContext(`${normalizer}\nthis.normalizeTool = normalizeManifestTool;`, context);

  assert.deepEqual(JSON.parse(JSON.stringify(context.normalizeTool({
    id: "stack-visualizer", label: "Stack Visualizer", script: "./tools/stack-visualizer.js"
  }))), { id: "stack-visualizer", label: "Stack Visualizer", script: "./tools/stack-visualizer.js" });
  assert.deepEqual(JSON.parse(JSON.stringify(context.normalizeTool({
    id: "registered-plugin", label: "Registered plugin", script: ""
  }))), { id: "registered-plugin", label: "Registered plugin", script: "" });

  for (const script of [
    "https://attacker.example/payload.js",
    "//attacker.example/payload.js",
    "data:text/javascript,alert(1)",
    "../payload.js",
    "./tools/other-tool.js",
    "./tools/stack-visualizer.js?cache=1"
  ]) {
    assert.equal(context.normalizeTool({ id: "stack-visualizer", label: "Stack Visualizer", script }), null, script);
  }
  assert.equal(context.normalizeTool({ id: "../payload", label: "Invalid tool", script: "" }), null);
});

test("translated status labels are escaped before tool HTML insertion", async () => {
  const stackSource = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const ttySource = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  const stackStatus = sourceBetween(stackSource, "      function renderStatus()", "      // The numbers a reader wants");
  const ttyStatus = sourceBetween(ttySource, "      function updateStatus()", "      function scheduleStatusUpdate()");

  for (const key of ["depth", "in use", "deepest"]) {
    assert.ok(stackStatus.includes(`escapeHtml(t("${key}"))`), `${key} translation must be escaped`);
  }
  assert.match(ttySource, /const escapeHtml = typeof ctx\.escapeHtml === "function"/);
  assert.match(ttyStatus, /\$\{escapeHtml\(label\)\}/);
  assert.match(ttyStatus, /\$\{escapeHtml\(value\)\}/);
  assert.match(ttyStatus, /statusNode\.innerHTML = nextHtml;/);
});

test("translated BHT and memory-base labels are escaped before HTML insertion", async () => {
  const bhtSource = await readFile(resolve(projectRoot, "tools/bht-simulator.js"), "utf8");
  const memorySource = await readFile(resolve(projectRoot, "tools/memory-reference-visualization.js"), "utf8");
  const renderTable = sourceBetween(bhtSource, "      function renderTable()", "      function renderInstructionInfo()");
  const fillBaseOptions = sourceBetween(memorySource, "      function fillBaseOptions()", "      function grid()");
  const maliciousTranslation = "</td><img src=x onerror=alert(1)>";
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>\"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);

  const bhtContext = vm.createContext({
    model: [{
      historyText: () => "NT", predictionText: () => maliciousTranslation,
      correct: 0, incorrect: 0, precision: () => 0
    }],
    activeIndex: -1,
    activeClass: "",
    rowsBody: { innerHTML: "" },
    escapeHtml
  });
  vm.runInContext(`${renderTable}\nrenderTable();`, bhtContext);
  assert.ok(bhtContext.rowsBody.innerHTML.includes("&lt;/td&gt;&lt;img"));
  assert.ok(!bhtContext.rowsBody.innerHTML.includes("<img"));

  const memoryContext = vm.createContext({
    BASE_OPTIONS: [{ value: 0x10010000, label: "translated base" }],
    baseAddress: 0x10010000,
    baseSelect: { innerHTML: "" },
    t: () => maliciousTranslation,
    escapeHtml
  });
  vm.runInContext(`${fillBaseOptions}\nfillBaseOptions();`, memoryContext);
  assert.ok(memoryContext.baseSelect.innerHTML.includes("&lt;/td&gt;&lt;img"));
  assert.ok(!memoryContext.baseSelect.innerHTML.includes("<img"));
});

test("translated bitmap base labels are escaped before HTML insertion", async () => {
  const [terminalSource, displaySource] = await Promise.all([
    readFile(resolve(projectRoot, "tools/bitmap-terminal-tool.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/bitmap-display.js"), "utf8")
  ]);
  const terminalOptions = sourceBetween(terminalSource, "  function buildBaseOptions(selected)", "  function ensureSelectOption(");
  const displayOptions = sourceBetween(displaySource, "  function buildBaseOptions(selected)", "  function ensureSelectOption(");
  const maliciousTranslation = "</option><img src=x onerror=alert(1)>";
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>\"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  for (const buildOptions of [terminalOptions, displayOptions]) {
    const context = vm.createContext({
      BASE_OPTIONS: [{ value: 0x10010000, label: "translated base" }],
      t: () => maliciousTranslation,
      escapeHtml
    });
    vm.runInContext(`${buildOptions}\nglobalThis.html = buildBaseOptions(0x10010000);`, context);
    assert.ok(context.html.includes("&lt;/option&gt;&lt;img"));
    assert.ok(!context.html.includes("<img"));
  }
});

test("session test uploads reject redirects and have a bounded timeout", async () => {
  const source = await readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8");
  const method = sourceBetween(source, "    async testUpload(url =", "\n  };");
  const calls = [];
  const timeouts = [];
  const timeoutSignal = { kind: "bounded-timeout" };
  const context = vm.createContext({
    resolveCloudApiBase: () => "https://api.example",
    preferences: {},
    AbortSignal: { timeout(milliseconds) { timeouts.push(milliseconds); return timeoutSignal; } },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 204 };
    }
  });
  vm.runInContext(`this.bridge = ({ exportDraft() { return { source: "sample" }; }, ${method} });`, context);

  const result = await context.bridge.testUpload("https://api.example/custom-endpoint");
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: true, status: 204, message: "Upload accepted." });
  assert.equal(calls[0].url, "https://api.example/custom-endpoint");
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.signal, timeoutSignal);
  assert.deepEqual(timeouts, [8000]);
});


function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Missing source marker: ${endMarker}`);
  return source.slice(start, end);
}

test("browser MIDI synthesis selects the instrument family and limits polyphony", async () => {
  const createdOscillators = [];
  let audioContexts = 0;

  class FakeParam {
    setValueAtTime(value) { this.value = value; }
    linearRampToValueAtTime(value) { this.value = value; }
  }
  class FakeNode {
    connect() {}
    disconnect() {}
  }
  class FakeOscillator extends FakeNode {
    constructor() {
      super();
      this.frequency = new FakeParam();
      this.detune = new FakeParam();
      this.stops = [];
      createdOscillators.push(this);
    }
    start() {}
    stop(time) { this.stops.push(time); }
    addEventListener() {}
  }
  class FakeAudioContext {
    constructor() {
      audioContexts += 1;
      this.state = "running";
      this.currentTime = 0;
      this.destination = new FakeNode();
    }
    resume() { return Promise.resolve(); }
    createOscillator() { return new FakeOscillator(); }
    createGain() {
      const node = new FakeNode();
      node.gain = new FakeParam();
      return node;
    }
    createBiquadFilter() {
      const node = new FakeNode();
      node.frequency = new FakeParam();
      node.Q = new FakeParam();
      return node;
    }
  }

  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-midi-audio.js"]);
  const { playMidiTone } = WebMarsModules.midiAudio.createMidiAudio({
    getAudioContextConstructor: () => FakeAudioContext
  });
  assert.equal(audioContexts, 0);
  const note = { pitch: 60, duration: 250, instrument: 0, volume: 100 };
  playMidiTone(note);
  playMidiTone({ ...note, instrument: 40 });

  assert.deepEqual(createdOscillators.map((oscillator) => oscillator.type), [
    "triangle", "sine", "sawtooth", "triangle"
  ]);
  for (let index = 2; index < 33; index++) playMidiTone(note);
  assert.equal(audioContexts, 1);
  assert.equal(createdOscillators.length, 66);
  assert.deepEqual(createdOscillators.slice(0, 2).map(oscillator => oscillator.stops.at(-1)), [0.005, 0.005]);
  assert(createdOscillators.slice(2).every(oscillator => oscillator.stops.length === 1));
});

test("Pipeline Lab decodes load dependencies", async () => {
  const core = await loadCore();
  const instruction = core.decodeInstruction({ basic: "lw $t0, 8($t1)", address: 0x00400000 });

  assert.equal(instruction.opcode, "lw");
  assert.equal(instruction.isLoad, true);
  assert.deepEqual([...instruction.reads], ["$t1"]);
  assert.deepEqual([...instruction.writes], ["$t0"]);
});

test("Pipeline Lab models RAW stalls and configurable forwarding", async () => {
  const core = await loadCore();
  const rows = [
    { basic: "add $t0, $t1, $t2" },
    { basic: "sub $t3, $t0, $t4" },
    { basic: "or $t5, $t6, $t7" }
  ];

  const withoutForwarding = core.createSimulator(rows, { forwarding: false }).run();
  assert.equal(withoutForwarding.cycle, 9);
  assert.equal(withoutForwarding.completed, 3);
  assert.equal(withoutForwarding.stalls, 2);
  assert.equal(withoutForwarding.cpi, 3);

  const withForwarding = core.createSimulator(rows, { forwarding: true }).run();
  assert.equal(withForwarding.cycle, 7);
  assert.equal(withForwarding.completed, 3);
  assert.equal(withForwarding.stalls, 0);
  assert.equal(withForwarding.cpi, 7 / 3);
});

test("Pipeline Lab inserts one load-use stall with forwarding", async () => {
  const core = await loadCore();
  const simulator = core.createSimulator([
    { basic: "lw $t0, 0($t1)" },
    { basic: "add $t2, $t0, $t3" }
  ], { forwarding: true });
  const result = simulator.run();

  assert.equal(result.cycle, 7);
  assert.equal(result.completed, 2);
  assert.equal(result.stalls, 1);
  assert.equal(Object.values(result.timeline[1]).filter((stage) => stage === "ID*").length, 1);
});

test("Pipeline Lab can restore the exact previous cycle", async () => {
  const core = await loadCore();
  const simulator = core.createSimulator([
    { basic: "add $t0, $t1, $t2" },
    { basic: "sub $t3, $t0, $t4" }
  ]);
  simulator.step();
  simulator.step();
  const previous = JSON.parse(JSON.stringify(simulator.step()));
  simulator.step();
  const restored = JSON.parse(JSON.stringify(simulator.back()));

  assert.deepEqual(restored, previous);
});

test.skip("Pipeline Lab keeps large-program timelines persistent and bounded in the UI", async () => {
  const core = await loadCore();
  const rows = Array.from({ length: 12000 }, (_, index) => ({
    index,
    basic: "add $t0, $t1, $t2"
  }));
  const simulator = core.createSimulator(rows, { forwarding: true });
  simulator.step();
  const firstTimeline = simulator.snapshot().timeline;
  simulator.step();
  const secondTimeline = simulator.snapshot().timeline;

  assert.equal(Object.isFrozen(firstTimeline), true);
  assert.equal(Object.isFrozen(secondTimeline), true);
  assert.notEqual(secondTimeline, firstTimeline);
  assert.equal(secondTimeline[1000], firstTimeline[1000], "untouched instruction histories are shared");

  const completed = core.createSimulator(rows, { forwarding: true }).run(13000);
  assert.equal(completed.done, true);
  assert.equal(completed.cycle, 12004);
  assert.equal(completed.completed, 12000);

  const source = await readFile(pipelineLabPath, "utf8");
  assert.match(source, /const maxVisibleInstructions = 160;/);
  assert.match(source, /const MAX_VISIBLE_CYCLES = 80;/);
  // The cycle budget is derived from whichever instruction stream is being
  // read, so a recorded run of a short loop is not cut off at the program
  // length. Both branches stay bounded.
  assert.match(source, /instructions \* 4 \+ 16/);
  assert.match(source, /Math\.max\(simulator\.program\.length, executionRecords\.length\)/);
});

test("Pipeline Lab is present in the primary and fallback tool catalogs", async () => {
  const [manifestSource, managerSource] = await Promise.all([
    readFile(resolve(projectRoot, "tools/tools.json"), "utf8"),
    readFile(managerPath, "utf8")
  ]);
  const manifest = JSON.parse(manifestSource);
  assert.deepEqual(
    manifest.tools.find((tool) => tool.id === "pipeline-lab"),
    { label: "Pipeline Lab", script: "./tools/pipeline-lab.js", id: "pipeline-lab" }
  );
  assert.match(managerSource, /\{ id: "pipeline-lab", label: "Pipeline Lab", script: "\.\/tools\/pipeline-lab\.js" \}/);
});

test("tool batches reach hidden tools in order and isolate failures", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function isRuntimeToolActive", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    const received = [];
    const failures = [];
    const metadata = [];
    const hiddenRoot = { classList: { contains: () => true } };
    const instances = new Map([
      ["broken", {
        windowRoot: hiddenRoot,
        onSnapshot(snapshot) {
          failures.push("attempt-" + snapshot.steps);
          throw new Error("broken tool");
        }
      }],
      ["hidden-device", {
        windowRoot: hiddenRoot,
        onSnapshot(snapshot, delivery) {
          received.push(snapshot.steps);
          metadata.push([delivery.batchIndex, delivery.isLast]);
        }
      }]
    ]);
    deliverToolSnapshotBatch(instances, [{ steps: 1 }, { steps: 2 }, { steps: 3 }], (id) => failures.push(id));
    globalThis.observed = { received, failures, metadata };
  `, context);

  assert.deepEqual([...context.observed.received], [1, 2, 3]);
  assert.deepEqual(
    [...context.observed.metadata].map((entry) => [...entry]),
    [[0, false], [1, false], [2, true]]
  );
  assert.equal([...context.observed.failures].filter((value) => value === "broken").length, 3);
});

test("runtime event batches flush each tool once even when the final event is irrelevant", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function isRuntimeToolActive", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    const processed = [];
    let flushes = 0;
    const instances = new Map([["cache", {
      runtimeEventConsumer: true,
      onRuntimeEvent(event) {
        if (event.memoryAccesses?.length) processed.push(event.stepAfter);
      },
      onRuntimeBatchEnd(delivery) {
        flushes += 1;
        globalThis.batchSize = delivery.batchSize;
      }
    }]]);
    deliverToolRuntimeEventBatch(instances, [
      { type: "instruction", stepAfter: 1, memoryAccesses: [{ kind: "read", address: 4 }] },
      { type: "instruction", stepAfter: 2, memoryAccesses: [] }
    ]);
    globalThis.observed = { processed, flushes };
  `, context);

  assert.deepEqual([...context.observed.processed], [1]);
  assert.equal(context.observed.flushes, 1);
  assert.equal(context.batchSize, 2);
});

test("runtime event batches identify only deltas inside the final backstep window", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function isRuntimeToolActive", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    const retention = [];
    const instances = new Map([["counter", {
      runtimeEventConsumer: true,
      onRuntimeEvent(event, delivery) {
        retention.push([
          event.stepAfter,
          delivery.retainHistory,
          delivery.finalHistoryStartStep
        ]);
      }
    }]]);
    deliverToolRuntimeEventBatch(instances, [
      { type: "instruction", stepAfter: 100, historyStartStep: 0 },
      { type: "instruction", stepAfter: 101, historyStartStep: 1 },
      { type: "instruction", stepAfter: 102, historyStartStep: 2 }
    ]);
    globalThis.retention = retention;
  `, context);

  assert.deepEqual([...context.retention].map((entry) => [...entry]), [
    [100, true, 2],
    [101, true, 2],
    [102, true, 2]
  ]);

  vm.runInContext(`
    retention.length = 0;
    deliverToolRuntimeEventBatch(instances, [
      { type: "instruction", stepAfter: 1, historyStartStep: 0 },
      { type: "instruction", stepAfter: 2, historyStartStep: 0 },
      { type: "instruction", stepAfter: 3, historyStartStep: 2 }
    ]);
  `, context);
  assert.deepEqual([...context.retention].map((entry) => [...entry]), [
    [1, false, 2],
    [2, false, 2],
    [3, true, 2]
  ]);
});

test("batched tool state processes every event but journals only the backsteppable suffix", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function isRuntimeToolActive", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    let total = 0;
    const history = createToolDeltaHistory({
      applyInverse(delta) {
        total = delta.before;
      }
    });
    const instances = new Map([["counter", {
      runtimeEventConsumer: true,
      onRuntimeEvent(event, delivery) {
        if (delivery.retainHistory) history.record(event.stepAfter, { before: total });
        total += 1;
        history.pruneBefore(event.historyStartStep);
      }
    }]]);
    const events = Array.from({ length: 720 }, (_unused, index) => ({
      type: "instruction",
      stepAfter: index + 1,
      historyStartStep: Math.max(0, index - 99)
    }));
    deliverToolRuntimeEventBatch(instances, events);
    const afterBatch = {
      total,
      entries: history.getEntryCount(),
      currentStep: history.getCurrentStep()
    };
    history.rewind(719);
    const afterOneBackstep = total;
    history.rewind(620);
    globalThis.observed = {
      afterBatch,
      afterOneBackstep,
      afterWindowBackstep: total,
      remaining: history.getEntryCount()
    };
  `, context);

  assert.equal(context.observed.afterBatch.total, 720);
  assert.equal(context.observed.afterBatch.entries, 100);
  assert.equal(context.observed.afterBatch.currentStep, 720);
  assert.equal(context.observed.afterOneBackstep, 719);
  assert.equal(context.observed.afterWindowBackstep, 620);
  assert.equal(context.observed.remaining, 0);
});

test("central tool delta history rewinds sparsely and follows the engine window", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function createToolDeltaHistory", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    const restored = [];
    const history = createToolDeltaHistory({
      applyInverse(delta, step) {
        restored.push([step, delta.before]);
      }
    });
    history.record(1, { before: "a" });
    history.record(3, { before: "c" });
    history.record(5, { before: "e" });
    history.pruneBefore(1);
    const beforeRewind = history.getEntryCount();
    const applied = history.rewind(2);
    history.record(3, { before: "new-c" });
    history.sync({ steps: 3, backstepDepth: 1, backstepHistoryStartStep: 2 });
    globalThis.observed = {
      beforeRewind,
      applied,
      restored,
      currentStep: history.getCurrentStep(),
      remaining: history.getEntryCount()
    };
  `, context);

  assert.equal(context.observed.beforeRewind, 2);
  assert.equal(context.observed.applied, 2);
  assert.deepEqual([...context.observed.restored].map((entry) => [...entry]), [
    [5, "e"],
    [3, "c"]
  ]);
  assert.equal(context.observed.currentStep, 3);
  assert.equal(context.observed.remaining, 1);
});

test("stateful tools use central deltas and expose active runtime consumers", async () => {
  const paths = ["tools/tty-ansi-terminal.js", "tools/cache-simulator.js", "tools/keyboard-display-mmio.js", "tools/mars-bot.js"];
  for (const relativePath of paths) {
    const source = await readFile(resolve(projectRoot, relativePath), "utf8");
    assert.doesNotMatch(source, /\bstepHistory\b/, `${relativePath} still owns a full per-step history`);
    assert.doesNotMatch(source, /\bpreviousSnapshot\b|runtimeTrace|textRows\s*\|\|\s*\[\]\)\.find/, `${relativePath} still parses the legacy per-step snapshot trace`);
    assert.match(source, /ctx\.createToolDeltaHistory\(/);
    assert.match(source, /isConnected:\s*\(\)\s*=>\s*connected/);
  }

  const ttySource = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  assert.match(ttySource, /cells:\s*new Map\(\)/);
  assert.match(ttySource, /recordCellBefore\(/);
  assert.match(ttySource, /registerMemoryObserver\(/);
  assert.match(ttySource, /let suppressDeviceObservers = false;/);
  assert.match(ttySource, /function captureMmioState\(\)/);
  assert.match(ttySource, /mmio: captureMmioState\(\)/);
  assert.match(ttySource, /suppressHistory \|\| suppressDeviceObservers/);
  assert.match(ttySource, /onBackstep\(event\)/);
  assert.doesNotMatch(ttySource, /onRuntimeEvent\(/);
  assert.match(ttySource, /data-tty="keyboard-input"/);
  assert.match(ttySource, /inputmode="text"/);
  assert.match(ttySource, /canvas\.addEventListener\("pointerdown", \(event\) => \{/);
  assert.match(ttySource, /if \(connected\) event\.preventDefault\(\);/);
  assert.match(ttySource, /keyboardInput\?\.addEventListener\("input"/);
  assert.match(ttySource, /keyboardInput\?\.addEventListener\("compositionend"/);
  assert.match(ttySource, /event\.inputType !== "deleteContentBackward"/);
  assert.match(ttySource, /data-tty="settings-toggle"/);
  // The settings toggle sits in the always-visible display options bar in both
  // layouts, and collapsing hides the whole settings panel.
  assert.match(ttySource, /class="tool-btn mars-tool-display-settings-toggle"/);
  assert.match(ttySource, /\.tty-ansi-settings-collapsed \.tty-ansi-main > \.mars-tool-panel:first-child \{[\s\S]*?display: none;/);
  assert.match(ttySource, /\.tty-ansi-settings-collapsed \.tty-ansi-main \{[\s\S]*?grid-template-rows: minmax\(0, 1fr\);/);
  assert.match(ttySource, /root\.classList\.toggle\("tty-ansi-settings-collapsed", settingsCollapsed\);/);
  assert.match(ttySource, /settingsToggle\?\.addEventListener\("click"/);
  assert.match(ttySource, /settingsToggle\.setAttribute\("aria-expanded", settingsCollapsed \? "false" : "true"\);/);
  assert.match(ttySource, /\.tool-window \.tty-ansi-viewport \{[\s\S]*?padding: 0;/);
  assert.match(ttySource, /\.desktop-stacked \.tty-ansi-canvas \{[\s\S]*?width: 100% !important;[\s\S]*?height: auto !important;/);
  assert.match(ttySource, /html\.mobile-keyboard-visible \.tty-ansi-main > \.mars-tool-panel:first-child/);
  assert.match(ttySource, /html\.mobile-keyboard-visible \.tty-ansi-tool > \.mars-tool-footer/);
  assert.match(ttySource, /\.tool-window \.tty-ansi-keyboard-input \{[\s\S]*?left: 0;[\s\S]*?top: 0;/);
  assert.match(ttySource, /html\.mobile-keyboard-visible \.tty-ansi-canvas \{[\s\S]*?margin-top: auto;[\s\S]*?margin-bottom: 0;/);
  assert.match(ttySource, /mouseTrackingMode:\s*0/);
  assert.match(ttySource, /parameter === "1000" \|\| parameter === "1002" \|\| parameter === "1003"/);
  assert.match(ttySource, /parameter === "1006"/);
  assert.match(ttySource, /function sendMouseEvent\(event, kind, wheelDelta = 0, overrides = \{\}\)/);
  assert.match(ttySource, /`\\u001b\[<\$\{code\};\$\{cell\.col\};\$\{cell\.row\}\$\{suffix\}`/);
  assert.match(ttySource, /canvas\.addEventListener\("pointerup"/);
  assert.match(ttySource, /canvas\.addEventListener\("pointermove"/);
  assert.match(ttySource, /canvas\.addEventListener\("wheel"/);

  const keyboardSource = await readFile(resolve(projectRoot, "tools/keyboard-display-mmio.js"), "utf8");
  assert.match(keyboardSource, /registerMemoryObserver\(/);
  assert.match(keyboardSource, /registerInstructionObserver\(/);
  assert.match(keyboardSource, /suppressDeviceObservers/);
  assert.match(keyboardSource, /lastRuntimeRevision !== previousRuntimeRevision/);
  assert.match(keyboardSource, /runtimeRevision/);
  assert.match(keyboardSource, /onBackstep\(event\)/);
  assert.match(keyboardSource, /WebMarsExternalInterrupts\?\.keyboard/);
  assert.match(keyboardSource, /WebMarsExternalInterrupts\?\.display/);
  assert.match(keyboardSource, /requestInterrupt\(KEYBOARD_INTERRUPT_CAUSE\)/);
  assert.match(keyboardSource, /requestInterrupt\(DISPLAY_INTERRUPT_CAUSE\)/);
  assert.doesNotMatch(keyboardSource, /onRuntimeEvent\(/);

  const digitalLabSource = await readFile(resolve(projectRoot, "tools/digital-lab-sim.js"), "utf8");
  assert.match(digitalLabSource, /installCounterObserver\(\)/);
  assert.match(digitalLabSource, /requestInterrupt\(TIMER_INTERRUPT_CAUSE\)/);
  assert.match(digitalLabSource, /requestInterrupt\(HEXA_KEYBOARD_INTERRUPT_CAUSE\)/);
  assert.doesNotMatch(digitalLabSource, /isExternalInterruptEnabled\(\)/);

  const clockSource = await readFile(resolve(projectRoot, "tools/system-clock.js"), "utf8");
  assert.match(clockSource, /requestExternalInterrupt\(TIMER_INTERRUPT_CAUSE\)/);
  assert.doesNotMatch(clockSource, /isExternalInterruptEnabled\(\)/);
  assert.match(clockSource, /ctx\.createToolDeltaHistory\(\{/);
  assert.match(clockSource, /enabled && \(!wasEnabled \|\| wallClockChanged \|\| periodChanged\)/);
  assert.match(clockSource, /deviceHistory\.rewind\(step\)/);
  assert.match(clockSource, /deviceHistory\.sync\(snapshot\)/);
  assert.doesNotMatch(clockSource, /lastTickIndex = Math\.floor\(currentTicksElapsed\(\) \/ period\(\)\)/);

  const cacheSource = await readFile(resolve(projectRoot, "tools/cache-simulator.js"), "utf8");
  assert.doesNotMatch(cacheSource, /log:\s*String\(controls\.log\.value/);
  assert.match(cacheSource, /logLength:/);
  assert.match(cacheSource, /onRuntimeEvent\(event,\s*delivery\s*=\s*\{\}\)/);
  assert.match(cacheSource, /delivery\.retainHistory !== false/);
  assert.match(cacheSource, /onRuntimeBatchEnd\(\)/);

  const bhtSource = await readFile(resolve(projectRoot, "tools/bht-simulator.js"), "utf8");
  assert.match(bhtSource, /let currentInstruction = ""/);
  assert.match(bhtSource, /delivery\.retainHistory !== false/);
  assert.match(bhtSource, /MAX_LOG_LINES\s*=\s*1000/);
  assert.match(bhtSource, /MAX_LOGGED_BRANCHES_PER_BATCH\s*=\s*128/);
  assert.match(bhtSource, /requestAnimationFrame\(/);
  assert.doesNotMatch(bhtSource, /logLines\.splice\(0,/);
  assert.doesNotMatch(bhtSource, /instructionField\.value = statement/);

  const marsBotSource = await readFile(resolve(projectRoot, "tools/mars-bot.js"), "utf8");
  assert.match(marsBotSource, /if \(!connected \|\| !moving \|\| frameTimer != null\) return/);
  assert.match(marsBotSource, /onRuntimeBatchEnd\(\)/);
  assert.doesNotMatch(marsBotSource, /clearState\(\);\s*ensureTimer\(\)/);
});

test("high-frequency analytical tools consume decoded instruction batches", async () => {
  const batchedTools = [
    "assets/js/app-modules/12-ui-tool-manager.js",
    "tools/bht-simulator.js",
    "tools/cache-simulator.js",
    "tools/mips-xray.js"
  ];
  for (const relativePath of batchedTools) {
    const source = await readFile(resolve(projectRoot, relativePath), "utf8");
    assert.match(source, /onRuntimeEventBatch\(events/);
    assert.match(source, /event(?:\?|\.)\.opcode|event\.opcode/);
  }
});

test("System Clock starts on enable and reverses its local tick state", async () => {
  const [clockSource, managerSource] = await Promise.all([
    readFile(resolve(projectRoot, "tools/system-clock.js"), "utf8"),
    readFile(managerPath, "utf8")
  ]);
  const listeners = new Map();
  const element = (initial = {}) => ({
    checked: false,
    value: "",
    textContent: "",
    innerHTML: "",
    scrollTop: 0,
    scrollHeight: 0,
    clientWidth: 900,
    style: {},
    classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
    addEventListener(type, listener) {
      if (!listeners.has(this)) listeners.set(this, new Map());
      const byType = listeners.get(this);
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type).push(listener);
    },
    emit(type) {
      (listeners.get(this)?.get(type) || []).forEach((listener) => listener({ type, target: this }));
    },
    ...initial
  });
  const selectors = new Map([
    [".sc-tool", element()],
    ["[data-sc='connect']", element()],
    ["[data-sc='state']", element()],
    ["[data-sc='readout']", element()],
    ["[data-sc='epoch']", element()],
    ["[data-sc='bar']", element()],
    ["[data-sc='counter']", element()],
    ["[data-sc='log']", element()],
    ["[data-sc='note']", element()],
    ["[data-sc='period']", element({ value: "2" })],
    ["[data-sc='period-unit']", element()],
    ["[data-sc='enable']", element()],
    ["[data-sc='irq']", element()],
    ["[data-sc='wall']", element()],
    ["[data-sc='regs']", element()],
    ["[data-sc='reset']", element()],
    ["[data-sc='help']", element()],
    ["[data-sc='close']", element()]
  ]);
  const root = element({ querySelector: (selector) => selectors.get(selector) ?? null });
  let descriptor = null;
  const document = { getElementById: () => ({}), activeElement: null };
  const window = {
    MarsWebTools: { register(value) { descriptor = value; } },
    requestAnimationFrame(callback) { callback(); }
  };
  const context = vm.createContext({ window, document, Map, console });
  const languageSource = await readFile(resolve(projectRoot, "assets/js/app-modules/00-i18n.js"), "utf8");
  vm.runInContext(languageSource, context);
  window.MarsWebTools.i18n = window.WebMarsI18n;
  const historySource = sourceBetween(
    managerSource,
    "function createToolDeltaHistory",
    "\n\n// A virtual display"
  );
  vm.runInContext(historySource, context, { filename: "create-tool-delta-history.js" });
  vm.runInContext(clockSource, context, { filename: "tools/system-clock.js" });
  assert.ok(descriptor, "System Clock registers its tool descriptor");

  const memoryWords = new Map();
  let instructionObserver = null;
  const engine = {
    steps: 0,
    memoryMap: { mmioBase: 0xffff0000, exceptionHandlerAddress: 0x80000180 },
    memoryWords,
    writeWord(address, value) { memoryWords.set(address >>> 0, value | 0); },
    registerInstructionObserver(observer) {
      instructionObserver = observer;
      return () => { instructionObserver = null; };
    },
    requestExternalInterrupt() {}
  };
  const instance = descriptor.create({
    engine,
    defaultMemoryMap: engine.memoryMap,
    createToolDeltaHistory: context.createToolDeltaHistory,
    createToolWindowShell: () => ({
      root,
      open() {},
      close() {},
      refreshTranslations() {},
      onResize() {}
    }),
    messagesPane: { postMars() {} }
  });

  // Creation renders the default memory value (1000); select the short test
  // period afterwards, then connect and establish the runtime revision.
  selectors.get("[data-sc='period']").value = "2";
  selectors.get("[data-sc='connect']").emit("click");
  instance.onSnapshot({ runtimeRevision: 1, steps: 0, backstepDepth: 0, textRows: [] });
  assert.equal(typeof instructionObserver, "function");

  const controlAddress = 0xffff0050;
  const statusAddress = 0xffff0054;
  for (let step = 1; step <= 5; step += 1) {
    engine.steps = step;
    instructionObserver({ steps: step });
  }
  // The instruction that enables the timer starts a fresh two-instruction
  // interval; the five disabled instructions must not make it expire.
  memoryWords.set(controlAddress, 1);
  engine.steps = 6;
  instructionObserver({ steps: 6 });
  assert.equal(memoryWords.get(statusAddress) | 0, 0);
  assert.match(selectors.get("[data-sc='state']").textContent, /^0 tick/);

  engine.steps = 7;
  instructionObserver({ steps: 7 });
  const memoryBeforeTick = new Map(memoryWords);
  engine.steps = 8;
  instructionObserver({ steps: 8 });
  instance.onRuntimeBatchEnd();
  assert.equal(memoryWords.get(statusAddress) | 0, 1);
  assert.match(selectors.get("[data-sc='state']").textContent, /^1 tick/);

  // The engine normally restores MMIO before delivering onBackstep. Mirror
  // that ordering and verify the tool reverses its own counters and log too.
  memoryWords.clear();
  memoryBeforeTick.forEach((value, address) => memoryWords.set(address, value));
  engine.steps = 7;
  instance.onBackstep({ stepAfter: 7 });
  assert.match(selectors.get("[data-sc='state']").textContent, /^0 tick/);
  assert.doesNotMatch(selectors.get("[data-sc='log']").innerHTML, /tick 1/);

  // A new runtime revision discards history from the previous assembled run.
  engine.steps = 8;
  instructionObserver({ steps: 8 });
  instance.onRuntimeBatchEnd();
  assert.match(selectors.get("[data-sc='state']").textContent, /^1 tick/);
  engine.steps = 0;
  memoryWords.set(controlAddress, 0);
  instance.onSnapshot({ runtimeRevision: 2, steps: 0, backstepDepth: 0, textRows: [] });
  assert.match(selectors.get("[data-sc='state']").textContent, /^0 tick/);
  assert.equal(selectors.get("[data-sc='log']").innerHTML, "");

  // MMIO periods and counters are unsigned 32-bit values.
  selectors.get("[data-sc='period']").value = "2147483648";
  selectors.get("[data-sc='period']").emit("change");
  memoryWords.set(controlAddress, 1);
  engine.steps = 1;
  instructionObserver({ steps: 1 });
  instance.onRuntimeBatchEnd();
  assert.equal(selectors.get("[data-sc='bar']").style.width, "0%");
  engine.steps = 2;
  instructionObserver({ steps: 2 });
  instance.onRuntimeBatchEnd();
  assert.equal(memoryWords.get(0xffff0058) >>> 0, 2147483648);
  assert.equal(memoryWords.get(0xffff005c) >>> 0, 2147483647);
  assert.match(selectors.get("[data-sc='period']").value, /^2147483648$/);

  selectors.get("[data-sc='period']").value = "4294967296";
  selectors.get("[data-sc='period']").emit("change");
  assert.equal(memoryWords.get(0xffff0058) >>> 0, 0xffffffff);
});

test("stack visualizer decodes the instruction text the runtime actually emits", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const helperSource = sourceBetween(source, "const REGISTER_NAMES", "\n  host.register(");
  const context = vm.createContext({});
  vm.runInContext(`
    ${helperSource}
    globalThis.observed = {
      store: parseInstruction("sw $31, 4($29)"),
      operand: parseMemoryOperand("4($29)"),
      negativeOperand: parseMemoryOperand("-8($sp)"),
      numericStack: normalizeRegisterToken("$29"),
      numericReturn: normalizeRegisterToken("$31"),
      namedRegister: normalizeRegisterToken("$ra"),
      raChange: findRegisterChange([29, 100, 92, 31, 0, 64], 31),
      missingChange: findRegisterChange([29, 100, 92], 31),
      ascii: asciiOfWord(0x21694d41),
      address: parseAddressText(" 0x7fffeffc "),
      rejected: parseAddressText("stack")
    };
  `, context);

  const observed = context.observed;
  // The disassembly uses numeric register names, so the tool must map them back.
  assert.equal(observed.store.op, "sw");
  assert.deepEqual([...observed.store.operands], ["$31", "4($29)"]);
  assert.equal(observed.numericStack, "$sp");
  assert.equal(observed.numericReturn, "$ra");
  assert.equal(observed.namedRegister, "$ra");
  assert.equal(observed.operand.offset, 4);
  assert.equal(observed.operand.base, "$sp");
  assert.equal(observed.negativeOperand.offset, -8);
  assert.deepEqual({ ...observed.raChange }, { before: 0, after: 64 });
  assert.equal(observed.missingChange, null);
  assert.equal(observed.ascii, "AMi!");
  assert.equal(observed.address, 0x7fffeffc);
  assert.equal(observed.rejected, null);
});

test("stack visualizer tracks frames and rewinds through the central delta history", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");

  assert.match(source, /ctx\.createToolDeltaHistory\(/);
  assert.match(source, /isConnected: \(\) => connected/);
  assert.match(source, /onRuntimeEvent\(event, delivery = \{\}\)/);
  assert.match(source, /delivery\.retainHistory !== false/);
  assert.match(source, /onRuntimeBatchEnd\(\)/);
  assert.match(source, /history\.rewind\(event\.stepAfter \| 0\)/);
  assert.match(source, /history\.pruneBefore\(event\.historyStartStep \| 0\)/);

  // A recursive call leaves $ra untouched, so the return address must come from the
  // tracked register instead of an address computed from the call site.
  assert.match(source, /link === REG_RA \? trackedRa/);

  // Two programs can share a label count, so the symbol table follows the runtime
  // revision rather than the number of labels alone.
  assert.match(source, /syncLabels\(snapshot, lastRuntimeRevision !== revision\)/);

  // The desktop shows all four panels and the compact layout switches views.
  assert.match(source, /grid-template-areas:"map memory frames" "map activity activity"/);
  assert.match(source, /panel\.hidden = compactLayout && panel\.dataset\.svPanel !== view/);
  for (const view of ["memory", "map", "frames", "activity"]) {
    assert.ok(source.includes(`aria-controls="sv-view-${view}"`));
    assert.ok(source.includes(`id="sv-view-${view}" data-sv-panel="${view}"`));
  }
  assert.match(source, /canvas\[data-sv="detail"\][\s\S]*?touch-action:none;|\.sv-detail-pane canvas \{[\s\S]*?touch-action:none;/);
  assert.match(source, /pinchOrigin = \{ distance: pinchDistance\(\)/);

  const manifest = JSON.parse(await readFile(resolve(projectRoot, "tools/tools.json"), "utf8"));
  assert.ok(
    manifest.tools.some((tool) => tool.id === "stack-visualizer" && tool.script === "./tools/stack-visualizer.js"),
    "the tools manifest must expose the stack visualizer"
  );
  const managerSource = await readFile(managerPath, "utf8");
  assert.match(managerSource, /id: "stack-visualizer", label: "Stack Visualizer"/);
});

test("tools drive execution through the runtime control bridge, not the commands", async () => {
  const managerSource = await readFile(managerPath, "utf8");
  const runtimeSource = await readFile(runtimePath, "utf8");
  const pipelineSource = await readFile(pipelineLabPath, "utf8");

  assert.match(managerSource, /const runtimeControlBridge = Object\.freeze\(\{/);
  assert.match(managerSource, /runtimeControls: runtimeControlBridge/);
  assert.match(managerSource, /setRuntimeControls\(controls\) \{/);
  assert.match(runtimeSource, /toolManager\.setRuntimeControls\?\.\(\{[\s\S]*?isRunning: \(\) => runActive === true/);
  for (const command of ["go", "step", "backstep", "pause", "stop", "reset"]) {
    assert.match(runtimeSource, new RegExp(`${command}: \\(\\) => commands\\.${command}\\(\\)`));
  }

  // The bridge must stay inert until the runtime installs the real commands.
  const context = vm.createContext({});
  const bridgeSource = sourceBetween(managerSource, "  let runtimeControls = null;", "\n  let placementIndex");
  vm.runInContext(`
    ${bridgeSource}
    const before = { available: runtimeControlBridge.isAvailable(), running: runtimeControlBridge.isRunning() };
    runtimeControlBridge.step();
    const calls = [];
    runtimeControls = { step: () => calls.push("step"), isRunning: () => true };
    runtimeControlBridge.step();
    globalThis.observed = {
      before,
      after: { available: runtimeControlBridge.isAvailable(), running: runtimeControlBridge.isRunning() },
      calls
    };
  `, context);
  assert.deepEqual({ ...context.observed.before }, { available: false, running: false });
  assert.deepEqual({ ...context.observed.after }, { available: true, running: true });
  assert.deepEqual([...context.observed.calls], ["step"]);

  // At the head of an execution recording, Run must extend the recording via
  // the runtime; asking the exhausted simulator to run cannot make progress.
  assert.match(pipelineSource, /function requestRuntimeRun\(\)[\s\S]*?runtimeControls\.go\(\);/);
  assert.match(
    pipelineSource,
    /runButton\.addEventListener\("click", \(\) => \{[\s\S]*?snapshot\.execution\.replayed >= snapshot\.execution\.recorded[\s\S]*?requestRuntimeRun\(\)/
  );
});

test("stack visualizer stops execution exactly on its armed condition", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");

  // Stops go through the runtime's own breakpoint path so the run loop unwinds
  // normally instead of being torn down mid-batch.
  assert.match(source, /function placeBreakpoint\(address\)/);
  assert.match(source, /engine\.toggleBreakpoint\(target\)/);
  assert.match(source, /armedBreakpoint = \{ address: target, owned \}/);
  assert.match(source, /if \(armedBreakpoint\.owned/);

  // Inside a memory observer the program counter still points at the running
  // instruction, so the stop is queued and armed by the instruction observer.
  assert.match(source, /queuedObserverStop = t\("\{address\} changed from \{before\} to \{after\}"/);
  assert.match(source, /if \(queuedObserverStop\) \{[\s\S]*?armAt\(nextPc, message\);/);
  assert.match(source, /registerInstructionObserver\(\(detail\) => \{/);
  assert.match(source, /registerMemoryObserver\(\{/);

  for (const condition of ["call", "over", "finish", "sp", "watch"]) {
    assert.match(source, new RegExp(`data-sv-until="${condition}"`));
  }
  assert.match(source, /ctx\.runtimeControls\?\.go\?\.\(\)/);
  assert.match(source, /ctx\.runtimeControls\?\.step\?\.\(\)/);
  assert.match(source, /function resolveStepOver\(\)/);
  assert.match(source, /if \(pendingResume \|\| ctx\.runtimeControls\?\.isRunning/);
});

test("floating-point tool accepts register zero as a valid attachment", async () => {
  const source = await readFile(resolve(projectRoot, "tools/float-representation.js"), "utf8");
  assert.doesNotMatch(source, /Number\.parseInt\(registerSelect\.value,\s*10\)\s*\|\|\s*-1/);
  assert.match(source, /Number\.isInteger\(parsedRegister\)/);
  assert.match(source, /parsedRegister >= 0 && parsedRegister < 32/);
});

test("Run requests compact runtime events without per-instruction snapshots", async () => {
  const source = await readFile(runtimePath, "utf8");
  const loop = sourceBetween(source, "function runLoopTick()", "\nfunction togglePreference(");
  assert.match(loop, /result = engine\.step\(RUN_STEP_OPTIONS_TRACED\);/);
  assert.match(loop, /result = engine\.step\(RUN_STEP_OPTIONS_PLAIN\);/);
  assert.match(loop, /if \(result\?\.runtimeEvent\) \(toolRuntimeEvents \?\?= \[\]\)\.push\(result\.runtimeEvent\);/);
  assert.match(source, /const RUN_STEP_OPTIONS_PLAIN = Object\.freeze\(\{[\s\S]*?includeSnapshot: false,[\s\S]*?includeMessage: false,[\s\S]*?includeRuntimeEvent: false/);
  assert.match(source, /const RUN_STEP_OPTIONS_TRACED = Object\.freeze\(\{[\s\S]*?includeSnapshot: false,[\s\S]*?includeMessage: false,[\s\S]*?includeRuntimeEvent: true/);
  assert.doesNotMatch(source, /runtimeTrace/);
});

test("interactive Run sleeps until the next instruction instead of polling every frame", async () => {
  const source = await readFile(runtimePath, "utf8");
  const helperSource = sourceBetween(source, "function getNextRunLoopDelay", "\nfunction runLoopTick");
  const context = vm.createContext({});
  vm.runInContext(`
    const RUN_SPEED_UNLIMITED = 40;
    const RUN_LOOP_INTERVAL_MS = 16;
    const RUN_LOOP_MAX_IDLE_DELAY_MS = 50;
    let runLastTickAt = 1000;
    let runStepCarry = 0;
    const performance = { now: () => 1000 };
    ${helperSource}
    const atTwenty = getNextRunLoopDelay(20, 1000);
    const atThirty = getNextRunLoopDelay(30, 1000);
    const unlimited = getNextRunLoopDelay(RUN_SPEED_UNLIMITED, 1000);
    runStepCarry = 0.75;
    const nearDeadline = getNextRunLoopDelay(20, 1000);
    globalThis.observed = { atTwenty, atThirty, unlimited, nearDeadline };
  `, context);

  assert.deepEqual(
    { ...context.observed },
    { atTwenty: 50, atThirty: 34, unlimited: 16, nearDeadline: 13 }
  );
  assert.match(source, /scheduleRunLoop\(getNextRunLoopDelay\(speed\)\)/);
});

test("no-interaction Run yields without the nested timer clamp", async () => {
  const source = await readFile(runtimePath, "utf8");

  assert.match(source, /speed === RUN_SPEED_UNLIMITED[\s\S]*?scheduleRunLoop\(0, true\)/);
  assert.match(source, /const RUN_LOOP_MAX_BATCH_UNLIMITED = 2048/);
  assert.match(source, /else \{\s*result = engine\.step\(RUN_STEP_OPTIONS_PLAIN\);/);
});

test("interactive Run updates the PC without rebuilding the full text segment", async () => {
  const [runtimeSource, uiSource, { WebMarsModules }] = await Promise.all([
    readFile(runtimePath, "utf8"),
    readFile(uiPath, "utf8"),
    loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"])
  ]);

  assert.match(runtimeSource, /includeTextRows:\s*false,[\s\S]*?includeLabels:\s*false/);
  assert.match(runtimeSource, /incrementalRuntime:\s*true/);
  const { snapshotHasProgramRows } = WebMarsModules.runtimeSnapshots;
  assert.equal(snapshotHasProgramRows({ assembled: true, textRowCount: 1, textRows: [] }), true);
  assert.equal(snapshotHasProgramRows({ assembled: false, textRowCount: 1, textRows: [] }), false);
  assert.match(uiSource, /options\.incrementalRuntime === true/);
  assert.match(uiSource, /snapshot\?\.textRowsIncluded === false/);
  assert.match(uiSource, /Number\(snapshot\?\.runtimeRevision\) === Number\(lastSnapshot\?\.runtimeRevision\)/);
  assert.match(uiSource, /snapshot\?\.labelsIncluded === false/);
  assert.match(uiSource, /querySelectorAll\("tr\.current-row, tr\.updated-row"\)/);
  assert.match(uiSource, /querySelector\(`tr\[data-text-address="\$\{snapshot\.pc >>> 0\}"\]`\)/);
  assert.match(uiSource, /refs\.registers\.body\.querySelector\("tr\[data-register-key\]"\)/);
  assert.match(uiSource, /row\.classList\.toggle\("updated-row", changed\)/);
});

test("an assembled program never loses its text segment mid-assembly", async () => {
  const uiSource = await readFile(uiPath, "utf8");
  const guardSource = sourceBetween(uiSource, "      const sameAssembly = Boolean(lastSnapshot)", "\n      lastSnapshot = snapshot;");
  const context = vm.createContext({});
  vm.runInContext(`
    function applyGuards(lastSnapshot, snapshot, options, renderedRows) {
      const dataState = { followWrites: false };
      const execute = {
        textBody: {
          querySelectorAll: () => ({ length: renderedRows })
        }
      };
      ${guardSource}
      return { textRows: snapshot.textRows, incrementalRuntime: Boolean(incrementalRuntime) };
    }
    const rows = [{ address: 0x00400000 }, { address: 0x00400004 }];
    globalThis.observed = {
      // A run-time snapshot that omits the rows keeps the rendered program.
      omitted: applyGuards(
        { runtimeRevision: 2, textRows: rows, labels: [] },
        { runtimeRevision: 2, assembled: true, textRowsIncluded: false, textRows: [], labels: [] },
        {},
        2
      ),
      // A snapshot that claims to carry the rows but arrives empty must not blank it.
      emptied: applyGuards(
        { runtimeRevision: 2, textRows: rows, labels: [] },
        { runtimeRevision: 2, assembled: true, textRows: [], labels: [] },
        {},
        2
      ),
      // A new assembly is allowed to render an empty program.
      reassembled: applyGuards(
        { runtimeRevision: 2, textRows: rows, labels: [] },
        { runtimeRevision: 3, assembled: true, textRows: [], labels: [] },
        {},
        2
      ),
      // A stale table forces a full render instead of a highlight-only update.
      staleTable: applyGuards(
        { runtimeRevision: 2, textRows: rows, labels: [] },
        { runtimeRevision: 2, assembled: true, textRowsIncluded: false, textRows: [], labels: [] },
        { incrementalRuntime: true },
        7
      ),
      freshTable: applyGuards(
        { runtimeRevision: 2, textRows: rows, labels: [] },
        { runtimeRevision: 2, assembled: true, textRowsIncluded: false, textRows: [], labels: [] },
        { incrementalRuntime: true },
        2
      )
    };
  `, context);

  const observed = context.observed;
  assert.equal(observed.omitted.textRows.length, 2);
  assert.equal(observed.emptied.textRows.length, 2, "an empty snapshot must not blank the current assembly");
  assert.equal(observed.reassembled.textRows.length, 0, "a new assembly renders its own rows");
  assert.equal(observed.staleTable.incrementalRuntime, false, "a stale table must be rebuilt");
  assert.equal(observed.freshTable.incrementalRuntime, true);
});

async function createSnapshotHarness(overrides) {
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-runtime-snapshots.js"], { Error, Map });
  return WebMarsModules.runtimeSnapshots.createRuntimeSnapshots({
    readSnapshot() { assert.fail("Unexpected engine snapshot read"); },
    hasAvailableBackstep: snapshot => snapshot?.backstepDepth > 0,
    getPreferences: () => ({}),
    updateControls() {},
    executePane: { render() {} },
    registersPane: { render() {} },
    renderStatus() {},
    deliverToTools() {},
    updateStore() {},
    recoverControls() {},
    logError(error) { throw error; },
    ...overrides
  });
}

test("the runtime asks the engine again before rendering a program without rows", async () => {
  const rows = [{ address: 0x00400000 }];
  const authoritative = { assembled: true, runtimeRevision: 2, steps: 5, textRows: rows, registers: [] };
  const missing = { ...authoritative, textRows: [] };
  const lightweight = { ...missing, textRowsIncluded: false };
  const delivered = [];
  let reads = 0;
  const runtime = await createSnapshotHarness({
    readSnapshot() { reads += 1; return authoritative; },
    executePane: { render(snapshot) { assert.equal(snapshot.textRows, rows); } },
    deliverToTools(snapshot) { delivered.push(snapshot); }
  });

  runtime.syncSnapshot(missing);
  runtime.syncSnapshot(lightweight, { skipHeavyRender: true });
  runtime.syncSnapshot(authoritative);
  assert.deepEqual(delivered, [authoritative, lightweight, authoritative]);
  assert.equal(reads, 1, "the engine is only queried when rows are unexpectedly missing");
});

test("the backstep snapshot retries stay bounded and keep the freshest candidate", async () => {
  const preferred = { steps: 4, backstepDepth: 0, textRows: [{ address: 0x00400000 }] };
  const older = { steps: 3, backstepDepth: 2, textRows: preferred.textRows };
  const recovered = { ...preferred, backstepDepth: 1, textRows: [] };
  const live = [older, recovered, older];
  let reads = 0;
  const runtime = await createSnapshotHarness({
    readSnapshot() { reads += 1; return live.shift() ?? older; }
  });

  assert.equal(runtime.resolveStableRuntimeSnapshot(preferred, { expectBackstep: true }), recovered);
  assert.equal(reads, 2);
  assert.equal(runtime.resolveStableRuntimeSnapshot(preferred, { expectBackstep: true }), preferred);
  assert.equal(reads, 7, "a missing history stays unresolved after one initial read and four retries");
});

test("snapshot publication isolates a failed pane and keeps a stable diff across lightweight updates", async () => {
  const records = [];
  const paneError = new Error("execution pane failed");
  let failExecution = false;
  const runtime = await createSnapshotHarness({
    updateControls() { records.push("controls"); },
    executePane: {
      render(snapshot, options) {
        records.push(["execution", [...options.changedDataAddresses]]);
        if (failExecution) throw paneError;
      }
    },
    registersPane: {
      render(snapshot, changed) { records.push(["registers", [...changed]]); }
    },
    renderStatus(snapshot, diff, options) { records.push(["status", options.suppressPulse]); },
    deliverToTools(snapshot, options) { records.push(["tools", options?.snapshotOnly]); },
    updateStore() { records.push("store"); },
    recoverControls() { records.push("recover"); },
    logError(error) { records.push(error); }
  });
  const address = 0x10010000;
  const memoryWords = new Map([[address, 1]]);
  const registers = [{ index: 8, name: "$t0", value: 1 }];
  const initial = { steps: 3, memoryWords, registers };
  runtime.syncSnapshot(initial);
  records.length = 0;
  registers[0].value = 2;
  memoryWords.set(address, 2);
  const changed = { ...initial, steps: 4, lastMemoryWriteAddress: address };
  runtime.syncSnapshot(changed, { skipHeavyRender: true, preservePreviousSnapshot: true, skipToolSync: true });
  assert.deepEqual(records, ["controls", ["status", true], ["tools", true], "store", "recover"]);

  records.length = 0;
  failExecution = true;
  runtime.syncSnapshot(changed);
  assert.deepEqual(records, [
    "controls", ["execution", [address]], paneError, ["registers", ["8", "$t0"]],
    ["status", false], ["tools", undefined], "store", "recover"
  ]);
  assert.match(runtime.getLastError(), /execution pane failed/);

  records.length = 0;
  failExecution = false;
  runtime.resetBaseline();
  memoryWords.set(address, 3);
  runtime.syncSnapshot(changed);
  assert.deepEqual(records[1], ["execution", []]);
  assert.equal(runtime.getLastError(), null);
});

test("runtime UI recovery reuses the delivered snapshot and skips reads while Run is busy", async () => {
  const source = await readFile(runtimePath, "utf8");
  const helperSource = sourceBetween(
    source,
    "function scheduleBackstepButtonRecovery",
    "\nfunction scheduleRuntimeControlRecovery"
  );
  assert.match(helperSource, /if \(runBusy\) \{\s*refs\.buttons\.backstep\.disabled = true;\s*return;/);
  assert.match(helperSource, /snapshot && typeof snapshot === "object"/);
  assert.match(source, /recoverControls: scheduleBackstepButtonRecovery/);
});

test("runtime memory validation keeps the dialog open and preserves its selection", async () => {
  const source = await readFile(runtimePath, "utf8");
  const helperSource = sourceBetween(
    source,
    "function resolveRuntimeMemoryPreferenceSelection",
    "\nasync function openRuntimeMemoryPreferencesPanel"
  );
  const context = vm.createContext({});
  vm.runInContext(`
    function toHex(value) {
      return "0x" + (value >>> 0).toString(16).padStart(8, "0");
    }
    function isValidAddressPreference(value) {
      const text = String(value || "").trim();
      if (!/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(text)) return false;
      const parsed = Number(text);
      return Number.isInteger(parsed) && parsed >= 0 && parsed <= 0xffffffff;
    }
    function translateText(value) {
      return String(value || "");
    }
    const posted = [];
    function postMarsMessage(value) {
      posted.push(String(value || ""));
    }
    ${helperSource}
    const options = {
      ids: ["Default", "Compact"],
      activeConfigId: "Default",
      originalExceptionText: "0x80000180",
      presets: {
        Default: { exceptionHandlerAddress: 0x80000180 },
        Compact: { exceptionHandlerAddress: 0x00000180 }
      },
      defaultMemoryMap: { exceptionHandlerAddress: 0x80000180 }
    };
    const dialogMessages = [];
    const dialog = {
      setMessage(message, tone) {
        dialogMessages.push({ message, tone });
      }
    };
    const invalidResult = validateRuntimeMemoryDialogSelection({
      memoryConfiguration: "Default",
      exceptionHandlerAddress: "123abc"
    }, dialog, options);
    const presetSelection = resolveRuntimeMemoryPreferenceSelection({
      memoryConfiguration: "Compact",
      exceptionHandlerAddress: "0x80000180"
    }, options);
    globalThis.observed = {
      invalidResult,
      dialogMessages,
      posted,
      presetSelection
    };
  `, context);

  assert.equal(context.observed.invalidResult.close, false);
  assert.equal(context.observed.dialogMessages.length, 1);
  assert.equal(context.observed.dialogMessages[0].tone, "error");
  assert.match(context.observed.dialogMessages[0].message, /32-bit decimal or hexadecimal/);
  assert.equal(context.observed.posted.length, 1);
  assert.equal(context.observed.presetSelection.selectedId, "Compact");
  assert.equal(context.observed.presetSelection.exceptionSource, "0x00000180");
  assert.match(
    source,
    /beforeResolve:\s*\(values, dialog\) => validateRuntimeMemoryDialogSelection\(values, dialog, selectionContext\)/
  );
});

test("instruction counters count repeated PCs and keep only backsteppable deltas", async () => {
  const source = await readFile(managerPath, "utf8");
  const context = vm.createContext({});
  vm.runInContext(sourceBetween(source, "function createInstructionCounterEvents", "function createToolDeltaHistory"), context);
  const counted = [], pruned = [], rewound = [];
  let connected = true;
  let renders = 0;
  const hooks = context.createInstructionCounterEvents({
    isConnected: () => connected,
    history: { pruneBefore: (step) => pruned.push(step), rewind: (step) => rewound.push(step) },
    countInstruction: (...args) => counted.push(args),
    render: () => { renders++; }
  });
  const instruction = { type: "instruction", pc: 0x400000, instructionTokens: ["b"], historyStartStep: 0 };
  hooks.onRuntimeEvent({ ...instruction, stepAfter: 1 }, { retainHistory: false });
  hooks.onRuntimeEventBatch([null, { ...instruction, stepAfter: 2 }, { ...instruction, stepAfter: 3, opcode: "beq" }], { finalHistoryStartStep: 2 });
  hooks.onRuntimeBatchEnd();
  hooks.onBackstep({ stepAfter: 2 });
  hooks.onRuntimeEvent({ type: "backstep", stepAfter: 1 });
  connected = false;
  hooks.onRuntimeEvent(instruction);
  hooks.onRuntimeEventBatch([instruction]);
  hooks.onRuntimeBatchEnd();
  hooks.onBackstep({ stepAfter: 0 });
  assert.deepEqual(counted, [["b", 1, false], ["b", 2, false], ["beq", 3, true]]);
  assert.deepEqual(pruned, [0, 2]);
  assert.deepEqual(rewound, [2, 1]);
  assert.equal(renders, 2);

  for (const name of ["instruction-counter", "instruction-statistics"]) {
    const tool = await readFile(resolve(projectRoot, "tools", name + ".js"), "utf8");
    assert.match(tool, /ctx\.createInstructionCounterEvents\(/);
  }
});

test("bitmap display coalesces writes without redrawing stale snapshot memory", async () => {
  const source = await readFile(resolve(projectRoot, "tools/bitmap-display.js"), "utf8");
  assert.match(source, /ctx\.engine\?\.memoryWords instanceof Map/);
  assert.match(source, /pendingWriteAddress != null && pendingWriteAddress !== nextWriteAddress/);
  assert.match(source, /fullRedrawNeeded = true/);
});

test("both Bitmap tools consume committed runtime configuration and accept dynamic dimensions", async () => {
  for (const relativePath of ["tools/bitmap-display.js", "tools/bitmap-terminal-tool.js"]) {
    const source = await readFile(resolve(projectRoot, relativePath), "utf8");
    assert.match(source, /getBitmapMmioConfig/);
    assert.match(source, /function syncBitmapMmioConfig/);
    assert.match(source, /function ensureSelectOption/);
    assert.match(source, /onRuntimeEvent\(event\)/);
    assert.match(source, /syncBitmapMmioConfig\(false\)/);
    assert.match(source, /ctx\.engine\?\.memoryWords instanceof Map/);
  }
});

test("every tool speaks the selected language and refreshes when it changes", async () => {
  // Static markup is translated by the shell, but anything a tool writes at
  // runtime needs its own t() call, and an open window has to re-translate
  // instead of waiting to be reopened.
  const toolsDirectory = resolve(projectRoot, "tools");
  const manifest = JSON.parse(
    (await readFile(resolve(toolsDirectory, "tools.json"), "utf8")).replace(/^\uFEFF/, "")
  );
  const entries = Array.isArray(manifest) ? manifest : (manifest.tools || []);
  assert.ok(entries.length > 0, "The tool manifest must not be empty.");

  const catalogs = {};
  const i18n = {
    getCatalog(code) { return catalogs[code] || null; },
    registerLanguage(code, table) { catalogs[code] = table; }
  };
  for (const language of ["en", "es", "pt", "zh", "hi", "ar", "fr", "bn", "ru", "id"]) {
    const source = await readFile(resolve(projectRoot, "assets", "js", "i18n", `${language}.js`), "utf8");
    vm.runInNewContext(source, { window: { WebMarsI18n: i18n }, globalThis: { WebMarsI18n: i18n } });
  }

  for (const entry of entries) {
    const label = String(entry.label || entry.name || "");
    const script = String(entry.script || `./tools/${entry.id}.js`);
    const source = await readFile(resolve(projectRoot, script.replace(/^\.\//, "")), "utf8");

    assert.ok(
      Object.hasOwn(catalogs.en, label),
      `'${label}' is missing from the English catalog, so the Tools menu cannot translate it`
    );

    // A tool that rewrites text at runtime must use a translator and re-run it
    // on a language change; one that only ships static markup needs neither.
    const rewritesAtRuntime = /\.(?:textContent|innerHTML)\s*=|postMars\(/.test(source);
    if (!rewritesAtRuntime) continue;

    assert.match(
      source,
      /\bhost\.i18n\b|function t\(message/,
      `'${label}' writes text at runtime but has no t() helper`
    );
    assert.doesNotMatch(
      source,
      /textContent\s*=\s*(?:connected\s*\?\s*)?"(?:Connect to MIPS|Disconnect from MIPS)"/,
      `'${label}' hardcodes the English connect label`
    );
  }
});

test("static markup translation ignores the indentation around a label", async () => {
  // Labels written across several lines, and text after an inline <input>,
  // carry whitespace into the text node. Keying on the raw value left them
  // permanently English.
  const source = await readFile(
    resolve(projectRoot, "assets/js/app-modules/09-ui-translation.js"),
    "utf8"
  );
  const context = {
    translateText: (value) => (value === "Draw hash marks" ? "Desenhar marcas de escala" : value),
    document: null,
    window: {}
  };
  context.window = context;
  vm.runInNewContext(source, context, { filename: "09-ui-translation.js" });
  const translateStaticTree = context.WebMarsModules.uiTranslation.translateStaticTree;

  const textNode = { nodeValue: " Draw hash marks\n            ", isConnected: true, parentElement: { tagName: "LABEL" } };
  let served = false;
  const root = {
    querySelectorAll: () => [],
  };
  context.document = {
    createTreeWalker: () => ({
      nextNode() {
        if (served) return null;
        served = true;
        return textNode;
      }
    })
  };
  context.NodeFilter = { SHOW_TEXT: 4 };

  translateStaticTree(root);
  assert.equal(textNode.nodeValue, " Desenhar marcas de escala\n            ");
});

test("the memory map ends free space exactly at $sp, never inside the stack band", async () => {
  // Padding the stack band downwards painted memory the program has never
  // touched as stack and left the $sp marker floating in the middle of the
  // band, which reads as a stack that is already deep.
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const buildSource = sourceBetween(source, "      function buildSegments()", "      function segmentAt(");

  function segmentsFor({ sp, deepest, memoryMapOverrides = {}, heapPointer }) {
    const context = vm.createContext({
      memoryMap: () => ({
        textBase: 0x00400000,
        externBase: 0x10000000,
        dataBase: 0x10010000,
        heapBase: 0x10040000,
        stackPointer: 0x7fffeffc,
        stackBase: 0x7ffffffc,
        kernelTextBase: 0x80000000,
        kernelDataBase: 0x90000000,
        mmioBase: 0xffff0000,
        ...memoryMapOverrides
      }),
      currentSp: () => sp,
      deepestSp: deepest,
      ctx: { engine: { heapPointer } }
    });
    vm.runInContext(`${buildSource}\nglobalThis.result = buildSegments();`, context);
    return context.result;
  }

  const pick = (segments, id) => segments.find((segment) => segment.id === id);

  const atRest = segmentsFor({ sp: 0x7fffeffc, deepest: 0x7fffeffc });
  assert.equal(pick(atRest, "free").end, 0x7fffeffc, "free space must run up to $sp");
  assert.equal(pick(atRest, "stack").start, 0x7fffeffc, "the stack band must start at $sp");

  // Once the program pushes, the band grows downwards to the deepest $sp seen
  // and free space still stops precisely where the stack begins.
  const pushed = segmentsFor({ sp: 0x7fffef00, deepest: 0x7fffee80 });
  assert.equal(pick(pushed, "stack").start, 0x7fffee80);
  assert.equal(pick(pushed, "free").end, 0x7fffee80);

  const outOfStack = segmentsFor({ sp: 0x20000000, deepest: 0x7fffef00 });
  assert.equal(pick(outOfStack, "stack").start, 0x7fffef00);
  assert.equal(pick(outOfStack, "free").start, 0x10040000);

  for (const segments of [atRest, pushed]) {
    const stack = pick(segments, "stack");
    assert.ok(stack.end > stack.start, "the stack band must never collapse");
    assert.equal(pick(segments, "free").end, stack.start, "the bands must not overlap or leave a gap");
  }

  // The argument page MARS keeps above the initial $sp is 4 KB against a stack of
  // tens of bytes. Folded into one band it left the frames as an invisible sliver,
  // so it is its own band and the stack band stops at the initial $sp.
  for (const segments of [atRest, pushed]) {
    const stack = pick(segments, "stack");
    const args = pick(segments, "args");
    assert.ok(args, "the argument page must have its own band");
    assert.equal(stack.end, 0x7ffff000, "the stack band stops just above the initial $sp");
    assert.equal(args.start, stack.end, "the argument band continues where the stack band ends");
    assert.equal(args.end, 0x80000000, "the argument band reaches the top of the stack segment");
  }

  // Every address from the heap to the top of the segment stays covered: a gap
  // would make segmentAt() return null and the detail view lose its colouring.
  const ordered = [...atRest].sort((a, b) => a.start - b.start);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index].start > ordered[index - 1].end) {
      assert.fail(`gap between '${ordered[index - 1].label}' and '${ordered[index].label}'`);
    }
  }

  const compact = segmentsFor({
    sp: 0x2f00, deepest: 0x2e80, heapPointer: 0x2130,
    memoryMapOverrides: {
      textBase: 0x3000, dataSegmentBase: 0, dataBase: 0, externBase: 0x1000,
      heapBase: 0x2000, stackPointer: 0x2ffc, stackBase: 0x2ffc,
      kernelTextBase: 0x4000, kernelDataBase: 0x5000, mmioBase: 0x7f00
    }
  });
  assert.equal(pick(compact, "data").start, 0);
  assert.equal(pick(compact, "extern").end, 0x2000);
  assert.equal(pick(compact, "heap").end, 0x2130);
  assert.equal(pick(compact, "free").start, 0x2130);
  assert.equal(pick(compact, "text").end, 0x4000);
  assert.equal(pick(compact, "mmio").end, 0x8000);
  for (let index = 1; index < compact.length; index += 1) {
    assert.equal(compact[index].start, compact[index - 1].end);
  }
});

test("map projection and pointer navigation agree in both orientations", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const projection = sourceBetween(source, "      function mapYForAddress(", "      function renderMap(");
  const context = vm.createContext({});
  vm.runInContext(`${projection}\nglobalThis.geometry = { mapYForAddress, mapAddressAtY };`, context);
  const { mapYForAddress, mapAddressAtY } = context.geometry;

  for (const highOnTop of [false, true]) {
    const startY = highOnTop ? 64 : 32;
    const endY = highOnTop ? 32 : 64;
    const extern = { segment: { start: 0x10000000, end: 0x10010000 }, y0: 32, y1: 64 };
    assert.equal(mapYForAddress(extern, 0x10008000, highOnTop), 48);
    assert.equal(mapAddressAtY(extern, 48, highOnTop), 0x10008000);
    const stack = { segment: { start: 0x7fffefec, end: 0x7ffff000 }, y0: 32, y1: 64 };
    assert.equal(mapYForAddress(stack, 0x7fffefec, highOnTop), startY);
    assert.equal(mapAddressAtY(stack, startY, highOnTop), 0x7fffefec);
    assert.equal(mapYForAddress(stack, 0x7ffff000, highOnTop), endY);
    const mmio = { segment: { start: 0xffff0000, end: 0x100000000 }, y0: 32, y1: 64 };
    assert.equal(mapYForAddress(mmio, 0x100000000, highOnTop), endY);
    assert.equal(mapAddressAtY(mmio, endY, highOnTop), 0xffffffff);
  }
});

test("the map usage cache returns the same record shape on a hit as on a miss", async () => {
  // computeDensity caches per segment list. Returning only the bucket array on a
  // cache hit, while the miss path returned the whole record, blanked the memory
  // map on every second frame with "cannot read properties of undefined".
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const densitySource = sourceBetween(source, "      function computeDensity(", "      // Bytes are what a student counts");

  const words = new Map([[0x10010000, 1], [0x10010004, 2], [0x7fffeffc, 3]]);
  const context = vm.createContext({
    performance: { now: () => 1000 },
    memoryWords: () => words,
    densityCache: null,
    densityStamp: 0,
    DENSITY_REFRESH_MS: 250,
    MAX_DENSITY_SCAN: 60000
  });
  const segments = [
    { id: "data", start: 0x10010000, end: 0x10040000 },
    { id: "stack", start: 0x7fffef00, end: 0x7ffff000 }
  ];
  vm.runInContext(`
    ${densitySource}
    globalThis.run = (segments) => computeDensity(segments, 8);
  `, context);

  const miss = context.run(segments);
  const hit = context.run(segments);

  for (const [name, result] of [["miss", miss], ["hit", hit]]) {
    assert.ok(Array.isArray(result.data), `${name}: data must be the per-segment buckets`);
    assert.ok(Array.isArray(result.touched), `${name}: touched must carry the per-segment totals`);
    assert.equal(result.data.length, segments.length, `${name}: one bucket array per segment`);
  }
  assert.deepEqual([...hit.touched], [...miss.touched], "a cache hit must report the same totals");
  assert.deepEqual([...hit.touched], [2, 1], "words are counted into the segment that contains them");
});

test("map band heights come from region size alone, on one shared scale", async () => {
  // The bands used to carry hand-tuned weights, so a 64 KB region could be drawn
  // taller than a 256 MB one. Height now derives from the span and nothing else:
  // equal sizes must produce equal heights, and bigger must never be shorter.
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const scaleSource = sourceBetween(source, "      function bandShare(", "      // Colour carries the second dimension");
  const context = vm.createContext({});
  vm.runInContext(`${scaleSource}\nglobalThis.bandShare = bandShare;`, context);
  const { bandShare } = context;

  const buildSource = sourceBetween(source, "      function buildSegments()", "      function segmentAt(");
  assert.doesNotMatch(buildSource, /weight:/, "segments must not carry hand-tuned weights any more");

  // Real spans from the default memory map.
  const spans = {
    mmio: 0x10000,
    extern: 0x10000,
    text: 0x0fc00000,
    ktext: 0x10000000,
    data: 0x30000,
    stack: 44,
    args: 0x1000
  };

  assert.equal(
    bandShare(spans.mmio),
    bandShare(spans.extern),
    "two 64 KB regions must claim exactly the same height"
  );
  for (const [smaller, bigger] of [["data", "text"], ["stack", "args"], ["args", "data"], ["text", "ktext"]]) {
    assert.ok(
      bandShare(spans[smaller]) < bandShare(spans[bigger]),
      `'${smaller}' is smaller than '${bigger}' and must not be drawn taller`
    );
  }

  // One law for every band: doubling the size adds the same amount of height
  // wherever it happens, which is what makes the strip readable end to end.
  const step = bandShare(2048) - bandShare(1024);
  for (const size of [4096, 0x100000, 0x10000000]) {
    assert.ok(
      Math.abs((bandShare(size * 2) - bandShare(size)) - step) < 0.01,
      `the scale must treat a doubling at ${size} like a doubling anywhere else`
    );
  }
});

test("stack visualizer keeps the entire memory window inside unsigned address bounds", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const clamp = sourceBetween(source, "  function clampViewTop(", "  function linkRegister(");
  const context = vm.createContext({ ADDRESS_SPACE_END: 0x100000000 });
  vm.runInContext(clamp, context);
  for (const stride of [4, 16, 64]) {
    const rows = 12;
    const span = (rows - 1) * stride;
    const topWord = 0x100000000 - stride;
    assert.equal(context.clampViewTop(-16, rows, stride, false), 0);
    assert.equal(context.clampViewTop(-16, rows, stride, true), span);
    assert.equal(context.clampViewTop(0x100000100, rows, stride, false), topWord - span);
    assert.equal(context.clampViewTop(0x100000100, rows, stride, true), topWord);
    assert.equal(context.clampViewTop(0x10005, rows, stride, false), Math.floor(0x10005 / stride) * stride);
  }
});

test("stack visualizer initially centers the memory window on $sp", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  const helperSource = sourceBetween(source, "      function defaultViewAddress()", "      function centerView(");

  assert.match(
    source,
    /if \(!compactLayout \|\| activeView === "memory"\) \{\s*if \(followSp\) centerView\(currentSp\(\)\);/,
    "Follow $sp must keep the view centered before the tool is connected too"
  );

  for (const highTop of [true, false]) {
    const context = vm.createContext({
      currentSp: () => 0x7fffeffc,
      ZOOM_LEVELS: [{ bytesPerRow: 4 }],
      zoomIndex: 0,
      visibleRowCount: () => 10,
      highTop
    });
    const clamp = sourceBetween(source, "  function clampViewTop(", "  function linkRegister(");
    vm.runInContext(`const ADDRESS_SPACE_END = 0x100000000;\n${clamp}\n${helperSource}\nglobalThis.top = defaultViewAddress();`, context);

    const direction = highTop ? -1 : 1;
    const middle = (context.top + direction * 5 * 4) >>> 0;
    assert.equal(middle, 0x7fffeffc, `the ${highTop ? "high-top" : "low-top"} view must center on $sp`);
  }
});

test("fitting a window to a virtual display removes scrollbars without leaving slack", async () => {
  const source = await readFile(managerPath, "utf8");
  const helperSource = sourceBetween(source, "function computeDisplayFitSize", "\nfunction createToolManager");
  const context = vm.createContext({});
  vm.runInContext(helperSource, context);
  const compute = context.computeDisplayFitSize;

  const base = {
    windowWidth: 800,
    windowHeight: 600,
    displayWidth: 640,
    displayHeight: 400,
    viewportWidth: 640,
    viewportHeight: 400,
    contentScrollWidth: 780,
    contentClientWidth: 780,
    contentScrollHeight: 580,
    contentClientHeight: 580,
    minWidth: 200,
    minHeight: 120,
    maxWidth: 1600,
    maxHeight: 1000
  };

  const settled = compute(base);
  assert.equal(settled.width, 800, "a viewport already matching the display must not move");
  assert.equal(settled.height, 600);

  // A viewport wider and shorter than the display: shed the empty band on one
  // axis while growing out of the scrollbar on the other.
  const mismatched = compute({ ...base, viewportWidth: 760, viewportHeight: 300 });
  assert.equal(mismatched.width, 800 - 120);
  assert.equal(mismatched.height, 600 + 100);

  // Fractions of a pixel are what keep a scrollbar alive, so they round up.
  const fractional = compute({ ...base, viewportHeight: 399.9 });
  assert.equal(fractional.height, 601);

  // Settings and footer spilling out of the window set a floor under the fit.
  const crowded = compute({
    ...base,
    displayWidth: 128,
    viewportWidth: 640,
    contentScrollWidth: 780,
    contentClientWidth: 600
  });
  assert.equal(crowded.width, 980, "chrome that already overflows must not be squeezed further");
  assert.equal(crowded.floorWidth, 980, "the floor travels to the next pass so it is not shrunk away again");

  // A display taller than the desktop keeps its vertical scrollbar, so the
  // width has to carry it instead of paying with a horizontal scrollbar.
  const oversized = compute({
    ...base,
    displayHeight: 2000,
    viewportHeight: 400,
    scrollbarWidth: 15,
    maxHeight: 700
  });
  assert.equal(oversized.height, 700);
  assert.equal(oversized.width, 815);
  assert.equal(oversized.clamped, true);
});

test("the display fit is desktop-only, undone by hand and routed through the window manager", async () => {
  const source = await readFile(managerPath, "utf8");
  const uiSource = await readFile(uiPath, "utf8");
  const css = await readFile(resolve(projectRoot, "assets/css/styles.css"), "utf8");

  // Stacked panels span the screen, so there is no window geometry to fit.
  assert.match(source, /desktop\?\.classList\?\.contains\("desktop-stacked"\) !== true/);
  assert.match(css, /\.desktop-stacked \.tool-window \.mars-tool-display-fit \{\s*display: none;/);

  // Sizing goes through the manager so the result is clamped to the desktop and
  // remembered like any other window geometry.
  assert.match(uiSource, /function resizeWindow\(windowId, size = \{\}\) \{[\s\S]*?setWindowMetrics\(entry, metrics, true\);/);
  assert.match(uiSource, /^\s{4}resizeWindow,$/m);
  assert.match(source, /windowManager\.resizeWindow\(root\.id, target\)/);

  // Dragging a resize handle is an explicit override of the automatic size.
  assert.match(source, /classList\.contains\("window-resize-handle"\)[\s\S]*?setEnabled\(false\)/);

  for (const toolPath of [
    "tools/tty-ansi-terminal.js",
    "tools/bitmap-display.js",
    "tools/bitmap-terminal-tool.js"
  ]) {
    const toolSource = await readFile(resolve(projectRoot, toolPath), "utf8");
    assert.match(toolSource, /ctx\.createDisplayFitController\(\{/, `${toolPath} must offer the fit`);
    assert.match(toolSource, /class="mars-tool-display-fit"/, `${toolPath} must expose the fit checkbox`);
    assert.match(toolSource, /fit-window" type="checkbox" checked/, `${toolPath} must enable fit by default`);
    assert.match(toolSource, /Fit window to display/, `${toolPath} must label the fit checkbox`);
    assert.match(toolSource, /mars-tool-display-settings-toggle/, `${toolPath} must offer the settings toggle`);
    assert.match(toolSource, /let settingsCollapsed = true;/, `${toolPath} must hide settings by default`);
    assert.match(toolSource, /displayFit\.setEnabled\(true\);/, `${toolPath} must start fitted`);
    assert.match(toolSource, /displayFit\.setEnabled\(/, `${toolPath} must wire the checkbox`);
    assert.match(toolSource, /displayFit\.request\(\)/, `${toolPath} must refit when the display changes`);
  }
});

test("TTY terminal defers right-margin wrap and preserves VT display state", async () => {
  const source = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  const terminalLimits = sourceBetween(source, "  const MAX_INPUT_QUEUE_BYTES", "\n  if (!document.getElementById");
  const createCellSource = sourceBetween(source, "  function createCell()", "\n\n  // Pointer motion is lossy");
  const terminalCoreSource = sourceBetween(source, "      function cloneCell(", "\n      function updateMetrics()");
  const context = vm.createContext({});

  vm.runInContext(`
    ${terminalLimits}
    const TERMINAL_GEOMETRY = { columns: 80, rows: 25 };
    const DEC_SPECIAL_GRAPHICS = Object.freeze({});
    const CP437_BOX_DRAWING = Object.freeze({});
    const encodingSelect = { value: "ansi" };
    const mouseMotionCoalescer = { reset() {} };
    const activeMousePointers = new Map();
    const history = { ensure() { return null; } };
    let terminalState = null;
    let savedCursor = { row: 0, col: 0 };
    let activeHistoryStep = null;
    let suppressHistory = true;
    let dirtyAll = false;
    let dirty = new Set();
    let inputQueue = [];
    let observerReadCount = 0;
    let observerWriteCount = 0;
    let snapshotReadCount = 0;
    let snapshotWriteCount = 0;
    let polledTxCount = 0;
    let crlfTranslationEnabled = false;
    function getSnapshotStep() { return 0; }
    function captureMmioState() { return {}; }
    function scheduleRender() {}
    ${createCellSource}
    ${terminalCoreSource}
    resetTerminalState();
    globalThis.feed = (text) => {
      String(text).split("").forEach((character) => processTerminalByte(character.charCodeAt(0)));
    };
    globalThis.resetTerminal = () => resetTerminalState();
    globalThis.readTerminal = () => cloneTerminalState(terminalState);
  `, context);

  context.feed("A".repeat(80 * 25));
  let state = context.readTerminal();
  assert.equal(state.cells.every((cell) => cell.ch === "A"), true, "the 80x25 frame must remain intact");
  assert.equal(state.cursorRow, 24);
  assert.equal(state.cursorCol, 79);
  assert.equal(state.wrapPending, true, "the bottom-right cell sets deferred wrap instead of scrolling");

  context.feed("\x1b[1;1H");
  state = context.readTerminal();
  assert.equal(state.cursorRow, 0);
  assert.equal(state.cursorCol, 0);
  assert.equal(state.wrapPending, false, "explicit cursor motion cancels deferred wrap");

  context.resetTerminal();
  context.feed("A".repeat(80 * 25));
  context.feed("B");
  state = context.readTerminal();
  assert.equal(state.cells[24 * 80].ch, "B", "the next printable character performs the pending scroll and wrap");
  assert.equal(state.cells[(25 * 80) - 1].ch, " ");
  assert.equal(state.cursorRow, 24);
  assert.equal(state.cursorCol, 1);
  assert.equal(state.wrapPending, false);

  context.resetTerminal();
  context.feed("A".repeat(80));
  context.feed("\r");
  state = context.readTerminal();
  assert.equal(state.wrapPending, false, "a carriage return cancels deferred wrap");
  assert.equal(state.cursorCol, 0);

  for (const [control, expectedRow, expectedColumn, label] of [
    ["\n", 1, 79, "line feed"],
    ["\b", 0, 78, "backspace"],
    ["\t", 0, 79, "tab"]
  ]) {
    context.resetTerminal();
    context.feed("A".repeat(80));
    context.feed(control);
    state = context.readTerminal();
    assert.equal(state.wrapPending, false, `${label} cancels deferred wrap`);
    assert.equal(state.cursorRow, expectedRow);
    assert.equal(state.cursorCol, expectedColumn);
  }

  context.feed("\x1b[5;7H\x1b[2J");
  state = context.readTerminal();
  assert.equal(state.cursorRow, 4, "ED 2 must not home the cursor");
  assert.equal(state.cursorCol, 6, "ED 2 must preserve the cursor column");
  assert.equal(state.cells.every((cell) => cell.ch === " "), true);

  context.feed("\x1b[?25l\x1b[2mX");
  state = context.readTerminal();
  assert.equal(state.cursorVisible, false);
  assert.equal(state.cells[(4 * 80) + 6].dim, true, "SGR 2 is stored on the rendered cell");
  assert.equal(state.currentDim, true);

  context.feed("\x1b[22mY\x1b[?25h");
  state = context.readTerminal();
  assert.equal(state.cells[(4 * 80) + 7].dim, false, "SGR 22 clears both bold and dim intensity");
  assert.equal(state.currentDim, false);
  assert.equal(state.cursorVisible, true);
});

test("TTY mouse motion coalesces to the latest report without delaying barriers", async () => {
  const source = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  const coalescerSource = sourceBetween(
    source,
    "  function createLatestMouseMotionCoalescer(",
    "\n\n  host.register"
  );
  const context = vm.createContext({});
  vm.runInContext(`${coalescerSource}\nglobalThis.createCoalescer = createLatestMouseMotionCoalescer;`, context);

  let ready = false;
  let nextFrame = 1;
  const callbacks = new Map();
  const emitted = [];
  const coalescer = context.createCoalescer({
    schedule(callback) {
      const id = nextFrame;
      nextFrame += 1;
      callbacks.set(id, callback);
      return id;
    },
    cancel(id) {
      callbacks.delete(id);
    },
    canFlush: () => ready,
    emit(bytes) {
      emitted.push([...bytes]);
    }
  });
  const runFrames = () => {
    const queued = [...callbacks.values()];
    callbacks.clear();
    queued.forEach((callback) => callback());
  };

  coalescer.enqueue([1], "cell-1");
  coalescer.enqueue([2], "cell-2");
  runFrames();
  assert.equal(emitted.length, 0, "motion waits while previous receiver bytes are queued");
  assert.equal(coalescer.pendingByteCount(), 1, "only the newest position remains pending");

  coalescer.enqueue([3], "cell-3");
  assert.equal(coalescer.flush(true), true, "a press/release/keyboard barrier can force the pending motion first");
  assert.deepEqual(emitted, [[3]]);
  assert.equal(callbacks.size, 0, "forcing a barrier cancels the scheduled frame");
  assert.equal(coalescer.enqueue([3], "cell-3"), false, "identical positions are deduplicated");

  coalescer.clearDedupe();
  ready = true;
  assert.equal(coalescer.enqueue([4], "cell-3"), true);
  runFrames();
  assert.deepEqual(emitted, [[3], [4]]);

  assert.match(source, /\.tty-ansi-canvas \{[\s\S]*?touch-action: none;/);
  assert.match(source, /canvas\.addEventListener\("pointercancel"/);
  assert.match(source, /canvas\.addEventListener\("lostpointercapture"/);
  const queueSource = sourceBetween(source, "      function queueInputBytes(", "\n\n      function echoInputBytes(");
  assert.ok(
    queueSource.indexOf("mouseMotionCoalescer.flush(true)") < queueSource.indexOf("appendInputBytes(bytes)"),
    "a non-motion event must flush the latest position before appending its own bytes"
  );
});

test("TTY and Bitmap terminal tools raise external interrupts when control bit 0x02 is enabled", async () => {
  const ttySource = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  const bitmapSource = await readFile(resolve(projectRoot, "tools/bitmap-terminal-tool.js"), "utf8");
  assert.match(ttySource, /readByteSafe\(RECEIVER_CONTROL\)\s*&\s*0x2[\s\S]{0,220}requestExternalInterrupt\(cause\)/);
  assert.match(ttySource, /readByteSafe\(TRANSMITTER_CONTROL\)\s*&\s*0x2[\s\S]{0,220}requestExternalInterrupt\(cause\)/);
  assert.match(bitmapSource, /readByteSafe\(RECEIVER_CONTROL\)\s*&\s*0x2[\s\S]{0,220}requestExternalInterrupt\(cause\)/);
});

test("analytical tools expose onSnapshot and reset when runtimeRevision changes", async () => {
  const checks = [
    ["tools/bht-simulator.js", /onSnapshot\(snapshot\)[\s\S]{0,260}lastRuntimeRevision !== revision[\s\S]{0,100}resetModel\(\)/],
    ["tools/instruction-counter.js", /onSnapshot:\s*\(\(\) => \{[\s\S]{0,260}lastRevision !== revision\) resetCounters\(\)/],
    ["tools/instruction-statistics.js", /onSnapshot:\s*\(\(\) => \{[\s\S]{0,260}lastRevision !== revision\) resetCounters\(\)/],
    ["tools/memory-reference-visualization.js", /onSnapshot:\s*\(\(\) => \{[\s\S]{0,260}lastRevision !== revision\) resetCounts\(\)/]
  ];
  for (const [file, pattern] of checks) {
    const source = await readFile(resolve(projectRoot, file), "utf8");
    assert.match(source, pattern, `${file} must reset on runtimeRevision change`);
  }
});

test("stack visualizer tracks $a0-$a3 call arguments through instruction deltas", async () => {
  const source = await readFile(resolve(projectRoot, "tools/stack-visualizer.js"), "utf8");
  assert.match(source, /let trackedArgs = null;/);
  assert.match(source, /findRegisterChange\(event\.registerChanges,\s*4 \+ argIdx\)/);
  assert.match(source, /const capturedArgs = \(typeof trackedArgs !== "undefined" && Array\.isArray\(trackedArgs\)\)\s*\?\s*trackedArgs\.slice\(\)/);
  assert.match(source, /trackedArgs = Array\.isArray\(delta\.trackedArgs\) \? delta\.trackedArgs\.slice\(\) : null;/);
});

test("float representation hex input accepts 0x prefix without truncating 8 hex digits", async () => {
  const source = await readFile(resolve(projectRoot, "tools/float-representation.js"), "utf8");
  assert.match(source, /<input class="float-hex"[^>]*maxlength="10"[^>]*data-fr="hex"/);
});
