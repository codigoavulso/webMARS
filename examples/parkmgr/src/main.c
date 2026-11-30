// ParkMgr | TTY Device + ANSI Terminal. Connect the tool before pressing Run.
// The entry tab includes the modules so the same program builds as one C1 unit.
#include "park.h"
#include "platform.c"
#include "tarifario.c"
#include "parque.c"
#include "grafo.c"
#include "io.c"
#include "log.c"
#include "screen.c"

static void notice(Park *p, char *message) { pm_format(p->notice, 96, "%s", message); }
static void pause_page(void) { ui_more(PM_TEXT("Voltar ao posto")); }
static char *second_word(char *s) {
    while (*s && *s != ' ') ++s;
    if (!*s) return s;
    *s++ = 0;
    while (*s == ' ') ++s;
    return s;
}
static int selected_bay(Park *p, char *title, int allow_auto, int *floor, int *col) {
    if (p->picked_col >= 0 && p->picked_col < p->cols) {
        *floor = p->view_floor;
        *col = p->picked_col;
        return 1;
    }
    int result = ui_pick_bay(p, title, allow_auto, floor, col);
    if (result != 1) notice(p, result == PM_INVALID ? PM_TEXT("Coordenadas invalidas.") : PM_TEXT("Operacao cancelada."));
    return result == 1;
}
static int read_plate(Park *p, char *plate, int entering) {
    char *message = PM_TEXT("Matricula (6-8 caracteres)");
    while (1) {
        int n = ui_line(message, plate, 9);
        if (n == PM_CANCEL || n == PM_EOF) { notice(p, PM_TEXT("Operacao cancelada.")); return 0; }
        for (int i = 0; i < n; ++i)
            if (plate[i] >= 'a' && plate[i] <= 'z') plate[i] = (char)(plate[i] - 'a' + 'A');
        if (n <= 0 || !park_valid_plate(plate)) message = PM_TEXT("Matricula invalida. Use 6-8 letras, digitos ou -");
        else if (entering && park_find(p, plate)) message = PM_TEXT("Ja ativa. Introduza outra matricula");
        else if (!entering && !park_find(p, plate)) message = PM_TEXT("Sem entrada ativa. Corrija a matricula");
        else return 1;
    }
    return 0;
}
static void enter_car(Park *p) {
    char plate[9];
    char *kinds[3] = {PM_TEXT("Ligeiro"), PM_TEXT("Moto"), PM_TEXT("Pesado")};
    int floor = -1, col = -1;
    if (!read_plate(p, plate, 1)) return;
    int type = ui_choose(PM_TEXT("Tipo de veiculo"), kinds, "123", 3, LIGEIRO);
    if (type < 0) { notice(p, PM_TEXT("Entrada cancelada.")); return; }
    if (!selected_bay(p, PM_TEXT("Atribuir lugar"), 1, &floor, &col)) return;
    int result = park_enter(p, plate, type, pm_now(), floor, col);
    if (result != 1) {
        if (result == -1) notice(p, PM_TEXT("Matricula invalida."));
        else if (result == -2) notice(p, PM_TEXT("Matricula ja ativa."));
        else if (result == -4) notice(p, PM_TEXT("Parque cheio ou lugar indisponivel."));
        else notice(p, PM_TEXT("Entrada recusada. Verifique o lugar, relogio e memoria."));
        return;
    }
    Stay *s = park_find(p, plate);
    p->view_floor = s->floor;
    p->dirty = 1;
    pm_format(p->notice, 96, PM_TEXT("Entrada %s | N%d C%d."), plate, s->floor, s->col);
    if (!park_log(p, PM_INFO, "ENTRADA %s N%d C%d", plate, s->floor, s->col))
        notice(p, PM_TEXT("Entrada registada em memoria; historico indisponivel."));
}
static void checkout(Park *p, int forced) {
    char plate[9];
    Stay *s = 0;
    if (p->picked_col >= 0) {
        for (Stay *row = p->active; row; row = row->next) {
            if (row->floor == p->view_floor && row->col == p->picked_col) { s = row; break; }
        }
        if (s) pm_format(plate, 9, "%s", s->plate);
    } else {
        if (!read_plate(p, plate, 0)) return;
        s = park_find(p, plate);
    }
    if (!s) { notice(p, PM_TEXT("Matricula sem entrada ativa.")); return; }
    int now = pm_now();
    if (now < s->minute) { notice(p, PM_TEXT("Relogio anterior a entrada. Verifique a hora UTC.")); return; }
    int price = tariff_price(&p->tar, now - s->minute, s->type);
    if (price < 0) { notice(p, PM_TEXT("Total fora do limite do tarifario.")); return; }
    if (forced || p->picked_col >= 0) {
        ui_head(forced ? PM_TEXT("Saida forcada") : PM_TEXT("Confirmar saida"));
        ui_text("  "); ui_text(plate); ui_text("    N"); ui_num(s->floor);
        ui_text(" / C"); ui_num(s->col); ui_text(PM_TEXT("    Total ")); ui_money(price); ui_nl();
        if (ui_confirm(PM_TEXT("Registar a saida deste veiculo?"), 0) != 1) {
            notice(p, PM_TEXT("Saida cancelada. Lugar continua ocupado.")); return;
        }
    }
    // Write the receipt before removing the active stay. A failed write leaves
    // the bay occupied, so the operator can retry without losing the charge.
    if (!park_audit_exit(p, s, now, price, forced)) {
        notice(p, PM_TEXT("Falha no historico. Saida suspensa; lugar continua ocupado.")); return;
    }
    p->view_floor = s->floor;
    park_leave(p, s);
    p->dirty = 1;
    pm_format(p->notice, 96, PM_TEXT("Saida %s | Total %d.%d%d EUR."), plate, price / 100, price % 100 / 10, price % 10);
}
static void leave_car(Park *p) { checkout(p, 0); }
static void show_route(Park *p) {
    int floor, col;
    Route route;
    if (!selected_bay(p, PM_TEXT("Origem da rota"), 0, &floor, &col)) return;
    if (!park_route(p, floor, col, &route)) {
        notice(p, PM_TEXT("Coordenadas invalidas.")); return;
    }
    ui_head(PM_TEXT("Rota de saida"));
    ui_text(PM_TEXT("  Origem: N")); ui_num(floor); ui_text(" / C"); ui_num(col); ui_nl();
    route_print(p, &route); pause_page();
    p->view_floor = floor; notice(p, PM_TEXT("Rota consultada."));
}
static void show_list(Park *p) {
    char *orders[2] = {PM_TEXT("Matricula"), PM_TEXT("Permanencia")};
    int order = ui_choose(PM_TEXT("Ordenar veiculos por"), orders, "12", 2, 0);
    if (order < 0) { notice(p, PM_TEXT("Consulta cancelada.")); return; }
    Stay *rows[PARK_CAPACITY];
    int count = park_list(p, rows, order);
    ui_head(PM_TEXT("Veiculos ativos"));
    ui_text(PM_TEXT("  MATRICULA   PISO   COLUNA   ENTRADA (UTC)")); ui_nl();
    if (count == 0) { ui_text(PM_TEXT("  Sem veiculos ativos.")); ui_nl(); }
    for (int i = 0; i < count; ++i) {
        Stay *row = rows[i];
        ui_text("  "); ui_text(row->plate); ui_text("    N"); ui_num(row->floor);
        ui_text("     C"); ui_num(row->col); ui_text("      "); ui_stamp(row->minute); ui_nl();
        if ((i + 1) % 12 == 0 && i + 1 < count) {
            if (ui_more(PM_TEXT("Pagina seguinte")) != 1) return;
            ui_head(PM_TEXT("Veiculos ativos"));
        }
    }
    pause_page(); notice(p, PM_TEXT("Lista consultada."));
}
static int resize_park(Park *p, int floors, int cols, int clear) {
    if (!clear && floors == p->floors && cols == p->cols) { notice(p, PM_TEXT("Dimensoes atuais mantidas.")); return 1; }
    if (!clear) {
        for (int f = 0; f < p->floors; ++f)
            for (int c = 0; c < p->cols; ++c)
                if (p->spots[f][c].state != LIVRE) {
                    notice(p, PM_TEXT("Existem lugares em uso. Limpe o parque em Administrar.")); return 0;
                }
    }
    Park fresh = {0};
    if (!park_init(&fresh, floors, cols)) { notice(p, PM_TEXT("Dimensoes invalidas ou memoria insuficiente.")); return 0; }
    fresh.tar = p->tar; fresh.debug = p->debug; fresh.log_level = p->log_level;
    fresh.dirty = 1;
    park_clear(p); *p = fresh;
    p->view_floor = 0;
    notice(p, PM_TEXT("Mapa atualizado em memoria. Prima 7 para guardar."));
    return 1;
}
static void setting_text(int index, int value, char *out) {
    if (index == 8) pm_format(out, 24, "%s", value ? PM_TEXT("Progressiva") : PM_TEXT("Linear"));
    else if (index >= 5) pm_format(out, 24, "%d.%d%d", value / 100, value % 100 / 10, value % 10);
    else pm_format(out, 24, "%d", value);
}

