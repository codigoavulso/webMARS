// Behavioural regressions for the Mini-C compiler.
//
// Successful cases compile, assemble and run, then compare the printed value.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { createJavaScriptEngine, loadMiniCCompiler, loadScripts } from "./helpers/engines.mjs";

let compiler = null;

async function compile(source, { subset = "C1-NATIVE", useLibrarySources = {} } = {}) {
  compiler ||= await loadMiniCCompiler();
  return compiler.compile(source, {
    sourceName: "regression.c",
    subset,
    targetAbi: "o32",
    emitComments: false,
    useLibrarySources
  });
}

async function runC(source, { subset = "C1-NATIVE", ...runtimeOptions } = {}) {
  return runCompiledC(await compile(source, { subset }), runtimeOptions);
}

async function runCompiledC(compiled, { delayedBranching = false, haltCode, expectNormalExit = false, expectedMainReturn } = {}) {
  assert.equal(compiled.ok, true, `did not compile: ${JSON.stringify(compiled.errors)}`);
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff, delayedBranching }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: "regression.s" });
  assert.equal(assembled.ok, true, `invalid assembly: ${JSON.stringify(assembled.errors)}`);

  let output = "";
  let terminal;
  let mainReturn;
  // The MARS exit syscall overwrites $v0. Read main's result at its epilogue.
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
  if (haltCode !== undefined) {
    assert.equal(terminal?.exception, true);
    assert.match(terminal.message, new RegExp(`code = ${haltCode}$`));
  }
  if (expectNormalExit) {
    assert.notEqual(terminal?.exception, true, terminal?.message);
  }
  if (expectedMainReturn !== undefined) assert.equal(mainReturn, expectedMainReturn, "unexpected C main return value");
  return output.trim();
}

test.skip("the original 100-level C1 program returns zero with and without MIPS delay slots", async () => {
  const source = await readFile(new URL("./fixtures/c1/testec100.c", import.meta.url), "utf8");
  const useLibrarySources = {};
  for (const name of ["stdarg", "stddef"]) {
    useLibrarySources[name] = await readFile(new URL(`../libs/${name}.h`, import.meta.url), "utf8");
  }
  const compiled = await compile(source, { useLibrarySources });
  for (const delayedBranching of [false, true]) {
    await runCompiledC(compiled, { delayedBranching, expectNormalExit: true, expectedMainReturn: 0 });
  }
});

test("C1 fixed-row pointers keep element type, row size and bounds", async () => {
  const source = `
typedef short Cell;
typedef short (*RowPointer)[3];
Cell matrix[2][3] = {{1,2,3},{4,5,6}};
short (*global_row)[3] = matrix;
int fetch(short (*p)[3]) {
  (*p)[1] = 12;
  return sizeof(*p) + p[0][1] + p[1][2] + ((p + 2) - p);
}
int main(void) {
  RowPointer next = &matrix[1];
  print_int(fetch(global_row));
  print_char(32);
  print_int(next - global_row);
  print_char(32);
  print_int(*(*(global_row + 1) + 2));
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "26 1 6");
  }
  await runC("int main(void){int a[3]; int (*p)[3]=&a; return (*p)[3];}", { haltCode: 5 });
  for (const body of ["int (*p)[2] = &a;", "int *p = &a;", "int (*p)[3] = &a; *p = 1;"]) {
    assert.equal((await compile(`int main(void){int a[3]; ${body} return 0;}`)).ok, false, body);
  }
});

test("C1 orders compatible object pointers and subtracts in signed elements", async () => {
  const source = `struct Triple { char a,b,c; };
int main(void) {
  struct Triple a[4]; struct Triple *p = a, *q = a + 4;
  print_int(q - p); print_int(p - q);
  print_int(p < q && q > p && p <= p && q >= p);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "4-41");
  for (const expression of ["p - q", "p < q"]) {
    assert.equal((await compile(`int main(void){int *p=0; short *q=0; return ${expression};}`)).ok, false);
    assert.equal((await compile(`int main(void){void *p=0,*q=0; return ${expression};}`)).ok, false);
  }
});

test("C1 arrays of function pointers support static and automatic tables and checked calls", async () => {
  const source = `
int add(int x){return x + 10;} int sub(int x){return x - 3;}
int (*table[])(int) = {add, &sub};
struct Dispatch { int (*entries[2])(int); };
int main(void) {
  int (*local[2])(int) = {sub, add};
  struct Dispatch d = {{sub,add}};
  print_int((*table)(local[1](2)) + d.entries[0](table[1](10)));
  return 0;
}`;
  assert.equal(await runC(source, { delayedBranching: true, expectNormalExit: true }), "26");
  assert.equal((await compile("int f(int x){return x;} int main(void){int (*a[2])(void)={f}; return 0;}")).ok, false);
  assert.equal((await compile("int f(void){return 1;} int main(void){int (*a[1])(void)={f}; return a();}")).ok, false);
});

test("C1 enum definitions can supply a typedef and scoped enumerator values", async () => {
  const source = `
typedef enum { RED, GREEN, BLUE } Color;
typedef enum Step { START = 3, END = START + 2 } Step;
enum Step last = END;
int main(void) {
  Color c = BLUE;
  { enum Local { BLUE = 9 }; print_int(BLUE); }
  print_int(c * 10 + last); return 0;
}`;
  assert.equal(await runC(source), "925");
  for (const type of ["enum Missing", "enum Step { REDEFINED }"]) {
    assert.equal((await compile(`enum Step { FIRST }; ${type} x; int main(void) { return 0; }`)).ok, false);
  }
});

test("C1 local record tags support self references, forward declarations and shadowing", async () => {
  const source = `
struct item { char ch; };
int main(void) {
  struct item;
  struct item *head;
  struct item { int value; struct item *next; } tail = { 12, 0 };
  struct item first = { 30, &tail };
  head = &first;
  { union item { int data; }; union item inner = { 5 }; print_int(inner.data); }
  print_int(head->value + head->next->value); return 0;
}`;
  assert.equal(await runC(source), "542");
  const escaped = await compile("void f(void) { struct Hidden { int x; }; } int main(void) { struct Hidden x; return 0; }");
  assert.equal(escaped.ok, false);
  assert.equal(await runC("struct T { char a; }; struct t { int b; }; int main(void) { print_int(sizeof(struct T) + sizeof(struct t)); return 0; }"), "5");
});

test("C1 bit-fields pack and update o32 storage across aggregate initializers", async () => {
  const source = `
struct bits { unsigned a:3, b:5; char marker; signed c:9; unsigned :0; unsigned tail:32; };
union overlay { struct bits fields; unsigned words[2]; };
union overlay global = { .fields = { .a=7, .b=19, .marker=18, .c=-3, .tail=305419896 } };
int three(void) { return 3; }
int main(void) {
  struct bits local = { .a=5, .b=17, .c=-4 };
  print_int(local.a * 10 + local.b == 67);
  print_int(global.words[0] == 0x01fd129fu && global.words[1] == 0x12345678u);
  print_int((local.c += three()) == -1 && (local.c = 511) == -1);
  print_int((local.a = 15) == 7 && ++local.a == 0 && local.b++ == 17 && local.b == 18);
  print_int(sizeof(struct bits) == 8 && local.marker == 0 && local.tail == 0);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "11111");
  const boundaries = `
struct gap { char first; unsigned :0; char last; };
struct unnamed { char first; unsigned :4; char last; };
struct crossing { char first; unsigned a:24, b:11, c:20, d:2; };
struct mixed { bool a:1, b:1; unsigned c:8; char tail; };
union image { struct mixed data; unsigned word; };
int main(void) {
  struct crossing s = { 13, 0x1357abu, 0x35fu, 0xabcdeu, 3 };
  union image img = { .data = { true, false, 255, 6 } };
  print_int(sizeof(struct gap) == 5 && sizeof(struct unnamed) == 3);
  print_int(sizeof(s) == 12 && s.a == 0x1357abu && s.b == 0x35fu && s.c == 0xabcdeu && s.d == 3);
  print_int(img.word == 0x000603fdu && img.data.a && !img.data.b);
  return 0;
}`;
  assert.equal(await runC(boundaries), "111");
  for (const [member, expr, error] of [
    ["int a:0", "0", /width/i], ["unsigned a:33", "0", /width/i],
    ["int *a:2", "0", /base type/i], ["int a:2", "sizeof(s.a)", /sizeof.*bit-field/i],
    ["int a:2", "&s.a != 0", /address.*bit-field/i]
  ]) {
    const result = await compile(`struct B { ${member}; }; int main(void) { struct B s; return ${expr}; }`);
    assert.equal(result.ok, false);
    assert.match(JSON.stringify(result.errors), error);
  }
  assert.equal((await compile("struct B { int a:2; }; int main() { return 0; }", { subset: "C0-S4" })).ok, false);
});

test("block-scope static objects persist across calls and recursion and respect lexical shadowing", async () => {
  const source = `
int counter = 90;
int next(int depth) {
  static int counter;
  static int *p = &counter;
  static int values[2] = {3, 4};
  ++*p;
  if (depth) return next(depth - 1);
  { static int counter = 10; values[1] += ++counter; }
  return counter + values[1];
}
int other(void) { int static counter = 70; return ++counter; }
int main(void) {
  print_int(next(2)); print_char(' '); print_int(next(0)); print_char(' ');
  print_int(other()); print_char(' '); print_int(counter);
  return 0;
}`;
  const compiled = await compile(source);
  for (const delayedBranching of [false, true]) {
    assert.equal(await runCompiledC(compiled, { delayedBranching, expectNormalExit: true }), "18 31 71 90");
  }
  for (const invalid of [
    "int f(int n){ static int k=n; return k; }",
    "extern int missing; int *p=&missing;",
    "int f(void){ static const int k=9; static int *p=&k; return *p; }",
    "int n; int f(int n){ static int *p=&n; return *p; }",
    "int f(void){ static int k; int k; return k; }",
    "int f(void){ { static int k; } return k; }"
  ]) assert.equal((await compile(invalid + " int main(void){return 0;}")).ok, false, invalid);
  assert.equal(await runC("int main(void){ static const int k=9; static const int *p=&k; print_int(*p); return 0; }"), "9");
  assert.equal(await runC("int main(void){ static int k=sizeof k; static int a[3]; static int size=sizeof a; print_int(k+size); return 0; }"), "16");
  await runC("int f(int flag){ static int a[2],b[3]; static int *p=a; if(flag)p=b; return p[2]; } int main(void){return f(0);}", { haltCode: 5 });
  assert.equal((await compile("int main(){static int a; return a;}", { subset: "C0-S4" })).ok, false);
});

test("stdarg traverses register and stack words with independent cursors and C integer promotions", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const source = `
#include <stdarg.h>
int sum(int n, ...);
int sum(int n, ...) {
  int total = 0;
  va_list ap;
  va_start(ap, n);
  for (int i = 0; i < n; ++i) total += va_arg(ap, int);
  va_end(ap);
  return total;
}
int next(va_list *cursor) { return va_arg(*cursor, int); }
int inspect(int a, int b, int c, ...) {
  va_list ap, copy;
  va_start(ap, c);
  int first = next(&ap);
  va_copy(copy, ap);
  int second = va_arg(ap, int);
  int *ptr = va_arg(ap, int *);
  unsigned large = va_arg(ap, unsigned);
  int copied = next(&copy);
  va_end(copy);
  va_end(ap);
  return first + second + *ptr + copied + (large == 0xFFFFFFFFu) + a + b + c;
}
int beyond(int a, int b, int c, int d, int e, ...) {
  va_list ap;
  va_start(ap, e);
  int value = va_arg(ap, int);
  va_end(ap);
  return e * 10 + value;
}
int main(void) {
  int x = 25;
  signed char small = -5;
  unsigned short wide = 60000;
  print_int(sum(0)); print_char(' '); print_int(sum(4, 1, 2, 3, 4));
  print_char(' '); print_int(sum(4, small, wide, true, (unsigned char)250));
  print_char(' '); print_int(inspect(1, 2, 3, sum(2, 3, 4), 10, &x, 0xFFFFFFFFu));
  print_char(' '); print_int(beyond(1, 2, 3, 4, 5, 6));
  return 0;
}`;
  const compiled = await compile(source, { useLibrarySources: { stdarg } });
  for (const delayedBranching of [false, true]) {
    assert.equal(await runCompiledC(compiled, { delayedBranching, expectNormalExit: true }), "0 10 60246 59 56");
  }
});

test("C1 passes and returns independent records across the o32 register boundary", async () => {
  const source = `
struct Point { int x, y; };
struct Bytes { unsigned char a, b, c; };
union Number { int i; unsigned char bytes[4]; };
//@ensures contract_result().x == contract_old(p).x + a + c;
struct Point move(int a, int b, struct Point p, int c) {
  p.x += a + c; p.y += b;
  return p;
}
struct Point again(struct Point p, int n) {
  if (n == 0) return p;
  return again(move(1, 2, p, 3), n - 1);
}
int packed(struct Bytes p, struct Bytes q, union Number n) {
  p.b = 15; n.i = n.i + 1;
  return p.a + p.b + q.c + n.i;
}
int main(void) {
  struct Point p = {30, 4};
  struct Point (*cb)(int, int, struct Point, int) = move;
  struct Point q = cb(2, 1, p, 6);
  struct Bytes arr[2] = {{1, 2, 3}, {4, 5, 6}};
  union Number n = {20};
  print_int(p.x); print_char(' '); print_int(q.x + q.y); print_char(' ');
  print_int(again(p, 2).y); print_char(' '); print_int(packed(arr[1], arr[0], n)); print_char(' ');
  print_int(n.i + arr[1].b);
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "30 43 8 43 25");
  }
  assert.equal((await compile(source.replace("print_int(p.x)", "again(p, 2).x = 9; print_int(p.x)"))).ok, false);
});

test("C1 record callers and callees interoperate with hand-written o32 assembly", async () => {
  const compiled = await compile(`
struct Point { int x, y; };
typedef struct Point Point;
Point bridge(int a, int b, Point p, int c) { p.x += a + c; p.y += b; return p; }
int main(void) {
  Point p = {30,4};
  Point r = bridge(2,1,p,6);
  print_int(r.x); print_char(' '); print_int(r.y); return 0;
}`);
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));
  const start = compiled.asm.indexOf("\nbridge:");
  assert.ok(start > 0);
  const callee = `
bridge:
  andi $t0, $sp, 7
  addu $t0, $t0, $a1
  addu $t0, $t0, $a3
  lw $t1, 20($sp)
  addu $t0, $t0, $t1
  sw $t0, 0($a0)
  lw $t1, 16($sp)
  addu $t1, $t1, $a2
  sw $t1, 4($a0)
  move $v0, $a0
  jr $ra
  nop
`;
  const caller = `.text
.globl main
main:
  li $t0, -8
  and $sp, $sp, $t0
  addiu $sp, $sp, -32
  addiu $a0, $sp, 24
  li $a1, 2
  li $a2, 1
  li $a3, 30
  li $t0, 4
  sw $t0, 16($sp)
  li $t0, 6
  sw $t0, 20($sp)
  jal bridge
  nop
  move $t1, $v0
  lw $a0, 0($t1)
  li $v0, 1
  syscall
  li $a0, 32
  li $v0, 11
  syscall
  lw $a0, 4($t1)
  li $v0, 1
  syscall
  li $v0, 10
  syscall
`;
  for (const asm of [compiled.asm.slice(0, start) + callee, caller + compiled.asm.slice(start)]) {
    assert.equal(await runCompiledC({ ...compiled, asm }, { delayedBranching: true, expectNormalExit: true }), "38 5");
  }
});

test("C1 variadic records occupy consecutive o32 words after the hidden result pointer", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const source = `
#include <stdarg.h>
struct Pair { int x, y; };
struct Pair sum(int x, struct Pair last, ...) {
  va_list ap;
  va_start(ap, last);
  struct Pair extra = va_arg(ap, struct Pair);
  last.x += extra.y + x;
  last.y += extra.x + va_arg(ap, int);
  va_end(ap);
  return last;
}
int main(void) {
  struct Pair a = {1, 2}, b = {7, 5};
  struct Pair r = sum(10, a, b, 20);
  print_int(r.x); print_char(' '); print_int(r.y);
  return 0;
}`;
  const compiled = await compile(source, { useLibrarySources: { stdarg } });
  for (const delayedBranching of [false, true]) {
    assert.equal(await runCompiledC(compiled, { delayedBranching, expectNormalExit: true }), "16 29");
  }
});

test("stdarg diagnoses invalid cursors, unpromoted types and invalid va_start contexts", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const sources = [
    ["int f(int n) { va_list ap; va_start(ap,n); return 0; }", /final named parameter/],
    ["int f(int n,int m,...) { va_list ap; va_start(ap,n); return 0; }", /final named parameter/],
    ["int f(short n,...) { va_list ap; va_start(ap,n); return 0; }", /promotion/],
    ["int f(int n,...) { va_list ap; va_start(ap,n); return va_arg(ap,unsigned short); }", /promoted/],
    ["int f(int n,...) { va_end(n); return 0; }", /modifiable va_list/],
    ["int f(int n,...) { va_list ap; va_copy(ap,n); return 0; }", /va_list source/]
  ];
  for (const [fn, diagnostic] of sources) {
    const result = await compile("#include <stdarg.h>\n" + fn + "\nint main(void){return 0;}", { useLibrarySources: { stdarg } });
    assert.equal(result.ok, false, fn);
    assert.ok(result.errors.some(e => diagnostic.test(e.message)), JSON.stringify(result.errors));
  }
});

test("a single zero initializer reaches the first scalar of nested arrays and records", async () => {
  const source = `
struct Prefix { short values[2]; };
struct Packet { struct Prefix prefix[3]; char tail; };
struct Packet globals[2] = {0};
int main(void) {
  struct Packet local = {0};
  local.tail = 9;
  print_int(local.prefix[0].values[0] + local.prefix[2].values[1] + globals[1].tail + local.tail);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "9");
  assert.equal(await runC(source.replace("local = {0}", "local = {7}"), { expectNormalExit: true }), "16");
  assert.equal((await compile(source.replace("local = {0}", "local = 0"))).ok, false);
});

test("C1 array members preserve bounds through indexing, array parameters and pointer decay", async () => {
  const header = "struct Pair { char x; char y; }; struct Row { char tag; struct Pair pairs[2]; short nums[2][3]; };";
  const source = header + `
int pick(short a[][3]) { return a[1][2]; }
int main(void) {
  struct Row row = {0};
  struct Pair *pairs = row.pairs;
  row.nums[1][2] = 300;
  pairs[1].y = 5;
  print_int(pick(row.nums) + pairs[1].y);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "305");
  await runC(source.replace("pairs[1].y = 5", "pairs[2].y = 5"), { haltCode: 5 });
  for (const body of [
    "struct Row r; r.nums = 0;",
    "struct Row r; ++r.pairs;",
    "const struct Row r = {0}; r.pairs[0].y = 1;",
    "struct Row r; short *p = &r.nums;"
  ]) assert.equal((await compile(header + " int main(void) { " + body + " return 0; }")).ok, false, body);
});

test("C1 file storage resolves declarations to a single definition and preserves volatile reads", async () => {
  const source = `
static int count = 5;
extern int count;
extern int unused;
extern int values[];
static inline int twice(int x) { return x * 2; }
volatile int port;
int values[2] = {7, 10};
int tentative;
int tentative;
int main(void) {
  volatile int local = count;
  port = local;
  tentative = twice(port);
  port = values[0];
  print_int(count + values[1] + tentative);
  print_char(' '); print_int((volatile int)port + (int)sizeof(unused));
  print_char(' '); print_int(sizeof(const volatile short));
  return 0;
}`;
  const result = await compile(source);
  assert.equal(await runCompiledC(result, { expectNormalExit: true }), "25 11 2");
  assert.doesNotMatch(result.asm, /^unused:/m);
  assert.equal((result.asm.match(/^count:/gm) || []).length, 1);
  assert.equal((await compile(source, { subset: "C0-S4" })).ok, false);
  for (const [declaration, expression, diagnostic] of [
    ["extern int missing;", "missing", /no definition/],
    ["extern int a[];", "sizeof(a)", /complete array/],
    ["extern int a; static int a;", "0", /Conflicting declarations/],
    ["extern int a; unsigned a;", "0", /Conflicting declarations/],
    ["extern int f(void); static int f(void) { return 1; }", "0", /Conflicting linkage/],
    ["inline int x;", "0", /requires a function/],
    ["const volatile int port = 1; int a = port;", "0", /previous 'const' globals/]
  ]) {
    const invalid = await compile(declaration + " int main(void) { return " + expression + "; }");
    assert.equal(invalid.ok, false, declaration);
    assert.ok(invalid.errors.some(error => diagnostic.test(error.message)), JSON.stringify(invalid.errors));
  }
});

