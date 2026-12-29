#MARS-OS 1.3 - lingkungan pengoperasian TTY interaktif lengkap
#Buka Alat > TTY Perangkat + ANSI Terminal, sambungkan ke MIPS,
#merakit dan menjalankan; itu membuka desktop mouse. Luncurkan Terminal untuk shell.
#
#File ini hanya menampung teks yang dilokalkan. Kernel itu sendiri tinggal di dalamnya
#modul netral bahasa yang disertakan di bagian bawah:
#mips_os_lib.asm TTY driver, ANSI kontrol, string, bilangan bulat
#mips_os_fs.asm sistem file RAM yang dapat ditulis dan perintahnya
#mips_os_apps.asm kalkulator, spanduk, kalender, permainan
#mips_os_edit.asm editor teks layar penuh
#mips_os_sheet.asm spreadsheet layar penuh
#mips_os_basic.asm baris bernomor bilangan bulat BASIC juru bahasa
#mips_os_desktop.asm Manajer Program dan jendela yang digerakkan oleh mouse
#mips_os_kernel.asm boot, shell dan perintah sistem

.data

#---- booting ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | Lingkungan TTY interaktif untuk MIPS32     |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] Konsol MMIO, shell, disk RAM dan layanan siap."
msg_disk_ready: .asciiz "[ ok ] Disk RAM terpasang: "
msg_disk_files: .asciiz " berkas, "
msg_hint: .asciiz "Memulai desktop. Buka Terminal untuk mengetik perintah."
prompt_user: .asciiz "tamu"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- nama perintah ----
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

#---- bantuan dan deskripsi ----
help_text: .asciiz "Perintah shell / MARS-OS\r\n\r\nsistem: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\naplikasi: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\ncara pakai\r\n  echo TEKS                    tampilkan teks\r\n  color NAMA                   warna: green cyan yellow white red\r\n  cat|wc|head|tail BERKAS      baca berkas pada disk RAM\r\n  touch|rm BERKAS              buat atau hapus berkas\r\n  cp|mv SUMBER TUJUAN          salin atau ganti nama\r\n  write|append BERKAS TEKS     ganti atau tambahkan satu baris\r\n  grep TEKS BERKAS             cetak baris yang cocok\r\n  sort|hexdump BERKAS          urutkan baris atau tampilkan bita\r\n  basic [BERKAS]               BASIC bilangan bulat dengan nomor baris\r\n  edit BERKAS                  penyunting teks layar penuh\r\n  sheet BERKAS                 lembar kerja layar penuh\r\n  calc A OP B                  aritmetika bilangan bulat\r\n  base N                       empat bentuk bilangan\r\n  banner TEKS                  huruf bitmap 5x5\r\n  fib N | primes N             deret angka\r\n  rand N | sleep MS            bilangan acak atau jeda\r\n  life [N] | guess             permainan kehidupan atau tebak angka\r\n"
about_text: .asciiz "MARS-OS adalah kernel pendidikan dalam bahasa rakitan MIPS. Kernel ini mengendalikan TTY melalui MMIO dan menunggu perangkat secara kooperatif. Shell menyimpan riwayat. Sistem menyediakan disk RAM yang dapat ditulis, penyunting teks, lembar kerja dengan rumus bulat dan BASIC bernomor baris.\r\n"
msg_unknown: .asciiz "perintah tidak ditemukan: "

#---- pelaporan sistem ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nprosesor: MIPS32 little-endian / JavaScript\r\nkonsol: ANSI TTY / MMIO 0xFFFF0000\r\nMenunggu perangkat secara kooperatif\r\n"
sysinfo_commands: .asciiz "perintah dijalankan: "
sysinfo_installed: .asciiz "perintah terpasang: "
uptime_prefix: .asciiz "waktu aktif: "
clock_time_prefix: .asciiz "waktu sejak epoch: "
clock_timer_prefix: .asciiz "pencacah / periode: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "waktu simulasi: "
clock_device_offline: .asciiz "Pewaktu nonaktif. Hubungkan System Clock untuk pewaktuan MMIO.\r\n"
bench_result_prefix: .asciiz "uji kinerja: "
bench_ips_suffix: .asciiz " instruksi/s"
bench_sample_prefix: .asciiz "sampel: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " instruksi"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "batas heap: "
mem_stack: .asciiz "penunjuk tumpukan: "
mem_history: .asciiz "riwayat melingkar: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " bita"

