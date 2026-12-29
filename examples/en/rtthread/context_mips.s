# RT-Thread MIPS32 Context-Switch Port (context_mips.s)
# Saves full 32-GPR + HI/LO + EPC + Status frame onto thread stack
# Handles COP0 Count/Compare tick IRQ and cooperative syscall yield
# Tracks critical nesting so boot allocation never enables IRQs early
.section .kdata
rt_tick_delta: .word 2500
rt_sched_on: .word 0
rt_crit_depth: .word 0

.section .excvec
.globl _exc_vector
_exc_vector:
  # Jump cleanly out of the 128-byte exception slot into .ktext
  j     _rt_exc_entry
  nop

.section .ktext
.globl _start
_start:
  # Boot stack and global pointer in kseg0 kernel segment
  li    $sp, 0x9001f000
  li    $gp, 0x90008000
  di
  jal   rtthread_startup
  nop
  li    $v0, 10
  syscall

.globl _rt_exc_entry
_rt_exc_entry:
  addiu $sp, $sp, -136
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
  sw    $s0, 60($sp)
  sw    $s1, 64($sp)
  sw    $s2, 68($sp)
  sw    $s3, 72($sp)
  sw    $s4, 76($sp)
  sw    $s5, 80($sp)
  sw    $s6, 84($sp)
  sw    $s7, 88($sp)
  sw    $t8, 92($sp)
  sw    $t9, 96($sp)
  sw    $gp, 100($sp)
  sw    $fp, 104($sp)
  sw    $ra, 108($sp)
  mflo  $t0
  sw    $t0, 112($sp)
  mfhi  $t0
  sw    $t0, 116($sp)
  mfc0  $t0, $14
  sw    $t0, 120($sp)
  mfc0  $t0, $12
  sw    $t0, 124($sp)

  mfc0  $t1, $13
  andi  $t2, $t1, 0x7c
  bne   $t2, $zero, _rt_check_yield
  andi  $t3, $t1, 0x8000
  beq   $t3, $zero, _rt_restore

  jal   rt_tick_increase
  nop
  move  $a0, $sp
  jal   rt_schedule
  nop
  move  $sp, $v0

  # Re-arm Compare relative to current Count before returning
  mfc0  $t4, $9
  la    $t5, rt_tick_delta
  lw    $t6, 0($t5)
  addu  $t4, $t4, $t6
  mtc0  $t4, $11
  b     _rt_restore
  nop

_rt_check_yield:
  li    $t4, 0x20
  bne   $t2, $t4, _rt_restore
  lw    $t0, 120($sp)
  addiu $t0, $t0, 4
  sw    $t0, 120($sp)
  move  $a0, $sp
  jal   rt_schedule
  nop
  move  $sp, $v0

_rt_restore:
  lw    $t0, 120($sp)
  mtc0  $t0, $14
  lw    $t0, 124($sp)
  ori   $t0, $t0, 0x0002
  mtc0  $t0, $12
  lw    $t0, 116($sp)
  mthi  $t0
  lw    $t0, 112($sp)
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
  lw    $s0, 60($sp)
  lw    $s1, 64($sp)
  lw    $s2, 68($sp)
  lw    $s3, 72($sp)
  lw    $s4, 76($sp)
  lw    $s5, 80($sp)
  lw    $s6, 84($sp)
  lw    $s7, 88($sp)
  lw    $t8, 92($sp)
  lw    $t9, 96($sp)
  lw    $gp, 100($sp)
  lw    $fp, 104($sp)
  lw    $ra, 108($sp)
  addiu $sp, $sp, 136
  eret

.globl rt_hw_init_stack
rt_hw_init_stack:
  addiu $t0, $a0, -136
  li    $t1, 0
  li    $t2, 34
_ris_zero:
  sw    $t1, 0($t0)
  addiu $t0, $t0, 4
  addiu $t2, $t2, -1
  bne   $t2, $zero, _ris_zero
  nop
  addiu $t0, $a0, -136
  sw    $a2, 12($t0)
  sw    $gp, 100($t0)
  sw    $a1, 120($t0)
  mfc0  $t3, $12
  ori   $t3, $t3, 0x8001
  sw    $t3, 124($t0)
  move  $v0, $t0
  jr    $ra
  nop

.globl rt_hw_start_first
rt_hw_start_first:
  li    $t0, 1
  la    $t1, rt_sched_on
  sw    $t0, 0($t1)
  move  $sp, $a0
  mfc0  $t0, $9
  la    $t1, rt_tick_delta
  lw    $t2, 0($t1)
  addu  $t0, $t0, $t2
  mtc0  $t0, $11
  lw    $t0, 120($sp)
  mtc0  $t0, $14
  lw    $t0, 124($sp)
  ori   $t0, $t0, 0x0002
  mtc0  $t0, $12
  lw    $a0, 12($sp)
  lw    $gp, 100($sp)
  addiu $sp, $sp, 136
  eret

.globl rt_hw_arm_timer
rt_hw_arm_timer:
  la    $t0, rt_tick_delta
  sw    $a0, 0($t0)
  jr    $ra
  nop

.globl rt_hw_yield
rt_hw_yield:
  li    $v0, 0
  syscall
  jr    $ra
  nop

.globl rt_hw_irq_disable
rt_hw_irq_disable:
  di
  la    $t0, rt_crit_depth
  lw    $t1, 0($t0)
  addiu $t1, $t1, 1
  sw    $t1, 0($t0)
  jr    $ra
  nop

.globl rt_hw_irq_enable
rt_hw_irq_enable:
  la    $t0, rt_crit_depth
  lw    $t1, 0($t0)
  beq   $t1, $zero, _rie_done
  addiu $t1, $t1, -1
  sw    $t1, 0($t0)
  bne   $t1, $zero, _rie_done
  la    $t0, rt_sched_on
  lw    $t2, 0($t0)
  beq   $t2, $zero, _rie_done
  ei
_rie_done:
  jr    $ra
  nop

.globl rt_hw_read_count
rt_hw_read_count:
  mfc0  $v0, $9
  jr    $ra
  nop

.globl rt_hw_read_prid
rt_hw_read_prid:
  mfc0  $v0, $15, 0
  jr    $ra
  nop

.globl rt_hw_halt
rt_hw_halt:
  di
  li    $v0, 10
  syscall
  jr    $ra
  nop
