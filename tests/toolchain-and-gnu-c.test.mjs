import assert from "node:assert/strict";
import test from "node:test";
import { startupStages } from "../assets/js/startup.mjs";
import { createJavaScriptEngine, loadScripts } from "./helpers/engines.mjs";

async function loadToolchain() {
  const ctx = await loadScripts([
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/17-mini-c-interface.js",
    ...startupStages.compiler.sources
  ], { console });
  return {
    compiler: ctx.WebMarsModules?.miniCCompiler || ctx.MiniCCompiler,
    toolchain: ctx.WebMarsModules?.toolchainBuild
  };
}

function runSteps(engine, maxSteps = 5000) {
  for (let i = 0; i < maxSteps; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `step ${i} failed: ${r.message}`);
    if (r.done || r.haltReason) return i + 1;
  }
  assert.fail(`did not halt within ${maxSteps} steps (pc=0x${(engine.pc >>> 0).toString(16)})`);
}

function runAsmProgram(engine, asm) {
  const res = engine.assemble(asm, { sourceName: "prog.s" });
  assert.equal(res.ok, true, `asm failed: ${JSON.stringify(res.errors)}\n${asm}`);
  runSteps(engine, 5000);
}

test("Inline assembly (__asm__ volatile) reads COP0 PRId and supports +r / =r / r / i operands", async () => {
  const { compiler } = await loadToolchain();
  const cSource = `
int main(void) {
  unsigned int prid = 0;
  int x = 10;
  int y = 0;
  __asm__ volatile ("mfc0 %0, $15, 0" : "=r"(prid));
  __asm__ volatile ("addiu %0, %1, %2" : "=r"(y) : "r"(x), "i"(32));
  __asm__ volatile ("addiu %0, %0, 5" : "+r"(x));
  print_int((int)prid);
  print_char(10);
  print_int(y);
  print_char(10);
  print_int(x);
  return 0;
}
`;
  const compiled = compiler.compile(cSource, { subset: "C99" });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, systemMode: true } });
  // Run in non-MMU mode with COP0 bank active (cop0TimerEnabled activates PRId in reset)
  const engineNoMmu = await createJavaScriptEngine({ settings: { startAtMain: true, cop0TimerEnabled: true } });
  const asmRes = engineNoMmu.assemble(compiled.asm, { sourceName: "inline.s" });
  assert.equal(asmRes.ok, true, JSON.stringify(asmRes.errors));
  let output = "";
  for (let i = 0; i < 1000 && !engineNoMmu.halted; i += 1) {
    const r = engineNoMmu.step({ includeSnapshot: false });
    assert.equal(r.ok, true, r.message);
    if (r.runIo) output += r.message;
  }
  assert.equal(output, `${0x00018000}\n42\n15`);
  void engine;
});

test("GCC __attribute__((packed, aligned, section, naked, weak)) and GNU C extensions", async () => {
  const { compiler } = await loadToolchain();
  const cSource = `
struct __attribute__((packed)) Packet {
  char tag;
  int payload;
  short crc;
};

int __attribute__((aligned(16))) aligned_buf[4];

int main(void) {
  int sz = sizeof(struct Packet);
  int bin = 0b10100101;
  int expr = ({ int a = 3; int b = 4; a * b + 1; });
  typeof(bin) copy = expr;
  int clz = __builtin_clz(1);
  int ctz = __builtin_ctz(16);
  unsigned int swp = __builtin_bswap32(0x12345678u);
  int exp = __builtin_expect(copy, 13);
  __sync_synchronize();
  print_int(sz);
  print_char(32);
  print_int(bin);
  print_char(32);
  print_int(exp);
  print_char(32);
  print_int(clz);
  print_char(32);
  print_int(ctz);
  print_char(32);
  print_hex((int)swp);
  return 0;
}
`;
  const compiled = compiler.compile(cSource, { subset: "C99" });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));

  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const asmRes = engine.assemble(compiled.asm, { sourceName: "gnu.s" });
  assert.equal(asmRes.ok, true, JSON.stringify(asmRes.errors));
  let output = "";
  for (let i = 0; i < 2000 && !engine.halted; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, r.message);
    if (r.runIo) output += r.message;
  }
  assert.equal(output, "7 165 13 31 4 0x78563412");

  // Verify C0 still rejects GNU inline asm
  const c0Reject = compiler.compile(`int main(void) { __asm__("nop"); return 0; }`, { subset: "C0-S4" });
  assert.equal(c0Reject.ok, false, "C0 profile must still reject inline asm");
});

