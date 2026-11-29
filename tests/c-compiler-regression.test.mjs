// Behavioural regressions for the Mini-C compiler.
//
// Successful cases compile, assemble and run, then compare the printed value.
import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine, loadMiniCCompiler, loadScripts } from "./helpers/engines.mjs";

let compiler = null;

async function compile(source, { subset = "C1-NATIVE" } = {}) {
  compiler ||= await loadMiniCCompiler();
  return compiler.compile(source, {
    sourceName: "regression.c",
    subset,
    targetAbi: "o32",
    emitComments: false,
    useLibrarySources: {}
  });
}

async function runC(source, { subset = "C1-NATIVE", ...runtimeOptions } = {}) {
  return runCompiledC(await compile(source, { subset }), runtimeOptions);
}

async function runCompiledC(compiled, { delayedBranching = false, haltCode } = {}) {
  assert.equal(compiled.ok, true, `did not compile: ${JSON.stringify(compiled.errors)}`);
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 0x7fffffff, delayedBranching }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: "regression.s" });
  assert.equal(assembled.ok, true, `invalid assembly: ${JSON.stringify(assembled.errors)}`);

  let output = "";
  let terminal;
  for (let step = 0; step < 200000 && !engine.getSnapshot().halted; step += 1) {
    const result = engine.step({ includeSnapshot: false });
    assert.equal(result.ok, true, result.message || "execution failed");
    assert.notEqual(result.waitingForInput, true, "unexpected input request");
    if (result.runIo) output += result.message;
    if (result.done) terminal = result;
  }
  assert.equal(engine.getSnapshot().halted, true, "program did not halt");
  if (haltCode !== undefined) {
    assert.equal(terminal?.exception, true);
    assert.match(terminal.message, new RegExp(`code = ${haltCode}$`));
  }
  return output.trim();
}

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
