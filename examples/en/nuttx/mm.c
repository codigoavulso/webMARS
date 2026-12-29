// Apache NuttX kernel memory manager (kmm) coalescing allocator
// Manages a 16 KiB heap region inside kseg0 kernel data
// Splits free blocks on allocation and merges neighbors on free
// Exposes live free, total, and allocation statistics for 'free'
#include "include/nuttx.h"

#define KMM_WORDS 4096
#define KMM_HDR   2

static int kmm_arena[KMM_WORDS];
static int kmm_free_b = 0;
static int kmm_allocs = 0;

void kmm_initialize(void) {
  kmm_arena[0] = KMM_WORDS - KMM_HDR;
  kmm_arena[1] = 0;
  kmm_free_b = (KMM_WORDS - KMM_HDR) * 4;
  kmm_allocs = 0;
}

static void kmm_coalesce(void) {
  int i = 0;
  while (i < KMM_WORDS) {
    int sz = kmm_arena[i];
    int used = kmm_arena[i + 1];
    int next = i + KMM_HDR + sz;
    if (used == 0 && next < KMM_WORDS && kmm_arena[next + 1] == 0) {
      kmm_arena[i] = sz + KMM_HDR + kmm_arena[next];
      kmm_free_b = kmm_free_b + KMM_HDR * 4;
      continue;
    }
    i = next;
  }
}

int kmm_malloc(int size) {
  if (size <= 0) return 0;
  int need = (size + 3) / 4;
  int i = 0;
  while (i < KMM_WORDS) {
    int sz = kmm_arena[i];
    int used = kmm_arena[i + 1];
    if (used == 0 && sz >= need) {
      if (sz >= need + KMM_HDR + 2) {
        int split = i + KMM_HDR + need;
        kmm_arena[split] = sz - need - KMM_HDR;
        kmm_arena[split + 1] = 0;
        kmm_arena[i] = need;
        kmm_free_b = kmm_free_b - (need + KMM_HDR) * 4;
      } else {
        kmm_free_b = kmm_free_b - sz * 4;
      }
      kmm_arena[i + 1] = 1;
      kmm_allocs = kmm_allocs + 1;
      return (int)(&kmm_arena[i + KMM_HDR]);
    }
    i = i + KMM_HDR + sz;
  }
  return 0;
}

void kmm_free(int ptr) {
  if (ptr == 0) return;
  int base = (int)(&kmm_arena[0]);
  int off = ptr - base;
  if (off < KMM_HDR * 4 || (off & 3) != 0) return;
  int hdr = (off / 4) - KMM_HDR;
  if (hdr < 0 || hdr >= KMM_WORDS - KMM_HDR) return;
  if (kmm_arena[hdr + 1] == 1) {
    kmm_arena[hdr + 1] = 0;
    kmm_free_b = kmm_free_b + kmm_arena[hdr] * 4;
    kmm_coalesce();
  }
}

int kmm_free_bytes(void) {
  return kmm_free_b;
}

int kmm_total_bytes(void) {
  return (KMM_WORDS - KMM_HDR) * 4;
}

int kmm_alloc_count(void) {
  return kmm_allocs;
}
