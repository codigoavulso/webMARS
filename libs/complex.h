#ifndef WEBMARS_COMPLEX_H
#define WEBMARS_COMPLEX_H

#include <math.h>

typedef double _Complex _webmars_cdouble;
typedef float _Complex _webmars_cfloat;

#define complex    _Complex
#define _Complex_I ((float _Complex){ 0.0f, 1.0f })
#define I          _Complex_I

static inline double creal(_webmars_cdouble z) { return z.re; }
static inline double cimag(_webmars_cdouble z) { return z.im; }
static inline float crealf(_webmars_cfloat z) { return z.re; }
static inline float cimagf(_webmars_cfloat z) { return z.im; }

static inline _webmars_cdouble conj(_webmars_cdouble z) {
  _webmars_cdouble r = { z.re, -z.im };
  return r;
}

static inline _webmars_cfloat conjf(_webmars_cfloat z) {
  _webmars_cfloat r = { z.re, -z.im };
  return r;
}

static inline double cabs(_webmars_cdouble z) {
  return sqrt(z.re * z.re + z.im * z.im);
}

static inline float cabsf(_webmars_cfloat z) {
  return sqrtf(z.re * z.re + z.im * z.im);
}

static inline _webmars_cdouble cadd(_webmars_cdouble a, _webmars_cdouble b) {
  _webmars_cdouble r = { a.re + b.re, a.im + b.im };
  return r;
}

static inline _webmars_cdouble csub(_webmars_cdouble a, _webmars_cdouble b) {
  _webmars_cdouble r = { a.re - b.re, a.im - b.im };
  return r;
}

static inline _webmars_cdouble cmul(_webmars_cdouble a, _webmars_cdouble b) {
  _webmars_cdouble r = { a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re };
  return r;
}

static inline _webmars_cdouble cdiv(_webmars_cdouble a, _webmars_cdouble b) {
  double denom = b.re * b.re + b.im * b.im;
  _webmars_cdouble r = {
    (a.re * b.re + a.im * b.im) / denom,
    (a.im * b.re - a.re * b.im) / denom
  };
  return r;
}

static inline _webmars_cdouble cexp(_webmars_cdouble z) {
  double e = exp(z.re);
  _webmars_cdouble r = { e * cos(z.im), e * sin(z.im) };
  return r;
}

#endif
