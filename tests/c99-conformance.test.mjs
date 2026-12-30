// Conformance harness and baseline regressions for the C99 compiler profile.
//
// Each passing case compiles with subset "C99", assembles on the webMARS MIPS
// engine, executes to completion, and checks stdout and/or main's return value.
// Known ISO C99 features still to be implemented are tracked explicitly as TODO.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine, loadMiniCCompiler } from "./helpers/engines.mjs";

let compiler = null;

async function compileC99(source, { subset = "C99", sourceName = "conformance.c", useLibrarySources = {} } = {}) {
  compiler ||= await loadMiniCCompiler();
  return compiler.compile(source, {
    sourceName,
    subset,
    targetAbi: "o32",
    emitComments: false,
    useLibrarySources
  });
}

async function runC99(source, { subset = "C99", expectedMainReturn, useLibrarySources = {} } = {}) {
  const compiled = await compileC99(source, { subset, useLibrarySources });
  assert.equal(compiled.ok, true, `compile failed: ${JSON.stringify(compiled.errors)}`);
  assert.equal(compiled.subset, subset);

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff, delayedBranching: false }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: "conformance.s" });
  assert.equal(assembled.ok, true, `assemble failed: ${JSON.stringify(assembled.errors)}`);

  let output = "";
  let terminal;
  let mainReturn;
  const returnPC = expectedMainReturn === undefined ? -1
    : engine.getSnapshot().labels.find(entry => entry.label === "__ret_main")?.address;

  for (let step = 0; step < 200000; step += 1) {
    if (engine.pc === returnPC) mainReturn = engine.registers[2];
    const result = engine.step({ includeSnapshot: false });
    assert.equal(result.ok, true, result.message || "execution failed");
    assert.notEqual(result.waitingForInput, true, "unexpected input request");
    if (result.runIo) output += result.message;
    if (result.done) {
      terminal = result;
      break;
    }
  }
  assert.equal(engine.getSnapshot().halted, true, "program did not halt");
  assert.notEqual(terminal?.exception, true, terminal?.message);
  if (expectedMainReturn !== undefined) {
    assert.equal(mainReturn, expectedMainReturn, "unexpected main return value");
  }
  return output.trim();
}

test("C99 profile is registered, accepts aliases, and preserves C0/C1 isolation", async () => {
  const source = "int main(void) { return 0; }";
  for (const alias of ["C99", "c99", "C99-", "ISO-C99", "C99/ISO", "STDC99"]) {
    const res = await compileC99(source, { subset: alias });
    assert.equal(res.ok, true, `alias ${alias} failed`);
    assert.equal(res.subset, "C99");
  }

  // Variadic macros must stay rejected under C1-NATIVE so C1 semantics do not silently change.
  const variadic = `
    #define PASS(...) (__VA_ARGS__)
    int main(void) { return PASS(0); }
  `;
  const c1 = await compileC99(variadic, { subset: "C1-NATIVE" });
  assert.equal(c1.ok, false);
  assert.match(c1.errors[0].message, /C99/i);

  const c99 = await compileC99(variadic, { subset: "C99" });
  assert.equal(c99.ok, true, JSON.stringify(c99.errors));
});

test("C99 predefined macros (__STDC__, __STDC_VERSION__, __STDC_HOSTED__)", async () => {
  const source = `
    #if !defined(__STDC__) || __STDC__ != 1
    #error "__STDC__ must be 1"
    #endif
    #if !defined(__STDC_VERSION__) || __STDC_VERSION__ != 199901L
    #error "__STDC_VERSION__ must be 199901L"
    #endif
    #if !defined(__STDC_HOSTED__)
    #error "__STDC_HOSTED__ must be defined"
    #endif
    int main(void) {
      print_int(__STDC__);
      print_char(',');
      print_int(__STDC_VERSION__);
      print_char(',');
      print_int(__STDC_HOSTED__);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "1,199901,0");

  // __STDC_VERSION__ must not be predefined in C1-NATIVE.
  const c1 = await compileC99(`
    #ifdef __STDC_VERSION__
    #error "unexpected __STDC_VERSION__ in C1-NATIVE"
    #endif
    int main(void) { return 0; }
  `, { subset: "C1-NATIVE" });
  assert.equal(c1.ok, true, JSON.stringify(c1.errors));
});

test("C99 variadic macros (..., __VA_ARGS__, stringification, rescanning)", async () => {
  const source = `
    #define ADD3(a, b, c) ((a) + (b) + (c))
    #define CALL_ADD(...) ADD3(__VA_ARGS__)
    #define SUM_WITH_BASE(base, ...) ((base) + ADD3(__VA_ARGS__))
    #define STR_ARGS(...) #__VA_ARGS__
    #define EMPTY_VA(...) 0 __VA_ARGS__
    #define PRINT_PAIR(fmt, ...) print_string(fmt); print_int(__VA_ARGS__)

    int main(void) {
      print_int(CALL_ADD(1, 2, 3));
      print_char(',');
      print_int(SUM_WITH_BASE(10, 4, 5, 6));
      print_char(',');
      print_int(EMPTY_VA());
      print_char(',');
      print_string(STR_ARGS(a, b + c));
      print_char(',');
      PRINT_PAIR("v=", 77);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "6,25,0,a, b + c,v=77");
});

