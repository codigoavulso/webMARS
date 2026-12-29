#MARS-OS 1.3 - môi trường điều hành tương tác hoàn chỉnh TTY
#Mở Công cụ > TTY Thiết bị + ANSI Thiết bị đầu cuối, kết nối với MIPS,
#lắp ráp và chạy; nó mở màn hình chuột. Khởi chạy Terminal cho shell.
#
#Tệp này chỉ chứa văn bản được bản địa hóa. Bản thân hạt nhân sống trong
#các mô-đun trung lập ngôn ngữ được bao gồm ở phía dưới:
#trình điều khiển mips_os_lib.asm TTY, điều khiển ANSI, chuỗi, số nguyên
#hệ thống tập tin mips_os_fs.asm có thể ghi RAM và các lệnh của nó
#máy tính mips_os_apps.asm, biểu ngữ, lịch, trò chơi
#mips_os_edit.asm trình soạn thảo văn bản toàn màn hình
#bảng tính toàn màn hình mips_os_sheet.asm
#trình thông dịch số nguyên được đánh số dòng mips_os_basic.asm BASIC
#mips_os_desktop.asm Trình quản lý chương trình và cửa sổ điều khiển bằng chuột
#Các lệnh khởi động, shell và hệ thống mips_os_kernel.asm

.data

#---- khởi động ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Moi truong TTY tuong tac cho MIPS32        |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Bang dieu khien MMIO, shell, dia RAM va dich vu da san sang."
msg_disk_ready: .asciiz "[ ok ] Da gan dia RAM: "
msg_disk_files: .asciiz " tep, "
msg_hint: .asciiz "Dang mo man hinh nen. Mo Terminal de nhap lenh."
prompt_user: .asciiz "khach"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- tên lệnh ----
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

#---- trợ giúp và mô tả ----
help_text: .asciiz "Lenh cua shell / MARS-OS\r\n\r\nhe thong: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndia: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nung dung: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\ncu phap\r\n  echo VAN BAN                 hien van ban\r\n  color TEN                    mau: green cyan yellow white red\r\n  cat|wc|head|tail TEP         doc tep tren dia RAM\r\n  touch|rm TEP                 tao hoac xoa tep\r\n  cp|mv NGUON DICH             sao chep hoac doi ten\r\n  write|append TEP VAN BAN     thay hoac them mot dong\r\n  grep VAN BAN TEP             in cac dong khop\r\n  sort|hexdump TEP             sap xep dong hoac hien byte\r\n  basic [TEP]                  BASIC so nguyen co so dong\r\n  edit TEP                     trinh soan thao toan man hinh\r\n  sheet TEP                    bang tinh toan man hinh\r\n  calc A OP B                  tinh so nguyen\r\n  base N                       bon cach bieu dien so\r\n  banner VAN BAN               chu diem anh 5x5\r\n  fib N | primes N             day so\r\n  rand N | sleep MS            so ngau nhien hoac cho\r\n  life [N] | guess             tro choi su song hoac doan so\r\n"
about_text: .asciiz "MARS-OS la nhan dung de hoc, viet bang hop ngu MIPS. No dieu khien TTY qua MMIO va cho thiet bi theo co che hop tac. He thong gom shell co lich su, dia RAM ghi duoc, trinh soan thao, bang tinh co cong thuc so nguyen va trinh thong dich BASIC co so dong.\r\n"
msg_unknown: .asciiz "khong tim thay lenh: "

#---- báo cáo hệ thống ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nbo xu ly: MIPS32 little-endian / JavaScript\r\nbang dieu khien: ANSI TTY / MMIO 0xFFFF0000\r\nCho thiet bi theo co che hop tac\r\n"
sysinfo_commands: .asciiz "lenh da chay: "
sysinfo_installed: .asciiz "lenh da cai: "
uptime_prefix: .asciiz "thoi gian hoat dong: "
clock_time_prefix: .asciiz "thoi gian tu moc: "
clock_timer_prefix: .asciiz "bo dem / chu ky: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "thoi gian mo phong: "
clock_device_offline: .asciiz "Bo dinh gio chua bat. Ket noi System Clock de do thoi gian MMIO.\r\n"
bench_result_prefix: .asciiz "do hieu nang: "
bench_ips_suffix: .asciiz " lenh may/s"
bench_sample_prefix: .asciiz "mau: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " lenh may"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "gioi han vung nho dong: "
mem_stack: .asciiz "con tro ngan xep: "
mem_history: .asciiz "bo dem lich su: "
mem_disk: .asciiz "dia RAM: "
bytes_suffix: .asciiz " byte"

