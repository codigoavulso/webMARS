#ifndef WEBMARS_SIGNAL_H
#define WEBMARS_SIGNAL_H

typedef int sig_atomic_t;
typedef void (*_webmars_sig_handler)(int);

#define SIG_DFL ((_webmars_sig_handler)0)
#define SIG_IGN ((_webmars_sig_handler)1)
#define SIG_ERR ((_webmars_sig_handler)-1)

#define SIGABRT 6
#define SIGFPE  8
#define SIGILL  4
#define SIGINT  2
#define SIGSEGV 11
#define SIGTERM 15

static _webmars_sig_handler _webmars_sig_handlers[16];

static inline _webmars_sig_handler signal(int sig, _webmars_sig_handler func) {
  if (sig <= 0 || sig >= 16) return SIG_ERR;
  _webmars_sig_handler prev = _webmars_sig_handlers[sig];
  _webmars_sig_handlers[sig] = func;
  return prev;
}

static inline int raise(int sig) {
  if (sig <= 0 || sig >= 16) return -1;
  _webmars_sig_handler h = _webmars_sig_handlers[sig];
  if (h == SIG_IGN) return 0;
  if (h == SIG_DFL || h == NULL) {
    exit(128 + sig);
    return 0;
  }
  h(sig);
  return 0;
}

#endif
