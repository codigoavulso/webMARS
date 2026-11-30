/* ============================================================
 * TESTE PROGRESSIVO DE COMPILADOR C — 100 NÍVEIS
 *
 * Categorias:
 *   1–10    Tipos e literais básicos
 *   11–20   Operadores
 *   21–30   Controle de fluxo
 *   31–40   Funções e escopo
 *   41–50   Arrays
 *   51–60   Ponteiros
 *   61–70   Strings
 *   71–80   struct/union/enum/typedef
 *   81–90   Recursos avançados de tipos
 *   91–100  Pré-processador, C99, variádicas, integração
 * ============================================================ */

/* ===== CAT 1: Tipos e literais (1–10) ===== */

int n001(void) { int x = 20; return x + 22; }                /* 42  */
int n002(void) { char c = 'A'; return c; }                   /* 'A' */
int n003(void) { short s = 100; return s; }                  /* 100 */
int n004(void) { long l = 5000L; int x = l; return x; }      /* 5000 */
int n005(void) { unsigned u = 7u; int x = u; return x; }     /* 7   */
int n006(void) { return 0xAB; }                              /* 171 */
int n007(void) { return 0755; }                              /* 493 */
int n008(void) { return '\n'; }                              /* '\n' */
int n009(void) { int s = sizeof(char); return s; }           /* 1   */
int n010(void) { int a = 1, b = 2, c = 3; return c*100 + b*10 + a; }  /* 321 */

/* ===== CAT 2: Operadores (11–20) ===== */

int n011(void) { return 17 % 5; }                            /* 2   */
int n012(void) { int x = 5; return -x; }                     /* -5  */
int n013(void) { char c = 'A'; return (int)c + 1; }          /* 'A' + 1 */

int n014(void) {                                             /* 3   */
    return (3<5) + (5<3) + (5==5) + (5!=5) + (3<=3) + (4>=5);
}

int n015(void) {                                             /* 3   */
    return (1&&1) + (1&&0) + (0||1) + (0||0) + (!0) + (!5);
}

int n016(void) {                                             /* 81  */
    return (0x0F & 0x33) + (0x0F | 0x30) + (~0 & 0xF);
}

int n017(void) { return (1 << 8) + (256 >> 4); }             /* 272 */

int n018(void) {                                             /* 2   */
    int x = 10; x += 5; x -= 3; x *= 2; x /= 4; x %= 4; return x;
}

int n019(void) {                                             /* 17  */
    int x = 5;
    int y = x++;   /* 5, x=6 */
    int z = x--;   /* 6, x=5 */
    ++x;           /* x=6    */
    return x + y + z;
}

int n020(void) {                                             /* 37  */
    int a = 3, b = 7;
    int m = (a > b) ? a : b;
    int n = (a = 10, b = 20, a + b);
    return m + n;
}

/* ===== CAT 3: Controle de fluxo (21–30) ===== */

int n021(void) { int x = 0; if (5 > 3) x = 42; return x; }   /* 42  */
int n022(void) { int x; if (3 > 5) x = 1; else x = 2; return x; }  /* 2 */

int n023(void) {                                             /* 30  */
    int x = 3, r = 0;
    if (x == 1) r = 10;
    else if (x == 2) r = 20;
    else if (x == 3) r = 30;
    else r = 40;
    return r;
}

int n024(void) { int i = 0, s = 0; while (i < 5) { s += i; i++; } return s; }  /* 10 */

int n025(void) { int i = 10, s = 0; do { s += i; i++; } while (i < 5); return s; }  /* 10 */

int n026(void) { int s = 0, i; for (i = 1; i <= 5; i++) s += i; return s; }  /* 15 */

int n027(void) {                                             /* 10  */
    int s = 0, i;
    for (i = 0; i < 100; i++) { if (i == 5) break; s += i; }
    return s;
}

int n028(void) {                                             /* 25  */
    int s = 0, i;
    for (i = 0; i < 10; i++) { if (i % 2 == 0) continue; s += i; }
    return s;
}

