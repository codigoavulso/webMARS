import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { loadScripts, projectRoot } from "./helpers/engines.mjs";
import { startupStages } from "../assets/js/startup.mjs";

test("compute worker client degrades gracefully when Worker is unavailable or on file:", async () => {
  const ctx = await loadScripts(["assets/js/app-modules/19-compute-worker-client.js"], {
    location: { protocol: "https:" }
  });
  const client = ctx.WebMarsModules.computeWorker.createComputeWorkerClient({ Worker: undefined });
  assert.equal(client.isAvailable(), false);
  await assert.rejects(() => client.compile("int main(void){return 0;}"), /unavailable/i);
  assert.equal(client.startRun({ source: ".text\nnop" }, {}), null);

  const fileCtx = await loadScripts(["assets/js/app-modules/19-compute-worker-client.js"], {
    Worker: class DummyWorker {},
    location: { protocol: "file:" }
  });
  assert.equal(fileCtx.WebMarsModules.computeWorker.createComputeWorkerClient().isAvailable(), false);
});

test("compute worker executes compile, assemble, background run, Run I/O, and TTY RX/TX bridge", async () => {
  const posted = [];
  const workerSource = await readFile(resolve(projectRoot, "assets/js/workers/compute-worker.js"), "utf8");
  const timers = [];
  const sandbox = {
    location: { href: "http://127.0.0.1:8080/assets/js/workers/compute-worker.js" },
    console,
    performance,
    URL,
    Uint8Array,
    Uint32Array,
    Int32Array,
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cancelled: false });
      return id;
    },
    clearTimeout: (id) => {
      const entry = timers.find((t) => t.id === id);
      if (entry) entry.cancelled = true;
    },
    postMessage: (msg) => posted.push(msg),
    importScripts: (...urls) => {
      for (const url of urls) {
        const rel = url.replace("http://127.0.0.1:8080/", "");
        // eslint-disable-next-line no-use-before-define
        const code = loadedSources.get(rel);
        if (code == null) throw new Error(`Missing test asset: ${rel}`);
        vm.runInContext(code, context, { filename: rel });
      }
    }
  };
  const loadedSources = new Map();
  for (const rel of [
    ...startupStages.engine.sources,
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ]) {
    loadedSources.set(rel, await readFile(resolve(projectRoot, rel), "utf8"));
  }
  const context = vm.createContext(sandbox);
  vm.runInContext(workerSource, context, { filename: "assets/js/workers/compute-worker.js" });

  // 1. ping
  sandbox.onmessage({ data: { id: 1, cmd: "ping" } });
  assert.deepEqual({ ...posted.pop() }, { id: 1, ok: true });

  // 2. compile Mini-C
  sandbox.onmessage({
    data: {
      id: 2,
      cmd: "compile",
      source: "int main(void) { return 7; }",
      options: { sourceName: "main.c", subset: "C99", targetAbi: "o32" },
      includeMap: {},
      useLibrarySources: {}
    }
  });
  const compileReply = posted.pop();
  assert.equal(compileReply.id, 2);
  assert.equal(compileReply.ok, true);
  assert.equal(compileReply.result.ok, true);
  assert.match(compileReply.result.asm, /main:/);

  // 3. startRun with stdout syscall
  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 3,
      cmd: "startRun",
      sessionId: 10,
      source: [
        ".text",
        ".globl main",
        "main:",
        "  li $a0, 42",
        "  li $v0, 1",
        "  syscall",
        "  li $v0, 10",
        "  syscall"
      ].join("\n"),
      assembleOptions: { sourceName: "worker_stdout.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  // Drain cooperative worker timer loop
  let guard = 0;
  while (guard++ < 50) {
    const next = timers.find((t) => !t.cancelled && !t.ran);
    if (!next) break;
    next.ran = true;
    next.fn();
  }
  const endMsg = posted.find((m) => m.type === "runEnd");
  assert.ok(endMsg, "worker should emit runEnd");
  assert.equal(endMsg.reason, "normal");
  assert.equal(endMsg.halted, true);
  const allIo = posted
    .filter((m) => m.sessionId === 10 && m.runIo)
    .map((m) => m.runIo)
    .join("");
  assert.match(allIo, /42/);
  assert.ok(endMsg.perfCounters && endMsg.perfCounters.instructions >= 3);
  assert.ok(endMsg.registers instanceof Int32Array);

  // 4. TTY MMIO RX/TX bridge inside worker
  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 4,
      cmd: "startRun",
      sessionId: 11,
      ttyMmioBase: 0xffff0000,
      source: [
        ".text",
        ".globl main",
        "main:",
        "  li $t0, 0xffff0000",
        "wait_rx:",
        "  lbu $t1, 0($t0)",
        "  andi $t1, $t1, 1",
        "  beq $t1, $zero, wait_rx",
        "  lbu $t2, 4($t0)",
        "  sb $t2, 12($t0)",
        "  li $v0, 10",
        "  syscall"
      ].join("\n"),
      assembleOptions: { sourceName: "tty_echo.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  sandbox.onmessage({ data: { cmd: "inputBytes", sessionId: 11, bytes: new Uint8Array([88]) } }); // 'X'
  guard = 0;
  while (guard++ < 50) {
    const next = timers.find((t) => !t.cancelled && !t.ran);
    if (!next) break;
    next.ran = true;
    next.fn();
  }
  const ttyEnd = posted.find((m) => m.type === "runEnd" && m.sessionId === 11);
  assert.ok(ttyEnd, "TTY echo run should complete");
  assert.equal(ttyEnd.reason, "normal");
  const allTx = posted
    .filter((m) => m.sessionId === 11 && m.txBytes?.length)
    .flatMap((m) => Array.from(m.txBytes));
  assert.deepEqual(allTx, [88]);

  // 5. blocking input syscall inside worker hands off cleanly as reason: "input"
  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 5,
      cmd: "startRun",
      sessionId: 12,
      source: ".text\n.globl main\nmain:\n  li $v0, 5\n  syscall\n  li $v0, 10\n  syscall",
      assembleOptions: { sourceName: "input_handoff.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  guard = 0;
  while (guard++ < 50) {
    const next = timers.find((t) => !t.cancelled && !t.ran);
    if (!next) break;
    next.ran = true;
    next.fn();
  }
  const inputEnd = posted.find((m) => m.type === "runEnd" && m.sessionId === 12);
  assert.ok(inputEnd, "input syscall should end worker session with handoff");
  assert.equal(inputEnd.reason, "input");
  assert.equal(inputEnd.halted, false);

  // 6. sbrk heapPointer is synced via extraState and discardState omits memoryDelta
  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 6,
      cmd: "startRun",
      sessionId: 13,
      source: ".text\n.globl main\nmain:\n  li $a0, 64\n  li $v0, 9\n  syscall\n  li $v0, 10\n  syscall",
      assembleOptions: { sourceName: "sbrk_sync.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  guard = 0;
  while (guard++ < 20) {
    const next = timers.find((t) => !t.cancelled && !t.ran);
    if (!next) break;
    next.ran = true;
    next.fn();
  }
  const sbrkEnd = posted.find((m) => m.type === "runEnd" && m.sessionId === 13);
  assert.ok(sbrkEnd, "sbrk run should complete");
  assert.equal(sbrkEnd.extraState?.heapPointer, 0x10040040);

  // 7. Worker breakpoints actually trigger pause and discardState omits state transfer
  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 7,
      cmd: "startRun",
      sessionId: 14,
      breakpoints: [0x00400004],
      source: ".text\n.globl main\nmain:\n  nop\n  nop\n  li $v0, 10\n  syscall",
      assembleOptions: { sourceName: "bp_worker.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  guard = 0;
  while (guard++ < 20) {
    const next = timers.find((t) => !t.cancelled && !t.ran);
    if (!next) break;
    next.ran = true;
    next.fn();
  }
  const bpEnd = posted.find((m) => m.type === "runEnd" && m.sessionId === 14);
  assert.ok(bpEnd, "breakpoint run should pause at breakpoint");
  assert.equal(bpEnd.reason, "breakpoint");
  assert.equal(bpEnd.pc, 0x00400004);

  posted.length = 0;
  timers.length = 0;
  sandbox.onmessage({
    data: {
      id: 8,
      cmd: "startRun",
      sessionId: 15,
      source: ".text\n.globl main\nmain:\nloop:\n  b loop",
      assembleOptions: { sourceName: "inf_worker.asm" },
      sliceMs: 8,
      emitIntervalMs: 16,
      chunkSteps: 2048
    }
  });
  sandbox.onmessage({ data: { cmd: "stopRun", sessionId: 15, discardState: true } });
  const discEnd = posted.find((m) => m.type === "runEnd" && m.sessionId === 15);
  assert.ok(discEnd);
  assert.equal(discEnd.discarded, true);
  assert.equal(discEnd.memoryDelta, null);
  assert.equal(discEnd.registers, null);
});

test("OP_SB and OP_SH fast paged-cache path preserves byte/halfword masking and backstep", async () => {
  const { createJavaScriptEngine } = await import("./helpers/engines.mjs");
  const engine = await createJavaScriptEngine();
  const program = [
    ".data",
    "buf: .word 0x11223344",
    ".text",
    ".globl main",
    "main:",
    "  la $t0, buf",
    "  li $t1, 0xaa",
    "  sb $t1, 1($t0)",
    "  li $t2, 0xbeef",
    "  sh $t2, 2($t0)",
    "  lw $t3, 0($t0)",
    "  li $v0, 10",
    "  syscall"
  ].join("\n");
  const asm = engine.assemble(program, { sourceName: "sb_sh_fast.asm" });
  assert.equal(asm.ok, true);
  const slice = engine.runFastSlice(50, () => 0, 100);
  assert.ok(slice.executed >= 6);
  assert.equal(engine.registers[11] >>> 0, 0xbeefaa44);
  assert.ok(engine.getPerfCounters().pagedCacheCount >= 1);
  assert.ok(engine.getPerfCounters().memWrites >= 2);
  // Verify backstep restores original word accurately
  for (let i = 0; i < slice.executed; i += 1) {
    assert.equal(engine.backstep().ok, true);
  }
  assert.equal(engine.readWord(0x10010000) >>> 0, 0x11223344);
});

test("Text Segment virtualization, frame yielding, TTY worker bridge, and forbidden-token contracts", async () => {
  const [ui, runtime, core, tty, workspace, startup] = await Promise.all([
    readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/00-core.js"), "utf8"),
    readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/19-mini-c-workspace.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/startup.mjs"), "utf8")
  ]);

  assert.match(ui, /VIRTUAL_TEXT_THRESHOLD\s*=\s*150/);
  assert.match(ui, /virtual-spacer/);
  assert.match(ui, /renderVirtualTextSlice/);
  assert.match(runtime, /runLoopTick\.burstStartAt/);
  assert.match(runtime, /tryStartWorkerRun/);
  assert.match(tty, /writeTerminalBytes/);
  assert.match(tty, /attachWorkerBridge/);
  assert.match(workspace, /computeWorker\?\.defaultClient/);
  assert.match(startup, /19-compute-worker-client\.js/);
  assert.equal(/\b(wasm|hybrid)\b/i.test(core), false);
  assert.equal(/\b(wasm|hybrid)\b/i.test(runtime), false);
});
