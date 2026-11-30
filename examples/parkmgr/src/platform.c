#include "park.h"
#include <stdlib.h>
#ifdef PARK_NATIVE
#include <errno.h>
#include <time.h>
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <poll.h>
#include <termios.h>
#include <unistd.h>
#endif
#else
#use <tty>
#endif

// One counter measures ownership on both targets, including allocation failures.
static int pm_count(int delta) { static int count = 0; count += delta; return count; }
int pm_allocations(void) { return pm_count(0); }
void *pm_alloc(int bytes) {
    if (bytes <= 0) return 0;
    void *ptr = malloc(bytes);
    if (ptr) pm_count(1);
    return ptr;
}
void pm_free(void *ptr) {
    if (ptr) { free(ptr); pm_count(-1); }
}

int pm_compare(char *a, char *b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a - (unsigned char)*b;
}

// Reject overflow before multiplication. A failed conversion never aliases zero.
int pm_uint(char *s, int max) {
    int n = 0;
    if (!*s || max < 0) return -1;
    while (*s) {
        int digit = *s++ - '0';
        if (digit < 0 || digit > 9 || digit > max || n > (max - digit) / 10) return -1;
        n = n * 10 + digit;
    }
    return n;
}
int pm_decimal(char *s, int max) {
    int n = 0, places = 0;
    if (*s < '0' || *s > '9' || max < 0) return -1;
    while (*s >= '0' && *s <= '9') {
        int digit = *s++ - '0';
        if (digit > max || n > (max - digit) / 10) return -1;
        n = n * 10 + digit;
    }
    if (*s == '.' || *s == ',') {
        ++s;
        if (*s < '0' || *s > '9') return -1;
        while (*s >= '0' && *s <= '9' && places < 2) {
            int digit = *s++ - '0';
            if (digit > max || n > (max - digit) / 10) return -1;
            n = n * 10 + digit;
            ++places;
        }
    }
    if (*s) return -1;
    while (places < 2) { if (n > max / 10) return -1; n *= 10; ++places; }
    return n;
}

#ifdef PARK_NATIVE
void pm_put(int byte) { putchar(byte); }

#ifdef _WIN32
static struct {
    HANDLE input, output;
    DWORD input_mode, output_mode;
    int console_input, console_output, left_down;
    unsigned char bytes[128];
    int size, pos, repeats;
} pm_console;

void pm_input_begin(void) {
    pm_console.input = GetStdHandle(STD_INPUT_HANDLE);
    pm_console.output = GetStdHandle(STD_OUTPUT_HANDLE);
    pm_console.size = pm_console.pos = pm_console.repeats = pm_console.left_down = 0;
    if (GetConsoleMode(pm_console.input, &pm_console.input_mode)) {
        DWORD mode = (pm_console.input_mode | ENABLE_EXTENDED_FLAGS | ENABLE_MOUSE_INPUT)
                     & ~(ENABLE_LINE_INPUT | ENABLE_ECHO_INPUT | ENABLE_QUICK_EDIT_MODE |
                         ENABLE_PROCESSED_INPUT | ENABLE_VIRTUAL_TERMINAL_INPUT);
        pm_console.console_input = SetConsoleMode(pm_console.input, mode) != 0;
    }
    if (GetConsoleMode(pm_console.output, &pm_console.output_mode)) {
        DWORD mode = pm_console.output_mode | ENABLE_PROCESSED_OUTPUT | ENABLE_VIRTUAL_TERMINAL_PROCESSING;
        pm_console.console_output = SetConsoleMode(pm_console.output, mode) != 0;
    }
}
void pm_input_end(void) {
    fflush(stdout);
    if (pm_console.console_input) SetConsoleMode(pm_console.input, pm_console.input_mode);
    if (pm_console.console_output) SetConsoleMode(pm_console.output, pm_console.output_mode);
    pm_console.console_input = pm_console.console_output = 0;
}

/* A Windows console reports complete input records. Translate one key or
   click at a time so an isolated Escape never waits for a second key. */
