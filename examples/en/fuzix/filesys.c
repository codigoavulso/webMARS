// Fuzix MIPS32 root filesystem (filesys.c)
// Formats superblock magic 0x1d1f and inode table on Block Disk DMA
// Pre-populates /etc/passwd, /etc/motd, and /bin directory entries
// Supports ls, cat, write, and rm commands persisted across DMA sectors
#include "include/fuzix.h"

static int next_blk = FZ_DATA_LBA;

static int str_cmp(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int str_length(char *s) {
  int n = 0;
  while (s[n] != 0) n = n + 1;
  return n;
}

static void str_copy(char *dst, char *src, int max_n) {
  int i = 0;
  while (i < max_n - 1 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

static void load_ino(int idx, struct fz_inode *out) {
  int sec = FZ_INODE_LBA + (idx / 8);
  int off = (idx % 8) * 40;
  struct fz_buf *b = blk_read(sec);
  int *src = (int *)(&b->data[off]);
  int *dst = (int *)out;
  int i = 0;
  while (i < 10) {
    dst[i] = src[i];
    i = i + 1;
  }
}

static void save_ino(int idx, struct fz_inode *in) {
  int sec = FZ_INODE_LBA + (idx / 8);
  int off = (idx % 8) * 40;
  struct fz_buf *b = blk_read(sec);
  int *dst = (int *)(&b->data[off]);
  int *src = (int *)in;
  int i = 0;
  while (i < 10) {
    dst[i] = src[i];
    i = i + 1;
  }
  b->dirty = 1;
  blk_write(b);
}

static int find_ino(char *name) {
  int i = 0;
  struct fz_inode in;
  while (i < FZ_NINODE) {
    load_ino(i, &in);
    if (in.kind != IT_FREE && str_cmp(in.name, name)) return i;
    i = i + 1;
  }
  return -1;
}

int fz_write_file(char *name, char *text, int kind) {
  if (name == 0 || name[0] == 0) return -1;
  int idx = find_ino(name);
  struct fz_inode in;
  if (idx < 0) {
    int i = 0;
    while (i < FZ_NINODE) {
      load_ino(i, &in);
      if (in.kind == IT_FREE) { idx = i; break; }
      i = i + 1;
    }
    if (idx < 0) return -1;
    if (kind == IT_FILE) {
      if (next_blk >= 2048) return -1;
      in.blk = next_blk;
      next_blk = next_blk + 1;
    } else {
      in.blk = 0;
    }
    in.uid = 0;
    in.mode = (kind == IT_DIR) ? 755 : 644;
    in.pad0 = 0;
  } else {
    load_ino(idx, &in);
    if (kind == IT_FILE && in.kind == IT_DIR) return -2;
  }
  in.kind = kind;
  str_copy(in.name, name, 16);
  int len = str_length(text);
  if (len > 511) len = 511;
  in.size = (kind == IT_DIR) ? 0 : len;
  if (kind == IT_FILE) {
    struct fz_buf *db = blk_read(in.blk);
    int k = 0;
    while (k < len) { db->data[k] = text[k]; k = k + 1; }
    db->data[len] = 0;
    db->dirty = 1;
    blk_write(db);
  }
  save_ino(idx, &in);
  return idx;
}

int fz_mount_root(void) {
  struct fz_buf *sb = blk_read(FZ_SB_LBA);
  int *w = (int *)(&sb->data[0]);
  if (w[0] == FUZIX_MAGIC) {
    // Recover allocator position from in-use inodes on remount.
    next_blk = FZ_DATA_LBA;
    int i = 0;
    struct fz_inode in;
    while (i < FZ_NINODE) {
      load_ino(i, &in);
      if (in.kind != IT_FREE && in.blk >= next_blk) next_blk = in.blk + 1;
      i = i + 1;
    }
    return 0;
  }
  w[0] = FUZIX_MAGIC;
  w[1] = 2048;
  w[2] = FZ_NINODE;
  w[3] = FZ_DATA_LBA;
  sb->dirty = 1;
  blk_write(sb);

  int s = FZ_INODE_LBA;
  while (s < FZ_DATA_LBA) {
    struct fz_buf *ib = blk_read(s);
    int k = 0;
    while (k < 512) { ib->data[k] = 0; k = k + 1; }
    ib->dirty = 1;
    blk_write(ib);
    s = s + 1;
  }
  next_blk = FZ_DATA_LBA;
  fz_write_file("motd", "FUZIX 0.4 MIPS32 - Small Unix on webMARS.\r\n", IT_FILE);
  fz_write_file("passwd", "root:x:0:0:root:/:/bin/sh\r\n", IT_FILE);
  fz_write_file("bin", "", IT_DIR);
  return 1;
}

void fz_ls(void) {
  int i = 0;
  struct fz_inode in;
  fz_puts("TYPE  MODE  SIZE  NAME\r\n");
  while (i < FZ_NINODE) {
    load_ino(i, &in);
    if (in.kind != IT_FREE) {
      fz_puts(in.kind == IT_DIR ? "DIR   " : "FILE  ");
      fz_putint(in.mode);
      fz_puts("   ");
      fz_putint(in.size);
      fz_puts("     ");
      fz_puts(in.name);
      fz_puts("\r\n");
    }
    i = i + 1;
  }
}

int fz_cat(char *name) {
  int idx = find_ino(name);
  if (idx < 0) return -1;
  struct fz_inode in;
  load_ino(idx, &in);
  if (in.kind != IT_FILE) return -2;
  struct fz_buf *db = blk_read(in.blk);
  int i = 0;
  int last = 0;
  while (i < in.size) {
    last = db->data[i];
    fz_putc(last);
    i = i + 1;
  }
  if (last != 10) fz_puts("\r\n");
  return in.size;
}

int fz_rm(char *name) {
  int idx = find_ino(name);
  if (idx < 0) return -1;
  struct fz_inode in;
  load_ino(idx, &in);
  in.kind = IT_FREE;
  in.size = 0;
  in.name[0] = 0;
  save_ino(idx, &in);
  return 0;
}
