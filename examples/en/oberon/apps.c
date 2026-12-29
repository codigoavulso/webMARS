// Oberon System MIPS32 — Built-in command modules & Calc expression evaluator
// Dispatches System.*, Edit.*, Draw.*, Modules.*, Disk.*, and Calc.* commands
#include "oberon.h"

static int apps_running = 1;
static char *expr_ptr = 0;
static int expr_ok = 1;

void Apps_Init(void) {
  apps_running = 1;
}

int Apps_Running(void) { return apps_running; }
void Apps_RequestHalt(void) { apps_running = 0; }

// Recursive-descent integer expression evaluator for Calc.Eval
static void expr_skip_ws(void) {
  while (expr_ptr[0] == ' ') expr_ptr = expr_ptr + 1;
}

static int parse_expr(void);

static int parse_factor(void) {
  expr_skip_ws();
  int neg = 0;
  if (expr_ptr[0] == '-') { neg = 1; expr_ptr = expr_ptr + 1; }
  else if (expr_ptr[0] == '+') { expr_ptr = expr_ptr + 1; }
  int val = 0;
  if (expr_ptr[0] == '(') {
    expr_ptr = expr_ptr + 1;
    val = parse_expr();
    expr_skip_ws();
    if (expr_ptr[0] == ')') expr_ptr = expr_ptr + 1;
    else expr_ok = 0;
  } else if (expr_ptr[0] >= '0' && expr_ptr[0] <= '9') {
    while (expr_ptr[0] >= '0' && expr_ptr[0] <= '9') {
      val = val * 10 + (expr_ptr[0] - '0');
      expr_ptr = expr_ptr + 1;
    }
  } else {
    expr_ok = 0;
  }
  return neg ? -val : val;
}

static int parse_term(void) {
  int left = parse_factor();
  while (1) {
    expr_skip_ws();
    char op = expr_ptr[0];
    if (op != '*' && op != '/' && op != '%') break;
    expr_ptr = expr_ptr + 1;
    int right = parse_factor();
    if (op == '*') left = left * right;
    else if (right == 0) { expr_ok = 0; return 0; }
    else if (op == '/') left = left / right;
    else left = left % right;
  }
  return left;
}

static int parse_expr(void) {
  int left = parse_term();
  while (1) {
    expr_skip_ws();
    char op = expr_ptr[0];
    if (op != '+' && op != '-') break;
    expr_ptr = expr_ptr + 1;
    int right = parse_term();
    if (op == '+') left = left + right;
    else left = left - right;
  }
  return left;
}

int Apps_EvalExpr(char *expr, int *ok_out) {
  expr_ptr = expr;
  expr_ok = 1;
  int res = parse_expr();
  expr_skip_ws();
  if (expr_ptr[0] != 0) expr_ok = 0;
  if (ok_out != 0) *ok_out = expr_ok;
  return res;
}

static void cmd_system_state(void) {
  // Allocate a temporary unrooted message to demonstrate real GC reclamation later
  Kernel_Alloc(OB_TYPE_MSG, -1, Kernel_UptimeTicks(), "state-msg");
  Viewers_LogBegin();
  char line[64];
  ob_strcpy(line, "Heap ", 64);
  ob_append_int(line, Kernel_UsedSlots(), 64);
  ob_append(line, "/", 64);
  ob_append_int(line, OB_HEAP_SLOTS, 64);
  ob_append(line, " GC:", 64);
  ob_append_int(line, Kernel_GcRuns(), 64);
  Viewers_Log(line);

  ob_strcpy(line, "FS ", 64);
  ob_append_int(line, Files_Count(), 64);
  ob_append(line, " files, free ", 64);
  ob_append_int(line, Files_FreeSectors(), 64);
  ob_append(line, "s", 64);
  Viewers_Log(line);
  Viewers_LogEnd();
}

static void cmd_system_dir(void) {
  Viewers_LogBegin();
  Viewers_Log("Directory (OBER FS):");
  int i = 0;
  while (i < OB_MAX_FILES) {
    struct ObFileEntry *e = Files_Entry(i);
    if (e != 0 && e->used) {
      char line[64];
      ob_strcpy(line, e->name, 64);
      ob_append(line, " ", 64);
      ob_append_int(line, e->byte_len, 64);
      ob_append(line, "B @", 64);
      ob_append_int(line, e->start_lba, 64);
      Viewers_Log(line);
    }
    i = i + 1;
  }
  Viewers_LogEnd();
}

