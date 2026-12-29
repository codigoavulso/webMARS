// Linux 0.01 MIPS32 kernel boot sequence and shell (main.c)
// Clean-room educational port: paging, sched, buffer cache, Minix v1 FS
// Boots over webMARS UART 16550 (0xffff0200) and Block Disk (0xffff0300)
// Shell supports: help uname ls cat write rm ps fork sync jiffies paging disk
#include "include/linux.h"

void printk_c(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void printk(char *s) {
  int i = 0;
  while (s[i] != 0) { printk_c(s[i]); i = i + 1; }
}

void printk_int(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { printk_c(48); return; }
  if (n < 0) { printk_c(45); n = -n; }
  while (n > 0) { buf[i] = 48 + (n % 10); n = n / 10; i = i + 1; }
  while (i > 0) { i = i - 1; printk_c(buf[i]); }
}

void printk_hex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  printk("0x");
  int shift = 28;
  while (shift >= 0) { printk_c(hex[(v >> shift) & 15]); shift = shift - 4; }
}

static int tty_getc(void) {
  int base = UART_BASE;
  int lsr = 0;
  while (1) {
    __asm__ volatile ("lbu %0, 0x14(%1)" : "=r"(lsr) : "r"(base));
    if ((lsr & 1) != 0) {
      int ch = 0;
      __asm__ volatile ("lbu %0, 0(%1)" : "=r"(ch) : "r"(base));
      return ch;
    }
  }
  return -1;
}

static int lnx_last_cr = 0;

static void tty_readline(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = tty_getc();
    if (ch == 10 && lnx_last_cr) { lnx_last_cr = 0; continue; }
    if (ch == 13 || ch == 10) { lnx_last_cr = (ch == 13); printk("\r\n"); buf[len] = 0; return; }
    lnx_last_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) { len = len - 1; printk("\b \b"); continue; }
    if (ch >= 32 && ch < 127 && len < max_len - 1) { buf[len] = ch; len = len + 1; printk_c(ch); }
  }
}

static int k_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) { if (a[i] != b[i]) return 0; i = i + 1; }
  return a[i] == b[i];
}

static int k_prefix(char *s, char *p) {
  int i = 0;
  while (p[i] != 0) { if (s[i] != p[i]) return 0; i = i + 1; }
  return 1;
}

static void k_split(char *src, char *a, char *b) {
  int i = 0;
  int j = 0;
  while (src[i] == 32) i = i + 1;
  while (src[i] != 0 && src[i] != 32 && j < 31) { a[j] = src[i]; j = j + 1; i = i + 1; }
  a[j] = 0;
  while (src[i] == 32) i = i + 1;
  int k = 0;
  while (src[i] != 0 && k < 95) { b[k] = src[i]; k = k + 1; i = i + 1; }
  b[k] = 0;
}

int start_kernel(void) {
  printk("\r\nLinux version 0.01 (webMARS MIPS32 educational port)\r\n");
  printk("[ok] CPU MIPS32 PRId=");
  printk_hex(sys_read_prid());
  printk("\r\n");

  int pg = paging_init();
  printk(pg ? "[ok] TLB paging: kuseg 0x00400000 -> PA 0x00500000\r\n" : "[warn] TLB paging failed\r\n");

  sched_init();
  int init_pid = sys_fork("init", 0);
  int sh_pid = sys_fork("sh", init_pid);

  buffer_init();
  char magic[16];
  int sec_sz = 0;
  int cap = 0;
  hd_identify(magic, &sec_sz, &cap);
  printk("[ok] hd0: ");
  printk(magic);
  printk(" (");
  printk_int(sec_sz);
  printk("B x ");
  printk_int(cap);
  printk(")\r\n");

  int created = mount_root();
  printk(created ? "[ok] Minix v1 root fs formatted (magic=0x137f)\r\n" : "[ok] Minix v1 root fs mounted\r\n");

  sys_arm_timer(CONFIG_LINUX_JIFFY_CYCLES);
  sys_sti();

  char cmd[128];
  char arg1[32];
  char rest[96];
  while (1) {
    printk("# ");
    tty_readline(cmd, 128);
    if (cmd[0] == 0) continue;
    if (k_eq(cmd, "help")) {
      printk("Commands: help uname ls cat write rm ps fork sync jiffies paging disk halt\r\n");
    } else if (k_eq(cmd, "uname")) {
      printk("Linux 0.01 mips32 webMARS\r\n");
    } else if (k_eq(cmd, "ls")) {
      minix_ls();
    } else if (k_prefix(cmd, "cat ")) {
      int rc = minix_cat(&cmd[4]);
      if (rc == -2) printk("cat: is a directory\r\n");
      else if (rc < 0) printk("cat: no such file\r\n");
    } else if (k_prefix(cmd, "write ")) {
      k_split(&cmd[6], arg1, rest);
      if (arg1[0] == 0) printk("write: missing filename\r\n");
      else if (minix_write(arg1, rest, MX_FILE) >= 0) { printk("wrote "); printk(arg1); printk("\r\n"); }
      else printk("write: failed\r\n");
    } else if (k_prefix(cmd, "rm ")) {
      if (minix_rm(&cmd[3]) == 0) printk("removed\r\n");
      else printk("rm: not found\r\n");
    } else if (k_eq(cmd, "ps")) {
      show_state();
    } else if (k_eq(cmd, "fork")) {
      int np = sys_fork("worker", sh_pid);
      if (np < 0) printk("fork: process table full\r\n");
      else { printk("forked pid="); printk_int(np); printk("\r\n"); }
    } else if (k_eq(cmd, "sync")) {
      sync_dev();
      printk("sync complete\r\n");
    } else if (k_eq(cmd, "jiffies")) {
      printk("jiffies: ");
      printk_int(get_jiffies());
      printk(", count: ");
      printk_hex(sys_read_count());
      printk("\r\n");
    } else if (k_eq(cmd, "paging")) {
      printk(paging_init() ? "TLB kuseg paging verified (ASID=1)\r\n" : "TLB paging failed\r\n");
    } else if (k_eq(cmd, "disk")) {
      buffer_stats();
    } else if (k_eq(cmd, "halt")) {
      sync_dev();
      printk("System halted.\r\n");
      sys_halt();
    } else {
      printk("sh: unknown: ");
      printk(cmd);
      printk("\r\n");
    }
  }
  return 0;
}
