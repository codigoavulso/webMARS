#include "park.h"

#define PM_INT_MAX 2147483647

// Check before multiplication so an excessive bill fails without wrapping.
static int add_product(int *value, int n, int unit) {
    if (unit && n > (PM_INT_MAX - *value) / unit) return 0;
    *value += n * unit;
    return 1;
}

// Work in 1/200 of a cent, retaining the remainder until the final total.
// A 50% discount and a two-decimal multiplier then share one rounding.
static int add_band(int *amount, int *fraction, int hours, int cents, int pct, int half) {
    if (hours == 0 || cents == 0 || pct == 0) return 1;
    int divisor = half ? 200 : 100;
    int unit = 0;
    int small = (cents % divisor) * (pct % divisor);
    if (!add_product(&unit, cents, pct / divisor)) return 0;
    if (!add_product(&unit, cents / divisor, pct % divisor)) return 0;
    if (!add_product(&unit, 1, small / divisor)) return 0;
    if (!add_product(amount, hours, unit)) return 0;
    int rem = (small % divisor) * (200 / divisor);
    if (!add_product(amount, hours / 200, rem)) return 0;
    int tail = (hours % 200) * rem + *fraction;
    *fraction = tail % 200;
    return add_product(amount, 1, tail / 200);
}

static int price_bands(Tariff *t, int minutes, int type, int progressive) {
    if (minutes < 0 || type < 0 || type > 2) return -1;
    int pct = t->mult[type];
    if (pct < 0 || t->minimum < 0 || t->first < 0 || t->next < 0) return -1;
    int amount = 0;
    int fraction = 0;
    int start = minutes < 60 ? t->minimum : t->first;
    if (!add_band(&amount, &fraction, 1, start, pct, 0)) return -1;
    if (minutes > 60) {
        // An extra hour starts on minute 61; the fourth starts on minute 181.
        int extra = (minutes - 1) / 60;
        int full = progressive && extra > 2 ? 2 : extra;
        if (!add_band(&amount, &fraction, full, t->next, pct, 0)) return -1;
        if (!add_band(&amount, &fraction, extra - full, t->next, pct, 1)) return -1;
    }
    // A higher configured minimum cannot make a longer stay cheaper at minute 60.
    if (minutes >= 60 && t->minimum > t->first) {
        int floor_cents = 0;
        int floor_fraction = 0;
        if (!add_band(&floor_cents, &floor_fraction, 1, t->minimum, pct, 0)) return -1;
        if (floor_cents > amount || (floor_cents == amount && floor_fraction > fraction)) {
            amount = floor_cents;
            fraction = floor_fraction;
        }
    }
    if (fraction >= 100 && !add_product(&amount, 1, 1)) return -1;
    return amount;
}

static int linear_price(Tariff *t, int minutes, int type) {
    return price_bands(t, minutes, type, 0);
}

static int progressive_price(Tariff *t, int minutes, int type) {
    return price_bands(t, minutes, type, 1);
}

/** Select linear billing (0) or half-price hours from hour four onward (1). */
int tariff_select(Tariff *t, int progressive) {
    if (t == 0 || (progressive != 0 && progressive != 1)) return 0;
    t->progressive = progressive;
    if (progressive) t->calc = progressive_price;
    else t->calc = linear_price;
    return 1;
}

/** Restore the factory tariff. Prices are cents, multipliers are hundredths. */
void tariff_defaults(Tariff *t) {
    t->first = PARK_FIRST;
    t->next = PARK_NEXT;
    t->minimum = PARK_MINIMUM;
    t->mult[LIGEIRO] = 100;
    t->mult[MOTO] = 50;
    t->mult[PESADO] = 200;
    tariff_select(t, 0);
}

/** Return a rounded charge in cents, or -1 for invalid/unrepresentable input. */
int tariff_price(Tariff *t, int minutes, int type) {
    if (t == 0 || t->calc == 0) return -1;
    return t->calc(t, minutes, type);
}
