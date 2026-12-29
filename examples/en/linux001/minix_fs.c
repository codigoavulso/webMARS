// Linux 0.01 Minix v1 filesystem driver (minix_fs.c)
// Formats superblock magic 0x137F and inode table on Block Disk DMA
// Pre-populates /etc/rc, /etc/motd, and /usr directory entries
// Implements ls, cat, write, and rm persisted in 512-byte sectors
#include "include/linux.h"

static int next_zone = MX_DATA_LBA;

static int mx_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) { if (a[i] != b[i]) return 0; i = i + 1; }
  return a[i] == b[i];
}

static int mx_len(char *s) {
  int n = 0;
  while (s[n] != 0) n = n + 1;
  return n;
}

static void mx_copy(char *dst, char *src, int max_n) {
  int i = 0;
  while (i < max_n - 1 && src[i] != 0) { dst[i] = src[i]; i = i + 1; }
  dst[i] = 0;
}

static void read_mx_inode(int ino, struct m_inode *out) {
  int sec = MX_INODE_LBA + (ino / 8);
  int off = (ino % 8) * 40;
  struct buffer_head *bh = bread(sec);
  int *src = (int *)(&bh->b_data[off]);
  int *dst = (int *)out;
  int i = 0;
  while (i < 10) { dst[i] = src[i]; i = i + 1; }
}

static void write_mx_inode(int ino, struct m_inode *in) {
  int sec = MX_INODE_LBA + (ino / 8);
  int off = (ino % 8) * 40;
  struct buffer_head *bh = bread(sec);
  int *dst = (int *)(&bh->b_data[off]);
  int *src = (int *)in;
  int i = 0;
  while (i < 10) { dst[i] = src[i]; i = i + 1; }
  bh->b_dirt = 1;
  bwrite(bh);
}

static int find_mx_inode(char *name) {
  int i = 0;
  struct m_inode in;
  while (i < NR_INODES) {
    read_mx_inode(i, &in);
    if (in.i_mode != MX_FREE && mx_eq(in.i_name, name)) return i;
    i = i + 1;
  }
  return -1;
}

int minix_write(char *name, char *text, int mode) {
  if (name == 0 || name[0] == 0) return -1;
  int ino = find_mx_inode(name);
  struct m_inode in;
  if (ino < 0) {
    int i = 0;
    while (i < NR_INODES) {
      read_mx_inode(i, &in);
      if (in.i_mode == MX_FREE) { ino = i; break; }
      i = i + 1;
    }
    if (ino < 0) return -1;
    if (mode == MX_FILE) {
      if (next_zone >= 2048) return -1;
      in.i_zone0 = next_zone;
      next_zone = next_zone + 1;
    } else {
      in.i_zone0 = 0;
    }
    in.i_uid = 0;
    in.i_nlinks = 1;
    in.i_pad = 0;
  } else {
    read_mx_inode(ino, &in);
    if (mode == MX_FILE && in.i_mode == MX_DIR) return -2;
  }
  in.i_mode = mode;
  mx_copy(in.i_name, name, 16);
  int len = mx_len(text);
  if (len > 511) len = 511;
  in.i_size = (mode == MX_DIR) ? 0 : len;
  if (mode == MX_FILE) {
    struct buffer_head *db = bread(in.i_zone0);
    int k = 0;
    while (k < len) { db->b_data[k] = text[k]; k = k + 1; }
    db->b_data[len] = 0;
    db->b_dirt = 1;
    bwrite(db);
  }
  write_mx_inode(ino, &in);
  return ino;
}

int mount_root(void) {
  struct buffer_head *sb = bread(MX_SB_LBA);
  int *w = (int *)(&sb->b_data[0]);
  if (w[0] == MINIX_MAGIC) {
    // Recover allocator position from in-use inodes on remount.
    next_zone = MX_DATA_LBA;
    int i = 0;
    struct m_inode in;
    while (i < NR_INODES) {
      read_mx_inode(i, &in);
      if (in.i_mode != MX_FREE && in.i_zone0 >= next_zone) next_zone = in.i_zone0 + 1;
      i = i + 1;
    }
    return 0;
  }
  w[0] = MINIX_MAGIC;
  w[1] = NR_INODES;
  w[2] = 2048;
  w[3] = MX_DATA_LBA;
  sb->b_dirt = 1;
  bwrite(sb);

  int s = MX_INODE_LBA;
  while (s < MX_DATA_LBA) {
    struct buffer_head *ib = bread(s);
    int k = 0;
    while (k < 512) { ib->b_data[k] = 0; k = k + 1; }
    ib->b_dirt = 1;
    bwrite(ib);
    s = s + 1;
  }
  next_zone = MX_DATA_LBA;
  minix_write("rc", "echo Linux 0.01 MIPS32 initialized\r\n", MX_FILE);
  minix_write("motd", "Welcome to Linux 0.01 (educational MIPS32 port).\r\n", MX_FILE);
  minix_write("usr", "", MX_DIR);
  return 1;
}

void minix_ls(void) {
  int i = 0;
  struct m_inode in;
  printk("TYPE  INO  ZONE  SIZE  NAME\r\n");
  while (i < NR_INODES) {
    read_mx_inode(i, &in);
    if (in.i_mode != MX_FREE) {
      printk(in.i_mode == MX_DIR ? "DIR   " : "FILE  ");
      printk_int(i);
      printk("    ");
      printk_int(in.i_zone0);
      printk("     ");
      printk_int(in.i_size);
      printk("     ");
      printk(in.i_name);
      printk("\r\n");
    }
    i = i + 1;
  }
}

int minix_cat(char *name) {
  int ino = find_mx_inode(name);
  if (ino < 0) return -1;
  struct m_inode in;
  read_mx_inode(ino, &in);
  if (in.i_mode != MX_FILE) return -2;
  struct buffer_head *db = bread(in.i_zone0);
  int i = 0;
  int last = 0;
  while (i < in.i_size) { last = db->b_data[i]; printk_c(last); i = i + 1; }
  if (last != 10) printk("\r\n");
  return in.i_size;
}

int minix_rm(char *name) {
  int ino = find_mx_inode(name);
  if (ino < 0) return -1;
  struct m_inode in;
  read_mx_inode(ino, &in);
  in.i_mode = MX_FREE;
  in.i_size = 0;
  in.i_name[0] = 0;
  write_mx_inode(ino, &in);
  return 0;
}
