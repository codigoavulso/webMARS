// RT-Thread IPC primitives: mailboxes and mutexes (ipc.c)
// Uses bounded circular pools protected by critical sections
// Supports multi-thread publisher/subscriber telemetry in FinSH
// Exposes live mailbox statistics via list_mailbox
#include "include/rtthread.h"

static struct rt_mailbox mbs[RT_MAX_MB];

void rt_ipc_init(void) {
  int i = 0;
  while (i < RT_MAX_MB) {
    mbs[i].used = 0;
    mbs[i].head = 0;
    mbs[i].tail = 0;
    mbs[i].entry = 0;
    mbs[i].sent = 0;
    mbs[i].recv = 0;
    i = i + 1;
  }
}

int rt_mb_create(void) {
  int i = 0;
  while (i < RT_MAX_MB) {
    if (!mbs[i].used) {
      mbs[i].used = 1;
      mbs[i].head = 0;
      mbs[i].tail = 0;
      mbs[i].entry = 0;
      mbs[i].sent = 0;
      mbs[i].recv = 0;
      return i;
    }
    i = i + 1;
  }
  return RT_ERROR;
}

int rt_mb_send(int mb, int val) {
  if (mb < 0 || mb >= RT_MAX_MB || !mbs[mb].used) return RT_ERROR;
  rt_hw_irq_disable();
  if (mbs[mb].entry >= RT_MB_DEPTH) {
    rt_hw_irq_enable();
    return RT_ERROR;
  }
  mbs[mb].msg_pool[mbs[mb].tail] = val;
  mbs[mb].tail = (mbs[mb].tail + 1) % RT_MB_DEPTH;
  mbs[mb].entry = mbs[mb].entry + 1;
  mbs[mb].sent = mbs[mb].sent + 1;
  rt_hw_irq_enable();
  return RT_EOK;
}

int rt_mb_recv(int mb, int *out) {
  if (mb < 0 || mb >= RT_MAX_MB || !mbs[mb].used) return RT_ERROR;
  rt_hw_irq_disable();
  if (mbs[mb].entry <= 0) {
    rt_hw_irq_enable();
    return RT_ERROR;
  }
  int v = mbs[mb].msg_pool[mbs[mb].head];
  mbs[mb].head = (mbs[mb].head + 1) % RT_MB_DEPTH;
  mbs[mb].entry = mbs[mb].entry - 1;
  mbs[mb].recv = mbs[mb].recv + 1;
  rt_hw_irq_enable();
  if (out != 0) *out = v;
  return RT_EOK;
}

void rt_mb_list(void) {
  int i = 0;
  rt_puts("MB  ENTRY  MAX  SENT  RECV\r\n");
  while (i < RT_MAX_MB) {
    if (mbs[i].used) {
      rt_putint(i);
      rt_puts("   ");
      rt_putint(mbs[i].entry);
      rt_puts("      ");
      rt_putint(RT_MB_DEPTH);
      rt_puts("   ");
      rt_putint(mbs[i].sent);
      rt_puts("     ");
      rt_putint(mbs[i].recv);
      rt_puts("\r\n");
    }
    i = i + 1;
  }
}

void rt_mutex_init(struct rt_mutex *m) {
  m->value = 1;
  m->owner = -1;
  m->hold = 0;
  m->locks = 0;
}

int rt_mutex_take(struct rt_mutex *m) {
  rt_hw_irq_disable();
  if (m->value > 0) {
    m->value = 0;
    m->owner = rt_thread_self_id();
    m->hold = 1;
    m->locks = m->locks + 1;
    rt_hw_irq_enable();
    return RT_EOK;
  }
  rt_hw_irq_enable();
  return RT_ERROR;
}

void rt_mutex_release(struct rt_mutex *m) {
  rt_hw_irq_disable();
  if (m->owner == -1 || m->owner == rt_thread_self_id()) {
    m->value = 1;
    m->owner = -1;
    m->hold = 0;
  }
  rt_hw_irq_enable();
}
