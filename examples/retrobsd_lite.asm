# RetroBSD-Lite v0.1 (2.11BSD-inspired MIPS32 mini-OS)
# Open Tools > TTY Device + ANSI Terminal, connect to MIPS, assemble, and run.
#
# Architecture notes (educational case study, 100% self-contained in webMARS):
#   - Boot banner & hardware probe (TTY MMIO at 0xffff0000)
#   - Process table (PID 0 swapper, PID 1 /bin/sh, PID 2 tickd, PID 3 vfsd)
#   - Cooperative tick scheduler advancing process CPU ticks while idle
#   - In-memory BSD-style VFS (/etc/motd, /etc/passwd, /proc/*, /dev/*, RAM files)
#   - Interactive /bin/sh with line editing (echo, backspace, Enter)

.eqv MMIO_BASE   0xffff0000
.eqv RX_CTRL     0
.eqv RX_DATA     4
.eqv TX_CTRL     8
.eqv TX_DATA     12

.eqv LINE_MAX    96
.eqv MAX_PROCS   4
.eqv PROC_STRIDE 24
.eqv MAX_FILES   12
.eqv FILE_NAME_MAX 20
.eqv FILE_DATA_MAX 64
.eqv FILE_STRIDE 88     # 20 (name) + 4 (type) + 64 (data)
.eqv USER_FILE_START 8

.data
# ---- Kernel strings & boot messages ----
esc_clear:     .byte 27, 91, 50, 74, 27, 91, 72, 0
esc_bold:      .byte 27, 91, 49, 109, 0
esc_cyan:      .byte 27, 91, 51, 54, 109, 0
esc_green:     .byte 27, 91, 51, 50, 109, 0
esc_yellow:    .byte 27, 91, 51, 51, 109, 0
esc_reset:     .byte 27, 91, 48, 109, 0
crlf:          .asciiz "\r\n"
prompt:        .asciiz "# "
bs_seq:        .asciiz "\b \b"

boot_banner_1: .asciiz "2.11 BSD UNIX (webMARS-RetroBSD) #1: MIPS32 / no-MMU\r\n"
boot_banner_2: .asciiz "cpu0: MIPS32 (little-endian)  mem = 131072 bytes (128 KB user)\r\n"
boot_banner_3: .asciiz "tty0: ANSI serial console at 0xffff0000 (polling RX/TX)\r\n"
boot_banner_4: .asciiz "vfs0: in-memory rootfs mounted (read-write RAM slots)\r\n"
boot_banner_5: .asciiz "init: starting /bin/sh (pid 1). Type 'help' for commands.\r\n\r\n"

msg_help:      .asciiz "Commands: help, uname, ps, uptime, ls, cat <f>, touch <f>, write <f> <txt>, rm <f>, echo <txt>, free, whoami, id, clear, halt, reboot\r\n"
msg_uname:     .asciiz "RetroBSD-Lite webMARS 2.11BSD MIPS32 no-MMU\r\n"
msg_whoami:    .asciiz "root\r\n"
msg_id:        .asciiz "uid=0(root) gid=0(wheel) groups=0(wheel)\r\n"
msg_ps_hdr:    .asciiz "PID  PPID  STAT   TICKS   CMD\r\n"
msg_ls_hdr:    .asciiz "TYPE   SIZE   PATH\r\n"
msg_free_hdr:  .asciiz "REGION         BYTES\r\nkernel text    4096\r\nkernel data    2048\r\nram vfs pool   "
msg_free_mid:  .asciiz "\r\nuser heap      "
msg_free_end:  .asciiz " / 131072\r\n"
msg_uptime_1:  .asciiz "up "
msg_uptime_2:  .asciiz " ticks,  4 procs,  tty0 active\r\n"
msg_not_found: .asciiz "cat: no such file\r\n"
msg_rm_err:    .asciiz "rm: file not found or read-only\r\n"
msg_rm_ok:     .asciiz "rm: removed\r\n"
msg_touch_err: .asciiz "touch: invalid name or VFS full\r\n"
msg_touch_ok:  .asciiz "touch: created\r\n"
msg_wr_err:    .asciiz "write: usage: write <file> <text>\r\n"
msg_wr_ok:     .asciiz "write: ok\r\n"
msg_unknown:   .asciiz "sh: unknown command (try 'help')\r\n"
msg_halt:      .asciiz "syncing disks... done\r\nThe operating system has halted.\r\n"
msg_reboot:    .asciiz "rebooting RetroBSD-Lite...\r\n"

