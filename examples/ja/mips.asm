#MARS-OS 1.3 - 完全な対話型 TTY オペレーティング環境
#[ツール] > TTY デバイス + ANSI ターミナルを開き、MIPS に接続します。
#組み立てて実行します。マウスのデスクトップが開きます。シェルのターミナルを起動します。
#
#このファイルにはローカライズされたテキストのみが含まれます。カーネル自体は
#下部に含まれる言語中立モジュール:
#mips_os_lib.asm TTY ドライバー、ANSI コントロール、文字列、整数
#mips_os_fs.asm 書き込み可能 RAM ファイルシステムとそのコマンド
#mips_os_apps.asm 電卓、バナー、カレンダー、ゲーム
#mips_os_edit.asm フルスクリーン テキスト エディター
#mips_os_sheet.asm 全画面スプレッドシート
#mips_os_basic.asm 行番号付き整数 BASIC インタープリター
#mips_os_desktop.asm マウス駆動のプログラム マネージャーとウィンドウ
#mips_os_kernel.asm ブート、シェル、およびシステム コマンド

.data

#---- ブート ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 no taiwagata TTY kankyo             |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO konsoru, sheru, RAM disuku, sabisu no junbi kanryo."
msg_disk_ready: .asciiz "[ ok ] RAM disuku o maunto: "
msg_disk_files: .asciiz " fairu, "
msg_hint: .asciiz "Desukutoppu o kido shimasu. Komando wa tanmatsu de nyuryoku shite kudasai."
prompt_user: .asciiz "gesuto"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- コマンド名 ----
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

#---- ヘルプと説明 ----
help_text: .asciiz "Sheru komando / MARS-OS\r\n\r\nshisutemu: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisuku: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\napuri: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\ntsukaikata\r\n  echo TEKISUTO                tekisuto o hyoji\r\n  color NAMAE                  iro: green cyan yellow white red\r\n  cat|wc|head|tail FAIRU       RAM disuku no fairu o yomu\r\n  touch|rm FAIRU               fairu no sakusei mata wa sakujo\r\n  cp|mv MOTO SAKI              fairu no fukusha mata wa kaimei\r\n  write|append FAIRU TEKISUTO  gyo no kakikae mata wa tsuika\r\n  grep TEKISUTO FAIRU          itchi suru gyo o hyoji\r\n  sort|hexdump FAIRU           gyo no narabikae mata wa baito hyoji\r\n  basic [FAIRU]                gyobango tsuki seisu BASIC\r\n  edit FAIRU                   zengamen tekisuto edita\r\n  sheet FAIRU                  zengamen hyokeisan\r\n  calc A OP B                  seisu keisan\r\n  base N                       4 shu no kisuhyogen\r\n  banner TEKISUTO              5x5 dotto moji\r\n  fib N | primes N             suretsu\r\n  rand N | sleep MS            ransu mata wa taiki\r\n  life [N] | guess             raifu gemu mata wa kazuate\r\n"
about_text: .asciiz "MARS-OS wa MIPS asenburi de kaita kyoiku yo kaneru desu. MMIO de TTY o seigyo shi, debaisu o kyochoteki ni machimasu. Rireki tsuki sheru, kakikomi dekiru RAM disuku, edita, seisu shiki no hyokeisan to gyobango tsuki BASIC o sonaete imasu.\r\n"
msg_unknown: .asciiz "komando ga mitsukarimasen: "

#---- システムレポート ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\npurosessa: MIPS32 little-endian / JavaScript\r\nkonsoru: ANSI TTY / MMIO 0xFFFF0000\r\nKyochoteki na debaisu machi\r\n"
sysinfo_commands: .asciiz "jikko zumi komando: "
sysinfo_installed: .asciiz "toroku zumi komando: "
uptime_prefix: .asciiz "kado jikan: "
clock_time_prefix: .asciiz "kiten kara no jikan: "
clock_timer_prefix: .asciiz "kaunta / shuki: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "shimyureshon jikan: "
clock_device_offline: .asciiz "Taima wa misetsuzoku desu. MMIO keiji ni wa System Clock o setsuzoku shite kudasai.\r\n"
bench_result_prefix: .asciiz "seino sokutei: "
bench_ips_suffix: .asciiz " meirei/s"
bench_sample_prefix: .asciiz "sanpuru: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " meirei"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "hippu no jogen: "
mem_stack: .asciiz "sutakku pointa: "
mem_history: .asciiz "rireki baffa: "
mem_disk: .asciiz "disuku RAM: "
bytes_suffix: .asciiz " baito"

