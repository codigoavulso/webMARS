#MARS-OS 1.3 - 완전한 대화형 TTY 운영 환경
#도구 > TTY 장치 + ANSI 터미널을 열고 MIPS에 연결합니다.
#조립하고 실행하십시오. 마우스 데스크탑이 열립니다. 셸용 터미널을 시작합니다.
#
#이 파일에는 현지화된 텍스트만 들어 있습니다. 커널 자체는
#하단에 포함된 언어 중립 모듈:
#mips_os_lib.asm TTY 드라이버, ANSI 제어, 문자열, 정수
#mips_os_fs.asm 쓰기 가능 RAM 파일 시스템 및 해당 명령
#mips_os_apps.asm 계산기, 배너, 달력, 게임
#mips_os_edit.asm 전체 화면 텍스트 편집기
#mips_os_sheet.asm 전체 화면 스프레드시트
#mips_os_basic.asm 줄 번호 정수 BASIC 인터프리터
#mips_os_desktop.asm 마우스 구동 프로그램 관리자 및 창
#mips_os_kernel.asm 부팅, 셸 및 시스템 명령

.data

#---- 부팅 ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 daehwahyeong TTY hwangyeong         |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO konsol, syel, RAM diseukeu, seobiseu junbi wanryo."
msg_disk_ready: .asciiz "[ ok ] RAM diseukeu yeongyeoldoem: "
msg_disk_files: .asciiz " pail, "
msg_hint: .asciiz "Batanghwamyeon sijak. Myeongnyeongeun teomineoleseo ipnyeokhaseyo."
prompt_user: .asciiz "sonnim"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- 명령 이름 ----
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

#---- 도움말 및 설명 ----
help_text: .asciiz "Syel myeongnyeong / MARS-OS\r\n\r\nsiseutem: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndiseukeu: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\neungyong: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nsayongbeop\r\n  echo MUNJA                   munja chullyeok\r\n  color IREUM                  saek: green cyan yellow white red\r\n  cat|wc|head|tail PAIL        RAM diseukeu pail ilgi\r\n  touch|rm PAIL                pail saengseong ttoneun sakje\r\n  cp|mv CHULCHEO DAESANG       pail boksa ttoneun ireum byeongyeong\r\n  write|append PAIL MUNJA      han jul gyoche ttoneun chuga\r\n  grep MUNJA PAIL              ilchi haneun jul chullyeok\r\n  sort|hexdump PAIL            jeongnyeol ttoneun baiteu chullyeok\r\n  basic [PAIL]                 jul beonho inneun jeongsu BASIC\r\n  edit PAIL                    jeonche hwamyeon pyeonjipgi\r\n  sheet PAIL                   jeonche hwamyeon pyogyesan\r\n  calc A OP B                  jeongsu yeonsan\r\n  base N                       ne gaji jinsubeop\r\n  banner MUNJA                 5x5 jeom munja\r\n  fib N | primes N             suyeol\r\n  rand N | sleep MS            nansu ttoneun daegi\r\n  life [N] | guess             saengmyeong geim ttoneun sutja matchugi\r\n"
about_text: .asciiz "MARS-OS neun MIPS eosembeolli ro sseun gyoyugyong keoneol imnida. MMIO ro TTY reul jeeohago jangchireul hyeopryeokjeogeuro gidarimnida. Girok inneun syel, sseugi ganeunghan RAM diseukeu, pyeonjipgi, jeongsu susik pyogyesan mit jul beonho BASIC haeseokgireul jegonghamnida.\r\n"
msg_unknown: .asciiz "myeongnyeongeul chajeul su eopseum: "

#---- 시스템 보고 ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\ncheorigi: MIPS32 little-endian / JavaScript\r\nkonsol: ANSI TTY / MMIO 0xFFFF0000\r\nhyeopryeokjeok jangchi daegi\r\n"
sysinfo_commands: .asciiz "silhaenghan myeongnyeong: "
sysinfo_installed: .asciiz "seolchidoen myeongnyeong: "
uptime_prefix: .asciiz "gadong sigan: "
clock_time_prefix: .asciiz "gijun sigan: "
clock_timer_prefix: .asciiz "gyesugi / jugi: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "moui sigan: "
clock_device_offline: .asciiz "Taimeo kkeojim. MMIO siganeun System Clock eul yeongyeolhaseyo.\r\n"
bench_result_prefix: .asciiz "seongneung cheukjeong: "
bench_ips_suffix: .asciiz " myeongnyeongeo/s"
bench_sample_prefix: .asciiz "pyobon: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " myeongnyeongeo"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "hip hangye: "
mem_stack: .asciiz "seutaek pointeo: "
mem_history: .asciiz "girok beopeo: "
mem_disk: .asciiz "diseukeu RAM: "
bytes_suffix: .asciiz " baiteu"

