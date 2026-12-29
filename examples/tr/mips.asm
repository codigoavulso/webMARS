#MARS-OS 1.3 - eksiksiz bir etkileşimli TTY işletim ortamı
#Araçlar > TTY Cihaz + ANSI Terminalini açın, MIPS'ye bağlanın,
#toplayın ve çalıştırın; fare masaüstünü açar. Kabuk için Terminali başlatın.
#
#Bu dosya yalnızca yerelleştirilmiş metni içerir. Çekirdeğin kendisi yaşıyor
#altta bulunan dil nötr modülleri:
#mips_os_lib.asm TTY sürücüsü, ANSI kontrolü, dizeler, tamsayılar
#mips_os_fs.asm yazılabilir RAM dosya sistemi ve komutları
#mips_os_apps.asm hesap makinesi, banner, takvim, oyunlar
#mips_os_edit.asm tam ekran metin düzenleyicisi
#mips_os_sheet.asm tam ekran e-tablosu
#mips_os_basic.asm satır numaralı tamsayı BASIC yorumlayıcısı
#mips_os_desktop.asm fareyle çalıştırılan Program Yöneticisi ve pencereler
#mips_os_kernel.asm önyükleme, kabuk ve sistem komutları

.data

#---- önyükleme ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 icin etkilesimli TTY ortami         |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO konsolu, kabuk, RAM diski ve hizmetler hazir."
msg_disk_ready: .asciiz "[ ok ] RAM diski baglandi: "
msg_disk_files: .asciiz " dosya, "
msg_hint: .asciiz "Masaustu aciliyor. Komutlar icin Terminali acin."
prompt_user: .asciiz "konuk"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- komut adları ----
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

#---- yardım ve açıklama ----
help_text: .asciiz "Kabuk komutlari / MARS-OS\r\n\r\nsistem: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ndisk: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nuygulamalar: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nkullanim\r\n  echo METIN                   metni yaz\r\n  color AD                     renk: green cyan yellow white red\r\n  cat|wc|head|tail DOSYA       RAM diskinden dosya oku\r\n  touch|rm DOSYA               dosya olustur veya sil\r\n  cp|mv KAYNAK HEDEF           dosya kopyala veya adlandir\r\n  write|append DOSYA METIN     satiri degistir veya ekle\r\n  grep METIN DOSYA             eslesen satirlari yaz\r\n  sort|hexdump DOSYA           satirlari sirala veya baytlari goster\r\n  basic [DOSYA]                satir numarali tamsayi BASIC\r\n  edit DOSYA                   tam ekran metin duzenleyici\r\n  sheet DOSYA                  tam ekran hesap tablosu\r\n  calc A OP B                  tamsayi islemleri\r\n  base N                       dort sayi gosterimi\r\n  banner METIN                 5x5 nokta harfler\r\n  fib N | primes N             sayi dizileri\r\n  rand N | sleep MS            rastgele sayi veya bekleme\r\n  life [N] | guess             yasam oyunu veya sayi tahmini\r\n"
about_text: .asciiz "MARS-OS, MIPS assembly ile yazilmis bir egitim cekirdegidir. TTY'yi MMIO ile yonetir ve aygitlari isbirlikli olarak bekler. Komut gecmisi, yazilabilir RAM diski, metin duzenleyici, tamsayi formullu hesap tablosu ve satir numarali BASIC yorumlayicisi icerir.\r\n"
msg_unknown: .asciiz "komut bulunamadi: "

#---- sistem raporlaması ----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nislemci: MIPS32 little-endian / JavaScript\r\nkonsol: ANSI TTY / MMIO 0xFFFF0000\r\nAygitlar icin isbirlikli bekleme\r\n"
sysinfo_commands: .asciiz "calistirilan komutlar: "
sysinfo_installed: .asciiz "kurulu komutlar: "
uptime_prefix: .asciiz "calisma suresi: "
clock_time_prefix: .asciiz "baslangictan beri: "
clock_timer_prefix: .asciiz "sayac / sure: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "benzetim zamani: "
clock_device_offline: .asciiz "Sayac kapali. MMIO zamanlamasi icin System Clock aracini baglayin.\r\n"
bench_result_prefix: .asciiz "hiz testi: "
bench_ips_suffix: .asciiz " komut/s"
bench_sample_prefix: .asciiz "ornek: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " komut"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "yigin alani siniri: "
mem_stack: .asciiz "yigit isaretcisi: "
mem_history: .asciiz "gecmis halkasi: "
mem_disk: .asciiz "disk RAM: "
bytes_suffix: .asciiz " bayt"

