#ifndef WEBMARS_MATH_H
#define WEBMARS_MATH_H

#define M_PI     3.14159265358979323846
#define M_E      2.71828182845904523536
#define M_LN2    0.69314718055994530942
#define M_SQRT2  1.41421356237309504880
#define HUGE_VAL (1.0 / 0.0)
#define INFINITY (1.0f / 0.0f)
#define NAN      (0.0f / 0.0f)

static inline float fabsf(float x) {
  return x < 0.0f ? -x : x;
}

static inline float truncf(float x) {
  return (float)(int)x;
}

static inline float floorf(float x) {
  int i = (int)x;
  float f = (float)i;
  if (f > x) return f - 1.0f;
  return f;
}

static inline float ceilf(float x) {
  int i = (int)x;
  float f = (float)i;
  if (f < x) return f + 1.0f;
  return f;
}

static inline float roundf(float x) {
  if (x >= 0.0f) return floorf(x + 0.5f);
  return ceilf(x - 0.5f);
}

static inline float fmodf(float x, float y) {
  if (y == 0.0f) return 0.0f / 0.0f;
  float q = truncf(x / y);
  return x - q * y;
}

static inline float sqrtf(float x) {
  if (x < 0.0f) return 0.0f / 0.0f;
  if (x == 0.0f) return 0.0f;
  float g = x >= 1.0f ? x : 1.0f;
  for (int i = 0; i < 24; i++) {
    g = 0.5f * (g + x / g);
  }
  return g;
}

static inline float sinf(float x) {
  float two_pi = 6.283185307179586f;
  while (x > 3.141592653589793f) x -= two_pi;
  while (x < -3.141592653589793f) x += two_pi;
  float term = x;
  float sum = x;
  float x2 = x * x;
  for (int n = 1; n <= 10; n++) {
    term = -term * x2 / (float)((2 * n) * (2 * n + 1));
    sum += term;
  }
  return sum;
}

static inline float cosf(float x) {
  float two_pi = 6.283185307179586f;
  while (x > 3.141592653589793f) x -= two_pi;
  while (x < -3.141592653589793f) x += two_pi;
  float term = 1.0f;
  float sum = 1.0f;
  float x2 = x * x;
  for (int n = 1; n <= 10; n++) {
    term = -term * x2 / (float)((2 * n - 1) * (2 * n));
    sum += term;
  }
  return sum;
}

static inline float tanf(float x) {
  return sinf(x) / cosf(x);
}

static inline float expf(float x) {
  float neg = 0.0f;
  if (x < 0.0f) {
    neg = 1.0f;
    x = -x;
  }
  float term = 1.0f;
  float sum = 1.0f;
  for (int n = 1; n <= 24; n++) {
    term = term * x / (float)n;
    sum += term;
  }
  if (neg != 0.0f) return 1.0f / sum;
  return sum;
}

static inline float logf(float x) {
  if (x <= 0.0f) return x < 0.0f ? (0.0f / 0.0f) : (-1.0f / 0.0f);
  int k = 0;
  float ln2 = 0.6931471805599453f;
  while (x >= 2.0f) { x *= 0.5f; k++; }
  while (x < 0.5f) { x *= 2.0f; k--; }
  float t = (x - 1.0f) / (x + 1.0f);
  float t2 = t * t;
  float term = t;
  float sum = t;
  for (int n = 1; n <= 16; n++) {
    term *= t2;
    sum += term / (float)(2 * n + 1);
  }
  return 2.0f * sum + (float)k * ln2;
}

static inline float powf(float base, float exp) {
  if (exp == 0.0f) return 1.0f;
  if (base == 0.0f) return 0.0f;
  int iexp = (int)exp;
  if ((float)iexp == exp) {
    int neg = iexp < 0 ? 1 : 0;
    int e = neg ? -iexp : iexp;
    float r = 1.0f;
    float b = base;
    while (e > 0) {
      if ((e & 1) != 0) r *= b;
      b *= b;
      e >>= 1;
    }
    return neg ? (1.0f / r) : r;
  }
  return expf(exp * logf(base));
}

static inline int isnanf(float x) {
  return x != x ? 1 : 0;
}

