# ============================================================
# MARS-OS 1.3 - Full-screen BASIC & Lua IDE with debugger
#
# Dual-language 4-pane TUI running on the 80x25 ANSI TTY:
#   - Code editor pane (line numbers, breakpoint gutter B, PC >)
#   - Live Watch / Variables & Debugger state pane
#   - Captured Output console pane
#   - Mouse + keyboard action toolbar
#
# Supports both Lua (.lua) and BASIC (.bas) with Run-to-BP,
# single-line Step, Reset, Save, standalone Term run, and live
# variable inspection.
# ============================================================

.eqv IDE_MAX_LINES 64
.eqv IDE_LINE_CAP  64
.eqv IDE_VIEW_ROWS 15
.eqv IDE_CODE_COLS 47
.eqv IDE_OUT_ROWS  6
.eqv IDE_OUT_COLS  78
.eqv IDE_OUT_CAP   468         # 6 * 78

.eqv IDE_LANG_LUA  0
.eqv IDE_LANG_BAS  1

.eqv IDE_ST_IDLE   0
.eqv IDE_ST_PAUSED 1
.eqv IDE_ST_DONE   2
.eqv IDE_ST_ERR    3

.data
.align 2
ide_lines:    .space 4096      # IDE_MAX_LINES * IDE_LINE_CAP
ide_bp:       .space 64        # 1 byte per line (1 = breakpoint set)
ide_out_buf:  .space 512       # captured stdout lines (NUL terminated)
ide_out_len:  .word 0
ide_count:    .word 1
ide_cur_line: .word 0
ide_cur_col:  .word 0
ide_top:      .word 0
ide_lang:     .word IDE_LANG_LUA
ide_state:    .word IDE_ST_IDLE
ide_dbg_pc:   .word 0          # current 0-based debug line
ide_dirty:    .word 0
ide_running:  .word 0
ide_loaded:   .word 0          # 1 if debugger loaded current buffer
ide_fname:    .space 24
ide_save_buf: .space 1026
ide_tmp_num:  .space 16
ide_ext_lua:  .asciiz ".lua"
ide_def_lua:  .asciiz "demo.lua"
ide_def_bas:  .asciiz "demo.bas"

cmd_ide:        .asciiz "ide"
ide_title_str:  .asciiz " MARS-OS IDE | "
ide_tag_lua:    .asciiz " [LUA] "
ide_tag_bas:    .asciiz " [BAS] "
ide_mod_str:    .asciiz "| MOD "
ide_line_lbl:   .asciiz "| L"
ide_slash_str:  .asciiz "/"
ide_watch_hdr:  .asciiz " WATCH / VARS              "
ide_out_hdr:    .asciiz "---- OUTPUT --------------------------------------------------------------------"
ide_toolbar:    .asciiz " [Run] [Step] [BP] [Reset] [Save] [Lang] [Term] [Quit]                          "
ide_hint_bar:   .asciiz "^R Run | ^T Step | ^B Breakpt | ^S Save | ^L Lang | ^E Term | ^Q Quit | Click BP"
ide_st_idle_s:  .asciiz "IDLE"
ide_st_pause_s: .asciiz "PAUSED"
ide_st_done_s:  .asciiz "DONE"
ide_st_err_s:   .asciiz "ERROR"
ide_bp_lbl:     .asciiz "BP: "
ide_pc_lbl:     .asciiz "  PC: L"
ide_state_lbl:  .asciiz "ST: "
ide_eq_str:     .asciiz " = "
ide_saved_msg:  .asciiz "[saved]"
ide_err_save:   .asciiz "[save err]"
.align 2

.text

ide_line_ptr:
  li    $t0, IDE_LINE_CAP
  mul   $t0, $a0, $t0
  la    $v0, ide_lines
  addu  $v0, $v0, $t0
  jr    $ra
  nop

# Callback passed to lua_out_cb and bas_out_cb: appends byte a0 to ide_out_buf.
ide_capture_char:
  move  $t0, $a0
  li    $t1, 13
  beq   $t0, $t1, ide_cc_done
  nop
  lw    $t2, ide_out_len
  li    $t3, IDE_OUT_CAP
  slt   $t4, $t2, $t3
  bne   $t4, $zero, ide_cc_store
  nop
  # Drop first line when buffer is full so newest output stays visible.
  la    $t4, ide_out_buf
  move  $t5, $zero
ide_cc_find_nl:
  slt   $t6, $t5, $t2
  beq   $t6, $zero, ide_cc_reset
  nop
  addu  $t6, $t4, $t5
  lbu   $t7, 0($t6)
  addiu $t5, $t5, 1
  li    $t6, 10
  bne   $t7, $t6, ide_cc_find_nl
  nop
  # Shift left by t5 bytes
  subu  $t6, $t2, $t5
  move  $t7, $zero
ide_cc_shift:
  slt   $t8, $t7, $t6
  beq   $t8, $zero, ide_cc_shifted
  nop
  addu  $t8, $t4, $t5
  addu  $t8, $t8, $t7
  lbu   $t9, 0($t8)
  addu  $t8, $t4, $t7
  sb    $t9, 0($t8)
  addiu $t7, $t7, 1
  b     ide_cc_shift
  nop
ide_cc_shifted:
  move  $t2, $t6
  b     ide_cc_store
  nop
ide_cc_reset:
  move  $t2, $zero
ide_cc_store:
  la    $t4, ide_out_buf
  addu  $t4, $t4, $t2
  sb    $t0, 0($t4)
  sb    $zero, 1($t4)
  addiu $t2, $t2, 1
  sw    $t2, ide_out_len
