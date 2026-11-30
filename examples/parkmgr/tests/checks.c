/* Test the exact same translation unit as the interactive native build. */
#define main parkmgr_console_main
#include "../src/main.c"
#undef main
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(test) do { if (!(test)) { \
    fprintf(stderr, "FAIL at %s:%d: %s\n", __FILE__, __LINE__, #test); \
    exit(EXIT_FAILURE); \
} } while (0)

static void check_snapshot_and_logs(void) {
    Park park;
    Park copy;
    char audit[8192];
    int baseline = pm_allocations();
    CHECK(park_init(&park, 4, 20));
    CHECK(park_init(&copy, 1, 2));
    CHECK(park_load(&copy) == 0);
    CHECK(park_enter(&park, "AB-12-CD", LIGEIRO, 991, -1, -1) == 1);
    CHECK(park_enter(&park, "ZZ-77-YY", PESADO, 953, 1, 3) == 1);
    CHECK(park_mark(&park, 2, 4, RESERVADO));
    CHECK(park_mark(&park, 3, 5, DEFEITO));
    park.tar.next = 310;
    park.tar.mult[MOTO] = 175;
    CHECK(tariff_select(&park.tar, 1));
    CHECK(park_save(&park));
    CHECK(park_load(&copy) == 1);
    CHECK(copy.floors == 4 && copy.cols == 20 && copy.count == 2);
    CHECK(copy.spots[2][4].state == RESERVADO && copy.spots[3][5].state == DEFEITO);
    CHECK(copy.spots[1][3].state == OCUPADO);
    CHECK(copy.tar.next == 310 && copy.tar.mult[MOTO] == 175 && copy.tar.progressive);
    Stay *found = park_find(&copy, "ZZ-77-YY");
    CHECK(found && found->floor == 1 && found->col == 3 && found->type == PESADO && found->minute == 953);
    FILE *file = fopen("state.dat", "w");
    CHECK(file && fputs("corrupted\n", file) >= 0 && fclose(file) == 0);
    CHECK(park_load(&copy) < 0);
    CHECK(copy.floors == 4 && copy.cols == 20 && copy.count == 2 && copy.spots[2][4].state == RESERVADO);
    CHECK(park_find(&copy, "ZZ-77-YY") == found);
    CHECK(park_audit_exit(&copy, found, 1030, 450, 1));
    CHECK(park_leave(&copy, found));
    CHECK(!park_find(&copy, "ZZ-77-YY") && copy.spots[1][3].state == LIVRE);

    copy.debug = 1;
    copy.log_level = PM_WARN;
    park_log(&copy, PM_DEBUG, "SKIP-A");
    park_log(&copy, PM_INFO, "SKIP-B");
    park_log(&copy, PM_WARN, "WARN-%s", "PLATE");
    park_log(&copy, PM_ERROR, "ERROR-%d", 42);
    file = fopen("history.log", "r");
    CHECK(file != NULL);
    size_t n = fread(audit, 1, sizeof(audit) - 1, file);
    CHECK(!ferror(file) && !fclose(file) && n < sizeof(audit) - 1);
    audit[n] = 0;
    CHECK(strstr(audit, "ZZ-77-YY") && strstr(audit, "WARN-PLATE") && strstr(audit, "ERROR-42"));
    CHECK(!strstr(audit, "SKIP-A") && !strstr(audit, "SKIP-B"));
    park_clear(&copy);
    park_clear(&park);
    CHECK(pm_allocations() == baseline);
}

int main(void) {
    Park p;
    Route r;
    Stay *order[4];
    int baseline = pm_allocations();
    CHECK(park_init(&p, 4, 20));
    CHECK(park_enter(&p, "AB-12-CD", LIGEIRO, 100, -1, -1) == 1);
    Stay *first = park_find(&p, "AB-12-CD");
    CHECK(first && first->floor == 0 && first->col == 0);
    char *invalid[] = {"", "BAD", "TOO-LONG9", "ab-12-cd", "AB_12_CD", "A B123"};
    for (unsigned i = 0; i < sizeof(invalid) / sizeof(invalid[0]); ++i)
        CHECK(park_enter(&p, invalid[i], MOTO, 100, -1, -1) < 0);
    CHECK(park_enter(&p, "AB-12-CD", MOTO, 102, -1, -1) < 0 && p.count == 1);
    CHECK(park_enter(&p, "ZZ-11-XX", MOTO, 90, -1, -1) == 1);
    CHECK(park_list(&p, order, 0) == 2 && !strcmp(order[0]->plate, "AB-12-CD"));
    CHECK(park_list(&p, order, 1) == 2 && !strcmp(order[0]->plate, "ZZ-11-XX"));
    p.tar.first = 200;
    p.tar.minimum = 100;
    p.tar.next = 80;
    CHECK(tariff_price(&p.tar, 59, LIGEIRO) == 100);
    CHECK(tariff_price(&p.tar, 60, LIGEIRO) == 200);
    CHECK(tariff_price(&p.tar, 61, LIGEIRO) == 280);
    int linear = tariff_price(&p.tar, 240, LIGEIRO);
    CHECK(tariff_select(&p.tar, 1));
    CHECK(tariff_price(&p.tar, 240, LIGEIRO) < linear);
    CHECK(tariff_price(&p.tar, 240, PESADO) > tariff_price(&p.tar, 240, MOTO));
    CHECK(park_route(&p, 3, 7, &r));
    CHECK(r.gate == 0 && r.count == 11 && r.distance.metres == 50);
    CHECK(r.path[0] == 67 && r.path[7] == 60 && r.path[10] == 0);
    CHECK(!park_route(&p, 4, 0, &r));
    park_clear(&p);
    CHECK(park_init(&p, 1, 1));
    CHECK(park_enter(&p, "AB-12-CD", LIGEIRO, 0, -1, -1) == 1);
    CHECK(park_enter(&p, "QQ-55-ZZ", MOTO, 1, -1, -1) < 0 && p.count == 1);
    park_clear(&p);
    CHECK(park_init(&p, PARK_MAX_FLOORS, PARK_MAX_COLS));
    for (int i = 0; i < PARK_CAPACITY; ++i) {
        char plate[9];
        CHECK(snprintf(plate, sizeof(plate), "PK%04d", i) == 6);
        CHECK(park_enter(&p, plate, LIGEIRO, i, -1, -1) == 1);
    }
    CHECK(p.count == 400 && p.spots[7][49].state == OCUPADO);
    CHECK(park_enter(&p, "AB-12-CD", LIGEIRO, 0, -1, -1) < 0);
    park_clear(&p);
    CHECK(pm_allocations() == baseline);
    check_snapshot_and_logs();
    puts("T01-T10 passed");
    return 0;
}