test("C1 array designators reset the cursor, infer extents, replace subarrays and zero-fill gaps", async () => {
  const source = `
enum { K = 2 };
int sparse[] = { [K + 1] = 7, 8, [1] = 3, [3] = 9 };
int main(void) {
  int rows[][3] = { [1] = { 1, 2 }, [0] = { 4 }, [1] = { [2] = 5 } };
  print_int(sizeof(sparse)); print_char(' '); print_int(sparse[0] + sparse[1] + sparse[3] + sparse[4]);
  print_char(' '); print_int(sizeof(rows)); print_char(' '); print_int(rows[0][0] + rows[1][0] + rows[1][1] + rows[1][2]);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "20 20 24 9");
  for (const init of ["[2] = 4", "[-1] = 4", ".x = 4", "[i] = 4", "[0] = missing, [0] = 4"]) {
    assert.equal((await compile(`int main(void){int i=0; int a[2]={${init}}; return 0;}`)).ok, false, init);
  }
  assert.equal((await compile("int a[] = {[1000000000] = 1}; int main(void){return 0;}")).ok, false);
  assert.equal((await compile(source, { subset: "C0-S4" })).ok, false);
});

test("the shipped stdarg header exports its four macros and respects quoted project headers", async () => {
  const manifest = JSON.parse(await readFile(new URL("../libs/manifest.json", import.meta.url), "utf8"));
  const file = manifest.libraries.find(library => library.name === "stdarg");
  assert.equal(file?.path, "stdarg.h");
  const source = await readFile(new URL("../libs/" + file.path, import.meta.url), "utf8");
  const useLibrarySources = { stdarg: { source, sourceName: "<libs/stdarg.h>" } };
  const program = `#include "stdarg.h"
#include <stdarg.h>
#if !defined(va_start) || !defined(va_arg) || !defined(va_copy) || !defined(va_end)
#error incomplete stdarg header
#endif
int main(void) { va_list cursor; print_int(sizeof(cursor)); return 0; }`;
  assert.equal(await runCompiledC(await compile(program, { useLibrarySources })), "4");
  for (const directive of ['#include "stdarg.h"', "#include <stdarg.h>", "#use <stdarg>"]) {
    const invalid = await compile(directive + "\nint main(void){return 0;}", { useLibrarySources, subset: "C0-S4" });
    assert.equal(invalid.ok, false);
    assert.match(invalid.errors[0].message, /requires the C1-NATIVE profile/);
  }
  const custom = compiler.compile('#include "stdarg.h"\nint main(void){print_int(CUSTOM);return 0;}', {
    subset: "C1-NATIVE", useLibrarySources, includeResolver: lookup =>
      lookup.kind === "file" ? { sourceName: "project/stdarg.h", source: "#define CUSTOM 23" } : null
  });
  assert.equal(await runCompiledC(custom), "23");
});

test("C1 variadic declarations and callback types require a terminal ellipsis after a fixed parameter", async () => {
  const source = `
typedef int (*Log)(int, ...);
int first(int, ...);
int first(int value, ...) { return value; }
int relay(int (*log)(int, ...)) { return log(7, 31, 12); }
int main(void) { Log log = first; print_int(relay(log)); return 0; }`;
  assert.equal(await runC(source, { expectNormalExit: true }), "7");
  assert.equal((await compile(source, { subset: "C0-S4" })).ok, false);
  for (const params of ["...", "void, ...", "void value, ...", "int value ...", "int value, ..., int x", "int value,"]) {
    const result = await compile(`int invalid(${params}); int main(void) { return 0; }`);
    assert.equal(result.ok, false, params);
    assert.equal(result.failureStage, "syntax", params);
  }
  for (const replacement of [
    source.replace("int first(int, ...);", "int first(int);"),
    source.replace("typedef int (*Log)(int, ...);", "typedef int (*Log)(int);")
  ]) {
    assert.equal((await compile(replacement)).ok, false);
  }
});

test("C1 lays out constant global records at byte offsets and uses the exact array stride", async () => {
  const source = `
struct Triple { unsigned char a; unsigned char b; unsigned char c; };
struct Row { unsigned char tag; short value; unsigned char tail; };
struct Triple triples[] = { [2] = { .c = 33, .a = 31 }, [0] = { 1, 2, 3 } };
struct Row grid[2][2] = { [1] = { [0] = { .value = -320, .tail = 17 } } };
struct Triple direct = { .b = 42 };
int sentinel = 123456;
int main(void) {
  struct Triple *p = &direct;
  print_int(sizeof(triples)); print_char(' '); print_int(triples[1].a);
  print_char(' '); print_int(triples[2].a + triples[2].b + triples[2].c);
  print_char(' '); print_int(sizeof(grid)); print_char(' '); print_int(grid[1][0].value + grid[1][0].tail);
  direct = triples[0]; p->b += 42; print_char(' '); print_int(direct.b);
  print_char(' '); print_int(sentinel); return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "9 0 64 24 -303 44 123456");
  for (const source of [
    "struct Pair {int x;}; struct Pair objects[1]={{.missing=1}};",
    "struct Pair {int x;}; struct Pair objects[1]={{1},{2}};",
    "struct Pair {int x;}; int value(void){return 7;} struct Pair object={value()};",
    "struct Pair {int x;}; struct Pair object={\"value\"};"
  ]) assert.equal((await compile(source + " int main(void){return 0;}")).ok, false, source);
  assert.equal((await compile("struct P {int x;}; struct P p; int main(){return 0;}", { subset: "C0-S4" })).ok, false);
});

test("global record initializers select union members and default omitted strings", async () => {
  const source = `
struct Phrase { char c; string text; };
union Data { int bits; struct Phrase phrase; };
struct Phrase phrases[3] = { [2] = { .c = 'x' } };
union Data value = { .phrase = { .text = "copy", .c = '1' } };
union Data selected = { .bits = 42, .phrase = { .c = '2' } };
int main(void) {
  char *a = phrases[0].text; char *b = phrases[2].text; char *c = selected.phrase.text;
  if (a && b && c) print_int(1);
  print_char(value.phrase.c); print_string(value.phrase.text); print_char(selected.phrase.c);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "11copy2");
});

test("large record types retain sizeof while materialized string defaults are bounded", async () => {
  const types = `
struct Huge { string values[100000000]; };
struct Row { string left; string right; };
union Choice { struct Huge huge; int number; };
`;
  const source = types + `
int main(void) {
  print_int(sizeof(struct Huge));
  print_char(' '); print_int(sizeof((struct Huge){ .values = {"first"} }));
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "400000000 400000000");
  const storage = `
struct Strings { char mark; string words[2]; };
struct Strings data[2];
int main(void) {
  struct Strings local[2]; struct Strings *heap = alloc_array(struct Strings, 2);
  char *a = data[1].words[1]; char *b = local[1].words[1]; char *c = heap[1].words[1];
  if (a && b && c && !a[0] && !b[0] && !c[0]) print_int(3);
  return 0;
}`;
  assert.equal(await runC(storage, { expectNormalExit: true }), "3");
  const choice = await compile(types + "union Choice chosen={.number=3}; int main(void){return chosen.number;}");
  assert.equal(choice.ok, true, JSON.stringify(choice.errors));
  for (const [global, local] of [
    ["struct Huge h;", ""], ["struct Row a[40000];", ""], ["struct Row a[40000]={{.left=\"x\"}};", ""],
    ["", "struct Huge h;"], ["", "struct Row a[40000];"], ["", "struct Huge h={.values={\"x\"}};"],
    ["", "struct Huge *p=alloc(struct Huge);"], ["", "struct Huge *p=alloc_array(struct Huge, 2);"]
  ]) {
    const result = await compile(types + global + " int main(void){" + local + " return 0;}");
    assert.equal(result.ok, false, global + local);
    assert.ok(result.errors.some(error => /65536 implicit string defaults/.test(error.message)), JSON.stringify(result.errors));
  }
});

test("C1 packs global boolean scalars and array members without overwriting adjacent storage", async () => {
  const source = `
struct Flags { char name[3]; bool live; unsigned short samples[2]; };
unsigned char guard = 75;
bool toggle;
bool bits[2] = {0, 9};
struct Flags flags[2] = { [1] = { .name = "abc", .samples = { [1] = 512 }, .live = -1 } };
int main(void) {
  bool *p = &toggle;
  *p = 7;
  toggle = 0;
  *p = 1;
  print_int(sizeof(flags)); print_char(' '); print_int(guard); print_char(' ');
  print_int(toggle); print_int(bits[0]); print_int(bits[1]); print_int(flags[1].live);
  print_char(' '); print_char(flags[1].name[2]); print_char(' '); print_int(flags[1].samples[1]);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "16 75 1011 c 512");
});

test("C1 variadic caller and callee interoperate with hand-written o32 assembly", async () => {
  const stdarg = await readFile(new URL("../libs/stdarg.h", import.meta.url), "utf8");
  const result = await compile(`
#include <stdarg.h>
int digits(int n, ...) {
  va_list ap; va_start(ap, n);
  int v = 0;
  while (n-- > 0) v = v * 10 + va_arg(ap, int);
  va_end(ap); return v;
}
int peer(int first, ...) { return 0; }
int main(void) {
  print_int(digits(0));
  print_char(' ');
  print_int(peer(1, 2, 3, 4, 5, 6));
  return 0;
}`, { useLibrarySources: { stdarg } });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.match(result.asm, /\bjal peer\b/);
  // Link the C call to a peer that implements the ABI independently.
  // It consumes six arguments, then calls the generated digits() itself.
  const asm = result.asm.replace(/\bjal peer\b/, "jal abi_peer") + `
.text
abi_peer:
  andi $t0, $sp, 7
  bne $t0, $zero, abi_misaligned
  nop
  addu $t1, $a0, $a1
  addu $t1, $t1, $a2
  addu $t1, $t1, $a3
  lw $t0, 16($sp)
  addu $t1, $t1, $t0
  lw $t0, 20($sp)
  addu $t1, $t1, $t0
  addiu $sp, $sp, -32
  sw $t1, 24($sp)
  sw $ra, 28($sp)
  li $a0, 5
  li $a1, 1
  li $a2, 2
  li $a3, 3
  li $t0, 4
  sw $t0, 16($sp)
  li $t0, 5
  sw $t0, 20($sp)
  jal digits
  nop
  lw $t1, 24($sp)
  addu $v0, $v0, $t1
  lw $ra, 28($sp)
  addiu $sp, $sp, 32
  jr $ra
  nop
abi_misaligned:
  li $v0, -1
  jr $ra
  nop
`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runCompiledC({ ...result, asm }, { delayedBranching, expectNormalExit: true }), "0 12366");
  }
});

test("global scalar and array initializers apply the same rules to char and its aliases", async () => {
  const source = `
typedef char Byte;
typedef Byte Glyph;
Glyph first = 65;
Glyph rest[2] = {66, 'C'};
int main(void) {
  print_char(first);
  print_char(rest[0]);
  print_char(rest[1]);
  return 0;
}`;
  for (const subset of ["C0-S4", "C1-NATIVE"]) {
    assert.equal(await runC(source, { subset }), "ABC");
    assert.equal((await compile(source.replace("first = 65", 'first = "A"'), { subset })).ok, false);
    assert.equal((await compile(source.replace("{66, 'C'}", '{66, "C"}'), { subset })).ok, false);
  }
  assert.equal((await compile(source, { subset: "C0-S3" })).ok, false);
});

test("Mini-C compound char assignments narrow the result before storing and returning it", async () => {
  const output = await runC(`
typedef char Byte;
char global = (char)255;
int one(void) { return 1; }
int main(void) {
  Byte local = (char)0;
  char values[1];
  values[0] = (char)255;
  print_int((int)(global += 1)); print_char(' ');
  print_int((int)(local -= 1)); print_char(' ');
  print_int((int)(values[0] += 1)); print_char(' ');
  print_int((int)(global -= one())); print_char(' ');
  print_int((int)global); print_char(' ');
  print_int((int)local); print_char(' ');
  print_int((int)values[0]);
  return 0;
}`);
  assert.equal(output, "0 255 0 255 255 255 0");
});

test("Mini-C char updates keep the stored and returned values in byte range", async () => {
  const output = await runC(`
typedef char Byte;
char global = (char)0;
struct Box { char value; };
int main(void) {
  Byte local = (char)255;
  char values[1];
  struct Box boxes[1];
  values[0] = (char)255;
  boxes[0].value = (char)255;
  char *ptr = values;
  print_int((int)++local); print_char(' ');
  print_int((int)local); print_char(' ');
  print_int((int)global--); print_char(' ');
  print_int((int)global); print_char(' ');
  print_int((int)++values[0]); print_char(' ');
  print_int((int)--*ptr); print_char(' ');
  print_int((int)++boxes[0].value);
  return 0;
}`);
  assert.equal(output, "0 0 0 255 0 255 0");
});

async function workspaceCompiler(projectSources, globalLibraries = {}) {
  const miniC = await loadMiniCCompiler();
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-mini-c-workspace.js"]);
  const { buildMiniCOutput } = WebMarsModules.miniCWorkspace.createMiniCWorkspace({
    compiler: { ...miniC, load: async () => miniC },
    async loadText(path) {
      if (path === "./libs/manifest.json") return JSON.stringify(Object.keys(globalLibraries));
      const key = path.slice("./libs/".length);
      if (Object.hasOwn(globalLibraries, key)) return globalLibraries[key];
      throw new Error("Library missing in fixture");
    },
    getProjectFiles: () => Object.entries(projectSources).map(([path, source]) => ({ path, source })),
    getEditorFiles: () => [],
    normalizeProjectPath: path => path,
    translateText: key => key,
    translateDiagnosticMessage: message => message,
    measureCompile: operation => operation(),
    reportOutcome() {}
  });
  return (name, source) => buildMiniCOutput({ name }, source, {});
}

test("native preprocessing expands nested macros and selects conditional groups", async () => {
  const source = [
    "#define MAGIC 42", "#define SQUARE(x) ((x)*(x))", "#define MAX(a,b) ((a)>(b)?(a):(b))",
    "#define BIGGER MAX", "#if 0", '#include "missing.h"', "#if 1/0", "#error ignored", "#endif",
    "#elif defined(MAGIC) && SQUARE(2) == 4 && !MISSING", "#  define ENABLED 1",
    "#else", "#error wrong branch", "#endif", "#ifdef MAGIC", "int main(void) {",
    "  print_int(SQUARE(3) + BIGGER(", "    MAX(4, 2), 7) + MAGIC + ENABLED);",
    "  print_char(' '); print_string(\"MAGIC SQUARE(x)\"); /* MAGIC */", "  return 0;", "}", "#endif"
  ].join("\n");
  assert.equal(await runC(source), "59 MAGIC SQUARE(x)");
});

test("native preprocessing shares macro definitions with local includes and implements undef", async () => {
  const miniC = await loadMiniCCompiler();
  const result = miniC.compile([
    "#define ORIGINAL 6", '#define HEADER "values.h"', "int before = ORIGINAL;", "#include HEADER", "#undef ORIGINAL",
    "#ifndef ORIGINAL", "int main(void) { print_int(SCALE(before)); return 0; }", "#endif"
  ].join("\n"), {
    subset: "C1-NATIVE", sourceName: "main.c",
    includeResolver: () => "#if ORIGINAL == 6\n#define SCALE(n) ((n) * 7)\n#endif"
  });
  assert.equal(await runCompiledC(result), "42");
  const c0 = await compile("#define MAGIC 7\nint main(void){return MAGIC;}", { subset: "C0-S4" });
  assert.equal(c0.ok, false);
  assert.match(c0.warnings[0].message, /unsupported preprocessor directive/i);
});

test("native preprocessing diagnoses malformed or excessive macro expansion at its source", async () => {
  for (const [prefix, message, line] of [
    ["#define F(x) (x)\n\nint n = F(1, 2);", /number of arguments/, 3],
    ["#if 1\nint n = 1;", /expected #endif/, 1],
    ["#if 1\n#else\n#else\n#endif", /after #else/, 3],
    ["#if 1 / 0\n#endif", /integer constant expression/, 1],
    ["#define F(x) ## x", /token pasting/i, 1],
    ["#define F(x) x ##", /token pasting/i, 1],
    ["#define F(x) #y", /macro parameter/, 1],
    ["#define CAT(x,y) x ## y\nint k = CAT(+,*);", /single preprocessing token/, 2]
  ]) {
    const result = await compile(prefix + "\nint main(void){return 0;}");
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, message);
    assert.equal(result.errors[0].context.focusLine, line);
  }
  const self = await compile("#define A B\n#define B A\nint main(void){return A;}");
  assert.equal(self.ok, false);
  assert.match(self.errors[0].message, /unknown identifier.*A/i);
  const chain = Array.from({ length: 20 }, (_, i) => "#define N" + (i + 1) + " N" + i + "+N" + i);
  const result = await compile(["#define N0 1", ...chain, "int main(void){return N20;}"].join("\n"));
  assert.match(result.errors[0].message, /expansion size limit/);
});

test("native macro stringification and pasting preserve spelling and rescan the result", async () => {
  const source = [
    "#define RAW(x) #x", "#define STR(x) RAW(x)", "#define CAT(x,y) x ## y",
    "#define THREE(x,y,z) x ## y ## z", "#define JOIN(x,y) CAT(x,y)", "#define V 4",
    "#define V2 17", "#define add(a,b) ((a)+(b))", "int main(void) {",
    '  print_string(RAW( V /* comment */ + V*2 )); print_char(32); print_string(STR(V));',
    '  print_char(32); print_string(RAW("a\\\\b")); print_char(32);',
    "  print_int(CAT(V,2)); print_char(32); print_int(JOIN(V,2)); print_char(32);",
    "  print_int(THREE(a,,dd)(1,2)); print_int(CAT(,4)); print_int(CAT(2,));",
    "  print_int(4 CAT(,) + 2); return 0; }"
  ].join("\n");
  assert.equal(await runC(source), 'V + V*2 4 "a\\\\b" 17 42 3426');
});

test("native predefined source macros follow invocation sites, includes and physical lines", async () => {
  const miniC = await loadMiniCCompiler();
  const compiled = miniC.compile([
    "#define LINE __LINE__", '#include "h.h"', "#if defined(__FILE__) && LINE == 3 && \\", "__LINE__ == 4",
    "int main(void) { print_string(__FILE__); print_char(32); h(); print_char(32);",
    "  print_int(LINE); print_int(\\", "  __LINE__); return 0; }", "#endif"
  ].join("\n"), {
    subset: "C1-NATIVE", sourceName: "main.c",
    includeResolver: () => ({ sourceName: "h.h", source: "#ifdef __LINE__\nvoid h(void){print_string(__FILE__); print_int(LINE);}\n#endif" })
  });
  assert.equal(await runCompiledC(compiled), "main.c h.h2 67");
  for (const directive of ["#undef __LINE__", "#define __FILE__ 7"]) {
    assert.equal((await compile(directive + "\nint main(void){return 0;}")).ok, false);
  }
});

test("native __func__ is a persistent const char array for each function", async () => {
  const source = [
    "int first(const char *s){return s[0];}",
    "const char *marker(void){return __func__;}",
    'int main(void){ _Static_assert(sizeof(__func__) == 5, "name size"); const char *p = marker(); print_char(p[0]); print_char(p[5]);',
    "  print_int(sizeof(__func__)); print_char(first(__func__)); print_int(__func__[4]); return 0; }"
  ].join("\n");
  assert.equal(await runC(source), "mr5m0");
  assert.match((await compile("int main(void){ __func__[0] = 'X'; return 0; }")).errors[0].message, /const/i);
  assert.equal((await compile("int main(void){ return __func__[0]; }", { subset: "C0-S4" })).ok, false);
});

test("compile failures expose their stage without inspecting diagnostic messages", async () => {
  for (const [source, stage] of [
    ['#include "private.h"\nint main(void){return 0;}', "include"],
    ["int main(void){ @ return 0; }", "lexical"],
    ["int main(void){ return ( ; }", "syntax"]
  ]) {
    const result = await compile(source);
    assert.equal(result.ok, false);
    assert.equal(result.failureStage, stage);
  }
  const missingMain = await compile("int helper(void){return 0;}");
  assert.equal(missingMain.failureStage, "semantic");
  assert.ok(missingMain.errors.some(error => error.code === "MC_MISSING_ENTRY_POINT"));
});

test("an include failure identifies its own file across consecutive compilations", async () => {
  const compiler = await loadMiniCCompiler();
  const directive = '#include "missing.h"';
  const compileMissingHeader = () => compiler.compile(
    `// Main program\r\n${directive}\r\nint main(void) { return 0; }`,
    { sourceName: "application.c" }
  );
  const first = compileMissingHeader();
  assert.equal(compiler.compile("int main(void) { return 73; }", { sourceName: "previous.c" }).ok, true);
  const second = compileMissingHeader();

  assert.equal(second.failureStage, "include");
  assert.equal(second.errors.length, 1);
  assert.deepEqual(second.errors, first.errors);
  const [diagnostic] = second.errors;
  assert.deepEqual([diagnostic.phase, diagnostic.line, diagnostic.column], ["preprocess", 2, 1]);
  assert.equal(diagnostic.context?.sourceName, "application.c");
  assert.equal(diagnostic.context?.focusText, directive);
  assert.match(diagnostic.snippet, /^>2 \| #include "missing\.h"$/m);
});

