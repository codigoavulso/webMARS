// xv6-MIPS32 Block Disk DMA driver and buffer cache (bio.c)
// Interfaces with webMARS 512-byte DMA controller at 0xffff0300
// Converts kseg0 buffer addresses (0x9000xxxx) to physical DMA (0x1000xxxx)
// Tracks cache hits, DMA sector reads, and DMA sector writes
#include "kernel/xv6.h"

static struct Buf bcache[NBUF];
static int disk_reads = 0;
static int disk_writes = 0;
static int cache_hits = 0;
static int next_evict = 0;
static char id_scratch[512];

static void disk_cmd(int cmd, int lba, int pa, int count) {
  int base = DISK_BASE;
  __asm__ volatile ("sw %0, 0x08(%1)" : : "r"(lba), "r"(base));
  __asm__ volatile ("sw %0, 0x0c(%1)" : : "r"(pa), "r"(base));
  __asm__ volatile ("sw %0, 0x10(%1)" : : "r"(count), "r"(base));
  __asm__ volatile ("sw %0, 0x24(%1)" : : "r"(0), "r"(base));
  __asm__ volatile ("sw %0, 0x04(%1)" : : "r"(cmd), "r"(base));
}

static int kseg0_to_phys(int va) {
  return va & 0x1fffffff;
}

void binit(void) {
  int i = 0;
  while (i < NBUF) {
    bcache[i].valid = 0;
    bcache[i].dirty = 0;
    bcache[i].sector = -1;
    bcache[i].refcnt = 0;
    i = i + 1;
  }
  disk_reads = 0;
  disk_writes = 0;
  cache_hits = 0;
  next_evict = 0;
}

int bdisk_identify(char *magic_out, int *sector_sz_out, int *capacity_out) {
  int pa = kseg0_to_phys((int)(&id_scratch[0]));
  disk_cmd(4, 0, pa, 1);
  int i = 0;
  while (i < 7) {
    magic_out[i] = id_scratch[i];
    i = i + 1;
  }
  magic_out[7] = 0;
  int *words = (int *)(&id_scratch[0]);
  if (sector_sz_out != 0) *sector_sz_out = words[2];
  if (capacity_out != 0) *capacity_out = words[3];
  return 1;
}

struct Buf *bread(int sector) {
  int i = 0;
  while (i < NBUF) {
    if (bcache[i].valid && bcache[i].sector == sector) {
      bcache[i].refcnt = bcache[i].refcnt + 1;
      cache_hits = cache_hits + 1;
      return &bcache[i];
    }
    i = i + 1;
  }
  int slot = next_evict;
  int tries = 0;
  while (tries < NBUF && bcache[slot].valid && bcache[slot].refcnt > 0) {
    slot = (slot + 1) % NBUF;
    tries = tries + 1;
  }
  next_evict = (slot + 1) % NBUF;
  if (bcache[slot].valid && bcache[slot].dirty) {
    bwrite(&bcache[slot]);
  }
  int pa = kseg0_to_phys((int)(&bcache[slot].data[0]));
  disk_cmd(1, sector, pa, 1);
  disk_reads = disk_reads + 1;
  bcache[slot].valid = 1;
  bcache[slot].dirty = 0;
  bcache[slot].sector = sector;
  bcache[slot].refcnt = 1;
  return &bcache[slot];
}

void bwrite(struct Buf *b) {
  if (b == 0) return;
  int pa = kseg0_to_phys((int)(&b->data[0]));
  disk_cmd(2, b->sector, pa, 1);
  disk_writes = disk_writes + 1;
  b->dirty = 0;
}

void brelse(struct Buf *b) {
  if (b != 0 && b->refcnt > 0) {
    b->refcnt = b->refcnt - 1;
  }
}

void bio_print_stats(void) {
  uartputs("bcache DMA reads: ");
  uartputint(disk_reads);
  uartputs(", writes: ");
  uartputint(disk_writes);
  uartputs(", hits: ");
  uartputint(cache_hits);
  uartputs("\r\n");
}
