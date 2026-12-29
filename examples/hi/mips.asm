#MARS-ओएस 1.0 - एक पूर्ण इंटरैक्टिव TTY ऑपरेटिंग वातावरण
#टूल खोलें > TTY डिवाइस + ANSI टर्मिनल, MIPS से कनेक्ट करें,
#इकट्ठा करना और चलाना; यह माउस डेस्कटॉप खोलता है. शेल के लिए टर्मिनल लॉन्च करें।
#
#यह फ़ाइल केवल स्थानीयकृत पाठ रखती है। कर्नेल स्वयं में रहता है
#नीचे शामिल भाषा तटस्थ मॉड्यूल:
#mips_os_lib.asm TTY ड्राइवर, ANSI नियंत्रण, स्ट्रिंग्स, पूर्णांक
#mips_os_fs.asm लिखने योग्य RAM फ़ाइल सिस्टम और उसके आदेश
#mips_os_apps.asm कैलकुलेटर, बैनर, कैलेंडर, गेम्स
#mips_os_edit.asm पूर्ण स्क्रीन पाठ संपादक
#mips_os_शीट.asm पूर्ण स्क्रीन स्प्रेडशीट
#mips_os_basic.asm पंक्ति क्रमांकित पूर्णांक BASIC दुभाषिया
#mips_os_desktop.asm माउस चालित प्रोग्राम मैनेजर और विंडोज़
#mips_os_kernel.asm बूट, शेल और सिस्टम कमांड

.data

#---- बूट ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 ke liye samvaadi TTY vatavaran      |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO console, shell, RAM disk aur sevaen taiyar hain."
msg_disk_ready: .asciiz "[ ok ] RAM disk judi: "
msg_disk_files: .asciiz " failen, "
msg_hint: .asciiz "Desktop khul raha hai. Aadesh ke liye Terminal kholen."
prompt_user: .asciiz "atithi"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- कमांड नाम ----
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

#---- सहायता और विवरण ----
help_text: .asciiz "Shell ke aadesh / MARS-OS\r\n\r\ntantra: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nanuprayog: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nprayog\r\n  echo PAATH                   paath dikhayen\r\n  color NAAM                   rang: green cyan yellow white red\r\n  cat|wc|head|tail FAIL        RAM disk ki fail padhen\r\n  touch|rm FAIL                fail banaen ya hataen\r\n  cp|mv SROT LAKSHYA           nakal karen ya naam badlen\r\n  write|append FAIL PAATH      pankti badlen ya joden\r\n  grep PAATH FAIL              mel khati panktiyan dikhayen\r\n  sort|hexdump FAIL            kram mein rakhen ya byte dikhayen\r\n  basic [FAIL]                 pankti sankhya wala purnank BASIC\r\n  edit FAIL                    poore parde ka paath sampadak\r\n  sheet FAIL                   poore parde ki ganana talika\r\n  calc A OP B                  purnank ganana\r\n  base N                       sankhya ke char roop\r\n  banner PAATH                 5x5 bindu akshar\r\n  fib N | primes N             sankhya shrinkhala\r\n  rand N | sleep MS            yadrichchhik purnank ya pratiksha\r\n  life [N] | guess             jeevan ka khel ya sankhya boojhen\r\n"
about_text: .asciiz "MARS-OS MIPS assembly mein likha ek shikshan kernel hai. Yah MMIO se TTY chalata hai aur upkaranon ki sahakari pratiksha karta hai. Ismein itihaas sahit shell, likhne yogya RAM disk, paath sampadak, purnank sutron ki talika aur pankti sankhya wala BASIC interpreter hai.\r\n"
msg_unknown: .asciiz "aadesh nahin mila: "

#---- सिस्टम रिपोर्टिंग ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocessor: MIPS32 little-endian / JavaScript\r\nconsole: ANSI TTY / MMIO 0xFFFF0000\r\nupkaranon ki sahakari pratiksha\r\n"
sysinfo_commands: .asciiz "chale hue aadesh: "
sysinfo_installed: .asciiz "sthapit aadesh: "
uptime_prefix: .asciiz "chalu samay: "
clock_time_prefix: .asciiz "aarambh se samay: "
clock_timer_prefix: .asciiz "ganak / avadhi: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "anukaraniya samay: "
clock_device_offline: .asciiz "Timer band hai. MMIO samay ke liye System Clock joden.\r\n"
bench_result_prefix: .asciiz "pradarshan parikshan: "
bench_ips_suffix: .asciiz " nirdesh/s"
bench_sample_prefix: .asciiz "namuna: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " nirdesh"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "heap ki seema: "
mem_stack: .asciiz "stack soochak: "
mem_history: .asciiz "itihaas buffer: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " byte"