test("a missing nested include points to the header containing the directive", async () => {
  const compiler = await loadMiniCCompiler();
  const directive = '#include "missing.h"';
  const result = compiler.compile('#include "outer.h"\nint main(void) { return 0; }', {
    sourceName: "program.c",
    includeResolver({ target, fromSourceName }) {
      if (target === "outer.h" && fromSourceName === "program.c") {
        return { sourceName: "include/outer.h", source: '#include "inner.h"' };
      }
      if (target === "inner.h" && fromSourceName === "include/outer.h") {
        return { sourceName: "include/inner.h", source: `// Inner header\n\n${directive}` };
      }
      assert.deepEqual([target, fromSourceName], ["missing.h", "include/inner.h"]);
      assert.equal(compiler.compile("int main(void) { return 59; }", { sourceName: "unrelated.c" }).ok, true);
      return null;
    }
  });

  assert.equal(result.failureStage, "include");
  assert.equal(result.errors.length, 1);
  const [diagnostic] = result.errors;
  assert.deepEqual([diagnostic.phase, diagnostic.line, diagnostic.column], ["preprocess", 3, 1]);
  assert.equal(diagnostic.context?.sourceName, "include/inner.h");
  assert.equal(diagnostic.context?.focusText, directive);
  assert.match(diagnostic.snippet, /^>3 \| #include "missing\.h"$/m);
});

test("quoted includes prefer the containing directory and cannot leave the project", async () => {
  const compileWorkspace = await workspaceCompiler({
    "app/feature/cfg.h": "int answer(void) { return 33; }",
    "app/shared/cfg.h": "int answer(void) { return 22; }",
    "shared/cfg.h": "int answer(void) { return 11; }",
    "cfg.h": "int answer(void) { return 44; }"
  });
  const main = "app/feature/main.c0";
  const body = "\nint main(void) { print_int(answer()); return 0; }";
  const sibling = await compileWorkspace(main, '#include "cfg.h"' + body);
  assert.equal(await runCompiledC(sibling), "33");
  const parent = await compileWorkspace(main, '#include "../shared/cfg.h"' + body);
  assert.equal(await runCompiledC(parent), "22");
  const root = await compileWorkspace(main, '#include "shared/cfg.h"' + body);
  assert.equal(await runCompiledC(root), "11");
  for (const path of ["../../../shared/cfg.h", "./shared/cfg.h"]) {
    const rejected = await compileWorkspace(main, '#include "' + path + '"' + body);
    assert.equal(rejected.ok, false, rejected.log);
    assert.match(rejected.log, /app\/feature\/main\.c0:1:1 Unable to resolve include file/);
  }
});

test("quoted and angle aliases load the same header once and retain its directory", async () => {
  const compileWorkspace = await workspaceCompiler({
    "src/headers/outer.h": '#include "inner.h"',
    "src/headers/inner.h": "int answer(void) { return 42; }",
    "inner.h": "int answer(void) { return 11; }"
  });
  const angle = '#include <outer.h>';
  const quoted = '#use "headers/outer.h"';
  const main = "\nint main(void) { print_int(answer()); return 0; }";
  for (const pair of [[angle, quoted], [quoted, angle]]) {
    const result = await compileWorkspace("src/main.c0", pair.join("\n") + main);
    assert.equal(await runCompiledC(result), "42");
  }
});

test("angle includes use the requested project extension and reject ambiguous names", async () => {
  const body = "\nint main(void) { print_int(answer()); return 0; }";
  const fileA = ["a/constants.h", "int answer(void) { return 11; }"];
  const fileB = ["b/constants.h", "int answer(void) { return 22; }"];
  const sourceFile = ["a/constants.c0", "int answer(void) { return 33; }"];
  const compileExact = await workspaceCompiler(Object.fromEntries([fileA, sourceFile]));
  for (const name of ["constants.h", "a/constants.h"]) {
    const result = await compileExact("main.c0", "#include <" + name + ">" + body);
    assert.equal(await runCompiledC(result), "11");
  }
  const prefixed = await workspaceCompiler({ "src/a/constants.h": fileA[1] });
  assert.equal(await runCompiledC(await prefixed("main.c0", "#include <a/constants.h>" + body)), "11");
  const invalidExtension = await compileExact("main.c0", "#include <a/constants.h0>" + body);
  assert.equal(invalidExtension.ok, false, invalidExtension.log);
  for (const files of [[fileA, fileB], [fileB, fileA]]) {
    const compileWorkspace = await workspaceCompiler(Object.fromEntries(files));
    const result = await compileWorkspace("main.c0", "#include <constants.h>" + body);
    assert.equal(result.ok, false, result.log);
    assert.match(result.log, /a\/constants\.h, b\/constants\.h/);
  }
  const compileGlobal = await workspaceCompiler(Object.fromEntries([fileA, fileB]), {
    "constants.h": "int answer(void) { return 42; }",
    "constants.c0": "int answer(void) { return 56; }"
  });
  assert.equal(await runCompiledC(await compileGlobal("main.c0", "#include <constants.h>" + body)), "42");
});

test("include resolver callbacks retain normalized targets for explicit dot paths", async () => {
  const miniC = await loadMiniCCompiler();
  const result = miniC.compile('#include "./answer.h"\nint main(void) { print_int(answer()); return 0; }', {
    sourceName: "src/main.c0",
    includeResolver({ target, relativeTarget }) {
      assert.equal(target, "answer.h");
      assert.equal(relativeTarget, "./answer.h");
      return target === "answer.h" ? { sourceName: "src/answer.h", source: "int answer(void) { return 42; }" } : null;
    }
  });
  assert.equal(await runCompiledC(result), "42");
});

test("shipped library includes can find quoted siblings without selecting project files", async () => {
  const compileWorkspace = await workspaceCompiler(
    { "compat/inner.h": "int answer(void) { return 11; }" },
    {
      "compat/outer.h": '#include "inner.h"',
      "compat/inner.h": "int answer(void) { return 42; }"
    }
  );
  const result = await compileWorkspace("main.c0", "#include <outer.h>\nint main(void) { print_int(answer()); return 0; }");
  assert.equal(await runCompiledC(result), "42");
});

test("global libraries can load an ordinary quoted project-root configuration as a fallback", async () => {
  const compileWorkspace = await workspaceCompiler({
    "cfg.h": "int answer(void) { return 42; }",
    "escape.h": "int escaped(void) { return 1; }"
  }, {
    "config/uses_config.h": '#include "cfg.h"',
    "config/uses_escape.h": '#include "../../escape.h"',
    "config/uses_explicit.h": '#include "./cfg.h"'
  });
  const output = await compileWorkspace("src/main.c0", "#include <uses_config.h>\nint main(void) { print_int(answer()); return 0; }");
  assert.equal(await runCompiledC(output), "42");
  for (const name of ["uses_escape.h", "uses_explicit.h"]) {
    const unavailable = await compileWorkspace("src/main.c0", "#include <" + name + ">\nint main(void) { return 0; }");
    assert.equal(unavailable.ok, false, unavailable.log);
    assert.match(unavailable.log, /Unable to resolve include file/);
  }
});

test("block comments hide include directives and preserve trailing comment boundaries", async () => {
  const compiler = await loadMiniCCompiler();
  const targets = [];
  const result = compiler.compile([
    "/* Opening comment",
    "/* Nested comment */",
    '#include "never.h"',
    '*/ #include "visible.h" /* Opening a second comment',
    '#use "also-never.h"',
    "*/",
    'int main(void) { print_string("/* // */"); print_int(answer()); return 0; }'
  ].join("\n"), {
    sourceName: "test.c0",
    includeResolver({ target }) {
      targets.push(target);
      return target === "visible.h" ? "int answer(void) { return 42; }" : null;
    }
  });
  assert.deepEqual(targets, ["visible.h"]);
  assert.equal(await runCompiledC(result), "/* // */42");
});

test("function contracts survive intervening comments and a multiline function header", async () => {
  for (const afterContract of [
    "/* () {} */\nint main(void)\n",
    "int main(\nvoid\n)\n/* function body */\n"
  ]) {
    const body = afterContract + "{ print_int(42); return 0; }";
    const rejects = await compile("/* { */\n//@requires false;\n" + body);
    assert.equal(rejects.warnings.length, 0);
    assert.equal(await runCompiledC(rejects), "");
    const accepts = await compile("//@requires true;\n" + body);
    assert.equal(await runCompiledC(accepts), "42");
  }
});

test("an intervening top-level declaration closes a pending definition contract", async () => {
  for (const declaration of [
    "int other(int input);",
    "int value = 1;",
    "struct sample { int value; };",
    "typedef int value_t;"
  ]) {
    const compiled = await compile(`//@requires missing >= 0;
${declaration}
int main(void) { print_int(42); return 0; }`);
    assert.equal(await runCompiledC(compiled), "42");
    assert.equal(compiled.warnings.length, 1);
    const [warning] = compiled.warnings;
    assert.match(warning.message, /Dangling function contract annotation/);
    assert.deepEqual([warning.context?.sourceName, warning.line, warning.column], ["regression.c", 1, 4]);
  }

  const rejected = await compile("int main(void)\n//@requires false;\n{ print_int(42); return 0; }");
  assert.equal(rejected.warnings.length, 0);
  assert.equal(await runCompiledC(rejected), "");
});

test("function references to a prototype without a definition report the original use", async () => {
  for (const statement of ["return missing(7);", "callback ref = &missing; return 0;"]) {
    const header = "int missing(int value);\ntypedef int (*callback)(int value);\n"
      + `int main(void) { ${statement} }`;
    const compileWorkspace = await workspaceCompiler({ "headers/entry.h": header });
    const compiled = await compileWorkspace("src/main.c0", "#include <entry.h>");
    assert.equal(compiled.ok, false);
    const [diagnostic] = compiled.errors;
    const column = header.split("\n")[2].indexOf("missing") + 1;
    assert.deepEqual(
      [diagnostic.code, diagnostic.phase, diagnostic.context?.sourceName, diagnostic.line, diagnostic.column],
      ["MC_FUNCTION_NOT_DEFINED", "semantic", "headers/entry.h", 3, column]
    );
  }
  assert.equal(await runC(`
int missing(int value);
int helper(int value);
int main(void) { print_int(sizeof(missing(7)) + helper(38)); return 0; }
int helper(int value) { return value; }
`), "42");
});

test("C1-native adjusts function declarators and explicit callback pointers to the same parameter", async () => {
  const source = `
typedef int Operation(int, int);
typedef int (*Callback)(int, int);
int leaf(int v) { return v + 1; }
int add(int a, int b) { return leaf(a + b); }
int cb(int a, int b) { return -10; }
int apply(int (*)(int, int), int);
int apply(Operation *, int);
int apply(int cb(int, int), int v) { return cb(v, 4); }
void printValue(int v) { print_int(v); }
void show(void sink(int), Callback op);
void show(void (*sink)(int), int (* const op)(int, int)) { sink((*op)(8, 5)); }
int main(void) {
  print_int(apply(add, 3)); print_char(' '); show(printValue, &add);
  return 0;
}`;
  assert.equal(await runC(source), "8 14");
});

test("C1-native invokes and reassigns explicitly declared function pointer objects", async () => {
  const source = `
typedef int Word;
int sum(int a, int b) { return a+b; }
int product(int a, int b) { return a*b; }
int (*global_op)(Word, Word) = &sum, counter, (* const initial)(int, int) = sum;
int apply(int (*op)(int, int), int a, int b) { return op(a,b); }
void show(int n) { print_int(n); }
int main(void) {
  int (*f)(int, int) = sum;
  int r = f(2, 3);
  f = product;
  r += apply(f, 3, 4);
  void (*sink)(int) = show;
  sink(r);
  int i = 1, (*next)(int, int) = global_op;
  { int (*global_op)(int, int) = product; counter = global_op(4, 5); }
  global_op = product;
  print_char(' '); sink(counter + next(i, 2) + initial(2, 3) + global_op(2, 5));
  for (int (*step)(int,int) = sum; i < 3; i = step(i, 1)) {}
  print_char(' '); sink(i);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "17 38 3");
  const retained = "int leaf(int n){return n+1;} int (*f)(int) = leaf; int main(void){return 0;}";
  assert.equal(await runC(retained, { expectNormalExit: true }), "");
});

test("explicit callback objects enforce the target signature, ABI and profile", async () => {
  const prefix = "int inc(int n){return n+1;} ";
  for (const body of [
    "int (*f)(char) = inc; return 0;",
    "int (* const f)(int) = inc; f = inc; return 0;",
    "int (*f)(int) = inc; return f(1,2);"
  ]) {
    assert.equal((await compile(prefix + "int main(void){" + body + "}")).failureStage, "semantic", body);
  }
  for (const [source, error] of [
    ["int (*f)(char) = inc;", /incompatible|Cannot initialize/],
    ["int read1(int xs[]){return xs[0];} int (*f)(int *) = read1;", /explicit pointer parameter/],
    ["int missing(int); int (*f)(int) = &missing;", /Missing definition/]
  ]) {
    const compiled = await compile(prefix + source + " int main(void){return 0;}");
    assert.equal(compiled.failureStage, "semantic", source);
    assert.match(compiled.errors.map(e => e.message).join(" "), error);
  }
  for (const source of ["int (*f)(int); int main(void){return 0;}", "int main(void){int (*f)(int);return 0;}"]) {
    assert.equal((await compile(source, { subset: "C0-S4" })).failureStage, "syntax");
  }
  assert.equal((await compile("int (*f)(int)[2]; int main(void){return 0;}")).failureStage, "syntax");
});

test("C1-native preserves nested callback signatures and resolves typedefs inside them", async () => {
  const source = `
typedef int Word;
typedef int (*Pair)(Word, Word);
int sum(int x, int y) { return x + y; }
int apply(Pair op, Word x) { return op(x, 5); }
int use(int (int (*)(int, int), int));
int use(int (*gate)(int op(Word, Word), int)) { return gate(sum, 7); }
int main(void) { print_int(use(apply)); return 0; }`;
  assert.equal(await runC(source), "12");
  const incompatible = await compile(source.replace("int sum(int x, int y)", "int sum(int x, char y)"));
  assert.equal(incompatible.failureStage, "semantic");
});

test("C1-native validates callback signatures, parameter names and declarator depth", async () => {
  for (const source of [
    "int f(int (*)(int)){return 0;}",
    "int f(int cb(void x)){return 0;}",
    "int f(int cb(int)[2]){return 0;}",
    "int f(int (*)(int)); int f(int cb(char)){return 0;}",
    "int f(int (* const cb)(int)){cb=NULL;return 0;}"
  ]) {
    assert.equal((await compile(source + " int main(void){return 0;}")).ok, false, source);
  }
  const deeplyNested = "int (*f)(".repeat(160) + "int" + ")".repeat(160);
  const invalid = await compile("int outer(" + deeplyNested + "); int main(void){return 0;}");
  assert.match(invalid.errors.map(e => e.message).join(" "), /Maximum parser nesting depth/);
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const cb of ["int cb(int)", "int (*cb)(int)"]) {
      const compiled = await compile("int f(" + cb + "){return 0;} int main(void){return 0;}", { subset });
      assert.equal(compiled.failureStage, "syntax", subset + ": " + cb);
    }
  }
});

test("callback target checks protect the hidden bound of a webMARS array parameter", async () => {
  const prefix = "typedef int (*Op)(int); int bounded(int xs[]){return xs[0];} int take(Op cb){return cb(1);} ";
  for (const body of ["Op cb = &bounded; return cb(1);", "return take(bounded);"]) {
    const compiled = await compile(prefix + "int main(void){" + body + "}");
    assert.equal(compiled.failureStage, "semantic");
    assert.match(compiled.errors.map(e => e.message).join(" "), /explicit pointer parameter/);
  }
  assert.equal(await runC(`
int first(int *xs) { return xs[0]; }
int readWith(int (*)(int[]), int *);
int readWith(int (*f)(int *), int *p) { return f(p); }
int main(void) { int n = 23; print_int(readWith(first, &n)); return 0; }`), "23");
});

test("C1-native supports unnamed scalar and pointer parameters in prototypes", async () => {
  assert.equal(await runC(`
int combine(int, int *right, int);
int main(void) {
  int value = 4;
  print_int(combine(3, &value, 2));
  return 0;
}
int combine(int left, int *right, int scale) {
  return (left + *right) * scale;
}
`), "14");
});

test("C1-native supports unnamed parameters in function typedefs", async () => {
  assert.equal(await runC(`
typedef int operation(int, int *);
typedef int (*Callback)(int, int *);
int combine(int left, int *right) {
  return left * *right;
}
int main(void) {
  int value = 7;
  operation *op = &combine;
  Callback cb = &combine;
  print_int(op(3, &value) + cb(4, &value));
  return 0;
}
`), "49");
});

test("C1-native mixed-case function typedefs produce callable pointers in each declarator", async () => {
  assert.equal(await runC(`
typedef int Operation(int, int *);
int combine(int left, int *right) { return left + *right; }
int difference(int left, int *right) { return left - *right; }
int main(void) {
  int value = 7;
  Operation *op = &combine, *other = &difference;
  print_int(op(3, &value)); print_char(' ');
  print_int(other(10, &value));
  return 0;
}
`), "10 3");
});

test("definitions still require named parameters and C0 prototype grammar is unchanged", async () => {
  for (const header of ["int helper(int)", "int helper(int *value, int *)"]) {
    const result = await compile(`${header} { return 0; } int main(void) { return 0; }`);
    assert.equal(result.ok, false, header);
  }
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const result = await compile("int helper(int); int main(void) { return 0; }", { subset });
    assert.equal(result.failureStage, "syntax", subset);
  }
});

test("global logical initializers short-circuit arithmetic faults", async () => {
  assert.equal(await runC(`
int skippedDivision = 0 && (1 / 0);
int skippedRemainder = 1 || (1 % 0);
int skippedOverflow = 1 || ((-2147483647 - 1) / -1);
int main(void) { print_int(skippedDivision + skippedRemainder + skippedOverflow); return 0; }
`), "2");
  for (const expression of ["1 && (1 / 0)", "0 || (1 % 0)"]) {
    const invalid = await compile(`int value = ${expression}; int main(void) { return value; }`);
    assert.equal(invalid.failureStage, "semantic");
    assert.match(invalid.errors[0].message, /by zero/);
  }
  const missing = await compile("int value = 1 || missing; int main(void) { return value; }");
  assert.equal(missing.failureStage, "semantic");
  assert.match(missing.errors[0].message, /previous .const. globals/);
});

test("global constant division and remainder reject the signed overflow pair", async () => {
  for (const operator of ["/", "%"]) {
    const compiled = await compile(`int value = (-2147483647 - 1) ${operator} -1;
int main(void) { return value; }`, { subset: "C0-S4" });
    assert.equal(compiled.failureStage, "semantic");
    assert.match(compiled.errors[0].message, /arithmetic overflow/i);
    assert.equal(compiled.errors[0].line, 1);
  }
  assert.equal(await runC("int value = (-2147483647 - 1) / 2; int main(void) { print_int(value); return 0; }"), "-1073741824");
});

test("ordinary string literals preserve escaped spellings of contract builtins", async () => {
  assert.equal(
    await runC('int main(void) { print_string("\\\\result \\\\length(a) \\\\old(x) \\\\hastag(int*, p)"); return 0; }'),
    "\\result \\length(a) \\old(x) \\hastag(int*, p)"
  );
});

test("contract and function diagnostics identify their unchanged original columns", async () => {
  const name = "path/header.h";
  const source = '#include <header.h>\nint main(void) { return helper(1); }';
  for (const [row, header] of [
    [1, ["//@requires missing > 0;", "int helper(int n) { return n; }"]],
    [2, ["//@requires true;", "int helper(int n) { return missing; }"]]
  ]) {
    const compileWorkspace = await workspaceCompiler({ [name]: header.join("\n") });
    const result = await compileWorkspace("src/main.c0", source);
    assert.equal(result.ok, false, result.log);
    const expectedColumn = header[row - 1].indexOf("missing") + 1;
    const diagnostic = result.errors[0];
    assert.deepEqual([diagnostic.context?.sourceName, diagnostic.line, diagnostic.column], [name, row, expectedColumn]);
    assert.equal(diagnostic.context.focusColumn, expectedColumn);
    assert(result.log.includes(name + ":" + row + ":" + expectedColumn), result.log);
  }
});

test("included source diagnostics show the original filename and line in the compiler log", async () => {
  const sourceName = "src/main.c0";
  const source = '// root line 1\n#include <outer.h>\nint main(void) { return helper(); }';
  const headerName = "src/headers/inner.h";
  for (const [phase, badLine] of [
    ["preprocess", '#include "missing.h"'],
    ["mini-c", "int helper(void) { @ return 0; }"],
    ["parse", "int helper(void) { return ( ; }"],
    ["semantic", "int helper(void) { return undeclared; }"]
  ]) {
    const compileWorkspace = await workspaceCompiler({
      "src/headers/outer.h": '#include "inner.h"',
      [headerName]: "// Original header line 1\n\n" + badLine
    });
    const result = await compileWorkspace(sourceName, source);
    assert.equal(result.ok, false, result.log);
    const diagnostic = result.errors[0];
    assert.equal(diagnostic.phase, phase, result.log);
    assert.equal(diagnostic.line, 3);
    assert.equal(diagnostic.context?.sourceName, headerName);
    assert.equal(diagnostic.context?.focusText, badLine);
    assert(result.log.includes(headerName + ":3:" + diagnostic.column + " "), result.log);
  }
});

test("a leading zero reads as octal, like C", async () => {
  assert.equal(await runC("int main(void){print_int(010);return 0;}"), "8");
  assert.equal(await runC("int main(void){print_int(0777);return 0;}"), "511");
  assert.equal(await runC("int main(void){print_int(0);return 0;}"), "0");
  assert.equal(await runC("int main(void){print_int(0x1f);return 0;}"), "31");
  assert.equal(await runC("int main(void){print_int(42);return 0;}"), "42");

  // An array length is a literal too, so it must use the same radix rules.
  assert.equal(await runC("int main(void){int a[010];a[7]=5;print_int(a[7]);return 0;}"), "5");
});

test("a malformed octal literal is reported instead of silently reinterpreted", async () => {
  const compiled = await compile("int main(void){print_int(09);return 0;}");
  assert.equal(compiled.ok, false);
  assert.match(String(compiled.errors?.[0]?.message ?? ""), /octal/i);
});

test("octal is a native-profile extension and the C0 profiles reject it", async () => {
  const c0 = await compile("int main(void){print_int(010);return 0;}", { subset: "C0-S1" });
  assert.equal(c0.ok, false, "C0 has decimal and hexadecimal literals only");
  assert.match(String(c0.errors?.[0]?.message ?? ""), /octal/i);

  const decimal = await compile("int main(void){print_int(8);return 0;}", { subset: "C0-S1" });
  assert.equal(decimal.ok, true);
  const hexadecimal = await compile("int main(void){print_int(0x8);return 0;}", { subset: "C0-S1" });
  assert.equal(hexadecimal.ok, true);
});

test("member access on an array element keeps the element index", async () => {
  // Every one of these used to read the last element written, because the address
  // of a[i] was discarded and only the field offset survived.
  assert.equal(
    await runC(`struct P{int x;};
int main(void){struct P a[3];a[0].x=1;a[1].x=2;a[2].x=3;
print_int(a[0].x);print_char(32);print_int(a[1].x);print_char(32);print_int(a[2].x);return 0;}`),
    "1 2 3"
  );

  assert.equal(
    await runC(`struct P{int x;int y;};
int main(void){struct P a[2];a[0].x=1;a[0].y=2;a[1].x=3;a[1].y=4;
print_int(a[0].x+a[0].y*10+a[1].x*100+a[1].y*1000);return 0;}`),
    "4321"
  );

  // A computed index has to scale by the size of the struct, not by one word.
  assert.equal(
    await runC(`struct P{int x;int y;};
int main(void){struct P a[3];
for(int i=0;i<3;i++){a[i].x=i*10;a[i].y=i+1;}
int s=0;for(int i=0;i<3;i++){s+=a[i].x*a[i].y;}
print_int(s);return 0;}`),
    "80"
  );

  // The address of an element must agree with the address a pointer sees.
  assert.equal(
    await runC(`struct P{int x;};
int main(void){struct P a[2];a[0].x=7;a[1].x=9;struct P* p=&a[1];print_int(p->x);return 0;}`),
    "9"
  );

  assert.equal(
    await runC(`struct In{int v;};struct Out{struct In i;};
int main(void){struct Out o[2];o[0].i.v=4;o[1].i.v=6;print_int(o[0].i.v+o[1].i.v);return 0;}`),
    "10"
  );
});

test("the native profile treats any scalar as a condition, like C", async () => {
  assert.equal(
    await runC("int main(void){int a=3;int b=0;if(a&&!b)print_int(1);else print_int(0);return 0;}"),
    "1"
  );
  assert.equal(
    await runC("int main(void){int a=0;int b=7;if(a||b)print_int(1);else print_int(0);return 0;}"),
    "1"
  );

  // The classic pointer guard: the right side must not run when the left is null.
  assert.equal(
    await runC(`struct P{int x;};
int main(void){struct P* p=NULL;int s=9;if(p&&p->x)s=1;print_int(s);return 0;}`),
    "9"
  );
  assert.equal(
    await runC(`struct P{int x;};
int main(void){struct P* p=alloc(struct P);p->x=5;int s=0;if(p&&p->x)s=p->x;print_int(s);return 0;}`),
    "5"
  );

  // Short circuiting still holds: the call on the right must not happen.
  assert.equal(
    await runC(`int bump(int* p){*p=*p+1;return 1;}
int main(void){int c=0;int f=0;if(f&&bump(&c)){}int t=1;if(t||bump(&c)){}print_int(c);return 0;}`),
    "0"
  );
});

test("a condition produces a value that arithmetic accepts", async () => {
  assert.equal(await runC("int main(void){int a=1;int b=2;int r=(a&&b);print_int(r);return 0;}"), "1");
  assert.equal(await runC("int main(void){int r=(3>2);print_int(r);return 0;}"), "1");
  assert.equal(await runC("int main(void){int a=5;int s=(a>1)+(a>3)+(a>9);print_int(s);return 0;}"), "2");
  assert.equal(await runC("int main(void){int a=5;print_int((a>1)<<2);return 0;}"), "4");
  assert.equal(
    await runC("int main(void){int n=0;for(int i=0;i<10;i++)n+=(i%3==0);print_int(n);return 0;}"),
    "4"
  );
});

test("the C0 profiles keep their strict bool discipline", async () => {
  const cases = [
    "int main(void){int a=1;if(a&&a)print_int(1);return 0;}",
    "int main(void){int a=1;int r=(a>0);print_int(r);return 0;}",
    "int main(void){int n=0;n+=(1>0);print_int(n);return 0;}",
    "int main(void){int a=5;int s=(a>1)+(a>3);print_int(s);return 0;}"
  ];
  for (const source of cases) {
    const compiled = await compile(source, { subset: "C0-S4" });
    assert.equal(compiled.ok, false, `C0-S4 must reject: ${source}`);
  }

  // Ordinary C0 arithmetic and bool usage are untouched.
  assert.equal(await runC("int main(void){int a=1;a+=2;print_int(a);return 0;}", { subset: "C0-S1" }), "3");
});

test("C1-native consumes hexadecimal escapes through the last hex digit of the literal", async () => {
  assert.equal(await runC(String.raw`
//@ensures contract_result() == (int)'\x000041';
int first(void) { return (int)'\x000041'; }
int main(void) {
  char text[] = "\x000042G" "\x43" "D\?";
  print_int(first()); print_char(' ');
  print_string(text); print_char('\?'); print_char(' ');
  print_int((int)'\x00000000'); print_char(' ');
  print_int((int)'\x000000ff'); print_char(' ');
  print_string("\1012");
  return 0;
}`, { expectNormalExit: true }), "65 BGCD?? 0 255 A2");
});

test("C1-native rejects hexadecimal escapes whose complete value exceeds one byte", async () => {
  for (const literal of [String.raw`'\x100'`, String.raw`"\x4142"`, String.raw`"\x00000100"`]) {
    const compiled = await compile(`int main(void){sizeof(${literal});return 0;}`);
    assert.equal(compiled.failureStage, "lexical", literal);
    assert.match(compiled.errors[0].message, /0\.\.255/, literal);
  }
});

test("C0 keeps its existing literal escape syntax", async () => {
  assert.equal(await runC(String.raw`int main(void){print_string("\x4142");return 0;}`, { subset: "C0-S4" }), "A42");
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const invalid = await compile(String.raw`int main(void){print_char('\?');return 0;}`, { subset });
    assert.equal(invalid.failureStage, "lexical", subset);
  }
});

test("C1-native applies o32 promotions and signedness to arithmetic and shifts", async () => {
  const source = `
typedef unsigned int Word;
const Word mask = 0xffffffff;
const unsigned long top = mask / 2UL + 1;
const unsigned long selected = (1 ? -1L : 1U) >> 31;
const int sizeComparison = -1 < sizeof(char);
_Static_assert(sizeof(char) - 2 == 0xffffffffU, "sizeof returns an unsigned size");
_Static_assert((0xffffffffU * 0xffffffffU) == 1u, "unsigned multiplication");
_Static_assert(((long)-1 < 1u) == 0, "o32 long and unsigned int");
_Static_assert((unsigned short)-1 + 1 == 65536L, "short promotes to int");
_Static_assert((signed char)255 < 0 && sizeof(long unsigned int) == 4, "o32 widths");
int main(void) {
  Word bits = top;
  print_int(bits > 1 && bits / 2 == 0x40000000 && (bits >> 31) == 1);
  bits |= 1u;
  bits %= top;
  print_int(bits);
  long neg = -1L;
  print_int((neg < 1u) || (neg >= 0 && (neg >> 1u) >= 0));
  print_int(((1 ? neg : 1u) >> 31) == 1);
  print_int(selected == 1 && !sizeComparison && sizeof('x') == 4 && sizeof((signed char)'x') == 1);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "11011");
});

test("C1-native converts declared integer types on calls, returns, assignment and updates", async () => {
  const source = `
unsigned short narrowed(unsigned char a, signed char b) { return a + b - 500; }
int main(void) {
  long int lg = 1000L;
  short sh = -100;
  char c = 'A';
  unsigned u = 7u;
  signed char sc = -1;
  unsigned char uc = 200;
  print_int((int)c + sh + 42 + lg + u + sc + uc);
  print_char(' ');
  print_int(narrowed(511, 255));
  print_char(' ');
  sc = 127;
  print_int(++sc);
  print_char(' ');
  short int signed s = 32767;
  print_int(s += 2);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "1213 65290 -128 -32767");
});

test("C1 long long preserves both words across arithmetic, memory and conversions", async () => {
  const source = `
int increment(void) { return 1; }
int narrow(int x) { return x; }
int main(void) {
  long long x = 1000000000000LL;
  x -= 999999999958LL;
  print_int((int)x);
  unsigned long long int words[2] = {9007199254740993ull, 0xffffffffffffffffULL};
  long signed long int negative = -4294967297ll;
  print_int(words[0] == ((1LL << 53) + increment()));
  words[1] += 1;
  print_int(!words[1] && negative < -1 && (negative >> 32) == -2);
  unsigned long long *p = &words[0];
  *p *= 3;
  print_int(((*p >> 52) == 6) && ((int)*p == 3));
  print_int(sizeof(words) == 16 && sizeof(long long) == 8);
  if (1ULL << 32) print_int((bool)(1ULL << 32));
  unsigned long long carry = 0xffffffffu;
  print_int(carry++ == 0xffffffffu && carry == (1ULL << 32));
  print_int(--carry == 0xffffffffu && (++carry >> 32) == 1);
  print_int(narrow(carry + 7) == 7 && (0 ? -1 : carry + 3) == 4294967299ULL);
  print_int(((unsigned)&carry & 7) == 0);
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "42111111111");
  }
});

