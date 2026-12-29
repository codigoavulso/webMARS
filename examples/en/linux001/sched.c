// Linux 0.01 task_struct scheduler and TLB paging verifier (sched.c)
// Tracks jiffies updated by COP0 Count/Compare timer interrupts
// Models task 0 (swapper), init (PID 1), sh (PID 2), and sys_fork
// Maps kuseg VA 0x00400000 to PA 0x00500000 using MIPS32 tlbwi
#include "include/linux.h"

static struct task_struct task[NR_TASKS];
static int last_pid = 0;
static int jiffies = 0;

static void copy_comm(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) { dst[i] = src[i]; i = i + 1; }
  dst[i] = 0;
}

void sched_init(void) {
  int i = 0;
  while (i < NR_TASKS) {
    task[i].state = TASK_EMPTY;
    task[i].pid = -1;
    task[i].ppid = 0;
    task[i].counter = 0;
    task[i].priority = 15;
    task[i].asid = 0;
    task[i].comm[0] = 0;
    i = i + 1;
  }
  task[0].state = TASK_RUNNABLE;
  task[0].pid = 0;
  task[0].ppid = 0;
  task[0].counter = 15;
  task[0].asid = 0;
  copy_comm(task[0].comm, "swapper");
  last_pid = 0;
  jiffies = 0;
}

int sys_fork(char *comm, int ppid) {
  int i = 1;
  while (i < NR_TASKS) {
    if (task[i].state == TASK_EMPTY) {
      last_pid = last_pid + 1;
      task[i].state = (i == 2) ? TASK_RUNNING : TASK_RUNNABLE;
      task[i].pid = last_pid;
      task[i].ppid = ppid;
      task[i].counter = 15;
      task[i].priority = 15;
      task[i].asid = i;
      copy_comm(task[i].comm, comm);
      return task[i].pid;
    }
    i = i + 1;
  }
  return -1;
}

void do_timer(void) {
  jiffies = jiffies + 1;
  if (task[2].state == TASK_RUNNING) {
    task[2].counter = task[2].counter - 1;
    if (task[2].counter <= 0) task[2].counter = task[2].priority;
  }
}

int get_jiffies(void) { return jiffies; }

void show_state(void) {
  int i = 0;
  printk("PID  PPID  ASID  CTR  STATE     COMM\r\n");
  while (i < NR_TASKS) {
    if (task[i].state != TASK_EMPTY) {
      printk_int(task[i].pid);
      printk("    ");
      printk_int(task[i].ppid);
      printk("     ");
      printk_int(task[i].asid);
      printk("     ");
      printk_int(task[i].counter);
      printk("    ");
      printk(task[i].state == TASK_RUNNING ? "RUNNING  " : "RUNNABLE ");
      printk(" ");
      printk(task[i].comm);
      printk("\r\n");
    }
    i = i + 1;
  }
}

int paging_init(void) {
  tlb_set_entry(0, 0x00400001, 0x00014006, 0x00000000);
  int idx = tlb_probe_entry(0x00400001);
  int va = 0x00400040;
  int mark = 0x4c4e5831;
  int got = 0;
  __asm__ volatile ("sw %0, 0(%1)" : : "r"(mark), "r"(va));
  __asm__ volatile ("lw %0, 0(%1)" : "=r"(got) : "r"(va));
  return (idx == 0 && got == mark) ? 1 : 0;
}
