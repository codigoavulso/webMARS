# ============================================================
# MARS-OS 1.3 - Lua subset interpreter and debugger engine
#
# Runs standalone from the shell (`lua [FILE]`) with an
# interactive REPL when invoked without arguments, and exposes
# single-line stepping and live variable inspection for the IDE.
#
# Types: 0 = nil, 1 = integer, 2 = boolean, 3 = string (offset
#        into lua_str_pool).
# ============================================================

.eqv LUA_MAX_LINES  64
.eqv LUA_LINE_CAP   64
.eqv LUA_MAX_VARS   32
.eqv LUA_NAME_CAP   16
.eqv LUA_STR_CAP    2048
.eqv LUA_MAX_FOR    8
.eqv LUA_MAX_WHILE  8
.eqv LUA_MAX_CALLS  16
.eqv LUA_MAX_FUNCS  12
.eqv LUA_MAX_PARAMS 4

.eqv LT_NIL  0
.eqv LT_INT  1
.eqv LT_BOOL 2
.eqv LT_STR  3

.data
.align 2
lua_lines:      .space 4096    # LUA_MAX_LINES * LUA_LINE_CAP
lua_line_count: .word 0
lua_pc:         .word 0
lua_dbg_done:   .word 0
lua_dbg_err:    .word 0
lua_err_msg:    .word 0
lua_jumped:     .word 0
lua_out_cb:     .word 0        # optional char callback (a0 = byte)

# Variables
lua_var_names:  .space 512     # LUA_MAX_VARS * LUA_NAME_CAP
lua_var_types:  .space 128     # LUA_MAX_VARS words
lua_var_vals:   .space 128     # LUA_MAX_VARS words
lua_var_count:  .word 0

# String pool
lua_str_pool:   .space LUA_STR_CAP
lua_str_top:    .word 0

# Control stacks
lua_for_var:    .space 32      # var index
lua_for_limit:  .space 32
lua_for_step:   .space 32
lua_for_pc:     .space 32      # line index of 'for'
lua_for_sp:     .word 0

lua_while_pc:   .space 32      # line index of 'while'
lua_while_sp:   .word 0

lua_if_pc:      .space 32      # line index of open multi-line if/else
lua_if_sp:      .word 0

# User function table: name, body_start_pc, param_count, param names
lua_fn_names:   .space 192     # 12 * 16
lua_fn_pc:      .space 48      # 12 words
lua_fn_nparams: .space 48      # 12 words
lua_fn_params:  .space 768     # 12 * 4 * 16
lua_fn_count:   .word 0

# Call stack (supports recursion up to LUA_MAX_CALLS)
# Each frame stores: ret_pc, ret_for_sp, ret_while_sp, saved_nparams,
# and up to 4 saved (var_idx, old_type, old_val) triples.
lua_call_ret_pc:  .space 64    # 16 words
lua_call_for_sp:  .space 64
lua_call_whl_sp:  .space 64
lua_call_if_sp:   .space 64
lua_call_np:      .space 64
lua_call_pidx:    .space 256   # 16 * 4 words
lua_call_ptype:   .space 256   # 16 * 4 words
lua_call_pval:    .space 256   # 16 * 4 words
lua_call_sp:      .word 0
lua_has_retval:   .word 0
lua_retval_type:  .word 0
lua_retval_val:   .word 0
lua_ret_active:   .word 0      # 1 if a return just unwound into an expr call

# Scratch buffers
lua_tok_buf:    .space 64
lua_tmp_buf:    .space 64
lua_repl_buf:   .space 128

cmd_lua:        .asciiz "lua"
lua_banner:     .asciiz "MARS-OS Lua 1.0  (exit/quit or Ctrl-C to leave)\r\n"
lua_prompt:     .asciiz "lua> "
lua_bye_msg:    .asciiz "lua: back to shell\r\n"
lua_err_pref:   .asciiz "lua error line "
lua_err_sep:    .asciiz ": "
lua_err_syntax: .asciiz "syntax error"
lua_err_div0:   .asciiz "division by zero"
lua_err_vars:   .asciiz "too many variables"
lua_err_str:    .asciiz "string pool full"
lua_err_stack:  .asciiz "stack overflow"
lua_err_fn:     .asciiz "too many functions"
lua_err_undef:  .asciiz "undefined function"
lua_kw_local:   .asciiz "local"
lua_kw_if:      .asciiz "if"
lua_kw_then:    .asciiz "then"
lua_kw_elseif:  .asciiz "elseif"
lua_kw_else:    .asciiz "else"
lua_kw_end:     .asciiz "end"
lua_kw_while:   .asciiz "while"
lua_kw_for:     .asciiz "for"
lua_kw_do:      .asciiz "do"
lua_kw_break:   .asciiz "break"
lua_kw_func:    .asciiz "function"
lua_kw_return:  .asciiz "return"
lua_kw_true:    .asciiz "true"
lua_kw_false:   .asciiz "false"
lua_kw_nil:     .asciiz "nil"
lua_kw_and:     .asciiz "and"
lua_kw_or:      .asciiz "or"
lua_kw_not:     .asciiz "not"
lua_kw_exit:    .asciiz "exit"
lua_kw_quit:    .asciiz "quit"
lua_fn_print:   .asciiz "print"
lua_fn_iowrite: .asciiz "io.write"
lua_fn_tostr:   .asciiz "tostring"
lua_fn_tonum:   .asciiz "tonumber"
lua_fn_type:    .asciiz "type"
lua_fn_mabs:    .asciiz "math.abs"
lua_fn_mmin:    .asciiz "math.min"
lua_fn_mmax:    .asciiz "math.max"
lua_fn_mrand:   .asciiz "math.random"
lua_fn_slen:    .asciiz "string.len"
lua_fn_ostime:  .asciiz "os.time"
lua_ty_nil:     .asciiz "nil"
lua_ty_num:     .asciiz "number"
lua_ty_bool:    .asciiz "boolean"
lua_ty_str:     .asciiz "string"
lua_str_true:   .asciiz "true"
lua_str_false:  .asciiz "false"
lua_str_nil:    .asciiz "nil"
.align 2

.text

# ---- Output helpers (routed to lua_out_cb when running inside IDE) ----
lua_emit_char:
  lw    $t0, lua_out_cb
  beq   $t0, $zero, lua_emit_char_tty
  nop
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jalr  $t0
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop
lua_emit_char_tty:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   tty_putc
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

lua_emit_str:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
lua_emit_str_loop:
  lbu   $a0, 0($s7)
  beq   $a0, $zero, lua_emit_str_done
  nop
  jal   lua_emit_char
  nop
  addiu $s7, $s7, 1
  b     lua_emit_str_loop
  nop
lua_emit_str_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

lua_emit_crlf:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  lw    $t0, lua_out_cb
  bne   $t0, $zero, lua_emit_lf_only
  nop
  li    $a0, 13
  jal   lua_emit_char
  nop
lua_emit_lf_only:
  li    $a0, 10
  jal   lua_emit_char
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# a0 = value, a1 = type. Emits textual representation.
lua_emit_val:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  move  $s7, $a1
  li    $t0, LT_NIL
  bne   $s7, $t0, lua_ev_bool
  nop
  la    $a0, lua_str_nil
  jal   lua_emit_str
  nop
  b     lua_ev_done
  nop
lua_ev_bool:
  li    $t0, LT_BOOL
  bne   $s7, $t0, lua_ev_str
  nop
  beq   $s6, $zero, lua_ev_false
  nop
  la    $a0, lua_str_true
  b     lua_ev_bool_go
  nop
lua_ev_false:
  la    $a0, lua_str_false
lua_ev_bool_go:
  jal   lua_emit_str
  nop
  b     lua_ev_done
  nop
lua_ev_str:
  li    $t0, LT_STR
  bne   $s7, $t0, lua_ev_int
  nop
  la    $a0, lua_str_pool
  addu  $a0, $a0, $s6
  jal   lua_emit_str
  nop
  b     lua_ev_done
  nop
lua_ev_int:
  bgez  $s6, lua_ev_uint
  nop
  li    $a0, '-'
  jal   lua_emit_char
  nop
  subu  $s6, $zero, $s6
lua_ev_uint:
  la    $a0, lua_tmp_buf
  move  $a1, $s6
  jal   uint_to_text
  nop
  la    $t0, lua_tmp_buf
  addu  $t0, $t0, $v0
  sb    $zero, 0($t0)
  la    $a0, lua_tmp_buf
  jal   lua_emit_str
  nop
lua_ev_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# ---- String pool helpers ----
# a0 = C string. v0 = offset in lua_str_pool.
lua_str_intern:
  lw    $t0, lua_str_top
  move  $v0, $t0
  la    $t1, lua_str_pool
  addu  $t1, $t1, $t0
  move  $t2, $a0
lua_si_loop:
  lbu   $t3, 0($t2)
  li    $t4, LUA_STR_CAP-2
  slt   $t5, $t0, $t4
  beq   $t5, $zero, lua_si_full
  nop
  sb    $t3, 0($t1)
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  addiu $t2, $t2, 1
  bne   $t3, $zero, lua_si_loop
  nop
  sw    $t0, lua_str_top
  jr    $ra
  nop
lua_si_full:
  sb    $zero, 0($t1)
  la    $t0, lua_err_str
  sw    $t0, lua_err_msg
  li    $t0, 1
  sw    $t0, lua_dbg_err
  jr    $ra
  nop

