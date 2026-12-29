# ============================================================
# MARS-OS 1.3 - windowed desktop with a text mode compositor
#
# The previous desktop painted straight at the terminal, so two
# overlapping windows simply corrupted each other. Everything now
# renders into an 80x25 cell back buffer of characters plus colour
# attributes; only rows that actually changed are flushed to the
# TTY. Overlap, z-order, dragging and resizing all become ordinary
# buffer writes, and a clip rectangle keeps window content from
# bleeding past its own frame.
#
# Layout
#   row 1      menu bar with pull down menus and one level of submenus
#   rows 2-24  desktop, windows float here
#   row 25     task bar, one button per open window
#
# Mouse: DECSET 1002 gives press, release and drag motion as SGR
# reports, which is what a title bar drag and a corner resize need.
# ============================================================

.eqv SCR_COLS   80
.eqv SCR_ROWS   25
.eqv DESK_TOP   2
.eqv DESK_BOTTOM 24

.eqv ATTR_DESK    0
.eqv ATTR_WIN     1
.eqv ATTR_TITLE   2
.eqv ATTR_TITLEI  3
.eqv ATTR_MENU    4
.eqv ATTR_HILITE  5
.eqv ATTR_SHADOW  6
.eqv ATTR_ACCENT  7

.eqv WIN_MAX    6
.eqv WIN_MIN_W  22
.eqv WIN_MIN_H  6

.eqv WK_FREE     0
.eqv WK_PROGRAMS 1
.eqv WK_ABOUT    2
.eqv WK_FILES    3
.eqv WK_COMMANDS 4
.eqv WK_SYSTEM   5
.eqv WK_HELP     6
.eqv WK_MEMORY   7
.eqv WK_DISK     8
.eqv WK_ASCII    9
.eqv WK_DATE     10
.eqv WK_PRIMES   11
.eqv WK_FIB      12
.eqv WK_BANNER   13
.eqv WK_BENCH    14
.eqv WK_LIFE     15
.eqv WK_GUESS    16
.eqv WK_CALC     17
.eqv WK_TASKS    18
.eqv WK_SETTINGS 19
.eqv WK_TERMINAL 20
.eqv WK_COUNT    21

.eqv ACT_NONE      0
.eqv ACT_TERMINAL  1
.eqv ACT_EDITOR    2
.eqv ACT_SHEET     3
.eqv ACT_BASIC     4
.eqv ACT_ABOUT     5
.eqv ACT_FILES     6
.eqv ACT_COMMANDS  7
.eqv ACT_SYSTEM    8
.eqv ACT_HELP      9
.eqv ACT_PROGRAMS  10
.eqv ACT_CLOSE     11
.eqv ACT_CASCADE   12
.eqv ACT_TILE      13
.eqv ACT_CLOSE_ALL 14
.eqv ACT_SHUTDOWN  15
.eqv ACT_RESTART   16
.eqv ACT_EDIT_NEW  17
.eqv ACT_SHEET_NEW 18
.eqv ACT_BASIC_NEW 19
.eqv ACT_ASCII     20
.eqv ACT_LIFE      21
.eqv ACT_GUESS     22
.eqv ACT_DATE      23
.eqv ACT_BENCH     24
.eqv ACT_BANNER    25
.eqv ACT_PRIMES    26
.eqv ACT_FIB       27
.eqv ACT_MEMORY    28
.eqv ACT_DISK      29
.eqv ACT_DAW       30
.eqv ACT_CALC      31
.eqv ACT_MAXIMIZE  32
.eqv ACT_MINIMIZE  33
.eqv ACT_TASKS     34
.eqv ACT_SETTINGS  35
.eqv ACT_LUA       36
.eqv ACT_IDE       37
.eqv ACT_TERM_WIN  38

.data
.align 2

# ---- compositor ----
scr_char:   .space 2000       # SCR_COLS * SCR_ROWS
scr_attr:   .space 2000
scr_pchar:  .space 2000       # last frame, for row level diffing
scr_pattr:  .space 2000
scr_full:   .word 1           # force a complete flush
clip_r0:    .word 1
clip_c0:    .word 1
clip_r1:    .word 25
clip_c1:    .word 80

# Colour attributes. Index order must match the ATTR_ constants.
attr_table: .word sgr_desk, sgr_win, sgr_title, sgr_titlei
            .word sgr_menu, sgr_hilite, sgr_shadow, sgr_accent
sgr_desk:   .byte 27
            .ascii "[0;37;44m"
            .byte 0
sgr_win:    .byte 27
            .ascii "[0;30;47m"
            .byte 0
sgr_title:  .byte 27
            .ascii "[0;1;97;44m"
            .byte 0
sgr_titlei: .byte 27
            .ascii "[0;1;30;47m"
            .byte 0
sgr_menu:   .byte 27
            .ascii "[0;30;47m"
            .byte 0
sgr_hilite: .byte 27
            .ascii "[0;1;97;44m"
            .byte 0
sgr_shadow: .byte 27
            .ascii "[0;90;40m"
            .byte 0
sgr_accent: .byte 27
            .ascii "[0;1;31;47m"
            .byte 0

# Alternate OS themes: desk, win, title, titlei, menu, hilite, shadow, accent.
sgr_teal_desk:   .byte 27
                 .ascii "[0;37;46m"
                 .byte 0
sgr_teal_title:  .byte 27
                 .ascii "[0;1;97;46m"
                 .byte 0
sgr_teal_hilite: .byte 27
                 .ascii "[0;1;97;46m"
                 .byte 0
sgr_dark_desk:   .byte 27
                 .ascii "[0;90;40m"
                 .byte 0
sgr_dark_win:    .byte 27
                 .ascii "[0;37;40m"
                 .byte 0
sgr_dark_title:  .byte 27
                 .ascii "[0;1;97;44m"
                 .byte 0
sgr_dark_titlei: .byte 27
                 .ascii "[0;90;40m"
                 .byte 0
sgr_dark_menu:   .byte 27
                 .ascii "[0;30;47m"
                 .byte 0
sgr_dark_accent: .byte 27
                 .ascii "[0;1;96;40m"
                 .byte 0
sgr_amb_win:     .byte 27
                 .ascii "[0;33;40m"
                 .byte 0
sgr_amb_title:   .byte 27
                 .ascii "[0;1;30;43m"
                 .byte 0
sgr_amb_hilite:  .byte 27
                 .ascii "[0;1;30;43m"
                 .byte 0
sgr_amb_accent:  .byte 27
                 .ascii "[0;1;93;40m"
                 .byte 0
sgr_mat_win:     .byte 27
                 .ascii "[0;32;40m"
                 .byte 0
sgr_mat_title:   .byte 27
                 .ascii "[0;1;30;42m"
                 .byte 0
sgr_mat_hilite:  .byte 27
                 .ascii "[0;1;30;42m"
                 .byte 0
sgr_mat_accent:  .byte 27
                 .ascii "[0;1;92;40m"
                 .byte 0

.align 2
theme_0: .word sgr_desk, sgr_win, sgr_title, sgr_titlei, sgr_menu, sgr_hilite, sgr_shadow, sgr_accent
theme_1: .word sgr_teal_desk, sgr_win, sgr_teal_title, sgr_titlei, sgr_menu, sgr_teal_hilite, sgr_shadow, sgr_accent
theme_2: .word sgr_dark_desk, sgr_dark_win, sgr_dark_title, sgr_dark_titlei, sgr_dark_menu, sgr_hilite, sgr_shadow, sgr_dark_accent
theme_3: .word sgr_dark_desk, sgr_amb_win, sgr_amb_title, sgr_dark_titlei, sgr_dark_menu, sgr_amb_hilite, sgr_shadow, sgr_amb_accent
theme_4: .word sgr_dark_desk, sgr_mat_win, sgr_mat_title, sgr_dark_titlei, sgr_dark_menu, sgr_mat_hilite, sgr_shadow, sgr_mat_accent
theme_tables: .word theme_0, theme_1, theme_2, theme_3, theme_4

desktop_hide_cur: .byte 27
                  .ascii "[?25l"
                  .byte 0
desktop_show_cur: .byte 27
                  .ascii "[?25h"
                  .byte 0

# ---- window table ----
.align 2
win_kind:   .space 24         # WIN_MAX words
win_row:    .space 24
win_col:    .space 24
win_w:      .space 24
win_h:      .space 24
win_scroll: .space 24
win_min:    .space 24         # 1 when minimized to the taskbar
win_max:    .space 24         # 1 when maximized over the desktop band
win_srow:   .space 24         # saved geometry for restore after maximize
win_scol:   .space 24
win_sw:     .space 24
win_sh:     .space 24
win_order:  .space 24         # open window ids, front-most last
win_open:   .word 0

# ---- taskbar clock & OS personalization ----
desk_theme:     .word 0       # 0..4 index into theme_tables
desk_wallpaper: .word '.'     # desktop fill character
clock_mode:     .word 0       # 0 = 24h HH:MM:SS, 1 = 24h HH:MM, 2 = 12h AM/PM
clock_init:     .word 0
clock_last_ms:  .word 0
clock_ticks:    .word 0
clock_text:     .asciiz "00:00:00"
.align 2

drag_mode:  .word 0           # 0 idle, 1 move, 2 resize
drag_win:   .word 0
drag_dr:    .word 0
drag_dc:    .word 0

menu_open:  .word -1          # index into menu_bar, -1 when closed
menu_sub:   .word -1          # index of the item whose submenu is open
menu_item:  .word -1          # highlighted entry
menu_hot:   .word -1          # entry whose submenu is open
menu_start: .word 0           # root is anchored above the Start button
menu_xs:    .space 32         # first column of each menu title
desk_run:   .word 1
desk_dirty: .word 1
desk_arg:     .word 0
desk_handler: .word 0
ext_bas:      .asciiz ".bas"
ext_sht:      .asciiz ".sht"
ext_lua:      .asciiz ".lua"
fm_btn_ide:   .asciiz "[I]"
fm_btn_copy:  .asciiz "[C]"
fm_btn_del:   .asciiz "[D]"
fm_btn_newf:  .asciiz "[+File]"
fm_btn_newd:  .asciiz "[+Dir]"
fm_btn_up:    .asciiz "[Up]"
fm_path_lbl:  .asciiz "Path:"
fm_new_seq:   .word 1
fm_dir_seq:   .word 1
fm_tmp_name:  .space 24
fm_tmp_buf:   .space 1024
fm_pre_copy:  .asciiz "c_"
fm_pre_file:  .asciiz "new"
fm_pre_dir:   .asciiz "dir"
.align 2
win_close_box: .asciiz "[X]"
ic_terminal:  .asciiz "[>_]"
ic_editor:    .asciiz "[A ]"
ic_sheet:     .asciiz "[##]"
ic_basic:     .asciiz "[10]"
ic_files:     .asciiz "[==]"
ic_command:   .asciiz "[$ ]"
scratch_name: .asciiz "scratch.txt"
scratch_sheet: .asciiz "new.sht"
arg_life:   .asciiz "18"
arg_primes: .asciiz "120"
arg_fib:    .asciiz "16"
arg_banner: .asciiz "MARS OS"
desktop_empty: .byte 0

# ---- menu structure ----
# Bar entry: label, item table. Item: label, action, submenu.
.align 2
menu_bar:
  .word mb_system,   items_system
  .word mb_programs, items_programs
  .word mb_windows,  items_windows
  .word mb_help,     items_help
  .word 0, 0

items_system:
  .word mi_about,     ACT_ABOUT,     0
  .word mi_sysinfo,   ACT_SYSTEM,    0
  .word mi_memory,    ACT_MEMORY,    0
  .word mi_disk,      ACT_DISK,      0
  .word mi_restart,   ACT_RESTART,   0
  .word mi_shutdown,  ACT_SHUTDOWN,  0
  .word os_lbl_settings, ACT_SETTINGS, 0
  .word os_lbl_tasks,    ACT_TASKS,    0
  .word 0, 0, 0

items_programs:
  .word mi_terminal,  ACT_TERMINAL,  0
  .word mi_editor,    ACT_NONE,      items_editor
  .word mi_sheet,     ACT_NONE,      items_sheet
  .word mi_basic,     ACT_NONE,      items_basic
  .word mi_utils,     ACT_NONE,      items_utils
  .word mi_files,     ACT_FILES,     0
  .word mi_commands,  ACT_COMMANDS,  0
  .word 0, 0, 0

items_editor:
  .word mi_edit_notes,  ACT_EDITOR,    0
  .word mi_edit_new,    ACT_EDIT_NEW,  0
  .word 0, 0, 0

items_sheet:
  .word mi_sheet_open,  ACT_SHEET,     0
  .word mi_sheet_new,   ACT_SHEET_NEW, 0
  .word 0, 0, 0

items_basic:
  .word mi_basic_demo,  ACT_BASIC,     0
  .word mi_basic_new,   ACT_BASIC_NEW, 0
  .word 0, 0, 0

items_utils:
  .word mi_ascii,   ACT_ASCII,   0
  .word mi_life,    ACT_LIFE,    0
  .word mi_guess,   ACT_GUESS,   0
  .word mi_date,    ACT_DATE,    0
  .word mi_bench,   ACT_BENCH,   0
  .word mi_banner,  ACT_BANNER,  0
  .word mi_primes,  ACT_PRIMES,  0
  .word mi_fib,     ACT_FIB,     0
  .word daw_menu_label, ACT_DAW, 0
  .word cmd_calc,   ACT_CALC,    0
  .word os_lbl_lua, ACT_LUA,     0
  .word os_lbl_ide, ACT_IDE,     0
  .word os_lbl_twin, ACT_TERM_WIN, 0
  .word 0, 0, 0

items_windows:
  .word mi_programs,   ACT_PROGRAMS,  0
  .word mi_files,      ACT_FILES,     0
  .word mi_sysinfo,    ACT_SYSTEM,    0
  .word mi_cascade,    ACT_CASCADE,   0
  .word mi_tile,       ACT_TILE,      0
  .word mi_close,      ACT_CLOSE,     0
  .word mi_close_all,  ACT_CLOSE_ALL, 0
  .word os_lbl_max,    ACT_MAXIMIZE,  0
  .word os_lbl_min,    ACT_MINIMIZE,  0
  .word os_lbl_tasks,  ACT_TASKS,     0
  .word os_lbl_twin,   ACT_TERM_WIN,  0
  .word 0, 0, 0

items_help:
  .word mi_commands,   ACT_COMMANDS,  0
  .word mi_keys,       ACT_HELP,      0
  .word mi_about,      ACT_ABOUT,     0
  .word 0, 0, 0

# Program Manager icons: glyph, label, action.
icon_table:
  .word ic_terminal, mi_terminal,  ACT_TERMINAL
  .word ic_editor,   mi_editor,    ACT_EDITOR
  .word ic_sheet,    mi_sheet,     ACT_SHEET
  .word ic_basic,    mi_basic,     ACT_BASIC
  .word daw_icon,    daw_menu_label, ACT_DAW
  .word ic_files,    mi_files,     ACT_FILES
  .word ic_command,  mi_commands,  ACT_COMMANDS
  .word 0, 0, 0

# Window titles indexed by kind.
title_table: .word desktop_empty, wt_programs, wt_about, wt_files
             .word wt_commands, wt_system, wt_help
             .word mi_memory, mi_disk, mi_ascii, mi_date
             .word mi_primes, mi_fib, mi_banner, mi_bench
             .word mi_life, mi_guess, cmd_calc
             .word os_lbl_tasks, os_lbl_settings, os_lbl_twin

# Neutral OS feature labels (shared across all locales, matching Mini-DAW style).
os_lbl_tasks:     .asciiz "Task Manager"
os_lbl_settings:  .asciiz "Control Panel"
os_lbl_twin:      .asciiz "Terminal Window"
os_lbl_lua:       .asciiz "Lua REPL"
os_lbl_ide:       .asciiz "BASIC/Lua IDE"
os_lbl_max:       .asciiz "Maximize / Restore"
os_lbl_min:       .asciiz "Minimize"
os_hdr_tasks:     .asciiz "PID  TYPE            STATE   SIZE"
os_st_focus:      .asciiz "focus "
os_st_open:       .asciiz "open  "
os_st_min:        .asciiz "min   "
os_st_max:        .asciiz "max   "
os_ticks_lbl:     .asciiz "clock ticks: "
os_btn_focus:     .asciiz "[Focus]"
os_btn_end:       .asciiz "[End]"
os_btn_tile:      .asciiz "[Tile]"
os_btn_cascade:   .asciiz "[Cascade]"
os_btn_closeall:  .asciiz "[Close All]"
os_sec_theme:     .asciiz "Theme:"
os_sec_wall:      .asciiz "Wallpaper:"
os_sec_clock:     .asciiz "Taskbar clock:"
os_sec_layout:    .asciiz "Windows:"
os_th0:           .asciiz "[Blue]"
os_th1:           .asciiz "[Teal]"
os_th2:           .asciiz "[Dark]"
os_th3:           .asciiz "[Amber]"
os_th4:           .asciiz "[Matrix]"
os_wl_chars:      .ascii ".:+# "
os_wl0:           .asciiz "[ . ]"
os_wl1:           .asciiz "[ : ]"
os_wl2:           .asciiz "[ + ]"
os_wl3:           .asciiz "[ # ]"
os_wl4:           .asciiz "[   ]"
os_ck0:           .asciiz "[24h:s]"
os_ck1:           .asciiz "[24h]"
os_ck2:           .asciiz "[12h]"
os_tasks_sel:     .word 0
.align 2

# Map shell command handlers to desktop window actions so clicking them in the
# Commands window opens their windowed GUI instead of dropping back to console.
.align 2
command_win_table:
  .word command_mem,     ACT_MEMORY
  .word command_df,      ACT_DISK
  .word command_ascii,   ACT_ASCII
  .word command_date,    ACT_DATE
  .word command_primes,  ACT_PRIMES
  .word command_fib,     ACT_FIB
  .word command_banner,  ACT_BANNER
  .word command_bench,   ACT_BENCH
  .word command_life,    ACT_LIFE
  .word command_guess,   ACT_GUESS
  .word command_calc,    ACT_CALC
  .word command_base,    ACT_CALC
  .word command_ps,      ACT_TASKS
  .word command_lua,     ACT_LUA
  .word command_ide,     ACT_IDE
  .word command_about,   ACT_ABOUT
  .word command_sysinfo, ACT_SYSTEM
  .word command_help,    ACT_HELP
  .word 0, 0

.eqv TERM_MAX_LINES 64
.eqv TERM_LINE_CAP  76

# ---- windowed terminal state ----
.align 2
term_lines:     .space 4864    # TERM_MAX_LINES * TERM_LINE_CAP
term_head:      .word 0        # oldest line index in ring
term_count:     .word 1        # lines currently stored (1..TERM_MAX_LINES)
term_cur_col:   .word 0        # write col on newest line
term_esc_state: .word 0        # 0 normal, 1 saw ESC, 2 inside CSI
term_init:      .word 0
term_input:     .space 128
term_in_len:    .word 0
term_hist_idx:  .word 0        # 0 typing live, 1..HISTORY_SLOTS recalled
term_sb_win:    .word -1       # window id during scrollbar thumb drag
term_banner_1:  .asciiz "MARS-OS Terminal Window (64-line scrollback + history)"
term_banner_2:  .asciiz "Type 'help', 'ls', 'lua demo.lua', 'clear', 'exit'."
term_banner_3:  .asciiz "Up/Down: history | Wheel/PgUp/PgDn/Scrollbar: scroll"
term_prompt_gt: .asciiz "> "
term_msg_ret:   .asciiz "[returned to desktop]"
term_msg_unk:   .asciiz "command not found: "
term_cmd_clear: .asciiz "clear"
term_cmd_exit:  .asciiz "exit"
term_cmd_desk:  .asciiz "desktop"
term_cmd_edit:  .asciiz "edit"
term_cmd_sheet: .asciiz "sheet"
term_cmd_daw:   .asciiz "daw"
term_cmd_ide:   .asciiz "ide"
term_cmd_basic: .asciiz "basic"
term_cmd_lua:   .asciiz "lua"
term_cmd_life:  .asciiz "life"
term_cmd_guess: .asciiz "guess"
term_cmd_shut:  .asciiz "shutdown"
term_cmd_reb:   .asciiz "reboot"
.align 2

# ---- windowed app state ----
.align 2
wapp_buf:          .space 48
wapp_primes_limit: .word 120
wapp_fib_count:    .word 16
wapp_banner_text:  .ascii "MARS OS"
                   .byte 0, 0, 0, 0, 0, 0, 0, 0, 0
wapp_banner_len:   .word 7
wapp_bench_ran:    .word 0
wapp_bench_ips:    .word 0
wapp_bench_ms:     .word 0
wapp_bench_inst:   .word 0
wapp_life_seeded:  .word 0
wapp_life_gen:     .word 0
wapp_guess_active: .word 0
wapp_guess_secret: .word 0
wapp_guess_tries:  .word 0
wapp_guess_input:  .word 0
wapp_guess_has_in: .word 0
wapp_guess_state:  .word 0   # 0 playing, 1 higher, 2 lower, 3 won, 4 lost
wapp_calc_a:       .word 0
wapp_calc_b:       .word 0
wapp_calc_op:      .word 0   # 0 entering A, else ASCII operator
wapp_calc_res:     .word 0
wapp_calc_err:     .word 0   # 1 div/mod by zero
wapp_calc_done:    .word 0   # 1 result displayed (next digit resets A)
wapp_calc_has_b:   .word 0   # 1 if user entered at least one digit of B
wapp_calc_neg:     .word 0

wapp_btn_refresh:  .asciiz "[ Refresh ]"
wapp_btn_run:      .asciiz "[ Run ]"
wapp_btn_step:     .asciiz "[Step]"
wapp_btn_seed:     .asciiz "[Seed]"
wapp_btn_clear:    .asciiz "[Clear]"
wapp_btn_guess:    .asciiz "[Guess]"
wapp_btn_new:      .asciiz "[New]"
wapp_btn_m10:      .asciiz "[-10]"
wapp_btn_p10:      .asciiz "[+10]"
wapp_btn_m1:       .asciiz "[-]"
wapp_btn_p1:       .asciiz "[+]"
wapp_slash:        .asciiz " / "
wapp_colon:        .asciiz ": "
wapp_hex_prefix:   .asciiz "0x"
wapp_gen_lbl:      .asciiz "gen:"
wapp_live_lbl:     .asciiz "live:"
wapp_tries_lbl:    .asciiz " / 7"
wapp_err_div0:     .asciiz "ERR: /0"
wapp_banner_hint:  .asciiz "Type A-Z 0-9 Space | Backspace"
wapp_life_hint:    .asciiz "Click cell | Space:step R:seed C:clear"
wapp_primes_lbl:   .asciiz "N <= "
wapp_fib_lbl:      .asciiz "N = "
wapp_calc_row0:    .asciiz "[7][8][9][/][C]"
wapp_calc_row1:    .asciiz "[4][5][6][*][%]"
wapp_calc_row2:    .asciiz "[1][2][3][-][&]"
wapp_calc_row3:    .asciiz "[0][<][=][+][|]"
wapp_calc_keys:    .ascii "789/C456*%123-&0<=+|"
.align 2

.text

# ------------------------------------------------------------
# Compositor primitives
#
# Every painter writes into scr_char and scr_attr. Nothing reaches
# the terminal until scr_flush runs, which is what makes overlap
# and z-order behave.
# ------------------------------------------------------------

scr_reset_clip:
  li    $t0, 1
  sw    $t0, clip_r0
  sw    $t0, clip_c0
  li    $t0, SCR_ROWS
  sw    $t0, clip_r1
  li    $t0, SCR_COLS
  sw    $t0, clip_c1
  jr    $ra
  nop

# a0 = top row, a1 = left column, a2 = bottom row, a3 = right column
scr_set_clip:
  # Intersect every caller-provided rectangle with the physical framebuffer.
  # Windows may be dragged or resized at the edge; an unchecked clip would let
  # the tight fill/text loops write beyond the two 2000-byte screen buffers.
  li    $t0, 1
  slt   $t1, $a2, $t0
  bne   $t1, $zero, scr_set_clip_empty
  nop
  li    $t0, SCR_ROWS
  slt   $t1, $t0, $a0
  bne   $t1, $zero, scr_set_clip_empty
  nop
  li    $t0, 1
  slt   $t1, $a3, $t0
  bne   $t1, $zero, scr_set_clip_empty
  nop
  li    $t0, SCR_COLS
  slt   $t1, $t0, $a1
  bne   $t1, $zero, scr_set_clip_empty
  nop

  li    $t0, 1
  slt   $t1, $a0, $t0
  beq   $t1, $zero, scr_set_clip_top_max
  nop
  move  $a0, $t0
scr_set_clip_top_max:
  li    $t0, SCR_ROWS
  slt   $t1, $t0, $a0
  beq   $t1, $zero, scr_set_clip_bottom_min
  nop
  move  $a0, $t0
scr_set_clip_bottom_min:
  li    $t0, 1
  slt   $t1, $a2, $t0
  beq   $t1, $zero, scr_set_clip_bottom_max
  nop
  move  $a2, $t0
scr_set_clip_bottom_max:
  li    $t0, SCR_ROWS
  slt   $t1, $t0, $a2
  beq   $t1, $zero, scr_set_clip_left_min
  nop
  move  $a2, $t0
scr_set_clip_left_min:
  li    $t0, 1
  slt   $t1, $a1, $t0
  beq   $t1, $zero, scr_set_clip_left_max
  nop
  move  $a1, $t0
scr_set_clip_left_max:
  li    $t0, SCR_COLS
  slt   $t1, $t0, $a1
  beq   $t1, $zero, scr_set_clip_right_min
  nop
  move  $a1, $t0
scr_set_clip_right_min:
  li    $t0, 1
  slt   $t1, $a3, $t0
  beq   $t1, $zero, scr_set_clip_right_max
  nop
  move  $a3, $t0
scr_set_clip_right_max:
  li    $t0, SCR_COLS
  slt   $t1, $t0, $a3
  beq   $t1, $zero, scr_set_clip_order
  nop
  move  $a3, $t0
scr_set_clip_order:
  slt   $t1, $a2, $a0
  bne   $t1, $zero, scr_set_clip_empty
  nop
  slt   $t1, $a3, $a1
  bne   $t1, $zero, scr_set_clip_empty
  nop
  sw    $a0, clip_r0
  sw    $a1, clip_c0
  sw    $a2, clip_r1
  sw    $a3, clip_c1
  jr    $ra
  nop

scr_set_clip_empty:
  li    $t0, 1
  sw    $t0, clip_r0
  sw    $t0, clip_c0
  sw    $zero, clip_r1
  sw    $zero, clip_c1
  jr    $ra
  nop

# a0 = row, a1 = column, a2 = character, a3 = attribute
scr_put:
  lw    $t0, clip_r0
  slt   $t1, $a0, $t0
  bne   $t1, $zero, scr_put_done
  nop
  lw    $t0, clip_r1
  slt   $t1, $t0, $a0
  bne   $t1, $zero, scr_put_done
  nop
  lw    $t0, clip_c0
  slt   $t1, $a1, $t0
  bne   $t1, $zero, scr_put_done
  nop
  lw    $t0, clip_c1
  slt   $t1, $t0, $a1
  bne   $t1, $zero, scr_put_done
  nop
  addiu $t2, $a0, -1
  li    $t3, SCR_COLS
  mul   $t2, $t2, $t3
  addiu $t3, $a1, -1
  addu  $t2, $t2, $t3
  la    $t4, scr_char
  addu  $t4, $t4, $t2
  sb    $a2, 0($t4)
  la    $t4, scr_attr
  addu  $t4, $t4, $t2
  sb    $a3, 0($t4)
scr_put_done:
  jr    $ra
  nop

# a0 = row, a1 = column, a2 = width, a3 = height, t8 = character, t9 = attribute
# Clamped once against the clip box, then written with a tight inner loop:
# routing every cell through scr_put made a full frame cost megainstructions.
scr_fill:
  blez  $a2, scr_fill_done
  nop
  blez  $a3, scr_fill_done
  nop
  lw    $t0, clip_r0
  move  $t1, $a0
  slt   $t2, $t1, $t0
  beq   $t2, $zero, scr_fill_row_end
  nop
  move  $t1, $t0                # first row
scr_fill_row_end:
  addu  $t2, $a0, $a3
  addiu $t2, $t2, -1
  lw    $t3, clip_r1
  slt   $t4, $t3, $t2
  beq   $t4, $zero, scr_fill_col_start
  nop
  move  $t2, $t3                # last row
scr_fill_col_start:
  lw    $t0, clip_c0
  move  $t3, $a1
  slt   $t4, $t3, $t0
  beq   $t4, $zero, scr_fill_col_end
  nop
  move  $t3, $t0                # first column
scr_fill_col_end:
  addu  $t4, $a1, $a2
  addiu $t4, $t4, -1
  lw    $t5, clip_c1
  slt   $t6, $t5, $t4
  beq   $t6, $zero, scr_fill_rows
  nop
  move  $t4, $t5                # last column
scr_fill_rows:
  slt   $t5, $t2, $t1
  bne   $t5, $zero, scr_fill_done
  nop
  slt   $t5, $t4, $t3
  bne   $t5, $zero, scr_fill_done
  nop
  addiu $t5, $t1, -1
  li    $t6, SCR_COLS
  mul   $t5, $t5, $t6
  addiu $t6, $t3, -1
  addu  $t5, $t5, $t6           # first cell of the clipped span
  la    $t6, scr_char
  addu  $t6, $t6, $t5
  la    $t7, scr_attr
  addu  $t7, $t7, $t5
  subu  $t5, $t4, $t3
  addiu $t5, $t5, 1             # cells in the span
scr_fill_span:
  blez  $t5, scr_fill_next
  nop
  sb    $t8, 0($t6)
  sb    $t9, 0($t7)
  addiu $t6, $t6, 1
  addiu $t7, $t7, 1
  addiu $t5, $t5, -1
  b     scr_fill_span
  nop
scr_fill_next:
  addiu $t1, $t1, 1
  b     scr_fill_rows
  nop
scr_fill_done:
  jr    $ra
  nop
# a0 = row, a1 = column, a2 = string, a3 = attribute
scr_text:
  lw    $t0, clip_r0
  slt   $t1, $a0, $t0
  bne   $t1, $zero, scr_text_done
  nop
  lw    $t0, clip_r1
  slt   $t1, $t0, $a0
  bne   $t1, $zero, scr_text_done
  nop
  addiu $t0, $a0, -1
  li    $t1, SCR_COLS
  mul   $t0, $t0, $t1           # row base
  lw    $t6, clip_c0
  lw    $t7, clip_c1
  move  $t1, $a1                # current column
scr_text_loop:
  lbu   $t2, 0($a2)
  beq   $t2, $zero, scr_text_done
  nop
  slt   $t3, $t7, $t1
  bne   $t3, $zero, scr_text_done
  nop
  slt   $t3, $t1, $t6
  bne   $t3, $zero, scr_text_skip
  nop
  addiu $t3, $t1, -1
  addu  $t3, $t0, $t3
  la    $t4, scr_char
  addu  $t4, $t4, $t3
  sb    $t2, 0($t4)
  la    $t4, scr_attr
  addu  $t4, $t4, $t3
  sb    $a3, 0($t4)
scr_text_skip:
  addiu $a2, $a2, 1
  addiu $t1, $t1, 1
  b     scr_text_loop
  nop
scr_text_done:
  jr    $ra
  nop
scr_uint:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s4, $a0
  move  $s5, $a1
  move  $s7, $a3
  la    $a0, scratch_buf
  move  $a1, $a2
  jal   uint_to_text
  nop
  move  $s6, $v0
  # uint_to_text reports a length and leaves no terminator, so a shorter
  # number would otherwise inherit digits from the previous one.
  la    $t0, scratch_buf
  addu  $t0, $t0, $v0
  sb    $zero, 0($t0)
  move  $a0, $s4
  move  $a1, $s5
  la    $a2, scratch_buf
  move  $a3, $s7
  jal   scr_text
  nop
  move  $v0, $s6
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = attribute: paints the whole buffer with spaces.
# a0 = attribute: paints the whole buffer with spaces.
scr_clear:
  la    $t0, scr_char
  la    $t1, scr_attr
  li    $t2, 2000
  li    $t3, ' '
