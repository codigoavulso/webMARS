# Oberon System MIPS32 — Boot entry, COP0 timer ISR, and fast ASM framebuffer ops
# Compact exception trampoline at 0x80000180 jumps out to _exc_entry in .ktext
# Unrolled fb_fill_rect_asm (8x) and register-only fb_draw_glyph_asm make GUI snappy
.section .kdata
ob_tick_delta: .word 25000

.section .excvec
.globl _exc_vector
_exc_vector:
  j     _exc_entry
  nop

.section .ktext
.globl _start
_start:
  li    $sp, 0x9003f000
  li    $gp, 0x90008000
  di
  jal   oberon_main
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
  bne   $t2, $zero, _ob_exc_skip
  andi  $t3, $t1, 0x8000
  beq   $t3, $zero, _ob_exc_done

  jal   oberon_tick
  nop

  mfc0  $t0, $9
  la    $t1, ob_tick_delta
  lw    $t2, 0($t1)
  addu  $t0, $t0, $t2
  mtc0  $t0, $11
  b     _ob_exc_done
  nop

_ob_exc_skip:
  lw    $t0, 80($sp)
  addiu $t0, $t0, 4
  sw    $t0, 80($sp)

_ob_exc_done:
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
  la    $t0, ob_tick_delta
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

.globl cpu_wait
cpu_wait:
  wait
  jr    $ra
  nop

# fb_put_pixel_asm(base=$a0, x=$a1, y=$a2, color=$a3)
.globl fb_put_pixel_asm
fb_put_pixel_asm:
  sll   $t0, $a2, 8
  sll   $t1, $a2, 6
  addu  $t0, $t0, $t1
  addu  $t0, $t0, $a1
  sll   $t0, $t0, 2
  addu  $t0, $a0, $t0
  sw    $a3, 0($t0)
  jr    $ra
  nop

# fb_get_pixel_asm(base=$a0, x=$a1, y=$a2) -> $v0
.globl fb_get_pixel_asm
fb_get_pixel_asm:
  sll   $t0, $a2, 8
  sll   $t1, $a2, 6
  addu  $t0, $t0, $t1
  addu  $t0, $t0, $a1
  sll   $t0, $t0, 2
  addu  $t0, $a0, $t0
  lw    $v0, 0($t0)
  jr    $ra
  nop

# fb_fill_rect_asm(base=$a0, x=$a1, y=$a2, w=$a3, h=0($sp), color=4($sp))
# Note: webMARS Mini-C passes extra args for non-variadic calls at 0($sp), 4($sp)
# 8x unrolled horizontal loop for fast tiled viewer fills
.globl fb_fill_rect_asm
fb_fill_rect_asm:
  lw    $t4, 0($sp)       # h
  lw    $t5, 4($sp)       # color
  blez  $a3, _fbfr_done
  nop
  blez  $t4, _fbfr_done
  nop
  sll   $t0, $a2, 8
  sll   $t1, $a2, 6
  addu  $t0, $t0, $t1
  addu  $t0, $t0, $a1
  sll   $t0, $t0, 2
  addu  $t6, $a0, $t0     # row pointer
  li    $t7, 1280         # 320 * 4 bytes/row
_fbfr_row:
  move  $t8, $t6
  move  $t9, $a3
_fbfr_col8:
  slti  $t0, $t9, 8
  bne   $t0, $zero, _fbfr_col1
  nop
  sw    $t5, 0($t8)
  sw    $t5, 4($t8)
  sw    $t5, 8($t8)
  sw    $t5, 12($t8)
  sw    $t5, 16($t8)
  sw    $t5, 20($t8)
  sw    $t5, 24($t8)
  sw    $t5, 28($t8)
  addiu $t8, $t8, 32
  addiu $t9, $t9, -8
  b     _fbfr_col8
  nop
_fbfr_col1:
  blez  $t9, _fbfr_next_row
  nop
  sw    $t5, 0($t8)
  addiu $t8, $t8, 4
  addiu $t9, $t9, -1
  b     _fbfr_col1
  nop
_fbfr_next_row:
  addu  $t6, $t6, $t7
  addiu $t4, $t4, -1
  bgtz  $t4, _fbfr_row
  nop
_fbfr_done:
  jr    $ra
  nop

# fb_draw_glyph_asm(base=$a0, x=$a1, y=$a2, rows_ptr=$a3, fg=0($sp), bg=4($sp))
# Note: webMARS Mini-C passes extra args for non-variadic calls at 0($sp), 4($sp)
# Draws an entire 6x8 character cell (5x7 glyph + 1px gap) in registers
.globl fb_draw_glyph_asm
fb_draw_glyph_asm:
  lw    $t4, 0($sp)       # fg
  lw    $t5, 4($sp)       # bg
  sll   $t0, $a2, 8
  sll   $t1, $a2, 6
  addu  $t0, $t0, $t1
  addu  $t0, $t0, $a1
  sll   $t0, $t0, 2
  addu  $t6, $a0, $t0     # fb row ptr
  li    $t7, 7            # 7 glyph rows
_fbg_row:
  lw    $t8, 0($a3)       # 5-bit row mask
  andi  $t0, $t8, 16
  beq   $t0, $zero, _fbg_p0_bg
  sw    $t4, 0($t6)
  b     _fbg_p1
  nop
_fbg_p0_bg:
  sw    $t5, 0($t6)
_fbg_p1:
  andi  $t0, $t8, 8
  beq   $t0, $zero, _fbg_p1_bg
  sw    $t4, 4($t6)
  b     _fbg_p2
  nop
_fbg_p1_bg:
  sw    $t5, 4($t6)
_fbg_p2:
  andi  $t0, $t8, 4
  beq   $t0, $zero, _fbg_p2_bg
  sw    $t4, 8($t6)
  b     _fbg_p3
  nop
_fbg_p2_bg:
  sw    $t5, 8($t6)
_fbg_p3:
  andi  $t0, $t8, 2
  beq   $t0, $zero, _fbg_p3_bg
  sw    $t4, 12($t6)
  b     _fbg_p4
  nop
_fbg_p3_bg:
  sw    $t5, 12($t6)
_fbg_p4:
  andi  $t0, $t8, 1
  beq   $t0, $zero, _fbg_p4_bg
  sw    $t4, 16($t6)
  b     _fbg_p5
  nop
_fbg_p4_bg:
  sw    $t5, 16($t6)
_fbg_p5:
  sw    $t5, 20($t6)      # 1px right spacing
  addiu $a3, $a3, 4
  addiu $t6, $t6, 1280    # next row (320 * 4)
  addiu $t7, $t7, -1
  bgtz  $t7, _fbg_row
  nop
  # 8th row: solid bg spacer
  sw    $t5, 0($t6)
  sw    $t5, 4($t6)
  sw    $t5, 8($t6)
  sw    $t5, 12($t6)
  sw    $t5, 16($t6)
  sw    $t5, 20($t6)
  jr    $ra
  nop