type_dir:      .asciiz "dev   "
type_proc:     .asciiz "proc  "
type_file:     .asciiz "file  "
st_run:        .asciiz "RUN  "
st_sleep:      .asciiz "SLP  "

# Command names
cmd_help:      .asciiz "help"
cmd_uname:     .asciiz "uname"
cmd_ps:        .asciiz "ps"
cmd_uptime:    .asciiz "uptime"
cmd_ls:        .asciiz "ls"
cmd_cat:       .asciiz "cat"
cmd_touch:     .asciiz "touch"
cmd_write:     .asciiz "write"
cmd_rm:        .asciiz "rm"
cmd_echo:      .asciiz "echo"
cmd_free:      .asciiz "free"
cmd_whoami:    .asciiz "whoami"
cmd_id:        .asciiz "id"
cmd_clear:     .asciiz "clear"
cmd_halt:      .asciiz "halt"
cmd_exit:      .asciiz "exit"
cmd_reboot:    .asciiz "reboot"

# Built-in VFS names and content
fn_motd:       .asciiz "/etc/motd"
fd_motd:       .asciiz "Welcome to RetroBSD-Lite (2.11BSD on webMARS MIPS32)!"
fn_passwd:     .asciiz "/etc/passwd"
fd_passwd:     .asciiz "root:*:0:0:Charlie &:/:/bin/sh"
fn_ver:        .asciiz "/proc/version"
fd_ver:        .asciiz "RetroBSD-Lite 0.1 (2.11BSD-style, no-MMU, MIPS32 LE)"
fn_mem:        .asciiz "/proc/meminfo"
fd_mem:        .asciiz "MemTotal: 131072 B\r\nVfsSlots: 12 (8 sys, 4 user)"
fn_up:         .asciiz "/proc/uptime"
fn_sh:         .asciiz "/bin/sh"
fd_sh:         .asciiz "<ELF/MIPS32 built-in shell>"
fn_tty:        .asciiz "/dev/tty0"
fd_tty:        .asciiz "ANSI serial device at 0xffff0000"
fn_null:       .asciiz "/dev/null"
fd_null:       .asciiz ""

# Process names
pn_swapper:    .asciiz "swapper"
pn_sh:         .asciiz "/bin/sh"
pn_tickd:      .asciiz "tickd"
pn_vfsd:       .asciiz "vfsd"

# Kernel globals
.align 2
kernel_ticks:  .word 0
key_skip_lf:   .word 0
line_len:      .word 0
line_buf:      .space 100
arg_buf:       .space 100
arg2_buf:      .space 100
num_buf:       .space 16

# Process table: 4 entries x 24 bytes
#   +0  pid (word)
#   +4  ppid (word)
#   +8  state (0=SLP, 1=RUN)
#   +12 ticks (word)
#   +16 name_ptr (word)
#   +20 reserved (word)
.align 2
proc_table:    .space 96

# VFS table: 12 entries x 88 bytes
#   +0  name (20 bytes, NUL-terminated; name[0]==0 means empty)
#   +20 kind (0=file, 1=proc, 2=dev)
#   +24 data (64 bytes, NUL-terminated)
.align 2
vfs_table:     .space 1056

.text
.globl main

main:
  li    $s0, MMIO_BASE
  sw    $zero, key_skip_lf