ide_cc_done:
  jr    $ra
  nop

ide_out_clear:
  sw    $zero, ide_out_len
  la    $t0, ide_out_buf
  sb    $zero, 0($t0)
  jr    $ra
  nop

ide_clear_bps:
  la    $t0, ide_bp
  li    $t1, IDE_MAX_LINES
ide_cb_loop:
  blez  $t1, ide_cb_done
  nop
  sb    $zero, 0($t0)
  addiu $t0, $t0, 1
  addiu $t1, $t1, -1
  b     ide_cb_loop
  nop
ide_cb_done:
  jr    $ra
  nop

# Serializes ide_lines into ide_save_buf (with '\n'). v0 = length.
ide_pack_buf:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  la    $s4, ide_save_buf
  move  $s5, $zero              # bytes written
  move  $s6, $zero              # line idx
  lw    $s7, ide_count
ide_pb_line:
  slt   $t0, $s6, $s7
  beq   $t0, $zero, ide_pb_done
  nop
  move  $a0, $s6
  jal   ide_line_ptr
  nop
  move  $t1, $v0
ide_pb_ch:
  lbu   $t2, 0($t1)
  beq   $t2, $zero, ide_pb_nl
  nop
  li    $t3, FS_FILE_CAP-2
  slt   $t4, $s5, $t3
  beq   $t4, $zero, ide_pb_done
  nop
  addu  $t3, $s4, $s5
  sb    $t2, 0($t3)
  addiu $s5, $s5, 1
  addiu $t1, $t1, 1
  b     ide_pb_ch
  nop
ide_pb_nl:
  li    $t3, FS_FILE_CAP-2
  slt   $t4, $s5, $t3
  beq   $t4, $zero, ide_pb_done
  nop
  addu  $t3, $s4, $s5
  li    $t2, 10
  sb    $t2, 0($t3)
  addiu $s5, $s5, 1
  addiu $s6, $s6, 1
  b     ide_pb_line
  nop
ide_pb_done:
  addu  $t3, $s4, $s5
  sb    $zero, 0($t3)
  move  $v0, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# Loads file named a0 (in fs_cwd) into ide_lines and sets ide_lang.
ide_load_file:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $a0
  la    $a0, ide_fname
  move  $a1, $s3
  li    $a2, 20
  jal   str_copy_n
  nop
  # Auto-detect language by exact filename suffix (not substring).
  la    $a0, ide_fname
  jal   str_len
  nop
  li    $t0, 4
  slt   $t1, $v0, $t0
  bne   $t1, $zero, ide_lf_lua
  nop
  la    $a0, ide_fname
  addu  $a0, $a0, $v0
  addiu $a0, $a0, -4
  la    $a1, ext_bas
  jal   str_equal
  nop
  beq   $v0, $zero, ide_lf_lua
  nop
  li    $t0, IDE_LANG_BAS
  sw    $t0, ide_lang
  b     ide_lf_open
  nop
ide_lf_lua:
  li    $t0, IDE_LANG_LUA
  sw    $t0, ide_lang
ide_lf_open:
  jal   ide_clear_bps
  nop
  jal   ide_out_clear
  nop
  sw    $zero, ide_cur_line
  sw    $zero, ide_cur_col
  sw    $zero, ide_top
  sw    $zero, ide_dirty
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state

  la    $a0, ide_fname
  jal   fs_find
  nop
  bltz  $v0, ide_lf_empty
  nop
  move  $s4, $v0
  move  $a0, $s4
  jal   fs_size
  nop
  move  $s5, $v0
  move  $a0, $s4
  jal   fs_data_ptr
  nop
  move  $s6, $v0
  move  $s7, $zero              # read offset
  move  $s3, $zero              # line index
ide_lf_row:
  li    $t0, IDE_MAX_LINES
  beq   $s3, $t0, ide_lf_done
  nop
  move  $a0, $s3
  jal   ide_line_ptr
  nop
  move  $t8, $v0
  move  $t9, $zero
ide_lf_ch:
  slt   $t0, $s7, $s5
  beq   $t0, $zero, ide_lf_eof
  nop
  addu  $t1, $s6, $s7
  lbu   $t2, 0($t1)
  addiu $s7, $s7, 1
  li    $t0, 13
  beq   $t2, $t0, ide_lf_ch
  nop
  li    $t0, 10
  beq   $t2, $t0, ide_lf_eol
  nop
  li    $t0, IDE_LINE_CAP-1
  slt   $t1, $t9, $t0
  beq   $t1, $zero, ide_lf_ch
  nop
  addu  $t3, $t8, $t9
  sb    $t2, 0($t3)
  addiu $t9, $t9, 1
  b     ide_lf_ch
  nop
ide_lf_eol:
  addu  $t3, $t8, $t9
  sb    $zero, 0($t3)
  addiu $s3, $s3, 1
  b     ide_lf_row
  nop
ide_lf_eof:
  beq   $t9, $zero, ide_lf_done
  nop
  addu  $t3, $t8, $t9
  sb    $zero, 0($t3)
  addiu $s3, $s3, 1
  b     ide_lf_done
  nop
ide_lf_empty:
  li    $s3, 1
  la    $t0, ide_lines
  sb    $zero, 0($t0)
ide_lf_done:
  bne   $s3, $zero, ide_lf_store_cnt
  nop
  li    $s3, 1
  la    $t0, ide_lines
  sb    $zero, 0($t0)
ide_lf_store_cnt:
  sw    $s3, ide_count
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