# Converts (a0=val, a1=type) to string bytes at a2 (max 60 bytes). v0 = len.
lua_val_to_cstr:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  move  $s6, $a1
  move  $s7, $a2
  li    $t0, LT_STR
  bne   $s6, $t0, lua_v2s_bool
  nop
  la    $a1, lua_str_pool
  addu  $a1, $a1, $s5
  move  $a0, $s7
  li    $a2, 60
  jal   str_copy_n
  nop
  move  $a0, $s7
  jal   str_len
  nop
  b     lua_v2s_done
  nop
lua_v2s_bool:
  li    $t0, LT_BOOL
  bne   $s6, $t0, lua_v2s_nil
  nop
  la    $a1, lua_str_false
  beq   $s5, $zero, lua_v2s_cp
  nop
  la    $a1, lua_str_true
  b     lua_v2s_cp
  nop
lua_v2s_nil:
  li    $t0, LT_NIL
  bne   $s6, $t0, lua_v2s_int
  nop
  la    $a1, lua_str_nil
lua_v2s_cp:
  move  $a0, $s7
  li    $a2, 16
  jal   str_copy_n
  nop
  move  $a0, $s7
  jal   str_len
  nop
  b     lua_v2s_done
  nop
lua_v2s_int:
  move  $t8, $s7
  bgez  $s5, lua_v2s_uint
  nop
  li    $t0, '-'
  sb    $t0, 0($t8)
  addiu $t8, $t8, 1
  subu  $s5, $zero, $s5
lua_v2s_uint:
  move  $a0, $t8
  move  $a1, $s5
  jal   uint_to_text
  nop
  addu  $t0, $t8, $v0
  sb    $zero, 0($t0)
  subu  $v0, $t0, $s7
lua_v2s_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- Variable table helpers ----
lua_var_name_ptr:
  li    $t0, LUA_NAME_CAP
  mul   $t0, $a0, $t0
  la    $v0, lua_var_names
  addu  $v0, $v0, $t0
  jr    $ra
  nop

# a0 = name. v0 = index or -1.
lua_var_find:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  lw    $s6, lua_var_count
  move  $s7, $zero
lua_vf_loop:
  slt   $t0, $s7, $s6
  beq   $t0, $zero, lua_vf_none
  nop
  move  $a0, $s7
  jal   lua_var_name_ptr
  nop
  move  $a0, $s5
  move  $a1, $v0
  jal   str_equal
  nop
  bne   $v0, $zero, lua_vf_hit
  nop
  addiu $s7, $s7, 1
  b     lua_vf_loop
  nop
lua_vf_hit:
  move  $v0, $s7
  b     lua_vf_done
  nop
lua_vf_none:
  li    $v0, -1
lua_vf_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# a0 = name. v0 = index (allocates if missing, or -1 if full).
lua_var_get_or_alloc:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  jal   lua_var_find
  nop
  bgez  $v0, lua_vga_done
  nop
  lw    $s7, lua_var_count
  li    $t0, LUA_MAX_VARS
  slt   $t1, $s7, $t0
  bne   $t1, $zero, lua_vga_new
  nop
  la    $t0, lua_err_vars
  sw    $t0, lua_err_msg
  li    $t0, 1
  sw    $t0, lua_dbg_err
  li    $v0, -1
  b     lua_vga_done
  nop
lua_vga_new:
  move  $a0, $s7
  jal   lua_var_name_ptr
  nop
  move  $a0, $v0
  move  $a1, $s6
  li    $a2, LUA_NAME_CAP-1
  jal   str_copy_n
  nop
  sll   $t0, $s7, 2
  la    $t1, lua_var_types
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  la    $t1, lua_var_vals
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  addiu $t2, $s7, 1
  sw    $t2, lua_var_count
  move  $v0, $s7
lua_vga_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = idx, a1 = val, a2 = type
lua_var_set:
  bltz  $a0, lua_vs_done
  nop
  sll   $t0, $a0, 2
  la    $t1, lua_var_vals
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  la    $t1, lua_var_types
  addu  $t1, $t1, $t0
  sw    $a2, 0($t1)
lua_vs_done:
  jr    $ra
  nop

# a0 = idx. v0 = val, v1 = type.
lua_var_get:
  bltz  $a0, lua_vg_nil
  nop
  sll   $t0, $a0, 2
  la    $t1, lua_var_vals
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  la    $t1, lua_var_types
  addu  $t1, $t1, $t0
  lw    $v1, 0($t1)
  jr    $ra
  nop
lua_vg_nil:
  move  $v0, $zero
  move  $v1, $zero
  jr    $ra
  nop

# ---- Line table helpers ----
lua_line_ptr:
  li    $t0, LUA_LINE_CAP
  mul   $t0, $a0, $t0
  la    $v0, lua_lines
  addu  $v0, $v0, $t0
  jr    $ra
  nop

# a0 = buffer, a1 = byte length. Splits into lua_lines.
lua_dbg_load_buf:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $a0
  move  $s4, $a1
  sw    $zero, lua_line_count
  move  $s5, $zero              # read offset
  move  $s6, $zero              # line index
lua_lb_next:
  li    $t0, LUA_MAX_LINES
  beq   $s6, $t0, lua_lb_done
  nop
  move  $a0, $s6
  jal   lua_line_ptr
  nop
  move  $s7, $v0
  move  $t8, $zero              # col
lua_lb_ch:
  slt   $t0, $s5, $s4
  beq   $t0, $zero, lua_lb_eof
  nop
  addu  $t1, $s3, $s5
  lbu   $t2, 0($t1)
  addiu $s5, $s5, 1
  li    $t0, 13
  beq   $t2, $t0, lua_lb_ch
  nop
  li    $t0, 10
  beq   $t2, $t0, lua_lb_eol
  nop
  li    $t0, LUA_LINE_CAP-1
  slt   $t1, $t8, $t0
  beq   $t1, $zero, lua_lb_ch
  nop
  addu  $t3, $s7, $t8
  sb    $t2, 0($t3)
  addiu $t8, $t8, 1
  b     lua_lb_ch
  nop
lua_lb_eol:
  addu  $t3, $s7, $t8
  sb    $zero, 0($t3)
  addiu $s6, $s6, 1
  b     lua_lb_next
  nop
lua_lb_eof:
  beq   $t8, $zero, lua_lb_done
  nop
  addu  $t3, $s7, $t8
  sb    $zero, 0($t3)
  addiu $s6, $s6, 1
lua_lb_done:
  sw    $s6, lua_line_count
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

lua_dbg_reset:
  sw    $zero, lua_pc
  sw    $zero, lua_dbg_done
  sw    $zero, lua_dbg_err
  sw    $zero, lua_err_msg
  sw    $zero, lua_jumped
  sw    $zero, lua_var_count
  sw    $zero, lua_str_top
  sw    $zero, lua_for_sp
  sw    $zero, lua_while_sp
  sw    $zero, lua_if_sp
  sw    $zero, lua_fn_count
  sw    $zero, lua_call_sp
  sw    $zero, lua_has_retval
  sw    $zero, lua_ret_active
  jr    $ra
  nop

# ---- Lexing helpers (operate on $s1 cursor) ----
lua_skip_ws:
lua_skip_ws_loop:
  lbu   $t0, 0($s1)
  li    $t1, ' '
  beq   $t0, $t1, lua_skip_ws_inc
  nop
  li    $t1, 9
  beq   $t0, $t1, lua_skip_ws_inc
  nop
  li    $t1, 13
  beq   $t0, $t1, lua_skip_ws_inc
  nop
  jr    $ra
  nop
lua_skip_ws_inc:
  addiu $s1, $s1, 1
  b     lua_skip_ws_loop
  nop

# a0 = char. v0 = 1 if identifier char (alpha, digit, '_', '.').
lua_is_ident_ch:
  li    $t0, '_'
  beq   $a0, $t0, lua_ii_yes
  nop
  li    $t0, '0'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_no
  nop
  li    $t0, ':'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_yes
  nop
  li    $t0, 'A'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_no
  nop
  li    $t0, '['
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_yes
  nop
  li    $t0, 'a'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_no
  nop
  li    $t0, '{'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ii_yes
  nop
lua_ii_no:
  move  $v0, $zero
  jr    $ra
  nop
lua_ii_yes:
  li    $v0, 1
  jr    $ra
  nop

# Reads an identifier (optionally dotted like math.abs) into a0. v0 = length.
lua_read_ident:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_skip_ws
  nop
  move  $s5, $a0
  move  $s6, $zero
  lbu   $a0, 0($s1)
  li    $t0, '0'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ri_first
  nop
  li    $t0, ':'
  slt   $t1, $a0, $t0
  bne   $t1, $zero, lua_ri_done
  nop
lua_ri_first:
  jal   lua_is_ident_ch
  nop
  beq   $v0, $zero, lua_ri_done
  nop
lua_ri_loop:
  lbu   $s7, 0($s1)
  li    $t0, '.'
  bne   $s7, $t0, lua_ri_chk
  nop
  # Allow single dot for library names (math.abs), NOT '..' concat!
  lbu   $t1, 1($s1)
  beq   $t1, $t0, lua_ri_done
  nop
  b     lua_ri_take
  nop
lua_ri_chk:
  move  $a0, $s7
  jal   lua_is_ident_ch
  nop
  beq   $v0, $zero, lua_ri_done
  nop
lua_ri_take:
  li    $t0, 62
  slt   $t1, $s6, $t0
  beq   $t1, $zero, lua_ri_skip
  nop
  addu  $t2, $s5, $s6
  sb    $s7, 0($t2)
  addiu $s6, $s6, 1
lua_ri_skip:
  addiu $s1, $s1, 1
  b     lua_ri_loop
  nop
