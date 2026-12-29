#MARS-OS 1.3 - بيئة تشغيل تفاعلية كاملة TTY
#افتح الأدوات > TTY الجهاز + ANSI الطرفية، اتصل بـ MIPS،
#التجميع والتشغيل؛ يفتح سطح مكتب الماوس. إطلاق المحطة الطرفية للقذيفة.
#
#يحتوي هذا الملف على النص المترجم فقط. النواة نفسها تعيش فيها
#وحدات اللغة المحايدة المضمنة في الأسفل:
#mips_os_lib.asm TTY برنامج التشغيل، التحكم ANSI، السلاسل، الأعداد الصحيحة
#mips_os_fs.asm نظام الملفات القابل للكتابة RAM وأوامره
#mips_os_apps.asm آلة حاسبة، لافتة، تقويم، ألعاب
#mips_os_edit.asm محرر نصوص ملء الشاشة
#mips_os_sheet.asm جدول بيانات بملء الشاشة
#mips_os_basic.asm سطر عدد صحيح BASIC مترجم
#mips_os_desktop.asm مدير البرامج والنوافذ الذي يحركه الماوس
#mips_os_kernel.asm أوامر التمهيد والصدفة والنظام

.data

#---- التمهيد ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Biat TTY tafauliya li-MIPS32               |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Tarafiyat MMIO wal-sadafa wa qurs RAM wal-khadamat jahiza."
msg_disk_ready: .asciiz "[ ok ] Tamma wasl qurs RAM: "
msg_disk_files: .asciiz " malafat, "
msg_hint: .asciiz "Yabda sath al-maktab. Iftah al-tarafiya li-idkhal al-awamir."
prompt_user: .asciiz "dayf"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- أسماء الأوامر ----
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

#---- المساعدة والوصف ----
help_text: .asciiz "Awamir al-sadafa / MARS-OS\r\n\r\nnizam: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\nqurs: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\ntatbiqat: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nistikhdam\r\n  echo NASS                    ard al-nass\r\n  color ISM                    al-lawn: green cyan yellow white red\r\n  cat|wc|head|tail MALAF       qiraat malaf min qurs RAM\r\n  touch|rm MALAF               insha aw hadhf malaf\r\n  cp|mv MASDAR HADAF           naskh aw taghyir al-ism\r\n  write|append MALAF NASS      tabdil aw idafat satr\r\n  grep NASS MALAF              ard al-sutur al-mutabiqa\r\n  sort|hexdump MALAF           tartib al-sutur aw ard al-baytat\r\n  basic [MALAF]                mufassir BASIC sahih bi-arqam sutur\r\n  edit MALAF                   muharrir nass bimili al-shasha\r\n  sheet MALAF                  jadwal hisabi bimili al-shasha\r\n  calc A OP B                  hisab adad sahiha\r\n  base N                       arbaa tamthilat lil-adad\r\n  banner NASS                  huruf nuqatiya 5x5\r\n  fib N | primes N             mutataliyat adadiya\r\n  rand N | sleep MS            adad ashwai aw intizar\r\n  life [N] | guess             lubat al-hayat aw takhmin adad\r\n"
about_text: .asciiz "MARS-OS nawa talimiya maktuba bi-tajmi MIPS. Tatahakkam bi-TTY abr MMIO wa tantazir al-ajhiza bi-uslub taawuni. Tadumm sadafa bi-sijill, qurs RAM qabil lil-kitaba, muharrir nass, jadwal hisabi bi-siyagh sahiha wa mufassir BASIC bi-arqam sutur.\r\n"
msg_unknown: .asciiz "al-amr ghayr mawjud: "

#---- تقارير النظام ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nmualij: MIPS32 little-endian / JavaScript\r\ntarafiya: ANSI TTY / MMIO 0xFFFF0000\r\nintizar taawuni lil-ajhiza\r\n"
sysinfo_commands: .asciiz "awamir munaffadha: "
sysinfo_installed: .asciiz "awamir muthabbata: "
uptime_prefix: .asciiz "muddat al-tashghil: "
clock_time_prefix: .asciiz "zaman mundhu al-bidaya: "
clock_timer_prefix: .asciiz "addad / dawra: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "zaman al-muhakat: "
clock_device_offline: .asciiz "Al-muwaqqit ghayr nashit. Sil System Clock li-tawqit MMIO.\r\n"
bench_result_prefix: .asciiz "ikhtibar al-ada: "
bench_ips_suffix: .asciiz " talimat/s"
bench_sample_prefix: .asciiz "ayyina: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " talimat"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "hadd al-kawma: "
mem_stack: .asciiz "muashshir al-makdas: "
mem_history: .asciiz "sijill dairi: "
mem_disk: .asciiz "qurs RAM: "
bytes_suffix: .asciiz " bayt"

