// Oberon System MIPS32 — Two-track tiled desktop window manager (Viewers)
// Renders System.Log, System.Tool, Oberon.Guide (editor), and Draw.Frame
// Dispatches Left (caret/draw/buttons), Middle/Shift+Left (M.P exec), Right (select)
#include "oberon.h"

static struct ObViewer viewers[MAX_VIEWERS];
static int focused_id = V_EDIT;
static int draw_color_idx = 1; // ETH Blue default
static int draw_last_x = -1;
static int draw_last_y = -1;
static char last_click_cmd[40];

static void format_top_bar(char *out, int max_len) {
  ob_strcpy(out, "OBERON MIPS32", max_len);
  ob_append(out, "  t:", max_len);
  ob_append_int(out, Kernel_UptimeTicks(), max_len);
  ob_append(out, "  gc:", max_len);
  ob_append_int(out, Kernel_GcRuns(), max_len);
  ob_append(out, "  fs:", max_len);
  ob_append_int(out, Files_Count(), max_len);
  ob_append(out, "  m:", max_len);
  ob_append_int(out, Input_MouseX(), max_len);
  ob_append(out, ",", max_len);
  ob_append_int(out, Input_MouseY(), max_len);
}

void Viewers_Init(void) {
  viewers[V_LOG].open = 1;
  viewers[V_LOG].track = TRACK_SYS;
  viewers[V_LOG].kind = VK_TEXT;
  viewers[V_LOG].text_id = V_LOG;
  viewers[V_LOG].maximized = 0;
  viewers[V_LOG].focused = 0;
  ob_strcpy(viewers[V_LOG].title, "System.Log", 24);

  viewers[V_TOOL].open = 1;
  viewers[V_TOOL].track = TRACK_SYS;
  viewers[V_TOOL].kind = VK_TEXT;
  viewers[V_TOOL].text_id = V_TOOL;
  viewers[V_TOOL].maximized = 0;
  viewers[V_TOOL].focused = 0;
  ob_strcpy(viewers[V_TOOL].title, "System.Tool", 24);

  viewers[V_EDIT].open = 1;
  viewers[V_EDIT].track = TRACK_USR;
  viewers[V_EDIT].kind = VK_TEXT;
  viewers[V_EDIT].text_id = V_EDIT;
  viewers[V_EDIT].maximized = 0;
  viewers[V_EDIT].focused = 1;
  ob_strcpy(viewers[V_EDIT].title, "Oberon.Guide", 24);

  viewers[V_DRAW].open = 1;
  viewers[V_DRAW].track = TRACK_USR;
  viewers[V_DRAW].kind = VK_DRAW;
  viewers[V_DRAW].text_id = -1;
  viewers[V_DRAW].maximized = 0;
  viewers[V_DRAW].focused = 0;
  ob_strcpy(viewers[V_DRAW].title, "Draw.Frame", 24);

  focused_id = V_EDIT;
  draw_color_idx = 1;
  draw_last_x = -1;
  draw_last_y = -1;
  last_click_cmd[0] = 0;
  Viewers_Layout();
}

struct ObViewer *Viewers_Get(int id) {
  if (id < 0 || id >= MAX_VIEWERS) return 0;
  return &viewers[id];
}

static void layout_track(int track, int x, int w, int id_top, int id_bot) {
  int top_open = viewers[id_top].open;
  int bot_open = viewers[id_bot].open;
  if (viewers[id_top].maximized && top_open) {
    viewers[id_top].x = x;
    viewers[id_top].y = TRACK_Y;
    viewers[id_top].w = w;
    viewers[id_top].h = TRACK_H;
    return;
  }
  if (viewers[id_bot].maximized && bot_open) {
    viewers[id_bot].x = x;
    viewers[id_bot].y = TRACK_Y;
    viewers[id_bot].w = w;
    viewers[id_bot].h = TRACK_H;
    return;
  }
  if (top_open && bot_open) {
    int h_top = track == TRACK_SYS ? 112 : 144;
    viewers[id_top].x = x;
    viewers[id_top].y = TRACK_Y;
    viewers[id_top].w = w;
    viewers[id_top].h = h_top;

    viewers[id_bot].x = x;
    viewers[id_bot].y = TRACK_Y + h_top + 1;
    viewers[id_bot].w = w;
    viewers[id_bot].h = TRACK_H - h_top - 1;
  } else if (top_open) {
    viewers[id_top].x = x;
    viewers[id_top].y = TRACK_Y;
    viewers[id_top].w = w;
    viewers[id_top].h = TRACK_H;
  } else if (bot_open) {
    viewers[id_bot].x = x;
    viewers[id_bot].y = TRACK_Y;
    viewers[id_bot].w = w;
    viewers[id_bot].h = TRACK_H;
  }
}