static void cmd_modules_list(void) {
  Viewers_LogBegin();
  Viewers_Log("Loaded modules:");
  int i = 0;
  while (i < Kernel_ModulesCount()) {
    struct ObModule *m = Kernel_Module(i);
    if (m != 0 && m->name[0] != 0) {
      char line[64];
      ob_strcpy(line, m->loaded ? "* " : "- ", 64);
      ob_append(line, m->name, 64);
      ob_append(line, " (", 64);
      ob_append_int(line, m->cmd_count, 64);
      ob_append(line, ")", 64);
      Viewers_Log(line);
    }
    i = i + 1;
  }
  Viewers_LogEnd();
}

static void cmd_edit_open(char *arg) {
  char name[24];
  ob_strcpy(name, (arg != 0 && arg[0] != 0) ? arg : "Oberon.Guide", 24);
  int n = Texts_LoadFile(V_EDIT, name);
  if (n < 0) {
    Viewers_Log("Edit: not found");
    return;
  }
  struct ObViewer *v = Viewers_Get(V_EDIT);
  ob_strcpy(v->title, name, 24);
  Viewers_Open(V_EDIT);
  Viewers_LogInt("Opened ", n, "B");
}

static void cmd_edit_store(void) {
  int n = Texts_StoreFile(V_EDIT);
  if (n < 0) {
    Viewers_Log("Edit: store failed");
    return;
  }
  Viewers_DrawViewer(V_EDIT);
  Viewers_LogInt("Stored ", n, "B DMA");
}

