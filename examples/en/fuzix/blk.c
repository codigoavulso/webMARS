// Fuzix MIPS32 Block Disk DMA cache driver (blk.c)
// Drives webMARS 512-byte DMA controller at mmioBase + 0x300 (0xffff0300)
// Translates kseg0 buffer pointers (0x9000xxxx) to physical DMA addresses
// Provides blk_read, blk_write, blk_sync, and hit/read/write statistics
#include "include/fuzix.h"

static struct fz_buf bufs[FZ_NBUF];
static int evict_idx = 0;
static int stat_reads = 0;
static int stat_writes = 0;
static int stat_hits = 0;
static char id_page[512];

static void fz_dma_cmd(int cmd, int lba, int pa) {
  int base = DISK_BASE;
  __asm__ volatile ("sw %0, 0x08(%1)" : : "r"(lba), "r"(base));
  __asm__ volatile ("sw %0, 0x0c(%1)" : : "r"(pa), "r"(base));
  __asm__ volatile ("sw %0, 0x10(%1)" : : "r"(1), "r"(base));
  __asm__ volatile ("sw %0, 0x24(%1)" : : "r"(0), "r"(base));
  __asm__ volatile ("sw %0, 0x04(%1)" : : "r"(cmd), "r"(base));
}

void blk_init(void) {
  int i = 0;
  while (i < FZ_NBUF) {
    bufs[i].valid = 0;
    bufs[i].dirty = 0;
    bufs[i].lba = -1;
    i = i + 1;
  }
  evict_idx = 0;
  stat_reads = 0;
  stat_writes = 0;
  stat_hits = 0;
}

int blk_identify(char *magic_out, int *sec_out, int *cap_out) {
  int pa = ((int)(&id_page[0])) & 0x1fffffff;
  fz_dma_cmd(4, 0, pa);
  int i = 0;
  while (i < 7) {
    magic_out[i] = id_page[i];
    i = i + 1;
  }
  magic_out[7] = 0;
  int *words = (int *)(&id_page[0]);
  if (sec_out != 0) *sec_out = words[2];
  if (cap_out != 0) *cap_out = words[3];
  return 1;
}

struct fz_buf *blk_read(int lba) {
  int i = 0;
  while (i < FZ_NBUF) {
    if (bufs[i].valid && bufs[i].lba == lba) {
      stat_hits = stat_hits + 1;
      return &bufs[i];
    }
    i = i + 1;
  }
  int slot = evict_idx;
  evict_idx = (evict_idx + 1) % FZ_NBUF;
  if (bufs[slot].valid && bufs[slot].dirty) blk_write(&bufs[slot]);
  int pa = ((int)(&bufs[slot].data[0])) & 0x1fffffff;
  fz_dma_cmd(1, lba, pa);
  stat_reads = stat_reads + 1;
  bufs[slot].valid = 1;
  bufs[slot].dirty = 0;
  bufs[slot].lba = lba;
  return &bufs[slot];
}

void blk_write(struct fz_buf *b) {
  if (b == 0) return;
  int pa = ((int)(&b->data[0])) & 0x1fffffff;
  fz_dma_cmd(2, b->lba, pa);
  stat_writes = stat_writes + 1;
  b->dirty = 0;
}

void blk_sync(void) {
  int i = 0;
  while (i < FZ_NBUF) {
    if (bufs[i].valid && bufs[i].dirty) blk_write(&bufs[i]);
    i = i + 1;
  }
}

void blk_stats(void) {
  fz_puts("blk DMA reads: ");
  fz_putint(stat_reads);
  fz_puts(", writes: ");
  fz_putint(stat_writes);
  fz_puts(", hits: ");
  fz_putint(stat_hits);
  fz_puts("\r\n");
}
