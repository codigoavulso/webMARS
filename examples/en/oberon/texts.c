// Oberon System MIPS32 — Text buffers, caret editing, and M.P command extraction
// Supports highlighting and clicking Module.Procedure tokens anywhere in any viewer
#include "oberon.h"

static struct ObText texts[MAX_TEXTS];
static char clip_buf[256];

static int is_token_char(int ch) {
  if (ch >= 'A' && ch <= 'Z') return 1;
  if (ch >= 'a' && ch <= 'z') return 1;
  if (ch >= '0' && ch <= '9') return 1;
  if (ch == '.' || ch == '_' || ch == '-' || ch == '+') return 1;
  if (ch == '*' || ch == '/' || ch == '(' || ch == ')') return 1;
  if (ch == '%') return 1;
  return 0;
}

static int is_ident_char(int ch) {
  if (ch >= 'A' && ch <= 'Z') return 1;
  if (ch >= 'a' && ch <= 'z') return 1;
  if (ch >= '0' && ch <= '9') return 1;
  if (ch == '_' || ch == '.') return 1;
  return 0;
}

void Texts_Init(void) {
  int i = 0;
  while (i < MAX_TEXTS) {
    texts[i].used = 1;
    texts[i].len = 0;
    texts[i].caret = 0;
    texts[i].sel_beg = -1;
    texts[i].sel_end = -1;
    texts[i].dirty = 0;
    texts[i].scroll_row = 0;
    texts[i].filename[0] = 0;
    texts[i].buf[0] = 0;
    i = i + 1;
  }
  clip_buf[0] = 0;
}

struct ObText *Texts_Get(int id) {
  if (id < 0 || id >= MAX_TEXTS) return 0;
  return &texts[id];
}

void Texts_Clear(int id) {
  struct ObText *t = Texts_Get(id);
  if (t == 0) return;
  t->len = 0;
  t->caret = 0;
  t->sel_beg = -1;
  t->sel_end = -1;
  t->scroll_row = 0;
  t->dirty = 1;
  t->buf[0] = 0;
}

void Texts_Set(int id, char *src) {
  struct ObText *t = Texts_Get(id);
  if (t == 0) return;
  ob_strcpy(t->buf, src != 0 ? src : "", TEXT_CAP);
  t->len = ob_strlen(t->buf);
  t->caret = t->len;
  t->sel_beg = -1;
  t->sel_end = -1;
  t->scroll_row = 0;
  t->dirty = 0;
}

void Texts_Append(int id, char *src) {
  struct ObText *t = Texts_Get(id);
  if (t == 0 || src == 0) return;
  int slen = ob_strlen(src);
  // Keep System.Log rolling cleanly when nearing buffer cap
  if (t->len + slen >= TEXT_CAP - 4) {
    int cut = TEXT_CAP / 2;
    while (cut < t->len && t->buf[cut] != '\n') cut = cut + 1;
    if (cut < t->len) cut = cut + 1;
    int dst = 0;
    int src_i = cut;
    while (src_i < t->len) {
      t->buf[dst] = t->buf[src_i];
      dst = dst + 1;
      src_i = src_i + 1;
    }
    t->buf[dst] = 0;
    t->len = dst;
    if (t->caret > t->len) t->caret = t->len;
  }
  ob_append(t->buf, src, TEXT_CAP);
  t->len = ob_strlen(t->buf);
  t->caret = t->len;
}

void Texts_AppendLine(int id, char *src) {
  Texts_Append(id, src);
  Texts_Append(id, "\n");
}

void Texts_InsertChar(int id, int ch) {
  struct ObText *t = Texts_Get(id);
  if (t == 0) return;
  if (t->len >= TEXT_CAP - 2) return;
  if (t->caret < 0) t->caret = 0;
  if (t->caret > t->len) t->caret = t->len;
  int i = t->len;
  while (i > t->caret) {
    t->buf[i] = t->buf[i - 1];
    i = i - 1;
  }
  t->buf[t->caret] = ch;
  t->len = t->len + 1;
  t->caret = t->caret + 1;
  t->buf[t->len] = 0;
  t->dirty = 1;
}

void Texts_Backspace(int id) {
  struct ObText *t = Texts_Get(id);
  if (t == 0 || t->caret <= 0 || t->len <= 0) return;
  int i = t->caret - 1;
  while (i < t->len - 1) {
    t->buf[i] = t->buf[i + 1];
    i = i + 1;
  }
  t->len = t->len - 1;
  t->caret = t->caret - 1;
  t->buf[t->len] = 0;
  t->dirty = 1;
}

