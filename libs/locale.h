#ifndef WEBMARS_LOCALE_H
#define WEBMARS_LOCALE_H

#define LC_ALL      0
#define LC_COLLATE  1
#define LC_CTYPE    2
#define LC_MONETARY 3
#define LC_NUMERIC  4
#define LC_TIME     5

struct lconv {
  char *decimal_point;
  char *thousands_sep;
  char *grouping;
  char *int_curr_symbol;
  char *currency_symbol;
  char *mon_decimal_point;
  char *mon_thousands_sep;
  char *mon_grouping;
  char *positive_sign;
  char *negative_sign;
};

static struct lconv _webmars_c_lconv = { ".", "", "", "", "", "", "", "", "", "" };

static inline char *setlocale(int category, const char *locale) {
  (void)category;
  if (locale == NULL || locale[0] == '\0' || (locale[0] == 'C' && locale[1] == '\0')) {
    return "C";
  }
  return NULL;
}

static inline struct lconv *localeconv(void) {
  return &_webmars_c_lconv;
}

#endif