static int pm_console_packet(int wait) {
    DWORD count;
    INPUT_RECORD record;
    while (wait || (GetNumberOfConsoleInputEvents(pm_console.input, &count) && count != 0)) {
        if (!ReadConsoleInputW(pm_console.input, &record, 1, &count) || count == 0) return 0;
        if (record.EventType == KEY_EVENT) {
            KEY_EVENT_RECORD key = record.Event.KeyEvent;
            if (!key.bKeyDown) continue;
            int final = 0;
            switch (key.wVirtualKeyCode) {
                case VK_UP: final = 'A'; break;
                case VK_DOWN: final = 'B'; break;
                case VK_RIGHT: final = 'C'; break;
                case VK_LEFT: final = 'D'; break;
            }
            if (final) {
                pm_console.bytes[0] = 27; pm_console.bytes[1] = '[';
                pm_console.bytes[2] = (unsigned char)final; pm_console.size = 3;
            } else {
                if (!key.uChar.UnicodeChar || key.uChar.UnicodeChar > 255) continue;
                pm_console.bytes[0] = (unsigned char)key.uChar.UnicodeChar;
                pm_console.size = 1;
            }
            pm_console.repeats = key.wRepeatCount ? (int)key.wRepeatCount - 1 : 0;
            return 1;
        }
        if (record.EventType == MOUSE_EVENT) {
            MOUSE_EVENT_RECORD mouse = record.Event.MouseEvent;
            if (mouse.dwEventFlags != 0 && mouse.dwEventFlags != DOUBLE_CLICK) continue;
            int down = (mouse.dwButtonState & FROM_LEFT_1ST_BUTTON_PRESSED) != 0;
            if (down == pm_console.left_down) continue;
            pm_console.left_down = down;
            CONSOLE_SCREEN_BUFFER_INFO info;
            if (!GetConsoleScreenBufferInfo(pm_console.output, &info)) continue;
            int x = mouse.dwMousePosition.X - info.srWindow.Left + 1;
            int y = mouse.dwMousePosition.Y - info.srWindow.Top + 1;
            if (x < 1 || y < 1) continue;
            pm_console.size = snprintf((char *)pm_console.bytes, sizeof(pm_console.bytes),
                                       "\033[<0;%d;%d%c", x, y, down ? 'M' : 'm');
            return pm_console.size > 0;
        }
    }
    return 0;
}

static int pm_input_available(int wait) {
    if (pm_console.pos < pm_console.size) return 1;
    pm_console.pos = 0;
    if (pm_console.repeats) { --pm_console.repeats; return 1; }
    pm_console.size = 0;
    if (pm_console.console_input) return pm_console_packet(wait);
    DWORD got;
    DWORD type = GetFileType(pm_console.input);
    if (!wait && type != FILE_TYPE_DISK &&
        (type != FILE_TYPE_PIPE || !PeekNamedPipe(pm_console.input, NULL, 0, NULL, &got, NULL) || !got)) return 0;
    if (!ReadFile(pm_console.input, pm_console.bytes, sizeof(pm_console.bytes), &got, NULL)) return 0;
    pm_console.size = (int)got;
    return got != 0;
}
int pm_key_ready(void) { return pm_input_available(0); }
int pm_key(void) {
    fflush(stdout);
    if (!pm_input_available(1)) return -1;
    int ch = pm_console.bytes[pm_console.pos++];
    return pm_console.console_input && (ch == 3 || ch == 4) ? -1 : ch;
}
#else
static struct termios pm_saved_input;
static int pm_raw_input;
void pm_input_begin(void) {
    if (tcgetattr(STDIN_FILENO, &pm_saved_input) == 0) {
        struct termios mode = pm_saved_input;
        mode.c_lflag &= ~(ICANON | ECHO | ECHONL | ISIG | IEXTEN);
        mode.c_iflag &= ~IXON;
        mode.c_cc[VMIN] = 1;
        mode.c_cc[VTIME] = 0;
        pm_raw_input = tcsetattr(STDIN_FILENO, TCSANOW, &mode) == 0;
    }
}
void pm_input_end(void) {
    fflush(stdout);
    if (pm_raw_input) tcsetattr(STDIN_FILENO, TCSANOW, &pm_saved_input);
    pm_raw_input = 0;
}
int pm_key_ready(void) {
    struct pollfd input = { STDIN_FILENO, POLLIN, 0 };
    /* Local emulators send a sequence at once; allow a short inter-byte gap
       on a remote terminal without making a lone Escape block. */
    int status;
    do { status = poll(&input, 1, pm_raw_input ? 30 : 0); } while (status < 0 && errno == EINTR);
    return status > 0 && (input.revents & POLLIN) != 0;
}
int pm_key(void) {
    unsigned char byte;
    ssize_t count;
    fflush(stdout);
    do { count = read(STDIN_FILENO, &byte, 1); } while (count < 0 && errno == EINTR);
    if (count != 1 || (pm_raw_input && (byte == 3 || byte == 4))) return -1;
    return byte;
}
#endif