test("C99 variadic macro diagnostics reject invalid definitions", async () => {
  const badMiddleEllipsis = `
    #define BAD(..., a) (a)
    int main(void) { return 0; }
  `;
  assert.equal((await compileC99(badMiddleEllipsis)).ok, false);

  const badVaArgsInNormalMacro = `
    #define BAD(a) (a + __VA_ARGS__)
    int main(void) { return 0; }
  `;
  assert.equal((await compileC99(badVaArgsInNormalMacro)).ok, false);

  const badVaArgsAsParam = `
    #define BAD(__VA_ARGS__) (__VA_ARGS__)
    int main(void) { return 0; }
  `;
  assert.equal((await compileC99(badVaArgsAsParam)).ok, false);

  const tooFewArgs = `
    #define NEED_ONE(a, ...) (a)
    int main(void) { return NEED_ONE(); }
  `;
  assert.equal((await compileC99(tooFewArgs)).ok, false);
});

test("C99 #line, #pragma and empty # directives", async () => {
  const source = `
    #pragma STDC FENV_ACCESS OFF
    #pragma webmars custom_option(1)
    #
    #define TARGET_LINE 42
    #line TARGET_LINE "virtual.c"
    int main(void) {
      print_int(__LINE__);
      print_char(':');
      print_string(__FILE__);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "43:virtual.c");

  const badLine = `
    #line 0
    int main(void) { return 0; }
  `;
  assert.equal((await compileC99(badLine)).ok, false);

  const badLineFile = `
    #line 10 not_a_string
    int main(void) { return 0; }
  `;
  assert.equal((await compileC99(badLineFile)).ok, false);
});

test("C99 restrict and pointer-level type qualifiers", async () => {
  const source = `
    int add_into(int * restrict dst, const int * restrict src, int n) {
      int sum = 0;
      for (int i = 0; i < n; i++) {
        dst[i] = src[i] * 2;
        sum += dst[i];
      }
      return sum;
    }

    int main(void) {
      int src[4] = {1, 2, 3, 4};
      int dst[4] = {0, 0, 0, 0};
      int * const p = dst;
      print_int(add_into(p, src, 4));
      print_char(',');
      print_int(dst[3]);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "20,8");

  // restrict stays rejected in C1-NATIVE.
  const c1 = await compileC99("int f(int * restrict p) { return *p; } int main(void) { return 0; }", { subset: "C1-NATIVE" });
  assert.equal(c1.ok, false);
});

test("C99 baseline: declarations in for, // comments, long long, _Bool, enum, union, switch, do-while, goto, designated init", async () => {
  const source = `
    enum Color { RED = 1, GREEN, BLUE = 5 };
    union Word { int i; unsigned int u; };
    struct Point { int x; int y; };

    _Static_assert(sizeof(long long) == 8, "long long must be 8 bytes");
    _Static_assert(BLUE == 5, "enum constant");

    int main(void) {
      // C99 line comment and declaration inside for-init
      int total = 0;
      for (int i = 0; i < 5; i++) {
        total += i;
      }

      // _Bool normalization
      _Bool flag = 42;
      if (flag) total += 1;

      // 64-bit long long arithmetic (+, -, *, /, %)
      long long big = 1000000LL * 1000000LL;
      print_int((int)(big / 1000000LL));
      print_char(',');
      print_int((int)(big % 97LL));
      print_char(',');

      // Designated initializer
      struct Point p = { .y = 9, .x = 3 };
      total += p.x + p.y;

      // union
      union Word w;
      w.i = 7;
      total += w.u;

      // switch, do-while, goto
      int k = 0;
      do {
        switch (k) {
          case 0: total += 1; break;
          case 1: total += 2; break;
          default: goto done;
        }
        k++;
      } while (k < 10);
    done:
      print_int(total);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "1000000,50,33");
});

test("C99 variadic functions with stdarg.h and function pointers", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const source = `
    #include <stdarg.h>

    typedef int (*binop_t)(int, int);
    int add(int a, int b) { return a + b; }

    int sum_all(int count, ...) {
      va_list ap;
      va_start(ap, count);
      int total = 0;
      for (int i = 0; i < count; i++) {
        total += va_arg(ap, int);
      }
      va_end(ap);
      return total;
    }

    int main(void) {
      binop_t op = add;
      print_int(op(sum_all(4, 1, 2, 3, 4), 32));
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources: { "stdarg.h": stdarg } }), "42");
});