int Apps_ExecCommand(char *cmd, char *arg) {
  if (cmd == 0 || cmd[0] == 0) return 0;

  if (ob_streq(cmd, "System.Time")) {
    char line[64];
    ob_strcpy(line, "Tick ", 64);
    ob_append_int(line, Kernel_UptimeTicks(), 64);
    ob_append(line, " Count ", 64);
    ob_append_int(line, cpu_read_count(), 64);
    Viewers_Log(line);
    Viewers_RefreshClock();
    return 1;
  }
  if (ob_streq(cmd, "System.State") || ob_streq(cmd, "System.Watch")) {
    cmd_system_state();
    return 1;
  }
  if (ob_streq(cmd, "System.Collect")) {
    // Demonstrate live sweep if user clicks Collect directly
    int rec = Kernel_Collect();
    Viewers_LogInt("GC freed ", rec, " slots");
    Viewers_RefreshClock();
    return 1;
  }
  if (ob_streq(cmd, "System.Directory")) {
    cmd_system_dir();
    return 1;
  }
  if (ob_streq(cmd, "System.Clear")) {
    Texts_Clear(V_LOG);
    Viewers_DrawViewer(V_LOG);
    return 1;
  }
  if (ob_streq(cmd, "System.Grow")) {
    Viewers_ToggleGrow(Viewers_Focused());
    return 1;
  }
  if (ob_streq(cmd, "System.Close")) {
    Viewers_Close(Viewers_Focused());
    return 1;
  }
  if (ob_streq(cmd, "System.Help") || ob_streq(cmd, "help")) {
    Viewers_LogBegin();
    Viewers_Log("System.Time/State/Collect");
    Viewers_Log("System.Directory/Clear");
    Viewers_Log("Edit.Open/Store/New/Del");
    Viewers_Log("Draw.Demo/Clear/Color");
    Viewers_Log("Modules.List/Load/Free");
    Viewers_Log("Calc.Eval <expr>  Disk.Info");
    Viewers_LogEnd();
    return 1;
  }
  if (ob_streq(cmd, "System.Halt") || ob_streq(cmd, "halt")) {
    Viewers_Log("Oberon halted.");
    apps_running = 0;
    return 1;
  }

  // Edit module
  if (ob_streq(cmd, "Edit.Open")) {
    cmd_edit_open(arg);
    return 1;
  }
  if (ob_streq(cmd, "Edit.Store")) {
    cmd_edit_store();
    return 1;
  }
  if (ob_streq(cmd, "Edit.New")) {
    if (arg == 0 || arg[0] == 0) { Viewers_Log("Edit.New <name>"); return 1; }
    Texts_Clear(V_EDIT);
    ob_strcpy(Texts_Get(V_EDIT)->filename, arg, OB_NAME_LEN);
    ob_strcpy(Viewers_Get(V_EDIT)->title, arg, 24);
    Viewers_Open(V_EDIT);
    Viewers_Log("New buffer ready");
    return 1;
  }
  if (ob_streq(cmd, "Edit.Delete")) {
    if (arg != 0 && Files_Delete(arg)) Viewers_Log("File deleted");
    else Viewers_Log("Delete failed");
    return 1;
  }
  if (ob_streq(cmd, "Edit.Paste")) {
    char *clip = Texts_GetClip();
    Texts_Append(V_EDIT, clip);
    Viewers_DrawViewer(V_EDIT);
    return 1;
  }
  if (ob_streq(cmd, "Edit.Clear")) {
    Texts_Clear(V_EDIT);
    Viewers_DrawViewer(V_EDIT);
    return 1;
  }

  // Draw module
  if (ob_streq(cmd, "Draw.Open")) {
    Viewers_Open(V_DRAW);
    return 1;
  }
  if (ob_streq(cmd, "Draw.Demo")) {
    if (!Viewers_Get(V_DRAW)->open) {
      Viewers_Open(V_DRAW);
    } else {
      Viewers_DrawDemo();
      Viewers_Focus(V_DRAW);
    }
    Viewers_Log("Draw.Demo rendered");
    return 1;
  }
  if (ob_streq(cmd, "Draw.Clear")) {
    Viewers_DrawClear();
    Viewers_Log("Draw canvas cleared");
    return 1;
  }
  if (ob_streq(cmd, "Draw.Color")) {
    int c = 1;
    if (ob_parse_int(arg, &c)) {
      Viewers_SetDrawColor(c);
      Viewers_LogInt("Draw color ", c & 7, "");
    }
    return 1;
  }

  // Modules module
  if (ob_streq(cmd, "Modules.List")) {
    cmd_modules_list();
    return 1;
  }
  if (ob_streq(cmd, "Modules.Load")) {
    int r = Kernel_LoadModule(arg);
    Viewers_Log(r > 0 ? "Module loaded" : "Module not found");
    return 1;
  }
  if (ob_streq(cmd, "Modules.Free")) {
    int r = Kernel_FreeModule(arg);
    if (r > 0) Viewers_Log("Module unloaded");
    else if (r == -2) Viewers_Log("Module is pinned");
    else Viewers_Log("Module not found");
    return 1;
  }

  // Disk module
  if (ob_streq(cmd, "Disk.Format")) {
    Files_Format(1);
    Viewers_Log("Disk formatted (OBER)");
    Viewers_RefreshClock();
    return 1;
  }
  if (ob_streq(cmd, "Disk.Info")) {
    char line[64];
    ob_strcpy(line, "DMA R:", 64);
    ob_append_int(line, Files_Reads(), 64);
    ob_append(line, " W:", 64);
    ob_append_int(line, Files_Writes(), 64);
    ob_append(line, " gen:", 64);
    ob_append_int(line, Files_Generation(), 64);
    Viewers_Log(line);
    return 1;
  }

  // Calc module
  if (ob_streq(cmd, "Calc.Eval") || ob_streq(cmd, "Calc.Run")) {
    int ok = 0;
    int val = Apps_EvalExpr(arg != 0 ? arg : "", &ok);
    if (!ok) {
      Viewers_Log("Calc: syntax error");
    } else {
      char line[64];
      ob_strcpy(line, arg, 40);
      ob_append(line, " = ", 64);
      ob_append_int(line, val, 64);
      Viewers_Log(line);
    }
    return 1;
  }

  Viewers_Log("Unknown cmd");
  return 0;
}

int Apps_ExecLine(char *line) {
  if (line == 0) return 0;
  int i = 0;
  while (line[i] == ' ') i = i + 1;
  if (line[i] == 0) return 0;

  char cmd[32];
  char arg[64];
  int c = 0;
  while (line[i] != 0 && line[i] != ' ' && c < 31) {
    cmd[c] = line[i];
    c = c + 1;
    i = i + 1;
  }
  cmd[c] = 0;
  while (line[i] == ' ') i = i + 1;
  ob_strcpy(arg, &line[i], 64);
  return Apps_ExecCommand(cmd, arg);
}