void Viewers_Layout(void) {
  layout_track(TRACK_SYS, SYS_X, SYS_W, V_LOG, V_TOOL);
  layout_track(TRACK_USR, USR_X, USR_W, V_EDIT, V_DRAW);
}

static int cursor_batch = 0;

static void draw_top_bar_raw(void) {
  Display_Fill(0, 0, FB_W, BAR_H, COL_TITLE_ACT);
  char bar[60];
  format_top_bar(bar, 60);
  Display_StringMax(4, 2, bar, 52, COL_TITLE_TXT, COL_TITLE_ACT);
  Display_Fill(0, BAR_H, FB_W, 1, COL_BORDER);
}

void Viewers_DrawTopBar(void) {
  if (!cursor_batch) Display_CursorHide();
  draw_top_bar_raw();
  if (!cursor_batch) Display_CursorShow(Input_MouseX(), Input_MouseY());
}

static void render_text_body(int id) {
  struct ObViewer *v = &viewers[id];
  struct ObText *t = Texts_Get(v->text_id);
  if (t == 0) return;

  int bx = v->x + 3;
  int by = v->y + 12;
  int bw = v->w - 6;
  int bh = v->h - 14;
  int cols = bw / CHAR_W;
  int rows = bh / CHAR_H;
  if (cols < 4 || rows < 1) return;

  // Auto-scroll Log viewer so newest lines are always visible
  if (id == V_LOG) {
    int total_rows = 1;
    int col = 0;
    int k = 0;
    while (k < t->len) {
      if (t->buf[k] == '\n') { total_rows = total_rows + 1; col = 0; }
      else {
        col = col + 1;
        if (col >= cols) { total_rows = total_rows + 1; col = 0; }
      }
      k = k + 1;
    }
    if (total_rows > rows) t->scroll_row = total_rows - rows;
    else t->scroll_row = 0;
  }

  int bg = v->focused ? COL_WHITE : COL_PAPER;
  Display_Fill(v->x + 1, v->y + 11, v->w - 2, v->h - 12, bg);

  int r = 0;
  int c = 0;
  int i = 0;
  char tok[32];
  int tok_is_cmd = 0;

  while (i < t->len) {
    int ch = t->buf[i];
    if (ch == '\n') {
      r = r + 1;
      c = 0;
      i = i + 1;
      tok_is_cmd = 0;
      continue;
    }
    // Peek word token color only on uppercase starts so clickable M.P commands pop in ETH blue
    if (c == 0 || t->buf[i - 1] == ' ' || t->buf[i - 1] == '\n') {
      if (ch >= 'A' && ch <= 'Z') {
        int j = i;
        int tn = 0;
        while (j < t->len && t->buf[j] != ' ' && t->buf[j] != '\n' && tn < 30) {
          tok[tn] = t->buf[j];
          tn = tn + 1;
          j = j + 1;
        }
        tok[tn] = 0;
        tok_is_cmd = Texts_IsCommandToken(tok);
      } else {
        tok_is_cmd = 0;
      }
    }
    int vis_r = r - t->scroll_row;
    if (vis_r >= 0 && vis_r < rows && c < cols) {
      int fg = tok_is_cmd ? COL_CMD : COL_INK;
      int cbg = bg;
      if (t->sel_beg >= 0 && i >= t->sel_beg && i < t->sel_end) {
        cbg = COL_SELECT;
      }
      if (ch != ' ' || cbg != bg) {
        Display_Char(bx + c * CHAR_W, by + vis_r * CHAR_H, ch, fg, cbg);
      }
      if (v->focused && i == t->caret && id == V_EDIT) {
        Display_Fill(bx + c * CHAR_W, by + vis_r * CHAR_H, 1, 7, COL_CARET);
      }
    }
    c = c + 1;
    if (c >= cols) {
      r = r + 1;
      c = 0;
    }
    i = i + 1;
  }

  // Draw caret if at end of focused editor buffer
  if (v->focused && id == V_EDIT && t->caret == t->len) {
    int vr = r - t->scroll_row;
    if (vr >= 0 && vr < rows && c < cols) {
      Display_Fill(bx + c * CHAR_W, by + vr * CHAR_H, 2, 7, COL_CARET);
    }
  }
}

