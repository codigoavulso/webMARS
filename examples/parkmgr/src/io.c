#include "park.h"

struct SavedConfig { int value[9]; int origin[9]; };
typedef struct SavedConfig SavedConfig;

// Split a bounded input line in place; the tokens live only until the next read.
static int snap_words(char *line, char **words, int capacity) {
    int count = 0;
    while (*line) {
        while (*line == ' ' || *line == '\t' || *line == '\r') ++line;
        if (!*line) break;
        if (count == capacity) return -1;
        words[count++] = line;
        while (*line && *line != ' ' && *line != '\t' && *line != '\r') ++line;
        if (*line) { *line = 0; ++line; }
    }
    return count;
}

static char *config_key(int index) {
    char *keys[9] = {"n_niveis", "m_lugares", "preco_1h", "preco_hora_seg", "preco_minimo",
                     "mult_lig", "mult_moto", "mult_pesado", "estrategia"};
    return keys[index];
}

static int config_limit(int index) {
    if (index == 0) return PARK_MAX_FLOORS;
    if (index == 1) return PARK_MAX_COLS;
    if (index < 5) return PARK_MAX_RATE;
    if (index < 8) return PARK_MAX_MULT;
    return 1;
}

static void copy_config(Park *p, SavedConfig *cfg) {
    cfg->value[0] = p->floors;
    cfg->value[1] = p->cols;
    cfg->value[2] = p->tar.first;
    cfg->value[3] = p->tar.next;
    cfg->value[4] = p->tar.minimum;
    for (int i = 0; i < 3; ++i) cfg->value[5+i] = p->tar.mult[i];
    cfg->value[8] = p->tar.progressive;
}

static void set_tariff(Park *p, SavedConfig *cfg) {
    p->tar.first = cfg->value[2];
    p->tar.next = cfg->value[3];
    p->tar.minimum = cfg->value[4];
    for (int i = 0; i < 3; ++i) p->tar.mult[i] = cfg->value[5+i];
    tariff_select(&p->tar, cfg->value[8]);
}

static int config_matches_origin(SavedConfig *saved, SavedConfig *cfg) {
    for (int i = 0; i < 9; ++i) if (saved->value[i] != cfg->origin[i]) return 0;
    return 1;
}

static int read_config(SavedConfig *cfg) {
    PmFile file;
    int opened = pm_file_open(&file, 0, 0);
    if (opened != 1) return opened;
    char line[160];
    char *words[10];
    int mask = 0, read = 0, ok = 1, any = 0, generated = 0, ended = 0;
    cfg->origin[0] = 0;
    while ((read = pm_file_line(&file, line, 160)) == 1) {
        if (pm_compare(line, "#end") == 0) { ended = 1; continue; }
        if (!ok) continue;
        int n = snap_words(line, words, 10);
        if (!n) continue;
        any = 1;
        if (n > 0 && pm_compare(words[0], "#snapshot") == 0) {
            generated = 1;
            if (n != 10 || cfg->origin[0]) { ok = 0; continue; }
            for (int j = 0; j < 9; ++j) {
                cfg->origin[j] = pm_uint(words[j+1], config_limit(j));
                if (cfg->origin[j] < 0 || (j < 2 && !cfg->origin[j])) ok = 0;
            }
            continue;
        }
        if (line[0] == '#') continue;
        if (n != 2) { ok = 0; continue; }
        int i = 0;
        while (i < 9 && pm_compare(words[0], config_key(i)) != 0) ++i;
        if (i == 9 || (mask & (1 << i))) { ok = 0; continue; }
        int value;
        if (i == 8) {
            if (pm_compare(words[1], "linear") == 0) value = 0;
            else if (pm_compare(words[1], "progressiva") == 0) value = 1;
            else value = -1;
        } else if (i >= 5) value = pm_decimal(words[1], config_limit(i));
        else value = pm_uint(words[1], config_limit(i));
        if (value < 0 || (i < 2 && !value)) { ok = 0; continue; }
        cfg->value[i] = value;
        mask |= 1 << i;
    }
    if (pm_file_close(&file) < 0 || read < 0) return -1;
    if (mask != 511 && !ended && (generated || !any || (ok && !mask))) return -2;
    if (mask != 511) ok = 0;
    if (!ok) return -1;
    return 1;
}