int pm_now(void) {
    time_t now = time(NULL);
    if (now < 0 || now / 60 > 2147483647) return -1;
    return (int)(now / 60);
}
void pm_date(int minute, char *dest) {
    dest[0] = 0;
    if (minute < 0) return;
    time_t instant = (time_t)minute * 60;
    struct tm *utc = gmtime(&instant);
    if (utc) strftime(dest, 18, "%Y-%m-%d %H:%M", utc);
}
int pm_file_open(PmFile *file, int id, int mode) {
    const char *paths[] = {"config.dat", "state.dat", "history.log"};
    const char *modes[] = {"rb", "wb", "ab"};
    if (id < 0 || id > 2 || mode < 0 || mode > 2) return -1;
    file->fp = fopen(paths[id], modes[mode]);
    if (file->fp) return 1;
    if (mode == 0 && errno == ENOENT) return 0;
    perror(paths[id]); return -1;
}
static int pm_read_byte(PmFile *file) {
    int ch = fgetc(file->fp);
    if (ch == EOF && ferror(file->fp)) return -2;
    return ch;
}
int pm_file_write(PmFile *file, char *text) { return fputs(text, file->fp) == EOF ? -1 : 1; }
int pm_file_close(PmFile *file) { return fclose(file->fp) == 0 ? 1 : -1; }
#else
void pm_put(int byte) { tty_put_byte(byte); }
int pm_key(void) { return tty_get_byte(); }
int pm_key_ready(void) { return tty_key_ready(); }
void pm_input_begin(void) {}
void pm_input_end(void) {}
int pm_now(void) {
    int low[1], high[1];
    time_now(low, high);
    // Divide the two-word millisecond clock in base 65536. Each partial
    // dividend fits an unsigned MIPS register, even after the 2038 boundary.
    unsigned h = (unsigned)high[0], l = (unsigned)low[0];
    if (h >= 30000u) return -1;
    unsigned partial = h * 65536u + (l >> 16);
    unsigned top = partial / 60000u;
    unsigned lower = (partial % 60000u) * 65536u + (l & 65535u);
    return (int)(top * 65536u + lower / 60000u);
}
static void pm_two(char *out, int n) { out[0] = '0' + n / 10; out[1] = '0' + n % 10; }
void pm_date(int minute, char *dest) {
    if (minute < 0) { dest[0] = 0; return; }
    int days = minute / 1440, year = 1970 + days / 146097 * 400;
    days %= 146097;
    int leap = 0;
    for (;;) {
        leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
        if (days < 365 + leap) break;
        days -= 365 + leap;
        ++year;
    }
    int month = 1;
    for (;;) {
        int length = 31;
        if (month == 2) length = 28 + leap;
        else if (month == 4 || month == 6 || month == 9 || month == 11) length = 30;
        if (days < length) break;
        days -= length; ++month;
    }
    pm_two(dest, year / 100); pm_two(dest + 2, year % 100);
    dest[4] = '-'; pm_two(dest + 5, month); dest[7] = '-'; pm_two(dest + 8, days + 1);
    dest[10] = ' '; pm_two(dest + 11, minute / 60 % 24);
    dest[13] = ':'; pm_two(dest + 14, minute % 60); dest[16] = 0;
}
int pm_file_open(PmFile *file, int id, int mode) {
    if (mode < 0 || mode > 2) return -1;
    int flags = mode == 2 ? 9 : mode;
    int fd = -1;
    if (id == 0) fd = fd_open("config.dat", flags, 0);
    else if (id == 1) fd = fd_open("state.dat", flags, 0);
    else if (id == 2) fd = fd_open("history.log", flags, 0);
    else return -1;
    file->fd = fd; file->used = 0; file->pos = 0;
    if (fd >= 0) return 1;
    return mode == 0 ? 0 : -1;
}
static int pm_read_byte(PmFile *file) {
    // Read pages from the virtual file. One syscall per byte would make a
    // full eight-floor snapshot slow enough to interrupt normal TTY input.
    if (file->pos == file->used) {
        file->used = fd_read(file->fd, file->words, 256);
        file->pos = 0;
        if (file->used <= 0) return file->used == 0 ? -1 : -2;
    }
    int index = file->pos++;
    return (file->words[index / 4] >> ((index % 4) * 8)) & 255;
}
int pm_file_write(PmFile *file, char *text) {
    int count = 0;
    while (text[count]) ++count;
    int pos = 0;
    while (pos < count) {
        int wrote = fd_write(file->fd, (int)(text + pos), count - pos);
        if (wrote <= 0) return -1;
        pos += wrote;
    }
    return 1;
}
int pm_file_close(PmFile *file) { fd_close(file->fd); return 1; }
#endif

int pm_file_line(PmFile *file, char *dest, int capacity) {
    int size = 0;
    if (capacity < 2) return -1;
    while (size < capacity) {
        int ch = pm_read_byte(file);
        if (ch == -2 || ch == 0) return -1;
        if (ch == -1 && size == 0) return 0;
        if (ch == -1 || ch == '\n') {
            if (size > 0 && dest[size - 1] == '\r') --size;
            dest[size] = 0; return 1;
        }
        if (size >= capacity - 1) return -1;
        dest[size++] = (char)ch;
    }
    return -1;
}