scr_clear_loop:
  blez  $t2, scr_clear_done
  nop
  sb    $t3, 0($t0)
  sb    $a0, 0($t1)
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  addiu $t2, $t2, -1
  b     scr_clear_loop
  nop
scr_clear_done:
  jr    $ra
  nop
scr_flush:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $zero              # row index, zero based
scr_flush_rows:
  li    $t0, SCR_ROWS
  beq   $s3, $t0, scr_flush_done
  nop
  li    $t0, SCR_COLS
  mul   $s4, $s3, $t0           # first cell of the row
  lw    $t0, scr_full
  bne   $t0, $zero, scr_flush_row
  nop
  move  $a0, $s4
  jal   scr_row_changed
  nop
  beq   $v0, $zero, scr_flush_next
  nop
scr_flush_row:
  addiu $a0, $s3, 1
  li    $a1, 1
  jal   ansi_goto
  nop
  li    $s6, -1                 # attribute currently selected
  move  $s5, $zero
scr_flush_cols:
  li    $t0, SCR_COLS
  beq   $s5, $t0, scr_flush_next
  nop
  addu  $t1, $s4, $s5
  la    $t2, scr_attr
  addu  $t2, $t2, $t1
  lbu   $s7, 0($t2)
  beq   $s7, $s6, scr_flush_char
  nop
  move  $s6, $s7
  sll   $t3, $s7, 2
  la    $t4, attr_table
  addu  $t4, $t4, $t3
  lw    $a0, 0($t4)
  jal   tty_puts
  nop
scr_flush_char:
  addu  $t1, $s4, $s5
  la    $t2, scr_char
  addu  $t2, $t2, $t1
  lbu   $a0, 0($t2)
  jal   tty_putc
  nop
  addiu $s5, $s5, 1
  b     scr_flush_cols
  nop
scr_flush_next:
  addiu $s3, $s3, 1
  b     scr_flush_rows
  nop
scr_flush_done:
  # The frame just drawn becomes the comparison baseline.
  la    $a0, scr_pchar
  la    $a1, scr_char
  li    $a2, 2000
  jal   mem_move
  nop
  la    $a0, scr_pattr
  la    $a1, scr_attr
  li    $a2, 2000
  jal   mem_move
  nop
  sw    $zero, scr_full
  la    $a0, esc_normal
  jal   tty_puts
  nop
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = first cell of a row. v0 = 1 when the row differs from last frame.
scr_row_changed:
  move  $t0, $a0
  li    $t1, SCR_COLS
  la    $t2, scr_char
  addu  $t2, $t2, $t0
  la    $t3, scr_pchar
  addu  $t3, $t3, $t0
  la    $t4, scr_attr
  addu  $t4, $t4, $t0
  la    $t5, scr_pattr
  addu  $t5, $t5, $t0
scr_row_changed_loop:
  blez  $t1, scr_row_changed_same
  nop
  lbu   $t6, 0($t2)
  lbu   $t7, 0($t3)
  bne   $t6, $t7, scr_row_changed_diff
  nop
  lbu   $t6, 0($t4)
  lbu   $t7, 0($t5)
  bne   $t6, $t7, scr_row_changed_diff
  nop
  addiu $t2, $t2, 1
  addiu $t3, $t3, 1
  addiu $t4, $t4, 1
  addiu $t5, $t5, 1
  addiu $t1, $t1, -1
  b     scr_row_changed_loop
  nop
scr_row_changed_diff:
  li    $v0, 1
  jr    $ra
  nop
scr_row_changed_same:
  move  $v0, $zero
  jr    $ra
  nop

# ------------------------------------------------------------
# Window table access
# ------------------------------------------------------------

# a0 = window id, a1 = field base pointer in v0
win_field:
  sll   $t0, $a0, 2
  addu  $v0, $a1, $t0
  jr    $ra
  nop

# a0 = id. v0 = value. Separate helpers keep the call sites readable.
win_get_kind:
  sll   $t0, $a0, 2
  la    $t1, win_kind
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop
win_get_row:
  sll   $t0, $a0, 2
  la    $t1, win_row
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop
win_get_col:
  sll   $t0, $a0, 2
  la    $t1, win_col
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop
win_get_w:
  sll   $t0, $a0, 2
  la    $t1, win_w
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop
win_get_h:
  sll   $t0, $a0, 2
  la    $t1, win_h
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop
win_get_scroll:
  sll   $t0, $a0, 2
  la    $t1, win_scroll
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop

# a0 = window id. v0 = largest useful scroll offset. Only list windows scroll;
# all other window kinds deliberately return zero.
win_max_scroll:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0
  move  $s5, $zero             # item count
  jal   win_get_kind
  nop
  li    $t0, WK_FILES
  beq   $v0, $t0, win_max_scroll_files
  nop
  li    $t0, WK_COMMANDS
  beq   $v0, $t0, win_max_scroll_commands
  nop
  li    $t0, WK_DISK
  beq   $v0, $t0, win_max_scroll_disk
  nop
  li    $t0, WK_ASCII
  beq   $v0, $t0, win_max_scroll_ascii
  nop
  li    $t0, WK_PRIMES
  beq   $v0, $t0, win_max_scroll_primes
  nop
  li    $t0, WK_FIB
  beq   $v0, $t0, win_max_scroll_fib
  nop
  li    $t0, WK_TERMINAL
  beq   $v0, $t0, win_max_scroll_term
  nop
  b     win_max_scroll_visible
  nop
win_max_scroll_disk:
  move  $s6, $zero
win_max_scroll_disk_loop:
  li    $t0, FS_MAX_FILES
  beq   $s6, $t0, win_max_scroll_disk_vis
  nop
  move  $a0, $s6
  jal   fs_slot_used
  nop
  beq   $v0, $zero, win_max_scroll_disk_next
  nop
  addiu $s5, $s5, 1
win_max_scroll_disk_next:
  addiu $s6, $s6, 1
  b     win_max_scroll_disk_loop
  nop
win_max_scroll_disk_vis:
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -7           # 4 header rows + border + margin
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_ascii:
  li    $s5, 16                # 95 printable chars / 6 per row = 16 rows
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -2           # no header row inside ASCII table
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_primes:
  jal   wapp_count_primes
  nop
  addiu $t0, $v0, 5
  li    $t1, 6
  divu  $t0, $t1
  mflo  $s5
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -4           # border + controls + blank + border
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_fib:
  lw    $s5, wapp_fib_count
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -4           # border + controls + blank + border
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_term:
  lw    $s5, term_count
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -3           # top border + prompt row + bottom border
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_files:
  move  $s6, $zero
win_max_scroll_files_loop:
  li    $t0, FS_MAX_FILES
  beq   $s6, $t0, win_max_scroll_fdirs_init
  nop
  move  $a0, $s6
  jal   fs_slot_used
  nop
  beq   $v0, $zero, win_max_scroll_files_next
  nop
  move  $a0, $s6
  jal   fs_file_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, win_max_scroll_files_next
  nop
  addiu $s5, $s5, 1
win_max_scroll_files_next:
  addiu $s6, $s6, 1
  b     win_max_scroll_files_loop
  nop
win_max_scroll_fdirs_init:
  li    $s6, 1
win_max_scroll_fdirs_loop:
  li    $t0, FS_MAX_DIRS
  beq   $s6, $t0, win_max_scroll_files_vis
  nop
  move  $a0, $s6
  jal   fs_dir_used
  nop
  beq   $v0, $zero, win_max_scroll_fdirs_next
  nop
  move  $a0, $s6
  jal   fs_dir_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, win_max_scroll_fdirs_next
  nop
  addiu $s5, $s5, 1
win_max_scroll_fdirs_next:
  addiu $s6, $s6, 1
  b     win_max_scroll_fdirs_loop
  nop
win_max_scroll_files_vis:
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -4           # title, header, toolbar, bottom border
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
  b     win_max_scroll_subtract
  nop
win_max_scroll_commands:
  la    $s6, command_table
win_max_scroll_commands_loop:
  lw    $t0, 0($s6)
  beq   $t0, $zero, win_max_scroll_visible
  nop
  addiu $s5, $s5, 1
  addiu $s6, $s6, 8
  b     win_max_scroll_commands_loop
  nop
win_max_scroll_visible:
  move  $a0, $s4
  jal   win_get_h
  nop
  addiu $t0, $v0, -3           # title, header and bottom border
  bgtz  $t0, win_max_scroll_subtract
  nop
  li    $t0, 1
win_max_scroll_subtract:
  subu  $v0, $s5, $t0
  bgez  $v0, win_max_scroll_done
  nop
  move  $v0, $zero
win_max_scroll_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# a0 = id, a1 = value
win_set_row:
  sll   $t0, $a0, 2
  la    $t1, win_row
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  jr    $ra
  nop
win_set_col:
  sll   $t0, $a0, 2
  la    $t1, win_col
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  jr    $ra
  nop
win_set_w:
  sll   $t0, $a0, 2
  la    $t1, win_w
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  jr    $ra
  nop
win_set_h:
  sll   $t0, $a0, 2
  la    $t1, win_h
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  jr    $ra
  nop
win_set_scroll:
  sll   $t0, $a0, 2
  la    $t1, win_scroll
  addu  $t1, $t1, $t0
  sw    $a1, 0($t1)
  jr    $ra
  nop

# a0 = order slot, v0 = window id
win_at:
  sll   $t0, $a0, 2
  la    $t1, win_order
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  jr    $ra
  nop

# v0 = focused window id (topmost non-minimized), or -1 when none visible
win_focused:
  lw    $t0, win_open
  addiu $t0, $t0, -1
win_focused_loop:
  bltz  $t0, win_focused_none
  nop
  sll   $t1, $t0, 2
  la    $t2, win_order
  addu  $t2, $t2, $t1
  lw    $v0, 0($t2)
  sll   $t1, $v0, 2
  la    $t2, win_min
  addu  $t2, $t2, $t1
  lw    $t3, 0($t2)
  beq   $t3, $zero, win_focused_done
  nop
  addiu $t0, $t0, -1
  b     win_focused_loop
  nop
win_focused_none:
  li    $v0, -1
win_focused_done:
  jr    $ra
  nop

# a0 = kind. v0 = window id or -1.
win_find_kind:
  lw    $t0, win_open
  move  $t1, $zero
win_find_kind_loop:
  slt   $t2, $t1, $t0
  beq   $t2, $zero, win_find_kind_none
  nop
  sll   $t3, $t1, 2
  la    $t4, win_order
  addu  $t4, $t4, $t3
  lw    $v0, 0($t4)
  sll   $t3, $v0, 2
  la    $t4, win_kind
  addu  $t4, $t4, $t3
  lw    $t5, 0($t4)
  beq   $t5, $a0, win_find_kind_done
  nop
  addiu $t1, $t1, 1
  b     win_find_kind_loop
  nop
win_find_kind_none:
  li    $v0, -1
win_find_kind_done:
  jr    $ra
  nop

# a0 = window id: move it to the front of the z-order.
win_raise:
  lw    $t0, win_open
  move  $t1, $zero
win_raise_find:
  slt   $t2, $t1, $t0
  beq   $t2, $zero, win_raise_done
  nop
  sll   $t3, $t1, 2
  la    $t4, win_order
  addu  $t4, $t4, $t3
  lw    $t5, 0($t4)
  beq   $t5, $a0, win_raise_shift
  nop
  addiu $t1, $t1, 1
  b     win_raise_find
  nop
win_raise_shift:
  addiu $t2, $t0, -1
win_raise_shift_loop:
  slt   $t3, $t1, $t2
  beq   $t3, $zero, win_raise_place
  nop
  sll   $t4, $t1, 2
  la    $t5, win_order
  addu  $t5, $t5, $t4
  lw    $t6, 4($t5)
  sw    $t6, 0($t5)
  addiu $t1, $t1, 1
  b     win_raise_shift_loop
  nop
win_raise_place:
  sll   $t4, $t2, 2
  la    $t5, win_order
  addu  $t5, $t5, $t4
  sw    $a0, 0($t5)
win_raise_done:
  jr    $ra
  nop

# a0 = kind, a1 = row, a2 = column, a3 = width, t8 = height.
# Opens the window, or raises it when that kind is already on screen.
win_open_kind:
  addiu $sp, $sp, -28
  sw    $ra, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s2, $a0
  move  $s3, $a1
  move  $s4, $a2
  move  $s5, $a3
  move  $s6, $t8
  move  $a0, $s2
  jal   win_find_kind
  nop
  bltz  $v0, win_open_kind_new
  nop
  sll   $t1, $v0, 2
  la    $t2, win_min
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)          # restore if minimized
  move  $a0, $v0
  jal   win_raise
  nop
  b     win_open_kind_done
  nop
win_open_kind_new:
  # Find a free slot; when the desk is full, recycle the oldest window.
  move  $s7, $zero
win_open_kind_slot:
  li    $t0, WIN_MAX
  beq   $s7, $t0, win_open_kind_recycle
  nop
  sll   $t1, $s7, 2
  la    $t2, win_kind
  addu  $t2, $t2, $t1
  lw    $t3, 0($t2)
  beq   $t3, $zero, win_open_kind_claim
  nop
  addiu $s7, $s7, 1
  b     win_open_kind_slot
  nop
win_open_kind_recycle:
  move  $a0, $zero
  jal   win_at
  nop
  move  $a0, $v0
  jal   win_close
  nop
  move  $s7, $v0
win_open_kind_claim:
  sll   $t1, $s7, 2
  la    $t2, win_kind
  addu  $t2, $t2, $t1
  sw    $s2, 0($t2)
  move  $a0, $s7
  move  $a1, $s3
  jal   win_set_row
  nop
  move  $a0, $s7
  move  $a1, $s4
  jal   win_set_col
  nop
  move  $a0, $s7
  move  $a1, $s5
  jal   win_set_w
  nop
  move  $a0, $s7
  move  $a1, $s6
  jal   win_set_h
  nop
  move  $a0, $s7
  move  $a1, $zero
  jal   win_set_scroll
  nop
  sll   $t1, $s7, 2
  la    $t2, win_min
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)
  la    $t2, win_max
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)
  lw    $t0, win_open
  sll   $t1, $t0, 2
  la    $t2, win_order
  addu  $t2, $t2, $t1
  sw    $s7, 0($t2)
  addiu $t0, $t0, 1
  sw    $t0, win_open
win_open_kind_done:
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

# a0 = window id. v0 = the freed slot.
win_close:
  # Guard against invalid window ids (e.g., -1 from win_focused when minimized).
  sltiu $t0, $a0, WIN_MAX
  beq   $t0, $zero, win_close_invalid
  nop
  move  $t8, $a0
  sll   $t0, $a0, 2
  la    $t1, win_kind
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  la    $t1, win_min
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  la    $t1, win_max
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  lw    $t0, win_open
  move  $t1, $zero
win_close_find:
  slt   $t2, $t1, $t0
  beq   $t2, $zero, win_close_done
  nop
  sll   $t3, $t1, 2
  la    $t4, win_order
  addu  $t4, $t4, $t3
  lw    $t5, 0($t4)
  beq   $t5, $t8, win_close_remove
  nop
  addiu $t1, $t1, 1
  b     win_close_find
  nop
win_close_remove:
  addiu $t2, $t0, -1
win_close_shift:
  slt   $t3, $t1, $t2
  beq   $t3, $zero, win_close_shrink
  nop
  sll   $t4, $t1, 2
  la    $t5, win_order
  addu  $t5, $t5, $t4
  lw    $t6, 4($t5)
  sw    $t6, 0($t5)
  addiu $t1, $t1, 1
  b     win_close_shift
  nop
win_close_shrink:
  addiu $t0, $t0, -1
  sw    $t0, win_open
win_close_done:
  move  $v0, $t8
  jr    $ra
  nop
win_close_invalid:
  li    $v0, -1
  jr    $ra
  nop

# a0 = row, a1 = column. v0 = topmost window id at that cell, or -1.
win_at_point:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0
  move  $s5, $a1
  lw    $s6, win_open
  addiu $s6, $s6, -1
win_at_point_loop:
  bltz  $s6, win_at_point_none
  nop
  move  $a0, $s6
  jal   win_at
  nop
  move  $s7, $v0
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  bne   $t2, $zero, win_at_point_next
  nop
  move  $a0, $s7
  jal   win_get_row
  nop
  slt   $t0, $s4, $v0
  bne   $t0, $zero, win_at_point_next
  nop
  move  $t8, $v0
  move  $a0, $s7
  jal   win_get_h
  nop
  addu  $t1, $t8, $v0
  slt   $t0, $s4, $t1
  beq   $t0, $zero, win_at_point_next
  nop
  move  $a0, $s7
  jal   win_get_col
  nop
  slt   $t0, $s5, $v0
  bne   $t0, $zero, win_at_point_next
  nop
  move  $t8, $v0
  move  $a0, $s7
  jal   win_get_w
  nop
  addu  $t1, $t8, $v0
  slt   $t0, $s5, $t1
  beq   $t0, $zero, win_at_point_next
  nop
  move  $v0, $s7
  b     win_at_point_done
  nop
win_at_point_next:
  addiu $s6, $s6, -1
  b     win_at_point_loop
  nop
win_at_point_none:
  li    $v0, -1
win_at_point_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# ------------------------------------------------------------
# Window painting
# ------------------------------------------------------------

# a0 = window id, a1 = 1 when the window has focus
win_paint:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  move  $s3, $a1
  move  $a0, $s2
  jal   win_get_row
  nop
  move  $s4, $v0
  move  $a0, $s2
  jal   win_get_col
  nop
  move  $s5, $v0
  move  $a0, $s2
  jal   win_get_w
  nop
  move  $s6, $v0
  move  $a0, $s2
  jal   win_get_h
  nop
  move  $s7, $v0

  # Drop shadow first so the frame paints over its own top-left.
  addiu $a0, $s4, 1
  addiu $a1, $s5, 1
  move  $a2, $s6
  move  $a3, $s7
  li    $t8, ' '
  li    $t9, ATTR_SHADOW
  jal   scr_shadow
  nop

  # Body.
  move  $a0, $s4
  move  $a1, $s5
  move  $a2, $s6
  move  $a3, $s7
  li    $t8, ' '
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop

  # Border.
  move  $a0, $s4
  move  $a1, $s5
  move  $a2, $s6
  move  $a3, $s7
  jal   scr_border
  nop

  # Title bar spans the inside of the top border.
  move  $a0, $s4
  addiu $a1, $s5, 1
  addiu $a2, $s6, -2
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_TITLE
  beq   $s3, $zero, win_paint_title_inactive
  nop
  b     win_paint_title_fill
  nop
win_paint_title_inactive:
  li    $t9, ATTR_TITLEI
win_paint_title_fill:
  jal   scr_fill
  nop
  # Keep translated or long titles out of the close box. The clip is restored
  # before painting the rest of the frame and body.
  move  $a0, $s4
  addiu $a1, $s5, 2
  move  $a2, $s4
  addu  $a3, $s5, $s6
  addiu $a3, $a3, -5
  jal   scr_set_clip
  nop
  move  $a0, $s2
  jal   win_title
  nop
  move  $a2, $v0
  move  $a0, $s4
  addiu $a1, $s5, 2
  li    $a3, ATTR_TITLE
  bne   $s3, $zero, win_paint_title_text
  nop
  li    $a3, ATTR_TITLEI
win_paint_title_text:
  jal   scr_text
  nop
  jal   scr_reset_clip
  nop
  # Close box at the right end of the title bar.
  move  $a0, $s4
  addu  $a1, $s5, $s6
  addiu $a1, $a1, -4
  la    $a2, win_close_box
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  # Resize grip in the bottom right corner.
  addu  $a0, $s4, $s7
  addiu $a0, $a0, -1
  addu  $a1, $s5, $s6
  addiu $a1, $a1, -1
  li    $a2, '#'
  li    $a3, ATTR_ACCENT
  jal   scr_put
  nop

  # Content is clipped to the inside of the frame.
  addiu $a0, $s4, 1
  addiu $a1, $s5, 1
  addu  $a2, $s4, $s7
  addiu $a2, $a2, -2
  addu  $a3, $s5, $s6
  addiu $a3, $a3, -2
  jal   scr_set_clip
  nop
  move  $a0, $s2
  jal   win_paint_body
  nop
  jal   scr_reset_clip
  nop

  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# a0 = window id, v0 = title string
win_title:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   win_get_kind
  nop
  sll   $t0, $v0, 2
  la    $t1, title_table
  addu  $t1, $t1, $t0
  lw    $v0, 0($t1)
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# a0 = row, a1 = column, a2 = width, a3 = height
scr_border:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $a0
  move  $s4, $a1
  move  $s5, $a2
  move  $s6, $a3
  # Two horizontal runs and two vertical runs, then the four corners.
  move  $a0, $s3
  move  $a1, $s4
  move  $a2, $s5
  li    $a3, 1
  li    $t8, '-'
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  addu  $a0, $s3, $s6
  addiu $a0, $a0, -1
  move  $a1, $s4
  move  $a2, $s5
  li    $a3, 1
  li    $t8, '-'
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  move  $a0, $s3
  move  $a1, $s4
  li    $a2, 1
  move  $a3, $s6
  li    $t8, '|'
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  move  $a0, $s3
  addu  $a1, $s4, $s5
  addiu $a1, $a1, -1
  li    $a2, 1
  move  $a3, $s6
  li    $t8, '|'
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  move  $a0, $s3
  move  $a1, $s4
  li    $a2, '+'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  move  $a0, $s3
  addu  $a1, $s4, $s5
  addiu $a1, $a1, -1
  li    $a2, '+'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  addu  $a0, $s3, $s6
  addiu $a0, $a0, -1
  move  $a1, $s4
  li    $a2, '+'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  addu  $a0, $s3, $s6
  addiu $a0, $a0, -1
  addu  $a1, $s4, $s5
  addiu $a1, $a1, -1
  li    $a2, '+'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# Drop shadow: recolours a rectangle and leaves its characters alone, so
# whatever the shadow falls on stays readable instead of being blanked.
# a0 = row, a1 = column, a2 = width, a3 = height
scr_shadow:
  blez  $a2, scr_shadow_done
  nop
  blez  $a3, scr_shadow_done
  nop
  lw    $t0, clip_r0
  move  $t1, $a0
  slt   $t2, $t1, $t0
  beq   $t2, $zero, scr_shadow_row_end
  nop
  move  $t1, $t0
scr_shadow_row_end:
  addu  $t2, $a0, $a3
  addiu $t2, $t2, -1
  lw    $t3, clip_r1
  slt   $t4, $t3, $t2
  beq   $t4, $zero, scr_shadow_col_start
  nop
  move  $t2, $t3
scr_shadow_col_start:
  lw    $t0, clip_c0
  move  $t3, $a1
  slt   $t4, $t3, $t0
  beq   $t4, $zero, scr_shadow_col_end
  nop
  move  $t3, $t0
scr_shadow_col_end:
  addu  $t4, $a1, $a2
  addiu $t4, $t4, -1
  lw    $t5, clip_c1
  slt   $t6, $t5, $t4
  beq   $t6, $zero, scr_shadow_rows
  nop
  move  $t4, $t5
scr_shadow_rows:
  slt   $t5, $t2, $t1
  bne   $t5, $zero, scr_shadow_done
  nop
  slt   $t5, $t4, $t3
  bne   $t5, $zero, scr_shadow_done
  nop
  addiu $t5, $t1, -1
  li    $t6, SCR_COLS
  mul   $t5, $t5, $t6
  addiu $t6, $t3, -1
  addu  $t5, $t5, $t6
  la    $t7, scr_attr
  addu  $t7, $t7, $t5
  subu  $t5, $t4, $t3
  addiu $t5, $t5, 1
  li    $t8, ATTR_SHADOW
scr_shadow_span:
  blez  $t5, scr_shadow_next
  nop
  sb    $t8, 0($t7)
  addiu $t7, $t7, 1
  addiu $t5, $t5, -1
  b     scr_shadow_span
  nop
scr_shadow_next:
  addiu $t1, $t1, 1
  b     scr_shadow_rows
  nop
scr_shadow_done:
  jr    $ra
  nop
# ------------------------------------------------------------
# Window content
# ------------------------------------------------------------

# a0 = window id. The clip rectangle is already the window interior.
win_paint_body:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  jal   win_get_kind
  nop
  move  $s7, $v0
  li    $t0, WK_PROGRAMS
  bne   $s7, $t0, win_body_about
  nop
  move  $a0, $s6
  jal   paint_programs
  nop
  b     win_paint_body_done
  nop
win_body_about:
  li    $t0, WK_ABOUT
  bne   $s7, $t0, win_body_files
  nop
  move  $a0, $s6
  jal   paint_about
  nop
  b     win_paint_body_done
  nop
win_body_files:
  li    $t0, WK_FILES
  bne   $s7, $t0, win_body_commands
  nop
  move  $a0, $s6
  jal   paint_files
  nop
  b     win_paint_body_done
  nop
win_body_commands:
  li    $t0, WK_COMMANDS
  bne   $s7, $t0, win_body_system
  nop
  move  $a0, $s6
  jal   paint_commands
  nop
  b     win_paint_body_done
  nop
win_body_system:
  li    $t0, WK_SYSTEM
  bne   $s7, $t0, win_body_help
  nop
  move  $a0, $s6
  jal   paint_system
  nop
  b     win_paint_body_done
  nop
win_body_help:
  li    $t0, WK_HELP
  bne   $s7, $t0, win_body_memory
  nop
  move  $a0, $s6
  jal   paint_help
  nop
  b     win_paint_body_done
  nop
win_body_memory:
  li    $t0, WK_MEMORY
  bne   $s7, $t0, win_body_disk
  nop
  move  $a0, $s6
  jal   paint_memory
  nop
  b     win_paint_body_done
  nop
win_body_disk:
  li    $t0, WK_DISK
  bne   $s7, $t0, win_body_ascii
  nop
  move  $a0, $s6
  jal   paint_disk
  nop
  b     win_paint_body_done
  nop
win_body_ascii:
  li    $t0, WK_ASCII
  bne   $s7, $t0, win_body_date
  nop
  move  $a0, $s6
  jal   paint_ascii
  nop
  b     win_paint_body_done
  nop
win_body_date:
  li    $t0, WK_DATE
  bne   $s7, $t0, win_body_primes
  nop
  move  $a0, $s6
  jal   paint_date
  nop
  b     win_paint_body_done
  nop
win_body_primes:
  li    $t0, WK_PRIMES
  bne   $s7, $t0, win_body_fib
  nop
  move  $a0, $s6
  jal   paint_primes
  nop
  b     win_paint_body_done
  nop
win_body_fib:
  li    $t0, WK_FIB
  bne   $s7, $t0, win_body_banner
  nop
  move  $a0, $s6
  jal   paint_fib
  nop
  b     win_paint_body_done
  nop
win_body_banner:
  li    $t0, WK_BANNER
  bne   $s7, $t0, win_body_bench
  nop
  move  $a0, $s6
  jal   paint_banner
  nop
  b     win_paint_body_done
  nop
win_body_bench:
  li    $t0, WK_BENCH
  bne   $s7, $t0, win_body_life
  nop
  move  $a0, $s6
  jal   paint_bench
  nop
  b     win_paint_body_done
  nop
win_body_life:
  li    $t0, WK_LIFE
  bne   $s7, $t0, win_body_guess
  nop
  move  $a0, $s6
  jal   paint_life
  nop
  b     win_paint_body_done
  nop
win_body_guess:
  li    $t0, WK_GUESS
  bne   $s7, $t0, win_body_calc
  nop
  move  $a0, $s6
  jal   paint_guess
  nop
  b     win_paint_body_done
  nop
win_body_calc:
  li    $t0, WK_CALC
  bne   $s7, $t0, win_body_tasks
  nop
  move  $a0, $s6
  jal   paint_calc
  nop
  b     win_paint_body_done
  nop
win_body_tasks:
  li    $t0, WK_TASKS
  bne   $s7, $t0, win_body_settings
  nop
  move  $a0, $s6
  jal   paint_tasks
  nop
  b     win_paint_body_done
  nop
win_body_settings:
  li    $t0, WK_SETTINGS
  bne   $s7, $t0, win_body_terminal
  nop
  move  $a0, $s6
  jal   paint_settings
  nop
  b     win_paint_body_done
  nop
win_body_terminal:
  li    $t0, WK_TERMINAL
  bne   $s7, $t0, win_paint_body_done
  nop
  move  $a0, $s6
  jal   paint_terminal
  nop
win_paint_body_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# Program Manager: a grid of launcher icons, three per row.
paint_programs:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  jal   win_get_row
  nop
  addiu $s3, $v0, 2           # first icon row
  move  $a0, $s2
  jal   win_get_col
  nop
  addiu $s4, $v0, 3           # first icon column
  move  $s5, $zero
  la    $s6, icon_table
paint_programs_loop:
  lw    $t0, 0($s6)
  beq   $t0, $zero, paint_programs_done
  nop
  move  $a0, $s5
  jal   icon_origin
  nop
  move  $s7, $v0              # row offset
  sw    $v1, 0($sp)           # column offset
  addu  $a0, $s3, $s7
  lw    $t1, 0($sp)
  addu  $a1, $s4, $t1
  addiu $a1, $a1, 2
  lw    $a2, 0($s6)
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  lw    $t1, 0($sp)
  addu  $a1, $s4, $t1
  lw    $a2, 4($s6)
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $s6, $s6, 12
  addiu $s5, $s5, 1
  b     paint_programs_loop
  nop
paint_programs_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# a0 = icon index. v0 = row offset, v1 = column offset.
icon_origin:
  li    $t0, 3
  divu  $a0, $t0
  mflo  $t1
  mfhi  $t2
  li    $t3, 4
  mul   $v0, $t1, $t3
  li    $t3, 17
  mul   $v1, $t2, $t3
  jr    $ra
  nop

# a0 = window id, a1 = table of string pointers ending with zero
paint_lines:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s6, $a1
  move  $s4, $a0
  jal   win_get_row
  nop
  addiu $s5, $v0, 2
  move  $a0, $s4
  jal   win_get_col
  nop
  addiu $s4, $v0, 2
  move  $s7, $zero
paint_lines_loop:
  lw    $a2, 0($s6)
  beq   $a2, $zero, paint_lines_done
  nop
  addu  $a0, $s5, $s7
  move  $a1, $s4
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $s6, $s6, 4
  addiu $s7, $s7, 1
  b     paint_lines_loop
  nop
paint_lines_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

paint_about:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  la    $a1, about_lines
  jal   paint_lines
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

paint_help:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  la    $a1, help_lines
  jal   paint_lines
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# File manager: folders and files in fs_cwd, scrollable, with row actions
# ([I] IDE, [C] Copy, [D] Delete) and a bottom toolbar ([+File] [+Dir] [Up]).
paint_files:
  addiu $sp, $sp, -40
  sw    $ra, 36($sp)
  sw    $s0, 32($sp)
  sw    $s1, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  jal   win_get_row
  nop
  addiu $s3, $v0, 1
  move  $a0, $s2
  jal   win_get_col
  nop
  addiu $s4, $v0, 2
  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -4          # rows available (reserve header + toolbar)
  sw    $v0, 0($sp)

  move  $a0, $s3
  move  $a1, $s4
  la    $a2, files_header
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop

  move  $a0, $s2
  jal   win_get_scroll
  nop
  move  $s1, $v0
  move  $s6, $zero            # slot
  move  $s7, $zero            # visible row

  # 1) Files in fs_cwd first (preserves demo.bas at row 10 in root).