static int parse_setting(int index, char *text) {
    if (index == 8) {
        if (!pm_compare(text, "linear")) return 0;
        if (!pm_compare(text, "progressiva")) return 1;
        return -1;
    }
    int max = config_limit(index);
    int value = index >= 5 ? pm_decimal(text, max) : pm_uint(text, max);
    return index < 2 && value == 0 ? -1 : value;
}

/* An empty field accepts the value displayed. Invalid input may be corrected
   in the same form; no live setting is changed by navigation or cancellation. */
static int edit_number(int index, int current, char *title, int *paired_cols) {
    char entry[32], rendered[24], limit[24];
    setting_text(index, current, rendered);
    setting_text(index, config_limit(index), limit);
    int retry = 0;
    for (;;) {
        ui_head(title);
        ui_text(PM_TEXT("  Valor atual: ")); ui_text(rendered); ui_nl();
        ui_text(PM_TEXT("  Intervalo: ")); ui_text(index < 2 ? "1" : "0"); ui_text(PM_TEXT(" a ")); ui_text(limit);
        if (index >= 2 && index < 5) ui_text(PM_TEXT(" centimos"));
        if (index >= 5) ui_text(PM_TEXT(" (multiplicador)"));
        ui_nl();
        ui_text(PM_TEXT("  Enter conserva o valor atual.")); ui_nl();
        if (paired_cols) {
            ui_text(PM_TEXT("  Para definir as duas dimensoes de uma vez, escreva pisos lugares.")); ui_nl();
        }
        if (retry) { ui_text(PM_TEXT("  Valor invalido. Corrija-o ou prima Esc para voltar.")); ui_nl(); }
        int n = ui_line(PM_TEXT("Novo valor"), entry, 32);
        if (n == PM_CANCEL || n == PM_EOF) break;
        if (n == 0) return current;
        if (n > 0) {
            int cols = -1;
            if (paired_cols) {
                char *second = second_word(entry);
                if (*second) {
                    cols = parse_setting(1, second);
                    if (cols < 0) { retry = 1; continue; }
                }
            }
            int value = parse_setting(index, entry);
            if (value >= 0) {
                if (paired_cols) *paired_cols = cols;
                return value;
            }
        }
        retry = 1;
    }
    return -1;
}

