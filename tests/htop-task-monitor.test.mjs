import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import {
  createJavaScriptEngine,
  loadRuntimeBenchmarks,
  loadScripts,
  projectRoot
} from "./helpers/engines.mjs";

test("engine performance counters track instructions, memory I/O, syscalls, and reset cleanly", async () => {
  const engine = await createJavaScriptEngine();
  const program = [
    ".data",
    "val: .word 42",
    ".text",
    ".globl main",
    "main:",
    "  la $t0, val",
    "  lw $t1, 0($t0)",
    "  addiu $t1, $t1, 1",
    "  sw $t1, 0($t0)",
    "  li $v0, 10",
    "  syscall"
  ].join("\n");

  const assembled = engine.assemble(program, { sourceName: "htop_test.asm" });
  assert.equal(assembled.ok, true);
  assert.equal(engine.getPerfCounters().instructions, 0);

  // Fast compiled batch path executes up to the syscall fallback.
  const slice = engine.runFastSlice(50, () => 0, 100);
  assert.ok(slice.executed >= 4);
  const fastCounters = engine.getPerfCounters();
  assert.equal(fastCounters.instructions, slice.executed);
  assert.equal(fastCounters.compiledSteps, slice.executed);
  assert.ok(fastCounters.memReads >= 1);
  assert.ok(fastCounters.memWrites >= 1);
  assert.ok(fastCounters.bytesRead >= 4);
  assert.ok(fastCounters.bytesWritten >= 4);
  assert.ok(fastCounters.pagedCacheCount >= 1);

  // Execute the halting syscall via step() and confirm syscall counter increments.
  const haltStep = engine.step();
  assert.equal(haltStep.ok, true);
  assert.equal(haltStep.done, true);
  assert.ok(engine.getPerfCounters().syscalls >= 1);

  engine.resetPerfCounters();
  const cleared = engine.getPerfCounters();
  assert.equal(cleared.instructions, 0);
  assert.equal(cleared.compiledSteps, 0);
  assert.equal(cleared.memReads, 0);
  assert.equal(cleared.memWrites, 0);
  assert.equal(cleared.bytesRead, 0);
  assert.equal(cleared.bytesWritten, 0);
  assert.equal(cleared.syscalls, 0);

  // Interpreter / traced step path
  const reassembled = engine.assemble(program, { sourceName: "htop_test_step.asm" });
  assert.equal(reassembled.ok, true);
  engine.resetPerfCounters();
  const step1 = engine.step({ includeRuntimeEvent: true });
  assert.equal(step1.ok, true);
  const stepCounters = engine.getPerfCounters();
  assert.equal(stepCounters.instructions, 1);
  assert.equal(stepCounters.steps, 1);

  engine.reset();
  assert.equal(engine.getPerfCounters().instructions, 0);
  assert.equal(engine.getPerfCounters().steps, 0);
});