static int write_config(SavedConfig *cfg) {
    PmFile file;
    char line[96];
    if (pm_file_open(&file, 0, 1) != 1) return 0;
    int ok = pm_format(line, 96, "#snapshot %d %d %d %d %d %d %d %d %d\n",
        cfg->value[0], cfg->value[1], cfg->value[2], cfg->value[3], cfg->value[4],
        cfg->value[5], cfg->value[6], cfg->value[7], cfg->value[8]) >= 0;
    if (ok) ok = pm_file_write(&file, line) == 1;
    for (int i = 0; ok && i < 9; ++i) {
        int v = cfg->value[i], size;
        char *key = config_key(i);
        if (i == 8) {
            char *strategy = "linear";
            if (v) strategy = "progressiva";
            size = pm_format(line, 96, "%s %s\n", key, strategy);
        } else if (i >= 5) size = pm_format(line, 96, "%s %d.%d%d\n", key, v / 100, (v / 10) % 10, v % 10);
        else size = pm_format(line, 96, "%s %d\n", key, v);
        ok = size >= 0 && pm_file_write(&file, line) == 1;
    }
    if (ok) ok = pm_file_write(&file, "#end\n") == 1;
    if (pm_file_close(&file) < 0) ok = 0;
    return ok;
}

/** Save a complete, counted frame. Earlier snapshots survive an interrupted append. */
int park_save(Park *p) {
    SavedConfig cfg;
    PmFile file;
    char line[160];
    int marked = 0;
    copy_config(p, &cfg);
    if (!write_config(&cfg) || pm_file_open(&file, 1, 2) != 1) return 0;
    // A fresh line lets the next save recover even if the preceding record was interrupted.
    int ok = pm_format(line, 160, "\nPARK1 %d %d %d %d %d %d %d %d %d\n",
        p->floors, p->cols, p->tar.first, p->tar.next, p->tar.minimum, p->tar.mult[0],
        p->tar.mult[1], p->tar.mult[2], p->tar.progressive) >= 0 && pm_file_write(&file, line) == 1;
    for (int f = 0; ok && f < p->floors; ++f) {
        for (int c = 0; ok && c < p->cols; ++c) {
            int status = p->spots[f][c].state;
            if (status != RESERVADO && status != DEFEITO) continue;
            ok = pm_format(line, 160, "M %d %d %d\n", f, c, status) >= 0 && pm_file_write(&file, line) == 1;
            ++marked;
        }
    }
    for (Stay *s = p->active; ok && s != 0; s = s->next) {
        ok = pm_format(line, 160, "V %d %d %d %d %s\n",
            s->floor, s->col, (int)s->type, s->minute, s->plate) >= 0 && pm_file_write(&file, line) == 1;
    }
    if (ok) ok = pm_format(line, 160, "END %d %d\n", p->count, marked) >= 0 && pm_file_write(&file, line) == 1;
    if (pm_file_close(&file) < 0) ok = 0;
    return ok;
}

static int frame_header(Park *candidate, char **words, int n) {
    SavedConfig cfg;
    if (n != 10) return 0;
    for (int i = 0; i < 9; ++i) {
        cfg.value[i] = pm_uint(words[i+1], config_limit(i));
        if (cfg.value[i] < 0) return 0;
    }
    if (!park_init(candidate, cfg.value[0], cfg.value[1])) return 0;
    set_tariff(candidate, &cfg);
    return 1;
}