test("C99 64-bit integer division and remainder (signed and unsigned)", async () => {
  const source = `
    int main(void) {
      long long a = 1000000000000LL;
      long long b = 333333LL;
      long long q = a / b;
      long long r = a % b;
      print_int((int)q);
      print_char(',');
      print_int((int)r);
      print_char(',');
      print_int((int)((-7LL) / 3LL));
      print_char(',');
      print_int((int)((-7LL) % 3LL));
      print_char(',');
      print_int((int)(7LL / (-3LL)));
      print_char(',');
      print_int((int)(7LL % (-3LL)));
      print_char(',');
      print_int((int)((-7LL) / (-3LL)));
      print_char(',');
      print_int((int)((-7LL) % (-3LL)));
      print_char(',');
      unsigned long long u = 18446744073709551615ULL;
      print_int((int)(u / 1000000000000ULL));
      print_char(',');
      u /= 1000000000000ULL;
      u %= 1000ULL;
      print_int((int)u);
      return 0;
    }
  `;
  // 1e12 / 333333 = 3000003 r 1; 2^64-1 / 1e12 = 18446744; % 1000 = 744
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "3000003,1,-2,-1,-2,1,2,-1,18446744,744");
});

test("C99 compound literals (scalar, array, and struct)", async () => {
  const source = `
    struct Point { int x; int y; };
    int main(void) {
      int s = (int){ 42 };
      int *p = &(int){ 9 };
      *p = *p + 1;
      int *arr = (int[]){ 10, 20, 30 };
      struct Point pt = (struct Point){ .y = 7, .x = 3 };
      print_int(s);
      print_char(',');
      print_int(*p);
      print_char(',');
      print_int(arr[2]);
      print_char(',');
      print_int(pt.x + pt.y);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "42,10,30,10");
});

test("C99 flexible array members in structs", async () => {
  const source = `
    struct Packet {
      int len;
      char data[];
    };
    int main(void) {
      print_int((int)sizeof(struct Packet));
      print_char(',');
      unsigned char raw[16];
      struct Packet *pkt = (struct Packet *)raw;
      pkt->len = 4;
      pkt->data[0] = 'M';
      pkt->data[1] = 'I';
      pkt->data[2] = 'P';
      pkt->data[3] = 'S';
      print_int(pkt->len);
      print_char(':');
      for (int i = 0; i < pkt->len; i++) {
        print_char(pkt->data[i]);
      }
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "4,4:MIPS");

  // Reject invalid flexible array members.
  assert.equal((await compileC99("struct Only { char data[]; }; int main(void) { return 0; }")).ok, false);
  assert.equal((await compileC99("struct NotLast { int a; char data[]; int b; }; int main(void) { return 0; }")).ok, false);
  assert.equal((await compileC99("union Bad { int a; char data[]; }; int main(void) { return 0; }")).ok, false);
});

