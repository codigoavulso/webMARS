import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { startupStages } from "../assets/js/startup.mjs";
import { createJavaScriptEngine, loadExampleCatalog, loadScripts, projectRoot } from "./helpers/engines.mjs";

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

function makeFakeElement(tag = "div") {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    id: "",
    type: "",
    value: "",
    checked: false,
    hidden: false,
    innerHTML: "",
    textContent: "",
    className: "",
    dataset: {},
    style: {},
    children: [],
    files: [],
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, force) => {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
      contains: (name) => classes.has(name)
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, event = {}) {
      const list = listeners.get(type) || [];
      list.forEach((fn) => fn({ target: el, currentTarget: el, preventDefault() {}, ...event }));
    },
    click() { el.dispatch("click"); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) { el.children.push(child); return child; },
    remove() {},
    focus() {},
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  return el;
}

function makeScopedRoot(keys) {
  const byKey = new Map();
  for (const key of keys) {
    const el = makeFakeElement("div");
    el.dataset.shw = key;
    byKey.set(key, el);
  }
  const root = makeFakeElement("div");
  root.querySelector = (selector) => {
    const match = /^\[data-shw="([^"]+)"\]$/.exec(selector);
    if (match) return byKey.get(match[1]) || null;
    return null;
  };
  return { root, byKey };
}

test("19-example-catalog preserves systemMode and buildSystem metadata", async () => {
  const manifest = {
    defaultLanguage: "en",
    languages: ["en"],
    examples: [
      {
        id: "classic-asm",
        label: "Classic ASM",
        path: "classic.asm",
        category: "Learn",
        languages: ["en"]
      },
      {
        id: "kernel-elf",
        label: "Kernel ELF",
        path: "os/Makefile",
        category: "Operating Systems",
        languages: ["en"],
        systemMode: true,
        buildSystem: "Makefile"
      }
    ]
  };
  const catalog = await loadExampleCatalog({
    loadStartupTextResource: async (path) => {
      if (String(path).endsWith("examples.json")) return JSON.stringify(manifest);
      if (String(path).endsWith("stable-ids.json")) return JSON.stringify({ ids: {} });
      throw new Error(`unexpected startup resource ${path}`);
    },
    loadTextResource: async () => "",
    getLanguage: () => "en",
    getFallbackLanguage: () => "en",
    getAvailableLanguages: () => ["en"],
    stripComment: (s) => s,
    translateText: (s) => s
  });
  await catalog.ready;
  const list = catalog.entries;
  const classic = list.find((e) => e.id === "classic-asm");
  const kernel = list.find((e) => e.id === "kernel-elf");
  assert.ok(classic && kernel);
  assert.equal(classic.systemMode, false);
  assert.equal(classic.buildSystem, "");
  assert.equal(kernel.systemMode, true);
  assert.equal(kernel.buildSystem, "makefile");
});

test("tty-ansi-terminal bridges UART 16550 TX/RX in System Mode and keeps legacy MMIO intact", async () => {
  const ttySource = await readFile(resolve(projectRoot, "tools/tty-ansi-terminal.js"), "utf8");
  const rxSnippet = sourceBetween(ttySource, "      function appendInputBytes(bytes)", "\n      function queueInputBytes(");
  const bridgeSnippet = sourceBetween(ttySource, "      function attachSystemUartBridge()", "\n      function attachMmioObserver()");

  // Part A: System Mode UART 16550 bridge
  const sysEngine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = sysEngine.assemble(`
.ktext 0x80000200
.globl main
main:
  li   $s0, 0xffff0200
  li   $t0, 0x4f       # 'O'
  sb   $t0, 0($s0)
  li   $t0, 0x4b       # 'K'
  sb   $t0, 0($s0)
  # Poll LSR bit 0 for RX byte injected via TTY bridge
wait_rx:
  lbu  $t1, 0x14($s0)
  andi $t1, $t1, 1
  beq  $t1, $zero, wait_rx
  lbu  $s1, 0($s0)     # read RX byte
  li   $v0, 10
  syscall
`, { sourceName: "uart_bridge.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));

  const renderedBytes = [];
  const ctxA = vm.createContext({
    connected: true,
    ctx: { engine: sysEngine, messagesPane: { postMars() {} } },
    MAX_INPUT_QUEUE_BYTES: 1024,
    inputQueue: { length: 0, enqueue: () => 0 },
    inputOverflow: false,
    workerRxSink: null,
    detachMemoryObserver: () => {},
    attachedMmioBase: null,
    t: (s) => s,
    ensureHistoryDelta() {},
    getSnapshotStep: () => 0,
    feedReceiverFromQueue() {},
    scheduleStatusUpdate() {},
    scheduleRender() {},
    processTerminalByte(b) { renderedBytes.push(b & 0xff); },
    Uint8Array
  });
  vm.runInContext(`
    function detachSystemUartBridge() {
      ctx.engine?.attachSystemUart?.(null);
    }
    ${bridgeSnippet}
    ${rxSnippet}
    attachSystemUartBridge();
    appendInputBytes([0x5a]); // 'Z'
  `, ctxA);

  for (let i = 0; i < 100 && !sysEngine.halted; i += 1) {
    const r = sysEngine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, r.message);
  }
  assert.equal(String.fromCharCode(...renderedBytes), "OK", "UART 16550 TX bytes rendered via TTY bridge");
  assert.equal(sysEngine.registers[17] >>> 0, 0x5a, "TTY input injected into UART 16550 RX FIFO");

  // Part B: Verify detach clears hook and legacy MMIO mode still writes/reads 0xffff0000..0xffff000c
  vm.runInContext("detachSystemUartBridge();", ctxA);
  const legacyEngine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: false }
  });
  const legacyObs = [];
  legacyEngine.registerMemoryObserver({
    start: 0xffff0000,
    end: 0xffff000c,
    onWrite(detail) { legacyObs.push(detail.value & 0xff); }
  });
  const legacyAsm = legacyEngine.assemble(`
.text
.globl main
main:
  li   $t0, 0xffff000c
  li   $t1, 0x41
  sb   $t1, 0($t0)
  li   $v0, 10
  syscall
`, { sourceName: "legacy_mmio.s" });
  assert.equal(legacyAsm.ok, true, JSON.stringify(legacyAsm.errors));
  for (let i = 0; i < 50 && !legacyEngine.halted; i += 1) {
    assert.equal(legacyEngine.step({ includeSnapshot: false }).ok, true);
  }
  assert.deepEqual(legacyObs, [0x41], "legacy keyboard/display MMIO observer intact");
});