test("createTaskMonitor decays CPU to 0% when idle, tracks peaks, avoids double-counting long tasks, and computes rates", async () => {
  const benchmarks = await loadRuntimeBenchmarks();
  let now = 0;
  let fakeCounters = {
    instructions: 0,
    compiledSteps: 0,
    memReads: 0,
    memWrites: 0,
    bytesRead: 0,
    bytesWritten: 0,
    syscalls: 0,
    steps: 0,
    pc: 0x00400000,
    halted: false,
    assembled: true,
    memoryWordCount: 10,
    memoryByteCount: 0,
    heapBytes: 0,
    historyCount: 0,
    historyBytes: 0,
    historyCapacity: 1000,
    compiledCount: 8,
    breakpointsCount: 0,
    observerCount: 0,
    pagedCacheCount: 1
  };
  let runState = "running";
  const monitor = benchmarks.createTaskMonitor({
    now: () => now,
    historyLimit: 10,
    getEngine: () => ({ getPerfCounters: () => ({ ...fakeCounters }) }),
    getRuntimeInfo: () => ({ runState, activeTools: 1 })
  });

  // Prime baseline
  monitor.sample();

  // Busy 500ms window: 200ms vm + 50ms tools + 50ms ui + 250ms overlapping longtask
  now = 500;
  monitor.addTime("vm", 200, 1000);
  monitor.addTime("tools", 50, 2);
  monitor.addTime("ui", 50, 1);
  monitor.addTime("longtask", 250, 1);
  fakeCounters = {
    ...fakeCounters,
    instructions: 1_000_000,
    compiledSteps: 900_000,
    memReads: 5000,
    memWrites: 2500,
    bytesRead: 20000,
    bytesWritten: 10000,
    syscalls: 5,
    steps: 1_000_000
  };
  const s1 = monitor.sample();
  assert.equal(s1.cpu.vm, 40);
  assert.equal(s1.cpu.tools, 10);
  assert.equal(s1.cpu.ui, 10);
  assert.equal(s1.cpu.longTask, 0);
  assert.equal(s1.cpu.percent, 60);
  assert.equal(s1.cpu.idle, 40);
  assert.equal(s1.throughput.instrPerSec, 2_000_000);
  assert.equal(s1.throughput.mips, 2);
  assert.equal(s1.throughput.compiledRatio, 90);
  assert.equal(s1.throughput.readsPerSec, 10000);
  assert.equal(s1.throughput.writesPerSec, 5000);
  assert.equal(s1.peaks.cpuPercent, 60);
  assert.equal(s1.peaks.mips, 2);

  // Idle window: CPU must decay to 0% while peaks remain recorded
  runState = "idle";
  now = 1000;
  const s2 = monitor.sample();
  assert.equal(s2.cpu.percent, 0);
  assert.equal(s2.cpu.idle, 100);
  assert.equal(s2.throughput.instrPerSec, 0);
  assert.equal(s2.peaks.cpuPercent, 60);
  assert.equal(s2.peaks.mips, 2);

  // Reset peaks clears peaks cleanly
  monitor.resetPeaks();
  assert.equal(monitor.snapshot().peaks.cpuPercent, 0);
  assert.equal(monitor.snapshot().peaks.mips, 0);

  // History ring stays bounded to historyLimit (10)
  for (let i = 0; i < 15; i += 1) {
    now += 500;
    monitor.sample();
  }
  assert.equal(monitor.snapshot().history.cpu.length, 10);

  // Pause state reflects immediately
  monitor.setPaused(true);
  assert.equal(monitor.isPaused(), true);
  assert.equal(monitor.snapshot().paused, true);
  monitor.setPaused(false);
  assert.equal(monitor.isPaused(), false);
});

