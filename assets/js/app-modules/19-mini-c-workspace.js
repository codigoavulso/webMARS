(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  // Keep the framebuffer clear of Mini-C globals, which start at 0x10010000.
  const MINI_C_BITMAP_DEFAULT_BASE = 0x10020000;
  const MINI_C_NATIVE_LIB_BITMAP_RECT = [
    `int _bitmap_base_address = ${MINI_C_BITMAP_DEFAULT_BASE};`,
    "",
    "void bitmap_set_base_address(int baseAddress) {",
    "  if (baseAddress == 0) {",
    "    return;",
    "  }",
    "  _bitmap_base_address = baseAddress;",
    "}",
    "",
    "// webMARS Bitmap MMIO extension; MARS 4.5 ignores these unused words.",
    "void bitmap_configure_target(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress, int target) {",
    "  if (displayWidth <= 0) return;",
    "  if (displayHeight <= 0) return;",
    "  if (unitWidth <= 0) return;",
    "  if (unitHeight <= 0) return;",
    "  if (baseAddress == 0) return;",
    "  if (target < 1 || target > 3) return;",
    "  int* control = (int*)-65504;",
    "  control[0] = 1463962960;",
    "  control[1] = 1;",
    "  control[2] = target;",
    "  control[3] = displayWidth;",
    "  control[4] = displayHeight;",
    "  control[5] = unitWidth;",
    "  control[6] = unitHeight;",
    "  control[7] = baseAddress;",
    "  control[8] = 1;",
    "  _bitmap_base_address = baseAddress;",
    "}",
    "",
    "void bitmap_configure_display(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
    "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 1);",
    "}",
    "",
    "void bitmap_configure_terminal(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
    "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 2);",
    "}",
    "",
    "void bitmap_configure_all(int displayWidth, int displayHeight, int unitWidth, int unitHeight, int baseAddress) {",
    "  bitmap_configure_target(displayWidth, displayHeight, unitWidth, unitHeight, baseAddress, 3);",
    "}",
    "",
    "void bitmap_clear_tool_configuration(void) {",
    "  int* control = (int*)-65504;",
    "  control[8] = 2;",
    "}",
    "",
    "int bitmap_get_base_address(void) {",
    "  return _bitmap_base_address;",
    "}",
    "",
    "int* bitmap_framebuffer_base(void) {",
    "  return (int*)_bitmap_base_address;",
    "}",
    "",
    "int bitmap_point_in_bounds(int x, int y, int cols, int rows) {",
    "  if (x < 0) return 0;",
    "  if (y < 0) return 0;",
    "  if (x >= cols) return 0;",
    "  if (y >= rows) return 0;",
    "  return 1;",
    "}",
    "",
    "void bitmap_put_pixel(int x, int y, int cols, int rows, int color) {",
    "  if (bitmap_point_in_bounds(x, y, cols, rows) == 0) return;",
    "  int* fb = bitmap_framebuffer_base();",
    "  fb[y * cols + x] = color;",
    "}",
    "",
    "void bitmap_fill_rect(int x, int y, int width, int height, int cols, int rows, int color) {",
    "  if (width <= 0) return;",
    "  if (height <= 0) return;",
    "  int x0 = x;",
    "  int y0 = y;",
    "  int x1 = x + width;",
    "  int y1 = y + height;",
    "  if (x0 < 0) x0 = 0;",
    "  if (y0 < 0) y0 = 0;",
    "  if (x1 > cols) x1 = cols;",
    "  if (y1 > rows) y1 = rows;",
    "  if (x0 >= x1) return;",
    "  if (y0 >= y1) return;",
    "  int* fb = bitmap_framebuffer_base();",
    "  int span = x1 - x0;",
    "  int yy = y0;",
    "  while (yy < y1) {",
    "    int index = yy * cols + x0;",
    "    int remaining = span;",
    "    while (remaining >= 4) {",
    "      fb[index] = color;",
    "      fb[index + 1] = color;",
    "      fb[index + 2] = color;",
    "      fb[index + 3] = color;",
    "      index = index + 4;",
    "      remaining = remaining - 4;",
    "    }",
    "    while (remaining > 0) {",
    "      fb[index] = color;",
    "      index = index + 1;",
    "      remaining = remaining - 1;",
    "    }",
    "    yy = yy + 1;",
    "  }",
    "}",
    ""
  ].join("\n");
  const MINI_C_NATIVE_LIB_BITMAP_ASCII = [
    "#use <bitmap_rect>",
    "",
    "int bitmap_ascii_normalize(int ch) {",
    "  if (ch >= 97 && ch <= 122) return ch - 32;",
    "  return ch;",
    "}",
    "",
    "int bitmap_ascii_row_bits(int ch, int row) {",
    "  if (row < 0 || row > 6) return 0;",
    "  if (ch == 32) return 0;",
    "",
    "  if (ch == 64) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 23;",
    "    if (row == 3) return 21;",
    "    if (row == 4) return 23;",
    "    if (row == 5) return 16;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 48) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 19;",
    "    if (row == 3) return 21;",
    "    if (row == 4) return 25;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 50) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 1;",
    "    if (row == 3) return 2;",
    "    if (row == 4) return 4;",
    "    if (row == 5) return 8;",
    "    if (row == 6) return 31;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 54) {",
    "    if (row == 0) return 6;",
    "    if (row == 1) return 8;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 65) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 31;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 17;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 66) {",
    "    if (row == 0) return 30;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 30;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 67) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 16;",
    "    if (row == 4) return 16;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 68) {",
    "    if (row == 0) return 30;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 17;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 30;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 69) {",
    "    if (row == 0) return 31;",
    "    if (row == 1) return 16;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 16;",
    "    if (row == 5) return 16;",
    "    if (row == 6) return 31;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 70) {",
    "    if (row == 0) return 31;",
    "    if (row == 1) return 16;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 16;",
    "    if (row == 5) return 16;",
    "    if (row == 6) return 16;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 72) {",
    "    if (row == 0) return 17;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 31;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 17;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 73) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 4;",
    "    if (row == 2) return 4;",
    "    if (row == 3) return 4;",
    "    if (row == 4) return 4;",
    "    if (row == 5) return 4;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 76) {",
    "    if (row == 0) return 16;",
    "    if (row == 1) return 16;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 16;",
    "    if (row == 4) return 16;",
    "    if (row == 5) return 16;",
    "    if (row == 6) return 31;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 77) {",
    "    if (row == 0) return 17;",
    "    if (row == 1) return 27;",
    "    if (row == 2) return 21;",
    "    if (row == 3) return 21;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 17;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 78) {",
    "    if (row == 0) return 17;",
    "    if (row == 1) return 25;",
    "    if (row == 2) return 21;",
    "    if (row == 3) return 19;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 17;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 79) {",
    "    if (row == 0) return 14;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 17;",
    "    if (row == 4) return 17;",
    "    if (row == 5) return 17;",
    "    if (row == 6) return 14;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 80) {",
    "    if (row == 0) return 30;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 16;",
    "    if (row == 5) return 16;",
    "    if (row == 6) return 16;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 82) {",
    "    if (row == 0) return 30;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 30;",
    "    if (row == 4) return 20;",
    "    if (row == 5) return 18;",
    "    if (row == 6) return 17;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 83) {",
    "    if (row == 0) return 15;",
    "    if (row == 1) return 16;",
    "    if (row == 2) return 16;",
    "    if (row == 3) return 14;",
    "    if (row == 4) return 1;",
    "    if (row == 5) return 1;",
    "    if (row == 6) return 30;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 84) {",
    "    if (row == 0) return 31;",
    "    if (row == 1) return 4;",
    "    if (row == 2) return 4;",
    "    if (row == 3) return 4;",
    "    if (row == 4) return 4;",
    "    if (row == 5) return 4;",
    "    if (row == 6) return 4;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 87) {",
    "    if (row == 0) return 17;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 17;",
    "    if (row == 3) return 21;",
    "    if (row == 4) return 21;",
    "    if (row == 5) return 21;",
    "    if (row == 6) return 10;",
    "    return 0;",
    "  }",
    "",
    "  if (ch == 89) {",
    "    if (row == 0) return 17;",
    "    if (row == 1) return 17;",
    "    if (row == 2) return 10;",
    "    if (row == 3) return 4;",
    "    if (row == 4) return 4;",
    "    if (row == 5) return 4;",
    "    if (row == 6) return 4;",
    "    return 0;",
    "  }",
    "",
    "  return 0;",
    "}",
    "",
    "void bitmap_ascii_put_char(int x, int y, int cols, int rows, int ch, int fgColor, int bgColor) {",
    "  int normalized = bitmap_ascii_normalize(ch);",
    "  int* fb = bitmap_framebuffer_base();",
    "  int row = 0;",
    "  while (row < 7) {",
    "    int bits = bitmap_ascii_row_bits(normalized, row);",
      "    int col = 0;",
    "    while (col < 5) {",
    "      int mask = 1 << (4 - col);",
    "      int px = x + col;",
    "      int py = y + row;",
    "      int color = bgColor;",
    "      if ((bits & mask) != 0) color = fgColor;",
    "      if (bitmap_point_in_bounds(px, py, cols, rows) != 0) {",
    "        fb[py * cols + px] = color;",
    "      }",
    "      col = col + 1;",
    "    }",
    "    row = row + 1;",
    "  }",
    "}",
    ""
  ].join("\n");
  const MINI_C_NATIVE_LIBRARY_SOURCES = Object.freeze({
    stdio: "",
    bitmap_rect: MINI_C_NATIVE_LIB_BITMAP_RECT,
    bitmap_ascii: MINI_C_NATIVE_LIB_BITMAP_ASCII
  });
  const MINI_C_GLOBAL_LIBRARIES_ROOT = "./libs";
  const MINI_C_GLOBAL_LIBRARIES_MANIFEST_PATH = `${MINI_C_GLOBAL_LIBRARIES_ROOT}/manifest.json`;
  const MINI_C_LIBRARY_EXTENSION_PATTERN = /\.(h0|h|c0|c)$/i;
  const MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES = Object.freeze(
    Object.keys(MINI_C_NATIVE_LIBRARY_SOURCES).map((name) => ({ name, path: `${name}.c0` }))
  );

  function normalizeMiniCIncludePath(pathValue = "", directory = "") {
    const raw = String(pathValue || "").trim().replace(/\\/g, "/");
    if (!raw) return "";
    const parts = directory && !raw.startsWith("/") ? directory.split("/") : [];
    for (const segment of raw.split("/")) {
      const part = segment.trim();
      if (!part || part === ".") continue;
      if (part === "..") {
        if (!parts.length) return "";
        parts.pop();
      } else {
        parts.push(part);
      }
    }
    return parts.join("/");
  }

  function miniCIncludeDirname(path) {
    const splitIndex = path.lastIndexOf("/");
    return splitIndex >= 0 ? path.slice(0, splitIndex) : "";
  }

  function miniCFileCandidates(target, directory) {
    const path = normalizeMiniCIncludePath(target, directory);
    if (!path) return [];
    const candidates = [path];
    if (!/\.[a-z0-9]+$/i.test(path)) {
      for (const extension of [".c0", ".c", ".h0", ".h"]) candidates.push(path + extension);
    }
    return candidates;
  }

  function normalizeMiniCLibraryIdentifier(value = "") {
    return normalizeMiniCIncludePath(value).toLowerCase();
  }

  function normalizeMiniCSubsetPreferenceToken(value) {
    const raw = String(value || "C99").trim().toUpperCase();
    if (!raw) return "C99";
    if (/^C0-S[1-4]-$/.test(raw)) return raw.slice(0, -1);
    if (raw === "C1" || raw === "C1-" || raw === "C1-NATIVE-" || raw === "C1/NATIVE" || raw === "C1_NATIVE") {
      return "C1-NATIVE";
    }
    if (raw === "C99" || raw === "C99-" || raw === "ISO-C99" || raw === "C99/ISO" || raw === "C99_ISO" || raw === "STDC99") {
      return "C99";
    }
    return raw;
  }

  function normalizeMiniCGlobalLibraryManifestEntries(manifestPayload) {
    const entries = Array.isArray(manifestPayload)
      ? manifestPayload
      : (Array.isArray(manifestPayload?.libraries) ? manifestPayload.libraries : []);
    const normalizedEntries = [];
    const seen = new Set();

    entries.forEach((entry) => {
      const rawPath = typeof entry === "string"
        ? entry
        : String(entry?.path || entry?.file || entry?.name || "");
      let path = normalizeMiniCIncludePath(rawPath);
      if (!path) return;
      path = path.replace(/^libs?\//i, "");
      if (!MINI_C_LIBRARY_EXTENSION_PATTERN.test(path)) {
        path = `${path}.c0`;
      }
      const normalizedPath = normalizeMiniCLibraryIdentifier(path);
      if (!normalizedPath) return;

      const rawName = typeof entry === "object" && entry
        ? String(entry.name || "")
        : "";
      const fallbackName = normalizedPath.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "").split("/").pop() || "";
      const normalizedName = normalizeMiniCLibraryIdentifier(rawName || fallbackName).replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
      const key = `${normalizedName}|${normalizedPath}`;
      if (seen.has(key)) return;
      seen.add(key);
      normalizedEntries.push({
        name: normalizedName || fallbackName,
        path: normalizedPath
      });
    });

    return normalizedEntries;
  }

  function libraryAliases(identifier) {
    const path = normalizeMiniCLibraryIdentifier(identifier);
    if (!path) return [];
    const stem = path.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
    return [path, stem, path.split("/").pop(), stem.split("/").pop()].filter(Boolean);
  }

  function createMiniCWorkspace({
    compiler, loadText, getProjectFiles, getEditorFiles, normalizeProjectPath,
    translateText, translateDiagnosticMessage, measureCompile, reportOutcome
  }) {
    const miniCGlobalLibrarySources = new Map();
    const miniCGlobalLibraryFiles = new Map();
    let libraryEntries = MINI_C_GLOBAL_LIBRARY_FALLBACK_ENTRIES;
    let librariesLoaded;

    function registerMiniCGlobalLibrarySource(identifier, library) {
      for (const alias of libraryAliases(identifier)) miniCGlobalLibrarySources.set(alias, library);
    }

    function findMiniCGlobalLibrary(aliasCandidates) {
      for (const candidate of aliasCandidates) {
        for (const alias of libraryAliases(candidate)) {
          const key = alias.trim();
          if (key && miniCGlobalLibrarySources.has(key)) return miniCGlobalLibrarySources.get(key);
        }
      }
      return null;
    }

    function resolveMiniCGlobalLibrarySource(aliasCandidates = []) {
      return findMiniCGlobalLibrary(aliasCandidates)?.source ?? null;
    }

    function ensureMiniCGlobalLibrariesLoaded() {
      if (!librariesLoaded) librariesLoaded = loadLibraries();
      return librariesLoaded;
    }

    async function loadLibraries() {
      try {
        const manifest = JSON.parse(await loadText(MINI_C_GLOBAL_LIBRARIES_MANIFEST_PATH));
        const entries = normalizeMiniCGlobalLibraryManifestEntries(manifest);
        if (entries.length) libraryEntries = entries;
      } catch {
        // A missing manifest leaves the fallback entries in place.
      }

      for (const { name, path } of libraryEntries) {
        try {
          const source = await loadText(MINI_C_GLOBAL_LIBRARIES_ROOT + "/" + path);
          const library = { sourceName: "<libs/" + path + ">", source: String(source ?? "") };
          miniCGlobalLibraryFiles.set(path, library);
          registerMiniCGlobalLibrarySource(path, library);
          registerMiniCGlobalLibrarySource(name, library);
        } catch {
          // Compiler fallbacks remain available when resource files are missing.
        }
      }
    }

    function getProjectTreeGlobalLibraryEntries() {
      const paths = [...new Set(libraryEntries.map(({ path }) => path))];
      paths.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
      return paths.map(path => ({ path, name: path.split("/").pop() }));
    }

    function collectMiniCIncludeSourceMap() {
      const normalizedMap = new Map();
      const projectFiles = getProjectFiles();
      (Array.isArray(projectFiles) ? projectFiles : []).forEach((file, index) => {
        const key = normalizeMiniCIncludePath(
          normalizeProjectPath(file?.path || file?.name, `src/file_${index + 1}.s`)
        );
        if (!key) return;
        normalizedMap.set(key, String(file?.source ?? ""));
      });
      getEditorFiles().forEach((file) => {
        const key = normalizeMiniCIncludePath(file?.name || "");
        if (!key) return;
        normalizedMap.set(key, String(file?.source || ""));
      });
      return normalizedMap;
    }

    function buildMiniCUseLibrarySources(subset) {
      const librarySources = Object.create(null);
      // Built-in fallback libraries keep priority over project/user sources when names collide.
      Object.assign(librarySources, MINI_C_NATIVE_LIBRARY_SOURCES);

      // Global libraries from ./libs override fallback implementations.
      miniCGlobalLibrarySources.forEach((library, key) => { librarySources[key] = library; });

      if ((subset === "C1-NATIVE" || subset === "C99") && miniCGlobalLibrarySources.has("string_native")) {
        const nativeString = miniCGlobalLibrarySources.get("string_native");
        librarySources.string = nativeString;
        librarySources["string.h"] = nativeString;
      }

      return librarySources;
    }

    function createMiniCIncludeResolver(sourceName, normalizedMap) {
      const readFromCandidates = (candidates = []) => {
        for (let i = 0; i < candidates.length; i += 1) {
          const candidate = normalizeMiniCIncludePath(candidates[i]);
          if (!candidate) continue;
          if (!normalizedMap.has(candidate)) continue;
          return { sourceName: candidate, source: normalizedMap.get(candidate) };
        }
        return null;
      };

      const projectLibraries = new Map();
      normalizedMap.forEach((source, path) => {
        const name = path.toLowerCase();
        const stem = name.replace(MINI_C_LIBRARY_EXTENSION_PATTERN, "");
        if (stem === name) return;
        const aliases = new Set([name, stem, name.split("/").pop(), stem.split("/").pop()]);
        const file = { sourceName: path, source };
        for (const alias of aliases) {
          if (!projectLibraries.has(alias)) projectLibraries.set(alias, []);
          projectLibraries.get(alias).push(file);
        }
      });
      const libraryDirectories = ["lib/", "libs/", "include/", "src/", "src/lib/", "src/libs/"];

      return ({ kind, target, relativeTarget, fromSourceName }) => {
        if (kind === "lib") {
          const name = normalizeMiniCLibraryIdentifier(target);
          if (!name) return null;
          const candidates = projectLibraries.get(name)
            ?? libraryDirectories.flatMap(directory => projectLibraries.get(directory + name) ?? []);
          if (candidates.length > 1) {
            const paths = candidates.map(file => file.sourceName).sort().join(", ");
            return { error: translateText("Invalid #use target '{target}'.", { target }) + " " + paths };
          }
          return candidates[0] ?? findMiniCGlobalLibrary([name]);
        }

        const path = String(relativeTarget ?? target ?? "").trim().replace(/\\/g, "/");
        const explicitPath = /^(?:\.{1,2}(?:\/|$)|\/)/.test(path);
        const from = String(fromSourceName || sourceName || "");
        const libraryPath = from.match(/^<libs\/([^>]+)>$/)?.[1];
        if (libraryPath) {
          const candidates = miniCFileCandidates(path, miniCIncludeDirname(libraryPath));
          const sibling = candidates.map(candidate => miniCGlobalLibraryFiles.get(candidate)).find(Boolean);
          if (sibling || explicitPath || !candidates.length) return sibling ?? null;
          return readFromCandidates(miniCFileCandidates(path, ""));
        }
        const fromDir = miniCIncludeDirname(normalizeMiniCIncludePath(from));
        const localCandidates = miniCFileCandidates(path, fromDir);
        // Explicit relatives resolve only against their containing file. A rejected
        // parent traversal never falls back to a different path at the project root.
        const sibling = readFromCandidates(localCandidates);
        if (sibling || explicitPath || !localCandidates.length || !fromDir) return sibling;
        return readFromCandidates(miniCFileCandidates(path, ""));
      };
    }

    function formatMiniCDiagnosticEntry(diagnostic, index = 0) {
      const isObjectDiagnostic = diagnostic && typeof diagnostic === "object";
      const line = Number.isFinite(diagnostic?.line) ? diagnostic.line : 0;
      const column = Number.isFinite(diagnostic?.column) ? diagnostic.column : 0;
      const phase = String(isObjectDiagnostic && diagnostic.phase ? diagnostic.phase : "mini-c");
      const message = translateDiagnosticMessage(typeof diagnostic === "string"
        ? diagnostic
        : String((isObjectDiagnostic && diagnostic.message) || "Unknown Mini-C compiler error."));
      const marker = `E${index + 1}`;
      const output = [];
      const sourceName = typeof diagnostic?.context?.sourceName === "string" ? diagnostic.context.sourceName : "";
      const location = line > 0
        ? (sourceName ? sourceName + ":" : "") + line + ":" + (column > 0 ? column : 1) + " "
        : "";
      output.push("[" + marker + "] [" + phase + "] " + location + message);

      const suggestionValue = isObjectDiagnostic ? diagnostic.suggestion : null;
      if (suggestionValue && typeof suggestionValue === "object") {
        const suggestionCode = String(suggestionValue.code || "").trim();
        const suggestionMessage = translateDiagnosticMessage(suggestionValue.message);
        const suggestionAction = translateDiagnosticMessage(suggestionValue.action);
        if (suggestionCode || suggestionMessage) {
          const suggestionWord = translateText("suggestion");
          const suggestionLabel = suggestionCode ? `${suggestionWord}[${suggestionCode}]` : suggestionWord;
          output.push(`    ${suggestionLabel}: ${suggestionMessage || suggestionAction}`);
        }
        if (suggestionAction && suggestionAction !== suggestionMessage) {
          output.push(`    ${translateText("action")}: ${suggestionAction}`);
        }
      } else if (typeof suggestionValue === "string" && suggestionValue.trim().length) {
        output.push(`    ${translateText("suggestion")}: ${translateDiagnosticMessage(suggestionValue)}`);
      }

      const snippet = isObjectDiagnostic && typeof diagnostic.snippet === "string"
        ? diagnostic.snippet
        : "";
      if (snippet.trim().length) {
        output.push(`    ${translateText("snippet")}:`);
        snippet.split("\n").forEach((lineText) => output.push(`      ${lineText}`));
      }

      return output.join("\n");
    }

    async function buildMiniCOutput(activeFile, sourceText, compilerPreferences, options = {}) {
      const sourceName = String(activeFile?.name || "untitled.c");
      const source = String(sourceText || "");
      const targetAbi = "o32";
      const subset = normalizeMiniCSubsetPreferenceToken(compilerPreferences?.miniCSubset || "C99");
      const emitComments = compilerPreferences?.miniCEmitScaffoldingComments !== false;
      const generatedAsmName = compiler.deriveGeneratedAsmName(sourceName);

      let compileResult = null;
      try {
        await ensureMiniCGlobalLibrariesLoaded();
        if (typeof options.isCurrent === "function" && !options.isCurrent()) return null;
        const includeSourceMap = collectMiniCIncludeSourceMap();
        const includeResolver = createMiniCIncludeResolver(sourceName, includeSourceMap);
        const useLibrarySources = buildMiniCUseLibrarySources(subset);
        const workerClient = root.WebMarsModules?.computeWorker?.defaultClient;
        if (workerClient && typeof workerClient.isAvailable === "function" && workerClient.isAvailable()
            && typeof workerClient.compile === "function") {
          const serializableIncludes = Object.fromEntries(includeSourceMap.entries());
          const serializableLibFiles = Object.fromEntries(
            Array.from(miniCGlobalLibraryFiles.entries(), ([k, v]) => [k, String(v?.source ?? "")])
          );
          try {
            const workerCompileStart = typeof performance !== "undefined" ? performance.now() : Date.now();
            compileResult = await workerClient.compile(
              source,
              { sourceName, subset, targetAbi, emitComments },
              serializableIncludes,
              useLibrarySources,
              serializableLibFiles
            );
            const workerCompileMs = Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - workerCompileStart);
            root.WebMarsBenchmarks?.record?.("compile", {
              durationMs: workerCompileMs,
              cpuMs: 0,
              outcome: compileResult?.ok === false ? "error" : "ok",
              metadata: { sourceName, sourceCharacters: source.length, subset, targetAbi, worker: true }
            });
          } catch {
            // Fall back cleanly to main-thread compilation if the worker cannot run.
            compileResult = null;
          }
        }
        if (typeof options.isCurrent === "function" && !options.isCurrent()) return null;
        if (!compileResult) {
          const engine = await compiler.load();
          if (typeof options.isCurrent === "function" && !options.isCurrent()) return null;
          compileResult = measureCompile(() => engine.compile(source, {
            sourceName,
            subset,
            targetAbi,
            emitComments,
            includeResolver,
            useLibrarySources
          }), {
            sourceName,
            sourceCharacters: source.length,
            subset,
            targetAbi
          });
        }
      } catch (error) {
        if (typeof options.isCurrent === "function" && !options.isCurrent()) return null;
        const message = (error && typeof error === "object" && typeof error.message === "string")
          ? error.message
          : String(error || "Unknown Mini-C compiler error.");
        const diagnostic = { message, line: 0, column: 0, phase: "mini-c" };
        compileResult = {
          ok: false,
          sourceName,
          generatedAsmName,
          asm: "",
          subset,
          targetAbi,
          logs: [],
          warnings: [],
          failureStage: "internal",
          errors: [diagnostic]
        };
      }

      const normalized = compileResult && typeof compileResult === "object" ? compileResult : {};
      const ok = normalized.ok === true;
      const warnings = Array.isArray(normalized.warnings) ? normalized.warnings : [];
      const errors = Array.isArray(normalized.errors) ? normalized.errors : [];
      reportOutcome(ok, errors, normalized.failureStage);
      const logLines = [];
      const logs = Array.isArray(normalized.logs) ? normalized.logs : [];

      logs.forEach((entry) => {
        const line = String(entry || "").trim();
        if (line) logLines.push(line);
      });

      if (warnings.length) {
        if (logLines.length) logLines.push("");
        logLines.push(translateText("Warnings ({count}):", { count: warnings.length }));
        warnings.forEach((warning, index) => {
          logLines.push(formatMiniCDiagnosticEntry(warning, index));
        });
      }

      if (errors.length) {
        if (logLines.length) logLines.push("");
        logLines.push(translateText("Errors ({count}):", { count: errors.length }));
        errors.forEach((error, index) => {
          logLines.push(formatMiniCDiagnosticEntry(error, index));
        });
      }

      if (!logLines.length) {
        logLines.push(translateText(ok ? "Mini-C compile succeeded." : "Mini-C compile failed."));
      }

      return {
        ok,
        sourceName: String(normalized.sourceName || sourceName),
        generatedAsmName: String(normalized.generatedAsmName || generatedAsmName),
        targetAbi: String(normalized.targetAbi || targetAbi),
        subset: String(normalized.subset || subset),
        asm: ok ? String(normalized.asm || "") : "",
        log: `${logLines.join("\n")}\n`,
        warnings,
        errors
      };
    }

    return {
      buildMiniCOutput,
      formatMiniCDiagnosticEntry,
      getProjectTreeGlobalLibraryEntries,
      ensureMiniCGlobalLibrariesLoaded,
      resolveMiniCGlobalLibrarySource
    };
  }

  registry.miniCWorkspace = Object.freeze({
    createMiniCWorkspace,
    normalizeMiniCSubsetPreferenceToken,
    normalizeMiniCLibraryIdentifier
  });
})();
