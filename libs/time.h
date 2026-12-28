#ifndef WEBMARS_TIME_H
#define WEBMARS_TIME_H

typedef long long time_t;
typedef long clock_t;
#define CLOCKS_PER_SEC 1000

struct tm {
  int tm_sec;
  int tm_min;
  int tm_hour;
  int tm_mday;
  int tm_mon;
  int tm_year;
  int tm_wday;
  int tm_yday;
  int tm_isdst;
};

static inline time_t time(time_t *timer) {
  unsigned long long lo = (unsigned long long)(unsigned int)time_low();
  unsigned long long hi = (unsigned long long)(unsigned int)time_high();
  time_t secs = (time_t)(((hi << 32) | lo) / 1000ULL);
  if (timer != NULL) *timer = secs;
  return secs;
}

static inline clock_t clock(void) {
  return (clock_t)time_low();
}

static inline double difftime(time_t end, time_t beginning) {
  return (double)(end - beginning);
}

#endif
