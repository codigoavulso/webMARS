// xv6-MIPS32 process table, kernel pipes, and TLB kuseg verifier
// Models proc slots (init, sh, background workers) with ASID allocation
// Maps virtual kuseg page 0x00400000 to physical 0x00500000 via tlbwi
// Implements circular kernel pipe IPC verified during boot and shell
#include "kernel/xv6.h"

static struct Proc procs[NPROC];
static int next_pid = 1;
static int tick_counter = 0;
static struct Pipe kpipe;

static void copy_pname(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void pinit(void) {
  int i = 0;
  while (i < NPROC) {
    procs[i].state = PROC_UNUSED;
    procs[i].pid = 0;
    procs[i].ppid = 0;
    procs[i].asid = 0;
    procs[i].killed = 0;
    procs[i].exit_code = 0;
    procs[i].name[0] = 0;
    i = i + 1;
  }
  next_pid = 1;
  tick_counter = 0;
}

int kfork(char *name, int parent_pid) {
  int i = 0;
  while (i < NPROC) {
    if (procs[i].state == PROC_UNUSED) {
      procs[i].pid = next_pid;
      next_pid = next_pid + 1;
      procs[i].ppid = parent_pid;
      procs[i].asid = i + 1;
      procs[i].state = PROC_RUNNABLE;
      procs[i].killed = 0;
      procs[i].exit_code = 0;
      copy_pname(procs[i].name, name);
      return procs[i].pid;
    }
    i = i + 1;
  }
  return -1;
}

int kexit(int pid, int code) {
  int i = 0;
  while (i < NPROC) {
    if (procs[i].pid == pid && procs[i].state != PROC_UNUSED) {
      procs[i].state = PROC_ZOMBIE;
      procs[i].exit_code = code;
      return 0;
    }
    i = i + 1;
  }
  return -1;
}

int kwait(int pid) {
  int i = 0;
  while (i < NPROC) {
    if (procs[i].pid == pid && procs[i].state == PROC_ZOMBIE) {
      int code = procs[i].exit_code;
      procs[i].state = PROC_UNUSED;
      return code;
    }
    i = i + 1;
  }
  return -1;
}

int kkill(int pid) {
  int i = 0;
  while (i < NPROC) {
    if (procs[i].pid == pid && procs[i].state != PROC_UNUSED) {
      procs[i].killed = 1;
      return 0;
    }
    i = i + 1;
  }
  return -1;
}

void xv6_tick(void) {
  tick_counter = tick_counter + 1;
}

int xv6_get_ticks(void) {
  return tick_counter;
}

void procdump(void) {
  int i = 0;
  uartputs("PID  PPID  ASID  STATE     NAME\r\n");
  while (i < NPROC) {
    if (procs[i].state != PROC_UNUSED) {
      uartputint(procs[i].pid);
      uartputs("    ");
      uartputint(procs[i].ppid);
      uartputs("     ");
      uartputint(procs[i].asid);
      uartputs("     ");
      if (procs[i].state == PROC_RUNNING) uartputs("RUNNING  ");
      else if (procs[i].state == PROC_RUNNABLE) uartputs("RUNNABLE ");
      else if (procs[i].state == PROC_SLEEPING) uartputs("SLEEPING ");
      else uartputs("ZOMBIE   ");
      uartputs(" ");
      uartputs(procs[i].name);
      uartputs("\r\n");
    }
    i = i + 1;
  }
}

int tlb_verify_kuseg(void) {
  // Map kuseg VA 0x00400000 (ASID 1) -> PA 0x00500000 (Valid+Dirty = 0x00014006)
  tlb_write_entry(0, 0x00400001, 0x00014006, 0x00000000);
  int idx = tlb_probe_hi(0x00400001);
  int va = 0x00400020;
  int pattern = 0x56364f53;
  int got = 0;
  __asm__ volatile ("sw %0, 0(%1)" : : "r"(pattern), "r"(va));
  __asm__ volatile ("lw %0, 0(%1)" : "=r"(got) : "r"(va));
  if (idx == 0 && got == pattern) return 1;
  return 0;
}

void pipe_init(void) {
  kpipe.active = 1;
  kpipe.nread = 0;
  kpipe.nwrite = 0;
}

int pipe_write(char *src, int n) {
  int i = 0;
  while (i < n && (kpipe.nwrite - kpipe.nread) < PIPE_SIZE) {
    kpipe.data[kpipe.nwrite % PIPE_SIZE] = src[i];
    kpipe.nwrite = kpipe.nwrite + 1;
    i = i + 1;
  }
  return i;
}

int pipe_read(char *dst, int n) {
  int i = 0;
  while (i < n && kpipe.nread < kpipe.nwrite) {
    dst[i] = kpipe.data[kpipe.nread % PIPE_SIZE];
    kpipe.nread = kpipe.nread + 1;
    i = i + 1;
  }
  dst[i] = 0;
  return i;
}

void pipe_selftest(void) {
  char out[32];
  pipe_init();
  int nw = pipe_write("xv6-pipe-ok", 11);
  int nr = pipe_read(out, 31);
  uartputs("pipe wrote ");
  uartputint(nw);
  uartputs(" B, read ");
  uartputint(nr);
  uartputs(" B: ");
  uartputs(out);
  uartputs("\r\n");
}