test("C1 diagnoses unsupported 64-bit representations and checks wide shift counts", async () => {
  for (const [source, message] of [
    ["long long value; int main(void){return 0;}", /64-bit.*static/i],
    ["int value = (int)0x100000000LL; int main(void){return value;}", /64-bit.*static/i],
    ["struct R { long long x; }; int main(void){return 0;}", /64-bit.*members/i],
    ["int f(long long v){return 0;} int main(void){return f(1);}", /64-bit.*by value/i],
    ["long long f(void){return 7;} int main(void){return 0;}", /64-bit.*by value/i],
    ["int f(int n,...){return n;} int main(void){return f(1,1LL);}", /64-bit variadic/i],
    ["int f(int n,...){int *ap; __builtin_va_start(ap,n); return (int)__builtin_va_arg(ap,long long);} int main(void){return 0;}", /word-sized/i],
    ["int main(void){char a[4294967297LL];return sizeof(a);}", /array/i]
  ]) {
    const compiled = await compile(source);
    assert.equal(compiled.ok, false, source);
    assert.match(JSON.stringify(compiled.errors), message, source);
  }
  await runC("int main(void){long long n = 100; return (int)(n / 3);}", { expectedMainReturn: 33 });
  await runC("int main(void){return (int)(1LL << 4294967297LL);}", { haltCode: 11 });
});

test("native integer specifiers and suffixes reject unsupported widths and stay profile-specific", async () => {
  for (const type of ["unsigned signed", "long short", "long long long", "short char", "char int"]) {
    assert.equal((await compile(`int main(void) { ${type} x; return 0; }`)).ok, false, type);
  }
  for (const literal of ["1lL", "2uU", "9223372036854775808LL", "0x10000000000000000UL", "18446744073709551616ULL"]) {
    assert.equal((await compile(`int main(void) { return ${literal}; }`)).ok, false, literal);
  }
  for (const value of ["1u >> 32", "1 << 31", "2147483647L + 1", "-(-2147483648)"]) {
    assert.equal((await compile(`unsigned long global = ${value}; int main(void){return 0;}`)).ok, false, value);
  }
  for (const subset of ["C0-S0", "C0-S4"]) {
    assert.equal((await compile("int main(void){int unsigned = 3; return unsigned;}", { subset })).ok, true);
    assert.equal((await compile("typedef int short; int main(void){short x=3;return x;}", { subset })).ok, true);
    assert.equal((await compile("int main(void){unsigned x = 1; return x;}", { subset })).ok, false);
    assert.equal((await compile("int main(void){return 3u;}", { subset })).ok, false);
  }
});

test("native integer conversions preserve pointed-to types and case-label identity", async () => {
  for (const body of [
    "short x; unsigned short *p = &x;",
    "short x; return &x == (unsigned short *)0;",
    "short x[2]; return sum(x);",
    "switch (0u) { case -1: return 2; case 0xffffffffu: return 3; }"
  ]) {
    const compiled = await compile(`int sum(unsigned short x[]) { return x[0]; } int main(void) { ${body} return 0; }`);
    assert.equal(compiled.ok, false, body);
  }
});

test("numeric escape sequences follow C", async () => {
  const backslash = String.fromCharCode(92);
  assert.equal(await runC(`int main(void){print_int((int)'${backslash}x41');return 0;}`), "65");
  assert.equal(await runC(`int main(void){print_int((int)'${backslash}101');return 0;}`), "65");
  assert.equal(await runC(`int main(void){print_int((int)'${backslash}7');return 0;}`), "7");
  assert.equal(await runC(`int main(void){print_string("${backslash}x48${backslash}x69");return 0;}`), "Hi");
  assert.equal(await runC(`int main(void){print_string("${backslash}110${backslash}111");return 0;}`), "HI");
  assert.equal(await runC(`int main(void){print_int((int)(char)'${backslash}xff');return 0;}`), "255");
  // The named escapes are untouched.
  assert.equal(await runC(`int main(void){print_int((int)'${backslash}n'+(int)'${backslash}t');return 0;}`), "19");

  const noDigits = await compile(`int main(void){print_int((int)'${backslash}xZ');return 0;}`);
  assert.equal(noDigits.ok, false);
  assert.match(String(noDigits.errors?.[0]?.message ?? ""), /hexadecimal escape/i);

  // A NUL inside a string is still refused, whichever spelling reaches it.
  const embeddedNull = await compile(`int main(void){print_string("a${backslash}0b");return 0;}`);
  assert.equal(embeddedNull.ok, false);
});

test("C1-native scalar brace initializers use ordinary assignment and evaluate once", async () => {
  const output = await runC(`
typedef char Byte;
typedef int Word;
typedef int *WordPointer;
typedef int (*Callback)(void);
Byte initial = {'A',};
Word count = {0}, base = {2 + 3};
WordPointer empty = {NULL};
int step(void) { count++; return count; }
int main(void) {
  Callback callback = {&step,};
  Word value = {(callback(), callback())}, other = {callback()};
  WordPointer ptr = {&value};
  for (Word i = {0}; i < 1; i++) *ptr += base;
  print_char(initial); print_int(empty == NULL); print_int(value);
  print_int(other); print_int(count);
  return 0;
}`);
  assert.equal(output, "A1733");
});

test("scalar brace initializers require one compatible expression and preserve C0 grammar", async () => {
  for (const list of ["{}", "{1, 2}", "{{1}}", '{"text"}']) {
    assert.equal((await compile(`int g = ${list}; int main(void){return 0;}`)).ok, false, list);
    assert.equal((await compile(`int main(void){int x = ${list}; return x;}`)).ok, false, list);
  }
  const nonconstant = await compile("int f(void){return 1;} int g = {f()}; int main(void){return g;}");
  assert.equal(nonconstant.failureStage, "semantic");
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    assert.equal((await compile("int g={1}; int main(void){return g;}", { subset })).ok, false, subset);
    assert.equal((await compile("int main(void){int x={1}; return x;}", { subset })).ok, false, subset);
  }
});

test("C1-native joins adjacent ordinary string literals before initialization", async () => {
  assert.equal(await runC(String.raw`
char greeting[] = "Hello" /* translation unit comment */ ", "
                  "world";
int main(void) {
  char bytes[] = "\x4" "1";
  print_string("[" "" "OK" "]"); print_char(' ');
  print_int(sizeof(greeting)); print_char(' ');
  print_int((int)greeting[7]); print_char(' ');
  print_int(sizeof(bytes)); print_char(' ');
  print_int((int)bytes[0]); print_char(' ');
  print_int((int)bytes[1]); print_char(' ');
  print_int((int)bytes[2]);
  return 0;
}`), "[OK] 13 119 3 4 49 0");
});

test("C1-native char arrays omit the string terminator only when the text fills the bound", async () => {
  const output = await runC(`
char globalExact[3] = "a" "bc";
char globalSpare[4] = "x";
char globalInferred[] = "ok";
int main(void) {
  char localExact[2] = "de";
  char localSpare[4] = "y";
  char localInferred[] = "z";
  print_int(sizeof(globalExact)); print_char(' ');
  print_char(globalExact[2]); print_char(' ');
  print_int((int)globalSpare[1]); print_int((int)globalSpare[3]); print_char(' ');
  print_int(sizeof(globalInferred)); print_char(' ');
  print_int((int)globalInferred[2]); print_char(' ');
  print_int(sizeof(localExact)); print_char(' ');
  print_char(localExact[1]); print_char(' ');
  print_int((int)localSpare[1]); print_int((int)localSpare[3]); print_char(' ');
  print_int(sizeof(localInferred)); print_char(' ');
  print_int((int)localInferred[1]);
  return 0;
}`);
  assert.equal(output, "3 c 00 3 0 2 e 00 2 0");
});

test("C1-native rejects a char array initializer whose text exceeds the bound", async () => {
  for (const source of [
    'char tooShort[2] = "abc"; int main(void){return 0;}',
    'int main(void){char tooShort[2] = "ab" "c";return 0;}'
  ]) {
    const invalid = await compile(source);
    assert.equal(invalid.failureStage, "semantic", source);
    assert.match(invalid.errors[0].message, /longer than array 'tooShort' capacity/, source);
  }
});

test("C1-native accepts braced char array strings and infers sizes for typedef aliases", async () => {
  assert.equal(await runC(`
typedef char Letter;
typedef Letter Glyph;
char globalExact[3] = {"a" "bc"};
Glyph globalInferred[] = {"ok",};
int main(void) {
  char localSpare[4] = {"x",};
  Glyph localInferred[] = {"go"};
  Glyph localBare[] = "yes";
  print_int(sizeof(globalExact)); print_char(globalExact[2]); print_char(' ');
  print_int(sizeof(globalInferred)); print_char(globalInferred[1]);
  print_int((int)globalInferred[2]); print_char(' ');
  print_int(sizeof(localSpare)); print_char(localSpare[0]);
  print_int((int)localSpare[1]); print_int((int)localSpare[3]); print_char(' ');
  print_int(sizeof(localInferred)); print_char(localInferred[1]);
  print_int((int)localInferred[2]); print_char(' ');
  print_int(sizeof(localBare)); print_char(localBare[2]); print_int((int)localBare[3]);
  return 0;
}`), "3c 3k0 4x00 3o0 4s0");
});

test("C1-native rejects excess items and non-char braced string initializers", async () => {
  for (const source of [
    'char value[8] = {"abc", 0}; int main(void){return 0;}',
    'int main(void){char value[8] = {"a", "b"};return 0;}',
    'int values[4] = {"abc"}; int main(void){return 0;}',
    'int main(void){int values[4] = {"abc",};return 0;}',
    'int main(void){char value[2] = {"abc",};return 0;}'
  ]) {
    assert.equal((await compile(source)).ok, false, source);
  }
});

test("C0 still rejects initializing char arrays with braced string literals", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const source = 'int main(void){char value[4] = {"abc",};return 0;}';
    assert.equal((await compile(source, { subset })).ok, false, subset);
  }
});

