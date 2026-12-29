// Oberon System MIPS32 — Kernel boot & cooperative Oberon.Loop
// Polls hardware Mouse MMIO (0xffff0400), 16550 UART (0xffff0200), and COP0 clock
#include "oberon.h"

static int ob_last_cr = 0;
static int prev_mouse_btn = 0;
static int last_clock_tick = -1;
static char cli_line[96];
static int cli_len = 0;

static void print_banner(void) {
  Input_PutStr("\r\n==============================================\r\n");
  Input_PutStr("  Oberon System MIPS32 (webMARS System Mode)\r\n");
  Input_PutStr("  FB: 320x256 (0x10100000) | Mouse: 0xffff0400\r\n");
  Input_PutStr("  Disk FS: OBER (DMA) | GC: Mark-and-Sweep\r\n");
  Input_PutStr("==============================================\r\n");
  Input_PutStr("Open Bitmap Terminal & click M.P cmds (Shift+Click)\r\n");
  Input_PutStr("Or type commands here: System.Help | System.Halt\r\n");
  Input_PutStr("oberon> ");
}

static int is_cli_prefix(char *line) {
  if (ob_strncmp_eq(line, "System.", 7)) return 1;
  if (ob_strncmp_eq(line, "Edit.", 5)) return 1;
  if (ob_strncmp_eq(line, "Draw.", 5)) return 1;
  if (ob_strncmp_eq(line, "Modules.", 8)) return 1;
  if (ob_strncmp_eq(line, "Disk.", 5)) return 1;
  if (ob_strncmp_eq(line, "Calc.", 5)) return 1;
  if (ob_streq(line, "help") || ob_streq(line, "halt")) return 1;
  return 0;
}

static void handle_uart_byte(int ch) {
  if (ch == 10 && ob_last_cr) { ob_last_cr = 0; return; }
  if (ch == 13 || ch == 10) {
    ob_last_cr = (ch == 13);
    Input_PutStr("\r\n");
    cli_line[cli_len] = 0;
    if (cli_len > 0) {
      if (is_cli_prefix(cli_line)) {
        Apps_ExecLine(cli_line);
      } else {
        // Route non-command text straight into focused Edit viewer
        int i = 0;
        while (i < cli_len) {
          Viewers_HandleKey(cli_line[i]);
          i = i + 1;
        }
        Viewers_HandleKey('\n');
      }
      cli_len = 0;
    }
    if (Apps_Running()) Input_PutStr("oberon> ");
    return;
  }
  ob_last_cr = 0;
  if (ch == 8 || ch == 127) {
    if (cli_len > 0) {
      cli_len = cli_len - 1;
      Input_PutStr("\b \b");
    } else {
      Viewers_HandleKey(8);
    }
    return;
  }
  if (ch >= 32 && ch < 127 && cli_len < 94) {
    cli_line[cli_len] = ch;
    cli_len = cli_len + 1;
    Input_PutChar(ch);
  }
}

void oberon_main(void) {
  Display_Init();
  Input_Init();
  Texts_Init();
  int mounted = Files_Init();
  Kernel_Init();
  Apps_Init();
  Viewers_Init();

  // Seed core viewers from persistent Block Disk DMA filesystem
  Texts_LoadFile(V_TOOL, "System.Tool");
  Texts_LoadFile(V_EDIT, "Oberon.Guide");
  Texts_AppendLine(V_LOG, mounted ? "Mounted OBER disk FS" : "Formatted OBER FS");
  Texts_AppendLine(V_LOG, "Shift+Click blue M.P");
  Texts_AppendLine(V_LOG, "cmds to execute live!");

  Viewers_DrawAll();
  print_banner();

  cpu_arm_timer(CONFIG_OBERON_TICK_CYCLES);
  cpu_enable_irq();

  // Authentic cooperative Oberon.Loop (executes MIPS32 WAIT when idle to yield host CPU)
  while (Apps_Running()) {
    int did_work = 0;
    int kind = 0;
    int btn = 0;
    int mx = 0;
    int my = 0;
    int pending_move = 0;
    int move_x = 0;
    int move_y = 0;
    while (Input_PollMouse(&kind, &btn, &mx, &my)) {
      did_work = 1;
      if (kind == MEV_MOVE && (btn & MOUSE_LEFT) == 0) {
        // Coalesce free-moving cursor events to one software redraw per loop wake
        pending_move = 1;
        move_x = mx;
        move_y = my;
        prev_mouse_btn = btn;
        continue;
      }
      if (pending_move) {
        Viewers_HandleMouse(MEV_MOVE, 0, prev_mouse_btn, move_x, move_y);
        pending_move = 0;
      }
      int changed = btn ^ prev_mouse_btn;
      prev_mouse_btn = btn;
      Viewers_HandleMouse(kind, changed, btn, mx, my);
    }
    if (pending_move) {
      Viewers_HandleMouse(MEV_MOVE, 0, prev_mouse_btn, move_x, move_y);
    }

    int ch = Input_PollChar();
    while (ch >= 0 && Apps_Running()) {
      handle_uart_byte(ch);
      ch = Input_PollChar();
      did_work = 1;
    }

    int cur_tick = Kernel_UptimeTicks();
    if (prev_mouse_btn == 0 && (cur_tick - last_clock_tick >= 32)) {
      last_clock_tick = cur_tick;
      Viewers_RefreshClock();
      did_work = 1;
    }

    if (!did_work && Apps_Running()) {
      cpu_wait();
    }
  }

  Input_PutStr("\r\n[oberon] System halted cleanly.\r\n");
  cpu_halt();
}