#---- kalkulator dan konversi ----
result_prefix: .asciiz "hasil: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: pembagian dengan nol\r\n"
msg_calc_usage: .asciiz "cara pakai: calc A OP B   contoh: calc 0x20 + 22\r\n"
base_decimal: .asciiz "desimal: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "biner: "
base_unsigned: .asciiz "tanpa tanda: "
msg_base_usage: .asciiz "cara pakai: base N   contoh: base 0b1011\r\n"

#---- generator dan permainan ----
msg_rand_usage: .asciiz "cara pakai: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "cara pakai: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "waktu tunggu selesai\r\n"
msg_fib_usage: .asciiz "cara pakai: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "cara pakai: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "cara pakai: banner TEKS   huruf, angka dan spasi\r\n"
msg_life_usage: .asciiz "cara pakai: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Permainan kehidupan - generasi "
life_of: .asciiz " / "
life_done: .asciiz "simulasi selesai\r\n"
guess_intro: .asciiz "Tebak angka antara 1 dan 100 dalam tujuh percobaan.\r\n"
guess_prompt: .asciiz "tebak> "
guess_higher: .asciiz "lebih tinggi\r\n"
guess_lower: .asciiz "lebih rendah\r\n"
guess_won: .asciiz "benar: "
guess_tries: .asciiz " percobaan\r\n"
guess_lost: .asciiz "Kesempatan habis. Angkanya "

#---- sejarah ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "riwayat kosong\r\n"

#---- sistem file ----
ls_header: .asciiz "NAMA                 UKURAN  BARIS\r\n"
ls_empty: .asciiz "disk kosong\r\n"
msg_file_missing: .asciiz "berkas tidak ditemukan\r\n"
msg_need_name: .asciiz "nama berkas diperlukan\r\n"
msg_disk_volatile: .asciiz "[!] Disk RAM bersifat sementara. Mulai ulang menghapus perubahan.\r\n"
msg_line_too_long: .asciiz "Baris terlalu panjang\r\n"
msg_name_too_long: .asciiz "Nama berkas maksimal 19 karakter\r\n"
msg_file_too_large: .asciiz "Batas berkas 1023 bita\r\n"
msg_sort_too_large: .asciiz "sort: maksimal 48 baris, 63 karakter per baris\r\n"
edit_buffer_full: .asciiz "Buffer penuh. Simpan atau pendekkan teks."
edit_unsaved: .asciiz " Belum disimpan: s simpan+keluar, d buang, tombol lain batal "
sheet_cell_too_long: .asciiz "Maksimal 11 karakter. Nilai tetap."
sheet_unsaved: .asciiz " Belum disimpan: s simpan+keluar, d buang, tombol lain batal "
basic_unsaved: .asciiz "Program belum disimpan: D buang, tombol lain batal (SAVE nama)\r\n"
basic_err_line_long: .asciiz "BARIS TERLALU PANJANG"
help_limits: .asciiz "\r\nbatas: nama 19, berkas/edit 1023 bita, sel 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk penuh\r\n"
msg_exists: .asciiz "tujuan sudah ada\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "cara pakai: cp SUMBER TUJUAN\r\n"
msg_move_usage: .asciiz "cara pakai: mv SUMBER TUJUAN\r\n"
msg_write_usage: .asciiz "cara pakai: write BERKAS TEKS / append BERKAS TEKS\r\n"
msg_grep_usage: .asciiz "cara pakai: grep TEKS BERKAS\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "baris: "
wc_words: .asciiz "  kata: "
wc_bytes: .asciiz "  bita: "
df_files: .asciiz "berkas: "
df_of: .asciiz " / "
df_bytes: .asciiz "bita: "
df_per_file: .asciiz "kapasitas tiap berkas: "

#---- warna cepat ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "cara pakai: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "warna prompt diubah\r\n"

#---- proses dan penutupan ----
ps_text: .asciiz " PID  STATUS      TUGAS\r\n   1  aktif       init/shell\r\n   2  menunggu    tty-rx\r\n   3  siap        tty-tx\r\n   4  diam        ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Sistem berhenti. Simulator bisa diatur ulang.\r\n"

#---- kalender ----
date_prefix: .asciiz "tanggal: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "hari sejak epoch: "

