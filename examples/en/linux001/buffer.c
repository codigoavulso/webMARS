// Linux 0.01 buffer_head block cache over Block Disk DMA (buffer.c)
// Interfaces with webMARS 512-byte DMA controller at 0xffff0300
// Translates kseg0 pointers (0x9000xxxx) to physical DMA (0x1000xxxx)
// Implements bread, bwrite, sync_dev, hd_identify, and cache counters
#include "include/linux.h"

static struct buffer_head bh_pool[NR_BUFFERS];
static int evict_slot = 0;
static int hd_reads = 0;
static int hd_writes = 0;
static int bh_hits = 0;
static char id_sector[512];

static void hd_cmd(int cmd, int lba, int pa) {
  int base = DISK_BASE;
  __asm__ volatile ("sw %0, 0x08(%1)" : : "r"(lba), "r"(base));
  __asm__ volatile ("sw %0, 0x0c(%1)" : : "r"(pa), "r"(base));
  __asm__ volatile ("sw %0, 0x10(%1)" : : "r"(1), "r"(base));
  __asm__ volatile ("sw %0, 0x24(%1)" : : "r"(0), "r"(base));
  __asm__ volatile ("sw %0, 0x04(%1)" : : "r"(cmd), "r"(base));
}

void buffer_init(void) {
  int i = 0;
  while (i < NR_BUFFERS) {
    bh_pool[i].b_uptodate = 0;
    bh_pool[i].b_dirt = 0;
    bh_pool[i].b_blocknr = -1;
    i = i + 1;
  }
  evict_slot = 0;
  hd_reads = 0;
  hd_writes = 0;
  bh_hits = 0;
}

int hd_identify(char *magic_out, int *sec_out, int *cap_out) {
  int pa = ((int)(&id_sector[0])) & 0x1fffffff;
  hd_cmd(4, 0, pa);
  int i = 0;
  while (i < 7) { magic_out[i] = id_sector[i]; i = i + 1; }
  magic_out[7] = 0;
  int *words = (int *)(&id_sector[0]);
  if (sec_out != 0) *sec_out = words[2];
  if (cap_out != 0) *cap_out = words[3];
  return 1;
}

struct buffer_head *bread(int block) {
  int i = 0;
  while (i < NR_BUFFERS) {
    if (bh_pool[i].b_uptodate && bh_pool[i].b_blocknr == block) {
      bh_hits = bh_hits + 1;
      return &bh_pool[i];
    }
    i = i + 1;
  }
  int slot = evict_slot;
  evict_slot = (evict_slot + 1) % NR_BUFFERS;
  if (bh_pool[slot].b_uptodate && bh_pool[slot].b_dirt) bwrite(&bh_pool[slot]);
  int pa = ((int)(&bh_pool[slot].b_data[0])) & 0x1fffffff;
  hd_cmd(1, block, pa);
  hd_reads = hd_reads + 1;
  bh_pool[slot].b_uptodate = 1;
  bh_pool[slot].b_dirt = 0;
  bh_pool[slot].b_blocknr = block;
  return &bh_pool[slot];
}

void bwrite(struct buffer_head *bh) {
  if (bh == 0) return;
  int pa = ((int)(&bh->b_data[0])) & 0x1fffffff;
  hd_cmd(2, bh->b_blocknr, pa);
  hd_writes = hd_writes + 1;
  bh->b_dirt = 0;
}

void sync_dev(void) {
  int i = 0;
  while (i < NR_BUFFERS) {
    if (bh_pool[i].b_uptodate && bh_pool[i].b_dirt) bwrite(&bh_pool[i]);
    i = i + 1;
  }
}

void buffer_stats(void) {
  printk("hd0 DMA reads: ");
  printk_int(hd_reads);
  printk(", writes: ");
  printk_int(hd_writes);
  printk(", buffer hits: ");
  printk_int(bh_hits);
  printk("\r\n");
}
