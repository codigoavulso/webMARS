// Fuzix MIPS32 public kernel definitions and subsystem API
// Models Fuzix superblock (0x1d1f), dinode, ptab, and buffer cache
// Uses webMARS UART 16550 (0xffff0200) and Block Disk DMA (0xffff0300)
// Configured from Kconfig/defconfig via generated autoconf.h
#include "autoconf.h"

#define UART_BASE      0xffff0200
#define DISK_BASE      0xffff0300

#define FUZIX_MAGIC    0x1d1f
#define BLKSIZE        512
#define FZ_NPROC       8
#define FZ_NINODE      16
#define FZ_NBUF        4
#define FZ_SB_LBA      0
#define FZ_INODE_LBA   1
#define FZ_DATA_LBA    3

#define P_EMPTY        0
#define P_READY        1
#define P_RUNNING      2
#define P_ZOMBIE       3

#define IT_FREE        0
#define IT_FILE        1
#define IT_DIR         2

struct fz_inode {
  int kind;
  int size;
  int blk;
  int uid;
  int mode;
  int pad0;
  char name[16];
};

struct fz_proc {
  int status;
  int pid;
  int ppid;
  int uid;
  int brk_bytes;
  int ticks;
  char name[16];
};

struct fz_buf {
  int valid;
  int dirty;
  int lba;
  char data[512];
};

// crt0.s
int fz_read_prid(void);
int fz_read_count(void);
void fz_arm_timer(int delta);
void fz_enable_irq(void);
void fz_disable_irq(void);
void fz_halt(void);

// blk.c
void blk_init(void);
int blk_identify(char *magic_out, int *sec_out, int *cap_out);
struct fz_buf *blk_read(int lba);
void blk_write(struct fz_buf *b);
void blk_sync(void);
void blk_stats(void);

// filesys.c
int fz_mount_root(void);
void fz_ls(void);
int fz_cat(char *name);
int fz_write_file(char *name, char *text, int kind);
int fz_rm(char *name);

// process.c
void fz_proc_init(void);
int fz_newproc(char *name, int ppid, int uid);
int fz_brk(int pid, int bytes);
void fz_tick(void);
int fz_get_ticks(void);
void fz_ps(void);

// main.c console helpers
void fz_putc(int c);
void fz_puts(char *s);
void fz_putint(int n);
void fz_puthex(int v);