static void edit_config(Park *p) {
    char line[64], labels[9][32], rendered[24];
    char *items[9];
    char *names[9] = {PM_TEXT("Pisos"), PM_TEXT("Lugares/piso"), PM_TEXT("1a hora"), PM_TEXT("Seguinte"), PM_TEXT("Minimo"),
                      PM_TEXT("Ligeiro"), PM_TEXT("Moto"), PM_TEXT("Pesado"), PM_TEXT("Plano")};
    char *strategies[2] = {PM_TEXT("Linear"), PM_TEXT("Progressiva")};
    int order[9] = {2, 3, 4, 5, 6, 7, 8, 0, 1};
    SavedConfig cfg;
    copy_config(p, &cfg);
    for (int slot = 0; slot < 9; ++slot) {
        int key = order[slot];
        setting_text(key, cfg.value[key], rendered);
        char *unit = "";
        if (key >= 2 && key < 5) unit = " ct";
        else if (key >= 5 && key < 8) unit = "x";
        pm_format(labels[slot], 32, "%s %s%s", names[key], rendered, unit);
        items[slot] = labels[slot];
    }
    ui_text(PM_TEXT("  Selecione o campo a editar ou escreva chave valor.")); ui_nl();
    ui_text(PM_TEXT("  Os precos sao em centimos. A opcao 7 do painel guarda as alteracoes.")); ui_nl();
    ui_nl();
    ui_text(PM_TEXT("  Chaves: preco_1h, preco_hora_seg, preco_minimo, estrategia,")); ui_nl();
    ui_text("          mult_lig, mult_moto, mult_pesado, n_niveis, m_lugares."); ui_nl();
    ui_text(PM_TEXT("  Exemplo: mult_moto 0.75")); ui_nl();
    int selected = ui_choose_command(PM_TEXT("Configuracao"), items, "123456789", 9, 0, line, 64);
    int index, value;
    if (selected == PM_COMMAND) {
        char *arg = second_word(line);
        index = 0;
        while (index < 9 && pm_compare(line, config_key(index))) ++index;
        value = index == 9 ? -1 : parse_setting(index, arg);
        if (value < 0) { notice(p, PM_TEXT("Chave ou valor fora dos limites.")); return; }
    } else {
        if (selected < 0) { notice(p, PM_TEXT("Configuracao cancelada.")); return; }
        index = order[selected];
        if (index == 8) {
            ui_head(PM_TEXT("Estrategia de preco"));
            ui_text(PM_TEXT("  Linear: cada hora adicional tem o mesmo preco.")); ui_nl();
            ui_text(PM_TEXT("  Progressiva: desconto de 50% a partir da quarta hora.")); ui_nl();
            value = ui_choose(PM_TEXT("Plano"), strategies, "12", 2, p->tar.progressive);
        } else value = edit_number(index, cfg.value[index], names[index], 0);
        if (value < 0) { notice(p, PM_TEXT("Configuracao cancelada.")); return; }
    }
    if (value == cfg.value[index]) { notice(p, PM_TEXT("Valor atual mantido.")); return; }
    cfg.value[index] = value;
    if (index < 2) { resize_park(p, cfg.value[0], cfg.value[1], 0); return; }
    set_tariff(p, &cfg);
    p->dirty = 1;
    notice(p, PM_TEXT("Tarifario atualizado em memoria. Prima 7 para guardar."));
}
static void mark_bay(Park *p) {
    int floor, col;
    if (!selected_bay(p, PM_TEXT("Escolher lugar"), 0, &floor, &col)) return;
    int previous = p->spots[floor][col].state;
    if (previous == OCUPADO) { notice(p, PM_TEXT("Lugar ocupado. Registe a saida antes de alterar o estado.")); return; }
    char title[40];
    pm_format(title, 40, PM_TEXT("Estado do lugar N%d / C%d"), floor, col);
    ui_head(title);
    char *states[3] = {PM_TEXT("Livre"), PM_TEXT("Reservado"), PM_TEXT("Em defeito")};
    int initial = previous == RESERVADO ? 1 : previous == DEFEITO ? 2 : 0;
    int choice = ui_choose(PM_TEXT("Novo estado"), states, "LRX", 3, initial);
    if (choice < 0) { notice(p, PM_TEXT("Estado do lugar preservado.")); return; }
    int state = choice == 1 ? RESERVADO : choice == 2 ? DEFEITO : LIVRE;
    if (!park_mark(p, floor, col, state)) { notice(p, PM_TEXT("Nao foi possivel alterar o lugar.")); return; }
    if (previous != state) p->dirty = 1;
    p->view_floor = floor; notice(p, PM_TEXT("Estado do lugar atualizado."));
}
static void save_game(Park *p) {
    if (park_save(p)) { p->dirty = 0; notice(p, PM_TEXT("Guardado: config.dat e state.dat.")); }
    else notice(p, PM_TEXT("Falha ao guardar. Verifique o sistema de ficheiros."));
}
static void load_game(Park *p) {
    if (p->dirty && ui_confirm(PM_TEXT("Substituir as alteracoes por guardar?"), 0) != 1) {
        notice(p, PM_TEXT("Carregamento cancelado. Alteracoes preservadas.")); return;
    }
    int result = park_load(p);
    if (result == 1) { p->view_floor = 0; p->dirty = 0; }
    notice(p, result == 1 ? PM_TEXT("Parque carregado.") : result == 0 ? PM_TEXT("Sem ficheiros guardados.") : PM_TEXT("Dados invalidos. Estado atual preservado."));
}
static void admin(Park *p) {
    char *actions[3] = {PM_TEXT("Dimensoes"), PM_TEXT("Limpar parque"), PM_TEXT("Saida forcada")};
    int action = ui_choose(PM_TEXT("Administrar"), actions, "123", 3, 0);
    if (action < 0) { notice(p, PM_TEXT("Administracao cancelada.")); return; }
    if (action == 2) { checkout(p, 1); return; }
    if (action == 0) {
        int cols = -1;
        int floors = edit_number(0, p->floors, PM_TEXT("Dimensoes / 1 de 2: pisos"), &cols);
        if (floors < 0) { notice(p, PM_TEXT("Alteracao de dimensoes cancelada.")); return; }
        if (cols < 0) cols = edit_number(1, p->cols, PM_TEXT("Dimensoes / 2 de 2: lugares por piso"), 0);
        if (cols < 0) { notice(p, PM_TEXT("Alteracao de dimensoes cancelada.")); return; }
        resize_park(p, floors, cols, 0);
        return;
    }
    ui_head(PM_TEXT("Limpar parque"));
    ui_text(PM_TEXT("  Veiculos ativos: ")); ui_num(p->count); ui_nl();
    ui_text(PM_TEXT("  Esta operacao apaga todos os veiculos, reservas e avarias em memoria.")); ui_nl();
    ui_text(PM_TEXT("  O historico e o ultimo estado guardado continuam disponiveis.")); ui_nl();
    if (ui_confirm(PM_TEXT("Limpar o parque?"), 0) != 1) { notice(p, PM_TEXT("Limpeza cancelada.")); return; }
    if (resize_park(p, p->floors, p->cols, 1)) {
        if (park_log(p, PM_WARN, "LIMPEZA administrativa do parque"))
            notice(p, PM_TEXT("Parque limpo em memoria. Prima 7 para guardar."));
        else notice(p, PM_TEXT("Parque limpo em memoria. Historico indisponivel."));
    }
}
static void show_help(void) {
    ui_head(PM_TEXT("Guia da portaria"));
    ui_text(PM_TEXT("  1  Entrada: indique matricula, tipo e lugar ou auto.")); ui_nl();
    ui_text(PM_TEXT("  2  Saida: emite recibo em history.log e liberta o lugar.")); ui_nl();
    ui_text(PM_TEXT("  3  Rota: percorre corredores e rampas ate a porta L ou R.")); ui_nl();
    ui_text(PM_TEXT("  4  Lista: matricula ou permanencia, da mais longa a mais curta.")); ui_nl();
    ui_text(PM_TEXT("  5  Tarifario em centimos.  6  Reservar ou sinalizar avaria.")); ui_nl();
    ui_text(PM_TEXT("  7  Guardar.  8  Repor o estado guardado.  9  Administrar.")); ui_nl();
    ui_text(PM_TEXT("  Clique num lugar para ver as acoes. As abas mudam de piso.")); ui_nl();
    ui_text(PM_TEXT("  Setas escolhem; Enter confirma; Esc volta. Tab muda o foco.")); ui_nl();
    ui_text(PM_TEXT("  Sim: S/Y. Nao: N. A opcao destacada e o valor de Enter.")); ui_nl();
    ui_text(PM_TEXT("  Na barra Comando: entrada, saida, rota, ativos, config, estado,")); ui_nl();
    ui_text(PM_TEXT("  guardar, carregar, admin. Os numeros 1-9 continuam disponiveis.")); ui_nl();
    ui_text(PM_TEXT("  debug on | debug off   Ativar ou silenciar diagnostico.")); ui_nl();
    ui_text(PM_TEXT("  quit / sair termina. Se houver alteracoes, pode guarda-las ao sair.")); ui_nl();
    pause_page();
}