lua_ri_done:
  addu  $t2, $s5, $s6
  sb    $zero, 0($t2)
  move  $v0, $s6
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# Peeks word and compares with a0 keyword. Consumes if matched. v0 = 1/0.
lua_match_kw:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  move  $s6, $s1                # save cursor
  la    $a0, lua_tok_buf
  jal   lua_read_ident
  nop
  beq   $v0, $zero, lua_mk_no
  nop
  la    $a0, lua_tok_buf
  move  $a1, $s5
  jal   str_equal
  nop
  bne   $v0, $zero, lua_mk_yes
  nop
lua_mk_no:
  move  $s1, $s6
  move  $v0, $zero
  b     lua_mk_done
  nop
lua_mk_yes:
  li    $v0, 1
lua_mk_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# Truthiness: nil and false are falsy; everything else (incl. 0 and "") is truthy.
# a0 = val, a1 = type. v0 = 1/0.
lua_is_truthy:
  li    $t0, LT_NIL
  beq   $a1, $t0, lua_it_no
  nop
  li    $t0, LT_BOOL
  bne   $a1, $t0, lua_it_yes
  nop
  beq   $a0, $zero, lua_it_no
  nop
lua_it_yes:
  li    $v0, 1
  jr    $ra
  nop
lua_it_no:
  move  $v0, $zero
  jr    $ra
  nop

# Set syntax error with message a0.
lua_set_err:
  sw    $a0, lua_err_msg
  li    $t0, 1
  sw    $t0, lua_dbg_err
  jr    $ra
  nop

# ---- Function table helpers ----
lua_fn_name_ptr:
  li    $t0, LUA_NAME_CAP
  mul   $t0, $a0, $t0
  la    $v0, lua_fn_names
  addu  $v0, $v0, $t0
  jr    $ra
  nop

# a0 = fn_idx, a1 = param_idx. v0 = name ptr.
lua_fn_param_ptr:
  li    $t0, LUA_MAX_PARAMS
  mul   $t0, $a0, $t0
  addu  $t0, $t0, $a1
  li    $t1, LUA_NAME_CAP
  mul   $t0, $t0, $t1
  la    $v0, lua_fn_params
  addu  $v0, $v0, $t0
  jr    $ra
  nop

# a0 = name. v0 = fn_idx or -1.
lua_fn_find:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  lw    $s6, lua_fn_count
  move  $s7, $zero
lua_ff_loop:
  slt   $t0, $s7, $s6
  beq   $t0, $zero, lua_ff_none
  nop
  move  $a0, $s7
  jal   lua_fn_name_ptr
  nop
  move  $a0, $s5
  move  $a1, $v0
  jal   str_equal
  nop
  bne   $v0, $zero, lua_ff_hit
  nop
  addiu $s7, $s7, 1
  b     lua_ff_loop
  nop
lua_ff_hit:
  move  $v0, $s7
  b     lua_ff_done
  nop
lua_ff_none:
  li    $v0, -1
lua_ff_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- Recursive descent expression evaluator ----
# Returns v0 = val, v1 = type. Advances $s1.

lua_eval_expr:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_eval_and
  nop
  move  $s4, $v0
  move  $s5, $v1
lua_or_loop:
  la    $a0, lua_kw_or
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_or_done
  nop
  move  $a0, $s4
  move  $a1, $s5
  jal   lua_is_truthy
  nop
  move  $s6, $v0
  jal   lua_eval_and
  nop
  bne   $s6, $zero, lua_or_loop
  nop
  move  $s4, $v0
  move  $s5, $v1
  b     lua_or_loop
  nop
lua_or_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

lua_eval_and:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_eval_cmp
  nop
  move  $s4, $v0
  move  $s5, $v1
lua_and_loop:
  la    $a0, lua_kw_and
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_and_done
  nop
  move  $a0, $s4
  move  $a1, $s5
  jal   lua_is_truthy
  nop
  move  $s6, $v0
  jal   lua_eval_cmp
  nop
  beq   $s6, $zero, lua_and_loop
  nop
  move  $s4, $v0
  move  $s5, $v1
  b     lua_and_loop
  nop
lua_and_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

lua_eval_cmp:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_eval_concat
  nop
  move  $s4, $v0
  move  $s5, $v1
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  lbu   $t1, 1($s1)
  li    $s3, 0                  # op code: 1== 2~= 3< 4<= 5> 6>=
  li    $t2, '='
  bne   $t0, $t2, lua_cmp_ne
  nop
  bne   $t1, $t2, lua_cmp_done
  nop
  li    $s3, 1
  addiu $s1, $s1, 2
  b     lua_cmp_rhs
  nop
lua_cmp_ne:
  li    $t2, '~'
  bne   $t0, $t2, lua_cmp_lt
  nop
  li    $t2, '='
  bne   $t1, $t2, lua_cmp_done
  nop
  li    $s3, 2
  addiu $s1, $s1, 2
  b     lua_cmp_rhs
  nop
lua_cmp_lt:
  li    $t2, '<'
  bne   $t0, $t2, lua_cmp_gt
  nop
  li    $t2, '='
  bne   $t1, $t2, lua_cmp_lt1
  nop
  li    $s3, 4
  addiu $s1, $s1, 2
  b     lua_cmp_rhs
  nop
lua_cmp_lt1:
  li    $s3, 3
  addiu $s1, $s1, 1
  b     lua_cmp_rhs
  nop
lua_cmp_gt:
  li    $t2, '>'
  bne   $t0, $t2, lua_cmp_done
  nop
  li    $t2, '='
  bne   $t1, $t2, lua_cmp_gt1
  nop
  li    $s3, 6
  addiu $s1, $s1, 2
  b     lua_cmp_rhs
  nop
lua_cmp_gt1:
  li    $s3, 5
  addiu $s1, $s1, 1
lua_cmp_rhs:
  jal   lua_eval_concat
  nop
  move  $s6, $v0
  move  $s7, $v1
  li    $t0, 1
  bne   $s3, $t0, lua_cmp_op2
  nop
  bne   $s5, $s7, lua_cmp_false
  nop
  li    $t0, LT_STR
  bne   $s5, $t0, lua_cmp_eq_val
  nop
  la    $a0, lua_str_pool
  addu  $a0, $a0, $s4
  la    $a1, lua_str_pool
  addu  $a1, $a1, $s6
  jal   str_equal
  nop
  move  $s4, $v0
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_eq_val:
  beq   $s4, $s6, lua_cmp_true
  nop
  b     lua_cmp_false
  nop
lua_cmp_op2:
  li    $t0, 2
  bne   $s3, $t0, lua_cmp_op3
  nop
  bne   $s5, $s7, lua_cmp_true
  nop
  li    $t0, LT_STR
  bne   $s5, $t0, lua_cmp_ne_val
  nop
  la    $a0, lua_str_pool
  addu  $a0, $a0, $s4
  la    $a1, lua_str_pool
  addu  $a1, $a1, $s6
  jal   str_equal
  nop
  xori  $s4, $v0, 1
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_ne_val:
  bne   $s4, $s6, lua_cmp_true
  nop
  b     lua_cmp_false
  nop
lua_cmp_op3:
  li    $t0, 3
  bne   $s3, $t0, lua_cmp_op4
  nop
  slt   $s4, $s4, $s6
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_op4:
  li    $t0, 4
  bne   $s3, $t0, lua_cmp_op5
  nop
  slt   $t0, $s6, $s4
  xori  $s4, $t0, 1
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_op5:
  li    $t0, 5
  bne   $s3, $t0, lua_cmp_op6
  nop
  slt   $s4, $s6, $s4
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_op6:
  slt   $t0, $s4, $s6
  xori  $s4, $t0, 1
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_true:
  li    $s4, 1
  li    $s5, LT_BOOL
  b     lua_cmp_done
  nop
lua_cmp_false:
  move  $s4, $zero
  li    $s5, LT_BOOL
lua_cmp_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

lua_eval_concat:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  jal   lua_eval_add
  nop
  move  $s4, $v0
  move  $s5, $v1
lua_cat_loop:
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '.'
  bne   $t0, $t1, lua_cat_done
  nop
  lbu   $t0, 1($s1)
  bne   $t0, $t1, lua_cat_done
  nop
  addiu $s1, $s1, 2
  jal   lua_eval_add
  nop
  move  $s6, $v0
  move  $s7, $v1
  # Allocate combined string in pool
  move  $a0, $s4
  move  $a1, $s5
  la    $a2, lua_tmp_buf
  jal   lua_val_to_cstr
  nop
  la    $a0, lua_tmp_buf
  jal   lua_str_intern
  nop
  sw    $v0, 0($sp)             # save new string start offset
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, lua_cat_err
  nop
  # Overwrite trailing NUL of first part by backing up lua_str_top
  lw    $t0, lua_str_top
  blez  $t0, lua_cat_second
  nop
  addiu $t0, $t0, -1
  sw    $t0, lua_str_top
lua_cat_second:
  move  $a0, $s6
  move  $a1, $s7
  la    $a2, lua_tmp_buf
  jal   lua_val_to_cstr
  nop
  la    $a0, lua_tmp_buf
  jal   lua_str_intern
  nop
  lw    $s4, 0($sp)
  li    $s5, LT_STR
  b     lua_cat_loop
  nop
lua_cat_err:
  lw    $s4, 0($sp)
  li    $s5, LT_STR
  b     lua_cat_done
  nop
lua_cat_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

lua_eval_add:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_eval_mul
  nop
  move  $s4, $v0
  move  $s5, $v1