test("ELF32-MIPS relocatable objects + .ld linker script + weak override + engine.loadElf()", async () => {
  const { compiler, toolchain } = await loadToolchain();

  const bootS = `
.section .ktext
.globl _start
_start:
  li   $sp, 0x90004000
  jal  kmain
  move $s7, $v0
  li   $v0, 10
  syscall
`;
  const utilC = `
int helper_add(int a, int b) {
  return a + b;
}

int __attribute__((weak)) board_hook(void) {
  return 100;
}
`;
  const kmainC = `
extern int helper_add(int a, int b);

int board_hook(void) {
  return 77;
}

int kmain(void) {
  unsigned int prid = 0;
  __asm__ volatile ("mfc0 %0, $15, 0" : "=r"(prid));
  int sum = helper_add(board_hook(), 23);
  if (prid == 0x00018000u) return sum + 1;
  return sum;
}
`;
  const linkerLd = `
ENTRY(_start)
MEMORY {
  KTEXT (rx) : ORIGIN = 0x80000200, LENGTH = 64K
  KDATA (rw) : ORIGIN = 0x90000000, LENGTH = 64K
}
SECTIONS {
  .ktext 0x80000200 : { *(.ktext) *(.text) *(.text.*) } > KTEXT
  .kdata 0x90000000 : {
    *(.rodata*)
    *(.data*)
    _bss_start = .;
    *(.bss*)
    PROVIDE(_ebss = .);
  } > KDATA
}
`;

  const oBoot = toolchain.assembleToElfObject(bootS, { sourceName: "boot.o" });
  assert.equal(oBoot.ok, true, JSON.stringify(oBoot.errors));
  const cUtil = compiler.compile(utilC, { sourceName: "util.c", subset: "C99", objectUnit: true });
  assert.equal(cUtil.ok, true, JSON.stringify(cUtil.errors));
  const oUtil = toolchain.assembleToElfObject(cUtil.asm, { sourceName: "util.o" });
  assert.equal(oUtil.ok, true, JSON.stringify(oUtil.errors));
  const cMain = compiler.compile(kmainC, { sourceName: "kmain.c", subset: "C99", objectUnit: true });
  assert.equal(cMain.ok, true, JSON.stringify(cMain.errors));
  const oMain = toolchain.assembleToElfObject(cMain.asm, { sourceName: "kmain.o" });
  assert.equal(oMain.ok, true, JSON.stringify(oMain.errors));

  // Verify real ELF32 ET_REL header
  const parsedRel = toolchain.parseElf32(oMain.elf);
  assert.equal(parsedRel.ok, true);
  assert.equal(parsedRel.header.type, toolchain.ET_REL);
  assert.equal(parsedRel.header.machine, toolchain.EM_MIPS);
  assert.ok(parsedRel.relocations.length > 0, "kmain.o contains ELF relocations");

  const linked = toolchain.linkElfObjects([oBoot, oUtil, oMain], linkerLd);
  assert.equal(linked.ok, true, JSON.stringify(linked.errors));
  assert.equal(linked.entryPoint >>> 0, 0x80000200);
  assert.ok(linked.symbols._ebss >= 0x90000000, "linker script symbol _ebss defined");

  const parsedExec = toolchain.parseElf32(linked.elf);
  assert.equal(parsedExec.ok, true);
  assert.equal(parsedExec.header.type, toolchain.ET_EXEC);

  // Load directly into systemMode engine (MMU + kseg0 active!)
  const engine = await createJavaScriptEngine({ settings: { systemMode: true } });
  const loaded = engine.loadElf(linked.elf, { sourceName: "kernel.elf" });
  assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
  assert.equal(loaded.entryPoint >>> 0, 0x80000200);
  runSteps(engine, 2000);
  // board_hook (strong=77) + 23 = 100, +1 because PRId == 0x00018000 -> 101
  assert.equal(engine.registers[23] | 0, 101, "$s7 received exact kmain return value");

  // Duplicate strong symbol must fail cleanly
  const dup = toolchain.linkElfObjects([
    toolchain.assembleToElfObject(`.text\n.globl foo\nfoo: jr $ra\n`, { sourceName: "a.o" }),
    toolchain.assembleToElfObject(`.text\n.globl foo\nfoo: jr $ra\n`, { sourceName: "b.o" })
  ]);
  assert.equal(dup.ok, false);
  assert.match(dup.errors[0].message, /Duplicate strong symbol/);

  // Undefined symbol must fail cleanly
  const undef = toolchain.linkElfObjects([
    toolchain.assembleToElfObject(`.text\n.globl _start\n_start: jal missing_sym\n`, { sourceName: "u.o" })
  ]);
  assert.equal(undef.ok, false);
  assert.match(undef.errors[0].message, /Undefined symbol 'missing_sym'/);
});

test("Kconfig + Makefile buildProject() compiles, links, and executes configurable kernel", async () => {
  const { toolchain } = await loadToolchain();
  const virtualFiles = {
    "Kconfig": `
config EXTRA_MODULE
  bool "Enable extra module"
  default n
  select HAS_MATH

config HAS_MATH
  bool "Math support"
  default n

config TIMER_HZ
  int "Tick rate"
  default 100
`,
    ".config": `
CONFIG_EXTRA_MODULE=y
CONFIG_TIMER_HZ=250
`,
    "Makefile": `
TARGET = demo.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -DVERSION=2 -Iinclude
obj-y = boot.o main.o
obj-$(CONFIG_EXTRA_MODULE) += extra.o
`,
    "kernel.ld": `
ENTRY(_start)
SECTIONS {
  . = 0x80000200;
  .ktext : { *(.ktext) *(.text) }
  . = 0x90000000;
  .kdata : { *(.data) *(.rodata) *(.bss) }
}
`,
    "boot.s": `
.section .ktext
.globl _start
_start:
  li  $sp, 0x90004000
  jal kmain
  move $s7, $v0
  li  $v0, 10
  syscall
`,
    "extra.c": `
int extra_value(void) {
  return 40;
}
`,
    "main.c": `
#include "autoconf.h"
extern int extra_value(void);
int kmain(void) {
  return CONFIG_TIMER_HZ + extra_value() + VERSION;
}
`
  };

  const build = toolchain.buildProject(virtualFiles);
  assert.equal(build.ok, true, JSON.stringify(build.errors, null, 2));
  assert.equal(build.config.CONFIG_HAS_MATH, "y", "Kconfig select propagated");
  assert.equal(build.config.CONFIG_TIMER_HZ, "250");
  assert.match(build.autoconfHeader, /#define CONFIG_EXTRA_MODULE 1/);

  const engine = await createJavaScriptEngine({ settings: { systemMode: true } });
  const loaded = engine.loadElf(build.elf, { sourceName: build.target });
  assert.equal(loaded.ok, true);
  runSteps(engine, 2000);
  // 250 + 40 + 2 = 292
  assert.equal(engine.registers[23] | 0, 292);
});