static int index_at_pos(struct ObText *t, int target_col, int target_row, int wrap_cols) {
  if (t == 0 || wrap_cols < 4) return -1;
  int r = 0;
  int c = 0;
  int i = 0;
  int line_start = 0;
  while (i < t->len) {
    if (r == target_row && c == target_col) return i;
    int ch = t->buf[i];
    if (ch == '\n') {
      if (r == target_row) return i > line_start ? i - 1 : i;
      r = r + 1;
      c = 0;
      line_start = i + 1;
    } else {
      c = c + 1;
      if (c >= wrap_cols) {
        if (r == target_row) return i;
        r = r + 1;
        c = 0;
        line_start = i + 1;
      }
    }
    i = i + 1;
  }
  if (r == target_row) return t->len;
  return -1;
}

int Texts_IsCommandToken(char *word) {
  if (word == 0 || word[0] < 'A' || word[0] > 'Z') return 0;
  int dot = -1;
  int i = 0;
  while (word[i] != 0) {
    if (word[i] == '.') {
      if (dot >= 0) return 0;
      dot = i;
    } else if (!is_ident_char(word[i])) {
      return 0;
    }
    i = i + 1;
  }
  if (dot <= 0 || word[dot + 1] < 'A' || word[dot + 1] > 'Z') return 0;
  // Known command module prefixes (keeps filenames like Hello.Mod/Notes.Txt distinct!)
  if (ob_strncmp_eq(word, "System.", 7)) return 1;
  if (ob_strncmp_eq(word, "Edit.", 5)) return 1;
  if (ob_strncmp_eq(word, "Draw.", 5)) {
    if (ob_streq(word, "Draw.Frame")) return 0;
    return 1;
  }
  if (ob_strncmp_eq(word, "Modules.", 8)) return 1;
  if (ob_strncmp_eq(word, "Disk.", 5)) return 1;
  if (ob_strncmp_eq(word, "Calc.", 5)) return 1;
  return 0;
}

int Texts_GetWordAt(int id, int col, int row, int *beg_out, int *end_out) {
  struct ObText *t = Texts_Get(id);
  if (t == 0) return 0;
  int wrap = id == V_EDIT ? 28 : 21;
  int pos = index_at_pos(t, col, row + t->scroll_row, wrap);
  if (pos < 0 || pos >= t->len) return 0;
  if (!is_token_char(t->buf[pos])) return 0;
  int b = pos;
  while (b > 0 && is_ident_char(t->buf[b - 1])) b = b - 1;
  int e = pos;
  while (e < t->len && is_ident_char(t->buf[e])) e = e + 1;
  if (beg_out != 0) *beg_out = b;
  if (end_out != 0) *end_out = e;
  return e > b;
}

int Texts_ExtractCommand(int id, int col, int row, char *cmd_out, int cmd_max, char *arg_out, int arg_max) {
  struct ObText *t = Texts_Get(id);
  if (t == 0 || cmd_out == 0 || cmd_max <= 0) return 0;
  cmd_out[0] = 0;
  if (arg_out != 0 && arg_max > 0) arg_out[0] = 0;
  int b = 0;
  int e = 0;
  if (!Texts_GetWordAt(id, col, row, &b, &e)) return 0;
  int n = e - b;
  if (n >= cmd_max) n = cmd_max - 1;
  int i = 0;
  while (i < n) {
    cmd_out[i] = t->buf[b + i];
    i = i + 1;
  }
  cmd_out[n] = 0;
  if (!Texts_IsCommandToken(cmd_out)) return 0;

  // Grab optional following argument token on the same line
  if (arg_out != 0 && arg_max > 0) {
    int p = e;
    while (p < t->len && t->buf[p] == ' ') p = p + 1;
    int a = 0;
    while (p < t->len && t->buf[p] != ' ' && t->buf[p] != '\n' && a < arg_max - 1) {
      arg_out[a] = t->buf[p];
      a = a + 1;
      p = p + 1;
    }
    arg_out[a] = 0;
  }
  return 1;
}

int Texts_LoadFile(int id, char *filename) {
  struct ObText *t = Texts_Get(id);
  if (t == 0 || filename == 0) return -1;
  int n = Files_Read(filename, t->buf, TEXT_CAP);
  if (n < 0) return -1;
  t->len = n;
  t->caret = 0;
  t->sel_beg = -1;
  t->sel_end = -1;
  t->scroll_row = 0;
  t->dirty = 0;
  ob_strcpy(t->filename, filename, OB_NAME_LEN);
  return n;
}

int Texts_StoreFile(int id) {
  struct ObText *t = Texts_Get(id);
  if (t == 0 || t->filename[0] == 0) return -1;
  int r = Files_Write(t->filename, t->buf, t->len);
  if (r >= 0) t->dirty = 0;
  return r;
}

void Texts_SetClip(char *src) {
  ob_strcpy(clip_buf, src != 0 ? src : "", 256);
}

char *Texts_GetClip(void) {
  return clip_buf;
}