kernel_boot:
  jal   init_procs
  jal   init_vfs
  sw    $zero, kernel_ticks

  # Clear terminal and print 2.11BSD-style boot messages.
  la    $a0, esc_clear
  jal   tty_puts
  la    $a0, esc_cyan
  jal   tty_puts
  la    $a0, esc_bold
  jal   tty_puts
  la    $a0, boot_banner_1
  jal   tty_puts
  la    $a0, esc_reset
  jal   tty_puts
  la    $a0, boot_banner_2
  jal   tty_puts
  la    $a0, boot_banner_3
  jal   tty_puts
  la    $a0, boot_banner_4
  jal   tty_puts
  la    $a0, esc_green
  jal   tty_puts
  la    $a0, boot_banner_5
  jal   tty_puts
  la    $a0, esc_reset
  jal   tty_puts

# ---- Main /bin/sh loop (PID 1) ----
shell_loop:
  la    $a0, esc_yellow
  jal   tty_puts
  la    $a0, prompt
  jal   tty_puts
  la    $a0, esc_reset
  jal   tty_puts

  jal   tty_readline
  jal   parse_line
  beq   $v0, $zero, shell_loop   # empty line

  # Dispatch built-in commands
  la    $a0, line_buf
  la    $a1, cmd_help
  jal   streq
  bne   $v0, $zero, do_help

  la    $a0, line_buf
  la    $a1, cmd_uname
  jal   streq
  bne   $v0, $zero, do_uname

  la    $a0, line_buf
  la    $a1, cmd_ps
  jal   streq
  bne   $v0, $zero, do_ps

  la    $a0, line_buf
  la    $a1, cmd_uptime
  jal   streq
  bne   $v0, $zero, do_uptime

  la    $a0, line_buf
  la    $a1, cmd_ls
  jal   streq
  bne   $v0, $zero, do_ls

  la    $a0, line_buf
  la    $a1, cmd_cat
  jal   streq
  bne   $v0, $zero, do_cat

  la    $a0, line_buf
  la    $a1, cmd_touch
  jal   streq
  bne   $v0, $zero, do_touch

  la    $a0, line_buf
  la    $a1, cmd_write
  jal   streq
  bne   $v0, $zero, do_write

  la    $a0, line_buf
  la    $a1, cmd_rm
  jal   streq
  bne   $v0, $zero, do_rm

  la    $a0, line_buf
  la    $a1, cmd_echo
  jal   streq
  bne   $v0, $zero, do_echo

  la    $a0, line_buf
  la    $a1, cmd_free
  jal   streq
  bne   $v0, $zero, do_free

  la    $a0, line_buf
  la    $a1, cmd_whoami
  jal   streq
  bne   $v0, $zero, do_whoami

  la    $a0, line_buf
  la    $a1, cmd_id
  jal   streq
  bne   $v0, $zero, do_id

  la    $a0, line_buf
  la    $a1, cmd_clear
  jal   streq
  bne   $v0, $zero, do_clear

  la    $a0, line_buf
  la    $a1, cmd_reboot
  jal   streq
  bne   $v0, $zero, do_reboot

  la    $a0, line_buf
  la    $a1, cmd_halt
  jal   streq
  bne   $v0, $zero, do_halt

  la    $a0, line_buf
  la    $a1, cmd_exit
  jal   streq
  bne   $v0, $zero, do_halt

  la    $a0, msg_unknown
  jal   tty_puts
  b     shell_loop

do_help:
  la    $a0, msg_help
  jal   tty_puts
  b     shell_loop

do_uname:
  la    $a0, msg_uname
  jal   tty_puts
  b     shell_loop

do_whoami:
  la    $a0, msg_whoami
  jal   tty_puts
  b     shell_loop

do_id:
  la    $a0, msg_id
  jal   tty_puts
  b     shell_loop

do_clear:
  la    $a0, esc_clear
  jal   tty_puts
  b     shell_loop

do_reboot:
  la    $a0, msg_reboot
  jal   tty_puts
  b     kernel_boot

do_halt:
  la    $a0, msg_halt
  jal   tty_puts
  li    $v0, 10
  syscall

