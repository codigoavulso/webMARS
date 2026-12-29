#MARS-OS 1.3 - یک محیط عملیاتی تعاملی کامل TTY
#باز کردن ابزارها > TTY دستگاه + ANSI ترمینال، اتصال به MIPS،
#جمع آوری و اجرا؛ دسکتاپ ماوس را باز می کند. ترمینال را برای پوسته راه اندازی کنید.
#
#این فایل فقط متن محلی را نگه می دارد. خود هسته در آن زندگی می کند
#ماژول های خنثی زبان موجود در پایین:
#mips_os_lib.asm TTY درایور، ANSI کنترل، رشته‌ها، اعداد صحیح
#سیستم فایل mips_os_fs.asm قابل نوشتن RAM و دستورات آن
#ماشین حساب mips_os_apps.asm، بنر، تقویم، بازی ها
#ویرایشگر متن تمام صفحه mips_os_edit.asm
#mips_os_sheet.asm صفحه گسترده تمام صفحه
#مفسر خط mips_os_basic.asm شماره صحیح BASIC
#mips_os_desktop.asm با ماوس مدیریت برنامه و ویندوز
#دستورات بوت، پوسته و سیستم mips_os_kernel.asm

.data

#---- بوت ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Mohit-e taamoli TTY baraye MIPS32          |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Konsol-e MMIO, pooste, disk-e RAM va khadamat amadeand."
msg_disk_ready: .asciiz "[ ok ] Disk-e RAM vasl shod: "
msg_disk_files: .asciiz " parvandeha, "
msg_hint: .asciiz "Mizkar dar hale ejrast. Baraye farmanha terminal ra baz konid."
prompt_user: .asciiz "mehmaan"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- نام دستورات ----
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

#---- راهنما و توضیحات ----
help_text: .asciiz "Farmanhaye pooste / MARS-OS\r\n\r\nsamane: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nbarnameha: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nkarbord\r\n  echo MATN                    namayesh-e matn\r\n  color NAM                    rang: green cyan yellow white red\r\n  cat|wc|head|tail PARVANDE    khandan-e parvande az disk-e RAM\r\n  touch|rm PARVANDE            sakht ya hazf-e parvande\r\n  cp|mv MABDA MAGHSAD          kopi ya taghyir-e nam\r\n  write|append PARVANDE MATN   jaygozini ya afzudan-e satr\r\n  grep MATN PARVANDE           namayesh-e satrhaye hamkhan\r\n  sort|hexdump PARVANDE        morattabsazi ya namayesh-e baytha\r\n  basic [PARVANDE]             BASIC-e adad-e sahih ba shomare-ye satr\r\n  edit PARVANDE                virayeshgar-e tamamsafhe\r\n  sheet PARVANDE               safhegostarde-ye tamamsafhe\r\n  calc A OP B                  mohasebe-ye adad-e sahih\r\n  base N                       chahar nemayesh-e adad\r\n  banner MATN                  horuf-e noghtei 5x5\r\n  fib N | primes N             donbale-ye adad\r\n  rand N | sleep MS            adad-e tasadofi ya entezar\r\n  life [N] | guess             bazi-ye zendegi ya hads-e adad\r\n"
about_text: .asciiz "MARS-OS yek haste-ye amuzeshi be assembly-ye MIPS ast. TTY ra ba MMIO kontrol mikonad va baraye dastgahha hamkarane montazer mimanad. Pooste ba tarikhche, disk-e RAM-e ghabele neveshtan, virayeshgar, safhegostarde ba formulhaye sahih va mofasser-e BASIC ba shomare-ye satr darad.\r\n"
msg_unknown: .asciiz "farman peyda nashod: "

#---- گزارش سیستم ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\npardazande: MIPS32 little-endian / JavaScript\r\nkonsol: ANSI TTY / MMIO 0xFFFF0000\r\nentezar-e hamkarane baraye dastgahha\r\n"
sysinfo_commands: .asciiz "farmanhaye ejra shode: "
sysinfo_installed: .asciiz "farmanhaye nasb shode: "
uptime_prefix: .asciiz "moddat-e kar: "
clock_time_prefix: .asciiz "zaman az mabda: "
clock_timer_prefix: .asciiz "shomarande / dore: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "zaman-e shabih sazi: "
clock_device_offline: .asciiz "Zamansanj gheyr-e faal ast. Baraye MMIO, System Clock ra vasl konid.\r\n"
bench_result_prefix: .asciiz "azmun-e karayi: "
bench_ips_suffix: .asciiz " dastur/s"
bench_sample_prefix: .asciiz "nemune: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " dastur"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "hadd-e heap: "
mem_stack: .asciiz "esharegar-e poshte: "
mem_history: .asciiz "bafr-e tarikhche: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " bayt"

