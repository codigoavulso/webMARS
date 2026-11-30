#include "park.h"

/* PARKMGR portaria. All drawing is sent through the terminal transmitter.
   DEC special graphics provide the floor-plan walls on both the webMARS TTY
   and VT-compatible host terminals. Coordinates below are one-based. */

/** Write a zero-terminated ASCII string at the current cursor position. */
void ui_text(char *text) {
    int i = 0;
    while (text[i]) pm_put(text[i++]);
}

static void ui_clip(char *text, int width) {
    for (int i = 0; i < width && text[i]; ++i) pm_put(text[i]);
}

void ui_nl(void) {
    pm_put(13);
    pm_put(10);
}

/* Keeping the intermediate value negative also covers the most negative int. */
static void ui_digits(int negative) {
    if (negative <= -10) ui_digits(negative / 10);
    pm_put('0' - negative % 10);
}

void ui_num(int value) {
    if (value < 0) {
        pm_put('-');
        ui_digits(value);
    } else {
        ui_digits(-value);
    }
}

static void ui_pair(int value) {
    pm_put('0' + value / 10);
    pm_put('0' + value % 10);
}

void ui_money(int cents) {
    if (cents < 0) {
        pm_put('-');
        ui_digits(cents / 100);
        pm_put(',');
        ui_pair(-(cents % 100));
    } else {
        ui_num(cents / 100);
        pm_put(',');
        ui_pair(cents % 100);
    }
    ui_text(" EUR");
}

void ui_stamp(int minute) {
    char stamp[32];
    pm_date(minute, stamp);
    ui_text(stamp);
}

static void ui_esc(char *sequence) {
    pm_put(27);
    ui_text(sequence);
}

static void ui_at(int row, int col) {
    ui_esc("[");
    ui_num(row);
    pm_put(';');
    ui_num(col);
    pm_put('H');
}

static void ui_repeat(int ch, int n) {
    for (int i = 0; i < n; i++) pm_put(ch);
}

static void ui_rule(int row, int col, int width) {
    ui_at(row, col);
    ui_esc("(0");
    ui_repeat('q', width);
    ui_esc("(B");
}

/* Erasing a line uses its current background in the TTY. Full-width colour
   bands therefore need just one CSI command and never wrap into another row. */
static void ui_band(int row, char *style) {
    ui_at(row, 1);
    ui_esc(style);
    ui_esc("[2K");
}

static void ui_header(void) {
    ui_esc("[?25l");
    ui_esc("[0m");
    ui_esc("[2J");
    ui_band(1, "[97;44m");
    ui_at(1, 3);
    ui_esc("[30;103m");
    ui_text(" P ");
    ui_esc("[97;44m");
    ui_text("  PARKMGR");
    ui_esc("[37;44m");
    ui_text(PM_TEXT("  /  POSTO DE PORTARIA"));
    int now = pm_now();
    if (now >= 0) {
        ui_at(1, 59);
        ui_text("UTC ");
        ui_stamp(now);
    }
    ui_esc("[0m");
}

/** Start a secondary screen. The caller writes the form or report below it. */
void ui_head(char *title) {
    ui_header();
    ui_at(3, 3);
    ui_esc("[96m");
    ui_text(title);
    ui_esc("[90m");
    ui_rule(4, 3, 76);
    ui_esc("[0m");
    ui_at(5, 1);
    ui_esc("[?25h");
}

static void ui_bay_style(int state) {
    if (state == LIVRE) ui_esc("[92;40m");
    else if (state == OCUPADO) ui_esc("[30;103m");
    else if (state == RESERVADO) ui_esc("[30;106m");
    else ui_esc("[97;41m");
}

static void ui_bay(int state) {
    if (state == LIVRE) pm_put('L');
    else if (state == OCUPADO) pm_put('O');
    else if (state == RESERVADO) pm_put('R');
    else pm_put('X');
}

#define MAP_ROW 10
#define MAP_COL 12
#define MAP_WIDTH 10
#define BAY_WIDTH 3
#define OPS_ROW 9
#define OPS_COL 52
#define OPS_WIDTH 26
#define FLOOR_ROW 19
#define FLOOR_COL 10
#define BAR_ROW 24
#define BAR_ITEMS 4

static int ui_bay_hit(Park *p, int x, int y) {
    if (x < MAP_COL || x >= MAP_COL + MAP_WIDTH * BAY_WIDTH || y < MAP_ROW) return -1;
    int col = (y - MAP_ROW) * MAP_WIDTH + (x - MAP_COL) / BAY_WIDTH;
    return col < p->cols ? col : -1;
}

static void ui_mark_cursor(Park *p, int floor, int col, int visible) {
    int state = p->spots[floor][col].state;
    ui_at(MAP_ROW + col / MAP_WIDTH, MAP_COL + BAY_WIDTH * (col % MAP_WIDTH));
    if (visible) ui_esc("[30;107m"); else ui_bay_style(state);
    pm_put(visible ? '[' : ' '); ui_bay(state); pm_put(visible ? ']' : ' ');
    ui_esc("[0m");
}

/* Each row is a decade of numbered bays, so every bay in a 50-place floor
   has a fixed unambiguous coordinate in the 80-column viewport. */
