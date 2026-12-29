#MARS-OS 1.3 - un environnement d'exploitation interactif complet TTY
#Ouvrez Outils > TTY Appareil + ANSI Terminal, connectez-vous à MIPS,
#assembler et exécuter; il ouvre le bureau de la souris. Lancez le terminal pour le shell.
#
#Ce fichier contient uniquement le texte localisé. Le noyau lui-même vit dans
#les modules neutres en termes de langue inclus en bas :
#mips_os_lib.asm pilote TTY, contrôle ANSI, chaînes, entiers
#Système de fichiers RAM inscriptible mips_os_fs.asm et ses commandes
#mips_os_apps.asm calculatrice, bannière, calendrier, jeux
#mips_os_edit.asm éditeur de texte plein écran
#mips_os_sheet.asm feuille de calcul plein écran
#mips_os_basic.asm interpréteur de lignes entières numérotées BASIC
#mips_os_desktop.asm Gestionnaire de programmes piloté par la souris et Windows
#mips_os_kernel.asm commandes de démarrage, shell et système

.data

#---- démarrage ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Environnement TTY interactif pour MIPS32   |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Console MMIO, shell, disque RAM et services actifs."
msg_disk_ready: .asciiz "[ ok ] Disque RAM monte: "
msg_disk_files: .asciiz " fichiers, "
msg_hint: .asciiz "Ouverture du bureau. Lancez le Terminal pour saisir des commandes."
prompt_user: .asciiz "invite"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- noms de commandes ----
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

#---- aide et description ----
help_text: .asciiz "Commandes du terminal / MARS-OS\r\n\r\nsysteme: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisque: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\napplications: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nsyntaxe\r\n  echo TEXTE                   afficher le texte\r\n  color NOM                    couleur : green cyan yellow white red\r\n  cat|wc|head|tail FICHIER     lire un fichier du disque RAM\r\n  touch|rm FICHIER             creer ou supprimer un fichier\r\n  cp|mv SOURCE DESTINATION     copier ou renommer un fichier\r\n  write|append FICHIER TEXTE   remplacer ou ajouter une ligne\r\n  grep TEXTE FICHIER           afficher les lignes correspondantes\r\n  sort|hexdump FICHIER         trier ou afficher les octets\r\n  basic [FICHIER]              interpreteur BASIC entier avec lignes numerotees\r\n  edit FICHIER                 editeur de texte plein ecran\r\n  sheet FICHIER                tableur plein ecran\r\n  calc A OP B                  calcul entier : + - * / % & \r\n  base N                       quatre bases numeriques\r\n  banner TEXTE                 lettres bitmap 5x5\r\n  fib N | primes N             suites numeriques\r\n  rand N | sleep MS            entier aleatoire ou attente cooperative\r\n  life [N] | guess             jeu de la vie ou jeu de devinettes\r\n"
about_text: .asciiz "MARS-OS est un noyau pedagogique ecrit en assembleur MIPS. Il commande la TTY par MMIO et attend les peripheriques de maniere cooperative. Le shell gere l'historique. Le disque RAM permet l'ecriture, l'edition de texte, le tableur a formules entieres et le BASIC a lignes numerotees.\r\n"
msg_unknown: .asciiz "commande inconnue: "

#---- rapports système ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprocesseur: MIPS32 little-endian / JavaScript\r\nconsole: ANSI TTY / MMIO 0xFFFF0000\r\nOrdonnancement cooperatif des peripheriques\r\n"
sysinfo_commands: .asciiz "commandes executees: "
sysinfo_installed: .asciiz "commandes installees: "
uptime_prefix: .asciiz "temps de fonctionnement: "
clock_time_prefix: .asciiz "temps depuis l'epoque: "
clock_timer_prefix: .asciiz "compteur / periode: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "temps simule: "
clock_device_offline: .asciiz "Minuterie inactive. Connectez System Clock pour utiliser le MMIO.\r\n"
bench_result_prefix: .asciiz "mesure de performance: "
bench_ips_suffix: .asciiz " instructions/s"
bench_sample_prefix: .asciiz "echantillon: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " instructions"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "limite du tas: "
mem_stack: .asciiz "pointeur de pile: "
mem_history: .asciiz "historique circulaire: "
mem_disk: .asciiz "disque RAM: "
bytes_suffix: .asciiz " octets"

