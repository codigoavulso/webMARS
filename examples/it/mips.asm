#MARS-OS 1.3 - un ambiente operativo TTY interattivo e completo
#Apri Strumenti > TTY Dispositivo + ANSI Terminale, connettiti a MIPS,
#assemblare e correre; apre il desktop del mouse. Avvia Terminal per la shell.
#
#Questo file contiene solo il testo localizzato. Il kernel stesso vive
#i moduli linguistici neutri inclusi in basso:
#mips_os_lib.asm TTY driver, ANSI controllo, stringhe, numeri interi
#mips_os_fs.asm filesystem RAM scrivibile e relativi comandi
#mips_os_apps.asm calcolatrice, banner, calendario, giochi
#mips_os_edit.asm editor di testo a schermo intero
#mips_os_sheet.asm foglio di calcolo a schermo intero
#mips_os_basic.asm riga numerata intera BASIC interprete
#mips_os_desktop.asm Program Manager e Windows guidati dal mouse
#mips_os_kernel.asm comandi di avvio, shell e sistema

.data

#---- avvio ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Ambiente TTY interattivo per MIPS32        |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Console MMIO, shell, disco RAM e servizi attivi."
msg_disk_ready: .asciiz "[ ok ] Disco RAM montato: "
msg_disk_files: .asciiz " file, "
msg_hint: .asciiz "Avvio della scrivania. Apri il terminale per inserire comandi."
prompt_user: .asciiz "ospite"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- nomi dei comandi ----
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

#---- aiuto e descrizione ----
help_text: .asciiz "Comandi della shell / MARS-OS\r\n\r\nsistema: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisco: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\napplicazioni: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nuso\r\n  echo TESTO                   mostra il testo\r\n  color NOME                   colore: green cyan yellow white red\r\n  cat|wc|head|tail FILE        leggi un file sul disco RAM\r\n  touch|rm FILE                crea o elimina un file\r\n  cp|mv ORIGINE DESTINAZIONE   copia o rinomina un file\r\n  write|append FILE TESTO      sostituisci o aggiungi una riga\r\n  grep TESTO FILE              mostra le righe corrispondenti\r\n  sort|hexdump FILE            ordina le righe o mostra i byte\r\n  basic [FILE]                 interprete BASIC intero con righe numerate\r\n  edit FILE                    editor di testo a schermo intero\r\n  sheet FILE                   foglio di calcolo a schermo intero\r\n  calc A OP B                  calcolo intero\r\n  base N                       quattro rappresentazioni numeriche\r\n  banner TESTO                 lettere bitmap 5x5\r\n  fib N | primes N             serie numeriche\r\n  rand N | sleep MS            intero casuale o attesa cooperativa\r\n  life [N] | guess             gioco della vita o indovinello\r\n"
about_text: .asciiz "MARS-OS e un kernel didattico in assembly MIPS. Controlla la TTY tramite MMIO e attende i dispositivi in modo cooperativo. Include una shell con cronologia, un disco RAM scrivibile, un editor, un foglio con formule intere e un interprete BASIC con righe numerate.\r\n"
msg_unknown: .asciiz "comando sconosciuto: "

#---- reporting di sistema ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocessore: MIPS32 little-endian / JavaScript\r\nconsole: ANSI TTY / MMIO 0xFFFF0000\r\nAttesa cooperativa dei dispositivi\r\n"
sysinfo_commands: .asciiz "comandi eseguiti: "
sysinfo_installed: .asciiz "comandi installati: "
uptime_prefix: .asciiz "tempo di attivita: "
clock_time_prefix: .asciiz "tempo dall'epoca: "
clock_timer_prefix: .asciiz "contatore / periodo: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "tempo simulato: "
clock_device_offline: .asciiz "Timer inattivo. Collega System Clock per i tempi MMIO.\r\n"
bench_result_prefix: .asciiz "prova prestazioni: "
bench_ips_suffix: .asciiz " istruzioni/s"
bench_sample_prefix: .asciiz "campione: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " istruzioni"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "limite heap: "
mem_stack: .asciiz "puntatore allo stack: "
mem_history: .asciiz "cronologia circolare: "
mem_disk: .asciiz "disco RAM: "
bytes_suffix: .asciiz " byte"