#---- BASIC penerjemah ----
basic_banner: .asciiz "MARS-OS BASIC - 64 baris, A..Z (26 bilangan bulat)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE NAMA LOAD NAMA BYE | Ctrl-C: hentikan\r\n"
basic_ready: .asciiz "SIAP.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: kembali ke shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?ULANGI\r\n"
basic_break: .asciiz "TERPUTUS\r\n"
basic_saved: .asciiz "disimpan ke: "
basic_loaded: .asciiz "dimuat: "
basic_loaded_tail: .asciiz " baris"
basic_err_prefix: .asciiz "?GALAT: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / BARIS "
basic_err_syntax: .asciiz "SINTAKS"
basic_err_line: .asciiz "BARIS TIDAK ADA"
basic_err_divzero: .asciiz "PEMBAGIAN DENGAN NOL"
basic_err_stack: .asciiz "TERLALU BANYAK TINGKAT"
basic_err_next: .asciiz "NEXT TANPA FOR"
basic_err_return: .asciiz "RETURN TANPA GOSUB"
basic_err_full: .asciiz "PROGRAM TERLALU PANJANG"
msg_basic_usage: .asciiz "cara pakai: basic [BERKAS]   BASIC bilangan bulat dengan nomor baris\r\n"

#---- editor teks ----
edit_title: .asciiz " MARS-OS Penyunting   "
edit_modified: .asciiz "   [diubah]"
edit_line_label: .asciiz "baris "
edit_col_label: .asciiz "   kolom "
edit_bytes_label: .asciiz "   bita "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S simpan ^X simpan+keluar ^Q keluar ^K hapus ^A awal ^E akhir"
edit_menu: .asciiz " Esc  s simpan  q keluar  x simpan+keluar  d hapus  t awal  b akhir "
edit_closed: .asciiz "edit: ditutup "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "cara pakai: edit BERKAS   membuat berkas jika belum ada\r\n"

#---- lembar kerja ----
sheet_title: .asciiz " MARS-OS Lembar kerja   "
sheet_cell_label: .asciiz "sel "
sheet_content_label: .asciiz "   isi: "
sheet_input_label: .asciiz "nilai> "
sheet_keys: .asciiz "Panah | Enter sunting | Bksp kosongkan | Esc menu ^S simpan ^X keluar"
sheet_menu: .asciiz " Esc  s simpan  q keluar  x simpan+keluar  c kosongkan  r hitung "
sheet_closed: .asciiz "sheet: ditutup "
msg_sheet_usage: .asciiz "cara pakai: sheet BERKAS   membuat berkas jika belum ada\r\n"

#---- desktop berjendela ----
#Judul bilah menu dan entri menu. Desktop menampilkan menu dari
#string ini, jadi terjemahan yang lebih panjang hanya membuat menu lebih luas.
desktop_start: .asciiz "[ Mulai ]"
mb_system:   .asciiz "Sistem"
mb_programs: .asciiz "Program"
mb_windows:  .asciiz "Jendela"
mb_help:     .asciiz "Bantuan"
mi_about:      .asciiz "Tentang MARS-OS"
mi_sysinfo:    .asciiz "Info sistem"
mi_memory:     .asciiz "Laporan memori"
mi_disk:       .asciiz "Penggunaan diska"
mi_restart:    .asciiz "Mulai ulang desktop"
mi_shutdown:   .asciiz "Matikan"
mi_terminal:   .asciiz "Terminal"
mi_editor:     .asciiz "Penyunting teks"
mi_sheet:      .asciiz "Lembar kerja"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Perkakas"
mi_files:      .asciiz "Pengelola berkas"
mi_commands:   .asciiz "Daftar perintah"
mi_edit_notes: .asciiz "Buka notes.txt"
mi_edit_new:   .asciiz "Dokumen baru"
mi_sheet_open: .asciiz "Buka budget.sht"
mi_sheet_new:  .asciiz "Lembar baru"
mi_basic_demo: .asciiz "Buka demo.bas"
mi_basic_new:  .asciiz "Sesi kosong"
mi_ascii:      .asciiz "Tabel ASCII"
mi_life:       .asciiz "Permainan Kehidupan"
mi_guess:      .asciiz "Tebak angka"
mi_date:       .asciiz "Jam dan kalender"
mi_bench:      .asciiz "Uji kinerja"
mi_banner:     .asciiz "Huruf besar"
mi_primes:     .asciiz "Bilangan prima"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Pengelola program"
mi_cascade:    .asciiz "Bertumpuk"
mi_tile:       .asciiz "Berdampingan"
mi_close:      .asciiz "Tutup jendela"
mi_close_all:  .asciiz "Tutup semua"
mi_keys:       .asciiz "Papan ketik dan tetikus"