#---- hesap makinesi ve dönüşümler ----
result_prefix: .asciiz "sonuc: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: sifira bolme\r\n"
msg_calc_usage: .asciiz "kullanim: calc A OP B   ornek: calc 0x20 + 22\r\n"
base_decimal: .asciiz "ondalik: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "ikili: "
base_unsigned: .asciiz "isaretsiz: "
msg_base_usage: .asciiz "kullanim: base N   ornek: base 0b1011\r\n"

#---- jeneratörler ve oyunlar ----
msg_rand_usage: .asciiz "kullanim: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "kullanim: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "bekleme bitti\r\n"
msg_fib_usage: .asciiz "kullanim: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "kullanim: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "kullanim: banner METIN   harf, rakam ve bosluk\r\n"
msg_life_usage: .asciiz "kullanim: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Yasam oyunu - nesil "
life_of: .asciiz " / "
life_done: .asciiz "benzetim bitti\r\n"
guess_intro: .asciiz "1 ile 100 arasinda bir sayi tuttum. Yedi hakkin var.\r\n"
guess_prompt: .asciiz "tahmin> "
guess_higher: .asciiz "daha buyuk\r\n"
guess_lower: .asciiz "daha kucuk\r\n"
guess_won: .asciiz "dogru: "
guess_tries: .asciiz " deneme\r\n"
guess_lost: .asciiz "Hakkin bitti. Sayi "

#---- tarih ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "gecmis bos\r\n"

#---- dosya sistemi ----
ls_header: .asciiz "AD                   BOYUT  SATIR\r\n"
ls_empty: .asciiz "disk bos\r\n"
msg_file_missing: .asciiz "dosya bulunamadi\r\n"
msg_need_name: .asciiz "dosya adi gerekli\r\n"
msg_disk_volatile: .asciiz "[!] RAM diski gecici. Yeniden baslatmak degisiklikleri siler.\r\n"
msg_line_too_long: .asciiz "Satir cok uzun\r\n"
msg_name_too_long: .asciiz "Dosya adi en fazla 19 karakter\r\n"
msg_file_too_large: .asciiz "Dosya siniri 1023 bayt\r\n"
msg_sort_too_large: .asciiz "sort: en fazla 48 satir, satir basina 63 karakter\r\n"
edit_buffer_full: .asciiz "Tampon dolu. Metni kaydedin veya kisaltin."
edit_unsaved: .asciiz " Kaydedilmemis degisiklikler: s kaydet+cik, d vazgec, diger tus iptal "
sheet_cell_too_long: .asciiz "Hucre siniri 11 karakter. Deger korundu."
sheet_unsaved: .asciiz " Kaydedilmemis degisiklikler: s kaydet+cik, d vazgec, diger tus iptal "
basic_unsaved: .asciiz "Program kaydedilmedi: D vazgec, diger tus iptal (SAVE ad)\r\n"
basic_err_line_long: .asciiz "SATIR COK UZUN"
help_limits: .asciiz "\r\nsinirlar: ad 19, dosya/edit 1023 bayt, hucre 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "disk dolu\r\n"
msg_exists: .asciiz "hedef zaten var\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "kullanim: cp KAYNAK HEDEF\r\n"
msg_move_usage: .asciiz "kullanim: mv KAYNAK HEDEF\r\n"
msg_write_usage: .asciiz "kullanim: write DOSYA METIN / append DOSYA METIN\r\n"
msg_grep_usage: .asciiz "kullanim: grep METIN DOSYA\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "satir: "
wc_words: .asciiz "  sozcuk: "
wc_bytes: .asciiz "  bayt: "
df_files: .asciiz "dosya: "
df_of: .asciiz " / "
df_bytes: .asciiz "bayt: "
df_per_file: .asciiz "dosya basina kapasite: "

#---- hızlı renkler ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "kullanim: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "istem rengi degisti\r\n"

#---- işlemler ve kapatma ----
ps_text: .asciiz " PID  DURUM       GOREV\r\n   1  calisir     init/shell\r\n   2  bekler      tty-rx\r\n   3  hazir       tty-tx\r\n   4  bosta       ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Sistem durdu. Benzetici sifirlanabilir.\r\n"

#---- takvim ----
date_prefix: .asciiz "tarih: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "baslangictan beri gun: "