#---- máy tính và chuyển đổi ----
result_prefix: .asciiz "ket qua: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: chia cho khong\r\n"
msg_calc_usage: .asciiz "cu phap: calc A OP B   vi du: calc 0x20 + 22\r\n"
base_decimal: .asciiz "thap phan: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "nhi phan: "
base_unsigned: .asciiz "khong dau: "
msg_base_usage: .asciiz "cu phap: base N   vi du: base 0b1011\r\n"

#---- máy phát điện và trò chơi ----
msg_rand_usage: .asciiz "cu phap: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "cu phap: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "het thoi gian cho\r\n"
msg_fib_usage: .asciiz "cu phap: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "cu phap: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "cu phap: banner VAN BAN   chu cai, chu so va dau cach\r\n"
msg_life_usage: .asciiz "cu phap: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Tro choi su song - the he "
life_of: .asciiz " / "
life_done: .asciiz "da ket thuc mo phong\r\n"
guess_intro: .asciiz "Doan mot so tu 1 den 100 trong bay lan.\r\n"
guess_prompt: .asciiz "doan> "
guess_higher: .asciiz "lon hon\r\n"
guess_lower: .asciiz "nho hon\r\n"
guess_won: .asciiz "dung: "
guess_tries: .asciiz " lan thu\r\n"
guess_lost: .asciiz "Het luot. So can tim la "

#---- lịch sử ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "lich su trong\r\n"

#---- hệ thống tập tin ----
ls_header: .asciiz "TEN                  KICH THUOC  DONG\r\n"
ls_empty: .asciiz "dia trong\r\n"
msg_file_missing: .asciiz "khong tim thay tep\r\n"
msg_need_name: .asciiz "can ten tep\r\n"
msg_disk_volatile: .asciiz "[!] Dia RAM chi luu tam. Khoi dong lai se xoa thay doi.\r\n"
msg_line_too_long: .asciiz "Dong qua dai\r\n"
msg_name_too_long: .asciiz "Ten tep toi da 19 ky tu\r\n"
msg_file_too_large: .asciiz "Tep toi da 1023 byte\r\n"
msg_sort_too_large: .asciiz "sort: toi da 48 dong, 63 ky tu moi dong\r\n"
edit_buffer_full: .asciiz "Bo dem day. Hay luu hoac rut gon van ban."
edit_unsaved: .asciiz " Chua luu: s luu+thoat, d bo, phim khac huy "
sheet_cell_too_long: .asciiz "Toi da 11 ky tu. Gia tri khong doi."
sheet_unsaved: .asciiz " Chua luu: s luu+thoat, d bo, phim khac huy "
basic_unsaved: .asciiz "Chuong trinh chua luu: D bo, phim khac huy (SAVE ten)\r\n"
basic_err_line_long: .asciiz "DONG QUA DAI"
help_limits: .asciiz "\r\ngioi han: ten 19, tep/edit 1023 byte, o 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "dia day\r\n"
msg_exists: .asciiz "dich da ton tai\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "cu phap: cp NGUON DICH\r\n"
msg_move_usage: .asciiz "cu phap: mv NGUON DICH\r\n"
msg_write_usage: .asciiz "cu phap: write TEP VAN BAN / append TEP VAN BAN\r\n"
msg_grep_usage: .asciiz "cu phap: grep VAN BAN TEP\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "dong: "
wc_words: .asciiz "  tu: "
wc_bytes: .asciiz "  byte: "
df_files: .asciiz "tep: "
df_of: .asciiz " / "
df_bytes: .asciiz "byte: "
df_per_file: .asciiz "dung luong moi tep: "

#---- màu sắc gợi ý ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "cu phap: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "da doi mau dau nhac\r\n"

#---- xử lý và tắt máy ----
ps_text: .asciiz " PID  TRANG THAI  TAC VU\r\n   1  dang chay   init/shell\r\n   2  cho         tty-rx\r\n   3  san sang    tty-tx\r\n   4  roi         ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "He thong da dung. Co the dat lai bo mo phong.\r\n"

#---- lịch ----
date_prefix: .asciiz "ngay: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "so ngay tu moc: "

