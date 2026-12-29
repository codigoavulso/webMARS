// Apache NuttX MIPS32 public kernel and POSIX RTOS interfaces
// Defines VFS nodes, TCBs, POSIX semaphores, message queues, and kmm heap
// Configured from Kconfig-generated autoconf.h at build time
// Targets webMARS System Mode (UART 16550, COP0 timer, Block Disk DMA)
#include "autoconf.h"

#define UART_BASE      0xffff0200
#define PIC_BASE       0xffff0100
#define DISK_BASE      0xffff0300

#define NX_MAX_TASKS   8
#define NX_MAX_VFS     12
#define NX_MAX_MQ      4
#define NX_MQ_DEPTH    8

#define VFS_DEV        1
#define VFS_PROC       2
#define VFS_FILE       3

#define TSTATE_UNUSED  0
#define TSTATE_READY   1
#define TSTATE_RUNNING 2
#define TSTATE_WAIT    3

struct NxTask {
  int used;
  int pid;
  int prio;
  int state;
  int ticks_used;
  char name[16];
};

struct NxSem {
  int value;
  int waits;
  int posts;
};

struct NxMq {
  int used;
  int head;
  int tail;
  int count;
  int sent;
  int recv;
  int data[8];
};

struct VfsNode {
  int used;
  int kind;
  int mode;
  char path[24];
  char content[96];
};

// arch_mips.s helpers
int up_read_prid(void);
int up_read_count(void);
void up_arm_timer(int delta);
void up_irq_enable(void);
void up_irq_disable(void);
void up_poweroff(void);

// mm.c
void kmm_initialize(void);
int kmm_malloc(int size);
void kmm_free(int ptr);
int kmm_free_bytes(void);
int kmm_total_bytes(void);
int kmm_alloc_count(void);

// sched.c
void nxsched_init(void);
int task_create(char *name, int prio);
void nxsched_process_timer(void);
int nxsched_get_ticks(void);
void nxsched_print_tasks(void);
void nxsem_init(struct NxSem *sem, int initial);
int nxsem_wait(struct NxSem *sem);
int nxsem_post(struct NxSem *sem);
void mq_init_all(void);
int mq_open_slot(void);
int mq_send_int(int mqd, int val);
int mq_recv_int(int mqd, int *out);

// vfs.c
void vfs_initialize(void);
void vfs_register(char *path, int kind, int mode, char *content);
void vfs_ls(void);
int vfs_cat(char *path);
void bdisk_probe(char *magic_out, int *sec_out, int *cap_out);

// nsh.c console helpers
void nsh_putc(int c);
void nsh_puts(char *s);
void nsh_putint(int n);
void nsh_puthex(int v);