test("htop module exposes accurate formatters and respects menu/UI wiring contracts", async () => {
  const ctx = await loadScripts(["assets/js/app-modules/19-htop.js"]);
  const htop = ctx.WebMarsModules.htop;
  assert.equal(htop.formatRate(0), "0");
  assert.equal(htop.formatRate(950), "950");
  assert.equal(htop.formatRate(2500), "2.5k");
  assert.equal(htop.formatRate(25000), "25k");
  assert.equal(htop.formatRate(3_400_000), "3.40M");
  assert.equal(htop.formatMips(0), "0 i/s");
  assert.equal(htop.formatMips(1500), "1.5 k/s");
  assert.equal(htop.formatMips(2_500_000), "2.50 MIPS");
  assert.equal(htop.formatBytes(512), "512 B");
  assert.equal(htop.formatBytes(2048), "2.0 KB");
  assert.equal(htop.formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(htop.formatMs(0.05), "<0.1 ms");
  assert.equal(htop.formatMs(12.34), "12.3 ms");
  assert.equal(htop.formatUptime(65_000), "01:05");
  assert.equal(htop.formatUptime(3_661_000), "1:01:01");

  const [menu, ui, runtime, core] = await Promise.all([
    readFile(resolve(projectRoot, "assets/js/app-modules/13-ui-menu-system.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/20-app-runtime.js"), "utf8"),
    readFile(resolve(projectRoot, "assets/js/app-modules/00-core.js"), "utf8")
  ]);

  assert.match(menu, /\{\s*label:\s*"HTOP",\s*command:\s*"helpHtop"\s*\}/);
  assert.match(ui, /id="benchmark-open-htop"/);
  assert.match(ui, /id="benchmark-mips"/);
  assert.match(ui, /id="benchmark-io"/);
  assert.match(ui, /id="benchmark-fps"/);
  assert.match(runtime, /createTaskMonitor/);
  assert.match(runtime, /window\.WebMarsTaskMonitor\s*=\s*taskMonitor/);
  assert.match(runtime, /helpHtop\(\)\s*\{\s*openHtop\(\);\s*\}/);
  assert.equal(/\b(wasm|hybrid)\b/i.test(core), false);
  assert.equal(/\b(wasm|hybrid)\b/i.test(runtime), false);
});

test("memory observers on MMIO leave non-MMIO accesses on the fast paged cache and still fire on MMIO", async () => {
  const engine = await createJavaScriptEngine();
  let mmioReads = 0;
  let mmioWrites = 0;
  const detach = engine.registerMemoryObserver({
    start: 0xffff0000,
    end: 0xffff000c,
    onRead() { mmioReads += 1; },
    onWrite() { mmioWrites += 1; }
  });

  const program = [
    ".data",
    "buf: .word 1, 2, 3, 4",
    ".text",
    ".globl main",
    "main:",
    "  la $t0, buf",
    "  lw $t1, 0($t0)",
    "  addiu $t1, $t1, 9",
    "  sw $t1, 0($t0)",
    "  li $t2, 0xffff0000",
    "  lbu $t3, 0($t2)",
    "  li $t4, 65",
    "  sb $t4, 12($t2)",
    "  li $v0, 10",
    "  syscall"
  ].join("\n");

  const assembled = engine.assemble(program, { sourceName: "mmio_fast_mem.asm" });
  assert.equal(assembled.ok, true);
  const slice = engine.runFastSlice(50, () => 0, 100);
  assert.ok(slice.executed >= 6);
  // Non-MMIO lw/sw populated the fast paged cache even with the TTY observer attached.
  assert.ok(engine.getPerfCounters().pagedCacheCount >= 1);
  // Execute the halting syscall to complete.
  engine.step();
  assert.equal(mmioReads, 1);
  assert.equal(mmioWrites, 1);
  detach();
  assert.equal(engine._memObsMin, 0xffffffff);
  assert.equal(engine._memObsMax, 0);
});

test("createTaskMonitor runs rAF only when a graphics subscriber is active and reports isActive()", async () => {
  let rafStarts = 0;
  let rafCancels = 0;
  let nextTimerId = 1;
  let nextRafId = 1;
  const ctx = await loadScripts(["assets/js/app-modules/19-runtime-benchmarks.js"], {
    setInterval: () => nextTimerId++,
    clearInterval: () => {},
    requestAnimationFrame: () => { rafStarts += 1; return nextRafId++; },
    cancelAnimationFrame: () => { rafCancels += 1; }
  });
  const monitor = ctx.WebMarsModules.runtimeBenchmarks.createTaskMonitor({
    getEngine: () => null,
    getRuntimeInfo: () => ({})
  });
  assert.equal(monitor.isActive(), false);
  const unsubMini = monitor.subscribe(() => {});
  assert.equal(monitor.isActive(), true);
  assert.equal(rafStarts, 0);
  const unsubHtop = monitor.subscribe(() => {}, { trackGraphics: true, includeHistory: true });
  assert.equal(monitor.isActive(), true);
  assert.equal(rafStarts, 1);
  unsubHtop();
  assert.equal(monitor.isActive(), true);
  assert.equal(rafCancels, 1);
  monitor.setPaused(true);
  assert.equal(monitor.isActive(), false);
  monitor.setPaused(false);
  unsubMini();
  assert.equal(monitor.isActive(), false);
});

test("TTY mouse drag fixes capture ordering, stale button release, and gated polling", async () => {
  const tty = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  assert.match(tty, /canvas\.setPointerCapture\(event\.pointerId\);[\s\S]{0,320}focusTerminalInput\(\)/);
  assert.match(tty, /releasePointerCapture\(event\.pointerId\)/);
  assert.match(tty, /event\.buttons === 0 && activeMousePointers\.has\(event\.pointerId\)/);
  assert.match(tty, /if \(syncDeviceRegisters\(\)\) scheduleStatusUpdate\(\);/);
});

test("HTOP pauses subscription when minimized or hidden and resumes when restored", async () => {
  const htopSrc = await readFile(resolve(projectRoot, "assets/js/app-modules/19-htop.js"), "utf8");
  assert.match(htopSrc, /new scope\.MutationObserver\([\s\S]*?isVisible\(\)[\s\S]*?ensureSubscribed\(\)[\s\S]*?stopSubscribed\(\)/);
  assert.match(htopSrc, /attributeFilter:\s*\["class"\]/);
});
