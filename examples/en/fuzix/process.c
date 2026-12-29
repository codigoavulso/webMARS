// Fuzix MIPS32 process table and tick accounting (process.c)
// Tracks ptab slots, PID/PPID relationships, UID, and brk heap limits
// Incremented by COP0 Count/Compare hardware interrupts via crt0.s
// Feeds the interactive 'ps' and 'brk' Fuzix shell commands
#include "include/fuzix.h"

static struct fz_proc ptab[FZ_NPROC];
static int next_pid = 1;
static int fz_ticks = 0;

static void copy_name(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void fz_proc_init(void) {
  int i = 0;
  while (i < FZ_NPROC) {
    ptab[i].status = P_EMPTY;
    ptab[i].pid = 0;
    ptab[i].ppid = 0;
    ptab[i].uid = 0;
    ptab[i].brk_bytes = 0;
    ptab[i].ticks = 0;
    ptab[i].name[0] = 0;
    i = i + 1;
  }
  next_pid = 1;
  fz_ticks = 0;
}

int fz_newproc(char *name, int ppid, int uid) {
  int i = 0;
  while (i < FZ_NPROC) {
    if (ptab[i].status == P_EMPTY) {
      ptab[i].status = (i == 1) ? P_RUNNING : P_READY;
      ptab[i].pid = next_pid;
      next_pid = next_pid + 1;
      ptab[i].ppid = ppid;
      ptab[i].uid = uid;
      ptab[i].brk_bytes = 4096;
      ptab[i].ticks = 0;
      copy_name(ptab[i].name, name);
      return ptab[i].pid;
    }
    i = i + 1;
  }
  return -1;
}

int fz_brk(int pid, int bytes) {
  int i = 0;
  while (i < FZ_NPROC) {
    if (ptab[i].status != P_EMPTY && ptab[i].pid == pid) {
      ptab[i].brk_bytes = bytes;
      return bytes;
    }
    i = i + 1;
  }
  return -1;
}

void fz_tick(void) {
  fz_ticks = fz_ticks + 1;
  if (ptab[1].status != P_EMPTY) ptab[1].ticks = ptab[1].ticks + 1;
}

int fz_get_ticks(void) {
  return fz_ticks;
}

void fz_ps(void) {
  int i = 0;
  fz_puts("PID  PPID  UID  BRK    TICKS  STATE    CMD\r\n");
  while (i < FZ_NPROC) {
    if (ptab[i].status != P_EMPTY) {
      fz_putint(ptab[i].pid);
      fz_puts("    ");
      fz_putint(ptab[i].ppid);
      fz_puts("     ");
      fz_putint(ptab[i].uid);
      fz_puts("    ");
      fz_putint(ptab[i].brk_bytes);
      fz_puts("   ");
      fz_putint(ptab[i].ticks);
      fz_puts("      ");
      fz_puts(ptab[i].status == P_RUNNING ? "RUNNING " : "READY   ");
      fz_puts(" ");
      fz_puts(ptab[i].name);
      fz_puts("\r\n");
    }
    i = i + 1;
  }
}
