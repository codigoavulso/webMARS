import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

function readWordAt(engine, label) {
  const entry = engine.getSnapshot().labels.find((row) => row.label === label);
  assert.ok(entry, `missing label ${label}`);
  return engine.readWord(entry.address) | 0;
}

function readPhysicalWord(engine, addr) {
  const b0 = engine.readPhysicalByte(addr);
  const b1 = engine.readPhysicalByte(addr + 1);
  const b2 = engine.readPhysicalByte(addr + 2);
  const b3 = engine.readPhysicalByte(addr + 3);
  return ((b3 << 24) | (b2 << 16) | (b1 << 8) | b0) | 0;
}

function runSteps(engine, maxSteps = 5000) {
  for (let i = 0; i < maxSteps; i += 1) {
    const r = engine.step({ includeSnapshot: false });
    assert.equal(r.ok, true, `step ${i} failed: ${r.message}`);
    if (r.done || r.haltReason) return i + 1;
  }
  assert.fail(`did not halt within ${maxSteps} steps (pc=0x${(engine.pc >>> 0).toString(16)})`);
}

test("COP0 Count/Compare timer fires periodic IP7 interrupts and supports backstep", async () => {
  const src = `
.data
hits: .word 0
.text
.globl main
main:
  mtc0 $zero, $9          # Count = 0
  li   $t0, 20
  mtc0 $t0, $11           # Compare = 20 (arms timer)
  li   $t1, 0
spin:
  addi $t1, $t1, 1
  la   $t2, hits
  lw   $t3, 0($t2)
  blt  $t3, 3, spin
  li   $v0, 10
  syscall

.ktext 0x80000180
  la   $k0, hits
  lw   $k1, 0($k0)
  addiu $k1, $k1, 1
  sw   $k1, 0($k0)
  mfc0 $k0, $9            # read Count
  addiu $k0, $k0, 20      # next Compare = Count + 20
  mtc0 $k0, $11           # clears TI/IP7
  eret
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, cop0TimerEnabled: true, maxBacksteps: 50 }
  });
  const asm = engine.assemble(src, { sourceName: "timer.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));

  const steps = runSteps(engine, 2000);
  assert.equal(readWordAt(engine, "hits"), 3, "timer fired 3 periodic interrupts");
  assert.ok(steps > 50 && steps < 500, `reasonable step count: ${steps}`);

  const pcBefore = engine.pc >>> 0;
  const countBefore = engine.cop0Registers[9] >>> 0;
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.backstep().ok, true);
  assert.ok((engine.cop0Registers[9] >>> 0) < countBefore, "Count rolled back");
  assert.notEqual(engine.pc >>> 0, pcBefore);
});

test("COP0 selector bank exposes PRId, EBase, Config, Config1", async () => {
  const src = `
.ktext 0x80000200
.globl main
main:
  mfc0 $s0, $15, 0   # PRId
  mfc0 $s1, $15, 1   # EBase
  mfc0 $s2, $16, 0   # Config
  mfc0 $s3, $16, 1   # Config1
  li   $t0, 0x80004000
  mtc0 $t0, $15, 1   # set EBase
  mfc0 $s4, $15, 1
  li   $v0, 10
  syscall
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = engine.assemble(src, { sourceName: "cop0sel.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 100);

  assert.equal(engine.registers[16] >>> 0, 0x00018000);
  assert.equal(engine.registers[17] >>> 0, 0x80000000);
  assert.equal(engine.registers[18] >>> 0, 0x80000080);
  assert.equal(engine.registers[19] >>> 0, ((31 << 25) >>> 0));
  assert.equal(engine.registers[20] >>> 0, 0x80004000);
});

test("MIPS32 TLB: tlbwi, tlbp, tlbr, ASID, Global, 16KB PageMask, kseg0/kseg1 aliasing", async () => {
  const src = `
.ktext 0x80000200
.globl main
main:
  # Wired = 2
  li   $t0, 2
  mtc0 $t0, $6

  # Entry 0: 4KB pair, VA 0x00010000 -> PA 0x00500000 (even), PA 0x00501000 (odd), ASID=5, D=1, V=1, G=0
  mtc0 $zero, $0           # Index = 0
  mtc0 $zero, $5           # PageMask = 0 (4KB)
  li   $t0, 0x00010005
  mtc0 $t0, $10            # EntryHi
  li   $t0, 0x00014006     # (0x00500 << 6) | 0x6
  mtc0 $t0, $2             # EntryLo0
  li   $t0, 0x00014046     # (0x00501 << 6) | 0x6
  mtc0 $t0, $3             # EntryLo1
  tlbwi

  # Entry 1: 16KB pair (PageMask=0x00006000), VA 0x00020000 -> PA 0x00600000, Global=1, D=1, V=1
  li   $t0, 1
  mtc0 $t0, $0
  li   $t0, 0x00006000
  mtc0 $t0, $5
  li   $t0, 0x00020000
  mtc0 $t0, $10
  li   $t0, 0x00018007     # (0x00600 << 6) | 0x7
  mtc0 $t0, $2
  li   $t0, 0x00018107     # (0x00604 << 6) | 0x7
  mtc0 $t0, $3
  tlbwi

  # Write through VA 0x00010010 (ASID=5 matches)
  li   $t0, 0x00010005
  mtc0 $t0, $10
  tlbp
  mfc0 $s0, $0             # expect 0 (found)
  li   $t1, 0x00010010
  li   $t2, 0x12345678
  sw   $t2, 0($t1)
  lw   $s1, 0($t1)

  # Probe with wrong ASID=9 -> miss (bit 31 set)
  li   $t0, 0x00010009
  mtc0 $t0, $10
  tlbp
  mfc0 $s2, $0             # expect 0x80000000

  # Global 16KB entry matches even with ASID=9
  li   $t0, 0x00020009
  mtc0 $t0, $10
  tlbp
  mfc0 $s3, $0             # expect 1
  li   $t1, 0x00021200     # offset inside 16KB even page
  li   $t2, 0x00CAFE00
  sw   $t2, 0($t1)
  lw   $s4, 0($t1)

  # tlbr reads back entry 0
  mtc0 $zero, $0
  tlbr
  mfc0 $s5, $10            # expect 0x00010005

  # kseg0 (0x80002000) and kseg1 (0xa0002000) alias physical 0x00002000
  li   $t0, 0x80002000
  li   $t1, 0x00BADA55
  sw   $t1, 0($t0)
  li   $t2, 0xa0002000
  lw   $s6, 0($t2)         # expect 0x00BADA55

  li   $v0, 10
  syscall
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = engine.assemble(src, { sourceName: "tlb.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 500);

  assert.equal(engine.registers[16] >>> 0, 0, "tlbp hit entry 0");
  assert.equal(engine.registers[17] >>> 0, 0x12345678, "read back via VA 0x00010010");
  assert.equal(readPhysicalWord(engine, 0x00500010) >>> 0, 0x12345678, "physical RAM updated at 0x00500010");
  assert.equal(engine.registers[18] >>> 0, 0x80000000, "tlbp missed wrong ASID");
  assert.equal(engine.registers[19] >>> 0, 1, "global entry matched wrong ASID");
  assert.equal(engine.registers[20] >>> 0, 0x00CAFE00);
  assert.equal(readPhysicalWord(engine, 0x00601200) >>> 0, 0x00CAFE00, "16KB page physical translation");
  assert.equal(engine.registers[21] >>> 0, 0x00010005, "tlbr restored EntryHi");
  assert.equal(engine.registers[22] >>> 0, 0x00BADA55, "kseg0 and kseg1 alias same physical RAM");
});

test("TLB refill vector (0x80000000) maps missing page and TLB Modified faults on clean write", async () => {
  const src = `
.kdata 0x90000000
refill_count: .word 0
mod_count:    .word 0
last_cause:   .word 0

.ktext 0x80000200
.globl main
main:
  # Unmapped access to VA 0x00030000 -> TLB refill maps it read-only (D=0, V=1)
  li   $t0, 0x00030000
  lw   $s0, 0($t0)
  # Now write to VA 0x00030000 -> TLB Modified (code 1) sets D=1 and retries
  li   $t1, 0x00778899
  sw   $t1, 0($t0)
  lw   $s1, 0($t0)
  li   $v0, 10
  syscall

# TLB Refill vector at EBase + 0x000 (0x80000000)
.ktext 0x80000000
  la   $k0, refill_count
  lw   $k1, 0($k0)
  addiu $k1, $k1, 1
  sw   $k1, 0($k0)
  mtc0 $zero, $5           # PageMask = 4KB
  li   $k0, 0x0001c002     # (0x00700 << 6) | 0x2: V=1, D=0 (read-only initially)
  mtc0 $k0, $2
  mtc0 $zero, $3
  tlbwr
  eret

# General exception vector at EBase + 0x180 (0x80000180)
.ktext 0x80000180
  mfc0 $k0, $13
  la   $k1, last_cause
  sw   $k0, 0($k1)
  la   $k0, mod_count
  lw   $k1, 0($k0)
  addiu $k1, $k1, 1
  sw   $k1, 0($k0)
  # Upgrade entry to writable (D=1, V=1)
  tlbp
  li   $k0, 0x0001c006     # (0x00700 << 6) | 0x6
  mtc0 $k0, $2
  tlbwi
  eret
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = engine.assemble(src, { sourceName: "tlb_faults.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 500);

  assert.equal(readWordAt(engine, "refill_count"), 1, "TLB refill ran once");
  assert.equal(readWordAt(engine, "mod_count"), 1, "TLB Modified ran once");
  assert.equal((readWordAt(engine, "last_cause") >>> 2) & 0x1f, 1, "ExcCode = 1 (Mod)");
  assert.equal(engine.registers[17] >>> 0, 0x00778899, "retried store & load succeeded");
  assert.equal(readPhysicalWord(engine, 0x00700000) >>> 0, 0x00778899);
});

test("Kernel/User privilege separation traps kseg0 access and privileged ops from User mode", async () => {
  const src = `
.kdata 0x90000000
fault_count: .word 0
code1:       .word 0
code2:       .word 0

.text
user_entry:
  mfc0 $t0, $12            # Fault 1: CpU (11)
  li   $t1, 0x80000000
  lw   $t2, 0($t1)         # Fault 2: AdEL (4)
  li   $v0, 10
  syscall

.ktext 0x80000200
.globl main
main:
  # Map user code page VA 0x00400000 -> PA 0x00400000 (Global, V=1, D=1)
  mtc0 $zero, $0
  mtc0 $zero, $5
  li   $t0, 0x00400000
  mtc0 $t0, $10
  li   $t0, 0x00010007     # (0x00400 << 6) | 0x7
  mtc0 $t0, $2
  li   $t0, 0x00010047     # (0x00401 << 6) | 0x7
  mtc0 $t0, $3
  tlbwi

  la   $t0, user_entry
  mtc0 $t0, $14            # EPC = user_entry
  li   $t0, 0x0000ff13     # KSU=10 (User), EXL=1 (cleared by eret), IE=1
  mtc0 $t0, $12
  eret

.ktext 0x80000180
  mfc0 $k0, $13
  srl  $k0, $k0, 2
  andi $k0, $k0, 0x1f      # ExcCode
  la   $k1, fault_count
  lw   $at, 0($k1)
  addiu $at, $at, 1
  sw   $at, 0($k1)
  li   $t9, 1
  beq  $at, $t9, save_c1
  la   $k1, code2
  sw   $k0, 0($k1)
  b    skip_fault
save_c1:
  la   $k1, code1
  sw   $k0, 0($k1)
skip_fault:
  mfc0 $k0, $14
  addiu $k0, $k0, 4        # advance EPC past faulting instruction
  mtc0 $k0, $14
  eret
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = engine.assemble(src, { sourceName: "priv.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 500);

  const labelAddr = (name) => engine.getSnapshot().labels.find((row) => row.label === name).address;
  const readKseg = (name) => readPhysicalWord(engine, (labelAddr(name) & 0x1fffffff) >>> 0);
  assert.equal(readKseg("fault_count"), 2);
  assert.equal(readKseg("code1"), 11, "mfc0 in user mode raised CpU (11)");
  assert.equal(readKseg("code2"), 4, "kseg0 read in user mode raised AdEL (4)");
});

test("Nested Priority Interrupt Controller preempts low-prio ISR with high-prio IRQ", async () => {
  const src = `
.kdata 0x90000000
log_idx:   .word 0
log_buf:   .space 32
max_depth: .word 0
kstack:    .space 256
kstack_top: .word 0

.ktext 0x80000300
.globl main
main:
  la   $sp, kstack_top     # Kernel stack in kseg0 (no TLB needed!)
  li   $s0, 0xffff0100     # PIC base
  # Configure priorities: IRQ 8 = prio 2 (low), IRQ 9 = prio 6 (high)
  li   $t0, 2
  sw   $t0, 0x60($s0)      # PRIO[8] = 2
  li   $t0, 6
  sw   $t0, 0x64($s0)      # PRIO[9] = 6
  # Enable IRQ 8 and IRQ 9
  li   $t0, 0x0300
  sw   $t0, 0x04($s0)
  # Trigger low-priority IRQ 8
  li   $t0, 0x0100
  sw   $t0, 0x18($s0)
  nop
  nop
  nop
  nop
  nop
  nop
  li   $v0, 10
  syscall

.ktext 0x80000180
  # Save EPC & Status on kernel stack so nested preemption is safe
  addiu $sp, $sp, -16
  mfc0 $k0, $14
  sw   $k0, 0($sp)
  mfc0 $k0, $12
  sw   $k0, 4($sp)

  li   $k0, 0xffff0100
  lw   $t0, 0x0c($k0)      # CLAIM highest pending IRQ
  sw   $t0, 8($sp)
  li   $t1, 1
  sllv $t1, $t1, $t0
  sw   $t1, 0x08($k0)      # ACK bit

  # Record max nesting depth
  lw   $t2, 0x1c($k0)      # NEST_DEPTH
  la   $t3, max_depth
  lw   $t4, 0($t3)
  ble  $t2, $t4, no_new_max
  sw   $t2, 0($t3)
no_new_max:

  # Record entry IRQ
  la   $t3, log_idx
  lw   $t4, 0($t3)
  la   $t5, log_buf
  addu $t5, $t5, $t4
  sw   $t0, 0($t5)
  addiu $t4, $t4, 4
  sw   $t4, 0($t3)

  # Re-enable interrupts (clear EXL, keep IE=1) so high-prio IRQ can nest!
  ei
  mfc0 $k1, $12
  andi $k1, $k1, 0xfffd    # clear EXL
  mtc0 $k1, $12

  # Inside low-prio ISR (IRQ 8), trigger high-prio IRQ 9!
  li   $t6, 8
  bne  $t0, $t6, isr_exit
  li   $t7, 0x0200
  sw   $t7, 0x18($k0)      # SW_TRIG IRQ 9 -> preempts immediately!
  nop
  nop

isr_exit:
  di
  lw   $t0, 8($sp)
  li   $k0, 0xffff0100
  sw   $t0, 0x0c($k0)      # EOI / COMPLETE

  # Record exit IRQ
  la   $t3, log_idx
  lw   $t4, 0($t3)
  la   $t5, log_buf
  addu $t5, $t5, $t4
  addiu $t0, $t0, 100
  sw   $t0, 0($t5)
  addiu $t4, $t4, 4
  sw   $t4, 0($t3)

  lw   $k0, 4($sp)
  mtc0 $k0, $12            # restore Status (EXL=1)
  lw   $k0, 0($sp)
  mtc0 $k0, $14            # restore EPC
  addiu $sp, $sp, 16
  eret
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = engine.assemble(src, { sourceName: "pic_nest.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 1000);

  assert.equal(readWordAt(engine, "max_depth"), 2, "PIC reached nesting depth 2");
  const base = engine.getSnapshot().labels.find((l) => l.label === "log_buf").address;
  const seq = [0, 4, 8, 12].map((o) => engine.readWord(base + o));
  assert.deepEqual(seq, [8, 9, 109, 108], "IRQ 9 nested inside IRQ 8 and completed before IRQ 8 exited");
  const summary = engine.getSystemStateSummary();
  assert.equal(summary.pic.threshold, 0);
  assert.equal(summary.pic.nestDepth, 0);
});

test("Full 16550 UART loopback + IRQ + DLAB + external RX/TX", async () => {
  const src = `
.text
.globl main
main:
  li   $s0, 0xffff0200     # UART base
  # Set DLAB=1, program DLL=0x0c, DLM=0x00, then clear DLAB (8N1)
  li   $t0, 0x83
  sw   $t0, 0x0c($s0)
  li   $t0, 0x0c
  sw   $t0, 0x00($s0)
  sw   $zero, 0x04($s0)
  li   $t0, 0x03
  sw   $t0, 0x0c($s0)

  # Enable FIFO & loopback (MCR bit 4)
  li   $t0, 0x01
  sw   $t0, 0x08($s0)
  li   $t0, 0x10
  sw   $t0, 0x10($s0)
  # Enable RX IRQ (IER bit 0)
  li   $t0, 0x01
  sw   $t0, 0x04($s0)

  # Send 'A' (65) -> loops back to RX FIFO
  li   $t0, 65
  sw   $t0, 0x00($s0)
  lw   $s1, 0x08($s0)      # IIR: expect 0xc4 (FIFO enabled + RX IRQ pending)
  lw   $s2, 0x14($s0)      # LSR: expect 0x61 (THRE|TEMT|DR)
  lw   $s3, 0x00($s0)      # RBR: expect 65

  # Disable loopback and transmit 'X' externally
  sw   $zero, 0x10($s0)
  li   $t0, 88
  sw   $t0, 0x00($s0)

  # Read externally injected 'Z' (90)
  lw   $s4, 0x00($s0)
  li   $v0, 10
  syscall
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemDevicesEnabled: true }
  });
  const asm = engine.assemble(src, { sourceName: "uart.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  const txBytes = [];
  engine.attachSystemUart({ onTxByte: (b) => txBytes.push(b) });
  engine.injectSystemUartRx("Z");
  runSteps(engine, 200);

  assert.equal(engine.registers[17] >>> 0, 0xc4, "IIR reports FIFO enabled + RX IRQ");
  assert.equal(engine.registers[18] >>> 0, 0x61, "LSR reports DR|THRE|TEMT");
  assert.equal(engine.registers[19] >>> 0, 90, "first RX byte is externally injected 'Z'");
  assert.equal(engine.registers[20] >>> 0, 65, "second RX byte is loopback 'A'");
  assert.deepEqual(txBytes, [88], "external TX callback received 'X'");
  assert.deepEqual(Array.from(engine.readSystemUartTx()), [88]);
});

test("512-byte DMA Block Disk supports IDENTIFY, multi-sector R/W, async latency & IRQ, and error codes", async () => {
  const src = `
.data
dma_buf: .space 1024
id_buf:  .space 512

.kdata 0x90000000
disk_irqs: .word 0

.text
.globl main
main:
  li   $s0, 0xffff0300     # Block disk base
  li   $s1, 0xffff0100     # PIC base
  # Enable PIC IRQ 2 (blockDisk0)
  li   $t0, 0x04
  sw   $t0, 0x04($s1)
  # Enable disk IRQ
  li   $t0, 1
  sw   $t0, 0x14($s0)

  # IDENTIFY into id_buf
  la   $t0, id_buf
  sw   $t0, 0x0c($s0)
  li   $t0, 4
  sw   $t0, 0x04($s0)

  # Fill dma_buf[0] = 0x11223344, dma_buf[512] = 0x55667788
  la   $t0, dma_buf
  li   $t1, 0x11223344
  sw   $t1, 0($t0)
  li   $t1, 0x55667788
  sw   $t1, 512($t0)

  # WRITE 2 sectors at LBA 10 with latency = 15
  li   $t0, 10
  sw   $t0, 0x08($s0)
  la   $t0, dma_buf
  sw   $t0, 0x0c($s0)
  li   $t0, 2
  sw   $t0, 0x10($s0)
  li   $t0, 15
  sw   $t0, 0x24($s0)
  li   $t0, 2
  sw   $t0, 0x04($s0)

  # Wait for async completion
  li   $t2, 30
wait_w:
  addiu $t2, $t2, -1
  bne  $t2, $zero, wait_w

  # Zero dma_buf markers then READ 2 sectors back synchronously
  la   $t0, dma_buf
  sw   $zero, 0($t0)
  sw   $zero, 512($t0)
  sw   $zero, 0x24($s0)
  li   $t0, 1
  sw   $t0, 0x04($s0)
  la   $t0, dma_buf
  lw   $s2, 0($t0)
  lw   $s3, 512($t0)

  # Out-of-range LBA sets error code 1
  li   $t0, 99999
  sw   $t0, 0x08($s0)
  li   $t0, 1
  sw   $t0, 0x04($s0)
  lw   $s4, 0x20($s0)

  li   $v0, 10
  syscall

.ktext 0x80000180
  li   $k0, 0xffff0100
  lw   $k1, 0x0c($k0)      # CLAIM
  sw   $k1, 0x0c($k0)      # EOI
  li   $k0, 0xffff0300
  li   $k1, 5              # ACK_IRQ
  sw   $k1, 0x04($k0)
  la   $k0, disk_irqs
  lw   $k1, 0($k0)
  addiu $k1, $k1, 1
  sw   $k1, 0($k0)
  eret
`;
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemDevicesEnabled: true }
  });
  const asm = engine.assemble(src, { sourceName: "disk.s" });
  assert.equal(asm.ok, true, JSON.stringify(asm.errors));
  runSteps(engine, 1000);

  assert.equal(engine.registers[18] >>> 0, 0x11223344, "sector 10 DMA roundtrip");
  assert.equal(engine.registers[19] >>> 0, 0x55667788, "sector 11 DMA roundtrip");
  assert.equal(engine.registers[20] >>> 0, 1, "out-of-range error = 1");
  assert.ok(readWordAt(engine, "disk_irqs") >= 1, "disk completion IRQ fired");

  const idAddr = engine.getSnapshot().labels.find((l) => l.label === "id_buf").address;
  const magic = Array.from({ length: 7 }, (_, i) => String.fromCharCode(engine.readByte(idAddr + i, false))).join("");
  assert.equal(magic, "WMDSK01");
  assert.equal(engine.readWord(idAddr + 8), 512);
  assert.equal(engine.readWord(idAddr + 12), 2048);

  const img = engine.exportBlockDiskImage();
  assert.equal(img.length, 2048 * 512);
  assert.equal(img[10 * 512], 0x44);
  assert.equal(img[11 * 512 + 3], 0x55);
});

test("System state JSON roundtrip and default MARS 4.5 backward compatibility", async () => {
  const sysEngine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  const asm = sysEngine.assemble(`
.ktext 0x80000200
.globl main
main:
  mtc0 $zero, $0
  li   $t0, 0x00010001
  mtc0 $t0, $10
  li   $t0, 0x00014007     # (0x00500 << 6) | 0x7
  mtc0 $t0, $2
  tlbwi
  li   $t0, 50
  mtc0 $t0, $11
  li   $v0, 10
  syscall
`, { sourceName: "rt.s" });
  assert.equal(asm.ok, true);
  runSteps(sysEngine, 100);

  const saved = JSON.parse(JSON.stringify(sysEngine.exportRuntimeState()));
  assert.ok(saved.systemState, "systemState serialized in systemMode");
  const restored = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  assert.equal(restored.importRuntimeState(saved), true);
  assert.equal(restored.getSystemStateSummary().timerArmed, true);
  assert.equal(restored.system.translateAddress(0x00010020, "read").paddr >>> 0, 0x00500020);

  // Default MARS 4.5 engine: Status is 0x0000ff11, runFastSlice works, no systemState exported
  const defaultEngine = await createJavaScriptEngine({
    settings: { startAtMain: true }
  });
  assert.equal(defaultEngine.getSnapshot().cop0[12] >>> 0, 0x0000ff11);
  const dAsm = defaultEngine.assemble(`.text\nmain:\nli $t0, 1\nli $t1, 2\nadd $t2, $t0, $t1\nli $v0, 10\nsyscall\n`);
  assert.equal(dAsm.ok, true);
  const fast = defaultEngine.runFastSlice(5);
  assert.ok(fast !== null && fast.executed >= 4, "compiled fast path untouched in default mode");
  assert.equal(defaultEngine.exportRuntimeState().systemState, undefined);
});

test("malformed system-state dimensions are rejected without mutating the active runtime", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, systemMode: true }
  });
  assert.equal(engine.assemble(".text\nmain:\naddiu $t0, $zero, 1\naddiu $t1, $zero, 2\nnop").ok, true);
  engine.step();
  const before = engine.exportRuntimeState();

  for (const systemState of [
    { ...before.systemState, cop0SelBank: [] },
    { ...before.systemState, tlbEntries: [] }
  ]) {
    const invalid = structuredClone(before);
    invalid.pc = (before.pc + 4) >>> 0;
    invalid.steps = before.steps + 100;
    invalid.registers[8] = 77;
    invalid.systemState = systemState;

    assert.equal(engine.importRuntimeState(invalid), false);
    assert.deepEqual(engine.exportRuntimeState(), before);
  }
});
