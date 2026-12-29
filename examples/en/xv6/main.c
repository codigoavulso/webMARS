// xv6-MIPS32 kernel boot and interactive Unix shell (main.c)
// Initializes UART 16550, TLB kuseg mapping, Block Disk DMA, and Unix FS
// Spawns init and sh entries in the process table and arms COP0 timer
// Provides Unix shell commands: ls, cat, write, mkdir, rm, stat, ps, disk
#include "kernel/xv6.h"

static int str_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int starts_with(char *s, char *prefix) {
  int i = 0;
  while (prefix[i] != 0) {
    if (s[i] != prefix[i]) return 0;
    i = i + 1;
  }
  return 1;
}

static void split_first_arg(char *cmd, char *arg1, char *rest) {
  int i = 0;
  int j = 0;
  while (cmd[i] != 0 && cmd[i] == 32) i = i + 1;
  while (cmd[i] != 0 && cmd[i] != 32 && j < 31) {
    arg1[j] = cmd[i];
    j = j + 1;
    i = i + 1;
  }
  arg1[j] = 0;
  while (cmd[i] != 0 && cmd[i] == 32) i = i + 1;
  int k = 0;
  while (cmd[i] != 0 && k < 127) {
    rest[k] = cmd[i];
    k = k + 1;
    i = i + 1;
  }
  rest[k] = 0;
}

int xv6_main(void) {
  uartputs("\r\nxv6 kernel is booting\r\n");
  uartputs("[ok] CPU MIPS32 PRId=");
  uartputhex(cpu_read_prid());
  uartputs("\r\n");

  binit();
  char magic[16];
  int sec_sz = 0;
  int cap = 0;
  bdisk_identify(magic, &sec_sz, &cap);
  uartputs("[ok] Block Disk: ");
  uartputs(magic);
  uartputs(" (");
  uartputint(sec_sz);
  uartputs("B x ");
  uartputint(cap);
  uartputs(" sectors)\r\n");

  int created = fs_init();
  uartputs(created ? "[ok] xv6 FS formatted & mounted (magic=0x10203040)\r\n" : "[ok] xv6 FS mounted\r\n");

  int tlb_ok = tlb_verify_kuseg();
  uartputs(tlb_ok ? "[ok] TLB kuseg 0x00400000 -> PA 0x00500000 (ASID=1)\r\n" : "[warn] TLB test failed\r\n");

  pinit();
  pipe_init();
  int init_pid = kfork("init", 0);
  kfork("sh", init_pid);
  cpu_arm_timer(CONFIG_XV6_TICK_CYCLES);
  cpu_enable_irq();

  uartputs("Type 'help' for xv6 shell commands.\r\n");

  char cmd[128];
  char arg1[32];
  char rest[128];
  while (1) {
    uartputs("$ ");
    uart_readline(cmd, 128);
    if (cmd[0] == 0) continue;
    if (str_eq(cmd, "help")) {
      uartputs("Commands: help ls cat write mkdir rm stat ps pipe disk tlb uname ticks halt\r\n");
    } else if (str_eq(cmd, "ls")) {
      fs_ls("/");
    } else if (starts_with(cmd, "cat ")) {
      int rc = fs_cat(&cmd[4]);
      if (rc == -2) uartputs("cat: is a directory\r\n");
      else if (rc < 0) uartputs("cat: not found\r\n");
    } else if (starts_with(cmd, "write ")) {
      split_first_arg(&cmd[6], arg1, rest);
      if (arg1[0] == 0) {
        uartputs("write: missing filename\r\n");
      } else if (fs_write_file(arg1, rest, 0) >= 0) {
        uartputs("wrote ");
        uartputs(arg1);
        uartputs("\r\n");
      } else {
        uartputs("write: failed\r\n");
      }
    } else if (starts_with(cmd, "mkdir ")) {
      if (cmd[6] == 0) uartputs("mkdir: missing name\r\n");
      else if (fs_write_file(&cmd[6], "", 1) >= 0) uartputs("mkdir ok\r\n");
      else uartputs("mkdir: failed\r\n");
    } else if (starts_with(cmd, "rm ")) {
      if (fs_rm(&cmd[3]) == 0) uartputs("removed\r\n");
      else uartputs("rm: not found\r\n");
    } else if (starts_with(cmd, "stat ")) {
      if (fs_stat(&cmd[5]) < 0) uartputs("stat: not found\r\n");
    } else if (str_eq(cmd, "ps")) {
      procdump();
    } else if (str_eq(cmd, "pipe")) {
      pipe_selftest();
    } else if (str_eq(cmd, "disk")) {
      bio_print_stats();
      uartputs("fs blocks used: ");
      uartputint(fs_get_block_count());
      uartputs("\r\n");
    } else if (str_eq(cmd, "tlb")) {
      uartputs(tlb_verify_kuseg() ? "TLB kuseg verified (ASID=1)\r\n" : "TLB failed\r\n");
    } else if (str_eq(cmd, "uname")) {
      uartputs("xv6-MIPS32 webMARS System Mode\r\n");
    } else if (str_eq(cmd, "ticks")) {
      uartputs("ticks: ");
      uartputint(xv6_get_ticks());
      uartputs(", count: ");
      uartputhex(cpu_read_count());
      uartputs("\r\n");
    } else if (str_eq(cmd, "halt")) {
      uartputs("xv6 halted.\r\n");
      cpu_halt();
    } else {
      uartputs("unknown command: ");
      uartputs(cmd);
      uartputs("\r\n");
    }
  }
  return 0;
}
