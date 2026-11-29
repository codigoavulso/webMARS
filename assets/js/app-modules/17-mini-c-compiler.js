(function initMiniCCompilerModule(rootScope) {
  const root = rootScope || (typeof window !== "undefined" ? window : globalThis);
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.miniCCompiler) return;

  // Diagnostics are localized here rather than at the call sites in the host,
  // so the compiler keeps its own resolver instead of borrowing a global from
  // another module. Without a catalog - the regression tests load this module
  // on its own - it falls back to substituting the placeholders, which yields
  // the original English wording.
  const translateText = (message, variables = {}) => {
    const i18n = root.WebMarsI18n;
    if (i18n && typeof i18n.t === "function") return i18n.t(message, variables);
    return String(message ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
      Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match
    ));
  };

  const metadata = registry.miniCInterface;
  if (!metadata) throw new Error("Mini-C interface must load before the compiler engine.");
  const DEFAULT_TEMPLATE = metadata.defaultTemplate;
  const deriveGeneratedAsmName = metadata.deriveGeneratedAsmName;

  const COMPOUND_ASSIGN_TO_BINARY = Object.freeze({
    "+=": "+",
    "-=": "-",
    "*=": "*",
    "/=": "/",
    "%=": "%",
    "&=": "&",
    "|=": "|",
    "^=": "^",
    "<<=": "<<",
    ">>=": ">>"
  });
  const VOID_PTR_TAG_MAGIC = 0x574d5631;

  const SUBSET_LEVELS = Object.freeze({
    "C0-S0": 0,
    "C0-S1": 1,
    "C0-S2": 2,
    "C0-S3": 3,
    "C0-S4": 4,
    "C1-NATIVE": 5
  });

  const SUBSET_ALIASES = Object.freeze({
    "S0": "C0-S0",
    "S0-": "C0-S0",
    "C0-S0-": "C0-S0",
    "S1": "C0-S1",
    "S1-": "C0-S1",
    "C0-S1-": "C0-S1",
    "S2": "C0-S2",
    "S2-": "C0-S2",
    "C0-S2-": "C0-S2",
    "S3": "C0-S3",
    "S3-": "C0-S3",
    "C0-S3-": "C0-S3",
    "S4": "C0-S4",
    "S4-": "C0-S4",
    "C0-S4-": "C0-S4",
    "C1": "C1-NATIVE",
    "C1-": "C1-NATIVE",
    "C1-NATIVE-": "C1-NATIVE",
    "C1/NATIVE": "C1-NATIVE",
    "C1_NATIVE": "C1-NATIVE"
  });

  const FUNCTION_RETURN_TYPES = new Set(["void", "int", "bool", "char", "string"]);
  const DECLARATION_TYPES = new Set(["int", "void", "bool", "char", "string"]);

  const INTRINSICS = Object.freeze({
    print_int: { name: "print_int", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    print_char: { name: "print_char", params: 1, paramTypes: [["int", "char"]], returnType: "void", minSubset: "C0-S0" },
    read_int: { name: "read_int", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    print_string: { name: "print_string", params: 1, paramTypes: ["string"], returnType: "void", minSubset: "C0-S1" },
    read_char: { name: "read_char", params: 0, paramTypes: [], returnType: "char", minSubset: "C0-S1" },
    getchar: { name: "getchar", params: 0, paramTypes: [], returnType: "char", minSubset: "C0-S1" },
    print_bool: { name: "print_bool", params: 1, paramTypes: ["bool"], returnType: "void", minSubset: "C0-S4" },
    print_hex: { name: "print_hex", params: 1, paramTypes: [["int", "char", "bool"]], returnType: "void", minSubset: "C0-S0" },
    print_binary: { name: "print_binary", params: 1, paramTypes: [["int", "char", "bool"]], returnType: "void", minSubset: "C0-S0" },
    print_unsigned: { name: "print_unsigned", params: 1, paramTypes: [["int", "char", "bool"]], returnType: "void", minSubset: "C0-S0" },
    print_float_bits: { name: "print_float_bits", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    print_double_bits: { name: "print_double_bits", params: 2, paramTypes: ["int", "int"], returnType: "void", minSubset: "C0-S0" },
    read_string: { name: "read_string", params: 2, paramTypes: ["int", "int"], paramKinds: ["address", "scalar"], returnType: "void", minSubset: "C0-S0" },
    read_float_bits: { name: "read_float_bits", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    read_double_bits: { name: "read_double_bits", params: 2, paramTypes: ["int", "int"], paramKinds: ["address", "address"], returnType: "void", minSubset: "C0-S0" },
    sbrk: { name: "sbrk", params: 1, paramTypes: ["int"], returnType: "int", minSubset: "C0-S0" },
    exit0: { name: "exit0", params: 0, paramTypes: [], returnType: "void", minSubset: "C0-S0" },
    exit: { name: "exit", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    sleep_ms: { name: "sleep_ms", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    time_low: { name: "time_low", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    time_high: { name: "time_high", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    time_now: { name: "time_now", params: 2, paramTypes: ["int", "int"], paramKinds: ["address", "address"], returnType: "void", minSubset: "C0-S0" },
    midi_out: { name: "midi_out", params: 4, paramTypes: ["int", "int", "int", "int"], returnType: "void", minSubset: "C0-S0" },
    midi_out_sync: { name: "midi_out_sync", params: 4, paramTypes: ["int", "int", "int", "int"], returnType: "void", minSubset: "C0-S0" },
    rand_seed: { name: "rand_seed", params: 2, paramTypes: ["int", "int"], returnType: "void", minSubset: "C0-S0" },
    rand_int: { name: "rand_int", params: 1, paramTypes: ["int"], returnType: "int", minSubset: "C0-S0" },
    rand_int_range: { name: "rand_int_range", params: 2, paramTypes: ["int", "int"], returnType: "int", minSubset: "C0-S0" },
    rand_float_bits: { name: "rand_float_bits", params: 1, paramTypes: ["int"], returnType: "int", minSubset: "C0-S0" },
    rand_double_bits: { name: "rand_double_bits", params: 3, paramTypes: ["int", "int", "int"], paramKinds: ["scalar", "address", "address"], returnType: "void", minSubset: "C0-S0" },
    fd_open: { name: "fd_open", params: 3, paramTypes: ["string", "int", "int"], returnType: "int", minSubset: "C0-S1" },
    fd_read: { name: "fd_read", params: 3, paramTypes: ["int", "int", "int"], paramKinds: ["scalar", "address", "scalar"], returnType: "int", minSubset: "C0-S0" },
    fd_write: { name: "fd_write", params: 3, paramTypes: ["int", "int", "int"], paramKinds: ["scalar", "address", "scalar"], returnType: "int", minSubset: "C0-S0" },
    fd_close: { name: "fd_close", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    confirm_dialog: { name: "confirm_dialog", params: 1, paramTypes: ["string"], returnType: "int", minSubset: "C0-S1" },
    input_dialog_int: { name: "input_dialog_int", params: 2, paramTypes: ["string", "int"], paramKinds: ["scalar", "address"], returnType: "int", minSubset: "C0-S1" },
    input_dialog_float_bits: { name: "input_dialog_float_bits", params: 2, paramTypes: ["string", "int"], paramKinds: ["scalar", "address"], returnType: "int", minSubset: "C0-S1" },
    input_dialog_double_bits: { name: "input_dialog_double_bits", params: 4, paramTypes: ["string", "int", "int", "int"], paramKinds: ["scalar", "address", "address", "address"], returnType: "void", minSubset: "C0-S1" },
    input_dialog_string: { name: "input_dialog_string", params: 4, paramTypes: ["string", "int", "int", "int"], paramKinds: ["scalar", "address", "scalar", "address"], returnType: "void", minSubset: "C0-S1" },
    message_dialog: { name: "message_dialog", params: 2, paramTypes: ["string", "int"], returnType: "void", minSubset: "C0-S1" },
    message_dialog_int: { name: "message_dialog_int", params: 2, paramTypes: ["string", "int"], returnType: "void", minSubset: "C0-S1" },
    message_dialog_float_bits: { name: "message_dialog_float_bits", params: 2, paramTypes: ["string", "int"], returnType: "void", minSubset: "C0-S1" },
    message_dialog_double_bits: { name: "message_dialog_double_bits", params: 3, paramTypes: ["string", "int", "int"], returnType: "void", minSubset: "C0-S1" },
    message_dialog_string: { name: "message_dialog_string", params: 2, paramTypes: ["string", "string"], returnType: "void", minSubset: "C0-S1" },
    contract_length: { name: "contract_length", params: 1, paramTypes: [["int", "bool", "char"]], paramKinds: ["address"], returnType: "int", minSubset: "C0-S0" },
    contract_old: { name: "contract_old", params: 1, paramTypes: ["int"], returnType: "int", minSubset: "C0-S0" },
    contract_result: { name: "contract_result", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    contract_hastag: { name: "contract_hastag", params: 2, paramTypes: ["string", "void*"], returnType: "bool", minSubset: "C1-NATIVE" },

    __wm_flush: { name: "__wm_flush", params: 0, paramTypes: [], returnType: "void", minSubset: "C0-S4" },
    __wm_eof: { name: "__wm_eof", params: 0, paramTypes: [], returnType: "bool", minSubset: "C0-S4" },
    __wm_readline: { name: "__wm_readline", params: 0, paramTypes: [], returnType: "string", minSubset: "C0-S4" },

    __wm_file_closed: {
      name: "__wm_file_closed",
      params: 1,
      paramTypes: ["struct __c0_file_handle*"],
      returnType: "bool",
      minSubset: "C0-S4"
    },
    __wm_file_read: {
      name: "__wm_file_read",
      params: 1,
      paramTypes: ["string"],
      returnType: "struct __c0_file_handle*",
      minSubset: "C0-S4"
    },
    __wm_file_close: {
      name: "__wm_file_close",
      params: 1,
      paramTypes: ["struct __c0_file_handle*"],
      returnType: "void",
      minSubset: "C0-S4"
    },
    __wm_file_eof: {
      name: "__wm_file_eof",
      params: 1,
      paramTypes: ["struct __c0_file_handle*"],
      returnType: "bool",
      minSubset: "C0-S4"
    },
    __wm_file_readline: {
      name: "__wm_file_readline",
      params: 1,
      paramTypes: ["struct __c0_file_handle*"],
      returnType: "string",
      minSubset: "C0-S4"
    },

    __wm_args_flag: {
      name: "__wm_args_flag",
      params: 2,
      paramTypes: ["string", "bool*"],
      paramKinds: ["scalar", "address"],
      returnType: "void",
      minSubset: "C0-S4"
    },
    __wm_args_int: {
      name: "__wm_args_int",
      params: 2,
      paramTypes: ["string", "int*"],
      paramKinds: ["scalar", "address"],
      returnType: "void",
      minSubset: "C0-S4"
    },
    __wm_args_string: {
      name: "__wm_args_string",
      params: 2,
      paramTypes: ["string", "string*"],
      paramKinds: ["scalar", "address"],
      returnType: "void",
      minSubset: "C0-S4"
    },
    __wm_args_parse: {
      name: "__wm_args_parse",
      params: 0,
      paramTypes: [],
      returnType: "struct args*",
      minSubset: "C0-S4"
    },

    __wm_string_length: { name: "__wm_string_length", params: 1, paramTypes: ["string"], returnType: "int", minSubset: "C0-S4" },
    __wm_string_charat: { name: "__wm_string_charat", params: 2, paramTypes: ["string", "int"], returnType: "char", minSubset: "C0-S4" },
    __wm_string_join: { name: "__wm_string_join", params: 2, paramTypes: ["string", "string"], returnType: "string", minSubset: "C0-S4" },
    __wm_string_sub: { name: "__wm_string_sub", params: 3, paramTypes: ["string", "int", "int"], returnType: "string", minSubset: "C0-S4" },
    __wm_string_compare: { name: "__wm_string_compare", params: 2, paramTypes: ["string", "string"], returnType: "int", minSubset: "C0-S4" },
    __wm_string_fromint: { name: "__wm_string_fromint", params: 1, paramTypes: ["int"], returnType: "string", minSubset: "C0-S4" },
    __wm_string_fromchar: { name: "__wm_string_fromchar", params: 1, paramTypes: ["char"], returnType: "string", minSubset: "C0-S4" },
    __wm_string_tolower: { name: "__wm_string_tolower", params: 1, paramTypes: ["string"], returnType: "string", minSubset: "C0-S4" },
    __wm_string_terminated: {
      name: "__wm_string_terminated",
      params: 2,
      paramTypes: ["char*", "int"],
      paramKinds: ["address", "scalar"],
      returnType: "bool",
      minSubset: "C0-S4"
    },
    __wm_string_to_chararray: { name: "__wm_string_to_chararray", params: 1, paramTypes: ["string"], returnType: "char*", minSubset: "C0-S4" },
    __wm_string_from_chararray: {
      name: "__wm_string_from_chararray",
      params: 1,
      paramTypes: ["char*"],
      paramKinds: ["address"],
      returnType: "string",
      minSubset: "C0-S4"
    },
    __wm_cstr_terminated: {
      name: "__wm_cstr_terminated",
      params: 2,
      paramTypes: ["char*", "int"],
      returnType: "bool",
      minSubset: "C1-NATIVE"
    },
    __wm_cstr_from_string: {
      name: "__wm_cstr_from_string",
      params: 1,
      paramTypes: ["string"],
      returnType: "char*",
      minSubset: "C1-NATIVE"
    },
    __wm_string_from_cstr: {
      name: "__wm_string_from_cstr",
      params: 1,
      paramTypes: ["char*"],
      returnType: "string",
      minSubset: "C1-NATIVE"
    },
    __wm_char_chr: { name: "__wm_char_chr", params: 1, paramTypes: ["int"], returnType: "char", minSubset: "C0-S4" },
    __wm_parse_bool: { name: "__wm_parse_bool", params: 1, paramTypes: ["string"], returnType: "bool*", minSubset: "C0-S4" },
    __wm_parse_int: { name: "__wm_parse_int", params: 2, paramTypes: ["string", "int"], returnType: "int*", minSubset: "C0-S4" },
    __wm_num_tokens: { name: "__wm_num_tokens", params: 1, paramTypes: ["string"], returnType: "int", minSubset: "C0-S4" },
    __wm_int_tokens: { name: "__wm_int_tokens", params: 2, paramTypes: ["string", "int"], returnType: "bool", minSubset: "C0-S4" },
    __wm_parse_tokens: { name: "__wm_parse_tokens", params: 1, paramTypes: ["string"], returnType: "string*", minSubset: "C0-S4" },
    __wm_parse_ints: { name: "__wm_parse_ints", params: 2, paramTypes: ["string", "int"], returnType: "int*", minSubset: "C0-S4" },
    __wm_int2hex: { name: "__wm_int2hex", params: 1, paramTypes: ["int"], returnType: "string", minSubset: "C0-S4" },

    __wm_image_width: {
      name: "__wm_image_width",
      params: 1,
      paramTypes: ["struct __c0_image_handle*"],
      returnType: "int",
      minSubset: "C0-S4"
    },
    __wm_image_height: {
      name: "__wm_image_height",
      params: 1,
      paramTypes: ["struct __c0_image_handle*"],
      returnType: "int",
      minSubset: "C0-S4"
    },
    __wm_image_create: {
      name: "__wm_image_create",
      params: 2,
      paramTypes: ["int", "int"],
      returnType: "struct __c0_image_handle*",
      minSubset: "C0-S4"
    },
    __wm_image_clone: {
      name: "__wm_image_clone",
      params: 1,
      paramTypes: ["struct __c0_image_handle*"],
      returnType: "struct __c0_image_handle*",
      minSubset: "C0-S4"
    },
    __wm_image_subimage: {
      name: "__wm_image_subimage",
      params: 5,
      paramTypes: ["struct __c0_image_handle*", "int", "int", "int", "int"],
      returnType: "struct __c0_image_handle*",
      minSubset: "C0-S4"
    },
    __wm_image_load: {
      name: "__wm_image_load",
      params: 1,
      paramTypes: ["string"],
      returnType: "struct __c0_image_handle*",
      minSubset: "C0-S4"
    },
    __wm_image_save: {
      name: "__wm_image_save",
      params: 2,
      paramTypes: ["struct __c0_image_handle*", "string"],
      returnType: "void",
      minSubset: "C0-S4"
    },
    __wm_image_data: {
      name: "__wm_image_data",
      params: 1,
      paramTypes: ["struct __c0_image_handle*"],
      returnType: "int*",
      minSubset: "C0-S4"
    },

    printf: {
      name: "printf",
      params: 1,
      paramTypes: ["string"],
      returnType: "void",
      minSubset: "C0-S4",
      variadic: true
    },
    format: {
      name: "format",
      params: 1,
      paramTypes: ["string"],
      returnType: "string",
      minSubset: "C0-S4",
      variadic: true
    }
  });

  function normalizeSubsetName(value) {
    const normalized = String(value || "C1-NATIVE").trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(SUBSET_LEVELS, normalized)) return normalized;
    if (Object.prototype.hasOwnProperty.call(SUBSET_ALIASES, normalized)) return SUBSET_ALIASES[normalized];
    if (normalized.endsWith("-")) {
      const withoutDash = normalized.slice(0, -1);
      if (Object.prototype.hasOwnProperty.call(SUBSET_LEVELS, withoutDash)) return withoutDash;
    }
    return "C0-S0";
  }

  function isRecognizedSubsetToken(value) {
    const normalized = String(value || "").trim().toUpperCase();
    if (!normalized) return false;
    if (Object.prototype.hasOwnProperty.call(SUBSET_LEVELS, normalized)) return true;
    if (Object.prototype.hasOwnProperty.call(SUBSET_ALIASES, normalized)) return true;
    if (normalized.endsWith("-")) {
      const withoutDash = normalized.slice(0, -1);
      if (Object.prototype.hasOwnProperty.call(SUBSET_LEVELS, withoutDash)) return true;
    }
    return false;
  }

  function subsetLevel(value) {
    return SUBSET_LEVELS[normalizeSubsetName(value)] ?? 0;
  }

  function normalizeTypeName(value) {
    const raw = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!raw) return "int";
    if (raw.startsWith("fnptr:")) return raw;
    if (raw.endsWith("]")) {
      let base = raw;
      let arrayDepth = 0;
      while (base.endsWith("[]")) {
        base = base.slice(0, -2).trim();
        arrayDepth += 1;
      }
      if (arrayDepth > 0) {
        return `${normalizeTypeName(base)}${"*".repeat(arrayDepth)}`;
      }
    }
    const pointerMatch = raw.match(/^(.*?)(\*+)$/);
    if (pointerMatch) {
      const base = normalizeTypeName(pointerMatch[1]);
      const stars = pointerMatch[2] || "*";
      return `${base}${stars}`;
    }
    if (raw.startsWith("struct ")) return raw;
    if (FUNCTION_RETURN_TYPES.has(raw)) return raw;
    // Typedef aliases and unresolved custom names are preserved.
    return raw;
  }

  function runtimeVoidTagId(typeName) {
    const normalized = normalizeTypeName(typeName);
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i += 1) {
      hash ^= normalized.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    hash = (hash & 0x7fffffff) >>> 0;
    if (hash === 0 || hash === VOID_PTR_TAG_MAGIC) hash = (hash ^ 0x13579bdf) >>> 0;
    return hash | 0;
  }

  function isPointerTypeName(typeName) {
    return /\*+$/.test(normalizeTypeName(typeName));
  }

  function dereferenceTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    if (!isPointerTypeName(normalized)) return "int";
    return normalized.replace(/\*$/, "") || "int";
  }

  function pointerTypeName(baseType, depth = 1) {
    const count = Math.max(1, depth | 0);
    return `${normalizeTypeName(baseType)}${"*".repeat(count)}`;
  }

  function functionPointerTypeName(returnType, paramTypes = []) {
    const normalizedReturnType = normalizeTypeName(returnType || "int");
    const normalizedParams = Array.isArray(paramTypes)
      ? paramTypes.map((entry) => normalizeTypeName(entry || "int"))
      : [];
    return `fnptr:${normalizedReturnType}(${normalizedParams.join(",")})`;
  }

  function isFunctionPointerTypeName(typeName) {
    return normalizeTypeName(typeName).startsWith("fnptr:");
  }

  function parseFunctionPointerTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    if (!normalized.startsWith("fnptr:")) return null;
    const separatorIndex = normalized.indexOf("(");
    const closingIndex = normalized.lastIndexOf(")");
    if (separatorIndex < 0 || closingIndex < separatorIndex) return null;
    const returnType = normalizeTypeName(normalized.slice(6, separatorIndex));
    const rawParams = normalized.slice(separatorIndex + 1, closingIndex).trim();
    const paramTypes = !rawParams
      ? []
      : rawParams.split(",").map((entry) => normalizeTypeName(entry));
    return {
      returnType,
      paramTypes
    };
  }

  function isVoidPointerTypeName(typeName) {
    return normalizeTypeName(typeName) === "void*";
  }

  function isObjectPointerTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    return isPointerTypeName(normalized) && !isFunctionPointerTypeName(normalized);
  }

  function isStructTypeName(typeName) {
    return normalizeTypeName(typeName).startsWith("struct ");
  }

  function isLargeStructTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    return isStructTypeName(normalized) && !isPointerTypeName(normalized);
  }

  function isNullTypeName(typeName) {
    return normalizeTypeName(typeName) === "null";
  }

  function isDeclarationTypeName(value) {
    const raw = normalizeTypeName(value);
    if (DECLARATION_TYPES.has(raw)) return true;
    if (raw === "struct" || raw === "enum") return true;
    if (isPointerTypeName(raw)) return true;
    if (isFunctionPointerTypeName(raw)) return true;
    if (isStructTypeName(raw)) return true;
    return false;
  }

  function isNumericType(typeName) {
    const t = normalizeTypeName(typeName);
    return t === "int" || t === "char";
  }

  function isBooleanType(typeName) {
    return normalizeTypeName(typeName) === "bool";
  }

  function isStringType(typeName) {
    return normalizeTypeName(typeName) === "string";
  }

  function requiresS4SubsetType(typeName) {
    const t = normalizeTypeName(typeName);
    return t === "bool" || t === "char" || t === "string";
  }

  function requiresC1SubsetType(typeName) {
    const normalized = normalizeTypeName(typeName);
    if (normalized === "void") return false;
    if (isVoidPointerTypeName(normalized)) return true;
    if (isFunctionPointerTypeName(normalized)) return true;
    return false;
  }

  function parsePrintfFormatSpecifiers(formatText) {
    const text = String(formatText || "");
    const specifiers = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] !== "%") continue;
      if ((i + 1) >= text.length) {
        return { ok: false, message: "Format string cannot end with '%'." };
      }
      const next = text[i + 1];
      if (next === "%") {
        i += 1;
        continue;
      }
      if (next === "s") specifiers.push({ code: "s", expectedType: "string" });
      else if (next === "d") specifiers.push({ code: "d", expectedType: "int" });
      else if (next === "c") specifiers.push({ code: "c", expectedType: "char" });
      else {
        return { ok: false, message: translateText("Unsupported format specifier '%{next}'.", { next }) };
      }
      i += 1;
    }
    return { ok: true, specifiers };
  }

  function stringToByteList(value) {
    const text = String(value ?? "");
    const bytes = [];
    for (let i = 0; i < text.length; i += 1) {
      bytes.push(text.charCodeAt(i) & 0xff);
    }
    bytes.push(0);
    return bytes;
  }

  function normalizeParamKind(value) {
    const normalized = String(value || "scalar").trim().toLowerCase();
    if (normalized === "array") return "array";
    if (normalized === "address") return "address";
    return "scalar";
  }

  function normalizeArrayShape(shapeValue, fallback = [1]) {
    const source = Array.isArray(shapeValue) ? shapeValue : [];
    if (!source.length) {
      if (Array.isArray(fallback)) return fallback.length ? [...fallback] : [];
      return [1];
    }
    const normalized = source.map((entry) => {
      const value = Number(entry);
      return Number.isFinite(value) && value > 0 ? (value | 0) : 0;
    });
    if (normalized.length) return normalized;
    if (Array.isArray(fallback)) return fallback.length ? [...fallback] : [];
    return [1];
  }

  function arrayShapeProduct(shapeValue, startIndex = 0) {
    const shape = normalizeArrayShape(shapeValue, []);
    if (!shape.length) return 1;
    let product = 1;
    for (let i = Math.max(0, startIndex | 0); i < shape.length; i += 1) {
      const dim = shape[i];
      if (!Number.isFinite(dim) || dim <= 0) return 0;
      product *= dim;
      if (!Number.isFinite(product) || product <= 0) return 0;
    }
    return product | 0;
  }

  function flattenArrayInitializerElements(initializerNode, output = []) {
    if (!initializerNode || typeof initializerNode !== "object") return output;
    const elements = Array.isArray(initializerNode.elements) ? initializerNode.elements : [];
    elements.forEach((element) => {
      if (element && typeof element === "object" && element.type === "array_initializer") {
        flattenArrayInitializerElements(element, output);
      } else {
        output.push(element);
      }
    });
    return output;
  }

  function layoutArrayInitializer(initializer, shape) {
    if (shape.length < 2) {
      const elements = flattenArrayInitializerElements(initializer);
      return { elements, used: elements.length, overflow: false };
    }

    const elements = [];
    const strides = shape.map((_, dimension) => arrayShapeProduct(shape, dimension + 1) || 1);
    let overflow = false;
    function place(group, dimension, offset) {
      let used = 0;
      for (const element of group.elements) {
        if (element?.type !== "array_initializer") {
          elements[offset + used] = element;
          used += 1;
          continue;
        }

        // A brace group initializes the next subarray, or a scalar when braces
        // were elided and an outer subarray has already been started.
        let child = dimension + 1;
        while (child < shape.length && used % strides[child - 1] !== 0) child += 1;
        if (child < shape.length) {
          place(element, child, offset + used);
        } else {
          const scalars = flattenArrayInitializerElements(element);
          if (scalars.length) elements[offset + used] = scalars[0];
          if (scalars.length > 1) overflow = true;
        }
        used += strides[child - 1];
      }
      if (shape[dimension] > 0 && used > shape[dimension] * strides[dimension]) overflow = true;
      return used;
    }
    const used = place(initializer, 0, 0);
    return { elements, used, overflow };
  }

  function formatArrayShape(shapeValue) {
    const shape = normalizeArrayShape(shapeValue, []);
    if (!shape.length) return "[]";
    return shape
      .map((dim, index) => {
        if (index === 0 && (!Number.isFinite(dim) || dim <= 0)) return "[]";
        return `[${Number.isFinite(dim) && dim > 0 ? (dim | 0) : "?"}]`;
      })
      .join("");
  }

  function arrayParameterShapesCompatible(expectedShapeValue, actualShapeValue) {
    const expectedShape = normalizeArrayShape(expectedShapeValue, []);
    const actualShape = normalizeArrayShape(actualShapeValue, []);
    if (!expectedShape.length) return true;
    if (!actualShape.length) return false;
    if (expectedShape.length !== actualShape.length) return false;
    for (let i = 1; i < expectedShape.length; i += 1) {
      const expected = expectedShape[i];
      const actual = actualShape[i];
      if (!Number.isFinite(expected) || expected <= 0) continue;
      if (!Number.isFinite(actual) || actual <= 0) continue;
      if ((expected | 0) !== (actual | 0)) return false;
    }
    return true;
  }

  const DEFAULT_USE_LIBRARIES = Object.freeze({
    stdio: ""
  });

  function normalizePathLike(value, preserveFileAnchors = false) {
    const raw = String(value || "").trim().replace(/\\/g, "/");
    if (!raw.length) return "";
    const anchored = raw.startsWith("/");
    const parts = [];
    for (const segment of raw.split("/")) {
      const part = segment.trim();
      if (!part || part === ".") continue;
      if (part === "..") {
        if (parts.length && parts.at(-1) !== "..") parts.pop();
        else if (preserveFileAnchors && !anchored) parts.push("..");
        else return "";
      } else {
        parts.push(part);
      }
    }
    if (!parts.length) return "";
    const prefix = preserveFileAnchors && (anchored ? "/" : raw.startsWith("./") ? "./" : "");
    return (prefix || "") + parts.join("/");
  }

  function stripUseLibrarySuffix(libraryName) {
    const normalized = String(libraryName || "").trim().replace(/\\/g, "/");
    return normalized.replace(/\.(h0|h|c0|c)$/i, "");
  }

  function normalizeUseLibrarySourceMap(raw) {
    const entries = raw instanceof Map ? raw : Object.entries(raw && typeof raw === "object" ? raw : {});
    const map = new Map();
    for (const [key, value] of entries) {
      const path = normalizePathLike(key).toLowerCase();
      if (!path) continue;
      const sourceName = String(value?.sourceName || "") || "<" + path + ">";
      const source = typeof value?.source === "string" ? value.source : String(value ?? "");
      const library = { sourceName, source };
      map.set(stripUseLibrarySuffix(path), library);
      map.set(path, library);
    }
    return map;
  }

  const INCLUDE_DIRECTIVE = /^#(?:use|include)\s*(?:<([^>]+)>|"([^"]+)")$/;
  const INCLUDE_PREFIX = /^\s*#(?:use|include)\s*$/;

  function scanMiniCIncludeLine(line, commentDepth) {
    if (!commentDepth && !line.includes("/*") && !line.includes("//")) return { code: line, commentDepth };
    let code = "";
    for (let index = 0; index < line.length;) {
      if (commentDepth) {
        const start = line.indexOf("/*", index);
        const end = line.indexOf("*/", index);
        const opening = start >= 0 && (end < 0 || start < end);
        const boundary = opening ? start : end;
        if (boundary < 0) return { code: code + " ".repeat(line.length - index), commentDepth };
        code += " ".repeat(boundary + 2 - index);
        index = boundary + 2;
        commentDepth += opening ? 1 : -1;
        continue;
      }
      const char = line[index];
      const next = line[index + 1];
      if (char === "/" && next === "/") break;
      if (char === "/" && next === "*") {
        code += "  ";
        index += 2;
        commentDepth = 1;
        continue;
      }
      if (char === '"' || char === "'" || (char === "<" && INCLUDE_PREFIX.test(code))) {
        const end = char === "<" ? ">" : char;
        const start = index++;
        while (index < line.length) {
          const literal = line[index++];
          if (literal === end) break;
          if (literal === "\\") index += 1;
        }
        code += line.slice(start, index);
      } else {
        code += char;
        index += 1;
      }
    }
    return { code, commentDepth };
  }

  function preprocessUseDirectives(sourceText, options = {}) {
    const subset = normalizeSubsetName(options.subset || "C1-NATIVE");
    const subsetIsS1OrHigher = subsetLevel(subset) >= subsetLevel("C0-S1");
    const includeResolver = typeof options.includeResolver === "function"
      ? options.includeResolver
      : null;
    const useLibrarySources = normalizeUseLibrarySourceMap(options.useLibrarySources);
    for (const [name, library] of normalizeUseLibrarySourceMap(DEFAULT_USE_LIBRARIES)) {
      if (!useLibrarySources.has(name)) useLibrarySources.set(name, library);
    }
    if (subset === "C1-NATIVE" && useLibrarySources.has("stdlib_native")) {
      useLibrarySources.set("stdlib", useLibrarySources.get("stdlib_native"));
      useLibrarySources.set("stdlib.h", useLibrarySources.get("stdlib_native"));
    }
    const sourceName = String(options.sourceName || "program.c");
    const diagnostics = [];
    const warnings = [];
    const loadedKeys = new Set();
    const activeStack = new Set([normalizePathLike(sourceName) || sourceName]);
    const outputLines = [];
    const origins = [];

    const resolveIncludeSource = ({ kind, target, fromSourceName, line }) => {
      // Quoted paths retain leading ../ until the resolver joins the containing directory.
      const normalizedTarget = normalizePathLike(target, kind === "file");
      if (!normalizedTarget) return null;
      if (kind === "lib") {
        const name = normalizedTarget.toLowerCase();
        const library = useLibrarySources.get(name) ?? useLibrarySources.get(stripUseLibrarySuffix(name));
        if (library) return library;
      }
      const callbackTarget = kind === "file" ? normalizedTarget.replace(/^(?:\.\/|\/)/, "") : normalizedTarget;
      const lookup = { kind, target: callbackTarget, fromSourceName, line };
      if (callbackTarget !== normalizedTarget) lookup.relativeTarget = normalizedTarget;
      const resolved = includeResolver?.(lookup);
      if (typeof resolved === "string") return { sourceName: callbackTarget, source: resolved };
      if (typeof resolved?.source === "string") {
        return { sourceName: String(resolved.sourceName || normalizedTarget), source: resolved.source };
      }
      if (typeof resolved?.error === "string" && resolved.error) return { error: resolved.error };
      return null;
    };

    const processUnit = (unitSource, unitName) => {
      const lines = String(unitSource ?? "").replace(/\r\n/g, "\n").split("\n");
      const unit = { sourceName: unitName, lines };
      const appendLine = (text, line) => {
        outputLines.push(text);
        origins.push({ unit, line });
      };
      const directiveDiagnostic = (message, line, column) => withDiagnosticContext(
        createDiagnostic(message, { line, column }, "preprocess"),
        unitName,
        lines
      );

      let seenNonUseContent = false;
      let commentDepth = 0;

      function processDirective(text, line, column) {
        const diagnostic = message => directiveDiagnostic(message, line, column);
        const match = text.match(INCLUDE_DIRECTIVE);
        if (!match) {
          const trimmed = lines[line - 1].slice(column - 1).trim();
          warnings.push(diagnostic(translateText("Ignoring unsupported preprocessor directive '{trimmed}'.", { trimmed })));
          return;
        }
        if (!subsetIsS1OrHigher) {
          diagnostics.push(diagnostic(translateText("#use/#include directives require subset C0-S1, current subset is {subset}.", { subset })));
          return;
        }
        if (seenNonUseContent) {
          diagnostics.push(diagnostic("#use/#include directives must appear before all other declarations and statements."));
          return;
        }

        const kind = match[1] == null ? "file" : "lib";
        const target = (match[1] ?? match[2]).trim();
        if (!target || (kind === "lib" && !normalizePathLike(target))) {
          diagnostics.push(diagnostic(translateText("Invalid #use target '{target}'.", { target })));
          return;
        }
        const resolved = resolveIncludeSource({ kind, target, fromSourceName: unitName, line });
        if (!resolved) {
          diagnostics.push(diagnostic(kind === "lib"
            ? "Unable to resolve library <" + target + ">."
            : 'Unable to resolve include file "' + target + '".'));
          return;
        }
        if (resolved.error) {
          diagnostics.push(diagnostic(resolved.error));
          return;
        }

        const resolvedName = normalizePathLike(resolved.sourceName) || resolved.sourceName;
        // The resolved file is its identity across directive spellings.
        if (activeStack.has(resolvedName)) {
          diagnostics.push(diagnostic(translateText("Circular include detected for '{target}'.", { target })));
          return;
        }
        if (loadedKeys.has(resolvedName)) return;
        loadedKeys.add(resolvedName);
        activeStack.add(resolvedName);
        const start = outputLines.length;
        processUnit(resolved.source, resolvedName);
        if (outputLines.length === start) appendLine("", line);
        activeStack.delete(resolvedName);
      }

      for (let index = 0; index < lines.length; index += 1) {
        const lineText = lines[index];
        const scanned = scanMiniCIncludeLine(lineText, commentDepth);
        commentDepth = scanned.commentDepth;
        const trimmed = scanned.code.trim();
        if (!trimmed.startsWith("#")) {
          if (trimmed) seenNonUseContent = true;
          appendLine(lineText, index + 1);
          continue;
        }

        // Comments crossing line boundaries must remain balanced after removing the directive.
        const start = scanned.code.search(/\S/);
        const prefix = lineText.slice(0, start);
        if (prefix.trim()) appendLine(prefix, index + 1);
        processDirective(trimmed, index + 1, start + 1);
        if (commentDepth) {
          const end = scanned.code.trimEnd().length;
          appendLine(" ".repeat(end) + lineText.slice(end), index + 1);
        }
      }
    };

    processUnit(sourceText, sourceName);
    return { source: outputLines.join("\n"), origins, diagnostics, warnings };
  }

  function inferDiagnosticSuggestion(message, phase) {
    const text = String(message || "");
    const lowered = text.toLowerCase();

    if (lowered.includes("expected ';'")) {
      return {
        code: "MC_SUGGEST_ADD_SEMICOLON",
        message: "Add ';' at the end of the statement.",
        action: "Insert a semicolon before the next token or closing brace."
      };
    }
    if (lowered.includes("unknown identifier")) {
      return {
        code: "MC_SUGGEST_DECLARE_SYMBOL",
        message: "This identifier is not declared in scope.",
        action: "Declare it first or fix the symbol name typo."
      };
    }
    if (lowered.includes("missing required function 'main'")) {
      return {
        code: "MC_SUGGEST_DEFINE_MAIN",
        message: "Program entrypoint is missing.",
        action: "Add 'int main(void) { ... }' to the source."
      };
    }
    if (lowered.includes("requires subset c0-s")) {
      return {
        code: "MC_SUGGEST_RAISE_SUBSET",
        message: "Feature requires a higher Mini-C subset level.",
        action: "Switch compiler subset to the required level or rewrite without that feature."
      };
    }
    if (lowered.includes("expects") && lowered.includes("argument")) {
      return {
        code: "MC_SUGGEST_FIX_CALL_ARGS",
        message: "Function call arguments do not match the function signature.",
        action: "Adjust argument count/types, or update the function prototype."
      };
    }
    if (lowered.includes("cannot assign to const") || lowered.includes("cannot modify const")) {
      return {
        code: "MC_SUGGEST_CONST_WRITE",
        message: "Const-qualified value cannot be written.",
        action: "Remove 'const' from declaration or assign to another writable variable."
      };
    }
    if (lowered.includes("array") && lowered.includes("requires an index expression")) {
      return {
        code: "MC_SUGGEST_ARRAY_INDEX",
        message: "Array identifier used where element value was expected.",
        action: "Use '[index]' to access an element, or pass the array where a pointer is expected."
      };
    }
    if (lowered.includes("omitted length requires")) {
      return {
        code: "MC_SUGGEST_ARRAY_LENGTH",
        message: "Array declaration omitted explicit size.",
        action: "Provide '[] = { ... }' with elements, or set an explicit length '[N]'."
      };
    }
    if (lowered.includes("division by zero") || lowered.includes("modulo by zero")) {
      return {
        code: "MC_SUGGEST_ZERO_DIVISION",
        message: "Compile-time arithmetic divides by zero.",
        action: "Change the divisor in this initializer expression."
      };
    }

    return {
      code: "MC_SUGGEST_REVIEW_SNIPPET",
      message: translateText("Review the highlighted {string} location.", { string: String(phase || "mini-c") }),
      action: "Fix the syntax or typing around the marked token."
    };
  }

  function withDiagnosticContext(diagnostic, sourceName, lines) {
    const { line, column } = diagnostic;
    if (!Number.isFinite(line) || line <= 0 || !lines.length) return diagnostic;
    const lineIndex = Math.max(0, Math.min(lines.length - 1, (line | 0) - 1));
    const startLineIndex = Math.max(0, lineIndex - 1);
    const endLineIndex = Math.min(lines.length - 1, lineIndex + 1);
    const width = String(endLineIndex + 1).length;
    const snippetLines = [];
    const focusText = String(lines[lineIndex] ?? "");
    const markerColumn = Number.isFinite(column) && column > 0
      ? Math.max(1, Math.min((column | 0), focusText.length + 1))
      : 1;

    for (let i = startLineIndex; i <= endLineIndex; i += 1) {
      const currentLine = String(lines[i] ?? "");
      const marker = i === lineIndex ? ">" : " ";
      snippetLines.push(`${marker}${String(i + 1).padStart(width, " ")} | ${currentLine}`);
      if (i === lineIndex) {
        snippetLines.push(` ${" ".repeat(width)} | ${" ".repeat(Math.max(0, markerColumn - 1))}^`);
      }
    }

    return {
      ...diagnostic,
      snippet: snippetLines.join("\n"),
      context: {
        sourceName,
        startLine: startLineIndex + 1,
        endLine: endLineIndex + 1,
        focusLine: lineIndex + 1,
        focusColumn: markerColumn,
        focusText
      }
    };
  }

  function typeCompatible(targetType, sourceType) {
    const target = normalizeTypeName(targetType);
    const source = normalizeTypeName(sourceType);
    if (target === source) return true;
    if ((target === "int" && source === "char") || (target === "char" && source === "int")) return true;
    if (isPointerTypeName(target) && isNullTypeName(source)) return true;
    if (isFunctionPointerTypeName(target) && isNullTypeName(source)) return true;
    if (isFunctionPointerTypeName(target) && isFunctionPointerTypeName(source)) return target === source;
    if (isVoidPointerTypeName(target) && isObjectPointerTypeName(source)) return true;
    if (isObjectPointerTypeName(target) && isVoidPointerTypeName(source)) return true;
    if (isPointerTypeName(target) && isPointerTypeName(source)) return target === source;
    return false;
  }

  function createDiagnostic(message, tokenOrNode = null, phase = "mini-c", details = null) {
    const normalizedMessage = String(message || "");
    const line = Number.isFinite(tokenOrNode?.line) ? tokenOrNode.line : 0;
    const column = Number.isFinite(tokenOrNode?.column) ? tokenOrNode.column : 0;
    const detailObject = details && typeof details === "object" ? details : null;
    const suggestion = detailObject?.suggestion && typeof detailObject.suggestion === "object"
      ? detailObject.suggestion
      : inferDiagnosticSuggestion(normalizedMessage, phase);
    const diagnostic = {
      message: normalizedMessage,
      line,
      column,
      phase: String(phase || "mini-c"),
      suggestion
    };
    if (typeof detailObject?.code === "string" && detailObject.code.trim()) {
      diagnostic.code = detailObject.code.trim();
    }
    return diagnostic;
  }

  function requiredSubsetFromDiagnostic(diagnostic) {
    const message = typeof diagnostic === "string"
      ? diagnostic
      : String(diagnostic?.message || "");
    const match = message.match(/\brequires?\s+(?:compiler\s+)?subset\s+(C1(?:[\/_-]NATIVE)?|C0-S[0-4])\b/i);
    if (!match) return "";
    const required = String(match[1] || "").toUpperCase();
    return required.startsWith("C1") ? "C1-NATIVE" : normalizeSubsetName(required);
  }

  function compactSubsetMismatchDiagnostics(diagnostics, activeSubset) {
    const entries = Array.isArray(diagnostics) ? diagnostics : [];
    const currentSubset = normalizeSubsetName(activeSubset || "C1-NATIVE");
    const currentLevel = subsetLevel(currentSubset);
    const subsetDiagnostics = [];
    const independentDiagnostics = [];
    let requiredSubset = "";
    let requiredLevel = currentLevel;

    entries.forEach((diagnostic) => {
      const candidate = requiredSubsetFromDiagnostic(diagnostic);
      if (!candidate) {
        independentDiagnostics.push(diagnostic);
        return;
      }
      subsetDiagnostics.push(diagnostic);
      const candidateLevel = subsetLevel(candidate);
      if (candidateLevel <= requiredLevel) return;
      requiredSubset = candidate;
      requiredLevel = candidateLevel;
    });

    if (!requiredSubset) return entries;

    const summary = createDiagnostic(
      translateText("Source requires compiler subset {requiredSubset}, but the current subset is {currentSubset}.", { requiredSubset, currentSubset }),
      null,
      "semantic",
      {
        code: "MC_SUBSET_MISMATCH",
        suggestion: {
          code: "MC_SUGGEST_RAISE_SUBSET",
          message: translateText("Use compiler subset {requiredSubset}.", { requiredSubset }),
          action: translateText("Select '{requiredSubset}' in Mini-C compiler preferences or rewrite the unsupported features.", { requiredSubset })
        }
      }
    );
    summary.requiredSubset = requiredSubset;
    summary.currentSubset = currentSubset;
    const preservedDiagnostics = requiredSubset === "C1-NATIVE" ? [] : independentDiagnostics;
    summary.suppressedDiagnosticCount = Math.max(0, entries.length - preservedDiagnostics.length - 1);
    return [summary, ...preservedDiagnostics];
  }

  function walkNode(node, visitor, seen = new Set()) {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    visitor(node);
    if (Array.isArray(node)) {
      node.forEach(entry => walkNode(entry, visitor, seen));
      return;
    }
    for (const key of Object.keys(node)) {
      if (!key.startsWith("_")) walkNode(node[key], visitor, seen);
    }
  }

  function containsRoutineCall(node) {
    let found = false;
    walkNode(node, entry => {
      if (entry.type === "call" && entry.signature?.intrinsic !== true) found = true;
    });
    return found;
  }

  function estimateExprTemps(node) {
    if (!node || typeof node !== "object") return 0;
    switch (node.type) {
      case "literal":
      case "string_literal":
      case "null_literal":
      case "identifier":
      case "sizeof":
        return 0;
      case "comma":
        return Math.max(estimateExprTemps(node.left), estimateExprTemps(node.right));
      case "alloc":
        return 1;
      case "alloc_array":
        return estimateExprTemps(node.length);
      case "unary":
        return estimateExprTemps(node.argument);
      case "cast":
        return estimateExprTemps(node.expression);
      case "member":
        return estimateExprTemps(node.target);
      case "array_initializer": {
        const elements = Array.isArray(node.elements) ? node.elements : [];
        return elements.reduce((peak, element, index) => Math.max(peak, index + estimateExprTemps(element)), 0);
      }
      case "assign":
        if (COMPOUND_ASSIGN_TO_BINARY[node.operator] && containsRoutineCall(node.value)) {
          return Math.max(estimateExprTemps(node.target), 2 + estimateExprTemps(node.value));
        }
        return node.target?.type === "identifier"
          ? estimateExprTemps(node.value)
          : Math.max(estimateExprTemps(node.target), 1 + estimateExprTemps(node.value));
      case "update":
        return Math.max(estimateExprTemps(node.target), node.target?.type === "identifier" ? 0 : 1);
      case "index": {
        const savedOperands = containsRoutineCall(node.index) ? (node.pointerIndex ? 2 : 1) : 0;
        return Math.max(
          estimateExprTemps(node.target),
          savedOperands + estimateExprTemps(node.index)
        );
      }
      case "call": {
        let peak = 0;
        const args = Array.isArray(node.args) ? node.args : [];
        for (let i = 0; i < args.length; i += 1) {
          peak = Math.max(peak, i + estimateExprTemps(args[i]));
        }
        return Math.max(peak, args.length);
      }
      case "binary": {
        if (node.operator === "&&" || node.operator === "||") {
          return Math.max(estimateExprTemps(node.left), estimateExprTemps(node.right));
        }
        return Math.max(estimateExprTemps(node.left), 1 + estimateExprTemps(node.right));
      }
      case "ternary":
        return Math.max(
          estimateExprTemps(node.condition),
          estimateExprTemps(node.whenTrue),
          estimateExprTemps(node.whenFalse)
        );
      default:
        return 0;
    }
  }

  function estimateStmtTemps(node) {
    if (!node || typeof node !== "object") return 0;
    switch (node.type) {
      case "block":
        return (node.statements || []).reduce((peak, stmt) => Math.max(peak, estimateStmtTemps(stmt)), 0);
      case "declaration":
        return node.initializer ? estimateExprTemps(node.initializer) : 0;
      case "return":
        return node.expression ? estimateExprTemps(node.expression) : 0;
      case "if":
        return Math.max(
          estimateExprTemps(node.condition),
          estimateStmtTemps(node.thenBranch),
          estimateStmtTemps(node.elseBranch)
        );
      case "while":
      case "do_while":
        return Math.max(estimateExprTemps(node.condition), estimateStmtTemps(node.body));
      case "switch":
        return (node.sections || []).reduce(
          (peak, section) => (section.statements || []).reduce(
            (innerPeak, stmt) => Math.max(innerPeak, estimateStmtTemps(stmt)),
            peak
          ),
          estimateExprTemps(node.discriminant) + 1
        );
      case "for":
        return Math.max(
          node.init && (node.init.type === "declaration" || node.init.type === "declaration_list")
            ? estimateStmtTemps(node.init)
            : estimateExprTemps(node.init),
          estimateExprTemps(node.condition),
          estimateExprTemps(node.update),
          estimateStmtTemps(node.body)
        );
      case "label":
      case "goto":
        return 0;
      case "declaration_list":
        return (node.declarations || []).reduce(
          (peak, declaration) => Math.max(peak, estimateStmtTemps(declaration)),
          0
        );
      case "expr_stmt":
        return estimateExprTemps(node.expression);
      case "assert":
      case "error":
        return estimateExprTemps(node.expression);
      default:
        return 0;
    }
  }

  function estimateContractTemps(node) {
    if (!node || typeof node !== "object") return 0;
    if (node.type === "while" || node.type === "do_while" || node.type === "for") {
      const invariantPeak = (node.invariants || []).reduce((peak, expr) => Math.max(peak, estimateExprTemps(expr)), 0);
      const bodyPeak = estimateContractTemps(node.body);
      return Math.max(invariantPeak, bodyPeak);
    }
    if (node.type === "block") {
      return (node.statements || []).reduce((peak, stmt) => Math.max(peak, estimateContractTemps(stmt)), 0);
    }
    if (node.type === "switch") {
      return (node.sections || []).reduce(
        (peak, section) => (section.statements || []).reduce(
          (innerPeak, stmt) => Math.max(innerPeak, estimateContractTemps(stmt)),
          peak
        ),
        0
      );
    }
    if (node.type === "if") {
      return Math.max(estimateContractTemps(node.thenBranch), estimateContractTemps(node.elseBranch));
    }
    return 0;
  }

  function lowerContractAnnotations(programAst) {
    const functions = Array.isArray(programAst?.functions) ? programAst.functions : [];

    function transformStatements(statements) {
      const transformed = [];
      let pendingInvariants = [];
      for (const original of statements) {
        const stmt = transformStatement(original);
        if (!stmt) continue;
        if (stmt.type === "assert" && stmt.contractKind === "invariant") {
          pendingInvariants.push(stmt);
          continue;
        }
        if (pendingInvariants.length && (stmt.type === "while" || stmt.type === "for")) {
          stmt.invariants.push(...pendingInvariants.map(annotation => annotation.expression));
        } else {
          transformed.push(...pendingInvariants);
        }
        pendingInvariants = [];
        transformed.push(stmt);
      }
      return transformed.concat(pendingInvariants);
    }

    function transformStatement(stmt) {
      if (!stmt || typeof stmt !== "object") return stmt;
      if (stmt.type === "block") {
        stmt.statements = transformStatements(stmt.statements || []);
      } else if (stmt.type === "if") {
        stmt.thenBranch = transformStatement(stmt.thenBranch);
        if (stmt.elseBranch) stmt.elseBranch = transformStatement(stmt.elseBranch);
      } else if (stmt.type === "switch") {
        (stmt.sections || []).forEach((section) => {
          section.statements = transformStatements(section.statements || []);
        });
      } else if (stmt.type === "while" || stmt.type === "do_while" || stmt.type === "for") {
        stmt.body = transformStatement(stmt.body);
        stmt.invariants = Array.isArray(stmt.invariants) ? stmt.invariants : [];
      }
      return stmt;
    }

    functions.forEach((fn) => {
      if (!fn || typeof fn !== "object" || !fn.body || fn.body.type !== "block") return;
      const statements = Array.isArray(fn.body.statements) ? fn.body.statements : [];
      const requires = [];
      const ensures = [];
      let cursor = 0;
      while (cursor < statements.length) {
        const stmt = statements[cursor];
        if (stmt?.type !== "assert") break;
        const kind = String(stmt.contractKind || "").toLowerCase();
        if (kind === "requires") {
          requires.push(stmt.expression);
          cursor += 1;
          continue;
        }
        if (kind === "ensures") {
          ensures.push(stmt.expression);
          cursor += 1;
          continue;
        }
        break;
      }
      fn.contracts = {
        requires,
        ensures
      };
      fn.body.statements = statements.slice(cursor);
      fn.body = transformStatement(fn.body);
    });

    return programAst;
  }

  const POINTER_RAW = 1;
  const POINTER_NULL = 2;
  const POINTER_HEAP = 4;
  const POINTER_FIXED = 8;

  function pointerBound(node) {
    if (!node) return null;
    if (node._pointerBinding) return node._pointerBinding.pointerBound;
    if (node.type === "alloc" || node.type === "alloc_array") {
      return Number.isFinite(node.allocationLength)
        ? { length: node.allocationLength }
        : { header: true };
    }
    if (Number.isFinite(node.boundLength)) return { length: node.boundLength };
    if (Number.isFinite(node.boundSlot)) return { slot: node.boundSlot };
    if (node.type === "comma") return pointerBound(node.right);
    if (node.type === "assign" && node.operator === "=") return pointerBound(node.target);
    if (node.type === "ternary") {
      const left = pointerBound(node.whenTrue);
      const right = pointerBound(node.whenFalse);
      if (left?.header && right?.header) return left;
      if (Number.isFinite(left?.length) && left.length === right?.length) return left;
    }
    return null;
  }

  function planPointerBounds(bindings) {
    function origins(node) {
      if (node === undefined) return POINTER_RAW;
      if (!node || node.type === "null_literal") return POINTER_NULL;
      if (node._pointerBinding) return node._pointerBinding.pointerOrigins;
      if (node.type === "alloc" || node.type === "alloc_array") return POINTER_HEAP;
      if (Number.isFinite(node.boundLength) || Number.isFinite(node.boundSlot)) return POINTER_FIXED;
      if (node.type === "comma") return origins(node.right);
      if (node.type === "ternary") return origins(node.whenTrue) | origins(node.whenFalse);
      if (node.type === "assign" && node.operator === "=") return origins(node.value);
      return POINTER_RAW;
    }

    // Alias cycles converge because every pass can only add possible origins.
    let changed = true;
    while (changed) {
      changed = false;
      for (const binding of bindings) {
        const previous = binding.pointerOrigins;
        const next = binding.pointerAddressTaken
          ? POINTER_RAW
          : binding.pointerValues.reduce((mask, value) => mask | origins(value), previous);
        if (next !== previous) {
          binding.pointerOrigins = next;
          changed = true;
        }
      }
    }

    function fixedBound(node, seen) {
      const binding = node?._pointerBinding;
      if (binding && binding.pointerValues.length === 1 && !binding.pointerAddressTaken && !seen.has(binding)) {
        seen.add(binding);
        const length = fixedBound(binding.pointerValues[0], seen);
        seen.delete(binding);
        return length;
      }
      if (!binding && Number.isFinite(node?.allocationLength)) return node.allocationLength;
      if (!binding && Number.isFinite(node?.boundLength)) return node.boundLength;
      return null;
    }

    for (const binding of bindings) {
      const mask = binding.pointerOrigins;
      if (!(mask & (POINTER_HEAP | POINTER_FIXED))) continue;
      const length = binding.pointerValues.length === 1
        ? fixedBound(binding.pointerValues[0], new Set([binding]))
        : null;
      if (length !== null) {
        binding.pointerBound = { length };
      } else if (!(mask & (POINTER_RAW | POINTER_FIXED))) {
        binding.pointerBound = { header: true };
      } else if (binding.pointerOwner) {
        const frame = binding.pointerOwner._bind;
        binding.pointerBound = { slot: frame.localSlotCount++, optional: true };
      } else {
        binding.pointerBound = { global: true, optional: true };
      }
    }
  }

  function analyzeProgram(programAst, options = {}) {
    const diagnostics = [];
    const functions = Array.isArray(programAst?.functions) ? programAst.functions : [];
    const prototypes = Array.isArray(programAst?.prototypes) ? programAst.prototypes : [];
    const globals = Array.isArray(programAst?.globals) ? programAst.globals : [];
    const structDecls = Array.isArray(programAst?.structs) ? programAst.structs : [];
    const typedefDecls = Array.isArray(programAst?.typedefs) ? programAst.typedefs : [];
    const pointerBindings = [];
    function trackPointer(symbol, owner, value) {
      symbol.pointerOwner = owner;
      symbol.pointerValues = [value];
      symbol.pointerOrigins = 0;
      symbol.pointerBound = null;
      pointerBindings.push(symbol);
    }
    const activeSubset = normalizeSubsetName(options.subset || "C1-NATIVE");
    const activeSubsetLevel = subsetLevel(activeSubset);
    const nativeSubsetEnabled = activeSubsetLevel >= subsetLevel("C1-NATIVE");
    const signatureTable = new Map();
    const globalTable = new Map();
    const structTable = new Map();
    const typedefTable = new Map();

    const resolveAliasType = (typeName, depth = 0) => {
      const normalized = normalizeTypeName(typeName);
      if (depth > 32) return normalized;
      const pointerMatch = normalized.match(/^(.*?)(\*+)$/);
      if (pointerMatch) {
        const base = resolveAliasType(pointerMatch[1], depth + 1);
        return `${base}${pointerMatch[2]}`;
      }
      if (typedefTable.has(normalized)) {
        return resolveAliasType(typedefTable.get(normalized), depth + 1);
      }
      return normalized;
    };

    const typeWordSize = (typeName) => {
      const resolved = resolveAliasType(typeName);
      if (isStructTypeName(resolved)) {
        const structName = resolved.replace(/^struct\s+/, "");
        const structInfo = structTable.get(structName);
        if (structInfo && Number.isFinite(structInfo.wordSize) && structInfo.wordSize > 0) {
          return structInfo.wordSize | 0;
        }
      }
      return 1;
    };

    const pointerElementAccessBytes = (pointerTypeNameValue) => {
      const resolvedPointerType = resolveAliasType(pointerTypeNameValue || "int*");
      const elementType = resolveAliasType(dereferenceTypeName(resolvedPointerType));
      if (nativeSubsetEnabled && elementType === "char") return 1;
      return Math.max(1, typeWordSize(elementType)) * 4;
    };

    const isNativeByteArray = (typeName, declarationKind, arrayShape) => (
      nativeSubsetEnabled
      && declarationKind === "array"
      && resolveAliasType(typeName || "int") === "char"
      && normalizeArrayShape(arrayShape, []).length === 1
    );

    const typeCompatibleProfile = (targetType, sourceType) => {
      if (typeCompatible(targetType, sourceType)) return true;
      if (!nativeSubsetEnabled) return false;

      const target = resolveAliasType(targetType);
      const source = resolveAliasType(sourceType);
      if ((target === "string" && source === "char*") || (target === "char*" && source === "string")) {
        return true;
      }
      // In C a condition yields an int, so the native profile lets a bool result
      // flow into an int without a cast. C0 keeps the two types apart.
      if ((target === "int" && source === "bool") || (target === "bool" && source === "int")) {
        return true;
      }
      return false;
    };

    // C accepts any scalar where a condition is expected; C0 demands bool.
    const isConditionType = (typeName) => isBooleanType(typeName)
      || (nativeSubsetEnabled
        && (isNumericType(typeName) || isPointerTypeName(resolveAliasType(typeName))));

    const isDefinedStructType = (typeName) => {
      const resolved = resolveAliasType(typeName);
      if (!isLargeStructTypeName(resolved)) return false;
      const structName = resolved.replace(/^struct\s+/, "");
      const structInfo = structTable.get(structName);
      return !!structInfo && structInfo.forward !== true;
    };

    const structFieldInfo = (typeName, fieldName) => {
      const resolved = resolveAliasType(typeName);
      if (!isStructTypeName(resolved)) return null;
      const structName = resolved.replace(/^struct\s+/, "");
      const structInfo = structTable.get(structName);
      if (!structInfo) return null;
      const field = structInfo.fields.get(String(fieldName || ""));
      if (!field) return null;
      return field;
    };

    const signatureFromNode = (node, intrinsic = false) => ({
      name: String(node?.name || ""),
      params: Array.isArray(node?.params) ? node.params.length : 0,
      paramTypes: Array.isArray(node?.params) ? node.params.map((param) => resolveAliasType(param?.valueType || "int")) : [],
      paramKinds: Array.isArray(node?.params)
        ? node.params.map((param) => normalizeParamKind(param?.declarationKind === "array" ? "array" : "scalar"))
        : [],
      paramArrayShapes: Array.isArray(node?.params)
        ? node.params.map((param) => (param?.declarationKind === "array"
          ? normalizeArrayShape(param?.arrayShape, [0])
          : []))
        : [],
      returnType: resolveAliasType(node?.returnType || "int"),
      intrinsic: intrinsic === true,
      defined: intrinsic === true,
      minSubset: intrinsic === true ? normalizeSubsetName(node?.minSubset || "C0-S0") : "C0-S0",
      variadic: node?.variadic === true
    });

    const signaturesCompatible = (left, right) => {
      if (!left || !right) return false;
      if (normalizeTypeName(left.returnType) !== normalizeTypeName(right.returnType)) return false;
      if (Boolean(left.variadic) !== Boolean(right.variadic)) return false;
      const leftTypes = Array.isArray(left.paramTypes) ? left.paramTypes : [];
      const rightTypes = Array.isArray(right.paramTypes) ? right.paramTypes : [];
      if (leftTypes.length !== rightTypes.length) return false;
      const leftKinds = Array.isArray(left.paramKinds) ? left.paramKinds : [];
      const rightKinds = Array.isArray(right.paramKinds) ? right.paramKinds : [];
      const leftShapes = Array.isArray(left.paramArrayShapes) ? left.paramArrayShapes : [];
      const rightShapes = Array.isArray(right.paramArrayShapes) ? right.paramArrayShapes : [];
      for (let i = 0; i < leftTypes.length; i += 1) {
        const leftType = normalizeTypeName(leftTypes[i]);
        const rightType = normalizeTypeName(rightTypes[i]);
        if (leftType !== rightType) return false;
        const leftKind = normalizeParamKind(leftKinds[i]);
        const rightKind = normalizeParamKind(rightKinds[i]);
        if (leftKind !== rightKind) return false;
        if (leftKind === "array" && !arrayParameterShapesCompatible(leftShapes[i], rightShapes[i])) return false;
      }
      return true;
    };

    typedefDecls.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const alias = normalizeTypeName(entry.alias || "");
      const valueType = normalizeTypeName(entry.valueType || "int");
      if (!alias || alias === "__error_typedef") return;
      if (FUNCTION_RETURN_TYPES.has(alias) || alias === "struct") {
        diagnostics.push(createDiagnostic(translateText("Invalid typedef alias '{alias}'.", { alias }), entry, "semantic"));
        return;
      }
      if (typedefTable.has(alias)) {
        diagnostics.push(createDiagnostic(translateText("Duplicate typedef alias '{alias}'.", { alias }), entry, "semantic"));
        return;
      }
      if (requiresC1SubsetType(valueType) && !nativeSubsetEnabled) {
        diagnostics.push(createDiagnostic(
          translateText("Typedef '{alias}' requires subset C1/native, current subset is {activeSubset}.", { alias, activeSubset }),
          entry,
          "semantic"
        ));
      }
      const conflictsWithValueName = globals.some((globalDecl) => normalizeTypeName(globalDecl?.name || "") === alias)
        || prototypes.some((prototype) => normalizeTypeName(prototype?.name || "") === alias)
        || functions.some((fn) => normalizeTypeName(fn?.name || "") === alias);
      if (conflictsWithValueName) {
        diagnostics.push(createDiagnostic(translateText("Typedef alias '{alias}' conflicts with an existing variable or function name.", { alias }), entry, "semantic"));
        return;
      }
      typedefTable.set(alias, valueType);
    });

    structDecls.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const rawStructName = String(entry.name || "").trim();
      const structName = normalizeTypeName(rawStructName || "");
      if (!structName || structName === "__error_struct") return;
      const existing = structTable.get(structName);
      if (entry.forward === true) {
        if (!existing) {
          structTable.set(structName, { name: structName, forward: true, wordSize: 1, fields: new Map() });
        }
        return;
      }
      if (existing && existing.forward !== true) {
        diagnostics.push(createDiagnostic(translateText("Duplicate struct definition '{structName}'.", { structName }), entry, "semantic"));
        return;
      }
      const fields = new Map();
      let nextOffsetWords = 0;
      (entry.fields || []).forEach((field) => {
        const fieldName = String(field?.name || "").trim();
        if (!fieldName) return;
        if (fields.has(fieldName)) {
          diagnostics.push(createDiagnostic(translateText("Duplicate field '{fieldName}' in struct '{structName}'.", { fieldName, structName }), field, "semantic"));
          return;
        }
        const fieldType = resolveAliasType(field?.valueType || "int");
        const fieldWords = Math.max(1, typeWordSize(fieldType));
        fields.set(fieldName, {
          name: fieldName,
          typeName: fieldType,
          offsetWords: nextOffsetWords,
          wordSize: fieldWords
        });
        nextOffsetWords += fieldWords;
      });
      structTable.set(structName, {
        name: structName,
        forward: false,
        wordSize: Math.max(1, nextOffsetWords | 0),
        fields
      });
    });

    Object.values(INTRINSICS).forEach((intrinsic) => {
      const intrinsicParamKinds = Array.isArray(intrinsic.paramKinds)
        ? intrinsic.paramKinds.map((kind) => normalizeParamKind(kind))
        : Array.from({ length: Number(intrinsic.params || 0) }, () => "scalar");
      signatureTable.set(intrinsic.name, {
        ...intrinsic,
        paramKinds: intrinsicParamKinds,
        intrinsic: true,
        defined: true
      });
    });

    prototypes.forEach((prototype) => {
      if (!prototype || typeof prototype !== "object") return;
      if (!prototype.name || prototype.name === "__error") return;
      const nextSignature = signatureFromNode(prototype, false);
      const existing = signatureTable.get(nextSignature.name);
      if (existing?.intrinsic) {
        diagnostics.push(createDiagnostic(translateText("Function name '{name}' conflicts with intrinsic function.", { name: nextSignature.name }), prototype, "semantic"));
        return;
      }
      if (existing && !signaturesCompatible(existing, nextSignature)) {
        diagnostics.push(createDiagnostic(translateText("Prototype for '{name}' does not match previous declaration.", { name: nextSignature.name }), prototype, "semantic"));
        return;
      }
      if (!existing) signatureTable.set(nextSignature.name, nextSignature);
    });

    functions.forEach((fn) => {
      if (!fn || typeof fn !== "object") return;
      if (!fn.name || fn.name === "__error") return;
      const nextSignature = signatureFromNode(fn, false);
      const existing = signatureTable.get(nextSignature.name);
      if (existing?.intrinsic) {
        diagnostics.push(createDiagnostic(translateText("Function name '{name}' conflicts with intrinsic function.", { name: nextSignature.name }), fn, "semantic"));
        return;
      }
      if (existing && existing.defined === true) {
        diagnostics.push(createDiagnostic(translateText("Duplicate function '{name}'.", { name: nextSignature.name }), fn, "semantic"));
        return;
      }
      if (existing && !signaturesCompatible(existing, nextSignature)) {
        diagnostics.push(createDiagnostic(translateText("Definition of '{name}' does not match prototype.", { name: nextSignature.name }), fn, "semantic"));
        return;
      }
      signatureTable.set(nextSignature.name, {
        ...nextSignature,
        defined: true
      });
    });

    if (!signatureTable.has("main") || signatureTable.get("main")?.intrinsic || signatureTable.get("main")?.defined !== true) {
      diagnostics.push(createDiagnostic("Missing required function 'main'.", functions[0] || null, "semantic",
        { code: "MC_MISSING_ENTRY_POINT" }));
    } else {
      const mainSignature = signatureTable.get("main");
      const mainNode = functions.find((entry) => entry?.name === "main") || null;
      const mainReturnType = normalizeTypeName(mainSignature?.returnType || "int");
      const mainParamCount = Number(mainSignature?.params || 0);
      const mainParamTypes = Array.isArray(mainSignature?.paramTypes) ? mainSignature.paramTypes.map((entry) => normalizeTypeName(entry)) : [];
      const allowNativeArgvSignature = nativeSubsetEnabled
        && mainParamCount === 2
        && mainParamTypes[0] === "int"
        && (mainParamTypes[1] === "char**" || mainParamTypes[1] === "string*");
      const allowClassicSignature = mainParamCount === 0;
      if (mainReturnType !== "int" || (!allowClassicSignature && !allowNativeArgvSignature)) {
        diagnostics.push(createDiagnostic(
          nativeSubsetEnabled
            ? "Function 'main' must match 'int main(void)' or 'int main(int argc, char** argv)'."
            : "Function 'main' must match signature 'int main(void)'.",
          mainNode || functions[0] || null,
          "semantic"
        ));
      }
    }

    const globalConstTable = new Map();

    function evaluateStaticExpression(expr, ownerNode, evaluated = true) {
      if (!expr || typeof expr !== "object") {
        diagnostics.push(createDiagnostic("Global initializers must be compile-time literal expressions.", ownerNode || expr, "semantic"));
        return { ok: false, kind: "int", typeName: "int", value: 0 };
      }

      if (expr.type === "literal") {
        const typeName = normalizeTypeName(expr.literalType || "int");
        const value = Number(expr.value) | 0;
        return { ok: true, kind: "int", typeName, value };
      }

      if (expr.type === "null_literal") {
        return { ok: true, kind: "int", typeName: "null", value: 0 };
      }

      if (expr.type === "string_literal") {
        return { ok: true, kind: "string", typeName: "string", value: String(expr.value || "") };
      }

      if (expr.type === "identifier") {
        const constantInfo = globalConstTable.get(expr.name);
        if (!constantInfo) {
          diagnostics.push(createDiagnostic(
            translateText("Global initializer '{value}' can only reference previous 'const' globals.", { value: ownerNode?.name || "value" }),
            expr,
            "semantic"
          ));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        return { ...constantInfo, ok: true };
      }

      if (expr.type === "cast") {
        const inner = evaluateStaticExpression(expr.expression, ownerNode, evaluated);
        if (!inner.ok) return inner;
        const targetType = resolveAliasType(expr.targetType || "int");
        if (targetType === "string") {
          if (inner.kind !== "string") {
            diagnostics.push(createDiagnostic("Only string expressions can be cast to string.", expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
          }
          return { ok: true, kind: "string", typeName: "string", value: String(inner.value || "") };
        }
        if (inner.kind !== "int") {
          diagnostics.push(createDiagnostic(translateText("Cannot cast string expression to '{targetType}'.", { targetType }), expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        let casted = inner.value | 0;
        if (targetType === "bool") casted = casted === 0 ? 0 : 1;
        else if (targetType === "char") casted &= 0xff;
        return { ok: true, kind: "int", typeName: targetType, value: casted | 0 };
      }

      if (expr.type === "unary") {
        const inner = evaluateStaticExpression(expr.argument, ownerNode, evaluated);
        if (!inner.ok) return inner;
        if (inner.kind !== "int") {
          diagnostics.push(createDiagnostic(translateText("Unary '{operator}' is not valid for string constant expression.", { operator: expr.operator }), expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        switch (expr.operator) {
          case "+":
            return { ok: true, kind: "int", typeName: "int", value: inner.value | 0 };
          case "-":
            return { ok: true, kind: "int", typeName: "int", value: (-(inner.value | 0)) | 0 };
          case "~":
            return { ok: true, kind: "int", typeName: "int", value: (~(inner.value | 0)) | 0 };
          case "!":
            return { ok: true, kind: "int", typeName: "bool", value: (inner.value | 0) === 0 ? 1 : 0 };
          default:
            diagnostics.push(createDiagnostic(translateText("Unsupported unary operator '{operator}' in global initializer.", { operator: expr.operator }), expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
      }

      if (expr.type === "binary") {
        const left = evaluateStaticExpression(expr.left, ownerNode, evaluated);
        const lv = left.value | 0;
        const skipsRight = left.ok && left.kind === "int"
          && ((expr.operator === "&&" && lv === 0) || (expr.operator === "||" && lv !== 0));
        // A short-circuited operand still has to be a valid constant expression.
        const right = evaluateStaticExpression(expr.right, ownerNode, evaluated && !skipsRight);
        if (!left.ok || !right.ok) return { ok: false, kind: "int", typeName: "int", value: 0 };
        if (left.kind !== "int" || right.kind !== "int") {
          diagnostics.push(createDiagnostic("Global initializer binary expression requires integer operands.", expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        const rv = right.value | 0;
        switch (expr.operator) {
          case "+": return { ok: true, kind: "int", typeName: "int", value: (lv + rv) | 0 };
          case "-": return { ok: true, kind: "int", typeName: "int", value: (lv - rv) | 0 };
          case "*": return { ok: true, kind: "int", typeName: "int", value: Math.imul(lv, rv) | 0 };
          case "/":
          case "%": {
            const divide = expr.operator === "/";
            const overflows = lv === -2147483648 && rv === -1;
            if (evaluated && (rv === 0 || overflows)) {
              const message = overflows
                ? "Arithmetic overflow"
                : divide ? "Division by zero in global initializer." : "Modulo by zero in global initializer.";
              diagnostics.push(createDiagnostic(message, expr, "semantic"));
              return { ok: false, kind: "int", typeName: "int", value: 0 };
            }
            const value = divide ? lv / rv : lv % rv;
            return { ok: true, kind: "int", typeName: "int", value: value | 0 };
          }
          case "&": return { ok: true, kind: "int", typeName: "int", value: (lv & rv) | 0 };
          case "|": return { ok: true, kind: "int", typeName: "int", value: (lv | rv) | 0 };
          case "^": return { ok: true, kind: "int", typeName: "int", value: (lv ^ rv) | 0 };
          case "<<": return { ok: true, kind: "int", typeName: "int", value: (lv << (rv & 31)) | 0 };
          case ">>": return { ok: true, kind: "int", typeName: "int", value: (lv >> (rv & 31)) | 0 };
          case "<": return { ok: true, kind: "int", typeName: "bool", value: lv < rv ? 1 : 0 };
          case "<=": return { ok: true, kind: "int", typeName: "bool", value: lv <= rv ? 1 : 0 };
          case ">": return { ok: true, kind: "int", typeName: "bool", value: lv > rv ? 1 : 0 };
          case ">=": return { ok: true, kind: "int", typeName: "bool", value: lv >= rv ? 1 : 0 };
          case "==": return { ok: true, kind: "int", typeName: "bool", value: lv === rv ? 1 : 0 };
          case "!=": return { ok: true, kind: "int", typeName: "bool", value: lv !== rv ? 1 : 0 };
          case "&&": return { ok: true, kind: "int", typeName: "bool", value: (lv !== 0 && rv !== 0) ? 1 : 0 };
          case "||": return { ok: true, kind: "int", typeName: "bool", value: (lv !== 0 || rv !== 0) ? 1 : 0 };
          default:
            diagnostics.push(createDiagnostic(translateText("Unsupported binary operator '{operator}' in global initializer.", { operator: expr.operator }), expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
      }

      diagnostics.push(createDiagnostic("Global initializers must be compile-time literal expressions.", ownerNode || expr, "semantic"));
      return { ok: false, kind: "int", typeName: "int", value: 0 };
    }

    globals.forEach((globalDecl) => {
      if (!globalDecl || typeof globalDecl !== "object") return;
      const declarationType = normalizeTypeName(globalDecl.valueType || "int");
      const isArray = globalDecl.declarationKind === "array";
      const resolvedDeclType = resolveAliasType(declarationType);
      const elementWordSize = Math.max(1, typeWordSize(resolvedDeclType));
      const normalizedShape = isArray
        ? normalizeArrayShape(globalDecl.arrayShape, [Math.max(1, globalDecl.arrayLength | 0)])
        : [];
      const byteArrayStorage = isNativeByteArray(resolvedDeclType, globalDecl.declarationKind, normalizedShape);
      const arraySlotCount = isArray
        ? Math.max(1, arrayShapeProduct(normalizedShape)) * elementWordSize
        : elementWordSize;
      const isAggregate = isArray || (!isArray && arraySlotCount > 1);
      globalDecl.arrayShape = normalizedShape;
      globalDecl.arrayLength = normalizedShape[0] || 0;
      if (!isDeclarationTypeName(resolvedDeclType)) {
        diagnostics.push(createDiagnostic(translateText("Unsupported global declaration type '{declarationType}'.", { declarationType }), globalDecl, "semantic"));
      }
      if (resolvedDeclType === "void") {
        diagnostics.push(createDiagnostic("Global declarations cannot use raw 'void' type.", globalDecl, "semantic"));
      }
      if (requiresC1SubsetType(resolvedDeclType) && !nativeSubsetEnabled) {
        diagnostics.push(createDiagnostic(
          translateText("Type '{declarationType}' requires subset C1/native, current subset is {activeSubset}.", { declarationType, activeSubset }),
          globalDecl,
          "semantic"
        ));
      }
      if (!isArray && isLargeStructTypeName(resolvedDeclType)) {
        diagnostics.push(createDiagnostic(
          translateText("Direct global of type '{resolvedDeclType}' is not supported in C0; use pointer or array.", { resolvedDeclType }),
          globalDecl,
          "semantic"
        ));
      }
      if (requiresS4SubsetType(resolvedDeclType) && activeSubsetLevel < subsetLevel("C0-S4")) {
        diagnostics.push(createDiagnostic(
          translateText("Type '{declarationType}' declarations require subset C0-S4, current subset is {activeSubset}.", { declarationType, activeSubset }),
          globalDecl,
          "semantic"
        ));
      }
      if (signatureTable.has(globalDecl.name)) {
        diagnostics.push(createDiagnostic(translateText("Global '{name}' conflicts with an existing function/intrinsic name.", { name: globalDecl.name }), globalDecl, "semantic"));
      }
      if (globalTable.has(globalDecl.name)) {
        diagnostics.push(createDiagnostic(translateText("Duplicate global symbol '{name}'.", { name: globalDecl.name }), globalDecl, "semantic"));
      }
      if (isAggregate && globalDecl.initializer) {
        if (byteArrayStorage && globalDecl.initializer.type === "string_literal") {
          const byteLength = stringToByteList(globalDecl.initializer.value || "").length;
          if (byteLength > (globalDecl.arrayLength | 0)) {
            diagnostics.push(createDiagnostic(
              translateText("String initializer is longer than array '{name}' capacity.", { name: globalDecl.name }),
              globalDecl.initializer,
              "semantic"
            ));
          }
          globalDecl._byteArrayStringInit = String(globalDecl.initializer.value || "");
        } else if (globalDecl.initializer.type !== "array_initializer") {
          diagnostics.push(createDiagnostic("Aggregate declarations require brace-based initializer lists.", globalDecl.initializer, "semantic"));
        } else {
          const { elements, used, overflow } = layoutArrayInitializer(globalDecl.initializer, normalizedShape);
          const aggregateCapacity = byteArrayStorage ? (globalDecl.arrayLength | 0) : arraySlotCount;
          if (overflow || used > aggregateCapacity) {
            diagnostics.push(createDiagnostic(translateText("Initializer has more elements than array '{name}' capacity.", { name: globalDecl.name }), globalDecl.initializer, "semantic"));
          }
          globalDecl._staticInitElements = elements.map((element) => {
            const evaluated = evaluateStaticExpression(element, globalDecl);
            if (evaluated.ok) {
              const inferredType = evaluated.kind === "string" ? "string" : normalizeTypeName(evaluated.typeName || "int");
              if (!typeCompatibleProfile(resolvedDeclType, resolveAliasType(inferredType))) {
                diagnostics.push(createDiagnostic(
                  translateText("Array '{name}' element initializer type '{inferredType}' is incompatible with '{declarationType}'.", { name: globalDecl.name, inferredType, declarationType }),
                  element,
                  "semantic"
                ));
              }
            }
            return evaluated;
          });
        }
      } else if (globalDecl.initializer) {
        if (globalDecl.initializer.type === "array_initializer") {
          diagnostics.push(createDiagnostic("Brace initializer is only valid for aggregate declarations.", globalDecl, "semantic"));
        } else {
          const evaluated = evaluateStaticExpression(globalDecl.initializer, globalDecl);
          if (evaluated.ok) {
            const inferredType = evaluated.kind === "string" ? "string" : normalizeTypeName(evaluated.typeName || "int");
            if (!typeCompatibleProfile(resolvedDeclType, resolveAliasType(inferredType))) {
              diagnostics.push(createDiagnostic(
                translateText("Cannot initialize global '{name}' of type '{declarationType}' with '{inferredType}'.", { name: globalDecl.name, declarationType, inferredType }),
                globalDecl,
                "semantic"
              ));
            } else {
              globalDecl._staticInit = evaluated;
            }
          }
        }
      }
      const info = {
        name: globalDecl.name,
        kind: isArray
          ? "array"
          : (isPointerTypeName(resolvedDeclType) ? "pointer" : (isLargeStructTypeName(resolvedDeclType) ? "struct" : "scalar")),
        slotCount: arraySlotCount,
        arrayShape: isArray ? normalizedShape : [],
        elementWordSize,
        typeName: resolvedDeclType,
        storage: "global",
        globalLabel: globalDecl.name,
        isConst: globalDecl.isConst === true,
        boundLength: byteArrayStorage ? (normalizedShape[0] | 0) : 0,
        byteArrayStorage
      };
      globalTable.set(globalDecl.name, info);
      if (info.kind === "pointer") {
        trackPointer(info, null, globalDecl.initializer || null);
        globalDecl._pointerBinding = info;
      }
      if (info.isConst && !isArray) {
        if (globalDecl._staticInit) {
          globalConstTable.set(globalDecl.name, { ...globalDecl._staticInit });
        } else {
          globalConstTable.set(
            globalDecl.name,
            resolvedDeclType === "string"
              ? { ok: true, kind: "string", typeName: "string", value: "" }
              : { ok: true, kind: "int", typeName: declarationType, value: 0 }
          );
        }
      }
      globalDecl.storage = "global";
      globalDecl.valueType = resolvedDeclType;
      globalDecl.symbolKind = info.kind;
      globalDecl.slotCount = info.slotCount;
      globalDecl.arrayShape = info.arrayShape;
      globalDecl.elementWordSize = info.elementWordSize;
      globalDecl.globalLabel = info.globalLabel;
      globalDecl.byteArrayStorage = info.byteArrayStorage === true;
    });

    function bindFunction(fn) {
      const scopeStack = [];
      let nextSlot = 0;
      let unevaluatedOperandDepth = 0;
      const contractOldCaptures = [];

      const checkFunctionDefinition = (signature, node) => {
        if (signature.defined || unevaluatedOperandDepth > 0) return;
        diagnostics.push(createDiagnostic(
          translateText("Missing definition for declared function '{name}'.", { name: signature.name }),
          node,
          "semantic",
          { code: "MC_FUNCTION_NOT_DEFINED" }
        ));
      };

      const pushScope = () => scopeStack.push(new Map());
      const popScope = () => scopeStack.pop();
      const currentScope = () => scopeStack[scopeStack.length - 1];

      const declare = (name, node, slotCount = 1, kind = "scalar", typeName = "int", isConst = false, arrayShape = null) => {
        for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
          if (scopeStack[i].has(name)) {
            diagnostics.push(createDiagnostic(
              translateText("Duplicate local symbol '{name}' in an overlapping scope.", { name }),
              node,
              "semantic"
            ));
            return scopeStack[i].get(name);
          }
        }
        const scope = currentScope();
        const normalizedSlotCount = Number.isFinite(slotCount) && slotCount > 0 ? (slotCount | 0) : 1;
        const isArrayLikeKind = kind === "array" || kind === "array_ref";
        const normalizedShape = normalizeArrayShape(arrayShape, isArrayLikeKind ? [normalizedSlotCount] : []);
        const resolvedType = resolveAliasType(typeName || "int");
        const info = {
          name,
          slot: nextSlot,
          slotCount: normalizedSlotCount,
          kind: String(kind || "scalar"),
          arrayShape: normalizedShape,
          elementWordSize: Math.max(1, typeWordSize(resolvedType)),
          typeName: resolvedType,
          isConst: isConst === true,
          boundLength: 0,
          boundSlot: null,
          byteArrayStorage: false
        };
        nextSlot += normalizedSlotCount;
        scope.set(name, info);
        return info;
      };

      const lookup = (name) => {
        for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
          if (scopeStack[i].has(name)) return scopeStack[i].get(name);
        }
        if (globalTable.has(name)) return globalTable.get(name);
        return null;
      };

      const resolve = (name, node) => {
        const symbol = lookup(name);
        if (symbol) return symbol;
        diagnostics.push(createDiagnostic(translateText("Unknown identifier '{name}'.", { name }), node, "semantic"));
        return null;
      };

      const registerContractOldCapture = (callExpr, capturedExpr, valueType) => {
        const capture = {
          index: contractOldCaptures.length,
          expr: capturedExpr,
          valueType: normalizeTypeName(valueType || "int"),
          slot: null
        };
        contractOldCaptures.push(capture);
        callExpr.contractOldCapture = capture;
        return capture;
      };

      const extractStaticInt = (node, depth = 0) => {
        if (!node || typeof node !== "object" || depth > 8) return null;
        if (node.type === "literal") {
          if (node.literalType === "string") return null;
          return Number(node.value) | 0;
        }
        if (node.type === "cast") return extractStaticInt(node.expression, depth + 1);
        if (node.type === "unary") {
          const inner = extractStaticInt(node.argument, depth + 1);
          if (!Number.isFinite(inner)) return null;
          switch (node.operator) {
            case "+":
              return inner | 0;
            case "-":
              return (-(inner | 0)) | 0;
            case "~":
              return (~(inner | 0)) | 0;
            default:
              return null;
          }
        }
        if (node.type === "binary") {
          const left = extractStaticInt(node.left, depth + 1);
          const right = extractStaticInt(node.right, depth + 1);
          if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
          switch (node.operator) {
            case "+": return ((left | 0) + (right | 0)) | 0;
            case "-": return ((left | 0) - (right | 0)) | 0;
            case "*": return Math.imul(left | 0, right | 0) | 0;
            case "/":
              if ((right | 0) === 0) return null;
              return ((left | 0) / (right | 0)) | 0;
            case "%":
              if ((right | 0) === 0) return null;
              return ((left | 0) % (right | 0)) | 0;
            case "<<": return ((left | 0) << ((right | 0) & 31)) | 0;
            case ">>": return ((left | 0) >> ((right | 0) & 31)) | 0;
            case "&": return ((left | 0) & (right | 0)) | 0;
            case "|": return ((left | 0) | (right | 0)) | 0;
            case "^": return ((left | 0) ^ (right | 0)) | 0;
            default:
              return null;
          }
        }
        if (node.type === "identifier") {
          const constEntry = globalConstTable.get(String(node.name || ""));
          if (constEntry && constEntry.ok && constEntry.kind === "int" && Number.isFinite(constEntry.value)) {
            return constEntry.value | 0;
          }
          return null;
        }
        return null;
      };

      function bindExpr(expr, exprOptions = {}) {
        if (!expr || typeof expr !== "object") return "int";
        if (expr.type === "identifier") {
          const symbol = lookup(expr.name);
          if (symbol) {
            if (Number.isFinite(symbol.slot)) expr.slot = symbol.slot;
            if (symbol.storage === "global") {
              expr.storage = "global";
              expr.globalLabel = symbol.globalLabel;
            }
            expr.slotCount = symbol.slotCount;
            expr.symbolKind = symbol.kind;
            expr.arrayShape = normalizeArrayShape(
              symbol.arrayShape,
              (symbol.kind === "array" || symbol.kind === "array_ref")
                ? [symbol.slotCount || 1]
                : []
            );
            expr.elementWordSize = Number.isFinite(symbol.elementWordSize) ? (symbol.elementWordSize | 0) : 1;
            expr.isConst = symbol.isConst === true;
            expr.byteArrayStorage = symbol.byteArrayStorage === true;
            expr.inferredType = symbol.typeName;
            if (symbol.pointerValues) expr._pointerBinding = symbol;
            if (Number.isFinite(symbol.boundLength) && (symbol.boundLength | 0) > 0) {
              expr.boundLength = symbol.boundLength | 0;
            }
            if (Number.isFinite(symbol.boundSlot)) {
              expr.boundSlot = symbol.boundSlot | 0;
            }
            const isArrayLike = symbol.kind === "array" || symbol.kind === "array_ref";
            if (isArrayLike && exprOptions.allowArrayDecay === true && symbol.byteArrayStorage === true) {
              expr.asArrayReference = true;
              expr.symbolKind = "pointer";
              expr.inferredType = pointerTypeName(symbol.typeName, 1);
              return expr.inferredType;
            }
            if (isArrayLike && exprOptions.allowArrayReference !== true) {
              diagnostics.push(createDiagnostic(translateText("Array '{name}' requires an index expression.", { name: expr.name }), expr, "semantic"));
            }
            expr.asArrayReference = isArrayLike && exprOptions.allowArrayReference === true;
            return symbol.typeName;
          }
          const functionSignature = signatureTable.get(String(expr.name || ""));
          if (nativeSubsetEnabled && functionSignature && functionSignature.intrinsic !== true) {
            checkFunctionDefinition(functionSignature, expr);
            expr.inferredType = functionPointerTypeName(functionSignature.returnType || "int", functionSignature.paramTypes || []);
            expr.symbolKind = "function";
            expr.functionLabel = String(expr.name || "");
            return expr.inferredType;
          }
          diagnostics.push(createDiagnostic(translateText("Unknown identifier '{name}'.", { name: expr.name }), expr, "semantic"));
          expr.inferredType = "int";
          return "int";
        }
        if (expr.type === "index") {
          const targetType = bindExpr(expr.target, { allowArrayReference: true });
          const indexType = bindExpr(expr.index);
          let targetKind = String(expr.target?.symbolKind || "");
          const targetResolvedType = resolveAliasType(targetType || expr.target?.inferredType || "int");
          const arrayTarget = targetKind === "array" || targetKind === "array_ref";
          const pointerTarget = !arrayTarget && (targetKind === "pointer" || isPointerTypeName(targetResolvedType));
          const pointerElementType = pointerTarget ? resolveAliasType(dereferenceTypeName(targetResolvedType)) : null;
          if (!pointerTarget && expr.target?.type !== "identifier" && expr.target?.type !== "index") {
            diagnostics.push(createDiagnostic("Array indexing target must be an identifier, indexed array, or pointer expression.", expr.target || expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          if (!arrayTarget && !pointerTarget) {
            diagnostics.push(createDiagnostic("Indexed target is not an array reference.", expr.target || expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          const targetShape = normalizeArrayShape(expr.target?.arrayShape || expr.target?.remainingShape, []);
          if (!pointerTarget && !targetShape.length) {
            diagnostics.push(createDiagnostic("Indexed target has no remaining dimensions.", expr.target || expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          const elementWordSize = pointerTarget
            ? Math.max(1, typeWordSize(pointerElementType || "int"))
            : (Number.isFinite(expr.target?.elementWordSize) && expr.target.elementWordSize > 0
              ? (expr.target.elementWordSize | 0)
              : 1);
          const nextShape = pointerTarget ? [] : targetShape.slice(1);
          const indexStrideBytes = pointerTarget
            ? pointerElementAccessBytes(targetResolvedType)
            : (expr.target?.byteArrayStorage === true
              ? 1
              : Math.max(1, (arrayShapeProduct(targetShape, 1) || 1) * elementWordSize * 4));
          if (expr.target?.type === "identifier") {
            expr.baseIsConst = expr.target.isConst === true;
            if (targetKind === "array_ref" || targetKind === "pointer") {
              if (expr.target.storage === "global") {
                expr.baseStorage = "global_pointer";
                expr.baseLabel = expr.target.globalLabel;
              } else {
                expr.baseStorage = "pointer_slot";
                expr.baseSlot = expr.target.slot;
              }
            } else if (expr.target.storage === "global") {
              expr.baseStorage = "global";
              expr.baseLabel = expr.target.globalLabel;
            } else {
              expr.baseStorage = "local";
              expr.baseSlot = expr.target.slot;
            }
          } else if (pointerTarget) {
            expr.baseIsConst = expr.target?.baseIsConst === true;
            expr.baseStorage = "computed_pointer";
          } else {
            expr.baseIsConst = expr.target.baseIsConst === true;
            expr.baseStorage = expr.target.baseStorage;
            expr.baseSlot = expr.target.baseSlot;
            expr.baseLabel = expr.target.baseLabel;
          }
          expr.indexStrideBytes = indexStrideBytes;
          expr.elementWordSize = elementWordSize;
          expr.arrayShape = nextShape;
          expr.remainingShape = nextShape;
          expr.byteArrayStorage = expr.target?.byteArrayStorage === true && nextShape.length === 0;
          if (!isNumericType(indexType) && !isBooleanType(indexType)) {
            diagnostics.push(createDiagnostic("Array index must be an integer-compatible expression.", expr.index || expr, "semantic"));
          }
          if (!pointerTarget && nextShape.length > 0) {
            expr.symbolKind = "array_ref";
            expr.asArrayReference = exprOptions.allowArrayReference === true;
            if (!expr.asArrayReference) {
              diagnostics.push(createDiagnostic("Array slice requires additional index expression.", expr, "semantic"));
            }
          } else {
            expr.symbolKind = "scalar";
            expr.asArrayReference = false;
          }
          if (pointerTarget) {
            expr.inferredType = dereferenceTypeName(targetResolvedType);
            expr.memoryAccessBytes = pointerElementAccessBytes(targetResolvedType);
            expr.pointerIndex = true;
            expr.canLoadBoundFromHeader = nativeSubsetEnabled !== true;
            const pointerBound = Number.isFinite(expr.target?.boundLength) ? (expr.target.boundLength | 0) : 0;
            if (pointerBound > 0) expr.boundLength = pointerBound;
            if (Number.isFinite(expr.target?.boundSlot)) expr.boundSlot = expr.target.boundSlot | 0;
          } else {
            expr.inferredType = normalizeTypeName(targetType || expr.target.inferredType || "int");
            expr.memoryAccessBytes = expr.target?.byteArrayStorage === true
              ? 1
              : Math.max(1, elementWordSize) * 4;
            const bound = Number.isFinite(targetShape[0]) ? (targetShape[0] | 0) : 0;
            if (bound > 0) expr.boundLength = bound;
            if (!bound && Number.isFinite(expr.target?.boundSlot)) expr.boundSlot = expr.target.boundSlot | 0;
          }
          return expr.inferredType;
        }
        if (expr.type === "comma") {
          bindExpr(expr.left);
          expr.inferredType = bindExpr(expr.right);
          return expr.inferredType;
        }
        if (expr.type === "sizeof") {
          if (!nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic(
              "'sizeof' is a C extension over C0 and needs the native profile.",
              expr,
              "semantic"
            ));
          }
          let measuredType = expr.typeName;
          let elementCount = 1;
          if (!measuredType && expr.operand) {
            unevaluatedOperandDepth += 1;
            measuredType = bindExpr(expr.operand, { allowArrayReference: true });
            unevaluatedOperandDepth -= 1;
            const shape = normalizeArrayShape(expr.operand.arrayShape, []);
            if (shape.length) {
              elementCount = shape.reduce((total, dimension) => (
                total * (Number.isFinite(dimension) && dimension > 0 ? (dimension | 0) : 1)
              ), 1);
            }
          }
          const resolvedMeasured = resolveAliasType(measuredType || "int");
          // A char is one byte; everything else this compiler stores is word sized.
          const elementBytes = resolvedMeasured === "char"
            ? 1
            : Math.max(1, typeWordSize(resolvedMeasured)) * 4;
          expr.sizeofBytes = Math.max(1, elementBytes * Math.max(1, elementCount));
          expr.inferredType = "int";
          return "int";
        }
        if (expr.type === "literal") {
          // The C0 reference defines decimal and hexadecimal literals only, so the
          // native profile is the only one that reads a leading zero as octal.
          if (expr.literalRadix === 8 && !nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic(
              translateText(
                "Octal literals are a C extension over C0; write {value} in decimal or hexadecimal.",
                { value: Number(expr.value) | 0 }
              ),
              expr,
              "semantic"
            ));
          }
          expr.inferredType = normalizeTypeName(expr.literalType || "int");
          return expr.inferredType;
        }
        if (expr.type === "null_literal") {
          expr.inferredType = "null";
          expr.symbolKind = "pointer";
          return "null";
        }
        if (expr.type === "string_literal") {
          expr.inferredType = "string";
          if (nativeSubsetEnabled) {
            expr.boundLength = stringToByteList(expr.value || "").length;
          }
          return "string";
        }
        if (expr.type === "alloc") {
          const allocType = resolveAliasType(expr.allocType || "int");
          if (isStructTypeName(allocType) && !isDefinedStructType(allocType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot allocate undefined struct type '{allocType}'.", { allocType }), expr, "semantic"));
          }
          expr.allocType = allocType;
          expr.elementWordSize = Math.max(1, typeWordSize(allocType));
          expr.storageByteSize = nativeSubsetEnabled && allocType === "char"
            ? 1
            : Math.max(1, expr.elementWordSize) * 4;
          expr.inferredType = pointerTypeName(allocType, 1);
          expr.symbolKind = "pointer";
          return expr.inferredType;
        }
        if (expr.type === "alloc_array") {
          const allocType = resolveAliasType(expr.allocType || "int");
          const lengthType = bindExpr(expr.length);
          if (!isNumericType(lengthType) && !isBooleanType(lengthType)) {
            diagnostics.push(createDiagnostic("alloc_array length must be integer-compatible.", expr.length || expr, "semantic"));
          }
          if (isStructTypeName(allocType) && !isDefinedStructType(allocType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot allocate undefined struct type '{allocType}'.", { allocType }), expr, "semantic"));
          }
          expr.allocType = allocType;
          expr.elementWordSize = Math.max(1, typeWordSize(allocType));
          expr.storageByteSize = nativeSubsetEnabled && allocType === "char"
            ? 1
            : Math.max(1, expr.elementWordSize) * 4;
          expr.inferredType = pointerTypeName(allocType, 1);
          expr.symbolKind = "pointer";
          if (expr.length?.type === "literal" && expr.length.value >= 0) {
            expr.allocationLength = expr.length.value;
          }
          return expr.inferredType;
        }
        if (expr.type === "member") {
          const targetType = bindExpr(expr.target, { allowArrayReference: true });
          const resolvedTargetType = resolveAliasType(targetType);
          let structType = resolvedTargetType;
          if (expr.viaPointer === true) {
            if (!isPointerTypeName(resolvedTargetType)) {
              diagnostics.push(createDiagnostic("Operator '->' requires pointer target.", expr, "semantic"));
              expr.inferredType = "int";
              return "int";
            }
            structType = resolveAliasType(dereferenceTypeName(resolvedTargetType));
          } else if (isPointerTypeName(resolvedTargetType)) {
            diagnostics.push(createDiagnostic("Operator '.' cannot be used with pointer target (use '->').", expr, "semantic"));
            structType = resolveAliasType(dereferenceTypeName(resolvedTargetType));
          }
          if (!isStructTypeName(structType)) {
            diagnostics.push(createDiagnostic("Member access requires struct type target.", expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          const fieldInfo = structFieldInfo(structType, expr.field);
          if (!fieldInfo) {
            diagnostics.push(createDiagnostic(translateText("Unknown field '{field}' for {structType}.", { field: expr.field, structType }), expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          expr.structType = structType;
          expr.fieldType = fieldInfo.typeName;
          expr.fieldOffsetWords = fieldInfo.offsetWords | 0;
          expr.fieldWordSize = fieldInfo.wordSize | 0;
          expr.inferredType = fieldInfo.typeName;
          expr.symbolKind = isPointerTypeName(fieldInfo.typeName)
            ? "pointer"
            : (isStructTypeName(fieldInfo.typeName) ? "struct" : "scalar");
          return expr.inferredType;
        }
        if (expr.type === "unary") {
          const argType = bindExpr(expr.argument);
          if (expr.operator === "&") {
            if (expr.argument?.type === "identifier" && expr.argument.symbolKind === "function") {
              expr.inferredType = argType;
              expr.symbolKind = "function";
              expr.functionLabel = expr.argument.functionLabel || expr.argument.name || null;
              return expr.inferredType;
            }
            if (expr.argument?.type === "identifier") {
              const symbol = resolve(expr.argument.name, expr.argument);
              if (symbol) {
                if (Number.isFinite(symbol.slot)) expr.argument.slot = symbol.slot;
                if (symbol.storage === "global") {
                  expr.argument.storage = "global";
                  expr.argument.globalLabel = symbol.globalLabel;
                }
                expr.argument.symbolKind = symbol.kind;
                expr.argument.isConst = symbol.isConst === true;
                if (symbol.pointerValues) symbol.pointerAddressTaken = true;
                if (symbol.kind === "array" || symbol.kind === "array_ref") {
                  diagnostics.push(createDiagnostic("Unary '&' cannot take the address of an array identifier.", expr, "semantic"));
                }
                expr.inferredType = pointerTypeName(symbol.typeName, 1);
                expr.symbolKind = "pointer";
                return expr.inferredType;
              }
            } else if (expr.argument?.type === "index") {
              const elementType = bindExpr(expr.argument, { allowArrayReference: true });
              if (expr.argument.symbolKind === "array_ref") {
                diagnostics.push(createDiagnostic("Unary '&' requires a fully indexed array element.", expr, "semantic"));
              }
              expr.inferredType = pointerTypeName(elementType, 1);
              expr.symbolKind = "pointer";
              return expr.inferredType;
            } else if (expr.argument?.type === "member") {
              const fieldType = bindExpr(expr.argument, { allowArrayReference: true });
              expr.inferredType = pointerTypeName(fieldType, 1);
              expr.symbolKind = "pointer";
              return expr.inferredType;
            } else if (expr.argument?.type === "unary" && expr.argument.operator === "*") {
              if (!isPointerTypeName(argType)) {
                diagnostics.push(createDiagnostic("Unary '&' requires an lvalue expression.", expr, "semantic"));
                expr.inferredType = "int";
                return "int";
              }
              expr.inferredType = argType;
              expr.symbolKind = "pointer";
              return argType;
            }
            diagnostics.push(createDiagnostic("Unary '&' requires an lvalue (identifier/index/member/*ptr).", expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          if (expr.operator === "-" || expr.operator === "+") {
            if (!isNumericType(argType)) {
              diagnostics.push(createDiagnostic(translateText("Unary '{operator}' requires int or char expression.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "int";
            return "int";
          }
          if (expr.operator === "~") {
            if (!isNumericType(argType)) {
              diagnostics.push(createDiagnostic("Unary '~' requires int or char expression.", expr, "semantic"));
            }
            expr.inferredType = "int";
            return "int";
          }
          if (expr.operator === "!") {
            if (!isBooleanType(argType) && !isNumericType(argType)) {
              diagnostics.push(createDiagnostic("Unary '!' requires bool/int/char expression.", expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          if (expr.operator === "*") {
            if (isFunctionPointerTypeName(argType)) {
              expr.inferredType = argType;
              expr.symbolKind = "function";
              expr.functionLabel = expr.argument?.functionLabel || null;
              return expr.inferredType;
            }
            if (!isPointerTypeName(argType)) {
              diagnostics.push(createDiagnostic("Unary '*' requires pointer expression.", expr, "semantic"));
              expr.inferredType = "int";
              return "int";
            }
            expr.inferredType = dereferenceTypeName(argType);
            expr.memoryAccessBytes = pointerElementAccessBytes(argType);
            expr.symbolKind = isLargeStructTypeName(expr.inferredType) ? "struct" : "scalar";
            return expr.inferredType;
          }
          expr.inferredType = argType;
          return argType;
        }
        if (expr.type === "cast") {
          const targetType = resolveAliasType(expr.targetType || "int");
          const sourceType = bindExpr(expr.expression, { allowArrayDecay: nativeSubsetEnabled === true });
          if (targetType === "string") {
            if (!isStringType(sourceType)) {
              diagnostics.push(createDiagnostic("Only string expressions can be cast to string.", expr, "semantic"));
            }
          } else if (isStringType(sourceType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot cast string to '{targetType}'.", { targetType }), expr, "semantic"));
          } else if (targetType === "void*") {
            if (sourceType === "void*") {
              expr.voidPointerCast = null;
            } else if (!isNullTypeName(sourceType) && !isObjectPointerTypeName(sourceType)) {
              diagnostics.push(createDiagnostic("Cast to void* requires object pointer or NULL expression.", expr, "semantic"));
            } else if (!isNullTypeName(sourceType) && exprOptions.skipVoidTagBoxing !== true) {
              expr.voidPointerCast = {
                mode: "box",
                tagType: resolveAliasType(sourceType),
                tagId: runtimeVoidTagId(resolveAliasType(sourceType))
              };
            }
          } else if (sourceType === "void*" && isObjectPointerTypeName(targetType)) {
            expr.voidPointerCast = {
              mode: "unwrap",
              tagType: resolveAliasType(targetType),
              tagId: runtimeVoidTagId(resolveAliasType(targetType))
            };
          } else if (sourceType === "void*" && !isObjectPointerTypeName(targetType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot cast void* to '{targetType}'.", { targetType }), expr, "semantic"));
          }
          expr.inferredType = targetType;
          return targetType;
        }
        if (expr.type === "assign") {
          const assignmentOperator = String(expr.operator || "=");
          let targetType = "int";
          let targetSymbol = null;
          if (expr.target?.type === "identifier") {
            const symbol = resolve(expr.target.name, expr.target);
            if (symbol) {
              targetSymbol = symbol;
              if (Number.isFinite(symbol.slot)) expr.target.slot = symbol.slot;
              if (symbol.storage === "global") {
                expr.target.storage = "global";
                expr.target.globalLabel = symbol.globalLabel;
              }
              expr.target.isConst = symbol.isConst === true;
              expr.target.symbolKind = symbol.kind;
              if (Number.isFinite(symbol.boundLength) && (symbol.boundLength | 0) > 0) {
                expr.target.boundLength = symbol.boundLength | 0;
              }
              targetType = symbol.typeName;
              if (symbol.kind === "array" || symbol.kind === "array_ref") {
                diagnostics.push(createDiagnostic("Assignment target cannot be an array identifier.", expr.target, "semantic"));
              }
              if (symbol.isConst === true) {
                diagnostics.push(createDiagnostic(translateText("Cannot assign to const symbol '{name}'.", { name: expr.target.name }), expr.target, "semantic"));
              }
            }
          } else if (expr.target?.type === "index") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
            if (expr.target.baseIsConst === true) {
              diagnostics.push(createDiagnostic("Cannot assign through index to const array.", expr.target, "semantic"));
            }
            if (expr.target.symbolKind === "array_ref") {
              diagnostics.push(createDiagnostic("Assignment target needs additional index dimensions.", expr.target, "semantic"));
            }
          } else if (expr.target?.type === "member") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
            if (expr.target?.target?.isConst === true) {
              diagnostics.push(createDiagnostic("Cannot assign through const struct target.", expr.target, "semantic"));
            }
          } else if (expr.target?.type === "unary" && expr.target.operator === "*") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
          } else {
            diagnostics.push(createDiagnostic("Assignment target must be an lvalue (identifier/index/member/*ptr).", expr.target || expr, "semantic"));
          }
          const valueType = bindExpr(expr.value, { allowArrayDecay: nativeSubsetEnabled === true });
          if (targetSymbol?.pointerValues) {
            targetSymbol.pointerValues.push(assignmentOperator === "=" ? expr.value : undefined);
            expr.target._pointerBinding = targetSymbol;
          }
          if (isLargeStructTypeName(targetType) && expr.target?.type === "identifier") {
            diagnostics.push(createDiagnostic(
              "Direct struct assignment is not supported; assign fields individually.",
              expr,
              "semantic"
            ));
          }
          if (assignmentOperator === "=") {
            if (!typeCompatibleProfile(targetType, valueType)) {
              diagnostics.push(createDiagnostic(
                translateText("Cannot assign expression of type '{valueType}' to target of type '{targetType}'.", { valueType, targetType }),
                expr,
                "semantic"
              ));
            }
          } else {
            const reducedOperator = COMPOUND_ASSIGN_TO_BINARY[assignmentOperator];
            if (!reducedOperator) {
              diagnostics.push(createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator }), expr, "semantic"));
            }
            if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(reducedOperator)) {
              // The target must stay numeric; the value may be a bool in the native
              // profile, where a condition is just an int.
              const compoundValueOk = isNumericType(valueType)
                || (nativeSubsetEnabled && isBooleanType(valueType));
              if (!isNumericType(targetType) || !compoundValueOk) {
                diagnostics.push(createDiagnostic(
                  translateText("Operator '{assignmentOperator}' requires int/char operands.", { assignmentOperator }),
                  expr,
                  "semantic"
                ));
              }
            }
          }
          expr.operator = assignmentOperator;
          expr.inferredType = targetType;
          expr.compoundWrapsByte = assignmentOperator !== "=" && resolveAliasType(targetType) === "char";
          return targetType;
        }
        if (expr.type === "update") {
          const updateOperator = String(expr.operator || "++");
          if (activeSubsetLevel < subsetLevel("C0-S2")) {
            diagnostics.push(createDiagnostic(
              translateText("Operator '{updateOperator}' requires subset C0-S2, current subset is {activeSubset}.", { updateOperator, activeSubset }),
              expr,
              "semantic"
            ));
          }
          let targetType = "int";
          if (expr.target?.type === "identifier") {
            const symbol = resolve(expr.target.name, expr.target);
            if (symbol) {
              if (Number.isFinite(symbol.slot)) expr.target.slot = symbol.slot;
              if (symbol.storage === "global") {
                expr.target.storage = "global";
                expr.target.globalLabel = symbol.globalLabel;
              }
              expr.target.symbolKind = symbol.kind;
              expr.target.isConst = symbol.isConst === true;
              targetType = symbol.typeName;
              if (symbol.pointerValues) {
                symbol.pointerValues.push(undefined);
                expr.target._pointerBinding = symbol;
              }
              if (symbol.kind === "array" || symbol.kind === "array_ref") {
                diagnostics.push(createDiagnostic("Update target cannot be an array identifier.", expr.target, "semantic"));
              }
              if (symbol.isConst === true) {
                diagnostics.push(createDiagnostic(translateText("Cannot modify const symbol '{name}'.", { name: expr.target.name }), expr.target, "semantic"));
              }
            }
          } else if (expr.target?.type === "index") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
            if (expr.target.baseIsConst === true) {
              diagnostics.push(createDiagnostic("Cannot modify through index of const array.", expr.target, "semantic"));
            }
            if (expr.target.symbolKind === "array_ref") {
              diagnostics.push(createDiagnostic("Update target needs additional index dimensions.", expr.target, "semantic"));
            }
          } else if (expr.target?.type === "member") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
          } else if (expr.target?.type === "unary" && expr.target.operator === "*") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
          } else {
            diagnostics.push(createDiagnostic("Update target must be an lvalue (identifier/index/member/*ptr).", expr.target || expr, "semantic"));
          }
          const resolvedTargetType = resolveAliasType(targetType);
          const pointerUpdateAllowed = isPointerTypeName(resolvedTargetType);
          if (!isNumericType(targetType) && !pointerUpdateAllowed) {
            diagnostics.push(createDiagnostic(translateText("Operator '{updateOperator}' requires int/char or pointer target.", { updateOperator }), expr, "semantic"));
          }
          expr.operator = updateOperator === "--" ? "--" : "++";
          expr.isPostfix = expr.isPostfix === true;
          expr.inferredType = targetType;
          expr.updateWrapsByte = resolvedTargetType === "char";
          expr.updateStepBytes = pointerUpdateAllowed
            ? pointerElementAccessBytes(resolvedTargetType)
            : 1;
          return targetType;
        }
        if (expr.type === "binary") {
          const leftType = bindExpr(expr.left);
          const rightType = bindExpr(expr.right);
          const resolvedLeftType = resolveAliasType(leftType);
          const resolvedRightType = resolveAliasType(rightType);
          const leftPointer = isPointerTypeName(resolvedLeftType);
          const rightPointer = isPointerTypeName(resolvedRightType);
          const leftNumeric = isNumericType(leftType);
          const rightNumeric = isNumericType(rightType);
          // C promotes bool to int in arithmetic; C0 keeps them apart.
          const arithmeticOperand = (typeName) => isNumericType(typeName)
            || (nativeSubsetEnabled && isBooleanType(typeName));
          if (expr.operator === "&&" || expr.operator === "||") {
            // C0 demands bool on both sides. C treats any scalar as a condition,
            // and the generated code already branches on "differs from zero", so
            // the native profile accepts ints, chars and pointers as well.
            const acceptsCondition = (typeName, isPointer) => isBooleanType(typeName)
              || (nativeSubsetEnabled && (isNumericType(typeName) || isPointer));
            if (!acceptsCondition(leftType, leftPointer) || !acceptsCondition(rightType, rightPointer)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires bool operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          if (["+", "-", "*", "/", "%"].includes(expr.operator)) {
            if (expr.operator === "+" || expr.operator === "-") {
              if (leftPointer && rightNumeric) {
                expr.inferredType = leftType;
                expr.pointerArithmeticBytes = pointerElementAccessBytes(resolvedLeftType);
                expr.pointerArithmeticBase = "left";
                return expr.inferredType;
              }
              if (expr.operator === "+" && leftNumeric && rightPointer) {
                expr.inferredType = rightType;
                expr.pointerArithmeticBytes = pointerElementAccessBytes(resolvedRightType);
                expr.pointerArithmeticBase = "right";
                return expr.inferredType;
              }
            }
            if (!arithmeticOperand(leftType) || !arithmeticOperand(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires int/char operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "int";
            return "int";
          }
          if (["&", "|", "^", "<<", ">>"].includes(expr.operator)) {
            if (!arithmeticOperand(leftType) || !arithmeticOperand(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires int/char operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "int";
            return "int";
          }
          if (["<", "<=", ">", ">="].includes(expr.operator)) {
            if (!isNumericType(leftType) || !isNumericType(rightType)
              || normalizeTypeName(leftType) !== normalizeTypeName(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires both operands with same numeric type.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          if (["==", "!="].includes(expr.operator)) {
            const normalizedLeft = resolveAliasType(leftType);
            const normalizedRight = resolveAliasType(rightType);
            const bothPointers = isPointerTypeName(normalizedLeft) && isPointerTypeName(normalizedRight);
            const bothFunctionPointers = isFunctionPointerTypeName(normalizedLeft) && isFunctionPointerTypeName(normalizedRight);
            const pointerAndNull = (isPointerTypeName(normalizedLeft) && isNullTypeName(normalizedRight))
              || (isPointerTypeName(normalizedRight) && isNullTypeName(normalizedLeft))
              || (isFunctionPointerTypeName(normalizedLeft) && isNullTypeName(normalizedRight))
              || (isFunctionPointerTypeName(normalizedRight) && isNullTypeName(normalizedLeft));
            const allowed = ((normalizedLeft === normalizedRight) || bothPointers || bothFunctionPointers || pointerAndNull)
              && !isStringType(normalizedLeft)
              && !isStringType(normalizedRight);
            if (!allowed) {
              diagnostics.push(createDiagnostic(
                translateText("Operator '{operator}' requires same non-string type on both operands; got '{leftType}' and '{rightType}'.", { operator: expr.operator, leftType, rightType }),
                expr,
                "semantic"
              ));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          expr.inferredType = "int";
          return "int";
        }
        if (expr.type === "ternary") {
          const condType = bindExpr(expr.condition);
          if (!isBooleanType(condType) && !isNumericType(condType)) {
            diagnostics.push(createDiagnostic("Ternary condition must be bool/int/char expression.", expr.condition || expr, "semantic"));
          }
          const trueType = bindExpr(expr.whenTrue, exprOptions);
          const falseType = bindExpr(expr.whenFalse, exprOptions);
          if (!typeCompatibleProfile(trueType, falseType) && !typeCompatibleProfile(falseType, trueType)) {
            diagnostics.push(createDiagnostic(
              translateText("Ternary branches require compatible types; got '{trueType}' and '{falseType}'.", { trueType, falseType }),
              expr,
              "semantic"
            ));
            expr.inferredType = trueType;
            return trueType;
          }
          expr.inferredType = typeCompatibleProfile(trueType, falseType) ? trueType : falseType;
          return expr.inferredType;
        }
        if (expr.type === "call") {
          if (expr.callee === "contract_result") {
            expr.signature = signatureTable.get(expr.callee) || null;
            if (normalizeTypeName(fn.returnType || "int") === "void") {
              diagnostics.push(createDiagnostic("contract_result() cannot be used in void function contracts.", expr, "semantic"));
              expr.inferredType = "int";
              return "int";
            }
            expr.inferredType = normalizeTypeName(fn.returnType || "int");
            return expr.inferredType;
          }
          if (expr.callee === "contract_old") {
            expr.signature = signatureTable.get(expr.callee) || null;
            if (!Array.isArray(expr.args) || expr.args.length !== 1) {
              diagnostics.push(createDiagnostic("contract_old(...) expects exactly one argument.", expr, "semantic"));
              expr.inferredType = "int";
              return "int";
            }
            const capturedType = bindExpr(expr.args[0], { allowArrayReference: true });
            registerContractOldCapture(expr, expr.args[0], capturedType);
            expr.inferredType = normalizeTypeName(capturedType || "int");
            return expr.inferredType;
          }
          if (expr.callee === "contract_length") {
            expr.signature = signatureTable.get(expr.callee) || null;
            if (!Array.isArray(expr.args) || expr.args.length !== 1) {
              diagnostics.push(createDiagnostic("contract_length(...) expects exactly one argument.", expr, "semantic"));
              expr.inferredType = "int";
              return "int";
            }
            const argType = bindExpr(expr.args[0], { allowArrayReference: true });
            const argNode = expr.args[0];
            const actualKind = String(argNode?.symbolKind || "");
            const isArrayLike = actualKind === "array" || actualKind === "array_ref";
            const isPointerLike = isPointerTypeName(argType);
            if (!isArrayLike && !isPointerLike) {
              diagnostics.push(createDiagnostic("contract_length(...) requires array or pointer expression.", argNode || expr, "semantic"));
            }
            const shape = normalizeArrayShape(argNode?.arrayShape || argNode?.remainingShape, []);
            if (shape.length && Number.isFinite(shape[0]) && shape[0] > 0) {
              expr.contractLength = shape[0] | 0;
            } else if (Number.isFinite(argNode?.boundLength) && (argNode.boundLength | 0) >= 0) {
              expr.contractLength = argNode.boundLength | 0;
            } else if (Number.isFinite(argNode?.boundSlot)) {
              expr.contractLengthSlot = argNode.boundSlot | 0;
            } else if (isPointerLike) {
              expr.contractLengthFromHeader = true;
            }
            expr.inferredType = "int";
            return "int";
          }
          if (expr.callee === "contract_hastag") {
            expr.signature = signatureTable.get(expr.callee) || null;
            if (!Array.isArray(expr.args) || expr.args.length !== 2) {
              diagnostics.push(createDiagnostic("contract_hastag(...) expects exactly two arguments.", expr, "semantic"));
              expr.inferredType = "bool";
              return "bool";
            }
            const tagArg = expr.args[0];
            if (tagArg?.type !== "string_literal") {
              diagnostics.push(createDiagnostic("contract_hastag(...) requires the first argument to be a type literal.", tagArg || expr, "semantic"));
            } else {
              const tagType = resolveAliasType(String(tagArg.value || ""));
              if (!isObjectPointerTypeName(tagType) || isVoidPointerTypeName(tagType)) {
                diagnostics.push(createDiagnostic("contract_hastag(...) requires a non-void object pointer tag.", tagArg, "semantic"));
              } else {
                expr.contractHasTagType = tagType;
                expr.contractHasTagId = runtimeVoidTagId(tagType);
              }
            }
            const valueType = bindExpr(expr.args[1], { allowArrayReference: true, allowArrayDecay: nativeSubsetEnabled === true });
            if (valueType !== "void*" && !isNullTypeName(valueType)) {
              diagnostics.push(createDiagnostic("contract_hastag(...) requires a void* value.", expr.args[1] || expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          let signature = expr.callee ? signatureTable.get(expr.callee) : null;
          let callIndirect = false;
          if (!signature && nativeSubsetEnabled && expr.calleeExpr) {
            const calleeType = bindExpr(expr.calleeExpr, { allowArrayReference: true, allowArrayDecay: true });
            if (isFunctionPointerTypeName(calleeType)) {
              const parsedFunctionPointer = parseFunctionPointerTypeName(calleeType);
              if (parsedFunctionPointer) {
                const paramTypes = parsedFunctionPointer.paramTypes || [];
                signature = {
                  name: String(expr.callee || "__indirect_call"),
                  params: paramTypes.length,
                  paramTypes,
                  paramKinds: Array.from({ length: paramTypes.length }, () => "scalar"),
                  paramArrayShapes: Array.from({ length: paramTypes.length }, () => []),
                  returnType: parsedFunctionPointer.returnType || "int",
                  intrinsic: false,
                  defined: true,
                  minSubset: "C1-NATIVE",
                  variadic: false
                };
                callIndirect = true;
                expr.callIndirect = true;
                expr.indirectCallee = expr.calleeExpr;
              }
            }
          }
          if (!signature && nativeSubsetEnabled && expr.callee) {
            const calleeSymbol = lookup(String(expr.callee || ""));
            if (calleeSymbol && isFunctionPointerTypeName(calleeSymbol.typeName)) {
              const parsedFunctionPointer = parseFunctionPointerTypeName(calleeSymbol.typeName);
              if (parsedFunctionPointer) {
                const paramTypes = parsedFunctionPointer.paramTypes || [];
                signature = {
                  name: String(expr.callee || ""),
                  params: paramTypes.length,
                  paramTypes,
                  paramKinds: Array.from({ length: paramTypes.length }, () => "scalar"),
                  paramArrayShapes: Array.from({ length: paramTypes.length }, () => []),
                  returnType: parsedFunctionPointer.returnType || "int",
                  intrinsic: false,
                  defined: true,
                  minSubset: "C1-NATIVE",
                  variadic: false
                };
                callIndirect = true;
                expr.callIndirect = true;
                expr.indirectCallee = expr.calleeExpr || {
                  type: "identifier",
                  name: String(expr.callee || ""),
                  line: expr.line || 0,
                  column: expr.column || 0,
                  slot: Number.isFinite(calleeSymbol.slot) ? (calleeSymbol.slot | 0) : null,
                  storage: calleeSymbol.storage,
                  globalLabel: calleeSymbol.globalLabel,
                  symbolKind: calleeSymbol.kind,
                  inferredType: calleeSymbol.typeName,
                  relativeByteOffset: Number.isFinite(calleeSymbol.relativeByteOffset) ? (calleeSymbol.relativeByteOffset | 0) : null
                };
              }
            }
          }
          const expectedParamKinds = Array.isArray(signature?.paramKinds) ? signature.paramKinds : [];
          const args = Array.isArray(expr.args) ? expr.args : [];
          const argTypes = args.map((arg, index) => {
            const expectedKind = normalizeParamKind(expectedParamKinds[index]);
            const bypassVoidTagBoxing = nativeSubsetEnabled === true
              && ((expr.callee === "free" && index === 0)
                || (expr.callee === "realloc" && index === 0));
            return bindExpr(arg, {
              allowArrayReference: expectedKind === "array" || expectedKind === "address",
              allowArrayDecay: nativeSubsetEnabled === true,
              skipVoidTagBoxing: bypassVoidTagBoxing
            });
          });
          if (!signature) {
            diagnostics.push(createDiagnostic(
              expr.calleeExpr
                ? "Call target is not a function pointer."
                : `Unknown function '${expr.callee}'.`,
              expr,
              "semantic"
            ));
            expr.inferredType = "int";
            return "int";
          }
          checkFunctionDefinition(signature, expr);
          expr.signature = signature;
          if (callIndirect) expr.signature.callIndirect = true;
          const requiredSubset = normalizeSubsetName(signature.minSubset || "C0-S0");
          if (subsetLevel(requiredSubset) > activeSubsetLevel) {
            diagnostics.push(createDiagnostic(
              translateText("Function '{callee}' requires subset {requiredSubset}, current subset is {activeSubset}.", { callee: expr.callee, requiredSubset, activeSubset }),
              expr,
              "semantic"
            ));
          }
          const actualArgCount = expr.args?.length || 0;
          if (signature.variadic !== true && signature.params !== actualArgCount) {
            diagnostics.push(createDiagnostic(
              translateText("Function '{callee}' expects {params} argument(s), got {actualArgCount}.", { callee: expr.callee, params: signature.params, actualArgCount }),
              expr,
              "semantic"
            ));
          } else if (signature.variadic === true && actualArgCount < signature.params) {
            diagnostics.push(createDiagnostic(
              translateText("Function '{callee}' expects at least {params} argument(s), got {actualArgCount}.", { callee: expr.callee, params: signature.params, actualArgCount }),
              expr,
              "semantic"
            ));
          }
          const expectedParamTypes = Array.isArray(signature.paramTypes) ? signature.paramTypes : [];
          const expectedParamArrayShapes = Array.isArray(signature.paramArrayShapes) ? signature.paramArrayShapes : [];
          for (let i = 0; i < Math.min(argTypes.length, expectedParamTypes.length); i += 1) {
            const expected = Array.isArray(expectedParamTypes[i])
              ? expectedParamTypes[i].map((entry) => resolveAliasType(entry))
              : resolveAliasType(expectedParamTypes[i]);
            const actual = resolveAliasType(argTypes[i]);
            const expectedKind = normalizeParamKind(expectedParamKinds[i]);
            const argNode = expr.args?.[i] || expr;
            if (expectedKind === "array") {
              const actualKind = String(argNode?.symbolKind || "");
              const isArrayLike = actualKind === "array" || actualKind === "array_ref";
              const expectedElementType = Array.isArray(expected)
                ? normalizeTypeName(expected[0] || "int")
                : normalizeTypeName(expected);
              if (!isArrayLike) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' must be an array reference.", { index: i + 1, callee: expr.callee }),
                  argNode,
                  "semantic"
                ));
              } else if (!typeCompatibleProfile(expectedElementType, actual)) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' expects '{expectedElementType}[]', got '{actual}[]'.", { index: i + 1, callee: expr.callee, expectedElementType, actual }),
                  argNode,
                  "semantic"
                ));
              } else {
                const expectedShape = normalizeArrayShape(expectedParamArrayShapes[i], []);
                const actualShape = normalizeArrayShape(argNode?.arrayShape || argNode?.remainingShape, []);
                if (expectedShape.length && actualShape.length
                  && !arrayParameterShapesCompatible(expectedShape, actualShape)) {
                  diagnostics.push(createDiagnostic(
                    translateText("Argument {index} of '{callee}' expects shape {arrayShape}, got {arrayShape2}.", { index: i + 1, callee: expr.callee, arrayShape: formatArrayShape(expectedShape), arrayShape2: formatArrayShape(actualShape) }),
                    argNode,
                    "semantic"
                  ));
                }
              }
              continue;
            }
            if (expectedKind === "address") {
              const actualKind = String(argNode?.symbolKind || "");
              const isArrayLike = actualKind === "array" || actualKind === "array_ref";
              if (isArrayLike) {
                if (!isNumericType(actual) && !isBooleanType(actual)) {
                  diagnostics.push(createDiagnostic(
                    translateText("Argument {index} of '{callee}' array reference must have numeric element type.", { index: i + 1, callee: expr.callee }),
                    argNode,
                    "semantic"
                  ));
                }
                continue;
              }
              if (isPointerTypeName(actual)) continue;
            }
            if (Array.isArray(expected)) {
              const accepted = expected.map((entry) => normalizeTypeName(entry));
              if (!accepted.some((candidate) => typeCompatibleProfile(candidate, actual))) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' expects {accepted}, got '{actual}'.", { index: i + 1, callee: expr.callee, accepted: accepted.join(" or "), actual }),
                  argNode,
                  "semantic"
                ));
              }
            } else if (!typeCompatibleProfile(expected, actual)) {
              diagnostics.push(createDiagnostic(
                translateText("Argument {index} of '{callee}' expects '{typeName}', got '{actual}'.", { index: i + 1, callee: expr.callee, typeName: normalizeTypeName(expected), actual }),
                argNode,
                "semantic"
              ));
            }
          }
          if (signature.variadic === true && signature.intrinsic === true
            && (expr.callee === "printf" || expr.callee === "format")) {
            const formatArg = args[0] || null;
            if (!formatArg || formatArg.type !== "string_literal") {
              diagnostics.push(createDiagnostic(
                translateText("Function '{callee}' requires the format message to be a string literal.", { callee: expr.callee }),
                formatArg || expr,
                "semantic"
              ));
            } else {
              const parsedFormat = parsePrintfFormatSpecifiers(formatArg.value || "");
              if (!parsedFormat.ok) {
                diagnostics.push(createDiagnostic(parsedFormat.message, formatArg, "semantic"));
              } else {
                const expectedSpecs = parsedFormat.specifiers || [];
                const providedVarargs = Math.max(0, actualArgCount - 1);
                if (expectedSpecs.length !== providedVarargs) {
                  diagnostics.push(createDiagnostic(
                    translateText("Function '{callee}' expects {length} formatted argument(s) for the given format string, got {providedVarargs}.", { callee: expr.callee, length: expectedSpecs.length, providedVarargs }),
                    expr,
                    "semantic"
                  ));
                } else {
                  for (let i = 0; i < expectedSpecs.length; i += 1) {
                    const expectedType = normalizeTypeName(expectedSpecs[i]?.expectedType || "int");
                    const actualType = normalizeTypeName(argTypes[i + 1] || "int");
                    if (!typeCompatibleProfile(expectedType, actualType)) {
                      diagnostics.push(createDiagnostic(
                        translateText("Format argument {index} of '{callee}' expects '{expectedType}', got '{actualType}'.", { index: i + 1, callee: expr.callee, expectedType, actualType }),
                        args[i + 1] || expr,
                        "semantic"
                      ));
                    }
                  }
                }
              }
            }
          }
          expr.inferredType = normalizeTypeName(signature.returnType || "int");
          return expr.inferredType;
        }
        expr.inferredType = "int";
        return "int";
      }

      // A switch also gives 'break' somewhere to go, while 'continue' still
      // needs a surrounding loop.
      let switchDepth = 0;
      let declaredLabels = new Set();
      let pendingGotos = [];

      function bindStmt(stmt, loopDepth = 0) {
        if (!stmt || typeof stmt !== "object") return;
        if (stmt.type === "block") {
          pushScope();
          (stmt.statements || []).forEach((inner) => bindStmt(inner, loopDepth));
          popScope();
          return;
        }
        if (stmt.type === "declaration") {
          const declarationType = normalizeTypeName(stmt.valueType || "int");
          const resolvedDeclType = resolveAliasType(declarationType);
          if (!isDeclarationTypeName(resolvedDeclType) || resolvedDeclType === "void") {
            diagnostics.push(createDiagnostic(translateText("Unsupported declaration type '{declarationType}'.", { declarationType }), stmt, "semantic"));
          }
          if (requiresC1SubsetType(resolvedDeclType) && !nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic(
              translateText("Type '{declarationType}' requires subset C1/native, current subset is {activeSubset}.", { declarationType, activeSubset }),
              stmt,
              "semantic"
            ));
          }
          const isArray = stmt.declarationKind === "array";
          if (!isArray && isLargeStructTypeName(resolvedDeclType)) {
            diagnostics.push(createDiagnostic(
              translateText("Direct variable of type '{resolvedDeclType}' is not supported in C0; use pointer or array.", { resolvedDeclType }),
              stmt,
              "semantic"
            ));
          }
          const elementWordSize = Math.max(1, typeWordSize(resolvedDeclType));
          const normalizedShape = isArray
            ? normalizeArrayShape(stmt.arrayShape, [Math.max(1, stmt.arrayLength | 0)])
            : [];
          const byteArrayStorage = isNativeByteArray(resolvedDeclType, stmt.declarationKind, normalizedShape);
          const slotCount = isArray
            ? Math.max(1, arrayShapeProduct(normalizedShape)) * elementWordSize
            : elementWordSize;
          const isAggregate = isArray || (!isArray && slotCount > 1);
          stmt.arrayShape = normalizedShape;
          stmt.arrayLength = normalizedShape[0] || 0;
          if (requiresS4SubsetType(resolvedDeclType) && activeSubsetLevel < subsetLevel("C0-S4")) {
            diagnostics.push(createDiagnostic(
              translateText("Type '{declarationType}' declarations require subset C0-S4, current subset is {activeSubset}.", { declarationType, activeSubset }),
              stmt,
              "semantic"
            ));
          }
          const symbol = declare(
            stmt.name,
            stmt,
            slotCount,
            isArray
              ? "array"
              : (isPointerTypeName(resolvedDeclType) ? "pointer" : (isLargeStructTypeName(resolvedDeclType) ? "struct" : "scalar")),
            resolvedDeclType,
            stmt.isConst === true,
            normalizedShape
          );
          if (symbol) {
            symbol.byteArrayStorage = byteArrayStorage;
            stmt.slot = symbol.slot;
            stmt.slotCount = symbol.slotCount;
            stmt.symbolKind = symbol.kind;
            stmt.arrayShape = normalizeArrayShape(symbol.arrayShape, normalizedShape);
            stmt.valueType = symbol.typeName;
            stmt.elementWordSize = symbol.elementWordSize;
            stmt.isConst = symbol.isConst === true;
            stmt.boundLength = Number.isFinite(symbol.boundLength) ? (symbol.boundLength | 0) : 0;
            stmt.byteArrayStorage = symbol.byteArrayStorage === true;
            if (symbol.kind === "pointer") {
              trackPointer(symbol, fn, stmt.initializer || null);
              stmt._pointerBinding = symbol;
            }
          }
          if (stmt.initializer) {
            if (isAggregate) {
              if (byteArrayStorage && stmt.initializer.type === "string_literal") {
                const byteLength = stringToByteList(stmt.initializer.value || "").length;
                if (byteLength > (stmt.arrayLength | 0)) {
                  diagnostics.push(createDiagnostic(
                    translateText("String initializer is longer than array '{name}' capacity.", { name: stmt.name }),
                    stmt.initializer,
                    "semantic"
                  ));
                }
              } else if (stmt.initializer.type !== "array_initializer") {
                diagnostics.push(createDiagnostic("Aggregate declarations require brace-based initializer lists.", stmt.initializer, "semantic"));
              } else {
                const { elements, used, overflow } = layoutArrayInitializer(stmt.initializer, normalizedShape);
                const aggregateCapacity = byteArrayStorage ? (stmt.arrayLength | 0) : slotCount;
                if (overflow || used > aggregateCapacity) {
                  diagnostics.push(createDiagnostic(translateText("Initializer has more elements than array '{name}' capacity.", { name: stmt.name }), stmt.initializer, "semantic"));
                }
                stmt._arrayInitElements = elements;
                elements.forEach((element) => {
                  const elementType = bindExpr(element);
                  if (!typeCompatibleProfile(stmt.valueType || declarationType, elementType)) {
                    diagnostics.push(createDiagnostic(
                      translateText("Cannot initialize array '{name}' element of type '{value}' with '{elementType}'.", { name: stmt.name, value: stmt.valueType || declarationType, elementType }),
                      element,
                      "semantic"
                    ));
                  }
                });
              }
            } else {
              if (stmt.initializer.type === "array_initializer") {
                diagnostics.push(createDiagnostic("Scalar declarations cannot use brace initializer lists.", stmt.initializer, "semantic"));
              } else {
                const initType = bindExpr(stmt.initializer, { allowArrayDecay: nativeSubsetEnabled === true });
                if (!typeCompatibleProfile(stmt.valueType || declarationType, initType)) {
                  diagnostics.push(createDiagnostic(
                    translateText("Cannot initialize '{name}' of type '{value}' with '{initType}'.", { name: stmt.name, value: stmt.valueType || declarationType, initType }),
                    stmt,
                    "semantic"
                  ));
                }
              }
            }
          }
          if (symbol && byteArrayStorage) {
            symbol.boundLength = stmt.arrayLength | 0;
            stmt.boundLength = symbol.boundLength;
          }
          return;
        }
        if (stmt.type === "return") {
          const fnReturnType = resolveAliasType(fn.returnType || "int");
          if (requiresS4SubsetType(fnReturnType) && activeSubsetLevel < subsetLevel("C0-S4")) {
            diagnostics.push(createDiagnostic(
              translateText("Return type '{fnReturnType}' requires subset C0-S4, current subset is {activeSubset}.", { fnReturnType, activeSubset }),
              fn,
              "semantic"
            ));
          }
          if (fnReturnType === "void" && stmt.expression) {
            diagnostics.push(createDiagnostic("Void function cannot return a value.", stmt, "semantic"));
          }
          if (fnReturnType !== "void" && !stmt.expression) {
            diagnostics.push(createDiagnostic(translateText("{fnReturnType} function must return a value.", { fnReturnType }), stmt, "semantic"));
          }
          if (stmt.expression) {
            const returnedType = bindExpr(stmt.expression, { allowArrayDecay: nativeSubsetEnabled === true });
            if (fnReturnType !== "void" && !typeCompatibleProfile(fnReturnType, returnedType)) {
              diagnostics.push(createDiagnostic(
                translateText("Return type mismatch: expected '{fnReturnType}', got '{returnedType}'.", { fnReturnType, returnedType }),
                stmt,
                "semantic"
              ));
            }
          }
          return;
        }
        if (stmt.type === "if") {
          const condType = bindExpr(stmt.condition);
          if (!isConditionType(condType)) {
            diagnostics.push(createDiagnostic("If condition must be bool expression.", stmt.condition || stmt, "semantic"));
          }
          bindStmt(stmt.thenBranch, loopDepth);
          bindStmt(stmt.elseBranch, loopDepth);
          return;
        }
        if (stmt.type === "label") {
          if (!nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic("Labels are a C extension over C0 and need the native profile.", stmt, "semantic"));
          }
          if (declaredLabels.has(stmt.name)) {
            diagnostics.push(createDiagnostic(translateText("Duplicate label '{name}' in this function.", { name: stmt.name }), stmt, "semantic"));
          }
          declaredLabels.add(stmt.name);
          return;
        }
        if (stmt.type === "goto") {
          if (!nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic("'goto' is a C extension over C0 and needs the native profile.", stmt, "semantic"));
          }
          pendingGotos.push(stmt);
          return;
        }
        if (stmt.type === "switch") {
          switchDepth += 1;
          if (!nativeSubsetEnabled) {
            diagnostics.push(createDiagnostic(
              "'switch' is a C extension over C0 and needs the native profile.",
              stmt,
              "semantic"
            ));
          }
          const discriminantType = bindExpr(stmt.discriminant);
          if (!isNumericType(discriminantType)) {
            diagnostics.push(createDiagnostic("Switch discriminant must be an int or char expression.", stmt.discriminant || stmt, "semantic"));
          }
          const seenValues = new Set();
          let defaultCount = 0;
          (stmt.sections || []).forEach((section) => {
            if (section.isDefault) {
              defaultCount += 1;
              if (defaultCount > 1) {
                diagnostics.push(createDiagnostic("A switch can only have one 'default' label.", section, "semantic"));
              }
            } else {
              bindExpr(section.test);
              const constantValue = extractStaticInt(section.test);
              if (!Number.isFinite(constantValue)) {
                diagnostics.push(createDiagnostic("A case label must be a constant integer expression.", section.test || stmt, "semantic"));
              } else {
                if (seenValues.has(constantValue)) {
                  diagnostics.push(createDiagnostic(translateText("Duplicate case label '{value}' in switch.", { value: constantValue }), section.test || stmt, "semantic"));
                }
                seenValues.add(constantValue);
                section.caseValue = constantValue | 0;
              }
            }
          });
          pushScope();
          (stmt.sections || []).forEach((section) => {
            (section.statements || []).forEach((inner) => bindStmt(inner, loopDepth));
          });
          popScope();
          switchDepth -= 1;
          return;
        }
        if (stmt.type === "do_while") {
          bindStmt(stmt.body, loopDepth + 1);
          const doCondType = bindExpr(stmt.condition);
          if (!isConditionType(doCondType)) {
            diagnostics.push(createDiagnostic("Do-while condition must be bool expression.", stmt.condition || stmt, "semantic"));
          }
          return;
        }
        if (stmt.type === "while") {
          (stmt.invariants || []).forEach((invariantExpr) => {
            const invariantType = bindExpr(invariantExpr);
            if (!isBooleanType(invariantType) && !isNumericType(invariantType)) {
              diagnostics.push(createDiagnostic("loop invariant requires bool/int/char expression.", invariantExpr || stmt, "semantic"));
            }
          });
          const condType = bindExpr(stmt.condition);
          if (!isConditionType(condType)) {
            diagnostics.push(createDiagnostic("While condition must be bool expression.", stmt.condition || stmt, "semantic"));
          }
          bindStmt(stmt.body, loopDepth + 1);
          return;
        }
        if (stmt.type === "for") {
          if (activeSubsetLevel < subsetLevel("C0-S2")) {
            diagnostics.push(createDiagnostic(translateText("'for' requires subset C0-S2, current subset is {activeSubset}.", { activeSubset }), stmt, "semantic"));
          }
          pushScope();
          if (stmt.init) {
            if (stmt.init.type === "declaration_list") {
              (stmt.init.declarations || []).forEach((declaration) => bindStmt(declaration, loopDepth + 1));
            } else if (stmt.init.type === "declaration") {
              bindStmt(stmt.init, loopDepth + 1);
            } else {
              bindExpr(stmt.init);
            }
          }
          (stmt.invariants || []).forEach((invariantExpr) => {
            const invariantType = bindExpr(invariantExpr);
            if (!isBooleanType(invariantType) && !isNumericType(invariantType)) {
              diagnostics.push(createDiagnostic("loop invariant requires bool/int/char expression.", invariantExpr || stmt, "semantic"));
            }
          });
          if (stmt.condition) {
            const condType = bindExpr(stmt.condition);
            if (!isConditionType(condType)) {
              diagnostics.push(createDiagnostic("For condition must be bool expression.", stmt.condition || stmt, "semantic"));
            }
          }
          if (stmt.update) bindExpr(stmt.update);
          bindStmt(stmt.body, loopDepth + 1);
          popScope();
          return;
        }
        if (stmt.type === "break") {
          if (activeSubsetLevel < subsetLevel("C0-S2")) {
            diagnostics.push(createDiagnostic(translateText("'break' requires subset C0-S2, current subset is {activeSubset}.", { activeSubset }), stmt, "semantic"));
          }
          if (loopDepth <= 0 && switchDepth <= 0) {
            diagnostics.push(createDiagnostic("'break' can only be used inside loops or a switch.", stmt, "semantic"));
          }
          return;
        }
        if (stmt.type === "continue") {
          if (activeSubsetLevel < subsetLevel("C0-S2")) {
            diagnostics.push(createDiagnostic(translateText("'continue' requires subset C0-S2, current subset is {activeSubset}.", { activeSubset }), stmt, "semantic"));
          }
          if (loopDepth <= 0) {
            diagnostics.push(createDiagnostic("'continue' can only be used inside loops.", stmt, "semantic"));
          }
          return;
        }
        if (stmt.type === "expr_stmt") {
          bindExpr(stmt.expression);
          return;
        }
        if (stmt.type === "assert") {
          const assertType = bindExpr(stmt.expression);
          if (!isBooleanType(assertType) && !isNumericType(assertType)) {
            diagnostics.push(createDiagnostic("assert(...) requires bool/int/char expression.", stmt.expression || stmt, "semantic"));
          }
          return;
        }
        if (stmt.type === "error") {
          const errorType = bindExpr(stmt.expression);
          if (!typeCompatibleProfile(errorType, "string")) {
            diagnostics.push(createDiagnostic("error(...) requires string expression.", stmt.expression || stmt, "semantic"));
          }
          return;
        }
      }

      pushScope();
      const functionReturnType = normalizeTypeName(fn.returnType || "int");
      if (isLargeStructTypeName(functionReturnType)) {
        diagnostics.push(createDiagnostic(
          translateText("Function '{name}' cannot return large type '{functionReturnType}'; use pointer or array.", { name: fn.name, functionReturnType }),
          fn,
          "semantic"
        ));
      }
      if (requiresC1SubsetType(functionReturnType) && !nativeSubsetEnabled) {
        diagnostics.push(createDiagnostic(
          translateText("Function return type '{functionReturnType}' requires subset C1/native, current subset is {activeSubset}.", { functionReturnType, activeSubset }),
          fn,
          "semantic"
        ));
      }
      if (requiresS4SubsetType(functionReturnType) && activeSubsetLevel < subsetLevel("C0-S4")) {
        diagnostics.push(createDiagnostic(
          translateText("Function return type '{functionReturnType}' requires subset C0-S4, current subset is {activeSubset}.", { functionReturnType, activeSubset }),
          fn,
          "semantic"
        ));
      }
      (fn.params || []).forEach((param) => {
        const paramType = resolveAliasType(param.valueType || "int");
        if (!isDeclarationTypeName(paramType)) {
          diagnostics.push(createDiagnostic(translateText("Unsupported parameter type '{paramType}'.", { paramType }), param, "semantic"));
        }
        if (paramType === "void") {
          diagnostics.push(createDiagnostic(translateText("Parameter '{name}' cannot use raw 'void' type.", { name: param.name }), param, "semantic"));
        }
        if (requiresC1SubsetType(paramType) && !nativeSubsetEnabled) {
          diagnostics.push(createDiagnostic(
            translateText("Parameter type '{paramType}' requires subset C1/native, current subset is {activeSubset}.", { paramType, activeSubset }),
            param,
            "semantic"
          ));
        }
        if (param.declarationKind !== "array" && isLargeStructTypeName(paramType)) {
          diagnostics.push(createDiagnostic(
            translateText("Parameter '{name}' cannot use large type '{paramType}' directly; use pointer or array.", { name: param.name, paramType }),
            param,
            "semantic"
          ));
        }
        if (requiresS4SubsetType(paramType) && activeSubsetLevel < subsetLevel("C0-S4")) {
          diagnostics.push(createDiagnostic(
            translateText("Parameter type '{paramType}' requires subset C0-S4, current subset is {activeSubset}.", { paramType, activeSubset }),
            param,
            "semantic"
          ));
        }
        const paramKind = normalizeParamKind(param.declarationKind === "array"
          ? "array"
          : (isPointerTypeName(paramType) ? "address" : "scalar"));
        const paramShape = paramKind === "array"
          ? normalizeArrayShape(param.arrayShape, [0])
          : [];
        const symbol = declare(
          param.name,
          param,
          1,
          paramKind === "array"
            ? "array_ref"
            : (isPointerTypeName(paramType) ? "pointer" : (isLargeStructTypeName(paramType) ? "struct" : "scalar")),
          paramType,
          param.isConst === true,
          paramShape
        );
        if (symbol) {
          param.slot = symbol.slot;
          param.valueType = symbol.typeName;
          param.isConst = symbol.isConst === true;
          param.symbolKind = symbol.kind;
          param.arrayShape = normalizeArrayShape(symbol.arrayShape, paramShape);
          if (symbol.kind === "pointer") {
            trackPointer(symbol, fn, undefined);
            param._pointerBinding = symbol;
          }
          if (param.declarationKind === "array") {
            symbol.boundSlot = nextSlot;
            nextSlot += 1;
            param.boundSlot = symbol.boundSlot;
          }
        }
      });

      (fn.contracts?.requires || []).forEach((expr) => {
        const requireType = bindExpr(expr, { allowArrayReference: true });
        if (!isBooleanType(requireType) && !isNumericType(requireType)) {
          diagnostics.push(createDiagnostic("requires contract must be bool/int/char expression.", expr || fn, "semantic"));
        }
      });
      (fn.contracts?.ensures || []).forEach((expr) => {
        const ensureType = bindExpr(expr, { allowArrayReference: true });
        if (!isBooleanType(ensureType) && !isNumericType(ensureType)) {
          diagnostics.push(createDiagnostic("ensures contract must be bool/int/char expression.", expr || fn, "semantic"));
        }
      });

      const trackedScalarSlots = new Map();
      (fn.params || []).forEach((param) => {
        if (param?.symbolKind === "scalar" && Number.isFinite(param.slot)) {
          trackedScalarSlots.set(param.slot | 0, String(param.name || `slot_${param.slot | 0}`));
        }
      });

      const collectTrackedScalarSlots = (stmt) => {
        if (!stmt || typeof stmt !== "object") return;
        if (stmt.type === "declaration") {
          if (stmt.symbolKind === "scalar" && Number.isFinite(stmt.slot)) {
            trackedScalarSlots.set(stmt.slot | 0, String(stmt.name || `slot_${stmt.slot | 0}`));
          }
          return;
        }
        if (stmt.type === "block") {
          (stmt.statements || []).forEach((inner) => collectTrackedScalarSlots(inner));
          return;
        }
        if (stmt.type === "if") {
          collectTrackedScalarSlots(stmt.thenBranch);
          collectTrackedScalarSlots(stmt.elseBranch);
          return;
        }
        if (stmt.type === "while" || stmt.type === "do_while") {
          collectTrackedScalarSlots(stmt.body);
          return;
        }
        if (stmt.type === "switch") {
          (stmt.sections || []).forEach((section) => {
            (section.statements || []).forEach((inner) => collectTrackedScalarSlots(inner));
          });
          return;
        }
        if (stmt.type === "declaration_list") {
          (stmt.declarations || []).forEach((declaration) => collectTrackedScalarSlots(declaration));
          return;
        }
        if (stmt.type === "for") {
          collectTrackedScalarSlots(stmt.init);
          collectTrackedScalarSlots(stmt.body);
        }
      };
      const cloneInitState = (state) => new Set(state);
      const intersectInitState = (left, right) => {
        const out = new Set();
        left.forEach((slot) => {
          if (right.has(slot)) out.add(slot);
        });
        return out;
      };

      const isTrackedScalarIdentifier = (expr) => {
        if (!expr || expr.type !== "identifier") return false;
        if (expr.storage === "global") return false;
        if (expr.symbolKind !== "scalar") return false;
        if (!Number.isFinite(expr.slot)) return false;
        return trackedScalarSlots.has(expr.slot | 0);
      };

      const markInitialized = (slot, state) => {
        if (!Number.isFinite(slot)) return;
        const normalizedSlot = slot | 0;
        if (trackedScalarSlots.has(normalizedSlot)) state.add(normalizedSlot);
      };

      const checkIdentifierRead = (expr, state) => {
        if (!isTrackedScalarIdentifier(expr)) return;
        const slot = expr.slot | 0;
        if (!state.has(slot)) {
          diagnostics.push(createDiagnostic(
            translateText("Variable '{name}' may be used before initialization.", { name: expr.name }),
            expr,
            "semantic"
          ));
        }
      };

      const analyzeExprInitialization = (expr, state, options = {}) => {
        if (!expr || typeof expr !== "object") return;
        if (expr.type === "literal" || expr.type === "string_literal") return;
        if (expr.type === "null_literal" || expr.type === "alloc" || expr.type === "alloc_array") {
          if (expr.type === "alloc_array") analyzeExprInitialization(expr.length, state);
          return;
        }
        if (expr.type === "identifier") {
          if (options.writeTarget === true) return;
          checkIdentifierRead(expr, state);
          return;
        }
        if (expr.type === "array_initializer") {
          (expr.elements || []).forEach((element) => analyzeExprInitialization(element, state));
          return;
        }
        if (expr.type === "unary") {
          analyzeExprInitialization(expr.argument, state);
          return;
        }
        if (expr.type === "cast") {
          analyzeExprInitialization(expr.expression, state);
          return;
        }
        if (expr.type === "member") {
          analyzeExprInitialization(expr.target, state);
          return;
        }
        if (expr.type === "binary") {
          analyzeExprInitialization(expr.left, state);
          analyzeExprInitialization(expr.right, state);
          return;
        }
        if (expr.type === "ternary") {
          analyzeExprInitialization(expr.condition, state);
          analyzeExprInitialization(expr.whenTrue, state);
          analyzeExprInitialization(expr.whenFalse, state);
          return;
        }
        if (expr.type === "call") {
          (expr.args || []).forEach((arg) => analyzeExprInitialization(arg, state));
          return;
        }
        if (expr.type === "index") {
          analyzeExprInitialization(expr.target, state);
          analyzeExprInitialization(expr.index, state);
          return;
        }
        if (expr.type === "assign") {
          const assignmentOperator = String(expr.operator || "=");
          if (expr.target?.type === "identifier") {
            if (assignmentOperator !== "=") checkIdentifierRead(expr.target, state);
            analyzeExprInitialization(expr.value, state);
            markInitialized(expr.target.slot, state);
            return;
          }
          analyzeExprInitialization(expr.target, state);
          analyzeExprInitialization(expr.value, state);
          return;
        }
        if (expr.type === "update") {
          if (expr.target?.type === "identifier") {
            checkIdentifierRead(expr.target, state);
            markInitialized(expr.target.slot, state);
            return;
          }
          analyzeExprInitialization(expr.target, state);
        }
      };

      const analyzeStmtInitialization = (stmt, entryState) => {
        const state = entryState || new Set();
        if (!stmt || typeof stmt !== "object") return state;
        if (stmt.type === "block") {
          let currentState = state;
          (stmt.statements || []).forEach((inner) => {
            currentState = analyzeStmtInitialization(inner, currentState);
          });
          return currentState;
        }
        if (stmt.type === "declaration") {
          if (stmt.initializer) analyzeExprInitialization(stmt.initializer, state);
          if (stmt.symbolKind === "scalar" && Number.isFinite(stmt.slot)) {
            const slot = stmt.slot | 0;
            state.add(slot);
          }
          return state;
        }
        if (stmt.type === "expr_stmt") {
          analyzeExprInitialization(stmt.expression, state);
          return state;
        }
        if (stmt.type === "return") {
          analyzeExprInitialization(stmt.expression, state);
          return state;
        }
        if (stmt.type === "assert") {
          analyzeExprInitialization(stmt.expression, state);
          return state;
        }
        if (stmt.type === "error") {
          analyzeExprInitialization(stmt.expression, state);
          return state;
        }
        if (stmt.type === "if") {
          analyzeExprInitialization(stmt.condition, state);
          const thenState = analyzeStmtInitialization(stmt.thenBranch, cloneInitState(state));
          const elseState = stmt.elseBranch
            ? analyzeStmtInitialization(stmt.elseBranch, cloneInitState(state))
            : cloneInitState(state);
          return intersectInitState(thenState, elseState);
        }
        if (stmt.type === "while") {
          (stmt.invariants || []).forEach((expression) => analyzeExprInitialization(expression, state));
          analyzeExprInitialization(stmt.condition, state);
          analyzeStmtInitialization(stmt.body, cloneInitState(state));
          return state;
        }
        if (stmt.type === "for") {
          const loopEntryState = cloneInitState(state);
          if (stmt.init) {
            if (stmt.init.type === "declaration_list") {
              (stmt.init.declarations || []).forEach((declaration) => analyzeStmtInitialization(declaration, loopEntryState));
            } else if (stmt.init.type === "declaration") {
              analyzeStmtInitialization(stmt.init, loopEntryState);
            } else {
              analyzeExprInitialization(stmt.init, loopEntryState);
            }
          }
          (stmt.invariants || []).forEach((expression) => analyzeExprInitialization(expression, loopEntryState));
          if (stmt.condition) analyzeExprInitialization(stmt.condition, loopEntryState);
          const bodyState = analyzeStmtInitialization(stmt.body, cloneInitState(loopEntryState));
          if (stmt.update) analyzeExprInitialization(stmt.update, bodyState);
          return loopEntryState;
        }
        return state;
      };

      const returnFlow = (stmt) => {
        if (!stmt || typeof stmt !== "object") return { fallsThrough: true };
        if (stmt.type === "return") return { fallsThrough: false };
        if (stmt.type === "error") return { fallsThrough: false };
        if (stmt.type === "block") {
          const statements = Array.isArray(stmt.statements) ? stmt.statements : [];
          let fallsThrough = true;
          for (let i = 0; i < statements.length && fallsThrough; i += 1) {
            const info = returnFlow(statements[i]);
            fallsThrough = info.fallsThrough === true;
          }
          return { fallsThrough };
        }
        if (stmt.type === "if") {
          if (!stmt.elseBranch) return { fallsThrough: true };
          const thenInfo = returnFlow(stmt.thenBranch);
          const elseInfo = returnFlow(stmt.elseBranch);
          return { fallsThrough: thenInfo.fallsThrough || elseInfo.fallsThrough };
        }
        return { fallsThrough: true };
      };

      declaredLabels = new Set();
      pendingGotos = [];
      bindStmt(fn.body, 0);
      pendingGotos.forEach((jump) => {
        if (declaredLabels.has(jump.label)) return;
        diagnostics.push(createDiagnostic(translateText("Unknown label '{name}' in 'goto'.", { name: jump.label }), jump, "semantic"));
      });
      collectTrackedScalarSlots(fn.body);
      const initialState = new Set();
      (fn.params || []).forEach((param) => {
        if (param?.symbolKind === "scalar" && Number.isFinite(param.slot)) {
          initialState.add(param.slot | 0);
        }
      });
      analyzeStmtInitialization(fn.body, initialState);
      if (functionReturnType !== "void" && returnFlow(fn.body).fallsThrough) {
        diagnostics.push(createDiagnostic(
          translateText("Function '{name}' may exit without returning '{functionReturnType}'.", { name: fn.name, functionReturnType }),
          fn,
          "semantic"
        ));
      }
      let contractResultSlot = null;
      if ((fn.contracts?.ensures || []).length > 0 && functionReturnType !== "void") {
        contractResultSlot = nextSlot;
        nextSlot += Math.max(1, typeWordSize(functionReturnType));
      }
      contractOldCaptures.forEach((capture) => {
        capture.slot = nextSlot;
        nextSlot += Math.max(1, typeWordSize(capture.valueType));
      });
      popScope();

      fn._bind = {
        localSlotCount: nextSlot,
        maxTempWords: Math.max(
          estimateStmtTemps(fn.body),
          estimateContractTemps(fn.body),
          (fn.contracts?.requires || []).reduce((peak, expr) => Math.max(peak, estimateExprTemps(expr)), 0),
          (fn.contracts?.ensures || []).reduce((peak, expr) => Math.max(peak, estimateExprTemps(expr)), 0),
          8
        ),
        returnType: normalizeTypeName(fn.returnType || "int"),
        name: fn.name,
        contractOldCaptures,
        contractResultSlot
      };
    }

    functions.forEach((fn) => bindFunction(fn));
    planPointerBounds(pointerBindings);
    programAst._globalSymbols = globalTable;
    programAst._structTable = structTable;
    programAst._typedefTable = typedefTable;
    return {
      ok: diagnostics.length === 0,
      diagnostics,
      signatures: signatureTable,
      structs: structTable,
      typedefs: typedefTable
    };
  }

  // Parsing and emission share the same source diagnostics and type representation.
  const phaseContext = {
    translateText, createDiagnostic, normalizeTypeName, normalizeArrayShape,
    arrayShapeProduct, flattenArrayInitializerElements, stringToByteList
  };
  const { tokenize, createParser } = registry.createMiniCSyntax({
    ...phaseContext,
    FUNCTION_RETURN_TYPES, DECLARATION_TYPES, pointerTypeName, functionPointerTypeName, isDeclarationTypeName,
    layoutArrayInitializer
  });
  const generateProgram = registry.createMiniCCodegen({
    ...phaseContext,
    COMPOUND_ASSIGN_TO_BINARY, VOID_PTR_TAG_MAGIC, isPointerTypeName,
    isFunctionPointerTypeName, isStructTypeName, normalizeParamKind, pointerBound,
    walkNode, containsRoutineCall
  });

  function compile(sourceText, options = {}) {
    const rawSource = String(sourceText ?? "");
    const sourceName = String(options.sourceName || "program.c");
    const requestedSubset = String(options.subset || "C1-NATIVE");
    const subset = normalizeSubsetName(requestedSubset);
    const subsetLabel = isRecognizedSubsetToken(requestedSubset)
      ? String(requestedSubset || subset).trim().toUpperCase()
      : subset;
    const targetAbi = String(options.targetAbi || "o32").toLowerCase() === "o32" ? "o32" : "o32";
    const logs = [];
    const warnings = [];

    if (!isRecognizedSubsetToken(requestedSubset)) {
      warnings.push(`Unknown subset '${requestedSubset}'. Falling back to '${subset}'.`);
    }

    const preprocessed = preprocessUseDirectives(rawSource, {
      sourceName,
      subset,
      includeResolver: options.includeResolver,
      useLibrarySources: options.useLibrarySources
    });
    preprocessed.warnings.forEach((warning) => warnings.push(warning));
    if (preprocessed.diagnostics.length) {
      return {
        ok: false,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm: "",
        subset,
        targetAbi,
        logs,
        warnings,
        failureStage: "include",
        errors: preprocessed.diagnostics
      };
    }
    const withSourceContext = diagnostic => {
      const origin = preprocessed.origins[diagnostic.line - 1];
      if (!origin) return diagnostic;
      return withDiagnosticContext(
        { ...diagnostic, line: origin.line },
        origin.unit.sourceName,
        origin.unit.lines
      );
    };
    const tokenized = tokenize(preprocessed.source);
    if (tokenized.diagnostics.length) {
      return {
        ok: false,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm: "",
        subset,
        targetAbi,
        logs,
        warnings,
        failureStage: "lexical",
        errors: tokenized.diagnostics.map(withSourceContext)
      };
    }

    const parser = createParser(tokenized.tokens);
    const ast = parser.parseProgram();
    parser.warnings.forEach(warning => warnings.push(withSourceContext(warning)));
    lowerContractAnnotations(ast);
    if (parser.diagnostics.length) {
      return {
        ok: false,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm: "",
        subset,
        targetAbi,
        logs,
        warnings,
        failureStage: "syntax",
        errors: parser.diagnostics.map(withSourceContext)
      };
    }

    const semantic = analyzeProgram(ast, { subset });
    if (!semantic.ok) {
      const semanticErrors = compactSubsetMismatchDiagnostics(semantic.diagnostics, subset);
      return {
        ok: false,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm: "",
        subset,
        targetAbi,
        logs,
        warnings,
        failureStage: "semantic",
        errors: semanticErrors.map(withSourceContext)
      };
    }

    try {
      const loadedFunctionCount = Array.isArray(ast.functions) ? ast.functions.length : 0;
      const { asm, emittedFunctionCount } = generateProgram(ast, {
        sourceName,
        subset: subsetLabel,
        targetAbi,
        emitComments: options.emitComments !== false
      });
      logs.push(`Mini-C phase 5 compile succeeded (${sourceName}).`);
      logs.push(`Functions loaded: ${loadedFunctionCount}`);
      logs.push(`Functions emitted: ${emittedFunctionCount}`);
      return {
        ok: true,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm,
        subset,
        targetAbi,
        loadedFunctionCount,
        emittedFunctionCount,
        logs,
        warnings,
        errors: []
      };
    } catch (error) {
      const diagnostic = (error && typeof error === "object" && typeof error.message === "string")
        ? createDiagnostic(error.message, error, error.phase || "codegen")
        : createDiagnostic(String(error || "Unknown Mini-C compiler error."), null, "codegen");
      return {
        ok: false,
        sourceName,
        generatedAsmName: deriveGeneratedAsmName(sourceName),
        asm: "",
        subset,
        targetAbi,
        logs,
        warnings,
        failureStage: "codegen",
        errors: [withSourceContext(diagnostic)]
      };
    }
  }

  registry.miniCCompiler = Object.freeze({
    isSourceFile(fileName = "") {
      return metadata.isSourceFile(fileName);
    },
    deriveGeneratedAsmName,
    defaultTemplate: DEFAULT_TEMPLATE,
    compile
  });
})(typeof window !== "undefined" ? window : globalThis);
