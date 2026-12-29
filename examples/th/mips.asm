#MARS-OS 1.3 - สภาพแวดล้อมการทำงาน TTY แบบโต้ตอบที่สมบูรณ์
#เปิดเครื่องมือ > TTY อุปกรณ์ + ANSI เทอร์มินัล เชื่อมต่อกับ MIPS,
#ประกอบและวิ่ง; มันเปิดเดสก์ท็อปเมาส์ เปิด Terminal สำหรับเชลล์
#
#ไฟล์นี้เก็บเฉพาะข้อความที่แปลแล้วเท่านั้น เคอร์เนลนั้นอาศัยอยู่
#โมดูลภาษาที่เป็นกลางรวมอยู่ที่ด้านล่าง:
#mips_os_lib.asm TTY ไดรเวอร์, การควบคุม ANSI, สตริง, จำนวนเต็ม
#mips_os_fs.asm ระบบไฟล์ RAM แบบเขียนได้และคำสั่งของมัน
#mips_os_apps.asm เครื่องคิดเลข แบนเนอร์ ปฏิทิน เกม
#mips_os_edit.asm โปรแกรมแก้ไขข้อความแบบเต็มหน้าจอ
#mips_os_sheet.asm สเปรดชีตแบบเต็มหน้าจอ
#mips_os_basic.asm บรรทัดเลขจำนวนเต็ม BASIC ล่าม
#mips_os_desktop.asm ตัวจัดการโปรแกรมและ windows ที่ขับเคลื่อนด้วยเมาส์
#mips_os_kernel.asm คำสั่งบูต, เชลล์และคำสั่งระบบ

.data

#---- บูต ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Saphap TTY baep top to samrap MIPS32       |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Khonson MMIO, shell, dit RAM lae borikan phrom."
msg_disk_ready: .asciiz "[ ok ] Chueam dit RAM laeo: "
msg_disk_files: .asciiz " faem, "
msg_hint: .asciiz "Kamlang poet na cho. Poet terminal phuea sai kham sang."
prompt_user: .asciiz "phu yiam"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- ชื่อคำสั่ง ----
cmd_help: .asciiz "help"
cmd_about: .asciiz "about"
cmd_clear: .asciiz "clear"
cmd_echo: .asciiz "echo"
cmd_sysinfo: .asciiz "sysinfo"
cmd_mem: .asciiz "mem"
cmd_uptime: .asciiz "uptime"
cmd_clock: .asciiz "clock"
cmd_date: .asciiz "date"
cmd_bench: .asciiz "bench"
cmd_history: .asciiz "history"
cmd_color: .asciiz "color"
cmd_ps: .asciiz "ps"
cmd_pwd: .asciiz "pwd"
cmd_ls: .asciiz "ls"
cmd_cat: .asciiz "cat"
cmd_touch: .asciiz "touch"
cmd_rm: .asciiz "rm"
cmd_cp: .asciiz "cp"
cmd_mv: .asciiz "mv"
cmd_write: .asciiz "write"
cmd_append: .asciiz "append"
cmd_wc: .asciiz "wc"
cmd_head: .asciiz "head"
cmd_tail: .asciiz "tail"
cmd_grep: .asciiz "grep"
cmd_sort: .asciiz "sort"
cmd_hexdump: .asciiz "hexdump"
cmd_df: .asciiz "df"
cmd_edit: .asciiz "edit"
cmd_sheet: .asciiz "sheet"
cmd_calc: .asciiz "calc"
cmd_base: .asciiz "base"
cmd_ascii: .asciiz "ascii"
cmd_banner: .asciiz "banner"
cmd_fib: .asciiz "fib"
cmd_primes: .asciiz "primes"
cmd_rand: .asciiz "rand"
cmd_sleep: .asciiz "sleep"
cmd_life: .asciiz "life"
cmd_guess: .asciiz "guess"
cmd_reboot: .asciiz "reboot"
cmd_basic: .asciiz "basic"
cmd_shutdown: .asciiz "shutdown"
cmd_desktop: .asciiz "desktop"
cmd_exit: .asciiz "exit"

