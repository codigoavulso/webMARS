#MARS-OS 1.3 - 完整的交互式TTY操作环境
#打开工具 > TTY 设备 + ANSI 终端，连接到 MIPS，
#组装并运行；它打开鼠标桌面。启动 shell 的终端。
#
#该文件仅保存本地化文本。内核本身位于
#底部包含的语言中性模块：
#mips_os_lib.asm TTY 驱动程序、ANSI 控制、字符串、整数
#mips_os_fs.asm 可写 RAM 文件系统及其命令
#mips_os_apps.asm 计算器、横幅、日历、游戏
#mips_os_edit.asm 全屏文本编辑器
#mips_os_sheet.asm 全屏电子表格
#mips_os_basic.asm 行编号整数 BASIC 解释器
#mips_os_desktop.asm 鼠标驱动的程序管理器和窗口
#mips_os_kernel.asm 引导、shell 和系统命令

.data

#---- 启动 ----
banner: .asciiz "+----------------------------------------------------------+\r\n| MARS-OS 1.3 | MIPS32 jiaohushi TTY huanjing              |\r\n+----------------------------------------------------------+\r\n"
msg_boot: .asciiz "[ ok ] MMIO kongzhitai, shell, RAM pan he fuwu yi jiuxu."
msg_disk_ready: .asciiz "[ ok ] RAM pan yi guazai: "
msg_disk_files: .asciiz " wenjian, "
msg_hint: .asciiz "Zhengzai qidong zhuomian. Qing dakai zhongduan shuru mingling."
prompt_user: .asciiz "fangke"
prompt_host: .asciiz "@webmars"
prompt_path: .asciiz ":/$ "

#---- 命令名称 ----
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

#---- 帮助和说明 ----
help_text: .asciiz "Shell mingling / MARS-OS\r\n\r\nxitong: help about clear echo sysinfo mem uptime clock date bench\r\n  history color ps pwd reboot shutdown\r\ncipan: ls cat touch rm cp mv write append wc head tail grep sort hexdump df\r\nyingyong: basic edit sheet daw calc base ascii banner fib primes rand sleep life guess\r\n\r\nyongfa\r\n  echo WENBEN                  xianshi wenben\r\n  color MINGCHENG              yanse: green cyan yellow white red\r\n  cat|wc|head|tail WENJIAN     duqu RAM pan wenjian\r\n  touch|rm WENJIAN             chuangjian huo shanchu wenjian\r\n  cp|mv LAIYUAN MUBIAO         fuzhi huo chongmingming\r\n  write|append WENJIAN WENBEN  tihuan huo tianjia yi hang\r\n  grep WENBEN WENJIAN          shuchu pipei de hang\r\n  sort|hexdump WENJIAN         paixu huo xianshi zijie\r\n  basic [WENJIAN]              dai hanghao de zhengshu BASIC\r\n  edit WENJIAN                 quanping wenben bianjiqi\r\n  sheet WENJIAN                quanping dianzi biaoge\r\n  calc A OP B                  zhengshu yunsuan\r\n  base N                       si zhong jinzhi\r\n  banner WENBEN                5x5 dianzhen zimu\r\n  fib N | primes N             shulie\r\n  rand N | sleep MS            suiji zhengshu huo dengdai\r\n  life [N] | guess             shengming youxi huo caishu\r\n"
about_text: .asciiz "MARS-OS shi yong MIPS huibian bianxie de jiaoxue neihe. Ta tongguo MMIO kongzhi TTY, bing xiezuoshi dengdai shebei. Xitong baohan dai lishi de shell, keduxie RAM pan, wenben bianjiqi, zhengshu gongshi biaoge he dai hanghao de BASIC jieshiqi.\r\n"
msg_unknown: .asciiz "zhaobudao mingling: "

#----系统报告----
sysinfo_header: .asciiz "MARS-OS 1.3\r\nchuliqi: MIPS32 little-endian / JavaScript\r\nkongzhitai: ANSI TTY / MMIO 0xFFFF0000\r\nxiezuoshi dengdai shebei\r\n"
sysinfo_commands: .asciiz "yi zhixing mingling: "
sysinfo_installed: .asciiz "yi anzhuang mingling: "
uptime_prefix: .asciiz "yunxing shijian: "
clock_time_prefix: .asciiz "ji yuan shijian: "
clock_timer_prefix: .asciiz "jishu / zhouqi: "
clock_separator: .asciiz " / "
clock_uptime_prefix: .asciiz "moni shijian: "
clock_device_offline: .asciiz "Dingshiqi wei lianjie. Qing lianjie System Clock jinxing MMIO jishi.\r\n"
bench_result_prefix: .asciiz "xingneng ceshi: "
bench_ips_suffix: .asciiz " zhiling/s"
bench_sample_prefix: .asciiz "yangben: "
bench_ms_middle: .asciiz " ms, "
bench_instructions_suffix: .asciiz " zhiling"
ms_suffix: .asciiz " ms"
mem_heap: .asciiz "dui shangxian: "
mem_stack: .asciiz "zhan zhizhen: "
mem_history: .asciiz "lishi huanchong: "
mem_disk: .asciiz "cipan RAM: "
bytes_suffix: .asciiz " zijie"