lua_add_loop:
  jal   lua_skip_ws
  nop
  lbu   $s6, 0($s1)
  li    $t0, '+'
  beq   $s6, $t0, lua_add_go
  nop
  li    $t0, '-'
  bne   $s6, $t0, lua_add_done
  nop
  lbu   $t1, 1($s1)
  beq   $t1, $t0, lua_add_done   # '--' starts a comment!
  nop
lua_add_go:
  addiu $s1, $s1, 1
  jal   lua_eval_mul
  nop
  li    $t0, '+'
  bne   $s6, $t0, lua_add_sub
  nop
  addu  $s4, $s4, $v0
  b     lua_add_int
  nop
lua_add_sub:
  subu  $s4, $s4, $v0
lua_add_int:
  li    $s5, LT_INT
  b     lua_add_loop
  nop
lua_add_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

lua_eval_mul:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_eval_unary
  nop
  move  $s4, $v0
  move  $s5, $v1
lua_mul_loop:
  jal   lua_skip_ws
  nop
  lbu   $s6, 0($s1)
  li    $t0, '*'
  beq   $s6, $t0, lua_mul_go
  nop
  li    $t0, '/'
  beq   $s6, $t0, lua_mul_go
  nop
  li    $t0, '%'
  bne   $s6, $t0, lua_mul_done
  nop
lua_mul_go:
  addiu $s1, $s1, 1
  jal   lua_eval_unary
  nop
  move  $s7, $v0
  li    $t0, '*'
  bne   $s6, $t0, lua_mul_div
  nop
  mul   $s4, $s4, $s7
  b     lua_mul_int
  nop
lua_mul_div:
  beq   $s7, $zero, lua_mul_div0
  nop
  div   $s4, $s7
  li    $t0, '/'
  bne   $s6, $t0, lua_mul_mod
  nop
  mflo  $s4
  b     lua_mul_int
  nop
lua_mul_mod:
  mfhi  $s4
lua_mul_int:
  li    $s5, LT_INT
  b     lua_mul_loop
  nop
lua_mul_div0:
  la    $a0, lua_err_div0
  jal   lua_set_err
  nop
  move  $s4, $zero
  li    $s5, LT_INT
lua_mul_done:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

lua_eval_unary:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '-'
  bne   $t0, $t1, lua_un_len
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_unary
  nop
  subu  $v0, $zero, $v0
  li    $v1, LT_INT
  b     lua_un_done
  nop
lua_un_len:
  li    $t1, '#'
  bne   $t0, $t1, lua_un_not
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_unary
  nop
  li    $t0, LT_STR
  bne   $v1, $t0, lua_un_len0
  nop
  la    $a0, lua_str_pool
  addu  $a0, $a0, $v0
  jal   str_len
  nop
  li    $v1, LT_INT
  b     lua_un_done
  nop
lua_un_len0:
  move  $v0, $zero
  li    $v1, LT_INT
  b     lua_un_done
  nop
lua_un_not:
  la    $a0, lua_kw_not
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_un_atom
  nop
  jal   lua_eval_unary
  nop
  move  $a0, $v0
  move  $a1, $v1
  jal   lua_is_truthy
  nop
  xori  $v0, $v0, 1
  li    $v1, LT_BOOL
  b     lua_un_done
  nop
lua_un_atom:
  jal   lua_eval_primary
  nop
lua_un_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

lua_eval_primary:
  addiu $sp, $sp, -40
  sw    $ra, 36($sp)
  sw    $s3, 32($sp)
  sw    $s4, 28($sp)
  sw    $s5, 24($sp)
  sw    $s6, 20($sp)
  sw    $s7, 16($sp)
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  beq   $t0, $zero, lua_pr_nil
  nop

  # Parenthesized expression
  li    $t1, '('
  bne   $t0, $t1, lua_pr_str
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_expr
  nop
  move  $s4, $v0
  move  $s5, $v1
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ')'
  bne   $t0, $t1, lua_pr_ret
  nop
  addiu $s1, $s1, 1
  b     lua_pr_ret
  nop

  # String literal "..." or '...'
lua_pr_str:
  li    $t1, '"'
  beq   $t0, $t1, lua_pr_str_go
  nop
  li    $t1, 39
  bne   $t0, $t1, lua_pr_num
  nop
lua_pr_str_go:
  move  $s3, $t0                # quote char
  addiu $s1, $s1, 1
  lw    $s4, lua_str_top
  la    $t2, lua_str_pool
  addu  $t2, $t2, $s4
  move  $t3, $s4
lua_pr_str_loop:
  lbu   $t4, 0($s1)
  beq   $t4, $zero, lua_pr_str_end
  nop
  beq   $t4, $s3, lua_pr_str_close
  nop
  li    $t5, 92                 # backslash
  bne   $t4, $t5, lua_pr_str_put
  nop
  addiu $s1, $s1, 1
  lbu   $t4, 0($s1)
  beq   $t4, $zero, lua_pr_str_end
  nop
  li    $t5, 'n'
  bne   $t4, $t5, lua_pr_str_esc_t
  nop
  li    $t4, 10
  b     lua_pr_str_put
  nop
lua_pr_str_esc_t:
  li    $t5, 't'
  bne   $t4, $t5, lua_pr_str_put
  nop
  li    $t4, 9
lua_pr_str_put:
  li    $t5, LUA_STR_CAP-2
  slt   $t6, $t3, $t5
  beq   $t6, $zero, lua_pr_str_inc
  nop
  sb    $t4, 0($t2)
  addiu $t2, $t2, 1
  addiu $t3, $t3, 1
lua_pr_str_inc:
  addiu $s1, $s1, 1
  b     lua_pr_str_loop
  nop
lua_pr_str_close:
  addiu $s1, $s1, 1
lua_pr_str_end:
  li    $t5, LUA_STR_CAP-2
  slt   $t6, $t3, $t5
  beq   $t6, $zero, lua_pr_str_full
  nop
  sb    $zero, 0($t2)
  addiu $t3, $t3, 1
  sw    $t3, lua_str_top
  li    $s5, LT_STR
  b     lua_pr_ret
  nop
lua_pr_str_full:
  la    $t2, lua_str_pool
  sb    $zero, LUA_STR_CAP-1($t2)
  la    $a0, lua_err_str
  jal   lua_set_err
  nop
  li    $s5, LT_STR
  b     lua_pr_ret
  nop

  # Numeric literal
lua_pr_num:
  li    $t1, '0'
  slt   $t2, $t0, $t1
  bne   $t2, $zero, lua_pr_kw
  nop
  li    $t1, ':'
  slt   $t2, $t0, $t1
  beq   $t2, $zero, lua_pr_kw
  nop
  move  $a0, $s1
  jal   parse_number
  nop
  move  $s4, $v0
  move  $s1, $v1
  li    $s5, LT_INT
  b     lua_pr_ret
  nop

lua_pr_kw:
  la    $a0, lua_kw_true
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_pr_false
  nop
  li    $s4, 1
  li    $s5, LT_BOOL
  b     lua_pr_ret
  nop
lua_pr_false:
  la    $a0, lua_kw_false
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_pr_nil_kw
  nop
  move  $s4, $zero
  li    $s5, LT_BOOL
  b     lua_pr_ret
  nop
lua_pr_nil_kw:
  la    $a0, lua_kw_nil
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_pr_ident
  nop
lua_pr_nil:
  move  $s4, $zero
  li    $s5, LT_NIL
  b     lua_pr_ret
  nop

lua_pr_ident:
  addiu $sp, $sp, -64
  move  $a0, $sp
  jal   lua_read_ident
  nop
  beq   $v0, $zero, lua_pr_ident_empty
  nop
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '('
  beq   $t0, $t1, lua_pr_call
  nop
  # Plain variable read
  move  $a0, $sp
  jal   lua_var_find
  nop
  addiu $sp, $sp, 64
  move  $a0, $v0
  jal   lua_var_get
  nop
  move  $s4, $v0
  move  $s5, $v1
  b     lua_pr_ret
  nop
lua_pr_ident_empty:
  addiu $sp, $sp, 64
  move  $s4, $zero
  li    $s5, LT_NIL
  b     lua_pr_ret
  nop

  # Function call: name(arg1, arg2, ...)
lua_pr_call:
  move  $a0, $sp                # function name
  jal   lua_call_func
  nop
  move  $s4, $v0
  move  $s5, $v1
  addiu $sp, $sp, 64
lua_pr_ret:
  move  $v0, $s4
  move  $v1, $s5
  lw    $s7, 16($sp)
  lw    $s6, 20($sp)
  lw    $s5, 24($sp)
  lw    $s4, 28($sp)
  lw    $s3, 32($sp)
  lw    $ra, 36($sp)
  addiu $sp, $sp, 40
  jr    $ra
  nop

# Calls built-in or user-defined function.
# a0 = name, $s1 points at '('. Returns v0 = val, v1 = type.
lua_call_func:
  addiu $sp, $sp, -144
  sw    $ra, 140($sp)
  sw    $s2, 136($sp)
  sw    $s3, 132($sp)
  sw    $s4, 128($sp)
  sw    $s5, 124($sp)
  sw    $s6, 120($sp)
  sw    $s7, 116($sp)
  # sp+0..15: arg vals (4 words), sp+16..31: arg types (4 words),
  # sp+32: name ptr, sp+36: saved cursor, sp+40: saved call_sp,
  # sp+48..111: private copy of function name (immune to lua_tok_buf reuse!).
  move  $a1, $a0
  addiu $a0, $sp, 48
  li    $a2, 62
  jal   str_copy_n
  nop
  addiu $t0, $sp, 48
  sw    $t0, 32($sp)
  addiu $s1, $s1, 1             # skip '('
  move  $s4, $zero              # arg count
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ')'
  beq   $t0, $t1, lua_cf_args_done
  nop
