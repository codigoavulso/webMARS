// RT-Thread small-memory coalescing heap manager (mem.c)
// Splits free blocks and coalesces adjacent free chunks on rt_free
// Guards mutations with nested critical sections via context_mips.s
// Reports exact free and total bytes for the FinSH 'free' command
#include "include/rtthread.h"

#define RT_HEAP_WORDS 4096
#define RT_HDR_WORDS  2

static int rt_heap[RT_HEAP_WORDS];
static int rt_free_b = 0;

void rt_system_heap_init(void) {
  rt_heap[0] = RT_HEAP_WORDS - RT_HDR_WORDS;
  rt_heap[1] = 0;
  rt_free_b = (RT_HEAP_WORDS - RT_HDR_WORDS) * 4;
}

static void rt_heap_coalesce(void) {
  int i = 0;
  while (i < RT_HEAP_WORDS) {
    int sz = rt_heap[i];
    int used = rt_heap[i + 1];
    int next = i + RT_HDR_WORDS + sz;
    if (used == 0 && next < RT_HEAP_WORDS && rt_heap[next + 1] == 0) {
      rt_heap[i] = sz + RT_HDR_WORDS + rt_heap[next];
      rt_free_b = rt_free_b + RT_HDR_WORDS * 4;
      continue;
    }
    i = next;
  }
}

int rt_malloc(int size) {
  if (size <= 0) return 0;
  int need = (size + 3) / 4;
  int i = 0;
  rt_hw_irq_disable();
  while (i < RT_HEAP_WORDS) {
    int sz = rt_heap[i];
    int used = rt_heap[i + 1];
    if (used == 0 && sz >= need) {
      if (sz >= need + RT_HDR_WORDS + 2) {
        int split = i + RT_HDR_WORDS + need;
        rt_heap[split] = sz - need - RT_HDR_WORDS;
        rt_heap[split + 1] = 0;
        rt_heap[i] = need;
        rt_free_b = rt_free_b - (need + RT_HDR_WORDS) * 4;
      } else {
        rt_free_b = rt_free_b - sz * 4;
      }
      rt_heap[i + 1] = 1;
      int addr = (int)(&rt_heap[i + RT_HDR_WORDS]);
      rt_hw_irq_enable();
      return addr;
    }
    i = i + RT_HDR_WORDS + sz;
  }
  rt_hw_irq_enable();
  return 0;
}

void rt_free(int ptr) {
  if (ptr == 0) return;
  int off = ptr - (int)(&rt_heap[0]);
  if (off < RT_HDR_WORDS * 4 || (off & 3) != 0) return;
  int hdr = (off / 4) - RT_HDR_WORDS;
  if (hdr < 0 || hdr >= RT_HEAP_WORDS - RT_HDR_WORDS) return;
  rt_hw_irq_disable();
  if (rt_heap[hdr + 1] == 1) {
    rt_heap[hdr + 1] = 0;
    rt_free_b = rt_free_b + rt_heap[hdr] * 4;
    rt_heap_coalesce();
  }
  rt_hw_irq_enable();
}

int rt_heap_free_bytes(void) {
  return rt_free_b;
}

int rt_heap_total_bytes(void) {
  return (RT_HEAP_WORDS - RT_HDR_WORDS) * 4;
}