static void ui_plan(Park *p, int floor) {
    ui_at(7, 3);
    ui_esc("[96m");
    ui_text(PM_TEXT("PLANTA  /  PISO "));
    ui_num(floor);
    ui_esc("[90m");
    ui_rule(8, 3, 45);
    ui_at(9, 3);
    ui_text(PM_TEXT("BAIAS"));
    for (int col = 0; col < MAP_WIDTH && col < p->cols; col++) {
        ui_at(MAP_ROW - 1, MAP_COL + 1 + col * BAY_WIDTH);
        ui_num(col);
    }
    for (int start = 0; start < p->cols; start += MAP_WIDTH) {
        int end = start + MAP_WIDTH - 1;
        if (end >= p->cols) end = p->cols - 1;
        ui_at(MAP_ROW + start / MAP_WIDTH, 3);
        ui_esc("[37m");
        ui_pair(start);
        pm_put('-');
        ui_pair(end);
        ui_at(MAP_ROW + start / MAP_WIDTH, MAP_COL);
        int last = -1;
        for (int col = start; col <= end; col++) {
            int state = p->spots[floor][col].state;
            if (state != last) {
                ui_bay_style(state);
                last = state;
            }
            pm_put(' ');
            ui_bay(state);
            pm_put(' ');
        }
        ui_esc("[0m");
    }
    int map_rows = (p->cols + 9) / 10;
    if (map_rows < 4) {
        ui_at(11 + map_rows, 3);
        ui_esc("[37m");
        ui_text(PM_TEXT("1a hora "));
        ui_money(p->tar.first);
        ui_text(PM_TEXT("   Seguinte "));
        ui_money(p->tar.next);
    }
    ui_at(15, 3);
    ui_esc("[96m");
    ui_text(floor == 0 ? PM_TEXT("< SAIDA L") : PM_TEXT("< RAMPA"));
    ui_esc("[90m");
    ui_at(15, 14);
    ui_text(PM_TEXT("- - - CORREDOR - - -"));
    ui_at(15, 37);
    ui_esc("[96m");
    ui_text(floor == p->floors - 1 ? PM_TEXT("SAIDA R >") : PM_TEXT("RAMPA >"));
    ui_at(16, 3);
    ui_bay_style(LIVRE);
    ui_text(" L ");
    ui_esc("[0m");
    ui_text(PM_TEXT(" Livre  "));
    ui_bay_style(OCUPADO);
    ui_text(" O ");
    ui_esc("[0m");
    ui_text(PM_TEXT(" Ocupado"));
    ui_at(17, 3);
    ui_bay_style(RESERVADO);
    ui_text(" R ");
    ui_esc("[0m");
    ui_text(PM_TEXT(" Reserva"));
    ui_text("  ");
    ui_bay_style(DEFEITO);
    ui_text(" X ");
    ui_esc("[0m");
    ui_text(PM_TEXT(" Defeito"));
}

static void ui_gate(int free_bays) {
    ui_esc("[96m");
    ui_at(3, 3);
    ui_text("       ____");
    ui_at(4, 3);
    ui_text("  ____/|__|\\___");
    ui_at(5, 3);
    ui_text(" (_o________o_)");
    ui_at(3, 21);
    if (free_bays) {
        ui_esc("[92m");
        ui_text("    /");
        ui_at(4, 21);
        ui_text("   /");
    } else {
        ui_esc("[91m");
        ui_at(4, 18);
        ui_text("=/=/=/=");
    }
    ui_at(5, 21);
    ui_esc("[93m");
    ui_text("  [#]");
    ui_esc("[0m");
}

static void ui_gauge(Park *p) {
    int total = p->floors * p->cols;
    int free_bays = 0;
    int reserved = 0;
    int faulty = 0;
    for (int level = 0; level < p->floors; level++) {
        for (int col = 0; col < p->cols; col++) {
            int state = p->spots[level][col].state;
            if (state == LIVRE) free_bays++;
            else if (state == RESERVADO) reserved++;
            else if (state == DEFEITO) faulty++;
        }
    }
    ui_gate(free_bays);
    ui_at(3, 31);
    if (free_bays) {
        ui_esc("[92m");
        ui_text(PM_TEXT("ENTRADA ABERTA"));
    } else {
        ui_esc("[91m");
        ui_text(PM_TEXT("ENTRADA FECHADA"));
    }
    ui_at(4, 31);
    ui_esc("[97m");
    ui_num(free_bays);
    ui_text(PM_TEXT(" livres  /  "));
    ui_num(total);
    ui_text(PM_TEXT(" lugares"));
    ui_at(3, 57);
    ui_esc("[37m");
    ui_text(PM_TEXT("OCUPACAO "));
    ui_num(total ? (100 * p->count / total) : 0);
    pm_put('%');
    ui_at(4, 57);
    int filled = total ? ((20 * p->count + total - 1) / total) : 0;
    ui_esc("[46m");
    ui_repeat(' ', filled);
    ui_esc("[100m");
    ui_repeat(' ', 20 - filled);
    ui_at(5, 31);
    ui_esc("[37;40m");
    ui_num(p->count);
    ui_text(p->count == 1 ? PM_TEXT(" ativo   ") : PM_TEXT(" ativos   "));
    ui_num(reserved);
    ui_text(reserved == 1 ? PM_TEXT(" reserva   ") : PM_TEXT(" reservas   "));
    ui_num(faulty);
    ui_text(PM_TEXT(" em defeito"));
    ui_esc("[0m");
}