lua_cf_arg_loop:
  jal   lua_eval_expr
  nop
  li    $t0, 4
  slt   $t1, $s4, $t0
  beq   $t1, $zero, lua_cf_arg_sep
  nop
  sll   $t2, $s4, 2
  addu  $t3, $sp, $t2
  sw    $v0, 0($t3)
  sw    $v1, 16($t3)
  addiu $s4, $s4, 1
lua_cf_arg_sep:
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ','
  bne   $t0, $t1, lua_cf_args_done
  nop
  addiu $s1, $s1, 1
  b     lua_cf_arg_loop
  nop
lua_cf_args_done:
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ')'
  bne   $t0, $t1, lua_cf_dispatch
  nop
  addiu $s1, $s1, 1

lua_cf_dispatch:
  lw    $s2, 32($sp)            # function name
  sw    $s1, 36($sp)            # save caller cursor!

  # print(...)
  move  $a0, $s2
  la    $a1, lua_fn_print
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_iowrite
  nop
  move  $s5, $zero
lua_cf_pr_loop:
  slt   $t0, $s5, $s4
  beq   $t0, $zero, lua_cf_pr_end
  nop
  beq   $s5, $zero, lua_cf_pr_val
  nop
  li    $a0, ' '
  jal   lua_emit_char
  nop
  li    $a0, ' '
  jal   lua_emit_char
  nop
lua_cf_pr_val:
  sll   $t2, $s5, 2
  addu  $t3, $sp, $t2
  lw    $a0, 0($t3)
  lw    $a1, 16($t3)
  jal   lua_emit_val
  nop
  addiu $s5, $s5, 1
  b     lua_cf_pr_loop
  nop
lua_cf_pr_end:
  jal   lua_emit_crlf
  nop
  b     lua_cf_nil
  nop

lua_cf_iowrite:
  move  $a0, $s2
  la    $a1, lua_fn_iowrite
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_tostr
  nop
  move  $s5, $zero
lua_cf_iw_loop:
  slt   $t0, $s5, $s4
  beq   $t0, $zero, lua_cf_nil
  nop
  sll   $t2, $s5, 2
  addu  $t3, $sp, $t2
  lw    $a0, 0($t3)
  lw    $a1, 16($t3)
  jal   lua_emit_val
  nop
  addiu $s5, $s5, 1
  b     lua_cf_iw_loop
  nop

lua_cf_tostr:
  move  $a0, $s2
  la    $a1, lua_fn_tostr
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_tonum
  nop
  lw    $a0, 0($sp)
  lw    $a1, 16($sp)
  la    $a2, lua_tmp_buf
  jal   lua_val_to_cstr
  nop
  la    $a0, lua_tmp_buf
  jal   lua_str_intern
  nop
  li    $v1, LT_STR
  b     lua_cf_ret
  nop

lua_cf_tonum:
  move  $a0, $s2
  la    $a1, lua_fn_tonum
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_type
  nop
  lw    $t0, 16($sp)
  li    $t1, LT_STR
  bne   $t0, $t1, lua_cf_tonum_raw
  nop
  la    $a0, lua_str_pool
  lw    $t2, 0($sp)
  addu  $a0, $a0, $t2
  jal   parse_number
  nop
  li    $v1, LT_INT
  b     lua_cf_ret
  nop
lua_cf_tonum_raw:
  lw    $v0, 0($sp)
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_type:
  move  $a0, $s2
  la    $a1, lua_fn_type
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_mabs
  nop
  lw    $t0, 16($sp)
  la    $a0, lua_ty_nil
  beq   $t0, $zero, lua_cf_ty_go
  nop
  li    $t1, LT_INT
  la    $a0, lua_ty_num
  beq   $t0, $t1, lua_cf_ty_go
  nop
  li    $t1, LT_BOOL
  la    $a0, lua_ty_bool
  beq   $t0, $t1, lua_cf_ty_go
  nop
  la    $a0, lua_ty_str
lua_cf_ty_go:
  jal   lua_str_intern
  nop
  li    $v1, LT_STR
  b     lua_cf_ret
  nop

lua_cf_mabs:
  move  $a0, $s2
  la    $a1, lua_fn_mabs
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_mmin
  nop
  lw    $v0, 0($sp)
  bgez  $v0, lua_cf_mabs_ok
  nop
  subu  $v0, $zero, $v0
lua_cf_mabs_ok:
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_mmin:
  move  $a0, $s2
  la    $a1, lua_fn_mmin
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_mmax
  nop
  lw    $v0, 0($sp)
  lw    $t0, 4($sp)
  slt   $t1, $t0, $v0
  beq   $t1, $zero, lua_cf_mmin_ok
  nop
  move  $v0, $t0
lua_cf_mmin_ok:
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_mmax:
  move  $a0, $s2
  la    $a1, lua_fn_mmax
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_mrand
  nop
  lw    $v0, 0($sp)
  lw    $t0, 4($sp)
  slt   $t1, $v0, $t0
  beq   $t1, $zero, lua_cf_mmax_ok
  nop
  move  $v0, $t0
lua_cf_mmax_ok:
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_mrand:
  move  $a0, $s2
  la    $a1, lua_fn_mrand
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_slen
  nop
  li    $a1, 100
  beq   $s4, $zero, lua_cf_mr_go
  nop
  lw    $a1, 0($sp)
  bgtz  $a1, lua_cf_mr_go
  nop
  li    $a1, 1
lua_cf_mr_go:
  move  $a0, $zero
  li    $v0, 42
  syscall
  addiu $v0, $a0, 1
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_slen:
  move  $a0, $s2
  la    $a1, lua_fn_slen
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_ostime
  nop
  la    $a0, lua_str_pool
  lw    $t0, 0($sp)
  addu  $a0, $a0, $t0
  jal   str_len
  nop
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

lua_cf_ostime:
  move  $a0, $s2
  la    $a1, lua_fn_ostime
  jal   str_equal
  nop
  beq   $v0, $zero, lua_cf_user
  nop
  li    $v0, 30
  syscall
  li    $a2, 1000
  move  $t8, $a0
  move  $a0, $a1
  move  $a1, $t8
  jal   div64
  nop
  move  $v0, $v1
  li    $v1, LT_INT
  b     lua_cf_ret
  nop

  # User-defined function call (supports recursion via local frame save/restore!)
lua_cf_user:
  move  $a0, $s2
  jal   lua_fn_find
  nop
  bltz  $v0, lua_cf_undef
  nop
  move  $s3, $v0                # fn idx
  lw    $s5, lua_call_sp
  li    $t0, LUA_MAX_CALLS
  slt   $t1, $s5, $t0
  bne   $t1, $zero, lua_cf_u_push
  nop
  la    $a0, lua_err_stack
  jal   lua_set_err
  nop
  b     lua_cf_nil
  nop
lua_cf_u_push:
  # Save caller pc & loop stack depths so return unwinds cleanly.
  sll   $t0, $s5, 2
  la    $t1, lua_call_ret_pc
  addu  $t1, $t1, $t0
  lw    $t2, lua_pc
  sw    $t2, 0($t1)
  la    $t1, lua_call_for_sp
  addu  $t1, $t1, $t0
  lw    $t2, lua_for_sp
  sw    $t2, 0($t1)
  la    $t1, lua_call_whl_sp
  addu  $t1, $t1, $t0
  lw    $t2, lua_while_sp
  sw    $t2, 0($t1)
  la    $t1, lua_call_if_sp
  addu  $t1, $t1, $t0
  lw    $t2, lua_if_sp
  sw    $t2, 0($t1)
  la    $t1, lua_fn_nparams
  sll   $t2, $s3, 2
  addu  $t1, $t1, $t2
  lw    $s6, 0($t1)             # param count
  la    $t1, lua_call_np
  addu  $t1, $t1, $t0
  sw    $s6, 0($t1)
  # Bind arguments and save previous var values.
  move  $s7, $zero
lua_cf_u_bind:
  slt   $t0, $s7, $s6
  beq   $t0, $zero, lua_cf_u_run
  nop
  move  $a0, $s3
  move  $a1, $s7
  jal   lua_fn_param_ptr
  nop
  move  $a0, $v0
  jal   lua_var_get_or_alloc
  nop
  move  $t8, $v0                # var idx
  move  $a0, $t8
  jal   lua_var_get
  nop
  # Save (var_idx, old_type, old_val) in call frame
  sll   $t0, $s5, 4
  sll   $t1, $s7, 2
  addu  $t0, $t0, $t1
  la    $t2, lua_call_pidx
  addu  $t2, $t2, $t0
  sw    $t8, 0($t2)
  la    $t2, lua_call_ptype
  addu  $t2, $t2, $t0
  sw    $v1, 0($t2)
  la    $t2, lua_call_pval
  addu  $t2, $t2, $t0
  sw    $v0, 0($t2)
  # Write passed argument (or nil if omitted)
  move  $t9, $zero
  move  $t7, $zero
  slt   $t0, $s7, $s4
  beq   $t0, $zero, lua_cf_u_set
  nop
  sll   $t0, $s7, 2
  addu  $t1, $sp, $t0
  lw    $t9, 0($t1)
  lw    $t7, 16($t1)
lua_cf_u_set:
  move  $a0, $t8
  move  $a1, $t9
  move  $a2, $t7
  jal   lua_var_set
  nop
  addiu $s7, $s7, 1
  b     lua_cf_u_bind
  nop