ide_save_file:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   ide_pack_buf
  nop
  move  $s6, $v0
  la    $a0, ide_fname
  jal   fs_open_or_create
  nop
  bltz  $v0, ide_sf_fail
  nop
  move  $a0, $v0
  la    $a1, ide_save_buf
  move  $a2, $s6
  jal   fs_write
  nop
  bltz  $v0, ide_sf_fail
  nop
  sw    $zero, ide_dirty
  li    $v0, 1
  b     ide_sf_done
  nop
ide_sf_fail:
  move  $v0, $zero
ide_sf_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# Prepare debugger for current language and buffer.
ide_dbg_init:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  jal   ide_out_clear
  nop
  jal   ide_pack_buf
  nop
  move  $s7, $v0
  lw    $t0, ide_lang
  bne   $t0, $zero, ide_di_bas
  nop
  la    $t0, ide_capture_char
  sw    $t0, lua_out_cb
  jal   lua_dbg_reset
  nop
  la    $a0, ide_save_buf
  move  $a1, $s7
  jal   lua_dbg_load_buf
  nop
  sw    $zero, ide_dbg_pc
  b     ide_di_ok
  nop
ide_di_bas:
  la    $t0, ide_capture_char
  sw    $t0, bas_out_cb
  la    $a0, ide_save_buf
  move  $a1, $s7
  jal   bas_dbg_load_buf
  nop
  lw    $t0, bas_err_msg
  bne   $t0, $zero, ide_di_err
  nop
  jal   bas_dbg_reset
  nop
  sw    $zero, ide_dbg_pc
ide_di_ok:
  li    $t0, 1
  sw    $t0, ide_loaded
  li    $t0, IDE_ST_PAUSED
  sw    $t0, ide_state
  b     ide_di_exit
  nop
ide_di_err:
  sw    $zero, ide_loaded
  li    $t0, IDE_ST_ERR
  sw    $t0, ide_state
ide_di_exit:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

ide_dbg_step:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  lw    $t0, ide_loaded
  bne   $t0, $zero, ide_ds_go
  nop
  jal   ide_dbg_init
  nop
ide_ds_go:
  lw    $t0, ide_lang
  bne   $t0, $zero, ide_ds_bas
  nop
  la    $t0, ide_capture_char
  sw    $t0, lua_out_cb
  jal   lua_dbg_step_one
  nop
  lw    $t0, lua_pc
  sw    $t0, ide_dbg_pc
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, ide_ds_err
  nop
  lw    $t0, lua_dbg_done
  bne   $t0, $zero, ide_ds_fin
  nop
  li    $t0, IDE_ST_PAUSED
  sw    $t0, ide_state
  b     ide_ds_keep
  nop
ide_ds_bas:
  la    $t0, ide_capture_char
  sw    $t0, bas_out_cb
  jal   bas_dbg_step_one
  nop
  lw    $t0, bas_pc
  sw    $t0, ide_dbg_pc
  lw    $t0, bas_err_msg
  bne   $t0, $zero, ide_ds_err
  nop
  lw    $t0, bas_dbg_done
  bne   $t0, $zero, ide_ds_fin
  nop
  li    $t0, IDE_ST_PAUSED
  sw    $t0, ide_state
  b     ide_ds_keep
  nop
ide_ds_err:
  li    $t0, IDE_ST_ERR
  sw    $t0, ide_state
  b     ide_ds_keep
  nop
ide_ds_fin:
  li    $t0, IDE_ST_DONE
  sw    $t0, ide_state
ide_ds_keep:
  # Scroll editor pane so debug PC line stays visible.
  lw    $t0, ide_dbg_pc
  lw    $t1, ide_top
  slt   $t2, $t0, $t1
  beq   $t2, $zero, ide_ds_chk_bot
  nop
  sw    $t0, ide_top
  b     ide_ds_done
  nop
ide_ds_chk_bot:
  addiu $t1, $t1, IDE_VIEW_ROWS
  slt   $t2, $t0, $t1
  bne   $t2, $zero, ide_ds_done
  nop
  addiu $t0, $t0, -IDE_VIEW_ROWS+1
  bgez  $t0, ide_ds_st_top
  nop
  move  $t0, $zero
ide_ds_st_top:
  sw    $t0, ide_top
ide_ds_done:
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# Runs until completion, error, or breakpoint hit (safety cap 400 steps).
ide_dbg_run:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  lw    $t0, ide_loaded
  beq   $t0, $zero, ide_dr_fresh
  nop
  lw    $t0, ide_state
  li    $t1, IDE_ST_PAUSED
  beq   $t0, $t1, ide_dr_loop_init
  nop
ide_dr_fresh:
  jal   ide_dbg_init
  nop
  lw    $t0, ide_state
  li    $t1, IDE_ST_PAUSED
  bne   $t0, $t1, ide_dr_done
  nop
  # Respect a breakpoint placed on line 0 before stepping into it.
  lw    $t0, ide_dbg_pc
  la    $t1, ide_bp
  addu  $t1, $t1, $t0
  lbu   $t2, 0($t1)
  bne   $t2, $zero, ide_dr_done
  nop
ide_dr_loop_init:
  li    $s7, 400
ide_dr_loop:
  blez  $s7, ide_dr_done
  nop
  jal   ide_dbg_step
  nop
  lw    $t0, ide_state
  li    $t1, IDE_ST_PAUSED
  bne   $t0, $t1, ide_dr_done
  nop
  # Check breakpoint on NEW ide_dbg_pc (unsigned bounds check)
  lw    $t0, ide_dbg_pc
  sltiu $t2, $t0, IDE_MAX_LINES
  beq   $t2, $zero, ide_dr_next
  nop
  la    $t1, ide_bp
  addu  $t1, $t1, $t0
  lbu   $t2, 0($t1)
  bne   $t2, $zero, ide_dr_done   # hit breakpoint!
  nop