test("C99 variable-length arrays (VLAs) with runtime sizeof", async () => {
  const source = `
    int sum_vla(int n) {
      int a[n];
      int total = 0;
      for (int i = 0; i < n; i++) {
        a[i] = (i + 1) * 3;
      }
      for (int i = 0; i < n; i++) {
        total += a[i];
      }
      return total + (int)sizeof(a);
    }
    int main(void) {
      // sum(3,6,9,12,15) = 45, sizeof(int[5]) = 20 -> 65
      print_int(sum_vla(5));
      print_char(',');
      int k = 4;
      char buf[k + 1];
      buf[0] = 'O';
      buf[1] = 'K';
      print_char(buf[0]);
      print_char(buf[1]);
      print_char(',');
      print_int((int)sizeof(buf));
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "65,OK,5");

  // VLAs cannot have initializers.
  assert.equal((await compileC99("int main(void) { int n = 3; int a[n] = {1, 2, 3}; return a[0]; }")).ok, false);
  // VLAs stay rejected in C1-NATIVE.
  assert.equal((await compileC99("int main(void) { int n = 3; int a[n]; return a[0]; }", { subset: "C1-NATIVE" })).ok, false);
});

test("C99 native float and double with MIPS COP1 arithmetic, comparisons, casts and calls", async () => {
  const source = `
    float square_f(float x) {
      return x * x;
    }
    int main(void) {
      _Static_assert(sizeof(float) == 4, "float must be 4 bytes");
      _Static_assert(sizeof(double) == 8, "double must be 8 bytes");
      float a = 1.5f;
      float b = 2.5f;
      float c = (a + b) * 2.0f - 1.0f;
      print_float(c);
      print_char(',');
      print_float(square_f(3.0f));
      print_char(',');
      double x = 10.0;
      double y = 4.0;
      double z = x / y;
      print_double(z);
      print_char(',');
      print_int((int)z);
      print_char(',');
      print_int(z > 2.0 && z < 3.0 ? 1 : 0);
      print_char(',');
      z *= 2.0;
      print_double(z);
      print_char(',');
      // Truncation toward zero, negation, float->double promotion, array, pointer
      print_int((int)(-2.9));
      print_char(',');
      double arr[2] = { 1.25, 2.75 };
      double *dp = arr;
      print_double(dp[0] + dp[1]);
      print_char(',');
      print_int((!0.0) ? 1 : 0);
      print_int((!1.5) ? 1 : 0);
      print_char(',');
      int n = 7;
      double d2 = (double)n / 2.0;
      print_double(d2);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "7,9,2.5,2,1,5,-2,4,10,3.5");

  // float/double stay rejected under C1-NATIVE.
  const c1 = await compileC99("int main(void) { float x = 1.0f; return (int)x; }", { subset: "C1-NATIVE" });
  assert.equal(c1.ok, false);
});

test("C99 hexadecimal floating-point literals, _Pragma, digraphs and float/double ++/--", async () => {
  const source = `
    _Pragma("STDC FP_CONTRACT OFF")
    int main(void) <%
      double h1 = 0x1.fp3;
      double h2 = 0x1p-2;
      float hf = 0x1.8p+1f;
      double d = 2.0;
      double post = d++;
      double pre = ++d;
      float f = 5.0f;
      f--;
      int a<:2:> = <% 11, 22 %>;
      print_double(h1);
      print_char(',');
      print_double(h2);
      print_char(',');
      print_float(hf);
      print_char(',');
      print_double(post);
      print_char(',');
      print_double(pre);
      print_char(',');
      print_float(f);
      print_char(',');
      print_int(a<:1:>);
      return 0;
    %>
  `;
  // 0x1.fp3 = 15.5, 0x1p-2 = 0.25, 0x1.8p+1f = 3.0
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "15.5,0.25,3,2,4,4,22");
});

test("C99 global float/double scalars and arrays", async () => {
  const source = `
    float g_f = 2.5f;
    double g_d = -3.5;
    double g_arr[3] = { 1.0, 2.5, 4.5 };
    int main(void) {
      print_float(g_f);
      print_char(',');
      print_double(g_d);
      print_char(',');
      print_double(g_arr[0] + g_arr[1] + g_arr[2]);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "2.5,-3.5,8");
});

test("C99 _Bool conversions from int, long long, float and double", async () => {
  const source = `
    int main(void) {
      _Bool b1 = (_Bool)0.5;
      _Bool b2 = (_Bool)0.0;
      _Bool b3 = (_Bool)0x100000000LL;
      _Bool b4 = (_Bool)0LL;
      _Bool b5 = (_Bool)42;
      print_int((int)b1);
      print_int((int)b2);
      print_int((int)b3);
      print_int((int)b4);
      print_int((int)b5);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "10101");
});

