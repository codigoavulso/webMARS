#MARS-OS 1.3 - একটি সম্পূর্ণ ইন্টারেক্টিভ TTY অপারেটিং পরিবেশ
#টুল খুলুন > TTY ডিভাইস + ANSI টার্মিনাল, MIPS এর সাথে সংযোগ করুন,
#জড়ো করা এবং চালানো; এটি মাউস ডেস্কটপ খোলে। শেলের জন্য টার্মিনাল চালু করুন।
#
#এই ফাইলটি শুধুমাত্র স্থানীয় টেক্সট ধারণ করে। কার্নেল নিজেই বাস করে
#নীচের অংশে অন্তর্ভুক্ত ভাষা নিরপেক্ষ মডিউল:
#mips_os_lib.asm TTY ড্রাইভার, ANSI নিয়ন্ত্রণ, স্ট্রিং, পূর্ণসংখ্যা
#mips_os_fs.asm লেখার যোগ্য RAM ফাইল সিস্টেম এবং এর কমান্ড
#mips_os_apps.asm ক্যালকুলেটর, ব্যানার, ক্যালেন্ডার, গেমস
#mips_os_edit.asm পূর্ণ স্ক্রীন পাঠ্য সম্পাদক
#mips_os_sheet.asm পূর্ণ স্ক্রীন স্প্রেডশীট
#mips_os_basic.asm লাইন সংখ্যাযুক্ত পূর্ণসংখ্যা BASIC দোভাষী
#mips_os_desktop.asm মাউস চালিত প্রোগ্রাম ম্যানেজার এবং উইন্ডোজ
#mips_os_kernel.asm বুট, শেল এবং সিস্টেম কমান্ড

.data

#---- বুট ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 er jonno songlapi TTY poribesh      |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO console, shell, RAM disk o sheba prostut."
msg_disk_ready: .asciiz "[ ok ] RAM disk jukto: "
msg_disk_files: .asciiz " fail, "
msg_hint: .asciiz "Desktop chalu hochchhe. Nirdesher jonno Terminal khulun."
prompt_user: .asciiz "otithi"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- কমান্ডের নাম ----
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

#---- সাহায্য এবং বর্ণনা ----
help_text: .asciiz "Shell nirdesh / MARS-OS\r\n\r\nbebostha: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nproyog: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nbyabohar\r\n  echo LEKHA                   lekha dekhan\r\n  color NAM                    rong: green cyan yellow white red\r\n  cat|wc|head|tail FAIL        RAM disk er fail porun\r\n  touch|rm FAIL                fail toiri ba muchhun\r\n  cp|mv UTSHO GONTOBBO         nokol ba nam bodlan\r\n  write|append FAIL LEKHA      ek sari bodlan ba jog korun\r\n  grep LEKHA FAIL              mela sariguli dekhan\r\n  sort|hexdump FAIL            sajan ba byte dekhan\r\n  basic [FAIL]                 sari nombor shoho purnoshonkhar BASIC\r\n  edit FAIL                    purno pordar shompadok\r\n  sheet FAIL                   purno pordar hisab chhok\r\n  calc A OP B                  purnoshonkhar hisab\r\n  base N                       shonkhar char rup\r\n  banner LEKHA                 5x5 bindu okkhor\r\n  fib N | primes N             shonkhar dhara\r\n  rand N | sleep MS            elo melo shonkha ba opeksha\r\n  life [N] | guess             jiboner khela ba shonkha onuman\r\n"
about_text: .asciiz "MARS-OS holo MIPS assembly te lekha shikkhar kernel. Eti MMIO diye TTY chalay ebong jontrer jonno shomobayi opeksha kore. Ete achhe itihas shoho shell, lekhajoggo RAM disk, shompadok, purnoshonkhar sutrer hisab chhok ebong sari nombor shoho BASIC interpreter.\r\n"
msg_unknown: .asciiz "nirdesh pawa jayni: "

#---- সিস্টেম রিপোর্টিং ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocessor: MIPS32 little-endian / JavaScript\r\nconsole: ANSI TTY / MMIO 0xFFFF0000\r\njontrer jonno shomobayi opeksha\r\n"
sysinfo_commands: .asciiz "chalano nirdesh: "
sysinfo_installed: .asciiz "sthapito nirdesh: "
uptime_prefix: .asciiz "cholar shomoy: "
clock_time_prefix: .asciiz "suchona theke shomoy: "
clock_timer_prefix: .asciiz "gonok / porjay: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "onukoroner shomoy: "
clock_device_offline: .asciiz "Timer bondho. MMIO shomoyer jonno System Clock jukto korun.\r\n"
bench_result_prefix: .asciiz "kormokkhomota: "
bench_ips_suffix: .asciiz " nirdesh/s"
bench_sample_prefix: .asciiz "nomuna: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " nirdesh"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "heap sima: "
mem_stack: .asciiz "stack nirdeshok: "
mem_history: .asciiz "itihas buffer: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " byte"

#---- ক্যালকুলেটর এবং রূপান্তর ----
result_prefix: .asciiz "folafol: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: shunno diye bhag\r\n"
msg_calc_usage: .asciiz "byabohar: calc A OP B   udahoron: calc 0x20 + 22\r\n"
base_decimal: .asciiz "doshomik: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "duimik: "
base_unsigned: .asciiz "chinhohin: "
msg_base_usage: .asciiz "byabohar: base N   udahoron: base 0b1011\r\n"

#---- জেনারেটর এবং গেম ----
msg_rand_usage: .asciiz "byabohar: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "byabohar: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "opeksha shesh\r\n"
msg_fib_usage: .asciiz "byabohar: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "byabohar: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "byabohar: banner LEKHA   okkhor, ongko o faka jayga\r\n"
msg_life_usage: .asciiz "byabohar: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Jiboner khela - projonmo "
life_of: .asciiz " / "
life_done: .asciiz "onukoron shesh\r\n"
guess_intro: .asciiz "1 theke 100 porjonto ekti shonkha shat bare onuman korun.\r\n"
guess_prompt: .asciiz "onuman> "
guess_higher: .asciiz "aro boro\r\n"
guess_lower: .asciiz "aro chhoto\r\n"
guess_won: .asciiz "shothik: "
guess_tries: .asciiz " cheshta\r\n"
guess_lost: .asciiz "Cheshta shesh. Shonkha chhilo "

#---- ইতিহাস ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "itihas faka\r\n"

#---- ফাইল সিস্টেম ----
ls_header: .asciiz "NAM                  AKAR  SARI\r\n"
ls_empty: .asciiz "disk faka\r\n"
msg_file_missing: .asciiz "fail pawa jayni\r\n"
msg_need_name: .asciiz "fail er nam din\r\n"
msg_disk_volatile: .asciiz "[!] RAM disk osthayi. Abar chalu korle poriborton muche jabe.\r\n"
msg_line_too_long: .asciiz "Sari khub lomba\r\n"
msg_name_too_long: .asciiz "Nam shorboccho 19 okkhor\r\n"
msg_file_too_large: .asciiz "Fail shorboccho 1023 byte\r\n"
msg_sort_too_large: .asciiz "sort: 48 sari, proti sarite 63 okkhor\r\n"
edit_buffer_full: .asciiz "Buffer purno. Lekha shongrokkhon ba chhoto korun."
edit_unsaved: .asciiz " Oshongrokkhito poriborton: s rakhun+beron, d bad, onno ki batil "
sheet_cell_too_long: .asciiz "Shorboccho 11 okkhor. Man bodlayni."
sheet_unsaved: .asciiz " Oshongrokkhito poriborton: s rakhun+beron, d bad, onno ki batil "
basic_unsaved: .asciiz "Program shongrokkhito noy: D bad, onno ki batil (SAVE nam)\r\n"
basic_err_line_long: .asciiz "SARI KHUB LOMBA"
help_limits: .asciiz "\r\nsima: nam 19, fail/edit 1023 byte, ghor 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk purno\r\n"
msg_exists: .asciiz "gontobbo agei achhe\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "byabohar: cp UTSHO GONTOBBO\r\n"
msg_move_usage: .asciiz "byabohar: mv UTSHO GONTOBBO\r\n"
msg_write_usage: .asciiz "byabohar: write FAIL LEKHA / append FAIL LEKHA\r\n"
msg_grep_usage: .asciiz "byabohar: grep LEKHA FAIL\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "sari: "
wc_words: .asciiz "  shobdo: "
wc_bytes: .asciiz "  byte: "
df_files: .asciiz "fail: "
df_of: .asciiz " / "
df_bytes: .asciiz "byte: "
df_per_file: .asciiz "proti fail er dharonkshomota: "

#---- প্রম্পট রং ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "byabohar: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "prompter rong bodlechhe\r\n"

#---- প্রক্রিয়া এবং শাটডাউন ----
ps_text: .asciiz " PID  OBOSTHA     KAJ\r\n   1  cholche     init/shell\r\n   2  opeksha     tty-rx\r\n   3  prostut     tty-tx\r\n   4  nishkriyo   ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Bebostha themechhe. Simulator reset korte paren.\r\n"

#---- ক্যালেন্ডার ----
date_prefix: .asciiz "tarikh: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "suchona theke din: "

#---- BASIC দোভাষী ----
basic_banner: .asciiz "MARS-OS BASIC - 64 sari, A..Z (26 purnoshonkha)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAM LOAD NAM BYE | Ctrl-C: thamun\r\n"
basic_ready: .asciiz "PROSTUT.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: shell e firun\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?ABAR LIKHUN\r\n"
basic_break: .asciiz "THAMIYE DEWA HOYECHHE\r\n"
basic_saved: .asciiz "shongrokkhito: "
basic_loaded: .asciiz "pora hoyechhe: "
basic_loaded_tail: .asciiz " sari"
basic_err_prefix: .asciiz "?TRUTI: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / SARI "
basic_err_syntax: .asciiz "BAKKOGOTHON"
basic_err_line: .asciiz "SARI NEI"
basic_err_divzero: .asciiz "SHUNNO DIYE BHAG"
basic_err_stack: .asciiz "STHOR KHUB GOBHIR"
basic_err_next: .asciiz "FOR CHHARA NEXT"
basic_err_return: .asciiz "GOSUB CHHARA RETURN"
basic_err_full: .asciiz "PROGRAM KHUB LOMBA"
msg_basic_usage: .asciiz "byabohar: basic [FAIL]   sari nombor shoho purnoshonkhar BASIC\r\n"

#---- পাঠ্য সম্পাদক ----
edit_title: .asciiz " MARS-OS Lekhar shompadok   "
edit_modified: .asciiz "   [bodlano]"
edit_line_label: .asciiz "sari "
edit_col_label: .asciiz "   kolam "
edit_bytes_label: .asciiz "   byte "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S rakhun ^X rakhun+beron ^Q beron ^K muchhun ^A shuru ^E shesh"
edit_menu: .asciiz " Esc  s rakhun  q beron  x rakhun+beron  d muchhun  t shuru  b shesh "
edit_closed: .asciiz "edit: bondho "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "byabohar: edit FAIL   fail na thakle toiri kore\r\n"

#---- স্প্রেডশীট ----
sheet_title: .asciiz " MARS-OS Hisab chhok   "
sheet_cell_label: .asciiz "ghor "
sheet_content_label: .asciiz "   bishoy: "
sheet_input_label: .asciiz "man> "
sheet_keys: .asciiz "Tir | Enter bodlan | Bksp faka | Esc menu ^S rakhun ^X beron"
sheet_menu: .asciiz " Esc  s rakhun  q beron  x rakhun+beron  c faka  r gonona "
sheet_closed: .asciiz "sheet: bondho "
msg_sheet_usage: .asciiz "byabohar: sheet FAIL   fail na thakle toiri kore\r\n"

#---- জানালাযুক্ত ডেস্কটপ ----
#মেনু বার শিরোনাম এবং মেনু এন্ট্রি. ডেস্কটপ থেকে মেনুগুলি পাড়ায়
#এই স্ট্রিংগুলি, তাই একটি দীর্ঘ অনুবাদ শুধুমাত্র মেনুকে আরও প্রশস্ত করে তোলে।
desktop_start: .asciiz "[ Shuru ]"
mb_system:   .asciiz "Sistem"
mb_programs: .asciiz "Program"
mb_windows:  .asciiz "Janala"
mb_help:     .asciiz "Sahajyo"
mi_about:      .asciiz "Porichoy: MARS-OS"
mi_sysinfo:    .asciiz "Sistemer tottho"
mi_memory:     .asciiz "Smritir hisab"
mi_disk:       .asciiz "Disker byabohar"
mi_restart:    .asciiz "Desktop abar chalan"
mi_shutdown:   .asciiz "Bondho korun"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Lekhar sompadok"
mi_sheet:      .asciiz "Hisaber pata"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Soronjom"
mi_files:      .asciiz "File porichalok"
mi_commands:   .asciiz "Nirdesh talika"
mi_edit_notes: .asciiz "notes.txt khulun"
mi_edit_new:   .asciiz "Notun nothi"
mi_sheet_open: .asciiz "budget.sht khulun"
mi_sheet_new:  .asciiz "Notun pata"
mi_basic_demo: .asciiz "demo.bas khulun"
mi_basic_new:  .asciiz "Khali odhibeshon"
mi_ascii:      .asciiz "ASCII sarani"
mi_life:       .asciiz "Jiboner khela"
mi_guess:      .asciiz "Songkha onuman"
mi_date:       .asciiz "Ghori o calendar"
mi_bench:      .asciiz "Gotir porikkha"
mi_banner:     .asciiz "Boro okkhor"
mi_primes:     .asciiz "Moulik songkha"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Program porichalok"
mi_cascade:    .asciiz "Dhape dhape"
mi_tile:       .asciiz "Pashapashi"
mi_close:      .asciiz "Janala bondho"
mi_close_all:  .asciiz "Shob bondho"
mi_keys:       .asciiz "Keyboard o mouse"