#---- 計算機と変換 ----
result_prefix: .asciiz "kekka: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: zero de josan\r\n"
msg_calc_usage: .asciiz "tsukaikata: calc A OP B   rei: calc 0x20 + 22\r\n"
base_decimal: .asciiz "jisshin: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "nishin: "
base_unsigned: .asciiz "fugo nashi: "
msg_base_usage: .asciiz "tsukaikata: base N   rei: base 0b1011\r\n"

#---- ジェネレーターとゲーム ----
msg_rand_usage: .asciiz "tsukaikata: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "tsukaikata: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "taiki shuryo\r\n"
msg_fib_usage: .asciiz "tsukaikata: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "tsukaikata: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "tsukaikata: banner TEKISUTO   eiji, suji, kuhaku\r\n"
msg_life_usage: .asciiz "tsukaikata: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Raifu gemu - sedai "
life_of: .asciiz " / "
life_done: .asciiz "shimyureshon shuryo\r\n"
guess_intro: .asciiz "1 kara 100 made no kazu o 7 kai de atete kudasai.\r\n"
guess_prompt: .asciiz "yosoku> "
guess_higher: .asciiz "motto ookii\r\n"
guess_lower: .asciiz "motto chiisai\r\n"
guess_won: .asciiz "seikai: "
guess_tries: .asciiz " kai\r\n"
guess_lost: .asciiz "Kaisu o tsukaimashita. Kotae wa "

#---- 歴史 ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "rireki wa kara desu\r\n"

#---- ファイルシステム ----
ls_header: .asciiz "NAMAE                SAIZU  GYO\r\n"
ls_empty: .asciiz "disuku wa kara desu\r\n"
msg_file_missing: .asciiz "fairu ga arimasen\r\n"
msg_need_name: .asciiz "fairumei ga hitsuyo desu\r\n"
msg_disk_volatile: .asciiz "[!] RAM disuku wa ichijiteki desu. Saikido de henko wa kiemasu.\r\n"
msg_line_too_long: .asciiz "Gyo ga nagasugimasu\r\n"
msg_name_too_long: .asciiz "Fairumei wa 19 moji made\r\n"
msg_file_too_large: .asciiz "Fairu wa 1023 baito made\r\n"
msg_sort_too_large: .asciiz "sort: 48 gyo made, kaku gyo 63 moji made\r\n"
edit_buffer_full: .asciiz "Baffa ga ippai desu. Hozon suru ka mijikaku shite kudasai."
edit_unsaved: .asciiz " Mihozon no henko: s hozon+shuryo, d haki, hoka no ki de torikeshi "
sheet_cell_too_long: .asciiz "11 moji made. Atai wa sono mama desu."
sheet_unsaved: .asciiz " Mihozon no henko: s hozon+shuryo, d haki, hoka no ki de torikeshi "
basic_unsaved: .asciiz "Mihozon no puroguramu: D haki, hoka no ki de torikeshi (SAVE namae)\r\n"
basic_err_line_long: .asciiz "GYO GA NAGASUGIMASU"
help_limits: .asciiz "\r\nseigen: namae 19, fairu/edit 1023 baito, seru 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disuku ga ippai desu\r\n"
msg_exists: .asciiz "saki wa sudeni arimasu\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "tsukaikata: cp MOTO SAKI\r\n"
msg_move_usage: .asciiz "tsukaikata: mv MOTO SAKI\r\n"
msg_write_usage: .asciiz "tsukaikata: write FAIRU TEKISUTO / append FAIRU TEKISUTO\r\n"
msg_grep_usage: .asciiz "tsukaikata: grep TEKISUTO FAIRU\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "gyo: "
wc_words: .asciiz "  tango: "
wc_bytes: .asciiz "  baito: "
df_files: .asciiz "fairu: "
df_of: .asciiz " / "
df_bytes: .asciiz "baito: "
df_per_file: .asciiz "fairu goto no yoryo: "

#---- プロンプトカラー ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "tsukaikata: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "puromputo no iro o henko shimashita\r\n"

#---- プロセスとシャットダウン ----
ps_text: .asciiz " PID  JOTAI       TASUKU\r\n   1  jikko       init/shell\r\n   2  machi       tty-rx\r\n   3  junbi       tty-tx\r\n   4  taiki       ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Shisutemu teishi. Shimyureta o risetto dekimasu.\r\n"

#----カレンダー----
date_prefix: .asciiz "hizuke: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "kiten kara no nissu: "