int n029(void) {                                             /* 20  */
    int x = 2, r = 0;
    switch (x) {
        case 1: r = 10; break;
        case 2: r = 20; break;
        case 3: r = 30; break;
        default: r = 99; break;
    }
    return r;
}

int n030(void) {                                             /* 10  */
    int i = 0, s = 0;
loop:
    s += i; i++;
    if (i < 5) goto loop;
    return s;
}

/* ===== CAT 4: Funções e escopo (31–40) ===== */

int n031_helper(void) { return 42; }
int n031(void) { return n031_helper(); }                     /* 42  */

int n032_add(int a, int b) { return a + b; }
int n032(void) { return n032_add(10, 32); }                  /* 42  */

int  n033_g = 0;
void n033_set(void) { n033_g = 42; return; }
int n033(void) { n033_set(); return n033_g; }                /* 42  */

int n034_add(int, int);
int n034(void) { return n034_add(20, 22); }
int n034_add(int a, int b) { return a + b; }                 /* 42  */

int n035_fact(int n) { if (n <= 1) return 1; return n * n035_fact(n-1); }
int n035(void) { return n035_fact(5); }                      /* 120 */

int n036_add3(int a, int b, int c) { return a + b + c; }
int n036(void) { return n036_add3(10, 20, 12); }             /* 42  */

int n037(void) { int a = 10; int b = 20; int c = a + b + 12; return c; }  /* 42 */

int n038(void) {                                             /* 42  */
    int r = 0;
    { int x = 20; r += x; }
    { int x = 22; r += x; }
    return r;
}

int n039_counter(void) { static int c = 0; c++; return c; }
int n039(void) { n039_counter(); n039_counter(); return n039_counter(); }  /* 3 */

int n040_g = 42;
extern int n040_g;
int n040(void) { return n040_g; }                            /* 42  */

/* ===== CAT 5: Arrays (41–50) ===== */

int n041(void) { int a[3]; a[0]=10; a[1]=20; a[2]=12; return a[0]+a[1]+a[2]; }  /* 42 */

int n042(void) { int a[5] = { 1, 2, 3, 4, 5 }; return a[4]*10 + a[0]; }        /* 51 */

int n043(void) {                                             /* 15  */
    int a[5], i, s = 0;
    for (i = 0; i < 5; i++) a[i] = i + 1;
    for (i = 0; i < 5; i++) s += a[i];
    return s;
}

int n044_sum(int arr[], int n) { int i, s = 0; for (i = 0; i < n; i++) s += arr[i]; return s; }
int n044(void) { int a[3] = { 10, 20, 12 }; return n044_sum(a, 3); }           /* 42 */

int n045(void) { int a[3] = { 1, 2, 3 }; int *p = a; return *p + *(p+2); }     /* 4 */

int n046(void) {                                             /* 42  */
    int x = 10, y = 32;
    int *arr[2];
    arr[0] = &x; arr[1] = &y;
    return *arr[0] + *arr[1];
}

int n047(void) {                                             /* 40  */
    int a[3] = { 10, 20, 30 };
    int (*p)[3] = &a;
    return (*p)[0] + (*p)[2];
}

int n048(void) {                                             /* 61  */
    int m[2][3] = { { 1, 2, 3 }, { 4, 5, 6 } };
    return m[1][2] * 10 + m[0][0];
}

int n049(void) { int a[10]; return (int)(sizeof(a) / sizeof(a[0])); }          /* 10 */

int n050(void) {                                             /* 5   */
    char s[6] = { 'h', 'e', 'l', 'l', 'o', 0 };
    int i = 0;
    while (s[i]) i++;
    return i;
}

/* ===== CAT 6: Ponteiros (51–60) ===== */

int n051(void) { int x = 42; int *p = &x; if (p == &x) return 1; return 0; }  /* 1 */

int n052(void) { int x = 42; int *p = &x; return *p; }                       /* 42 */

int n053(void) { int x = 10; int *p = &x; *p = 42; return x; }               /* 42 */

void n054_swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }
int n054(void) { int x = 10, y = 42; n054_swap(&x, &y); return x; }          /* 42 */

int n055(void) { int *p = 0; if (p == 0) return 42; return 0; }              /* 42 */