#---- ช่วยเหลือและคำอธิบาย ----
help_text: .asciiz "Kham sang shell / MARS-OS\r\n\r\nrabop: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndit: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nprokraem: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nwithi chai\r\n  echo KHOKHWAM                sadaeng khokhwam\r\n  color CHUE                   si: green cyan yellow white red\r\n  cat|wc|head|tail FAEM        an faem nai dit RAM\r\n  touch|rm FAEM                sang rue lop faem\r\n  cp|mv TON THANG PLAI THANG   samnao rue plian chue\r\n  write|append FAEM KHOKHWAM   thaen rue phoem nueng banthat\r\n  grep KHOKHWAM FAEM           sadaeng banthat thi trong\r\n  sort|hexdump FAEM            riang banthat rue sadaeng bai\r\n  basic [FAEM]                 BASIC lek chamnuan tem mi lek banthat\r\n  edit FAEM                    tua kaekhai khokhwam tem cho\r\n  sheet FAEM                   tarang khamnuan tem cho\r\n  calc A OP B                  khamnuan chamnuan tem\r\n  base N                       si rup baep tua lek\r\n  banner KHOKHWAM              tua akson chut 5x5\r\n  fib N | primes N             lamdap lek\r\n  rand N | sleep MS            lek sum rue ro\r\n  life [N] | guess             kem chiwit rue thai lek\r\n"
about_text: .asciiz "MARS-OS pen kernel samrap kan rian khian duai assembly MIPS. Khwuapkhum TTY phan MMIO lae ro uppakon baep ruam mue. Mi shell phrom prawat, dit RAM thi khian dai, tua kaekhai khokhwam, tarang sut chamnuan tem lae tua plae BASIC thi mi lek banthat.\r\n"
msg_unknown: .asciiz "mai phop kham sang: "

#---- การรายงานระบบ ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\ntua pramuan phon: MIPS32 little-endian / JavaScript\r\nkhonson: ANSI TTY / MMIO 0xFFFF0000\r\nro uppakon baep ruam mue\r\n"
sysinfo_commands: .asciiz "kham sang thi tham laeo: "
sysinfo_installed: .asciiz "kham sang thi tit tang: "
uptime_prefix: .asciiz "wela thi tham ngan: "
clock_time_prefix: .asciiz "wela chak chut roem: "
clock_timer_prefix: .asciiz "tua nap / khap: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "wela chamlong: "
clock_device_offline: .asciiz "Tua chap wela mai tham ngan. Chueam System Clock phuea chai wela MMIO.\r\n"
bench_result_prefix: .asciiz "kan thotsop khwam reo: "
bench_ips_suffix: .asciiz " kham sang khrueang/s"
bench_sample_prefix: .asciiz "tua yang: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " kham sang khrueang"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "khopkhet heap: "
mem_stack: .asciiz "tua chi stack: "
mem_history: .asciiz "buf fer prawat: "
mem_disk: .asciiz "dit RAM: "
bytes_suffix: .asciiz " bai"

#---- เครื่องคิดเลขและการแปลง ----
result_prefix: .asciiz "phon lap: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: han duai sun\r\n"
msg_calc_usage: .asciiz "withi chai: calc A OP B   tua yang: calc 0x20 + 22\r\n"
base_decimal: .asciiz "than sip: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "than song: "
base_unsigned: .asciiz "mai mi khrueang mai: "
msg_base_usage: .asciiz "withi chai: base N   tua yang: base 0b1011\r\n"

#---- เครื่องปั่นไฟและเกม ----
msg_rand_usage: .asciiz "withi chai: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "withi chai: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "mot wela ro\r\n"
msg_fib_usage: .asciiz "withi chai: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "withi chai: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "withi chai: banner KHOKHWAM   tua akson, tua lek lae chong wang\r\n"
msg_life_usage: .asciiz "withi chai: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Kem chiwit - run "
life_of: .asciiz " / "
life_done: .asciiz "chop kan chamlong\r\n"
guess_intro: .asciiz "Thai tua lek 1 thueng 100 phainai chet khrang.\r\n"
guess_prompt: .asciiz "thai> "
guess_higher: .asciiz "mak kwa\r\n"
guess_lower: .asciiz "noi kwa\r\n"
guess_won: .asciiz "thuk tong: "
guess_tries: .asciiz " khrang\r\n"
guess_lost: .asciiz "Mot sit laeo. Tua lek khue "

#---- ประวัติศาสตร์ ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "prawat wang\r\n"