lua_cf_u_run:
  addiu $t0, $s5, 1
  sw    $t0, lua_call_sp
  sll   $t2, $s3, 2
  la    $t1, lua_fn_pc
  addu  $t1, $t1, $t2
  lw    $t2, 0($t1)
  sw    $t2, lua_pc
  sw    $zero, lua_has_retval
  sw    $zero, lua_ret_active
  # Run callee synchronously until it returns (or hits error/EOF).
  sw    $s5, 40($sp)            # target call_sp to return to
lua_cf_u_loop:
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, lua_cf_u_done
  nop
  lw    $t0, lua_dbg_done
  bne   $t0, $zero, lua_cf_u_done
  nop
  lw    $t0, lua_call_sp
  lw    $t1, 40($sp)
  beq   $t0, $t1, lua_cf_u_done
  nop
  jal   lua_dbg_step_one
  nop
  b     lua_cf_u_loop
  nop
lua_cf_u_done:
  lw    $s1, 36($sp)            # restore caller line cursor
  lw    $t0, lua_call_sp
  lw    $t1, 40($sp)
  beq   $t0, $t1, lua_cf_u_ok
  nop
  # Callee ran off EOF without returning; unwind frame cleanly.
  jal   lua_pop_call_frame
  nop
lua_cf_u_ok:
  sw    $zero, lua_dbg_done
  sw    $zero, lua_jumped
  lw    $v0, lua_retval_val
  lw    $v1, lua_retval_type
  sw    $zero, lua_has_retval
  sw    $zero, lua_ret_active
  b     lua_cf_ret
  nop

lua_cf_undef:
  la    $a0, lua_err_undef
  jal   lua_set_err
  nop
lua_cf_nil:
  move  $v0, $zero
  move  $v1, $zero
lua_cf_ret:
  lw    $s1, 36($sp)
  lw    $s7, 116($sp)
  lw    $s6, 120($sp)
  lw    $s5, 124($sp)
  lw    $s4, 128($sp)
  lw    $s3, 132($sp)
  lw    $s2, 136($sp)
  lw    $ra, 140($sp)
  addiu $sp, $sp, 144
  jr    $ra
  nop

# ---- Block matching helpers ----
# Scans from line a0+1 forward, finding matching 'end' (or 'else'/'elseif' if a1=1).
# v0 = line index, or lua_line_count if not found.
lua_find_block_end:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s1, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  addiu $s4, $a0, 1             # current line
  move  $s5, $a1                # stop_on_else
  move  $s6, $zero              # nested block depth
lua_fbe_loop:
  lw    $t0, lua_line_count
  slt   $t1, $s4, $t0
  beq   $t1, $zero, lua_fbe_notfound
  nop
  move  $a0, $s4
  jal   lua_line_ptr
  nop
  move  $s1, $v0
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '-'
  bne   $t0, $t1, lua_fbe_tok
  nop
  lbu   $t0, 1($s1)
  beq   $t0, $t1, lua_fbe_next  # comment
  nop
lua_fbe_tok:
  la    $a0, lua_kw_end
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_fbe_else
  nop
  beq   $s6, $zero, lua_fbe_found
  nop
  addiu $s6, $s6, -1
  b     lua_fbe_next
  nop
lua_fbe_else:
  bne   $s6, $zero, lua_fbe_open
  nop
  beq   $s5, $zero, lua_fbe_open
  nop
  la    $a0, lua_kw_else
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_fbe_found
  nop
  la    $a0, lua_kw_elseif
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_fbe_found
  nop
lua_fbe_open:
  # Single-line 'if ... then ... end' does not change block depth!
  la    $a0, lua_kw_if
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_fbe_chk_w
  nop
  # Check if line ends with word "end"
  move  $a0, $s1
  la    $a1, lua_kw_end
  jal   str_contains
  nop
  bne   $v0, $zero, lua_fbe_next
  nop
  addiu $s6, $s6, 1
  b     lua_fbe_next
  nop
lua_fbe_chk_w:
  la    $a0, lua_kw_while
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_fbe_inc
  nop
  la    $a0, lua_kw_for
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_fbe_inc
  nop
  la    $a0, lua_kw_func
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_fbe_next
  nop
lua_fbe_inc:
  addiu $s6, $s6, 1
lua_fbe_next:
  addiu $s4, $s4, 1
  b     lua_fbe_loop
  nop
lua_fbe_notfound:
  lw    $s4, lua_line_count
lua_fbe_found:
  move  $v0, $s4
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s1, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# Unwind top user function call frame and restore saved parameter values.
lua_pop_call_frame:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  lw    $s5, lua_call_sp
  blez  $s5, lua_pcf_done
  nop
  addiu $s5, $s5, -1
  sw    $s5, lua_call_sp
  sll   $t0, $s5, 2
  la    $t1, lua_call_np
  addu  $t1, $t1, $t0
  lw    $s6, 0($t1)
  move  $s7, $zero
lua_pcf_restore:
  slt   $t0, $s7, $s6
  beq   $t0, $zero, lua_pcf_pc
  nop
  sll   $t0, $s5, 4
  sll   $t1, $s7, 2
  addu  $t0, $t0, $t1
  la    $t2, lua_call_pidx
  addu  $t2, $t2, $t0
  lw    $a0, 0($t2)
  la    $t2, lua_call_pval
  addu  $t2, $t2, $t0
  lw    $a1, 0($t2)
  la    $t2, lua_call_ptype
  addu  $t2, $t2, $t0
  lw    $a2, 0($t2)
  jal   lua_var_set
  nop
  addiu $s7, $s7, 1
  b     lua_pcf_restore
  nop
lua_pcf_pc:
  sll   $t0, $s5, 2
  la    $t1, lua_call_ret_pc
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  sw    $t2, lua_pc
  la    $t1, lua_call_for_sp
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  sw    $t2, lua_for_sp
  la    $t1, lua_call_whl_sp
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  sw    $t2, lua_while_sp
  la    $t1, lua_call_if_sp
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  sw    $t2, lua_if_sp
  li    $t0, 1
  sw    $t0, lua_jumped
lua_pcf_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- Single-line statement executor (used by both CLI & IDE debugger!) ----
lua_dbg_step_one:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s1, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  lw    $t0, lua_dbg_done
  bne   $t0, $zero, lua_step_exit
  nop
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, lua_step_exit
  nop
  lw    $s4, lua_pc
  lw    $t0, lua_line_count
  slt   $t1, $s4, $t0
  bne   $t1, $zero, lua_step_load
  nop
  li    $t0, 1
  sw    $t0, lua_dbg_done
  b     lua_step_exit
  nop
lua_step_load:
  sw    $zero, lua_jumped
  move  $a0, $s4
  jal   lua_line_ptr
  nop
  move  $s1, $v0
  jal   lua_exec_stmt
  nop
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, lua_step_exit
  nop
  lw    $t0, lua_jumped
  bne   $t0, $zero, lua_step_exit
  nop
  lw    $t0, lua_pc
  addiu $t0, $t0, 1
  sw    $t0, lua_pc
  lw    $t1, lua_line_count
  slt   $t2, $t0, $t1
  bne   $t2, $zero, lua_step_exit
  nop
  li    $t0, 1
  sw    $t0, lua_dbg_done
lua_step_exit:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s1, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# Executes the statement at $s1 (with current line index lua_pc).
lua_exec_stmt:
  addiu $sp, $sp, -36
  sw    $ra, 32($sp)
  sw    $s2, 28($sp)
  sw    $s3, 24($sp)
  sw    $s4, 20($sp)
  sw    $s5, 16($sp)
  sw    $s6, 12($sp)
  sw    $s7, 8($sp)
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  beq   $t0, $zero, lua_st_done
  nop
  li    $t1, '-'
  bne   $t0, $t1, lua_st_local
  nop
  lbu   $t0, 1($s1)
  beq   $t0, $t1, lua_st_done   # '--' comment
  nop

lua_st_local:
  la    $a0, lua_kw_local
  jal   lua_match_kw
  nop
  # Fall through to assignment whether 'local' was present or not.

  # function name(p1, p2, ...)
  la    $a0, lua_kw_func
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_return
  nop
  lw    $s4, lua_fn_count
  li    $t0, LUA_MAX_FUNCS
  slt   $t1, $s4, $t0
  bne   $t1, $zero, lua_st_fn_reg
  nop
  la    $a0, lua_err_fn
  jal   lua_set_err
  nop
  b     lua_st_done
  nop
lua_st_fn_reg:
  move  $a0, $s4
  jal   lua_fn_name_ptr
  nop
  move  $a0, $v0
  jal   lua_read_ident
  nop
  move  $s5, $zero              # always initialize param count!
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '('
  bne   $t0, $t1, lua_st_fn_body
  nop
  addiu $s1, $s1, 1
lua_st_fn_params:
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ')'
  beq   $t0, $t1, lua_st_fn_pclose
  nop
  beq   $t0, $zero, lua_st_fn_body
  nop
  li    $t1, LUA_MAX_PARAMS
  slt   $t2, $s5, $t1
  beq   $t2, $zero, lua_st_fn_extra
  nop
  move  $a0, $s4
  move  $a1, $s5
  jal   lua_fn_param_ptr
  nop
  move  $a0, $v0
  jal   lua_read_ident
  nop
  beq   $v0, $zero, lua_st_fn_bad
  nop
  addiu $s5, $s5, 1
  b     lua_st_fn_psep
  nop