#---- 계산기 및 변환 ----
result_prefix: .asciiz "gyeolgwa: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: 0 euro nanum\r\n"
msg_calc_usage: .asciiz "sayongbeop: calc A OP B   yesi: calc 0x20 + 22\r\n"
base_decimal: .asciiz "sipjinsu: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "ijinsu: "
base_unsigned: .asciiz "buho eopseum: "
msg_base_usage: .asciiz "sayongbeop: base N   yesi: base 0b1011\r\n"

#---- 발전기 및 게임 ----
msg_rand_usage: .asciiz "sayongbeop: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "sayongbeop: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "daegi kkeut\r\n"
msg_fib_usage: .asciiz "sayongbeop: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "sayongbeop: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "sayongbeop: banner MUNJA   geulja, sutja, gongbaek\r\n"
msg_life_usage: .asciiz "sayongbeop: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Saengmyeong geim - sedae "
life_of: .asciiz " / "
life_done: .asciiz "moui silhaeng wallyo\r\n"
guess_intro: .asciiz "1 buteo 100 kkaji sutjareul ilgop beon anae matchuseyo.\r\n"
guess_prompt: .asciiz "chucheuk> "
guess_higher: .asciiz "deo keum\r\n"
guess_lower: .asciiz "deo jageum\r\n"
guess_won: .asciiz "jeongdap: "
guess_tries: .asciiz " hoe\r\n"
guess_lost: .asciiz "Gihoe kkeut. Jeongdap "

#---- 역사 ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "girok eopseum\r\n"

#---- 파일 시스템 ----
ls_header: .asciiz "IREUM                KEUGI  JUL\r\n"
ls_empty: .asciiz "bin diseukeu\r\n"
msg_file_missing: .asciiz "pail eopseum\r\n"
msg_need_name: .asciiz "pail ireum pilyo\r\n"
msg_disk_volatile: .asciiz "[!] RAM diseukeuneun imsiim. Dasi sijakhamyeon byeongyeongi sarajim.\r\n"
msg_line_too_long: .asciiz "Juri neomu gim\r\n"
msg_name_too_long: .asciiz "Ireum choedae 19 ja\r\n"
msg_file_too_large: .asciiz "Pail choedae 1023 baiteu\r\n"
msg_sort_too_large: .asciiz "sort: 48 jul, julmada 63 ja kkaji\r\n"
edit_buffer_full: .asciiz "Beopeo gadeuk. Jeojanghageona munjangeul juriseyo."
edit_unsaved: .asciiz " Mijeojang byeongyeong: s jeojang+jongnyo, d beorim, dareun ki chwiso "
sheet_cell_too_long: .asciiz "Choedae 11 ja. Gapseun geudaeroim."
sheet_unsaved: .asciiz " Mijeojang byeongyeong: s jeojang+jongnyo, d beorim, dareun ki chwiso "
basic_unsaved: .asciiz "Mijeojang peurogeuraem: D beorim, dareun ki chwiso (SAVE ireum)\r\n"
basic_err_line_long: .asciiz "JUL NEOMU GIM"
help_limits: .asciiz "\r\njehan: ireum 19, pail/edit 1023 baiteu, sel 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "diseukeu gadeuk\r\n"
msg_exists: .asciiz "daesang imi isseum\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "sayongbeop: cp CHULCHEO DAESANG\r\n"
msg_move_usage: .asciiz "sayongbeop: mv CHULCHEO DAESANG\r\n"
msg_write_usage: .asciiz "sayongbeop: write PAIL MUNJA / append PAIL MUNJA\r\n"
msg_grep_usage: .asciiz "sayongbeop: grep MUNJA PAIL\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "jul: "
wc_words: .asciiz "  daneo: "
wc_bytes: .asciiz "  baiteu: "
df_files: .asciiz "pail: "
df_of: .asciiz " / "
df_bytes: .asciiz "baiteu: "
df_per_file: .asciiz "pail dang yongnyang: "

#---- 프롬프트 색상 ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "sayongbeop: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "peurompeuteu saek byeongyeong\r\n"

#---- 프로세스 및 종료 ----
ps_text: .asciiz " PID  SANGTAE     JAGEOP\r\n   1  silhaeng    init/shell\r\n   2  daegi       tty-rx\r\n   3  junbi       tty-tx\r\n   4  yuhyu       ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Siseutem jungji. Ije simyulleiteoreul jaeseoljeonghal su isseum.\r\n"

#---- 달력 ----
date_prefix: .asciiz "naljja: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "gijunhu ilsu: "