test("C99 standard library headers: stdint.h, limits.h, float.h, inttypes.h, errno.h, math.h, string.h, ctype.h", async () => {
  const readLib = name => readFile(new URL(`../libs/${name}`, import.meta.url), "utf8");
  const useLibrarySources = {
    "stdint.h": await readLib("stdint.h"),
    "limits.h": await readLib("limits.h"),
    "float.h": await readLib("float.h"),
    "inttypes.h": await readLib("inttypes.h"),
    "errno.h": await readLib("errno.h"),
    "math.h": await readLib("math.h"),
    "stddef.h": await readLib("stddef.h"),
    "string_native.h": await readLib("string_native.h"),
    "string.h": await readLib("string_native.h"),
    "ctype.h": await readLib("ctype.h")
  };
  const source = `
    #include <stdint.h>
    #include <limits.h>
    #include <float.h>
    #include <inttypes.h>
    #include <errno.h>
    #include <math.h>
    #include <string.h>
    #include <ctype.h>

    _Static_assert(sizeof(int8_t) == 1, "int8_t");
    _Static_assert(sizeof(uint16_t) == 2, "uint16_t");
    _Static_assert(sizeof(int32_t) == 4, "int32_t");
    _Static_assert(sizeof(uint64_t) == 8, "uint64_t");
    _Static_assert(CHAR_BIT == 8, "CHAR_BIT");
    _Static_assert(FLT_RADIX == 2, "FLT_RADIX");

    int main(void) {
      int32_t x = INT32_MAX;
      print_int(x == 2147483647 ? 1 : 0);
      print_char(',');
      print_float(sqrtf(16.0f));
      print_char(',');
      print_float(floorf(-1.2f));
      print_char(',');
      print_float(ceilf(1.2f));
      print_char(',');
      print_float(powf(2.0f, 10.0f));
      print_char(',');
      print_int(isnanf(NAN));
      print_int(isinff(INFINITY));
      print_int(isfinitef(1.0f));
      print_char(',');
      char *hit = strstr("webMARS C99", "C99");
      print_int(hit != NULL ? 1 : 0);
      print_char(',');
      print_int(isblank(' ') + ispunct('!') + isprint('A'));
      print_char(',');
      errno = EDOM;
      print_int(errno);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources }), "1,4,-2,2,1024,111,1,3,33");
});

test("C99 struct with float and double members", async () => {
  const source = `
    struct Vec {
      float x;
      float y;
      double weight;
    };
    int main(void) {
      struct Vec v;
      v.x = 3.0f;
      v.y = 4.0f;
      v.weight = 0.5;
      print_double((v.x * v.x + v.y * v.y) * v.weight);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "12.5");
});

test("C99 passing and returning long long and double by value across o32 calls", async () => {
  const source = `
    long long add64(long long a, long long b) {
      return a + b;
    }
    double lerp(double a, double b, double t) {
      return a + (b - a) * t;
    }
    double mixed(int n, double x, long long k, float f) {
      return (double)n + x + (double)(int)(k / 1000000LL) + (double)f;
    }
    int main(void) {
      long long r = add64(1000000000000LL, 234567890123LL);
      print_int((int)(r / 1000000000LL));
      print_char(',');
      print_double(lerp(10.0, 20.0, 0.25));
      print_char(',');
      print_double(mixed(2, 0.5, 3000000LL, 1.5f));
      return 0;
    }
  `;
  // r / 1e9 = 1234; lerp = 12.5; mixed = 2 + 0.5 + 3 + 1.5 = 7
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "1234,12.5,7");

  // C1-NATIVE preserves its existing diagnostic for 64-bit by-value ABI.
  const c1 = await compileC99("long long f(long long x) { return x; } int main(void) { return 0; }", { subset: "C1-NATIVE" });
  assert.equal(c1.ok, false);
});

test("C99 multi-TU compilation with isolated static symbols and cross-TU calls", async () => {
  compiler ||= await loadMiniCCompiler();
  const unitA = {
    sourceName: "math_a.c",
    source: `
      static int helper(int x) { return x * 10; }
      int compute_a(int x) { return helper(x) + 1; }
    `
  };
  const unitB = {
    sourceName: "main.c",
    source: `
      extern int compute_a(int x);
      static int helper(int x) { return x + 2; }
      int main(void) {
        print_int(compute_a(3));
        print_char(',');
        print_int(helper(5));
        return 0;
      }
    `
  };
  const compiled = compiler.compileUnits([unitA, unitB], { subset: "C99", emitComments: false });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));

  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff, delayedBranching: true }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: "linked.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors));
  let output = "";
  for (let step = 0; step < 200000; step += 1) {
    const res = engine.step({ includeSnapshot: false });
    assert.equal(res.ok, true, res.message);
    if (res.runIo) output += res.message;
    if (res.done) break;
  }
  assert.equal(output.trim(), "31,7");
});

