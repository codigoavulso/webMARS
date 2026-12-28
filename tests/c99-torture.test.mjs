// Extended ISO C99 torture suite (41 end-to-end programs + negative checks).
// Every program compiles under subset "C99", assembles on webMARS MIPS, executes
// with delayed branching enabled, and checks exact stdout.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine, loadMiniCCompiler } from "./helpers/engines.mjs";

let compiler = null;
let libs = null;

async function ensureReady() {
  if (!compiler) compiler = await loadMiniCCompiler();
  if (!libs) {
    libs = {};
    const names = [
      "stdint.h", "limits.h", "float.h", "inttypes.h", "errno.h", "math.h",
      "stddef.h", "stdarg.h", "stdbool.h", "ctype.h", "string_native.h",
      "stdlib_native.h", "util.c0", "iso646.h", "locale.h", "signal.h",
      "time.h", "assert.h"
    ];
    for (const name of names) {
      libs[name] = await readFile(new URL(`../libs/${name}`, import.meta.url), "utf8");
    }
    libs["string.h"] = libs["string_native.h"];
    libs["stdlib.h"] = libs["stdlib_native.h"];
    libs["util"] = libs["util.c0"];
  }
}

async function runTorture(name, source, expectedOutput) {
  await ensureReady();
  const compiled = compiler.compile(source, {
    sourceName: `${name}.c`,
    subset: "C99",
    targetAbi: "o32",
    emitComments: false,
    useLibrarySources: libs
  });
  assert.equal(compiled.ok, true, `${name} failed compile: ${JSON.stringify(compiled.errors)}`);
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff, delayedBranching: true }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: `${name}.s` });
  assert.equal(assembled.ok, true, `${name} failed assemble: ${JSON.stringify(assembled.errors)}`);
  let output = "";
  let terminal = null;
  for (let i = 0; i < 500000; i += 1) {
    const res = engine.step({ includeSnapshot: false });
    assert.equal(res.ok, true, `${name} runtime error: ${res.message}`);
    if (res.runIo) output += res.message;
    if (res.done) {
      terminal = res;
      break;
    }
  }
  assert.ok(terminal, `${name} did not halt`);
  assert.notEqual(terminal.exception, true, `${name} trapped: ${terminal.message}`);
  assert.equal(output.trim(), expectedOutput, name);
}