#---- BASIC 통역사 ----
basic_banner: .asciiz "MARS-OS BASIC - 64 jul, A..Z (26 jeongsu)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE IREUM LOAD IREUM BYE | Ctrl-C: jungji\r\n"
basic_ready: .asciiz "JUNBI.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: syello doragam\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?DASI IPNYEOK\r\n"
basic_break: .asciiz "JUNGDAN\r\n"
basic_saved: .asciiz "jeojang wichi: "
basic_loaded: .asciiz "ilgeo deurim: "
basic_loaded_tail: .asciiz " jul"
basic_err_prefix: .asciiz "?ORYU: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / HAENG "
basic_err_syntax: .asciiz "GUGMUN"
basic_err_line: .asciiz "JUL EOPSEUM"
basic_err_divzero: .asciiz "0 EURO NANUM"
basic_err_stack: .asciiz "JUNGCHEOP GWADO"
basic_err_next: .asciiz "FOR EOMNEUN NEXT"
basic_err_return: .asciiz "GOSUB EOMNEUN RETURN"
basic_err_full: .asciiz "PEUROGEURAEM NEOMU GIM"
msg_basic_usage: .asciiz "sayongbeop: basic [PAIL]   jul beonho inneun jeongsu BASIC\r\n"

#---- 텍스트 편집기 ----
edit_title: .asciiz " MARS-OS Pyeonjipgi   "
edit_modified: .asciiz "   [byeongyeong]"
edit_line_label: .asciiz "haeng "
edit_col_label: .asciiz "   yeol "
edit_bytes_label: .asciiz "   baiteu "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menyu ^S:jeojang ^X jeojang+jongnyo ^Q jongnyo ^K:sakje ^A:cheoeum ^E:kkeut"
edit_menu: .asciiz " Esc  s jeojang  q jongnyo  x jeojang+jongnyo  d sakje  t cheoeum  b kkeut "
edit_closed: .asciiz "edit: dathim "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "sayongbeop: edit PAIL   pail eopseumyeon saengseong\r\n"

#---- 스프레드시트 ----
sheet_title: .asciiz " MARS-OS Pyogyesan   "
sheet_cell_label: .asciiz "sel "
sheet_content_label: .asciiz "   naeyong: "
sheet_input_label: .asciiz "gap> "
sheet_keys: .asciiz "Hwasalpyo | Enter pyeonjip | Bksp bium | Esc menyu ^S jeojang ^X jongnyo"
sheet_menu: .asciiz " Esc  s jeojang  q jongnyo  x jeojang+jongnyo  c bium  r jaegyesan "
sheet_closed: .asciiz "sheet: dathim "
msg_sheet_usage: .asciiz "sayongbeop: sheet PAIL   pail eopseumyeon saengseong\r\n"

#---- 창 바탕화면 ----
#메뉴 표시줄 제목 및 메뉴 항목. 데스크탑은 메뉴를 다음과 같이 배치합니다.
#이러한 문자열을 사용하므로 번역이 길수록 메뉴가 더 넓어집니다.
desktop_start: .asciiz "[ Sijak ]"
mb_system:   .asciiz "Siseutem"
mb_programs: .asciiz "Peurogeuraem"
mb_windows:  .asciiz "Chang"
mb_help:     .asciiz "Doummal"
mi_about:      .asciiz "Jeongbo: MARS-OS"
mi_sysinfo:    .asciiz "Siseutem jeongbo"
mi_memory:     .asciiz "Memori hyeonhwang"
mi_disk:       .asciiz "Diseukeu sayongnyang"
mi_restart:    .asciiz "Batanghwamyeon jaesijak"
mi_shutdown:   .asciiz "Jongnyo"
mi_terminal:   .asciiz "Teomineol"
mi_editor:     .asciiz "Munseo pyeonjipgi"
mi_sheet:      .asciiz "Gyesanpyo"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Dogu"
mi_files:      .asciiz "Pail gwanlija"
mi_commands:   .asciiz "Myeongnyeong mongnok"
mi_edit_notes: .asciiz "notes.txt yeolgi"
mi_edit_new:   .asciiz "Sae munseo"
mi_sheet_open: .asciiz "budget.sht yeolgi"
mi_sheet_new:  .asciiz "Sae gyesanpyo"
mi_basic_demo: .asciiz "demo.bas yeolgi"
mi_basic_new:  .asciiz "Bin sesyeon"
mi_ascii:      .asciiz "ASCII pyo"
mi_life:       .asciiz "Saengmyeong geim"
mi_guess:      .asciiz "Sutja matchugi"
mi_date:       .asciiz "Sigye mit dallyeok"
mi_bench:      .asciiz "Seongneung geomsa"
mi_banner:     .asciiz "Keun geulja"
mi_primes:     .asciiz "Sosu"
mi_fib:        .asciiz "Pibonachi"
mi_programs:   .asciiz "Peurogeuraem gwanlija"
mi_cascade:    .asciiz "Gyeopchigi"
mi_tile:       .asciiz "Badukpan baechi"
mi_close:      .asciiz "Chang datgi"
mi_close_all:  .asciiz "Modu datgi"
mi_keys:       .asciiz "Kibodeu mit mauseu"

