# Linux 0.01 MIPS32 Boot Entry, Trap Vector, and TLB Helpers (boot.s)
# Keeps 0x80000180 trampoline compact so it never overlaps _start
# Drives COP0 Count/Compare hardware interrupts into do_timer()
# Provides sti/cli, tlbwi/tlbp paging primitives, and halt syscall
.section .kdata
lnx_jiffy_delta: .word 2500

.section .excvec
.globl _exc_vector
_exc_vector:
  # Jump cleanly out of the 128-byte exception slot into .ktext
  j     _lnx_exc_entry
  nop

.section .ktext
.globl _start
_start:
  # Establish kernel stack and global pointer in kseg0
  li    $sp, 0x9001f000
  li    $gp, 0x90008000
  di
  jal   start_kernel
  nop
  li    $v0, 10
  syscall

.globl _lnx_exc_entry
_lnx_exc_entry:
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
  bne   $t2, $zero, _lnx_skip
  andi  $t3, $t1, 0x8000
  beq   $t3, $zero, _lnx_done

  jal   do_timer
  nop

  mfc0  $t0, $9
  la    $t1, lnx_jiffy_delta
  lw    $t2, 0($t1)
  addu  $t0, $t0, $t2
  mtc0  $t0, $11
  b     _lnx_done
  nop

_lnx_skip:
  lw    $t0, 80($sp)
  addiu $t0, $t0, 4
  sw    $t0, 80($sp)

_lnx_done:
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

.globl sys_read_prid
sys_read_prid:
  mfc0  $v0, $15, 0
  jr    $ra
  nop

.globl sys_read_count
sys_read_count:
  mfc0  $v0, $9
  jr    $ra
  nop

.globl sys_arm_timer
sys_arm_timer:
  la    $t0, lnx_jiffy_delta
  sw    $a0, 0($t0)
  mfc0  $t1, $9
  addu  $t1, $t1, $a0
  mtc0  $t1, $11
  jr    $ra
  nop

.globl sys_sti
sys_sti:
  ei
  jr    $ra
  nop

.globl sys_cli
sys_cli:
  di
  jr    $ra
  nop

.globl sys_halt
sys_halt:
  di
  li    $v0, 10
  syscall
  jr    $ra
  nop

.globl tlb_set_entry
tlb_set_entry:
  mtc0  $a0, $0
  mtc0  $zero, $5
  mtc0  $a1, $10
  mtc0  $a2, $2
  mtc0  $a3, $3
  tlbwi
  jr    $ra
  nop

.globl tlb_probe_entry
tlb_probe_entry:
  mtc0  $a0, $10
  tlbp
  mfc0  $v0, $0
  jr    $ra
  nop