#---- calcolatrice e conversioni ----
result_prefix: .asciiz "risultato: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: divisione per zero\r\n"
msg_calc_usage: .asciiz "uso: calc A OP B   esempio: calc 0x20 + 22\r\n"
base_decimal: .asciiz "decimale: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "binario: "
base_unsigned: .asciiz "senza segno: "
msg_base_usage: .asciiz "uso: base N   esempio: base 0b1011\r\n"

#---- generatori e giochi ----
msg_rand_usage: .asciiz "uso: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "uso: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "attesa terminata\r\n"
msg_fib_usage: .asciiz "uso: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "uso: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "uso: banner TESTO   lettere, cifre e spazi\r\n"
msg_life_usage: .asciiz "uso: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Gioco della vita - generazione "
life_of: .asciiz " / "
life_done: .asciiz "simulazione terminata\r\n"
guess_intro: .asciiz "Indovina un numero da 1 a 100 in sette tentativi.\r\n"
guess_prompt: .asciiz "tentativo> "
guess_higher: .asciiz "piu alto\r\n"
guess_lower: .asciiz "piu basso\r\n"
guess_won: .asciiz "esatto: "
guess_tries: .asciiz " tentativi\r\n"
guess_lost: .asciiz "Tentativi esauriti. Il numero era "

#---- storia ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "cronologia vuota\r\n"

#----file system ----
ls_header: .asciiz "NOME                 DIMENSIONE  RIGHE\r\n"
ls_empty: .asciiz "disco vuoto\r\n"
msg_file_missing: .asciiz "file non trovato\r\n"
msg_need_name: .asciiz "serve un nome di file\r\n"
msg_disk_volatile: .asciiz "[!] Disco RAM volatile. Il riavvio cancella le modifiche.\r\n"
msg_line_too_long: .asciiz "Riga troppo lunga\r\n"
msg_name_too_long: .asciiz "Nome limitato a 19 caratteri\r\n"
msg_file_too_large: .asciiz "File limitato a 1023 byte\r\n"
msg_sort_too_large: .asciiz "sort: massimo 48 righe di 63 caratteri\r\n"
edit_buffer_full: .asciiz "Buffer pieno. Salva o accorcia il testo."
edit_unsaved: .asciiz " Modifiche non salvate: s salva+esci, d scarta, altro tasto annulla "
sheet_cell_too_long: .asciiz "Massimo 11 caratteri. Cella invariata."
sheet_unsaved: .asciiz " Modifiche non salvate: s salva+esci, d scarta, altro tasto annulla "
basic_unsaved: .asciiz "Programma non salvato: D scarta, altro tasto annulla (SAVE nome)\r\n"
basic_err_line_long: .asciiz "RIGA TROPPO LUNGA"
help_limits: .asciiz "\r\nlimiti: nome 19, file/edit 1023 byte, cella 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disco pieno\r\n"
msg_exists: .asciiz "la destinazione esiste gia\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "uso: cp ORIGINE DESTINAZIONE\r\n"
msg_move_usage: .asciiz "uso: mv ORIGINE DESTINAZIONE\r\n"
msg_write_usage: .asciiz "uso: write FILE TESTO / append FILE TESTO\r\n"
msg_grep_usage: .asciiz "uso: grep TESTO FILE\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "righe: "
wc_words: .asciiz "  parole: "
wc_bytes: .asciiz "  byte: "
df_files: .asciiz "file: "
df_of: .asciiz " / "
df_bytes: .asciiz "byte: "
df_per_file: .asciiz "capacita per file: "

#---- colori richiesti ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "uso: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "colore del prompt aggiornato\r\n"

#---- processi e arresti ----
ps_text: .asciiz " PID  STATO       PROCESSO\r\n   1  attivo      init/shell\r\n   2  attesa      tty-rx\r\n   3  pronto      tty-tx\r\n   4  inattivo    ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Sistema arrestato. Puoi ripristinare il simulatore.\r\n"

#---- calendario ----
date_prefix: .asciiz "data: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "giorni dall'epoca: "

