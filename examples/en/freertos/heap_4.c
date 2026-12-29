// FreeRTOS heap_4 coalescing dynamic memory allocator
// Manages a contiguous 16 KiB arena in kseg0 kernel memory
// Splits oversized free blocks and coalesces adjacent freed blocks
// Tracks current free bytes, minimum ever free bytes, and allocations
#include "include/FreeRTOS.h"

#define HEAP_WORDS 4096
#define HDR_WORDS  2

static int heap_arena[HEAP_WORDS];
static int heap_free_bytes = 0;
static int heap_min_ever = 0;
static int heap_alloc_count = 0;

void vPortHeapInit(void) {
  // Block header: [0] = payload size in words, [1] = 0 (free) / 1 (used)
  heap_arena[0] = HEAP_WORDS - HDR_WORDS;
  heap_arena[1] = 0;
  heap_free_bytes = (HEAP_WORDS - HDR_WORDS) * 4;
  heap_min_ever = heap_free_bytes;
  heap_alloc_count = 0;
}

static void heap_coalesce(void) {
  int idx = 0;
  while (idx < HEAP_WORDS) {
    int sz = heap_arena[idx];
    int used = heap_arena[idx + 1];
    int next = idx + HDR_WORDS + sz;
    if (used == 0 && next < HEAP_WORDS && heap_arena[next + 1] == 0) {
      heap_arena[idx] = sz + HDR_WORDS + heap_arena[next];
      heap_free_bytes = heap_free_bytes + HDR_WORDS * 4;
      continue;
    }
    idx = next;
  }
}

int pvPortMalloc(int size_bytes) {
  if (size_bytes <= 0) return 0;
  int need_words = (size_bytes + 3) / 4;
  int idx = 0;
  port_enter_critical();
  while (idx < HEAP_WORDS) {
    int sz = heap_arena[idx];
    int used = heap_arena[idx + 1];
    if (used == 0 && sz >= need_words) {
      if (sz >= need_words + HDR_WORDS + 2) {
        int rem = sz - need_words - HDR_WORDS;
        int split = idx + HDR_WORDS + need_words;
        heap_arena[split] = rem;
        heap_arena[split + 1] = 0;
        heap_arena[idx] = need_words;
        heap_free_bytes = heap_free_bytes - (need_words + HDR_WORDS) * 4;
      } else {
        heap_free_bytes = heap_free_bytes - sz * 4;
      }
      heap_arena[idx + 1] = 1;
      heap_alloc_count = heap_alloc_count + 1;
      if (heap_free_bytes < heap_min_ever) heap_min_ever = heap_free_bytes;
      int addr = (int)(&heap_arena[idx + HDR_WORDS]);
      port_exit_critical();
      return addr;
    }
    idx = idx + HDR_WORDS + sz;
  }
  port_exit_critical();
  return 0;
}

void vPortFree(int ptr) {
  if (ptr == 0) return;
  int base = (int)(&heap_arena[0]);
  int off_bytes = ptr - base;
  if (off_bytes < HDR_WORDS * 4 || (off_bytes & 3) != 0) return;
  int hdr_idx = (off_bytes / 4) - HDR_WORDS;
  if (hdr_idx < 0 || hdr_idx >= HEAP_WORDS - HDR_WORDS) return;
  port_enter_critical();
  if (heap_arena[hdr_idx + 1] == 1) {
    heap_arena[hdr_idx + 1] = 0;
    heap_free_bytes = heap_free_bytes + heap_arena[hdr_idx] * 4;
    heap_coalesce();
  }
  port_exit_critical();
}

int xPortGetFreeHeapSize(void) {
  return heap_free_bytes;
}

int xPortGetMinimumEverFreeHeapSize(void) {
  return heap_min_ever;
}

int xPortGetHeapAllocCount(void) {
  return heap_alloc_count;
}