paint_files_loop:
  li    $t0, FS_MAX_FILES
  beq   $s6, $t0, paint_files_dirs_init
  nop
  slt   $t0, $s7, $s5
  beq   $t0, $zero, paint_files_toolbar
  nop
  move  $a0, $s6
  jal   fs_slot_used
  nop
  beq   $v0, $zero, paint_files_next
  nop
  move  $a0, $s6
  jal   fs_file_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, paint_files_next
  nop
  bgtz  $s1, paint_files_skip
  nop
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  move  $a2, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  move  $a1, $s4
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s6
  jal   fs_size
  nop
  move  $a2, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addiu $a1, $s4, 22
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  # Inline [I] [C] [D] action buttons on wide file manager
  move  $a0, $s2
  jal   win_get_w
  nop
  li    $t0, 44
  slt   $t1, $v0, $t0
  bne   $t1, $zero, paint_files_inc
  nop
  move  $t8, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addu  $a1, $s4, $t8
  addiu $a1, $a1, -15
  la    $a2, fm_btn_ide
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s2
  jal   win_get_w
  nop
  move  $t8, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addu  $a1, $s4, $t8
  addiu $a1, $a1, -11
  la    $a2, fm_btn_copy
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s2
  jal   win_get_w
  nop
  move  $t8, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addu  $a1, $s4, $t8
  addiu $a1, $a1, -7
  la    $a2, fm_btn_del
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
paint_files_inc:
  addiu $s7, $s7, 1
  b     paint_files_next
  nop
paint_files_skip:
  addiu $s1, $s1, -1
paint_files_next:
  addiu $s6, $s6, 1
  b     paint_files_loop
  nop

  # 2) Subdirectories in fs_cwd
paint_files_dirs_init:
  li    $s6, 1
paint_files_dirs:
  li    $t0, FS_MAX_DIRS
  beq   $s6, $t0, paint_files_toolbar
  nop
  slt   $t0, $s7, $s5
  beq   $t0, $zero, paint_files_toolbar
  nop
  move  $a0, $s6
  jal   fs_dir_used
  nop
  beq   $v0, $zero, paint_files_dnext
  nop
  move  $a0, $s6
  jal   fs_dir_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, paint_files_dnext
  nop
  bgtz  $s1, paint_files_dskip
  nop
  move  $a0, $s6
  jal   fs_dir_name_ptr
  nop
  move  $a2, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  move  $a1, $s4
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addiu $a1, $s4, 22
  la    $a2, fs_dir_tag
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  move  $a0, $s2
  jal   win_get_w
  nop
  li    $t0, 44
  slt   $t1, $v0, $t0
  bne   $t1, $zero, paint_files_dinc
  nop
  move  $t8, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  addu  $a1, $s4, $t8
  addiu $a1, $a1, -7
  la    $a2, fm_btn_del
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
paint_files_dinc:
  addiu $s7, $s7, 1
  b     paint_files_dnext
  nop
paint_files_dskip:
  addiu $s1, $s1, -1
paint_files_dnext:
  addiu $s6, $s6, 1
  b     paint_files_dirs
  nop

  # 3) Bottom toolbar: [+File] [+Dir] [Up] Path:/...
paint_files_toolbar:
  lw    $t0, 0($sp)           # window height
  addu  $s7, $s3, $t0
  addiu $s7, $s7, -3          # row inside bottom border
  move  $a0, $s7
  move  $a1, $s4
  la    $a2, fm_btn_newf
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s7
  addiu $a1, $s4, 8
  la    $a2, fm_btn_newd
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s7
  addiu $a1, $s4, 15
  la    $a2, fm_btn_up
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s7
  addiu $a1, $s4, 21
  la    $a2, fm_path_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  jal   fs_pwd_string
  nop
  move  $a2, $v0
  move  $a0, $s7
  addiu $a1, $s4, 26
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop

paint_files_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $s1, 28($sp)
  lw    $s0, 32($sp)
  lw    $ra, 36($sp)
  addiu $sp, $sp, 40
  jr    $ra
  nop

# Command browser: every verb the shell knows, read straight from
# the kernel dispatch table so the window cannot drift out of date.
paint_commands:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s1, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s2, $a0
  jal   win_get_row
  nop
  addiu $s3, $v0, 1
  move  $a0, $s2
  jal   win_get_col
  nop
  addiu $s4, $v0, 2
  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -3

  move  $a0, $s3
  move  $a1, $s4
  la    $a2, commands_header
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop

  move  $a0, $s2
  jal   win_get_scroll
  nop
  move  $s1, $v0
  la    $s6, command_table
  move  $s7, $zero
paint_commands_loop:
  lw    $t0, 0($s6)
  beq   $t0, $zero, paint_commands_done
  nop
  slt   $t0, $s7, $s5
  beq   $t0, $zero, paint_commands_done
  nop
  bgtz  $s1, paint_commands_skip
  nop
  lw    $a2, 0($s6)
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 1
  move  $a1, $s4
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $s7, $s7, 1
  b     paint_commands_next
  nop
paint_commands_skip:
  addiu $s1, $s1, -1
paint_commands_next:
  addiu $s6, $s6, 8
  b     paint_commands_loop
  nop
paint_commands_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $s2, 20($sp)
  lw    $s1, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

paint_system:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s4, $a0
  jal   win_get_row
  nop
  addiu $s5, $v0, 2
  move  $a0, $s4
  jal   win_get_col
  nop
  addiu $s6, $v0, 2

  move  $a0, $s5
  move  $a1, $s6
  la    $a2, sys_line_kernel
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s5, 1
  move  $a1, $s6
  la    $a2, sys_line_cpu
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s5, 2
  move  $a1, $s6
  la    $a2, sys_line_console
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s5, 4
  move  $a1, $s6
  la    $a2, sys_label_commands
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  jal   command_table_size
  nop
  move  $a2, $v0
  addiu $a0, $s5, 4
  addiu $a1, $s6, 22
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  jal   fs_usage
  nop
  move  $s7, $v1
  sw    $v0, 0($sp)
  addiu $a0, $s5, 5
  move  $a1, $s6
  la    $a2, sys_label_files
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $a2, 0($sp)
  addiu $a0, $s5, 5
  addiu $a1, $s6, 22
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s5, 6
  move  $a1, $s6
  la    $a2, sys_label_bytes
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a2, $s7
  addiu $a0, $s5, 6
  addiu $a1, $s6, 22
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  addiu $a0, $s5, 7
  move  $a1, $s6
  la    $a2, sys_label_windows
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $a2, win_open
  addiu $a0, $s5, 7
  addiu $a1, $s6, 22
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# ------------------------------------------------------------
# Menu geometry
#
# Layout is computed from the tables in both the painter and the
# hit tester, so a new menu entry needs no coordinate bookkeeping.
# ------------------------------------------------------------

# a0 = item table. v0 = number of entries.
menu_count:
  move  $v0, $zero
  move  $t0, $a0
menu_count_loop:
  lw    $t1, 0($t0)
  beq   $t1, $zero, menu_count_done
  nop
  addiu $v0, $v0, 1
  addiu $t0, $t0, 12
  b     menu_count_loop
  nop
menu_count_done:
  jr    $ra
  nop

# a0 = item table, a1 = index. v0 = entry pointer.
menu_entry:
  li    $t0, 12
  mul   $t0, $a1, $t0
  addu  $v0, $a0, $t0
  jr    $ra
  nop

# a0 = item table. v0 = dropdown width including borders.
menu_width:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  move  $s7, $zero
menu_width_loop:
  lw    $a0, 0($s6)
  beq   $a0, $zero, menu_width_done
  nop
  jal   str_len
  nop
  slt   $t0, $s7, $v0
  beq   $t0, $zero, menu_width_next
  nop
  move  $s7, $v0
menu_width_next:
  addiu $s6, $s6, 12
  b     menu_width_loop
  nop
menu_width_done:
  addiu $v0, $s7, 6
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = bar index. v0 = item table pointer.
menu_items_of:
  sll   $t0, $a0, 3
  la    $t1, menu_bar
  addu  $t1, $t1, $t0
  lw    $v0, 4($t1)
  jr    $ra
  nop

# Lays out the menu bar and records where each title starts.
paint_menubar:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  li    $a0, 1
  li    $a1, 1
  li    $a2, SCR_COLS
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_MENU
  jal   scr_fill
  nop
  move  $s4, $zero            # bar index
  li    $s5, 2                # current column
  la    $s6, menu_bar
paint_menubar_loop:
  lw    $a0, 0($s6)
  beq   $a0, $zero, paint_menubar_done
  nop
  sll   $t0, $s4, 2
  la    $t1, menu_xs
  addu  $t1, $t1, $t0
  sw    $s5, 0($t1)
  jal   str_len
  nop
  move  $s7, $v0
  lw    $t0, menu_open
  li    $a3, ATTR_MENU
  lw    $t1, menu_start
  bne   $t1, $zero, paint_menubar_draw
  nop
  bne   $t0, $s4, paint_menubar_draw
  nop
  li    $a3, ATTR_HILITE
paint_menubar_draw:
  move  $t9, $a3
  li    $a0, 1
  addiu $a1, $s5, -1
  addiu $a2, $s7, 2
  li    $a3, 1
  li    $t8, ' '
  sw    $t9, 0($sp)
  jal   scr_fill
  nop
  li    $a0, 1
  move  $a1, $s5
  lw    $a2, 0($s6)
  lw    $a3, 0($sp)
  jal   scr_text
  nop
  addu  $s5, $s5, $s7
  addiu $s5, $s5, 3
  addiu $s6, $s6, 8
  addiu $s4, $s4, 1
  b     paint_menubar_loop
  nop
paint_menubar_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = item table, a1 = top row, a2 = left column,
# a3 = index of the highlighted entry, t8 = index whose submenu is open
paint_dropdown:
  addiu $sp, $sp, -48
  sw    $ra, 44($sp)
  sw    $s1, 40($sp)
  sw    $s2, 36($sp)
  sw    $s3, 32($sp)
  sw    $s4, 28($sp)
  sw    $s5, 24($sp)
  sw    $s6, 20($sp)
  sw    $s7, 16($sp)
  move  $s1, $a0
  move  $s2, $a1
  move  $s3, $a2
  move  $s4, $a3
  move  $s5, $t8
  move  $a0, $s1
  jal   menu_count
  nop
  move  $s6, $v0
  move  $a0, $s1
  jal   menu_width
  nop
  move  $s7, $v0

  addiu $a0, $s2, 1
  addiu $a1, $s3, 1
  move  $a2, $s7
  addiu $a3, $s6, 2
  jal   scr_shadow
  nop
  move  $a0, $s2
  move  $a1, $s3
  move  $a2, $s7
  addiu $a3, $s6, 2
  li    $t8, ' '
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  move  $a0, $s2
  move  $a1, $s3
  move  $a2, $s7
  addiu $a3, $s6, 2
  jal   scr_border
  nop

  move  $t9, $zero
paint_dropdown_items:
  slt   $t0, $t9, $s6
  beq   $t0, $zero, paint_dropdown_sub
  nop
  sw    $t9, 0($sp)
  move  $a0, $s1
  lw    $a1, 0($sp)
  jal   menu_entry
  nop
  move  $t8, $v0
  lw    $t9, 0($sp)
  li    $a3, ATTR_WIN
  bne   $t9, $s4, paint_dropdown_row
  nop
  li    $a3, ATTR_HILITE
paint_dropdown_row:
  sw    $a3, 4($sp)
  sw    $t8, 8($sp)
  addu  $a0, $s2, $t9
  addiu $a0, $a0, 1
  addiu $a1, $s3, 1
  addiu $a2, $s7, -2
  li    $a3, 1
  li    $t8, ' '
  lw    $t9, 4($sp)
  jal   scr_fill
  nop
  lw    $t9, 0($sp)
  lw    $t8, 8($sp)
  addu  $a0, $s2, $t9
  addiu $a0, $a0, 1
  addiu $a1, $s3, 2
  lw    $a2, 0($t8)
  lw    $a3, 4($sp)
  jal   scr_text
  nop
  lw    $t8, 8($sp)
  lw    $t0, 8($t8)
  beq   $t0, $zero, paint_dropdown_next
  nop
  lw    $t9, 0($sp)
  addu  $a0, $s2, $t9
  addiu $a0, $a0, 1
  addu  $a1, $s3, $s7
  addiu $a1, $a1, -3
  li    $a2, '>'
  lw    $a3, 4($sp)
  jal   scr_put
  nop
paint_dropdown_next:
  lw    $t9, 0($sp)
  addiu $t9, $t9, 1
  b     paint_dropdown_items
  nop

paint_dropdown_sub:
  bltz  $s5, paint_dropdown_done
  nop
  move  $a0, $s1
  move  $a1, $s5
  jal   menu_entry
  nop
  lw    $a0, 8($v0)
  beq   $a0, $zero, paint_dropdown_done
  nop
  sw    $a0, 12($sp)
  jal   menu_count
  nop
  addu  $t0, $s2, $s5
  addiu $t0, $t0, 1
  li    $t1, SCR_ROWS-2
  subu  $t1, $t1, $v0         # latest top that stays above row 25
  slt   $t2, $t1, $t0
  beq   $t2, $zero, paint_dropdown_sub_top
  nop
  move  $t0, $t1
paint_dropdown_sub_top:
  move  $a1, $t0
  addu  $a2, $s3, $s7
  addiu $a2, $a2, -1
  lw    $a0, 12($sp)
  # The submenu draws its own highlight and never nests further.
  li    $t8, -1
  lw    $a3, menu_sub
  jal   paint_dropdown
  nop
paint_dropdown_done:
  lw    $s7, 16($sp)
  lw    $s6, 20($sp)
  lw    $s5, 24($sp)
  lw    $s4, 28($sp)
  lw    $s3, 32($sp)
  lw    $s2, 36($sp)
  lw    $s1, 40($sp)
  lw    $ra, 44($sp)
  addiu $sp, $sp, 48
  jr    $ra
  nop

paint_menus:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   paint_menubar
  nop
  lw    $s7, menu_open
  bltz  $s7, paint_menus_done
  nop
  move  $a0, $s7
  jal   menu_items_of
  nop
  move  $s6, $v0
  lw    $t0, menu_start
  beq   $t0, $zero, paint_menus_top
  nop
  # The Start menu grows upward and finishes immediately above the taskbar.
  move  $a0, $s6
  jal   menu_count
  nop
  li    $t0, SCR_ROWS-2
  subu  $a1, $t0, $v0
  li    $a2, 1
  b     paint_menus_root
  nop
paint_menus_top:
  li    $a1, 2
  sll   $t0, $s7, 2
  la    $t1, menu_xs
  addu  $t1, $t1, $t0
  lw    $a2, 0($t1)
  addiu $a2, $a2, -1
paint_menus_root:
  move  $a0, $s6
  lw    $a3, menu_item
  lw    $t8, menu_hot
  jal   paint_dropdown
  nop
paint_menus_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# ------------------------------------------------------------
# Task bar
# ------------------------------------------------------------

paint_taskbar:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s4, 24($sp)
  sw    $s5, 20($sp)
  sw    $s6, 16($sp)
  sw    $s7, 12($sp)
  li    $a0, SCR_ROWS
  li    $a1, 1
  li    $a2, SCR_COLS
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_MENU
  jal   scr_fill
  nop

  # Windows-style Start button. It remains visibly pressed while its menu is
  # open and reserves a stable target at the lower-left corner.
  li    $t9, ATTR_WIN
  lw    $t0, menu_start
  beq   $t0, $zero, paint_taskbar_start_fill
  nop
  li    $t9, ATTR_HILITE
paint_taskbar_start_fill:
  sw    $t9, 4($sp)
  li    $a0, SCR_ROWS
  li    $a1, 1
  li    $a2, 11
  li    $a3, 1
  li    $t8, ' '
  jal   scr_fill
  nop
  li    $a0, SCR_ROWS
  li    $a1, 1
  li    $a2, SCR_ROWS
  li    $a3, 11
  jal   scr_set_clip
  nop
  li    $a0, SCR_ROWS
  li    $a1, 1
  la    $a2, desktop_start
  lw    $a3, 4($sp)
  jal   scr_text
  nop
  jal   scr_reset_clip
  nop

  lw    $s4, win_open
  jal   win_focused
  nop
  move  $s5, $v0
  move  $s6, $zero
paint_taskbar_loop:
  slt   $t0, $s6, $s4
  beq   $t0, $zero, paint_taskbar_done
  nop
  li    $t1, 11
  mul   $t2, $s6, $t1
  addiu $t2, $t2, 13
  li    $t3, SCR_COLS-9
  slt   $t4, $t3, $t2
  bne   $t4, $zero, paint_taskbar_done
  nop
  sw    $t2, 0($sp)
  move  $a0, $s6
  jal   win_at
  nop
  move  $s7, $v0
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  li    $a3, ATTR_MENU
  bne   $t2, $zero, paint_taskbar_button
  nop
  li    $a3, ATTR_WIN
  bne   $s7, $s5, paint_taskbar_button
  nop
  li    $a3, ATTR_HILITE
paint_taskbar_button:
  sw    $a3, 4($sp)
  li    $a0, SCR_ROWS
  lw    $a1, 0($sp)
  li    $a2, 10
  li    $a3, 1
  li    $t8, ' '
  lw    $t9, 4($sp)
  jal   scr_fill
  nop
  move  $a0, $s7
  jal   win_title
  nop
  sw    $v0, 8($sp)
  li    $a0, SCR_ROWS
  lw    $a1, 0($sp)
  addiu $a1, $a1, 1
  li    $a2, SCR_ROWS
  addu  $a3, $a1, 7
  li    $t0, 72
  slt   $t1, $t0, $a3
  beq   $t1, $zero, paint_taskbar_clip_ok
  nop
  move  $a3, $t0
paint_taskbar_clip_ok:
  jal   scr_set_clip
  nop
  lw    $a1, 0($sp)
  addiu $a1, $a1, 1
  li    $a0, SCR_ROWS
  lw    $a2, 8($sp)
  lw    $a3, 4($sp)
  jal   scr_text
  nop
  jal   scr_reset_clip
  nop
  addiu $s6, $s6, 1
  b     paint_taskbar_loop
  nop
paint_taskbar_done:
  # Right-aligned live system tray clock (cols 73..80). Click opens Calendar.
  lw    $t0, win_open
  li    $t1, 6
  slt   $t2, $t0, $t1
  beq   $t2, $zero, paint_taskbar_clock_text
  nop
  li    $a0, SCR_ROWS
  li    $a1, 72
  li    $a2, '|'
  li    $a3, ATTR_MENU
  jal   scr_put
  nop
paint_taskbar_clock_text:
  li    $a0, SCR_ROWS
  li    $a1, 73
  li    $a2, 8
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  li    $a0, SCR_ROWS
  li    $a1, 73
  la    $a2, clock_text
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $s7, 12($sp)
  lw    $s6, 16($sp)
  lw    $s5, 20($sp)
  lw    $s4, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# ------------------------------------------------------------
# Frame assembly
# ------------------------------------------------------------

desk_render:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   scr_reset_clip
  nop
  # One pass paints the whole buffer: the menu bar and the task bar
  # overwrite their rows straight afterwards, so clearing twice is waste.
  li    $a0, 1
  li    $a1, 1
  li    $a2, SCR_COLS
  li    $a3, SCR_ROWS
  lw    $t8, desk_wallpaper
  li    $t9, ATTR_DESK
  jal   scr_fill
  nop

  lw    $s5, win_open
  jal   win_focused
  nop
  move  $s6, $v0
  move  $s7, $zero
desk_render_windows:
  slt   $t0, $s7, $s5
  beq   $t0, $zero, desk_render_chrome
  nop
  move  $a0, $s7
  jal   win_at
  nop
  move  $a0, $v0
  sll   $t0, $a0, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  bne   $t2, $zero, desk_render_skip
  nop
  move  $a1, $zero
  bne   $a0, $s6, desk_render_paint
  nop
  li    $a1, 1
desk_render_paint:
  jal   win_paint
  nop
desk_render_skip:
  addiu $s7, $s7, 1
  b     desk_render_windows
  nop
desk_render_chrome:
  jal   paint_taskbar
  nop
  jal   paint_menus
  nop
  jal   scr_flush
  nop
  sw    $zero, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop
# ------------------------------------------------------------
# Hit testing
# ------------------------------------------------------------

# a0 = column. v0 = menu bar index under it, or -1.
menubar_hit:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  move  $s7, $zero
menubar_hit_loop:
  sll   $t0, $s7, 3
  la    $t1, menu_bar
  addu  $t1, $t1, $t0
  lw    $a0, 0($t1)
  beq   $a0, $zero, menubar_hit_none
  nop
  jal   str_len
  nop
  sll   $t0, $s7, 2
  la    $t1, menu_xs
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  addiu $t3, $t2, -1
  slt   $t4, $s6, $t3
  bne   $t4, $zero, menubar_hit_next
  nop
  addu  $t3, $t2, $v0
  slt   $t4, $t3, $s6
  bne   $t4, $zero, menubar_hit_next
  nop
  move  $v0, $s7
  b     menubar_hit_done
  nop
menubar_hit_next:
  addiu $s7, $s7, 1
  b     menubar_hit_loop
  nop
menubar_hit_none:
  li    $v0, -1
menubar_hit_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = row, a1 = column, a2 = 1 to activate, 0 to only track hover.
# v0 = action to run, or ACT_NONE.
menu_hit:
  addiu $sp, $sp, -60
  sw    $ra, 56($sp)
  sw    $s1, 52($sp)
  sw    $s2, 48($sp)
  sw    $s3, 44($sp)
  sw    $s4, 40($sp)
  sw    $s5, 36($sp)
  sw    $s6, 32($sp)
  sw    $s7, 28($sp)
  move  $s1, $a0
  move  $s2, $a1
  move  $s3, $a2
  lw    $s4, menu_open
  move  $a0, $s4
  jal   menu_items_of
  nop
  move  $s5, $v0              # item table
  move  $a0, $s5
  jal   menu_width
  nop
  move  $s6, $v0              # dropdown width
  move  $a0, $s5
  jal   menu_count
  nop
  move  $s7, $v0              # entry count
  lw    $t0, menu_start
  beq   $t0, $zero, menu_hit_top_geometry
  nop
  li    $t2, 1
  sw    $t2, 0($sp)           # Start dropdown left column
  li    $t0, SCR_ROWS-2
  subu  $t5, $t0, $s7
  sw    $t5, 20($sp)          # Start dropdown top row
  b     menu_hit_geometry_done
  nop
menu_hit_top_geometry:
  sll   $t0, $s4, 2
  la    $t1, menu_xs
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  addiu $t2, $t2, -1
  sw    $t2, 0($sp)           # dropdown left column
  li    $t5, 2
  sw    $t5, 20($sp)          # dropdown top row
menu_hit_geometry_done:

  # The submenu floats above the parent menu, so test it first.
  lw    $t3, menu_hot
  bltz  $t3, menu_hit_parent
  nop
  move  $a0, $s5
  lw    $a1, menu_hot
  jal   menu_entry
  nop
  lw    $t4, 8($v0)
  beq   $t4, $zero, menu_hit_parent
  nop
  sw    $t4, 4($sp)           # submenu table
  move  $a0, $t4
  jal   menu_width
  nop
  sw    $v0, 12($sp)          # submenu width
  lw    $t4, 4($sp)
  move  $a0, $t4
  jal   menu_count
  nop
  sw    $v0, 16($sp)          # submenu entries
  lw    $t3, menu_hot
  lw    $t5, 20($sp)
  addu  $t5, $t5, $t3
  addiu $t5, $t5, 1           # align with the owning root entry
  lw    $t8, 16($sp)
  li    $t9, SCR_ROWS-2
  subu  $t9, $t9, $t8
  slt   $t7, $t9, $t5
  beq   $t7, $zero, menu_hit_sub_top_ready
  nop
  move  $t5, $t9
menu_hit_sub_top_ready:
  lw    $t2, 0($sp)
  addu  $t6, $t2, $s6
  addiu $t6, $t6, -1          # submenu left column
  # Inside the submenu box?
  slt   $t7, $s1, $t5
  bne   $t7, $zero, menu_hit_parent
  nop
  lw    $t8, 16($sp)
  addu  $t9, $t5, $t8
  addiu $t9, $t9, 1
  slt   $t7, $t9, $s1
  bne   $t7, $zero, menu_hit_parent
  nop
  slt   $t7, $s2, $t6
  bne   $t7, $zero, menu_hit_parent
  nop
  lw    $t9, 12($sp)
  addu  $t9, $t6, $t9
  slt   $t7, $t9, $s2
  bne   $t7, $zero, menu_hit_parent
  nop
  subu  $t9, $s1, $t5
  addiu $t9, $t9, -1          # submenu entry index
  bltz  $t9, menu_hit_none
  nop
  lw    $t8, 16($sp)
  slt   $t7, $t9, $t8
  beq   $t7, $zero, menu_hit_none
  nop
  sw    $t9, menu_sub
  beq   $s3, $zero, menu_hit_dirty
  nop
  lw    $a0, 4($sp)
  move  $a1, $t9
  jal   menu_entry
  nop
  lw    $v0, 4($v0)
  jal   menu_close
  nop
  b     menu_hit_done
  nop

menu_hit_parent:
  lw    $t2, 0($sp)
  slt   $t7, $s2, $t2
  bne   $t7, $zero, menu_hit_outside
  nop
  addu  $t9, $t2, $s6
  addiu $t9, $t9, -1
  slt   $t7, $t9, $s2
  bne   $t7, $zero, menu_hit_outside
  nop
  lw    $t5, 20($sp)
  slt   $t7, $s1, $t5
  bne   $t7, $zero, menu_hit_outside
  nop
  addu  $t9, $t5, $s7
  addiu $t9, $t9, 1
  slt   $t7, $t9, $s1
  bne   $t7, $zero, menu_hit_outside
  nop
  subu  $t9, $s1, $t5
  addiu $t9, $t9, -1
  bltz  $t9, menu_hit_none
  nop
  slt   $t7, $t9, $s7
  beq   $t7, $zero, menu_hit_none
  nop
  sw    $t9, menu_item
  move  $a0, $s5
  move  $a1, $t9
  jal   menu_entry
  nop
  lw    $t4, 8($v0)
  beq   $t4, $zero, menu_hit_leaf
  nop
  # Opening a submenu is not itself an action.
  lw    $t9, menu_item
  sw    $t9, menu_hot
  li    $t0, -1
  sw    $t0, menu_sub
  b     menu_hit_dirty
  nop
menu_hit_leaf:
  li    $t0, -1
  sw    $t0, menu_hot
  beq   $s3, $zero, menu_hit_dirty
  nop
  lw    $v0, 4($v0)
  jal   menu_close
  nop
  b     menu_hit_done
  nop

menu_hit_outside:
  beq   $s3, $zero, menu_hit_none
  nop
  jal   menu_close
  nop
  b     menu_hit_none
  nop
menu_hit_dirty:
  li    $t0, 1
  sw    $t0, desk_dirty
menu_hit_none:
  move  $v0, $zero
menu_hit_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 28($sp)
  lw    $s6, 32($sp)
  lw    $s5, 36($sp)
  lw    $s4, 40($sp)
  lw    $s3, 44($sp)
  lw    $s2, 48($sp)
  lw    $s1, 52($sp)
  lw    $ra, 56($sp)
  addiu $sp, $sp, 60
  jr    $ra
  nop

menu_close:
  li    $t0, -1
  sw    $t0, menu_open
  sw    $t0, menu_item
  sw    $t0, menu_hot
  sw    $t0, menu_sub
  sw    $zero, menu_start
  li    $t0, 1
  sw    $t0, desk_dirty
  jr    $ra
  nop

start_toggle:
  lw    $t0, menu_start
  bne   $t0, $zero, start_toggle_close
  nop
  li    $t0, 1                 # Programs is menu-bar index 1
  sw    $t0, menu_open
  sw    $t0, menu_start
  li    $t0, -1
  sw    $t0, menu_item
  sw    $t0, menu_hot
  sw    $t0, menu_sub
  b     start_toggle_dirty
  nop
start_toggle_close:
  li    $t0, -1
  sw    $t0, menu_open
  sw    $t0, menu_item
  sw    $t0, menu_hot
  sw    $t0, menu_sub
  sw    $zero, menu_start
start_toggle_dirty:
  li    $t0, 1
  sw    $t0, desk_dirty
  jr    $ra
  nop

# a0 = window id, a1 = row, a2 = column. v0 = action.
icon_hit:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s4, $a0
  move  $s5, $a1
  move  $s6, $a2
  jal   win_get_row
  nop
  addiu $t0, $v0, 2
  subu  $s5, $s5, $t0         # row inside the icon grid
  move  $a0, $s4
  jal   win_get_col
  nop
  addiu $t0, $v0, 3
  subu  $s6, $s6, $t0         # column inside the icon grid
  bltz  $s5, icon_hit_none
  nop
  bltz  $s6, icon_hit_none
  nop
  li    $t0, 4
  divu  $s5, $t0
  mflo  $t1                   # grid row
  mfhi  $t2                   # row within the cell
  li    $t3, 2
  slt   $t4, $t2, $t3
  beq   $t4, $zero, icon_hit_none
  nop
  li    $t0, 17
  divu  $s6, $t0
  mflo  $t3                   # grid column
  mfhi  $t4
  li    $t5, 3
  slt   $t6, $t3, $t5
  beq   $t6, $zero, icon_hit_none
  nop
  li    $t5, 13
  slt   $t6, $t4, $t5
  beq   $t6, $zero, icon_hit_none
  nop
  li    $t5, 3
  mul   $t1, $t1, $t5
  addu  $s7, $t1, $t3         # icon index
  la    $t0, icon_table
  li    $t1, 12
  mul   $t1, $s7, $t1
  addu  $t0, $t0, $t1
  lw    $t2, 0($t0)
  beq   $t2, $zero, icon_hit_none
  nop
  lw    $v0, 8($t0)
  b     icon_hit_done
  nop
icon_hit_none:
  move  $v0, $zero
icon_hit_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = window id, a1 = row, a2 = col.
# Supports toolbar [+File] [+Dir] [Up], row actions [I] [C] [D], folder enter,
# and opening .lua in IDE, .bas in BASIC, .sht in Sheet, others in Editor.
files_hit:
  addiu $sp, $sp, -28
  sw    $ra, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0              # win id
  move  $s5, $a1              # mouse row
  move  $s3, $a2              # mouse col

  # Check bottom toolbar row (win_row + win_h - 2)
  jal   win_get_row
  nop
  move  $s2, $v0
  move  $a0, $s4
  jal   win_get_h
  nop
  addu  $t0, $s2, $v0
  addiu $t0, $t0, -2
  bne   $s5, $t0, files_hit_rows
  nop
  move  $a0, $s4
  jal   win_get_col
  nop
  addiu $t1, $v0, 2
  subu  $t2, $s3, $t1         # col relative to toolbar start
  bltz  $t2, files_hit_none
  nop
  li    $t3, 7
  slt   $t4, $t2, $t3
  bne   $t4, $zero, files_hit_newf
  nop
  li    $t3, 14
  slt   $t4, $t2, $t3
  bne   $t4, $zero, files_hit_newd
  nop
  li    $t3, 20
  slt   $t4, $t2, $t3
  bne   $t4, $zero, files_hit_up
  nop
  b     files_hit_none
  nop
files_hit_newf:
  # Create new<N>.lua in fs_cwd
  la    $a0, fm_tmp_name
  la    $a1, fm_pre_file
  li    $a2, 8
  jal   str_copy_n
  nop
  la    $a0, fm_tmp_name+3
  lw    $a1, fm_new_seq
  addiu $t0, $a1, 1
  sw    $t0, fm_new_seq
  jal   uint_to_text
  nop
  la    $t0, fm_tmp_name+3
  addu  $t0, $t0, $v0
  la    $t1, ext_lua
files_hnf_ext:
  lbu   $t2, 0($t1)
  sb    $t2, 0($t0)
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  bne   $t2, $zero, files_hnf_ext
  nop
  la    $a0, fm_tmp_name
  jal   fs_open_or_create
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop
files_hit_newd:
  # Create dir<N> in fs_cwd
  la    $a0, fm_tmp_name
  la    $a1, fm_pre_dir
  li    $a2, 8
  jal   str_copy_n
  nop
  la    $a0, fm_tmp_name+3
  lw    $a1, fm_dir_seq
  addiu $t0, $a1, 1
  sw    $t0, fm_dir_seq
  jal   uint_to_text
  nop
  la    $t0, fm_tmp_name+3
  addu  $t0, $t0, $v0
  sb    $zero, 0($t0)
  lw    $a0, fs_cwd
  la    $a1, fm_tmp_name
  jal   fs_dir_alloc
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop
files_hit_up:
  lw    $a0, fs_cwd
  jal   fs_dir_parent
  nop
  sw    $v0, fs_cwd
  move  $a0, $s4
  move  $a1, $zero
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop

files_hit_rows:
  # Convert row to list index inside fs_cwd
  addiu $t0, $s2, 2
  subu  $s5, $s5, $t0
  bltz  $s5, files_hit_none
  nop
  move  $a0, $s4
  jal   win_get_scroll
  nop
  addu  $s5, $s5, $v0
  # Compute inline button offset when window is wide
  move  $a0, $s4
  jal   win_get_col
  nop
  move  $s2, $v0
  move  $a0, $s4
  jal   win_get_w
  nop
  addu  $s2, $s2, $v0         # right edge col (s2-13 = [I], s2-9 = [C], s2-5 = [D])
  move  $s6, $zero
  move  $s7, $zero
files_hit_loop:
  li    $t0, FS_MAX_FILES
  beq   $s6, $t0, files_hit_dirs_init
  nop
  move  $a0, $s6
  jal   fs_slot_used
  nop
  beq   $v0, $zero, files_hit_next
  nop
  move  $a0, $s6
  jal   fs_file_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, files_hit_next
  nop
  beq   $s7, $s5, files_hit_file
  nop
  addiu $s7, $s7, 1
files_hit_next:
  addiu $s6, $s6, 1
  b     files_hit_loop
  nop

files_hit_file:
  # Check inline [I] / [C] / [D] buttons when width >= 44
  move  $a0, $s4
  jal   win_get_w
  nop
  li    $t0, 44
  slt   $t1, $v0, $t0
  bne   $t1, $zero, files_hit_open
  nop
  # [D] delete: s3 >= s2 - 5 and s3 <= s2 - 3
  addiu $t0, $s2, -5
  slt   $t1, $s3, $t0
  bne   $t1, $zero, files_hit_chk_copy
  nop
  addiu $t0, $s2, -2
  slt   $t1, $s3, $t0
  beq   $t1, $zero, files_hit_open
  nop
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  sb    $zero, 0($v0)
  move  $a0, $s6
  move  $a1, $zero
  jal   fs_set_size
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop
files_hit_chk_copy:
  # [C] copy: s3 >= s2 - 9 and s3 <= s2 - 7
  addiu $t0, $s2, -9
  slt   $t1, $s3, $t0
  bne   $t1, $zero, files_hit_chk_ide
  nop
  addiu $t0, $s2, -6
  slt   $t1, $s3, $t0
  beq   $t1, $zero, files_hit_open
  nop
  # Refuse copy if "c_" prefix would exceed FS_NAME_CAP-1 or target exists.
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  move  $a0, $v0
  jal   str_len
  nop
  li    $t0, FS_NAME_CAP-3
  slt   $t1, $t0, $v0
  bne   $t1, $zero, files_hit_none
  nop
  la    $a0, fm_tmp_name
  la    $a1, fm_pre_copy
  li    $a2, 4
  jal   str_copy_n
  nop
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  la    $a0, fm_tmp_name+2
  move  $a1, $v0
  li    $a2, FS_NAME_CAP-3
  jal   str_copy_n
  nop
  la    $a0, fm_tmp_name
  jal   fs_find
  nop
  bgez  $v0, files_hit_none      # do not silently overwrite existing copy
  nop
  la    $a0, fm_tmp_name
  jal   fs_alloc
  nop
  bltz  $v0, files_hit_none
  nop
  move  $s2, $v0              # dst slot
  move  $a0, $s6
  jal   fs_size
  nop
  move  $s3, $v0              # byte count
  move  $a0, $s6
  jal   fs_data_ptr
  nop
  move  $a1, $v0
  move  $a0, $s2
  move  $a2, $s3
  jal   fs_write
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop
files_hit_chk_ide:
  # [I] IDE: s3 >= s2 - 13 and s3 <= s2 - 11
  addiu $t0, $s2, -13
  slt   $t1, $s3, $t0
  bne   $t1, $zero, files_hit_open
  nop
  addiu $t0, $s2, -10
  slt   $t1, $s3, $t0
  beq   $t1, $zero, files_hit_open
  nop
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  sw    $v0, desk_arg
  li    $v0, ACT_IDE
  b     files_hit_done
  nop

files_hit_open:
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  sw    $v0, desk_arg
  move  $a0, $v0
  jal   str_len
  nop
  li    $t0, 4
  slt   $t1, $v0, $t0
  bne   $t1, $zero, files_hit_editor
  nop
  lw    $s2, desk_arg
  addu  $s2, $s2, $v0
  addiu $s2, $s2, -4           # exact 4-char suffix pointer
  move  $a0, $s2
  la    $a1, ext_lua
  jal   str_equal
  nop
  bne   $v0, $zero, files_hit_lua
  nop
  move  $a0, $s2
  la    $a1, ext_bas
  jal   str_equal
  nop
  bne   $v0, $zero, files_hit_basic
  nop
  move  $a0, $s2
  la    $a1, ext_sht
  jal   str_equal
  nop
  bne   $v0, $zero, files_hit_sheet
  nop
files_hit_editor:
  li    $v0, ACT_EDITOR
  b     files_hit_done
  nop
files_hit_lua:
  li    $v0, ACT_IDE
  b     files_hit_done
  nop
files_hit_basic:
  li    $v0, ACT_BASIC
  b     files_hit_done
  nop
files_hit_sheet:
  li    $v0, ACT_SHEET
  b     files_hit_done
  nop

  # Subdirectory rows (after files)
files_hit_dirs_init:
  li    $s6, 1
files_hit_dirs:
  li    $t0, FS_MAX_DIRS
  beq   $s6, $t0, files_hit_none
  nop
  move  $a0, $s6
  jal   fs_dir_used
  nop
  beq   $v0, $zero, files_hit_dnext
  nop
  move  $a0, $s6
  jal   fs_dir_parent
  nop
  lw    $t0, fs_cwd
  bne   $v0, $t0, files_hit_dnext
  nop
  beq   $s7, $s5, files_hit_dir
  nop
  addiu $s7, $s7, 1
files_hit_dnext:
  addiu $s6, $s6, 1
  b     files_hit_dirs
  nop
files_hit_dir:
  # Inline [D] delete empty folder only when width >= 44 and click inside [D].
  move  $a0, $s4
  jal   win_get_w
  nop
  li    $t0, 44
  slt   $t1, $v0, $t0
  bne   $t1, $zero, files_hit_dir_enter
  nop
  addiu $t0, $s2, -5
  slt   $t1, $s3, $t0
  bne   $t1, $zero, files_hit_dir_enter
  nop
  addiu $t0, $s2, -2
  slt   $t1, $s3, $t0
  beq   $t1, $zero, files_hit_dir_enter
  nop
  move  $a0, $s6
  jal   fs_dir_is_empty
  nop
  beq   $v0, $zero, files_hit_none
  nop
  move  $a0, $s6
  jal   fs_dir_name_ptr
  nop
  sb    $zero, 0($v0)
  li    $t0, 1
  sw    $t0, desk_dirty
  b     files_hit_none
  nop
files_hit_dir_enter:
  sw    $s6, fs_cwd
  move  $a0, $s4
  move  $a1, $zero
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
files_hit_none:
  move  $v0, $zero
files_hit_done:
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

# a0 = window id, a1 = row. Runs the selected shell command.
commands_hit:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0
  move  $s5, $a1
  jal   win_get_row
  nop
  addiu $t0, $v0, 2
  subu  $s5, $s5, $t0
  bltz  $s5, commands_hit_none
  nop
  move  $a0, $s4
  jal   win_get_scroll
  nop
  addu  $s5, $s5, $v0
  la    $s6, command_table
  move  $s7, $zero
commands_hit_loop:
  lw    $t0, 0($s6)
  beq   $t0, $zero, commands_hit_none
  nop
  beq   $s7, $s5, commands_hit_run
  nop
  addiu $s6, $s6, 8
  addiu $s7, $s7, 1
  b     commands_hit_loop
  nop
commands_hit_run:
  lw    $t0, 4($s6)
  # Check if this command has a windowed GUI version.
  la    $t1, command_win_table
commands_hit_win_loop:
  lw    $t2, 0($t1)
  beq   $t2, $zero, commands_hit_console
  nop
  beq   $t2, $t0, commands_hit_win_found
  nop
  addiu $t1, $t1, 8
  b     commands_hit_win_loop
  nop
commands_hit_win_found:
  lw    $v0, 4($t1)
  b     commands_hit_done
  nop
commands_hit_console:
  sw    $t0, desk_handler
  la    $t0, desktop_empty
  sw    $t0, desk_arg
  li    $v0, 100
  b     commands_hit_done
  nop
commands_hit_none:
  move  $v0, $zero
commands_hit_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# ------------------------------------------------------------
# Pointer handling
# ------------------------------------------------------------

desk_pointer:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  lw    $s4, mouse_button
  lw    $s5, mouse_row
  lw    $s6, mouse_column
  lw    $s7, mouse_action
  move  $v0, $zero

  # Wheel reports arrive as codes 64 and 65.
  li    $t0, 64
  beq   $s4, $t0, desk_pointer_wheel_up
  nop
  li    $t0, 65
  beq   $s4, $t0, desk_pointer_wheel_down
  nop

  andi  $t0, $s4, 32
  bne   $t0, $zero, desk_pointer_motion
  nop
  beq   $s7, $zero, desk_pointer_release
  nop
  b     desk_pointer_press
  nop

desk_pointer_wheel_up:
  li    $a0, -1
  b     desk_pointer_scroll
  nop
desk_pointer_wheel_down:
  li    $a0, 1
desk_pointer_scroll:
  move  $t8, $a0
  move  $a0, $s5
  move  $a1, $s6
  sw    $t8, 0($sp)
  jal   win_at_point
  nop
  bltz  $v0, desk_pointer_done
  nop
  move  $s7, $v0
  move  $a0, $s7
  jal   win_get_scroll
  nop
  lw    $t8, 0($sp)
  addu  $t1, $v0, $t8
  bgez  $t1, desk_pointer_scroll_store
  nop
  move  $t1, $zero
desk_pointer_scroll_store:
  sw    $t1, 0($sp)
  move  $a0, $s7
  jal   win_max_scroll
  nop
  lw    $t1, 0($sp)
  slt   $t2, $v0, $t1
  beq   $t2, $zero, desk_pointer_scroll_apply
  nop
  move  $t1, $v0
desk_pointer_scroll_apply:
  move  $a0, $s7
  move  $a1, $t1
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     desk_pointer_done
  nop

desk_pointer_release:
  sw    $zero, drag_mode
  b     desk_pointer_done
  nop

desk_pointer_motion:
  lw    $t0, drag_mode
  bne   $t0, $zero, desk_pointer_drag
  nop
  lw    $t0, menu_open
  bltz  $t0, desk_pointer_done
  nop
  move  $a0, $s5
  move  $a1, $s6
  move  $a2, $zero
  jal   menu_hit
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_drag:
  lw    $s7, drag_win
  li    $t1, 3
  bne   $t0, $t1, desk_pointer_drag_chk_move
  nop
  # Mode 3: vertical scrollbar thumb drag inside WK_TERMINAL.
  move  $a0, $s7
  move  $a1, $s5
  jal   wterm_drag_scrollbar
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_drag_chk_move:
  li    $t1, 1
  bne   $t0, $t1, desk_pointer_resize
  nop
  # Move: keep the grab offset and the complete window inside the desktop band.
  lw    $t2, drag_dr
  subu  $t3, $s5, $t2
  li    $t4, DESK_TOP
  slt   $t5, $t3, $t4
  beq   $t5, $zero, desk_pointer_move_row_max
  nop
  move  $t3, $t4
desk_pointer_move_row_max:
  sw    $t3, 0($sp)
  move  $a0, $s7
  jal   win_get_h
  nop
  li    $t4, DESK_BOTTOM+1
  subu  $t4, $t4, $v0
  li    $t6, DESK_TOP
  slt   $t5, $t4, $t6
  beq   $t5, $zero, desk_pointer_move_row_limit
  nop
  move  $t4, $t6
desk_pointer_move_row_limit:
  lw    $t3, 0($sp)
  slt   $t5, $t4, $t3
  beq   $t5, $zero, desk_pointer_move_col
  nop
  move  $t3, $t4
desk_pointer_move_col:
  move  $a0, $s7
  move  $a1, $t3
  jal   win_set_row
  nop
  lw    $t2, drag_dc
  subu  $t3, $s6, $t2
  li    $t4, 1
  slt   $t5, $t3, $t4
  beq   $t5, $zero, desk_pointer_move_col_max
  nop
  move  $t3, $t4
desk_pointer_move_col_max:
  sw    $t3, 0($sp)
  move  $a0, $s7
  jal   win_get_w
  nop
  li    $t4, SCR_COLS+1
  subu  $t4, $t4, $v0
  li    $t6, 1
  slt   $t5, $t4, $t6
  beq   $t5, $zero, desk_pointer_move_col_limit
  nop
  move  $t4, $t6
desk_pointer_move_col_limit:
  lw    $t3, 0($sp)
  slt   $t5, $t4, $t3
  beq   $t5, $zero, desk_pointer_move_apply
  nop
  move  $t3, $t4
desk_pointer_move_apply:
  move  $a0, $s7
  move  $a1, $t3
  jal   win_set_col
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_resize:
  move  $a0, $s7
  jal   win_get_col
  nop
  subu  $t3, $s6, $v0
  addiu $t3, $t3, 1           # requested width
  li    $t4, WIN_MIN_W
  slt   $t5, $t3, $t4
  beq   $t5, $zero, desk_pointer_resize_wmax
  nop
  move  $t3, $t4
desk_pointer_resize_wmax:
  li    $t4, SCR_COLS
  addiu $t4, $t4, 1
  subu  $t4, $t4, $v0
  slt   $t5, $t4, $t3
  beq   $t5, $zero, desk_pointer_resize_wset
  nop
  move  $t3, $t4
desk_pointer_resize_wset:
  move  $a0, $s7
  move  $a1, $t3
  jal   win_set_w
  nop
  move  $a0, $s7
  jal   win_get_row
  nop
  subu  $t3, $s5, $v0
  addiu $t3, $t3, 1           # requested height
  li    $t4, WIN_MIN_H
  slt   $t5, $t3, $t4
  beq   $t5, $zero, desk_pointer_resize_hmax
  nop
  move  $t3, $t4
desk_pointer_resize_hmax:
  li    $t4, DESK_BOTTOM
  addiu $t4, $t4, 1
  subu  $t4, $t4, $v0
  slt   $t5, $t4, $t3
  beq   $t5, $zero, desk_pointer_resize_hset
  nop
  move  $t3, $t4
desk_pointer_resize_hset:
  move  $a0, $s7
  move  $a1, $t3
  jal   win_set_h
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_press:
  li    $t0, 1
  beq   $s5, $t0, desk_pointer_menubar
  nop
  # The Start button remains a direct target even while another menu is open,
  # so switching between the top menus and Start never needs a second click.
  li    $t0, SCR_ROWS
  bne   $s5, $t0, desk_pointer_press_menu
  nop
  li    $t1, 11
  slt   $t2, $t1, $s6
  bne   $t2, $zero, desk_pointer_press_menu
  nop
  jal   start_toggle
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_press_menu:
  lw    $t0, menu_open
  bltz  $t0, desk_pointer_body
  nop
  move  $a0, $s5
  move  $a1, $s6
  li    $a2, 1
  jal   menu_hit
  nop
  b     desk_pointer_done
  nop

desk_pointer_menubar:
  move  $a0, $s6
  jal   menubar_hit
  nop
  bltz  $v0, desk_pointer_menubar_close
  nop
  lw    $t0, menu_open
  beq   $t0, $v0, desk_pointer_menubar_close
  nop
  sw    $v0, menu_open
  sw    $zero, menu_start
  li    $t0, -1
  sw    $t0, menu_item
  sw    $t0, menu_hot
  sw    $t0, menu_sub
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_menubar_close:
  jal   menu_close
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_body:
  li    $t0, SCR_ROWS
  bne   $s5, $t0, desk_pointer_window
  nop
  # Taskbar: Start occupies columns 1..11. Window buttons start at 13,
  # use a ten-cell face and leave one-cell gaps that are not clickable.
  li    $t1, 11
  slt   $t2, $t1, $s6
  bne   $t2, $zero, desk_pointer_task_window
  nop
  jal   start_toggle
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_task_window:
  # Clicking the system tray clock (cols 73..80) opens Calendar clock.
  li    $t1, 73
  slt   $t2, $s6, $t1
  bne   $t2, $zero, desk_pointer_task_buttons
  nop
  li    $v0, ACT_DATE
  b     desk_pointer_done
  nop
desk_pointer_task_buttons:
  addiu $t1, $s6, -13
  bltz  $t1, desk_pointer_done
  nop
  li    $t2, 11
  divu  $t1, $t2
  mflo  $t3
  mfhi  $t6
  li    $t5, 10
  slt   $t5, $t6, $t5
  beq   $t5, $zero, desk_pointer_done
  nop
  lw    $t4, win_open
  slt   $t5, $t3, $t4
  beq   $t5, $zero, desk_pointer_done
  nop
  move  $a0, $t3
  jal   win_at
  nop
  move  $s7, $v0
  # Windows-style taskbar click: restore if minimized, minimize if focused,
  # otherwise focus and raise to the front.
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  beq   $t2, $zero, desk_pointer_task_not_min
  nop
  sw    $zero, 0($t1)
  move  $a0, $s7
  jal   win_raise
  nop
  b     desk_pointer_task_dirty
  nop
desk_pointer_task_not_min:
  jal   win_focused
  nop
  bne   $v0, $s7, desk_pointer_task_focus
  nop
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  li    $t2, 1
  sw    $t2, 0($t1)
  b     desk_pointer_task_dirty
  nop
desk_pointer_task_focus:
  move  $a0, $s7
  jal   win_raise
  nop
desk_pointer_task_dirty:
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_window:
  move  $a0, $s5
  move  $a1, $s6
  jal   win_at_point
  nop
  bgez  $v0, desk_pointer_window_hit
  nop
  # Right-click on empty desktop wallpaper opens the Start menu.
  li    $t0, 2
  bne   $s4, $t0, desk_pointer_done
  nop
  jal   start_toggle
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_window_hit:
  move  $s7, $v0
  move  $a0, $s7
  jal   win_raise
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $a0, $s7
  jal   win_get_row
  nop
  move  $t8, $v0
  bne   $s5, $t8, desk_pointer_grip
  nop
  # Title bar: the close box, otherwise start a move.
  move  $a0, $s7
  jal   win_get_col
  nop
  move  $t8, $v0
  move  $a0, $s7
  jal   win_get_w
  nop
  addu  $t2, $t8, $v0
  addiu $t2, $t2, -4          # first column of the close box
  slt   $t3, $s6, $t2
  bne   $t3, $zero, desk_pointer_start_move
  nop
  addiu $t3, $t2, 2
  slt   $t4, $t3, $s6
  bne   $t4, $zero, desk_pointer_start_move
  nop
  move  $a0, $s7
  jal   win_close
  nop
  move  $v0, $zero
  b     desk_pointer_done
  nop
desk_pointer_start_move:
  li    $t0, 1
  sw    $t0, drag_mode
  sw    $s7, drag_win
  sll   $t1, $s7, 2
  la    $t2, win_max
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)
  move  $a0, $s7
  jal   win_get_row
  nop
  subu  $t1, $s5, $v0
  sw    $t1, drag_dr
  move  $a0, $s7
  jal   win_get_col
  nop
  subu  $t1, $s6, $v0
  sw    $t1, drag_dc
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_grip:
  move  $a0, $s7
  jal   win_get_row
  nop
  move  $t8, $v0
  move  $a0, $s7
  jal   win_get_h
  nop
  addu  $t2, $t8, $v0
  addiu $t2, $t2, -1
  bne   $s5, $t2, desk_pointer_content
  nop
  move  $a0, $s7
  jal   win_get_col
  nop
  move  $t8, $v0
  move  $a0, $s7
  jal   win_get_w
  nop
  addu  $t2, $t8, $v0
  addiu $t2, $t2, -1
  bne   $s6, $t2, desk_pointer_content
  nop
  li    $t0, 2
  sw    $t0, drag_mode
  sw    $s7, drag_win
  sll   $t1, $s7, 2
  la    $t2, win_max
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)
  move  $v0, $zero
  b     desk_pointer_done
  nop

desk_pointer_content:
  # Side and bottom borders are frame chrome, never list/icon activation areas.
  move  $a0, $s7
  jal   win_get_row
  nop
  sw    $v0, 0($sp)
  move  $a0, $s7
  jal   win_get_h
  nop
  lw    $t0, 0($sp)
  addu  $t1, $t0, $v0
  addiu $t1, $t1, -1
  slt   $t2, $t0, $s5
  beq   $t2, $zero, desk_pointer_content_none
  nop
  slt   $t2, $s5, $t1
  beq   $t2, $zero, desk_pointer_content_none
  nop
  move  $a0, $s7
  jal   win_get_col
  nop
  sw    $v0, 0($sp)
  move  $a0, $s7
  jal   win_get_w
  nop
  lw    $t0, 0($sp)
  addu  $t1, $t0, $v0
  addiu $t1, $t1, -1
  slt   $t2, $t0, $s6
  beq   $t2, $zero, desk_pointer_content_none
  nop
  slt   $t2, $s6, $t1
  beq   $t2, $zero, desk_pointer_content_none
  nop
  move  $a0, $s7
  jal   win_get_kind
  nop
  li    $t0, WK_PROGRAMS
  bne   $v0, $t0, desk_pointer_content_files
  nop
  move  $a0, $s7
  move  $a1, $s5
  move  $a2, $s6
  jal   icon_hit
  nop
  b     desk_pointer_done
  nop
desk_pointer_content_files:
  li    $t0, WK_FILES
  bne   $v0, $t0, desk_pointer_content_commands
  nop
  move  $a0, $s7
  move  $a1, $s5
  move  $a2, $s6
  jal   files_hit
  nop
  b     desk_pointer_done
  nop
desk_pointer_content_commands:
  li    $t0, WK_COMMANDS
  bne   $v0, $t0, desk_pointer_content_wapp
  nop
  move  $a0, $s7
  move  $a1, $s5
  jal   commands_hit
  nop
  b     desk_pointer_done
  nop
desk_pointer_content_wapp:
  move  $a0, $s7
  move  $a1, $s5
  move  $a2, $s6
  jal   wapp_hit
  nop
  b     desk_pointer_done
  nop
desk_pointer_content_none:
  move  $v0, $zero
desk_pointer_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# ------------------------------------------------------------
# Launching
# ------------------------------------------------------------

desk_suspend:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  # Full-screen editor and spreadsheet views still accept clicks. Use click
  # tracking without desktop hover motion while one of those apps owns the TTY.
  la    $a0, esc_mouse_clicks
  jal   tty_puts
  nop
  la    $a0, desktop_show_cur
  jal   tty_puts
  nop
  la    $a0, esc_normal
  jal   tty_puts
  nop
  jal   ansi_clear_screen
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

desk_resume:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  la    $a0, esc_mouse_on
  jal   tty_puts
  nop
  la    $a0, desktop_hide_cur
  jal   tty_puts
  nop
  li    $t0, 1
  sw    $t0, scr_full
  sw    $t0, desk_dirty
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# a0 = command handler, a1 = argument string. Full screen application.
desk_launch:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s2, 0($sp)
  move  $s6, $a0
  jal   desk_suspend
  nop
  move  $s2, $a1
  jalr  $s6
  nop
  jal   desk_resume
  nop
  lw    $s2, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = command handler, a1 = argument string. Console output plus a pause.
desk_console:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s2, 0($sp)
  move  $s6, $a0
  jal   desk_suspend
  nop
  move  $s2, $a1
  jalr  $s6
  nop
  jal   tty_crlf
  nop
  la    $a0, press_any_key
  jal   tty_puts
  nop
desk_console_wait:
  jal   tty_getkey
  nop
  li    $t0, KEY_MOUSE
  bne   $v0, $t0, desk_console_resume
  nop
  # Ignore mouse release and motion reports (e.g. the release from the click
  # that launched this app); only a fresh button press returns to the desktop.
  lw    $t0, mouse_action
  beq   $t0, $zero, desk_console_wait
  nop
  lw    $t0, mouse_button
  andi  $t0, $t0, 32
  bne   $t0, $zero, desk_console_wait
  nop
desk_console_resume:
  jal   desk_resume
  nop
  lw    $s2, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = window kind, a1 = row, a2 = column, a3 = width, t8 = height
desk_open_window:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   win_open_kind
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# Stacks every open window with a fixed offset.
desk_cascade:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  lw    $s5, win_open
  move  $s6, $zero
desk_cascade_loop:
  slt   $t0, $s6, $s5
  beq   $t0, $zero, desk_cascade_done
  nop
  move  $a0, $s6
  jal   win_at
  nop
  move  $s7, $v0
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  la    $t1, win_max
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  li    $t0, 2
  mul   $t1, $s6, $t0
  addiu $t1, $t1, DESK_TOP
  move  $a0, $s7
  move  $a1, $t1
  jal   win_set_row
  nop
  li    $t0, 4
  mul   $t1, $s6, $t0
  addiu $t1, $t1, 2
  move  $a0, $s7
  move  $a1, $t1
  jal   win_set_col
  nop
  move  $a0, $s7
  li    $a1, 50
  jal   win_set_w
  nop
  move  $a0, $s7
  li    $a1, 13
  jal   win_set_h
  nop
  addiu $s6, $s6, 1
  b     desk_cascade_loop
  nop
desk_cascade_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop
# Tiles one to three windows in a row, four as 2x2, and five or six as 3x2.
# The final row/column absorbs integer-division remainders, so every cell stays
# inside the 80x23 desktop band without gaps or off-screen windows.
desk_tile:
  addiu $sp, $sp, -60
  sw    $ra, 56($sp)
  sw    $s4, 52($sp)
  sw    $s5, 48($sp)
  sw    $s6, 44($sp)
  sw    $s7, 40($sp)
  lw    $s4, win_open          # window count
  blez  $s4, desk_tile_done
  nop

  # Choose the grid dimensions.
  li    $s5, 1                 # columns
  li    $t0, 1                 # rows
  li    $t1, 3
  slt   $t2, $t1, $s4
  bne   $t2, $zero, desk_tile_many
  nop
  move  $s5, $s4              # 1..3 => one row
  b     desk_tile_grid
  nop
desk_tile_many:
  li    $t0, 2
  li    $s5, 2                 # four => 2x2
  li    $t1, 4
  beq   $s4, $t1, desk_tile_grid
  nop
  li    $s5, 3                 # five or six => 3x2
desk_tile_grid:
  sw    $t0, 16($sp)           # row count
  li    $t1, SCR_COLS
  divu  $t1, $s5
  mflo  $t2
  sw    $t2, 8($sp)            # base cell width
  li    $t1, 23
  divu  $t1, $t0
  mflo  $t2
  sw    $t2, 12($sp)           # base cell height
  move  $s6, $zero
desk_tile_next:
  slt   $t0, $s6, $s4
  beq   $t0, $zero, desk_tile_done
  nop
  divu  $s6, $s5
  mflo  $t0                    # row index
  mfhi  $t1                    # column index
  sw    $t0, 0($sp)
  sw    $t1, 4($sp)

  # Base size, extended at the right/bottom edges for any remainder.
  lw    $t2, 8($sp)
  move  $t3, $t2
  addiu $t4, $s5, -1
  bne   $t1, $t4, desk_tile_width_ready
  nop
  mul   $t4, $t1, $t2
  li    $t3, SCR_COLS
  subu  $t3, $t3, $t4
desk_tile_width_ready:
  sw    $t3, 20($sp)
  lw    $t2, 12($sp)
  move  $t3, $t2
  lw    $t4, 16($sp)
  addiu $t4, $t4, -1
  bne   $t0, $t4, desk_tile_height_ready
  nop
  mul   $t4, $t0, $t2
  li    $t3, 23
  subu  $t3, $t3, $t4
desk_tile_height_ready:
  sw    $t3, 24($sp)

  move  $a0, $s6
  jal   win_at
  nop
  move  $s7, $v0
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  la    $t1, win_max
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)
  move  $a0, $s7
  lw    $t0, 0($sp)
  lw    $t1, 12($sp)
  mul   $a1, $t0, $t1
  addiu $a1, $a1, DESK_TOP
  jal   win_set_row
  nop
  move  $a0, $s7
  lw    $t0, 4($sp)
  lw    $t1, 8($sp)
  mul   $a1, $t0, $t1
  addiu $a1, $a1, 1
  jal   win_set_col
  nop
  move  $a0, $s7
  lw    $a1, 20($sp)
  jal   win_set_w
  nop
  move  $a0, $s7
  lw    $a1, 24($sp)
  jal   win_set_h
  nop
  addiu $s6, $s6, 1
  b     desk_tile_next
  nop
desk_tile_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 40($sp)
  lw    $s6, 44($sp)
  lw    $s5, 48($sp)
  lw    $s4, 52($sp)
  lw    $ra, 56($sp)
  addiu $sp, $sp, 60
  jr    $ra
  nop

# a0 = action identifier
desk_action:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
  beq   $s7, $zero, desk_action_done
  nop

  li    $t0, 100
  bne   $s7, $t0, desk_action_terminal
  nop
  lw    $a0, desk_handler
  lw    $a1, desk_arg
  jal   desk_console
  nop
  b     desk_action_done
  nop

desk_action_terminal:
  li    $t0, ACT_TERMINAL
  bne   $s7, $t0, desk_action_editor
  nop
  la    $a0, shell_session
  la    $a1, desktop_empty
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_editor:
  li    $t0, ACT_EDITOR
  bne   $s7, $t0, desk_action_sheet
  nop
  lw    $a1, desk_arg
  bne   $a1, $zero, desk_action_editor_go
  nop
  la    $a1, rom_notes_name
desk_action_editor_go:
  sw    $zero, desk_arg
  la    $a0, command_edit
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_sheet:
  li    $t0, ACT_SHEET
  bne   $s7, $t0, desk_action_basic
  nop
  lw    $a1, desk_arg
  bne   $a1, $zero, desk_action_sheet_go
  nop
  la    $a1, rom_sheet_name
desk_action_sheet_go:
  sw    $zero, desk_arg
  la    $a0, command_sheet
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_basic:
  li    $t0, ACT_BASIC
  bne   $s7, $t0, desk_action_edit_new
  nop
  lw    $a1, desk_arg
  bne   $a1, $zero, desk_action_basic_go
  nop
  la    $a1, rom_basic_name
desk_action_basic_go:
  sw    $zero, desk_arg
  la    $a0, command_basic
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_edit_new:
  li    $t0, ACT_EDIT_NEW
  bne   $s7, $t0, desk_action_sheet_new
  nop
  la    $a0, command_edit
  la    $a1, scratch_name
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_sheet_new:
  li    $t0, ACT_SHEET_NEW
  bne   $s7, $t0, desk_action_basic_new
  nop
  la    $a0, command_sheet
  la    $a1, scratch_sheet
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_basic_new:
  li    $t0, ACT_BASIC_NEW
  bne   $s7, $t0, desk_action_about
  nop
  la    $a0, command_basic
  la    $a1, desktop_empty
  jal   desk_launch
  nop
  b     desk_action_done
  nop

