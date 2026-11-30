#include "park.h"

#ifdef PARK_NATIVE
#include <stdlib.h>
#endif

int park_valid_plate(char *plate) {
    int n = 0;
    if (plate == 0) return 0;
    while (n < 9 && plate[n] != 0) {
        int ch = plate[n];
        if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-'))
            return 0;
        n++;
    }
    return n >= 6 && n <= 8;
}

/** Initialize a new or cleared park. A live park must be cleared before reuse. */
int park_init(Park *park, int floors, int cols) {
    if (park == 0 || floors < 1 || floors > PARK_MAX_FLOORS
        || cols < 1 || cols > PARK_MAX_COLS) return 0;
    park->floors = 0;
    park->cols = cols;
    park->active = 0;
    park->count = 0;
    park->debug = 0;
    park->log_level = PM_INFO;
    park->view_floor = 0;
    park->picked_col = -1;
    park->dirty = 0;
    park->notice[0] = 0;
    park->spots = (Spot **)pm_alloc(floors * sizeof(Spot *));
    if (park->spots == 0) goto cleanup;
    // The floor count is advanced only after each allocation succeeds.
    // It therefore also counts the rows that cleanup must release.
    for (int f = 0; f < floors; f++) {
        park->spots[f] = (Spot *)pm_alloc(cols * sizeof(Spot));
        if (park->spots[f] == 0) goto cleanup;
        park->floors++;
        for (int c = 0; c < cols; c++) {
            Spot *spot = &park->spots[f][c];
            spot->state = LIVRE;
            spot->floor = f;
            spot->col = c;
        }
    }
    tariff_defaults(&park->tar);
    return 1;
cleanup:
    park_clear(park);
    return 0;
}

/** Release all active records. The containing Park belongs to the caller. */
void park_clear(Park *park) {
    if (park == 0) return;
    Stay *stay = park->active;
    while (stay != 0) {
        Stay *next = stay->next;
        pm_free(stay);
        stay = next;
    }
    for (int f = 0; f < park->floors; f++) pm_free(park->spots[f]);
    if (park->spots != 0) pm_free(park->spots);
    park->spots = 0;
    park->active = 0;
    park->count = 0;
    park->floors = 0;
    park->cols = 0;
}

/** Return the active ticket for an exact plate, or null if none exists. */
Stay *park_find(Park *park, char *plate) {
    if (park == 0 || !park_valid_plate(plate)) return 0;
    for (Stay *stay = park->active; stay != 0; stay = stay->next) {
        if (pm_compare(stay->plate, plate) == 0) return stay;
    }
    return 0;
}

static int valid_spot(Park *park, int floor, int col) {
    return floor >= 0 && floor < park->floors && col >= 0 && col < park->cols;
}

/** Admit a vehicle; (-1,-1) selects the first free spot in floor order. */
int park_enter(Park *park, char *plate, int type, int minute, int floor, int col) {
    if (!park_valid_plate(plate)) return -1;
    if (park == 0 || type < LIGEIRO || type > PESADO || minute < 0) return -3;
    if (park_find(park, plate) != 0) return -2;
    int automatic = floor == -1 && col == -1;
    if (!automatic && !valid_spot(park, floor, col)) return -3;
    if (!automatic && park->spots[floor][col].state != LIVRE) return -4;
    if (park->count == park->floors * park->cols) return -4;

    // Own the pending ticket until it can be linked to a free spot.
    Stay *stay = (Stay *)pm_alloc(sizeof(Stay));
    if (stay == 0) return -5;
    if (automatic) {
        for (int f = 0; f < park->floors && floor < 0; f++) {
            for (int c = 0; c < park->cols; c++) {
                if (park->spots[f][c].state != LIVRE) continue;
                floor = f;
                col = c;
                break;
            }
        }
        if (floor < 0) goto unavailable;
    }

    int i = 0;
    while (plate[i]) {
        stay->plate[i] = plate[i];
        i++;
    }
    stay->plate[i] = 0;
    stay->type = type;
    stay->minute = minute;
    stay->floor = floor;
    stay->col = col;
    stay->next = park->active;
    park->active = stay;
    park->spots[floor][col].state = OCUPADO;
    park->count++;
    return 1;
unavailable:
    // Reserved and faulty bays can exhaust capacity even with few active tickets.
    pm_free(stay);
    return -4;
}

/** Unlink one live ticket without changing other vehicles or marked spots. */
int park_leave(Park *park, Stay *stay) {
    if (park == 0 || stay == 0) return 0;
    // Preserve the predecessor while walking the singly linked list.
    Stay *prev = 0;
    Stay *cur = park->active;
    while (cur != 0 && cur != stay) {
        prev = cur;
        cur = cur->next;
    }
    if (cur == 0) return 0;
    if (prev == 0) park->active = cur->next;
    else prev->next = cur->next;
    park->spots[cur->floor][cur->col].state = LIVRE;
    park->count--;
    pm_free(cur);
    return 1;
}

/** Mark an unoccupied spot as free, reserved or faulty. */
int park_mark(Park *park, int floor, int col, int state) {
    if (park == 0 || !valid_spot(park, floor, col)) return 0;
    if (state != LIVRE && state != RESERVADO && state != DEFEITO) return 0;
    if (park->spots[floor][col].state == OCUPADO) return 0;
    park->spots[floor][col].state = state;
    return 1;
}

static int compare_registration(Stay *a, Stay *b) {
    return pm_compare(a->plate, b->plate);
}

static int compare_arrival(Stay *a, Stay *b) {
    if (a->minute < b->minute) return -1;
    if (a->minute > b->minute) return 1;
    return compare_registration(a, b);
}

#ifdef PARK_NATIVE
static int native_registration(const void *a, const void *b) {
    return compare_registration(*(Stay *const *)a, *(Stay *const *)b);
}

static int native_arrival(const void *a, const void *b) {
    return compare_arrival(*(Stay *const *)a, *(Stay *const *)b);
}
#else
typedef int (*stay_cmp_fn)(Stay *, Stay *);

/* C1 has no libc qsort. Partition an array of pointers, leaving the list intact.
   Recurse into the shorter partition so the MIPS stack stays logarithmic. */
static void sort_stays(Stay **rows, int lo, int hi, stay_cmp_fn cmp) {
    while (lo < hi) {
        int i = lo;
        int j = hi;
        Stay *pivot = rows[lo + (hi - lo) / 2];
        while (i <= j) {
            while (cmp(rows[i], pivot) < 0) i++;
            while (cmp(rows[j], pivot) > 0) j--;
            if (i <= j) {
                Stay *tmp = rows[i];
                rows[i] = rows[j];
                rows[j] = tmp;
                i++;
                j--;
            }
        }
        if (j - lo < hi - i) {
            sort_stays(rows, lo, j, cmp);
            lo = i;
        } else {
            sort_stays(rows, i, hi, cmp);
            hi = j;
        }
    }
}
#endif

/** Fill an array of at least park->count pointers; oldest or plate order. */
int park_list(Park *park, Stay **out, int by_time) {
    int count = 0;
    for (Stay *stay = park->active; stay != 0; stay = stay->next) {
        out[count++] = stay;
    }
    if (count > 1) {
#ifdef PARK_NATIVE
        qsort(out, (size_t)count, sizeof(*out), by_time ? native_arrival : native_registration);
#else
        if (by_time) sort_stays(out, 0, count - 1, compare_arrival);
        else sort_stays(out, 0, count - 1, compare_registration);
#endif
    }
    return count;
}