enum { DESK_OPS, DESK_MAP, DESK_BAR };
struct DeskItem { char *label; char *command; int x; int width; };
static const struct DeskItem desk_bar[BAR_ITEMS] = {
    {PM_TEXT("Menu"), "", 3, 11}, {PM_TEXT(": Comando"), "", 16, 15}, {PM_TEXT("Ajuda"), "help", 33, 12}, {PM_TEXT("Sair"), "sair?", 47, 12}
};
#define MENU_X 3
#define MENU_WIDTH 21
#define MENU_ROW 17
#define MENU_COUNT 5
static const struct DeskItem desk_menu[MENU_COUNT] = {
    {PM_TEXT("Guardar"), "7", MENU_X, MENU_WIDTH}, {PM_TEXT("Carregar"), "8", MENU_X, MENU_WIDTH},
    {PM_TEXT("Administrar"), "9", MENU_X, MENU_WIDTH}, {PM_TEXT("Ajuda"), "help", MENU_X, MENU_WIDTH},
    {PM_TEXT("Sair"), "sair?", MENU_X, MENU_WIDTH}
};
static char *ui_label(int index) {
    char *labels[9] = {PM_TEXT("Entrada"),PM_TEXT("Saida"),PM_TEXT("Rota de saida"),PM_TEXT("Veiculos ativos"),PM_TEXT("Tarifario / config"),
                      PM_TEXT("Estado do lugar"),PM_TEXT("Guardar"),PM_TEXT("Carregar"),PM_TEXT("Administrar")};
    return labels[index];
}

static void desk_button(int row, int x, int width, char *label, int active) {
    ui_at(row, x); ui_esc(active ? "[30;103m" : "[30;47m");
    pm_put(active ? '>' : ' '); pm_put(' ');
    int n = 0;
    while (label[n] && n < width - 2) pm_put(label[n++]);
    ui_repeat(' ', width - 2 - n); ui_esc("[0m");
}

static void ui_action(int i, int active) {
    ui_at(OPS_ROW + i, OPS_COL);
    ui_esc(active ? "[30;103m" : "[30;46m");
    pm_put(active ? '>' : ' '); ui_num(i + 1); pm_put(' ');
    ui_esc(active ? "[30;103m" : "[37;40m"); pm_put(' ');
    char *label = ui_label(i);
    int n = 0;
    while (n < OPS_WIDTH - 4 && label[n]) pm_put(label[n++]);
    ui_repeat(' ', OPS_WIDTH - n - 4); ui_esc("[0m");
}

static char *floor_navigation = PM_TEXT("< anterior   > seguinte");
static void ui_floors(Park *p, int floor) {
    ui_at(FLOOR_ROW, 3); ui_esc("[90;40m"); ui_clip(PM_TEXT("PISOS"), FLOOR_COL - 3); ui_at(FLOOR_ROW, FLOOR_COL);
    for (int i = 0; i < p->floors; ++i) {
        ui_esc(i == floor ? "[30;106m" : "[37;40m");
        pm_put(' '); ui_num(i); pm_put(' ');
    }
    ui_esc("[37;40m"); ui_at(FLOOR_ROW, 52); ui_clip(floor_navigation, 28); ui_esc("[0m");
}

static int ui_floor_hit(Park *p, int floor, int x, int y) {
    if (y != FLOOR_ROW) return -1;
    if (x >= FLOOR_COL && x < FLOOR_COL + p->floors * 3) return (x - FLOOR_COL) / 3;
    int direction = -1;
    for (int i = 0; i < 28 && floor_navigation[i]; ++i) {
        if (floor_navigation[i] == '>') direction = 1;
        if (x == 52 + i) return (floor + p->floors + direction) % p->floors;
    }
    return -1;
}

static void ui_hint(char *text) {
    ui_band(22, "[37;40m"); ui_at(22, 3); ui_clip(text, 77); ui_esc("[0m");
}
static void ui_navigation(int zone, int bar) {
    if (zone == DESK_OPS) ui_hint(PM_TEXT("Setas: operacao / piso   Enter abre   Clique num lugar   : comando"));
    else if (zone == DESK_MAP) ui_hint(PM_TEXT("Planta: setas escolhem o lugar   Enter abre   < > mudam o piso"));
    else ui_hint(PM_TEXT("Barra: setas escolhem   Enter abre   Esc volta as operacoes"));
    ui_band(BAR_ROW, "[97;44m");
    for (int i = 0; i < BAR_ITEMS; ++i)
        desk_button(BAR_ROW, desk_bar[i].x, desk_bar[i].width, desk_bar[i].label, zone == DESK_BAR && bar == i);
    ui_at(BAR_ROW, 63); ui_esc("[97;44m"); ui_clip(PM_TEXT("TAB muda foco"), 17); ui_esc("[0m");
}

static int ui_bar_hit(int x, int y) {
    if (y == BAR_ROW)
        for (int i = 0; i < BAR_ITEMS; ++i)
            if (x >= desk_bar[i].x && x < desk_bar[i].x + desk_bar[i].width) return i;
    return -1;
}

static int ui_op_command(char *dest, int cap, int op) {
    if (cap < 2) return PM_INVALID;
    dest[0] = (char)('1' + op); dest[1] = 0; return 1;
}

