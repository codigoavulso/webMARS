#include "park.h"
#include <stdarg.h>

// This bounded formatter implements the formats used by the audit and the two text files.
static int log_format(char *out, int capacity, char *fmt, va_list ap) {
    int n = 0;
    if (capacity < 1) return -1;
    while (*fmt) {
        int ch = *fmt++;
        if (ch == '%') {
            char digits[16];
            int used = 0;
            ch = *fmt++;
            if (ch == 's') {
                char *word = va_arg(ap, char *);
                if (!word) return -1;
                while (*word) {
                    if (n >= capacity - 1) return -1;
                    out[n++] = *word++;
                }
                continue;
            }
            if (ch == 'd') {
                int value = va_arg(ap, int);
                // Work in the negative range, which also represents the smallest signed int.
                if (value < 0) {
                    if (n >= capacity - 1) return -1;
                    out[n++] = '-';
                } else value = -value;
                do { digits[used++] = (char)('0' - value % 10); value /= 10; } while (value);
                while (used) {
                    if (n >= capacity - 1) return -1;
                    out[n++] = digits[--used];
                }
                continue;
            }
            if (ch != '%') return -1;
        }
        if (n >= capacity - 1) return -1;
        out[n++] = (char)ch;
    }
    out[n] = 0;
    return n;
}

/** Format into a caller-owned buffer and report overflow instead of writing a partial record. */
int pm_format(char *out, int capacity, char *fmt, ...) {
    va_list ap;
    int result;
    va_start(ap, fmt);
    result = log_format(out, capacity, fmt, ap);
    va_end(ap);
    return result;
}

static int append_history(char *line) {
    // Reopen in append mode for each complete event so every command flushes its audit record.
    static PmFile logfp;
    if (pm_file_open(&logfp, 2, 2) != 1) return 0;
    int written = pm_file_write(&logfp, line);
    int closed = pm_file_close(&logfp);
    return written == 1 && closed == 1;
}

/** Filter a variadic diagnostic and send persistent severities to history.log. */
int park_log(Park *p, int level, char *fmt, ...) {
    char body[160], line[208], stamp[24];
    char *names[4] = {"DEBUG", "INFO", "WARN", "ERROR"};
    va_list ap;
    if (level < PM_DEBUG || level > PM_ERROR) return 0;
    if (level < p->log_level || (level == PM_DEBUG && !p->debug)) return 1;
    va_start(ap, fmt);
    int size = log_format(body, 160, fmt, ap);
    va_end(ap);
    if (size < 0) return 0;
    pm_date(pm_now(), stamp);
    if (pm_format(line, 208, "%s %s %s\n", stamp, names[level], body) < 0) return 0;
    if (level == PM_DEBUG) {
#if PARK_DEBUG_ENABLED
        ui_text(body);
        ui_nl();
#endif
        return 1;
    }
    return append_history(line);
}

/** Append a financial exit even when the operator has filtered INFO diagnostics. */
int park_audit_exit(Park *p, Stay *stay, int now, int price, int forced) {
    char line[208], entry[24], exit_time[24];
    if (!p || !stay || now < stay->minute || price < 0) return 0;
    // Preserve both times in the ledger after the active node has been removed.
    pm_date(stay->minute, entry);
    pm_date(now, exit_time);
    char *action = "EXIT";
    if (forced) action = "FORCED_EXIT";
    if (pm_format(line, 208, "%s INFO %s %s N%d C%d type=%d in=%s out=%s cents=%d\n",
        exit_time, action, stay->plate, stay->floor, stay->col, (int)stay->type, entry, exit_time, price) < 0) return 0;
    return append_history(line);
}