test("C99 complex declarators (function pointer arrays, pointer to array, nested casts)", async () => {
  const source = `
    int inc(int x) { return x + 1; }
    int dbl(int x) { return x * 2; }
    int main(void) {
      int (*ops[2])(int) = { inc, dbl };
      int mat[2][3] = { { 1, 2, 3 }, { 4, 5, 6 } };
      int (*row)[3] = mat;
      print_int(ops[0](ops[1](5)));
      print_char(',');
      print_int(row[1][2]);
      print_char(',');
      print_int((int)sizeof(int (*)[4]));
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "11,6,4");
});

test("C99 global long long, struct long long, switch long long, ll<->double casts and abstract pointer casts", async () => {
  const source = `
    long long g_ll = 1234567890123LL;
    struct WideRec {
      long long a;
      int b;
    };
    int main(void) {
      struct WideRec r;
      r.a = 42LL;
      r.b = 3;
      print_int((int)(g_ll / 1000000000LL));
      print_char(',');
      print_int((int)r.a + r.b);
      print_char(',');
      long long x = 2LL;
      switch (x) {
        case 1: print_int(10); break;
        case 2: print_int(20); break;
        default: print_int(30); break;
      }
      print_char(',');
      long long k = 10000000000LL;
      double d = (double)k;
      print_int((int)(d / 1000000000.0));
      print_char(',');
      long long back = (long long)5000000000.5;
      print_int((int)(back / 1000000000LL));
      print_char(',');
      long long neg = (long long)-42.9;
      print_int((int)neg);
      print_char(',');
      int mat[2][3] = { { 1, 2, 3 }, { 4, 5, 6 } };
      int (*p)[3] = (int (*)[3])mat;
      print_int(p[1][1]);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "1234,45,20,10,5,-42,5");
});

test("C99 variadic functions with long long, double and float->double promotion", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const source = `
    #include <stdarg.h>
    double sum_doubles(int n, ...) {
      va_list ap;
      va_start(ap, n);
      double total = 0.0;
      for (int i = 0; i < n; i++) {
        total += va_arg(ap, double);
      }
      va_end(ap);
      return total;
    }
    long long sum_wides(int n, ...) {
      va_list ap;
      va_start(ap, n);
      long long total = 0LL;
      for (int i = 0; i < n; i++) {
        total += va_arg(ap, long long);
      }
      va_end(ap);
      return total;
    }
    int main(void) {
      // float 1.5f undergoes C99 default argument promotion to double
      print_double(sum_doubles(3, 1.5f, 2.25, 3.25));
      print_char(',');
      long long s = sum_wides(2, 1000000000000LL, 500000000000LL);
      print_int((int)(s / 1000000000LL));
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources: { "stdarg.h": stdarg } }), "7,1500");
});

test.skip("C99 stress audit: global long long arrays/neg, anon struct typedef, trigraphs, struct byval double/ll, 2D VLA, double math.h, qsort/bsearch", async () => {
  const readLib = name => readFile(new URL(`../libs/${name}`, import.meta.url), "utf8");
  const useLibrarySources = {};
  for (const name of ["stdint.h", "limits.h", "float.h", "inttypes.h", "errno.h", "math.h", "stddef.h", "stdarg.h", "stdbool.h", "ctype.h", "string_native.h", "stdlib_native.h", "util.c0"]) {
    useLibrarySources[name] = await readLib(name);
  }
  useLibrarySources["string.h"] = useLibrarySources["string_native.h"];
  useLibrarySources["stdlib.h"] = useLibrarySources["stdlib_native.h"];
  useLibrarySources["util"] = useLibrarySources["util.c0"];

  const source = `
    ??=include <stdlib.h>
    #include <math.h>

    typedef struct { double x; double y; } Vec2;
    struct WidePair { long long a; long long b; };

    long long g_arr[3] = { 1000000000000LL, 2LL, -3LL };
    long long g_neg = -1000000000000LL;

    Vec2 add_vec(Vec2 a, Vec2 b) {
      Vec2 r = { a.x + b.x, a.y + b.y };
      return r;
    }

    struct WidePair add_wide(struct WidePair x, struct WidePair y) {
      struct WidePair r = { x.a + y.a, x.b + y.b };
      return r;
    }

    int cmp_int(void *a, void *b) {
      return (*(int*)a) - (*(int*)b);
    }

    int main(void) ??<
      print_int((int)(g_arr[0] / 1000000000LL));
      print_char(',');
      print_int((int)(g_neg / 1000000000LL));
      print_char(',');
      Vec2 v = add_vec((Vec2){ 1.5, 2.5 }, (Vec2){ 3.0, 4.0 });
      print_double(v.x + v.y);
      print_char(',');
      struct WidePair w = add_wide((struct WidePair){ 1000000000000LL, 2LL }, (struct WidePair){ 500000000000LL, 3LL });
      print_int((int)(w.a / 1000000000LL));
      print_char(',');
      print_int((int)w.b);
      print_char(',');
      int rows = 2, cols = 3;
      int m[rows][cols];
      for (int i = 0; i < rows; i++) {
        for (int j = 0; j < cols; j++) {
          m[i][j] = i * 10 + j;
        }
      }
      print_int(m[1][2]);
      print_char(',');
      print_double(sqrt(25.0) + pow(2.0, 4.0) + fabs(-1.5));
      print_char(',');
      int *p = (int*)malloc(4 * sizeof(int));
      p[0] = 4; p[1] = 1; p[2] = 3; p[3] = 2;
      qsort(p, 4, sizeof(int), cmp_int);
      int key = 3;
      int *found = (int*)bsearch(&key, p, 4, sizeof(int), cmp_int);
      print_int(p[0] * 1000 + p[1] * 100 + p[2] * 10 + p[3]);
      print_char(',');
      print_int(*found);
      free(p);
      return 0;
    ??>
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources }), "1000,-1000,11,1500,5,12,22.5,1234,3");
});