do_uptime:
  la    $a0, msg_uptime_1
  jal   tty_puts
  lw    $a0, kernel_ticks
  jal   tty_put_uint
  la    $a0, msg_uptime_2
  jal   tty_puts
  b     shell_loop

do_echo:
  la    $a0, arg_buf
  jal   tty_puts
  la    $a0, arg2_buf
  lbu   $t0, 0($a0)
  beq   $t0, $zero, do_echo_nl
  li    $a0, 32
  jal   tty_putc
  la    $a0, arg2_buf
  jal   tty_puts
do_echo_nl:
  la    $a0, crlf
  jal   tty_puts
  b     shell_loop

do_free:
  jal   count_user_files
  move  $t0, $v0
  la    $a0, msg_free_hdr
  jal   tty_puts
  li    $a0, 1056
  jal   tty_put_uint
  la    $a0, msg_free_mid
  jal   tty_puts
  # Approximate used bytes: 8192 base + user_files * 88
  li    $t1, 88
  mul   $t0, $t0, $t1
  addiu $a0, $t0, 8192
  jal   tty_put_uint
  la    $a0, msg_free_end
  jal   tty_puts
  b     shell_loop

do_ps:
  la    $a0, msg_ps_hdr
  jal   tty_puts
  li    $s1, 0
do_ps_loop:
  li    $t0, MAX_PROCS
  beq   $s1, $t0, shell_loop
  li    $t1, PROC_STRIDE
  mul   $t2, $s1, $t1
  la    $s2, proc_table
  addu  $s2, $s2, $t2
  lw    $a0, 0($s2)          # PID
  jal   tty_put_uint
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  lw    $a0, 4($s2)          # PPID
  jal   tty_put_uint
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  lw    $t3, 8($s2)          # state
  beq   $t3, $zero, do_ps_slp
  la    $a0, st_run
  b     do_ps_st
do_ps_slp:
  la    $a0, st_sleep
do_ps_st:
  jal   tty_puts
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  lw    $a0, 12($s2)         # ticks
  jal   tty_put_uint
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  lw    $a0, 16($s2)         # cmd name pointer
  jal   tty_puts
  la    $a0, crlf
  jal   tty_puts
  addiu $s1, $s1, 1
  b     do_ps_loop

do_ls:
  la    $a0, msg_ls_hdr
  jal   tty_puts
  li    $s1, 0
do_ls_loop:
  li    $t0, MAX_FILES
  beq   $s1, $t0, shell_loop
  li    $t1, FILE_STRIDE
  mul   $t2, $s1, $t1
  la    $s2, vfs_table
  addu  $s2, $s2, $t2
  lbu   $t3, 0($s2)
  beq   $t3, $zero, do_ls_next
  lw    $t4, 20($s2)
  beq   $t4, $zero, do_ls_file
  li    $t5, 1
  beq   $t4, $t5, do_ls_proc
  la    $a0, type_dir
  b     do_ls_type
do_ls_proc:
  la    $a0, type_proc
  b     do_ls_type
do_ls_file:
  la    $a0, type_file
do_ls_type:
  jal   tty_puts
  li    $a0, 32
  jal   tty_putc
  addiu $a0, $s2, 24
  jal   strlen
  move  $a0, $v0
  jal   tty_put_uint
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  li    $a0, 32
  jal   tty_putc
  move  $a0, $s2
  jal   tty_puts
  la    $a0, crlf
  jal   tty_puts
do_ls_next:
  addiu $s1, $s1, 1
  b     do_ls_loop

do_cat:
  la    $a0, arg_buf
  jal   vfs_find
  bltz  $v0, do_cat_miss
  move  $s1, $v0
  # Dynamic /proc/uptime value
  la    $a0, arg_buf
  la    $a1, fn_up
  jal   streq
  bne   $v0, $zero, do_uptime
  li    $t1, FILE_STRIDE
  mul   $t2, $s1, $t1
  la    $a0, vfs_table
  addu  $a0, $a0, $t2
  addiu $a0, $a0, 24
  jal   tty_puts
  la    $a0, crlf
  jal   tty_puts
  b     shell_loop