static int ui_move_bay(int col, int key, int count) {
    int to = col;
    if (key == PMK_LEFT && col % MAP_WIDTH > 0) --to;
    if (key == PMK_RIGHT && col % MAP_WIDTH < MAP_WIDTH - 1) ++to;
    if (key == PMK_UP && col >= MAP_WIDTH) to -= MAP_WIDTH;
    if (key == PMK_DOWN && (col / MAP_WIDTH + 1) * MAP_WIDTH < count) {
        to += MAP_WIDTH; if (to >= count) to = count - 1;
    }
    return to < count ? to : col;
}

/* Select a bay operation before the controller can make a change. */
static int ui_bay_context(Park *p, int col, char *command, int capacity) {
    char title[40];
    pm_format(title, 40, PM_TEXT("Lugar N%d / C%d"), p->view_floor, col); ui_head(title);
    int state = p->spots[p->view_floor][col].state;
    char *states[4] = {PM_TEXT("Livre"), PM_TEXT("Ocupado"), PM_TEXT("Reservado"), PM_TEXT("Em defeito")};
    ui_text(PM_TEXT("  Estado: ")); ui_text(states[state]); ui_nl();
    if (state == OCUPADO) {
        for (Stay *s = p->active; s; s = s->next)
            if (s->floor == p->view_floor && s->col == col) {
                ui_text(PM_TEXT("  Matricula: ")); ui_text(s->plate); ui_nl();
                ui_text(PM_TEXT("  Entrada UTC: ")); ui_stamp(s->minute); ui_nl(); break;
            }
    }
    char *labels[3] = {PM_TEXT("Entrada"), PM_TEXT("Rota"), PM_TEXT("Estado")};
    int op = 0;
    if (state == OCUPADO) { labels[0] = PM_TEXT("Saida"); op = 1; }
    if (state == RESERVADO || state == DEFEITO) { labels[0] = PM_TEXT("Estado"); op = 5; }
    int choice = ui_choose(PM_TEXT("Acao para este lugar"), labels, "123", state == LIVRE ? 3 : 2, 0);
    if (choice < 0) return choice;
    if (choice == 1) op = 2;
    if (choice == 2) op = 5;
    p->picked_col = col;
    return ui_op_command(command, capacity, op);
}

/* Keep longer translated notices readable above the taskbar. */
static void ui_notice(char *status, int debug) {
    char *label = PM_TEXT("AVISO  ");
    int n = 0, prefix = 0;
    while (status[n]) ++n;
    while (prefix < 16 && label[prefix]) ++prefix;
    int available = (debug ? 69 : 77) - prefix;
    int split = n;
    int row = 21;
    if (n > available) {
        row = 20; split = 77 - prefix;
        if (split > n) split = n;
        int word = split;
        while (word > 0 && status[word] && status[word] != ' ') --word;
        if (word > 0) split = word;
    }
    ui_band(row, "[97;44m"); ui_at(row, 3); ui_clip(label, prefix);
    ui_clip(status, split);
    if (row == 20) {
        while (status[split] == ' ') ++split;
        ui_band(21, "[97;44m"); ui_at(21, 3); ui_clip(status + split, debug ? 69 : 77);
    }
    if (debug) { ui_at(21, 72); ui_esc("[30;103m"); ui_text(" DEBUG "); }
    ui_esc("[0m");
}

static void ui_board(Park *p, int floor, char *status, int op, int zone, int col, int bar) {
    ui_header(); ui_gauge(p); ui_plan(p, floor);
    ui_at(7, OPS_COL); ui_esc("[96m"); ui_text(PM_TEXT("OPERACOES")); ui_esc("[90m"); ui_rule(8, OPS_COL, OPS_WIDTH);
    for (int i = 0; i < 9; ++i) ui_action(i, zone == DESK_OPS && op == i);
    ui_floors(p, floor);
    ui_notice(status, p->debug);
    if (zone == DESK_MAP) ui_mark_cursor(p, floor, col, 1);
    ui_navigation(zone, bar);
}

/** Draw the resting dashboard with the first operation focused. */
void ui_draw(Park *p, int floor, char *status) { ui_board(p, floor, status, 0, DESK_OPS, 0, 0); }

static int ui_system_menu(char *command, int capacity) {
    int selection = 0;
    UiEvent event;
    ui_at(MENU_ROW - 1, MENU_X); ui_esc("[97;44m"); ui_text(" PARKMGR             ");
    ui_hint(PM_TEXT("Menu: setas e Enter para abrir   Esc para fechar"));
    for (;;) {
        for (int i = 0; i < MENU_COUNT; ++i)
            desk_button(MENU_ROW + i, MENU_X, MENU_WIDTH, desk_menu[i].label, selection == i);
        int key = ui_event(&event);
        if (key == PMK_EOF) break;
        if (key == PMK_ESC || key == PMK_TAB) return PM_CANCEL;
        if (key == PMK_UP || key == PMK_DOWN) selection = (selection + (key == PMK_UP ? MENU_COUNT - 1 : 1)) % MENU_COUNT;
        if (key == PMK_CLICK) {
            if (event.x < MENU_X || event.x >= MENU_X + MENU_WIDTH || event.y < MENU_ROW || event.y >= MENU_ROW + MENU_COUNT)
                return PM_CANCEL;
            selection = event.y - MENU_ROW; key = PMK_ENTER;
        }
        if (key == PMK_ENTER) return pm_format(command, capacity, "%s", desk_menu[selection].command);
    }
    return PM_EOF;
}