const TORTURE_CASES = [
  ["ptr_arith_precedence", `int main(void){int a[4]={10,20,30,40};int *p=a;int x=*p++;int y=*++p;int z=++*p;print_int(x);print_char(',');print_int(y);print_char(',');print_int(z);print_char(',');print_int(a[2]);return 0;}`, "10,30,31,31"],
  ["chained_assign", `int main(void){int a,b,d;a=b=d=7;print_int(a+b+d);return 0;}`, "21"],
  ["unsigned_wrap_cmp", `int main(void){unsigned int u=0u;int s=-1;print_int(u<(unsigned int)s?1:0);print_char(',');print_int(u<s?1:0);return 0;}`, "1,1"],
  ["char_signedness", `int main(void){signed char sc=-5;unsigned char uc=251;print_int((int)sc);print_char(',');print_int((int)uc);return 0;}`, "-5,251"],
  ["short_promotion", `int main(void){short s=30000;short t=30000;int sum=s+t;print_int(sum);return 0;}`, "60000"],
  ["bitfield_pack", `struct BF{unsigned int a:3;unsigned int b:5;int c:4;};int main(void){struct BF x={5,19,-3};print_int(x.a);print_char(',');print_int(x.b);print_char(',');print_int(x.c);return 0;}`, "5,19,-3"],
  ["linked_list_heap", `#include <stdlib.h>\nstruct Node{int v;struct Node *next;};\nint main(void){struct Node *h=NULL;for(int i=1;i<=5;i++){struct Node *n=malloc(sizeof(struct Node));n->v=i;n->next=h;h=n;}int s=0;for(struct Node *p=h;p!=NULL;p=p->next)s+=p->v;print_int(s);return 0;}`, "15"],
  ["binary_tree", `#include <stdlib.h>\nstruct T{int k;struct T *l;struct T *r;};\nstruct T *ins(struct T *t,int k){if(!t){struct T *n=malloc(sizeof(struct T));n->k=k;n->l=NULL;n->r=NULL;return n;}if(k<t->k)t->l=ins(t->l,k);else t->r=ins(t->r,k);return t;}\nint sum(struct T *t){return t?t->k+sum(t->l)+sum(t->r):0;}\nint main(void){struct T *r=NULL;int xs[5]={3,1,4,1,5};for(int i=0;i<5;i++)r=ins(r,xs[i]);print_int(sum(r));return 0;}`, "14"],
  ["mutual_recursion", `int is_odd(int n);int is_even(int n){return n==0?1:is_odd(n-1);}int is_odd(int n){return n==0?0:is_even(n-1);}int main(void){print_int(is_even(10)*10+is_odd(7));return 0;}`, "11"],
  ["static_local_counter", `int tick(void){static int n=0;return ++n;}int main(void){int a=tick();int b=tick();int c=tick();print_int(a*100+b*10+c);return 0;}`, "123"],
  ["goto_nested_break", `int main(void){int hit=0;for(int i=0;i<5;i++)for(int j=0;j<5;j++){if(i*j==6){hit=i*10+j;goto out;}}out:print_int(hit);return 0;}`, "23"],
  ["switch_default_mid", `int f(int x){switch(x){case 1:return 10;default:return 99;case 2:return 20;}}int main(void){print_int(f(1)+f(2)+f(5));return 0;}`, "129"],
  ["comma_for", `int main(void){int s=0;for(int i=0,j=5;i<j;i++,j--)s+=i*j;print_int(s);return 0;}`, "10"],
  ["ternary_nested", `int cls(int x){return x<0?-1:(x==0?0:1);}int main(void){print_int(cls(-9)+cls(0)+cls(4)*10);return 0;}`, "9"],
  ["short_circuit_guard", `int main(void){int *p=NULL;int ok=(p!=NULL && *p==1)?1:0;int ok2=(p==NULL || *p==1)?1:0;print_int(ok*10+ok2);return 0;}`, "1"],
  ["union_type_pun", `union U{int i;unsigned char b[4];};int main(void){union U u;u.i=0x04030201;print_int(u.b[0]+u.b[1]*10+u.b[2]*100+u.b[3]*1000);return 0;}`, "4321"],
  ["nested_compound_lit", `struct P{int x;int y;};struct R{struct P a;struct P b;};int area(struct R r){return (r.b.x-r.a.x)*(r.b.y-r.a.y);}int main(void){print_int(area((struct R){.a={1,2},.b={5,8}}));return 0;}`, "24"],
  ["fam_heap", `#include <stdlib.h>\nstruct Buf{int len;char data[];};\nint main(void){struct Buf *b=malloc(sizeof(struct Buf)+5);b->len=4;b->data[0]='C';b->data[1]='9';b->data[2]='9';b->data[3]='!';print_int(b->len);print_char(':');for(int i=0;i<4;i++)print_char(b->data[i]);free(b);return 0;}`, "4:C99!"],
  ["vla_double", `int main(void){int n=4;double a[n];for(int i=0;i<n;i++)a[i]=(double)i+0.5;double s=0.0;for(int i=0;i<n;i++)s+=a[i];print_double(s);return 0;}`, "8"],
  ["vla_2d_matmul", `int main(void){int n=2;int A[n][n];int B[n][n];int C[n][n];A[0][0]=1;A[0][1]=2;A[1][0]=3;A[1][1]=4;B[0][0]=5;B[0][1]=6;B[1][0]=7;B[1][1]=8;for(int i=0;i<n;i++)for(int j=0;j<n;j++){int s=0;for(int k=0;k<n;k++)s+=A[i][k]*B[k][j];C[i][j]=s;}print_int(C[0][0]);print_char(',');print_int(C[0][1]);print_char(',');print_int(C[1][0]);print_char(',');print_int(C[1][1]);return 0;}`, "19,22,43,50"],
  ["iso646", `#include <iso646.h>\nint main(void){int a=6,b=3;if((a>0 and b>0) and not(a not_eq 6)){print_int((a bitand b)+(a bitor b)+(a xor b));}return 0;}`, "14"],
  ["locale_signal_time_assert", `#include <stdlib.h>\n#include <locale.h>\n#include <signal.h>\n#include <time.h>\n#include <assert.h>\nstatic int got=0;void h(int s){got=s;}\nint main(void){char *loc=setlocale(LC_ALL,"C");assert(loc!=NULL);struct lconv *lc=localeconv();assert(lc->decimal_point[0]=='.');signal(SIGINT,h);raise(SIGINT);time_t t=time(NULL);assert(t>=0);print_int(got);return 0;}`, "2"],
  ["stdlib_strtol_strtod_lldiv", `#include <stdlib.h>\nint main(void){char *end=NULL;long a=strtol("  -0x2a!",&end,0);print_int((int)a);print_char(',');print_char(*end);print_char(',');double d=strtod("3.25e2",&end);print_double(d);print_char(',');lldiv_t q=lldiv(1000000000007LL,1000000000LL);print_int((int)q.quot);print_char(',');print_int((int)q.rem);print_char(',');print_int((int)llabs(-99LL));return 0;}`, "-42,!,325,1000,7,99"],
  ["string_strtok", `#include <string.h>\nint main(void){char s[]="one,two,three";char *tok=strtok(s,",");int n=0;while(tok!=NULL){n++;print_char(tok[0]);tok=strtok(NULL,",");}print_int(n);return 0;}`, "ott3"],
  ["ucn_and_qmark_escape", `int main(void){char s[]="\\u0041\\U00000042\\?";print_string(s);return 0;}`, "AB?"],
  ["digraph_pp", `%:define MK(a,b) a %:%: b\nint main(void)<%int MK(x,1)=42;print_int(x1);return 0;%>`, "42"],
  ["sieve_eratosthenes", `int main(void){int is_p[101];for(int i=0;i<=100;i++)is_p[i]=1;is_p[0]=0;is_p[1]=0;for(int i=2;i*i<=100;i++)if(is_p[i])for(int j=i*i;j<=100;j+=i)is_p[j]=0;int cnt=0;for(int i=0;i<=100;i++)cnt+=is_p[i];print_int(cnt);return 0;}`, "25"],
  ["quicksort_manual", `void qs(int *a,int l,int r){if(l>=r)return;int p=a[(l+r)/2],i=l,j=r;while(i<=j){while(a[i]<p)i++;while(a[j]>p)j--;if(i<=j){int t=a[i];a[i]=a[j];a[j]=t;i++;j--;}}qs(a,l,j);qs(a,i,r);}int main(void){int a[7]={9,3,7,1,5,8,2};qs(a,0,6);for(int i=0;i<7;i++)print_int(a[i]);return 0;}`, "1235789"],
  ["mergesort", `void ms(int *a,int *tmp,int l,int r){if(r-l<=1)return;int m=(l+r)/2;ms(a,tmp,l,m);ms(a,tmp,m,r);int i=l,j=m,k=l;while(i<m&&j<r)tmp[k++]=a[i]<=a[j]?a[i++]:a[j++];while(i<m)tmp[k++]=a[i++];while(j<r)tmp[k++]=a[j++];for(int x=l;x<r;x++)a[x]=tmp[x];}int main(void){int a[6]={5,2,9,1,6,3};int tmp[6];ms(a,tmp,0,6);for(int i=0;i<6;i++)print_int(a[i]);return 0;}`, "123569"],
  ["crc32", `#include <stdint.h>\nuint32_t crc32(const char *s,int n){uint32_t crc=0xffffffffu;for(int i=0;i<n;i++){crc^=(uint32_t)(unsigned char)s[i];for(int b=0;b<8;b++)crc=(crc&1u)?((crc>>1)^0xedb88320u):(crc>>1);}return ~crc;}int main(void){uint32_t c=crc32("123456789",9);print_hex(c);return 0;}`, "0xcbf43926"],
  ["expr_parser", `const char *g_p;\nint expr(void);\nint num(void){int v=0;while(*g_p>='0'&&*g_p<='9'){v=v*10+(*g_p-'0');g_p++;}return v;}\nint factor(void){if(*g_p=='('){g_p++;int v=expr();g_p++;return v;}return num();}\nint term(void){int v=factor();while(*g_p=='*'||*g_p=='/'){char op=*g_p++;int r=factor();v=op=='*'?v*r:v/r;}return v;}\nint expr(void){int v=term();while(*g_p=='+'||*g_p=='-'){char op=*g_p++;int r=term();v=op=='+'?v+r:v-r;}return v;}\nint main(void){g_p="2+3*(4+5)-10/2";print_int(expr());return 0;}`, "24"],
  ["double_newton_pi", `int main(void){double sum=0.0;for(int k=0;k<100;k++){double term=1.0/(double)(2*k+1);sum=(k%2==0)?sum+term:sum-term;}double pi=4.0*sum;print_int((int)(pi*100.0));return 0;}`, "313"],
  ["ll_bitops_shifts", `int main(void){unsigned long long x=1ULL;x=x<<40;x=x|(1ULL<<10);unsigned long long y=x>>10;print_int((int)(y&1ULL));print_char(',');print_int((int)((y>>30)&1ULL));return 0;}`, "1,1"],
  ["ll_signed_shifts", `int main(void){long long x=-8LL;print_int((int)(x>>1));print_char(',');print_int((int)(x>>2));return 0;}`, "-4,-2"],
  ["ptr_diff_double", `int main(void){double a[5]={0.0,1.0,2.0,3.0,4.0};double *p=&a[1];double *q=&a[4];print_int((int)(q-p));return 0;}`, "3"],
  ["inline_const_volatile", `static inline int sq(int x){return x*x;}int main(void){const int a=6;volatile int b=sq(a);print_int(b);return 0;}`, "36"],
  ["anon_enum_var", `int main(void){enum { A = 3, B, C = 10 } x = B; print_int(x + C); return 0;}`, "14"],
  ["pp_if_ternary_shift", `#define X 4\n#if ((1 << X) == 16) ? 1 : 0\nint main(void){print_int(1);return 0;}\n#else\nint main(void){print_int(0);return 0;}\n#endif`, "1"],
  ["pp_va_nested", `#define PAIR(a,b) ((a)+(b))\n#define APPLY(f,...) f(__VA_ARGS__)\nint main(void){print_int(APPLY(PAIR,19,23));return 0;}`, "42"],
  ["float_neg_zero_inf_nan", `int main(void){double z=0.0;double inf=1.0/z;double nan=z/z;print_int(inf>1e300?1:0);print_int(-inf<-1e300?1:0);print_int(nan!=nan?1:0);print_int(nan==nan?1:0);print_int(nan<1.0?1:0);print_int(nan>1.0?1:0);return 0;}`, "111000"],
  ["struct_array_of_records", `struct Item{int id;double price;};int main(void){struct Item xs[3]={{1,2.5},{2,3.5},{3,4.0}};double t=0.0;for(int i=0;i<3;i++)t+=xs[i].price;print_double(t);return 0;}`, "10"],
  ["ptr_compound_assign", `int main(void){int a[5]={10,20,30,40,50};int *p=a;p+=3;print_int(*p);p-=2;print_char(',');print_int(*p);return 0;}`, "40,20"]
];

for (const [name, source, expected] of TORTURE_CASES) {
  test(`C99 torture: ${name}`, async () => {
    await runTorture(name, source, expected);
  });
}

test("C99 const pointer vs pointer-to-const enforcement", async () => {
  await ensureReady();
  const bad = compiler.compile("int main(void) { char a[4]; char * const p = a; p++; return 0; }", { subset: "C99" });
  assert.equal(bad.ok, false);
  const ok = compiler.compile("int main(void) { const char *p = \"hi\"; p++; return (int)*p; }", { subset: "C99" });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
});
