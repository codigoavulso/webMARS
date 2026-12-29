// Apache NuttX Virtual File System (VFS) and /dev driver registry
// Registers /dev/console, /dev/null, /dev/zero, /dev/timer0, /dev/blk0
// Also mounts /proc/uptime, /proc/meminfo, and /etc/init.d/rcS
// Probes the webMARS 512-byte DMA Block Disk controller for /dev/blk0
#include "include/nuttx.h"

static struct VfsNode nodes[NX_MAX_VFS];
static char id_buf[512];

static int v_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static void v_copy(char *dst, char *src, int max_n) {
  int i = 0;
  while (i < max_n - 1 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void bdisk_probe(char *magic_out, int *sec_out, int *cap_out) {
  int base = DISK_BASE;
  int pa = ((int)(&id_buf[0])) & 0x1fffffff;
  __asm__ volatile ("sw %0, 0x0c(%1)" : : "r"(pa), "r"(base));
  __asm__ volatile ("sw %0, 0x10(%1)" : : "r"(1), "r"(base));
  __asm__ volatile ("sw %0, 0x24(%1)" : : "r"(0), "r"(base));
  __asm__ volatile ("sw %0, 0x04(%1)" : : "r"(4), "r"(base));
  int i = 0;
  while (i < 7) {
    magic_out[i] = id_buf[i];
    i = i + 1;
  }
  magic_out[7] = 0;
  int *words = (int *)(&id_buf[0]);
  if (sec_out != 0) *sec_out = words[2];
  if (cap_out != 0) *cap_out = words[3];
}

void vfs_register(char *path, int kind, int mode, char *content) {
  int i = 0;
  while (i < NX_MAX_VFS) {
    if (!nodes[i].used) {
      nodes[i].used = 1;
      nodes[i].kind = kind;
      nodes[i].mode = mode;
      v_copy(nodes[i].path, path, 24);
      v_copy(nodes[i].content, content, 96);
      return;
    }
    i = i + 1;
  }
}

void vfs_initialize(void) {
  int i = 0;
  while (i < NX_MAX_VFS) {
    nodes[i].used = 0;
    i = i + 1;
  }
  vfs_register("/dev/console", VFS_DEV, 666, "UART 16550 console driver at 0xffff0200\r\n");
  vfs_register("/dev/null", VFS_DEV, 666, "");
  vfs_register("/dev/zero", VFS_DEV, 444, "0");
  vfs_register("/dev/timer0", VFS_DEV, 444, "COP0 Count/Compare periodic timer IRQ\r\n");
  vfs_register("/dev/blk0", VFS_DEV, 660, "WMDSK01 512B DMA block device at 0xffff0300\r\n");
  vfs_register("/etc/init.d/rcS", VFS_FILE, 755, "echo NuttX MIPS32 init complete\r\n");
  vfs_register("/proc/version", VFS_PROC, 444, "Apache NuttX 12.x MIPS32 (webMARS)\r\n");
  vfs_register("/proc/meminfo", VFS_PROC, 444, "kmm heap arena: 16376 B in kseg0\r\n");
}

void vfs_ls(void) {
  int i = 0;
  nsh_puts("TYPE   MODE  PATH\r\n");
  while (i < NX_MAX_VFS) {
    if (nodes[i].used) {
      if (nodes[i].kind == VFS_DEV) nsh_puts("CHR    ");
      else if (nodes[i].kind == VFS_PROC) nsh_puts("PROC   ");
      else nsh_puts("FILE   ");
      nsh_putint(nodes[i].mode);
      nsh_puts("   ");
      nsh_puts(nodes[i].path);
      nsh_puts("\r\n");
    }
    i = i + 1;
  }
}

int vfs_cat(char *path) {
  int i = 0;
  while (i < NX_MAX_VFS) {
    if (nodes[i].used && v_eq(nodes[i].path, path)) {
      char *c = nodes[i].content;
      int len = 0;
      while (c[len] != 0) len = len + 1;
      nsh_puts(c);
      if (len > 0 && c[len - 1] != 10) nsh_puts("\r\n");
      return 0;
    }
    i = i + 1;
  }
  return -1;
}