#---- BASIC tercüman ----
basic_banner: .asciiz "MARS-OS BASIC - 64 satir, A..Z (26 tamsayi)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE AD LOAD AD BYE | Ctrl-C: durdur\r\n"
basic_ready: .asciiz "HAZIR.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: kabuga donus\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?TEKRARLA\r\n"
basic_break: .asciiz "KESILDI\r\n"
basic_saved: .asciiz "kaydedilen dosya: "
basic_loaded: .asciiz "yuklenen: "
basic_loaded_tail: .asciiz " satir"
basic_err_prefix: .asciiz "?HATA: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / SATIR "
basic_err_syntax: .asciiz "SOZDIZIMI"
basic_err_line: .asciiz "SATIR BULUNAMADI"
basic_err_divzero: .asciiz "SIFIRA BOLME"
basic_err_stack: .asciiz "COK FAZLA IC ICE DUZEY"
basic_err_next: .asciiz "FOR OLMADAN NEXT"
basic_err_return: .asciiz "GOSUB OLMADAN RETURN"
basic_err_full: .asciiz "PROGRAM COK UZUN"
msg_basic_usage: .asciiz "kullanim: basic [DOSYA]   satir numarali tamsayi BASIC\r\n"

#---- metin editörü ----
edit_title: .asciiz " MARS-OS Metin duzenleyici   "
edit_modified: .asciiz "   [degisti]"
edit_line_label: .asciiz "satir "
edit_col_label: .asciiz "   sutun "
edit_bytes_label: .asciiz "   bayt "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc menu | ^S kaydet ^X kaydet+cik ^Q cik ^K sil ^A bas ^E son"
edit_menu: .asciiz " Esc  s kaydet  q cik  x kaydet+cik  d sil  t bas  b son "
edit_closed: .asciiz "edit: kapandi "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "kullanim: edit DOSYA   dosya yoksa olusturur\r\n"

#---- elektronik tablo ----
sheet_title: .asciiz " MARS-OS Hesap tablosu   "
sheet_cell_label: .asciiz "hucre "
sheet_content_label: .asciiz "   icerik: "
sheet_input_label: .asciiz "deger> "
sheet_keys: .asciiz "Oklar | Enter duzenle | Bksp temizle | Esc menu ^S kaydet ^X cik"
sheet_menu: .asciiz " Esc  s kaydet  q cik  x kaydet+cik  c temizle  r hesapla "
sheet_closed: .asciiz "sheet: kapandi "
msg_sheet_usage: .asciiz "kullanim: sheet DOSYA   dosya yoksa olusturur\r\n"

#---- pencereli masaüstü ----
#Menü çubuğu başlıkları ve menü girişleri. Masaüstü menüleri düzenler
#bu dizeler, dolayısıyla daha uzun bir çeviri yalnızca menüyü genişletir.
desktop_start: .asciiz "[ Baslat ]"
mb_system:   .asciiz "Sistem"
mb_programs: .asciiz "Programlar"
mb_windows:  .asciiz "Pencereler"
mb_help:     .asciiz "Yardim"
mi_about:      .asciiz "Hakkinda: MARS-OS"
mi_sysinfo:    .asciiz "Sistem bilgisi"
mi_memory:     .asciiz "Bellek raporu"
mi_disk:       .asciiz "Disk kullanimi"
mi_restart:    .asciiz "Masaustunu yenile"
mi_shutdown:   .asciiz "Kapat"
mi_terminal:   .asciiz "Ucbirim"
mi_editor:     .asciiz "Metin duzenleyici"
mi_sheet:      .asciiz "Hesap tablosu"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Araclar"
mi_files:      .asciiz "Dosya yoneticisi"
mi_commands:   .asciiz "Komut listesi"
mi_edit_notes: .asciiz "notes.txt ac"
mi_edit_new:   .asciiz "Yeni belge"
mi_sheet_open: .asciiz "budget.sht ac"
mi_sheet_new:  .asciiz "Yeni tablo"
mi_basic_demo: .asciiz "demo.bas ac"
mi_basic_new:  .asciiz "Bos oturum"
mi_ascii:      .asciiz "ASCII tablosu"
mi_life:       .asciiz "Hayat oyunu"
mi_guess:      .asciiz "Sayiyi tahmin et"
mi_date:       .asciiz "Saat ve takvim"
mi_bench:      .asciiz "Hiz testi"
mi_banner:     .asciiz "Buyuk harfler"
mi_primes:     .asciiz "Asal sayilar"
mi_fib:        .asciiz "Fibonacci"
mi_programs:   .asciiz "Program yoneticisi"
mi_cascade:    .asciiz "Basamakla"
mi_tile:       .asciiz "Dose"
mi_close:      .asciiz "Pencereyi kapat"
mi_close_all:  .asciiz "Tumunu kapat"
mi_keys:       .asciiz "Klavye ve fare"