#উইন্ডো শিরোনাম, উইন্ডো ধরনের দ্বারা সূচীকৃত।
wt_programs: .asciiz "Program porichalok"
wt_about:    .asciiz "Porichoy"
wt_files:    .asciiz "File porichalok"
wt_commands: .asciiz "Nirdesh"
wt_system:   .asciiz "Sistem"
wt_help:     .asciiz "Sahajyo"

files_header:    .asciiz "NAM                  MAP"
commands_header: .asciiz "CHALATE CLICK KORUN"
taskbar_hint:    .asciiz "Shironam tanun; # diye map bodlan"
press_any_key:   .asciiz "-- Desktop e firte jekono key chapun --"

sys_line_kernel:  .asciiz "kernel   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "console  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "shell nirdesh"
sys_label_files:    .asciiz "disker file"
sys_label_bytes:    .asciiz "byabohrito byte"
sys_label_windows:  .asciiz "khola janala"

about_l1: .asciiz "MARS-OS desktop"
about_l2: .asciiz ""
about_l3: .asciiz "Janala porichalok, chhobi sajanor angsho o app"
about_l4: .asciiz "shob MIPS assembly te chole."
about_l5: .asciiz "Janala 80x25 ghorer buffer e anka hoy."
about_l6: .asciiz "Shudhu bodlano sari terminal e jay."
about_l7: .asciiz ""
about_l8: .asciiz "Sorate shironam, map bodlate # tanun."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mouse"
help_l2: .asciiz "  Menu: shironam tarpor ekti pod click korun."
help_l3: .asciiz "  Janala bachhun, shironam tene soran."
help_l4: .asciiz "  Map: dan nicher koner # tanun."
help_l5: .asciiz "  [X] bondho kore, taskbar e janala bodlay."
help_l6: .asciiz "  Talika: sari click korun, chaka ghuriye soran."
help_l7: .asciiz "Keyboard"
help_l8: .asciiz "  T/E/W/B  Terminal, Lekhar sompadok, Hisaber pata, BASIC"
help_l9: .asciiz "F/C/I/A/H/P file/nirdesh/sistem/porichoy/sahajyo/program"
help_l10: .asciiz "  S/Tab/X/Q  Shuru, porer, bondho, abar"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS desktop\r\n  MARS-OS desktop khole. Terminal tar ekti program.\r\n  S: Shuru    exit | desktop: desktop e firun\r\n  Menu, janala sorano, map bodlano, shajano o mouse talika.\r\n"

#---- বুট টাইম ডিস্ক ইমেজ ----
#প্রতিটি ব্লক বেয়ার নিউলাইন ব্যবহার করে: RAM ডিস্ক প্লেইন টেক্সট সংরক্ষণ করে এবং
#কনসোল ড্রাইভার হল যা একটি নতুন লাইনকে সিআর প্লাস এলএফ-এ পরিণত করে।
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS disk ke data angshe rakhe.\nFile lekha jay; reset korle prothom disk fire ashe.\nCheshta korun: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Jontro gorte gorte jontro shikhun.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Tukar file\nedit notes.txt\nTir diye soran, Esc diye menu khulun.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:ponno\nB1:poriman\nC1:dam\nD1:mot\nA2:tar\nB2:3\nC2:12\nD2:=B2*C2\nA3:sarkit bord\nB3:2\nC3:45\nD3:=B3*C3\nA5:MOT\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM BORGO O CHOLTI JOGFOL\n20 PRINT \"N\",\"N*N\",\"MOT\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"JOGFOL BORO\"\n90 PRINT \"SHESH\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano dhap shongit jontra "
daw_tempo_text: .asciiz "Loy "
daw_bpm_text: .asciiz " BPM | MIDI shor "
daw_playing_text: .asciiz "BAJCHHE"
daw_ready_text: .asciiz "PROSTUT"
daw_help: .asciiz "Tir/mouse | Space shor | P bajan | D nomuna | C muchhun | I shor | T BPM | Q"
daw_legend: .asciiz "Chhok: X = shor  . = biroti   Proti kolam ekti purno shorer aat bhager ek bhag."
sheet_err_text: .asciiz " #TRUTI"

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
