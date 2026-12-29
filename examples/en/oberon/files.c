// Oberon System MIPS32 — Persistent flat-directory filesystem on Block Disk DMA
// Magic 0x4f424552 ("OBER") at LBA 0, directory entries at LBA 1..2, data at LBA 4+
// Pre-seeds System.Tool, Oberon.Guide, Hello.Mod, and Notes.Txt on initial format
#include "oberon.h"

static struct ObFileEntry dir_table[OB_MAX_FILES];
static int fs_next_lba = OB_DATA_START;
static int fs_reads = 0;
static int fs_writes = 0;
static int fs_gen = 0;
static char dma_buf[512];

static int ob_kseg0_to_phys(int va) {
  return va & 0x1fffffff;
}

static void ob_disk_cmd(int cmd, int lba, int pa, int count) {
  int base = DISK_BASE;
  __asm__ volatile ("sw %0, 0x08(%1)" : : "r"(lba), "r"(base));
  __asm__ volatile ("sw %0, 0x0c(%1)" : : "r"(pa), "r"(base));
  __asm__ volatile ("sw %0, 0x10(%1)" : : "r"(count), "r"(base));
  __asm__ volatile ("sw %0, 0x24(%1)" : : "r"(0), "r"(base));
  __asm__ volatile ("sw %0, 0x04(%1)" : : "r"(cmd), "r"(base));
}

static void dma_read_sector(int lba) {
  int pa = ob_kseg0_to_phys((int)(&dma_buf[0]));
  ob_disk_cmd(1, lba, pa, 1);
  fs_reads = fs_reads + 1;
}

static void dma_write_sector(int lba) {
  int pa = ob_kseg0_to_phys((int)(&dma_buf[0]));
  ob_disk_cmd(2, lba, pa, 1);
  fs_writes = fs_writes + 1;
}

static void zero_dma(void) {
  int *p = (int *)(&dma_buf[0]);
  int i = 0;
  while (i < 128) {
    p[i] = 0;
    i = i + 1;
  }
}

static void flush_metadata(void) {
  fs_gen = fs_gen + 1;
  // Superblock (LBA 0)
  zero_dma();
  int *sb = (int *)(&dma_buf[0]);
  sb[0] = OB_FS_MAGIC;
  sb[1] = OB_FS_VER;
  sb[2] = Files_Count();
  sb[3] = fs_next_lba;
  sb[4] = OB_MAX_BLOCKS;
  sb[5] = fs_gen;
  dma_write_sector(OB_SB_LBA);

  // Directory (LBA 1..2): 8 entries per 512B sector (44 bytes each = 352 bytes/sector)
  int sec = 0;
  while (sec < 2) {
    zero_dma();
    int slot = 0;
    while (slot < 8) {
      int idx = sec * 8 + slot;
      int off = slot * 48;
      int *w = (int *)(&dma_buf[off]);
      w[0] = dir_table[idx].used;
      w[1] = dir_table[idx].start_lba;
      w[2] = dir_table[idx].sectors;
      w[3] = dir_table[idx].byte_len;
      w[4] = dir_table[idx].flags;
      w[5] = dir_table[idx].mod_tick;
      int k = 0;
      while (k < OB_NAME_LEN) {
        dma_buf[off + 24 + k] = dir_table[idx].name[k];
        k = k + 1;
      }
      slot = slot + 1;
    }
    dma_write_sector(OB_DIR_LBA + sec);
    sec = sec + 1;
  }
}

static void load_directory(void) {
  int max_end = OB_DATA_START;
  int sec = 0;
  while (sec < 2) {
    dma_read_sector(OB_DIR_LBA + sec);
    int slot = 0;
    while (slot < 8) {
      int idx = sec * 8 + slot;
      int off = slot * 48;
      int *w = (int *)(&dma_buf[off]);
      dir_table[idx].used = w[0];
      dir_table[idx].start_lba = w[1];
      dir_table[idx].sectors = w[2];
      dir_table[idx].byte_len = w[3];
      dir_table[idx].flags = w[4];
      dir_table[idx].mod_tick = w[5];
      int k = 0;
      while (k < OB_NAME_LEN) {
        dir_table[idx].name[k] = dma_buf[off + 24 + k];
        k = k + 1;
      }
      dir_table[idx].name[OB_NAME_LEN - 1] = 0;
      if (dir_table[idx].used) {
        int end = dir_table[idx].start_lba + dir_table[idx].sectors;
        if (end > max_end && end <= OB_MAX_BLOCKS) {
          max_end = end;
        }
      }
      slot = slot + 1;
    }
    sec = sec + 1;
  }
  fs_next_lba = max_end;
}

static void seed_default_files(void) {
  char *tool =
    "System.Time\n"
    "System.State\n"
    "System.Collect\n"
    "System.Directory\n"
    "Modules.List\n"
    "Edit.Open Hello.Mod\n"
    "Edit.Open Notes.Txt\n"
    "Edit.Store\n"
    "Draw.Demo\n"
    "Draw.Clear\n"
    "Calc.Eval (6+4)*7\n"
    "Disk.Info\n"
    "System.Help\n"
    "System.Halt\n";
  Files_Write("System.Tool", tool, ob_strlen(tool));

  char *guide =
    "Welcome to Oberon MIPS32!\n"
    "Shift+Click (or Middle)\n"
    "runs any Blue M.P command:\n"
    "\n"
    "  System.Time  System.State\n"
    "  System.Collect\n"
    "  System.Directory\n"
    "  Modules.List\n"
    "  Edit.Open Hello.Mod\n"
    "  Draw.Demo  Draw.Clear\n"
    "  Calc.Eval (12+30)*2\n"
    "\n"
    "Left-click edits text;\n"
    "click [S] to save to disk.\n"
    "Left-drag in Draw.Frame\n"
    "paints pixels live.\n";
  Files_Write("Oberon.Guide", guide, ob_strlen(guide));

  char *hello =
    "MODULE Hello;\n"
    "  IMPORT Out;\n"
    "  PROCEDURE Greet*;\n"
    "  BEGIN\n"
    "    Out.String(\"Hello\");\n"
    "    Out.Ln\n"
    "  END Greet;\n"
    "END Hello.\n";
  Files_Write("Hello.Mod", hello, ob_strlen(hello));

  char *notes =
    "Oberon Notes (Disk DMA)\n"
    "Edit this text and click\n"
    "[S] or Edit.Store to save.\n"
    "Run System.Directory to\n"
    "verify persistent storage.\n";
  Files_Write("Notes.Txt", notes, ob_strlen(notes));
}

