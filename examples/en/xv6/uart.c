// xv6-MIPS32 16550 UART console driver
// Communicates with webMARS UART at mmioBase + 0x200 (0xffff0200)
// Supports polled TX/RX, decimal/hex formatting, and line editing
// Used by kernel boot messages and the interactive xv6 shell
#include "kernel/xv6.h"

void uartputc(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void uartputs(char *s) {
  int i = 0;
  while (s[i] != 0) {
    uartputc(s[i]);
    i = i + 1;
  }
}

void uartputint(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { uartputc(48); return; }
  if (n < 0) { uartputc(45); n = -n; }
  while (n > 0) {
    buf[i] = 48 + (n % 10);
    n = n / 10;
    i = i + 1;
  }
  while (i > 0) {
    i = i - 1;
    uartputc(buf[i]);
  }
}

void uartputhex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  uartputs("0x");
  int shift = 28;
  while (shift >= 0) {
    uartputc(hex[(v >> shift) & 15]);
    shift = shift - 4;
  }
}

int uartgetc_poll(void) {
  int base = UART_BASE;
  int lsr = 0;
  __asm__ volatile ("lbu %0, 0x14(%1)" : "=r"(lsr) : "r"(base));
  if ((lsr & 1) == 0) return -1;
  int ch = 0;
  __asm__ volatile ("lbu %0, 0(%1)" : "=r"(ch) : "r"(base));
  return ch;
}

int uartgetc(void) {
  int ch = -1;
  while (ch < 0) {
    ch = uartgetc_poll();
  }
  return ch;
}

static int xv6_last_cr = 0;

void uart_readline(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = uartgetc();
    if (ch == 10 && xv6_last_cr) { xv6_last_cr = 0; continue; }
    if (ch == 13 || ch == 10) {
      xv6_last_cr = (ch == 13);
      uartputs("\r\n");
      buf[len] = 0;
      return;
    }
    xv6_last_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) {
      len = len - 1;
      uartputs("\b \b");
      continue;
    }
    if (ch >= 32 && ch < 127 && len < max_len - 1) {
      buf[len] = ch;
      len = len + 1;
      uartputc(ch);
    }
  }
}