ide_dr_next:
  addiu $s7, $s7, -1
  b     ide_dr_loop
  nop
ide_dr_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# Count active breakpoints -> v0
ide_bp_count:
  la    $t0, ide_bp
  li    $t1, IDE_MAX_LINES
  move  $v0, $zero
ide_bc_loop:
  blez  $t1, ide_bc_done
  nop
  lbu   $t2, 0($t0)
  addu  $v0, $v0, $t2
  addiu $t0, $t0, 1
  addiu $t1, $t1, -1
  b     ide_bc_loop
  nop
ide_bc_done:
  jr    $ra
  nop

# ---- Rendering ----
ide_render:
  addiu $sp, $sp, -28
  sw    $ra, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)

  # Row 1: Header bar
  li    $a0, 1
  li    $a1, 1
  jal   ansi_goto
  nop
  jal   ansi_inverse
  nop
  la    $a0, ide_title_str
  jal   tty_puts
  nop
  la    $a0, ide_fname
  jal   tty_puts
  nop
  lw    $t0, ide_lang
  la    $a0, ide_tag_lua
  beq   $t0, $zero, ide_r_tag
  nop
  la    $a0, ide_tag_bas
ide_r_tag:
  jal   tty_puts
  nop
  lw    $t0, ide_dirty
  beq   $t0, $zero, ide_r_pos
  nop
  la    $a0, ide_mod_str
  jal   tty_puts
  nop
ide_r_pos:
  la    $a0, ide_line_lbl
  jal   tty_puts
  nop
  lw    $a0, ide_cur_line
  addiu $a0, $a0, 1
  jal   tty_put_uint
  nop
  la    $a0, ide_slash_str
  jal   tty_puts
  nop
  lw    $a0, ide_count
  jal   tty_put_uint
  nop
  jal   ansi_clear_eol
  nop
  jal   ansi_normal
  nop

  # Rows 2..16: Code pane (left 52 cols) + '|' + Watch pane (cols 54..80)
  move  $s4, $zero              # visible row 0..14
ide_r_rows:
  li    $t0, IDE_VIEW_ROWS
  beq   $s4, $t0, ide_r_outhdr
  nop
  addiu $a0, $s4, 2
  li    $a1, 1
  jal   ansi_goto
  nop
  lw    $t0, ide_top
  addu  $s5, $t0, $s4           # line index
  lw    $t1, ide_count
  slt   $t2, $s5, $t1
  beq   $t2, $zero, ide_r_blank_line
  nop

  # Highlight active debug line
  lw    $t3, ide_state
  li    $t4, IDE_ST_PAUSED
  bne   $t3, $t4, ide_r_gutter
  nop
  lw    $t3, ide_dbg_pc
  bne   $t3, $s5, ide_r_gutter
  nop
  jal   ansi_inverse
  nop
ide_r_gutter:
  # Breakpoint marker col 1
  la    $t0, ide_bp
  addu  $t0, $t0, $s5
  lbu   $t1, 0($t0)
  li    $a0, ' '
  beq   $t1, $zero, ide_r_bp_out
  nop
  li    $a0, 'B'
ide_r_bp_out:
  jal   tty_putc
  nop
  # PC marker col 2
  lw    $t0, ide_dbg_pc
  lw    $t1, ide_state
  li    $t2, IDE_ST_PAUSED
  li    $a0, ' '
  bne   $t1, $t2, ide_r_pc_out
  nop
  bne   $t0, $s5, ide_r_pc_out
  nop
  li    $a0, '>'
ide_r_pc_out:
  jal   tty_putc
  nop
  # Line number cols 3..4
  addiu $a0, $s5, 1
  li    $a1, 2
  jal   tty_put_int_width
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  # Line text (up to IDE_CODE_COLS=47 chars)
  move  $a0, $s5
  jal   ide_line_ptr
  nop
  move  $a0, $v0
  li    $a1, IDE_CODE_COLS
  jal   tty_puts_pad
  nop
  jal   ansi_normal
  nop
  b     ide_r_watch_col
  nop
ide_r_blank_line:
  li    $a0, 52
  jal   tty_spaces
  nop

ide_r_watch_col:
  li    $a0, '|'
  jal   tty_putc
  nop
  # Render right Watch/Variables pane row $s4
  bne   $s4, $zero, ide_r_w_vars
  nop
  jal   ansi_inverse
  nop
  la    $a0, ide_watch_hdr
  jal   tty_puts
  nop
  jal   ansi_normal
  nop
  b     ide_r_row_next
  nop
ide_r_w_vars:
  li    $t0, 12
  slt   $t1, $s4, $t0
  beq   $t1, $zero, ide_r_w_info
  nop
  addiu $s6, $s4, -1           # var slot 0..10
  lw    $t0, ide_lang
  bne   $t0, $zero, ide_r_w_bas
  nop
  # Lua variable slot $s6
  lw    $t1, lua_var_count
  slt   $t2, $s6, $t1
  beq   $t2, $zero, ide_r_w_clr
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  move  $a0, $s6
  jal   lua_var_name_ptr
  nop
  move  $a0, $v0
  li    $a1, 10
  jal   tty_puts_pad
  nop
  la    $a0, ide_eq_str
  jal   tty_puts
  nop
  sll   $t0, $s6, 2
  la    $t1, lua_var_vals
  addu  $t1, $t1, $t0
  lw    $a0, 0($t1)
  la    $t1, lua_var_types
  addu  $t1, $t1, $t0
  lw    $a1, 0($t1)
  # Format into ide_tmp_num or emit cleanly
  li    $t2, LT_STR
  bne   $a1, $t2, ide_r_w_lval
  nop
  la    $t3, lua_str_pool
  addu  $a0, $t3, $a0
  li    $a1, 12
  jal   tty_puts_pad
  nop
  b     ide_r_w_clr
  nop