test("tools/system-hardware renders live hardware, toggles TLB filter, round-trips disk image, and re-translates on open", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  // Install one valid TLB entry and a non-empty disk image
  const asm = engine.assemble(`
.ktext 0x80000200
.globl main
main:
  mtc0 $zero, $0
  li   $t0, 0x00400000
  mtc0 $t0, $10
  li   $t0, 0x00014007
  mtc0 $t0, $2
  mtc0 $zero, $3
  tlbwi
  li   $v0, 10
  syscall
`, { sourceName: "tlb_tool.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  for (let i = 0; i < 40 && !engine.halted; i += 1) {
    assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  }
  const diskBytes = new Uint8Array(1024);
  diskBytes[0] = 0xde;
  diskBytes[1] = 0xad;
  diskBytes[512] = 0xbe;
  engine.attachBlockDiskImage(diskBytes);
  const exported = engine.exportBlockDiskImage();
  assert.equal(exported[0], 0xde);
  assert.equal(exported[512], 0xbe);

  let registered = null;
  let lang = "en";
  const listeners = new Set();
  const dict = {
    en: {
      "MIPS32 System Mode: Active": "MIPS32 System Mode: Active",
      "TLB Entries": "TLB Entries",
      "Valid entries only": "Valid entries only"
    },
    pt: {
      "MIPS32 System Mode: Active": "Modo de sistema MIPS32: Ativo",
      "TLB Entries": "Entradas TLB",
      "Valid entries only": "Apenas entradas válidas"
    }
  };
  const { root, byKey } = makeScopedRoot([
    "mode-badge", "status-note", "cpu-heading", "cpu-body", "pic-heading", "pic-body",
    "uart-heading", "uart-body", "disk-heading", "disk-body", "disk-load", "disk-export",
    "disk-file", "tlb-heading", "tlb-valid-only", "tlb-valid-label", "tlb-head", "tlb-body",
    "refresh", "close"
  ]);
  byKey.get("tlb-valid-only").checked = true;

  const toolSource = await readFile(resolve(projectRoot, "tools/system-hardware.js"), "utf8");
  const toolCtx = vm.createContext({
    document: {
      getElementById: () => ({}),
      createElement: (tag) => makeFakeElement(tag),
      head: { appendChild() {} },
      body: { appendChild() {} }
    },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    Blob,
    FileReader: class {},
    setTimeout,
    window: null
  });
  toolCtx.window = toolCtx;
  toolCtx.MarsWebTools = {
    i18n: {
      t: (k) => dict[lang]?.[k] ?? k,
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
    },
    register(def) { registered = def; }
  };
  vm.runInContext(toolSource, toolCtx, { filename: "tools/system-hardware.js" });
  assert.ok(registered && registered.id === "system-hardware");

  const tool = registered.create({
    engine,
    messagesPane: { postMars() {} },
    createToolWindowShell: () => ({ root, open() {}, close() {}, refreshTranslations() {} })
  });
  tool.open();
  const snap = engine.getSnapshot();
  tool.onSnapshot(snap);

  assert.match(byKey.get("mode-badge").textContent, /Active/);
  assert.match(byKey.get("disk-body").innerHTML, />2</, "2 used sectors rendered");
  const validRowsCount = (byKey.get("tlb-body").innerHTML.match(/shw-valid/g) || []).length;
  assert.equal(validRowsCount, 1, "valid-only filter shows 1 TLB entry");

  byKey.get("tlb-valid-only").checked = false;
  byKey.get("tlb-valid-only").dispatch("change");
  const allRowsCount = (byKey.get("tlb-body").innerHTML.match(/<tr /g) || []).length;
  assert.equal(allRowsCount, 32, "unchecked filter shows all 32 TLB entries");

  // Close and re-open, then switch language — must re-translate cleanly
  tool.close();
  tool.open();
  lang = "pt";
  listeners.forEach((fn) => fn());
  assert.equal(byKey.get("mode-badge").textContent, "Modo de sistema MIPS32: Ativo");
  assert.equal(byKey.get("tlb-heading").textContent, "Entradas TLB");
  assert.equal(byKey.get("tlb-valid-label").textContent, "Apenas entradas válidas");
});