#---- الآلة الحاسبة والتحويلات ----
result_prefix: .asciiz "natija: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: qisma ala sifr\r\n"
msg_calc_usage: .asciiz "istikhdam: calc A OP B   mithal: calc 0x20 + 22\r\n"
base_decimal: .asciiz "ashari: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "thunai: "
base_unsigned: .asciiz "bila ishara: "
msg_base_usage: .asciiz "istikhdam: base N   mithal: base 0b1011\r\n"

#---- المولدات والألعاب ----
msg_rand_usage: .asciiz "istikhdam: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "istikhdam: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "intaha al-intizar\r\n"
msg_fib_usage: .asciiz "istikhdam: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "istikhdam: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "istikhdam: banner NASS   huruf wa arqam wa masafat\r\n"
msg_life_usage: .asciiz "istikhdam: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Lubat al-hayat - jil "
life_of: .asciiz " / "
life_done: .asciiz "intahat al-muhakat\r\n"
guess_intro: .asciiz "Khammin adadan bayna 1 wa 100 fi sabi muhawalat.\r\n"
guess_prompt: .asciiz "takhmin> "
guess_higher: .asciiz "akbar\r\n"
guess_lower: .asciiz "asghar\r\n"
guess_won: .asciiz "sahih: "
guess_tries: .asciiz " muhawalat\r\n"
guess_lost: .asciiz "Nafidat al-muhawalat. Al-adad kana "

#---- التاريخ ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "al-sijill farigh\r\n"

#---- نظام الملفات ----
ls_header: .asciiz "ISM                  HAJM  SUTUR\r\n"
ls_empty: .asciiz "al-qurs farigh\r\n"
msg_file_missing: .asciiz "al-malaf ghayr mawjud\r\n"
msg_need_name: .asciiz "yalzam ism malaf\r\n"
msg_disk_volatile: .asciiz "[!] Qurs RAM muaqqat. Iadat al-tashghil tamsah al-taghyirat.\r\n"
msg_line_too_long: .asciiz "Al-satr tawil jiddan\r\n"
msg_name_too_long: .asciiz "Ism al-malaf hatta 19 harfan\r\n"
msg_file_too_large: .asciiz "Al-malaf hatta 1023 bayt\r\n"
msg_sort_too_large: .asciiz "sort: 48 satran, 63 harfan lil-satr\r\n"
edit_buffer_full: .asciiz "Al-makhzan mumtali. Ihfaz al-nass aw ikhtasirhu."
edit_unsaved: .asciiz " Taghyirat ghayr mahfuza: s ihfaz+ukhruj, d uhmul, miftah akhar yulghi "
sheet_cell_too_long: .asciiz "Al-hadd 11 harfan. Al-qima lam tataghayyar."
sheet_unsaved: .asciiz " Taghyirat ghayr mahfuza: s ihfaz+ukhruj, d uhmul, miftah akhar yulghi "
basic_unsaved: .asciiz "Barnamaj ghayr mahfuz: D uhmul, miftah akhar yulghi (SAVE ism)\r\n"
basic_err_line_long: .asciiz "SATR TAWIL JIDDAN"
help_limits: .asciiz "\r\nhudud: ism 19, malaf/edit 1023 bayt, khaliya 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "al-qurs mumtali\r\n"
msg_exists: .asciiz "al-hadaf mawjud\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "istikhdam: cp MASDAR HADAF\r\n"
msg_move_usage: .asciiz "istikhdam: mv MASDAR HADAF\r\n"
msg_write_usage: .asciiz "istikhdam: write MALAF NASS / append MALAF NASS\r\n"
msg_grep_usage: .asciiz "istikhdam: grep NASS MALAF\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "sutur: "
wc_words: .asciiz "  kalimat: "
wc_bytes: .asciiz "  bayt: "
df_files: .asciiz "malafat: "
df_of: .asciiz " / "
df_bytes: .asciiz "bayt: "
df_per_file: .asciiz "saat kull malaf: "

#---- الألوان السريعة ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "istikhdam: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "taghayyar lawn al-muwajjih\r\n"

#---- العمليات والإغلاق ----
ps_text: .asciiz " PID  HALA        MUHIMMA\r\n   1  tashghil    init/shell\r\n   2  intizar     tty-rx\r\n   3  jahiz       tty-tx\r\n   4  khamil      ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Tawaqqaf al-nizam. Yumkin iadat dabt al-muhaki.\r\n"

#---- التقويم ----
date_prefix: .asciiz "tarikh: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "ayyam mundhu al-bidaya: "

#---- BASIC مترجم ----
basic_banner: .asciiz "MARS-OS BASIC - 64 sutur, A..Z (26 adad sahiha)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE ISM LOAD ISM BYE | Ctrl-C: awqif\r\n"
basic_ready: .asciiz "JAHIZ.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: awda ila al-sadafa\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?AID AL-IDKHAL\r\n"
basic_break: .asciiz "TAWAQQAF\r\n"
basic_saved: .asciiz "hufiza fi: "
basic_loaded: .asciiz "hummila: "
basic_loaded_tail: .asciiz " sutur"
basic_err_prefix: .asciiz "?KHATA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / SATR "
basic_err_syntax: .asciiz "NAHW"
basic_err_line: .asciiz "SATR GHAYR MAWJUD"
basic_err_divzero: .asciiz "QISMA ALA SIFR"
basic_err_stack: .asciiz "TADAKHUL ZAID"
basic_err_next: .asciiz "NEXT BILA FOR"
basic_err_return: .asciiz "RETURN BILA GOSUB"
basic_err_full: .asciiz "AL-BARNAMAJ TAWIL JIDDAN"
msg_basic_usage: .asciiz "istikhdam: basic [MALAF]   mufassir BASIC sahih bi-arqam sutur\r\n"

#---- محرر النصوص ----
edit_title: .asciiz " MARS-OS Muharrir al-nass   "
edit_modified: .asciiz "   [muaddal]"
edit_line_label: .asciiz "satr "
edit_col_label: .asciiz "   amud "
edit_bytes_label: .asciiz "   bayt "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc qaima | ^S ihfaz ^X ihfaz+ukhruj ^Q ukhruj ^K ihdhif ^A bidaya ^E nihaya"
edit_menu: .asciiz " Esc  s ihfaz  q ukhruj  x ihfaz+ukhruj  d ihdhif  t bidaya  b nihaya "
edit_closed: .asciiz "edit: ughliqa "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "istikhdam: edit MALAF   yunshi al-malaf idha lam yujad\r\n"

#---- جدول البيانات ----
sheet_title: .asciiz " MARS-OS Jadwal hisabi   "
sheet_cell_label: .asciiz "khaliya "
sheet_content_label: .asciiz "   muhtawa: "
sheet_input_label: .asciiz "qima> "
sheet_keys: .asciiz "Ashum | Enter harrir | Bksp imsah | Esc qaima ^S ihfaz ^X ukhruj"
sheet_menu: .asciiz " Esc  s ihfaz  q ukhruj  x ihfaz+ukhruj  c imsah  r ihsib "
sheet_closed: .asciiz "sheet: ughliqa "
msg_sheet_usage: .asciiz "istikhdam: sheet MALAF   yunshi al-malaf idha lam yujad\r\n"

#---- سطح المكتب ذو النوافذ ----
#عناوين شريط القوائم وإدخالات القائمة. يقوم سطح المكتب بوضع القوائم من
#هذه السلاسل، لذا فإن الترجمة الأطول تجعل القائمة أوسع.
desktop_start: .asciiz "[ Bidaya ]"
mb_system:   .asciiz "Nizam"
mb_programs: .asciiz "Baramij"
mb_windows:  .asciiz "Nawafidh"
mb_help:     .asciiz "Musaada"
mi_about:      .asciiz "Hawl MARS-OS"
mi_sysinfo:    .asciiz "Malumat al-nizam"
mi_memory:     .asciiz "Taqrir al-dhakira"
mi_disk:       .asciiz "Istikhdam al-qurs"
mi_restart:    .asciiz "Iadat sath al-maktab"
mi_shutdown:   .asciiz "Iqaf al-tashghil"
mi_terminal:   .asciiz "Tarafiya"
mi_editor:     .asciiz "Muharrir nusus"
mi_sheet:      .asciiz "Jadwal hisabi"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Adawat"
mi_files:      .asciiz "Mudir al-malafat"
mi_commands:   .asciiz "Qaimat al-awamir"
mi_edit_notes: .asciiz "Iftah notes.txt"
mi_edit_new:   .asciiz "Wathiqa jadida"
mi_sheet_open: .asciiz "Iftah budget.sht"
mi_sheet_new:  .asciiz "Jadwal jadid"
mi_basic_demo: .asciiz "Iftah demo.bas"
mi_basic_new:  .asciiz "Jalsa farigha"
mi_ascii:      .asciiz "Jadwal ASCII"
mi_life:       .asciiz "Lubat al-hayat"
mi_guess:      .asciiz "Khammin al-raqm"
mi_date:       .asciiz "Saa wa taqwim"
mi_bench:      .asciiz "Ikhtibar al-adaa"
mi_banner:     .asciiz "Huruf kabira"
mi_primes:     .asciiz "Aadad awwaliya"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Mudir al-baramij"
mi_cascade:    .asciiz "Tadaruj"
mi_tile:       .asciiz "Tablit"
mi_close:      .asciiz "Ighlaq nafitha"
mi_close_all:  .asciiz "Ighlaq al-kull"
mi_keys:       .asciiz "Lawhat mafatih wa faara"

#عناوين النوافذ، مفهرسة حسب نوع النافذة.
wt_programs: .asciiz "Mudir al-baramij"
wt_about:    .asciiz "Hawl"
wt_files:    .asciiz "Mudir al-malafat"
wt_commands: .asciiz "Awamir"
wt_system:   .asciiz "Nizam"
wt_help:     .asciiz "Musaada"

files_header:    .asciiz "ISM                  HAJM"
commands_header: .asciiz "INQUR LILTASHGHIL"
taskbar_hint:    .asciiz "Ishab al-unwan; # yughayyir al-hajm"
press_any_key:   .asciiz "-- Idghat ay miftah lilawda ila sath al-maktab --"

sys_line_kernel:  .asciiz "nawat    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "tarafiya ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "awamir al-sadafa"
sys_label_files:    .asciiz "malafat al-qurs"
sys_label_bytes:    .asciiz "baytat mustakhadama"
sys_label_windows:  .asciiz "nawafidh maftuha"

about_l1: .asciiz "Sath maktab MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Mudir al-nawafidh wa murakkib al-sura"
about_l4: .asciiz "wal-tatbiqat tamal bilughat tajmi MIPS."
about_l5: .asciiz "Tursam al-nawafidh fi dhakira 80x25 khaliya."
about_l6: .asciiz "Tursal al-sutur al-mutaghayyira faqat."
about_l7: .asciiz ""
about_l8: .asciiz "Ishab al-unwan lilnaql wa # liltahjim."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Faara"
help_l2: .asciiz "  Al-qawaem: inqur al-unwan thumma al-unsur."
help_l3: .asciiz "  Inqur lil-ihtiyar washab al-unwan lilnaql."
help_l4: .asciiz "  Al-hajm: ishab # min al-zawiya al-sufla al-yumna."
help_l5: .asciiz "  [X] lil-ighlaq, sharit al-maham liltabdil."
help_l6: .asciiz "  Inqur saffan wa darrij bil-ajala."
help_l7: .asciiz "Lawhat al-mafatih"
help_l8: .asciiz "  T/E/W/B  Tarafiya, Muharrir nusus, Jadwal hisabi, BASIC"
help_l9: .asciiz "F/C/I/A/H/P malafat/awamir/nizam/hawl/awn/baramij"
help_l10: .asciiz "  S/Tab/X/Q  Bidaya, al-taliya, ighlaq, iada"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nSath maktab MARS-OS\r\n  Yabda MARS-OS bisath al-maktab. Al-tarafiya min baramijihi.\r\n  S: Bidaya    exit | desktop: al-awda ila sath al-maktab\r\n  Qawaem wa nawafidh tujar wa tuballat wa qawaem bil-faara.\r\n"

#---- صورة قرص وقت التمهيد ----
#تستخدم كل كتلة أسطرًا جديدة مجردة: يقوم القرص RAM بتخزين نص عادي و
#برنامج تشغيل وحدة التحكم هو ما يحول السطر الجديد إلى CR بالإضافة إلى LF عند الخروج.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "Yahfaz MARS-OS hadha al-qurs fi qism al-bayanat.\nYumkin kitabatu al-malafat; iadat al-dabt tastaid al-qurs al-asli.\nJarrib: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Taalam al-ala bibinaiha.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Mudhakkira\nedit notes.txt\nAl-ashum lilharaka, Esc yaftah al-qaima.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:sila\nB1:kammiya\nC1:sier\nD1:majmu\nA2:kabil\nB2:3\nC2:12\nD2:=B2*C2\nA3:lawha\nB3:2\nC3:45\nD3:=B3*C3\nA5:MAJMU\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM MURABBAAT WA MAJMU TARAKUMI\n20 PRINT \"N\",\"N*N\",\"MAJMU\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"AL-MAJMU KABIR\"\n90 PRINT \"TAM\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Mutatabi khutuwat MIPS Piano "
daw_tempo_text: .asciiz "Surah "
daw_bpm_text: .asciiz " BPM | sawt MIDI "
daw_playing_text: .asciiz "YAZIF"
daw_ready_text: .asciiz "JAHIZ"
daw_help: .asciiz "Ashum/fara | Masafa naghma | P izif | D mithal | C imsah | I sawt | T BPM | Q"
daw_legend: .asciiz "Shabaka: X = naghma  . = sukut   Kull amud muddatuh thumn naghmat kamila."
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