test("C99 printf and format support ISO C99 flags, width, precision, lengths, and wide/double args", async () => {
  const source = `
    int main(void) {
      int x = 42;
      long long big = 1234567890123LL;
      unsigned long long ubig = 18446744073709551615ULL;
      double pi = 3.14159265;
      printf("%d|%+06d|%-5s|%*.*f|%e|%E|%g|%#x|%#X|%o|%u|%lld|%llu|%%\\n",
        x, x, "hi", 8, 2, pi, 1234.5, 1234.5, 1.500, 255, 255, 64, 100, big, ubig);
      string s = format("%+d:%.3f:%llx:%p", -7, 2.5f, 0x123456789abcdefLL, (void*)0);
      printf("%s", s);
      return 0;
    }
  `;
  const output = await runC99(source, { expectedMainReturn: 0 });
  assert.equal(
    output,
    "42|+00042|hi   |    3.14|1.234500e+03|1.234500E+03|1.5|0xff|0XFF|100|100|1234567890123|18446744073709551615|%\n-7:2.500:123456789abcdef:0x0"
  );

  // Verify C99 diagnostic catches unsupported specifier and wrong arg count
  const badSpec = await compileC99('int main(void) { printf("%q", 1); return 0; }');
  assert.equal(badSpec.ok, false);
  const badCount = await compileC99('int main(void) { printf("%*.*f", 1, 2); return 0; }');
  assert.equal(badCount.ok, false);
});

test("C99 supports all remaining standard headers: stddef(offsetof/ptrdiff_t), stdbool, fenv, wchar, wctype, tgmath", async () => {
  const useLibrarySources = {
    "stddef.h": await readFile(new URL("../libs/stddef.h", import.meta.url), "utf8"),
    "stdbool.h": await readFile(new URL("../libs/stdbool.h", import.meta.url), "utf8"),
    "fenv.h": await readFile(new URL("../libs/fenv.h", import.meta.url), "utf8"),
    "wchar.h": await readFile(new URL("../libs/wchar.h", import.meta.url), "utf8"),
    "wctype.h": await readFile(new URL("../libs/wctype.h", import.meta.url), "utf8"),
    "ctype.h": await readFile(new URL("../libs/ctype.h", import.meta.url), "utf8"),
    "math.h": await readFile(new URL("../libs/math.h", import.meta.url), "utf8"),
    "complex.h": await readFile(new URL("../libs/complex.h", import.meta.url), "utf8"),
    "tgmath.h": await readFile(new URL("../libs/tgmath.h", import.meta.url), "utf8")
  };
  const source = `
    #include <stddef.h>
    #include <stdbool.h>
    #include <fenv.h>
    #include <wchar.h>
    #include <wctype.h>
    #include <tgmath.h>

    struct Inner { char x; int y; };
    struct Outer { char a; int b; double c; struct Inner in; };

    int main(void) {
      ptrdiff_t off1 = (ptrdiff_t)offsetof(struct Outer, c);
      ptrdiff_t off2 = (ptrdiff_t)offsetof(struct Outer, in.y);
      bool ok = __bool_true_false_are_defined == 1;
      feclearexcept(FE_ALL_EXCEPT);
      feraiseexcept(FE_DIVBYZERO | FE_INEXACT);
      int f = fetestexcept(FE_DIVBYZERO);
      fesetround(FE_TOWARDZERO);
      int r = fegetround();
      fenv_t env;
      fegetenv(&env);
      fesetenv(FE_DFL_ENV);
      int r2 = fegetround();
      wchar_t ws[4] = { 'A', 'b', '3', 0 };
      printf("%d|%d|%d|%d|%d|%d|%d|%d|%d|%.1f",
        (int)off1, (int)off2, (int)ok, f != 0, r == FE_TOWARDZERO, r2 == FE_TONEAREST,
        (int)wcslen(ws), iswalpha(ws[0]), iswdigit(ws[2]), sqrt(49.0));
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources }), "8|20|1|1|1|1|3|1|1|7.0");
});

test("C99 setjmp and longjmp unwind registers across nested calls", async () => {
  const useLibrarySources = {
    "setjmp.h": await readFile(new URL("../libs/setjmp.h", import.meta.url), "utf8")
  };
  const source = `
    #include <setjmp.h>
    jmp_buf buf;
    void deep(int v) { longjmp(buf, v); }
    void mid(int v) {
      deep(v);
      printf("UNREACHABLE");
    }
    int main(void) {
      int r = setjmp(buf);
      if (r == 0) {
        printf("A:%d|", r);
        mid(0);
      }
      printf("B:%d|", r);
      int r2 = setjmp(buf);
      if (r2 == 0) {
        mid(42);
      }
      printf("C:%d", r2);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0, useLibrarySources }), "A:0|B:1|C:42");
});

