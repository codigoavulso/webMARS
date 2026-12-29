// RT-Thread MIPS32 public RTOS kernel definitions
// Models rt_thread, rt_mutex, rt_mailbox, and small-memory heap
// Context switch frame is managed in context_mips.s over kseg0 stacks
// Configured via Kconfig/defconfig into autoconf.h
#include "autoconf.h"

#define UART_BASE         0xffff0200
#define RT_MAX_THREADS    8
#define RT_MAX_PRIORITY   8
#define RT_MAX_MB         4
#define RT_MB_DEPTH       16

#define RT_EOK            0
#define RT_ERROR         -1

#define RT_THREAD_INIT    0
#define RT_THREAD_READY   1
#define RT_THREAD_RUNNING 2
#define RT_THREAD_SUSPEND 3

struct rt_thread {
  int used;
  int sp;
  int priority;
  int stat;
  int remaining_tick;
  int switch_cnt;
  int stack_size;
  char name[16];
};

struct rt_mailbox {
  int used;
  int head;
  int tail;
  int entry;
  int sent;
  int recv;
  int msg_pool[16];
};

struct rt_mutex {
  int value;
  int owner;
  int hold;
  int locks;
};

// context_mips.s
int rt_hw_init_stack(int stack_top, int entry_fn, int param);
void rt_hw_start_first(int first_sp);
void rt_hw_arm_timer(int delta);
void rt_hw_yield(void);
void rt_hw_irq_disable(void);
void rt_hw_irq_enable(void);
int rt_hw_read_count(void);
int rt_hw_read_prid(void);
void rt_hw_halt(void);

// mem.c
void rt_system_heap_init(void);
int rt_malloc(int size);
void rt_free(int ptr);
int rt_heap_free_bytes(void);
int rt_heap_total_bytes(void);

// ipc.c
void rt_ipc_init(void);
int rt_mb_create(void);
int rt_mb_send(int mb, int val);
int rt_mb_recv(int mb, int *out);
void rt_mb_list(void);
void rt_mutex_init(struct rt_mutex *m);
int rt_mutex_take(struct rt_mutex *m);
void rt_mutex_release(struct rt_mutex *m);

// thread.c
void rt_system_scheduler_init(void);
int rt_thread_create(char *name, int entry_fn, int param, int stack_words, int prio);
int rt_tick_increase(void);
int rt_schedule(int current_sp);
void rt_system_scheduler_start(void);
void rt_thread_delay(int ticks);
int rt_thread_self_id(void);
int rt_tick_get(void);
int rt_switch_total(void);
void list_thread(void);

// finsh.c console helpers
void rt_putc(int c);
void rt_puts(char *s);
void rt_putint(int n);
void rt_puthex(int v);
