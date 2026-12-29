// Oberon System MIPS32 — core constants, types, and module interfaces
// Faithful single-address-space ETH Oberon architecture for webMARS System Mode:
//   - Two-track tiled desktop (System track + User track) on Bitmap Terminal
//   - Hardware Mouse MMIO (0xffff0400) with Left/Middle/Right click execution
//   - Persistent flat-directory Oberon FS on 512B Block Disk DMA (0xffff0300)
//   - Typed heap with live Mark-and-Sweep GC (System.Collect)
//   - Dynamic module registry and live M.P command dispatcher
#include "autoconf.h"

// Hardware MMIO bases (webMARS System Mode)
#define MMIO_BASE       0xffff0000
#define BITMAP_BASE     0xffff0020
#define PIC_BASE        0xffff0100
#define UART_BASE       0xffff0200
#define DISK_BASE       0xffff0300
#define MOUSE_BASE      0xffff0400

// Framebuffer configuration (640x512 display with 2x2 units => 320x256 logical pixels)
#define FB_DISP_W       640
#define FB_DISP_H       512
#define FB_UNIT_W       2
#define FB_UNIT_H       2
#define FB_W            320
#define FB_H            256
#define FB_VADDR        0x90100000
#define FB_PADDR        0x10100000
#define CHAR_W          6
#define CHAR_H          8

// Authentic ETH Oberon + crisp accent palette (0x00RRGGBB)
#define COL_PAPER       0x00f5f4ee
#define COL_WHITE       0x00ffffff
#define COL_INK         0x00141820
#define COL_MUTED       0x00525c6b
#define COL_TITLE_ACT   0x002c4d7e
#define COL_TITLE_IDLE  0x00cfd5de
#define COL_TITLE_TXT   0x00ffffff
#define COL_BORDER      0x002a313c
#define COL_CMD         0x00104e9e
#define COL_SELECT      0x00cfe0fc
#define COL_CARET       0x00c8372d
#define COL_OK          0x001c7c48
#define COL_WARN        0x00b06a00
#define COL_GRID        0x00deded6

// Oberon Desktop Layout (two tiled tracks)
#define BAR_H           11
#define SYS_X           1
#define SYS_W           137
#define DIV_X           138
#define USR_X           140
#define USR_W           179
#define TRACK_Y         12
#define TRACK_H         243

// Viewer kinds & limits
#define MAX_VIEWERS     4
#define V_LOG           0
#define V_TOOL          1
#define V_EDIT          2
#define V_DRAW          3

#define VK_TEXT         1
#define VK_DRAW         2

#define TRACK_SYS       0
#define TRACK_USR       1

// Oberon File System on Block Disk DMA
#define OB_FS_MAGIC     0x4f424552
#define OB_FS_VER       1
#define OB_BSIZE        512
#define OB_MAX_FILES    16
#define OB_SB_LBA       0
#define OB_DIR_LBA      1
#define OB_DATA_START   4
#define OB_MAX_BLOCKS   96
#define OB_NAME_LEN     20

// Typed Heap & Mark-and-Sweep GC
#define OB_HEAP_SLOTS   48
#define OB_SLOT_BYTES   64
#define OB_TYPE_FREE    0
#define OB_TYPE_TEXT    1
#define OB_TYPE_VIEWER  2
#define OB_TYPE_MSG     3
#define OB_TYPE_GRAPH   4

// Module Registry
#define OB_MAX_MODULES  12

// Text buffers
#define MAX_TEXTS       5
#define TEXT_CAP        1024

// Mouse button bits (0xffff0400)
#define MOUSE_LEFT      1
#define MOUSE_MID       2
#define MOUSE_RIGHT     4

#define MEV_MOVE        1
#define MEV_DOWN        2
#define MEV_UP          3

struct ObFileEntry {
  int used;
  int start_lba;
  int sectors;
  int byte_len;
  int flags;
  int mod_tick;
  char name[20];
};

struct ObHeapSlot {
  int used;
  int marked;
  int type_tag;
  int ref_slot;
  int payload;
  char data[64];
};

struct ObModule {
  int loaded;
  int pinned;
  int refcount;
  int cmd_count;
  char name[16];
  char desc[24];
};

struct ObText {
  int used;
  int len;
  int caret;
  int sel_beg;
  int sel_end;
  int dirty;
  int scroll_row;
  char filename[20];
  char buf[1024];
};

struct ObViewer {
  int open;
  int track;
  int kind;
  int text_id;
  int x;
  int y;
  int w;
  int h;
  int maximized;
  int focused;
  char title[24];
};

// boot.s
int cpu_read_prid(void);
int cpu_read_count(void);
void cpu_arm_timer(int delta);
void cpu_enable_irq(void);
void cpu_disable_irq(void);
void cpu_wait(void);
void cpu_halt(void);
void fb_fill_rect_asm(int base, int x, int y, int w, int h, int color);
void fb_draw_glyph_asm(int base, int x, int y, int *rows_ptr, int fg, int bg);
void fb_put_pixel_asm(int base, int x, int y, int color);
int fb_get_pixel_asm(int base, int x, int y);

