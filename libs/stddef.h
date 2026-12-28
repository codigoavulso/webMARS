typedef int size_t;
#if defined(__STDC_VERSION__) && __STDC_VERSION__ >= 199901L
typedef int ptrdiff_t;
#define offsetof(type, member) ((size_t)((char *)&(((type *)0)->member) - (char *)0))
#endif