test("C99 supports _Complex keyword, I literal, arithmetic, coercion, and complex.h", async () => {
  const useLibrarySources = {
    "math.h": await readFile(new URL("../libs/math.h", import.meta.url), "utf8"),
    "complex.h": await readFile(new URL("../libs/complex.h", import.meta.url), "utf8")
  };
  const source = `
    #include <complex.h>
    int main(void) {
      double complex a = 3.0 + 4.0 * I;
      double _Complex b = 1.0 - 2.0 * I;
      double _Complex s = a + b;
      double _Complex d = a - b;
      double _Complex p = a * b;
      double _Complex q = p / b;
      double _Complex n = -a;
      double _Complex u = +b;
      double _Complex r = 5.0;
      double _Complex cj = conj(a);
      double _Complex e0 = cexp((double _Complex)0.0);
      printf("%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%.1f|%d|%d|%.1f|%.1f|%.1f|%.1f",
        creal(s), cimag(s),
        creal(d), cimag(d),
        creal(p), cimag(p),
        creal(q), cimag(q),
        creal(n), cimag(n),
        creal(u), cimag(u),
        (int)(a == q), (int)(a != b),
        (double)r, cabs(a), cimag(cj), creal(e0));
      return 0;
    }
  `;
  assert.equal(
    await runC99(source, { expectedMainReturn: 0, useLibrarySources }),
    "4.0|2.0|2.0|6.0|11.0|-2.0|3.0|4.0|-3.0|-4.0|1.0|-2.0|1|1|5.0|5.0|-4.0|1.0"
  );
});

test("C99 supports N-D (3D) local VLAs and 1D/2D/omitted/3D VLA function parameters", async () => {
  const source = `
    int sum1d(int n, int a[n]) {
      int s = 0;
      for (int i = 0; i < n; i++) s += a[i];
      return s;
    }
    int sum2d(int r, int c, int m[r][c]) {
      int s = 0;
      int orig_c = c;
      c = 999; // C99 §6.7.5.2p5: stride snapshot taken at entry
      for (int i = 0; i < r; i++)
        for (int j = 0; j < orig_c; j++)
          s += m[i][j];
      return s;
    }
    int sum2d_omit(int r, int c, int m[][c]) {
      int s = 0;
      for (int i = 0; i < r; i++)
        for (int j = 0; j < c; j++)
          s += m[i][j];
      return s;
    }
    int sum3d(int x, int y, int z, int cube[x][y][z]) {
      int s = 0;
      for (int i = 0; i < x; i++)
        for (int j = 0; j < y; j++)
          for (int k = 0; k < z; k++)
            s += cube[i][j][k];
      return s;
    }
    int main(void) {
      int n = 4;
      int a[n];
      for (int i = 0; i < n; i++) a[i] = i + 1;
      int r = 2, c = 3;
      int mat[r][c];
      for (int i = 0; i < r; i++)
        for (int j = 0; j < c; j++)
          mat[i][j] = i * 10 + j + 1;
      int fixed[2][3] = { {1, 2, 3}, {4, 5, 6} };
      int x = 2, y = 2, z = 3;
      int cube[x][y][z];
      int v = 1;
      for (int i = 0; i < x; i++)
        for (int j = 0; j < y; j++)
          for (int k = 0; k < z; k++)
            cube[i][j][k] = v++;
      printf("%d|%d|%d|%d|%d|%d",
        sum1d(n, a),
        sum2d(r, c, mat),
        sum2d_omit(2, 3, fixed),
        sum2d(2, 3, fixed),
        sum3d(x, y, z, cube),
        cube[1][1][2]);
      return 0;
    }
  `;
  assert.equal(await runC99(source, { expectedMainReturn: 0 }), "10|42|21|21|78|12");
});
