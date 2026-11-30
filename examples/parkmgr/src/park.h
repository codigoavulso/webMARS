#ifndef PARKMGR_H
#define PARKMGR_H

/* The example catalogue translates marked display text when opening a project.
   Native builds use the Portuguese text supplied by the source. */
#define PM_TEXT(s) s

// ParkMgr uses the same model in the ANSI console and in the C1 simulator.
// Coordinates start at zero. An active stay owns exactly one occupied bay.
#define PARK_MAX_FLOORS 8
#define PARK_MAX_COLS 50
#define PARK_CAPACITY 400
#define PARK_FIRST 150
#define PARK_NEXT 100
#define PARK_MINIMUM 150
#define PARK_MAX_RATE 100000
#define PARK_MAX_MULT 1000
#ifndef PARK_DEBUG_ENABLED
#define PARK_DEBUG_ENABLED 1
#endif
typedef enum { LIVRE, OCUPADO, RESERVADO, DEFEITO } SpotState;
typedef enum { LIGEIRO, MOTO, PESADO } VehicleType;
typedef enum { PM_DEBUG, PM_INFO, PM_WARN, PM_ERROR } LogLevel;
struct Spot { unsigned state : 2; unsigned floor : 3; unsigned col : 6; };
typedef struct Spot Spot;
struct Stay { char plate[9]; VehicleType type; int minute; int floor; int col; struct Stay *next; };
typedef struct Stay Stay;

// Tariffs use cents and hundredths of a multiplier, so rounding is reproducible.
struct Tariff;
typedef int (*PriceFn)(struct Tariff *, int, int);
struct Tariff { int first; int next; int minimum; int mult[3]; int progressive; PriceFn calc; };
typedef struct Tariff Tariff;
struct Park {
    int floors; int cols; Spot **spots; Stay *active; int count; Tariff tar; _Bool debug; int log_level;
    int view_floor; int picked_col; int dirty; char notice[96];
};
typedef struct Park Park;
union Distance { unsigned short steps; unsigned short metres; };
struct Route { int gate; int count; unsigned short path[PARK_CAPACITY]; union Distance distance; };
typedef struct Route Route;

