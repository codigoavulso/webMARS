#ifndef WEBMARS_WCHAR_H
#define WEBMARS_WCHAR_H

#include <stddef.h>

typedef int wchar_t;
typedef int wint_t;
typedef int mbstate_t;

#define WEOF      (-1)
#define WCHAR_MIN (-2147483647 - 1)
#define WCHAR_MAX 2147483647

static inline size_t wcslen(const wchar_t *s) {
  size_t n = 0;
  while (s[n] != 0) n++;
  return n;
}

static inline wchar_t *wcscpy(wchar_t *dst, const wchar_t *src) {
  size_t i = 0;
  while (1) {
    dst[i] = src[i];
    if (src[i] == 0) return dst;
    i++;
  }
  return dst;
}

static inline int wcscmp(const wchar_t *a, const wchar_t *b) {
  size_t i = 0;
  while (a[i] != 0 && a[i] == b[i]) i++;
  if (a[i] < b[i]) return -1;
  if (a[i] > b[i]) return 1;
  return 0;
}

static inline wchar_t *wmemset(wchar_t *dst, wchar_t val, size_t n) {
  for (size_t i = 0; i < n; i++) dst[i] = val;
  return dst;
}

static inline wchar_t *wmemcpy(wchar_t *dst, const wchar_t *src, size_t n) {
  for (size_t i = 0; i < n; i++) dst[i] = src[i];
  return dst;
}

#endif
