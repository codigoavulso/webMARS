#MARS-OS 1.3 - kompletne interaktywne środowisko operacyjne TTY
#Otwórz Narzędzia > TTY Urządzenie + ANSI Terminal, połącz się z MIPS,
#zmontuj i uruchom; otwiera pulpit myszy. Uruchom Terminal dla powłoki.
#
#Ten plik zawiera tylko zlokalizowany tekst. Samo jądro żyje
#moduły neutralne językowo zawarte na dole:
#mips_os_lib.asm TTY sterownik, ANSI kontrola, stringi, liczby całkowite
#mips_os_fs.asm zapisywalny RAM system plików i jego polecenia
#mips_os_apps.asm kalkulator, baner, kalendarz, gry
#pełnoekranowy edytor tekstu mips_os_edit.asm
#pełnoekranowy arkusz kalkulacyjny mips_os_sheet.asm
#mips_os_basic.asm liczba całkowita o numerze linii BASIC interpreter
#mips_os_desktop.asm Menedżer programów i okna sterowane myszą
#mips_os_kernel.asm Polecenia rozruchu, powłoki i systemu

.data

#---- rozruch ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Interaktywna konsola TTY dla MIPS32        |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Konsola MMIO, powloka, dysk RAM i uslugi gotowe."
msg_disk_ready: .asciiz "[ ok ] Zamontowano dysk RAM: "
msg_disk_files: .asciiz " pliki, "
msg_hint: .asciiz "Uruchamianie pulpitu. Polecenia wpisuj w terminalu."
prompt_user: .asciiz "gosc"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- nazwy poleceń ----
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

#---- pomoc i opis ----
help_text: .asciiz "Polecenia powloki / MARS-OS\r\n\r\nsystem: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndysk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\naplikacje: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nskladnia\r\n  echo TEKST                   wypisz tekst\r\n  color NAZWA                  kolor: green cyan yellow white red\r\n  cat|wc|head|tail PLIK        odczytaj plik z dysku RAM\r\n  touch|rm PLIK                utworz lub usun plik\r\n  cp|mv ZRODLO CEL             skopiuj lub zmien nazwe\r\n  write|append PLIK TEKST      zastap lub dodaj wiersz\r\n  grep TEKST PLIK              pokaz pasujace wiersze\r\n  sort|hexdump PLIK            sortuj lub wypisz bajty\r\n  basic [PLIK]                 calkowitoliczbowy BASIC z numerami wierszy\r\n  edit PLIK                    pelnoekranowy edytor tekstu\r\n  sheet PLIK                   pelnoekranowy arkusz\r\n  calc A OP B                  dzialania calkowite\r\n  base N                       cztery zapisy liczby\r\n  banner TEKST                 litery bitmapowe 5x5\r\n  fib N | primes N             ciagi liczbowe\r\n  rand N | sleep MS            liczba losowa lub oczekiwanie\r\n  life [N] | guess             gra w zycie lub zgadywanie liczb\r\n"
about_text: .asciiz "MARS-OS to jadro edukacyjne napisane w asemblerze MIPS. Steruje TTY przez MMIO i kooperacyjnie czeka na urzadzenia. Zawiera powloke z historia, zapisywalny dysk RAM, edytor, arkusz z formulami calkowitymi i interpreter BASIC z numerowanymi wierszami.\r\n"
msg_unknown: .asciiz "nieznane polecenie: "

#---- Raportowanie systemowe ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocesor: MIPS32 little-endian / JavaScript\r\nkonsola: ANSI TTY / MMIO 0xFFFF0000\r\nKooperacyjne oczekiwanie na urzadzenia\r\n"
sysinfo_commands: .asciiz "wykonane polecenia: "
sysinfo_installed: .asciiz "zainstalowane polecenia: "
uptime_prefix: .asciiz "czas pracy: "
clock_time_prefix: .asciiz "czas od epoki: "
clock_timer_prefix: .asciiz "licznik / okres: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "czas symulacji: "
clock_device_offline: .asciiz "Zegar nieaktywny. Podlacz System Clock do pomiaru czasu MMIO.\r\n"
bench_result_prefix: .asciiz "test wydajnosci: "
bench_ips_suffix: .asciiz " instrukcje/s"
bench_sample_prefix: .asciiz "probka: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " instrukcje"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "limit sterty: "
mem_stack: .asciiz "wskaznik stosu: "
mem_history: .asciiz "bufor historii: "
mem_disk: .asciiz "dysk RAM: "
bytes_suffix: .asciiz " bajty"

#---- Kalkulator i przeliczenia ----
result_prefix: .asciiz "wynik: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: dzielenie przez zero\r\n"
msg_calc_usage: .asciiz "skladnia: calc A OP B   przyklad: calc 0x20 + 22\r\n"
base_decimal: .asciiz "dziesietnie: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "binarnie: "
base_unsigned: .asciiz "bez znaku: "
msg_base_usage: .asciiz "skladnia: base N   przyklad: base 0b1011\r\n"

#---- generatory i gry ----
msg_rand_usage: .asciiz "skladnia: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "skladnia: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "koniec oczekiwania\r\n"
msg_fib_usage: .asciiz "skladnia: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "skladnia: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "skladnia: banner TEKST   litery, cyfry i spacje\r\n"
msg_life_usage: .asciiz "skladnia: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Gra w zycie - pokolenie "
life_of: .asciiz " / "
life_done: .asciiz "koniec symulacji\r\n"
guess_intro: .asciiz "Odgadnij liczbe od 1 do 100 w siedmiu probach.\r\n"
guess_prompt: .asciiz "proba> "
guess_higher: .asciiz "wiecej\r\n"
guess_lower: .asciiz "mniej\r\n"
guess_won: .asciiz "trafiono: "
guess_tries: .asciiz " prob\r\n"
guess_lost: .asciiz "Koniec prob. Szukana liczba to "

#---- historia ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "pusta historia\r\n"

#---- system plików ----
ls_header: .asciiz "NAZWA                ROZMIAR  WIERSZE\r\n"
ls_empty: .asciiz "dysk pusty\r\n"
msg_file_missing: .asciiz "brak pliku\r\n"
msg_need_name: .asciiz "podaj nazwe pliku\r\n"
msg_disk_volatile: .asciiz "[!] Dysk RAM jest ulotny. Restart usuwa zmiany.\r\n"
msg_line_too_long: .asciiz "Wiersz za dlugi\r\n"
msg_name_too_long: .asciiz "Nazwa do 19 znakow\r\n"
msg_file_too_large: .asciiz "Plik do 1023 bajtow\r\n"
msg_sort_too_large: .asciiz "sort: do 48 wierszy po 63 znaki\r\n"
edit_buffer_full: .asciiz "Pelny bufor. Zapisz lub skroc tekst."
edit_unsaved: .asciiz " Niezapisane zmiany: s zapisz+wyjdz, d porzuc, inny klawisz anuluje "
sheet_cell_too_long: .asciiz "Limit 11 znakow. Komorka bez zmian."
sheet_unsaved: .asciiz " Niezapisane zmiany: s zapisz+wyjdz, d porzuc, inny klawisz anuluje "
basic_unsaved: .asciiz "Niezapisany program: D porzuc, inny klawisz anuluje (SAVE nazwa)\r\n"
basic_err_line_long: .asciiz "ZA DLUGI WIERSZ"
help_limits: .asciiz "\r\nlimity: nazwa 19, plik/edit 1023 bajty, komorka 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "dysk pelny\r\n"
msg_exists: .asciiz "cel juz istnieje\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "skladnia: cp ZRODLO CEL\r\n"
msg_move_usage: .asciiz "skladnia: mv ZRODLO CEL\r\n"
msg_write_usage: .asciiz "skladnia: write PLIK TEKST / append PLIK TEKST\r\n"
msg_grep_usage: .asciiz "skladnia: grep TEKST PLIK\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "wiersze: "
wc_words: .asciiz "  slowa: "
wc_bytes: .asciiz "  bajty: "
df_files: .asciiz "pliki: "
df_of: .asciiz " / "
df_bytes: .asciiz "bajty: "
df_per_file: .asciiz "pojemnosc pliku: "

#---- Szybkie kolory ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "skladnia: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "zmieniono kolor zachety\r\n"

#---- procesy i zamykanie ----
ps_text: .asciiz " PID  STAN        ZADANIE\r\n   1  dziala      init/shell\r\n   2  czeka       tty-rx\r\n   3  gotowy      tty-tx\r\n   4  bezczynny   ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "System zatrzymany. Mozna zresetowac symulator.\r\n"

#---- kalendarz ----
date_prefix: .asciiz "data: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "dni od epoki: "

#---- BASIC tłumacz ----
basic_banner: .asciiz "MARS-OS BASIC - 64 wiersze, A..Z (26 liczby calkowite)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAZWA LOAD NAZWA BYE | Ctrl-C: zatrzymaj\r\n"
basic_ready: .asciiz "GOTOWE.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: powrot do powloki\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?POWTORZ\r\n"
basic_break: .asciiz "PRZERWANO\r\n"
basic_saved: .asciiz "zapisano do: "
basic_loaded: .asciiz "wczytano: "
basic_loaded_tail: .asciiz " wiersze"
basic_err_prefix: .asciiz "?BLAD: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / WIERSZ "
basic_err_syntax: .asciiz "SKLADNIA"
basic_err_line: .asciiz "BRAK WIERSZA"
basic_err_divzero: .asciiz "DZIELENIE PRZEZ ZERO"
basic_err_stack: .asciiz "ZA DUZE ZAGNIEZDZENIE"
basic_err_next: .asciiz "NEXT BEZ FOR"
basic_err_return: .asciiz "RETURN BEZ GOSUB"
basic_err_full: .asciiz "PROGRAM ZA DLUGI"
msg_basic_usage: .asciiz "skladnia: basic [PLIK]   calkowitoliczbowy BASIC z numerami wierszy\r\n"

#---- edytor tekstu ----
edit_title: .asciiz " MARS-OS Edytor   "
edit_modified: .asciiz "   [zmieniono]"
edit_line_label: .asciiz "wiersz "
edit_col_label: .asciiz "   kolumna "
edit_bytes_label: .asciiz "   bajty "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S zapisz ^X zapisz+wyjdz ^Q wyjdz ^K usun ^A pocz. ^E koniec"
edit_menu: .asciiz " Esc  s zapisz  q wyjdz  x zapisz+wyjdz  d usun  t pocz.  b koniec "
edit_closed: .asciiz "edit: zamknieto "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "skladnia: edit PLIK   tworzy plik, gdy go brak\r\n"

#---- arkusz kalkulacyjny ----
sheet_title: .asciiz " MARS-OS Arkusz   "
sheet_cell_label: .asciiz "komorka "
sheet_content_label: .asciiz "   tresc: "
sheet_input_label: .asciiz "wartosc> "
sheet_keys: .asciiz "Strzalki | Enter edytuj | Bksp wyczysc | Esc menu ^S zapisz ^X wyjdz"
sheet_menu: .asciiz " Esc  s zapisz  q wyjdz  x zapisz+wyjdz  c wyczysc  r przelicz "
sheet_closed: .asciiz "sheet: zamknieto "
msg_sheet_usage: .asciiz "skladnia: sheet PLIK   tworzy plik, gdy go brak\r\n"

#---- Pulpit z okienkiem ----
#Tytuły pasków menu i wpisy menu. Na pulpicie znajdują się menu
#te ciągi, więc dłuższe tłumaczenie tylko poszerza menu.
desktop_start: .asciiz "[ Start ]"
mb_system:   .asciiz "System"
mb_programs: .asciiz "Programy"
mb_windows:  .asciiz "Okna"
mb_help:     .asciiz "Pomoc"
mi_about:      .asciiz "O MARS-OS"
mi_sysinfo:    .asciiz "Dane systemowe"
mi_memory:     .asciiz "Stan pamieci"
mi_disk:       .asciiz "Zajetosc dysku"
mi_restart:    .asciiz "Uruchom pulpit ponownie"
mi_shutdown:   .asciiz "Wylacz"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Edytor tekstu"
mi_sheet:      .asciiz "Arkusz"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Narzedzia"
mi_files:      .asciiz "Menedzer plikow"
mi_commands:   .asciiz "Lista polecen"
mi_edit_notes: .asciiz "Otworz notes.txt"
mi_edit_new:   .asciiz "Nowy dokument"
mi_sheet_open: .asciiz "Otworz budget.sht"
mi_sheet_new:  .asciiz "Nowy arkusz"
mi_basic_demo: .asciiz "Otworz demo.bas"
mi_basic_new:  .asciiz "Pusta sesja"
mi_ascii:      .asciiz "Tabela ASCII"
mi_life:       .asciiz "Gra w zycie"
mi_guess:      .asciiz "Zgadnij liczbe"
mi_date:       .asciiz "Zegar i kalendarz"
mi_bench:      .asciiz "Test wydajnosci"
mi_banner:     .asciiz "Duze litery"
mi_primes:     .asciiz "Liczby pierwsze"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Menedzer programow"
mi_cascade:    .asciiz "Kaskadowo"
mi_tile:       .asciiz "Sasiadujaco"
mi_close:      .asciiz "Zamknij okno"
mi_close_all:  .asciiz "Zamknij wszystkie"
mi_keys:       .asciiz "Klawiatura i mysz"

#Tytuły okien indeksowane według rodzaju okien.
wt_programs: .asciiz "Menedzer programow"
wt_about:    .asciiz "O"
wt_files:    .asciiz "Menedzer plikow"
wt_commands: .asciiz "Polecenia"
wt_system:   .asciiz "System"
wt_help:     .asciiz "Pomoc"

files_header:    .asciiz "NAZWA                ROZMIAR"
commands_header: .asciiz "KLIKNIJ ABY URUCHOMIC"
taskbar_hint:    .asciiz "Przeciagnij tytul; # zmienia rozmiar"
press_any_key:   .asciiz "-- Nacisnij klawisz, aby wrocic na pulpit --"

sys_line_kernel:  .asciiz "jadro    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsola  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "polecenia powloki"
sys_label_files:    .asciiz "pliki na dysku"
sys_label_bytes:    .asciiz "zajete bajty"
sys_label_windows:  .asciiz "otwarte okna"

about_l1: .asciiz "Pulpit MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Menedzer okien, kompozytor i aplikacje"
about_l4: .asciiz "dzialaja w asemblerze MIPS."
about_l5: .asciiz "Okna uzywaja bufora 80x25 komorek."
about_l6: .asciiz "Terminal otrzymuje tylko zmienione wiersze."
about_l7: .asciiz ""
about_l8: .asciiz "Przeciagnij tytul lub #, by zmienic rozmiar."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mysz"
help_l2: .asciiz "  Menu: kliknij tytul, potem pozycje."
help_l3: .asciiz "  Kliknij okno, przeciagnij tytul by przesunac."
help_l4: .asciiz "  Rozmiar: przeciagnij # w prawym dolnym rogu."
help_l5: .asciiz "  [X] zamyka, pasek zadan przelacza."
help_l6: .asciiz "  Listy: kliknij wiersz, przewijaj kolkiem."
help_l7: .asciiz "Klawiatura"
help_l8: .asciiz "  T/E/W/B  Terminal, Edytor tekstu, Arkusz, BASIC"
help_l9: .asciiz "F/C/I/A/H/P pliki/polecenia/system/info/pomoc/programy"
help_l10: .asciiz "  S/Tab/X/Q  Start, nastepne, zamknij, restart"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nPulpit MARS-OS\r\n  MARS-OS otwiera pulpit. Terminal to jeden z programow.\r\n  S: Start    exit | desktop: wroc na pulpit\r\n  Menu, przesuwanie i kafelkowanie okien, listy z mysza.\r\n"

#---- Obraz dysku podczas uruchamiania ----
#Każdy blok używa czystych znaków nowej linii: dysk RAM przechowuje zwykły tekst, a
#sterownik konsoli jest tym, co zamienia nową linię w CR plus LF na wyjściu.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "Dysk MARS-OS miesci sie w segmencie danych.\nPliki mozna zmieniac; reset przywraca obraz poczatkowy.\nSprobuj: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Poznaj maszyne, budujac ja.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Notatnik\nedit notes.txt\nStrzalki przesuwaja, Esc otwiera menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:towar\nB1:ilosc\nC1:cena\nD1:suma\nA2:kabel\nB2:3\nC2:12\nD2:=B2*C2\nA3:plyta\nB3:2\nC3:45\nD3:=B3*C3\nA5:SUMA\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM KWADRATY I SUMA NARASTAJACA\n20 PRINT \"N\",\"N*N\",\"SUMA\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"DUZA SUMA\"\n90 PRINT \"KONIEC\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Sekwencer krokowy MIPS Piano "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | brzmienie MIDI "
daw_playing_text: .asciiz "ODTWARZA"
daw_ready_text: .asciiz "GOTOWY"
daw_help: .asciiz "Strzalki/mysz | Spacja nuta | P graj | D demo | C wyczysc | I ton | T BPM | Q"
daw_legend: .asciiz "Siatka: X = nuta  . = pauza   Kazda kolumna trwa jedna osemke."
sheet_err_text: .asciiz "  #BLAD"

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