#---- calculatrice et conversions ----
result_prefix: .asciiz "resultat: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: division par zero\r\n"
msg_calc_usage: .asciiz "syntaxe: calc A OP B   exemple: calc 0x20 + 22\r\n"
base_decimal: .asciiz "decimal: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "binaire: "
base_unsigned: .asciiz "non signe: "
msg_base_usage: .asciiz "syntaxe: base N   exemple: base 0b1011\r\n"

#---- générateurs et jeux ----
msg_rand_usage: .asciiz "syntaxe: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "syntaxe: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "delai ecoule\r\n"
msg_fib_usage: .asciiz "syntaxe: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "syntaxe: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "syntaxe: banner TEXTE   lettres, chiffres et espaces\r\n"
msg_life_usage: .asciiz "syntaxe: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Jeu de la vie - generation "
life_of: .asciiz " / "
life_done: .asciiz "simulation terminee\r\n"
guess_intro: .asciiz "Devinez un nombre de 1 a 100 en sept essais.\r\n"
guess_prompt: .asciiz "essai> "
guess_higher: .asciiz "plus grand\r\n"
guess_lower: .asciiz "plus petit\r\n"
guess_won: .asciiz "trouve: "
guess_tries: .asciiz " essais\r\n"
guess_lost: .asciiz "Plus d'essais. Le nombre etait "

#---- histoire ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "historique vide\r\n"

#---- système de fichiers ----
ls_header: .asciiz "NOM                  TAILLE  LIGNES\r\n"
ls_empty: .asciiz "disque vide\r\n"
msg_file_missing: .asciiz "fichier introuvable\r\n"
msg_need_name: .asciiz "nom de fichier requis\r\n"
msg_disk_volatile: .asciiz "[!] Disque RAM volatil. Un redemarrage efface les modifications.\r\n"
msg_line_too_long: .asciiz "Ligne trop longue\r\n"
msg_name_too_long: .asciiz "Nom limite a 19 caracteres\r\n"
msg_file_too_large: .asciiz "Fichier limite a 1023 octets\r\n"
msg_sort_too_large: .asciiz "sort : 48 lignes de 63 caracteres au maximum\r\n"
edit_buffer_full: .asciiz "Tampon plein. Enregistrez ou raccourcissez le texte."
edit_unsaved: .asciiz " Modifications en attente : s sauver+sortir, d ignorer, autre touche annuler"
sheet_cell_too_long: .asciiz "Maximum 11 caracteres. Cellule inchangee."
sheet_unsaved: .asciiz " Modifications en attente : s sauver+sortir, d ignorer, autre touche annuler"
basic_unsaved: .asciiz "Programme non enregistre: D ignorer, autre touche : annuler (SAVE nom)\r\n"
basic_err_line_long: .asciiz "LIGNE TROP LONGUE"
help_limits: .asciiz "\r\nlimites: nom 19, fichier/edit 1023 octets, cellule 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disque plein\r\n"
msg_exists: .asciiz "la destination existe deja\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "syntaxe: cp SOURCE DESTINATION\r\n"
msg_move_usage: .asciiz "syntaxe: mv SOURCE DESTINATION\r\n"
msg_write_usage: .asciiz "syntaxe: write FICHIER TEXTE / append FICHIER TEXTE\r\n"
msg_grep_usage: .asciiz "syntaxe: grep TEXTE FICHIER\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "lignes: "
wc_words: .asciiz "  mots: "
wc_bytes: .asciiz "  octets: "
df_files: .asciiz "fichiers: "
df_of: .asciiz " / "
df_bytes: .asciiz "octets: "
df_per_file: .asciiz "capacite par fichier: "

#---- couleurs d'invite ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "syntaxe: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "couleur de l'invite modifiee\r\n"

#---- processus et arrêt ----
ps_text: .asciiz " PID  ETAT        TACHE\r\n   1  en cours    init/shell\r\n   2  en attente  tty-rx\r\n   3  pret        tty-tx\r\n   4  inactif     ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Systeme arrete. Vous pouvez reinitialiser le simulateur.\r\n"