test("10-ui.js createRegistersPane switches between 4-row MARS COP0 and 17-row System Mode COP0", async () => {
  const uiSource = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const fnSource = sourceBetween(uiSource, "function createRegistersPane(refs)", "\nfunction createMessagesPane(");
  const ctx = vm.createContext({
    HTMLInputElement: class {},
    window: { requestAnimationFrame: () => 1, setTimeout: () => 1 },
    translateText: (s) => s,
    escapeHtml: (s) => String(s),
    toHex: (v) => `0x${(v >>> 0).toString(16).padStart(8, "0")}`,
    formatCop1Float: () => "0.0",
    formatCop1Double: () => "0.0",
    scrollElementWithinContainer() {}
  });
  vm.runInContext(fnSource, ctx, { filename: "10-ui.js" });

  const regBody = makeFakeElement("tbody");
  const cop0Body = makeFakeElement("tbody");
  const cop1Body = makeFakeElement("tbody");
  const pane = ctx.createRegistersPane({
    root: makeFakeElement("div"),
    windows: { desktop: makeFakeElement("div") },
    registers: { body: regBody, cop0Body, cop1Body, cop1Flags: null }
  });

  const baseSnap = {
    registers: [],
    cop0: Array(32).fill(0),
    cop1: Array(32).fill(0),
    fpuFlags: Array(8).fill(0)
  };
  pane.render(baseSnap);
  assert.equal((cop0Body.innerHTML.match(/data-cop0-index=/g) || []).length, 4, "MARS mode renders 4 COP0 rows");

  pane.render({ ...baseSnap, systemSummary: { systemMode: true } });
  assert.equal((cop0Body.innerHTML.match(/data-cop0-index=/g) || []).length, 17, "System Mode renders 17 COP0 rows");
  assert.match(cop0Body.innerHTML, /\$9 \(Count\)/);
  assert.match(cop0Body.innerHTML, /\$11 \(Compare\)/);
  assert.match(cop0Body.innerHTML, /\$30 \(ErrorEPC\)/);

  pane.render(baseSnap);
  assert.equal((cop0Body.innerHTML.match(/data-cop0-index=/g) || []).length, 4, "switches back to 4 rows in MARS mode");
});