desk_action_about:
  li    $t0, ACT_ABOUT
  bne   $s7, $t0, desk_action_files
  nop
  li    $a0, WK_ABOUT
  li    $a1, 7
  li    $a2, 14
  li    $a3, 54
  li    $t8, 10
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_files:
  li    $t0, ACT_FILES
  bne   $s7, $t0, desk_action_commands
  nop
  li    $a0, WK_FILES
  li    $a1, 4
  li    $a2, 8
  li    $a3, 54
  li    $t8, 15
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_commands:
  li    $t0, ACT_COMMANDS
  bne   $s7, $t0, desk_action_system
  nop
  li    $a0, WK_COMMANDS
  li    $a1, 4
  li    $a2, 46
  li    $a3, 28
  li    $t8, 17
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_system:
  li    $t0, ACT_SYSTEM
  bne   $s7, $t0, desk_action_help
  nop
  li    $a0, WK_SYSTEM
  li    $a1, 8
  li    $a2, 20
  li    $a3, 46
  li    $t8, 12
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_help:
  li    $t0, ACT_HELP
  bne   $s7, $t0, desk_action_programs
  nop
  li    $a0, WK_HELP
  li    $a1, 6
  li    $a2, 10
  li    $a3, 60
  li    $t8, 12
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_programs:
  li    $t0, ACT_PROGRAMS
  bne   $s7, $t0, desk_action_close
  nop
  li    $a0, WK_PROGRAMS
  li    $a1, 3
  li    $a2, 4
  li    $a3, 58
  li    $t8, 12
  jal   desk_open_window
  nop
  b     desk_action_done
  nop

desk_action_close:
  li    $t0, ACT_CLOSE
  bne   $s7, $t0, desk_action_close_all
  nop
  jal   win_focused
  nop
  bltz  $v0, desk_action_done
  nop
  move  $a0, $v0
  jal   win_close
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     desk_action_done
  nop
desk_action_close_all:
  li    $t0, ACT_CLOSE_ALL
  bne   $s7, $t0, desk_action_cascade
  nop
desk_action_close_all_loop:
  lw    $t0, win_open
  blez  $t0, desk_action_close_all_done
  nop
  # Always close win_at(0) so minimized windows are closed too (never -1!).
  move  $a0, $zero
  jal   win_at
  nop
  move  $a0, $v0
  jal   win_close
  nop
  b     desk_action_close_all_loop
  nop
desk_action_close_all_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  b     desk_action_done
  nop
desk_action_cascade:
  li    $t0, ACT_CASCADE
  bne   $s7, $t0, desk_action_tile
  nop
  jal   desk_cascade
  nop
  b     desk_action_done
  nop
desk_action_tile:
  li    $t0, ACT_TILE
  bne   $s7, $t0, desk_action_memory
  nop
  jal   desk_tile
  nop
  b     desk_action_done
  nop

desk_action_memory:
  li    $t0, ACT_MEMORY
  bne   $s7, $t0, desk_action_disk
  nop
  li    $a0, WK_MEMORY
  li    $a1, 5
  li    $a2, 17
  li    $a3, 46
  li    $t8, 12
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_disk:
  li    $t0, ACT_DISK
  bne   $s7, $t0, desk_action_daw
  nop
  li    $a0, WK_DISK
  li    $a1, 4
  li    $a2, 15
  li    $a3, 50
  li    $t8, 15
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_daw:
  li    $t0, ACT_DAW
  bne   $s7, $t0, desk_action_ascii
  nop
  la    $a0, command_daw
  la    $a1, desktop_empty
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_ascii:
  li    $t0, ACT_ASCII
  bne   $s7, $t0, desk_action_life
  nop
  li    $a0, WK_ASCII
  li    $a1, 4
  li    $a2, 12
  li    $a3, 54
  li    $t8, 14
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_life:
  li    $t0, ACT_LIFE
  bne   $s7, $t0, desk_action_guess
  nop
  jal   wapp_life_ensure
  nop
  li    $a0, WK_LIFE
  li    $a1, 3
  li    $a2, 17
  li    $a3, 46
  li    $t8, 21
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_guess:
  li    $t0, ACT_GUESS
  bne   $s7, $t0, desk_action_date
  nop
  jal   wapp_guess_ensure
  nop
  li    $a0, WK_GUESS
  li    $a1, 6
  li    $a2, 18
  li    $a3, 44
  li    $t8, 11
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_date:
  li    $t0, ACT_DATE
  bne   $s7, $t0, desk_action_bench
  nop
  li    $a0, WK_DATE
  li    $a1, 6
  li    $a2, 18
  li    $a3, 44
  li    $t8, 11
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_bench:
  li    $t0, ACT_BENCH
  bne   $s7, $t0, desk_action_banner
  nop
  lw    $t0, wapp_bench_ran
  bne   $t0, $zero, desk_action_bench_open
  nop
  jal   wapp_bench_run
  nop
desk_action_bench_open:
  li    $a0, WK_BENCH
  li    $a1, 6
  li    $a2, 16
  li    $a3, 48
  li    $t8, 11
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_banner:
  li    $t0, ACT_BANNER
  bne   $s7, $t0, desk_action_primes
  nop
  li    $a0, WK_BANNER
  li    $a1, 6
  li    $a2, 10
  li    $a3, 60
  li    $t8, 11
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_primes:
  li    $t0, ACT_PRIMES
  bne   $s7, $t0, desk_action_fib
  nop
  li    $a0, WK_PRIMES
  li    $a1, 4
  li    $a2, 16
  li    $a3, 48
  li    $t8, 14
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_fib:
  li    $t0, ACT_FIB
  bne   $s7, $t0, desk_action_calc
  nop
  li    $a0, WK_FIB
  li    $a1, 4
  li    $a2, 18
  li    $a3, 44
  li    $t8, 14
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_calc:
  li    $t0, ACT_CALC
  bne   $s7, $t0, desk_action_maximize
  nop
  li    $a0, WK_CALC
  li    $a1, 4
  li    $a2, 16
  li    $a3, 46
  li    $t8, 15
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_maximize:
  li    $t0, ACT_MAXIMIZE
  bne   $s7, $t0, desk_action_minimize
  nop
  jal   win_focused
  nop
  bltz  $v0, desk_action_done
  nop
  move  $a0, $v0
  jal   desk_toggle_maximize
  nop
  b     desk_action_done
  nop
desk_action_minimize:
  li    $t0, ACT_MINIMIZE
  bne   $s7, $t0, desk_action_tasks
  nop
  jal   win_focused
  nop
  bltz  $v0, desk_action_done
  nop
  sll   $t1, $v0, 2
  la    $t2, win_min
  addu  $t2, $t2, $t1
  li    $t3, 1
  sw    $t3, 0($t2)
  li    $t0, 1
  sw    $t0, desk_dirty
  b     desk_action_done
  nop
desk_action_tasks:
  li    $t0, ACT_TASKS
  bne   $s7, $t0, desk_action_settings
  nop
  li    $a0, WK_TASKS
  li    $a1, 4
  li    $a2, 10
  li    $a3, 60
  li    $t8, 16
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_settings:
  li    $t0, ACT_SETTINGS
  bne   $s7, $t0, desk_action_lua
  nop
  li    $a0, WK_SETTINGS
  li    $a1, 5
  li    $a2, 14
  li    $a3, 52
  li    $t8, 13
  jal   desk_open_window
  nop
  b     desk_action_done
  nop
desk_action_lua:
  li    $t0, ACT_LUA
  bne   $s7, $t0, desk_action_ide
  nop
  la    $a0, command_lua
  la    $a1, desktop_empty
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_ide:
  li    $t0, ACT_IDE
  bne   $s7, $t0, desk_action_term_win
  nop
  lw    $a1, desk_arg
  bne   $a1, $zero, desk_action_ide_go
  nop
  la    $a1, ide_def_lua
desk_action_ide_go:
  sw    $zero, desk_arg
  la    $a0, command_ide
  jal   desk_launch
  nop
  b     desk_action_done
  nop
desk_action_term_win:
  li    $t0, ACT_TERM_WIN
  bne   $s7, $t0, desk_action_restart
  nop
  jal   wterm_ensure_init
  nop
  li    $a0, WK_TERMINAL
  li    $a1, 3
  li    $a2, 6
  li    $a3, 68
  li    $t8, 17
  jal   desk_open_window
  nop
  # Snap scroll to bottom when opening
  li    $a0, WK_TERMINAL
  jal   win_find_kind
  nop
  bltz  $v0, desk_action_done
  nop
  move  $a0, $v0
  jal   wterm_scroll_bottom
  nop
  b     desk_action_done
  nop

desk_action_restart:
  li    $t0, ACT_RESTART
  bne   $s7, $t0, desk_action_shutdown
  nop
  sw    $zero, desk_run
  b     desk_action_done
  nop
desk_action_shutdown:
  li    $t0, ACT_SHUTDOWN
  bne   $s7, $t0, desk_action_done
  nop
  jal   desk_suspend
  nop
  la    $a1, desktop_empty
  move  $s2, $a1
  jal   command_shutdown
  nop
desk_action_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# ------------------------------------------------------------
# Keyboard shortcuts
# ------------------------------------------------------------

# a0 = key. v0 = action.
desk_key:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
  move  $v0, $zero
  li    $t0, KEY_ESCAPE
  bne   $s7, $t0, desk_key_tab
  nop
  jal   menu_close
  nop
  b     desk_key_done
  nop
desk_key_tab:
  li    $t0, 9
  bne   $s7, $t0, desk_key_letters
  nop
  lw    $t1, win_open
  blez  $t1, desk_key_done
  nop
  move  $a0, $zero
  jal   win_at
  nop
  sll   $t0, $v0, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  sw    $zero, 0($t1)          # restore minimized window on Alt+Tab/Tab
  move  $a0, $v0
  jal   win_raise
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  move  $v0, $zero
  b     desk_key_done
  nop
desk_key_letters:
  lw    $t0, menu_open
  bgez  $t0, desk_key_consumed
  nop
  move  $a0, $s7
  jal   wapp_key
  nop
  bne   $v0, $zero, desk_key_consumed
  nop
desk_key_shortcuts:
  move  $a0, $s7
  jal   char_upper
  nop
  move  $s7, $v0
  li    $t0, 'S'
  bne   $s7, $t0, desk_key_t
  nop
  jal   start_toggle
  nop
  move  $v0, $zero
  b     desk_key_done
  nop
desk_key_t:
  li    $t0, 'T'
  bne   $s7, $t0, desk_key_e
  nop
  li    $v0, ACT_TERMINAL
  b     desk_key_done
  nop
desk_key_e:
  li    $t0, 'E'
  bne   $s7, $t0, desk_key_w
  nop
  li    $v0, ACT_EDITOR
  b     desk_key_done
  nop
desk_key_w:
  li    $t0, 'W'
  bne   $s7, $t0, desk_key_b
  nop
  li    $v0, ACT_SHEET
  b     desk_key_done
  nop
desk_key_b:
  li    $t0, 'B'
  bne   $s7, $t0, desk_key_d
  nop
  li    $v0, ACT_BASIC
  b     desk_key_done
  nop
desk_key_d:
  li    $t0, 'D'
  bne   $s7, $t0, desk_key_f
  nop
  li    $v0, ACT_DAW
  b     desk_key_done
  nop
desk_key_f:
  li    $t0, 'F'
  bne   $s7, $t0, desk_key_c
  nop
  li    $v0, ACT_FILES
  b     desk_key_done
  nop
desk_key_c:
  li    $t0, 'C'
  bne   $s7, $t0, desk_key_i
  nop
  li    $v0, ACT_COMMANDS
  b     desk_key_done
  nop
desk_key_i:
  li    $t0, 'I'
  bne   $s7, $t0, desk_key_a
  nop
  li    $v0, ACT_SYSTEM
  b     desk_key_done
  nop
desk_key_a:
  li    $t0, 'A'
  bne   $s7, $t0, desk_key_h
  nop
  li    $v0, ACT_ABOUT
  b     desk_key_done
  nop
desk_key_h:
  li    $t0, 'H'
  bne   $s7, $t0, desk_key_p
  nop
  li    $v0, ACT_HELP
  b     desk_key_done
  nop
desk_key_p:
  li    $t0, 'P'
  bne   $s7, $t0, desk_key_x
  nop
  li    $v0, ACT_PROGRAMS
  b     desk_key_done
  nop
desk_key_x:
  li    $t0, 'X'
  bne   $s7, $t0, desk_key_q
  nop
  li    $v0, ACT_CLOSE
  b     desk_key_done
  nop
desk_key_q:
  li    $t0, 'Q'
  bne   $s7, $t0, desk_key_m
  nop
  li    $v0, ACT_RESTART
  b     desk_key_done
  nop
desk_key_m:
  li    $t0, 'M'
  bne   $s7, $t0, desk_key_n
  nop
  li    $v0, ACT_MAXIMIZE
  b     desk_key_done
  nop
desk_key_n:
  li    $t0, 'N'
  bne   $s7, $t0, desk_key_k
  nop
  li    $v0, ACT_MINIMIZE
  b     desk_key_done
  nop
desk_key_k:
  li    $t0, 'K'
  bne   $s7, $t0, desk_key_o
  nop
  li    $v0, ACT_TASKS
  b     desk_key_done
  nop
desk_key_o:
  li    $t0, 'O'
  bne   $s7, $t0, desk_key_l
  nop
  li    $v0, ACT_SETTINGS
  b     desk_key_done
  nop
desk_key_l:
  li    $t0, 'L'
  bne   $s7, $t0, desk_key_u
  nop
  li    $v0, ACT_IDE
  b     desk_key_done
  nop
desk_key_u:
  li    $t0, 'U'
  bne   $s7, $t0, desk_key_v
  nop
  li    $v0, ACT_LUA
  b     desk_key_done
  nop
desk_key_v:
  li    $t0, 'V'
  bne   $s7, $t0, desk_key_done
  nop
  li    $v0, ACT_TERM_WIN
  b     desk_key_done
  nop
desk_key_consumed:
  move  $v0, $zero
desk_key_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# ------------------------------------------------------------
# Entry points
# ------------------------------------------------------------

# Shell compatibility: leave Terminal and return to the desktop.
command_desktop:
  li    $t0, 1
  sw    $t0, shell_exit_requested
  jr    $ra
  nop

desktop_main:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  # Fresh session: one Program Manager, no menus, everything dirty.
  sw    $zero, win_open
  move  $t0, $zero
desktop_main_clear:
  li    $t1, WIN_MAX
  beq   $t0, $t1, desktop_main_ready
  nop
  sll   $t2, $t0, 2
  la    $t3, win_kind
  addu  $t3, $t3, $t2
  sw    $zero, 0($t3)
  la    $t3, win_min
  addu  $t3, $t3, $t2
  sw    $zero, 0($t3)
  la    $t3, win_max
  addu  $t3, $t3, $t2
  sw    $zero, 0($t3)
  addiu $t0, $t0, 1
  b     desktop_main_clear
  nop
desktop_main_ready:
  li    $t0, -1
  sw    $t0, menu_open
  sw    $t0, menu_item
  sw    $t0, menu_hot
  sw    $t0, menu_sub
  sw    $zero, menu_start
  sw    $zero, drag_mode
  sw    $zero, desk_arg
  sw    $zero, clock_init
  li    $t0, 1
  sw    $t0, desk_run
  sw    $t0, desk_dirty
  sw    $t0, scr_full
  jal   desk_tick_clock
  nop

  la    $a0, esc_mouse_on
  jal   tty_puts
  nop
  la    $a0, desktop_hide_cur
  jal   tty_puts
  nop

  li    $a0, WK_PROGRAMS
  li    $a1, 3
  li    $a2, 4
  li    $a3, 58
  li    $t8, 12
  jal   win_open_kind
  nop
  li    $a0, WK_ABOUT
  li    $a1, 9
  li    $a2, 22
  li    $a3, 54
  li    $t8, 10
  jal   win_open_kind
  nop

desktop_main_loop:
  lw    $t0, desk_dirty
  beq   $t0, $zero, desktop_main_input
  nop
  jal   desk_render
  nop
desktop_main_input:
  jal   tty_has_input
  nop
  bne   $v0, $zero, desktop_main_read
  nop
  jal   desk_tick_clock
  nop
  li    $v0, 32
  li    $a0, 30
  syscall
  b     desktop_main_loop
  nop
desktop_main_read:
  jal   tty_getkey
  nop
  move  $s7, $v0
  li    $t0, KEY_MOUSE
  bne   $s7, $t0, desktop_main_key
  nop
  jal   desk_pointer
  nop
  b     desktop_main_act
  nop
desktop_main_key:
  move  $a0, $s7
  jal   desk_key
  nop
desktop_main_act:
  move  $a0, $v0
  jal   desk_action
  nop
  lw    $t0, desk_run
  bne   $t0, $zero, desktop_main_loop
  nop

  la    $a0, esc_mouse_off
  jal   tty_puts
  nop
  la    $a0, desktop_show_cur
  jal   tty_puts
  nop
  la    $a0, esc_normal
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

# ============================================================
# Windowed desktop applications
#
# Each utility and system report gets a real compositor window
# when launched from the desktop, while the shell commands keep
# their full terminal behaviour untouched.
# ============================================================

# a0 = window id. v0 = interior top row, v1 = interior left col.
wapp_origin:
  addiu $sp, $sp, -12
  sw    $ra, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0
  jal   win_get_row
  nop
  addiu $s7, $v0, 1
  move  $a0, $s6
  jal   win_get_col
  nop
  addiu $v1, $v0, 1
  move  $v0, $s7
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $ra, 8($sp)
  addiu $sp, $sp, 12
  jr    $ra
  nop

# a0 = window id, a1 = signed scroll delta. Clamps to [0, win_max_scroll].
wapp_scroll_by:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  move  $s6, $a1
  jal   win_get_scroll
  nop
  addu  $s7, $v0, $s6
  bgez  $s7, wapp_scroll_clamp_max
  nop
  move  $s7, $zero
wapp_scroll_clamp_max:
  move  $a0, $s5
  jal   win_max_scroll
  nop
  slt   $t0, $v0, $s7
  beq   $t0, $zero, wapp_scroll_apply
  nop
  move  $s7, $v0
wapp_scroll_apply:
  move  $a0, $s5
  move  $a1, $s7
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# a0 = row, a1 = col, a2 = 32-bit value, a3 = attr. Writes "0xXXXXXXXX".
scr_hex32:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  la    $t0, wapp_buf
  li    $t1, '0'
  sb    $t1, 0($t0)
  li    $t1, 'x'
  sb    $t1, 1($t0)
  addiu $t0, $t0, 2
  li    $t2, 28
scr_hex32_loop:
  srlv  $t3, $a2, $t2
  andi  $t3, $t3, 0x0f
  slti  $t4, $t3, 10
  bne   $t4, $zero, scr_hex32_digit
  nop
  addiu $t3, $t3, 55
  b     scr_hex32_store
  nop
scr_hex32_digit:
  addiu $t3, $t3, '0'
scr_hex32_store:
  sb    $t3, 0($t0)
  addiu $t0, $t0, 1
  addiu $t2, $t2, -4
  bgez  $t2, scr_hex32_loop
  nop
  sb    $zero, 0($t0)
  la    $a2, wapp_buf
  jal   scr_text
  nop
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# a0 = row, a1 = col, a2 = signed integer, a3 = attr.
scr_int:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0
  move  $s5, $a1
  move  $s6, $a2
  move  $s7, $a3
  bgez  $s6, scr_int_pos
  nop
  move  $a0, $s4
  move  $a1, $s5
  li    $a2, '-'
  move  $a3, $s7
  jal   scr_put
  nop
  addiu $s5, $s5, 1
  subu  $s6, $zero, $s6
scr_int_pos:
  move  $a0, $s4
  move  $a1, $s5
  move  $a2, $s6
  move  $a3, $s7
  jal   scr_uint
  nop
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# a0 = row, a1 = col, a2 = value (low 16 bits shown in 4-bit groups), a3 = attr.
scr_bin16:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  la    $t0, wapp_buf
  li    $t1, 15
scr_bin16_loop:
  bltz  $t1, scr_bin16_done
  nop
  srlv  $t2, $a2, $t1
  andi  $t2, $t2, 1
  addiu $t2, $t2, '0'
  sb    $t2, 0($t0)
  addiu $t0, $t0, 1
  andi  $t3, $t1, 3
  bne   $t3, $zero, scr_bin16_next
  nop
  beq   $t1, $zero, scr_bin16_next
  nop
  li    $t2, ' '
  sb    $t2, 0($t0)
  addiu $t0, $t0, 1
scr_bin16_next:
  addiu $t1, $t1, -1
  b     scr_bin16_loop
  nop
scr_bin16_done:
  sb    $zero, 0($t0)
  la    $a2, wapp_buf
  jal   scr_text
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

# a0 = row, a1 = col, a2 = total width (incl. []), a3 = used, t8 = max.
scr_bar:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $a0
  move  $s4, $a1
  addiu $s5, $a2, -2           # inner cells
  blez  $s5, scr_bar_done
  nop
  move  $s6, $zero
  blez  $t8, scr_bar_draw
  nop
  mul   $t0, $a3, $s5
  divu  $t0, $t8
  mflo  $s6
  slt   $t1, $s5, $s6
  beq   $t1, $zero, scr_bar_draw
  nop
  move  $s6, $s5
scr_bar_draw:
  move  $a0, $s3
  move  $a1, $s4
  li    $a2, '['
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  move  $s7, $zero
scr_bar_loop:
  beq   $s7, $s5, scr_bar_end
  nop
  move  $a0, $s3
  addu  $a1, $s4, $s7
  addiu $a1, $a1, 1
  slt   $t0, $s7, $s6
  beq   $t0, $zero, scr_bar_empty
  nop
  li    $a2, '#'
  li    $a3, ATTR_ACCENT
  b     scr_bar_plot
  nop
scr_bar_empty:
  li    $a2, '.'
  li    $a3, ATTR_WIN
scr_bar_plot:
  jal   scr_put
  nop
  addiu $s7, $s7, 1
  b     scr_bar_loop
  nop
scr_bar_end:
  move  $a0, $s3
  addu  $a1, $s4, $s5
  addiu $a1, $a1, 1
  li    $a2, ']'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
scr_bar_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = dst, a1 = 0..99. Writes two ASCII digits.
wapp_two_digits:
  li    $t0, 10
  divu  $a1, $t0
  mflo  $t1
  mfhi  $t2
  addiu $t1, $t1, '0'
  addiu $t2, $t2, '0'
  sb    $t1, 0($a0)
  sb    $t2, 1($a0)
  jr    $ra
  nop

# a0 = n. v0 = 1 when n is prime, 0 otherwise.
wapp_is_prime:
  li    $t0, 2
  slt   $t1, $a0, $t0
  bne   $t1, $zero, wapp_is_prime_no
  nop
  li    $t0, 2
wapp_is_prime_loop:
  mul   $t1, $t0, $t0
  slt   $t2, $a0, $t1
  bne   $t2, $zero, wapp_is_prime_yes
  nop
  divu  $a0, $t0
  mfhi  $t3
  beq   $t3, $zero, wapp_is_prime_no
  nop
  addiu $t0, $t0, 1
  b     wapp_is_prime_loop
  nop
wapp_is_prime_yes:
  li    $v0, 1
  jr    $ra
  nop
wapp_is_prime_no:
  move  $v0, $zero
  jr    $ra
  nop

wapp_count_primes:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  lw    $s5, wapp_primes_limit
  li    $s6, 2
  move  $s7, $zero
wapp_count_primes_loop:
  slt   $t0, $s5, $s6
  bne   $t0, $zero, wapp_count_primes_done
  nop
  move  $a0, $s6
  jal   wapp_is_prime
  nop
  addu  $s7, $s7, $v0
  addiu $s6, $s6, 1
  b     wapp_count_primes_loop
  nop
wapp_count_primes_done:
  move  $v0, $s7
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- WK_MEMORY ----
paint_memory:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   wapp_origin
  nop
  addiu $s4, $v0, 1
  addiu $s5, $v1, 1

  # heap limit
  move  $a0, $s4
  move  $a1, $s5
  la    $a2, mem_heap
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  li    $v0, 9
  move  $a0, $zero
  syscall
  move  $a2, $v0
  move  $a0, $s4
  addiu $a1, $s5, 17
  li    $a3, ATTR_ACCENT
  jal   scr_hex32
  nop

  # stack pointer
  addiu $a0, $s4, 1
  move  $a1, $s5
  la    $a2, mem_stack
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 1
  addiu $a1, $s5, 17
  move  $a2, $sp
  li    $a3, ATTR_ACCENT
  jal   scr_hex32
  nop

  # history ring
  addiu $a0, $s4, 2
  move  $a1, $s5
  la    $a2, mem_history
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 17
  li    $a2, 1024
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 17
  addu  $a1, $a1, $v0
  la    $a2, bytes_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  # RAM disk capacity and usage bar
  jal   fs_usage
  nop
  move  $s6, $v1
  li    $t0, FS_MAX_FILES
  li    $t1, FS_FILE_CAP
  mul   $s7, $t0, $t1
  addiu $a0, $s4, 3
  move  $a1, $s5
  la    $a2, mem_disk
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 3
  addiu $a1, $s5, 17
  move  $a2, $s7
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s4, 3
  addiu $a1, $s5, 17
  addu  $a1, $a1, $v0
  la    $a2, bytes_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s4, 5
  move  $a1, $s5
  li    $a2, 32
  move  $a3, $s6
  move  $t8, $s7
  jal   scr_bar
  nop

  addiu $a0, $s4, 7
  move  $a1, $s5
  la    $a2, wapp_btn_refresh
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# ---- WK_DISK ----
paint_disk:
  addiu $sp, $sp, -36
  sw    $ra, 32($sp)
  sw    $s1, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  jal   wapp_origin
  nop
  move  $s3, $v0
  addiu $s4, $v1, 1

  jal   fs_usage
  nop
  move  $s5, $v0               # used files
  move  $s6, $v1               # used bytes

  move  $a0, $s3
  move  $a1, $s4
  la    $a2, df_files
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 8
  move  $a2, $s5
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addu  $s7, $s4, $v0
  addiu $s7, $s7, 8
  move  $a0, $s3
  move  $a1, $s7
  la    $a2, df_of
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s7, 4
  li    $a2, FS_MAX_FILES
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  addiu $a0, $s3, 1
  move  $a1, $s4
  la    $a2, df_bytes
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s3, 1
  addiu $a1, $s4, 8
  move  $a2, $s6
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addu  $s7, $s4, $v0
  addiu $s7, $s7, 8
  move  $a0, $s3
  addiu $a0, $a0, 1
  move  $a1, $s7
  la    $a2, wapp_slash
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  li    $t0, FS_MAX_FILES
  li    $t1, FS_FILE_CAP
  mul   $t8, $t0, $t1
  sw    $t8, 0($sp)
  addiu $a0, $s3, 1
  addiu $a1, $s7, 3
  move  $a2, $t8
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop

  addiu $a0, $s3, 2
  move  $a1, $s4
  li    $a2, 36
  move  $a3, $s6
  lw    $t8, 0($sp)
  jal   scr_bar
  nop

  addiu $a0, $s3, 3
  move  $a1, $s4
  la    $a2, files_header
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop

  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -7
  blez  $s5, paint_disk_done
  nop
  move  $a0, $s2
  jal   win_get_scroll
  nop
  move  $s1, $v0
  move  $s6, $zero             # slot
  move  $s7, $zero             # row
paint_disk_loop:
  li    $t0, FS_MAX_FILES
  beq   $s6, $t0, paint_disk_done
  nop
  slt   $t0, $s7, $s5
  beq   $t0, $zero, paint_disk_done
  nop
  move  $a0, $s6
  jal   fs_slot_used
  nop
  beq   $v0, $zero, paint_disk_next
  nop
  bgtz  $s1, paint_disk_skip
  nop
  move  $a0, $s6
  jal   fs_name_ptr
  nop
  move  $a2, $v0
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 4
  move  $a1, $s4
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s6
  jal   fs_size
  nop
  sw    $v0, 0($sp)
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 4
  addiu $a1, $s4, 21
  move  $a2, $v0
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  addu  $a0, $s3, $s7
  addiu $a0, $a0, 4
  addiu $a1, $s4, 28
  li    $a2, 16
  lw    $a3, 0($sp)
  li    $t8, FS_FILE_CAP
  jal   scr_bar
  nop
  addiu $s7, $s7, 1
  b     paint_disk_next
  nop
paint_disk_skip:
  addiu $s1, $s1, -1
paint_disk_next:
  addiu $s6, $s6, 1
  b     paint_disk_loop
  nop
paint_disk_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $s1, 28($sp)
  lw    $ra, 32($sp)
  addiu $sp, $sp, 36
  jr    $ra
  nop

# ---- WK_ASCII ----
paint_ascii:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s1, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s2, $a0
  jal   wapp_origin
  nop
  move  $s3, $v0
  addiu $s4, $v1, 1
  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -2
  move  $a0, $s2
  jal   win_get_scroll
  nop
  li    $t0, 6
  mul   $s6, $v0, $t0
  addiu $s6, $s6, 32           # first ASCII code on screen
  move  $s7, $zero             # visible row
paint_ascii_row:
  slt   $t0, $s7, $s5
  beq   $t0, $zero, paint_ascii_done
  nop
  li    $s1, 0                 # column entry 0..5
paint_ascii_col:
  li    $t0, 6
  beq   $s1, $t0, paint_ascii_next_row
  nop
  li    $t0, 127
  slt   $t1, $s6, $t0
  beq   $t1, $zero, paint_ascii_done
  nop
  addu  $a0, $s3, $s7
  li    $t0, 8
  mul   $t1, $s1, $t0
  addu  $a1, $s4, $t1
  move  $a2, $s6
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  addu  $a0, $s3, $s7
  li    $t0, 8
  mul   $t1, $s1, $t0
  addu  $a1, $s4, $t1
  addiu $a1, $a1, 4
  move  $a2, $s6
  li    $a3, ATTR_ACCENT
  jal   scr_put
  nop
  addiu $s6, $s6, 1
  addiu $s1, $s1, 1
  b     paint_ascii_col
  nop
paint_ascii_next_row:
  addiu $s7, $s7, 1
  b     paint_ascii_row
  nop
paint_ascii_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $s2, 20($sp)
  lw    $s1, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# ---- WK_DATE ----
paint_date:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  jal   wapp_origin
  nop
  addiu $s2, $v0, 1
  addiu $s3, $v1, 1

  li    $v0, 30
  syscall
  sw    $a0, 0($sp)            # save low epoch ms for uptime
  move  $t8, $a0
  move  $t9, $a1
  move  $a0, $t9
  move  $a1, $t8
  li    $a2, 86400000
  jal   div64
  nop
  move  $s4, $v1               # days since 1970-01-01
  move  $s5, $a3               # ms in day

  # Civil date calculation (matches command_date).
  addiu $t0, $s4, 719468
  li    $t1, 146097
  divu  $t0, $t1
  mflo  $s6                    # era
  mfhi  $s7                    # day of era
  li    $t1, 1460
  divu  $s7, $t1
  mflo  $t2
  li    $t1, 36524
  divu  $s7, $t1
  mflo  $t3
  li    $t1, 146096
  divu  $s7, $t1
  mflo  $t4
  subu  $t5, $s7, $t2
  addu  $t5, $t5, $t3
  subu  $t5, $t5, $t4
  li    $t1, 365
  divu  $t5, $t1
  mflo  $t6                    # year of era
  li    $t1, 365
  mul   $t2, $t6, $t1
  li    $t1, 4
  divu  $t6, $t1
  mflo  $t3
  addu  $t2, $t2, $t3
  li    $t1, 100
  divu  $t6, $t1
  mflo  $t3
  subu  $t2, $t2, $t3
  subu  $t2, $s7, $t2          # day of year
  li    $t1, 5
  mul   $t3, $t2, $t1
  addiu $t3, $t3, 2
  li    $t1, 153
  divu  $t3, $t1
  mflo  $t3
  li    $t1, 153
  mul   $t4, $t3, $t1
  addiu $t4, $t4, 2
  li    $t1, 5
  divu  $t4, $t1
  mflo  $t4
  subu  $t4, $t2, $t4
  addiu $t4, $t4, 1            # day of month
  li    $t1, 10
  slt   $t5, $t3, $t1
  beq   $t5, $zero, paint_date_late_m
  nop
  addiu $t3, $t3, 3
  b     paint_date_yr
  nop
paint_date_late_m:
  addiu $t3, $t3, -9
paint_date_yr:
  li    $t1, 400
  mul   $t5, $s6, $t1
  addu  $t5, $t5, $t6
  li    $t1, 2
  slt   $t6, $t1, $t3
  bne   $t6, $zero, paint_date_fmt
  nop
  addiu $t5, $t5, 1