test("C0 still requires a single string literal per expression", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const source = 'int main(void){print_string("a" "b");return 0;}';
    assert.equal((await compile(source, { subset })).failureStage, "syntax", subset);
  }
});

test("one type specifier can introduce several declarators", async () => {
  assert.equal(await runC("int main(void){int a=1,b=2;print_int(a*10+b);return 0;}"), "12");
  assert.equal(await runC("int main(void){int a=1,b,c=3;b=5;print_int(a*100+b*10+c);return 0;}"), "153");
  assert.equal(await runC("int main(void){int a=2,b=a*3;print_int(b);return 0;}"), "6");
  assert.equal(await runC("int main(void){int a[3],n=3;a[0]=7;print_int(a[0]+n);return 0;}"), "10");
  assert.equal(await runC("int main(void){int a=9;print_int(a);return 0;}"), "9");

  // The star belongs to the declarator: in 'int* p, q' only p is a pointer.
  assert.equal(await runC("int main(void){int v=4;int *p=&v,*q=&v;*p=*q+1;print_int(v);return 0;}"), "5");
  assert.equal(await runC("int main(void){int v=7;int* p=&v,q=3;print_int(*p+q);return 0;}"), "10");
  const notAPointer = await compile("int main(void){int v=7;int* p=&v,q=3;*q=1;return 0;}");
  assert.equal(notAPointer.ok, false, "the second declarator must not inherit the pointer star");

  assert.equal(
    await runC(`struct P{int x;};
int main(void){struct P *a=alloc(struct P),*b=alloc(struct P);a->x=2;b->x=3;print_int(a->x*b->x);return 0;}`),
    "6"
  );

  const missingName = await compile("int main(void){int a=1,;return 0;}");
  assert.equal(missingName.ok, false);
});

test("C1-native accepts several global objects in one declaration", async () => {
  assert.equal(await runC(`
const int first = 2, second = first * 3;
int slots[] = {3, 4}, total = 5;
char exact[2] = {"ab"}, inferred[] = "cd";
int *p = NULL, value = 7, *q;
int main(void) {
  p = &value;
  q = p;
  print_int(first); print_int(second); print_int(slots[1]); print_int(total);
  print_char(' '); print_char(exact[1]); print_char(inferred[1]); print_int((int)inferred[2]);
  print_char(' '); print_int(*q); print_int(value);
  return 0;
}
`), "2645 bd0 77");
});

test("C1-native still rejects malformed global declaration lists", async () => {
  const trailing = await compile("int a = 1,; int main(void){return 0;}");
  assert.equal(trailing.failureStage, "syntax");
  const duplicate = await compile("int a = 1, a = 2; int main(void){return 0;}");
  assert.equal(duplicate.failureStage, "semantic");
  assert.match(duplicate.errors[0].message, /Duplicate global symbol 'a'/);
});

test("C0 keeps its one-declarator global declaration syntax", async () => {
  const source = "int first = 1, second = 2; int main(void){return 0;}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    assert.equal((await compile(source, { subset })).failureStage, "syntax", subset);
  }
});

test("C1-native accepts comma-separated struct fields with independent pointer stars", async () => {
  assert.equal(await runC(`
struct Record {
  int x, y;
  int *first, key, *second;
};
int main(void) {
  struct Record *record = alloc(struct Record);
  int a = 3, b = 7;
  record->x = 1;
  record->y = 2;
  record->first = &a;
  record->key = 4;
  record->second = &b;
  print_int(record->x); print_int(record->y);
  print_int(*(record->first)); print_int(record->key);
  print_int(*(record->second)); print_char(' ');
  print_int(sizeof(struct Record));
  return 0;
}
`), "12347 20");
});

test("C1-native rejects malformed struct field lists and detects duplicate members", async () => {
  const main = " int main(void){return 0;}";
  for (const fields of ["int a,;", "int a,, b;", "int *p, *;"]) {
    const malformed = await compile(`struct Record { ${fields} };${main}`);
    assert.equal(malformed.failureStage, "syntax", fields);
  }
  const duplicate = await compile(`struct Record { int a, *a; };${main}`);
  assert.equal(duplicate.failureStage, "semantic");
  assert.ok(duplicate.errors.some(error => /Duplicate field 'a'/.test(error.message)));
});

test("C0 keeps its one-declarator struct field syntax", async () => {
  const main = " int main(void){return 0;}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const compiled = await compile(`struct Record { int a, b; };${main}`, { subset });
    assert.equal(compiled.failureStage, "syntax", subset);
  }
  assert.equal((await compile(`struct Record { int a; int b; };${main}`, { subset: "C0-S4" })).ok, true);
});

test("control flow accepts any scalar as a condition in the native profile", async () => {
  assert.equal(await runC("int main(void){int a=3;if(a)print_int(1);else print_int(0);return 0;}"), "1");
  assert.equal(await runC("int main(void){int a=0;if(a)print_int(1);else print_int(0);return 0;}"), "0");
  assert.equal(await runC("int main(void){char c='A';if(c)print_int(1);else print_int(0);return 0;}"), "1");
  assert.equal(
    await runC("struct P{int x;};int main(void){struct P* p=NULL;if(p)print_int(1);else print_int(0);return 0;}"),
    "0"
  );

  // The idiomatic countdown loops, in both spellings.
  assert.equal(await runC("int main(void){int n=3;int s=0;while(n){s=s*10+n;n--;}print_int(s);return 0;}"), "321");
  assert.equal(await runC("int main(void){int s=0;for(int n=3;n;n--)s=s*10+n;print_int(s);return 0;}"), "321");

  // A bool condition keeps working everywhere.
  assert.equal(await runC("int main(void){int a=1;if(a>0)print_int(1);return 0;}"), "1");
});

test("the C0 profiles still demand a bool condition", async () => {
  const cases = [
    "int main(void){int a=1;if(a)print_int(1);return 0;}",
    "int main(void){int a=1;while(a){a=0;}print_int(1);return 0;}",
    "int main(void){for(int n=3;n;n--){}print_int(1);return 0;}"
  ];
  for (const source of cases) {
    const compiled = await compile(source, { subset: "C0-S2" });
    assert.equal(compiled.ok, false, `C0-S2 must reject: ${source}`);
    assert.match(String(compiled.errors?.[0]?.message ?? ""), /bool expression/i);
  }
  assert.equal(await runC("int main(void){int a=1;if(a>0)print_int(1);return 0;}", { subset: "C0-S2" }), "1");
});

test("do-while runs its body before testing", async () => {
  assert.equal(await runC("int main(void){int i=0;int s=0;do{s+=1;i++;}while(i<0);print_int(s);return 0;}"), "1");
  assert.equal(await runC("int main(void){int i=0;int s=0;do{s+=i;i++;}while(i<4);print_int(s);return 0;}"), "6");
  assert.equal(await runC("int main(void){int i=0;do i++; while(i<5);print_int(i);return 0;}"), "5");
  assert.equal(await runC("int main(void){int n=3;int s=0;do{s=s*10+n;n--;}while(n);print_int(s);return 0;}"), "321");

  // break leaves the loop and continue jumps to the test, not to the body.
  assert.equal(await runC("int main(void){int i=0;do{i++;if(i==3)break;}while(i<10);print_int(i);return 0;}"), "3");
  assert.equal(
    await runC("int main(void){int i=0;int s=0;do{i++;if(i%2==0)continue;s+=i;}while(i<5);print_int(s);return 0;}"),
    "9"
  );
  assert.equal(
    await runC("int main(void){int s=0;int i=0;do{int j=0;do{s++;j++;}while(j<2);i++;}while(i<3);print_int(s);return 0;}"),
    "6"
  );

  const c0 = await compile("int main(void){int n=3;do{n--;}while(n);return 0;}", { subset: "C0-S2" });
  assert.equal(c0.ok, false, "C0 still demands a bool condition");
});

test("sizeof reports the storage the compiler actually uses", async () => {
  assert.equal(await runC("int main(void){print_int(sizeof(int));return 0;}"), "4");
  assert.equal(await runC("int main(void){print_int(sizeof(char));return 0;}"), "1");
  assert.equal(await runC("int main(void){print_int(sizeof(int*));return 0;}"), "4");
  assert.equal(
    await runC("struct P{int x;int y;};int main(void){print_int(sizeof(struct P));return 0;}"),
    "8"
  );
  assert.equal(await runC("int main(void){int v=1;print_int(sizeof v);return 0;}"), "4");
  assert.equal(await runC("int main(void){int a[5];a[0]=1;print_int(sizeof(a));return 0;}"), "20");
  assert.equal(await runC("int main(void){print_int(sizeof(int)*2+1);return 0;}"), "9");

  const c0 = await compile("int main(void){print_int(sizeof(int));return 0;}", { subset: "C0-S4" });
  assert.equal(c0.ok, false, "sizeof is a native-profile extension");
});

test("the comma operator evaluates left to right and yields the right value", async () => {
  assert.equal(await runC("int main(void){int a=0;int b=0;a=1,b=2;print_int(a*10+b);return 0;}"), "12");
  assert.equal(await runC("int main(void){int a=0;int r;r=(a=2,a+3);print_int(r);return 0;}"), "5");
  assert.equal(await runC("int main(void){int a=0;int b=0;b=(a=4,a*2);print_int(a*10+b);return 0;}"), "48");
  assert.equal(await runC("int main(void){int a=0;int b=0;int r=(a=1,b=2,a+b);print_int(r);return 0;}"), "3");

  // Commas that separate arguments and declarators are untouched.
  assert.equal(await runC("int add(int a,int b){return a+b;}int main(void){print_int(add(1,2));return 0;}"), "3");
  assert.equal(await runC("int main(void){int a=1,b=2;print_int(a+b);return 0;}"), "3");
  assert.equal(await runC("int main(void){print_int((2+3)*4);return 0;}"), "20");
});

test("C1-native accepts comma expressions in return, control conditions and subscripts", async () => {
  assert.equal(await runC(`
int value(void) {
  int n = 0;
  return n = 3, n * 10;
}
int main(void) {
  int n = 0, steps = 0, a[3] = {10, 20, 30};
  if (n = 1, n == 1) steps += 1;
  while (n += 1, n < 3) steps += 2;
  do { steps += 4; } while (n -= 1, n > 1);
  for (; n += 1, n < 4; ) steps += 8;
  print_int(value()); print_char(' ');
  print_int(steps); print_char(' ');
  print_int(a[n = 1, n + 1]); print_char(' ');
  print_int(n);
  return 0;
}`), "30 27 30 1");
});

test("native conditionals promote integer branches independently of their order", async () => {
  assert.equal(await runC(`
typedef char Byte;
int main(void) {
  Byte c = 'A';
  print_int(sizeof(1 ? c : c)); print_char(' ');
  switch (0 ? true : 7) { case 7: print_int(7); }
  print_char(' '); print_int(1 ? 7 : false);
  print_char(' '); print_int(1 ? c : false);
  return 0;
}`), "4 7 7 65");
});

test("native pointer conditions preserve short circuit and C0 profile boundaries", async () => {
  assert.equal(await runC(`
typedef int (*Callback)(int);
int inc(int n) { return n + 1; }
int main(void) {
  int count = 0, *p = &count;
  Callback cb = inc, empty = NULL;
  print_int(p ? cb(2) : ++count); print_char(' ');
  if (cb && !empty && (cb || ++count)) print_int(!p);
  print_char(' '); print_int(NULL ? ++count : 9);
  print_char(' '); print_int(count);
  return 0;
}`), "3 0 9 0");
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const declaration of ["bool b = !p;", "int n = p ? 1 : 0;"]) {
      const source = `int main(void){int *p = NULL; ${declaration} return 0;}`;
      assert.equal((await compile(source, { subset })).ok, false, subset + ": " + declaration);
    }
  }
});

test("C1-native ternary middle operands allow comma without consuming list separators", async () => {
  assert.equal(await runC(`
int pair(int a, int b) { return a * 10 + b; }
int main(void) {
  int n = 0;
  int a[2] = {true ? n = 2, n + 1 : 9, 4};
  print_int(pair(a[0], a[1])); print_char(' ');
  print_int(pair(false ? n = 8, n + 1 : 5, 6)); print_char(' ');
  print_int(n); print_char(' ');
  print_int(pair(true ? n = 4, n + 1 : 9, 7)); print_char(' ');
  print_int(n);
  return 0;
}`), "34 56 2 57 4");
});

test("C0 keeps its existing comma grammar", async () => {
  const bodies = [
    "return x = 1, x;",
    "if (x = 1, true) return x;",
    "while (x = 1, false) {}",
    "do {} while (x = 1, false);",
    "for (; x = 1, false;) {}",
    "x = true ? x = 1, x : 2;"
  ];
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const body of bodies) {
      const compiled = await compile(`int main(void){int x=0;${body} return 0;}`, { subset });
      assert.equal(compiled.failureStage, "syntax", `${subset}: ${body}`);
    }
    const index = await compile("int main(void){int a[2];return a[0,1];}", { subset });
    assert.equal(index.failureStage, "syntax", subset);
    assert.equal(await runC("int main(void){int x=0;print_int((x=1,x));return 0;}", { subset }), "1");
  }
});

test("switch selects a section, falls through and honours break", async () => {
  const program = (value) => `int main(void){int x=${value};int r=0;
switch(x){case 1:r=10;break;case 2:r=20;break;default:r=30;}print_int(r);return 0;}`;
  assert.equal(await runC(program(1)), "10");
  assert.equal(await runC(program(2)), "20");
  assert.equal(await runC(program(9)), "30");

  // Without break a section falls into the next one.
  assert.equal(
    await runC("int main(void){int x=1;int r=0;switch(x){case 1:r+=1;case 2:r+=2;break;default:r=99;}print_int(r);return 0;}"),
    "3"
  );
  // No default and no match means nothing runs.
  assert.equal(await runC("int main(void){int x=9;int r=7;switch(x){case 1:r=10;break;}print_int(r);return 0;}"), "7");
  // default is reachable wherever it is written.
  assert.equal(
    await runC("int main(void){int x=5;int r=0;switch(x){case 1:r=1;break;default:r=2;break;case 3:r=3;break;}print_int(r);return 0;}"),
    "2"
  );
  assert.equal(
    await runC("int main(void){char c='b';int r=0;switch(c){case 'a':r=1;break;case 'b':r=2;break;}print_int(r);return 0;}"),
    "2"
  );
  assert.equal(
    await runC(`int main(void){int r=0;int a=1;int b=2;
switch(a){case 1:switch(b){case 2:r=7;break;default:r=1;}break;default:r=0;}print_int(r);return 0;}`),
    "7"
  );

  // Inside a loop, break ends the switch and continue reaches the loop.
  assert.equal(
    await runC("int main(void){int s=0;for(int i=0;i<4;i++){switch(i){case 1:s+=10;break;case 2:s+=100;break;default:s+=1;}}print_int(s);return 0;}"),
    "112"
  );
  assert.equal(
    await runC("int main(void){int s=0;for(int i=0;i<4;i++){switch(i){case 1:continue;default:break;}s+=1;}print_int(s);return 0;}"),
    "3"
  );
});

test("switch rejects the labels C would reject", async () => {
  const rejected = [
    "int main(void){int x=1;switch(x){case 1:break;case 1:break;}return 0;}",
    "int main(void){int x=1;int y=2;switch(x){case y:break;}return 0;}",
    "int main(void){int x=1;switch(x){default:break;default:break;}return 0;}",
    "int main(void){int x=1;switch(x){case 1:continue;}return 0;}",
    "int main(void){break;return 0;}"
  ];
  for (const source of rejected) {
    const compiled = await compile(source);
    assert.equal(compiled.ok, false, `must be rejected: ${source}`);
  }

  const c0 = await compile("int main(void){int x=1;switch(x){case 1:break;}return 0;}", { subset: "C0-S4" });
  assert.equal(c0.ok, false, "switch is a native-profile extension");
});

test("C1-native folds integer constant expressions in case labels", async () => {
  const output = await runC(`
int select(int n) {
  switch (n) {
    case (3 < 5) + 1: return 20;
    case (char)259: return 30;
    case sizeof(int): return 40;
    case 0 ? 8 : 5: return 50;
    case 1 ? 6 : 1 / 0: return 60;
  }
  return 0;
}
int main(void) {
  int n = 1;
  while (n <= 6) {
    if (n != 1) print_char(' ');
    print_int(select(n));
    n++;
  }
  return 0;
}`);
  assert.equal(output, "0 20 30 40 50 60");
});

test("C1-native accepts nonvoid functions whose switch returns from every entry", async () => {
  assert.equal(await runC(`
int select(int n) {
  switch (n) {
    case 0:
    case 1:
      n += 10;
    case 2:
      if (n == 10) return 40;
    default:
      return n + 1;
    case 3:
      return 30;
  }
}
int main(void) {
  print_int(select(0)); print_char(' ');
  print_int(select(1)); print_char(' ');
  print_int(select(2)); print_char(' ');
  print_int(select(3)); print_char(' ');
  print_int(select(9));
  return 0;
}`), "40 12 3 30 10");
});

test("C1-native still requires a return if any switch path can reach the function end", async () => {
  for (const body of [
    "case 0: return 1;",
    "case 0: break; default: return 2;",
    "case 0: if (stop) break; default: return 2;",
    "case 0: return 1; default: n = 2;"
  ]) {
    const compiled = await compile(`
int select(int n, bool stop) { switch (n) { ${body} } }
int main(void) { return select(0, false); }`);
    assert.equal(compiled.failureStage, "semantic", body);
    assert.ok(compiled.errors.some(error => /may exit without returning/.test(error.message)), body);
  }
});

test("C1-native int main returns zero on fallthrough before checking its postcondition", async () => {
  const source = `
int seven(void) { return 7; }
//@ensures contract_result() == 0;
int main(void) {
  int n = seven();
  print_int(n);
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "7");
  }
  const wrongPostcondition = source.replace("contract_result() == 0", "contract_result() == 7");
  assert.equal(await runC(wrongPostcondition, { haltCode: 2 }), "7");
  const explicitReturn = wrongPostcondition.replace("print_int(n);", "print_int(n); return n;");
  assert.equal(await runC(explicitReturn, { expectNormalExit: true }), "7");
});

test("C1-native implicit return is limited to int main and does not change C0", async () => {
  const source = "int main(void){print_int(7);}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const compiled = await compile(source, { subset });
    assert.equal(compiled.failureStage, "semantic", subset);
    assert.match(compiled.errors.map(error => error.message).join("\n"), /may exit without returning/, subset);
  }
  for (const other of [
    "int helper(void){} int main(void){return helper();}",
    "int main(void){return;}"
  ]) {
    assert.equal((await compile(other)).failureStage, "semantic", other);
  }
});

test("C1-native case labels reject the same invalid integer constants as enums and array dimensions", async () => {
  const contexts = [
    expression => `enum { N = ${expression} }; int main(void){return 0;}`,
    expression => `int main(void){int a[${expression}]; return 0;}`,
    expression => `int main(void){switch(0){case ${expression}: break;} return 0;}`
  ];
  for (const expression of [
    "2147483647 + 1", "(-2147483647 - 1) / -1", "1 << 32", "1 << -1", "(-1) << 1",
    "1 << 31", "4 >> 32", "(int*)0", "limit", "limit + 1"
  ]) {
    for (const context of contexts) {
      const compiled = await compile("const int limit = 2; " + context(expression));
      assert.equal(compiled.ok, false, context(expression));
    }
  }
});

test("C1-native switch promotes bool controls and uses evaluated signed constants", async () => {
  const source = `
enum { MAX_BIT = 1 << 30 };
int byValue(int n) {
  switch (n) {
    case MAX_BIT: return 4;
    case -2 >> 1: return 3;
    default: return 0;
  }
}
int byFlag(bool flag) {
  switch (flag) {
    case false: return 2;
    case 1 || (1 << 32): return 1;
    default: return 0;
  }
}
int main(void) {
  print_int(byFlag(3 < 4)); print_int(byFlag(false));
  print_int(byValue(-1)); print_int(byValue(MAX_BIT)); return 0;
}`;
  assert.equal(await runC(source), "1234");
  const pointer = await compile("int main(void){int x; switch(&x){case 0: break;} return 0;}");
  assert.match(pointer.errors.map(error => error.message).join("\n"), /switch must have integer type/);
});

test("C1-native converts bool initializers, assignments, arguments and returns to zero or one", async () => {
  const source = `
typedef bool Flag;
typedef Flag Callback(Flag);
struct Record { Flag flag; };
const Flag enabled = -7;
int saved = enabled;
Flag flags[3] = {8, 0, -2};
int calls;
int next(void) { calls += 1; return -6; }
//@ensures (int)contract_result() == 1;
Flag truth(int x) { return x; }
int argument(Flag f) { return (int)f; }
Flag identity(Flag f) { return f; }
int main(void) {
  Flag local = -8, vector[2] = {9, 0};
  struct Record *r = alloc(struct Record);
  Flag *p = &r->flag;
  Callback *callback = &identity;
  print_int(saved); print_int(flags[0]); print_int(flags[1]); print_int(flags[2]); print_char(' ');
  print_int(local); print_int(vector[0]); print_int(vector[1]); print_char(' ');
  int chained = (local = *p = vector[1] = next());
  print_int(chained); print_int(local); print_int(r->flag); print_int(vector[1]); print_int(calls); print_char(' ');
  print_int(argument(7)); print_int(argument(0)); print_int(callback(-5)); print_int(truth(-4));
  print_int((int)(Flag)9); print_char(' ');
  switch (local) { case 1: print_int(1); break; case -6: print_int(6); break; }
  switch (7) { case 1: print_int(1); break; case 7: print_int(7); break; }
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "1101 110 11111 10111 17");
});

