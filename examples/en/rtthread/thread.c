// RT-Thread priority preemptive thread scheduler (thread.c)
// Uses round-robin selection within the lowest numeric priority value
// Allocates thread stacks dynamically from the RT-Thread heap
// Updates wake timers and context switch statistics on every COP0 tick
#include "include/rtthread.h"

static struct rt_thread threads[RT_MAX_THREADS];
static int current_tid = -1;
static int rt_tick = 0;
static int rt_switches = 0;

static void copy_name(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void rt_system_scheduler_init(void) {
  int i = 0;
  while (i < RT_MAX_THREADS) {
    threads[i].used = 0;
    threads[i].sp = 0;
    threads[i].priority = RT_MAX_PRIORITY - 1;
    threads[i].stat = RT_THREAD_INIT;
    threads[i].remaining_tick = 0;
    threads[i].switch_cnt = 0;
    threads[i].stack_size = 0;
    threads[i].name[0] = 0;
    i = i + 1;
  }
  current_tid = -1;
  rt_tick = 0;
  rt_switches = 0;
}

int rt_thread_create(char *name, int entry_fn, int param, int stack_words, int prio) {
  int i = 0;
  while (i < RT_MAX_THREADS) {
    if (!threads[i].used) {
      int mem = rt_malloc(stack_words * 4);
      if (mem == 0) return RT_ERROR;
      int top = (mem + stack_words * 4) & 0xfffffff8;
      threads[i].used = 1;
      threads[i].sp = rt_hw_init_stack(top, entry_fn, param);
      threads[i].priority = prio;
      threads[i].stat = RT_THREAD_READY;
      threads[i].remaining_tick = 0;
      threads[i].switch_cnt = 0;
      threads[i].stack_size = stack_words * 4;
      copy_name(threads[i].name, name);
      return i;
    }
    i = i + 1;
  }
  return RT_ERROR;
}

static int pick_thread(void) {
  int best_prio = 999;
  int best_id = -1;
  int start = (current_tid + 1) % RT_MAX_THREADS;
  int n = 0;
  while (n < RT_MAX_THREADS) {
    int idx = (start + n) % RT_MAX_THREADS;
    if (threads[idx].used && (threads[idx].stat == RT_THREAD_READY || threads[idx].stat == RT_THREAD_RUNNING)) {
      if (threads[idx].priority < best_prio) {
        best_prio = threads[idx].priority;
        best_id = idx;
      }
    }
    n = n + 1;
  }
  return best_id;
}

int rt_tick_increase(void) {
  rt_tick = rt_tick + 1;
  int i = 0;
  while (i < RT_MAX_THREADS) {
    if (threads[i].used && threads[i].stat == RT_THREAD_SUSPEND) {
      if (threads[i].remaining_tick > 0) threads[i].remaining_tick = threads[i].remaining_tick - 1;
      if (threads[i].remaining_tick <= 0) threads[i].stat = RT_THREAD_READY;
    }
    i = i + 1;
  }
  return rt_tick;
}

int rt_schedule(int current_sp) {
  if (current_tid >= 0 && current_tid < RT_MAX_THREADS) {
    threads[current_tid].sp = current_sp;
    if (threads[current_tid].stat == RT_THREAD_RUNNING) threads[current_tid].stat = RT_THREAD_READY;
  }
  int next = pick_thread();
  if (next < 0) next = current_tid;
  if (next != current_tid) rt_switches = rt_switches + 1;
  current_tid = next;
  threads[current_tid].stat = RT_THREAD_RUNNING;
  threads[current_tid].switch_cnt = threads[current_tid].switch_cnt + 1;
  return threads[current_tid].sp;
}

void rt_system_scheduler_start(void) {
  int first = pick_thread();
  if (first < 0) return;
  current_tid = first;
  threads[first].stat = RT_THREAD_RUNNING;
  threads[first].switch_cnt = 1;
  rt_hw_start_first(threads[first].sp);
}

void rt_thread_delay(int ticks) {
  rt_hw_irq_disable();
  if (current_tid >= 0) {
    threads[current_tid].remaining_tick = ticks;
    threads[current_tid].stat = RT_THREAD_SUSPEND;
  }
  rt_hw_irq_enable();
  rt_hw_yield();
}

int rt_thread_self_id(void) { return current_tid; }
int rt_tick_get(void) { return rt_tick; }
int rt_switch_total(void) { return rt_switches; }

void list_thread(void) {
  int i = 0;
  rt_puts("thread       pri  status   switches  stack\r\n");
  while (i < RT_MAX_THREADS) {
    if (threads[i].used) {
      rt_puts(threads[i].name);
      int len = 0;
      while (threads[i].name[len] != 0) len = len + 1;
      while (len < 13) { rt_putc(32); len = len + 1; }
      rt_putint(threads[i].priority);
      rt_puts("    ");
      if (threads[i].stat == RT_THREAD_RUNNING) rt_puts("running  ");
      else if (threads[i].stat == RT_THREAD_READY) rt_puts("ready    ");
      else rt_puts("suspend  ");
      rt_putint(threads[i].switch_cnt);
      rt_puts("         ");
      rt_putint(threads[i].stack_size);
      rt_puts("B\r\n");
    }
    i = i + 1;
  }
}
