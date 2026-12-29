// Apache NuttX task scheduler, POSIX semaphores, and message queues
// Tracks TCB entries, tick accounting, semaphore wait/post counts
// Implements bounded circular message queues (mq_send/mq_receive)
// Exposes task listing used by the NSH 'ps' built-in command
#include "include/nuttx.h"

static struct NxTask tasks[NX_MAX_TASKS];
static struct NxMq mqs[NX_MAX_MQ];
static int next_pid = 1;
static int nx_ticks = 0;

static void copy_tname(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void nxsched_init(void) {
  int i = 0;
  while (i < NX_MAX_TASKS) {
    tasks[i].used = 0;
    tasks[i].pid = 0;
    tasks[i].prio = 0;
    tasks[i].state = TSTATE_UNUSED;
    tasks[i].ticks_used = 0;
    tasks[i].name[0] = 0;
    i = i + 1;
  }
  next_pid = 0;
  nx_ticks = 0;
}

int task_create(char *name, int prio) {
  int i = 0;
  while (i < NX_MAX_TASKS) {
    if (!tasks[i].used) {
      tasks[i].used = 1;
      tasks[i].pid = next_pid;
      next_pid = next_pid + 1;
      tasks[i].prio = prio;
      tasks[i].state = (i == 1) ? TSTATE_RUNNING : TSTATE_READY;
      tasks[i].ticks_used = 0;
      copy_tname(tasks[i].name, name);
      return tasks[i].pid;
    }
    i = i + 1;
  }
  return -1;
}

void nxsched_process_timer(void) {
  nx_ticks = nx_ticks + 1;
  if (tasks[1].used) tasks[1].ticks_used = tasks[1].ticks_used + 1;
}

int nxsched_get_ticks(void) {
  return nx_ticks;
}

void nxsched_print_tasks(void) {
  int i = 0;
  nsh_puts("PID  PRI  STATE     TICKS  NAME\r\n");
  while (i < NX_MAX_TASKS) {
    if (tasks[i].used) {
      nsh_putint(tasks[i].pid);
      nsh_puts("    ");
      nsh_putint(tasks[i].prio);
      nsh_puts("    ");
      nsh_puts(tasks[i].state == TSTATE_RUNNING ? "RUNNING  " : "READY    ");
      nsh_puts(" ");
      nsh_putint(tasks[i].ticks_used);
      nsh_puts("      ");
      nsh_puts(tasks[i].name);
      nsh_puts("\r\n");
    }
    i = i + 1;
  }
}

void nxsem_init(struct NxSem *sem, int initial) {
  sem->value = initial;
  sem->waits = 0;
  sem->posts = 0;
}

int nxsem_wait(struct NxSem *sem) {
  up_irq_disable();
  if (sem->value > 0) {
    sem->value = sem->value - 1;
    sem->waits = sem->waits + 1;
    up_irq_enable();
    return 0;
  }
  up_irq_enable();
  return -1;
}

int nxsem_post(struct NxSem *sem) {
  up_irq_disable();
  sem->value = sem->value + 1;
  sem->posts = sem->posts + 1;
  up_irq_enable();
  return 0;
}

void mq_init_all(void) {
  int i = 0;
  while (i < NX_MAX_MQ) {
    mqs[i].used = 0;
    mqs[i].head = 0;
    mqs[i].tail = 0;
    mqs[i].count = 0;
    mqs[i].sent = 0;
    mqs[i].recv = 0;
    i = i + 1;
  }
}

int mq_open_slot(void) {
  int i = 0;
  while (i < NX_MAX_MQ) {
    if (!mqs[i].used) {
      mqs[i].used = 1;
      mqs[i].head = 0;
      mqs[i].tail = 0;
      mqs[i].count = 0;
      mqs[i].sent = 0;
      mqs[i].recv = 0;
      return i;
    }
    i = i + 1;
  }
  return -1;
}

int mq_send_int(int mqd, int val) {
  if (mqd < 0 || mqd >= NX_MAX_MQ || !mqs[mqd].used) return -1;
  if (mqs[mqd].count >= NX_MQ_DEPTH) return -1;
  mqs[mqd].data[mqs[mqd].tail] = val;
  mqs[mqd].tail = (mqs[mqd].tail + 1) % NX_MQ_DEPTH;
  mqs[mqd].count = mqs[mqd].count + 1;
  mqs[mqd].sent = mqs[mqd].sent + 1;
  return 0;
}

int mq_recv_int(int mqd, int *out) {
  if (mqd < 0 || mqd >= NX_MAX_MQ || !mqs[mqd].used) return -1;
  if (mqs[mqd].count <= 0) return -1;
  int v = mqs[mqd].data[mqs[mqd].head];
  mqs[mqd].head = (mqs[mqd].head + 1) % NX_MQ_DEPTH;
  mqs[mqd].count = mqs[mqd].count - 1;
  mqs[mqd].recv = mqs[mqd].recv + 1;
  if (out != 0) *out = v;
  return 0;
}