static int ui_task(int button, char *command, int capacity) {
    if (button == 0) return ui_system_menu(command, capacity);
    if (button == 1) return ui_line_ex(PM_TEXT("Comando"), command, capacity, 0);
    return pm_format(command, capacity, "%s", desk_bar[button].command);
}

int ui_dashboard(Park *p, int *focus, char *command, int capacity) {
    int zone = DESK_OPS, col = 0, bar = 0, redraw = 1;
    UiEvent e;
    p->picked_col = -1;
    for (;;) {
        if (redraw) {
            ui_board(p, p->view_floor, p->notice, *focus, zone, col, bar);
            redraw = 0;
        }
        int k = ui_event(&e), task = -1, bay = -1, next_zone = zone;
        if (k == PMK_EOF) break;
        if (k == PMK_CLICK) {
            int floor = ui_floor_hit(p, p->view_floor, e.x, e.y);
            if (floor >= 0) { p->view_floor = floor; redraw = 1; continue; }
            if (e.x >= OPS_COL && e.x < OPS_COL + OPS_WIDTH && e.y >= OPS_ROW && e.y < OPS_ROW + 9) {
                *focus = e.y - OPS_ROW;
                return ui_op_command(command, capacity, *focus);
            }
            task = ui_bar_hit(e.x, e.y);
            bay = ui_bay_hit(p, e.x, e.y);
        } else if (k == PMK_ENTER) {
            if (zone == DESK_OPS) return ui_op_command(command, capacity, *focus);
            if (zone == DESK_MAP) bay = col; else task = bar;
        } else if (k == PMK_TAB) {
            next_zone = (zone + 1) % 3;
        } else if (k == PMK_ESC) {
            next_zone = DESK_OPS;
        } else if ((zone == DESK_MAP && (k == '<' || k == '>')) ||
                   (zone == DESK_OPS && (k == PMK_LEFT || k == PMK_RIGHT))) {
            int delta = k == '<' || k == PMK_LEFT ? p->floors - 1 : 1;
            p->view_floor = (p->view_floor + delta) % p->floors;
            redraw = 1;
        } else if (k == PMK_UP || k == PMK_DOWN || k == PMK_LEFT || k == PMK_RIGHT) {
            if (zone == DESK_OPS) {
                ui_action(*focus, 0);
                *focus = (*focus + (k == PMK_DOWN ? 1 : 8)) % 9;
                ui_action(*focus, 1);
            } else if (zone == DESK_MAP) {
                ui_mark_cursor(p, p->view_floor, col, 0);
                col = ui_move_bay(col, k, p->cols);
                ui_mark_cursor(p, p->view_floor, col, 1);
            } else {
                bar = (bar + (k == PMK_LEFT || k == PMK_UP ? BAR_ITEMS - 1 : 1)) % BAR_ITEMS;
                ui_navigation(zone, bar);
            }
        } else if (k >= ' ' && k <= '~') {
            int n = ui_line_ex(PM_TEXT("Comando"), command, capacity, k == ':' || k == '/' ? 0 : k);
            if (n != PM_CANCEL && n != 0) return n;
            redraw = 1;
        }
        if (next_zone != zone) {
            if (zone == DESK_MAP || next_zone == DESK_MAP) ui_mark_cursor(p, p->view_floor, col, next_zone == DESK_MAP);
            if (zone == DESK_OPS || next_zone == DESK_OPS) ui_action(*focus, next_zone == DESK_OPS);
            zone = next_zone; ui_navigation(zone, bar);
        }
        if (bay >= 0) {
            zone = DESK_MAP; col = bay;
            int n = ui_bay_context(p, bay, command, capacity);
            if (n != PM_CANCEL) return n;
            redraw = 1;
        }
        if (task >= 0) {
            zone = DESK_BAR; bar = task;
            int n = ui_task(task, command, capacity);
            if (n != PM_CANCEL && n != 0) return n;
            redraw = 1;
        }
    }
    return PM_EOF;
}

static int ui_bay_text(Park *p, int first, int allow_auto, int *floor, int *col) {
    char line[32];
    int n = ui_line_ex(PM_TEXT("Lugar: piso coluna"), line, 32, first);
    if (n < 0) return n;
    if (allow_auto && (!n || !pm_compare(line, "auto"))) {
        *floor = -1; *col = -1; return 1;
    }
    char *second = line;
    while (*second && *second != ' ') ++second;
    if (!*second) return PM_INVALID;
    *second++ = 0;
    while (*second == ' ') ++second;
    int f = pm_uint(line, p->floors - 1), c = pm_uint(second, p->cols - 1);
    if (f < 0 || c < 0) return PM_INVALID;
    *floor = f; *col = c; return 1;
}