do_cat_miss:
  la    $a0, msg_not_found
  jal   tty_puts
  b     shell_loop

do_touch:
  la    $a0, arg_buf
  lbu   $t0, 0($a0)
  beq   $t0, $zero, do_touch_err
  jal   vfs_find
  bgez  $v0, do_touch_ok     # already exists
  li    $s1, USER_FILE_START
do_touch_slot:
  li    $t0, MAX_FILES
  beq   $s1, $t0, do_touch_err
  li    $t1, FILE_STRIDE
  mul   $t2, $s1, $t1
  la    $s2, vfs_table
  addu  $s2, $s2, $t2
  lbu   $t3, 0($s2)
  beq   $t3, $zero, do_touch_alloc
  addiu $s1, $s1, 1
  b     do_touch_slot
do_touch_alloc:
  move  $a0, $s2
  la    $a1, arg_buf
  li    $a2, 19
  jal   strncpy
  sw    $zero, 20($s2)
  sb    $zero, 24($s2)
do_touch_ok:
  la    $a0, msg_touch_ok
  jal   tty_puts
  b     shell_loop
do_touch_err:
  la    $a0, msg_touch_err
  jal   tty_puts
  b     shell_loop

do_write:
  la    $a0, arg_buf
  lbu   $t0, 0($a0)
  beq   $t0, $zero, do_write_err
  jal   vfs_find
  bltz  $v0, do_write_err
  li    $t0, USER_FILE_START
  slt   $t1, $v0, $t0
  bne   $t1, $zero, do_write_err  # system files are read-only
  li    $t2, FILE_STRIDE
  mul   $t3, $v0, $t2
  la    $a0, vfs_table
  addu  $a0, $a0, $t3
  addiu $a0, $a0, 24
  la    $a1, arg2_buf
  li    $a2, 63
  jal   strncpy
  la    $a0, msg_wr_ok
  jal   tty_puts
  b     shell_loop
do_write_err:
  la    $a0, msg_wr_err
  jal   tty_puts
  b     shell_loop

do_rm:
  la    $a0, arg_buf
  jal   vfs_find
  li    $t0, USER_FILE_START
  slt   $t1, $v0, $t0
  bne   $t1, $zero, do_rm_err
  li    $t2, FILE_STRIDE
  mul   $t3, $v0, $t2
  la    $s2, vfs_table
  addu  $s2, $s2, $t3
  sb    $zero, 0($s2)
  sb    $zero, 24($s2)
  la    $a0, msg_rm_ok
  jal   tty_puts
  b     shell_loop
do_rm_err:
  la    $a0, msg_rm_err
  jal   tty_puts
  b     shell_loop

# ---- Kernel initialization ----
init_procs:
  la    $t0, proc_table
  # PID 0: swapper (SLEEP)
  sw    $zero, 0($t0)
  sw    $zero, 4($t0)
  sw    $zero, 8($t0)
  sw    $zero, 12($t0)
  la    $t1, pn_swapper
  sw    $t1, 16($t0)
  # PID 1: /bin/sh (RUN)
  addiu $t0, $t0, PROC_STRIDE
  li    $t1, 1
  sw    $t1, 0($t0)
  sw    $zero, 4($t0)
  sw    $t1, 8($t0)
  sw    $zero, 12($t0)
  la    $t1, pn_sh
  sw    $t1, 16($t0)
  # PID 2: tickd (RUN)
  addiu $t0, $t0, PROC_STRIDE
  li    $t1, 2
  sw    $t1, 0($t0)
  sw    $zero, 4($t0)
  li    $t1, 1
  sw    $t1, 8($t0)
  sw    $zero, 12($t0)
  la    $t1, pn_tickd
  sw    $t1, 16($t0)
  # PID 3: vfsd (SLP)
  addiu $t0, $t0, PROC_STRIDE
  li    $t1, 3
  sw    $t1, 0($t0)
  sw    $zero, 4($t0)
  sw    $zero, 8($t0)
  sw    $zero, 12($t0)
  la    $t1, pn_vfsd
  sw    $t1, 16($t0)
  jr    $ra