#창 종류에 따라 색인이 생성된 창 제목입니다.
wt_programs: .asciiz "Peurogeuraem gwanlija"
wt_about:    .asciiz "Jeongbo"
wt_files:    .asciiz "Pail gwanlija"
wt_commands: .asciiz "Myeongnyeong"
wt_system:   .asciiz "Siseutem"
wt_help:     .asciiz "Doummal"

files_header:    .asciiz "IREUM                KEUGI"
commands_header: .asciiz "KEULLIKHAE SILHAENG"
taskbar_hint:    .asciiz "Jemok kkeulgi; # keugi jojeol"
press_any_key:   .asciiz "-- Amu kina nulleo batanghwamyeoneuro --"

sys_line_kernel:  .asciiz "keoneol  MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsol   ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "swel myeongnyeong"
sys_label_files:    .asciiz "diseukeu pail"
sys_label_bytes:    .asciiz "sayong baiteu"
sys_label_windows:  .asciiz "yeollin chang"

about_l1: .asciiz "MARS-OS batanghwamyeon"
about_l2: .asciiz ""
about_l3: .asciiz "Chang gwanli, hwamyeon hapseong, modeun aebi"
about_l4: .asciiz "MIPS eosembeulliro silhaengdoenda."
about_l5: .asciiz "Chang-eun 80x25 kan beopeoe geurinda."
about_l6: .asciiz "Bakkwin julman teomineollo bonaenda."
about_l7: .asciiz ""
about_l8: .asciiz "Jemokeul kkeulmyeon idong, # neun keugi jojeol."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mauseu"
help_l2: .asciiz "  Menyu: jemok keullik hu hangmok keullik."
help_l3: .asciiz "  Chang seontaek: keullik. Idong: jemok kkeulgi."
help_l4: .asciiz "  Oreunjjok arae # reul kkeureo keugi jojeol."
help_l5: .asciiz "  [X] reul nulleo datgo jageop pyosijullo jeonhwan."
help_l6: .asciiz "  Jul keullik, huil seukeurol."
help_l7: .asciiz "Kibodeu"
help_l8: .asciiz "  T/E/W/B  Teomineol, Munseo pyeonjipgi, Gyesanpyo, BASIC"
help_l9: .asciiz "F/C/I/A/H/P pail/myeongnyeong/siseutem/jeongbo/doum/aeb"
help_l10: .asciiz "  S/Tab/X/Q  Sijak, daeum, datgi, jaesijak"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS batanghwamyeon\r\n  MARS-OS neun batanghwamyeoneseo sijak. Teomineoldo aebida.\r\n  S: Sijak    exit | desktop: batanghwamyeoneuro\r\n  Menyu, chang idong mit keugi, badukpan baechi, mongnok.\r\n"

#---- 부팅 시 디스크 이미지 ----
#모든 블록은 개행 문자를 사용합니다. RAM 디스크는 일반 텍스트를 저장하고
#콘솔 드라이버는 나가는 길에 줄바꿈을 CR + LF로 바꾸는 것입니다.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS diseukeuneun deiteo guyeoge itda.\nPail-eul sseul su itda. Riset hamyeon cheoeum sangtaero doraganda.\nYe: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Jikjeop mandeulmyeo gigyereul baeunda.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Memo pail\nedit notes.txt\nHwasalpyo idong, Esc menyu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:pummok\nB1:suryang\nC1:gagyeok\nD1:hapgye\nA2:keibeul\nB2:3\nC2:12\nD2:=B2*C2\nA3:gipan\nB3:2\nC3:45\nD3:=B3*C3\nA5:HAPGYE\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM JEGOP MIT NUJEOK HAP\n20 PRINT \"N\",\"N*N\",\"HAPGYE\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"HAPGYEGA KEUM\"\n90 PRINT \"KKEUT\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano dangye sikweonseo "
daw_tempo_text: .asciiz "Bakja "
daw_bpm_text: .asciiz " BPM | MIDI eumsaek "
daw_playing_text: .asciiz "JAE SAENG"
daw_ready_text: .asciiz "JUNBI"
daw_help: .asciiz "Hwasalpyo/mauseu | Space eum | P jaesaeng | D demo | C sakje | I eum | T BPM | Q"
daw_legend: .asciiz "Gyeokja: X = eumpyo  . = swimpyo   Yeol han kaneun 8bun eumpyo hana."
sheet_err_text: .asciiz "  #ORYU"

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