test("C1-native bool compound assignments and updates convert the result before storage", async () => {
  assert.equal(await runC(`
int calls;
int three(void) { calls += 1; return 3; }
int main(void) {
  bool a[2] = {0, -3};
  int i = 0;
  int result = (a[i++] += three());
  print_int(result); print_int(i); print_int(calls);
  print_int(a[0]++); print_int(a[0]); print_int(--a[0]); print_int(a[0]);
  print_int(a[1] &= 2); print_int(a[1]); print_int(a[1] -= 1); print_int(a[1]);
  return 0;
}`), "11111000011");
});

test("C1-native bool array references require matching elements and C0 retains its bool conversions", async () => {
  for (const [formal, actual] of [["int", "bool"], ["bool", "int"]]) {
    const source = `int f(${formal} a[]){return 0;} int main(void){${actual} a[1]; return f(a);}`;
    assert.match((await compile(source)).errors.map(e => e.message).join("\n"), /expects '.*\[\]'/);
  }
  for (const code of ["bool b=7;", "bool b=true; b+=2;", "bool b=true; b++;"]) {
    assert.equal((await compile("int main(void){" + code + "return 0;}", { subset: "C0-S4" })).ok, false);
  }
});

test("switch reports duplicate case labels after folding and remains unavailable in C0", async () => {
  for (const [expression, value] of [["sizeof(int)", 4], ["(char)259", 3], ["1 ? 2 : 7", 2]]) {
    const source = `int main(void){switch(0){case ${expression}:break;case ${value}:break;}return 0;}`;
    const duplicate = await compile(source);
    assert.equal(duplicate.failureStage, "semantic", expression);
    assert.match(duplicate.errors.map(error => error.message).join("\n"), /duplicate case label/i, expression);
  }

  const source = "int main(void){switch(0){case sizeof(int):break;}return 0;}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    assert.equal((await compile(source, { subset })).ok, false, subset);
  }
});

test("the for clauses take declarator lists and the comma operator", async () => {
  // The idiomatic two-variable loop, walking from both ends.
  assert.equal(await runC("int main(void){int s=0;for(int i=0,j=3;i<j;i++,j--)s+=1;print_int(s);return 0;}"), "2");
  assert.equal(
    await runC("int main(void){int s=0;for(int i=0,j=5;i<j;i++,j--)s=s*10+i+j;print_int(s);return 0;}"),
    "555"
  );
  assert.equal(
    await runC("int main(void){int s=0;for(int i=0,n=2;i<n;i++){for(int j=0,m=3;j<m;j++)s++;}print_int(s);return 0;}"),
    "6"
  );
  // Commas between plain expressions work in both clauses.
  assert.equal(
    await runC("int main(void){int i;int j;int s=0;for(i=0,j=2;i<j;i++,j--)s+=1;print_int(s);return 0;}"),
    "1"
  );
  assert.equal(
    await runC("int main(void){int a=0;int b=0;for(int i=0;i<3;i++,a++)b++;print_int(a*10+b);return 0;}"),
    "33"
  );
  // A single declarator keeps behaving exactly as before.
  assert.equal(await runC("int main(void){int s=0;for(int i=0;i<4;i++)s+=i;print_int(s);return 0;}"), "6");
});

test("C1-native accepts typedef names and multiple declarators in for initializers", async () => {
  const source = `
typedef int Index;
typedef Index Step;
int main(void) {
  int outside = 99, sum = 0;
  for (Step i = 1, limit = i + 3; i < limit; ++i) {
    sum += i;
  }
  print_int(sum); print_char(' '); print_int(outside);
  return 0;
}`;
  assert.equal(await runC(source, { delayedBranching: false }), "6 99");
  assert.equal(await runC(source, { delayedBranching: true }), "6 99");
});

test("C1-native for declarations respect the scope of variables and typedef names", async () => {
  assert.equal(await runC(`
typedef int Index;
int main(void) {
  int sum = 0;
  for (Index Index = 1; Index < 3; ++Index) {
    sum += Index;
  }
  Index next = 4;
  {
    int Index;
    for (Index = 0; Index < 2; ++Index) sum += next;
  }
  print_int(sum);
  return 0;
}`), "11");

  const outOfScope = await compile(
    "typedef int Index; int main(void){for(Index i=0;i<2;++i){}return i;}"
  );
  assert.equal(outOfScope.failureStage, "semantic");
  assert.match(outOfScope.errors.map(error => error.message).join("\n"), /unknown identifier.*i/i);
});

test("C1-native locals can shadow outer locals in blocks and for declarations", async () => {
  const source = `
typedef int Index;
int main(void) {
  int i = 99, total = 0;
  {
    int i = 5;
    i++;
    total += i;
  }
  for (Index i = 1, limit = i + 3; i < limit; i++) total += i;
  print_int(total); print_char(' '); print_int(i);
  return 0;
}`;
  assert.equal(await runC(source), "12 99");
});

test("C1-native permits parameter shadowing only below the outer function block", async () => {
  assert.equal(await runC(`
int calculate(int value) {
  int total = value;
  {
    int value = 12;
    total += value;
  }
  return total + value;
}
int main(void) { print_int(calculate(5)); return 0; }
`), "22");

  for (const source of [
    "int f(int value){int value=2;return value;} int main(void){return f(1);}",
    "int f(int value,int value){return value;} int main(void){return f(1,2);}",
    "int main(void){int value=1,value=2;return value;}",
    "int main(void){{int value=1;int value=2;return value;}}"
  ]) {
    const compiled = await compile(source);
    assert.equal(compiled.failureStage, "semantic", source);
    assert.ok(compiled.errors.some(error => /Duplicate local symbol 'value'/.test(error.message)), source);
  }
});

test("C0 retains its overlapping-scope local declaration rules", async () => {
  const source = "int main(void){int value=1;{int value=2;return value;}}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const compiled = await compile(source, { subset });
    assert.equal(compiled.failureStage, "semantic", subset);
    assert.ok(compiled.errors.some(error => /Duplicate local symbol 'value'/.test(error.message)), subset);
  }
});

test("C0 still rejects an unqualified typedef name in the for declaration grammar", async () => {
  const source = "typedef int Index; int main(void){for(Index i=0;i<2;++i){}return 0;}";
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    assert.equal((await compile(source, { subset })).failureStage, "syntax", subset);
  }
});

test("unary plus is accepted and changes nothing", async () => {
  assert.equal(await runC("int main(void){int a=5;print_int(+a);return 0;}"), "5");
  assert.equal(await runC("int main(void){int a=5;print_int(-a + +a + 3);return 0;}"), "3");
  // The increment operator and binary addition are untouched.
  assert.equal(await runC("int main(void){int i=1;i++;++i;print_int(i);return 0;}"), "3");
  assert.equal(await runC("int main(void){print_int(2+3);return 0;}"), "5");
});

test("enum declares named integer constants", async () => {
  assert.equal(
    await runC("enum C{RED,GREEN,BLUE};int main(void){print_int(RED*100+GREEN*10+BLUE);return 0;}"),
    "12"
  );
  // An explicit value restarts the automatic numbering from there.
  assert.equal(
    await runC("enum C{RED,GREEN=5,BLUE};int main(void){print_int(RED+GREEN+BLUE);return 0;}"),
    "11"
  );
  assert.equal(await runC("enum{ONE=1,TWO};int main(void){print_int(ONE+TWO);return 0;}"), "3");
  assert.equal(await runC("enum C{MASK=0xff};int main(void){print_int(MASK);return 0;}"), "255");

  // 'enum Name' is an int-sized type for variables and parameters.
  assert.equal(await runC("enum C{RED,GREEN};int main(void){enum C c=GREEN;print_int(c);return 0;}"), "1");
  assert.equal(
    await runC("enum C{A=2,B=3};int f(enum C c){return c*10;}int main(void){print_int(f(B));return 0;}"),
    "30"
  );

  // Enumerators are constants, so they work as case labels and array lengths.
  assert.equal(
    await runC(`enum C{RED,GREEN,BLUE};
int main(void){enum C c=BLUE;int r=0;switch(c){case RED:r=1;break;case BLUE:r=3;break;}print_int(r);return 0;}`),
    "3"
  );
  assert.equal(await runC("enum{N=4};int main(void){int a[N];a[3]=7;print_int(a[3]+N);return 0;}"), "11");
  assert.equal(
    await runC("enum{R=2,C=3};int main(void){int m[R][C];m[1][2]=9;print_int(m[1][2]);return 0;}"),
    "9"
  );

  const duplicate = await compile("enum A{X};enum B{X};int main(void){return 0;}");
  assert.equal(duplicate.ok, false, "a repeated enumerator name must be reported");

  // Ordinary arrays and structs are unaffected.
  assert.equal(await runC("int main(void){int a[3];a[2]=5;print_int(a[2]);return 0;}"), "5");
});

test("C1-native checks static assertions at declaration sites without emitting code", async () => {
  const source = `
enum { WIDTH = 3 };
typedef char Byte;
_Static_assert(sizeof(Byte) == 1 && WIDTH == 3, "file scope");
struct Pair {
  int x;
  _Static_assert(sizeof(int) == 4, "word size");
  int y;
};
int main(void) {
  struct Pair pairs[1];
  _Static_assert(1 ? WIDTH : (1 / 0), "unused " "arm");
  pairs[0].y = 7;
  switch (pairs[0].y) {
    _Static_assert(WIDTH, "switch block");
    case 7: { _Static_assert(-1, "inner block"); print_int(sizeof(pairs)); }
  }
  return 0;
}`;
  assert.equal(await runC(source), "8");
  const baseline = await compile("int main(void){return 0;}");
  const checked = await compile('_Static_assert(7, "compile time only"); int main(void){return 0;}');
  assert.equal(checked.ok, true);
  assert.equal(checked.asm, baseline.asm);
});

test("C1-native diagnoses false or invalid static assertions even in unreachable blocks", async () => {
  const failed = await compile('int main(void){if(false){_Static_assert(0, "wrong " "size");}return 0;}');
  assert.equal(failed.ok, false);
  assert.ok(failed.errors.some(error => error.message.includes("Static assertion failed: wrong size")));
  for (const declaration of [
    '_Static_assert(1 / 0, "bad arithmetic");',
    '_Static_assert(f(), "not a constant");',
    '_Static_assert(1, 123);',
    '_Static_assert(1);',
    '_Static_assert(1, "typo")'
  ]) {
    assert.equal((await compile(`int f(void){return 1;} ${declaration} int main(void){return 0;}`)).ok, false, declaration);
  }
  const shadow = 'enum { N = 1 }; int main(void){int N = 2; _Static_assert(N, "hidden"); return 0;}';
  assert.equal((await compile(shadow)).ok, false);
  for (const body of [
    'if (1) _Static_assert(1, "declaration");',
    'label: _Static_assert(1, "declaration");',
    'switch(1){case 1: _Static_assert(1, "declaration"); break;}'
  ]) {
    assert.equal((await compile(`int main(void){${body} return 0;}`)).ok, false, body);
  }
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    assert.equal((await compile('_Static_assert(1, "native"); int main(void){return 0;}', { subset })).ok, false, subset);
    assert.equal((await compile("int _Static_assert(int n){return n;} int main(void){return _Static_assert(1);}", { subset })).ok, true, subset);
  }
});

test("C1-native evaluates computed enumerator values and increments from them", async () => {
  const output = await runC(`
enum Previous { BASE = 2 };
enum Computed {
  INITIAL = BASE << 1,
  AFTER_INITIAL,
  NEGATIVE = -AFTER_INITIAL,
  AFTER_NEGATIVE,
  COUNT = sizeof(int) + ('D' - 'A')
};
enum Limits {
  LOW = -2147483647 - 1,
  AFTER_LOW,
  HIGH = 2147483647,
  RESET = 0
};
int main(void) {
  int values[COUNT];
  print_int(INITIAL); print_char(' ');
  print_int(AFTER_INITIAL); print_char(' ');
  print_int(NEGATIVE); print_char(' ');
  print_int(AFTER_NEGATIVE); print_char(' ');
  print_int(sizeof(values)); print_char(' ');
  print_int(LOW); print_char(' ');
  print_int(AFTER_LOW); print_char(' ');
  print_int(HIGH); print_char(' ');
  print_int(RESET);
  return 0;
}`);
  assert.equal(output, "4 5 -5 -4 28 -2147483648 -2147483647 2147483647 0");
});

test("C1-native rejects nonconstant and out-of-range enumerator values", async () => {
  for (const members of [
    "FIRST = variable",
    "FIRST = produce()",
    "FIRST = LATER, LATER = 1",
    "FIRST = (1, 2)",
    "FIRST = 3 / 0",
    "FIRST = 2147483648",
    "FIRST = 2147483647 + 1",
    "FIRST = -2147483647 - 2",
    "FIRST = 2147483647, NEXT"
  ]) {
    const compiled = await compile(`
int variable = 2;
int produce(void) { return 2; }
enum Example { ${members} };
int main(void) { return 0; }`);
    assert.equal(compiled.ok, false, members);
    assert.ok(compiled.errors.length, members);
  }
});

test("C0 keeps its existing enumerator initializer grammar", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const numeric = await compile("enum E { A = 3, B }; int main(void){return B;}", { subset });
    assert.equal(numeric.ok, true, subset);
    for (const initializer of ["1 + 2", "-1", "A + 2"]) {
      const computed = await compile(`enum E { A = 3, B = ${initializer} }; int main(void){return B;}`, { subset });
      assert.equal(computed.failureStage, "syntax", `${subset} ${initializer}`);
    }
  }
});

test("C1-native folds comparisons and logical negation to integer enum values", async () => {
  assert.equal(await runC(`
enum Comparison {
  EQUAL = 'A' == 65,
  UNEQUAL = EQUAL != 1,
  LESS = -3 < -2,
  GREATER = -3 > -2,
  LESS_EQUAL = 7 <= 7,
  GREATER_EQUAL = 7 >= 8,
  NOT_ZERO = !0,
  NOT_NEGATIVE = !-5,
  NEXT = !UNEQUAL + 2,
  AFTER_NEXT
};
int main(void) {
  print_int(EQUAL); print_char(' ');
  print_int(UNEQUAL); print_char(' ');
  print_int(LESS); print_char(' ');
  print_int(GREATER); print_char(' ');
  print_int(LESS_EQUAL); print_char(' ');
  print_int(GREATER_EQUAL); print_char(' ');
  print_int(NOT_ZERO); print_char(' ');
  print_int(NOT_NEGATIVE); print_char(' ');
  print_int(NEXT); print_char(' ');
  print_int(AFTER_NEXT);
  return 0;
}`), "1 0 1 0 1 0 1 0 3 4");
});

test("C1-native uses comparisons and logical negation in fixed array extents", async () => {
  assert.equal(await runC(`
int row[2 + (3 > 2)] = {4, 5, 6};
int main(void) {
  int matrix[][1 + (2 <= 3) + !(4 > 5)] = {{1, 2, 3}, {4, 5, 6}};
  print_int(row[2]); print_char(' ');
  print_int(sizeof(matrix)); print_char(' ');
  print_int(matrix[1][2]);
  return 0;
}`), "6 24 6");

  for (const extent of ["3 < 2", "!7", "1 + (n == 2)", "1 + !n", "1 + !(1 / 0)"]) {
    const compiled = await compile(`int main(void){int n=2;int a[${extent}];return 0;}`);
    assert.equal(compiled.failureStage, "syntax", extent);
  }
});

test("C0 still rejects comparison and logical negation in compile-time constants", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const expression of ["1 < 2", "!0"]) {
      const enumerator = await compile(`enum E { A = ${expression} }; int main(void){return A;}`, { subset });
      const extent = await compile(`int main(void){int a[1 + (${expression})];return 0;}`, { subset });
      assert.equal(enumerator.failureStage, "syntax", `${subset} enum: ${expression}`);
      assert.equal(extent.failureStage, "syntax", `${subset} array: ${expression}`);
    }
  }
});

test("C1-native short-circuits logical integer constants in enums and fixed array extents", async () => {
  assert.equal(await runC(`
enum Logic {
  SKIP_AND = 0 && (1 / 0),
  SKIP_OR = -9 || (1 / 0),
  TAKE_AND = -8 && 3,
  TAKE_FALSE = 7 && 0,
  TAKE_OR = 0 || -4,
  NESTED = (TAKE_OR && !SKIP_AND) || (1 / 0)
};
int row[2 + (NESTED || (1 / 0))] = {4, 5, 6};
int main(void) {
  int matrix[][3 + (0 && (1 / 0))] = {{1, 2, 3}, {4, 5, 6}};
  print_int(SKIP_AND); print_char(' ');
  print_int(SKIP_OR); print_char(' ');
  print_int(TAKE_AND); print_char(' ');
  print_int(TAKE_FALSE); print_char(' ');
  print_int(TAKE_OR); print_char(' ');
  print_int(NESTED); print_char(' ');
  print_int(row[2]); print_char(' ');
  print_int(sizeof(matrix)); print_char(' ');
  print_int(matrix[1][2]);
  return 0;
}`), "0 1 1 0 1 1 6 24 6");
});

test("C1-native logical constants reject evaluated arithmetic faults and unsupported operands", async () => {
  for (const expression of ["1 && (1 / 0)", "0 || (1 / 0)", "0 && f()", "1 || value"]) {
    const prefix = "int value=1; int f(void){return 1;} ";
    const enumerator = await compile(prefix + `enum E { A = ${expression} }; int main(void){return A;}`);
    const extent = await compile(prefix + `int main(void){int a[1 + (${expression})];return 0;}`);
    assert.equal(enumerator.failureStage, "syntax", `enum: ${expression}`);
    assert.equal(extent.failureStage, "syntax", `array: ${expression}`);
  }
});

test("C0 still rejects short-circuit operators in compile-time constants", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const expression of ["true && false", "false || true"]) {
      const enumerator = await compile(`enum E { A = ${expression} }; int main(void){return A;}`, { subset });
      const extent = await compile(`int main(void){int a[1 + (${expression})];return 0;}`, { subset });
      assert.equal(enumerator.failureStage, "syntax", `${subset} enum: ${expression}`);
      assert.equal(extent.failureStage, "syntax", `${subset} array: ${expression}`);
    }
  }
});

test("C1-native selects one ternary arm in enum constants and fixed array extents", async () => {
  assert.equal(await runC(`
enum Choice {
  WIDTH = 0 ? (1 / 0) : 3,
  HEIGHT = -1 ? 2 : (1 / 0),
  NESTED = 0 ? 9 : 0 ? (1 / 0) : WIDTH + HEIGHT,
  ZERO = 1 || (0 ? 7 : (1 / 0)) ? 0 : (1 / 0),
  NEXT
};
int matrix[][WIDTH == 3 ? WIDTH : (1 / 0)] = {{1, 2, 3}, {4, 5, 6}};
int main(void) {
  int row[0 ? (1 / 0) : HEIGHT] = {7, 8};
  print_int(WIDTH); print_char(' ');
  print_int(HEIGHT); print_char(' ');
  print_int(NESTED); print_char(' ');
  print_int(ZERO); print_char(' ');
  print_int(NEXT); print_char(' ');
  print_int(sizeof(matrix)); print_char(' ');
  print_int(matrix[1][2]); print_char(' ');
  print_int(row[1]);
  return 0;
}`), "3 2 5 0 1 24 6 8");
});

test("C1-native ternary constants reject selected faults and unsupported operands", async () => {
  const prefix = "int value=1; int f(void){return 1;} ";
  for (const expression of [
    "1 ? (1 / 0) : 2",
    "0 ? 2 : (1 / 0)",
    "(1 / 0) ? 1 : 2",
    "1 ? (2147483647 + 1) : 2",
    "0 ? 3 : value",
    "1 ? f() : 3"
  ]) {
    const enumerator = await compile(prefix + `enum E { A = ${expression} }; int main(void){return A;}`);
    const extent = await compile(prefix + `int main(void){int a[1 + (${expression})];return 0;}`);
    assert.equal(enumerator.failureStage, "syntax", `enum: ${expression}`);
    assert.equal(extent.failureStage, "syntax", `array: ${expression}`);
  }
  const zero = await compile("int main(void){int a[1 ? 0 : 2];return 0;}");
  assert.match(zero.errors[0].message, /positive length/);
});