lua_st_fn_extra:
  # Discard extra parameter name safely so we never loop infinitely.
  la    $a0, lua_tok_buf
  jal   lua_read_ident
  nop
  beq   $v0, $zero, lua_st_fn_bad
  nop
lua_st_fn_psep:
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ','
  bne   $t0, $t1, lua_st_fn_pchk
  nop
  addiu $s1, $s1, 1
  b     lua_st_fn_params
  nop
lua_st_fn_pchk:
  li    $t1, ')'
  beq   $t0, $t1, lua_st_fn_pclose
  nop
lua_st_fn_bad:
  la    $a0, lua_err_syntax
  jal   lua_set_err
  nop
  b     lua_st_done
  nop
lua_st_fn_pclose:
  addiu $s1, $s1, 1
lua_st_fn_body:
  sll   $t0, $s4, 2
  la    $t1, lua_fn_nparams
  addu  $t1, $t1, $t0
  sw    $s5, 0($t1)
  lw    $t2, lua_pc
  addiu $t2, $t2, 1
  la    $t1, lua_fn_pc
  addu  $t1, $t1, $t0
  sw    $t2, 0($t1)
  addiu $t3, $s4, 1
  sw    $t3, lua_fn_count
  # Jump past the function body to matching 'end' + 1.
  lw    $a0, lua_pc
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop

lua_st_return:
  la    $a0, lua_kw_return
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_if
  nop
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  beq   $t0, $zero, lua_st_ret_nil
  nop
  la    $a0, lua_kw_end
  move  $s6, $s1
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_st_ret_nil
  nop
  move  $s1, $s6
  jal   lua_eval_expr
  nop
  sw    $v0, lua_retval_val
  sw    $v1, lua_retval_type
  b     lua_st_ret_go
  nop
lua_st_ret_nil:
  sw    $zero, lua_retval_val
  sw    $zero, lua_retval_type
lua_st_ret_go:
  li    $t0, 1
  sw    $t0, lua_has_retval
  sw    $t0, lua_ret_active
  jal   lua_pop_call_frame
  nop
  b     lua_st_done
  nop

lua_st_if:
  la    $a0, lua_kw_if
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_else
  nop
  jal   lua_eval_expr
  nop
  move  $s4, $v0
  move  $s5, $v1
  la    $a0, lua_kw_then
  jal   lua_match_kw
  nop
  move  $a0, $s4
  move  $a1, $s5
  jal   lua_is_truthy
  nop
  move  $s6, $v0
  # Check if single-line 'if cond then stmt end'
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  beq   $t0, $zero, lua_st_if_multi
  nop
  beq   $s6, $zero, lua_st_done
  nop
  jal   lua_exec_stmt
  nop
  b     lua_st_done
  nop
lua_st_if_multi:
  beq   $s6, $zero, lua_st_if_skip
  nop
  # Condition true: push multi-line if frame and fall into then-body.
  lw    $t0, lua_if_sp
  li    $t1, 8
  slt   $t2, $t0, $t1
  beq   $t2, $zero, lua_st_done
  nop
  sll   $t1, $t0, 2
  la    $t2, lua_if_pc
  addu  $t2, $t2, $t1
  lw    $t3, lua_pc
  sw    $t3, 0($t2)
  addiu $t0, $t0, 1
  sw    $t0, lua_if_sp
  b     lua_st_done
  nop
lua_st_if_skip:
  lw    $s7, lua_pc
lua_st_if_scan:
  move  $a0, $s7
  li    $a1, 1                    # stop at else / elseif / end
  jal   lua_find_block_end
  nop
  move  $s7, $v0
  lw    $t0, lua_line_count
  slt   $t1, $s7, $t0
  beq   $t1, $zero, lua_st_if_eof
  nop
  move  $a0, $s7
  jal   lua_line_ptr
  nop
  move  $s1, $v0
  la    $a0, lua_kw_elseif
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_st_elseif_go
  nop
  # Matched 'else' or 'end': check which one!
  la    $a0, lua_kw_else
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_if_end_skip
  nop
  # Matched 'else': push else line onto lua_if_pc and enter body!
  lw    $t0, lua_if_sp
  li    $t1, 8
  slt   $t2, $t0, $t1
  beq   $t2, $zero, lua_st_if_enter
  nop
  sll   $t1, $t0, 2
  la    $t2, lua_if_pc
  addu  $t2, $t2, $t1
  sw    $s7, 0($t2)
  addiu $t0, $t0, 1
  sw    $t0, lua_if_sp
lua_st_if_enter:
  addiu $s7, $s7, 1
  sw    $s7, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop
lua_st_elseif_go:
  jal   lua_eval_expr
  nop
  move  $a0, $v0
  move  $a1, $v1
  jal   lua_is_truthy
  nop
  beq   $v0, $zero, lua_st_if_scan   # chained elseif! Keep scanning cleanly.
  nop
  lw    $t0, lua_if_sp
  li    $t1, 8
  slt   $t2, $t0, $t1
  beq   $t2, $zero, lua_st_if_enter
  nop
  sll   $t1, $t0, 2
  la    $t2, lua_if_pc
  addu  $t2, $t2, $t1
  sw    $s7, 0($t2)
  addiu $t0, $t0, 1
  sw    $t0, lua_if_sp
  b     lua_st_if_enter
  nop
lua_st_if_end_skip:
  addiu $s7, $s7, 1
  sw    $s7, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop
lua_st_if_eof:
  lw    $t0, lua_line_count
  sw    $t0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  sw    $t0, lua_dbg_done
  b     lua_st_done
  nop

lua_st_else:
  la    $a0, lua_kw_else
  jal   lua_match_kw
  nop
  bne   $v0, $zero, lua_st_skip_to_end
  nop
  la    $a0, lua_kw_elseif
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_while
  nop
lua_st_skip_to_end:
  # Exiting the taken branch of an if/elseif: pop its lua_if_sp frame.
  lw    $t0, lua_if_sp
  blez  $t0, lua_st_skip_end_go
  nop
  addiu $t0, $t0, -1
  sw    $t0, lua_if_sp
lua_st_skip_end_go:
  lw    $a0, lua_pc
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop

lua_st_while:
  la    $a0, lua_kw_while
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_for
  nop
  jal   lua_eval_expr
  nop
  move  $a0, $v0
  move  $a1, $v1
  jal   lua_is_truthy
  nop
  bne   $v0, $zero, lua_st_w_enter
  nop
  lw    $a0, lua_pc
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop
lua_st_w_enter:
  lw    $t0, lua_while_sp
  lw    $t1, lua_pc
  blez  $t0, lua_st_w_push
  nop
  addiu $t2, $t0, -1
  sll   $t2, $t2, 2
  la    $t3, lua_while_pc
  addu  $t3, $t3, $t2
  lw    $t4, 0($t3)
  beq   $t4, $t1, lua_st_done   # already pushed on loop head
  nop
lua_st_w_push:
  li    $t4, LUA_MAX_WHILE
  slt   $t5, $t0, $t4
  bne   $t5, $zero, lua_st_w_store
  nop
  la    $a0, lua_err_stack
  jal   lua_set_err
  nop
  b     lua_st_done
  nop
lua_st_w_store:
  sll   $t2, $t0, 2
  la    $t3, lua_while_pc
  addu  $t3, $t3, $t2
  sw    $t1, 0($t3)
  addiu $t0, $t0, 1
  sw    $t0, lua_while_sp
  b     lua_st_done
  nop

lua_st_for:
  la    $a0, lua_kw_for
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_break
  nop
  la    $a0, lua_tok_buf
  jal   lua_read_ident
  nop
  la    $a0, lua_tok_buf
  jal   lua_var_get_or_alloc
  nop
  move  $s4, $v0                # loop var idx
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '='
  bne   $t0, $t1, lua_st_done
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_expr
  nop
  move  $s5, $v0                # start
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ','
  bne   $t0, $t1, lua_st_done
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_expr
  nop
  move  $s6, $v0                # limit
  li    $s7, 1                  # default step = 1
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, ','
  bne   $t0, $t1, lua_st_for_go
  nop
  addiu $s1, $s1, 1
  jal   lua_eval_expr
  nop
  move  $s7, $v0                # explicit step
lua_st_for_go:
  move  $a0, $s4
  move  $a1, $s5
  li    $a2, LT_INT
  jal   lua_var_set
  nop
  # Push loop frame
  lw    $t0, lua_for_sp
  li    $t1, LUA_MAX_FOR
  slt   $t2, $t0, $t1
  beq   $t2, $zero, lua_st_done
  nop
  sll   $t1, $t0, 2
  la    $t2, lua_for_var
  addu  $t2, $t2, $t1
  sw    $s4, 0($t2)
  la    $t2, lua_for_limit
  addu  $t2, $t2, $t1
  sw    $s6, 0($t2)
  la    $t2, lua_for_step
  addu  $t2, $t2, $t1
  sw    $s7, 0($t2)
  la    $t2, lua_for_pc
  addu  $t2, $t2, $t1
  lw    $t3, lua_pc
  sw    $t3, 0($t2)
  addiu $t0, $t0, 1
  sw    $t0, lua_for_sp
  # Skip body immediately if initial value already passed limit.
  bgez  $s7, lua_st_for_chk_pos
  nop
  slt   $t4, $s5, $s6
  bne   $t4, $zero, lua_st_for_skip
  nop
  b     lua_st_done
  nop
lua_st_for_chk_pos:
  slt   $t4, $s6, $s5
  beq   $t4, $zero, lua_st_done
  nop
