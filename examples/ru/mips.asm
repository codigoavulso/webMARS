#MARS-OS 1.3 — полная интерактивная TTY операционная среда
#Откройте «Инструменты» > TTY Устройство + ANSI Терминал, подключитесь к MIPS,
#собрать и запустить; он открывает рабочий стол мыши. Запустите терминал для оболочки.
#
#Этот файл содержит только локализованный текст. Само ядро живет в
#нейтральные к языку модули, включенные внизу:
#mips_os_lib.asm драйвер TTY, элемент управления ANSI, строки, целые числа
#mips_os_fs.asm записываемая файловая система RAM и ее команды
#mips_os_apps.asm калькулятор, баннер, календарь, игры
#mips_os_edit.asm полноэкранный текстовый редактор
#Полноэкранная таблица mips_os_sheet.asm
#mips_os_basic.asm строковый целочисленный интерпретатор BASIC
#mips_os_desktop.asm Диспетчер программ и Windows, управляемый мышью
#mips_os_kernel.asm команды загрузки, оболочки и системы

.data

#---- ботинок ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Interaktivnaya sreda TTY dlya MIPS32       |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Konsol MMIO, obolochka, RAM-disk i sluzhby gotovy."
msg_disk_ready: .asciiz "[ ok ] RAM-disk podklyuchen: "
msg_disk_files: .asciiz " fayly, "
msg_hint: .asciiz "Zapusk rabochego stola. Dlya komand otkroyte terminal."
prompt_user: .asciiz "gost"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- имена команд ----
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

#---- помощь и описание ----
help_text: .asciiz "Komandy obolochki / MARS-OS\r\n\r\nsistema: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nprilozheniya: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nsintaksis\r\n  echo TEKST                   vyvesti tekst\r\n  color IMYA                   tsvet: green cyan yellow white red\r\n  cat|wc|head|tail FAYL        chitat fayl RAM-diska\r\n  touch|rm FAYL                sozdat ili udalit fayl\r\n  cp|mv ISTOCHNIK TSEL         kopirovat ili pereimenovat\r\n  write|append FAYL TEKST      zamenit ili dopisat stroku\r\n  grep TEKST FAYL              vyvesti podkhodyashchie stroki\r\n  sort|hexdump FAYL            sortirovat ili vyvesti bayty\r\n  basic [FAYL]                 tselochislenniy BASIC s nomerami strok\r\n  edit FAYL                    polnoekranniy redaktor teksta\r\n  sheet FAYL                   elektronnaya tablitsa\r\n  calc A OP B                  tselochislenniy raschet\r\n  base N                       chetyre zapisi chisla\r\n  banner TEKST                 bukvy 5x5\r\n  fib N | primes N             chislovye ryady\r\n  rand N | sleep MS            sluchaynoe chislo ili ozhidanie\r\n  life [N] | guess             igra zhizn ili ugaday chislo\r\n"
about_text: .asciiz "MARS-OS - uchebnoe yadro na assemblere MIPS. Ono upravlyaet TTY cherez MMIO i kooperativno ozhidaet ustroystva. V sistemu vkhodyat obolochka s istoriey, RAM-disk s zapisyu, redaktor, tablitsa s tselymi formulami i interpretator BASIC s nomerami strok.\r\n"
msg_unknown: .asciiz "komanda ne naydena: "

#---- системная отчетность ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprotsessor: MIPS32 little-endian / JavaScript\r\nkonsol: ANSI TTY / MMIO 0xFFFF0000\r\nKooperativnoe ozhidanie ustroystv\r\n"
sysinfo_commands: .asciiz "vypolneno komand: "
sysinfo_installed: .asciiz "ustanovleno komand: "
uptime_prefix: .asciiz "vremya raboty: "
clock_time_prefix: .asciiz "vremya ot epokhi: "
clock_timer_prefix: .asciiz "schetchik / period: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "vremya modeli: "
clock_device_offline: .asciiz "Taymer otklyuchen. Podklyuchite System Clock dlya MMIO.\r\n"
bench_result_prefix: .asciiz "test skorosti: "
bench_ips_suffix: .asciiz " instruktsii/s"
bench_sample_prefix: .asciiz "vyborka: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " instruktsii"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "granitsa kuchi: "
mem_stack: .asciiz "ukazatel steka: "
mem_history: .asciiz "bufer istorii: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " bayty"