int n056(void) { int a[5] = { 10, 20, 30, 40, 50 }; int *p = a + 2; return *p; }  /* 30 */

int n057(void) {                                             /* 42  */
    int a[5] = { 0 };
    int *p = a, *q = a + 2;
    return (p < q) ? 42 : 0;
}

int n058(void) {                                             /* 50  */
    int a[10] = { 0 };
    int *p = a + 7, *q = a + 2;
    return (int)(p - q) * 10;
}

int n059(void) { int x = 42; void *v = &x; int *p = (int *)v; return *p; }   /* 42 */

int n060(void) { int x = 10; int *p = &x; int **pp = &p; **pp = 42; return x; }  /* 42 */

/* ===== CAT 7: Strings (61–70) ===== */

int n061(void) { char *s = "hello"; return s[0]; }                           /* 'h' */

int n062(void) { char *s = "hello"; int n = 0; while (*s) { n++; s++; } return n; }  /* 5 */

int n063_len(char *s) { int n = 0; while (*s++) n++; return n; }
int n063(void) { return n063_len("testing"); }                               /* 7 */

void n064_copy(char *d, char *s) { while ((*d++ = *s++)) ; }
int n064(void) { char b[10]; n064_copy(b, "hello"); return b[4]; }           /* 'o' */

int n065_cmp(char *a, char *b) {
    while (*a && (*a == *b)) { a++; b++; }
    return *a - *b;
}
int n065(void) { return n065_cmp("hello", "hello"); }                        /* 0 */

int n066(void) { char *s = "a\tb\nc"; return s[1]; }                         /* '\t' */

int n067(void) { char *s = "abc" "def"; return s[5]; }                       /* 'f' */

int n068(void) { char s[6] = "hello"; s[0] = 'H'; return s[0]; }             /* 'H' */

int n069(void) {                                             /* 'o' */
    char s[6] = "hello";
    int i, j;
    char t;
    for (i = 0, j = 4; i < j; i++, j--) { t = s[i]; s[i] = s[j]; s[j] = t; }
    return s[0];
}

int n070_atoi(char *s) {
    int n = 0, sign = 1;
    if (*s == '-') { sign = -1; s++; }
    while (*s >= '0' && *s <= '9') { n = n * 10 + (*s - '0'); s++; }
    return sign * n;
}
int n070(void) { return n070_atoi("-123") + 165; }                           /* 42 */

/* ===== CAT 8: struct/union/enum/typedef (71–80) ===== */

struct point { int x; int y; };

int n071(void) { struct point p; p.x = 40; p.y = 2; return p.x + p.y; }      /* 42 */

int n072(void) { struct point p = { 40, 2 }; return p.x + p.y; }             /* 42 */

int n073(void) { struct point p = { 40, 2 }; struct point q = p; return q.x + q.y; }  /* 42 */

int n074(void) { struct point p = { 40, 2 }; struct point *pp = &p; return pp->x + pp->y; }  /* 42 */

struct line { struct point a; struct point b; };
int n075(void) {                                             /* 42  */
    struct line l = { { 10, 20 }, { 12, 0 } };
    return l.a.x + l.a.y + l.b.x + l.b.y;
}

int n076(void) {                                             /* 42  */
    struct point arr[2] = { { 10, 20 }, { 12, 0 } };
    return arr[0].x + arr[0].y + arr[1].x + arr[1].y;
}

int n077_sum(struct point p) { return p.x + p.y; }
int n077(void) { struct point p = { 40, 2 }; return n077_sum(p); }           /* 42 */

struct point n078_make(int x, int y) { struct point p; p.x = x; p.y = y; return p; }
int n078(void) { struct point p = n078_make(40, 2); return p.x + p.y; }      /* 42 */

union n079_u { int i; char c[4]; };
int n079(void) { union n079_u v; v.i = 42; return v.i; }                     /* 42 */

typedef enum { N080_RED, N080_GREEN, N080_BLUE } N080_Color;
int n080(void) { N080_Color c = N080_BLUE; return c; }                       /* 2 */