test("C0 still rejects ternary operators in compile-time constants", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const enumerator = await compile("enum E { A = 1 ? 2 : 3 }; int main(void){return A;}", { subset });
    const extent = await compile("int main(void){int a[1 ? 2 : 3];return 0;}", { subset });
    assert.equal(enumerator.failureStage, "syntax", `${subset} enum`);
    assert.equal(extent.failureStage, "syntax", `${subset} array`);
  }
});

test("C1-native folds integer casts in enum constants and fixed array extents", async () => {
  assert.equal(await runC(`
enum Width {
  BYTE = (char)258,
  TAIL = (int)(char)-1,
  TRUTH = (int)(bool)-256,
  FALSEHOOD = (int)(bool)(char)256,
  NEXT
};
int table[(int)(char)259] = {11, 22, 33};
int main(void) {
  int row[(char)257 + (int)(bool)BYTE] = {44, 55};
  print_int(BYTE); print_char(' ');
  print_int(TAIL); print_char(' ');
  print_int(TRUTH); print_char(' ');
  print_int(FALSEHOOD); print_char(' ');
  print_int(NEXT); print_char(' ');
  print_int(sizeof(table)); print_char(' ');
  print_int(table[2]); print_char(' ');
  print_int(row[1]);
  return 0;
}`), "2 255 1 0 1 12 33 55");
});

test("C1-native constant casts reject pointer casts and nonconstant operands", async () => {
  for (const expression of ["(int*)1", "(int)(char*)0", "(int)value", "(char)(2147483647 + 1)"]) {
    const enumerator = await compile(`int value=1; enum E { A = ${expression} }; int main(void){return A;}`);
    const extent = await compile(`int value=1; int main(void){int a[1 + (${expression})];return 0;}`);
    assert.equal(enumerator.failureStage, "syntax", `enum: ${expression}`);
    assert.equal(extent.failureStage, "syntax", `array: ${expression}`);
  }
  const zero = await compile("int main(void){int a[(char)256];return 0;}");
  assert.match(zero.errors[0].message, /positive length/);
});

test("C0 still rejects casts in compile-time constants", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const enumerator = await compile("enum E { A = (int)2 }; int main(void){return A;}", { subset });
    const extent = await compile("int main(void){int a[(int)2];return 0;}", { subset });
    assert.equal(enumerator.failureStage, "syntax", `${subset} enum`);
    assert.equal(extent.failureStage, "syntax", `${subset} array`);
  }
});

test("C1-native resolves chained typedefs in constant casts and sizeof", async () => {
  assert.equal(await runC(`
typedef char Byte;
typedef Byte ByteAlias;
typedef int Word;
typedef Word WordAlias;
typedef bool Flag;
typedef Flag FlagAlias;
typedef ByteAlias *BytePointer;
typedef BytePointer BytePointerAlias;
enum {
  BYTE = (ByteAlias)259,
  MAX_BYTE = (WordAlias)(ByteAlias)-1,
  TRUTH = (FlagAlias)-8,
  FALSEHOOD = (FlagAlias)(ByteAlias)256,
  BYTE_SIZE = sizeof(const ByteAlias),
  INT_SIZE = sizeof(WordAlias),
  POINTER_SIZE = sizeof(BytePointerAlias)
};
int global[sizeof(BytePointerAlias) + INT_SIZE];
int main(void) {
  int row[(WordAlias)(ByteAlias)258 + (FlagAlias)BYTE] = {4, 5, 6};
  global[7] = 42;
  print_int(BYTE); print_char(' ');
  print_int(MAX_BYTE); print_char(' ');
  print_int(TRUTH); print_char(' ');
  print_int(FALSEHOOD); print_char(' ');
  print_int(BYTE_SIZE); print_char(' ');
  print_int(INT_SIZE); print_char(' ');
  print_int(POINTER_SIZE); print_char(' ');
  print_int(sizeof(global)); print_char(' ');
  print_int(global[7]); print_char(' ');
  print_int(sizeof(row)); print_char(' ');
  print_int(row[2]);
  return 0;
}`), "3 255 1 0 1 4 4 32 42 12 6");
});

test("C1-native rejects pointer casts and nonconstant objects through typedefs", async () => {
  const types = "typedef char Byte; typedef Byte *Pointer; typedef Pointer PointerAlias;";
  for (const expression of ["(PointerAlias)0", "(int)(PointerAlias)0", "(Byte)value"]) {
    const enumerator = await compile(`${types} int value=1; enum { A = ${expression} }; int main(void){return 0;}`);
    const extent = await compile(`${types} int value=1; int main(void){int a[1 + (${expression})];return 0;}`);
    assert.equal(enumerator.failureStage, "syntax", `enum: ${expression}`);
    assert.equal(extent.failureStage, "syntax", `array: ${expression}`);
  }
});

test("C0 still rejects typedef casts and sizeof in integer constant contexts", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    for (const expression of ["(Byte)2", "sizeof(Byte)"]) {
      const enumerator = await compile(`typedef char Byte; enum { A = ${expression} }; int main(void){return 0;}`, { subset });
      const extent = await compile(`typedef char Byte; int main(void){int a[${expression}];return 0;}`, { subset });
      assert.equal(enumerator.failureStage, "syntax", `${subset} enum: ${expression}`);
      assert.equal(extent.failureStage, "syntax", `${subset} array: ${expression}`);
    }
  }
});

test("goto jumps to a label in the same function", async () => {
  assert.equal(await runC("int main(void){int i=0;loop: i++; if(i<3) goto loop; print_int(i);return 0;}"), "3");
  assert.equal(await runC("int main(void){int s=1;goto done;s=2;done: print_int(s);return 0;}"), "1");

  // The reason goto survives in C: leaving nested loops in one step.
  assert.equal(
    await runC(`int main(void){int s=0;
for(int i=0;i<3;i++){for(int j=0;j<3;j++){if(i*j==2)goto out;s++;}}
out: print_int(s);return 0;}`),
    "5"
  );

  // Labels are per function, so the same name may appear in two of them.
  assert.equal(
    await runC(`int f(void){int i=0;again: i++; if(i<2) goto again; return i;}
int main(void){int i=0;again: i++; if(i<3) goto again; print_int(i*10+f());return 0;}`),
    "32"
  );

  const unknown = await compile("int main(void){goto nowhere;return 0;}");
  assert.equal(unknown.ok, false, "a jump to a label that does not exist must be reported");
  const duplicate = await compile("int main(void){a: a: return 0;}");
  assert.equal(duplicate.ok, false, "a repeated label must be reported");

  const c0 = await compile("int main(void){int i=0;loop: i++; if(i<3) goto loop; return 0;}", { subset: "C0-S4" });
  assert.equal(c0.ok, false, "goto is a native-profile extension");

  // A colon in a conditional expression and the switch labels are unaffected.
  assert.equal(await runC("int main(void){int a=1;int b=(a>0)?7:9;print_int(b);return 0;}"), "7");
  assert.equal(
    await runC("int main(void){int x=2;int r=0;switch(x){case 2:r=5;break;default:r=1;}print_int(r);return 0;}"),
    "5"
  );
});

+test("retained function addresses keep transitive callees in the emitted program", async () => {
  const compiled = await compile(`
typedef int (*callback)(void);
int leaf(void) { return 3; }
int target(void) { return leaf(); }
int unused(void) { callback selected = &target; return 0; }
int main(void) { print_int(7); return 0; }
`);
  assert.equal(await runCompiledC(compiled), "7");
});

test("a sliced array argument has the slice length and valid indices", async () => {
  const output = await runC(String.raw`
int inspect(int row[]) { return \length(row) * 100 + row[2]; }
int forward(int matrix[][3], int index) { return inspect(matrix[index]); }
int main(void) {
  int matrix[2][3] = {{1, 2, 3}, {4, 5, 6}};
  print_int(inspect(matrix[0]));
  print_int(forward(matrix, 1));
  return 0;
}
`);
  assert.equal(output, "303306");
});

test("heap array bounds follow the branch that actually ran", async () => {
  const program = condition => `
int main(void) {
  int* values = alloc_array(int, 4);
  if (${condition}) { values = alloc_array(int, 1); }
  values[3] = 42;
  print_int(values[3]);
  return 0;
}
`;
  for (const subset of ["C0-S4", "C1-NATIVE"]) {
    for (const delayedBranching of [false, true]) {
      const options = { subset, delayedBranching };
      assert.equal(await runC(program("false"), options), "42");
      assert.equal(await runC(program("true"), { ...options, haltCode: 5 }), "");
    }
  }
});

test("C1-native converts zero integer constant expressions in pointer contexts", async () => {
  const source = `
int *global = 2 - 2;
int *zeros[2] = {0, 1 - 1};
int *choose(int *p, int which) { return which ? 0 : p; }
int main(void) {
  int *p = 4 - 4;
  p = choose(0, 1);
  if (p == 0 && 0 == global && zeros[1] == (3 - 3) && (void *)0 == 0)
    print_int(42);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "42");
  for (const value of ["1", "value", "(value, 0)"]) {
    const result = await compile(`int main(void) { int value = 0; int *p = ${value}; return 0; }`);
    assert.equal(result.ok, false, value);
  }
  assert.equal((await compile("int main(void) { int *p = 0; return 0; }", { subset: "C0-S4" })).ok, false);
});

test("C1-native decays fixed arrays and array parameters to their first element", async () => {
  const source = `
int global[3] = {1, 2, 3};
int *base = global;
int sum(int *p) { return p[0] + p[1] + p[2]; }
int forward(int a[]) { int *p = a; return sum(p) + *(a + 2); }
int main(void) {
  int a[3] = {4, 5, 6};
  int *p = a;
  int matrix[2][3] = {{8, 9, 10}, {1, 2, 3}};
  int *row = matrix[1];
  p[0] = 7;
  if (sum(row) == sum(base)) print_int(forward(a) + sum(global) + sizeof(a));
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "42");
  }
  const outOfBounds = "int bad(int a[]) { int *p = a; return p[2]; } int main(void) { int a[2]; return bad(a); }";
  await runC(outOfBounds, { haltCode: 5 });
  await runC("int main(void) { int m[4][2]; int *row = m[1]; return row[2]; }", { haltCode: 5 });
  const incompatible = "int main(void) { int a[2][2]; int *p = a; return 0; }";
  assert.equal((await compile(incompatible)).ok, false);
  const discardsConst = "int main(void) { const int a[2] = {1, 2}; int *p = a; p[1] = 7; return 0; }";
  assert.match((await compile(discardsConst)).errors[0].message, /const array/);
  const decay = "int main(void) { int a[2]; int *p = a; return 0; }";
  assert.equal((await compile(decay, { subset: "C0-S4" })).ok, false);
});

test("C1-native union members share storage, including through aliases and copies", async () => {
  const source = `
struct pair { int first; int second; };
union cell { int value; unsigned bits; struct pair pair; };
typedef union cell Cell;
int main(void) {
  Cell u = {.pair = {1, 2}};
  Cell copy;
  Cell *p = &u;
  p->pair.first = 42;
  copy = u;
  print_int(copy.pair.first);
  print_int(copy.pair.second);
  print_int(sizeof(union cell));
  p->value = 17;
  print_int((int)u.bits);
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { expectNormalExit: true, delayedBranching }), "422817");
  }
  const narrow = `
union narrow { char c; short s; };
int main(void) {
  union narrow a[2];
  union narrow *p = a;
  p[1].s = 321;
  int stride = (int)&a[1] - (int)&a[0];
  if (sizeof(union narrow) == 2 && stride == 2 && stride == (int)(p + 1) - (int)p) print_int(a[1].s);
  return 0;
}`;
  assert.equal(await runC(narrow, { expectNormalExit: true }), "321");
  for (const program of [
    "union U { int a; int b; }; int main(void) { union U u = {1, 2}; return 0; }",
    "union U { int a; }; int main(void) { union U u; return u.b; }",
    "union U { int a; }; struct U { int b; }; int main(void) { return 0; }",
    "union U { int a; }; union V { int a; }; int main(void) { union U u; union V v; u = v; return 0; }"
  ]) assert.equal((await compile(program)).ok, false, program);
  assert.equal((await compile(source, { subset: "C0-S4" })).ok, false);
});

test("array aliases retain the length of their allocation through a loop", async () => {
  const program = String.raw`
int main(void) {
  int* values = alloc_array(int, 4);
  values[3] = 42;
  int* original = values;
  int count = 0;
  while (count < 2) {
    values = alloc_array(int, count + 1);
    count++;
  }
  //@assert \length(original) == 4 && \length(values) == 2;
  print_int(original[3]);
  return 0;
}
`;
  for (const subset of ["C0-S4", "C1-NATIVE"]) assert.equal(await runC(program, { subset }), "42");
});

test("a zero-length allocation has no valid index", async () => {
  for (const subset of ["C0-S4", "C1-NATIVE"]) {
    for (const length of ["0", "length"]) {
      const source = `int main(void) {
  int length = 0;
  int* data = alloc_array(int, ${length});
  print_int(data[0]);
  return 0;
}`;
      assert.equal(await runC(source, { subset, haltCode: 5 }), "");
    }
  }
});

test("native pointers with mixed origins check heap array bounds on the heap path", async () => {
  const program = (condition, index) => `
int main(void) {
  int scalar = 42;
  int* selected = alloc_array(int, 4);
  selected[3] = 21;
  if (${condition}) { selected = &scalar; }
  int* copied = selected;
  print_int(copied[${index}]);
  return 0;
}
`;
  assert.equal(await runC(program("true", 0)), "42");
  assert.equal(await runC(program("false", 3)), "21");
  assert.equal(await runC(program("false", 4), { haltCode: 5 }), "");
});

test("indices computed by a function call preserve fixed and heap array addresses", async () => {
  const program = `
int second(void) { return 1; }
int main(void) {
  int fixed[2] = { 0, 21 };
  int* heap = alloc_array(int, 2);
  heap[1] = 21;
  print_int(fixed[second()]);
  print_int(heap[second()]);
  return 0;
}
`;
  for (const subset of ["C0-S4", "C1-NATIVE"]) {
    for (const delayedBranching of [false, true]) {
      assert.equal(await runC(program, { subset, delayedBranching }), "2121");
    }
  }
});

test("compound assignments preserve the old value and its location across a call", async () => {
  const program = `
int total = 40;
int increment(void) { return 2; }
int main(void) {
  int local = 40;
  int values[1] = {40};
  total += increment();
  local += increment();
  values[0] += increment();
  print_int(total);
  print_int(local);
  print_int(values[0]);
  return 0;
}
`;
  for (const subset of ["C0-S4", "C1-NATIVE"]) {
    for (const delayedBranching of [false, true]) {
      assert.equal(await runC(program, { subset, delayedBranching }), "424242");
    }
  }
});

test("explicit multidimensional initializer groups preserve omitted cells", async () => {
  const output = await runC(String.raw`
int global[][3] = {{3}, {4}};
string names[2][2] = {{"a"}, {"b"}};
int main(void) {
  int local[2][3] = {{1}, {2}};
  int flat[2][3] = {6, 7, 8, 9};
  int mixed[2][3] = {1, {2}, 3, {4}};
  assert(\length(global) == 2);
  assert(global[0][1] == 0 && global[1][0] == 4);
  assert(local[0][1] == 0 && local[1][0] == 2);
  assert(flat[0][2] == 8 && flat[1][0] == 9 && flat[1][1] == 0);
  assert(mixed[0][1] == 2 && mixed[1][0] == 4 && mixed[1][1] == 0);
  print_string(names[0][1]);
  print_string(names[1][0]);
  print_int(42);
  return 0;
}
`);
  assert.equal(output, "b42");
  const excess = await compile("int main(void) { int a[2][2] = {{1, 2, 3}}; return 0; }");
  assert.equal(excess.failureStage, "semantic");
  assert.ok(excess.errors.some(error => /more elements/.test(error.message)));
});

test("C1-native indexes packed signed and unsigned narrow arrays, pointers and heap values", async () => {
  const output = await runC(`
unsigned char guard[] = { 255 };
short matrix[2][3] = { { -32768, -1, 0 }, { 32, 32767 } };
unsigned short wide[2] = { 65535, 32768 };
signed char text[] = { -128, 127 };
unsigned short last(unsigned short values[]) { print_int(sizeof(values)); print_char(' '); return values[1]; }
int main(void) {
  signed char local[2][2] = {{-1, 2}, {3, -128}};
  short *p = &matrix[0][0];
  *(p + 1) = -7;
  unsigned short *q = alloc_array(unsigned short, 3);
  q[0] = 1; q[1] = 65535; q[2] = 2;
  print_int(sizeof(matrix)); print_char(' ');
  print_int(p[0]); print_char(' '); print_int(matrix[0][1]); print_char(' ');
  print_int(matrix[1][1]); print_char(' '); print_int(matrix[1][2]); print_char(' ');
  print_int(local[1][1]); print_char(' '); print_int(text[0]); print_char(' ');
  print_int(guard[0]); print_char(' '); print_int(wide[0]); print_char(' '); print_int(last(wide)); print_char(' ');
  print_int(q[0]); print_char(' '); print_int(q[1]); print_char(' '); print_int(q[2]);
  return 0;
}`, { expectNormalExit: true });
  assert.equal(output, "12 -32768 -7 32767 0 -128 -128 255 65535 4 32768 1 65535 2");
});

test("C1-native reloads aliased narrow scalars with their declared signedness", async () => {
  const output = await runC(`
short global = -1;
int one(void) { return 1; }
int main(void) {
  short *a = &global;
  unsigned char local = 255;
  unsigned char *b = &local;
  *a = 5; *b = 128;
  print_int(global); print_char(' '); print_int(local); print_char(' ');
  *a = -9;
  print_int(global += one()); print_char(' '); print_int((*b)++); print_char(' '); print_int(local);
  return 0;
}`, { expectNormalExit: true });
  assert.equal(output, "5 128 -8 128 129");
});

test("C1-native evaluates fixed array extents before laying out storage", async () => {
  const output = await runC(`
enum { SIZE = 3 };
int global[][0x2 + 1] = {{1, 2, 3}, {4, 5, 6}};
int last(int matrix[][2 * 2 - 1]) { return matrix[1][2]; }
int main(void) {
  int local[+(2 * 3 - 1)] = {1, 2, 3, 4, 5};
  char bytes[((~(-4)) << 1) | 1];
  int letters['D' - 'A'] = {7, 8, 9};
  int shifts[(((27 / 3) >> 1) ^ 1) + (7 % 5 & 3)];
  int legacy[SIZE];
  print_int(sizeof(global)); print_char(' ');
  print_int(last(global)); print_char(' ');
  print_int(sizeof(local)); print_char(' ');
  print_int(local[4]); print_char(' ');
  print_int(sizeof(bytes)); print_char(' ');
  print_int(letters[2]); print_char(' ');
  print_int(sizeof(shifts)); print_char(' ');
  print_int(sizeof(legacy));
  return 0;
}`);
  assert.equal(output, "24 6 20 5 7 9 28 12");
});

test("C1-native rejects invalid fixed array extents", async () => {
  for (const extent of [
    "n + 1", "fixed + 1", "f()", "n = 2", "(1, 2)", '"3"',
    "2 - 2", "1 - 3", "2147483647 + 1", "1073741824 * 2",
    "1 << 32", "4 / (2 - 2)", "4 % 0", "(-2147483647 - 1) % -1"
  ]) {
    const compiled = await compile(`
int f(void) { return 2; }
int main(void) {
  int n = 2;
  const int fixed = 2;
  int a[${extent}];
  return 0;
}`);
    assert.equal(compiled.ok, false, extent);
    assert.ok(compiled.errors.length, extent);
  }
  const shape = await compile("int a[32768 * 2][32768];int main(void){return 0;}");
  assert.equal(shape.failureStage, "syntax");
  assert.match(shape.errors[0].message, /dimensions exceed/);
});

test("C1-native uses native sizeof type results in fixed array extents", async () => {
  const output = await runC(`
int matrix[][sizeof(int) / sizeof(char)] = {{1, 2, 3, 4}, {5, 6, 7, 8}};
int main(void) {
  char bytes[(sizeof(char *) + 2 * sizeof(char))];
  int flags[sizeof(bool) + 2];
  char qualified[sizeof(void *) + sizeof(const char)];
  bytes[5] = 'Z';
  flags[2] = matrix[1][3];
  print_int(sizeof(matrix)); print_char(' ');
  print_int(sizeof(bytes)); print_char(' ');
  print_int(sizeof(flags)); print_char(' ');
  print_int(flags[2]); print_char(' ');
  print_char(bytes[5]); print_char(' ');
  print_int(sizeof(qualified)); print_char(' ');
  print_int(sizeof(void *)); print_char(' ');
  print_int(sizeof(const char));
  return 0;
}`);
  assert.equal(output, "32 6 12 8 Z 5 4 1");
});

test("C1 bool and _Bool use one byte and normalize stored integer values", async () => {
  const source = `
typedef _Bool Flag;
struct Flags { Flag first; char marker; bool last; };
Flag global[3] = { 256, 0, -1 };
_Static_assert(sizeof(Flag) == 1, "byte bool");
int main(void) {
  struct Flags pair[2];
  Flag local[3] = { 0, 0, 0 };
  Flag *p = local;
  p[1] = 256;
  pair[0].marker = 47;
  pair[0].first = (bool)(-256);
  pair[0].last = (_Bool)0;
  print_int(sizeof(local)); print_char(' ');
  print_int(sizeof(global)); print_char(' ');
  print_int(sizeof(pair)); print_char(' ');
  print_int((int)&pair[0].last - (int)&pair[0].first); print_char(' ');
  print_int((int)local[0] + 2 * (int)local[1] + 4 * (int)local[2]); print_char(' ');
  print_int((int)global[0] + 2 * (int)global[1] + 4 * (int)global[2]); print_char(' ');
  print_int((int)pair[0].first + pair[0].marker + (int)pair[0].last);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "3 3 6 2 2 5 48");
  assert.equal((await compile('bool values[3] = "ok"; int main(void){return 0;}')).ok, false);
  assert.equal((await compile('int main(void){_Bool values[2];return 0;}', { subset: "C0-S4" })).ok, false);
});