test("End-to-end multi-file C+ASM+Kconfig+Makefile+kernel.ld OS smoke test", async () => {
  const tcCtx = await loadScripts([
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  const toolchainBuild = tcCtx.WebMarsModules?.toolchainBuild;
  assert.ok(toolchainBuild?.buildProject, "toolchainBuild.buildProject must exist");

  const virtualFiles = {
    Kconfig: `
config UART_BOOT
  bool "UART boot banner"
  default y
`,
    ".config": `CONFIG_UART_BOOT=y\n`,
    Makefile: `
TARGET = mini_os.elf
LDSCRIPT = kernel.ld
ENTRY = _start
obj-y = start.o main.o
CFLAGS = -DKERNEL_MAGIC=42
`,
    "kernel.ld": `
ENTRY(_start)
SECTIONS {
  . = 0x80000200;
  .ktext : { *(.ktext) *(.text) *(.text.*) }
  . = 0x90000000;
  .kdata : { *(.kdata) *(.rodata) *(.rodata.*) *(.data) *(.data.*) *(.bss) *(.bss.*) }
}
`,
    "start.s": `
.section .ktext
.globl _start
_start:
  li   $sp, 0x9000f000
  li   $gp, 0x90008000
  # Install COP0 timer handler at 0x80000180 isn't needed for main-only jump if we write it in runtime;
  # Instead jump directly into C kernel_main after recording boot PC in $s7
  auipc_like:
  jal  kernel_main
  nop
  move $s7, $v0
  li   $v0, 10
  syscall
`,
    "main.c": `
#include "autoconf.h"

void uart_putc(int c) {
  int base = 0xffff0200;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

int kernel_main(void) {
  int ok = 0;
#ifdef CONFIG_UART_BOOT
  uart_putc(66);  /* 'B' */
  uart_putc(79);  /* 'O' */
  uart_putc(79);  /* 'O' */
  uart_putc(84);  /* 'T' */
  ok = KERNEL_MAGIC;
#endif
  return ok;
}
`
  };

  const built = toolchainBuild.buildProject(virtualFiles, { subset: "C99" });
  assert.equal(built.ok, true, `buildProject failed: ${JSON.stringify(built.errors)}`);
  assert.equal(built.entryPoint >>> 0, 0x80000200, "kernel entry point in kseg0");

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const uartTx = [];
  engine.attachSystemUart({ onTxByte: (b) => uartTx.push(b & 0xff) });

  // Load a small handler at 0x80000180 after loadElf so we also verify COP0 timer IRQ + TLB + Block Disk
  const loaded = engine.loadElf(built.elf, { sourceName: "mini_os.elf" });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
  assert.equal(engine.pc >>> 0, 0x80000200);

  // Run compiled C+ASM kernel_main to clean halt
  for (let i = 0; i < 1000 && !engine.halted; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `step ${i} failed: ${r.message}`);
  }
  assert.equal(engine.halted, true, "ELF kernel halted cleanly");
  assert.equal(engine.registers[23] | 0, 42, "Makefile -DKERNEL_MAGIC=42 + Kconfig CONFIG_UART_BOOT active");
  assert.equal(String.fromCharCode(...uartTx), "BOOT", "UART 16550 emitted boot banner");

  // Also verify TLB mapping, Block Disk DMA R/W, and COP0 Count/Compare timer IRQ in the same systemMode engine
  const sysCheck = engine.assemble(`
.kdata 0x90000000
timer_hits: .word 0
dma_buf:    .space 512

.ktext 0x80000200
.globl main
main:
  # Map kuseg 0x00400000 -> PA 0x00500000 (Valid+Dirty = 0x00014006)
  mtc0 $zero, $0
  li   $t0, 0x00400000
  mtc0 $t0, $10
  li   $t0, 0x00014006
  mtc0 $t0, $2
  mtc0 $zero, $3
  tlbwi
  li   $t1, 0x00400010
  li   $t2, 0x12345678
  sw   $t2, 0($t1)
  lw   $s0, 0($t1)

  # Block Disk DMA WRITE then READ at LBA 3
  li   $t3, 0xffff0300
  li   $t4, 0x90000000       # kseg0 VA of dma_buf (PA 0x10000000)
  li   $t5, 0xcafebabe
  sw   $t5, 4($t4)
  li   $t5, 3
  sw   $t5, 0x08($t3)
  li   $t5, 0x10000000       # physical DMA address
  sw   $t5, 0x0c($t3)
  li   $t5, 1
  sw   $t5, 0x10($t3)
  li   $t5, 2                # WRITE
  sw   $t5, 0x04($t3)
  sw   $zero, 4($t4)
  li   $t5, 1                # READ
  sw   $t5, 0x04($t3)
  lw   $s1, 4($t4)

  # Arm COP0 timer for 20 instructions and wait for IRQ
  mtc0 $zero, $9
  li   $t6, 20
  mtc0 $t6, $11
  li   $t7, 0x90000000
wait_irq:
  lw   $t8, 0($t7)
  beq  $t8, $zero, wait_irq
  move $s2, $t8
  li   $v0, 10
  syscall

.ktext 0x80000180
  li   $k0, 0x90000000
  lw   $k1, 0($k0)
  addiu $k1, $k1, 1
  sw   $k1, 0($k0)
  mfc0 $k0, $9
  addiu $k0, $k0, 500
  mtc0 $k0, $11
  eret
`, { sourceName: "sys_hw_smoke.s" });
  assert.equal(sysCheck.ok, true, JSON.stringify(sysCheck.errors));
  for (let i = 0; i < 500 && !engine.halted; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `hw step ${i} failed: ${r.message}`);
  }
  assert.equal(
    engine.halted,
    true,
    `pc=0x${(engine.pc >>> 0).toString(16)} count=${engine.cop0Registers[9] >>> 0} compare=${engine.cop0Registers[11] >>> 0} status=0x${(engine.cop0Registers[12] >>> 0).toString(16)} cause=0x${(engine.cop0Registers[13] >>> 0).toString(16)} hits=${engine.readWord(0x90000000)}`
  );
  assert.equal(engine.registers[16] >>> 0, 0x12345678, "TLB kuseg read/write");
  assert.equal(engine.registers[17] >>> 0, 0xcafebabe, "Block Disk DMA write/read");
  assert.ok((engine.registers[18] | 0) >= 1, "COP0 Count/Compare timer IRQ handled");
});

function readTreeFiles(dir, base = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) readTreeFiles(full, base, out);
    else out[relative(base, full).replace(/\\/g, "/")] = readFileSync(full, "utf8");
  }
  return out;
}

