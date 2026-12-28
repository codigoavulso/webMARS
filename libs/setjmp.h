#ifndef WEBMARS_SETJMP_H
#define WEBMARS_SETJMP_H

typedef struct { int regs[12]; } jmp_buf;

#define setjmp(env) __wm_setjmp((env).regs)
#define longjmp(env, val) __wm_longjmp((env).regs, val)

#endif