#---- कैलकुलेटर और रूपांतरण ----
result_prefix: .asciiz "parinaam: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: shoonya se bhaag\r\n"
msg_calc_usage: .asciiz "prayog: calc A OP B   udaharan: calc 0x20 + 22\r\n"
base_decimal: .asciiz "dashamlav: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "dviadhari: "
base_unsigned: .asciiz "chihn rahit: "
msg_base_usage: .asciiz "prayog: base N   udaharan: base 0b1011\r\n"

#---- जेनरेटर और गेम ----
msg_rand_usage: .asciiz "prayog: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "prayog: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "pratiksha poori\r\n"
msg_fib_usage: .asciiz "prayog: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "prayog: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "prayog: banner PAATH   akshar, ank aur khaali sthan\r\n"
msg_life_usage: .asciiz "prayog: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Jeevan ka khel - peedhi "
life_of: .asciiz " / "
life_done: .asciiz "anukaran poora\r\n"
guess_intro: .asciiz "1 se 100 tak ek sankhya saat prayason mein boojhen.\r\n"
guess_prompt: .asciiz "anuman> "
guess_higher: .asciiz "aur badi\r\n"
guess_lower: .asciiz "aur chhoti\r\n"
guess_won: .asciiz "sahi: "
guess_tries: .asciiz " prayas\r\n"
guess_lost: .asciiz "Prayas samaapt. Sankhya thi "

#---- इतिहास ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "itihaas khaali hai\r\n"

#---- फ़ाइल सिस्टम ----
ls_header: .asciiz "NAAM                 AAKAR  PANKTIYAN\r\n"
ls_empty: .asciiz "disk khaali hai\r\n"
msg_file_missing: .asciiz "fail nahin mili\r\n"
msg_need_name: .asciiz "fail ka naam chahiye\r\n"
msg_disk_volatile: .asciiz "[!] RAM disk asthayi hai. Dobara chalaane par badlav mit jaate hain.\r\n"
msg_line_too_long: .asciiz "Pankti bahut lambi\r\n"
msg_name_too_long: .asciiz "Naam adhiktam 19 akshar\r\n"
msg_file_too_large: .asciiz "Fail adhiktam 1023 byte\r\n"
msg_sort_too_large: .asciiz "sort: adhiktam 48 panktiyan, har mein 63 akshar\r\n"
edit_buffer_full: .asciiz "Buffer bhara hai. Sahejen ya paath chhota karen."
edit_unsaved: .asciiz " Badlav nahin saheje: s sahejen+niklen, d tyagen, anya kunji radd kare "
sheet_cell_too_long: .asciiz "11 akshar ki seema. Maan nahin badla."
sheet_unsaved: .asciiz " Badlav nahin saheje: s sahejen+niklen, d tyagen, anya kunji radd kare "
basic_unsaved: .asciiz "Program nahin saheja: D tyagen, anya kunji radd kare (SAVE naam)\r\n"
basic_err_line_long: .asciiz "PANKTI BAHUT LAMBI"
help_limits: .asciiz "\r\nseemaen: naam 19, fail/edit 1023 byte, khana 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk bhari hai\r\n"
msg_exists: .asciiz "lakshya pehle se hai\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "prayog: cp SROT LAKSHYA\r\n"
msg_move_usage: .asciiz "prayog: mv SROT LAKSHYA\r\n"
msg_write_usage: .asciiz "prayog: write FAIL PAATH / append FAIL PAATH\r\n"
msg_grep_usage: .asciiz "prayog: grep PAATH FAIL\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "panktiyan: "
wc_words: .asciiz "  shabd: "
wc_bytes: .asciiz "  byte: "
df_files: .asciiz "failen: "
df_of: .asciiz " / "
df_bytes: .asciiz "byte: "
df_per_file: .asciiz "prati fail kshamata: "

#---- शीघ्र रंग ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "prayog: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "prompt ka rang badla\r\n"

#---- प्रक्रियाएं और शटडाउन ----
ps_text: .asciiz " PID  AVASTHA     KARYA\r\n   1  chalu       init/shell\r\n   2  pratiksha   tty-rx\r\n   3  taiyar      tty-tx\r\n   4  nishkriya   ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Tantra ruk gaya. Ab simulator reset kar sakte hain.\r\n"

#---- कैलेंडर ----
date_prefix: .asciiz "tithi: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "aarambh se din: "