ide_r_w_lval:
  li    $t2, LT_NIL
  bne   $a1, $t2, ide_r_w_lbool_chk
  nop
  la    $a0, lua_str_nil
  jal   tty_puts
  nop
  b     ide_r_w_clr
  nop
ide_r_w_lbool_chk:
  li    $t2, LT_BOOL
  bne   $a1, $t2, ide_r_w_lint
  nop
  la    $t3, lua_str_false
  beq   $a0, $zero, ide_r_w_lbool
  nop
  la    $t3, lua_str_true
ide_r_w_lbool:
  move  $a0, $t3
  jal   tty_puts
  nop
  b     ide_r_w_clr
  nop
ide_r_w_lint:
  jal   tty_put_int
  nop
  b     ide_r_w_clr
  nop
ide_r_w_bas:
  # Show first 11 non-zero BASIC variables A..Z
  move  $s2, $zero              # A..Z index
  move  $s3, $zero              # match count
ide_r_wb_loop:
  li    $t0, 26
  beq   $s2, $t0, ide_r_w_clr
  nop
  sll   $t0, $s2, 2
  la    $t1, bas_vars
  addu  $t1, $t1, $t0
  lw    $s7, 0($t1)
  beq   $s7, $zero, ide_r_wb_next
  nop
  bne   $s3, $s6, ide_r_wb_inc
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  addiu $a0, $s2, 'A'
  jal   tty_putc
  nop
  la    $a0, ide_eq_str
  jal   tty_puts
  nop
  move  $a0, $s7
  jal   tty_put_int
  nop
  b     ide_r_w_clr
  nop
ide_r_wb_inc:
  addiu $s3, $s3, 1
ide_r_wb_next:
  addiu $s2, $s2, 1
  b     ide_r_wb_loop
  nop
ide_r_w_info:
  li    $t0, 12
  bne   $s4, $t0, ide_r_w_st
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  la    $a0, ide_bp_lbl
  jal   tty_puts
  nop
  jal   ide_bp_count
  nop
  move  $a0, $v0
  jal   tty_put_uint
  nop
  la    $a0, ide_pc_lbl
  jal   tty_puts
  nop
  lw    $a0, ide_dbg_pc
  addiu $a0, $a0, 1
  jal   tty_put_uint
  nop
  b     ide_r_w_clr
  nop
ide_r_w_st:
  li    $t0, 13
  bne   $s4, $t0, ide_r_w_err
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  la    $a0, ide_state_lbl
  jal   tty_puts
  nop
  lw    $t0, ide_state
  la    $a0, ide_st_idle_s
  beq   $t0, $zero, ide_r_wst_out
  nop
  li    $t1, IDE_ST_PAUSED
  la    $a0, ide_st_pause_s
  beq   $t0, $t1, ide_r_wst_out
  nop
  li    $t1, IDE_ST_DONE
  la    $a0, ide_st_done_s
  beq   $t0, $t1, ide_r_wst_out
  nop
  la    $a0, ide_st_err_s
ide_r_wst_out:
  jal   tty_puts
  nop
  b     ide_r_w_clr
  nop
ide_r_w_err:
  li    $t0, 14
  bne   $s4, $t0, ide_r_w_clr
  nop
  lw    $t0, ide_state
  li    $t1, IDE_ST_ERR
  bne   $t0, $t1, ide_r_w_clr
  nop
  li    $a0, ' '
  jal   tty_putc
  nop
  lw    $t0, ide_lang
  bne   $t0, $zero, ide_r_w_berr
  nop
  lw    $a0, lua_err_msg
  b     ide_r_w_eout
  nop
ide_r_w_berr:
  lw    $a0, bas_err_msg
ide_r_w_eout:
  beq   $a0, $zero, ide_r_w_clr
  nop
  li    $a1, 25
  jal   tty_puts_pad
  nop
ide_r_w_clr:
  jal   ansi_clear_eol
  nop
ide_r_row_next:
  addiu $s4, $s4, 1
  b     ide_r_rows
  nop

  # Row 17: Output header
ide_r_outhdr:
  li    $a0, 17
  li    $a1, 1
  jal   ansi_goto
  nop
  la    $a0, ide_out_hdr
  jal   tty_puts
  nop

  # Rows 18..23: Captured output buffer (tail-scrolled to latest 6 lines)
  la    $s5, ide_out_buf
  # Count total '\n'-terminated lines inside ide_out_buf
  move  $t0, $s5
  move  $t1, $zero              # line count
ide_r_oc_loop:
  lbu   $t2, 0($t0)
  beq   $t2, $zero, ide_r_oc_done
  nop
  addiu $t0, $t0, 1
  li    $t3, 10
  bne   $t2, $t3, ide_r_oc_loop
  nop
  addiu $t1, $t1, 1
  b     ide_r_oc_loop
  nop