// Commands, tariff strategies and sort order each use independent callbacks.
typedef void (*CmdFn)(Park *);
struct Command { char *label; CmdFn run; };
static const struct Command commands[9] = {
    {PM_TEXT("Entrada"), enter_car}, {PM_TEXT("Saida"), leave_car}, {PM_TEXT("Rota de saida"), show_route},
    {PM_TEXT("Veiculos ativos"), show_list}, {PM_TEXT("Tarifario"), edit_config}, {PM_TEXT("Estado do lugar"), mark_bay},
    {PM_TEXT("Guardar"), save_game}, {PM_TEXT("Carregar"), load_game}, {PM_TEXT("Administrar"), admin}
};

static int command_index(char *command) {
    if (command[0] >= '1' && command[0] <= '9' && !command[1]) return command[0] - '1';
    char *names[9] = {"entrada", "saida", "rota", "ativos", "config", "estado", "guardar", "carregar", "admin"};
    for (int i = 0; i < 9; ++i) if (!pm_compare(command, names[i])) return i;
    return -1;
}

static int finish_shift(Park *p, int from_bar) {
    if (!p->dirty && !from_bar) return 1;
    ui_head(PM_TEXT("Terminar turno"));
    if (!p->dirty) return ui_confirm(PM_TEXT("Terminar o turno?"), 0) == 1;
    ui_text(PM_TEXT("  Ha alteracoes por guardar. Sim guarda e sai. Nao sai sem guardar.")); ui_nl();
    ui_text(PM_TEXT("  Esc volta ao posto.")); ui_nl();
    int answer = ui_confirm(PM_TEXT("Guardar antes de sair?"), 1);
    if (answer == 0) return 1;
    if (answer != 1) return 0;
    save_game(p);
    return !p->dirty;
}

