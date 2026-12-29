// xv6-MIPS32 kernel types, constants, and subsystem interfaces
// Faithfully models xv6 superblock, inode, dirent, bcache, proc, and pipe
// Uses webMARS Block Disk DMA (0xffff0300) for persistent Unix storage
// Uses MIPS32 TLB (tlbwi) for per-ASID kuseg address translation
#include "autoconf.h"

#define UART_BASE      0xffff0200
#define PIC_BASE       0xffff0100
#define DISK_BASE      0xffff0300

#define BSIZE          512
#define NBUF           4
#define NPROC          8
#define NINODE         16
#define NDIRECT        4
#define FSMAGIC        0x10203040
#define FS_SB_LBA      0
#define FS_BITMAP_LBA  1
#define FS_INODE_LBA   2
#define FS_DATA_START  4
#define FS_MAX_BLOCKS  64

#define T_UNUSED       0
#define T_FILE         1
#define T_DIR          2

#define PROC_UNUSED    0
#define PROC_SLEEPING  1
#define PROC_RUNNABLE  2
#define PROC_RUNNING   3
#define PROC_ZOMBIE    4

#define PIPE_SIZE      64

struct Superblock {
  int magic;
  int size;
  int nblocks;
  int ninodes;
  int inodestart;
  int bmapstart;
  int datastart;
};

struct Inode {
  int type;
  int size;
  int nlink;
  int asid_hint;
  int addrs[4];
  char name[16];
};

struct Buf {
  int valid;
  int dirty;
  int sector;
  int refcnt;
  char data[512];
};

struct Proc {
  int state;
  int pid;
  int ppid;
  int asid;
  int killed;
  int exit_code;
  char name[16];
};

struct Pipe {
  int active;
  int nread;
  int nwrite;
  char data[64];
};

// entry.s helpers
int cpu_read_prid(void);
int cpu_read_count(void);
void cpu_arm_timer(int delta);
void cpu_enable_irq(void);
void cpu_disable_irq(void);
void cpu_halt(void);
void tlb_write_entry(int index, int hi, int lo0, int lo1);
int tlb_probe_hi(int hi);

// uart.c
void uartputc(int c);
void uartputs(char *s);
void uartputint(int n);
void uartputhex(int v);
int uartgetc_poll(void);
int uartgetc(void);
void uart_readline(char *buf, int max_len);

// bio.c
void binit(void);
int bdisk_identify(char *magic_out, int *sector_sz_out, int *capacity_out);
struct Buf *bread(int sector);
void bwrite(struct Buf *b);
void brelse(struct Buf *b);
void bio_print_stats(void);

// fs.c
int fs_init(void);
void fs_ls(char *path);
int fs_cat(char *name);
int fs_write_file(char *name, char *text, int is_dir);
int fs_rm(char *name);
int fs_stat(char *name);
int fs_get_block_count(void);

// proc.c
void pinit(void);
int kfork(char *name, int parent_pid);
int kexit(int pid, int code);
int kwait(int pid);
int kkill(int pid);
void xv6_tick(void);
int xv6_get_ticks(void);
void procdump(void);
int tlb_verify_kuseg(void);
void pipe_init(void);
int pipe_write(char *src, int n);
int pipe_read(char *dst, int n);
void pipe_selftest(void);