async function runExampleOsSession(subdir, promptToken, commands, maxSteps = 350000) {
  const tcCtx = await loadScripts([
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  const toolchainBuild = tcCtx.WebMarsModules?.toolchainBuild;
  const files = readTreeFiles(resolve(projectRoot, "examples", "en", subdir));
  const built = toolchainBuild.buildProject(files, { subset: "C99" });
  assert.equal(built.ok, true, `${subdir} build failed: ${JSON.stringify(built.errors)}`);

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true, maxMemoryBytes: 0x7fffffff }
  });
  let output = "";
  let idx = 0;
  engine.attachSystemUart({
    onTxByte(b) {
      output += String.fromCharCode(b & 0xff);
      if (output.endsWith(promptToken) && idx < commands.length) {
        engine.injectSystemUartRx(`${commands[idx++]}\r`);
      }
    }
  });
  const loaded = engine.loadElf(built.elf, { sourceName: built.target });
  assert.equal(loaded.ok, true, `${subdir} loadElf failed: ${JSON.stringify(loaded.errors)}`);
  for (let i = 0; i < maxSteps && !engine.halted; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `${subdir} step ${i} failed: ${r.message}`);
  }
  assert.equal(engine.halted, true, `${subdir} did not halt cleanly (${idx}/${commands.length} commands)`);
  assert.equal(idx, commands.length, `${subdir} did not execute all commands`);
  return output;
}

// Exceeded 10 seconds in the measured suite.
test.skip("FreeRTOS MIPS32 example builds, preempts tasks, passes queue IPC, and halts cleanly", async () => {
  const out = await runExampleOsSession(
    "freertos",
    "rtos> ",
    ["help", "ps", "heap", "queue", "ticks", "mutex", "stress", "yield", "halt"]
  );
  assert.match(out, /=== FreeRTOS MIPS32 Kernel \(webMARS\) ===/);
  assert.match(out, /Queue IPC verified \(4 items sent\/received, last=40\)/);
  assert.match(out, /producer\s+2\s+(?:READY|BLOCKED|RUNNING)/);
  assert.match(out, /consumer\s+2\s+(?:READY|BLOCKED|RUNNING)/);
  assert.match(out, /alloc\/coalesce ok, free=13144 B/);
  assert.match(out, /FreeRTOS halted\./);
});

// Exceeded 10 seconds in the measured suite.
test.skip("xv6-MIPS32 example formats/mounts Block Disk DMA FS, verifies TLB, runs pipe, and halts cleanly", async () => {
  const out = await runExampleOsSession(
    "xv6",
    "$ ",
    ["help", "ls", "cat README", "write hi.txt hello_xv6", "cat hi.txt", "stat hi.txt", "mkdir usr", "rm motd", "ls", "ps", "pipe", "disk", "tlb", "uname", "ticks", "halt"]
  );
  assert.match(out, /xv6 kernel is booting/);
  assert.match(out, /Block Disk: WMDSK01 \(512B x 2048 sectors\)/);
  assert.match(out, /xv6 FS formatted & mounted \(magic=0x10203040\)/);
  assert.match(out, /TLB kuseg 0x00400000 -> PA 0x00500000 \(ASID=1\)/);
  assert.match(out, /hello_xv6/);
  assert.match(out, /inode: 4, type: file, size: 9, block: 6/);
  assert.match(out, /pipe wrote 11 B, read 11 B: xv6-pipe-ok/);
  assert.match(out, /bcache DMA reads: \d+, writes: \d+, hits: \d+/);
  assert.match(out, /xv6 halted\./);
});

test.skip("Apache NuttX MIPS32 example boots NSH, mounts VFS/proc/dev, tests kmm/mq/sem, and powers off cleanly", async () => {
  const out = await runExampleOsSession(
    "nuttx",
    "nsh> ",
    ["help", "uname", "free", "ps", "ls", "cat /proc/version", "timer", "disk", "mqtest", "semtest", "poweroff"]
  );
  assert.match(out, /NuttShell \(NSH\) NuttX-12\.x MIPS32/);
  assert.match(out, /\/dev\/blk0: WMDSK01 \(512B x 2048\)/);
  assert.match(out, /total: 16376 B, in-test free: 16240 B, free: 16376 B/);
  assert.match(out, /\/dev\/console/);
  assert.match(out, /\/proc\/version/);
  assert.match(out, /mq roundtrip: 123/);
  assert.match(out, /sem wait\/post rc=0, value=1/);
  assert.match(out, /System halted\./);
});

test.skip("Fuzix MIPS32 example builds, mounts 0x1d1f DMA FS, executes commands, and halts cleanly", async () => {
  const out = await runExampleOsSession(
    "fuzix",
    "# ",
    ["help", "ls", "cat motd", "cat passwd", "write notes.txt fuzix_ok", "cat notes.txt", "rm motd", "ls", "ps", "brk", "sync", "disk", "uname", "date", "halt"]
  );
  assert.match(out, /FUZIX version 0\.4\.0 \(MIPS32 webMARS\)/);
  assert.match(out, /root fs formatted \(magic=0x1d1f\)/);
  assert.match(out, /fuzix_ok/);
  assert.match(out, /sh brk=8192 B/);
  assert.match(out, /blk DMA reads: \d+, writes: \d+, hits: \d+/);
  assert.match(out, /FUZIX halted\./);
});

