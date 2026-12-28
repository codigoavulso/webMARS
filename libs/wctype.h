#ifndef WEBMARS_WCTYPE_H
#define WEBMARS_WCTYPE_H

#include <ctype.h>
#include <wchar.h>

typedef int wctype_t;
typedef int wctrans_t;

static inline int iswalpha(wint_t wc) { return isalpha(wc); }
static inline int iswdigit(wint_t wc) { return isdigit(wc); }
static inline int iswalnum(wint_t wc) { return isalnum(wc); }
static inline int iswspace(wint_t wc) { return isspace(wc); }
static inline int iswlower(wint_t wc) { return islower(wc); }
static inline int iswupper(wint_t wc) { return isupper(wc); }
static inline int iswxdigit(wint_t wc) { return isxdigit(wc); }
static inline int iswblank(wint_t wc) { return isblank(wc); }
static inline int iswcntrl(wint_t wc) { return iscntrl(wc); }
static inline int iswprint(wint_t wc) { return isprint(wc); }
static inline int iswgraph(wint_t wc) { return isgraph(wc); }
static inline int iswpunct(wint_t wc) { return ispunct(wc); }
static inline wint_t towlower(wint_t wc) { return tolower(wc); }
static inline wint_t towupper(wint_t wc) { return toupper(wc); }

#endif