paint_date_fmt:
  # Format YYYY-MM-DD HH:MM:SS into wapp_buf
  la    $s6, wapp_buf
  li    $t1, 100
  divu  $t5, $t1
  mflo  $t6
  mfhi  $t7
  move  $a0, $s6
  move  $a1, $t6
  jal   wapp_two_digits
  nop
  addiu $a0, $s6, 2
  move  $a1, $t7
  jal   wapp_two_digits
  nop
  li    $t0, '-'
  sb    $t0, 4($s6)
  addiu $a0, $s6, 5
  move  $a1, $t3
  jal   wapp_two_digits
  nop
  li    $t0, '-'
  sb    $t0, 7($s6)
  addiu $a0, $s6, 8
  move  $a1, $t4
  jal   wapp_two_digits
  nop
  li    $t0, ' '
  sb    $t0, 10($s6)
  li    $t0, 3600000
  divu  $s5, $t0
  mflo  $t3
  mfhi  $s5
  li    $t0, 60000
  divu  $s5, $t0
  mflo  $t4
  mfhi  $s5
  li    $t0, 1000
  divu  $s5, $t0
  mflo  $t5
  addiu $a0, $s6, 11
  move  $a1, $t3
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 13($s6)
  addiu $a0, $s6, 14
  move  $a1, $t4
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 16($s6)
  addiu $a0, $s6, 17
  move  $a1, $t5
  jal   wapp_two_digits
  nop
  sb    $zero, 19($s6)

  move  $a0, $s2
  move  $a1, $s3
  la    $a2, date_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 6
  la    $a2, wapp_buf
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 25
  la    $a2, date_utc
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s2, 2
  move  $a1, $s3
  la    $a2, date_days_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s2, 2
  addiu $a1, $s3, 22
  move  $a2, $s4
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  addiu $a0, $s2, 3
  move  $a1, $s3
  la    $a2, uptime_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $t0, 0($sp)
  lw    $t1, boot_time_low
  subu  $a2, $t0, $t1
  addiu $a0, $s2, 3
  addiu $a1, $s3, 9
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s2, 3
  addiu $a1, $s3, 9
  addu  $a1, $a1, $v0
  la    $a2, ms_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s2, 5
  move  $a1, $s3
  la    $a2, wapp_btn_refresh
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# ---- WK_PRIMES ----
paint_primes:
  addiu $sp, $sp, -36
  sw    $ra, 32($sp)
  sw    $s1, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  jal   wapp_origin
  nop
  move  $s3, $v0
  addiu $s4, $v1, 1

  move  $a0, $s3
  move  $a1, $s4
  la    $a2, wapp_btn_m10
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 6
  la    $a2, wapp_btn_p10
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 13
  la    $a2, wapp_primes_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 18
  lw    $a2, wapp_primes_limit
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -4
  move  $a0, $s2
  jal   win_get_scroll
  nop
  li    $t0, 6
  mul   $s1, $v0, $t0           # primes to skip
  lw    $t8, wapp_primes_limit
  sw    $t8, 0($sp)
  li    $s6, 2                  # candidate
  move  $s7, $zero              # emitted index in visible region
paint_primes_loop:
  lw    $t8, 0($sp)
  slt   $t0, $t8, $s6
  bne   $t0, $zero, paint_primes_done
  nop
  move  $a0, $s6
  jal   wapp_is_prime
  nop
  beq   $v0, $zero, paint_primes_next
  nop
  bgtz  $s1, paint_primes_skip
  nop
  li    $t0, 6
  divu  $s7, $t0
  mflo  $t1                     # row
  mfhi  $t2                     # col slot
  slt   $t3, $t1, $s5
  beq   $t3, $zero, paint_primes_done
  nop
  addu  $a0, $s3, $t1
  addiu $a0, $a0, 2
  li    $t0, 7
  mul   $t2, $t2, $t0
  addu  $a1, $s4, $t2
  move  $a2, $s6
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  addiu $s7, $s7, 1
  b     paint_primes_next
  nop
paint_primes_skip:
  addiu $s1, $s1, -1
paint_primes_next:
  addiu $s6, $s6, 1
  b     paint_primes_loop
  nop
paint_primes_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $s1, 28($sp)
  lw    $ra, 32($sp)
  addiu $sp, $sp, 36
  jr    $ra
  nop

# ---- WK_FIB ----
paint_fib:
  addiu $sp, $sp, -36
  sw    $ra, 32($sp)
  sw    $s1, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  move  $s2, $a0
  jal   wapp_origin
  nop
  move  $s3, $v0
  addiu $s4, $v1, 1

  move  $a0, $s3
  move  $a1, $s4
  la    $a2, wapp_btn_m1
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 4
  la    $a2, wapp_btn_p1
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 9
  la    $a2, wapp_fib_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s3
  addiu $a1, $s4, 13
  lw    $a2, wapp_fib_count
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s5, $v0, -4
  move  $a0, $s2
  jal   win_get_scroll
  nop
  sw    $v0, 0($sp)             # start index
  move  $s6, $zero              # current i
  move  $s7, $zero              # fib(i)
  li    $s1, 1                  # fib(i+1)
paint_fib_loop:
  lw    $t0, wapp_fib_count
  beq   $s6, $t0, paint_fib_done
  nop
  lw    $t1, 0($sp)
  slt   $t2, $s6, $t1
  bne   $t2, $zero, paint_fib_advance
  nop
  subu  $t3, $s6, $t1
  slt   $t2, $t3, $s5
  beq   $t2, $zero, paint_fib_done
  nop
  addu  $a0, $s3, $t3
  addiu $a0, $a0, 2
  move  $a1, $s4
  move  $a2, $s6
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  lw    $t1, 0($sp)
  subu  $t3, $s6, $t1
  addu  $a0, $s3, $t3
  addiu $a0, $a0, 2
  addiu $a1, $s4, 3
  la    $a2, wapp_colon
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $t1, 0($sp)
  subu  $t3, $s6, $t1
  addu  $a0, $s3, $t3
  addiu $a0, $a0, 2
  addiu $a1, $s4, 6
  move  $a2, $s7
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
paint_fib_advance:
  addu  $t0, $s7, $s1
  move  $s7, $s1
  move  $s1, $t0
  addiu $s6, $s6, 1
  b     paint_fib_loop
  nop
paint_fib_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $s1, 28($sp)
  lw    $ra, 32($sp)
  addiu $sp, $sp, 36
  jr    $ra
  nop

# ---- WK_BANNER ----
paint_banner:
  addiu $sp, $sp, -32
  sw    $ra, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  jal   wapp_origin
  nop
  addiu $s2, $v0, 1
  addiu $s3, $v1, 1

  move  $s4, $zero              # glyph row 0..4
paint_banner_row:
  li    $t0, 5
  beq   $s4, $t0, paint_banner_footer
  nop
  la    $s5, wapp_banner_text
  move  $s6, $zero              # char index
paint_banner_char:
  lbu   $a0, 0($s5)
  beq   $a0, $zero, paint_banner_next_row
  nop
  li    $t0, 9
  beq   $s6, $t0, paint_banner_next_row
  nop
  jal   banner_glyph
  nop
  li    $t0, 5
  mul   $t0, $v0, $t0
  la    $t1, banner_font
  addu  $t1, $t1, $t0
  addu  $t1, $t1, $s4
  lbu   $s7, 0($t1)
  li    $t2, 4                  # bit 4..0
paint_banner_bit:
  bltz  $t2, paint_banner_next_char
  nop
  srlv  $t3, $s7, $t2
  andi  $t3, $t3, 1
  beq   $t3, $zero, paint_banner_bit_next
  nop
  addu  $a0, $s2, $s4
  li    $t4, 6
  mul   $t4, $s6, $t4
  addu  $a1, $s3, $t4
  li    $t4, 4
  subu  $t4, $t4, $t2
  addu  $a1, $a1, $t4
  li    $a2, '#'
  li    $a3, ATTR_ACCENT
  sw    $t2, 0($sp)
  jal   scr_put
  nop
  lw    $t2, 0($sp)
paint_banner_bit_next:
  addiu $t2, $t2, -1
  b     paint_banner_bit
  nop
paint_banner_next_char:
  addiu $s5, $s5, 1
  addiu $s6, $s6, 1
  b     paint_banner_char
  nop
paint_banner_next_row:
  addiu $s4, $s4, 1
  b     paint_banner_row
  nop
paint_banner_footer:
  addiu $a0, $s2, 6
  move  $a1, $s3
  la    $a2, wapp_banner_hint
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $ra, 28($sp)
  addiu $sp, $sp, 32
  jr    $ra
  nop

# ---- WK_BENCH ----
wapp_bench_run:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $t8, $zero
  b     wapp_bench_probe
  addiu $t8, $t8, 1
wapp_bench_probe:
  li    $v0, 30
  syscall
  move  $s3, $a0
  move  $s4, $zero
wapp_bench_loop:
  addu  $t4, $t4, $zero
  addu  $t5, $t5, $zero
  addu  $t6, $t6, $zero
  addu  $t7, $t7, $zero
  addu  $t4, $t4, $zero
  addu  $t5, $t5, $zero
  addu  $t6, $t6, $zero
  addu  $t7, $t7, $zero
  addu  $t4, $t4, $zero
  addu  $t5, $t5, $zero
  addu  $t6, $t6, $zero
  addu  $t7, $t7, $zero
  addu  $t4, $t4, $zero
  addu  $t5, $t5, $zero
  addu  $t6, $t6, $zero
  addu  $t7, $t7, $zero
  addiu $s4, $s4, 1
  li    $v0, 30
  syscall
  subu  $s5, $a0, $s3
  sltiu $t0, $s5, 250
  bne   $t0, $zero, wapp_bench_loop
  nop
  addiu $t0, $t8, 22
  multu $s4, $t0
  mflo  $s6
  li    $t0, 1000
  multu $s6, $t0
  mfhi  $a0
  mflo  $a1
  move  $a2, $s5
  jal   div64
  nop
  sw    $v1, wapp_bench_ips
  sw    $s5, wapp_bench_ms
  sw    $s6, wapp_bench_inst
  li    $t0, 1
  sw    $t0, wapp_bench_ran
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

paint_bench:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   wapp_origin
  nop
  addiu $s4, $v0, 1
  addiu $s5, $v1, 1

  move  $a0, $s4
  move  $a1, $s5
  la    $a2, bench_result_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s4
  addiu $a1, $s5, 11
  lw    $a2, wapp_bench_ips
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  move  $a0, $s4
  addiu $a1, $s5, 11
  addu  $a1, $a1, $v0
  la    $a2, bench_ips_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s4, 2
  move  $a1, $s5
  la    $a2, bench_sample_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 8
  lw    $a2, wapp_bench_ms
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addu  $s6, $s5, $v0
  addiu $s6, $s6, 8
  addiu $a0, $s4, 2
  move  $a1, $s6
  la    $a2, bench_ms_middle
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s6, 5
  lw    $a2, wapp_bench_inst
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s6, 5
  addu  $a1, $a1, $v0
  la    $a2, bench_instructions_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s4, 5
  move  $a1, $s5
  la    $a2, wapp_btn_run
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# ---- WK_LIFE ----
wapp_life_ensure:
  lw    $t0, wapp_life_seeded
  bne   $t0, $zero, wapp_life_ensure_done
  nop
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   wapp_life_seed
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
wapp_life_ensure_done:
  jr    $ra
  nop

wapp_life_seed:
  la    $t8, life_front
  move  $t9, $zero
wapp_life_seed_loop:
  li    $t0, LIFE_CELLS
  beq   $t9, $t0, wapp_life_seed_done
  nop
  li    $a1, 100
  move  $a0, $zero
  li    $v0, 42
  syscall
  li    $t0, 32
  slt   $t1, $a0, $t0
  addu  $t2, $t8, $t9
  sb    $t1, 0($t2)
  addiu $t9, $t9, 1
  b     wapp_life_seed_loop
  nop
wapp_life_seed_done:
  sw    $zero, wapp_life_gen
  li    $t0, 1
  sw    $t0, wapp_life_seeded
  jr    $ra
  nop

wapp_life_clear:
  la    $t0, life_front
  li    $t1, LIFE_CELLS
wapp_life_clear_loop:
  blez  $t1, wapp_life_clear_done
  nop
  sb    $zero, 0($t0)
  addiu $t0, $t0, 1
  addiu $t1, $t1, -1
  b     wapp_life_clear_loop
  nop
wapp_life_clear_done:
  sw    $zero, wapp_life_gen
  li    $t0, 1
  sw    $t0, wapp_life_seeded
  jr    $ra
  nop

paint_life:
  addiu $sp, $sp, -28
  sw    $ra, 24($sp)
  sw    $s2, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  jal   wapp_origin
  nop
  move  $s2, $v0
  move  $s3, $v1

  move  $a0, $s2
  addiu $a1, $s3, 1
  la    $a2, wapp_btn_step
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 8
  la    $a2, wapp_btn_seed
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 15
  la    $a2, wapp_btn_clear
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 24
  la    $a2, wapp_gen_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 28
  lw    $a2, wapp_life_gen
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  move  $s4, $zero              # live count
  move  $s5, $zero              # row 0..15
paint_life_row:
  li    $t0, LIFE_ROWS
  beq   $s5, $t0, paint_life_footer
  nop
  move  $s6, $zero              # col 0..39
paint_life_col:
  li    $t0, LIFE_COLS
  beq   $s6, $t0, paint_life_next_row
  nop
  li    $t0, LIFE_COLS
  mul   $t0, $s5, $t0
  addu  $t0, $t0, $s6
  la    $t1, life_front
  addu  $t1, $t1, $t0
  lbu   $t2, 0($t1)
  addu  $s4, $s4, $t2
  addu  $a0, $s2, $s5
  addiu $a0, $a0, 1
  addu  $a1, $s3, $s6
  addiu $a1, $a1, 2
  beq   $t2, $zero, paint_life_dead
  nop
  li    $a2, '#'
  li    $a3, ATTR_ACCENT
  b     paint_life_plot
  nop
paint_life_dead:
  li    $a2, '.'
  li    $a3, ATTR_WIN
paint_life_plot:
  jal   scr_put
  nop
  addiu $s6, $s6, 1
  b     paint_life_col
  nop
paint_life_next_row:
  addiu $s5, $s5, 1
  b     paint_life_row
  nop
paint_life_footer:
  move  $a0, $s2
  addiu $a1, $s3, 33
  la    $a2, wapp_live_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s2
  addiu $a1, $s3, 38
  move  $a2, $s4
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s2, 17
  addiu $a1, $s3, 2
  la    $a2, wapp_life_hint
  li    $a3, ATTR_WIN
  jal   scr_text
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

# ---- WK_GUESS ----
wapp_guess_ensure:
  lw    $t0, wapp_guess_active
  bne   $t0, $zero, wapp_guess_ensure_done
  nop
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   wapp_guess_new
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
wapp_guess_ensure_done:
  jr    $ra
  nop

wapp_guess_new:
  li    $a1, 100
  move  $a0, $zero
  li    $v0, 42
  syscall
  addiu $t0, $a0, 1
  sw    $t0, wapp_guess_secret
  sw    $zero, wapp_guess_tries
  sw    $zero, wapp_guess_input
  sw    $zero, wapp_guess_has_in
  sw    $zero, wapp_guess_state
  li    $t0, 1
  sw    $t0, wapp_guess_active
  jr    $ra
  nop

wapp_guess_submit:
  lw    $t0, wapp_guess_state
  li    $t1, 3
  beq   $t0, $t1, wapp_guess_submit_done
  nop
  li    $t1, 4
  beq   $t0, $t1, wapp_guess_submit_done
  nop
  lw    $t0, wapp_guess_has_in
  beq   $t0, $zero, wapp_guess_submit_done
  nop
  lw    $t1, wapp_guess_input
  lw    $t2, wapp_guess_secret
  lw    $t3, wapp_guess_tries
  addiu $t3, $t3, 1
  sw    $t3, wapp_guess_tries
  sw    $zero, wapp_guess_input
  sw    $zero, wapp_guess_has_in
  beq   $t1, $t2, wapp_guess_win
  nop
  li    $t4, 7
  slt   $t5, $t3, $t4
  beq   $t5, $zero, wapp_guess_lose
  nop
  slt   $t5, $t1, $t2
  beq   $t5, $zero, wapp_guess_lo
  nop
  li    $t0, 1
  sw    $t0, wapp_guess_state
  b     wapp_guess_submit_done
  nop
wapp_guess_lo:
  li    $t0, 2
  sw    $t0, wapp_guess_state
  b     wapp_guess_submit_done
  nop
wapp_guess_win:
  li    $t0, 3
  sw    $t0, wapp_guess_state
  b     wapp_guess_submit_done
  nop
wapp_guess_lose:
  li    $t0, 4
  sw    $t0, wapp_guess_state
wapp_guess_submit_done:
  jr    $ra
  nop

paint_guess:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s4, 8($sp)
  sw    $s5, 4($sp)
  sw    $s6, 0($sp)
  jal   wapp_origin
  nop
  addiu $s4, $v0, 1
  addiu $s5, $v1, 1

  move  $a0, $s4
  move  $a1, $s5
  la    $a2, guess_intro
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s4, 2
  move  $a1, $s5
  la    $a2, guess_prompt
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $t0, wapp_guess_has_in
  beq   $t0, $zero, paint_guess_tries
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 8
  lw    $a2, wapp_guess_input
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
paint_guess_tries:
  addiu $a0, $s4, 2
  addiu $a1, $s5, 22
  lw    $a2, wapp_guess_tries
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 23
  la    $a2, wapp_tries_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  lw    $s6, wapp_guess_state
  li    $t0, 1
  bne   $s6, $t0, paint_guess_s2
  nop
  addiu $a0, $s4, 4
  move  $a1, $s5
  la    $a2, guess_higher
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  b     paint_guess_btns
  nop
paint_guess_s2:
  li    $t0, 2
  bne   $s6, $t0, paint_guess_s3
  nop
  addiu $a0, $s4, 4
  move  $a1, $s5
  la    $a2, guess_lower
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  b     paint_guess_btns
  nop
paint_guess_s3:
  li    $t0, 3
  bne   $s6, $t0, paint_guess_s4
  nop
  addiu $a0, $s4, 4
  move  $a1, $s5
  la    $a2, guess_won
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  addiu $a0, $s4, 4
  addiu $a1, $s5, 13
  lw    $a2, wapp_guess_tries
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  b     paint_guess_btns
  nop
paint_guess_s4:
  li    $t0, 4
  bne   $s6, $t0, paint_guess_btns
  nop
  addiu $a0, $s4, 4
  move  $a1, $s5
  la    $a2, guess_lost
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  addiu $a0, $s4, 4
  addiu $a1, $s5, 30
  lw    $a2, wapp_guess_secret
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

paint_guess_btns:
  addiu $a0, $s4, 6
  move  $a1, $s5
  la    $a2, wapp_btn_guess
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s4, 6
  addiu $a1, $s5, 9
  la    $a2, wapp_btn_new
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s6, 0($sp)
  lw    $s5, 4($sp)
  lw    $s4, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- WK_CALC (calculator + live base converter) ----
wapp_calc_clear:
  sw    $zero, wapp_calc_a
  sw    $zero, wapp_calc_b
  sw    $zero, wapp_calc_op
  sw    $zero, wapp_calc_res
  sw    $zero, wapp_calc_err
  sw    $zero, wapp_calc_done
  sw    $zero, wapp_calc_has_b
  sw    $zero, wapp_calc_neg
  jr    $ra
  nop

wapp_calc_eval:
  lw    $t0, wapp_calc_a
  lw    $t1, wapp_calc_b
  lw    $t2, wapp_calc_op
  beq   $t2, $zero, wapp_calc_eval_done
  nop
  sw    $zero, wapp_calc_err
  li    $t3, '+'
  beq   $t2, $t3, wapp_calc_add
  nop
  li    $t3, '-'
  beq   $t2, $t3, wapp_calc_sub
  nop
  li    $t3, '*'
  beq   $t2, $t3, wapp_calc_mul
  nop
  li    $t3, '/'
  beq   $t2, $t3, wapp_calc_div
  nop
  li    $t3, '%'
  beq   $t2, $t3, wapp_calc_mod
  nop
  li    $t3, '&'
  beq   $t2, $t3, wapp_calc_and
  nop
  li    $t3, '|'
  beq   $t2, $t3, wapp_calc_or
  nop
  li    $t3, '^'
  beq   $t2, $t3, wapp_calc_xor
  nop
  li    $t3, '<'
  beq   $t2, $t3, wapp_calc_shl
  nop
  li    $t3, '>'
  beq   $t2, $t3, wapp_calc_shr
  nop
  b     wapp_calc_eval_done
  nop
wapp_calc_add:
  addu  $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_sub:
  subu  $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_mul:
  mul   $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_div:
  beq   $t1, $zero, wapp_calc_div0
  nop
  div   $t0, $t1
  mflo  $t4
  b     wapp_calc_store
  nop
wapp_calc_mod:
  beq   $t1, $zero, wapp_calc_div0
  nop
  div   $t0, $t1
  mfhi  $t4
  b     wapp_calc_store
  nop
wapp_calc_and:
  and   $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_or:
  or    $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_xor:
  xor   $t4, $t0, $t1
  b     wapp_calc_store
  nop
wapp_calc_shl:
  andi  $t5, $t1, 31
  sllv  $t4, $t0, $t5
  b     wapp_calc_store
  nop
wapp_calc_shr:
  andi  $t5, $t1, 31
  srav  $t4, $t0, $t5
wapp_calc_store:
  sw    $t4, wapp_calc_res
  sw    $t4, wapp_calc_a
  sw    $zero, wapp_calc_b
  sw    $zero, wapp_calc_op
  sw    $zero, wapp_calc_has_b
  li    $t5, 1
  sw    $t5, wapp_calc_done
  b     wapp_calc_eval_done
  nop
wapp_calc_div0:
  li    $t5, 1
  sw    $t5, wapp_calc_err
  sw    $zero, wapp_calc_op
  sw    $zero, wapp_calc_has_b
  sw    $t5, wapp_calc_done
wapp_calc_eval_done:
  jr    $ra
  nop

# a0 = key char. v0 = 1 if consumed, 0 otherwise.
wapp_calc_input:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
  li    $t0, 'c'
  beq   $s7, $t0, wapp_calc_in_clr
  nop
  li    $t0, 'C'
  bne   $s7, $t0, wapp_calc_in_bksp
  nop
wapp_calc_in_clr:
  jal   wapp_calc_clear
  nop
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_in_bksp:
  li    $t0, 8
  beq   $s7, $t0, wapp_calc_do_bksp
  nop
  li    $t0, 127
  bne   $s7, $t0, wapp_calc_in_eq
  nop
wapp_calc_do_bksp:
  sw    $zero, wapp_calc_err
  lw    $t0, wapp_calc_op
  bne   $t0, $zero, wapp_calc_bksp_b
  nop
  lw    $t1, wapp_calc_a
  li    $t2, 10
  div   $t1, $t2
  mflo  $t1
  sw    $t1, wapp_calc_a
  sw    $t1, wapp_calc_res
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_bksp_b:
  lw    $t1, wapp_calc_b
  li    $t2, 10
  div   $t1, $t2
  mflo  $t1
  sw    $t1, wapp_calc_b
  sw    $t1, wapp_calc_res
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_in_eq:
  li    $t0, '='
  beq   $s7, $t0, wapp_calc_do_eq
  nop
  li    $t0, 13
  beq   $s7, $t0, wapp_calc_do_eq
  nop
  li    $t0, 10
  bne   $s7, $t0, wapp_calc_in_digit
  nop
wapp_calc_do_eq:
  jal   wapp_calc_eval
  nop
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_in_digit:
  li    $t0, '0'
  slt   $t1, $s7, $t0
  bne   $t1, $zero, wapp_calc_in_op
  nop
  li    $t0, ':'
  slt   $t1, $s7, $t0
  beq   $t1, $zero, wapp_calc_in_op
  nop
  addiu $t2, $s7, -48
  lw    $t0, wapp_calc_op
  bne   $t0, $zero, wapp_calc_dig_b
  nop
  lw    $t3, wapp_calc_done
  beq   $t3, $zero, wapp_calc_dig_a
  nop
  sw    $zero, wapp_calc_a
  sw    $zero, wapp_calc_done
  sw    $zero, wapp_calc_err
wapp_calc_dig_a:
  lw    $t1, wapp_calc_a
  li    $t3, 10
  mul   $t1, $t1, $t3
  addu  $t1, $t1, $t2
  sw    $t1, wapp_calc_a
  sw    $t1, wapp_calc_res
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_dig_b:
  lw    $t1, wapp_calc_b
  li    $t3, 10
  mul   $t1, $t1, $t3
  addu  $t1, $t1, $t2
  sw    $t1, wapp_calc_b
  sw    $t1, wapp_calc_res
  li    $t3, 1
  sw    $t3, wapp_calc_has_b
  li    $v0, 1
  b     wapp_calc_in_done
  nop
wapp_calc_in_op:
  li    $t0, '+'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '-'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '*'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '/'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '%'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '&'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '|'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '^'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '<'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  li    $t0, '>'
  beq   $s7, $t0, wapp_calc_do_op
  nop
  move  $v0, $zero
  b     wapp_calc_in_done
  nop
wapp_calc_do_op:
  lw    $t0, wapp_calc_op
  beq   $t0, $zero, wapp_calc_set_op
  nop
  # Only chain-evaluate if user entered at least one digit of B.
  lw    $t1, wapp_calc_has_b
  beq   $t1, $zero, wapp_calc_set_op
  nop
  jal   wapp_calc_eval
  nop
wapp_calc_set_op:
  sw    $zero, wapp_calc_err
  sw    $zero, wapp_calc_done
  sw    $zero, wapp_calc_has_b
  sw    $zero, wapp_calc_b
  sw    $s7, wapp_calc_op
  li    $v0, 1
wapp_calc_in_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

paint_calc:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s4, 8($sp)
  sw    $s5, 4($sp)
  sw    $s6, 0($sp)
  jal   wapp_origin
  nop
  addiu $s4, $v0, 1
  addiu $s5, $v1, 1

  # DEC / HEX / BIN live display
  move  $a0, $s4
  move  $a1, $s5
  la    $a2, base_decimal
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  lw    $t0, wapp_calc_err
  beq   $t0, $zero, paint_calc_dec
  nop
  move  $a0, $s4
  addiu $a1, $s5, 10
  la    $a2, wapp_err_div0
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  b     paint_calc_hex
  nop
paint_calc_dec:
  move  $a0, $s4
  addiu $a1, $s5, 10
  lw    $a2, wapp_calc_res
  li    $a3, ATTR_ACCENT
  jal   scr_int
  nop
paint_calc_hex:
  addiu $a0, $s4, 1
  move  $a1, $s5
  la    $a2, base_hex
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 1
  addiu $a1, $s5, 10
  lw    $a2, wapp_calc_res
  li    $a3, ATTR_WIN
  jal   scr_hex32
  nop
  addiu $a0, $s4, 2
  move  $a1, $s5
  la    $a2, base_binary
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 10
  lw    $a2, wapp_calc_res
  li    $a3, ATTR_WIN
  jal   scr_bin16
  nop

  # Pending expression indicator
  lw    $t0, wapp_calc_op
  beq   $t0, $zero, paint_calc_pad
  nop
  addiu $a0, $s4, 4
  move  $a1, $s5
  lw    $a2, wapp_calc_a
  li    $a3, ATTR_WIN
  jal   scr_int
  nop
  addiu $a0, $s4, 4
  addiu $a1, $s5, 12
  lw    $a2, wapp_calc_op
  li    $a3, ATTR_ACCENT
  jal   scr_put
  nop
  addiu $a0, $s4, 4
  addiu $a1, $s5, 14
  lw    $a2, wapp_calc_b
  li    $a3, ATTR_WIN
  jal   scr_int
  nop

paint_calc_pad:
  addiu $a0, $s4, 6
  move  $a1, $s5
  la    $a2, wapp_calc_row0
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s4, 7
  move  $a1, $s5
  la    $a2, wapp_calc_row1
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s4, 8
  move  $a1, $s5
  la    $a2, wapp_calc_row2
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s4, 9
  move  $a1, $s5
  la    $a2, wapp_calc_row3
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s6, 0($sp)
  lw    $s5, 4($sp)
  lw    $s4, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ---- Mouse hit handler for windowed apps ----
# a0 = win_id, a1 = mouse_row, a2 = mouse_col. v0 = action (always 0).
wapp_hit:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s3, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s3, $a0
  move  $s4, $a1
  move  $s5, $a2
  jal   win_get_kind
  nop
  move  $s6, $v0
  move  $a0, $s3
  jal   wapp_origin
  nop
  subu  $s4, $s4, $v0           # interior row (0-based)
  subu  $s5, $s5, $v1           # interior col (0-based)

  li    $t0, WK_DATE
  bne   $s6, $t0, wapp_hit_bench
  nop
  # [ Refresh ] at row 6, cols 1..11
  li    $t0, 6
  bne   $s4, $t0, wapp_hit_done
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_bench:
  li    $t0, WK_BENCH
  bne   $s6, $t0, wapp_hit_memory
  nop
  li    $t0, 6
  bne   $s4, $t0, wapp_hit_done
  nop
  jal   wapp_bench_run
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_memory:
  li    $t0, WK_MEMORY
  bne   $s6, $t0, wapp_hit_primes
  nop
  li    $t0, 8
  bne   $s4, $t0, wapp_hit_done
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_primes:
  li    $t0, WK_PRIMES
  bne   $s6, $t0, wapp_hit_fib
  nop
  bne   $s4, $zero, wapp_hit_done
  nop
  li    $t0, 6
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_primes_p10
  nop
  lw    $t2, wapp_primes_limit
  addiu $t2, $t2, -10
  li    $t3, 10
  slt   $t4, $t2, $t3
  beq   $t4, $zero, wapp_hit_primes_store
  nop
  move  $t2, $t3
  b     wapp_hit_primes_store
  nop
wapp_hit_primes_p10:
  li    $t0, 13
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_done
  nop
  lw    $t2, wapp_primes_limit
  addiu $t2, $t2, 10
  li    $t3, 500
  slt   $t4, $t3, $t2
  beq   $t4, $zero, wapp_hit_primes_store
  nop
  move  $t2, $t3
wapp_hit_primes_store:
  sw    $t2, wapp_primes_limit
  move  $a0, $s3
  move  $a1, $zero
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_fib:
  li    $t0, WK_FIB
  bne   $s6, $t0, wapp_hit_life
  nop
  bne   $s4, $zero, wapp_hit_done
  nop
  li    $t0, 4
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_fib_p1
  nop
  lw    $t2, wapp_fib_count
  addiu $t2, $t2, -1
  li    $t3, 1
  slt   $t4, $t2, $t3
  beq   $t4, $zero, wapp_hit_fib_store
  nop
  move  $t2, $t3
  b     wapp_hit_fib_store
  nop
wapp_hit_fib_p1:
  li    $t0, 9
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_done
  nop
  lw    $t2, wapp_fib_count
  addiu $t2, $t2, 1
  li    $t3, 47
  slt   $t4, $t3, $t2
  beq   $t4, $zero, wapp_hit_fib_store
  nop
  move  $t2, $t3