void Viewers_DrawDemo(void) {
  struct ObViewer *v = &viewers[V_DRAW];
  if (!v->open) return;
  if (!cursor_batch) Display_CursorHide();
  int bx = v->x + 1;
  int by = v->y + 11;
  int bw = v->w - 2;
  int bh = v->h - 12;
  if (bw < 20 || bh < 20) return;

  Display_Fill(bx, by, bw, bh, COL_WHITE);
  // Subtle graph paper grid
  int gx = bx + 12;
  while (gx < bx + bw) {
    Display_Fill(gx, by, 1, bh, COL_GRID);
    gx = gx + 12;
  }
  int gy = by + 12;
  while (gy < by + bh) {
    Display_Fill(bx, gy, bw, 1, COL_GRID);
    gy = gy + 12;
  }

  int cx = bx + bw / 2;
  int cy = by + bh / 2;
  int rmax = bh / 2 - 8;
  if (rmax > 36) rmax = 36;

  // Concentric ETH Oberon geometric emblem
  Display_Circle(cx, cy, rmax, COL_TITLE_ACT);
  Display_Circle(cx, cy, (rmax * 2) / 3, COL_CMD);
  Display_Circle(cx, cy, rmax / 3, COL_CARET);

  // Diagonal sunburst rays
  Display_Line(cx - rmax, cy, cx + rmax, cy, COL_OK);
  Display_Line(cx, cy - rmax, cx, cy + rmax, COL_OK);
  Display_Line(cx - (rmax * 7) / 10, cy - (rmax * 7) / 10, cx + (rmax * 7) / 10, cy + (rmax * 7) / 10, COL_WARN);
  Display_Line(cx - (rmax * 7) / 10, cy + (rmax * 7) / 10, cx + (rmax * 7) / 10, cy - (rmax * 7) / 10, COL_WARN);

  // Color swatch strip in top-left of Draw.Frame
  int sw = 0;
  while (sw < 8) {
    Display_Fill(bx + 4 + sw * 9, by + 4, 7, 7, Display_PaletteColor(sw));
    if (sw == draw_color_idx) {
      Display_Rect(bx + 3 + sw * 9, by + 3, 9, 9, COL_INK);
    }
    sw = sw + 1;
  }
  Display_String(bx + 4, by + bh - 10, "Drag to paint", COL_MUTED, COL_WHITE);
  if (!cursor_batch) Display_CursorShow(Input_MouseX(), Input_MouseY());
}

void Viewers_DrawClear(void) {
  struct ObViewer *v = &viewers[V_DRAW];
  if (!v->open) return;
  Display_CursorHide();
  Display_Fill(v->x + 1, v->y + 11, v->w - 2, v->h - 12, COL_WHITE);
  int sw = 0;
  while (sw < 8) {
    Display_Fill(v->x + 5 + sw * 9, v->y + 15, 7, 7, Display_PaletteColor(sw));
    sw = sw + 1;
  }
  Display_CursorShow(Input_MouseX(), Input_MouseY());
}