#---- BASIC interprete ----
basic_banner: .asciiz "MARS-OS BASIC - 64 righe, A..Z (26 interi)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NOME LOAD NOME BYE | Ctrl-C: arresta\r\n"
basic_ready: .asciiz "PRONTO.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: ritorno alla shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?RIPROVA\r\n"
basic_break: .asciiz "INTERROTTO\r\n"
basic_saved: .asciiz "salvato in: "
basic_loaded: .asciiz "caricate: "
basic_loaded_tail: .asciiz " righe"
basic_err_prefix: .asciiz "?ERRORE: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / RIGA "
basic_err_syntax: .asciiz "SINTASSI"
basic_err_line: .asciiz "RIGA INESISTENTE"
basic_err_divzero: .asciiz "DIVISIONE PER ZERO"
basic_err_stack: .asciiz "TROPPI LIVELLI"
basic_err_next: .asciiz "NEXT SENZA FOR"
basic_err_return: .asciiz "RETURN SENZA GOSUB"
basic_err_full: .asciiz "PROGRAMMA TROPPO LUNGO"
msg_basic_usage: .asciiz "uso: basic [FILE]   interprete BASIC intero con righe numerate\r\n"

#---- editor di testo ----
edit_title: .asciiz " MARS-OS Editor di testo   "
edit_modified: .asciiz "   [modificato]"
edit_line_label: .asciiz "riga "
edit_col_label: .asciiz "   colonna "
edit_bytes_label: .asciiz "   byte "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S salva ^X salva+esci ^Q esci ^K elimina ^A inizio ^E fine"
edit_menu: .asciiz " Esc  s salva  q esci  x salva+esci  d elimina  t inizio  b fine "
edit_closed: .asciiz "edit: chiuso "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "uso: edit FILE   crea il file se manca\r\n"

#---- foglio di calcolo ----
sheet_title: .asciiz " MARS-OS Foglio di calcolo   "
sheet_cell_label: .asciiz "cella "
sheet_content_label: .asciiz "   contenuto: "
sheet_input_label: .asciiz "valore> "
sheet_keys: .asciiz "Frecce | Enter modifica | Bksp svuota | Esc menu ^S salva ^X esci"
sheet_menu: .asciiz " Esc  s salva  q esci  x salva+esci  c svuota  r ricalcola "
sheet_closed: .asciiz "sheet: chiuso "
msg_sheet_usage: .asciiz "uso: sheet FILE   crea il file se manca\r\n"

#---- desktop con finestra ----
#Titoli della barra dei menu e voci di menu. Il desktop presenta i menu da
#queste stringhe, quindi una traduzione più lunga non fa altro che allargare il menu.
desktop_start: .asciiz "[ Avvio ]"
mb_system:   .asciiz "Sistema"
mb_programs: .asciiz "Programmi"
mb_windows:  .asciiz "Finestre"
mb_help:     .asciiz "Aiuto"
mi_about:      .asciiz "Info su MARS-OS"
mi_sysinfo:    .asciiz "Info di sistema"
mi_memory:     .asciiz "Stato memoria"
mi_disk:       .asciiz "Uso del disco"
mi_restart:    .asciiz "Riavvia desktop"
mi_shutdown:   .asciiz "Spegni"
mi_terminal:   .asciiz "Terminale"
mi_editor:     .asciiz "Editor di testo"
mi_sheet:      .asciiz "Foglio di calcolo"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Utilita"
mi_files:      .asciiz "Gestione file"
mi_commands:   .asciiz "Elenco comandi"
mi_edit_notes: .asciiz "Apri notes.txt"
mi_edit_new:   .asciiz "Nuovo documento"
mi_sheet_open: .asciiz "Apri budget.sht"
mi_sheet_new:  .asciiz "Nuovo foglio"
mi_basic_demo: .asciiz "Apri demo.bas"
mi_basic_new:  .asciiz "Sessione vuota"
mi_ascii:      .asciiz "Tabella ASCII"
mi_life:       .asciiz "Gioco della vita"
mi_guess:      .asciiz "Indovina il numero"
mi_date:       .asciiz "Orologio e calendario"
mi_bench:      .asciiz "Test prestazioni"
mi_banner:     .asciiz "Lettere grandi"
mi_primes:     .asciiz "Numeri primi"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Gestione programmi"
mi_cascade:    .asciiz "Sovrapponi"
mi_tile:       .asciiz "Affianca"
mi_close:      .asciiz "Chiudi finestra"
mi_close_all:  .asciiz "Chiudi tutto"
mi_keys:       .asciiz "Tastiera e mouse"