#---- калькулятор и преобразования ----
result_prefix: .asciiz "rezultat: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: delenie na nol\r\n"
msg_calc_usage: .asciiz "sintaksis: calc A OP B   primer: calc 0x20 + 22\r\n"
base_decimal: .asciiz "desyatichnoe: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "dvoichnoe: "
base_unsigned: .asciiz "bez znaka: "
msg_base_usage: .asciiz "sintaksis: base N   primer: base 0b1011\r\n"

#---- генераторы и игры ----
msg_rand_usage: .asciiz "sintaksis: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "sintaksis: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "ozhidanie zaversheno\r\n"
msg_fib_usage: .asciiz "sintaksis: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "sintaksis: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "sintaksis: banner TEKST   bukvy, tsifry i probely\r\n"
msg_life_usage: .asciiz "sintaksis: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Igra zhizn - pokolenie "
life_of: .asciiz " / "
life_done: .asciiz "modelirovanie zaversheno\r\n"
guess_intro: .asciiz "Ugadayte chislo ot 1 do 100 za sem popytok.\r\n"
guess_prompt: .asciiz "chislo> "
guess_higher: .asciiz "bolshe\r\n"
guess_lower: .asciiz "menshe\r\n"
guess_won: .asciiz "verno: "
guess_tries: .asciiz " popytok\r\n"
guess_lost: .asciiz "Popytki konchilis. Chislo bylo "

#---- история ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "istoriya pusta\r\n"

#---- файловая система ----
ls_header: .asciiz "IMYA                 RAZMER  STROKI\r\n"
ls_empty: .asciiz "disk pust\r\n"
msg_file_missing: .asciiz "fayl ne nayden\r\n"
msg_need_name: .asciiz "nuzhno imya fayla\r\n"
msg_disk_volatile: .asciiz "[!] RAM-disk vremennyy. Perezapusk udalyaet izmeneniya.\r\n"
msg_line_too_long: .asciiz "Slishkom dlinnaya stroka\r\n"
msg_name_too_long: .asciiz "Imya fayla do 19 simvolov\r\n"
msg_file_too_large: .asciiz "Fayl do 1023 bayt\r\n"
msg_sort_too_large: .asciiz "sort: do 48 strok po 63 simvola\r\n"
edit_buffer_full: .asciiz "Bufer polon. Sokhranite ili sokratite tekst."
edit_unsaved: .asciiz " Ne sokhraneno: s zapis+vykhod, d sbros, inaya klavisha: otmena "
sheet_cell_too_long: .asciiz "Predel 11 simvolov. Yacheyka ne izmenena."
sheet_unsaved: .asciiz " Ne sokhraneno: s zapis+vykhod, d sbros, inaya klavisha: otmena "
basic_unsaved: .asciiz "Programma ne sokhranena: D sbros, inaya klavisha: otmena (SAVE imya)\r\n"
basic_err_line_long: .asciiz "SLISHKOM DLINNAYA STROKA"
help_limits: .asciiz "\r\npredely: imya 19, fayl/edit 1023 bayty, yacheyka 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk polon\r\n"
msg_exists: .asciiz "tsel uzhe sushchestvuet\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "sintaksis: cp ISTOCHNIK TSEL\r\n"
msg_move_usage: .asciiz "sintaksis: mv ISTOCHNIK TSEL\r\n"
msg_write_usage: .asciiz "sintaksis: write FAYL TEKST / append FAYL TEKST\r\n"
msg_grep_usage: .asciiz "sintaksis: grep TEKST FAYL\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "stroki: "
wc_words: .asciiz "  slova: "
wc_bytes: .asciiz "  bayty: "
df_files: .asciiz "fayly: "
df_of: .asciiz " / "
df_bytes: .asciiz "bayty: "
df_per_file: .asciiz "emkost fayla: "

#---- подскажите цвета ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "sintaksis: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "tsvet priglasheniya izmenen\r\n"

#---- процессы и завершение работы ----
ps_text: .asciiz " PID  SOSTOYANIE  ZADACHA\r\n   1  rabota      init/shell\r\n   2  ozhidanie   tty-rx\r\n   3  gotov       tty-tx\r\n   4  prostoy     ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Sistema ostanovlena. Mozhno sbrosit simulyator.\r\n"

#---- календарь ----
date_prefix: .asciiz "data: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "dni ot epokhi: "