#---- BASIC दुभाषिया ----
basic_banner: .asciiz "MARS-OS BASIC - 64 panktiyan, A..Z (26 purnank)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAAM LOAD NAAM BYE | Ctrl-C: roken\r\n"
basic_ready: .asciiz "TAIYAR.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: shell mein vaapas\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?PHIR LIKHEN\r\n"
basic_break: .asciiz "ROKA GAYA\r\n"
basic_saved: .asciiz "yahan saheja: "
basic_loaded: .asciiz "load kiya: "
basic_loaded_tail: .asciiz " panktiyan"
basic_err_prefix: .asciiz "?TRUTI: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / PANKTI "
basic_err_syntax: .asciiz "VAAKYAVINYAS"
basic_err_line: .asciiz "PANKTI NAHIN MILI"
basic_err_divzero: .asciiz "SHOONYA SE BHAAG"
basic_err_stack: .asciiz "BAHUT GAHRA NESTING"
basic_err_next: .asciiz "FOR BINA NEXT"
basic_err_return: .asciiz "GOSUB BINA RETURN"
basic_err_full: .asciiz "PROGRAM BAHUT LAMBA"
msg_basic_usage: .asciiz "prayog: basic [FAIL]   pankti sankhya wala purnank BASIC\r\n"

#---- पाठ संपादक ----
edit_title: .asciiz " MARS-OS Paath sampadak   "
edit_modified: .asciiz "   [badla]"
edit_line_label: .asciiz "pankti "
edit_col_label: .asciiz "   stambh "
edit_bytes_label: .asciiz "   byte "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S sahejen ^X sahejen+niklen ^Q niklen ^K mitaen ^A shuru ^E ant"
edit_menu: .asciiz " Esc  s sahejen  q niklen  x sahejen+niklen  d mitaen  t shuru  b ant "
edit_closed: .asciiz "edit: band "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "prayog: edit FAIL   fail na mile to banata hai\r\n"

#---- स्प्रेडशीट ----
sheet_title: .asciiz " MARS-OS Ganana talika   "
sheet_cell_label: .asciiz "khana "
sheet_content_label: .asciiz "   saamagri: "
sheet_input_label: .asciiz "maan> "
sheet_keys: .asciiz "Teer | Enter badlen | Bksp saaf | Esc menu ^S sahejen ^X niklen"
sheet_menu: .asciiz " Esc  s sahejen  q niklen  x sahejen+niklen  c saaf  r phir ginen "
sheet_closed: .asciiz "sheet: band "
msg_sheet_usage: .asciiz "prayog: sheet FAIL   fail na mile to banata hai\r\n"

#---- विंडोड डेस्कटॉप ----
#मेनू बार शीर्षक और मेनू प्रविष्टियाँ। डेस्कटॉप मेनू को बाहर निकालता है
#ये तार, इसलिए लंबा अनुवाद केवल मेनू को व्यापक बनाता है।
desktop_start: .asciiz "[ Shuru ]"
mb_system:   .asciiz "Tantra"
mb_programs: .asciiz "Karyakram"
mb_windows:  .asciiz "Khidkiyan"
mb_help:     .asciiz "Sahayata"
mi_about:      .asciiz "Parichay: MARS-OS"
mi_sysinfo:    .asciiz "Tantra ki jankari"
mi_memory:     .asciiz "Smriti vivaran"
mi_disk:       .asciiz "Disk ka upyog"
mi_restart:    .asciiz "Desktop phir chalayen"
mi_shutdown:   .asciiz "Band karen"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Path sampadak"
mi_sheet:      .asciiz "Gananaa patrak"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Upkaran"
mi_files:      .asciiz "File prabandhak"
mi_commands:   .asciiz "Aadesh suchi"
mi_edit_notes: .asciiz "notes.txt kholen"
mi_edit_new:   .asciiz "Naya dastavez"
mi_sheet_open: .asciiz "budget.sht kholen"
mi_sheet_new:  .asciiz "Naya patrak"
mi_basic_demo: .asciiz "demo.bas kholen"
mi_basic_new:  .asciiz "Khali satra"
mi_ascii:      .asciiz "ASCII talika"
mi_life:       .asciiz "Jeevan ka khel"
mi_guess:      .asciiz "Sankhya boojhen"
mi_date:       .asciiz "Ghadi aur calendar"
mi_bench:      .asciiz "Gati parikshan"
mi_banner:     .asciiz "Bade akshar"
mi_primes:     .asciiz "Abhajya sankhyayen"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Karyakram prabandhak"
mi_cascade:    .asciiz "Sopaan"
mi_tile:       .asciiz "Sath sath"
mi_close:      .asciiz "Khidki band karen"
mi_close_all:  .asciiz "Sab band karen"
mi_keys:       .asciiz "Kunji-patal aur mouse"

