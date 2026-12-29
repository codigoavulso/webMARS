// Fuzix MIPS32 kernel boot and interactive Unix shell (main.c)
// Drives the 16550 UART console at 0xffff0200 and mounts root FS
// Creates init (PID 1) and sh (PID 2) in ptab with COP0 timer ticks
// Provides commands: help ls cat write rm ps brk sync disk uname date halt
#include "include/fuzix.h"

void fz_putc(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void fz_puts(char *s) {
  int i = 0;
  while (s[i] != 0) {
    fz_putc(s[i]);
    i = i + 1;
  }
}

void fz_putint(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { fz_putc(48); return; }
  if (n < 0) { fz_putc(45); n = -n; }
  while (n > 0) {
    buf[i] = 48 + (n % 10);
    n = n / 10;
    i = i + 1;
  }
  while (i > 0) {
    i = i - 1;
    fz_putc(buf[i]);
  }
}

void fz_puthex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  fz_puts("0x");
  int shift = 28;
  while (shift >= 0) {
    fz_putc(hex[(v >> shift) & 15]);
    shift = shift - 4;
  }
}

static int fz_getc(void) {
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

static int fz_last_cr = 0;

static void fz_readline(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = fz_getc();
    if (ch == 10 && fz_last_cr) { fz_last_cr = 0; continue; }
    if (ch == 13 || ch == 10) {
      fz_last_cr = (ch == 13);
      fz_puts("\r\n");
      buf[len] = 0;
      return;
    }
    fz_last_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) {
      len = len - 1;
      fz_puts("\b \b");
      continue;
    }
    if (ch >= 32 && ch < 127 && len < max_len - 1) {
      buf[len] = ch;
      len = len + 1;
      fz_putc(ch);
    }
  }
}

static int fz_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int fz_prefix(char *s, char *p) {
  int i = 0;
  while (p[i] != 0) {
    if (s[i] != p[i]) return 0;
    i = i + 1;
  }
  return 1;
}

static void fz_split(char *src, char *a, char *b) {
  int i = 0;
  int j = 0;
  while (src[i] == 32) i = i + 1;
  while (src[i] != 0 && src[i] != 32 && j < 31) {
    a[j] = src[i];
    j = j + 1;
    i = i + 1;
  }
  a[j] = 0;
  while (src[i] == 32) i = i + 1;
  int k = 0;
  while (src[i] != 0 && k < 95) {
    b[k] = src[i];
    k = k + 1;
    i = i + 1;
  }
  b[k] = 0;
}

int fuzix_main(void) {
  fz_puts("\r\nFUZIX version 0.4.0 (MIPS32 webMARS)\r\n");
  fz_puts("[ok] CPU PRId=");
  fz_puthex(fz_read_prid());
  fz_puts("\r\n");

  blk_init();
  char magic[16];
  int sec_sz = 0;
  int cap = 0;
  blk_identify(magic, &sec_sz, &cap);
  fz_puts("[ok] hd0: ");
  fz_puts(magic);
  fz_puts(" (");
  fz_putint(sec_sz);
  fz_puts("B x ");
  fz_putint(cap);
  fz_puts(")\r\n");

  int created = fz_mount_root();
  fz_puts(created ? "[ok] root fs formatted (magic=0x1d1f)\r\n" : "[ok] root fs mounted\r\n");

  fz_proc_init();
  int init_pid = fz_newproc("init", 0, 0);
  int sh_pid = fz_newproc("sh", init_pid, 0);
  fz_arm_timer(CONFIG_FUZIX_TICK_CYCLES);
  fz_enable_irq();

  char cmd[128];
  char arg1[32];
  char rest[96];
  while (1) {
    fz_puts("# ");
    fz_readline(cmd, 128);
    if (cmd[0] == 0) continue;
    if (fz_eq(cmd, "help")) {
      fz_puts("Commands: help ls cat write rm ps brk sync disk uname date halt\r\n");
    } else if (fz_eq(cmd, "ls")) {
      fz_ls();
    } else if (fz_prefix(cmd, "cat ")) {
      int rc = fz_cat(&cmd[4]);
      if (rc == -2) fz_puts("cat: is a directory\r\n");
      else if (rc < 0) fz_puts("cat: no such file\r\n");
    } else if (fz_prefix(cmd, "write ")) {
      fz_split(&cmd[6], arg1, rest);
      if (arg1[0] == 0) fz_puts("write: missing filename\r\n");
      else if (fz_write_file(arg1, rest, IT_FILE) >= 0) { fz_puts("wrote "); fz_puts(arg1); fz_puts("\r\n"); }
      else fz_puts("write: failed\r\n");
    } else if (fz_prefix(cmd, "rm ")) {
      if (fz_rm(&cmd[3]) == 0) fz_puts("removed\r\n");
      else fz_puts("rm: not found\r\n");
    } else if (fz_eq(cmd, "ps")) {
      fz_ps();
    } else if (fz_eq(cmd, "brk")) {
      int nb = fz_brk(sh_pid, 8192);
      fz_puts("sh brk=");
      fz_putint(nb);
      fz_puts(" B\r\n");
    } else if (fz_eq(cmd, "sync")) {
      blk_sync();
      fz_puts("sync complete\r\n");
    } else if (fz_eq(cmd, "disk")) {
      blk_stats();
    } else if (fz_eq(cmd, "uname")) {
      fz_puts("FUZIX 0.4.0 mips32 webMARS\r\n");
    } else if (fz_eq(cmd, "date")) {
      fz_puts("ticks: ");
      fz_putint(fz_get_ticks());
      fz_puts(", count: ");
      fz_puthex(fz_read_count());
      fz_puts("\r\n");
    } else if (fz_eq(cmd, "halt")) {
      blk_sync();
      fz_puts("FUZIX halted.\r\n");
      fz_halt();
    } else {
      fz_puts("sh: unknown: ");
      fz_puts(cmd);
      fz_puts("\r\n");
    }
  }
  return 0;
}
