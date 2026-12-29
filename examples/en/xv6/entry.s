# xv6-MIPS32 Kernel Entry, Exception Vector, and TLB Primitives
# Keeps 0x80000180 trampoline compact so it never overlaps 0x80000200
# Dispatches COP0 Count/Compare timer ticks into xv6_tick()
# Exposes tlbwi/tlbp helpers for per-ASID kuseg page mapping
.section .kdata
xv6_tick_delta: .word 2500

.section .excvec
.globl _exc_vector
_exc_vector:
  # Jump cleanly out of the 128-byte exception vector slot
  j     _exc_entry
  nop

.section .ktext
.globl _start
_start:
  # Set kernel boot stack in kseg0 and transfer to xv6 main()
  li    $sp, 0x9001f000
  li    $gp, 0x90008000
  di
  jal   xv6_main
  nop
  li    $v0, 10
  syscall

.globl _exc_entry
_exc_entry:
  addiu $sp, $sp, -96
  sw    $at, 0($sp)
  sw    $v0, 4($sp)
  sw    $v1, 8($sp)
  sw    $a0, 12($sp)
  sw    $a1, 16($sp)
  sw    $a2, 20($sp)
  sw    $a3, 24($sp)
  sw    $t0, 28($sp)
  sw    $t1, 32($sp)
  sw    $t2, 36($sp)
  sw    $t3, 40($sp)
  sw    $t4, 44($sp)
  sw    $t5, 48($sp)
  sw    $t6, 52($sp)
  sw    $t7, 56($sp)
  sw    $t8, 60($sp)
  sw    $t9, 64($sp)
  sw    $ra, 68($sp)
  mflo  $t0
  sw    $t0, 72($sp)
  mfhi  $t0
  sw    $t0, 76($sp)
  mfc0  $t0, $14
  sw    $t0, 80($sp)

  mfc0  $t1, $13
  andi  $t2, $t1, 0x7c
  bne   $t2, $zero, _xv6_exc_skip
  andi  $t3, $t1, 0x8000
  beq   $t3, $zero, _xv6_exc_done

  jal   xv6_tick
  nop

  mfc0  $t0, $9
  la    $t1, xv6_tick_delta
  lw    $t2, 0($t1)
  addu  $t0, $t0, $t2
  mtc0  $t0, $11
  b     _xv6_exc_done
  nop

_xv6_exc_skip:
  lw    $t0, 80($sp)
  addiu $t0, $t0, 4
  sw    $t0, 80($sp)

_xv6_exc_done:
  lw    $t0, 80($sp)
  mtc0  $t0, $14
  lw    $t0, 76($sp)
  mthi  $t0
  lw    $t0, 72($sp)
  mtlo  $t0
  lw    $at, 0($sp)
  lw    $v0, 4($sp)
  lw    $v1, 8($sp)
  lw    $a0, 12($sp)
  lw    $a1, 16($sp)
  lw    $a2, 20($sp)
  lw    $a3, 24($sp)
  lw    $t0, 28($sp)
  lw    $t1, 32($sp)
  lw    $t2, 36($sp)
  lw    $t3, 40($sp)
  lw    $t4, 44($sp)
  lw    $t5, 48($sp)
  lw    $t6, 52($sp)
  lw    $t7, 56($sp)
  lw    $t8, 60($sp)
  lw    $t9, 64($sp)
  lw    $ra, 68($sp)
  addiu $sp, $sp, 96
  eret

.globl cpu_read_prid
cpu_read_prid:
  mfc0  $v0, $15, 0
  jr    $ra
  nop

.globl cpu_read_count
cpu_read_count:
  mfc0  $v0, $9
  jr    $ra
  nop

.globl cpu_arm_timer
cpu_arm_timer:
  la    $t0, xv6_tick_delta
  sw    $a0, 0($t0)
  mfc0  $t1, $9
  addu  $t1, $t1, $a0
  mtc0  $t1, $11
  jr    $ra
  nop

.globl cpu_enable_irq
cpu_enable_irq:
  ei
  jr    $ra
  nop

.globl cpu_disable_irq
cpu_disable_irq:
  di
  jr    $ra
  nop

.globl cpu_halt
cpu_halt:
  di
  li    $v0, 10
  syscall
  jr    $ra
  nop

.globl tlb_write_entry
tlb_write_entry:
  # $a0 = index, $a1 = EntryHi, $a2 = EntryLo0, $a3 = EntryLo1
  mtc0  $a0, $0
  mtc0  $zero, $5          # 4KB PageMask
  mtc0  $a1, $10           # EntryHi
  mtc0  $a2, $2            # EntryLo0
  mtc0  $a3, $3            # EntryLo1
  tlbwi
  jr    $ra
  nop

.globl tlb_probe_hi
tlb_probe_hi:
  mtc0  $a0, $10
  tlbp
  mfc0  $v0, $0
  jr    $ra
  nop