init_vfs:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  # Clear all 12 slots first.
  la    $t0, vfs_table
  li    $t1, 1056
init_vfs_zero:
  beq   $t1, $zero, init_vfs_seed
  sb    $zero, 0($t0)
  addiu $t0, $t0, 1
  addiu $t1, $t1, -1
  b     init_vfs_zero
init_vfs_seed:
  li    $a0, 0
  la    $a1, fn_motd
  li    $a2, 0
  la    $a3, fd_motd
  jal   vfs_seed
  li    $a0, 1
  la    $a1, fn_passwd
  li    $a2, 0
  la    $a3, fd_passwd
  jal   vfs_seed
  li    $a0, 2
  la    $a1, fn_ver
  li    $a2, 1
  la    $a3, fd_ver
  jal   vfs_seed
  li    $a0, 3
  la    $a1, fn_mem
  li    $a2, 1
  la    $a3, fd_mem
  jal   vfs_seed
  li    $a0, 4
  la    $a1, fn_up
  li    $a2, 1
  la    $a3, fd_null
  jal   vfs_seed
  li    $a0, 5
  la    $a1, fn_sh
  li    $a2, 0
  la    $a3, fd_sh
  jal   vfs_seed
  li    $a0, 6
  la    $a1, fn_tty
  li    $a2, 2
  la    $a3, fd_tty
  jal   vfs_seed
  li    $a0, 7
  la    $a1, fn_null
  li    $a2, 2
  la    $a3, fd_null
  jal   vfs_seed
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra

# a0=slot, a1=name, a2=kind, a3=data
vfs_seed:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s1, 8($sp)
  sw    $a2, 4($sp)
  sw    $a3, 0($sp)
  li    $t0, FILE_STRIDE
  mul   $t1, $a0, $t0
  la    $s1, vfs_table
  addu  $s1, $s1, $t1
  move  $a0, $s1
  li    $a2, 19
  jal   strncpy
  lw    $t2, 4($sp)
  sw    $t2, 20($s1)
  addiu $a0, $s1, 24
  lw    $a1, 0($sp)
  li    $a2, 63
  jal   strncpy
  lw    $s1, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra

# a0=filename -> v0=slot or -1
vfs_find:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s1, 4($sp)
  sw    $s2, 0($sp)
  move  $s2, $a0
  li    $s1, 0
vfs_find_loop:
  li    $t0, MAX_FILES
  beq   $s1, $t0, vfs_find_none
  li    $t1, FILE_STRIDE
  mul   $t2, $s1, $t1
  la    $a0, vfs_table
  addu  $a0, $a0, $t2
  lbu   $t3, 0($a0)
  beq   $t3, $zero, vfs_find_next
  move  $a1, $s2
  jal   streq
  bne   $v0, $zero, vfs_find_hit
vfs_find_next:
  addiu $s1, $s1, 1
  b     vfs_find_loop
vfs_find_hit:
  move  $v0, $s1
  b     vfs_find_done
vfs_find_none:
  li    $v0, -1
vfs_find_done:
  lw    $s2, 0($sp)
  lw    $s1, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra

count_user_files:
  li    $v0, 0
  li    $t0, USER_FILE_START
cuf_loop:
  li    $t1, MAX_FILES
  beq   $t0, $t1, cuf_done
  li    $t2, FILE_STRIDE
  mul   $t3, $t0, $t2
  la    $t4, vfs_table
  addu  $t4, $t4, $t3
  lbu   $t5, 0($t4)
  beq   $t5, $zero, cuf_next
  addiu $v0, $v0, 1
cuf_next:
  addiu $t0, $t0, 1
  b     cuf_loop
cuf_done:
  jr    $ra