#Titoli delle finestre, indicizzati per tipo di finestra.
wt_programs: .asciiz "Gestione programmi"
wt_about:    .asciiz "Info su"
wt_files:    .asciiz "Gestione file"
wt_commands: .asciiz "Comandi"
wt_system:   .asciiz "Sistema"
wt_help:     .asciiz "Aiuto"

files_header:    .asciiz "NOME                 DIM."
commands_header: .asciiz "FAI CLIC PER AVVIARE"
taskbar_hint:    .asciiz "Trascina il titolo; # ridimensiona"
press_any_key:   .asciiz "-- Premi un tasto per tornare al desktop --"

sys_line_kernel:  .asciiz "nucleo   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "console  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "comandi shell"
sys_label_files:    .asciiz "file sul disco"
sys_label_bytes:    .asciiz "byte usati"
sys_label_windows:  .asciiz "finestre aperte"

about_l1: .asciiz "Desktop di MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Gestore finestre, compositore e applicazioni"
about_l4: .asciiz "sono scritti in assembly MIPS."
about_l5: .asciiz "Le finestre usano un buffer di 80x25 celle."
about_l6: .asciiz "Al terminale arrivano solo le righe cambiate."
about_l7: .asciiz ""
about_l8: .asciiz "Trascina il titolo per spostare, # per la misura."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mouse"
help_l2: .asciiz "  Menu: fai clic sul titolo e poi sulla voce."
help_l3: .asciiz "  Fai clic per attivare, trascina il titolo."
help_l4: .asciiz "  Dimensione: trascina il # in basso a destra."
help_l5: .asciiz "  Chiudi con [X], cambia dalla barra in basso."
help_l6: .asciiz "  Liste: scegli una riga, scorri con la rotella."
help_l7: .asciiz "Tastiera"
help_l8: .asciiz "T/E/W/B: terminale/editor/foglio/BASIC"
help_l9: .asciiz "F/C/I/A/H/P file/comandi/sistema/info/aiuto/programmi"
help_l10: .asciiz "  S/Tab/X/Q  Avvio, seguente, chiudi, riavvia"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nDesktop di MARS-OS\r\n  MARS-OS si avvia nel desktop. Il terminale e un programma.\r\n  S: Avvio    exit | desktop: torna al desktop\r\n  Menu, finestre mobili, affiancamento e liste col mouse.\r\n"

#---- immagine del disco dell'ora di avvio ----
#Ogni blocco utilizza semplici ritorni a capo: il disco RAM memorizza testo semplice e il
#il driver della console è ciò che trasforma un ritorno a capo in CR più LF in uscita.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS tiene il disco nel segmento dati.\nI file cambiano; il reset ripristina il disco iniziale.\nProva: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Impara a conoscere la macchina costruendola.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Blocco note\nedit notes.txt\nFrecce per spostare, Esc per il menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:articolo\nB1:qta\nC1:prezzo\nD1:totale\nA2:cavo\nB2:3\nC2:12\nD2:=B2*C2\nA3:scheda\nB3:2\nC3:45\nD3:=B3*C3\nA5:TOTALE\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM QUADRATI E SOMMA PROGRESSIVA\n20 PRINT \"N\",\"N*N\",\"TOTALE\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"TOTALE ELEVATO\"\n90 PRINT \"FINE\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Sequenziatore a passi MIPS Piano "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | timbro MIDI "
daw_playing_text: .asciiz "IN ASCOLTO"
daw_ready_text: .asciiz "PRONTO"
daw_help: .asciiz "Frecce/mouse | Spazio nota | P suona | D demo | C vuota | I voce | T BPM | Q"
daw_legend: .asciiz "Griglia: X = nota  . = pausa   Ogni colonna vale una croma."
sheet_err_text: .asciiz "   #ERR"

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
