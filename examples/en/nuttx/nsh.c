// Apache NuttX kernel startup (nx_start) and NuttShell (NSH)
// Initializes kmm heap, VFS /dev & /proc drivers, scheduler, and COP0 timer
// Provides authentic nsh> interactive shell over UART 16550 (0xffff0200)
// Exercises POSIX semaphores, message queues, /dev/blk0, and kmm heap
#include "include/nuttx.h"

static struct NxSem demo_sem;
static int demo_mq = -1;

void nsh_putc(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void nsh_puts(char *s) {
  int i = 0;
  while (s[i] != 0) {
    nsh_putc(s[i]);
    i = i + 1;
  }
}

void nsh_putint(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { nsh_putc(48); return; }
  if (n < 0) { nsh_putc(45); n = -n; }
  while (n > 0) {
    buf[i] = 48 + (n % 10);
    n = n / 10;
    i = i + 1;
  }
  while (i > 0) {
    i = i - 1;
    nsh_putc(buf[i]);
  }
}

void nsh_puthex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  nsh_puts("0x");
  int shift = 28;
  while (shift >= 0) {
    nsh_putc(hex[(v >> shift) & 15]);
    shift = shift - 4;
  }
}

static int nsh_getc(void) {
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

static int nsh_last_cr = 0;

static void nsh_readline(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = nsh_getc();
    if (ch == 10 && nsh_last_cr) { nsh_last_cr = 0; continue; }
    if (ch == 13 || ch == 10) {
      nsh_last_cr = (ch == 13);
      nsh_puts("\r\n");
      buf[len] = 0;
      return;
    }
    nsh_last_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) {
      len = len - 1;
      nsh_puts("\b \b");
      continue;
    }
    if (ch >= 32 && ch < 127 && len < max_len - 1) {
      buf[len] = ch;
      len = len + 1;
      nsh_putc(ch);
    }
  }
}

static int nsh_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int nsh_prefix(char *s, char *p) {
  int i = 0;
  while (p[i] != 0) {
    if (s[i] != p[i]) return 0;
    i = i + 1;
  }
  return 1;
}

int nx_start(void) {
  kmm_initialize();
  nxsched_init();
  mq_init_all();
  vfs_initialize();
  nxsem_init(&demo_sem, 1);
  demo_mq = mq_open_slot();

  task_create("Idle Task", 0);
  task_create("nsh_main", 100);
  task_create("blk_worker", 80);

  nsh_puts("\r\nNuttShell (NSH) NuttX-12.x MIPS32\r\n");
  nsh_puts("[ok] PRId=");
  nsh_puthex(up_read_prid());
  nsh_puts(", kmm free=");
  nsh_putint(kmm_free_bytes());
  nsh_puts(" B\r\n");

  char magic[16];
  int sec_sz = 0;
  int cap = 0;
  bdisk_probe(magic, &sec_sz, &cap);
  nsh_puts("[ok] /dev/blk0: ");
  nsh_puts(magic);
  nsh_puts(" (");
  nsh_putint(sec_sz);
  nsh_puts("B x ");
  nsh_putint(cap);
  nsh_puts(")\r\n");

  up_arm_timer(CONFIG_NUTTX_TICK_CYCLES);
  up_irq_enable();

  char cmd[96];
  while (1) {
    nsh_puts("nsh> ");
    nsh_readline(cmd, 96);
    if (cmd[0] == 0) continue;
    if (nsh_eq(cmd, "help")) {
      nsh_puts("Commands: help uname free ps ls cat timer disk mqtest semtest poweroff\r\n");
    } else if (nsh_eq(cmd, "uname")) {
      nsh_puts("NuttX 12.x MIPS32 webMARS\r\n");
    } else if (nsh_eq(cmd, "free")) {
      int p = kmm_malloc(128);
      int mid = kmm_free_bytes();
      kmm_free(p);
      nsh_puts("total: ");
      nsh_putint(kmm_total_bytes());
      nsh_puts(" B, in-test free: ");
      nsh_putint(mid);
      nsh_puts(" B, free: ");
      nsh_putint(kmm_free_bytes());
      nsh_puts(" B\r\n");
    } else if (nsh_eq(cmd, "ps")) {
      nxsched_print_tasks();
    } else if (nsh_eq(cmd, "ls")) {
      vfs_ls();
    } else if (nsh_prefix(cmd, "cat ")) {
      if (vfs_cat(&cmd[4]) < 0) nsh_puts("cat: no such file\r\n");
    } else if (nsh_eq(cmd, "timer")) {
      nsh_puts("ticks: ");
      nsh_putint(nxsched_get_ticks());
      nsh_puts(", count: ");
      nsh_puthex(up_read_count());
      nsh_puts("\r\n");
    } else if (nsh_eq(cmd, "disk")) {
      bdisk_probe(magic, &sec_sz, &cap);
      nsh_puts("/dev/blk0 magic=");
      nsh_puts(magic);
      nsh_puts(", sector=");
      nsh_putint(sec_sz);
      nsh_puts(", sectors=");
      nsh_putint(cap);
      nsh_puts("\r\n");
    } else if (nsh_eq(cmd, "mqtest")) {
      mq_send_int(demo_mq, 123);
      int v = 0;
      mq_recv_int(demo_mq, &v);
      nsh_puts("mq roundtrip: ");
      nsh_putint(v);
      nsh_puts("\r\n");
    } else if (nsh_eq(cmd, "semtest")) {
      int rc = nxsem_wait(&demo_sem);
      nxsem_post(&demo_sem);
      nsh_puts("sem wait/post rc=");
      nsh_putint(rc);
      nsh_puts(", value=");
      nsh_putint(demo_sem.value);
      nsh_puts("\r\n");
    } else if (nsh_eq(cmd, "poweroff")) {
      nsh_puts("System halted.\r\n");
      up_poweroff();
    } else {
      nsh_puts("nsh: unknown command: ");
      nsh_puts(cmd);
      nsh_puts("\r\n");
    }
  }
  return 0;
}