#---- 计算器和换算 ----
result_prefix: .asciiz "jieguo: "
result_hex: .asciiz " ("
result_close: .asciiz ")\r\n"
msg_div_zero: .asciiz "calc: chushu wei ling\r\n"
msg_calc_usage: .asciiz "yongfa: calc A OP B   shili: calc 0x20 + 22\r\n"
base_decimal: .asciiz "shijinzhi: "
base_hex: .asciiz "hex:      "
base_binary: .asciiz "erjinzhi: "
base_unsigned: .asciiz "wufuhao: "
msg_base_usage: .asciiz "yongfa: base N   shili: base 0b1011\r\n"

#---- 发电机和游戏 ----
msg_rand_usage: .asciiz "yongfa: rand N   1 <= N <= 1000000\r\n"
msg_sleep_usage: .asciiz "yongfa: sleep MS   0 <= MS <= 10000\r\n"
msg_awake: .asciiz "dengdai jieshu\r\n"
msg_fib_usage: .asciiz "yongfa: fib N   1 <= N <= 47\r\n"
msg_primes_usage: .asciiz "yongfa: primes N   2 <= N <= 5000\r\n"
msg_banner_usage: .asciiz "yongfa: banner WENBEN   zimu, shuzi he kongge\r\n"
msg_life_usage: .asciiz "yongfa: life [N]   1 <= N <= 200\r\n"
life_header: .asciiz "Shengming youxi - dai "
life_of: .asciiz " / "
life_done: .asciiz "moni jieshu\r\n"
guess_intro: .asciiz "Cai 1 dao 100 de shu, gong qi ci jihui.\r\n"
guess_prompt: .asciiz "cai> "
guess_higher: .asciiz "geng da\r\n"
guess_lower: .asciiz "geng xiao\r\n"
guess_won: .asciiz "cai dui le: "
guess_tries: .asciiz " ci\r\n"
guess_lost: .asciiz "Jihui yong wan. Daan shi "

#---- 历史 ----
history_separator: .asciiz "  "
msg_history_empty: .asciiz "lishi wei kong\r\n"

#---- 文件系统 ----
ls_header: .asciiz "MINGCHENG            DAXIAO  HANG\r\n"
ls_empty: .asciiz "cipan wei kong\r\n"
msg_file_missing: .asciiz "wenjian bu cunzai\r\n"
msg_need_name: .asciiz "qing shuru wenjianming\r\n"
msg_disk_volatile: .asciiz "[!] RAM pan shi linshi de. Chongqi hui qingchu xiugai.\r\n"
msg_line_too_long: .asciiz "Hang tai chang\r\n"
msg_name_too_long: .asciiz "Wenjianming zuiduo 19 ge zifu\r\n"
msg_file_too_large: .asciiz "Wenjian zuiduo 1023 zijie\r\n"
msg_sort_too_large: .asciiz "sort: zuiduo 48 hang, mei hang 63 ge zifu\r\n"
edit_buffer_full: .asciiz "Huanchong yi man. Qing baocun huo suo duan wenben."
edit_unsaved: .asciiz " Shang wei baocun: s baocun+tuichu, d fangqi, qita jian quxiao "
sheet_cell_too_long: .asciiz "Zuiduo 11 ge zifu. Zhi wei gaibian."
sheet_unsaved: .asciiz " Shang wei baocun: s baocun+tuichu, d fangqi, qita jian quxiao "
basic_unsaved: .asciiz "Chengxu wei baocun: D fangqi, qita jian quxiao (SAVE mingcheng)\r\n"
basic_err_line_long: .asciiz "HANG TAI CHANG"
help_limits: .asciiz "\r\nxianzhi: mingcheng 19, wenjian/edit 1023 zijie, danyuange 11, BASIC 64 x 63\r\n"
msg_disk_full: .asciiz "cipan yi man\r\n"
msg_exists: .asciiz "mubiao yi cunzai\r\n"
msg_ok: .asciiz "ok\r\n"
msg_copy_usage: .asciiz "yongfa: cp LAIYUAN MUBIAO\r\n"
msg_move_usage: .asciiz "yongfa: mv LAIYUAN MUBIAO\r\n"
msg_write_usage: .asciiz "yongfa: write WENJIAN WENBEN / append WENJIAN WENBEN\r\n"
msg_grep_usage: .asciiz "yongfa: grep WENBEN WENJIAN\r\n"
grep_separator: .asciiz ": "
wc_lines: .asciiz "hang: "
wc_words: .asciiz "  ci: "
wc_bytes: .asciiz "  zijie: "
df_files: .asciiz "wenjian: "
df_of: .asciiz " / "
df_bytes: .asciiz "zijie: "
df_per_file: .asciiz "mei wenjian rongliang: "