#---- calendrier ----
date_prefix: .asciiz "date: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "jours depuis l'epoque: "

#---- Interpréteur BASIC ----
basic_banner: .asciiz "MARS-OS BASIC - 64 lignes, A..Z (26 entiers)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NOM LOAD NOM BYE | Ctrl-C: arreter\r\n"
basic_ready: .asciiz "PRET.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: retour au shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?RECOMMENCEZ\r\n"
basic_break: .asciiz "INTERROMPU\r\n"
basic_saved: .asciiz "enregistre dans: "
basic_loaded: .asciiz "charge: "
basic_loaded_tail: .asciiz " lignes"
basic_err_prefix: .asciiz "?ERREUR: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / LIGNE "
basic_err_syntax: .asciiz "SYNTAXE"
basic_err_line: .asciiz "LIGNE INEXISTANTE"
basic_err_divzero: .asciiz "DIVISION PAR ZERO"
basic_err_stack: .asciiz "TROP DE NIVEAUX"
basic_err_next: .asciiz "NEXT SANS FOR"
basic_err_return: .asciiz "RETURN SANS GOSUB"
basic_err_full: .asciiz "PROGRAMME TROP LONG"
msg_basic_usage: .asciiz "syntaxe: basic [FICHIER]   interpreteur BASIC entier avec lignes numerotees\r\n"

#---- éditeur de texte ----
edit_title: .asciiz " MARS-OS Editeur   "
edit_modified: .asciiz "   [modifie]"
edit_line_label: .asciiz "ligne "
edit_col_label: .asciiz "   colonne "
edit_bytes_label: .asciiz "   octets "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S sauver ^X sauver+sortir ^Q sortir ^K effacer ^A debut ^E fin"
edit_menu: .asciiz " Esc  s sauver  q sortir  x sauver+sortir  d effacer  t debut  b fin "
edit_closed: .asciiz "edit: ferme "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "syntaxe: edit FICHIER   cree le fichier s'il manque\r\n"

#---- feuille de calcul ----
sheet_title: .asciiz " MARS-OS Tableur   "
sheet_cell_label: .asciiz "cellule "
sheet_content_label: .asciiz "   contenu: "
sheet_input_label: .asciiz "valeur> "
sheet_keys: .asciiz "Fleches | Enter editer | Bksp vider | Esc menu ^S sauver ^X sortir"
sheet_menu: .asciiz " Esc  s sauver  q sortir  x sauver+sortir  c vider  r recalculer "
sheet_closed: .asciiz "sheet: ferme "
msg_sheet_usage: .asciiz "syntaxe: sheet FICHIER   cree le fichier s'il manque\r\n"

#---- bureau fenêtré ----
#Titres de la barre de menus et entrées de menu. Le bureau présente les menus à partir de
#ces chaînes, donc une traduction plus longue ne fait qu'élargir le menu.
desktop_start: .asciiz "[ Accueil ]"
mb_system:   .asciiz "Systeme"
mb_programs: .asciiz "Programmes"
mb_windows:  .asciiz "Fenetres"
mb_help:     .asciiz "Aide"
mi_about:      .asciiz "A propos de MARS-OS"
mi_sysinfo:    .asciiz "Infos systeme"
mi_memory:     .asciiz "Etat de la memoire"
mi_disk:       .asciiz "Espace disque"
mi_restart:    .asciiz "Relancer le bureau"
mi_shutdown:   .asciiz "Eteindre"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Editeur"
mi_sheet:      .asciiz "Tableur"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Utilitaires"
mi_files:      .asciiz "Gestionnaire de fichiers"
mi_commands:   .asciiz "Liste des commandes"
mi_edit_notes: .asciiz "Ouvrir notes.txt"
mi_edit_new:   .asciiz "Nouveau document"
mi_sheet_open: .asciiz "Ouvrir budget.sht"
mi_sheet_new:  .asciiz "Nouvelle feuille"
mi_basic_demo: .asciiz "Ouvrir demo.bas"
mi_basic_new:  .asciiz "Session vide"
mi_ascii:      .asciiz "Table ASCII"
mi_life:       .asciiz "Jeu de la vie"
mi_guess:      .asciiz "Deviner le nombre"
mi_date:       .asciiz "Horloge et calendrier"
mi_bench:      .asciiz "Test de vitesse"
mi_banner:     .asciiz "Grandes lettres"
mi_primes:     .asciiz "Nombres premiers"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Gestion des programmes"
mi_cascade:    .asciiz "En cascade"
mi_tile:       .asciiz "En mosaique"
mi_close:      .asciiz "Fermer la fenetre"
mi_close_all:  .asciiz "Tout fermer"
mi_keys:       .asciiz "Clavier et souris"