/* ===== CAT 9: Recursos avançados (81–90) ===== */

int n081_add(int a, int b) { return a + b; }
int n081(void) { int (*fp)(int,int) = n081_add; return fp(20, 22); }         /* 42 */

int n082_apply(int (*f)(int,int), int a, int b) { return f(a, b); }
int n082_mul(int a, int b) { return a * b; }
int n082(void) { return n082_apply(n082_mul, 6, 7); }                        /* 42 */

int n083_f1(void) { return 10; }
int n083_f2(void) { return 32; }
int n083(void) {                                             /* 42  */
    int (*arr[2])(void) = { n083_f1, n083_f2 };
    return arr[0]() + arr[1]();
}

struct n084_bits { unsigned a : 3; unsigned b : 5; };
int n084(void) { struct n084_bits b; b.a = 5; b.b = 17; return b.a * 10 + b.b; }  /* 67 */

int n085(void) { const int x = 42; return x; }                               /* 42 */

int n086(void) { int a[5] = { [0] = 10, [4] = 32 }; return a[0] + a[4]; }    /* 42 */

int n087(void) { int *p = (int[]){ 10, 32, 0 }; return p[0] + p[1]; }        /* 42 */

int n088(void) { _Bool b = 1; _Bool c = 0; return b * 42 + c; }              /* 42 */

int n089(void) {                                             /* 42  */
    long long x = 1000000000000LL;
    x -= 999999999958LL;
    return (int)x;
}

int n090(void) {                                             /* 42  */
    int x = 10, y = 32;
    int *arr[2];                     /* array de ponteiros   */
    arr[0] = &x; arr[1] = &y;
    int a[3] = { 40, 41, 42 };
    int (*p)[3] = &a;                /* ponteiro para array  */
    return *arr[0] + *arr[1] + (*p)[2] - 42;
}

/* ===== CAT 10: Pré-processador, C99, variádicas (91–100) ===== */

#define N091 42
int n091(void) { return N091; }                                              /* 42 */

#define N092_SQ(x) ((x) * (x))
int n092(void) { return N092_SQ(6) + 6; }                                    /* 42 */

#define N093_DEFINED 1
#ifdef N093_DEFINED
int n093(void) { return 42; }
#else
int n093(void) { return 0; }
#endif

#include <stddef.h>
int n094(void) { void *p = NULL; return (p == NULL) ? 42 : 0; }              /* 42 */

#define N095_VALUE 5
#if N095_VALUE > 10
int n095(void) { return 1; }
#elif N095_VALUE > 3
int n095(void) { return 42; }
#else
int n095(void) { return 2; }
#endif

#define N096_A 1
#undef N096_A
#define N096_A 42
int n096(void) { return N096_A; }                                            /* 42 */

#define N097_CAT(a,b) a ## b
#define N097_STR(x)   #x
int n097(void) {                                             /* 42  */
    int N097_CAT(x, y) = 40;
    char *s = N097_STR(ab);
    return xy + (s[0] == 'a' && s[1] == 'b' ? 2 : 0);
}

int n098(void) {                                             /* 42  */
    char *f  = __FILE__;
    const char *fn = __func__;
    int   l  = __LINE__;
    if (f[0]  == 0)    return 0;
    if (fn[0] != 'n')  return 0;
    if (l     <= 0)    return 0;
    return 42;
}

#include <stdarg.h>
int n099_sum(int n, ...) {
    va_list ap;
    int i, s = 0;
    va_start(ap, n);
    for (i = 0; i < n; i++) s += va_arg(ap, int);
    va_end(ap);
    return s;
}
int n099(void) { return n099_sum(3, 10, 20, 12); }                           /* 42 */

int n100(void) {                                             /* 42  */
    struct node { int val; struct node *next; };
    struct node c = { 12, 0 };
    struct node b = { 20, &c };
    struct node a = { 10, &b };
    struct node *p = &a;
    int s = 0;
    while (p) { s += p->val; p = p->next; }
    return s;
}

/* ============================================================
 * main: retorna 0 em sucesso ou N (1..100) no primeiro nível
 * que falhar em runtime.
 * ============================================================ */