#---- 提示颜色 ----
color_green_name: .asciiz "green"
color_cyan_name: .asciiz "cyan"
color_yellow_name: .asciiz "yellow"
color_white_name: .asciiz "white"
color_red_name: .asciiz "red"
msg_color_usage: .asciiz "yongfa: color green|cyan|yellow|white|red\r\n"
msg_color_set: .asciiz "tishifu yanse yi gengxin\r\n"

#---- 进程和关闭 ----
ps_text: .asciiz " PID  ZHUANGTAI   RENWU\r\n   1  yunxing     init/shell\r\n   2  dengdai     tty-rx\r\n   3  jiuxu       tty-tx\r\n   4  kongxian    ramdisk\r\n"
pwd_text: .asciiz "/\r\n"
msg_shutdown: .asciiz "Xitong yi tingji. Xianzai keyi chongzhi moniqi.\r\n"

#---- 日历 ----
date_prefix: .asciiz "riqi: "
date_dash: .asciiz "-"
date_colon: .asciiz ":"
date_utc: .asciiz " UTC"
date_days_prefix: .asciiz "ju jiyuan tianshu: "

# ---- BASIC 解释器 ----
basic_banner: .asciiz "MARS-OS BASIC - 64 hang, A..Z (26 zhengshu)\r\n  PRINT LET INPUT IF/THEN GOTO GOSUB RETURN FOR/NEXT REM END CLS\r\n  RUN LIST NEW SAVE MINGCHENG LOAD MINGCHENG BYE | Ctrl-C: tingzhi\r\n"
basic_ready: .asciiz "JIUXU.\r\n"
basic_prompt: .asciiz "] "
basic_bye: .asciiz "basic: fanhui shell\r\n"
basic_input_prompt: .asciiz "? "
basic_input_again: .asciiz "?CHONGSHU\r\n"
basic_break: .asciiz "ZHONGDUAN\r\n"
basic_saved: .asciiz "yi baocun zhi: "
basic_loaded: .asciiz "yi duqu: "
basic_loaded_tail: .asciiz " hang"
basic_err_prefix: .asciiz "?CUOWU: "
basic_err_suffix: .asciiz ""
basic_err_in: .asciiz " / HANG "
basic_err_syntax: .asciiz "YUFA"
basic_err_line: .asciiz "HANG BU CUNZAI"
basic_err_divzero: .asciiz "CHUSHU WEI LING"
basic_err_stack: .asciiz "QIANTAO TAI SHEN"
basic_err_next: .asciiz "NEXT QUE FOR"
basic_err_return: .asciiz "RETURN QUE GOSUB"
basic_err_full: .asciiz "CHENGXU TAI CHANG"
msg_basic_usage: .asciiz "yongfa: basic [WENJIAN]   dai hanghao de zhengshu BASIC\r\n"

#---- 文本编辑器 ----
edit_title: .asciiz " MARS-OS Wenben bianjiqi   "
edit_modified: .asciiz "   [yi xiugai]"
edit_line_label: .asciiz "hang "
edit_col_label: .asciiz "   lie "
edit_bytes_label: .asciiz "   zijie "
edit_slash: .asciiz "/"
edit_keys: .asciiz "Esc caidan ^S:baocun ^X baocun+tuichu ^Q tuichu ^K:shanchu ^A:kaitou ^E:mowei"
edit_menu: .asciiz " Esc  s baocun  q tuichu  x baocun+tuichu  d shanchu  t kaitou  b mowei "
edit_closed: .asciiz "edit: yi guanbi "
edit_closed_tail: .asciiz ", "
msg_edit_usage: .asciiz "yongfa: edit WENJIAN   wenjian bu cunzai shi chuangjian\r\n"

