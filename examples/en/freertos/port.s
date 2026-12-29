# FreeRTOS MIPS32 Context-Switch Port (port.s)
# Saves and restores full 32-GPR + HI/LO + EPC frame on task stack
# Handles COP0 Count/Compare tick IRQ and syscall yield trap
# Boots in kseg0 (0x80000200) with exception vector at 0x80000180
.section .kdata
port_boot_sp: .word 0
port_tick_delta: .word 400
port_sched_started: .word 0
port_crit_depth: .word 0

.section .excvec
.globl _exc_vector
_exc_vector:
  # Keep 0x80000180 vector compact (fits before 0x80000200 kernel entry)
  j     _exc_entry
  nop

.section .ktext
.globl _start
_start:
  # Establish kernel boot stack in kseg0 and call FreeRTOS main()
  li    $sp, 0x9001f000
  li    $gp, 0x90008000
  di
  jal   kernel_main
  nop
  li    $v0, 10
  syscall

.globl _exc_entry
_exc_entry:
  # Save full register context onto the active task stack (136 bytes)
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
  mfc0  $t0, $14           # EPC
  sw    $t0, 120($sp)
  mfc0  $t0, $12           # Status
  sw    $t0, 124($sp)

  # Inspect Cause.ExcCode (bits 6..2)
  mfc0  $t1, $13
  andi  $t2, $t1, 0x7c
  bne   $t2, $zero, _exc_check_syscall

  # Hardware interrupt (check IP7 = COP0 timer bit 15 = 0x8000)
  andi  $t3, $t1, 0x8000
  beq   $t3, $zero, _exc_restore

  # Increment FreeRTOS tick counter and select next ready task
  jal   xTaskIncrementTick
  nop
  move  $a0, $sp
  jal   vTaskSwitchContext
  nop
  move  $sp, $v0

  # Advance Compare = Count + port_tick_delta just before returning to task
  mfc0  $t4, $9
  la    $t5, port_tick_delta
  lw    $t6, 0($t5)
  addu  $t4, $t4, $t6
  mtc0  $t4, $11
  b     _exc_restore
  nop

_exc_check_syscall:
  # ExcCode == 8 (syscall = 0x20 shifted): treat as cooperative yield
  li    $t4, 0x20
  bne   $t2, $t4, _exc_restore
  lw    $t0, 120($sp)
  addiu $t0, $t0, 4        # advance EPC past syscall instruction
  sw    $t0, 120($sp)
  move  $a0, $sp
  jal   vTaskSwitchContext
  nop
  move  $sp, $v0

_exc_restore:
  lw    $t0, 120($sp)
  mtc0  $t0, $14
  lw    $t0, 124($sp)
  ori   $t0, $t0, 0x0002   # keep EXL=1 until eret restores task IE state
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

.globl port_init_stack
port_init_stack:
  # $a0 = stack_top (aligned), $a1 = entry_fn, $a2 = param
  addiu $t0, $a0, -136
  li    $t1, 0
  li    $t2, 34
_pis_zero:
  sw    $t1, 0($t0)
  addiu $t0, $t0, 4
  addiu $t2, $t2, -1
  bne   $t2, $zero, _pis_zero
  nop
  addiu $t0, $a0, -136
  sw    $a2, 12($t0)       # initial $a0 = param
  sw    $gp, 100($t0)      # inherit kernel $gp
  sw    $a1, 120($t0)      # EPC = entry_fn
  mfc0  $t3, $12
  ori   $t3, $t3, 0x8001   # IM7 + IE enabled
  sw    $t3, 124($t0)
  move  $v0, $t0
  jr    $ra
  nop

.globl port_start_first_task
port_start_first_task:
  # $a0 = initial task frame pointer
  li    $t0, 1
  la    $t1, port_sched_started
  sw    $t0, 0($t1)
  move  $sp, $a0
  # Arm COP0 timer for first tick
  mfc0  $t0, $9
  la    $t1, port_tick_delta
  lw    $t2, 0($t1)
  addu  $t0, $t0, $t2
  mtc0  $t0, $11
  # Restore initial frame and enter first task via eret
  lw    $t0, 120($sp)
  mtc0  $t0, $14
  lw    $t0, 124($sp)
  ori   $t0, $t0, 0x0002   # set EXL so eret clears it and enables IE
  mtc0  $t0, $12
  lw    $a0, 12($sp)
  lw    $gp, 100($sp)
  addiu $sp, $sp, 136
  eret

.globl port_arm_timer
port_arm_timer:
  la    $t0, port_tick_delta
  sw    $a0, 0($t0)
  jr    $ra
  nop

.globl port_yield
port_yield:
  # Trap into _exc_vector with ExcCode=8 (syscall) for cooperative switch
  # NOTE: MARS exit syscall checks $v0 == 10, so keep $v0 = 0 here
  li    $v0, 0
  syscall
  jr    $ra
  nop

.globl port_enter_critical
port_enter_critical:
  di
  la    $t0, port_crit_depth
  lw    $t1, 0($t0)
  addiu $t1, $t1, 1
  sw    $t1, 0($t0)
  jr    $ra
  nop

.globl port_exit_critical
port_exit_critical:
  la    $t0, port_crit_depth
  lw    $t1, 0($t0)
  beq   $t1, $zero, _pec_done
  addiu $t1, $t1, -1
  sw    $t1, 0($t0)
  bne   $t1, $zero, _pec_done
  la    $t0, port_sched_started
  lw    $t2, 0($t0)
  beq   $t2, $zero, _pec_done
  ei
_pec_done:
  jr    $ra
  nop

.globl port_read_count
port_read_count:
  mfc0  $v0, $9
  jr    $ra
  nop

.globl port_read_prid
port_read_prid:
  mfc0  $v0, $15, 0
  jr    $ra
  nop

.globl port_halt
port_halt:
  di
  li    $v0, 10
  syscall
  jr    $ra
  nop