# ---- Cooperative scheduler tick while waiting for TTY input ----
sched_tick:
  lw    $t0, kernel_ticks
  addiu $t0, $t0, 1
  sw    $t0, kernel_ticks
  # Increment tickd (PID 2) every tick, /bin/sh (PID 1) every 4 ticks.
  la    $t1, proc_table
  lw    $t2, 60($t1)         # slot 2, offset +12
  addiu $t2, $t2, 1
  sw    $t2, 60($t1)
  andi  $t3, $t0, 3
  bne   $t3, $zero, sched_tick_done
  lw    $t4, 36($t1)         # slot 1, offset +12
  addiu $t4, $t4, 1
  sw    $t4, 36($t1)
sched_tick_done:
  jr    $ra

# ---- TTY MMIO helpers ----
tty_getc:
tty_getc_wait:
  lbu   $t0, RX_CTRL($s0)
  andi  $t0, $t0, 1
  bne   $t0, $zero, tty_getc_ready
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   sched_tick
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  li    $v0, 32
  li    $a0, 4
  syscall
  b     tty_getc_wait
tty_getc_ready:
  lbu   $v0, RX_DATA($s0)
  jr    $ra

tty_putc:
tty_putc_wait:
  lbu   $t0, TX_CTRL($s0)
  andi  $t0, $t0, 1
  bne   $t0, $zero, tty_putc_ready
  li    $v0, 32
  li    $a0, 1
  syscall
  b     tty_putc_wait
tty_putc_ready:
  sb    $a0, TX_DATA($s0)
  jr    $ra

tty_puts:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s1, 0($sp)
  move  $s1, $a0
tty_puts_loop:
  lbu   $a0, 0($s1)
  beq   $a0, $zero, tty_puts_done
  jal   tty_putc
  addiu $s1, $s1, 1
  b     tty_puts_loop
tty_puts_done:
  lw    $s1, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra

tty_put_uint:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s1, 0($sp)
  la    $t0, num_buf
  addiu $t0, $t0, 14
  sb    $zero, 0($t0)
  move  $t1, $a0
  bne   $t1, $zero, tpu_loop
  addiu $t0, $t0, -1
  li    $t2, 48
  sb    $t2, 0($t0)
  b     tpu_emit
tpu_loop:
  beq   $t1, $zero, tpu_emit
  li    $t3, 10
  divu  $t1, $t3
  mflo  $t1
  mfhi  $t2
  addiu $t2, $t2, 48
  addiu $t0, $t0, -1
  sb    $t2, 0($t0)
  b     tpu_loop
tpu_emit:
  move  $a0, $t0
  jal   tty_puts
  lw    $s1, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra

tty_readline:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s1, 0($sp)
  li    $s1, 0
rl_loop:
  jal   tty_getc
  andi  $t0, $v0, 0xff
  # Swallow LF immediately following CR so CRLF counts as one Enter.
  lw    $t2, key_skip_lf
  beq   $t2, $zero, rl_check_cr
  sw    $zero, key_skip_lf
  li    $t1, 10              # LF
  beq   $t0, $t1, rl_loop
rl_check_cr:
  li    $t1, 13              # CR
  beq   $t0, $t1, rl_cr_done
  li    $t1, 10              # LF
  beq   $t0, $t1, rl_done
  li    $t1, 8               # BS
  beq   $t0, $t1, rl_bs
  li    $t1, 127             # DEL
  beq   $t0, $t1, rl_bs
  li    $t1, 32
  slt   $t2, $t0, $t1
  bne   $t2, $zero, rl_loop
  li    $t1, LINE_MAX
  beq   $s1, $t1, rl_loop
  la    $t3, line_buf
  addu  $t3, $t3, $s1
  sb    $t0, 0($t3)
  addiu $s1, $s1, 1
  move  $a0, $t0
  jal   tty_putc
  b     rl_loop
rl_bs:
  beq   $s1, $zero, rl_loop
  addiu $s1, $s1, -1
  la    $a0, bs_seq
  jal   tty_puts
  b     rl_loop
rl_cr_done:
  li    $t1, 1
  sw    $t1, key_skip_lf
rl_done:
  la    $t3, line_buf
  addu  $t3, $t3, $s1
  sb    $zero, 0($t3)
  sw    $s1, line_len
  la    $a0, crlf
  jal   tty_puts
  lw    $s1, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra

# Splits line_buf into cmd (line_buf), arg_buf, arg2_buf. Returns v0=1 if non-empty.
parse_line:
  sb    $zero, arg_buf
  sb    $zero, arg2_buf
  la    $t0, line_buf
pl_skip_lead:
  lbu   $t1, 0($t0)
  li    $t2, 32
  bne   $t1, $t2, pl_cmd_start
  addiu $t0, $t0, 1
  b     pl_skip_lead
pl_cmd_start:
  beq   $t1, $zero, pl_empty
  # Shift command left to start of line_buf if leading spaces existed.
  la    $t3, line_buf
pl_cmd_copy:
  lbu   $t1, 0($t0)
  beq   $t1, $zero, pl_cmd_end
  li    $t2, 32
  beq   $t1, $t2, pl_cmd_sp
  sb    $t1, 0($t3)
  addiu $t0, $t0, 1
  addiu $t3, $t3, 1
  b     pl_cmd_copy
pl_cmd_sp:
  sb    $zero, 0($t3)
  addiu $t0, $t0, 1
  # Skip spaces before arg1
pl_skip_arg1:
  lbu   $t1, 0($t0)
  li    $t2, 32
  bne   $t1, $t2, pl_arg1_start
  addiu $t0, $t0, 1
  b     pl_skip_arg1
pl_arg1_start:
  la    $t4, arg_buf
pl_arg1_copy:
  lbu   $t1, 0($t0)
  beq   $t1, $zero, pl_arg1_done
  li    $t2, 32
  beq   $t1, $t2, pl_arg1_sp
  sb    $t1, 0($t4)
  addiu $t0, $t0, 1
  addiu $t4, $t4, 1
  b     pl_arg1_copy
pl_arg1_sp:
  sb    $zero, 0($t4)
  addiu $t0, $t0, 1
pl_skip_arg2:
  lbu   $t1, 0($t0)
  li    $t2, 32
  bne   $t1, $t2, pl_arg2_start
  addiu $t0, $t0, 1
  b     pl_skip_arg2
pl_arg2_start:
  la    $t5, arg2_buf
pl_arg2_copy:
  lbu   $t1, 0($t0)
  beq   $t1, $zero, pl_arg2_done
  sb    $t1, 0($t5)
  addiu $t0, $t0, 1
  addiu $t5, $t5, 1
  b     pl_arg2_copy
pl_arg2_done:
  sb    $zero, 0($t5)
  b     pl_ok
pl_arg1_done:
  sb    $zero, 0($t4)
  b     pl_ok
pl_cmd_end:
  sb    $zero, 0($t3)
pl_ok:
  li    $v0, 1
  jr    $ra
pl_empty:
  li    $v0, 0
  jr    $ra

# ---- String helpers ----
streq:
  lbu   $t0, 0($a0)
  lbu   $t1, 0($a1)
  bne   $t0, $t1, streq_no
  beq   $t0, $zero, streq_yes
  addiu $a0, $a0, 1
  addiu $a1, $a1, 1
  b     streq
streq_yes:
  li    $v0, 1
  jr    $ra
streq_no:
  li    $v0, 0
  jr    $ra

strlen:
  li    $v0, 0
sl_loop:
  lbu   $t0, 0($a0)
  beq   $t0, $zero, sl_done
  addiu $a0, $a0, 1
  addiu $v0, $v0, 1
  b     sl_loop
sl_done:
  jr    $ra

# a0=dst, a1=src, a2=max_chars
strncpy:
  li    $t0, 0
snc_loop:
  beq   $t0, $a2, snc_done
  lbu   $t1, 0($a1)
  beq   $t1, $zero, snc_done
  sb    $t1, 0($a0)
  addiu $a0, $a0, 1
  addiu $a1, $a1, 1
  addiu $t0, $t0, 1
  b     snc_loop
snc_done:
  sb    $zero, 0($a0)
  jr    $ra