#---- BASIC thông dịch viên ----
basic_banner: .asciiz "MARS-OS BASIC - 64 dong, A..Z (26 so nguyen)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE TEN LOAD TEN BYE | Ctrl-C: dung\r\n"
basic_ready: .asciiz "SAN SANG.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: quay lai shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?NHAP LAI\r\n"
basic_break: .asciiz "BI NGAT\r\n"
basic_saved: .asciiz "da luu vao: "
basic_loaded: .asciiz "da nap: "
basic_loaded_tail: .asciiz " dong"
basic_err_prefix: .asciiz "?LOI: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / DONG "
basic_err_syntax: .asciiz "CU PHAP"
basic_err_line: .asciiz "KHONG CO DONG NAY"
basic_err_divzero: .asciiz "CHIA CHO KHONG"
basic_err_stack: .asciiz "LONG QUA NHIEU CAP"
basic_err_next: .asciiz "NEXT THIEU FOR"
basic_err_return: .asciiz "RETURN THIEU GOSUB"
basic_err_full: .asciiz "CHUONG TRINH QUA DAI"
msg_basic_usage: .asciiz "cu phap: basic [TEP]   BASIC so nguyen co so dong\r\n"

#---- soạn thảo văn bản ----
edit_title: .asciiz " MARS-OS Trinh soan thao   "
edit_modified: .asciiz "   [da sua]"
edit_line_label: .asciiz "dong "
edit_col_label: .asciiz "   cot "
edit_bytes_label: .asciiz "   byte "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S luu ^X luu+thoat ^Q thoat ^K xoa ^A dau ^E cuoi"
edit_menu: .asciiz " Esc  s luu  q thoat  x luu+thoat  d xoa  t dau  b cuoi "
edit_closed: .asciiz "edit: da dong "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "cu phap: edit TEP   tao tep neu chua co\r\n"

#---- bảng tính ----
sheet_title: .asciiz " MARS-OS Bang tinh   "
sheet_cell_label: .asciiz "o "
sheet_content_label: .asciiz "   noi dung: "
sheet_input_label: .asciiz "gia tri> "
sheet_keys: .asciiz "Mui ten | Enter sua | Bksp xoa | Esc menu ^S luu ^X thoat"
sheet_menu: .asciiz " Esc  s luu  q thoat  x luu+thoat  c xoa  r tinh lai "
sheet_closed: .asciiz "sheet: da dong "
msg_sheet_usage: .asciiz "cu phap: sheet TEP   tao tep neu chua co\r\n"

#---- máy tính để bàn có cửa sổ ----
#Tiêu đề thanh menu và các mục menu. Máy tính để bàn đưa ra các menu từ
#những chuỗi này, do đó bản dịch dài hơn chỉ làm cho menu rộng hơn.
desktop_start: .asciiz "[ Bat dau ]"
mb_system:   .asciiz "He thong"
mb_programs: .asciiz "Chuong trinh"
mb_windows:  .asciiz "Cua so"
mb_help:     .asciiz "Tro giup"
mi_about:      .asciiz "Gioi thieu MARS-OS"
mi_sysinfo:    .asciiz "Tin he thong"
mi_memory:     .asciiz "Bao cao bo nho"
mi_disk:       .asciiz "Dung luong dia"
mi_restart:    .asciiz "Khoi dong lai man hinh"
mi_shutdown:   .asciiz "Tat may"
mi_terminal:   .asciiz "Thiet bi dau cuoi"
mi_editor:     .asciiz "Soan thao"
mi_sheet:      .asciiz "Bang tinh"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Tien ich"
mi_files:      .asciiz "Quan ly tep"
mi_commands:   .asciiz "Danh sach lenh"
mi_edit_notes: .asciiz "Mo notes.txt"
mi_edit_new:   .asciiz "Tai lieu moi"
mi_sheet_open: .asciiz "Mo budget.sht"
mi_sheet_new:  .asciiz "Bang tinh moi"
mi_basic_demo: .asciiz "Mo demo.bas"
mi_basic_new:  .asciiz "Phien trong"
mi_ascii:      .asciiz "Bang ASCII"
mi_life:       .asciiz "Tro choi su song"
mi_guess:      .asciiz "Doan so"
mi_date:       .asciiz "Dong ho va lich"
mi_bench:      .asciiz "Do hieu nang"
mi_banner:     .asciiz "Chu lon"
mi_primes:     .asciiz "So nguyen to"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Quan ly chuong trinh"
mi_cascade:    .asciiz "Xep chong"
mi_tile:       .asciiz "Xep lat"
mi_close:      .asciiz "Dong cua so"
mi_close_all:  .asciiz "Dong tat ca"
mi_keys:       .asciiz "Ban phim va chuot"