static int frame_item(Park *candidate, char **words, int n) {
    if (n != 4 && n != 6) return 0;
    int floor = pm_uint(words[1], candidate->floors-1);
    int col = pm_uint(words[2], candidate->cols-1);
    if (floor < 0 || col < 0 || candidate->spots[floor][col].state != LIVRE) return 0;
    if (n == 4 && pm_compare(words[0], "M") == 0) {
        int mark = pm_uint(words[3], DEFEITO);
        return (mark == DEFEITO || mark == RESERVADO) && park_mark(candidate, floor, col, mark);
    }
    if (n == 6 && pm_compare(words[0], "V") == 0) {
        int type = pm_uint(words[3], PESADO);
        int minute = pm_uint(words[4], 2147483647);
        return park_enter(candidate, words[5], type, minute, floor, col) == 1;
    }
    return 0;
}

static int read_frames(Park *best) {
    PmFile file;
    int opened = pm_file_open(&file, 1, 0);
    if (opened != 1) return opened;
    Park candidate = {0};
    char line[160];
    char *words[10];
    int read = 0, active = 0, valid = 0, marked = 0, ok = 1;
    while ((read = pm_file_line(&file, line, 160)) == 1) {
        int n = snap_words(line, words, 10);
        if (!n) continue;
        if (n > 0 && pm_compare(words[0], "PARK1") == 0) {
            park_clear(&candidate);
            active = 1;
            valid = frame_header(&candidate, words, n);
            marked = 0;
        } else if (!active) continue;
        else if (n > 0 && pm_compare(words[0], "END") == 0) {
            active = 0;
            if (!valid || n != 3 || pm_uint(words[1], PARK_CAPACITY) != candidate.count
                || pm_uint(words[2], PARK_CAPACITY) != marked) continue;
            park_clear(best);
            *best = candidate;
            // Move ownership; the next frame must never free the committed rows.
            candidate.active = 0;
            candidate.spots = 0;
            candidate.floors = 0;
        } else if (valid) {
            valid = frame_item(&candidate, words, n);
            if (valid && n == 4) ++marked;
        }
    }
    if (pm_file_close(&file) < 0 || read < 0 || !best->floors) ok = 0;
    park_clear(&candidate);
    if (!ok) return -1;
    return 1;
}

// Apply a hand-edited size only when every existing ticket and marked bay still fits.
static int apply_config(Park *p, SavedConfig *cfg) {
    if (p->floors != cfg->value[0] || p->cols != cfg->value[1]) {
        Park resized = {0};
        if (!park_init(&resized, cfg->value[0], cfg->value[1])) return 0;
        for (int f = 0; f < p->floors; ++f) {
            for (int c = 0; c < p->cols; ++c) {
                int mark = p->spots[f][c].state;
                if ((mark == RESERVADO || mark == DEFEITO) && !park_mark(&resized, f, c, mark)) goto failed;
            }
        }
        for (Stay *s = p->active; s != 0; s = s->next) {
            if (park_enter(&resized, s->plate, (int)s->type, s->minute, s->floor, s->col) != 1) goto failed;
        }
        park_clear(p);
        *p = resized;
        set_tariff(p, cfg);
        return 1;
failed:
        park_clear(&resized);
        return 0;
    }
    set_tariff(p, cfg);
    return 1;
}

/** Restore both files in staging. Zero means a new installation; errors preserve the live garage. */
int park_load(Park *p) {
    Park loaded = {0};
    SavedConfig cfg, saved;
    int state = read_frames(&loaded);
    int config = read_config(&cfg);
    if (!state && !config) return 0;
    if (state == 1 && config == -2) config = 0;
    if (state < 0 || config < 0) goto failed;
    if (state) copy_config(&loaded, &saved);
    // Only apply edits to the configuration that belongs to the last committed snapshot.
    if (config && (!state || !cfg.origin[0] || config_matches_origin(&saved, &cfg))) {
        if (!apply_config(&loaded, &cfg)) goto failed;
    }
    loaded.debug = p->debug;
    loaded.log_level = p->log_level;
    park_clear(p);
    *p = loaded;
    return 1;
failed:
    park_clear(&loaded);
    return -1;
}