#---- ระบบไฟล์ ----
ls_header: .asciiz "CHUE                 KHANAT  BANTHAT\r\n"
ls_empty: .asciiz "dit wang\r\n"
msg_file_missing: .asciiz "mai phop faem\r\n"
msg_need_name: .asciiz "tong mi chue faem\r\n"
msg_disk_volatile: .asciiz "[!] Dit RAM chua khrao. Roem mai laeo kan kaekhai cha hai.\r\n"
msg_line_too_long: .asciiz "Banthat yao koen pai\r\n"
msg_name_too_long: .asciiz "Chue faem mai koen 19 tua\r\n"
msg_file_too_large: .asciiz "Faem mai koen 1023 bai\r\n"
msg_sort_too_large: .asciiz "sort: 48 banthat, banthat la 63 tua\r\n"
edit_buffer_full: .asciiz "Buf fer tem. Banthuek rue yo khokhwam."
edit_unsaved: .asciiz " Yang mai banthuek: s kep+ok, d thing, pum uen yok loek "
sheet_cell_too_long: .asciiz "Mai koen 11 tua. Kha doem mai plian."
sheet_unsaved: .asciiz " Yang mai banthuek: s kep+ok, d thing, pum uen yok loek "
basic_unsaved: .asciiz "Prokraem yang mai banthuek: D thing, pum uen yok loek (SAVE chue)\r\n"
basic_err_line_long: .asciiz "BANTHAT YAO KOEN"
help_limits: .asciiz "\r\nkhit chamkat: chue 19, faem/edit 1023 bai, chong 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "dit tem\r\n"
msg_exists: .asciiz "plai thang mi yu laeo\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "withi chai: cp TON THANG PLAI THANG\r\n"
msg_move_usage: .asciiz "withi chai: mv TON THANG PLAI THANG\r\n"
msg_write_usage: .asciiz "withi chai: write FAEM KHOKHWAM / append FAEM KHOKHWAM\r\n"
msg_grep_usage: .asciiz "withi chai: grep KHOKHWAM FAEM\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "banthat: "
wc_words: .asciiz "  kham: "
wc_bytes: .asciiz "  bai: "
df_files: .asciiz "faem: "
df_of: .asciiz " / "
df_bytes: .asciiz "bai: "
df_per_file: .asciiz "khwam chu to faem: "

#---- สีแจ้ง ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "withi chai: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "plian si prompt laeo\r\n"

#---- กระบวนการและการปิดระบบ ----
ps_text: .asciiz " PID  SATHANA     NGAN\r\n   1  kamlang thaminit/shell\r\n   2  ro          tty-rx\r\n   3  phrom       tty-tx\r\n   4  wang        ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Rabop yut laeo. Tang tua chamlong mai dai.\r\n"

#---- ปฏิทิน ----
date_prefix: .asciiz "wan thi: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "chamnuan wan chak chut roem: "

#---- BASIC ล่าม ----
basic_banner: .asciiz "MARS-OS BASIC - 64 banthat, A..Z (26 chamnuan tem)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE CHUE LOAD CHUE BYE | Ctrl-C: yut\r\n"
basic_ready: .asciiz "PHROM.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: klap su shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?SAI MAI\r\n"
basic_break: .asciiz "YUT LAEO\r\n"
basic_saved: .asciiz "banthuek thi: "
basic_loaded: .asciiz "an laeo: "
basic_loaded_tail: .asciiz " banthat"
basic_err_prefix: .asciiz "?KHO PHIT PHLAT: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / BANTHAT "
basic_err_syntax: .asciiz "WAIYAKON"
basic_err_line: .asciiz "MAI PHOP BANTHAT"
basic_err_divzero: .asciiz "HAN DUAI SUN"
basic_err_stack: .asciiz "SON KAN MAK KOEN"
basic_err_next: .asciiz "NEXT MAI MI FOR"
basic_err_return: .asciiz "RETURN MAI MI GOSUB"
basic_err_full: .asciiz "PROKRAEM YAO KOEN"
msg_basic_usage: .asciiz "withi chai: basic [FAEM]   BASIC lek chamnuan tem mi lek banthat\r\n"

#---- โปรแกรมแก้ไขข้อความ ----
edit_title: .asciiz " MARS-OS Tua kaekhai   "
edit_modified: .asciiz "   [kaekhai]"
edit_line_label: .asciiz "banthat "
edit_col_label: .asciiz "   kholam "
edit_bytes_label: .asciiz "   bai "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S kep ^X kep+ok ^Q ok ^K lop ^A ton ^E thai"
edit_menu: .asciiz " Esc  s kep  q ok  x kep+ok  d lop  t ton  b thai "
edit_closed: .asciiz "edit: pit laeo "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "withi chai: edit FAEM   sang faem tha yang mai mi\r\n"