#Judul jendela, diindeks berdasarkan jenis jendela.
wt_programs: .asciiz "Pengelola program"
wt_about:    .asciiz "Tentang"
wt_files:    .asciiz "Pengelola berkas"
wt_commands: .asciiz "Perintah"
wt_system:   .asciiz "Sistem"
wt_help:     .asciiz "Bantuan"

files_header:    .asciiz "NAMA                 UKURAN"
commands_header: .asciiz "KLIK UNTUK MENJALANKAN"
taskbar_hint:    .asciiz "Seret judul; seret # untuk mengubah ukuran"
press_any_key:   .asciiz "-- Tekan tombol apa saja untuk kembali ke desktop --"

sys_line_kernel:  .asciiz "kernel   MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsol   ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "perintah shell"
sys_label_files:    .asciiz "berkas di diska"
sys_label_bytes:    .asciiz "bita terpakai"
sys_label_windows:  .asciiz "jendela terbuka"

about_l1: .asciiz "Desktop MARS-OS"
about_l2: .asciiz ""
about_l3: .asciiz "Pengelola jendela, kompositor, dan aplikasi"
about_l4: .asciiz "seluruhnya berjalan dalam rakitan MIPS."
about_l5: .asciiz "Jendela digambar di penyangga 80x25 sel."
about_l6: .asciiz "Hanya baris yang berubah dikirim ke terminal."
about_l7: .asciiz ""
about_l8: .asciiz "Seret judul untuk pindah, # untuk ubah ukuran."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Tetikus"
help_l2: .asciiz "  Menu: klik judul, lalu klik pilihan."
help_l3: .asciiz "  Klik untuk fokus, seret judul untuk memindah."
help_l4: .asciiz "  Ukuran: seret # di sudut kanan bawah."
help_l5: .asciiz "  Tutup dengan [X], alihkan lewat bilah tugas."
help_l6: .asciiz "  Daftar: klik baris, gulir dengan roda."
help_l7: .asciiz "Papan ketik"
help_l8: .asciiz "  T/E/W/B  Terminal, Penyunting teks, Lembar kerja, BASIC"
help_l9: .asciiz "F/C/I/A/H/P berkas/perintah/sistem/info/bantuan/program"
help_l10: .asciiz "  S/Tab/X/Q  Mulai, berikut, tutup, ulang"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nDesktop MARS-OS\r\n  MARS-OS membuka desktop. Terminal adalah salah satu programnya.\r\n  S: Mulai    exit | desktop: kembali ke desktop\r\n  Menu, jendela yang bisa diseret, susun ubin, daftar tetikus.\r\n"

#---- waktu boot gambar disk ----
#Setiap blok menggunakan baris baru: disk RAM menyimpan teks biasa dan
#driver konsol inilah yang mengubah baris baru menjadi CR plus LF saat keluar.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS menyimpan diska di segmen data.\nBerkas dapat ditulis; reset memulihkan citra diska awal.\nCoba: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Kenali mesin dengan membangunnya.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Berkas catatan\nedit notes.txt\nPanah untuk bergerak, Esc membuka menu.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:barang\nB1:jumlah\nC1:harga\nD1:total\nA2:kabel\nB2:3\nC2:12\nD2:=B2*C2\nA3:papan\nB3:2\nC3:45\nD3:=B3*C3\nA5:TOTAL\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM KUADRAT DAN JUMLAH BERJALAN\n20 PRINT \"N\",\"N*N\",\"TOTAL\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"JUMLAH BESAR\"\n90 PRINT \"SELESAI\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  Sekuensor langkah MIPS Piano "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | suara MIDI "
daw_playing_text: .asciiz "MEMUTAR"
daw_ready_text: .asciiz "SIAP"
daw_help: .asciiz "Panah/tetikus | Spasi nada | P putar | D demo | C hapus | I suara | T BPM | Q"
daw_legend: .asciiz "Kisi: X = nada  . = jeda   Setiap kolom bernilai seperdelapan nada penuh."
sheet_err_text: .asciiz " #GALAT"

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