int Files_Format(int seed_defaults) {
  int i = 0;
  while (i < OB_MAX_FILES) {
    dir_table[i].used = 0;
    dir_table[i].start_lba = 0;
    dir_table[i].sectors = 0;
    dir_table[i].byte_len = 0;
    dir_table[i].flags = 0;
    dir_table[i].mod_tick = 0;
    dir_table[i].name[0] = 0;
    i = i + 1;
  }
  fs_next_lba = OB_DATA_START;
  flush_metadata();
  if (seed_defaults) {
    seed_default_files();
  }
  return 1;
}

int Files_Init(void) {
  fs_reads = 0;
  fs_writes = 0;
  dma_read_sector(OB_SB_LBA);
  int *sb = (int *)(&dma_buf[0]);
  if (sb[0] == OB_FS_MAGIC && sb[1] == OB_FS_VER) {
    fs_gen = sb[5];
    load_directory();
    if (sb[3] >= OB_DATA_START && sb[3] <= OB_MAX_BLOCKS && sb[3] > fs_next_lba) {
      fs_next_lba = sb[3];
    }
    return 1;
  }
  Files_Format(1);
  return 0;
}

int Files_Find(char *name) {
  if (name == 0 || name[0] == 0) return -1;
  int i = 0;
  while (i < OB_MAX_FILES) {
    if (dir_table[i].used && ob_streq(dir_table[i].name, name)) {
      return i;
    }
    i = i + 1;
  }
  return -1;
}

int Files_Read(char *name, char *out, int max_len) {
  if (out == 0 || max_len <= 0) return -1;
  int idx = Files_Find(name);
  if (idx < 0) return -1;
  int total = dir_table[idx].byte_len;
  if (total > max_len - 1) total = max_len - 1;
  int copied = 0;
  int sec = 0;
  while (copied < total && sec < dir_table[idx].sectors) {
    dma_read_sector(dir_table[idx].start_lba + sec);
    int k = 0;
    while (k < 512 && copied < total) {
      out[copied] = dma_buf[k];
      copied = copied + 1;
      k = k + 1;
    }
    sec = sec + 1;
  }
  out[copied] = 0;
  return copied;
}

int Files_Write(char *name, char *src, int len) {
  if (name == 0 || name[0] == 0 || src == 0) return -1;
  if (len < 0) len = 0;
  if (len > TEXT_CAP - 1) len = TEXT_CAP - 1;
  int needed = (len + 511) / 512;
  if (needed < 1) needed = 1;

  int idx = Files_Find(name);
  int start_lba = 0;
  if (idx >= 0 && needed <= dir_table[idx].sectors) {
    // Reuse existing contiguous allocation in place
    start_lba = dir_table[idx].start_lba;
  } else {
    if (fs_next_lba + needed > OB_MAX_BLOCKS) return -2;
    if (idx < 0) {
      int i = 0;
      while (i < OB_MAX_FILES) {
        if (!dir_table[i].used) { idx = i; break; }
        i = i + 1;
      }
      if (idx < 0) return -3;
    }
    start_lba = fs_next_lba;
    fs_next_lba = fs_next_lba + needed;
  }

  int written = 0;
  int sec = 0;
  while (sec < needed) {
    zero_dma();
    int k = 0;
    while (k < 512 && written < len) {
      dma_buf[k] = src[written];
      written = written + 1;
      k = k + 1;
    }
    dma_write_sector(start_lba + sec);
    sec = sec + 1;
  }

  dir_table[idx].used = 1;
  dir_table[idx].start_lba = start_lba;
  dir_table[idx].sectors = needed;
  dir_table[idx].byte_len = len;
  dir_table[idx].flags = 1;
  dir_table[idx].mod_tick = Kernel_UptimeTicks();
  ob_strcpy(dir_table[idx].name, name, OB_NAME_LEN);
  flush_metadata();
  return len;
}

int Files_Delete(char *name) {
  int idx = Files_Find(name);
  if (idx < 0) return 0;
  dir_table[idx].used = 0;
  dir_table[idx].name[0] = 0;
  flush_metadata();
  return 1;
}

int Files_Count(void) {
  int c = 0;
  int i = 0;
  while (i < OB_MAX_FILES) {
    if (dir_table[i].used) c = c + 1;
    i = i + 1;
  }
  return c;
}

struct ObFileEntry *Files_Entry(int idx) {
  if (idx < 0 || idx >= OB_MAX_FILES) return 0;
  return &dir_table[idx];
}

int Files_FreeSectors(void) {
  return OB_MAX_BLOCKS - fs_next_lba;
}

int Files_Reads(void) { return fs_reads; }
int Files_Writes(void) { return fs_writes; }
int Files_Generation(void) { return fs_gen; }