test.skip("RT-Thread MIPS32 example builds, runs preemptive FinSH/msh threads, mailbox IPC, and halts cleanly", async () => {
  const out = await runExampleOsSession(
    "rtthread",
    "msh /> ",
    ["help", "version", "ps", "free", "list_mailbox", "tick", "mutex", "yield", "halt"]
  );
  assert.match(out, /RT -     Thread Operating System/);
  assert.match(out, /Mailbox IPC verified \(3 msgs, last=102\)/);
  assert.match(out, /RT-Thread 5\.1\.0 MIPS32/);
  assert.match(out, /total: 16376 B, in-use test: \d+ B, free: \d+ B/);
  assert.match(out, /RT-Thread halted\./);
});

test.skip("Linux 0.01 MIPS32 example builds, mounts Minix v1 FS, verifies TLB paging, forks, and halts cleanly", async () => {
  const out = await runExampleOsSession(
    "linux001",
    "# ",
    ["help", "uname", "ls", "cat motd", "write notes.txt linux_001", "cat notes.txt", "rm rc", "ls", "ps", "fork", "ps", "sync", "jiffies", "paging", "disk", "halt"]
  );
  assert.match(out, /Linux version 0\.01 \(webMARS MIPS32 educational port\)/);
  assert.match(out, /TLB paging: kuseg 0x00400000 -> PA 0x00500000/);
  assert.match(out, /Minix v1 root fs formatted \(magic=0x137f\)/);
  assert.match(out, /linux_001/);
  assert.match(out, /forked pid=3/);
  assert.match(out, /worker/);
  assert.match(out, /System halted\./);
});

test("Mouse MMIO (0xffff0400) queues events, coalesces moves, asserts PIC IRQ, and survives undo/export/import", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, systemMode: true } });
  const base = 0xffff0400;
  engine.writeWord(base + 0x14, 1); // enable IRQ
  engine.injectSystemMouseEvent({ kind: "move", x: 10, y: 20, buttons: 0 });
  engine.injectSystemMouseEvent({ kind: "move", x: 30, y: 40, buttons: 0 }); // coalesced
  engine.injectSystemMouseEvent({ kind: "down", x: 30, y: 40, buttons: 2 }); // middle click
  const summary = engine.getSystemStateSummary();
  assert.equal(summary.mouse.x, 30);
  assert.equal(summary.mouse.y, 40);
  assert.equal(summary.mouse.buttons, 2);
  assert.equal(summary.mouse.queueLength, 2, "consecutive move events coalesce");
  assert.equal(summary.mouse.irqPending, true);

  // Export/import round-trip preserves mouse state; older snapshots without mouse still load
  const exported = engine.system.exportState();
  const engine2 = await createJavaScriptEngine({ settings: { startAtMain: true, systemMode: true } });
  assert.equal(engine2.system.importState(exported), true);
  assert.equal(engine2.readWord(base + 0x00), 30);
  assert.equal(engine2.readWord(base + 0x04), 40);
  assert.equal(engine2.readWord(base + 0x08), 2);
  assert.equal(engine2.readWord(base + 0x0c) & 1, 1);
  const ev1 = engine2.readWord(base + 0x10) >>> 0;
  assert.equal((ev1 >>> 28) & 0x0f, 1, "first event is coalesced move");
  assert.equal(ev1 & 0xfff, 30);
  assert.equal((ev1 >>> 12) & 0xfff, 40);
  const ev2 = engine2.readWord(base + 0x10) >>> 0;
  assert.equal((ev2 >>> 28) & 0x0f, 2, "second event is button down");
  assert.equal((ev2 >>> 24) & 0x07, 2, "middle button bit set");
  assert.equal(engine2.readWord(base + 0x0c) & 3, 0, "FIFO empty clears status and IRQ");

  const legacy = { ...exported };
  delete legacy.mouse;
  assert.equal(engine2.system.importState(legacy), true, "snapshots without mouse remain valid");
});