#---- สเปรดชีต ----
sheet_title: .asciiz " MARS-OS Tarang khamnuan   "
sheet_cell_label: .asciiz "chong "
sheet_content_label: .asciiz "   nuea ha: "
sheet_input_label: .asciiz "kha> "
sheet_keys: .asciiz "Luk son | Enter kaekhai | Bksp lang | Esc menu ^S kep ^X ok"
sheet_menu: .asciiz " Esc  s kep  q ok  x kep+ok  c lang  r khamnuan "
sheet_closed: .asciiz "sheet: pit laeo "
msg_sheet_usage: .asciiz "withi chai: sheet FAEM   sang faem tha yang mai mi\r\n"

#---- เดสก์ท็อปที่มีหน้าต่าง ----
#ชื่อแถบเมนูและรายการเมนู เดสก์ท็อปจะวางเมนูต่างๆ ออกมา
#สตริงเหล่านี้ ดังนั้นการแปลที่ยาวขึ้นจะทำให้เมนูกว้างขึ้นเท่านั้น
desktop_start: .asciiz "[ Roem ]"
mb_system:   .asciiz "Rabop"
mb_programs: .asciiz "Prokraem"
mb_windows:  .asciiz "Nataang"
mb_help:     .asciiz "Chuai"
mi_about:      .asciiz "Kiao kap MARS-OS"
mi_sysinfo:    .asciiz "Khomun rabop"
mi_memory:     .asciiz "Raingan nuai khwam cham"
mi_disk:       .asciiz "Kan chai dis"
mi_restart:    .asciiz "Roem desktop mai"
mi_shutdown:   .asciiz "Pit khrueang"
mi_terminal:   .asciiz "Thoeminoen"
mi_editor:     .asciiz "Tua kaekhai khokhwam"
mi_sheet:      .asciiz "Tarang khamnuan"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Khrueang mue"
mi_files:      .asciiz "Tua chatkan faem"
mi_commands:   .asciiz "Raikan khamsang"
mi_edit_notes: .asciiz "Poet notes.txt"
mi_edit_new:   .asciiz "Ekkasan mai"
mi_sheet_open: .asciiz "Poet budget.sht"
mi_sheet_new:  .asciiz "Tarang mai"
mi_basic_demo: .asciiz "Poet demo.bas"
mi_basic_new:  .asciiz "Session wang"
mi_ascii:      .asciiz "Tarang ASCII"
mi_life:       .asciiz "Kem chiwit"
mi_guess:      .asciiz "Thai tua lek"
mi_date:       .asciiz "Nalika lae patithin"
mi_bench:      .asciiz "Thotsop khwam reo"
mi_banner:     .asciiz "Tua akson yai"
mi_primes:     .asciiz "Chamnuan chapho"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Tua chatkan prokraem"
mi_cascade:    .asciiz "Ri ang son"
mi_tile:       .asciiz "Ri ang chit"
mi_close:      .asciiz "Pit nataang"
mi_close_all:  .asciiz "Pit thangmot"
mi_keys:       .asciiz "Paen phim lae mao"

#ชื่อหน้าต่าง จัดทำดัชนีตามประเภทหน้าต่าง
wt_programs: .asciiz "Tua chatkan prokraem"
wt_about:    .asciiz "Kiao kap"
wt_files:    .asciiz "Tua chatkan faem"
wt_commands: .asciiz "Khamsang"
wt_system:   .asciiz "Rabop"
wt_help:     .asciiz "Chuai"

files_header:    .asciiz "CHUE                 KHANAT"
commands_header: .asciiz "KHLIK PHUEA THAMNGAN"
taskbar_hint:    .asciiz "Lak hua rueang; lak # phuea prap khanat"
press_any_key:   .asciiz "-- Kot pum dai ko dai phuea klap su desktop --"

sys_line_kernel:  .asciiz "kernel   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "khonson  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "khamsang shell"
sys_label_files:    .asciiz "faem nai dis"
sys_label_bytes:    .asciiz "bai thi chai"
sys_label_windows:  .asciiz "nataang thi poet"