#---- BASIC インタプリタ ----
basic_banner: .asciiz "MARS-OS BASIC - 64 gyo, A..Z (26 seisu)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAMAE LOAD NAMAE BYE | Ctrl-C: teishi\r\n"
basic_ready: .asciiz "JUNBI KANRYO.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: sheru ni modorimasu\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?SAINYURYOKU\r\n"
basic_break: .asciiz "CHUDAN\r\n"
basic_saved: .asciiz "hozon saki: "
basic_loaded: .asciiz "yomikomi: "
basic_loaded_tail: .asciiz " gyo"
basic_err_prefix: .asciiz "?ERA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / GYO "
basic_err_syntax: .asciiz "KOBUN"
basic_err_line: .asciiz "GYO GA ARIMASEN"
basic_err_divzero: .asciiz "ZERO DE JOSAN"
basic_err_stack: .asciiz "IREKO GA FUKASUGIMASU"
basic_err_next: .asciiz "FOR NO NAI NEXT"
basic_err_return: .asciiz "GOSUB NO NAI RETURN"
basic_err_full: .asciiz "PUROGURAMU GA NAGASUGIMASU"
msg_basic_usage: .asciiz "tsukaikata: basic [FAIRU]   gyobango tsuki seisu BASIC\r\n"

#---- テキストエディタ ----
edit_title: .asciiz " MARS-OS Tekisuto edita   "
edit_modified: .asciiz "   [henko ari]"
edit_line_label: .asciiz "gyo "
edit_col_label: .asciiz "   retsu "
edit_bytes_label: .asciiz "   baito "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menyu | ^S hozon ^X hozon+shuryo ^Q shuryo ^K sakujo ^A sentou ^E matsu"
edit_menu: .asciiz " Esc  s hozon  q shuryo  x hozon+shuryo  d sakujo  t sentou  b matsu "
edit_closed: .asciiz "edit: tojimashita "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "tsukaikata: edit FAIRU   fairu ga nakereba sakusei\r\n"

#---- スプレッドシート ----
sheet_title: .asciiz " MARS-OS Hyokeisan   "
sheet_cell_label: .asciiz "seru "
sheet_content_label: .asciiz "   naiyo: "
sheet_input_label: .asciiz "atai> "
sheet_keys: .asciiz "Yajirushi | Enter henshu | Bksp kesu | Esc menyu ^S hozon ^X shuryo"
sheet_menu: .asciiz " Esc  s hozon  q shuryo  x hozon+shuryo  c kesu  r saikeisan "
sheet_closed: .asciiz "sheet: tojimashita "
msg_sheet_usage: .asciiz "tsukaikata: sheet FAIRU   fairu ga nakereba sakusei\r\n"

#---- ウィンドウデスクトップ ----
#メニュー バーのタイトルとメニュー エントリ。デスクトップにはメニューがレイアウトされます。
#これらの文字列なので、翻訳を長くしてもメニューが広くなるだけです。
desktop_start: .asciiz "[ Kaishi ]"
mb_system:   .asciiz "Shisutemu"
mb_programs: .asciiz "Puroguramu"
mb_windows:  .asciiz "Uindou"
mb_help:     .asciiz "Herupu"
mi_about:      .asciiz "Gaiyo: MARS-OS"
mi_sysinfo:    .asciiz "Shisutemu joho"
mi_memory:     .asciiz "Memori shiyojoho"
mi_disk:       .asciiz "Disuku shiyoryo"
mi_restart:    .asciiz "Desukutoppu saikido"
mi_shutdown:   .asciiz "Shuryo"
mi_terminal:   .asciiz "Tanmatsu"
mi_editor:     .asciiz "Tekisuto edita"
mi_sheet:      .asciiz "Hyokeisan"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Tsuru"
mi_files:      .asciiz "Fairu kanri"
mi_commands:   .asciiz "Komando ichiran"
mi_edit_notes: .asciiz "notes.txt o hiraku"
mi_edit_new:   .asciiz "Shinki bunsho"
mi_sheet_open: .asciiz "budget.sht o hiraku"
mi_sheet_new:  .asciiz "Shinki hyo"
mi_basic_demo: .asciiz "demo.bas o hiraku"
mi_basic_new:  .asciiz "Kara no sesshon"
mi_ascii:      .asciiz "ASCII hyo"
mi_life:       .asciiz "Raifu gemu"
mi_guess:      .asciiz "Kazuate gemu"
mi_date:       .asciiz "Tokei to karenda"
mi_bench:      .asciiz "Seino tesuto"
mi_banner:     .asciiz "Ookina moji"
mi_primes:     .asciiz "Sosu"
mi_fib:        .asciiz "Fibonatchi"
mi_programs:   .asciiz "Puroguramu kanri"
mi_cascade:    .asciiz "Kasaneru"
mi_tile:       .asciiz "Narabete hyoji"
mi_close:      .asciiz "Uindou o tojiru"
mi_close_all:  .asciiz "Subete tojiru"
mi_keys:       .asciiz "Kibodo to mausu"