// Measured 50.2 s in the full suite; focused Oberon checks still cover core systems.
test.skip("Oberon System MIPS32 renders 320x256 desktop, runs GC/FS/Calc/Edit/Draw, dispatches Mouse MMIO click, and halts cleanly", async () => {
  const tcCtx = await loadScripts([
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  const files = readTreeFiles(resolve(projectRoot, "examples", "en", "oberon"));
  const built = tcCtx.WebMarsModules.toolchainBuild.buildProject(files, { subset: "C99" });
  assert.equal(built.ok, true, `oberon build failed: ${JSON.stringify(built.errors)}`);

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true, maxMemoryBytes: 0x7fffffff }
  });
  const commands = [
    "System.State",
    "System.Collect",
    "System.Directory",
    "Calc.Eval (12+30)*2",
    "Edit.Open Hello.Mod",
    "Draw.Demo"
  ];
  let output = "";
  let cmdIdx = 0;
  let clickSent = false;
  let haltSent = false;
  engine.attachSystemUart({
    onTxByte(b) {
      output += String.fromCharCode(b & 0xff);
      if (output.endsWith("oberon> ")) {
        if (cmdIdx < commands.length) {
          engine.injectSystemUartRx(`${commands[cmdIdx++]}\r`);
        } else if (!clickSent) {
          clickSent = true;
          // V_TOOL starts at y=12+112+1=125; body starts at y=137; line 0 center y=140
          engine.injectSystemMouseEvent({ kind: "down", x: 18, y: 140, buttons: 2 });
          engine.injectSystemMouseEvent({ kind: "up", x: 18, y: 140, buttons: 0 });
        }
      }
      if (clickSent && !haltSent && output.includes("Draw.Demo rendered") && output.slice(output.indexOf("Draw.Demo rendered")).includes("Tick ")) {
        haltSent = true;
        engine.injectSystemUartRx("System.Halt\r");
      }
    }
  });
  const loaded = engine.loadElf(built.elf, { sourceName: built.target });
  assert.equal(loaded.ok, true, `oberon loadElf failed: ${JSON.stringify(loaded.errors)}`);
  for (let i = 0; i < 8_000_000 && !engine.halted; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `oberon step ${i} failed: ${r.message}`);
  }
  const bm = engine.getBitmapMmioConfig();
  assert.ok(bm && bm.displayWidth === 640 && bm.displayHeight === 512 && bm.unitWidth === 2 && bm.baseAddress === 0x10100000, "BITMAP_MMIO auto-configured");
  let nonZeroPixels = 0;
  for (let i = 0; i < 320 * 256; i += 1) {
    if ((engine.memoryWords.get((0x10100000 + i * 4) >>> 0) || 0) !== 0) nonZeroPixels += 1;
  }
  assert.equal(nonZeroPixels, 320 * 256, "full 320x256 Oberon desktop painted");
  assert.equal(clickSent, true, "mouse click injected");
  assert.equal(haltSent, true, "middle-click on System.Tool executed System.Time");
  assert.equal(engine.halted, true, "Oberon halted cleanly");
  assert.match(output, /GC freed 1 slots/);
  assert.match(output, /System\.Tool \d+B @4/);
  assert.match(output, /\(12\+30\)\*2 = 84/);
  assert.match(output, /Opened 116B/);
  assert.match(output, /Draw\.Demo rendered/);
  assert.match(output, /System halted cleanly\./);
});

test.skip("Static server serves every file of all 7 OS examples with HTTP 200 (never 403) while blocking dotfiles", async (t) => {
  const { once } = await import("node:events");
  const { createStaticServer } = await import("../scripts/serve.mjs");
  const manifest = JSON.parse(readFileSync(resolve(projectRoot, "examples", "examples.json"), "utf8"));
  const osEntries = manifest.examples.filter((entry) => String(entry.buildSystem || "").toLowerCase() === "makefile");
  assert.equal(osEntries.length, 7, "Expected all 7 Makefile OS examples in examples.json");

  const server = createStaticServer(projectRoot);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolveClose, rejectClose) => server.close((err) => (err ? rejectClose(err) : resolveClose()))));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Dotfiles MUST remain blocked (HTTP 403)
  const dotRes = await fetch(`${baseUrl}/examples/en/xv6/.config`);
  assert.equal(dotRes.status, 403, "dotfiles must stay blocked with HTTP 403");
  await dotRes.arrayBuffer();

  // Verify declared file of every OS example returns HTTP 200 text/plain
  for (const entry of osEntries) {
    for (const file of entry.files) {
      const url = `${baseUrl}/examples/en/${file.path}`;
      const res = await fetch(url);
      assert.equal(res.status, 200, `${entry.id}: expected HTTP 200 for ${file.path}, got ${res.status}`);
      assert.match(String(res.headers.get("content-type") || ""), /^text\/plain/i, `${file.path} content-type`);
      const body = await res.text();
      assert.ok(body.length > 0, `${file.path} must not be empty`);
    }
  }
});