about_l1: .asciiz "Desktop MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Tua chatkan nataang, tua phasom phap lae app"
about_l4: .asciiz "thangmot thamngan duai assembly MIPS."
about_l5: .asciiz "Nataang wat nai buffer 80x25 chong."
about_l6: .asciiz "Song chapho thaeo thi plian pai thoeminoen."
about_l7: .asciiz ""
about_l8: .asciiz "Lak hua rueang phuea yai, lak # phuea prap khanat."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mao"
help_l2: .asciiz "  Menu: khlik hua kho laeo khlik raikan."
help_l3: .asciiz "  Khlik lueak nataang, lak hua rueang phuea yai."
help_l4: .asciiz "  Prap khanat: lak # mum lang khwa."
help_l5: .asciiz "  Khlik [X] phuea pit, thaeop ngan phuea salap."
help_l6: .asciiz "  Raikan: khlik thaeo, mun lo phuea luean."
help_l7: .asciiz "Paen phim"
help_l8: .asciiz "T/E/W/B: thoeminoen/kaekhai/tarang/BASIC"
help_l9: .asciiz "F/C/I/A/H/P faem/khamsang/rabop/khomun/chuai/prokraem"
help_l10: .asciiz "  S/Tab/X/Q  Roem, that pai, pit, roem mai"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nDesktop MARS-OS\r\n  MARS-OS roem thi desktop. Thoeminoen pen prokraem nueng.\r\n  S: Roem    exit | desktop: klap su desktop\r\n  Menu, nataang yai lae prap khanat, riang lae raikan duai mao.\r\n"

#---- อิมเมจดิสก์เวลาบูต ----
#ทุกบล็อกใช้บรรทัดใหม่เปล่า: ดิสก์ RAM เก็บข้อความธรรมดาและ
#ไดรเวอร์คอนโซลคือสิ่งที่เปลี่ยนบรรทัดใหม่เป็น CR บวก LF ในทางออก
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS kep dis ni wai nai suan khomun.\nKhian faem dai. Reset laeo dis klap su saphap doem.\nLong: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Rianru khrueang duai kan sang khrueang.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Faem banthuek\nedit notes.txt\nPum lukson phuea yai, Esc poet menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:sinkha\nB1:chamnuan\nC1:rakha\nD1:ruam\nA2:sai fai\nB2:3\nC2:12\nD2:=B2*C2\nA3:phaeng\nB3:2\nC3:45\nD3:=B3*C3\nA5:RUAM\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM KAMLANG SONG LAE PHON RUAM SASOM\n20 PRINT \"N\",\"N*N\",\"RUAM\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"PHON RUAM MAK\"\n90 PRINT \"SET LAEO\"\n100 END\n"


rom_lua_name: .asciiz "demo.lua"
rom_lua_text: .asciiz "-- MARS-OS Lua demo\nfunction fact(n)\n  if n <= 1 then return 1 end\n  return n * fact(n - 1)\nend\nlocal s = 0\nfor i = 1, 6 do\n  s = s + i * i\n  print(\"i=\" .. i, \"sq=\" .. (i*i), \"sum=\" .. s)\nend\nprint(\"fact(5)=\" .. fact(5))\n"
.align 2
rom_table:
  .word rom_readme_name, rom_readme_text
  .word rom_motd_name,   rom_motd_text
  .word rom_notes_name,  rom_notes_text
  .word rom_sheet_name,  rom_sheet_text
  .word rom_basic_name,  rom_basic_text
  .word rom_lua_name,   rom_lua_text
  .word 0, 0

daw_title: .asciiz " MARS-OS Mini-DAW  |  Tua riang siang pen khan MIPS Piano "
daw_tempo_text: .asciiz "Khwam reo "
daw_bpm_text: .asciiz " BPM | siang MIDI "
daw_playing_text: .asciiz "KAMLANG LEN"
daw_ready_text: .asciiz "PHROM"
daw_help: .asciiz "Luk son/mau | Space not | P len | D tua yang | C lop | I siang | T BPM | Q"
daw_legend: .asciiz "Tarang: X = not  . = chut phak   Nueng kholam thao kap not khabet nueng chan."
sheet_err_text: .asciiz "  #PHIT"

.include "mips_os_lib.asm"
.include "mips_os_fs.asm"
.include "mips_os_apps.asm"
.include "mips_os_edit.asm"
.include "mips_os_sheet.asm"
.include "mips_os_basic.asm"
.include "mips_os_daw.asm"
.include "mips_os_lua.asm"
.include "mips_os_ide.asm"
.include "mips_os_desktop.asm"
.include "mips_os_kernel.asm"