void Viewers_DrawViewer(int id) {
  struct ObViewer *v = Viewers_Get(id);
  if (v == 0 || !v->open) return;
  if (!cursor_batch) Display_CursorHide();

  // Outer crisp border
  Display_Rect(v->x, v->y, v->w, v->h, COL_BORDER);

  // Title bar (authentic blue when focused, silver when idle)
  int tbg = v->focused ? COL_TITLE_ACT : COL_TITLE_IDLE;
  int tfg = v->focused ? COL_TITLE_TXT : COL_INK;
  Display_Fill(v->x + 1, v->y + 1, v->w - 2, 9, tbg);
  Display_Fill(v->x + 1, v->y + 10, v->w - 2, 1, COL_BORDER);

  int max_title = (v->w - 42) / CHAR_W;
  if (max_title < 4) max_title = 4;
  Display_StringMax(v->x + 4, v->y + 2, v->title, max_title, tfg, tbg);

  // Dirty marker for modified editor buffers
  if (id == V_EDIT && Texts_Get(V_EDIT)->dirty) {
    Display_Char(v->x + v->w - 40, v->y + 2, '*', COL_CARET, tbg);
  }
  // Title bar action buttons: [S]ave (for Edit), [G]row, [C]lose
  if (id == V_EDIT) {
    Display_Char(v->x + v->w - 30, v->y + 2, 'S', tfg, tbg);
  }
  Display_Char(v->x + v->w - 20, v->y + 2, 'G', tfg, tbg);
  Display_Char(v->x + v->w - 10, v->y + 2, 'X', tfg, tbg);

  if (v->kind == VK_TEXT) {
    render_text_body(id);
  } else if (v->kind == VK_DRAW) {
    Viewers_DrawDemo();
  }
  if (!cursor_batch) Display_CursorShow(Input_MouseX(), Input_MouseY());
}

void Viewers_DrawAll(void) {
  Display_CursorHide();
  cursor_batch = 1;
  // Thin paper margins + track divider only (viewers paint their own interiors)
  Display_Fill(0, BAR_H, 1, FB_H - BAR_H, COL_PAPER);
  Display_Fill(FB_W - 1, BAR_H, 1, FB_H - BAR_H, COL_PAPER);
  Display_Fill(0, FB_H - 1, FB_W, 1, COL_PAPER);
  Display_Fill(SYS_X, TRACK_Y + 112, SYS_W, 1, COL_PAPER);
  Display_Fill(USR_X, TRACK_Y + 144, USR_W, 1, COL_PAPER);
  Display_Fill(DIV_X, BAR_H, 2, FB_H - BAR_H, COL_BORDER);
  draw_top_bar_raw();
  int i = 0;
  while (i < MAX_VIEWERS) {
    if (viewers[i].open) {
      int peer = i == V_LOG ? V_TOOL : (i == V_TOOL ? V_LOG : (i == V_EDIT ? V_DRAW : V_EDIT));
      if (!viewers[peer].maximized || !viewers[peer].open) {
        Viewers_DrawViewer(i);
      }
    }
    i = i + 1;
  }
  cursor_batch = 0;
  Display_CursorShow(Input_MouseX(), Input_MouseY());
}

static void draw_viewer_title_only(int id) {
  struct ObViewer *v = Viewers_Get(id);
  if (v == 0 || !v->open) return;
  if (!cursor_batch) Display_CursorHide();
  int tbg = v->focused ? COL_TITLE_ACT : COL_TITLE_IDLE;
  int tfg = v->focused ? COL_TITLE_TXT : COL_INK;
  Display_Fill(v->x + 1, v->y + 1, v->w - 2, 9, tbg);
  Display_Fill(v->x + 1, v->y + 10, v->w - 2, 1, COL_BORDER);
  int max_title = (v->w - 42) / CHAR_W;
  if (max_title < 4) max_title = 4;
  Display_StringMax(v->x + 4, v->y + 2, v->title, max_title, tfg, tbg);
  if (id == V_EDIT && Texts_Get(V_EDIT)->dirty) {
    Display_Char(v->x + v->w - 40, v->y + 2, '*', COL_CARET, tbg);
  }
  if (id == V_EDIT) {
    Display_Char(v->x + v->w - 30, v->y + 2, 'S', tfg, tbg);
  }
  Display_Char(v->x + v->w - 20, v->y + 2, 'G', tfg, tbg);
  Display_Char(v->x + v->w - 10, v->y + 2, 'X', tfg, tbg);
  if (!cursor_batch) Display_CursorShow(Input_MouseX(), Input_MouseY());
}

void Viewers_Focus(int id) {
  if (id < 0 || id >= MAX_VIEWERS || !viewers[id].open) return;
  int old = focused_id;
  if (old == id) return;
  focused_id = id;
  int i = 0;
  while (i < MAX_VIEWERS) {
    viewers[i].focused = (i == id);
    i = i + 1;
  }
  // Only repaint title bars on focus change (preserves Draw.Frame artwork and skips slow full-body repaints)
  if (viewers[old].open) draw_viewer_title_only(old);
  draw_viewer_title_only(id);
}