#---- ماشین حساب و تبدیل ----
result_prefix: .asciiz "natije: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: taghsim bar sefr\r\n"
msg_calc_usage: .asciiz "karbord: calc A OP B   mesal: calc 0x20 + 22\r\n"
base_decimal: .asciiz "dahdahi: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "doodoyi: "
base_unsigned: .asciiz "bi alamat: "
msg_base_usage: .asciiz "karbord: base N   mesal: base 0b1011\r\n"

#---- ژنراتورها و بازی ها ----
msg_rand_usage: .asciiz "karbord: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "karbord: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "entezar tamam shod\r\n"
msg_fib_usage: .asciiz "karbord: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "karbord: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "karbord: banner MATN   horuf, argham va fasele\r\n"
msg_life_usage: .asciiz "karbord: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Bazi-ye zendegi - nasl "
life_of: .asciiz " / "
life_done: .asciiz "shabih sazi tamam shod\r\n"
guess_intro: .asciiz "Yek adad az 1 ta 100 ra dar haft talash hads bezanid.\r\n"
guess_prompt: .asciiz "hads> "
guess_higher: .asciiz "bozorgtar\r\n"
guess_lower: .asciiz "kuchaktar\r\n"
guess_won: .asciiz "dorost: "
guess_tries: .asciiz " talash\r\n"
guess_lost: .asciiz "Talashha tamam shod. Adad bud "

#---- تاریخ ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "tarikhche khali ast\r\n"

#---- فایل سیستم ----
ls_header: .asciiz "NAM                  ANDAZE  SATRHA\r\n"
ls_empty: .asciiz "disk khali ast\r\n"
msg_file_missing: .asciiz "parvande peyda nashod\r\n"
msg_need_name: .asciiz "nam-e parvande lazem ast\r\n"
msg_disk_volatile: .asciiz "[!] Disk-e RAM movaghati ast. Rahandazi-ye dobare taghyirha ra pak mikonad.\r\n"
msg_line_too_long: .asciiz "Satr kheili boland ast\r\n"
msg_name_too_long: .asciiz "Nam ta 19 harf\r\n"
msg_file_too_large: .asciiz "Parvande ta 1023 bayt\r\n"
msg_sort_too_large: .asciiz "sort: 48 satr, har satr ta 63 harf\r\n"
edit_buffer_full: .asciiz "Bafr por ast. Matn ra zakhire ya kutah konid."
edit_unsaved: .asciiz " Taghyirha zakhire nashode: s zakhire+khoruj, d rad, kelid-e digar: laghv "
sheet_cell_too_long: .asciiz "Hadd 11 harf. Meghdar avaz nashod."
sheet_unsaved: .asciiz " Taghyirha zakhire nashode: s zakhire+khoruj, d rad, kelid-e digar: laghv "
basic_unsaved: .asciiz "Barname zakhire nashode: D rad, kelid-e digar: laghv (SAVE nam)\r\n"
basic_err_line_long: .asciiz "SATR KHEILI BOLAND"
help_limits: .asciiz "\r\nmahdudiyatha: nam 19, parvande/edit 1023 bayt, khane 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk por ast\r\n"
msg_exists: .asciiz "maghsad az ghabl hast\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "karbord: cp MABDA MAGHSAD\r\n"
msg_move_usage: .asciiz "karbord: mv MABDA MAGHSAD\r\n"
msg_write_usage: .asciiz "karbord: write PARVANDE MATN / append PARVANDE MATN\r\n"
msg_grep_usage: .asciiz "karbord: grep MATN PARVANDE\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "satrha: "
wc_words: .asciiz "  vazheha: "
wc_bytes: .asciiz "  bayt: "
df_files: .asciiz "parvandeha: "
df_of: .asciiz " / "
df_bytes: .asciiz "bayt: "
df_per_file: .asciiz "gonjayesh-e har parvande: "

#---- رنگهای سریع ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "karbord: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "rang-e elan avaz shod\r\n"

#---- فرآیندها و خاموش شدن ----
ps_text: .asciiz " PID  VAZIYAT     VAZIFE\r\n   1  ejra        init/shell\r\n   2  entezar     tty-rx\r\n   3  amade       tty-tx\r\n   4  bikar       ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Samane motevaghef shod. Shabih saz ra mitavan bazneshani kard.\r\n"

#---- تقویم ----
date_prefix: .asciiz "tarikh: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "ruz az mabda: "