#विंडो शीर्षक, विंडो प्रकार द्वारा अनुक्रमित।
wt_programs: .asciiz "Karyakram prabandhak"
wt_about:    .asciiz "Parichay"
wt_files:    .asciiz "File prabandhak"
wt_commands: .asciiz "Aadesh"
wt_system:   .asciiz "Tantra"
wt_help:     .asciiz "Sahayata"

files_header:    .asciiz "NAAM                 AAKAR"
commands_header: .asciiz "CHALANE KO CLICK KAREN"
taskbar_hint:    .asciiz "Shirshak kheenchen; # se aakar badlen"
press_any_key:   .asciiz "-- Desktop par lautne ke liye koi kunji dabayen --"

sys_line_kernel:  .asciiz "kernel   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "console  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "shell ke aadesh"
sys_label_files:    .asciiz "disk ki file"
sys_label_bytes:    .asciiz "prayukt byte"
sys_label_windows:  .asciiz "khuli khidkiyan"

about_l1: .asciiz "MARS-OS desktop"
about_l2: .asciiz ""
about_l3: .asciiz "Khidki prabandhak, chitr sanyojak aur sabhi app"
about_l4: .asciiz "MIPS assembly mein chalte hain."
about_l5: .asciiz "Khidkiyan 80x25 khanon ke buffer mein banti hain."
about_l6: .asciiz "Keval badli panktiyan terminal ko milti hain."
about_l7: .asciiz ""
about_l8: .asciiz "Hatane ko shirshak, aakar ke liye # kheenchen."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mouse"
help_l2: .asciiz "  Menu: shirshak par click, phir vikalp chunen."
help_l3: .asciiz "  Khidki chunen, shirshak kheenchkar sarakayen."
help_l4: .asciiz "  Aakar: neeche daayen kone ka # kheenchen."
help_l5: .asciiz "  [X] band karta hai, karya patti se badlen."
help_l6: .asciiz "  Suchi: pankti par click, pahiye se scroll."
help_l7: .asciiz "Kunji-patal"
help_l8: .asciiz "  T/E/W/B  Terminal, Path sampadak, Gananaa patrak, BASIC"
help_l9: .asciiz "F/C/I/A/H/P file/aadesh/tantra/parichay/madad/karyakram"
help_l10: .asciiz "  S/Tab/X/Q  Shuru, agli, band, phir chalayen"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS desktop\r\n  MARS-OS desktop kholta hai. Terminal iska ek karyakram hai.\r\n  S: Shuru    exit | desktop: desktop par lauten\r\n  Menu, khidki khiskana, aakar badalna, tiling aur mouse suchi.\r\n"

#---- बूट समय डिस्क छवि ----
#प्रत्येक ब्लॉक नंगे न्यूलाइन का उपयोग करता है: RAM डिस्क सादे पाठ को संग्रहीत करती है और
#कंसोल ड्राइवर वह है जो रास्ते में एक नई लाइन को सीआर प्लस एलएफ में बदल देता है।
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS yah disk data khand mein rakhta hai.\nFile likhi ja sakti hain. Reset se mool disk laut aati hai.\nAazmayen: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Mashine banakar mashine ko samjhen.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Tippani file\nedit notes.txt\nTeer se chalen, Esc se menu kholen.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:vastu\nB1:matra\nC1:daam\nD1:kul\nA2:taar\nB2:3\nC2:12\nD2:=B2*C2\nA3:sarkit bord\nB3:2\nC3:45\nD3:=B3*C3\nA5:KUL\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM VARG AUR SANCHAYI YOG\n20 PRINT \"N\",\"N*N\",\"KUL\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"YOG BADA HAI\"\n90 PRINT \"SAMAAPT\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano ka charan anukramak "
daw_tempo_text: .asciiz "Gati "
daw_bpm_text: .asciiz " BPM | MIDI svar "
daw_playing_text: .asciiz "BAJ RAHA HAI"
daw_ready_text: .asciiz "TAIYAR"
daw_help: .asciiz "Teer/mouse | Space sur | P bajaen | D namuna | C mitaen | I svar | T BPM | Q"
daw_legend: .asciiz "Jaal: X = sur  . = viraam   Har stambh ek poore svar ki aathvin avadhi hai."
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