#Pencere türüne göre indekslenen pencere başlıkları.
wt_programs: .asciiz "Program yoneticisi"
wt_about:    .asciiz "Hakkinda"
wt_files:    .asciiz "Dosya yoneticisi"
wt_commands: .asciiz "Komutlar"
wt_system:   .asciiz "Sistem"
wt_help:     .asciiz "Yardim"

files_header:    .asciiz "AD                   BOYUT"
commands_header: .asciiz "CALISTIRMAK ICIN TIKLA"
taskbar_hint:    .asciiz "Basligi surukle; # boyutu ayarlar"
press_any_key:   .asciiz "-- Masaustune donmek icin bir tusa bas --"

sys_line_kernel:  .asciiz "cekirdek MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "konsol   ANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "kabuk komutlari"
sys_label_files:    .asciiz "diskteki dosyalar"
sys_label_bytes:    .asciiz "kullanilan bayt"
sys_label_windows:  .asciiz "acik pencereler"

about_l1: .asciiz "MARS-OS masaustu"
about_l2: .asciiz ""
about_l3: .asciiz "Pencere yoneticisi, birlestirici ve uygulamalar"
about_l4: .asciiz "MIPS assembly dilinde calisir."
about_l5: .asciiz "Pencereler 80x25 hucrelik tamponda cizilir."
about_l6: .asciiz "Ucbirime yalniz degisen satirlar gonderilir."
about_l7: .asciiz ""
about_l8: .asciiz "Tasima icin basligi, boyut icin # surukle."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Fare"
help_l2: .asciiz "  Menu: basliga, ardindan secenege tikla."
help_l3: .asciiz "  Odaklamak icin tikla, tasimak icin basligi surukle."
help_l4: .asciiz "  Boyut icin sag alttaki # isaretini surukle."
help_l5: .asciiz "  [X] kapatir, gorev cubugu pencere degistirir."
help_l6: .asciiz "  Listeler: satira tikla, tekerlekle kaydir."
help_l7: .asciiz "Klavye"
help_l8: .asciiz "T/E/W/B: ucbirim/duzenleyici/tablo/BASIC"
help_l9: .asciiz "F/C/I/A/H/P dosya/komut/sistem/bilgi/yardim/program"
help_l10: .asciiz "  S/Tab/X/Q  Baslat, sonraki, kapat, yenile"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS masaustu\r\n  MARS-OS masaustunu acar. Ucbirim bir uygulamadir.\r\n  S: Baslat    exit | desktop: masaustune don\r\n  Menuler, tasinabilen pencereler, doseme ve fareli listeler.\r\n"

#---- önyükleme zamanı disk görüntüsü ----
#Her blokta çıplak yeni satırlar kullanılır: RAM diski düz metni depolar ve
#konsol sürücüsü, çıkışta yeni satırı CR artı LF'ye dönüştüren şeydir.
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS bu diski veri bolumunde tutar.\nDosyalar yazilabilir; sifirlama ilk disk goruntusunu getirir.\nDene: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Makineyi yaparak tani.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Not dosyasi\nedit notes.txt\nOklarla hareket et, Esc ile menuyu ac.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:urun\nB1:adet\nC1:fiyat\nD1:toplam\nA2:kablo\nB2:3\nC2:12\nD2:=B2*C2\nA3:kart\nB3:2\nC3:45\nD3:=B3*C3\nA5:TOPLAM\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM KARELER VE BIRIKEN TOPLAM\n20 PRINT \"N\",\"N*N\",\"TOPLAM\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"TOPLAM BUYUK\"\n90 PRINT \"BITTI\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano adim dizileyicisi "
daw_tempo_text: .asciiz "Tempo "
daw_bpm_text: .asciiz " BPM | MIDI sesi "
daw_playing_text: .asciiz "CALIYOR"
daw_ready_text: .asciiz "HAZIR"
daw_help: .asciiz "Oklar/fare | Bosluk nota | P cal | D ornek | C sil | I ses | T BPM | Q"
daw_legend: .asciiz "Izgara: X = nota  . = es   Her sutun bir sekizlik nota surer."
sheet_err_text: .asciiz "  #HATA"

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