// display.c
void Display_Init(void);
void Display_Clear(int color);
void Display_Dot(int x, int y, int color);
void Display_Fill(int x, int y, int w, int h, int color);
void Display_Rect(int x, int y, int w, int h, int color);
void Display_Line(int x0, int y0, int x1, int y1, int color);
void Display_Circle(int cx, int cy, int r, int color);
void Display_Char(int x, int y, int ch, int fg, int bg);
void Display_String(int x, int y, char *s, int fg, int bg);
void Display_StringMax(int x, int y, char *s, int max_chars, int fg, int bg);
void Display_CursorHide(void);
void Display_CursorShow(int x, int y);
void Display_CursorMove(int x, int y);
int Display_PaletteColor(int idx);

// input.c
void Input_Init(void);
void Input_PutChar(int c);
void Input_PutStr(char *s);
void Input_PutInt(int n);
void Input_PutHex(int v);
int Input_PollChar(void);
int Input_PollMouse(int *kind_out, int *btn_out, int *x_out, int *y_out);
int Input_MouseX(void);
int Input_MouseY(void);
int Input_MouseButtons(void);

// files.c
int Files_Init(void);
int Files_Format(int seed_defaults);
int Files_Find(char *name);
int Files_Read(char *name, char *out, int max_len);
int Files_Write(char *name, char *src, int len);
int Files_Delete(char *name);
int Files_Count(void);
struct ObFileEntry *Files_Entry(int idx);
int Files_FreeSectors(void);
int Files_Reads(void);
int Files_Writes(void);
int Files_Generation(void);

// kernel.c
void Kernel_Init(void);
int Kernel_Alloc(int type_tag, int ref_slot, int payload, char *tag_text);
int Kernel_Collect(void);
int Kernel_UsedSlots(void);
int Kernel_FreeSlots(void);
int Kernel_GcRuns(void);
int Kernel_LastReclaimed(void);
int Kernel_ModulesCount(void);
struct ObModule *Kernel_Module(int idx);
int Kernel_FindModule(char *name);
int Kernel_LoadModule(char *name);
int Kernel_FreeModule(char *name);
void Kernel_SetRootViewerText(int slot);
int Kernel_UptimeTicks(void);
void oberon_tick(void);

// Common string helpers (kernel.c)
int ob_strlen(char *s);
int ob_streq(char *a, char *b);
int ob_strncmp_eq(char *a, char *b, int n);
void ob_strcpy(char *dst, char *src, int max_len);
void ob_append(char *dst, char *src, int max_len);
void ob_append_int(char *dst, int val, int max_len);
int ob_parse_int(char *s, int *out_val);

// texts.c
void Texts_Init(void);
struct ObText *Texts_Get(int id);
void Texts_Clear(int id);
void Texts_Set(int id, char *src);
void Texts_Append(int id, char *src);
void Texts_AppendLine(int id, char *src);
void Texts_InsertChar(int id, int ch);
void Texts_Backspace(int id);
int Texts_ExtractCommand(int id, int col, int row, char *cmd_out, int cmd_max, char *arg_out, int arg_max);
int Texts_GetWordAt(int id, int col, int row, int *beg_out, int *end_out);
int Texts_LoadFile(int id, char *filename);
int Texts_StoreFile(int id);
void Texts_SetClip(char *src);
char *Texts_GetClip(void);
int Texts_IsCommandToken(char *word);

// viewers.c
void Viewers_Init(void);
struct ObViewer *Viewers_Get(int id);
void Viewers_Layout(void);
void Viewers_DrawTopBar(void);
void Viewers_DrawViewer(int id);
void Viewers_DrawAll(void);
void Viewers_DrawDemo(void);
void Viewers_DrawClear(void);
void Viewers_SetDrawColor(int idx);
int Viewers_GetDrawColor(void);
void Viewers_Focus(int id);
int Viewers_Focused(void);
void Viewers_ToggleGrow(int id);
void Viewers_Close(int id);
void Viewers_Open(int id);
void Viewers_HandleMouse(int kind, int changed_btn, int cur_btn, int x, int y);
void Viewers_HandleKey(int ch);
void Viewers_Log(char *msg);
void Viewers_LogBegin(void);
void Viewers_LogEnd(void);
void Viewers_LogInt(char *prefix, int val, char *suffix);
void Viewers_RefreshClock(void);
int Viewers_LastClickCmd(char *out, int max_len);

// apps.c
void Apps_Init(void);
int Apps_ExecCommand(char *cmd, char *arg);
int Apps_ExecLine(char *line);
int Apps_EvalExpr(char *expr, int *ok_out);
int Apps_Running(void);
void Apps_RequestHalt(void);