int Viewers_Focused(void) { return focused_id; }

void Viewers_ToggleGrow(int id) {
  struct ObViewer *v = Viewers_Get(id);
  if (v == 0 || !v->open) return;
  v->maximized = !v->maximized;
  Viewers_Layout();
  Viewers_DrawAll();
}

void Viewers_Close(int id) {
  if (id == V_LOG || id == V_TOOL) {
    // Keep System track alive; toggle collapse via maximize on peer instead
    Viewers_Log("System viewers stay pinned");
    return;
  }
  viewers[id].open = 0;
  viewers[id].maximized = 0;
  Viewers_Layout();
  Viewers_DrawAll();
}

void Viewers_Open(int id) {
  if (id < 0 || id >= MAX_VIEWERS) return;
  if (viewers[id].open && !viewers[id].maximized) {
    int peer = id == V_LOG ? V_TOOL : (id == V_TOOL ? V_LOG : (id == V_EDIT ? V_DRAW : V_EDIT));
    if (!viewers[peer].maximized) {
      Viewers_Focus(id);
      return;
    }
  }
  viewers[id].open = 1;
  viewers[id].maximized = 0;
  Viewers_Layout();
  Viewers_DrawAll();
  Viewers_Focus(id);
}

void Viewers_SetDrawColor(int idx) {
  draw_color_idx = idx & 7;
  Viewers_DrawViewer(V_DRAW);
}

int Viewers_GetDrawColor(void) { return draw_color_idx; }

static int hit_viewer(int x, int y) {
  int i = 0;
  while (i < MAX_VIEWERS) {
    struct ObViewer *v = &viewers[i];
    if (!v->open) { i = i + 1; continue; }
    int peer = i == V_LOG ? V_TOOL : (i == V_TOOL ? V_LOG : (i == V_EDIT ? V_DRAW : V_EDIT));
    if (viewers[peer].open && viewers[peer].maximized) { i = i + 1; continue; }
    if (x >= v->x && x < v->x + v->w && y >= v->y && y < v->y + v->h) return i;
    i = i + 1;
  }
  return -1;
}

void Viewers_HandleMouse(int kind, int changed_btn, int cur_btn, int x, int y) {
  Display_CursorMove(x, y);

  // Drag-paint inside Draw.Frame when Left button held
  if (kind == MEV_MOVE && (cur_btn & MOUSE_LEFT) != 0) {
    int id = hit_viewer(x, y);
    if (id == V_DRAW && y >= viewers[V_DRAW].y + 12) {
      Display_CursorHide();
      if (draw_last_x >= 0 && draw_last_y >= 0) {
        Display_Line(draw_last_x, draw_last_y, x, y, Display_PaletteColor(draw_color_idx));
      } else {
        Display_Fill(x, y, 2, 2, Display_PaletteColor(draw_color_idx));
      }
      Display_CursorShow(x, y);
      draw_last_x = x;
      draw_last_y = y;
    }
    return;
  }

  if (kind == MEV_UP) {
    draw_last_x = -1;
    draw_last_y = -1;
    return;
  }

  if (kind != MEV_DOWN) return;

  int id = hit_viewer(x, y);
  if (id < 0) return;
  struct ObViewer *v = &viewers[id];

  // Title bar clicks: [S] Store, [G] Grow, [X] Close
  if (y >= v->y && y <= v->y + 10) {
    if (x >= v->x + v->w - 12) {
      Viewers_Close(id);
      return;
    }
    if (x >= v->x + v->w - 22 && x < v->x + v->w - 12) {
      Viewers_ToggleGrow(id);
      return;
    }
    if (id == V_EDIT && x >= v->x + v->w - 32 && x < v->x + v->w - 22) {
      Apps_ExecCommand("Edit.Store", "");
      return;
    }
    Viewers_Focus(id);
    return;
  }

  // Body click in Draw.Frame
  if (v->kind == VK_DRAW) {
    Viewers_Focus(id);
    // Palette swatch click
    int bx = v->x + 1;
    int by = v->y + 11;
    if (y >= by + 3 && y <= by + 12 && x >= bx + 3 && x < bx + 76) {
      int sw = (x - (bx + 4)) / 9;
      if (sw >= 0 && sw < 8) {
        draw_color_idx = sw;
        Viewers_LogInt("Draw color ", sw, "");
        return;
      }
    }
    Display_CursorHide();
    Display_Fill(x, y, 2, 2, Display_PaletteColor(draw_color_idx));
    Display_CursorShow(x, y);
    draw_last_x = x;
    draw_last_y = y;
    return;
  }

  // Body click in Text Viewer
  int col = (x - (v->x + 3)) / CHAR_W;
  int row = (y - (v->y + 12)) / CHAR_H;
  if (col < 0) col = 0;
  if (row < 0) row = 0;

  // Middle click (or Shift+Left / Ctrl+Left): execute Oberon M.P command under cursor!
  if ((changed_btn & MOUSE_MID) != 0) {
    char cmd[32];
    char arg[32];
    if (Texts_ExtractCommand(id, col, row, cmd, 32, arg, 32)) {
      ob_strcpy(last_click_cmd, cmd, 40);
      Apps_ExecCommand(cmd, arg);
    } else {
      Viewers_Log("No M.P cmd here");
    }
    return;
  }

  // Right click: select word into clip buffer
  if ((changed_btn & MOUSE_RIGHT) != 0) {
    int b = 0;
    int e = 0;
    if (Texts_GetWordAt(id, col, row, &b, &e)) {
      struct ObText *t = Texts_Get(id);
      t->sel_beg = b;
      t->sel_end = e;
      char w[32];
      int n = e - b;
      if (n > 30) n = 30;
      int k = 0;
      while (k < n) { w[k] = t->buf[b + k]; k = k + 1; }
      w[n] = 0;
      Texts_SetClip(w);
      Viewers_DrawViewer(id);
    }
    return;
  }

  // Left click: focus viewer
  Viewers_Focus(id);
}