int ui_pick_bay(Park *p, char *title, int allow_auto, int *floor, int *col) {
    int level = p->view_floor, cursor = 0, automatic = allow_auto, redraw = 1;
    char *hint = PM_TEXT("Clique num lugar ou use setas e Enter   < > piso   : coordenadas");
    UiEvent e;
    for (;;) {
        if (redraw) {
            ui_head(title); ui_plan(p, level); ui_floors(p, level);
            ui_hint(hint);
            ui_band(BAR_ROW, "[97;44m");
            desk_button(BAR_ROW, 3, 17, PM_TEXT("Enter Aceitar"), 0);
            desk_button(BAR_ROW, 22, 16, PM_TEXT("Esc Voltar"), 0);
            if (allow_auto) desk_button(BAR_ROW, 40, 17, PM_TEXT("Automatico"), 0);
            ui_esc("[?25l"); redraw = 0;
        }
        if (!automatic) ui_mark_cursor(p, level, cursor, 1);
        ui_band(21, "[97;44m"); ui_at(21, 3);
        if (automatic) ui_text(PM_TEXT("Enter: primeiro lugar livre (automatico)"));
        else { ui_text(PM_TEXT("Enter: lugar N")); ui_num(level); ui_text(" / C"); ui_num(cursor); }
        ui_esc("[0m");
        int k = ui_event(&e);
        if (k == PMK_EOF) break;
        if (k == PMK_ESC) return PM_CANCEL;
        if (k == PMK_CLICK) {
            int f = ui_floor_hit(p, level, e.x, e.y), c = ui_bay_hit(p, e.x, e.y);
            if (f >= 0) { level = f; automatic = 0; redraw = 1; continue; }
            if (c >= 0) { cursor = c; automatic = 0; k = PMK_ENTER; }
            if (e.y == BAR_ROW) {
                if (e.x >= 22 && e.x < 38) return PM_CANCEL;
                if (e.x >= 3 && e.x < 20) k = PMK_ENTER;
                if (allow_auto && e.x >= 40 && e.x < 57) { automatic = 1; k = PMK_ENTER; }
            }
        }
        if (k == PMK_ENTER) {
            *floor = automatic ? -1 : level; *col = automatic ? -1 : cursor;
        } else if (k >= ' ' && k <= '~' && k != '<' && k != '>') {
            int result = ui_bay_text(p, k == ':' || k == '/' ? 0 : k, allow_auto, floor, col);
            if (result == PM_CANCEL || result == PM_EOF) return result;
            if (result == PM_INVALID) {
                hint = PM_TEXT("Coordenadas invalidas. Use piso coluna ou clique num lugar. Esc volta.");
                redraw = 1; continue;
            }
            k = PMK_ENTER;
        }
        if (k == PMK_ENTER) {
            if (!allow_auto || *floor < 0 || p->spots[*floor][*col].state == LIVRE) return 1;
            level = *floor; cursor = *col; automatic = 0;
            hint = PM_TEXT("Lugar indisponivel. Escolha um lugar livre ou use Automatico. Esc volta.");
            redraw = 1;
        } else if (k == '<' || k == '>') {
            level = (level + (k == '<' ? p->floors - 1 : 1)) % p->floors;
            automatic = 0; redraw = 1;
        } else if (k == PMK_LEFT || k == PMK_RIGHT || k == PMK_UP || k == PMK_DOWN) {
            if (!automatic) ui_mark_cursor(p, level, cursor, 0);
            cursor = ui_move_bay(cursor, k, p->cols); automatic = 0;
        }
    }
    return PM_EOF;
}

/* Read one application event from the ANSI byte stream. A lookahead byte
   following a plain Escape belongs to the next field or menu. */
struct UiReader { int pushed; int after_cr; };
static struct UiReader *ui_reader(void) {
    static struct UiReader reader = {-1, 0};
    return &reader;
}

static int ui_raw(struct UiReader *reader) {
    if (reader->pushed < 0) return pm_key();
    int ch = reader->pushed;
    reader->pushed = -1;
    return ch;
}

static int ui_mouse(char *s, UiEvent *event) {
    int fields[3], i = 1;
    for (int field = 0; field < 3; ++field) {
        int value = 0;
        if (s[i] < '0' || s[i] > '9') return PMK_IGNORE;
        while (s[i] >= '0' && s[i] <= '9') {
            if (value > 3276) return PMK_IGNORE;
            value = value * 10 + s[i++] - '0';
        }
        fields[field] = value;
        if (field < 2 && s[i++] != ';') return PMK_IGNORE;
    }
    if (s[i] || (fields[0] & ~28) || fields[1] < 1 || fields[2] < 1) return PMK_IGNORE;
    event->x = fields[1]; event->y = fields[2];
    return PMK_CLICK;
}

static int ui_escape_key(struct UiReader *reader, UiEvent *event) {
    if (!pm_key_ready()) return PMK_ESC;
    int prefix = pm_key();
    if (prefix != '[' && prefix != 'O') {
        reader->pushed = prefix;
        return PMK_ESC;
    }
    char params[32];
    int n = 0, too_long = 0;
    while (pm_key_ready()) {
        int ch = pm_key();
        if (ch < 0) return PMK_EOF;
        if (ch < 32) { reader->pushed = ch; return PMK_IGNORE; }
        if (ch >= 64 && ch <= 126) {
            if (too_long) return PMK_IGNORE;
            params[n] = 0;
            if (prefix == '[' && ch == 'M' && params[0] == '<')
                return ui_mouse(params, event);
            if (!n) {
                if (ch == 'A') return PMK_UP;
                if (ch == 'B') return PMK_DOWN;
                if (ch == 'C') return PMK_RIGHT;
                if (ch == 'D') return PMK_LEFT;
            }
            return PMK_IGNORE;
        }
        if (n < 31) params[n++] = (char)ch;
        else too_long = 1;
    }
    return PMK_IGNORE;
}