lua_st_for_skip:
  lw    $t0, lua_for_sp
  addiu $t0, $t0, -1
  sw    $t0, lua_for_sp
  lw    $a0, lua_pc
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop

lua_st_break:
  la    $a0, lua_kw_break
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_end
  nop
  # Break the innermost loop by comparing top for_pc vs top while_pc.
  li    $s4, -1
  li    $s5, -1
  lw    $t0, lua_for_sp
  blez  $t0, lua_st_brk_chk_w
  nop
  addiu $t0, $t0, -1
  sll   $t1, $t0, 2
  la    $t2, lua_for_pc
  addu  $t2, $t2, $t1
  lw    $s4, 0($t2)
lua_st_brk_chk_w:
  lw    $t0, lua_while_sp
  blez  $t0, lua_st_brk_pick
  nop
  addiu $t0, $t0, -1
  sll   $t1, $t0, 2
  la    $t2, lua_while_pc
  addu  $t2, $t2, $t1
  lw    $s5, 0($t2)
lua_st_brk_pick:
  bltz  $s4, lua_st_brk_try_w
  nop
  slt   $t0, $s4, $s5
  bne   $t0, $zero, lua_st_brk_w
  nop
  lw    $t0, lua_for_sp
  addiu $t0, $t0, -1
  sw    $t0, lua_for_sp
  move  $a0, $s4
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop
lua_st_brk_try_w:
  bltz  $s5, lua_st_done
  nop
lua_st_brk_w:
  lw    $t0, lua_while_sp
  addiu $t0, $t0, -1
  sw    $t0, lua_while_sp
  move  $a0, $s5
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  addiu $v0, $v0, 1
  sw    $v0, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop

lua_st_end:
  la    $a0, lua_kw_end
  jal   lua_match_kw
  nop
  beq   $v0, $zero, lua_st_assign_or_call
  nop
  # Close innermost open multi-line if/else block first!
  lw    $s4, lua_if_sp
  blez  $s4, lua_st_end_for
  nop
  addiu $t0, $s4, -1
  sll   $t1, $t0, 2
  la    $t2, lua_if_pc
  addu  $t2, $t2, $t1
  lw    $s5, 0($t2)
  move  $a0, $s5
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  lw    $t3, lua_pc
  bne   $v0, $t3, lua_st_end_for
  nop
  addiu $s4, $s4, -1
  sw    $s4, lua_if_sp
  b     lua_st_done
  nop
lua_st_end_for:
  # Check if closing a 'for' loop whose body starts right after lua_for_pc
  lw    $s4, lua_for_sp
  blez  $s4, lua_st_end_while
  nop
  addiu $t0, $s4, -1
  sll   $t1, $t0, 2
  la    $t2, lua_for_pc
  addu  $t2, $t2, $t1
  lw    $s5, 0($t2)
  move  $a0, $s5
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  lw    $t3, lua_pc
  bne   $v0, $t3, lua_st_end_while
  nop
  # Advance the for loop variable by step
  addiu $t0, $s4, -1
  sll   $t1, $t0, 2
  la    $t2, lua_for_var
  addu  $t2, $t2, $t1
  lw    $s6, 0($t2)
  la    $t2, lua_for_limit
  addu  $t2, $t2, $t1
  lw    $s7, 0($t2)
  la    $t2, lua_for_step
  addu  $t2, $t2, $t1
  lw    $s3, 0($t2)
  move  $a0, $s6
  jal   lua_var_get
  nop
  addu  $v0, $v0, $s3
  move  $s2, $v0
  move  $a0, $s6
  move  $a1, $s2
  li    $a2, LT_INT
  jal   lua_var_set
  nop
  bgez  $s3, lua_st_end_for_pos
  nop
  slt   $t4, $s2, $s7
  beq   $t4, $zero, lua_st_end_for_loop
  nop
  b     lua_st_end_for_pop
  nop
lua_st_end_for_pos:
  slt   $t4, $s7, $s2
  bne   $t4, $zero, lua_st_end_for_pop
  nop
lua_st_end_for_loop:
  addiu $s5, $s5, 1             # jump to first body line
  sw    $s5, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop
lua_st_end_for_pop:
  addiu $s4, $s4, -1
  sw    $s4, lua_for_sp
  b     lua_st_done
  nop

lua_st_end_while:
  lw    $s4, lua_while_sp
  blez  $s4, lua_st_end_func
  nop
  addiu $t0, $s4, -1
  sll   $t1, $t0, 2
  la    $t2, lua_while_pc
  addu  $t2, $t2, $t1
  lw    $s5, 0($t2)
  move  $a0, $s5
  move  $a1, $zero
  jal   lua_find_block_end
  nop
  lw    $t3, lua_pc
  bne   $v0, $t3, lua_st_end_func
  nop
  addiu $s4, $s4, -1
  sw    $s4, lua_while_sp
  sw    $s5, lua_pc
  li    $t0, 1
  sw    $t0, lua_jumped
  b     lua_st_done
  nop

lua_st_end_func:
  lw    $t0, lua_call_sp
  blez  $t0, lua_st_done
  nop
  # Check if no pending if/else block inside this function body
  sw    $zero, lua_retval_val
  sw    $zero, lua_retval_type
  jal   lua_pop_call_frame
  nop
  b     lua_st_done
  nop

lua_st_assign_or_call:
  move  $s4, $s1
  la    $a0, lua_tok_buf
  jal   lua_read_ident
  nop
  beq   $v0, $zero, lua_st_done
  nop
  jal   lua_skip_ws
  nop
  lbu   $t0, 0($s1)
  li    $t1, '('
  bne   $t0, $t1, lua_st_assign
  nop
  la    $a0, lua_tok_buf
  jal   lua_call_func
  nop
  b     lua_st_done
  nop

lua_st_assign:
  li    $t1, '='
  bne   $t0, $t1, lua_st_done
  nop
  addiu $s1, $s1, 1
  la    $a0, lua_tok_buf
  jal   lua_var_get_or_alloc
  nop
  move  $s5, $v0
  jal   lua_eval_expr
  nop
  move  $a0, $s5
  move  $a1, $v0
  move  $a2, $v1
  jal   lua_var_set
  nop

lua_st_done:
  lw    $s7, 8($sp)
  lw    $s6, 12($sp)
  lw    $s5, 16($sp)
  lw    $s4, 20($sp)
  lw    $s3, 24($sp)
  lw    $s2, 28($sp)
  lw    $ra, 32($sp)
  addiu $sp, $sp, 36
  jr    $ra
  nop

# ---- Standalone shell command: lua [FILE] ----
command_lua:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  sw    $zero, lua_out_cb       # output directly to TTY
  lbu   $t0, 0($s2)
  beq   $t0, $zero, command_lua_repl
  nop
  move  $a0, $s2
  jal   fs_require
  nop
  bltz  $v0, command_lua_done
  nop
  move  $s5, $v0
  jal   lua_dbg_reset
  nop
  move  $a0, $s5
  jal   fs_size
  nop
  move  $s6, $v0
  move  $a0, $s5
  jal   fs_data_ptr
  nop
  move  $a0, $v0
  move  $a1, $s6
  jal   lua_dbg_load_buf
  nop
command_lua_run:
  lw    $t0, lua_dbg_done
  bne   $t0, $zero, command_lua_done
  nop
  lw    $t0, lua_dbg_err
  bne   $t0, $zero, command_lua_err
  nop
  jal   lua_dbg_step_one
  nop
  b     command_lua_run
  nop
command_lua_err:
  la    $a0, lua_err_pref
  jal   tty_puts
  nop
  lw    $a0, lua_pc
  addiu $a0, $a0, 1
  jal   tty_put_uint
  nop
  la    $a0, lua_err_sep
  jal   tty_puts
  nop
  lw    $a0, lua_err_msg
  jal   tty_puts
  nop
  jal   tty_crlf
  nop
  b     command_lua_done
  nop

command_lua_repl:
  la    $a0, lua_banner
  jal   tty_puts
  nop
  jal   lua_dbg_reset
  nop
command_lua_repl_loop:
  la    $a0, lua_prompt
  jal   tty_puts
  nop
  la    $a0, lua_repl_buf
  li    $a1, 128
  jal   tty_read_line
  nop
  beq   $v0, $zero, command_lua_repl_loop
  nop
  la    $a0, lua_repl_buf
  la    $a1, lua_kw_exit
  jal   str_equal
  nop
  bne   $v0, $zero, command_lua_repl_bye
  nop
  la    $a0, lua_repl_buf
  la    $a1, lua_kw_quit
  jal   str_equal
  nop
  bne   $v0, $zero, command_lua_repl_bye
  nop
  # Copy line into lua_lines[0] and execute it (keeps existing variables!).
  sw    $zero, lua_pc
  sw    $zero, lua_dbg_done
  sw    $zero, lua_dbg_err
  sw    $zero, lua_err_msg
  li    $t0, 1
  sw    $t0, lua_line_count
  la    $a0, lua_lines
  la    $a1, lua_repl_buf
  li    $a2, LUA_LINE_CAP-1
  jal   str_copy_n
  nop
  jal   lua_dbg_step_one
  nop
  lw    $t0, lua_dbg_err
  beq   $t0, $zero, command_lua_repl_loop
  nop
  la    $a0, lua_err_pref
  jal   tty_puts
  nop
  lw    $a0, lua_err_msg
  jal   tty_puts
  nop
  jal   tty_crlf
  nop
  b     command_lua_repl_loop
  nop
command_lua_repl_bye:
  la    $a0, lua_bye_msg
  jal   tty_puts
  nop
command_lua_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop
