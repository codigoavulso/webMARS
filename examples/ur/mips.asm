#MARS-OS 1.3 - ایک مکمل انٹرایکٹو TTY آپریٹنگ ماحول
#ٹولز کھولیں > TTY ڈیوائس + ANSI ٹرمینل، MIPS سے جڑیں،
#جمع اور چلائیں؛ یہ ماؤس ڈیسک ٹاپ کو کھولتا ہے۔ شیل کے لیے ٹرمینل لانچ کریں۔
#
#یہ فائل صرف مقامی متن رکھتی ہے۔ دانا خود ہی رہتا ہے۔
#لینگویج نیوٹرل ماڈیول نیچے شامل ہیں:
#mips_os_lib.asm TTY ڈرائیور، ANSI کنٹرول، سٹرنگز، انٹیجرز
#mips_os_fs.asm قابل تحریر RAM فائل سسٹم اور اس کے کمانڈز
#mips_os_apps.asm کیلکولیٹر، بینر، کیلنڈر، گیمز
#mips_os_edit.asm فل سکرین ٹیکسٹ ایڈیٹر
#mips_os_sheet.asm فل سکرین اسپریڈشیٹ
#mips_os_basic.asm لائن نمبر والے عدد عدد BASIC مترجم
#mips_os_desktop.asm ماؤس سے چلنے والا پروگرام مینیجر اور ونڈوز
#mips_os_kernel.asm بوٹ، شیل اور سسٹم کمانڈز

.data

#---- بوٹ ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 ke liye taamuli TTY mahol           |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO console, shell, RAM disk aur khidmaat tayyar hain."
msg_disk_ready: .asciiz "[ ok ] RAM disk munsalik hai: "
msg_disk_files: .asciiz " failen, "
msg_hint: .asciiz "Desktop shuru ho raha hai. Ahkaam ke liye Terminal kholen."
prompt_user: .asciiz "mehmaan"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- کمانڈ کے نام ----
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

#---- مدد اور تفصیل ----
help_text: .asciiz "Shell ke ahkaam / MARS-OS\r\n\r\nnizaam: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nprogram: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nistemal\r\n  echo MATN                    matn dikhayen\r\n  color NAAM                   rang: green cyan yellow white red\r\n  cat|wc|head|tail FILE        RAM disk ki file parhen\r\n  touch|rm FILE                file banayen ya mitayen\r\n  cp|mv MAMBA MANZIL           naqal ya naam badlen\r\n  write|append FILE MATN       ek satr badlen ya joren\r\n  grep MATN FILE               mutabiq satren dikhayen\r\n  sort|hexdump FILE            tarteeb ya byte dikhayen\r\n  basic [FILE]                 satr number wala sahih adadi BASIC\r\n  edit FILE                    poori screen ka matn editor\r\n  sheet FILE                   poori screen ki hisabi jadwal\r\n  calc A OP B                  sahih adadi hisab\r\n  base N                       adad ki chaar sooraten\r\n  banner MATN                  5x5 nuqti huroof\r\n  fib N | primes N             adadi silsilay\r\n  rand N | sleep MS            be tarteeb adad ya intezar\r\n  life [N] | guess             zindagi ka khel ya adad ka andaza\r\n"
about_text: .asciiz "MARS-OS MIPS assembly mein likha gaya taleemi kernel hai. Yeh MMIO se TTY chalata hai aur aalaat ka bahami intezar karta hai. Is mein tareekh wali shell, likhne ke qabil RAM disk, matn editor, sahih adadi formulon ki jadwal aur satr number wala BASIC interpreter hai.\r\n"
msg_unknown: .asciiz "hukm nahin mila: "

#---- سسٹم رپورٹنگ ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocessor: MIPS32 little-endian / JavaScript\r\nconsole: ANSI TTY / MMIO 0xFFFF0000\r\naalaat ka bahami intezar\r\n"
sysinfo_commands: .asciiz "chalae gaye ahkaam: "
sysinfo_installed: .asciiz "nasb shuda ahkaam: "
uptime_prefix: .asciiz "chalne ka waqt: "
clock_time_prefix: .asciiz "ibtida se waqt: "
clock_timer_prefix: .asciiz "shumar / muddat: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "naqali waqt: "
clock_device_offline: .asciiz "Timer band hai. MMIO waqt ke liye System Clock joren.\r\n"
bench_result_prefix: .asciiz "karkardagi: "
bench_ips_suffix: .asciiz " hidayat/s"
bench_sample_prefix: .asciiz "namoona: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " hidayat"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "heap ki had: "
mem_stack: .asciiz "stack ka ishara: "
mem_history: .asciiz "tareekh ka buffer: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " byte"

#---- کیلکولیٹر اور تبادلوں ----
result_prefix: .asciiz "nateeja: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: sifar se taqseem\r\n"
msg_calc_usage: .asciiz "istemal: calc A OP B   misaal: calc 0x20 + 22\r\n"
base_decimal: .asciiz "ashari: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "do adadi: "
base_unsigned: .asciiz "bila alamat: "
msg_base_usage: .asciiz "istemal: base N   misaal: base 0b1011\r\n"

#---- جنریٹرز اور گیمز ----
msg_rand_usage: .asciiz "istemal: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "istemal: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "intezar mukammal\r\n"
msg_fib_usage: .asciiz "istemal: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "istemal: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "istemal: banner MATN   huroof, hindse aur khaali jagah\r\n"
msg_life_usage: .asciiz "istemal: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Zindagi ka khel - nasal "
life_of: .asciiz " / "
life_done: .asciiz "naqal mukammal\r\n"
guess_intro: .asciiz "1 se 100 tak ek adad saat koshishon mein boojhen.\r\n"
guess_prompt: .asciiz "andaza> "
guess_higher: .asciiz "bara\r\n"
guess_lower: .asciiz "chhota\r\n"
guess_won: .asciiz "durust: "
guess_tries: .asciiz " koshishen\r\n"
guess_lost: .asciiz "Koshishen khatam. Adad tha "

#----تاریخ ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "tareekh khaali hai\r\n"

#---- فائل سسٹم ----
ls_header: .asciiz "NAAM                 HAJM  SATREN\r\n"
ls_empty: .asciiz "disk khaali hai\r\n"
msg_file_missing: .asciiz "file nahin mili\r\n"
msg_need_name: .asciiz "file ka naam darkar hai\r\n"
msg_disk_volatile: .asciiz "[!] RAM disk aarzi hai. Dobara shuru karne se tabdeeliyan mit jati hain.\r\n"
msg_line_too_long: .asciiz "Satr bohat lambi hai\r\n"
msg_name_too_long: .asciiz "Naam ki had 19 huroof\r\n"
msg_file_too_large: .asciiz "File ki had 1023 byte\r\n"
msg_sort_too_large: .asciiz "sort: 48 satren, har satr mein 63 huroof\r\n"
edit_buffer_full: .asciiz "Buffer bhar gaya. Matn mehfooz ya mukhtasar karen."
edit_unsaved: .asciiz " Ghair mehfooz tabdeeliyan: s bachayen+niklen, d chhoren, dusri kunji mansookh "
sheet_cell_too_long: .asciiz "Had 11 huroof. Qeemat barqarar hai."
sheet_unsaved: .asciiz " Ghair mehfooz tabdeeliyan: s bachayen+niklen, d chhoren, dusri kunji mansookh "
basic_unsaved: .asciiz "Program mehfooz nahin: D chhoren, dusri kunji mansookh (SAVE naam)\r\n"
basic_err_line_long: .asciiz "SATR BOHAT LAMBI"
help_limits: .asciiz "\r\nhudood: naam 19, file/edit 1023 byte, khana 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk bhar gayi\r\n"
msg_exists: .asciiz "manzil pehle se maujood hai\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "istemal: cp MAMBA MANZIL\r\n"
msg_move_usage: .asciiz "istemal: mv MAMBA MANZIL\r\n"
msg_write_usage: .asciiz "istemal: write FILE MATN / append FILE MATN\r\n"
msg_grep_usage: .asciiz "istemal: grep MATN FILE\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "satren: "
wc_words: .asciiz "  alfaaz: "
wc_bytes: .asciiz "  byte: "
df_files: .asciiz "failen: "
df_of: .asciiz " / "
df_bytes: .asciiz "byte: "
df_per_file: .asciiz "har file ki gunjaish: "

#---- فوری رنگ ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "istemal: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "prompt ka rang badal gaya\r\n"

#---- عمل اور شٹ ڈاؤن ----
ps_text: .asciiz " PID  HALAT       KAAM\r\n   1  jari        init/shell\r\n   2  intezar     tty-rx\r\n   3  tayyar      tty-tx\r\n   4  ghair faal  ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Nizaam ruk gaya hai. Simulator reset kar sakte hain.\r\n"

#---- کیلنڈر ----
date_prefix: .asciiz "tareekh: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "ibtida se din: "

#---- BASIC مترجم ----
basic_banner: .asciiz "MARS-OS BASIC - 64 satren, A..Z (26 sahih adaad)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAAM LOAD NAAM BYE | Ctrl-C: roken\r\n"
basic_ready: .asciiz "TAYYAR.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: shell mein wapasi\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?DOBARA LIKHEN\r\n"
basic_break: .asciiz "RUKAWAT\r\n"
basic_saved: .asciiz "mehfooz kiya: "
basic_loaded: .asciiz "parha gaya: "
basic_loaded_tail: .asciiz " satren"
basic_err_prefix: .asciiz "?KHATA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / SATR "
basic_err_syntax: .asciiz "NAHW"
basic_err_line: .asciiz "SATR MAUJOOD NAHIN"
basic_err_divzero: .asciiz "SIFAR SE TAQSEEM"
basic_err_stack: .asciiz "BOHAT ZYADA DARJAAT"
basic_err_next: .asciiz "FOR KE BAGHAIR NEXT"
basic_err_return: .asciiz "GOSUB KE BAGHAIR RETURN"
basic_err_full: .asciiz "PROGRAM BOHAT LAMBA"
msg_basic_usage: .asciiz "istemal: basic [FILE]   satr number wala sahih adadi BASIC\r\n"

#---- ٹیکسٹ ایڈیٹر ----
edit_title: .asciiz " MARS-OS Matn mudawwin   "
edit_modified: .asciiz "   [tabdeel]"
edit_line_label: .asciiz "satr "
edit_col_label: .asciiz "   sutoon "
edit_bytes_label: .asciiz "   byte "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu ^S:bachayen ^X bachayen+niklen ^Q niklen ^K:mitayen ^A:shuru ^E:aakhir"
edit_menu: .asciiz " Esc  s bachayen  q niklen  x bachayen+niklen  d mitayen  t shuru  b aakhir "
edit_closed: .asciiz "edit: band "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "istemal: edit FILE   file na mile to banata hai\r\n"

#---- اسپریڈشیٹ ----
sheet_title: .asciiz " MARS-OS Hisabi jadwal   "
sheet_cell_label: .asciiz "khana "
sheet_content_label: .asciiz "   mawaad: "
sheet_input_label: .asciiz "qeemat> "
sheet_keys: .asciiz "Teer | Enter badlen | Bksp saaf | Esc menu ^S bachayen ^X niklen"
sheet_menu: .asciiz " Esc  s bachayen  q niklen  x bachayen+niklen  c saaf  r hisab "
sheet_closed: .asciiz "sheet: band "
msg_sheet_usage: .asciiz "istemal: sheet FILE   file na mile to banata hai\r\n"

#---- ونڈو والا ڈیسک ٹاپ ----
#مینو بار کے عنوانات اور مینو اندراجات۔ ڈیسک ٹاپ مینو کو باہر رکھتا ہے۔
#یہ سٹرنگز، لہذا ایک لمبا ترجمہ صرف مینو کو وسیع تر بناتا ہے۔
desktop_start: .asciiz "[ Shuru ]"
mb_system:   .asciiz "Nizam"
mb_programs: .asciiz "Program"
mb_windows:  .asciiz "Khirkian"
mb_help:     .asciiz "Madad"
mi_about:      .asciiz "Taaruf: MARS-OS"
mi_sysinfo:    .asciiz "Nizam ki malumat"
mi_memory:     .asciiz "Yaddasht ki report"
mi_disk:       .asciiz "Disk ka istemal"
mi_restart:    .asciiz "Desktop dobara chalayen"
mi_shutdown:   .asciiz "Band karen"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Matn ka mudir"
mi_sheet:      .asciiz "Hisabi jadwal"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Auzar"
mi_files:      .asciiz "File muntazim"
mi_commands:   .asciiz "Hukmon ki fehrist"
mi_edit_notes: .asciiz "notes.txt kholen"
mi_edit_new:   .asciiz "Nayi dastavez"
mi_sheet_open: .asciiz "budget.sht kholen"
mi_sheet_new:  .asciiz "Naya jadwal"
mi_basic_demo: .asciiz "demo.bas kholen"
mi_basic_new:  .asciiz "Khali ijlas"
mi_ascii:      .asciiz "ASCII jadwal"
mi_life:       .asciiz "Zindagi ka khel"
mi_guess:      .asciiz "Adad boojhen"
mi_date:       .asciiz "Ghari aur taqveem"
mi_bench:      .asciiz "Raftar ki jaanch"
mi_banner:     .asciiz "Bare huroof"
mi_primes:     .asciiz "Awwali adad"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Program muntazim"
mi_cascade:    .asciiz "Seerhi waar"
mi_tile:       .asciiz "Saath saath"
mi_close:      .asciiz "Khirki band karen"
mi_close_all:  .asciiz "Sab band karen"
mi_keys:       .asciiz "Keyboard aur mouse"