#---- BASIC مترجم ----
basic_banner: .asciiz "MARS-OS BASIC - 64 satrha, A..Z (26 adad-e sahih)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAM LOAD NAM BYE | Ctrl-C: tavaghof\r\n"
basic_ready: .asciiz "AMADE.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: bazgasht be pooste\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?DOBARE BENEVISID\r\n"
basic_break: .asciiz "GHAT SHOD\r\n"
basic_saved: .asciiz "zakhire dar: "
basic_loaded: .asciiz "bargozari shod: "
basic_loaded_tail: .asciiz " satrha"
basic_err_prefix: .asciiz "?KHATA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / SATR "
basic_err_syntax: .asciiz "NAHV"
basic_err_line: .asciiz "SATR VOJOOD NADARAD"
basic_err_divzero: .asciiz "TAGHSIM BAR SEFR"
basic_err_stack: .asciiz "TOO DAR TOO-YE ZIAD"
basic_err_next: .asciiz "NEXT BEDUN-E FOR"
basic_err_return: .asciiz "RETURN BEDUN-E GOSUB"
basic_err_full: .asciiz "BARNAME KHEILI BOLAND"
msg_basic_usage: .asciiz "karbord: basic [PARVANDE]   BASIC-e adad-e sahih ba shomare-ye satr\r\n"

#---- ویرایشگر متن ----
edit_title: .asciiz " MARS-OS Virayeshgar   "
edit_modified: .asciiz "   [taghyir kard]"
edit_line_label: .asciiz "satr "
edit_col_label: .asciiz "   sotun "
edit_bytes_label: .asciiz "   bayt "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S zakhire ^X zakhire+khoruj ^Q khoruj ^K hazf ^A aval ^E akhar"
edit_menu: .asciiz " Esc  s zakhire  q khoruj  x zakhire+khoruj  d hazf  t aval  b akhar "
edit_closed: .asciiz "edit: baste "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "karbord: edit PARVANDE   agar parvande nabashad an ra misazad\r\n"

#---- صفحه گسترده ----
sheet_title: .asciiz " MARS-OS Safhegostarde   "
sheet_cell_label: .asciiz "khane "
sheet_content_label: .asciiz "   mohtava: "
sheet_input_label: .asciiz "meghdar> "
sheet_keys: .asciiz "Jahat | Enter virayesh | Bksp pak | Esc menu ^S zakhire ^X khoruj"
sheet_menu: .asciiz " Esc  s zakhire  q khoruj  x zakhire+khoruj  c pak  r mohasebe "
sheet_closed: .asciiz "sheet: baste "
msg_sheet_usage: .asciiz "karbord: sheet PARVANDE   agar parvande nabashad an ra misazad\r\n"

#---- دسکتاپ پنجره دار ----
#عناوین نوار منو و ورودی های منو. دسکتاپ منوها را از آن بیرون می گذارد
#این رشته ها، بنابراین یک ترجمه طولانی تر فقط منو را گسترده تر می کند.
desktop_start: .asciiz "[ Shoru ]"
mb_system:   .asciiz "Samane"
mb_programs: .asciiz "Barnameha"
mb_windows:  .asciiz "Panjereha"
mb_help:     .asciiz "Rahnama"
mi_about:      .asciiz "Darbareye MARS-OS"
mi_sysinfo:    .asciiz "Ettelaate samane"
mi_memory:     .asciiz "Gozareshe hafeze"
mi_disk:       .asciiz "Masrafe disk"
mi_restart:    .asciiz "Rahandaziye mizkar"
mi_shutdown:   .asciiz "Khamush kardan"
mi_terminal:   .asciiz "Paiane"
mi_editor:     .asciiz "Virayeshgare matn"
mi_sheet:      .asciiz "Safheye gostarde"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Abzarha"
mi_files:      .asciiz "Modire parvande"
mi_commands:   .asciiz "Fehreste farmanha"
mi_edit_notes: .asciiz "Baz kardan: notes.txt"
mi_edit_new:   .asciiz "Sanade jadid"
mi_sheet_open: .asciiz "Baz kardan: budget.sht"
mi_sheet_new:  .asciiz "Safheye jadid"
mi_basic_demo: .asciiz "Baz kardan: demo.bas"
mi_basic_new:  .asciiz "Neshast khali"
mi_ascii:      .asciiz "Jadvale ASCII"
mi_life:       .asciiz "Bazie zendegi"
mi_guess:      .asciiz "Hadse adad"
mi_date:       .asciiz "Saat va taghvim"
mi_bench:      .asciiz "Azmune karayi"
mi_banner:     .asciiz "Horufe bozorg"
mi_primes:     .asciiz "Adade aval"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Modire barnameha"
mi_cascade:    .asciiz "Abshari"
mi_tile:       .asciiz "Kenare ham"
mi_close:      .asciiz "Bastane panjere"
mi_close_all:  .asciiz "Bastane hame"
mi_keys:       .asciiz "Safhekelid va mush"