test("sizeof does not bypass fixed array extent validation or change C0", async () => {
  for (const extent of ["sizeof(char) - 1", "sizeof(void)"]) {
    const invalid = await compile(`int main(void){int a[${extent}];return 0;}`);
    assert.equal(invalid.failureStage, "syntax", extent);
  }
  assert.equal((await compile("int main(void){return sizeof(void);}")).failureStage, "syntax");
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const compiled = await compile("int main(void){int a[sizeof(int)];return 0;}", { subset });
    assert.equal(compiled.failureStage, "syntax", subset);
  }
});

test("C1-native uses visible enum constants in fixed array extent expressions", async () => {
  assert.equal(await runC(`
enum { ROWS = 2, COLS = 3 };
int grid[ROWS][COLS + 1] = {{1}, {2, 3, 4, 5}};
int right(int matrix[][COLS + 1]) { return matrix[ROWS - 1][COLS]; }
int main(void) {
  { int COLS = 8; }
  for (int COLS = 8; ; ) { break; }
  switch (0) { case 0: ; int COLS = 8; break; }
  char bytes[ROWS * (COLS + 1)];
  bytes[7] = 'A';
  print_int(sizeof(grid)); print_char(' ');
  print_int(right(grid)); print_char(' ');
  print_int(sizeof(bytes)); print_char(' ');
  print_char(bytes[7]);
  return 0;
}`), "32 5 8 A");
});

test("C1-native does not treat a shadowing object as an enum array extent", async () => {
  for (const extent of ["SIZE", "SIZE + 1"]) {
    for (const code of [
      `int main(void) { int SIZE = 2; int a[${extent}]; return 0; }`,
      `int main(void) { { const int SIZE = 2; int a[${extent}]; } return 0; }`,
      `int f(int SIZE, int a[][${extent}]) { return 0; } int main(void) { return 0; }`,
      `int main(void) { for (int SIZE = 2; ; ) { int a[${extent}]; break; } return 0; }`,
      `int main(void) { switch (0) { case 0: ; int SIZE = 2; break; default: ; int a[${extent}]; } return 0; }`
    ]) {
      const compiled = await compile(`enum { SIZE = 3 }; ${code}`);
      assert.equal(compiled.failureStage, "syntax", code);
    }
  }
});

test("C0 retains its fixed array extent grammar", async () => {
  for (const subset of ["C0-S0", "C0-S1", "C0-S2", "C0-S3", "C0-S4"]) {
    const expression = await compile("int main(void){int a[2 * 3];return 0;}", { subset });
    assert.equal(expression.failureStage, "syntax", subset);
    const enumExpression = await compile("enum { SIZE = 3 }; int main(void){int a[SIZE + 1];return 0;}", { subset });
    assert.equal(enumExpression.failureStage, "syntax", subset);
  }
  assert.equal(await runC("int main(void){int a[6];a[5]=7;print_int(a[5]);return 0;}", { subset: "C0-S4" }), "7");
});

test("consecutive loop invariants all run before each while or for test", async () => {
  for (const loop of [
    `
    //@loop_invariant below(i, 1, 1);
    //@loop_invariant i >= 0;
    while (i < 3) i++;
    `,
    `
    switch (i) {
      case 0:
        //@loop_invariant below(i, 1, 1);
        //@loop_invariant i >= 0;
        for (; i < 3; i++) {}
        break;
    }
    `
  ]) {
    const compiled = await compile(`
bool below(int i, int x, int y) { return i < x + y; }
int main(void) {
  int i = 0;
  ${loop}
  return 0;
}
`);
    assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));
    const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
    assert.equal(engine.assemble(compiled.asm).ok, true);
    const result = engine.go(2000);
    assert.equal(result.exception, true);
    assert.match(result.message, /code = 2$/);
  }
});

test("C1 o32 record layout uses member alignment, internal and trailing padding, and byte strides", async () => {
  const compiled = await compile(`
struct Triple { signed char a; unsigned char b; signed char c; };
struct Sample { char tag; short reading; char end; };
union Small { struct Triple triple; short word; };
struct Header { char lead; struct Triple rgb; struct Sample sample; int serial; char last; };
int main(void) {
  struct Header h;
  struct Triple a[3];
  struct Sample b[2];
  union Small u;
  print_int(sizeof(struct Triple)); print_char(' ');
  print_int(sizeof(struct Sample)); print_char(' ');
  print_int(sizeof(union Small)); print_char(' ');
  print_int(sizeof(struct Header)); print_char(' ');
  print_int((int)&h.rgb - (int)&h); print_char(' ');
  print_int((int)&h.sample - (int)&h); print_char(' ');
  print_int((int)&h.sample.reading - (int)&h); print_char(' ');
  print_int((int)&h.sample.end - (int)&h); print_char(' ');
  print_int((int)&h.serial - (int)&h); print_char(' ');
  print_int((int)&h.last - (int)&h); print_char(' ');
  print_int((int)&u.word - (int)&u.triple); print_char(' ');
  print_int((int)&a[2] - (int)&a[0]); print_char(' ');
  print_int((int)&b[1] - (int)&b[0]); print_char(' ');
  print_int(sizeof(a));
  return 0;
}`);
  assert.equal(await runCompiledC(compiled, { expectNormalExit: true }), "3 6 4 20 1 4 6 8 12 16 0 6 6 9");
});

test("C1 checks o32 object and frame sizes in bytes before allocating or emitting code", async () => {
  const big = "struct Big { char payload[1500000000]; };";
  // An uninstantiated record needs no target memory to evaluate sizeof.
  assert.equal(await runC(big + "int main(void){print_int(sizeof(struct Big));return 0;}"), "1500000000");
  for (const source of [
    big + "struct Big tooBig[2]; int main(void){return 0;}",
    big + "int main(void){struct Big tooBig[2];return 0;}",
    big + "struct Big inferred[] = { [1] = { { 0 } } }; int main(void){return 0;}",
    "struct Big; extern struct Big declaredEarly[2]; " + big + "int main(void){return 0;}",
    "char matrix[65536][65536]; int main(void){return 0;}",
    "int main(void){int a[300000000];int b[300000000];return 0;}",
    "int main(void){char fitsBeforeSavedRegisters[2147483632];return 0;}"
  ]) {
    const result = await compile(source);
    assert.equal(result.ok, false, source);
    assert.match(result.errors[0].message, /o32 (?:layout |object )?size/);
    assert.ok(!result.asm, source);
  }
});

test("C1 o32 record sizes agree in integer constant expressions, global initializers, and MIPS execution", async () => {
  const source = `
struct S { short x; char tag; short y; };
typedef struct S Sample;
union U { char c; short s; };
enum { COUNT = sizeof(Sample) / sizeof(union U) };
_Static_assert(sizeof(struct S) == 6, "natural struct layout");
int globals[COUNT];
int stride = sizeof(union U);
int main(void) { print_int(sizeof(globals)); print_char(' '); print_int(stride); return 0; }`;
  assert.equal(await runC(source, { expectNormalExit: true }), "12 2");
  for (const use of ["int n = sizeof(struct Forward);", "int size(void){return sizeof(struct Forward);}"]) {
    assert.equal((await compile("struct Forward; " + use + " int main(void){return 0;}")).ok, false, use);
  }
});

test("C1 o32 record array members retain their full extent and support nested subscripting", async () => {
  const source = `
struct Dot { signed char x; short y; };
struct Envelope { char tag; char bytes[3]; short grid[2][3]; struct Dot points[2]; char end; };
int main(void) {
  struct Envelope a[2];
  struct Envelope *p = &a[1];
  p->bytes[2] = 99;
  p->grid[1][2] = -300;
  p->points[1].x = -7;
  p->points[1].y = 210;
  p->end = 31;
  print_int(sizeof(*p)); print_char(' '); print_int(sizeof(p->bytes)); print_char(' ');
  print_int(sizeof(p->grid)); print_char(' '); print_int(sizeof(p->grid[1])); print_char(' ');
  print_int((int)&p->bytes[0] - (int)p); print_char(' '); print_int((int)&p->grid[1][2] - (int)p); print_char(' ');
  print_int((int)&p->points[1].y - (int)p); print_char(' '); print_int((int)&p->end - (int)p); print_char(' ');
  print_int(a[1].bytes[2] + a[1].grid[1][2] + a[1].points[1].x + a[1].points[1].y + a[1].end);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "26 3 12 6 1 14 22 24 33");
});

test("C1 copies odd-sized and halfword-aligned records without changing adjacent array elements", async () => {
  const compiled = await compile(`
struct Triple { signed char a; unsigned char b; signed char c; };
struct Sample { char tag; short reading; unsigned char end; };
struct Triple global[3];
int main(void) {
  struct Triple a[3] = {{-1, 200, -3}, {4, 5, 6}, {77, 8, 9}};
  struct Sample b[3] = {{2, -300, 201}, {3, 400, 202}, {88, 500, 203}};
  struct Triple *p = a;
  struct Sample *q = b;
  p[1] = *p;
  p[0].a = 19;
  p[1].b += 5;
  q[1] = *q;
  q[1].reading += 17;
  global[2].a = 43;
  global[1] = p[1];
  print_int(global[1].a); print_char(' '); print_int(global[1].b); print_char(' ');
  print_int(global[1].c); print_char(' '); print_int(global[2].a); print_char(' ');
  print_int(a[2].a); print_char(' '); print_int(b[1].reading); print_char(' ');
  print_int(b[1].end); print_char(' '); print_int(b[2].tag); print_char(' ');
  print_int((int)(p + 1) - (int)p); print_char(' '); print_int((int)(q + 1) - (int)q);
  return 0;
}`);
  for (const delayedBranching of [false, true]) {
    assert.equal(await runCompiledC(compiled, { delayedBranching, expectNormalExit: true }), "-1 205 -3 43 77 -283 201 88 3 6");
  }
});

test("C1 heap arrays of three-byte records use byte strides through pointer updates", async () => {
  const source = `
struct Pixel { unsigned char r, g, b; };
int main(void) {
  struct Pixel *base = alloc_array(struct Pixel, 3);
  struct Pixel *p = base;
  p++;
  p->r = 201; p->g = 202; p->b = 203;
  ++p;
  *p = *(p - 1);
  p->b = 17;
  struct Pixel *one = alloc(struct Pixel);
  one->b = 41;
  print_int((int)p - (int)base); print_char(' ');
  print_int(base[0].b); print_char(' ');
  print_int(base[1].b + base[2].r + base[2].g + p->b + one->b);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "6 0 664");
});

test("C0-S4 record fields retain their existing storage and access semantics", async () => {
  const source = `
struct C { char first; char second; bool mark; };
struct C *make(void) {
  struct C *p = alloc(struct C);
  p->first = 'A'; p->second = 'B'; p->mark = true;
  return p;
}
int main() {
  struct C *p = make();
  print_char(p->first); print_char(p->second); if (p->mark) print_char('C');
  return 0;
}`;
  const compiled = await compile(source, { subset: "C0-S4" });
  // An independent MIPS reader checks the legacy physical offsets even when
  // the native profile packs the same sequence of char members into bytes.
  const asm = compiled.asm.replace(/^main:$/m, "c0_main:") + `
.text
main:
  addiu $sp, $sp, -16
  jal make
  nop
  addiu $sp, $sp, 16
  move $t0, $v0
  lw $a0, 0($t0)
  li $v0, 11
  syscall
  lw $a0, 4($t0)
  syscall
  lw $a0, 8($t0)
  li $v0, 1
  syscall
  j c0_main
  nop
`;
  assert.equal(await runCompiledC({ ...compiled, asm }, { expectNormalExit: true }), "AB1ABC");
});

test("C1 initializes array members and applies string defaults only to the selected union member", async () => {
  const source = `
struct Names { string words[2]; };
struct Counts { int x; int y; };
union Choice { struct Names names; struct Counts counts; };
struct Mixed { char key[3]; short grid[2][2]; union Choice u; };
int main(void) {
  struct Mixed a[3] = { [1] = { "abc", { {2,3}, {[1]=-27} }, { .counts = {42} } },
                         [2] = { .u = { .names = { { [1]="end" } } } } };
  char *first = a[0].u.names.words[1];
  char *missing = a[2].u.names.words[0];
  if (first && missing) print_int(1);
  print_char(a[1].key[2]); print_char(' '); print_int(a[1].grid[1][0] + a[1].grid[1][1]);
  print_char(' '); print_int(a[1].u.counts.x + a[1].u.counts.y);
  print_char(' '); print_string(a[2].u.names.words[1]);
  return 0;
}`;
  assert.equal(await runC(source, { expectNormalExit: true }), "1c -27 42 end");
});

test("C1 emits bounded code for zeroing and copying large records", async () => {
  const program = bytes => `
struct Block { char stamp; char payload[${bytes}]; };
int main(void) {
  struct Block a[3] = { [1]={7,{1}} };
  a[1].payload[${bytes - 1}] = 17;
  a[0] = a[1];
  a[1].payload[0] = 99;
  print_int(a[0].stamp + a[0].payload[0] + a[0].payload[${bytes - 1}] + a[2].stamp);
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(program(300), { delayedBranching, expectNormalExit: true }), "25");
  }
  const large = await compile(program(100000));
  assert.equal(large.ok, true, JSON.stringify(large.errors));
  assert.ok(large.asm.split("\n").length < 300);
  const engine = await createJavaScriptEngine();
  const assembled = engine.assemble(large.asm);
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors));
});

test("native local structs initialize, copy independently and retain pointer aliases", async () => {
  const source = `
struct Point { int x, y; };
struct Pair { struct Point a; struct Point b; };
int seven(void) { return 7; }
int main(void) {
  struct Point p = { 1, 2 }, q;
  q = p;
  q.x += 5;
  print_int(q.x + q.y); print_char(' ');
  struct Point r = { 3, 4 };
  struct Point *pp = &r;
  pp = &*pp;
  pp->x = 10;
  print_int(pp->x + pp->y); print_char(' ');
  struct Pair v = { p, { seven() } };
  struct Pair w = v;
  struct Point items[2];
  int index = 0;
  items[index++] = w.b = v.a;
  v.a.x = 99;
  print_int(items[0].x + w.b.y + v.b.y + index);
  return 0;
}`;
  for (const delayedBranching of [false, true]) {
    assert.equal(await runC(source, { delayedBranching, expectNormalExit: true }), "8 14 4");
  }
  const declaration = "struct P { int x; }; int main(void){struct P p;return 0;}";
  assert.equal((await compile(declaration, { subset: "C0-S4" })).ok, false);
  for (const body of ["struct P p = {1,2};", "struct P p = 3;", "struct U u;", "struct P p; p += p;",
    "struct P p = {[0]=2};", "struct P p = {.unknown=1};", "struct P p, q; (p=q).x=1;",
    "struct P p, q; return p == q;", "struct P p; return (int)p;"]) {
    assert.equal((await compile(`struct P {int x;}; struct U; int main(void){${body} return 0;}`)).ok, false, body);
  }
});

test("native block-scope struct compound literals have addressable frame storage", async () => {
  const source = `
struct P { int x, y; };
int main(void) {
  int i = 0;
  struct P *p = &(struct P){ i++, 8 };
  p->x += 3;
  struct P q = (struct P){ .y = p->y, .x = p->x };
  struct P a[] = { [2] = q, { .y = 3 }, [1] = { 7 } };
  print_int(q.x + q.y + (struct P){ i }.x);
  print_char(' ');
  print_int(sizeof(a) + a[0].x + a[1].x + a[2].y + a[3].y);
  struct P *again = NULL;
  int visits = 0;
repeat:
  again = &(struct P){ again != NULL ? again->x + 1 : 10 };
  if (++visits < 3) goto repeat;
  print_char(' '); print_int(again->x);
  print_char(' '); print_int(sizeof (struct P){ ++visits }.x + visits);
  return 0;
}`;
  assert.equal(await runC(source, { delayedBranching: true, expectNormalExit: true }), "12 50 12 7");
});

test("native array compound literals infer shape, decay and retain their block object", async () => {
  const source = `
    struct Pair { short a; short b; };
    int seen = 0;
    int next(void) { return ++seen; }
    int main(void) {
      int *p = (int[]){10, 32, 0};
      int *prior = 0;
      int lap = 0;
    again:
      p[2] = (int[3]){[2] = next()}[2];
      int *same = (int[]){lap};
      if (lap == 0) { prior = same; ++lap; goto again; }
      print_int(p[0] + p[1]); print_int(p[2]);
      print_int(prior == same && *prior == 1);
      print_int(sizeof (short[]){next(), 0});
      print_int(sizeof(char[2][3]));
      print_int((int[][2]){{1,2},{3,4}}[1][0]);
      print_int(++(struct Pair[]){{4,6}}[0].b);
      print_int(((char[]){"hi"})[1] == 'i');
      print_int(seen);
      return 0;
    }`;
  assert.equal(await runC(source, { expectNormalExit: true }), "4221463712");
  await runC("int main(void){int *p=(int[]){1,2};return p[2];}", { haltCode: 5 });
  assert.equal((await compile("int main(void){return (int[1]){1,2}[0];}")).ok, false);
  assert.equal((await compile("int main(void){return (int[]){1}[0];}", { subset: "C0-S4" })).ok, false);
});

test("plain integer arrays and single structs still behave", async () => {
  assert.equal(
    await runC("int main(void){int a[3];a[0]=1;a[1]=2;a[2]=3;print_int(a[0]+a[1]*10+a[2]*100);return 0;}"),
    "321"
  );
  assert.equal(
    await runC(`struct P{int x;int y;};
int main(void){struct P* p = alloc(struct P);p->x=2;p->y=5;print_int(p->x*p->y);return 0;}`),
    "10"
  );
});

test("lazy Mini-C diagnostic translator localizes static, pattern and preprocessor diagnostics in PT-PT while keeping English verbatim", async () => {
  const compilerSource = await readFile(new URL("../assets/js/app-modules/17-mini-c-compiler.js", import.meta.url), "utf8");
  const start = compilerSource.indexOf("  const MINI_C_DIAG_PT =");
  const end = compilerSource.indexOf("  registry.miniCCompiler = Object.freeze({", start);
  assert.ok(start >= 0 && end > start, "WebMarsMiniCDiagnosticsI18n block must exist inside 17-mini-c-compiler.js");
  const scope = { window: undefined };
  vm.runInNewContext(compilerSource.slice(start, end), { window: undefined, globalThis: scope, Object, String });
  const translator = scope.WebMarsMiniCDiagnosticsI18n;
  assert.equal(typeof translator?.translate, "function");
  assert.equal(translator.translate("Missing required function 'main'.", "en"), "Missing required function 'main'.");
  assert.equal(translator.translate("Missing required function 'main'.", "pt"), "Falta a função obrigatória 'main'.");
  assert.equal(translator.translate("Variadic macros require the C99 profile.", "pt"), "Macros variádicas requerem o perfil C99.");
  assert.equal(
    translator.translate("Tag 'Foo' was already declared as 'struct'.", "pt"),
    "A etiqueta 'Foo' já foi declarada como 'struct'."
  );
  const runtimeSource = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  assert.match(runtimeSource, /globalThis\.WebMarsMiniCDiagnosticsI18n/);
  const fnMatch = runtimeSource.match(/^function translateDiagnosticMessage\(message\) \{[\s\S]*?^\}/m);
  assert.ok(fnMatch, "translateDiagnosticMessage must exist in 20-app-runtime.js");
  const runtimeCtx = vm.createContext({
    getI18nApi: () => ({ getLanguage: () => "pt" }),
    translateText: (text) => text,
    globalThis: { WebMarsMiniCDiagnosticsI18n: translator }
  });
  assert.equal(
    vm.runInContext(`${fnMatch[0]}\ntranslateDiagnosticMessage("Missing required function 'main'.");`, runtimeCtx),
    "Falta a função obrigatória 'main'."
  );
});