/** Run the interactive DOS-style operator console on the connected TTY. */
int park_console(void) {
    Park p = {0};
    if (!park_init(&p, 4, 20)) { ui_text(PM_TEXT("Memoria insuficiente.")); ui_nl(); return 1; }
    pm_input_begin();
    ui_esc("[?1000h"); ui_esc("[?1006h");
    int loaded = park_load(&p);
    p.view_floor = 0;
    notice(&p, loaded > 0 ? PM_TEXT("Turno retomado. Dados carregados.") : loaded == 0
        ? PM_TEXT("Portaria pronta. Parque de fabrica: 4 pisos x 20 lugares.") : PM_TEXT("Dados invalidos. Parque de fabrica ativo."));
    char command[40];
    int focus = 0;
    for (;;) {
        int n = ui_dashboard(&p, &focus, command, 40);
        if (n == PM_EOF) break;
        if (n == PM_CANCEL) continue;
        if (n < 0) { notice(&p, PM_TEXT("Linha invalida ou demasiado longa.")); continue; }
        if (n == 0) continue;
        if (!pm_compare(command, "quit") || !pm_compare(command, "sair") || !pm_compare(command, "sair?")) {
            if (finish_shift(&p, !pm_compare(command, "sair?"))) break;
            continue;
        }
        int i = command_index(command);
        if (i >= 0) {
            ui_head(commands[i].label);
#if PARK_DEBUG_ENABLED
            if (p.debug) park_log(&p, PM_DEBUG, "DEBUG | comando=%d piso=%d ativos=%d", i + 1, p.view_floor, p.count);
#endif
            commands[i].run(&p);
        } else if (!pm_compare(command, ">") || !pm_compare(command, "+")) {
            p.view_floor = (p.view_floor + 1) % p.floors;
        } else if (!pm_compare(command, "<") || !pm_compare(command, "-")) {
            p.view_floor = (p.view_floor + p.floors - 1) % p.floors;
        } else if (!pm_compare(command, "help") || !pm_compare(command, "ajuda")) show_help();
#if PARK_DEBUG_ENABLED
        else if (!pm_compare(command, "debug on") || !pm_compare(command, "debug off")) {
            p.debug = !pm_compare(command, "debug on"); p.log_level = p.debug ? PM_DEBUG : PM_INFO;
            if (p.debug) park_log(&p, PM_DEBUG, "Piso %d, ativos %d", p.view_floor, p.count);
            notice(&p, p.debug ? PM_TEXT("Diagnostico ligado.") : PM_TEXT("Diagnostico desligado."));
        }
#endif
        else notice(&p, PM_TEXT("Comando invalido. Escreva help."));
    }
    park_clear(&p);
    ui_esc("[?1006l"); ui_esc("[?1000l");
    ui_head(PM_TEXT("Turno encerrado")); ui_text(PM_TEXT("  Portaria encerrada.")); ui_nl();
    pm_input_end();
    return pm_allocations() == 0 ? 0 : 1;
}
#ifndef PARK_TEST
int main(void) { return park_console(); }
#endif
