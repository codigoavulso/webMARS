// Small, synchronous editor metadata; the compiler engine loads on demand.
(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.miniCInterface) return;
  const defaultTemplate = [
    "#include <stdio.h>", "", "int fact(int n) {", "  if (n <= 1) return 1;",
    "  return n * fact(n - 1);", "}", "", "int main(void) {",
    "  int value = fact(5);", "  print_int(value);", "  print_char(10);",
    "  return 0;", "}", ""
  ].join("\n");
  function deriveGeneratedAsmName(fileName = "untitled.c") {
    const baseName = String(fileName || "untitled.c").trim().replace(/\\/g, "/").split("/").pop() || "untitled.c";
    const stem = baseName.replace(/\.[^.]+$/g, "");
    return `${stem || "program"}.generated.s`;
  }
  function load() {
    if (typeof registry.miniCCompiler?.compile === "function") return Promise.resolve(registry.miniCCompiler);
    return registry.startup.loadCompiler();
  }
  registry.miniCInterface = Object.freeze({ defaultTemplate, deriveGeneratedAsmName,
    isSourceFile: name => /\.(c|c0)$/i.test(String(name || "").trim()), load });
})();