int ui_event(UiEvent *event) {
    struct UiReader *reader = ui_reader();
    event->x = 0; event->y = 0;
    for (;;) {
        int ch = ui_raw(reader);
        // Enter may send CR, LF or CRLF, including when several lines are pasted.
        if (reader->after_cr) {
            reader->after_cr = 0;
            if (ch == 10) continue;
        }
        if (ch < 0) break;
        if (ch == 27) return ui_escape_key(reader, event);
        if (ch == 13 || ch == 10) {
            reader->after_cr = ch == 13;
            return PMK_ENTER;
        }
        if (ch == 8 || ch == 127) return PMK_BACK;
        if (ch == 9) return PMK_TAB;
        return ch;
    }
    return PMK_EOF;
}

/* An immediate Yes/No also accepts a line sent by a script. Preserve a
   subsequent action when the next buffered byte is not a terminator. */
static void ui_optional_newline(void) {
    struct UiReader *reader = ui_reader();
    if (!pm_key_ready()) return;
    int ch = ui_raw(reader);
    if (ch == 13) reader->after_cr = 1;
    else if (ch != 10) reader->pushed = ch;
}

static void ui_panel(char *label) {
    ui_esc("7");
    ui_at(18, 1); ui_esc("[0m"); ui_esc("[J");
    ui_band(18, "[97;44m"); ui_at(18, 3); ui_clip(label, 74);
    ui_esc("[0m");
}

static int ui_end_panel(int result) {
    ui_esc("[0m"); ui_esc("[?25h");
    ui_at(18, 1); ui_esc("[J"); ui_esc("8");
    return result;
}

static void ui_button(int col, char *label, int focused) {
    ui_at(24, col);
    ui_esc(focused ? "[30;106m" : "[97;44m");
    ui_text(label); ui_esc("[0m");
}

static char *button_ok = PM_TEXT("[Enter OK]");
static char *button_back = PM_TEXT("[Esc Voltar]");
static char *button_yes = PM_TEXT("[S/Y Sim]");
static char *button_no = PM_TEXT("[N Nao]");
static char *button_continue = PM_TEXT("[Enter Continuar]");

static int ui_button_hit(UiEvent *e, int col, char *label) {
    if (e->y != 24 || e->x < col) return 0;
    for (int i = 0; label[i]; ++i) if (col + i == e->x) return 1;
    return 0;
}

static void ui_ok_cancel(void) {
    ui_button(3, button_ok, 1);
    ui_button(18, button_back, 0);
}

static int ui_ok_click(UiEvent *e) { return ui_button_hit(e, 3, button_ok); }
static int ui_cancel_click(UiEvent *e) { return ui_button_hit(e, 18, button_back); }

static int ui_lower(int ch) { return ch >= 'A' && ch <= 'Z' ? ch + 'a' - 'A' : ch; }

static void ui_field_text(char *dest, int n) {
    ui_at(21, 3); ui_esc("[0K"); ui_esc("[97m");
    ui_text("> ");
    int start = n > 69 ? n - 69 : 0;
    if (start) pm_put('<');
    for (int i = start; i < n; ++i) pm_put(dest[i]);
}

int ui_line_ex(char *label, char *dest, int capacity, int initialChar) {
    int used = 0, excess = 0, invalid = 0;
    UiEvent e;
    ui_panel(label); ui_ok_cancel();
    if (capacity > 0) dest[0] = 0;
    ui_field_text(dest, 0); ui_esc("[?25h");
    for (;;) {
        int k = initialChar > 0 ? initialChar : ui_event(&e);
        initialChar = 0;
        if (k == PMK_EOF) break;
        if (k == PMK_ESC || (k == PMK_CLICK && ui_cancel_click(&e))) return ui_end_panel(PM_CANCEL);
        if (k == PMK_ENTER || (k == PMK_CLICK && ui_ok_click(&e)))
            return ui_end_panel(invalid || excess || capacity < 1 ? PM_INVALID : used);
        if (k == PMK_BACK) {
            // A bounded editor keeps excess characters off-screen.
            if (excess) --excess;
            else if (used) { dest[--used] = 0; ui_field_text(dest, used); }
        } else if (k >= 32 && k <= 126) {
            if (used >= capacity - 1) {
                // Bound the counter even if a host pipe never sends a terminator.
                if (excess < 2147483647) ++excess;
            } else {
                dest[used++] = (char)k; dest[used] = 0;
                if (used <= 69) pm_put(k); else ui_field_text(dest, used);
            }
        } else if (k >= 0 && k <= 255) invalid = 1;
        // The TTY sends arrow keys as CSI sequences: discard the whole key.
    }
    return ui_end_panel(PM_EOF);
}

int ui_line(char *label, char *dest, int capacity) {
    return ui_line_ex(label, dest, capacity, 0);
}

/* A single grid describes the drawing and hit testing. Selecting a tile with
   the pointer commits it; with a keyboard, the highlight precedes Enter. */
static void ui_tile(char **items, char *keys, int i, int focused) {
    int len = 0;
    ui_at(19 + i / 3, 3 + (i % 3) * 25);
    ui_esc(focused ? "[30;106m" : "[97;44m");
    pm_put(' '); pm_put(keys[i]); pm_put(' ');
    while (len < 20 && items[i][len]) pm_put(items[i][len++]);
    ui_repeat(' ', 20 - len); ui_esc("[0m");
}