wapp_hit_fib_store:
  sw    $t2, wapp_fib_count
  move  $a0, $s3
  move  $a1, $zero
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_life:
  li    $t0, WK_LIFE
  bne   $s6, $t0, wapp_hit_guess
  nop
  bne   $s4, $zero, wapp_hit_life_cell
  nop
  li    $t0, 7
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_life_seed
  nop
  jal   life_advance
  nop
  lw    $t0, wapp_life_gen
  addiu $t0, $t0, 1
  sw    $t0, wapp_life_gen
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_life_seed:
  li    $t0, 14
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_life_clear
  nop
  jal   wapp_life_seed
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_life_clear:
  li    $t0, 22
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_done
  nop
  jal   wapp_life_clear
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_life_cell:
  addiu $t0, $s4, -1
  bltz  $t0, wapp_hit_done
  nop
  li    $t1, LIFE_ROWS
  slt   $t2, $t0, $t1
  beq   $t2, $zero, wapp_hit_done
  nop
  addiu $t3, $s5, -2
  bltz  $t3, wapp_hit_done
  nop
  li    $t1, LIFE_COLS
  slt   $t2, $t3, $t1
  beq   $t2, $zero, wapp_hit_done
  nop
  li    $t1, LIFE_COLS
  mul   $t0, $t0, $t1
  addu  $t0, $t0, $t3
  la    $t1, life_front
  addu  $t1, $t1, $t0
  lbu   $t2, 0($t1)
  xori  $t2, $t2, 1
  sb    $t2, 0($t1)
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_guess:
  li    $t0, WK_GUESS
  bne   $s6, $t0, wapp_hit_calc
  nop
  li    $t0, 7
  bne   $s4, $t0, wapp_hit_done
  nop
  li    $t0, 9
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_guess_new
  nop
  jal   wapp_guess_submit
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_guess_new:
  li    $t0, 16
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_hit_done
  nop
  jal   wapp_guess_new
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_calc:
  li    $t0, WK_CALC
  bne   $s6, $t0, wapp_hit_tasks
  nop
  addiu $t0, $s4, -7
  bltz  $t0, wapp_hit_done
  nop
  li    $t1, 4
  slt   $t2, $t0, $t1
  beq   $t2, $zero, wapp_hit_done
  nop
  addiu $t3, $s5, -1
  bltz  $t3, wapp_hit_done
  nop
  li    $t1, 15
  slt   $t2, $t3, $t1
  beq   $t2, $zero, wapp_hit_done
  nop
  li    $t1, 3
  divu  $t3, $t1
  mflo  $t3
  li    $t1, 5
  mul   $t0, $t0, $t1
  addu  $t0, $t0, $t3
  la    $t1, wapp_calc_keys
  addu  $t1, $t1, $t0
  lbu   $a0, 0($t1)
  jal   wapp_calc_input
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_tasks:
  li    $t0, WK_TASKS
  bne   $s6, $t0, wapp_hit_settings
  nop
  # Clickable window rows start at interior row 2 (0-based).
  addiu $t0, $s4, -2
  bltz  $t0, wapp_hit_tasks_btns
  nop
  lw    $t1, win_open
  slt   $t2, $t0, $t1
  beq   $t2, $zero, wapp_hit_tasks_btns
  nop
  sw    $t0, os_tasks_sel
  # Clicking [End] area at right end (cols >= 48) closes that window.
  li    $t3, 48
  slt   $t4, $s5, $t3
  bne   $t4, $zero, wapp_hit_tasks_focus
  nop
  move  $a0, $t0
  jal   win_at
  nop
  move  $a0, $v0
  jal   win_close
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_tasks_focus:
  move  $a0, $t0
  jal   win_at
  nop
  sll   $t1, $v0, 2
  la    $t2, win_min
  addu  $t2, $t2, $t1
  sw    $zero, 0($t2)
  move  $a0, $v0
  jal   win_raise
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_tasks_btns:
  li    $t0, 12
  bne   $s4, $t0, wapp_hit_done
  nop
  li    $t1, 8
  slt   $t2, $s5, $t1
  beq   $t2, $zero, wapp_hit_tasks_casc
  nop
  jal   desk_tile
  nop
  b     wapp_hit_done
  nop
wapp_hit_tasks_casc:
  li    $t1, 18
  slt   $t2, $s5, $t1
  beq   $t2, $zero, wapp_hit_tasks_close
  nop
  jal   desk_cascade
  nop
  b     wapp_hit_done
  nop
wapp_hit_tasks_close:
  li    $t1, 31
  slt   $t2, $s5, $t1
  beq   $t2, $zero, wapp_hit_done
  nop
  li    $a0, ACT_CLOSE_ALL
  jal   desk_action
  nop
  b     wapp_hit_done
  nop

wapp_hit_settings:
  li    $t0, WK_SETTINGS
  bne   $s6, $t0, wapp_hit_terminal
  nop
  # Theme row = interior row 2
  li    $t0, 2
  bne   $s4, $t0, wapp_hit_set_wall
  nop
  addiu $t1, $s5, -1
  bltz  $t1, wapp_hit_done
  nop
  li    $t2, 8
  divu  $t1, $t2
  mflo  $t1
  li    $t2, 5
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_hit_done
  nop
  move  $a0, $t1
  jal   desk_apply_theme
  nop
  b     wapp_hit_done
  nop
wapp_hit_set_wall:
  # Wallpaper row = interior row 5
  li    $t0, 5
  bne   $s4, $t0, wapp_hit_set_clk
  nop
  addiu $t1, $s5, -1
  bltz  $t1, wapp_hit_done
  nop
  li    $t2, 6
  divu  $t1, $t2
  mflo  $t1
  li    $t2, 5
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_hit_done
  nop
  la    $t2, os_wl_chars
  addu  $t2, $t2, $t1
  lbu   $t3, 0($t2)
  sw    $t3, desk_wallpaper
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop
wapp_hit_set_clk:
  # Clock format row = interior row 8
  li    $t0, 8
  bne   $s4, $t0, wapp_hit_done
  nop
  addiu $t1, $s5, -1
  bltz  $t1, wapp_hit_done
  nop
  li    $t2, 8
  divu  $t1, $t2
  mflo  $t1
  li    $t2, 3
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_hit_done
  nop
  sw    $t1, clock_mode
  sw    $zero, clock_init
  jal   desk_tick_clock
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wapp_hit_done
  nop

wapp_hit_terminal:
  li    $t0, WK_TERMINAL
  bne   $s6, $t0, wapp_hit_done
  nop
  move  $a0, $s3
  move  $a1, $s4
  move  $a2, $s5
  jal   wterm_hit
  nop
  b     wapp_hit_done
  nop

wapp_hit_done:
  move  $v0, $zero
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $s3, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# ---- Keyboard handler for focused windowed apps ----
# a0 = key. v0 = 1 if consumed by the focused window, 0 otherwise.
wapp_key:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  jal   win_focused
  nop
  bltz  $v0, wapp_key_none
  nop
  move  $s6, $v0
  move  $a0, $s6
  jal   win_get_kind
  nop
  move  $s7, $v0

  # WK_TERMINAL owns all typing, Up/Down (command history), PgUp/PgDn, Enter, BS.
  li    $t0, WK_TERMINAL
  bne   $s7, $t0, wapp_key_scroll_up
  nop
  move  $a0, $s6
  move  $a1, $s5
  jal   wterm_key
  nop
  b     wapp_key_done
  nop

wapp_key_scroll_up:
  # Up/Down scroll for scrollable windows
  li    $t0, KEY_UP
  bne   $s5, $t0, wapp_key_down
  nop
  move  $a0, $s6
  li    $a1, -1
  jal   wapp_scroll_by
  nop
  li    $v0, 1
  b     wapp_key_done
  nop
wapp_key_down:
  li    $t0, KEY_DOWN
  bne   $s5, $t0, wapp_key_calc
  nop
  move  $a0, $s6
  li    $a1, 1
  jal   wapp_scroll_by
  nop
  li    $v0, 1
  b     wapp_key_done
  nop

wapp_key_calc:
  li    $t0, WK_CALC
  bne   $s7, $t0, wapp_key_banner
  nop
  move  $a0, $s5
  jal   wapp_calc_input
  nop
  beq   $v0, $zero, wapp_key_none
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop

wapp_key_banner:
  li    $t0, WK_BANNER
  bne   $s7, $t0, wapp_key_guess
  nop
  li    $t0, 8
  beq   $s5, $t0, wapp_key_banner_bs
  nop
  li    $t0, 127
  bne   $s5, $t0, wapp_key_banner_ch
  nop
wapp_key_banner_bs:
  lw    $t1, wapp_banner_len
  blez  $t1, wapp_key_banner_ok
  nop
  addiu $t1, $t1, -1
  sw    $t1, wapp_banner_len
  la    $t2, wapp_banner_text
  addu  $t2, $t2, $t1
  sb    $zero, 0($t2)
wapp_key_banner_ok:
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop
wapp_key_banner_ch:
  li    $t0, ' '
  beq   $s5, $t0, wapp_key_banner_add
  nop
  li    $t0, '0'
  slt   $t1, $s5, $t0
  bne   $t1, $zero, wapp_key_none
  nop
  li    $t0, ':'
  slt   $t1, $s5, $t0
  bne   $t1, $zero, wapp_key_banner_add
  nop
  move  $a0, $s5
  jal   char_upper
  nop
  li    $t0, 'A'
  slt   $t1, $v0, $t0
  bne   $t1, $zero, wapp_key_none
  nop
  li    $t0, '['
  slt   $t1, $v0, $t0
  beq   $t1, $zero, wapp_key_none
  nop
wapp_key_banner_add:
  lw    $t1, wapp_banner_len
  li    $t2, 9
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_key_banner_ok
  nop
  la    $t2, wapp_banner_text
  addu  $t2, $t2, $t1
  sb    $s5, 0($t2)
  sb    $zero, 1($t2)
  addiu $t1, $t1, 1
  sw    $t1, wapp_banner_len
  b     wapp_key_banner_ok
  nop

wapp_key_guess:
  li    $t0, WK_GUESS
  bne   $s7, $t0, wapp_key_life
  nop
  li    $t0, 8
  beq   $s5, $t0, wapp_key_guess_bs
  nop
  li    $t0, 127
  bne   $s5, $t0, wapp_key_guess_ent
  nop
wapp_key_guess_bs:
  lw    $t1, wapp_guess_input
  li    $t2, 10
  divu  $t1, $t2
  mflo  $t1
  sw    $t1, wapp_guess_input
  bne   $t1, $zero, wapp_key_guess_ok
  nop
  sw    $zero, wapp_guess_has_in
wapp_key_guess_ok:
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop
wapp_key_guess_ent:
  li    $t0, 13
  beq   $s5, $t0, wapp_key_guess_go
  nop
  li    $t0, 10
  bne   $s5, $t0, wapp_key_guess_dig
  nop
wapp_key_guess_go:
  jal   wapp_guess_submit
  nop
  b     wapp_key_guess_ok
  nop
wapp_key_guess_dig:
  li    $t0, '0'
  slt   $t1, $s5, $t0
  bne   $t1, $zero, wapp_key_guess_new
  nop
  li    $t0, ':'
  slt   $t1, $s5, $t0
  beq   $t1, $zero, wapp_key_guess_new
  nop
  lw    $t1, wapp_guess_input
  li    $t2, 10
  mul   $t1, $t1, $t2
  addiu $t3, $s5, -48
  addu  $t1, $t1, $t3
  li    $t2, 100
  slt   $t3, $t2, $t1
  bne   $t3, $zero, wapp_key_guess_ok
  nop
  sw    $t1, wapp_guess_input
  li    $t0, 1
  sw    $t0, wapp_guess_has_in
  b     wapp_key_guess_ok
  nop
wapp_key_guess_new:
  move  $a0, $s5
  jal   char_upper
  nop
  li    $t0, 'R'
  beq   $v0, $t0, wapp_key_guess_rst
  nop
  li    $t0, 'N'
  bne   $v0, $t0, wapp_key_none
  nop
wapp_key_guess_rst:
  jal   wapp_guess_new
  nop
  b     wapp_key_guess_ok
  nop

wapp_key_life:
  li    $t0, WK_LIFE
  bne   $s7, $t0, wapp_key_date
  nop
  li    $t0, ' '
  beq   $s5, $t0, wapp_key_life_step
  nop
  li    $t0, 13
  bne   $s5, $t0, wapp_key_life_r
  nop
wapp_key_life_step:
  jal   life_advance
  nop
  lw    $t0, wapp_life_gen
  addiu $t0, $t0, 1
  sw    $t0, wapp_life_gen
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop
wapp_key_life_r:
  move  $a0, $s5
  jal   char_upper
  nop
  li    $t0, 'R'
  bne   $v0, $t0, wapp_key_life_c
  nop
  jal   wapp_life_seed
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop
wapp_key_life_c:
  li    $t0, 'C'
  bne   $v0, $t0, wapp_key_none
  nop
  jal   wapp_life_clear
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop

wapp_key_date:
  li    $t0, WK_DATE
  bne   $s7, $t0, wapp_key_bench
  nop
  li    $t0, ' '
  beq   $s5, $t0, wapp_key_refresh_ok
  nop
  li    $t0, 13
  beq   $s5, $t0, wapp_key_refresh_ok
  nop
  move  $a0, $s5
  jal   char_upper
  nop
  li    $t0, 'R'
  beq   $v0, $t0, wapp_key_refresh_ok
  nop
  b     wapp_key_none
  nop

wapp_key_bench:
  li    $t0, WK_BENCH
  bne   $s7, $t0, wapp_key_primes
  nop
  li    $t0, ' '
  beq   $s5, $t0, wapp_key_bench_go
  nop
  li    $t0, 13
  beq   $s5, $t0, wapp_key_bench_go
  nop
  move  $a0, $s5
  jal   char_upper
  nop
  li    $t0, 'R'
  bne   $v0, $t0, wapp_key_none
  nop
wapp_key_bench_go:
  jal   wapp_bench_run
  nop
wapp_key_refresh_ok:
  li    $t0, 1
  sw    $t0, desk_dirty
  li    $v0, 1
  b     wapp_key_done
  nop

wapp_key_primes:
  li    $t0, WK_PRIMES
  bne   $s7, $t0, wapp_key_fib
  nop
  li    $t0, '-'
  beq   $s5, $t0, wapp_key_primes_dec
  nop
  li    $t0, KEY_LEFT
  beq   $s5, $t0, wapp_key_primes_dec
  nop
  li    $t0, '+'
  beq   $s5, $t0, wapp_key_primes_inc
  nop
  li    $t0, KEY_RIGHT
  beq   $s5, $t0, wapp_key_primes_inc
  nop
  b     wapp_key_none
  nop
wapp_key_primes_dec:
  lw    $t1, wapp_primes_limit
  addiu $t1, $t1, -10
  li    $t2, 10
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_key_primes_set
  nop
  move  $t1, $t2
  b     wapp_key_primes_set
  nop
wapp_key_primes_inc:
  lw    $t1, wapp_primes_limit
  addiu $t1, $t1, 10
  li    $t2, 500
  slt   $t3, $t2, $t1
  beq   $t3, $zero, wapp_key_primes_set
  nop
  move  $t1, $t2
wapp_key_primes_set:
  sw    $t1, wapp_primes_limit
  move  $a0, $s6
  move  $a1, $zero
  jal   win_set_scroll
  nop
  b     wapp_key_refresh_ok
  nop

wapp_key_fib:
  li    $t0, WK_FIB
  bne   $s7, $t0, wapp_key_none
  nop
  li    $t0, '-'
  beq   $s5, $t0, wapp_key_fib_dec
  nop
  li    $t0, KEY_LEFT
  beq   $s5, $t0, wapp_key_fib_dec
  nop
  li    $t0, '+'
  beq   $s5, $t0, wapp_key_fib_inc
  nop
  li    $t0, KEY_RIGHT
  beq   $s5, $t0, wapp_key_fib_inc
  nop
  b     wapp_key_none
  nop
wapp_key_fib_dec:
  lw    $t1, wapp_fib_count
  addiu $t1, $t1, -1
  li    $t2, 1
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wapp_key_fib_set
  nop
  move  $t1, $t2
  b     wapp_key_fib_set
  nop
wapp_key_fib_inc:
  lw    $t1, wapp_fib_count
  addiu $t1, $t1, 1
  li    $t2, 47
  slt   $t3, $t2, $t1
  beq   $t3, $zero, wapp_key_fib_set
  nop
  move  $t1, $t2
wapp_key_fib_set:
  sw    $t1, wapp_fib_count
  move  $a0, $s6
  move  $a1, $zero
  jal   win_set_scroll
  nop
  b     wapp_key_refresh_ok
  nop

wapp_key_none:
  move  $v0, $zero
wapp_key_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ============================================================
# Live taskbar clock, themes, maximize/restore, Task Manager,
# and Control Panel
# ============================================================

# a0 = theme index (0..4). Swaps all 8 entries of attr_table and forces flush.
desk_apply_theme:
  andi  $t0, $a0, 7
  li    $t1, 5
  slt   $t2, $t0, $t1
  bne   $t2, $zero, desk_apply_theme_ok
  nop
  move  $t0, $zero
desk_apply_theme_ok:
  sw    $t0, desk_theme
  sll   $t0, $t0, 2
  la    $t1, theme_tables
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)            # source table
  la    $t3, attr_table
  li    $t4, 8
desk_apply_theme_copy:
  blez  $t4, desk_apply_theme_done
  nop
  lw    $t5, 0($t2)
  sw    $t5, 0($t3)
  addiu $t2, $t2, 4
  addiu $t3, $t3, 4
  addiu $t4, $t4, -1
  b     desk_apply_theme_copy
  nop
desk_apply_theme_done:
  li    $t0, 1
  sw    $t0, scr_full
  sw    $t0, desk_dirty
  jr    $ra
  nop

# a0 = window id. Toggles maximized (80x23) vs saved normal geometry.
desk_toggle_maximize:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  sll   $s6, $s5, 2
  la    $t0, win_max
  addu  $t0, $t0, $s6
  lw    $t1, 0($t0)
  bne   $t1, $zero, desk_toggle_max_restore
  nop
  # Save current geometry and expand to full desktop band.
  la    $t2, win_row
  addu  $t2, $t2, $s6
  lw    $t3, 0($t2)
  la    $t4, win_srow
  addu  $t4, $t4, $s6
  sw    $t3, 0($t4)
  la    $t2, win_col
  addu  $t2, $t2, $s6
  lw    $t3, 0($t2)
  la    $t4, win_scol
  addu  $t4, $t4, $s6
  sw    $t3, 0($t4)
  la    $t2, win_w
  addu  $t2, $t2, $s6
  lw    $t3, 0($t2)
  la    $t4, win_sw
  addu  $t4, $t4, $s6
  sw    $t3, 0($t4)
  la    $t2, win_h
  addu  $t2, $t2, $s6
  lw    $t3, 0($t2)
  la    $t4, win_sh
  addu  $t4, $t4, $s6
  sw    $t3, 0($t4)

  move  $a0, $s5
  li    $a1, DESK_TOP
  jal   win_set_row
  nop
  move  $a0, $s5
  li    $a1, 1
  jal   win_set_col
  nop
  move  $a0, $s5
  li    $a1, SCR_COLS
  jal   win_set_w
  nop
  move  $a0, $s5
  li    $a1, 23
  jal   win_set_h
  nop
  la    $t0, win_max
  addu  $t0, $t0, $s6
  li    $t1, 1
  sw    $t1, 0($t0)
  b     desk_toggle_max_done
  nop
desk_toggle_max_restore:
  la    $t4, win_srow
  addu  $t4, $t4, $s6
  lw    $a1, 0($t4)
  move  $a0, $s5
  jal   win_set_row
  nop
  la    $t4, win_scol
  addu  $t4, $t4, $s6
  lw    $a1, 0($t4)
  move  $a0, $s5
  jal   win_set_col
  nop
  la    $t4, win_sw
  addu  $t4, $t4, $s6
  lw    $a1, 0($t4)
  move  $a0, $s5
  jal   win_set_w
  nop
  la    $t4, win_sh
  addu  $t4, $t4, $s6
  lw    $a1, 0($t4)
  move  $a0, $s5
  jal   win_set_h
  nop
  la    $t0, win_max
  addu  $t0, $t0, $s6
  sw    $zero, 0($t0)
desk_toggle_max_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# Updates the taskbar clock at most once per second. Flushes only row 25
# unless WK_DATE or WK_TASKS is open (in which case marks the desktop dirty).
desk_tick_clock:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  li    $v0, 30
  syscall
  move  $s4, $a0               # epoch ms low
  move  $s5, $a1               # epoch ms high
  lw    $t0, clock_init
  beq   $t0, $zero, desk_tick_clock_update
  nop
  lw    $t1, clock_last_ms
  subu  $t2, $s4, $t1
  sltiu $t3, $t2, 1000
  bne   $t3, $zero, desk_tick_clock_done
  nop
desk_tick_clock_update:
  sw    $s4, clock_last_ms
  li    $t0, 1
  sw    $t0, clock_init
  lw    $t1, clock_ticks
  addiu $t1, $t1, 1
  sw    $t1, clock_ticks

  move  $a0, $s5
  move  $a1, $s4
  li    $a2, 86400000
  jal   div64
  nop
  # a3 = milliseconds since UTC midnight
  li    $t0, 3600000
  divu  $a3, $t0
  mflo  $s6                    # hour 0..23
  mfhi  $t1
  li    $t0, 60000
  divu  $t1, $t0
  mflo  $s7                    # minute 0..59
  mfhi  $t1
  li    $t0, 1000
  divu  $t1, $t0
  mflo  $t7                    # second 0..59
  sw    $t7, 0($sp)

  la    $s4, clock_text
  lw    $t0, clock_mode
  li    $t1, 1
  beq   $t0, $t1, desk_tick_fmt_24m
  nop
  li    $t1, 2
  beq   $t0, $t1, desk_tick_fmt_12
  nop
  # Mode 0: "HH:MM:SS"
  move  $a0, $s4
  move  $a1, $s6
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 2($s4)
  addiu $a0, $s4, 3
  move  $a1, $s7
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 5($s4)
  addiu $a0, $s4, 6
  lw    $a1, 0($sp)
  jal   wapp_two_digits
  nop
  sb    $zero, 8($s4)
  b     desk_tick_paint
  nop
desk_tick_fmt_24m:
  # Mode 1: " HH:MM  "
  li    $t0, ' '
  sb    $t0, 0($s4)
  addiu $a0, $s4, 1
  move  $a1, $s6
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 3($s4)
  addiu $a0, $s4, 4
  move  $a1, $s7
  jal   wapp_two_digits
  nop
  li    $t0, ' '
  sb    $t0, 6($s4)
  sb    $t0, 7($s4)
  sb    $zero, 8($s4)
  b     desk_tick_paint
  nop
desk_tick_fmt_12:
  # Mode 2: "HH:MM AM" / "HH:MM PM"
  li    $t2, 'A'
  li    $t3, 12
  slt   $t4, $s6, $t3
  bne   $t4, $zero, desk_tick_12_hr
  nop
  li    $t2, 'P'
  subu  $s6, $s6, $t3
desk_tick_12_hr:
  bne   $s6, $zero, desk_tick_12_fmt
  nop
  li    $s6, 12
desk_tick_12_fmt:
  sb    $t2, 6($s4)
  li    $t2, 'M'
  sb    $t2, 7($s4)
  sb    $zero, 8($s4)
  move  $a0, $s4
  move  $a1, $s6
  jal   wapp_two_digits
  nop
  li    $t0, ':'
  sb    $t0, 2($s4)
  addiu $a0, $s4, 3
  move  $a1, $s7
  jal   wapp_two_digits
  nop
  li    $t0, ' '
  sb    $t0, 5($s4)

desk_tick_paint:
  # Refresh live clock/uptime windows if visible, otherwise diff-flush row 25 only.
  lw    $t0, desk_dirty
  bne   $t0, $zero, desk_tick_clock_done
  nop
  li    $a0, WK_DATE
  jal   win_find_kind
  nop
  bltz  $v0, desk_tick_chk_tasks
  nop
  sll   $t0, $v0, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  beq   $t2, $zero, desk_tick_mark_dirty
  nop
desk_tick_chk_tasks:
  li    $a0, WK_TASKS
  jal   win_find_kind
  nop
  bltz  $v0, desk_tick_taskbar_only
  nop
  sll   $t0, $v0, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  beq   $t2, $zero, desk_tick_mark_dirty
  nop
desk_tick_taskbar_only:
  jal   paint_taskbar
  nop
  lw    $t0, menu_start
  beq   $t0, $zero, desk_tick_flush
  nop
  jal   paint_menus            # preserve Start menu shadow on row 25!
  nop
desk_tick_flush:
  jal   scr_flush
  nop
  b     desk_tick_clock_done
  nop
desk_tick_mark_dirty:
  li    $t0, 1
  sw    $t0, desk_dirty
desk_tick_clock_done:
  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# ---- WK_TASKS (Task Manager) ----
paint_tasks:
  addiu $sp, $sp, -36
  sw    $ra, 32($sp)
  sw    $s1, 28($sp)
  sw    $s2, 24($sp)
  sw    $s3, 20($sp)
  sw    $s4, 16($sp)
  sw    $s5, 12($sp)
  sw    $s6, 8($sp)
  sw    $s7, 4($sp)
  jal   wapp_origin
  nop
  move  $s2, $v0               # interior top row
  addiu $s3, $v1, 1            # interior left col

  move  $a0, $s2
  move  $a1, $s3
  la    $a2, os_hdr_tasks
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop

  lw    $s4, win_open
  jal   win_focused
  nop
  move  $s5, $v0               # focused window id
  move  $s6, $zero
paint_tasks_loop:
  slt   $t0, $s6, $s4
  beq   $t0, $zero, paint_tasks_stats
  nop
  li    $t0, 6
  beq   $s6, $t0, paint_tasks_stats
  nop
  move  $a0, $s6
  jal   win_at
  nop
  move  $s7, $v0               # win id
  addu  $s1, $s2, $s6
  addiu $s1, $s1, 2            # row

  # PID (1-based slot)
  move  $a0, $s1
  move  $a1, $s3
  addiu $a2, $s7, 1
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  # Title (clipped cleanly before STATE column s3+22)
  move  $a0, $s7
  jal   win_title
  nop
  move  $a2, $v0
  move  $a0, $s1
  addiu $a1, $s3, 5
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  move  $a0, $s1
  addiu $a1, $s3, 21
  li    $a2, 1
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_WIN
  jal   scr_fill
  nop
  # State
  sll   $t0, $s7, 2
  la    $t1, win_min
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  la    $a2, os_st_min
  bne   $t2, $zero, paint_tasks_state
  nop
  la    $t1, win_max
  addu  $t1, $t1, $t0
  lw    $t2, 0($t1)
  la    $a2, os_st_max
  bne   $t2, $zero, paint_tasks_state
  nop
  la    $a2, os_st_focus
  beq   $s7, $s5, paint_tasks_state
  nop
  la    $a2, os_st_open
paint_tasks_state:
  move  $a0, $s1
  addiu $a1, $s3, 22
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  # Size WxH
  move  $a0, $s7
  jal   win_get_w
  nop
  move  $a2, $v0
  move  $a0, $s1
  addiu $a1, $s3, 30
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  move  $a0, $s1
  addiu $a1, $s3, 33
  li    $a2, 'x'
  li    $a3, ATTR_WIN
  jal   scr_put
  nop
  move  $a0, $s7
  jal   win_get_h
  nop
  move  $a2, $v0
  move  $a0, $s1
  addiu $a1, $s3, 35
  li    $a3, ATTR_WIN
  jal   scr_uint
  nop
  # Clickable [End]
  move  $a0, $s1
  addiu $a1, $s3, 47
  la    $a2, os_btn_end
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $s6, $s6, 1
  b     paint_tasks_loop
  nop

paint_tasks_stats:
  # Live uptime & clock ticks & RAM disk bar
  addiu $a0, $s2, 9
  move  $a1, $s3
  la    $a2, uptime_prefix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  li    $v0, 30
  syscall
  lw    $t0, boot_time_low
  subu  $a2, $a0, $t0
  addiu $a0, $s2, 9
  addiu $a1, $s3, 9
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop
  addiu $a0, $s2, 9
  addiu $a1, $s3, 9
  addu  $a1, $a1, $v0
  la    $a2, ms_suffix
  li    $a3, ATTR_WIN
  jal   scr_text
  nop

  addiu $a0, $s2, 10
  move  $a1, $s3
  la    $a2, os_ticks_lbl
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  addiu $a0, $s2, 10
  addiu $a1, $s3, 13
  lw    $a2, clock_ticks
  li    $a3, ATTR_ACCENT
  jal   scr_uint
  nop

  jal   fs_usage
  nop
  move  $a3, $v1
  li    $t0, FS_MAX_FILES
  li    $t1, FS_FILE_CAP
  mul   $t8, $t0, $t1
  addiu $a0, $s2, 10
  addiu $a1, $s3, 28
  li    $a2, 24
  jal   scr_bar
  nop

  addiu $a0, $s2, 12
  move  $a1, $s3
  la    $a2, os_btn_tile
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s2, 12
  addiu $a1, $s3, 8
  la    $a2, os_btn_cascade
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop
  addiu $a0, $s2, 12
  addiu $a1, $s3, 19
  la    $a2, os_btn_closeall
  li    $a3, ATTR_HILITE
  jal   scr_text
  nop

  lw    $s7, 4($sp)
  lw    $s6, 8($sp)
  lw    $s5, 12($sp)
  lw    $s4, 16($sp)
  lw    $s3, 20($sp)
  lw    $s2, 24($sp)
  lw    $s1, 28($sp)
  lw    $ra, 32($sp)
  addiu $sp, $sp, 36
  jr    $ra
  nop

# ---- WK_SETTINGS (Control Panel) ----
paint_settings:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s4, 8($sp)
  sw    $s5, 4($sp)
  sw    $s6, 0($sp)
  jal   wapp_origin
  nop
  move  $s4, $v0
  addiu $s5, $v1, 1

  # Theme selector
  addiu $a0, $s4, 1
  move  $a1, $s5
  la    $a2, os_sec_theme
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  lw    $s6, desk_theme
  addiu $a0, $s4, 2
  move  $a1, $s5
  la    $a2, os_th0
  li    $a3, ATTR_WIN
  bne   $s6, $zero, ps_t0
  nop
  li    $a3, ATTR_HILITE
ps_t0:
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 8
  la    $a2, os_th1
  li    $a3, ATTR_WIN
  li    $t0, 1
  bne   $s6, $t0, ps_t1
  nop
  li    $a3, ATTR_HILITE
ps_t1:
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 16
  la    $a2, os_th2
  li    $a3, ATTR_WIN
  li    $t0, 2
  bne   $s6, $t0, ps_t2
  nop
  li    $a3, ATTR_HILITE
ps_t2:
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 24
  la    $a2, os_th3
  li    $a3, ATTR_WIN
  li    $t0, 3
  bne   $s6, $t0, ps_t3
  nop
  li    $a3, ATTR_HILITE
ps_t3:
  jal   scr_text
  nop
  addiu $a0, $s4, 2
  addiu $a1, $s5, 32
  la    $a2, os_th4
  li    $a3, ATTR_WIN
  li    $t0, 4
  bne   $s6, $t0, ps_t4
  nop
  li    $a3, ATTR_HILITE
ps_t4:
  jal   scr_text
  nop

  # Wallpaper selector
  addiu $a0, $s4, 4
  move  $a1, $s5
  la    $a2, os_sec_wall
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  lw    $s6, desk_wallpaper
  addiu $a0, $s4, 5
  move  $a1, $s5
  la    $a2, os_wl0
  li    $a3, ATTR_WIN
  li    $t0, '.'
  bne   $s6, $t0, ps_w0
  nop
  li    $a3, ATTR_HILITE
ps_w0:
  jal   scr_text
  nop
  addiu $a0, $s4, 5
  addiu $a1, $s5, 6
  la    $a2, os_wl1
  li    $a3, ATTR_WIN
  li    $t0, ':'
  bne   $s6, $t0, ps_w1
  nop
  li    $a3, ATTR_HILITE
ps_w1:
  jal   scr_text
  nop
  addiu $a0, $s4, 5
  addiu $a1, $s5, 12
  la    $a2, os_wl2
  li    $a3, ATTR_WIN
  li    $t0, '+'
  bne   $s6, $t0, ps_w2
  nop
  li    $a3, ATTR_HILITE
ps_w2:
  jal   scr_text
  nop
  addiu $a0, $s4, 5
  addiu $a1, $s5, 18
  la    $a2, os_wl3
  li    $a3, ATTR_WIN
  li    $t0, '#'
  bne   $s6, $t0, ps_w3
  nop
  li    $a3, ATTR_HILITE
ps_w3:
  jal   scr_text
  nop
  addiu $a0, $s4, 5
  addiu $a1, $s5, 24
  la    $a2, os_wl4
  li    $a3, ATTR_WIN
  li    $t0, ' '
  bne   $s6, $t0, ps_w4
  nop
  li    $a3, ATTR_HILITE
