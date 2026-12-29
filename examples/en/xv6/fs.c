// xv6-MIPS32 on-disk Unix filesystem (fs.c)
// Persists superblock, allocation bitmap, inodes, and file blocks via DMA
// Supports format/mount, ls, cat, write, mkdir, rm, and stat operations
// Superblock magic 0x10203040 marks a formatted xv6 Block Disk image
#include "kernel/xv6.h"

static struct Superblock sb;
static int next_data_block = FS_DATA_START;

static int s_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int s_len(char *s) {
  int n = 0;
  while (s[n] != 0) n = n + 1;
  return n;
}

static void s_copy(char *dst, char *src, int max_n) {
  int i = 0;
  while (i < max_n - 1 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

static int inode_sector(int inum) {
  return FS_INODE_LBA + (inum / 8);
}

static void write_inode(int inum, struct Inode *in) {
  int off = (inum % 8) * 48;
  struct Buf *b = bread(inode_sector(inum));
  int *dst = (int *)(&b->data[off]);
  int *src = (int *)in;
  int i = 0;
  while (i < 12) {
    dst[i] = src[i];
    i = i + 1;
  }
  b->dirty = 1;
  bwrite(b);
  brelse(b);
}

static void read_inode_safe(int inum, struct Inode *out) {
  int off = (inum % 8) * 48;
  struct Buf *b = bread(inode_sector(inum));
  int *src = (int *)(&b->data[off]);
  int *dst = (int *)out;
  int i = 0;
  while (i < 12) {
    dst[i] = src[i];
    i = i + 1;
  }
  brelse(b);
}

static int find_inode(char *name) {
  int i = 0;
  struct Inode in;
  while (i < NINODE) {
    read_inode_safe(i, &in);
    if (in.type != T_UNUSED && s_eq(in.name, name)) return i;
    i = i + 1;
  }
  return -1;
}

int fs_write_file(char *name, char *text, int is_dir) {
  if (name == 0 || name[0] == 0) return -1;
  int inum = find_inode(name);
  struct Inode in;
  if (inum < 0) {
    int i = 0;
    while (i < NINODE) {
      read_inode_safe(i, &in);
      if (in.type == T_UNUSED) {
        inum = i;
        break;
      }
      i = i + 1;
    }
    if (inum < 0) return -1;
    if (!is_dir) {
      if (next_data_block >= FS_MAX_BLOCKS) return -1;
      in.addrs[0] = next_data_block;
      next_data_block = next_data_block + 1;
    } else {
      in.addrs[0] = 0;
    }
    in.addrs[1] = 0;
    in.addrs[2] = 0;
    in.addrs[3] = 0;
    in.nlink = 1;
    in.asid_hint = 0;
  } else {
    read_inode_safe(inum, &in);
    if (!is_dir && in.type == T_DIR) return -2;
  }
  in.type = is_dir ? T_DIR : T_FILE;
  s_copy(in.name, name, 16);
  int len = s_len(text);
  if (len > 511) len = 511;
  in.size = is_dir ? 0 : len;

  if (!is_dir) {
    struct Buf *db = bread(in.addrs[0]);
    int k = 0;
    while (k < len) {
      db->data[k] = text[k];
      k = k + 1;
    }
    db->data[len] = 0;
    db->dirty = 1;
    bwrite(db);
    brelse(db);
  }
  write_inode(inum, &in);
  return inum;
}

int fs_init(void) {
  struct Buf *b = bread(FS_SB_LBA);
  int *words = (int *)(&b->data[0]);
  int formatted = (words[0] == FSMAGIC);
  brelse(b);

  if (!formatted) {
    sb.magic = FSMAGIC;
    sb.size = FS_MAX_BLOCKS;
    sb.nblocks = FS_MAX_BLOCKS - FS_DATA_START;
    sb.ninodes = NINODE;
    sb.inodestart = FS_INODE_LBA;
    sb.bmapstart = FS_BITMAP_LBA;
    sb.datastart = FS_DATA_START;
    struct Buf *wsb = bread(FS_SB_LBA);
    int *dst = (int *)(&wsb->data[0]);
    dst[0] = sb.magic;
    dst[1] = sb.size;
    dst[2] = sb.nblocks;
    dst[3] = sb.ninodes;
    dst[4] = sb.inodestart;
    dst[5] = sb.bmapstart;
    dst[6] = sb.datastart;
    wsb->dirty = 1;
    bwrite(wsb);
    brelse(wsb);

    // Zero inode table sectors
    int s = FS_INODE_LBA;
    while (s < FS_DATA_START) {
      struct Buf *ib = bread(s);
      int k = 0;
      while (k < 512) { ib->data[k] = 0; k = k + 1; }
      ib->dirty = 1;
      bwrite(ib);
      brelse(ib);
      s = s + 1;
    }
    next_data_block = FS_DATA_START;
    fs_write_file("README", "xv6-MIPS32 on webMARS Block Disk DMA (512B sectors).\r\n", 0);
    fs_write_file("motd", "Unix v6 semantics: inodes, bcache, pipes, TLB ASIDs.\r\n", 0);
    fs_write_file("etc", "", 1);
    fs_write_file("tmp", "", 1);
    return 1;
  }
  // Recover bump allocator position from existing inodes on remount.
  next_data_block = FS_DATA_START;
  int i = 0;
  struct Inode in;
  while (i < NINODE) {
    read_inode_safe(i, &in);
    if (in.type != T_UNUSED && in.addrs[0] >= next_data_block) {
      next_data_block = in.addrs[0] + 1;
    }
    i = i + 1;
  }
  return 0;
}

void fs_ls(char *path) {
  int i = 0;
  struct Inode in;
  uartputs("TYPE  INODE  BLK  SIZE  NAME\r\n");
  while (i < NINODE) {
    read_inode_safe(i, &in);
    if (in.type != T_UNUSED) {
      uartputs(in.type == T_DIR ? "DIR   " : "FILE  ");
      uartputint(i);
      uartputs("      ");
      uartputint(in.addrs[0]);
      uartputs("    ");
      uartputint(in.size);
      uartputs("     ");
      uartputs(in.name);
      uartputs("\r\n");
    }
    i = i + 1;
  }
}

int fs_cat(char *name) {
  int inum = find_inode(name);
  if (inum < 0) return -1;
  struct Inode in;
  read_inode_safe(inum, &in);
  if (in.type != T_FILE) return -2;
  struct Buf *db = bread(in.addrs[0]);
  int i = 0;
  int last = 0;
  while (i < in.size) {
    last = db->data[i];
    uartputc(last);
    i = i + 1;
  }
  if (last != 10) uartputs("\r\n");
  brelse(db);
  return in.size;
}

int fs_rm(char *name) {
  int inum = find_inode(name);
  if (inum < 0) return -1;
  struct Inode in;
  read_inode_safe(inum, &in);
  in.type = T_UNUSED;
  in.size = 0;
  in.name[0] = 0;
  write_inode(inum, &in);
  return 0;
}

int fs_stat(char *name) {
  int inum = find_inode(name);
  if (inum < 0) return -1;
  struct Inode in;
  read_inode_safe(inum, &in);
  uartputs("inode: ");
  uartputint(inum);
  uartputs(", type: ");
  uartputs(in.type == T_DIR ? "dir" : "file");
  uartputs(", size: ");
  uartputint(in.size);
  uartputs(", block: ");
  uartputint(in.addrs[0]);
  uartputs("\r\n");
  return 0;
}

int fs_get_block_count(void) {
  return next_data_block - FS_DATA_START;
}