int ui_choose_command(char *label, char **items, char *hotkeys, int count, int initial,
                      char *command, int capacity) {
    if (count < 1 || count > 12) return PM_INVALID;
    int focus = initial >= 0 && initial < count ? initial : 0;
    int invalid = 0;
    UiEvent e;
    ui_panel(label); ui_esc("[?25l");
    for (int i = 0; i < count; ++i) ui_tile(items, hotkeys, i, i == focus);
    ui_ok_cancel(); ui_at(24, 33); ui_text(PM_TEXT("Setas / Tab"));
    if (command) ui_text(PM_TEXT(" ou escreva chave valor"));
    for (;;) {
        int k = ui_event(&e), next = focus;
        if (k == PMK_EOF) break;
        if (k == PMK_ESC || (k == PMK_CLICK && ui_cancel_click(&e))) return ui_end_panel(PM_CANCEL);
        if (k == PMK_ENTER || (k == PMK_CLICK && ui_ok_click(&e))) {
            if (!invalid) return ui_end_panel(focus);
            continue;
        }
        if (k == PMK_CLICK) {
            int col = e.x - 3, row = e.y - 19;
            if (row >= 0 && row < 4 && col >= 0 && col < 73 && col % 25 < 23) {
                int i = row * 3 + col / 25;
                if (i < count) return ui_end_panel(i);
            }
        } else if (k == PMK_RIGHT || k == PMK_TAB) next = (focus + 1) % count;
        else if (k == PMK_LEFT) next = (focus + count - 1) % count;
        else if (k == PMK_UP || k == PMK_DOWN) {
            if (count <= 3) next = (focus + (k == PMK_UP ? count - 1 : 1)) % count;
            else if (k == PMK_UP) {
                next = focus - 3;
                if (next < 0) { next = focus; while (next + 3 < count) next += 3; }
            } else next = focus + 3 < count ? focus + 3 : focus % 3;
        } else if (k >= 32 && k <= 126) {
            int i = 0;
            while (i < count && ui_lower(k) != ui_lower(hotkeys[i])) ++i;
            if (i < count) next = i;
            else if (command) {
                ui_end_panel(0);
                int n = ui_line_ex(PM_TEXT("Chave valor"), command, capacity, k);
                return n < 0 ? n : n ? PM_COMMAND : PM_CANCEL;
            } else {
                invalid = 1; ui_at(23, 3);
                ui_text(PM_TEXT("Opcao invalida. Use um atalho ou as setas."));
                continue;
            }
        } else if (k != PMK_BACK) continue;
        if (invalid && k != PMK_CLICK) {
            invalid = 0; ui_at(23, 3); ui_esc("[0K");
        }
        if (next != focus) {
            ui_tile(items, hotkeys, focus, 0);
            focus = next; ui_tile(items, hotkeys, focus, 1);
        }
    }
    return ui_end_panel(PM_EOF);
}

int ui_choose(char *label, char **items, char *hotkeys, int count, int initial) {
    return ui_choose_command(label, items, hotkeys, count, initial, 0, 0);
}

int ui_confirm(char *question, int default_yes) {
    UiEvent e;
    int yes = default_yes != 0;
    ui_panel(question); ui_esc("[?25l");
    for (;;) {
        ui_button(3, button_yes, yes); ui_button(18, button_no, !yes); ui_button(33, button_back, 0);
        ui_at(22, 3); ui_text(PM_TEXT("Setas para escolher. Enter confirma a opcao realcada."));
        int k = ui_event(&e);
        if (k == PMK_EOF) break;
        if (k == PMK_ESC || (k == PMK_CLICK && ui_button_hit(&e, 33, button_back))) return ui_end_panel(PM_CANCEL);
        if (k == PMK_ENTER) return ui_end_panel(yes);
        if (k == PMK_CLICK && e.y == 24) {
            if (ui_button_hit(&e, 3, button_yes)) return ui_end_panel(1);
            if (ui_button_hit(&e, 18, button_no)) return ui_end_panel(0);
        }
        if (k == 'y' || k == 'Y' || k == 's' || k == 'S' || k == 'n' || k == 'N') {
            ui_optional_newline();
            return ui_end_panel(k != 'n' && k != 'N');
        }
        if (k == PMK_UP || k == PMK_LEFT || k == PMK_DOWN || k == PMK_RIGHT || k == PMK_TAB) yes = !yes;
    }
    return ui_end_panel(PM_EOF);
}

int ui_more(char *label) {
    UiEvent e;
    ui_panel(label); ui_esc("[?25l");
    ui_button(3, button_continue, 1); ui_button(23, button_back, 0);
    for (;;) {
        int k = ui_event(&e);
        if (k == PMK_ENTER || (k == PMK_CLICK && ui_button_hit(&e, 3, button_continue))) return ui_end_panel(1);
        if (k == PMK_EOF) break;
        if (k == 'q' || k == 'Q') { ui_optional_newline(); return ui_end_panel(PM_CANCEL); }
        if (k == PMK_ESC ||
            (k == PMK_CLICK && ui_button_hit(&e, 23, button_back))) return ui_end_panel(PM_CANCEL);
    }
    return ui_end_panel(PM_EOF);
}