#Titres de fenêtres, indexés par type de fenêtre.
wt_programs: .asciiz "Gestion des programmes"
wt_about:    .asciiz "A propos"
wt_files:    .asciiz "Gestionnaire de fichiers"
wt_commands: .asciiz "Commandes"
wt_system:   .asciiz "Systeme"
wt_help:     .asciiz "Aide"

files_header:    .asciiz "NOM                  TAILLE"
commands_header: .asciiz "CLIQUER POUR LANCER"
taskbar_hint:    .asciiz "Glisser le titre; # redimensionne"
press_any_key:   .asciiz "-- Une touche pour revenir au bureau --"

sys_line_kernel:  .asciiz "noyau    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "console  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "commandes du shell"
sys_label_files:    .asciiz "fichiers sur le disque"
sys_label_bytes:    .asciiz "octets utilises"
sys_label_windows:  .asciiz "fenetres ouvertes"

about_l1: .asciiz "Bureau de MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Le gestionnaire de fenetres, le compositeur"
about_l4: .asciiz "et les applis tournent en assembleur MIPS."
about_l5: .asciiz "Les fenetres occupent un tampon de 80x25."
about_l6: .asciiz "Seules les lignes modifiees vont au terminal."
about_l7: .asciiz ""
about_l8: .asciiz "Glisser le titre pour deplacer, # pour agrandir."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Souris"
help_l2: .asciiz "  Menus : cliquer sur le titre puis sur une entree."
help_l3: .asciiz "  Cliquer pour activer, glisser le titre."
help_l4: .asciiz "  Taille : glisser le # en bas a droite."
help_l5: .asciiz "  Fermer : [X]. Changer : barre des taches."
help_l6: .asciiz "  Listes : cliquer sur une ligne, defiler a la molette."
help_l7: .asciiz "Clavier"
help_l8: .asciiz "  T/E/W/B  Terminal, Editeur, Tableur, BASIC"
help_l9: .asciiz "F/C/I/A/H/P fichiers/cmd/systeme/infos/aide/programmes"
help_l10: .asciiz "  S/Tab/X/Q  Accueil, suivante, fermer, relancer"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nBureau de MARS-OS\r\n  MARS-OS ouvre le bureau. Le terminal en est une application.\r\n  S: Accueil    exit | desktop: retour au bureau\r\n  Menus, fenetres deplacables, mosaique et listes a la souris.\r\n"

#---- image disque au démarrage ----
#Chaque bloc utilise des nouvelles lignes nues : le disque RAM stocke le texte brut et le
#le pilote de console est ce qui transforme une nouvelle ligne en CR plus LF à la sortie.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "Ce disque est dans le segment de donnees de MARS-OS.\nLes fichiers sont modifiables. Au reset, le disque initial revient.\nEssayer: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Comprendre la machine en la construisant.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Bloc-notes\nedit notes.txt\nFleches : deplacer. Esc : menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:article\nB1:qte\nC1:prix\nD1:total\nA2:cable\nB2:3\nC2:12\nD2:=B2*C2\nA3:carte\nB3:2\nC3:45\nD3:=B3*C3\nA5:TOTAL\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM CARRES ET SOMME CUMULEE\n20 PRINT \"N\",\"N*N\",\"TOTAL\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"TOTAL ELEVE\"\n90 PRINT \"TERMINE\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Sequenceur pas a pas MIPS Piano "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | son MIDI "
daw_playing_text: .asciiz "LECTURE"
daw_ready_text: .asciiz "PRET"
daw_help: .asciiz "Fleches/souris | Espace note | P lire | D demo | C vider | I son | T BPM | Q"
daw_legend: .asciiz "Grille: X = note  . = silence   Une colonne vaut une croche."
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