// Platform differences stop at this boundary. Timestamps are UTC epoch minutes.
#ifdef PARK_NATIVE
#include <stdio.h>
struct PmFile { FILE *fp; };
#else
struct PmFile { int fd; int used; int pos; int words[64]; };
#endif
typedef struct PmFile PmFile;
/** Allocate a positive number of bytes. Return null on failure. */
void *pm_alloc(int bytes);
/** Release one allocation previously returned by pm_alloc. Accepts null. */
void pm_free(void *ptr);
/** Return the number of outstanding allocations owned by ParkMgr. */
int pm_allocations(void);
/** Return the current UTC minute since 1970-01-01, or a negative value on failure. */
int pm_now(void);
/** Format a UTC minute as YYYY-MM-DD HH:MM into a buffer of at least 18 bytes. */
void pm_date(int minute, char *dest);
/** Transmit a byte to the ANSI terminal. */
void pm_put(int byte);
/** Read a terminal byte, or a negative value on host end-of-file. */
int pm_key(void);
/** Test whether a continuation byte of a terminal key sequence is available. */
int pm_key_ready(void);
/** Set up immediate keyboard input on supported host terminals; restore it on exit. */
void pm_input_begin(void);
void pm_input_end(void);
/** Open config/state/history (0/1/2) for read/write/append (0/1/2). Return 1 on success. */
int pm_file_open(PmFile *file, int id, int mode);
/** Read a line without CR/LF. Return 1 for a line, 0 at EOF, -1 on error, NUL or overlong input. */
int pm_file_line(PmFile *file, char *dest, int capacity);
/** Write a terminated string to the open stream. Return 1 on success. */
int pm_file_write(PmFile *file, char *text);
/** Close the stream. A negative result indicates a reported close or flush error. */
int pm_file_close(PmFile *file);
/** Compare terminated byte strings lexicographically. Return zero when equal. */
int pm_compare(char *a, char *b);
/** Parse decimal digits in the inclusive range 0..max, or return -1. */
int pm_uint(char *text, int max);
/** Parse a nonnegative multiplier into hundredths bounded by max, or return -1. */
int pm_decimal(char *text, int max);
/** Format %s, %d and %% into out, returning the length or -1 if the record does not fit. */
int pm_format(char *out, int capacity, char *fmt, ...);
/** Create a fresh garage with 1..8 floors and 1..50 bays each. Return 1 on success. */
int park_init(Park *p, int floors, int cols);
/** Release rows and active tickets owned by a garage; the caller owns the Park itself. */
void park_clear(Park *p);
/** Find the active record for an exact registration; the returned pointer belongs to the garage. */
Stay *park_find(Park *p, char *plate);
/** Check the normalized plate length and permitted characters. */
int park_valid_plate(char *plate);
/** Admit a vehicle. Use (-1,-1) for automatic placement. Return 1 on success, a negative error otherwise. */
int park_enter(Park *p, char *plate, int type, int minute, int floor, int col);
/** Unlink and free an active ticket, returning 1 if its bay was released. */
int park_leave(Park *p, Stay *stay);
/** Set an unoccupied bay to LIVRE, RESERVADO or DEFEITO. Return 1 on success. */
int park_mark(Park *p, int floor, int col, int state);
/** Fill out with borrowed tickets, sorted by plate or by oldest arrival. Caller supplies space for p->count. */
int park_list(Park *p, Stay **out, int by_time);
/** Restore the factory rates, vehicle multipliers and linear pricing strategy. */
void tariff_defaults(Tariff *t);
/** Select linear (0) or progressive (1) pricing. Return 1 on success. */
int tariff_select(Tariff *t, int progressive);
/** Calculate the charge in cents, or return -1 for invalid input or an unrepresentable result. */
int tariff_price(Tariff *t, int minutes, int type);
/** Fill r with the shortest path from the given bay and its length in metres. Return 1 on success. */
int park_route(Park *p, int floor, int col, Route *r);
/** Print grouped directions, exterior gate and distance for a computed route. */
void route_print(Park *p, Route *r);
/** Store the current configuration and a complete garage snapshot. Return 1 on success. */
int park_save(Park *p);
/** Restore into a temporary garage. Return 1 on success, 0 if absent, or -1 on invalid data or error. */
int park_load(Park *p);
/** Append the exit receipt before freeing the ticket. Return 1 when the event was written. */
int park_audit_exit(Park *p, Stay *stay, int now, int price, int forced);
/** Emit an event at or above the selected threshold. Return 1 for a written or filtered event. */
int park_log(Park *p, int level, char *fmt, ...);
/** Draw the 80-column dashboard for floor and display the operator status. */
void ui_draw(Park *p, int floor, char *status);
/** Clear the terminal and open a titled operation page. */
void ui_head(char *title);
/** Write a terminated string to the operator terminal. */
void ui_text(char *text);
/** Print a signed decimal integer at the current cursor position. */
void ui_num(int value);
/** Format cents as a euro amount using a comma decimal separator. */
void ui_money(int cents);
/** Print a UTC date and time from an epoch-minute value. */
void ui_stamp(int minute);
/** Move to the beginning of the next terminal line. */
void ui_nl(void);
/** Read and echo a bounded input line. Return its length, -1 on invalid input or -2 at EOF. */
int ui_line(char *label, char *dest, int capacity);
enum { PM_INVALID = -1, PM_EOF = -2, PM_CANCEL = -3, PM_COMMAND = -4 };
enum { PMK_UP = 256, PMK_DOWN, PMK_LEFT, PMK_RIGHT, PMK_CLICK, PMK_ESC, PMK_ENTER,
       PMK_BACK, PMK_TAB, PMK_EOF, PMK_IGNORE };
struct UiEvent { int x; int y; };
typedef struct UiEvent UiEvent;
/** Read one printable key, navigation key or left-button press. Coordinates start at one. */
int ui_event(UiEvent *event);
int ui_line_ex(char *label, char *dest, int capacity, int initialChar);
/** Choose a zero-based item or return a negative cancellation/end-of-input result. */
int ui_choose(char *label, char **items, char *hotkeys, int count, int initial);
int ui_choose_command(char *label, char **items, char *hotkeys, int count, int initial, char *command, int capacity);
int ui_confirm(char *question, int default_yes);
int ui_more(char *label);
/** Read a mouse, keyboard or typed dashboard action. A map action also sets picked_col. */
int ui_dashboard(Park *p, int *focus, char *command, int capacity);
/** Choose a bay on the plan or by coordinates. Automatic placement yields (-1,-1). */
int ui_pick_bay(Park *p, char *title, int allow_auto, int *floor, int *col);
/** Open the garage, dispatch operator commands and release its resources at shutdown. */
int park_console(void);
#endif