int main(void) {
    if (n001() != 42)   return 1;
    if (n002() != 'A')  return 2;
    if (n003() != 100)  return 3;
    if (n004() != 5000) return 4;
    if (n005() != 7)    return 5;
    if (n006() != 171)  return 6;
    if (n007() != 493)  return 7;
    if (n008() != '\n') return 8;
    if (n009() != 1)    return 9;
    if (n010() != 321)  return 10;
    if (n011() != 2)    return 11;
    if (n012() != -5)   return 12;
    if (n013() != ('A' + 1)) return 13;
    if (n014() != 3)    return 14;
    if (n015() != 3)    return 15;
    if (n016() != 81)   return 16;
    if (n017() != 272)  return 17;
    if (n018() != 2)    return 18;
    if (n019() != 17)   return 19;
    if (n020() != 37)   return 20;
    if (n021() != 42)   return 21;
    if (n022() != 2)    return 22;
    if (n023() != 30)   return 23;
    if (n024() != 10)   return 24;
    if (n025() != 10)   return 25;
    if (n026() != 15)   return 26;
    if (n027() != 10)   return 27;
    if (n028() != 25)   return 28;
    if (n029() != 20)   return 29;
    if (n030() != 10)   return 30;
    if (n031() != 42)   return 31;
    if (n032() != 42)   return 32;
    if (n033() != 42)   return 33;
    if (n034() != 42)   return 34;
    if (n035() != 120)  return 35;
    if (n036() != 42)   return 36;
    if (n037() != 42)   return 37;
    if (n038() != 42)   return 38;
    if (n039() != 3)    return 39;
    if (n040() != 42)   return 40;
    if (n041() != 42)   return 41;
    if (n042() != 51)   return 42;
    if (n043() != 15)   return 43;
    if (n044() != 42)   return 44;
    if (n045() != 4)    return 45;
    if (n046() != 42)   return 46;
    if (n047() != 40)   return 47;
    if (n048() != 61)   return 48;
    if (n049() != 10)   return 49;
    if (n050() != 5)    return 50;
    if (n051() != 1)    return 51;
    if (n052() != 42)   return 52;
    if (n053() != 42)   return 53;
    if (n054() != 42)   return 54;
    if (n055() != 42)   return 55;
    if (n056() != 30)   return 56;
    if (n057() != 42)   return 57;
    if (n058() != 50)   return 58;
    if (n059() != 42)   return 59;
    if (n060() != 42)   return 60;
    if (n061() != 'h')  return 61;
    if (n062() != 5)    return 62;
    if (n063() != 7)    return 63;
    if (n064() != 'o')  return 64;
    if (n065() != 0)    return 65;
    if (n066() != '\t') return 66;
    if (n067() != 'f')  return 67;
    if (n068() != 'H')  return 68;
    if (n069() != 'o')  return 69;
    if (n070() != 42)   return 70;
    if (n071() != 42)   return 71;
    if (n072() != 42)   return 72;
    if (n073() != 42)   return 73;
    if (n074() != 42)   return 74;
    if (n075() != 42)   return 75;
    if (n076() != 42)   return 76;
    if (n077() != 42)   return 77;
    if (n078() != 42)   return 78;
    if (n079() != 42)   return 79;
    if (n080() != 2)    return 80;
    if (n081() != 42)   return 81;
    if (n082() != 42)   return 82;
    if (n083() != 42)   return 83;
    if (n084() != 67)   return 84;
    if (n085() != 42)   return 85;
    if (n086() != 42)   return 86;
    if (n087() != 42)   return 87;
    if (n088() != 42)   return 88;
    if (n089() != 42)   return 89;
    if (n090() != 42)   return 90;
    if (n091() != 42)   return 91;
    if (n092() != 42)   return 92;
    if (n093() != 42)   return 93;
    if (n094() != 42)   return 94;
    if (n095() != 42)   return 95;
    if (n096() != 42)   return 96;
    if (n097() != 42)   return 97;
    if (n098() != 42)   return 98;
    if (n099() != 42)   return 99;
    if (n100() != 42)   return 100;
    return 0;
}
