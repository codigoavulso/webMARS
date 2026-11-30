#include "park.h"

#define METRES_PER_STEP 5

// The first visit to a bay records the next vertex on its shortest way out.
static int route_visit(int vertex, int from, short *next, unsigned short *queue,
                       int written) {
    if (next[vertex] < 0) {
        next[vertex] = (short)from;
        queue[written % PARK_CAPACITY] = (unsigned short)vertex;
        return written + 1;
    }
    return written;
}

/** Find a shortest route along aisles and end ramps. Return 0 for bad coordinates. */
int park_route(Park *p, int floor, int col, Route *r) {
    if (p == 0 || r == 0 || p->floors < 1 || p->floors > PARK_MAX_FLOORS ||
        p->cols < 1 || p->cols > PARK_MAX_COLS || floor < 0 || floor >= p->floors ||
        col < 0 || col >= p->cols) return 0;

    int size = p->floors * p->cols;
    int origin = floor * p->cols + col;
    short next[PARK_CAPACITY];
    unsigned short queue[PARK_CAPACITY];
    for (int i = 0; i < size; i++) next[i] = -1;
    int read_pos = 0;
    // Seed both exits. The left gate enters the queue first and wins distance ties.
    int written = route_visit(0, 0, next, queue, 0);
    written = route_visit(size - 1, size - 1, next, queue, written);
    while (read_pos < written && next[origin] < 0) {
        int vertex = queue[read_pos % PARK_CAPACITY];
        read_pos++;
        int c = vertex % p->cols;
        if (c > 0)
            written = route_visit(vertex - 1, vertex, next, queue, written);
        if (c + 1 < p->cols)
            written = route_visit(vertex + 1, vertex, next, queue, written);
        // Only the two ends of an aisle connect to adjacent floors.
        if (c == 0 || c + 1 == p->cols) {
            if (vertex >= p->cols)
                written = route_visit(vertex - p->cols, vertex, next, queue, written);
            if (vertex + p->cols < size)
                written = route_visit(vertex + p->cols, vertex, next, queue, written);
        }
    }

    int vertex = origin;
    r->count = 0;
    while (1) {
        r->path[r->count] = (unsigned short)vertex;
        r->count++;
        if (vertex == next[vertex]) break;
        vertex = next[vertex];
    }
    r->gate = vertex == 0 ? 0 : 1;
    // Convert the returned distance in place; the vertex count retains the step count.
    r->distance.steps = (unsigned short)(r->count - 1);
    r->distance.metres = (unsigned short)(r->distance.steps * METRES_PER_STEP);
    return 1;
}

typedef void (*RouteSegmentFn)(int, int, int, int);

static void route_segments(Park *p, Route *r, RouteSegmentFn consume) {
    int i = 0;
    while (i + 1 < r->count) {
        int start = r->path[i];
        int delta = (int)r->path[i + 1] - start;
        i++;
        while (i + 1 < r->count && (int)r->path[i + 1] - (int)r->path[i] == delta) i++;
        int end = r->path[i];
        consume(start / p->cols, start % p->cols, end / p->cols, end % p->cols);
    }
}

static void print_segment(int floor, int col, int end_floor, int end_col) {
    if (floor == end_floor) {
        ui_text(PM_TEXT("  CORREDOR   N")); ui_num(floor);
        ui_text("  C"); ui_num(col); ui_text(" -> C"); ui_num(end_col);
    } else {
        ui_text(PM_TEXT("  RAMPA      C")); ui_num(col);
        ui_text("  N"); ui_num(floor); ui_text(" -> N"); ui_num(end_floor);
    }
    ui_nl();
}

/** Print one instruction per straight stretch and the exterior gate at its end. */
void route_print(Park *p, Route *r) {
    if (p == 0 || r == 0 || r->count < 1) return;
    route_segments(p, r, print_segment);
    ui_text(PM_TEXT("  SAIDA ")); ui_text(r->gate == 0 ? "L" : "R");
    ui_text("    "); ui_num(r->count - 1); ui_text(PM_TEXT(" passos / "));
    ui_num(r->distance.metres); ui_text(" m"); ui_nl();
}