ps_w4:
  jal   scr_text
  nop

  # Taskbar clock format
  addiu $a0, $s4, 7
  move  $a1, $s5
  la    $a2, os_sec_clock
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  lw    $s6, clock_mode
  addiu $a0, $s4, 8
  move  $a1, $s5
  la    $a2, os_ck0
  li    $a3, ATTR_WIN
  bne   $s6, $zero, ps_c0
  nop
  li    $a3, ATTR_HILITE
ps_c0:
  jal   scr_text
  nop
  addiu $a0, $s4, 8
  addiu $a1, $s5, 8
  la    $a2, os_ck1
  li    $a3, ATTR_WIN
  li    $t0, 1
  bne   $s6, $t0, ps_c1
  nop
  li    $a3, ATTR_HILITE
ps_c1:
  jal   scr_text
  nop
  addiu $a0, $s4, 8
  addiu $a1, $s5, 16
  la    $a2, os_ck2
  li    $a3, ATTR_WIN
  li    $t0, 2
  bne   $s6, $t0, ps_c2
  nop
  li    $a3, ATTR_HILITE
ps_c2:
  jal   scr_text
  nop

  lw    $s6, 0($sp)
  lw    $s5, 4($sp)
  lw    $s4, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# ============================================================
# WK_TERMINAL - Windowed terminal with scrollback, scrollbar,
# ANSI stripping, inline command execution, and history recall
# ============================================================

# a0 = logical line index (0 = oldest, term_count-1 = newest). v0 = ptr.
wterm_line_ptr:
  lw    $t0, term_head
  addu  $t0, $t0, $a0
  andi  $t0, $t0, TERM_MAX_LINES-1
  li    $t1, TERM_LINE_CAP
  mul   $t0, $t0, $t1
  la    $v0, term_lines
  addu  $v0, $v0, $t0
  jr    $ra
  nop

wterm_clear:
  sw    $zero, term_head
  li    $t0, 1
  sw    $t0, term_count
  sw    $zero, term_cur_col
  sw    $zero, term_esc_state
  la    $t0, term_lines
  sb    $zero, 0($t0)
  li    $a0, WK_TERMINAL
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   win_find_kind
  nop
  bltz  $v0, wterm_clear_done
  nop
  move  $a0, $v0
  move  $a1, $zero
  jal   win_set_scroll
  nop
wterm_clear_done:
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

wterm_newline:
  lw    $t0, term_count
  li    $t1, TERM_MAX_LINES
  slt   $t2, $t0, $t1
  beq   $t2, $zero, wterm_nl_wrap
  nop
  addiu $t0, $t0, 1
  sw    $t0, term_count
  b     wterm_nl_zero
  nop
wterm_nl_wrap:
  lw    $t3, term_head
  addiu $t3, $t3, 1
  andi  $t3, $t3, TERM_MAX_LINES-1
  sw    $t3, term_head
wterm_nl_zero:
  lw    $t0, term_count
  addiu $t0, $t0, -1
  lw    $t1, term_head
  addu  $t0, $t0, $t1
  andi  $t0, $t0, TERM_MAX_LINES-1
  li    $t2, TERM_LINE_CAP
  mul   $t0, $t0, $t2
  la    $t3, term_lines
  addu  $t3, $t3, $t0
  sb    $zero, 0($t3)
  sw    $zero, term_cur_col
  jr    $ra
  nop

# Callback passed to tty_out_cb while commands run inside WK_TERMINAL.
# Strips ANSI CSI escape sequences so raw ESC codes never enter scr_char.
wterm_capture_byte:
  andi  $t0, $a0, 0xff
  lw    $t1, term_esc_state
  beq   $t1, $zero, wterm_cb_norm
  nop
  li    $t2, 1
  bne   $t1, $t2, wterm_cb_csi
  nop
  li    $t2, '['
  beq   $t0, $t2, wterm_cb_enter_csi
  nop
  sw    $zero, term_esc_state
  jr    $ra
  nop
wterm_cb_enter_csi:
  li    $t2, 2
  sw    $t2, term_esc_state
  jr    $ra
  nop
wterm_cb_csi:
  # CSI terminates on final byte in 0x40..0x7E
  li    $t2, 0x40
  slt   $t3, $t0, $t2
  bne   $t3, $zero, wterm_cb_ret
  nop
  li    $t2, 0x7f
  slt   $t3, $t0, $t2
  beq   $t3, $zero, wterm_cb_ret
  nop
  sw    $zero, term_esc_state
wterm_cb_ret:
  jr    $ra
  nop
wterm_cb_norm:
  li    $t2, 27
  bne   $t0, $t2, wterm_cb_cr
  nop
  li    $t2, 1
  sw    $t2, term_esc_state
  jr    $ra
  nop
wterm_cb_cr:
  li    $t2, 13
  bne   $t0, $t2, wterm_cb_lf
  nop
  sw    $zero, term_cur_col
  jr    $ra
  nop
wterm_cb_lf:
  li    $t2, 10
  bne   $t0, $t2, wterm_cb_bs
  nop
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   wterm_newline
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop
wterm_cb_bs:
  li    $t2, 8
  bne   $t0, $t2, wterm_cb_tab
  nop
  lw    $t3, term_cur_col
  blez  $t3, wterm_cb_ret
  nop
  addiu $t3, $t3, -1
  sw    $t3, term_cur_col
  jr    $ra
  nop
wterm_cb_tab:
  li    $t2, 9
  bne   $t0, $t2, wterm_cb_print
  nop
  li    $t0, ' '
wterm_cb_print:
  li    $t2, 32
  slt   $t3, $t0, $t2
  bne   $t3, $zero, wterm_cb_ret
  nop
  li    $t2, 127
  slt   $t3, $t0, $t2
  beq   $t3, $zero, wterm_cb_ret
  nop
  # Append printable byte to newest line (wrap cleanly at TERM_LINE_CAP-1).
  lw    $t4, term_cur_col
  li    $t5, TERM_LINE_CAP-1
  slt   $t6, $t4, $t5
  bne   $t6, $zero, wterm_cb_put
  nop
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $t0, 0($sp)
  jal   wterm_newline
  nop
  lw    $t0, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  move  $t4, $zero
wterm_cb_put:
  lw    $t5, term_count
  addiu $t5, $t5, -1
  lw    $t6, term_head
  addu  $t5, $t5, $t6
  andi  $t5, $t5, TERM_MAX_LINES-1
  li    $t6, TERM_LINE_CAP
  mul   $t5, $t5, $t6
  la    $t7, term_lines
  addu  $t7, $t7, $t5
  addu  $t7, $t7, $t4
  sb    $t0, 0($t7)
  sb    $zero, 1($t7)
  addiu $t4, $t4, 1
  sw    $t4, term_cur_col
  jr    $ra
  nop

wterm_append_cstr:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
wterm_ac_loop:
  lbu   $a0, 0($s7)
  beq   $a0, $zero, wterm_ac_done
  nop
  jal   wterm_capture_byte
  nop
  addiu $s7, $s7, 1
  b     wterm_ac_loop
  nop
wterm_ac_done:
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

wterm_append_line:
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  jal   wterm_append_cstr
  nop
  jal   wterm_newline
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
  jr    $ra
  nop

wterm_ensure_init:
  lw    $t0, term_init
  bne   $t0, $zero, wterm_ei_done
  nop
  addiu $sp, $sp, -4
  sw    $ra, 0($sp)
  li    $t0, 1
  sw    $t0, term_init
  jal   wterm_clear
  nop
  la    $a0, term_banner_1
  jal   wterm_append_line
  nop
  la    $a0, term_banner_2
  jal   wterm_append_line
  nop
  la    $a0, term_banner_3
  jal   wterm_append_line
  nop
  lw    $ra, 0($sp)
  addiu $sp, $sp, 4
wterm_ei_done:
  jr    $ra
  nop

# a0 = win id. Snaps scroll offset to bottom of scrollback.
wterm_scroll_bottom:
  addiu $sp, $sp, -8
  sw    $ra, 4($sp)
  sw    $s7, 0($sp)
  move  $s7, $a0
  jal   win_max_scroll
  nop
  move  $a0, $s7
  move  $a1, $v0
  jal   win_set_scroll
  nop
  lw    $s7, 0($sp)
  lw    $ra, 4($sp)
  addiu $sp, $sp, 8
  jr    $ra
  nop

# Computes scrollbar geometry for window a0.
# Returns: v0 = track_top (0-based interior), v1 = thumb_top (0-based interior),
#          a2 = thumb_h, a3 = out_rows.
wterm_sb_metrics:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  jal   win_get_h
  nop
  addiu $s6, $v0, -3           # out_rows (interior h - 1 prompt row)
  bgtz  $s6, wterm_sbm_ok
  nop
  li    $s6, 1
wterm_sbm_ok:
  addiu $s7, $s6, -2           # track_len (excluding '^' and 'v')
  bgtz  $s7, wterm_sbm_trk
  nop
  li    $s7, 1
wterm_sbm_trk:
  lw    $t0, term_count
  slt   $t1, $s6, $t0
  bne   $t1, $zero, wterm_sbm_calc
  nop
  # Everything fits: thumb fills whole track.
  li    $v0, 1
  li    $v1, 1
  move  $a2, $s7
  move  $a3, $s6
  b     wterm_sbm_done
  nop
wterm_sbm_calc:
  # thumb_h = max(1, (out_rows * track_len) / term_count)
  mul   $t2, $s6, $s7
  divu  $t2, $t0
  mflo  $t3
  bgtz  $t3, wterm_sbm_th_max
  nop
  li    $t3, 1
wterm_sbm_th_max:
  slt   $t4, $s7, $t3
  beq   $t4, $zero, wterm_sbm_pos
  nop
  move  $t3, $s7
wterm_sbm_pos:
  # max_scroll = term_count - out_rows (> 0)
  subu  $t4, $t0, $s6
  move  $a0, $s5
  jal   win_get_scroll
  nop
  move  $t5, $v0
  slt   $t6, $t4, $t5
  beq   $t6, $zero, wterm_sbm_clamp0
  nop
  move  $t5, $t4
wterm_sbm_clamp0:
  bgez  $t5, wterm_sbm_off
  nop
  move  $t5, $zero
wterm_sbm_off:
  subu  $t6, $s7, $t3          # travel range
  mul   $t7, $t5, $t6
  divu  $t7, $t4
  mflo  $t7
  addiu $v1, $t7, 1            # thumb_top (1-based inside interior, below '^')
  li    $v0, 1
  move  $a2, $t3
  move  $a3, $s6
wterm_sbm_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# a0 = win id. Paints scrollback lines, vertical scrollbar, and live prompt.
paint_terminal:
  addiu $sp, $sp, -44
  sw    $ra, 40($sp)
  sw    $s1, 36($sp)
  sw    $s2, 32($sp)
  sw    $s3, 28($sp)
  sw    $s4, 24($sp)
  sw    $s5, 20($sp)
  sw    $s6, 16($sp)
  sw    $s7, 12($sp)
  move  $s2, $a0               # win id
  jal   win_get_row
  nop
  addiu $s3, $v0, 1            # interior top row
  move  $a0, $s2
  jal   win_get_col
  nop
  addiu $s4, $v0, 1            # interior left col
  move  $a0, $s2
  jal   win_get_w
  nop
  addiu $s5, $v0, -3           # out_cols (interior w - scrollbar col)
  move  $a0, $s2
  jal   win_get_h
  nop
  addiu $s6, $v0, -3           # out_rows (interior h - prompt row)
  blez  $s5, pt_done
  nop
  blez  $s6, pt_done
  nop
  sw    $s5, 0($sp)            # save out_cols
  sw    $s6, 4($sp)            # save out_rows

  # Clamp scroll offset
  move  $a0, $s2
  jal   win_max_scroll
  nop
  move  $s7, $v0
  move  $a0, $s2
  jal   win_get_scroll
  nop
  move  $s1, $v0
  slt   $t0, $s7, $s1
  beq   $t0, $zero, pt_draw_lines
  nop
  move  $s1, $s7
  move  $a0, $s2
  move  $a1, $s1
  jal   win_set_scroll
  nop

pt_draw_lines:
  # Clip output text strictly to out_cols so narrow resizes never hit scrollbar.
  move  $a0, $s3
  move  $a1, $s4
  lw    $t0, 4($sp)
  addu  $a2, $s3, $t0
  addiu $a2, $a2, -1
  lw    $t0, 0($sp)
  addu  $a3, $s4, $t0
  addiu $a3, $a3, -1
  jal   scr_set_clip
  nop
  move  $s7, $zero             # visible row 0..out_rows-1
pt_line_loop:
  lw    $t0, 4($sp)
  slt   $t1, $s7, $t0
  beq   $t1, $zero, pt_scrollbar
  nop
  addu  $t2, $s1, $s7          # logical line idx
  lw    $t3, term_count
  slt   $t4, $t2, $t3
  beq   $t4, $zero, pt_line_next
  nop
  move  $a0, $t2
  jal   wterm_line_ptr
  nop
  move  $a2, $v0
  addu  $a0, $s3, $s7
  move  $a1, $s4
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
pt_line_next:
  addiu $s7, $s7, 1
  b     pt_line_loop
  nop

  # Vertical scrollbar at rightmost interior column (c = s4 + out_cols)
pt_scrollbar:
  # Restore window interior clip so the scrollbar and prompt draw freely.
  move  $a0, $s2
  jal   win_get_h
  nop
  addu  $a2, $s3, $v0
  addiu $a2, $a2, -3
  lw    $t0, 0($sp)
  addu  $a3, $s4, $t0
  move  $a0, $s3
  move  $a1, $s4
  jal   scr_set_clip
  nop
  move  $a0, $s2
  jal   wterm_sb_metrics
  nop
  # v0 = track_top (1), v1 = thumb_top, a2 = thumb_h, a3 = out_rows
  sw    $v1, 8($sp)            # thumb_top
  move  $s6, $a2               # thumb_h
  lw    $t8, 0($sp)
  addu  $s5, $s4, $t8          # scrollbar column
  lw    $t9, 4($sp)            # out_rows

  # Top arrow '^'
  move  $a0, $s3
  move  $a1, $s5
  li    $a2, '^'
  li    $a3, ATTR_TITLE
  jal   scr_put
  nop
  # Bottom arrow 'v' (if out_rows >= 2)
  li    $t0, 2
  slt   $t1, $t9, $t0
  bne   $t1, $zero, pt_prompt
  nop
  addu  $a0, $s3, $t9
  addiu $a0, $a0, -1
  move  $a1, $s5
  li    $a2, 'v'
  li    $a3, ATTR_TITLE
  jal   scr_put
  nop
  # Track cells 1 .. out_rows-2
  li    $s7, 1
  addiu $t9, $t9, -1
pt_sb_loop:
  slt   $t0, $s7, $t9
  beq   $t0, $zero, pt_prompt
  nop
  lw    $t1, 8($sp)            # thumb_top
  addu  $t2, $t1, $s6          # thumb_end (exclusive)
  slt   $t3, $s7, $t1
  bne   $t3, $zero, pt_sb_track
  nop
  slt   $t3, $s7, $t2
  beq   $t3, $zero, pt_sb_track
  nop
  li    $a2, '#'
  li    $a3, ATTR_HILITE
  b     pt_sb_put
  nop
pt_sb_track:
  li    $a2, '|'
  li    $a3, ATTR_MENU
pt_sb_put:
  addu  $a0, $s3, $s7
  move  $a1, $s5
  sw    $t9, 4($sp)
  jal   scr_put
  nop
  lw    $t9, 4($sp)
  addiu $s7, $s7, 1
  b     pt_sb_loop
  nop

  # Bottom live prompt row (s3 + out_rows)
pt_prompt:
  move  $a0, $s2
  jal   win_get_h
  nop
  addu  $s7, $s3, $v0
  addiu $s7, $s7, -3           # prompt row = interior bottom row
  lw    $s5, 0($sp)            # out_cols
  # Separator bar right above? Keep clean: highlight prompt row slightly
  move  $a0, $s7
  move  $a1, $s4
  addiu $a2, $s5, 1
  li    $a3, 1
  li    $t8, ' '
  li    $t9, ATTR_MENU
  jal   scr_fill
  nop
  # Format "<cwd>> "
  jal   fs_pwd_string
  nop
  move  $s1, $v0
  move  $a0, $s1
  jal   str_len
  nop
  move  $s6, $v0               # cwd len
  move  $a0, $s7
  move  $a1, $s4
  move  $a2, $s1
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  move  $a0, $s7
  addu  $a1, $s4, $s6
  la    $a2, term_prompt_gt
  li    $a3, ATTR_ACCENT
  jal   scr_text
  nop
  addiu $s6, $s6, 2            # prompt total len
  # Render term_input (tail-scrolled if longer than remaining width)
  lw    $t0, term_in_len
  subu  $t1, $s5, $s6          # available cols for input + cursor
  blez  $t1, pt_done
  nop
  move  $t2, $zero             # start offset into term_input
  slt   $t3, $t0, $t1
  bne   $t3, $zero, pt_in_draw
  nop
  subu  $t2, $t0, $t1
  addiu $t2, $t2, 1
pt_in_draw:
  move  $a0, $s7
  addu  $a1, $s4, $s6
  la    $a2, term_input
  addu  $a2, $a2, $t2
  li    $a3, ATTR_WIN
  jal   scr_text
  nop
  # Draw cursor '_' when focused
  jal   win_focused
  nop
  bne   $v0, $s2, pt_done
  nop
  lw    $t0, term_in_len
  move  $t1, $s5
  subu  $t1, $t1, $s6
  move  $t2, $t0
  slt   $t3, $t0, $t1
  bne   $t3, $zero, pt_cur_put
  nop
  addiu $t2, $t1, -1
pt_cur_put:
  move  $a0, $s7
  addu  $a1, $s4, $s6
  addu  $a1, $a1, $t2
  li    $a2, '_'
  li    $a3, ATTR_ACCENT
  jal   scr_put
  nop

pt_done:
  lw    $s7, 12($sp)
  lw    $s6, 16($sp)
  lw    $s5, 20($sp)
  lw    $s4, 24($sp)
  lw    $s3, 28($sp)
  lw    $s2, 32($sp)
  lw    $s1, 36($sp)
  lw    $ra, 40($sp)
  addiu $sp, $sp, 44
  jr    $ra
  nop

# a0 = win id, a1 = interior row (0-based), a2 = interior col (0-based)
wterm_hit:
  addiu $sp, $sp, -20
  sw    $ra, 16($sp)
  sw    $s4, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s4, $a0               # win id
  move  $s5, $a1               # row
  move  $s6, $a2               # col
  jal   win_get_w
  nop
  addiu $t0, $v0, -3           # scrollbar col (interior 0-based)
  bne   $s6, $t0, wterm_hit_done
  nop
  move  $a0, $s4
  jal   wterm_sb_metrics
  nop
  # v0 = 1, v1 = thumb_top, a2 = thumb_h, a3 = out_rows
  slt   $t0, $s5, $a3
  beq   $t0, $zero, wterm_hit_done
  nop
  bne   $s5, $zero, wterm_hit_bot
  nop
  # Clicked '^' -> scroll up 1
  move  $a0, $s4
  li    $a1, -1
  jal   wapp_scroll_by
  nop
  b     wterm_hit_done
  nop
wterm_hit_bot:
  addiu $t1, $a3, -1
  bne   $s5, $t1, wterm_hit_track
  nop
  # Clicked 'v' -> scroll down 1
  move  $a0, $s4
  li    $a1, 1
  jal   wapp_scroll_by
  nop
  b     wterm_hit_done
  nop
wterm_hit_track:
  # Clicked above thumb -> page up; below -> page down; on thumb -> drag!
  slt   $t2, $s5, $v1
  beq   $t2, $zero, wterm_hit_chk_below
  nop
  move  $a0, $s4
  subu  $a1, $zero, $a3
  addiu $a1, $a1, 1
  jal   wapp_scroll_by
  nop
  b     wterm_hit_done
  nop
wterm_hit_chk_below:
  addu  $t3, $v1, $a2
  slt   $t2, $s5, $t3
  bne   $t2, $zero, wterm_hit_thumb
  nop
  move  $a0, $s4
  addiu $a1, $a3, -1
  jal   wapp_scroll_by
  nop
  b     wterm_hit_done
  nop
wterm_hit_thumb:
  li    $t0, 3
  sw    $t0, drag_mode
  sw    $s4, drag_win
wterm_hit_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $s4, 12($sp)
  lw    $ra, 16($sp)
  addiu $sp, $sp, 20
  jr    $ra
  nop

# a0 = win id, a1 = screen mouse row. Maps pointer Y to scroll offset.
wterm_drag_scrollbar:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s5, $a0
  move  $s6, $a1
  jal   win_get_row
  nop
  addiu $t0, $v0, 2            # screen row of track top (below '^')
  subu  $s6, $s6, $t0
  bgez  $s6, wterm_dsb_max
  nop
  move  $s6, $zero
wterm_dsb_max:
  move  $a0, $s5
  jal   win_max_scroll
  nop
  move  $s7, $v0
  blez  $s7, wterm_dsb_apply
  nop
  move  $a0, $s5
  jal   win_get_h
  nop
  addiu $t1, $v0, -6           # track_len - 1
  bgtz  $t1, wterm_dsb_calc
  nop
  li    $t1, 1
wterm_dsb_calc:
  slt   $t2, $t1, $s6
  beq   $t2, $zero, wterm_dsb_mul
  nop
  move  $s6, $t1
wterm_dsb_mul:
  mul   $t3, $s6, $s7
  divu  $t3, $t1
  mflo  $s7
wterm_dsb_apply:
  move  $a0, $s5
  move  $a1, $s7
  jal   win_set_scroll
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop

# Executes the command currently in term_input inside WK_TERMINAL (a0 = win id).
wterm_exec_line:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $s1, 16($sp)
  sw    $s2, 12($sp)
  sw    $s3, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0               # win id

  # Echo prompt + command into scrollback
  jal   fs_pwd_string
  nop
  move  $a0, $v0
  jal   wterm_append_cstr
  nop
  la    $a0, term_prompt_gt
  jal   wterm_append_cstr
  nop
  la    $a0, term_input
  jal   wterm_append_line
  nop

  # Empty line -> just refresh and snap to bottom
  lw    $t0, term_in_len
  beq   $t0, $zero, wterm_ex_done
  nop

  # Copy into line_buf, add to shared shell history, bump command_count
  la    $a0, line_buf
  la    $a1, term_input
  li    $a2, LINE_CAP-1
  jal   str_copy_n
  nop
  la    $a0, line_buf
  jal   history_add
  nop
  lw    $t0, command_count
  addiu $t0, $t0, 1
  sw    $t0, command_count

  la    $a0, line_buf
  jal   split_command
  nop
  move  $s1, $v0
  move  $s2, $v1
  lbu   $t0, 0($s1)
  beq   $t0, $zero, wterm_ex_done
  nop

  # Built-in window terminal verbs
  move  $a0, $s1
  la    $a1, term_cmd_clear
  jal   str_equal
  nop
  beq   $v0, $zero, wterm_ex_chk_exit
  nop
  jal   wterm_clear
  nop
  b     wterm_ex_reset_in
  nop
wterm_ex_chk_exit:
  move  $a0, $s1
  la    $a1, term_cmd_exit
  jal   str_equal
  nop
  bne   $v0, $zero, wterm_ex_close
  nop
  move  $a0, $s1
  la    $a1, term_cmd_desk
  jal   str_equal
  nop
  beq   $v0, $zero, wterm_ex_chk_shut
  nop
wterm_ex_close:
  move  $a0, $s6
  jal   win_close
  nop
  li    $t0, 1
  sw    $t0, desk_dirty
  b     wterm_ex_reset_in
  nop
wterm_ex_chk_shut:
  move  $a0, $s1
  la    $a1, term_cmd_shut
  jal   str_equal
  nop
  beq   $v0, $zero, wterm_ex_chk_reb
  nop
  sw    $zero, tty_out_cb
  jal   desk_suspend
  nop
  jal   command_shutdown
  nop
wterm_ex_chk_reb:
  move  $a0, $s1
  la    $a1, term_cmd_reb
  jal   str_equal
  nop
  beq   $v0, $zero, wterm_ex_dispatch
  nop
  sw    $zero, desk_run
  b     wterm_ex_reset_in
  nop

wterm_ex_dispatch:
  # Look up verb in the real kernel command_table
  la    $s3, command_table
wterm_ex_find:
  lw    $t0, 0($s3)
  beq   $t0, $zero, wterm_ex_unknown
  nop
  move  $a0, $s1
  move  $a1, $t0
  jal   str_equal
  nop
  bne   $v0, $zero, wterm_ex_found
  nop
  addiu $s3, $s3, 8
  b     wterm_ex_find
  nop
wterm_ex_unknown:
  la    $a0, term_msg_unk
  jal   wterm_append_cstr
  nop
  move  $a0, $s1
  jal   wterm_append_line
  nop
  b     wterm_ex_done
  nop

wterm_ex_found:
  lw    $s7, 4($s3)            # handler address
  # Full-screen interactive tools suspend desktop cleanly via desk_launch.
  la    $t0, command_edit
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_sheet
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_daw
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_ide
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_basic
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_life
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_guess
  beq   $s7, $t0, wterm_ex_fs
  nop
  la    $t0, command_lua
  bne   $s7, $t0, wterm_ex_inline
  nop
  lbu   $t1, 0($s2)
  beq   $t1, $zero, wterm_ex_fs   # interactive Lua REPL runs full-screen
  nop

wterm_ex_inline:
  # Run command right inside WK_TERMINAL by capturing tty_putc!
  la    $t0, wterm_capture_byte
  sw    $t0, tty_out_cb
  sw    $zero, term_esc_state
  jalr  $s7
  nop
  sw    $zero, tty_out_cb
  sw    $zero, term_esc_state
  # Ensure trailing newline if command left cursor mid-line
  lw    $t0, term_cur_col
  beq   $t0, $zero, wterm_ex_done
  nop
  jal   wterm_newline
  nop
  b     wterm_ex_done
  nop

wterm_ex_fs:
  sw    $zero, tty_out_cb
  move  $a0, $s7
  move  $a1, $s2
  jal   desk_launch
  nop
  la    $a0, term_msg_ret
  jal   wterm_append_line
  nop

wterm_ex_done:
  move  $a0, $s6
  jal   wterm_scroll_bottom
  nop
wterm_ex_reset_in:
  sw    $zero, term_in_len
  sw    $zero, term_hist_idx
  la    $t0, term_input
  sb    $zero, 0($t0)
  li    $t0, 1
  sw    $t0, desk_dirty
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s3, 8($sp)
  lw    $s2, 12($sp)
  lw    $s1, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
  nop

# a0 = win id, a1 = key code. Returns v0 = 1 (consumed).
wterm_key:
  addiu $sp, $sp, -16
  sw    $ra, 12($sp)
  sw    $s5, 8($sp)
  sw    $s6, 4($sp)
  sw    $s7, 0($sp)
  move  $s6, $a0               # win id
  move  $s7, $a1               # key

  # PgUp / PgDn / ^U (21) / ^D (4): scroll scrollback buffer
  li    $t0, KEY_PGUP
  beq   $s7, $t0, wterm_k_pgup
  nop
  li    $t0, 21
  bne   $s7, $t0, wterm_k_chk_pd
  nop
wterm_k_pgup:
  move  $a0, $s6
  li    $a1, -8
  jal   wapp_scroll_by
  nop
  li    $v0, 1
  b     wterm_k_done
  nop
wterm_k_chk_pd:
  li    $t0, KEY_PGDN
  beq   $s7, $t0, wterm_k_pgdn
  nop
  li    $t0, 4
  bne   $s7, $t0, wterm_k_up
  nop
wterm_k_pgdn:
  move  $a0, $s6
  li    $a1, 8
  jal   wapp_scroll_by
  nop
  li    $v0, 1
  b     wterm_k_done
  nop

  # Up / Down: command history recall (shared history_buf)
wterm_k_up:
  li    $t0, KEY_UP
  bne   $s7, $t0, wterm_k_down
  nop
  lw    $t0, history_count
  beq   $t0, $zero, wterm_k_ok
  nop
  lw    $t1, term_hist_idx
  addiu $t1, $t1, 1
  slt   $t2, $t0, $t1
  bne   $t2, $zero, wterm_k_ok
  nop
  li    $t2, HISTORY_SLOTS+1
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wterm_k_ok
  nop
  sw    $t1, term_hist_idx
  move  $a0, $t1
  jal   history_fetch
  nop
  beq   $v0, $zero, wterm_k_ok
  nop
  la    $a0, term_input
  move  $a1, $v0
  li    $a2, LINE_CAP-1
  jal   str_copy_n
  nop
  sw    $v0, term_in_len
  b     wterm_k_dirty
  nop
wterm_k_down:
  li    $t0, KEY_DOWN
  bne   $s7, $t0, wterm_k_ctrl
  nop
  lw    $t1, term_hist_idx
  blez  $t1, wterm_k_ok
  nop
  addiu $t1, $t1, -1
  sw    $t1, term_hist_idx
  bne   $t1, $zero, wterm_k_recall
  nop
  sw    $zero, term_in_len
  la    $t0, term_input
  sb    $zero, 0($t0)
  b     wterm_k_dirty
  nop
wterm_k_recall:
  move  $a0, $t1
  jal   history_fetch
  nop
  beq   $v0, $zero, wterm_k_ok
  nop
  la    $a0, term_input
  move  $a1, $v0
  li    $a2, LINE_CAP-1
  jal   str_copy_n
  nop
  sw    $v0, term_in_len
  b     wterm_k_dirty
  nop

wterm_k_ctrl:
  # ^L (12) clear scrollback; ^C (3) cancel current line
  li    $t0, 12
  bne   $s7, $t0, wterm_k_cc
  nop
  jal   wterm_clear
  nop
  b     wterm_k_ok
  nop
wterm_k_cc:
  li    $t0, 3
  bne   $s7, $t0, wterm_k_enter
  nop
  sw    $zero, term_in_len
  sw    $zero, term_hist_idx
  la    $t0, term_input
  sb    $zero, 0($t0)
  b     wterm_k_dirty
  nop
wterm_k_enter:
  li    $t0, 13
  beq   $s7, $t0, wterm_k_run
  nop
  li    $t0, 10
  bne   $s7, $t0, wterm_k_bs
  nop
wterm_k_run:
  move  $a0, $s6
  jal   wterm_exec_line
  nop
  li    $v0, 1
  b     wterm_k_done
  nop
wterm_k_bs:
  li    $t0, 8
  beq   $s7, $t0, wterm_k_dobs
  nop
  li    $t0, 127
  bne   $s7, $t0, wterm_k_char
  nop
wterm_k_dobs:
  lw    $t1, term_in_len
  blez  $t1, wterm_k_ok
  nop
  addiu $t1, $t1, -1
  sw    $t1, term_in_len
  la    $t2, term_input
  addu  $t2, $t2, $t1
  sb    $zero, 0($t2)
  b     wterm_k_dirty
  nop
wterm_k_char:
  li    $t0, 32
  slt   $t1, $s7, $t0
  bne   $t1, $zero, wterm_k_ok
  nop
  li    $t0, 127
  slt   $t1, $s7, $t0
  beq   $t1, $zero, wterm_k_ok
  nop
  lw    $t1, term_in_len
  li    $t2, LINE_CAP-2
  slt   $t3, $t1, $t2
  beq   $t3, $zero, wterm_k_ok
  nop
  la    $t4, term_input
  addu  $t4, $t4, $t1
  sb    $s7, 0($t4)
  sb    $zero, 1($t4)
  addiu $t1, $t1, 1
  sw    $t1, term_in_len
  move  $a0, $s6
  jal   wterm_scroll_bottom
  nop
wterm_k_dirty:
  li    $t0, 1
  sw    $t0, desk_dirty
wterm_k_ok:
  li    $v0, 1
wterm_k_done:
  lw    $s7, 0($sp)
  lw    $s6, 4($sp)
  lw    $s5, 8($sp)
  lw    $ra, 12($sp)
  addiu $sp, $sp, 16
  jr    $ra
  nop