#---- 电子表格 ----
sheet_title: .asciiz " MARS-OS Dianzi biaoge   "
sheet_cell_label: .asciiz "danyuange "
sheet_content_label: .asciiz "   neirong: "
sheet_input_label: .asciiz "zhi> "
sheet_keys: .asciiz "Fangxiang jian | Enter bianji | Bksp qingchu | Esc caidan ^S baocun ^X tuichu"
sheet_menu: .asciiz " Esc  s baocun  q tuichu  x baocun+tuichu  c qingchu  r chongsuan "
sheet_closed: .asciiz "sheet: yi guanbi "
msg_sheet_usage: .asciiz "yongfa: sheet WENJIAN   wenjian bu cunzai shi chuangjian\r\n"

#---- 窗口桌面 ----
#菜单栏标题和菜单条目。桌面上的菜单布局如下
#这些字符串，因此较长的翻译只会使菜单更宽。
desktop_start: .asciiz "[ Kaishi ]"
mb_system:   .asciiz "Xitong"
mb_programs: .asciiz "Chengxu"
mb_windows:  .asciiz "Chuangkou"
mb_help:     .asciiz "Bangzhu"
mi_about:      .asciiz "Guanyu MARS-OS"
mi_sysinfo:    .asciiz "Xitong xinxi"
mi_memory:     .asciiz "Neicun baogao"
mi_disk:       .asciiz "Cipan yongliang"
mi_restart:    .asciiz "Chongqi zhuomian"
mi_shutdown:   .asciiz "Guanji"
mi_terminal:   .asciiz "Zhongduan"
mi_editor:     .asciiz "Wenben bianjiqi"
mi_sheet:      .asciiz "Dianzi biaoge"
mi_basic:      .asciiz "BASIC"
mi_utils:      .asciiz "Gongju"
mi_files:      .asciiz "Wenjian guanliqi"
mi_commands:   .asciiz "Mingling liebiao"
mi_edit_notes: .asciiz "Dakai notes.txt"
mi_edit_new:   .asciiz "Xin wendang"
mi_sheet_open: .asciiz "Dakai budget.sht"
mi_sheet_new:  .asciiz "Xin biaoge"
mi_basic_demo: .asciiz "Dakai demo.bas"
mi_basic_new:  .asciiz "Kong huihua"
mi_ascii:      .asciiz "ASCII biao"
mi_life:       .asciiz "Shengming youxi"
mi_guess:      .asciiz "Cai shuzi"
mi_date:       .asciiz "Rili shizhong"
mi_bench:      .asciiz "Xingneng ceshi"
mi_banner:     .asciiz "Dazi hengfu"
mi_primes:     .asciiz "Zhishu"
mi_fib:        .asciiz "Feibonaqi"
mi_programs:   .asciiz "Chengxu guanliqi"
mi_cascade:    .asciiz "Cengdie"
mi_tile:       .asciiz "Pingpu"
mi_close:      .asciiz "Guanbi chuangkou"
mi_close_all:  .asciiz "Quanbu guanbi"
mi_keys:       .asciiz "Jianpan he shubiao"

#窗口标题，按窗口类型索引。
wt_programs: .asciiz "Chengxu guanliqi"
wt_about:    .asciiz "Guanyu"
wt_files:    .asciiz "Wenjian guanliqi"
wt_commands: .asciiz "Mingling"
wt_system:   .asciiz "Xitong"
wt_help:     .asciiz "Bangzhu"

files_header:    .asciiz "MINGCHENG            DAXIAO"
commands_header: .asciiz "DIANJI YUNXING"
taskbar_hint:    .asciiz "Tuodong biaoti; tuo # tiaozheng daxiao"
press_any_key:   .asciiz "-- An renyi jian fanhui zhuomian --"

sys_line_kernel:  .asciiz "neihe    MARS-OS 1.3"
sys_line_cpu:     .asciiz "CPU      MIPS32 little-endian"
sys_line_console: .asciiz "kongzhitaiANSI TTY @ 0xFFFF0000"
sys_label_commands: .asciiz "waike mingling"
sys_label_files:    .asciiz "cipan wenjian"
sys_label_bytes:    .asciiz "yiyong zijie"
sys_label_windows:  .asciiz "yikai chuangkou"