#ウィンドウのタイトル。ウィンドウの種類ごとにインデックスが付けられます。
wt_programs: .asciiz "Puroguramu kanri"
wt_about:    .asciiz "Gaiyo"
wt_files:    .asciiz "Fairu kanri"
wt_commands: .asciiz "Komando"
wt_system:   .asciiz "Shisutemu"
wt_help:     .asciiz "Herupu"

files_header:    .asciiz "NAMAE                SAIZU"
commands_header: .asciiz "KURIKKU DE JIKKO"
taskbar_hint:    .asciiz "Taitoru o doraggu; # de saizu henko"
press_any_key:   .asciiz "-- Nin'i no ki de desukutoppu ni modoru --"

sys_line_kernel:  .asciiz "kaneru   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsoru  ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "sheru komando"
sys_label_files:    .asciiz "disuku no fairu"
sys_label_bytes:    .asciiz "shiyo baito"
sys_label_windows:  .asciiz "hiraita uindou"

about_l1: .asciiz "MARS-OS desukutoppu"
about_l2: .asciiz ""
about_l3: .asciiz "Uindou kanri, gosei, subete no apuri ga"
about_l4: .asciiz "MIPS asemburi de ugoku."
about_l5: .asciiz "Gamen wa 80x25 masu no baffa ni egaku."
about_l6: .asciiz "Kawatta gyo dake tanmatsu ni okuru."
about_l7: .asciiz ""
about_l8: .asciiz "Taitoru o hiite ido, # de saizu henko."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mausu"
help_l2: .asciiz "  Menyu: taitoru no ato komoku o kurikku."
help_l3: .asciiz "  Kurikku de sentaku, taitoru o hiite ido."
help_l4: .asciiz "  Migi shita no # o hiite saizu henko."
help_l5: .asciiz "  [X] de tojiru. Tasukuba de kirikae."
help_l6: .asciiz "  Gyo o kurikku, hoiru de sukurooru."
help_l7: .asciiz "Kibodo"
help_l8: .asciiz "  T/E/W/B  Tanmatsu, Tekisuto edita, Hyokeisan, BASIC"
help_l9: .asciiz "F/C/I/A/H/P fairu/komando/shisutemu/gaiyo/herupu/apuri"
help_l10: .asciiz "  S/Tab/X/Q  Kaishi, tsugi, tojiru, saikido"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS desukutoppu\r\n  MARS-OS wa desukutoppu de hajimaru. Tanmatsu mo apuri desu.\r\n  S: Kaishi    exit | desktop: desukutoppu ni modoru\r\n  Menyu, ido to saizu henko, seiretsu, mausu no risuto.\r\n"

#---- 起動時のディスクイメージ ----
#すべてのブロックは裸の改行を使用します。RAM ディスクにはプレーン テキストが保存され、
#コンソールドライバーは、途中で改行を CR と LF に変換します。
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS no disuku wa deta ryoiki ni aru.\nFairu wa kakikae kanou. Risetto de moto no disuku ni modoru.\nTamesu: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Jibun de tsukutte shikumi o manabo.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Memo fairu\nedit notes.txt\nYajirushi de ido, Esc de menyu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:hinmoku\nB1:kosu\nC1:tanka\nD1:gokei\nA2:keburu\nB2:3\nC2:12\nD2:=B2*C2\nA3:kiban\nB3:2\nC3:45\nD3:=B3*C3\nA5:GOKEI\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM NIJO TO RUIKEI\n20 PRINT \"N\",\"N*N\",\"GOKEI\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"GOKEI WA OOKII\"\n90 PRINT \"SHURYO\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano suteppu shikensa "
daw_tempo_text: .asciiz "Tenpo "
daw_bpm_text: .asciiz " BPM | MIDI onshoku "
daw_playing_text: .asciiz "SAISEI"
daw_ready_text: .asciiz "JUNBI"
daw_help: .asciiz "Yajirushi/mausu | Supesu onpu | P saisei | D demo | C kesu | I oto | T BPM | Q"
daw_legend: .asciiz "Gamen: X = onpu  . = kyufu   Kaku retsu wa hachibu onpu hitotsu bun desu."
sheet_err_text: .asciiz "   #ERA"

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