#ونڈو ٹائٹلز، ونڈو قسم کے حساب سے ترتیب شدہ۔
wt_programs: .asciiz "Program muntazim"
wt_about:    .asciiz "Taaruf"
wt_files:    .asciiz "File muntazim"
wt_commands: .asciiz "Ahkaam"
wt_system:   .asciiz "Nizam"
wt_help:     .asciiz "Madad"

files_header:    .asciiz "NAAM                 HAJM"
commands_header: .asciiz "CHALANE KO CLICK KAREN"
taskbar_hint:    .asciiz "Unwan khenchen; # se hajm badlen"
press_any_key:   .asciiz "-- Desktop par wapas jane ke liye koi kunji dabayen --"

sys_line_kernel:  .asciiz "markaz   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "console  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "shell ke ahkaam"
sys_label_files:    .asciiz "disk ki filein"
sys_label_bytes:    .asciiz "istemal shuda byte"
sys_label_windows:  .asciiz "khuli khirkian"

about_l1: .asciiz "MARS-OS ka desktop"
about_l2: .asciiz ""
about_l3: .asciiz "Khirki muntazim, tasveer saz aur sab program"
about_l4: .asciiz "MIPS assembly mein chalte hain."
about_l5: .asciiz "Khirkian 80x25 khanon ke buffer mein banti hain."
about_l6: .asciiz "Sirf badli qataren terminal tak jati hain."
about_l7: .asciiz ""
about_l8: .asciiz "Jagah ke liye unwan, hajm ke liye # khenchen."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mouse"
help_l2: .asciiz "  Menu: unwan par click, phir koi mad chunen."
help_l3: .asciiz "  Khirki chunen aur unwan khench kar sarkayen."
help_l4: .asciiz "  Hajm: neeche daen kone ka # khenchen."
help_l5: .asciiz "  [X] band karta hai; taskbar se badlen."
help_l6: .asciiz "  Fehrist: qatar par click, pahie se scroll."
help_l7: .asciiz "Keyboard"
help_l8: .asciiz "  T/E/W/B  Terminal, Matn ka mudir, Hisabi jadwal, BASIC"
help_l9: .asciiz "F/C/I/A/H/P filein/hukm/nizam/taaruf/madad/program"
help_l10: .asciiz "  S/Tab/X/Q  Shuru, agli, band, dobara"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS ka desktop\r\n  MARS-OS desktop kholta hai. Terminal us ka aik program hai.\r\n  S: Shuru    exit | desktop: desktop par lautain\r\n  Menu, khirki ki jagah aur hajm, tiling aur mouse se fehrist.\r\n"

#---- بوٹ ٹائم ڈسک امیج ----
#ہر بلاک میں نئی لائنیں استعمال ہوتی ہیں: RAM ڈسک سادہ متن اور
#کنسول ڈرائیور وہ ہے جو راستے میں ایک نئی لائن کو CR پلس LF میں بدل دیتا ہے۔
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS is disk ko data hisse mein rakhta hai.\nFilein likhi ja sakti hain. Reset karne se ibtidai disk bahal hoti hai.\nAzmayen: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Machine ko bana kar samjhen.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Note ki file\nedit notes.txt\nTeer se harakat, Esc se menu kholen.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:cheez\nB1:miqdar\nC1:qeemat\nD1:kul\nA2:taar\nB2:3\nC2:12\nD2:=B2*C2\nA3:sarkit bord\nB3:2\nC3:45\nD3:=B3*C3\nA5:KUL\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM MURABBA AUR JARI MAJMUA\n20 PRINT \"N\",\"N*N\",\"KUL\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"MAJMUA BARA HAI\"\n90 PRINT \"KHATAM\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano ka marhala waar saaz "
daw_tempo_text: .asciiz "Raftaar "
daw_bpm_text: .asciiz " BPM | MIDI aawaz "
daw_playing_text: .asciiz "BAJ RAHA HAI"
daw_ready_text: .asciiz "TAYYAR"
daw_help: .asciiz "Teer/mouse | Space sur | P bajaen | D namuna | C mitayen | I aawaz | T BPM | Q"
daw_legend: .asciiz "Jaal: X = sur  . = waqfa   Har column poore sur ki muddat ka aathwan hissa hai."
sheet_err_text: .asciiz " #KHATA"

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