ide_r_oc_done:
  # Skip (total_lines - IDE_OUT_ROWS) leading lines so newest output shows
  addiu $t1, $t1, -IDE_OUT_ROWS
ide_r_oskip_loop:
  blez  $t1, ide_r_oskip_done
  nop
ide_r_oskip_nl:
  lbu   $t2, 0($s5)
  beq   $t2, $zero, ide_r_oskip_done
  nop
  addiu $s5, $s5, 1
  li    $t3, 10
  bne   $t2, $t3, ide_r_oskip_nl
  nop
  addiu $t1, $t1, -1
  b     ide_r_oskip_loop
  nop
ide_r_oskip_done:
  move  $s4, $zero              # output row 0..5
ide_r_out_row:
  li    $t0, IDE_OUT_ROWS
  beq   $s4, $t0, ide_r_bars
  nop
  addiu $a0, $s4, 18
  li    $a1, 1
  jal   ansi_goto
  nop
  move  $s6, $zero
ide_r_out_ch:
  lbu   $a0, 0($s5)
  beq   $a0, $zero, ide_r_out_eol
  nop
  addiu $s5, $s5, 1
  li    $t0, 10
  beq   $a0, $t0, ide_r_out_eol
  nop
  li    $t0, IDE_OUT_COLS
  slt   $t1, $s6, $t0
  beq   $t1, $zero, ide_r_out_ch
  nop
  jal   tty_putc
  nop
  addiu $s6, $s6, 1
  b     ide_r_out_ch
  nop
ide_r_out_eol:
  jal   ansi_clear_eol
  nop
  addiu $s4, $s4, 1
  b     ide_r_out_row
  nop

  # Row 24: Action toolbar; Row 25: Hint bar
ide_r_bars:
  li    $a0, 24
  li    $a1, 1
  jal   ansi_goto
  nop
  jal   ansi_inverse
  nop
  la    $a0, ide_toolbar
  jal   tty_puts
  nop
  jal   ansi_normal
  nop
  li    $a0, 25
  li    $a1, 1
  jal   ansi_goto
  nop
  la    $a0, ide_hint_bar
  jal   tty_puts
  nop
  jal   ansi_clear_eol
  nop

  # Place physical cursor inside the code pane
  lw    $t0, ide_cur_line
  lw    $t1, ide_top
  subu  $a0, $t0, $t1
  addiu $a0, $a0, 2
  lw    $a1, ide_cur_col
  addiu $a1, $a1, 6
  jal   ansi_goto
  nop

  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $s2, 20($sp)
  lw    $ra, 24($sp)
  addiu $sp, $sp, 28
  jr    $ra
  nop

# ---- Editing helpers ----
ide_toggle_bp:
  lw    $t0, ide_cur_line
  la    $t1, ide_bp
  addu  $t1, $t1, $t0
  lbu   $t2, 0($t1)
  xori  $t2, $t2, 1
  sb    $t2, 0($t1)
  jr    $ra
  nop

ide_ensure_scroll:
  lw    $t0, ide_cur_line
  lw    $t1, ide_top
  slt   $t2, $t0, $t1
  beq   $t2, $zero, ide_es_bot
  nop
  sw    $t0, ide_top
  jr    $ra
  nop
ide_es_bot:
  addiu $t1, $t1, IDE_VIEW_ROWS
  slt   $t2, $t0, $t1
  bne   $t2, $zero, ide_es_done
  nop
  addiu $t0, $t0, -IDE_VIEW_ROWS+1
  bgez  $t0, ide_es_store
  nop
  move  $t0, $zero
ide_es_store:
  sw    $t0, ide_top
ide_es_done:
  jr    $ra
  nop

# Run current program standalone on the full OS TTY (outside the IDE!).
ide_run_standalone:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s2, 0($sp)
  jal   ide_save_file
  nop
  move  $t8, $v0
  jal   ansi_clear_screen
  nop
  li    $a0, 1
  li    $a1, 1
  jal   ansi_goto
  nop
  lw    $t0, ide_lang
  bne   $t0, $zero, ide_rs_bas
  nop
  beq   $t8, $zero, ide_rs_save_err
  nop
  sw    $zero, lua_out_cb
  la    $a1, ide_fname
  move  $s2, $a1
  jal   command_lua
  nop
  b     ide_rs_wait
  nop
ide_rs_save_err:
  la    $a0, ide_err_save
  jal   tty_puts
  nop
  b     ide_rs_wait
  nop
ide_rs_bas:
  sw    $zero, bas_out_cb
  jal   ide_pack_buf
  nop
  la    $a0, ide_save_buf
  move  $a1, $v0
  jal   bas_dbg_load_buf
  nop
  jal   bas_run
  nop
ide_rs_wait:
  jal   tty_crlf
  nop
  la    $a0, press_any_key
  jal   tty_puts
  nop
ide_rs_key:
  jal   tty_getkey
  nop
  li    $t0, KEY_MOUSE
  bne   $v0, $t0, ide_rs_done
  nop
  lw    $t0, mouse_action
  beq   $t0, $zero, ide_rs_key
  nop
ide_rs_done:
  # Reset debugger state because standalone execution wiped the VM state.
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state
  lw    $s2, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# ---- Entry point: ide [FILE] ----
command_ide:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  lbu   $t0, 0($s2)
  bne   $t0, $zero, ide_open_arg
  nop
  la    $a0, ide_def_lua
  b     ide_open_go
  nop
ide_open_arg:
  move  $a0, $s2
ide_open_go:
  jal   ide_load_file
  nop
  li    $t0, 1
  sw    $t0, ide_running
  la    $a0, esc_mouse_clicks
  jal   tty_puts
  nop