static inline int isinff(float x) {
  float inf = 1.0f / 0.0f;
  return (x == inf || x == -inf) ? 1 : 0;
}

static inline int isfinitef(float x) {
  return (!isnanf(x) && !isinff(x)) ? 1 : 0;
}

static inline double fabs(double x) {
  return x < 0.0 ? -x : x;
}

static inline double trunc(double x) {
  return (double)(long long)x;
}

static inline double floor(double x) {
  long long i = (long long)x;
  double d = (double)i;
  if (d > x) return d - 1.0;
  return d;
}

static inline double ceil(double x) {
  long long i = (long long)x;
  double d = (double)i;
  if (d < x) return d + 1.0;
  return d;
}

static inline double round(double x) {
  if (x >= 0.0) return floor(x + 0.5);
  return ceil(x - 0.5);
}

static inline double fmod(double x, double y) {
  if (y == 0.0) return 0.0 / 0.0;
  return x - trunc(x / y) * y;
}

static inline double sqrt(double x) {
  if (x < 0.0) return 0.0 / 0.0;
  if (x == 0.0) return 0.0;
  double g = x >= 1.0 ? x : 1.0;
  for (int i = 0; i < 40; i++) {
    g = 0.5 * (g + x / g);
  }
  return g;
}

static inline double sin(double x) {
  double two_pi = 6.28318530717958647692;
  while (x > 3.14159265358979323846) x -= two_pi;
  while (x < -3.14159265358979323846) x += two_pi;
  double term = x;
  double sum = x;
  double x2 = x * x;
  for (int n = 1; n <= 16; n++) {
    term = -term * x2 / (double)((2 * n) * (2 * n + 1));
    sum += term;
  }
  return sum;
}

static inline double cos(double x) {
  double two_pi = 6.28318530717958647692;
  while (x > 3.14159265358979323846) x -= two_pi;
  while (x < -3.14159265358979323846) x += two_pi;
  double term = 1.0;
  double sum = 1.0;
  double x2 = x * x;
  for (int n = 1; n <= 16; n++) {
    term = -term * x2 / (double)((2 * n - 1) * (2 * n));
    sum += term;
  }
  return sum;
}

static inline double tan(double x) {
  return sin(x) / cos(x);
}

static inline double exp(double x) {
  int neg = x < 0.0 ? 1 : 0;
  if (neg) x = -x;
  double term = 1.0;
  double sum = 1.0;
  for (int n = 1; n <= 36; n++) {
    term = term * x / (double)n;
    sum += term;
  }
  return neg ? (1.0 / sum) : sum;
}

static inline double log(double x) {
  if (x <= 0.0) return x < 0.0 ? (0.0 / 0.0) : (-1.0 / 0.0);
  int k = 0;
  while (x >= 2.0) { x *= 0.5; k++; }
  while (x < 0.5) { x *= 2.0; k--; }
  double t = (x - 1.0) / (x + 1.0);
  double t2 = t * t;
  double term = t;
  double sum = t;
  for (int n = 1; n <= 24; n++) {
    term *= t2;
    sum += term / (double)(2 * n + 1);
  }
  return 2.0 * sum + (double)k * M_LN2;
}

static inline double pow(double base, double ex) {
  if (ex == 0.0) return 1.0;
  if (base == 0.0) return 0.0;
  long long iexp = (long long)ex;
  if ((double)iexp == ex) {
    int neg = iexp < 0 ? 1 : 0;
    long long e = neg ? -iexp : iexp;
    double r = 1.0;
    double b = base;
    while (e > 0) {
      if ((e & 1LL) != 0LL) r *= b;
      b *= b;
      e >>= 1;
    }
    return neg ? (1.0 / r) : r;
  }
  return exp(ex * log(base));
}

static inline int isnan(double x) {
  return x != x ? 1 : 0;
}

static inline int isinf(double x) {
  double inf = 1.0 / 0.0;
  return (x == inf || x == -inf) ? 1 : 0;
}

static inline int isfinite(double x) {
  return (!isnan(x) && !isinf(x)) ? 1 : 0;
}

#endif
