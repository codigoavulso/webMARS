// RT-Thread MIPS32 startup and FinSH/msh shell (finsh.c)
// Launches idle, sensor_pub, logger_sub, and msh interactive threads
// Verifies mailbox IPC and mutex protection before opening msh prompt
// Drives webMARS UART 16550 console at 0xffff0200
#include "include/rtthread.h"

static int sensor_mb = -1;
static struct rt_mutex log_mutex;
static int mb_ok = 0;
static int sample_count = 0;

void rt_putc(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void rt_puts(char *s) {
  int i = 0;
  while (s[i] != 0) { rt_putc(s[i]); i = i + 1; }
}

void rt_putint(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { rt_putc(48); return; }
  if (n < 0) { rt_putc(45); n = -n; }
  while (n > 0) { buf[i] = 48 + (n % 10); n = n / 10; i = i + 1; }
  while (i > 0) { i = i - 1; rt_putc(buf[i]); }
}

void rt_puthex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  rt_puts("0x");
  int shift = 28;
  while (shift >= 0) { rt_putc(hex[(v >> shift) & 15]); shift = shift - 4; }
}

static int rt_getc_poll(void) {
  int base = UART_BASE;
  int lsr = 0;
  __asm__ volatile ("lbu %0, 0x14(%1)" : "=r"(lsr) : "r"(base));
  if ((lsr & 1) == 0) return -1;
  int ch = 0;
  __asm__ volatile ("lbu %0, 0(%1)" : "=r"(ch) : "r"(base));
  return ch;
}

static int rt_last_cr = 0;

static void rt_readline(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = rt_getc_poll();
    if (ch < 0) { rt_hw_yield(); continue; }
    if (ch == 10 && rt_last_cr) { rt_last_cr = 0; continue; }
    if (ch == 13 || ch == 10) { rt_last_cr = (ch == 13); rt_puts("\r\n"); buf[len] = 0; return; }
    rt_last_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) { len = len - 1; rt_puts("\b \b"); continue; }
    if (ch >= 32 && ch < 127 && len < max_len - 1) { buf[len] = ch; len = len + 1; rt_putc(ch); }
  }
}

static int rt_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) { if (a[i] != b[i]) return 0; i = i + 1; }
  return a[i] == b[i];
}

static void tidle_entry(int p) {
  while (1) { rt_hw_yield(); }
}

static void sensor_entry(int p) {
  int seq = 100;
  while (1) {
    if (rt_mb_send(sensor_mb, seq) == RT_EOK) seq = seq + 1;
    if (seq >= 103) rt_thread_delay(4);
    else rt_hw_yield();
  }
}

static void logger_entry(int p) {
  int val = 0;
  while (1) {
    if (rt_mb_recv(sensor_mb, &val) == RT_EOK) {
      if (rt_mutex_take(&log_mutex) == RT_EOK) {
        sample_count = sample_count + 1;
        if (sample_count == 3 && !mb_ok) {
          mb_ok = 1;
          rt_puts("[ok] Mailbox IPC verified (3 msgs, last=");
          rt_putint(val);
          rt_puts(")\r\n");
        }
        rt_mutex_release(&log_mutex);
      }
    }
    if (sample_count >= 3) rt_thread_delay(5);
    else rt_hw_yield();
  }
}

static void msh_entry(int p) {
  while (!mb_ok) rt_hw_yield();
  while (rt_mutex_take(&log_mutex) != RT_EOK) rt_hw_yield();
  rt_puts("msh ready (tick=");
  rt_putint(rt_tick_get());
  rt_puts(", switches=");
  rt_putint(rt_switch_total());
  rt_puts(")\r\n");
  rt_mutex_release(&log_mutex);

  char cmd[64];
  while (1) {
    rt_puts("msh /> ");
    rt_readline(cmd, 64);
    if (cmd[0] == 0) continue;
    if (rt_eq(cmd, "help")) {
      rt_puts("RT-Thread commands: help version ps free list_mailbox tick mutex yield halt\r\n");
    } else if (rt_eq(cmd, "version")) {
      rt_puts("RT-Thread 5.1.0 MIPS32 (webMARS FinSH/msh)\r\n");
    } else if (rt_eq(cmd, "ps")) {
      list_thread();
    } else if (rt_eq(cmd, "free")) {
      int a = rt_malloc(256);
      int mid = rt_heap_free_bytes();
      rt_free(a);
      rt_puts("total: ");
      rt_putint(rt_heap_total_bytes());
      rt_puts(" B, in-use test: ");
      rt_putint(mid);
      rt_puts(" B, free: ");
      rt_putint(rt_heap_free_bytes());
      rt_puts(" B\r\n");
    } else if (rt_eq(cmd, "list_mailbox")) {
      rt_mb_list();
    } else if (rt_eq(cmd, "tick")) {
      rt_puts("tick: ");
      rt_putint(rt_tick_get());
      rt_puts(", switches: ");
      rt_putint(rt_switch_total());
      rt_puts(", count: ");
      rt_puthex(rt_hw_read_count());
      rt_puts("\r\n");
    } else if (rt_eq(cmd, "mutex")) {
      if (rt_mutex_take(&log_mutex) == RT_EOK) {
        rt_puts("mutex locks=");
        rt_putint(log_mutex.locks);
        rt_puts(" owner=");
        rt_putint(log_mutex.owner);
        rt_puts("\r\n");
        rt_mutex_release(&log_mutex);
      }
    } else if (rt_eq(cmd, "yield")) {
      rt_hw_yield();
      rt_puts("yielded, switches=");
      rt_putint(rt_switch_total());
      rt_puts("\r\n");
    } else if (rt_eq(cmd, "halt")) {
      rt_puts("RT-Thread halted.\r\n");
      rt_hw_halt();
    } else {
      rt_puts("msh: unknown command: ");
      rt_puts(cmd);
      rt_puts("\r\n");
    }
  }
}

int rtthread_startup(void) {
  rt_system_heap_init();
  rt_ipc_init();
  rt_system_scheduler_init();
  rt_mutex_init(&log_mutex);
  sensor_mb = rt_mb_create();

  rt_puts("\r\n \\ | /\r\n- RT -     Thread Operating System\r\n / | \\\r\n");
  rt_puts("[ok] MIPS32 PRId=");
  rt_puthex(rt_hw_read_prid());
  rt_puts(", heap free=");
  rt_putint(rt_heap_free_bytes());
  rt_puts(" B\r\n");

  rt_hw_arm_timer(CONFIG_RT_TICK_CYCLES);
  rt_thread_create("tidle", (int)tidle_entry, 0, 160, 7);
  rt_thread_create("sensor", (int)sensor_entry, 0, 192, 2);
  rt_thread_create("logger", (int)logger_entry, 0, 192, 2);
  rt_thread_create("tshell", (int)msh_entry, 0, 256, 2);

  rt_system_scheduler_start();
  return 0;
}
