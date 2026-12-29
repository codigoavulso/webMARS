// Linux 0.01 MIPS32 kernel definitions and subsystem API
// Clean-room educational port of Linux 0.01 architecture to MIPS32
// Models task_struct, buffer_head, Minix v1 (0x137F), and jiffies
// Targets webMARS UART 16550, COP0 timer, TLB, and Block Disk DMA
#include "autoconf.h"

#define UART_BASE      0xffff0200
#define DISK_BASE      0xffff0300

#define MINIX_MAGIC    0x137F
#define BLOCK_SIZE     512
#define NR_TASKS       8
#define NR_BUFFERS     4
#define NR_INODES      16
#define MX_SB_LBA      0
#define MX_INODE_LBA   1
#define MX_DATA_LBA    3

#define TASK_EMPTY     0
#define TASK_RUNNING   1
#define TASK_RUNNABLE  2
#define TASK_ZOMBIE    3

#define MX_FREE        0
#define MX_FILE        1
#define MX_DIR         2

struct buffer_head {
  int b_uptodate;
  int b_dirt;
  int b_blocknr;
  char b_data[512];
};

struct m_inode {
  int i_mode;
  int i_size;
  int i_zone0;
  int i_uid;
  int i_nlinks;
  int i_pad;
  char i_name[16];
};

struct task_struct {
  int state;
  int pid;
  int ppid;
  int counter;
  int priority;
  int asid;
  char comm[16];
};

// boot.s
int sys_read_prid(void);
int sys_read_count(void);
void sys_arm_timer(int delta);
void sys_sti(void);
void sys_cli(void);
void sys_halt(void);
void tlb_set_entry(int idx, int hi, int lo0, int lo1);
int tlb_probe_entry(int hi);

// buffer.c
void buffer_init(void);
int hd_identify(char *magic_out, int *sec_out, int *cap_out);
struct buffer_head *bread(int block);
void bwrite(struct buffer_head *bh);
void sync_dev(void);
void buffer_stats(void);

// minix_fs.c
int mount_root(void);
void minix_ls(void);
int minix_cat(char *name);
int minix_write(char *name, char *text, int mode);
int minix_rm(char *name);

// sched.c
void sched_init(void);
int sys_fork(char *comm, int ppid);
void do_timer(void);
int get_jiffies(void);
void show_state(void);
int paging_init(void);

// main.c console helpers
void printk_c(int c);
void printk(char *s);
void printk_int(int n);
void printk_hex(int v);