ide_main_loop:
  lw    $t0, ide_running
  beq   $t0, $zero, ide_exit
  nop
  jal   ide_render
  nop
  jal   tty_getkey
  nop
  move  $s7, $v0

  # Mouse click handling
  li    $t0, KEY_MOUSE
  bne   $s7, $t0, ide_keys
  nop
  lw    $t0, mouse_action
  beq   $t0, $zero, ide_main_loop
  nop
  lw    $s5, mouse_row
  lw    $s6, mouse_column
  li    $t0, 24
  beq   $s5, $t0, ide_mouse_toolbar
  nop
  # Click inside code pane (rows 2..16)
  li    $t0, 2
  slt   $t1, $s5, $t0
  bne   $t1, $zero, ide_main_loop
  nop
  li    $t0, 17
  slt   $t1, $s5, $t0
  beq   $t1, $zero, ide_main_loop
  nop
  # Ignore clicks inside the right-hand Watch pane (cols 53..80).
  li    $t0, 53
  slt   $t1, $s6, $t0
  beq   $t1, $zero, ide_main_loop
  nop
  lw    $t2, ide_top
  addiu $t3, $s5, -2
  addu  $t2, $t2, $t3
  lw    $t4, ide_count
  slt   $t5, $t2, $t4
  beq   $t5, $zero, ide_main_loop
  nop
  sw    $t2, ide_cur_line
  # Gutter click (cols 1..4) toggles breakpoint!
  li    $t0, 5
  slt   $t1, $s6, $t0
  beq   $t1, $zero, ide_mouse_cursor
  nop
  jal   ide_toggle_bp
  nop
  b     ide_main_loop
  nop
ide_mouse_cursor:
  addiu $t3, $s6, -6
  bgez  $t3, ide_mc_ok
  nop
  move  $t3, $zero
ide_mc_ok:
  lw    $a0, ide_cur_line
  jal   ide_line_ptr
  nop
  move  $a0, $v0
  jal   str_len
  nop
  slt   $t0, $v0, $t3
  beq   $t0, $zero, ide_mc_store
  nop
  move  $t3, $v0
ide_mc_store:
  sw    $t3, ide_cur_col
  b     ide_main_loop
  nop

ide_mouse_toolbar:
  li    $t0, 7
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_run
  nop
  li    $t0, 14
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_step
  nop
  li    $t0, 19
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_bp
  nop
  li    $t0, 27
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_reset
  nop
  li    $t0, 34
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_save
  nop
  li    $t0, 41
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_lang
  nop
  li    $t0, 48
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_term
  nop
  li    $t0, 55
  slt   $t1, $s6, $t0
  bne   $t1, $zero, ide_act_quit
  nop
  b     ide_main_loop
  nop

ide_keys:
  # Ctrl shortcuts: ^R(18) Run, ^T(20) Step, ^B(2) BP, ^S(19) Save,
  #                 ^L(12) Lang, ^E(5) Term, ^Q(17)/ESC Quit
  li    $t0, 18
  beq   $s7, $t0, ide_act_run
  nop
  li    $t0, 20
  beq   $s7, $t0, ide_act_step
  nop
  li    $t0, 2
  beq   $s7, $t0, ide_act_bp
  nop
  li    $t0, 19
  beq   $s7, $t0, ide_act_save
  nop
  li    $t0, 12
  beq   $s7, $t0, ide_act_lang
  nop
  li    $t0, 5
  beq   $s7, $t0, ide_act_term
  nop
  li    $t0, 17
  beq   $s7, $t0, ide_act_quit
  nop
  li    $t0, KEY_ESCAPE
  beq   $s7, $t0, ide_act_quit
  nop

  # Arrow keys
  li    $t0, KEY_UP
  bne   $s7, $t0, ide_k_down
  nop
  lw    $t1, ide_cur_line
  blez  $t1, ide_main_loop
  nop
  addiu $t1, $t1, -1
  sw    $t1, ide_cur_line
  jal   ide_ensure_scroll
  nop
  b     ide_main_loop
  nop
ide_k_down:
  li    $t0, KEY_DOWN
  bne   $s7, $t0, ide_k_left
  nop
  lw    $t1, ide_cur_line
  addiu $t1, $t1, 1
  lw    $t2, ide_count
  slt   $t3, $t1, $t2
  beq   $t3, $zero, ide_main_loop
  nop
  sw    $t1, ide_cur_line
  jal   ide_ensure_scroll
  nop
  b     ide_main_loop
  nop
ide_k_left:
  li    $t0, KEY_LEFT
  bne   $s7, $t0, ide_k_right
  nop
  lw    $t1, ide_cur_col
  blez  $t1, ide_main_loop
  nop
  addiu $t1, $t1, -1
  sw    $t1, ide_cur_col
  b     ide_main_loop
  nop
ide_k_right:
  li    $t0, KEY_RIGHT
  bne   $s7, $t0, ide_k_enter
  nop
  lw    $a0, ide_cur_line
  jal   ide_line_ptr
  nop
  move  $a0, $v0
  jal   str_len
  nop
  lw    $t1, ide_cur_col
  slt   $t2, $t1, $v0
  beq   $t2, $zero, ide_main_loop
  nop
  addiu $t1, $t1, 1
  sw    $t1, ide_cur_col
  b     ide_main_loop
  nop

  # Enter: insert blank line below current line
ide_k_enter:
  li    $t0, 13
  beq   $s7, $t0, ide_k_insline
  nop
  li    $t0, 10
  bne   $s7, $t0, ide_k_bksp
  nop
