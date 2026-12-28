#ifndef WEBMARS_FENV_H
#define WEBMARS_FENV_H

#include <stddef.h>

typedef unsigned int fenv_t;
typedef unsigned int fexcept_t;

#define FE_INVALID   0x01
#define FE_DIVBYZERO 0x04
#define FE_OVERFLOW  0x08
#define FE_UNDERFLOW 0x10
#define FE_INEXACT   0x20
#define FE_ALL_EXCEPT (FE_INVALID | FE_DIVBYZERO | FE_OVERFLOW | FE_UNDERFLOW | FE_INEXACT)

#define FE_TONEAREST  0
#define FE_TOWARDZERO 1
#define FE_UPWARD     2
#define FE_DOWNWARD   3

static unsigned int _webmars_fenv_flags = 0;
static int _webmars_fenv_round = FE_TONEAREST;
#define FE_DFL_ENV ((const fenv_t *)0)

static inline int feclearexcept(int excepts) {
  _webmars_fenv_flags &= (unsigned int)(~excepts);
  return 0;
}

static inline int feraiseexcept(int excepts) {
  _webmars_fenv_flags |= (unsigned int)(excepts & FE_ALL_EXCEPT);
  return 0;
}

static inline int fetestexcept(int excepts) {
  return (int)(_webmars_fenv_flags & (unsigned int)excepts);
}

static inline int fegetexceptflag(fexcept_t *flagp, int excepts) {
  if (flagp != NULL) *flagp = _webmars_fenv_flags & (unsigned int)excepts;
  return 0;
}

static inline int fesetexceptflag(const fexcept_t *flagp, int excepts) {
  if (flagp != NULL) {
    _webmars_fenv_flags = (_webmars_fenv_flags & (unsigned int)(~excepts)) | (*flagp & (unsigned int)excepts);
  }
  return 0;
}

static inline int fegetround(void) {
  return _webmars_fenv_round;
}

static inline int fesetround(int round) {
  if (round < FE_TONEAREST || round > FE_DOWNWARD) return 1;
  _webmars_fenv_round = round;
  return 0;
}

static inline int fegetenv(fenv_t *envp) {
  if (envp != NULL) *envp = _webmars_fenv_flags | ((unsigned int)_webmars_fenv_round << 8);
  return 0;
}

static inline int fesetenv(const fenv_t *envp) {
  if (envp == NULL) {
    _webmars_fenv_flags = 0;
    _webmars_fenv_round = FE_TONEAREST;
  } else {
    _webmars_fenv_flags = *envp & FE_ALL_EXCEPT;
    _webmars_fenv_round = (int)((*envp >> 8) & 3);
  }
  return 0;
}

static inline int feholdexcept(fenv_t *envp) {
  fegetenv(envp);
  _webmars_fenv_flags = 0;
  return 0;
}

static inline int feupdateenv(const fenv_t *envp) {
  unsigned int saved = _webmars_fenv_flags;
  fesetenv(envp);
  _webmars_fenv_flags |= saved;
  return 0;
}

#endif