#Tiêu đề cửa sổ, được lập chỉ mục theo loại cửa sổ.
wt_programs: .asciiz "Quan ly chuong trinh"
wt_about:    .asciiz "Gioi thieu"
wt_files:    .asciiz "Quan ly tep"
wt_commands: .asciiz "Lenh"
wt_system:   .asciiz "He thong"
wt_help:     .asciiz "Tro giup"

files_header:    .asciiz "TEN                  KICH THUOC"
commands_header: .asciiz "NHAP DE CHAY"
taskbar_hint:    .asciiz "Keo tieu de; keo # doi kich thuoc"
press_any_key:   .asciiz "-- Nhan phim bat ky de ve man hinh chinh --"

sys_line_kernel:  .asciiz "nhan     MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "dau cuoi ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "lenh shell"
sys_label_files:    .asciiz "tep tren dia"
sys_label_bytes:    .asciiz "byte da dung"
sys_label_windows:  .asciiz "cua so mo"

about_l1: .asciiz "Man hinh cua so MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Trinh quan ly cua so, bo ghep va ung dung"
about_l4: .asciiz "deu chay bang hop ngu MIPS."
about_l5: .asciiz "Cua so ve vao bo dem gom 80x25 o."
about_l6: .asciiz "Chi dong da doi moi duoc gui toi dau cuoi."
about_l7: .asciiz ""
about_l8: .asciiz "Keo thanh tieu de de di chuyen, # de doi co."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Chuot"
help_l2: .asciiz "  Trinh don: nhap tieu de roi nhap muc."
help_l3: .asciiz "  Nhap de chon, keo tieu de de di chuyen."
help_l4: .asciiz "  Doi co: keo # o goc duoi ben phai."
help_l5: .asciiz "  Dong bang [X], doi cua so bang thanh tac vu."
help_l6: .asciiz "  Nhap dong, lan banh xe de cuon."
help_l7: .asciiz "Ban phim"
help_l8: .asciiz "  T/E/W/B  Thiet bi dau cuoi, Soan thao, Bang tinh, BASIC"
help_l9: .asciiz "F/C/I/A/H/P tep/lenh/he thong/gioi thieu/tro giup/CT"
help_l10: .asciiz "  S/Tab/X/Q  Bat dau, tiep, dong, khoi dong lai"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMan hinh cua so MARS-OS\r\n  MARS-OS mo man hinh cua so. Dau cuoi la mot chuong trinh.\r\n  S: Bat dau    exit | desktop: ve man hinh chinh\r\n  Trinh don, cua so keo duoc, xep lat va danh sach dung chuot.\r\n"

#---- hình ảnh đĩa thời gian khởi động ----
#Mỗi khối chỉ sử dụng các dòng mới: đĩa RAM lưu trữ văn bản thuần túy và
#trình điều khiển bảng điều khiển là thứ biến một dòng mới thành CR cộng với LF trên đường ra ngoài.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS luu dia trong doan du lieu.\nCo the ghi tep; dat lai may se khoi phuc dia ban dau.\nThu: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Tim hieu may bang cach tu xay dung may.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Tep ghi chu\nedit notes.txt\nPhim mui ten di chuyen, Esc mo trinh don.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:mat hang\nB1:so luong\nC1:don gia\nD1:thanh tien\nA2:day cap\nB2:3\nC2:12\nD2:=B2*C2\nA3:bo mach\nB3:2\nC3:45\nD3:=B3*C3\nA5:TONG\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM BINH PHUONG VA TONG LUY KE\n20 PRINT \"N\",\"N*N\",\"TONG\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"TONG LON\"\n90 PRINT \"XONG\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Bo xep buoc MIPS Piano "
daw_tempo_text: .asciiz "Nhip do "
daw_bpm_text: .asciiz " BPM | tieng MIDI "
daw_playing_text: .asciiz "DANG PHAT"
daw_ready_text: .asciiz "SAN SANG"
daw_help: .asciiz "Mui ten/chuot | Cach not | P phat | D mau | C xoa | I tieng | T BPM | Q"
daw_legend: .asciiz "Luoi: X = not  . = nghi   Moi cot dai bang mot not moc don."
sheet_err_text: .asciiz "   #LOI"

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
