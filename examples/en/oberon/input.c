// Oberon System MIPS32 — Input driver (16550 UART + hardware Mouse MMIO)
// Polls UART 0xffff0200 for keyboard/CLI and Mouse 0xffff0400 for 3-button pointer events
// Packs mouse coordinates (12-bit X/Y), button mask, and event kind in a single FIFO word
// Cooperatively polled from Oberon.Loop so interrupts stay dedicated to the system clock
#include "oberon.h"

static int cur_mx = 160;
static int cur_my = 128;
static int cur_mb = 0;

void Input_Init(void) {
  int base = MOUSE_BASE;
  // Clear mouse FIFO and disable IRQ (polled cleanly from Oberon.Loop)
  __asm__ volatile ("sw %0, 0x14(%1)" : : "r"(2), "r"(base));
  cur_mx = 160;
  cur_my = 128;
  cur_mb = 0;
}

void Input_PutChar(int c) {
  int base = UART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void Input_PutStr(char *s) {
  int i = 0;
  while (s[i] != 0) {
    Input_PutChar(s[i]);
    i = i + 1;
  }
}

void Input_PutInt(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { Input_PutChar(48); return; }
  if (n < 0) { Input_PutChar(45); n = -n; }
  while (n > 0) {
    buf[i] = 48 + (n % 10);
    n = n / 10;
    i = i + 1;
  }
  while (i > 0) {
    i = i - 1;
    Input_PutChar(buf[i]);
  }
}

void Input_PutHex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  Input_PutStr("0x");
  int shift = 28;
  while (shift >= 0) {
    Input_PutChar(hex[(v >> shift) & 15]);
    shift = shift - 4;
  }
}

int Input_PollChar(void) {
  int base = UART_BASE;
  int lsr = 0;
  __asm__ volatile ("lbu %0, 0x14(%1)" : "=r"(lsr) : "r"(base));
  if ((lsr & 1) == 0) return -1;
  int ch = 0;
  __asm__ volatile ("lbu %0, 0(%1)" : "=r"(ch) : "r"(base));
  return ch;
}

int Input_PollMouse(int *kind_out, int *btn_out, int *x_out, int *y_out) {
  int base = MOUSE_BASE;
  int status = 0;
  __asm__ volatile ("lw %0, 0x0c(%1)" : "=r"(status) : "r"(base));
  if ((status & 1) == 0) return 0;
  int ev = 0;
  __asm__ volatile ("lw %0, 0x10(%1)" : "=r"(ev) : "r"(base));
  int kind = (ev >> 28) & 15;
  int btn = (ev >> 24) & 7;
  int y = (ev >> 12) & 0xfff;
  int x = ev & 0xfff;
  if (x >= FB_W) x = FB_W - 1;
  if (y >= FB_H) y = FB_H - 1;
  cur_mx = x;
  cur_my = y;
  cur_mb = btn;
  if (kind_out != 0) *kind_out = kind;
  if (btn_out != 0) *btn_out = btn;
  if (x_out != 0) *x_out = x;
  if (y_out != 0) *y_out = y;
  return 1;
}

int Input_MouseX(void) { return cur_mx; }
int Input_MouseY(void) { return cur_my; }
int Input_MouseButtons(void) { return cur_mb; }