ide_k_insline:
  lw    $s5, ide_count
  li    $t0, IDE_MAX_LINES
  slt   $t1, $s5, $t0
  beq   $t1, $zero, ide_main_loop
  nop
  lw    $s6, ide_cur_line
  addiu $s6, $s6, 1             # insertion row
  move  $t8, $s5
ide_k_sh_down:
  slt   $t0, $s6, $t8
  beq   $t0, $zero, ide_k_new_ln
  nop
  addiu $a0, $t8, -1
  jal   ide_line_ptr
  nop
  move  $a1, $v0
  move  $a0, $t8
  jal   ide_line_ptr
  nop
  move  $a0, $v0
  li    $a2, IDE_LINE_CAP-1
  jal   str_copy_n
  nop
  la    $t1, ide_bp
  addu  $t2, $t1, $t8
  lbu   $t3, -1($t2)
  sb    $t3, 0($t2)
  addiu $t8, $t8, -1
  b     ide_k_sh_down
  nop
ide_k_new_ln:
  move  $a0, $s6
  jal   ide_line_ptr
  nop
  sb    $zero, 0($v0)
  la    $t1, ide_bp
  addu  $t2, $t1, $s6
  sb    $zero, 0($t2)
  addiu $s5, $s5, 1
  sw    $s5, ide_count
  sw    $s6, ide_cur_line
  sw    $zero, ide_cur_col
  li    $t0, 1
  sw    $t0, ide_dirty
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state
  jal   ide_ensure_scroll
  nop
  b     ide_main_loop
  nop

  # Backspace: delete char before cursor
ide_k_bksp:
  li    $t0, 8
  beq   $s7, $t0, ide_k_do_bs
  nop
  li    $t0, 127
  bne   $s7, $t0, ide_k_char
  nop
ide_k_do_bs:
  lw    $a0, ide_cur_line
  jal   ide_line_ptr
  nop
  move  $s6, $v0
  move  $a0, $s6
  jal   str_len
  nop
  lw    $s5, ide_cur_col
  slt   $t0, $v0, $s5
  beq   $t0, $zero, ide_k_bs_chk
  nop
  move  $s5, $v0
ide_k_bs_chk:
  blez  $s5, ide_main_loop
  nop
  addu  $t0, $s6, $s5
  addiu $t0, $t0, -1
ide_k_bs_shift:
  lbu   $t1, 1($t0)
  sb    $t1, 0($t0)
  addiu $t0, $t0, 1
  bne   $t1, $zero, ide_k_bs_shift
  nop
  addiu $s5, $s5, -1
  sw    $s5, ide_cur_col
  li    $t0, 1
  sw    $t0, ide_dirty
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state
  b     ide_main_loop
  nop

  # Printable ASCII insert
ide_k_char:
  li    $t0, 32
  slt   $t1, $s7, $t0
  bne   $t1, $zero, ide_main_loop
  nop
  li    $t0, 127
  slt   $t1, $s7, $t0
  beq   $t1, $zero, ide_main_loop
  nop
  lw    $a0, ide_cur_line
  jal   ide_line_ptr
  nop
  move  $s6, $v0
  move  $a0, $s6
  jal   str_len
  nop
  li    $t0, IDE_LINE_CAP-2
  slt   $t1, $v0, $t0
  beq   $t1, $zero, ide_main_loop
  nop
  lw    $s5, ide_cur_col
  slt   $t2, $v0, $s5
  beq   $t2, $zero, ide_k_ins_ok
  nop
  move  $s5, $v0
ide_k_ins_ok:
  move  $t0, $v0
ide_k_ins_sh:
  slt   $t1, $t0, $s5
  bne   $t1, $zero, ide_k_ins_put
  nop
  addu  $t2, $s6, $t0
  lbu   $t3, 0($t2)
  sb    $t3, 1($t2)
  addiu $t0, $t0, -1
  b     ide_k_ins_sh
  nop
ide_k_ins_put:
  addu  $t2, $s6, $s5
  sb    $s7, 0($t2)
  addiu $s5, $s5, 1
  sw    $s5, ide_cur_col
  li    $t0, 1
  sw    $t0, ide_dirty
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state
  b     ide_main_loop
  nop

ide_act_run:
  jal   ide_dbg_run
  nop
  b     ide_main_loop
  nop
ide_act_step:
  jal   ide_dbg_step
  nop
  b     ide_main_loop
  nop
ide_act_bp:
  jal   ide_toggle_bp
  nop
  b     ide_main_loop
  nop
ide_act_reset:
  jal   ide_dbg_init
  nop
  b     ide_main_loop
  nop
ide_act_save:
  jal   ide_save_file
  nop
  b     ide_main_loop
  nop
ide_act_lang:
  lw    $t0, ide_lang
  xori  $t0, $t0, 1
  sw    $t0, ide_lang
  sw    $zero, ide_loaded
  sw    $zero, ide_dbg_pc
  jal   ide_out_clear
  nop
  li    $t0, IDE_ST_IDLE
  sw    $t0, ide_state
  b     ide_main_loop
  nop
ide_act_term:
  jal   ide_run_standalone
  nop
  b     ide_main_loop
  nop
ide_act_quit:
  sw    $zero, ide_running
  b     ide_main_loop
  nop

ide_exit:
  sw    $zero, lua_out_cb
  sw    $zero, bas_out_cb
  la    $a0, esc_mouse_off
  jal   tty_puts
  nop
  jal   ansi_clear_screen
  nop
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop
