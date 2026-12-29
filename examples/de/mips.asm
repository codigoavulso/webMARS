#MARS-OS 1.3 – eine vollständig interaktive TTY Betriebsumgebung
#Öffnen Sie Extras > TTY Gerät + ANSI Terminal, stellen Sie eine Verbindung zu MIPS her,
#zusammenbauen und ausführen; Es öffnet den Mausdesktop. Starten Sie Terminal für die Shell.
#
#Diese Datei enthält nur den lokalisierten Text. Der Kernel selbst lebt darin
#Die unten enthaltenen sprachneutralen Module:
#mips_os_lib.asm TTY Treiber, ANSI Steuerung, Strings, Ganzzahlen
#mips_os_fs.asm beschreibbares RAM Dateisystem und seine Befehle
#mips_os_apps.asm Rechner, Banner, Kalender, Spiele
#mips_os_edit.asm Vollbild-Texteditor
#mips_os_sheet.asm Vollbild-Tabelle
#mips_os_basic.asm Zeilennummerierter Ganzzahl-Interpreter BASIC.
#mips_os_desktop.asm mausgesteuerter Programmmanager und Windows
#mips_os_kernel.asm Boot-, Shell- und Systembefehle

.data

#---- booten ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Interaktive TTY-Umgebung fuer MIPS32       |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO-Konsole, Shell, RAM-Laufwerk und Dienste bereit."
msg_disk_ready: .asciiz "[ ok ] RAM-Laufwerk eingebunden: "
msg_disk_files: .asciiz " Dateien, "
msg_hint: .asciiz "Arbeitsflaeche wird gestartet. Befehle im Terminal eingeben."
prompt_user: .asciiz "Gast"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- Befehlsnamen ----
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

#---- Hilfe und Beschreibung ----
help_text: .asciiz "Shell-Befehle / MARS-OS\r\n\r\nSystem: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\nLaufwerk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nProgramme: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nAufruf\r\n  echo TEXT                    Text ausgeben\r\n  color NAME                   Farbe: green cyan yellow white red\r\n  cat|wc|head|tail DATEI       Datei auf dem RAM-Laufwerk lesen\r\n  touch|rm DATEI               Datei anlegen oder loeschen\r\n  cp|mv QUELLE ZIEL            Datei kopieren oder umbenennen\r\n  write|append DATEI TEXT      Zeile ersetzen oder anhaengen\r\n  grep TEXT DATEI              passende Zeilen ausgeben\r\n  sort|hexdump DATEI           Zeilen sortieren oder Bytes anzeigen\r\n  basic [DATEI]                Ganzzahl-BASIC mit Zeilennummern\r\n  edit DATEI                   Vollbild-Texteditor\r\n  sheet DATEI                  Tabellenkalkulation\r\n  calc A OP B                  Ganzzahlrechnung\r\n  base N                       vier Zahlendarstellungen\r\n  banner TEXT                  5x5-Pixelschrift\r\n  fib N | primes N             Zahlenfolgen\r\n  rand N | sleep MS            Zufallszahl oder Wartezeit\r\n  life [N] | guess             Spiel des Lebens oder Zahlenraten\r\n"
about_text: .asciiz "MARS-OS ist ein Lehrbetriebssystem in MIPS-Assembler. Es steuert die TTY per MMIO und wartet kooperativ auf Geraete. Zur Ausstattung gehoeren eine Shell mit Verlauf, ein beschreibbares RAM-Laufwerk, ein Texteditor, eine Tabelle mit Ganzzahlformeln und ein BASIC-Interpreter mit Zeilennummern.\r\n"
msg_unknown: .asciiz "unbekannter Befehl: "

#---- Systemberichte ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nProzessor: MIPS32 little-endian / JavaScript\r\nKonsole: ANSI TTY / MMIO 0xFFFF0000\r\nKooperatives Warten auf Geraete\r\n"
sysinfo_commands: .asciiz "ausgefuehrte Befehle: "
sysinfo_installed: .asciiz "installierte Befehle: "
uptime_prefix: .asciiz "Laufzeit: "
clock_time_prefix: .asciiz "Zeit seit der Epoche: "
clock_timer_prefix: .asciiz "Zaehler / Periode: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "simulierte Zeit: "
clock_device_offline: .asciiz "Timer inaktiv. System Clock fuer MMIO-Zeitmessung verbinden.\r\n"
bench_result_prefix: .asciiz "Leistungstest: "
bench_ips_suffix: .asciiz " Befehle/s"
bench_sample_prefix: .asciiz "Stichprobe: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " Befehle"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "Heap-Grenze: "
mem_stack: .asciiz "Stapelzeiger: "
mem_history: .asciiz "Verlaufspuffer: "
mem_disk: .asciiz "Laufwerk RAM: "
bytes_suffix: .asciiz " Bytes"

#---- Rechner und Umrechnungen ----
result_prefix: .asciiz "Ergebnis: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: Division durch null\r\n"
msg_calc_usage: .asciiz "Aufruf: calc A OP B   Beispiel: calc 0x20 + 22\r\n"
base_decimal: .asciiz "dezimal: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "binaer: "
base_unsigned: .asciiz "vorzeichenlos: "
msg_base_usage: .asciiz "Aufruf: base N   Beispiel: base 0b1011\r\n"

#---- Generatoren und Spiele ----
msg_rand_usage: .asciiz "Aufruf: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "Aufruf: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "Wartezeit vorbei\r\n"
msg_fib_usage: .asciiz "Aufruf: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "Aufruf: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "Aufruf: banner TEXT   Buchstaben, Ziffern und Leerzeichen\r\n"
msg_life_usage: .asciiz "Aufruf: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Spiel des Lebens - Generation "
life_of: .asciiz " / "
life_done: .asciiz "Simulation beendet\r\n"
guess_intro: .asciiz "Errate eine Zahl von 1 bis 100 in sieben Versuchen.\r\n"
guess_prompt: .asciiz "Tipp> "
guess_higher: .asciiz "hoeher\r\n"
guess_lower: .asciiz "niedriger\r\n"
guess_won: .asciiz "richtig: "
guess_tries: .asciiz " Versuche\r\n"
guess_lost: .asciiz "Keine Versuche mehr. Die Zahl war "

#---- Geschichte ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "Verlauf ist leer\r\n"

#---- Dateisystem ----
ls_header: .asciiz "NAME                 GROESSE  ZEILEN\r\n"
ls_empty: .asciiz "Laufwerk ist leer\r\n"
msg_file_missing: .asciiz "Datei nicht gefunden\r\n"
msg_need_name: .asciiz "Dateiname erforderlich\r\n"
msg_disk_volatile: .asciiz "[!] RAM-Laufwerk ist fluechtig. Neustart verwirft Aenderungen.\r\n"
msg_line_too_long: .asciiz "Zeile zu lang\r\n"
msg_name_too_long: .asciiz "Dateiname auf 19 Zeichen begrenzt\r\n"
msg_file_too_large: .asciiz "Dateigrenze von 1023 Bytes ueberschritten\r\n"
msg_sort_too_large: .asciiz "sort: maximal 48 Zeilen mit je 63 Zeichen\r\n"
edit_buffer_full: .asciiz "Puffer voll. Text speichern oder kuerzen."
edit_unsaved: .asciiz " Ungespeichert: s sichern+Ende, d verwerfen, andere Taste bricht ab "
sheet_cell_too_long: .asciiz "Maximal 11 Zeichen. Zelle unveraendert."
sheet_unsaved: .asciiz " Ungespeichert: s sichern+Ende, d verwerfen, andere Taste bricht ab "
basic_unsaved: .asciiz "Programm ungespeichert: D verwerfen, andere Taste bricht ab (SAVE Name)\r\n"
basic_err_line_long: .asciiz "ZEILE ZU LANG"
help_limits: .asciiz "\r\nGrenzen: Name 19, Datei/edit 1023 Bytes, Zelle 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "Laufwerk voll\r\n"
msg_exists: .asciiz "Ziel ist schon vorhanden\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "Aufruf: cp QUELLE ZIEL\r\n"
msg_move_usage: .asciiz "Aufruf: mv QUELLE ZIEL\r\n"
msg_write_usage: .asciiz "Aufruf: write DATEI TEXT / append DATEI TEXT\r\n"
msg_grep_usage: .asciiz "Aufruf: grep TEXT DATEI\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "Zeilen: "
wc_words: .asciiz "  Woerter: "
wc_bytes: .asciiz "  Bytes: "
df_files: .asciiz "Dateien: "
df_of: .asciiz " / "
df_bytes: .asciiz "Bytes: "
df_per_file: .asciiz "Kapazitaet je Datei: "

#---- schnelle Farben ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "Aufruf: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "Farbe der Eingabeaufforderung geaendert\r\n"

#---- Prozesse und Herunterfahren ----
ps_text: .asciiz " PID  ZUSTAND     AUFGABE\r\n   1  laeuft      init/shell\r\n   2  wartet      tty-rx\r\n   3  bereit      tty-tx\r\n   4  inaktiv     ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "System angehalten. Der Simulator kann zurueckgesetzt werden.\r\n"

#---- Kalender ----
date_prefix: .asciiz "Datum: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "Tage seit der Epoche: "

#---- BASIC Interpreter ----
basic_banner: .asciiz "MARS-OS BASIC - 64 Zeilen, A..Z (26 Ganzzahlen)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAME LOAD NAME BYE | Ctrl-C: anhalten\r\n"
basic_ready: .asciiz "BEREIT.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: zurueck zur Shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?ERNEUT EINGEBEN\r\n"
basic_break: .asciiz "UNTERBROCHEN\r\n"
basic_saved: .asciiz "gespeichert in: "
basic_loaded: .asciiz "geladen: "
basic_loaded_tail: .asciiz " Zeilen"
basic_err_prefix: .asciiz "?FEHLER: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / ZEILE "
basic_err_syntax: .asciiz "SYNTAX"
basic_err_line: .asciiz "UNBEKANNTE ZEILE"
basic_err_divzero: .asciiz "DIVISION DURCH NULL"
basic_err_stack: .asciiz "ZU TIEF VERSCHACHTELT"
basic_err_next: .asciiz "NEXT OHNE FOR"
basic_err_return: .asciiz "RETURN OHNE GOSUB"
basic_err_full: .asciiz "PROGRAMM ZU LANG"
msg_basic_usage: .asciiz "Aufruf: basic [DATEI]   Ganzzahl-BASIC mit Zeilennummern\r\n"

#---- Texteditor ----
edit_title: .asciiz " MARS-OS Texteditor   "
edit_modified: .asciiz "   [geaendert]"
edit_line_label: .asciiz "Zeile "
edit_col_label: .asciiz "   Spalte "
edit_bytes_label: .asciiz "   Bytes "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc Menue | ^S sichern ^X sichern+Ende ^Q Ende ^K loeschen ^A Anfang ^E Ende"
edit_menu: .asciiz " Esc  s sichern  q Ende  x sichern+Ende  d loeschen  t Anfang  b Ende "
edit_closed: .asciiz "edit: geschlossen "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "Aufruf: edit DATEI   legt die Datei an, falls sie fehlt\r\n"

#---- Tabellenkalkulation ----
sheet_title: .asciiz " MARS-OS Tabelle   "
sheet_cell_label: .asciiz "Zelle "
sheet_content_label: .asciiz "   Inhalt: "
sheet_input_label: .asciiz "Wert> "
sheet_keys: .asciiz "Pfeile | Enter bearbeiten | Bksp leeren | Esc Menue ^S sichern ^X Ende"
sheet_menu: .asciiz " Esc  s sichern  q Ende  x sichern+Ende  c leeren  r rechnen "
sheet_closed: .asciiz "sheet: geschlossen "
msg_sheet_usage: .asciiz "Aufruf: sheet DATEI   legt die Datei an, falls sie fehlt\r\n"

#---- Fenster-Desktop ----
#Menüleistentitel und Menüeinträge. Auf dem Desktop sind die Menüs angeordnet
#diese Zeichenfolgen, sodass eine längere Übersetzung das Menü nur breiter macht.
desktop_start: .asciiz "[ Start ]"
mb_system:   .asciiz "System"
mb_programs: .asciiz "Programme"
mb_windows:  .asciiz "Fenster"
mb_help:     .asciiz "Hilfe"
mi_about:      .asciiz "Ueber MARS-OS"
mi_sysinfo:    .asciiz "Systeminfo"
mi_memory:     .asciiz "Speicherbericht"
mi_disk:       .asciiz "Plattenbelegung"
mi_restart:    .asciiz "Desktop neu starten"
mi_shutdown:   .asciiz "Ausschalten"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Texteditor"
mi_sheet:      .asciiz "Tabelle"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Werkzeuge"
mi_files:      .asciiz "Dateiverwaltung"
mi_commands:   .asciiz "Befehlsliste"
mi_edit_notes: .asciiz "notes.txt oeffnen"
mi_edit_new:   .asciiz "Neues Dokument"
mi_sheet_open: .asciiz "budget.sht oeffnen"
mi_sheet_new:  .asciiz "Neue Tabelle"
mi_basic_demo: .asciiz "demo.bas oeffnen"
mi_basic_new:  .asciiz "Leere Sitzung"
mi_ascii:      .asciiz "ASCII-Tabelle"
mi_life:       .asciiz "Spiel des Lebens"
mi_guess:      .asciiz "Zahl erraten"
mi_date:       .asciiz "Uhr und Kalender"
mi_bench:      .asciiz "Leistungstest"
mi_banner:     .asciiz "Grosse Buchstaben"
mi_primes:     .asciiz "Primzahlen"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Programmverwaltung"
mi_cascade:    .asciiz "Ueberlappend"
mi_tile:       .asciiz "Nebeneinander"
mi_close:      .asciiz "Fenster schliessen"
mi_close_all:  .asciiz "Alle schliessen"
mi_keys:       .asciiz "Tastatur und Maus"

#Fenstertitel, indiziert nach Fenstertyp.
wt_programs: .asciiz "Programmverwaltung"
wt_about:    .asciiz "Ueber"
wt_files:    .asciiz "Dateiverwaltung"
wt_commands: .asciiz "Befehle"
wt_system:   .asciiz "System"
wt_help:     .asciiz "Hilfe"

files_header:    .asciiz "NAME                 GROESSE"
commands_header: .asciiz "ZUM STARTEN KLICKEN"
taskbar_hint:    .asciiz "Titel ziehen; # aendert Groesse"
press_any_key:   .asciiz "-- Beliebige Taste fuer den Desktop --"

sys_line_kernel:  .asciiz "Kernel   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "Konsole  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "Shell-Befehle"
sys_label_files:    .asciiz "Dateien auf Platte"
sys_label_bytes:    .asciiz "belegte Bytes"
sys_label_windows:  .asciiz "offene Fenster"

about_l1: .asciiz "MARS-OS-Desktop"
about_l2: .asciiz ""
about_l3: .asciiz "Fensterverwaltung, Bildaufbau und Programme"
about_l4: .asciiz "laufen vollstaendig in MIPS-Assembler."
about_l5: .asciiz "Ein Puffer fasst 80x25 Bildschirmzellen."
about_l6: .asciiz "Nur geaenderte Zeilen gehen ans Terminal."
about_l7: .asciiz ""
about_l8: .asciiz "Ziehen: Titel bewegt, # aendert die Groesse."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Maus"
help_l2: .asciiz "  Menues: erst Titel, dann Eintrag anklicken."
help_l3: .asciiz "  Fenster anklicken, zum Bewegen am Titel ziehen."
help_l4: .asciiz "  Groesse: unten rechts am # ziehen."
help_l5: .asciiz "  Schliessen: [X]. Wechseln: Taskleiste."
help_l6: .asciiz "  Listen: Zeile anklicken, Mausrad zum Scrollen."
help_l7: .asciiz "Tastatur"
help_l8: .asciiz "  T/E/W/B  Terminal, Texteditor, Tabelle, BASIC"
help_l9: .asciiz "F/C/I/A/H/P Dateien/Befehle/System/Info/Hilfe/Programme"
help_l10: .asciiz "  S/Tab/X/Q  Start, weiter, zu, Neustart"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS-Desktop\r\n  MARS-OS startet im Desktop. Das Terminal ist ein Programm.\r\n  S: Start    exit | desktop: zurueck zum Desktop\r\n  Menues, verschiebbare Fenster, Kacheln und Listen mit Maus.\r\n"

#---- Startzeit-Disk-Image ----
#Jeder Block verwendet bloße Zeilenumbrüche: Die Festplatte RAM speichert Klartext und die
#Der Konsolentreiber ist es, der eine neue Zeile auf dem Weg nach draußen in CR plus LF umwandelt.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "Diese Platte liegt im Datensegment von MARS-OS.\nDateien sind beschreibbar. Ein Reset stellt den Startzustand her.\nVersuche: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Wer die Maschine baut, lernt sie kennen.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Notizdatei\nedit notes.txt\nPfeile bewegen, Esc oeffnet das Menue.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:Artikel\nB1:Menge\nC1:Preis\nD1:Summe\nA2:Kabel\nB2:3\nC2:12\nD2:=B2*C2\nA3:Platine\nB3:2\nC3:45\nD3:=B3*C3\nA5:SUMME\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM QUADRATE UND LAUFENDE SUMME\n20 PRINT \"N\",\"N*N\",\"SUMME\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"GROSSE SUMME\"\n90 PRINT \"FERTIG\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Schrittsequenzer fuer MIPS Piano "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | MIDI-Klang "
daw_playing_text: .asciiz "WIEDERGABE"
daw_ready_text: .asciiz "BEREIT"
daw_help: .asciiz "Pfeile/Maus | Leertaste Note | P Start | D Demo | C leer | I Klang | T BPM | Q"
daw_legend: .asciiz "Raster: X = Note  . = Pause   Eine Spalte entspricht einer Achtelnote."
sheet_err_text: .asciiz "  #FEHL"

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