void Viewers_HandleKey(int ch) {
  if (focused_id != V_EDIT || !viewers[V_EDIT].open) return;
  if (ch == 8 || ch == 127) {
    Texts_Backspace(V_EDIT);
  } else if (ch == 13 || ch == 10) {
    Texts_InsertChar(V_EDIT, '\n');
  } else if (ch >= 32 && ch < 127) {
    Texts_InsertChar(V_EDIT, ch);
  }
  Viewers_DrawViewer(V_EDIT);
}

static int log_batch = 0;

void Viewers_Log(char *msg) {
  Texts_AppendLine(V_LOG, msg);
  Input_PutStr("[oberon] ");
  Input_PutStr(msg);
  Input_PutStr("\r\n");
  if (!log_batch && viewers[V_LOG].open) Viewers_DrawViewer(V_LOG);
}

void Viewers_LogBegin(void) {
  log_batch = 1;
}

void Viewers_LogEnd(void) {
  log_batch = 0;
  if (viewers[V_LOG].open) Viewers_DrawViewer(V_LOG);
}

void Viewers_LogInt(char *prefix, int val, char *suffix) {
  char line[64];
  ob_strcpy(line, prefix, 64);
  ob_append_int(line, val, 64);
  if (suffix != 0 && suffix[0] != 0) ob_append(line, suffix, 64);
  Viewers_Log(line);
}

static void draw_top_bar_clock_only(void) {
  int cur_on_bar = Input_MouseY() < BAR_H + 2;
  if (!cursor_batch && cur_on_bar) Display_CursorHide();
  char bar[60];
  format_top_bar(bar, 60);
  // Repaint only the changing telemetry suffix (keep static title untouched)
  int len = ob_strlen(bar);
  if (len > 15) {
    Display_Fill(4 + 15 * CHAR_W, 2, FB_W - (4 + 15 * CHAR_W), 8, COL_TITLE_ACT);
    Display_StringMax(4 + 15 * CHAR_W, 2, &bar[15], 37, COL_TITLE_TXT, COL_TITLE_ACT);
  }
  if (!cursor_batch && cur_on_bar) Display_CursorShow(Input_MouseX(), Input_MouseY());
}

void Viewers_RefreshClock(void) {
  draw_top_bar_clock_only();
}

int Viewers_LastClickCmd(char *out, int max_len) {
  if (out == 0 || max_len <= 0) return 0;
  ob_strcpy(out, last_click_cmd, max_len);
  return last_click_cmd[0] != 0;
}