#عناوین پنجره، نمایه شده بر اساس نوع پنجره.
wt_programs: .asciiz "Modire barnameha"
wt_about:    .asciiz "Darbareye"
wt_files:    .asciiz "Modire parvande"
wt_commands: .asciiz "Farmanha"
wt_system:   .asciiz "Samane"
wt_help:     .asciiz "Rahnama"

files_header:    .asciiz "NAM                  ANDAZE"
commands_header: .asciiz "BARAYE EJRA KLIK KONID"
taskbar_hint:    .asciiz "Onvan ra bekeshid; # andaze ra avaz mikonad"
press_any_key:   .asciiz "-- Baraye bazgasht be mizkar yek kelid bezanid --"

sys_line_kernel:  .asciiz "haste    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "paiane   ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "farmanhaye shell"
sys_label_files:    .asciiz "parvandehaye disk"
sys_label_bytes:    .asciiz "baythaye masrafi"
sys_label_windows:  .asciiz "panjerehaye baz"

about_l1: .asciiz "Mizkare MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Modire panjere, tarsimgar va barnameha"
about_l4: .asciiz "be assembly MIPS ejra mishavand."
about_l5: .asciiz "Panjereha dar bafere 80x25 khane rasm mishavand."
about_l6: .asciiz "Faghat satrhaye taghiryafte be paiane miravand."
about_l7: .asciiz ""
about_l8: .asciiz "Onvan baraye harkat, # baraye taghyire andaze."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Mush"
help_l2: .asciiz "  Menu: aval onvan, bad gozine ra klik konid."
help_l3: .asciiz "  Baraye entekhab klik, baraye harkat onvan ra bekeshid."
help_l4: .asciiz "  Baraye andaze # ra az goosheye payin rast bekeshid."
help_l5: .asciiz "  [X] baraye bastan; navare kar baraye jabejayi."
help_l6: .asciiz "  Satr ra klik va ba charkh morur konid."
help_l7: .asciiz "Safhekelid"
help_l8: .asciiz "T/E/W/B: paiane/virayeshgar/safhe/BASIC"
help_l9: .asciiz "F/C/I/A/H/P parvande/farman/samane/darbare/komak/barname"
help_l10: .asciiz "  S/Tab/X/Q  Shoru, badi, bastan, rah andazi"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMizkare MARS-OS\r\n  MARS-OS ba mizkar aghaz mishavad. Paiane yeki az barnamehast.\r\n  S: Shoru    exit | desktop: bazgasht be mizkar\r\n  Menu, jabejayi, taghyire andaze, chideman va fehreste mush.\r\n"

#---- تصویر دیسک زمان بوت ----
#هر بلوک از خطوط جدید استفاده می کند: دیسک RAM متن ساده و
#درایور کنسول چیزی است که یک خط جدید را در هنگام خروج به CR به علاوه LF تبدیل می کند.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS in disk ra dar bakhshe dade negah midarad.\nParvandeha neveshtani hastand. Reset disk ra be halate aval barmigardanad.\nAzmayesh: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Ba sakhtane mashin an ra beshenasid.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Yaddasht\nedit notes.txt\nJahatnama baraye harkat, Esc baraye menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:kala\nB1:tedad\nC1:gheymat\nD1:jam\nA2:kabl\nB2:3\nC2:12\nD2:=B2*C2\nA3:bord\nB3:2\nC3:45\nD3:=B3*C3\nA5:JAM\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM MORABBAHA VA JAME PEY DAR PEY\n20 PRINT \"N\",\"N*N\",\"JAM\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"JAM BOZORG AST\"\n90 PRINT \"PAYAN\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Tartibdeh-e marhalei-ye MIPS Piano "
daw_tempo_text: .asciiz "Zarb "
daw_bpm_text: .asciiz " BPM | sedaye MIDI "
daw_playing_text: .asciiz "PAKHSH"
daw_ready_text: .asciiz "AMADE"
daw_help: .asciiz "Jahat/mus | Fasele not | P pakhsh | D nemune | C pak | I seda | T BPM | Q"
daw_legend: .asciiz "Jadval: X = not  . = sokut   Har sotun yek not-e chang ast."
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