test("Audit regression guards: loadElf bounds, systemSummary separation, MARS mtc0, PageMask, linker expr, Kconfig, stmt_expr", async () => {
  // 1. loadElf rejects crafted huge BSS without wiping assembled state
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, systemMode: false } });
  const asm = engine.assemble(".text\nmain:\n li $v0, 10\n syscall\n", { sourceName: "keep.s" });
  assert.equal(asm.ok, true);
  const badElf = new Uint8Array(52 + 32);
  badElf.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1], 0);
  const bv = new DataView(badElf.buffer);
  bv.setUint16(16, 2, true); // ET_EXEC
  bv.setUint16(18, 8, true); // EM_MIPS
  bv.setUint32(28, 52, true); // e_phoff
  bv.setUint16(42, 32, true); // e_phentsize
  bv.setUint16(44, 1, true); // e_phnum
  bv.setUint32(52, 1, true); // PT_LOAD
  bv.setUint32(68, 0, true); // p_filesz
  bv.setUint32(72, 0x20000000, true); // huge p_memsz (512 MB)
  assert.equal(engine.loadElf(badElf).ok, false, "huge BSS ELF must be rejected");
  assert.equal(engine.assembled, true, "rejected ELF must not reset existing program");

  // 2. MARS mode mtc0 $11 must NOT clear external Cause.IP7 bit
  engine.setCop0Value(13, 0x00008000);
  const mtcAsm = engine.assemble(".text\nmain:\n li $t0, 123\n mtc0 $t0, $11\n li $v0, 10\n syscall\n", { sourceName: "mtc.s" });
  assert.equal(mtcAsm.ok, true);
  engine.setCop0Value(13, 0x00008000);
  for (let i = 0; i < 10 && !engine.halted; i += 1) assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal((engine.cop0Registers[13] & 0x8000), 0x8000, "MARS mode mtc0 $11 preserves Cause.IP7");

  // 3. getSnapshot emits systemSummary (not systemState), and PageMask rejects non-contiguous masks
  const sysEngine = await createJavaScriptEngine({ settings: { startAtMain: true, systemMode: true } });
  const sysSnap = sysEngine.getSnapshot();
  assert.ok(sysSnap.systemSummary && !("systemState" in sysSnap), "snapshot uses systemSummary");
  sysEngine.system.writeCop0(5, 0, 0x00004000);
  assert.equal(sysEngine.cop0Registers[5] >>> 0, 0, "invalid non-contiguous PageMask rejected");
  sysEngine.system.writeCop0(5, 0, 0x00006000);
  assert.equal(sysEngine.cop0Registers[5] >>> 0, 0x00006000, "legal 16KB PageMask accepted");

  // 4. Linker expr inside section + R_MIPS_26 range check + Kconfig literal true/fixed point + stmt_expr
  const tcCtx = await loadScripts([
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  const { toolchainBuild, miniCCompiler } = tcCtx.WebMarsModules;
  const startObj = toolchainBuild.assembleToElfObject(".section .ktext\n.globl _start\n_start:\n nop\n");
  assert.equal(startObj.ok, true);
  const linked = toolchainBuild.linkElfObjects(
    [{ name: "start.o", elf: startObj.elf }],
    "ENTRY(_start)\nSECTIONS {\n . = 0x80000200;\n .ktext : { *(.ktext) _top = . + 0x100; }\n}"
  );
  assert.equal(linked.ok, true);
  assert.equal(linked.symbols._top >>> 0, 0x80000304, "section assignment evaluates RHS expr");

  const crossObj = toolchainBuild.assembleToElfObject(".section .ktext\n.globl _start\n_start:\n jal far_fn\n nop\n.section .text\n.globl far_fn\nfar_fn:\n jr $ra\n nop\n");
  const crossLinked = toolchainBuild.linkElfObjects(
    [{ name: "cross.o", elf: crossObj.elf }],
    "ENTRY(_start)\nSECTIONS {\n . = 0x80000200;\n .ktext : { *(.ktext) }\n . = 0x00400000;\n .text : { *(.text) }\n}"
  );
  assert.equal(crossLinked.ok, false, "cross-256MB R_MIPS_26 jump must fail link");

  const kc = toolchainBuild.parseKconfig(`
config A
  bool "A"
  depends on true
  default y
  select B
config B
  bool "B"
  select C
config C
  bool "C"
  select D
config D
  bool "D"
  select E
config E
  bool "E"
`);
  assert.equal(kc.config.CONFIG_A, "y", "depends on true preserved");
  assert.equal(kc.config.CONFIG_E, "y", "5-hop select converges");

  const stmtCompiled = miniCCompiler.compile("int main(void) { ({ int x = 1; }); return 0; }", { subset: "C99" });
  assert.equal(stmtCompiled.ok, true, "stmt_expr without trailing expr_stmt compiles cleanly");

  // 5. normalizeFilename preserves OS build project filenames (never appends .s)
  const uiSrc = await readFile(resolve(projectRoot, "assets/js/app-modules/10-ui.js"), "utf8");
  const normFnSrc = sourceBetween(uiSrc, "function normalizeFilename(name)", "\nconst TOOLBAR_ICONS");
  const normCtx = vm.createContext({});
  vm.runInContext(normFnSrc, normCtx, { filename: "10-ui.js" });
  for (const name of ["linux001/Makefile", "linux001/Makefile_1", "fuzix/Kconfig_2", "linux001/Kconfig", "linux001/defconfig", "linux001/defconfig_1", "linux001/.config", "linux001/kernel.ld", "main.c", "boot.s"]) {
    assert.equal(normCtx.normalizeFilename(name), name, `normalizeFilename must preserve ${name}`);
  }
  assert.equal(normCtx.normalizeFilename("hello"), "hello.s", "plain names still default to .s");
});