#---- BASIC интерпретатор ----
basic_banner: .asciiz "MARS-OS BASIC - 64 stroki, A..Z (26 tselye)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE IMYA LOAD IMYA BYE | Ctrl-C: ostanovit\r\n"
basic_ready: .asciiz "GOTOVO.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: vozvrat v obolochku\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?POVTORITE\r\n"
basic_break: .asciiz "PRERVANO\r\n"
basic_saved: .asciiz "sokhraneno v: "
basic_loaded: .asciiz "zagruzheno: "
basic_loaded_tail: .asciiz " stroki"
basic_err_prefix: .asciiz "?OSHIBKA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / STROKA "
basic_err_syntax: .asciiz "SINTAKSIS"
basic_err_line: .asciiz "STROKA NE NAYDENA"
basic_err_divzero: .asciiz "DELENIE NA NOL"
basic_err_stack: .asciiz "SLISHKOM GLUBOKOE VLOZHENIE"
basic_err_next: .asciiz "NEXT BEZ FOR"
basic_err_return: .asciiz "RETURN BEZ GOSUB"
basic_err_full: .asciiz "PROGRAMMA SLISHKOM DLINNAYA"
msg_basic_usage: .asciiz "sintaksis: basic [FAYL]   tselochislenniy BASIC s nomerami strok\r\n"

#---- текстовый редактор ----
edit_title: .asciiz " MARS-OS Redaktor   "
edit_modified: .asciiz "   [izmeneno]"
edit_line_label: .asciiz "stroka "
edit_col_label: .asciiz "   stolbets "
edit_bytes_label: .asciiz "   bayty "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menyu | ^S zapis ^X zapis+vykhod ^Q vykhod ^K udalit ^A nachalo ^E konets"
edit_menu: .asciiz " Esc  s zapis  q vykhod  x zapis+vykhod  d udalit  t nachalo  b konets "
edit_closed: .asciiz "edit: zakryto "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "sintaksis: edit FAYL   sozdaet fayl pri ego otsutstvii\r\n"

#---- таблица ----
sheet_title: .asciiz " MARS-OS Tablitsa   "
sheet_cell_label: .asciiz "yacheyka "
sheet_content_label: .asciiz "   soderzhimoe: "
sheet_input_label: .asciiz "znachenie> "
sheet_keys: .asciiz "Strelki | Enter pravka | Bksp ochist | Esc menyu ^S zapis ^X vykhod"
sheet_menu: .asciiz " Esc  s zapis  q vykhod  x zapis+vykhod  c ochist  r pereschet "
sheet_closed: .asciiz "sheet: zakryto "
msg_sheet_usage: .asciiz "sintaksis: sheet FAYL   sozdaet fayl pri ego otsutstvii\r\n"

#---- рабочий стол в окне ----
#Заголовки строк меню и записи меню. На рабочем столе расположены меню из
#эти строки, поэтому более длинный перевод только делает меню шире.
desktop_start: .asciiz "[ Pusk ]"
mb_system:   .asciiz "Sistema"
mb_programs: .asciiz "Programmy"
mb_windows:  .asciiz "Okna"
mb_help:     .asciiz "Spravka"
mi_about:      .asciiz "O MARS-OS"
mi_sysinfo:    .asciiz "Svedeniya o sisteme"
mi_memory:     .asciiz "Otchet o pamyati"
mi_disk:       .asciiz "Mesto na diske"
mi_restart:    .asciiz "Perezapustit stol"
mi_shutdown:   .asciiz "Vyklyuchit"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Redaktor"
mi_sheet:      .asciiz "Tablitsa"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Utility"
mi_files:      .asciiz "Dispetcher faylov"
mi_commands:   .asciiz "Spisok komand"
mi_edit_notes: .asciiz "Otkryt notes.txt"
mi_edit_new:   .asciiz "Novyy dokument"
mi_sheet_open: .asciiz "Otkryt budget.sht"
mi_sheet_new:  .asciiz "Novaya tablitsa"
mi_basic_demo: .asciiz "Otkryt demo.bas"
mi_basic_new:  .asciiz "Pustoy seans"
mi_ascii:      .asciiz "Tablitsa ASCII"
mi_life:       .asciiz "Igra Zhizn"
mi_guess:      .asciiz "Ugaday chislo"
mi_date:       .asciiz "Chasy i kalendar"
mi_bench:      .asciiz "Test skorosti"
mi_banner:     .asciiz "Krupnye bukvy"
mi_primes:     .asciiz "Prostye chisla"
mi_fib:        .asciiz "Fibonachchi"
mi_programs:   .asciiz "Dispetcher programm"
mi_cascade:    .asciiz "Kaskadom"
mi_tile:       .asciiz "Plitkoy"
mi_close:      .asciiz "Zakryt okno"
mi_close_all:  .asciiz "Zakryt vse"
mi_keys:       .asciiz "Klaviatura i mysh"

#Заголовки окон, индексированные по типу окна.
wt_programs: .asciiz "Dispetcher programm"
wt_about:    .asciiz "O sisteme"
wt_files:    .asciiz "Dispetcher faylov"
wt_commands: .asciiz "Komandy"
wt_system:   .asciiz "Sistema"
wt_help:     .asciiz "Spravka"

files_header:    .asciiz "IMYA                 RAZMER"
commands_header: .asciiz "NAZHMITE DLYA ZAPUSKA"
taskbar_hint:    .asciiz "Tyanite zagolovok; # menyaet razmer"
press_any_key:   .asciiz "-- Nazhmite lyubuyu klavishu dlya vozvrata na stol --"

sys_line_kernel:  .asciiz "yadro    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsol   ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "komandy obolochki"
sys_label_files:    .asciiz "fayly na diske"
sys_label_bytes:    .asciiz "zanyato bayt"
sys_label_windows:  .asciiz "otkrytye okna"

about_l1: .asciiz "Rabochiy stol MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Dispetcher okon, kompozitor i prilozheniya"
about_l4: .asciiz "rabotayut na assemblere MIPS."
about_l5: .asciiz "Okna risuyutsya v bufere 80x25 yacheek."
about_l6: .asciiz "V terminal idut tolko izmenennye stroki."
about_l7: .asciiz ""
about_l8: .asciiz "Tyanite zagolovok dlya sdviga, # dlya razmera."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mysh"
help_l2: .asciiz "  Menyu: kliknite zagolovok, potom punkt."
help_l3: .asciiz "  Klik dlya vybora, peretashchite zagolovok."
help_l4: .asciiz "  Razmer: tyanite # v pravom nizhnem uglu."
help_l5: .asciiz "  [X] zakryvaet, panel zadach pereklyuchaet."
help_l6: .asciiz "  Spiski: klik po stroke, prokrutka kolesom."
help_l7: .asciiz "Klaviatura"
help_l8: .asciiz "  T/E/W/B  Terminal, Redaktor, Tablitsa, BASIC"
help_l9: .asciiz "F/C/I/A/H/P fayly/komandy/sistema/info/spravka/programmy"
help_l10: .asciiz "  S/Tab/X/Q  Pusk, sled., zakryt, perezapusk"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nRabochiy stol MARS-OS\r\n  MARS-OS otkryvaet rabochiy stol. Terminal eto programma.\r\n  S: Pusk    exit | desktop: vozvrat na stol\r\n  Menyu, perenos okon, plitka i spiski s myshyu.\r\n"

#---- образ загрузочного диска ----
#В каждом блоке используются пустые символы новой строки: диск RAM хранит простой текст, а
#Драйвер консоли — это то, что на выходе превращает новую строку в CR плюс LF.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "Disk MARS-OS hranitsya v segmente dannyh.\nFayly dostupny dlya zapisi; sbros vosstanavlivaet iskhodnyy disk.\nPoprobuyte: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Poymi mashinu, postroiv ee.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Fayl zametok\nedit notes.txt\nStrelki peremeshchayut, Esc otkryvaet menyu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:tovar\nB1:kol-vo\nC1:tsena\nD1:summa\nA2:kabel\nB2:3\nC2:12\nD2:=B2*C2\nA3:plata\nB3:2\nC3:45\nD3:=B3*C3\nA5:SUMMA\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM KVADRATY I TEKUSHCHAYA SUMMA\n20 PRINT \"N\",\"N*N\",\"SUMMA\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"BOLSHAYA SUMMA\"\n90 PRINT \"GOTOVO\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Poshagovyy sekvensor MIPS Piano "
daw_tempo_text: .asciiz "Temp "
daw_bpm_text: .asciiz " BPM | tembr MIDI "
daw_playing_text: .asciiz "IGRAET"
daw_ready_text: .asciiz "GOTOV"
daw_help: .asciiz "Strelki/mysh | Probel nota | P igrat | D demo | C steret | I tembr | T BPM | Q"
daw_legend: .asciiz "Setka: X = nota  . = pauza   Kazhdyy stolbets raven vosmoy note."
sheet_err_text: .asciiz "   #OSH"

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