about_l1: .asciiz "MARS-OS zhuomian"
about_l2: .asciiz ""
about_l3: .asciiz "Chuangkou guanliqi, hechengqi he suoyou yingyong"
about_l4: .asciiz "dou yong MIPS huibian yunxing."
about_l5: .asciiz "Chuangkou huizai 80x25 ge de huanchongqu."
about_l6: .asciiz "Zhi ba genggai de hang song dao zhongduan."
about_l7: .asciiz ""
about_l8: .asciiz "Tuo biaoti yidong, tuo # tiaozheng daxiao."
.align 2
about_lines: .word about_l1, about_l2, about_l3, about_l4
             .word about_l5, about_l6, about_l7, about_l8, 0

help_l1: .asciiz "Shubiao"
help_l2: .asciiz "  Caidan: xian dian biaoti, zai dian xiangmu."
help_l3: .asciiz "  Dian chuangkou xuanze, tuo biaoti yidong."
help_l4: .asciiz "  Tuodong youxia jiao de # tiaozheng daxiao."
help_l5: .asciiz "  Dian [X] guanbi, dian renwulan qiehuan."
help_l6: .asciiz "  Dian hang xuanze, gunlun gundong liebiao."
help_l7: .asciiz "Jianpan"
help_l8: .asciiz "T/E/W/B: zhongduan/bianjiqi/biaoge/BASIC"
help_l9: .asciiz "F/C/I/A/H/P wenjian/mingling/xitong/guanyu/bangzhu/chengxu"
help_l10: .asciiz "  S/Tab/X/Q  Kaishi, xiayi ge, guanbi, chongqi"
.align 2
help_lines: .word help_l1, help_l2, help_l3, help_l4, help_l5
            .word help_l6, help_l7, help_l8, help_l9, help_l10, 0

desktop_help_text: .asciiz "\r\nMARS-OS zhuomian\r\n  MARS-OS jia zai zhuomian, zhongduan shi qizhong de chengxu.\r\n  S: Kaishi    exit | desktop: fanhui zhuomian\r\n  Caidan, tuodong chuangkou, pingpu he shubiao liebiao.\r\n"

#---- 启动时磁盘映像 ----
#每个块都使用裸换行符：RAM 磁盘存储纯文本，
#控制台驱动程序将换行符转换为 CR 加 LF 。
rom_readme_name: .asciiz "readme.txt"
rom_readme_text: .asciiz "MARS-OS ba zhege cipan cun zai shuju duan.\nWenjian ke xie; chongzhi hui huifu chushi cipan.\nChangshi: edit notes.txt, ls, wc notes.txt.\n"
rom_motd_name: .asciiz "motd"
rom_motd_text: .asciiz "Ziji dajian jiqi, lijie jiqi.\n"
rom_notes_name: .asciiz "notes.txt"
rom_notes_text: .asciiz "Bijiben\nedit notes.txt\nFangxiangjian yidong, Esc dakai caidan.\n"
rom_sheet_name: .asciiz "budget.sht"
rom_sheet_text: .asciiz "A1:wupin\nB1:shuliang\nC1:danjia\nD1:zongjia\nA2:dianlan\nB2:3\nC2:12\nD2:=B2*C2\nA3:dianluban\nB3:2\nC3:45\nD3:=B3*C3\nA5:ZONGJI\nD5:=SUM(D2:D3)\n"

rom_basic_name: .asciiz "demo.bas"
rom_basic_text: .asciiz "10 REM PINGFANG HE LEIJI ZONGHE\n20 PRINT \"N\",\"N*N\",\"ZONGJI\"\n30 LET T = 0\n40 FOR I = 1 TO 8\n50 LET T = T + I * I\n60 PRINT I, I * I, T\n70 NEXT I\n80 IF T > 100 THEN PRINT \"ZONGHE HEN DA\"\n90 PRINT \"WANBI\"\n100 END\n"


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

daw_title: .asciiz " MARS-OS Mini-DAW  |  MIPS Piano bujin bianquqi "
daw_tempo_text: .asciiz "Sudu "
daw_bpm_text: .asciiz " BPM | MIDI yinse "
daw_playing_text: .asciiz "BOFANG"
daw_ready_text: .asciiz "JIUXU"
daw_help: .asciiz "Fangxiang/shubiao | Kongge yin | P bo | D yanshi | C qing | I yin | T BPM | Q"
daw_legend: .asciiz "Yinfu wangge: X = yinfu  . = xiuzhi   Mei lie dengyu yige bafen yinfu."
sheet_err_text: .asciiz "   #CUO"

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
