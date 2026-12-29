// Oberon System MIPS32 — Kernel heap, Mark-and-Sweep GC, Module Registry, Strings
// Tracks live roots from Viewers/Texts and sweeps unreachable heap objects
#include "oberon.h"

static struct ObHeapSlot heap[OB_HEAP_SLOTS];
static struct ObModule modules[OB_MAX_MODULES];
static int root_slots[8];
static int root_count = 0;
static int gc_runs = 0;
static int gc_last_reclaimed = 0;
static int uptime_ticks = 0;

int ob_strlen(char *s) {
  if (s == 0) return 0;
  int n = 0;
  while (s[n] != 0) n = n + 1;
  return n;
}

int ob_streq(char *a, char *b) {
  if (a == 0 || b == 0) return 0;
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

int ob_strncmp_eq(char *a, char *b, int n) {
  int i = 0;
  while (i < n) {
    if (a[i] != b[i]) return 0;
    if (a[i] == 0) return 1;
    i = i + 1;
  }
  return 1;
}

void ob_strcpy(char *dst, char *src, int max_len) {
  if (dst == 0 || max_len <= 0) return;
  if (src == 0) { dst[0] = 0; return; }
  int i = 0;
  while (i < max_len - 1 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

void ob_append(char *dst, char *src, int max_len) {
  if (dst == 0 || src == 0 || max_len <= 0) return;
  int d = ob_strlen(dst);
  int i = 0;
  while (d < max_len - 1 && src[i] != 0) {
    dst[d] = src[i];
    d = d + 1;
    i = i + 1;
  }
  dst[d] = 0;
}

void ob_append_int(char *dst, int val, int max_len) {
  char tmp[16];
  int i = 0;
  if (val == 0) {
    ob_append(dst, "0", max_len);
    return;
  }
  if (val < 0) {
    ob_append(dst, "-", max_len);
    val = -val;
  }
  while (val > 0 && i < 15) {
    tmp[i] = 48 + (val % 10);
    val = val / 10;
    i = i + 1;
  }
  char out[16];
  int j = 0;
  while (i > 0) {
    i = i - 1;
    out[j] = tmp[i];
    j = j + 1;
  }
  out[j] = 0;
  ob_append(dst, out, max_len);
}

int ob_parse_int(char *s, int *out_val) {
  if (s == 0 || s[0] == 0) return 0;
  int i = 0;
  int neg = 0;
  while (s[i] == ' ') i = i + 1;
  if (s[i] == '-') { neg = 1; i = i + 1; }
  if (s[i] < '0' || s[i] > '9') return 0;
  int v = 0;
  while (s[i] >= '0' && s[i] <= '9') {
    v = v * 10 + (s[i] - '0');
    i = i + 1;
  }
  if (neg) v = -v;
  if (out_val != 0) *out_val = v;
  return 1;
}

static void register_mod(int idx, char *name, char *desc, int pinned, int cmds) {
  if (idx < 0 || idx >= OB_MAX_MODULES) return;
  modules[idx].loaded = 1;
  modules[idx].pinned = pinned;
  modules[idx].refcount = pinned ? 1 : 0;
  modules[idx].cmd_count = cmds;
  ob_strcpy(modules[idx].name, name, 16);
  ob_strcpy(modules[idx].desc, desc, 24);
}

void Kernel_Init(void) {
  int i = 0;
  while (i < OB_HEAP_SLOTS) {
    heap[i].used = 0;
    heap[i].marked = 0;
    heap[i].type_tag = OB_TYPE_FREE;
    heap[i].ref_slot = -1;
    heap[i].payload = 0;
    heap[i].data[0] = 0;
    i = i + 1;
  }
  i = 0;
  while (i < 8) {
    root_slots[i] = -1;
    i = i + 1;
  }
  root_count = 0;
  gc_runs = 0;
  gc_last_reclaimed = 0;
  uptime_ticks = 0;

  i = 0;
  while (i < OB_MAX_MODULES) {
    modules[i].loaded = 0;
    modules[i].pinned = 0;
    modules[i].refcount = 0;
    modules[i].cmd_count = 0;
    modules[i].name[0] = 0;
    modules[i].desc[0] = 0;
    i = i + 1;
  }
  register_mod(0, "Kernel",  "Heap + GC + Timer",  1, 3);
  register_mod(1, "Display", "320x256 FB + Font",  1, 4);
  register_mod(2, "Input",   "UART + Mouse MMIO",  1, 2);
  register_mod(3, "Files",   "Block Disk DMA FS",  1, 5);
  register_mod(4, "Texts",   "Text buffers",       1, 4);
  register_mod(5, "Viewers", "Tiled 2-track WM",   1, 4);
  register_mod(6, "System",  "Core OS commands",   1, 9);
  register_mod(7, "Modules", "Dynamic loader",     1, 3);
  register_mod(8, "Edit",    "Text editor",        0, 6);
  register_mod(9, "Draw",    "Graphics demo",      0, 4);
  register_mod(10, "Calc",   "Expr evaluator",     0, 2);
  register_mod(11, "Disk",   "FS maintenance",     0, 2);

  // Seed rooted live descriptors for core viewers & texts
  int s0 = Kernel_Alloc(OB_TYPE_VIEWER, -1, V_LOG, "System.Log");
  int s1 = Kernel_Alloc(OB_TYPE_VIEWER, -1, V_TOOL, "System.Tool");
  int s2 = Kernel_Alloc(OB_TYPE_TEXT, s0, 0, "Oberon.Guide");
  int s3 = Kernel_Alloc(OB_TYPE_GRAPH, s1, 0, "Draw.Frame");
  Kernel_SetRootViewerText(s0);
  Kernel_SetRootViewerText(s1);
  Kernel_SetRootViewerText(s2);
  Kernel_SetRootViewerText(s3);
}

void Kernel_SetRootViewerText(int slot) {
  if (slot < 0 || slot >= OB_HEAP_SLOTS) return;
  if (root_count < 8) {
    root_slots[root_count] = slot;
    root_count = root_count + 1;
  }
}

int Kernel_Alloc(int type_tag, int ref_slot, int payload, char *tag_text) {
  int i = 0;
  while (i < OB_HEAP_SLOTS) {
    if (!heap[i].used) {
      heap[i].used = 1;
      heap[i].marked = 0;
      heap[i].type_tag = type_tag;
      heap[i].ref_slot = ref_slot;
      heap[i].payload = payload;
      ob_strcpy(heap[i].data, tag_text != 0 ? tag_text : "", 64);
      return i;
    }
    i = i + 1;
  }
  return -1;
}

static void mark_slot(int slot) {
  int cur = slot;
  int depth = 0;
  while (cur >= 0 && cur < OB_HEAP_SLOTS && depth < OB_HEAP_SLOTS) {
    if (!heap[cur].used || heap[cur].marked) return;
    heap[cur].marked = 1;
    cur = heap[cur].ref_slot;
    depth = depth + 1;
  }
}

int Kernel_Collect(void) {
  int i = 0;
  while (i < OB_HEAP_SLOTS) {
    heap[i].marked = 0;
    i = i + 1;
  }
  // Mark phase: walk root descriptors
  i = 0;
  while (i < root_count) {
    mark_slot(root_slots[i]);
    i = i + 1;
  }
  // Sweep phase: reclaim unmarked blocks
  int reclaimed = 0;
  i = 0;
  while (i < OB_HEAP_SLOTS) {
    if (heap[i].used && !heap[i].marked) {
      heap[i].used = 0;
      heap[i].type_tag = OB_TYPE_FREE;
      heap[i].ref_slot = -1;
      heap[i].payload = 0;
      heap[i].data[0] = 0;
      reclaimed = reclaimed + 1;
    }
    i = i + 1;
  }
  gc_runs = gc_runs + 1;
  gc_last_reclaimed = reclaimed;
  return reclaimed;
}

int Kernel_UsedSlots(void) {
  int c = 0;
  int i = 0;
  while (i < OB_HEAP_SLOTS) {
    if (heap[i].used) c = c + 1;
    i = i + 1;
  }
  return c;
}

int Kernel_FreeSlots(void) {
  return OB_HEAP_SLOTS - Kernel_UsedSlots();
}

int Kernel_GcRuns(void) { return gc_runs; }
int Kernel_LastReclaimed(void) { return gc_last_reclaimed; }
int Kernel_ModulesCount(void) { return OB_MAX_MODULES; }

struct ObModule *Kernel_Module(int idx) {
  if (idx < 0 || idx >= OB_MAX_MODULES) return 0;
  return &modules[idx];
}

int Kernel_FindModule(char *name) {
  int i = 0;
  while (i < OB_MAX_MODULES) {
    if (modules[i].name[0] != 0 && ob_streq(modules[i].name, name)) return i;
    i = i + 1;
  }
  return -1;
}

int Kernel_LoadModule(char *name) {
  int idx = Kernel_FindModule(name);
  if (idx < 0) return -1;
  modules[idx].loaded = 1;
  modules[idx].refcount = modules[idx].refcount + 1;
  return 1;
}

int Kernel_FreeModule(char *name) {
  int idx = Kernel_FindModule(name);
  if (idx < 0) return -1;
  if (modules[idx].pinned) return -2;
  modules[idx].loaded = 0;
  modules[idx].refcount = 0;
  return 1;
}

int Kernel_UptimeTicks(void) { return uptime_ticks; }

void oberon_tick(void) {
  uptime_ticks = uptime_ticks + 1;
}
