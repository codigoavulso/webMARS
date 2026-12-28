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
    "C1-NATIVE": 5,
    "C99": 6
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
    "C1_NATIVE": "C1-NATIVE",
    "C99-": "C99",
    "ISO-C99": "C99",
    "C99/ISO": "C99",
    "C99_ISO": "C99",
    "STDC99": "C99"
  });

  const FUNCTION_RETURN_TYPES = new Set(["void", "int", "bool", "char", "string"]);
  const DECLARATION_TYPES = new Set(["int", "void", "bool", "char", "string"]);
  const C99_FLOAT_TYPES = new Set(["float", "double"]);

  const INTRINSICS = Object.freeze({
    print_int: { name: "print_int", params: 1, paramTypes: ["int"], returnType: "void", minSubset: "C0-S0" },
    print_char: { name: "print_char", params: 1, paramTypes: [["int", "char"]], returnType: "void", minSubset: "C0-S0" },
    read_int: { name: "read_int", params: 0, paramTypes: [], returnType: "int", minSubset: "C0-S0" },
    print_string: { name: "print_string", params: 1, paramTypes: ["string"], returnType: "void", minSubset: "C0-S1" },
    read_char: { name: "read_char", params: 0, paramTypes: [], returnType: "char", minSubset: "C0-S1" },
    getchar: { name: "getchar", params: 0, paramTypes: [], returnType: "char", minSubset: "C0-S1" },
    print_bool: { name: "print_bool", params: 1, paramTypes: ["bool"], returnType: "void", minSubset: "C0-S4" },
    print_float: { name: "print_float", params: 1, paramTypes: ["float"], returnType: "void", minSubset: "C99" },
    print_double: { name: "print_double", params: 1, paramTypes: ["double"], returnType: "void", minSubset: "C99" },
    read_float: { name: "read_float", params: 0, paramTypes: [], returnType: "float", minSubset: "C99" },
    read_double: { name: "read_double", params: 0, paramTypes: [], returnType: "double", minSubset: "C99" },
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
    },
    __wm_setjmp: {
      name: "__wm_setjmp",
      params: 1,
      paramTypes: ["int*"],
      returnType: "int",
      minSubset: "C99"
    },
    __wm_longjmp: {
      name: "__wm_longjmp",
      params: 2,
      paramTypes: ["int*", "int"],
      returnType: "void",
      minSubset: "C99"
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

  function isNativeSubset(value) {
    return subsetLevel(value) >= subsetLevel("C1-NATIVE");
  }

  function isC99Subset(value) {
    return subsetLevel(value) >= subsetLevel("C99");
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

  // Object sizes in the supported Mini-C/o32 representation. A return value
  // of zero means the size needs the semantic type tables (or is unsupported).
  function isFloatType(typeName) {
    return C99_FLOAT_TYPES.has(normalizeTypeName(typeName));
  }

  function isDoubleType(typeName) {
    return normalizeTypeName(typeName) === "double";
  }

  function floatBytes(typeName) {
    const t = normalizeTypeName(typeName);
    if (t === "float") return 4;
    if (t === "double") return 8;
    return 0;
  }

  function builtinSizeofBytes(typeName) {
    const base = typeName.replace(/\*+$/, "");
    if (base !== typeName && (nativeIntegerBytes(base) || isFloatType(base) || base === "bool" || base === "void" || isStructTypeName(base))) return 4;
    if (isFloatType(typeName)) return floatBytes(typeName);
    return typeName === "bool" ? 1 : nativeIntegerBytes(typeName);
  }

  // Object and frame offsets in the compiler use signed o32 byte counts.
  const MAX_O32_BYTES = 0x7fffffff;

  function objectLayout(typeName, records, native) {
    if (isLargeStructTypeName(typeName)) {
      const record = records.get(aggregateTagName(typeName));
      if (record && !record.forward) return record;
    }
    const sizeBytes = (native && builtinSizeofBytes(typeName)) || 4;
    return { sizeBytes, alignBytes: sizeBytes };
  }

  // System V MIPS ABI, ch. 3: align each member, then round the extent to
  // the strongest member alignment so successive array elements stay aligned.
  function layoutRecord(fields, isUnion, resolveType, records, native) {
    const members = [];
    let extentBits = 0;
    let alignment = fields.length ? 1 : 4;
    for (const field of fields) {
      const typeName = resolveType(field.valueType);
      const element = objectLayout(typeName, records, native);
      const arrayShape = field.arrayShape || [];
      if (native && field.bitWidth != null) {
        const width = field.bitWidth;
        const unitBits = element.sizeBytes * 8;
        let start = isUnion ? 0 : extentBits;
        // Little-endian o32 packs from the low end, within the aligned
        // allocation unit of the declared type. A zero width ends that unit.
        if (width === 0 || start % unitBits + width > unitBits) {
          start = Math.ceil(start / unitBits) * unitBits;
        }
        if (field.name) alignment = Math.max(alignment, element.alignBytes);
        extentBits = Math.max(extentBits, start + width);
        members.push({ typeName, arrayShape, offsetBytes: Math.floor(start / unitBits) * element.sizeBytes,
          sizeBytes: element.sizeBytes, elementBytes: element.sizeBytes, alignBytes: element.alignBytes,
          bitField: { width, shift: start % unitBits, signed: typeName === "int" } });
        continue;
      }
      if (field.flexibleArray) {
        const offsetBytes = Math.ceil(extentBits / (8 * element.alignBytes)) * element.alignBytes;
        alignment = Math.max(alignment, element.alignBytes);
        extentBits = Math.max(extentBits, offsetBytes * 8);
        members.push({ typeName, arrayShape: [0], offsetBytes, sizeBytes: 0, elementBytes: element.sizeBytes, alignBytes: element.alignBytes, flexibleArray: true });
        continue;
      }
      const sizeBytes = arrayShape.reduce((size, length) => size * length, element.sizeBytes);
      const offsetBytes = isUnion ? 0 : Math.ceil(extentBits / (8 * element.alignBytes)) * element.alignBytes;
      extentBits = Math.max(extentBits, (offsetBytes + sizeBytes) * 8);
      alignment = Math.max(alignment, element.alignBytes);
      members.push({ typeName, arrayShape, offsetBytes, sizeBytes, elementBytes: element.sizeBytes, alignBytes: element.alignBytes });
    }
    const sizeBytes = Math.ceil((extentBits || 1) / (alignment * 8)) * alignment;
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes > MAX_O32_BYTES) return null;
    return { members, sizeBytes, alignBytes: alignment };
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

  function arrayPointerTypeName(elementType, shape) {
    return pointerTypeName(elementType + shape.map(length => `[${length}]`).join(""));
  }

  function fixedArrayType(typeName) {
    const match = /^(.+?)((?:\[\d+\])+)$/.exec(typeName);
    return match && { elementType: match[1], shape: match[2].match(/\d+/g).map(Number) };
  }

  function functionPointerTypeName(returnType, paramTypes = [], variadic = false) {
    const normalizedReturnType = normalizeTypeName(returnType || "int");
    const normalizedParams = Array.isArray(paramTypes)
      ? paramTypes.map((entry) => normalizeTypeName(entry || "int"))
      : [];
    if (variadic) normalizedParams.push("...");
    return `fnptr:${normalizedReturnType}(${normalizedParams.join(",")})`;
  }

  function isFunctionPointerTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    return normalized.startsWith("fnptr:") && normalized.endsWith(")");
  }

  function parseFunctionPointerTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    if (!isFunctionPointerTypeName(normalized)) return null;
    // Start at the outer parameter list. Its return type and its parameters
    // can themselves contain a callback signature with parentheses and commas.
    const paramTypes = [];
    let end = normalized.length - 1;
    let depth = 0;
    for (let pos = end - 1; pos >= 6; pos -= 1) {
      const ch = normalized[pos];
      if (ch === ")") depth += 1;
      else if (depth && ch === "(") depth -= 1;
      else if (!depth && (ch === "," || ch === "(")) {
        if (end > pos + 1) paramTypes.push(normalized.slice(pos + 1, end));
        if (ch === "(") {
          const variadic = paramTypes[0] === "...";
          if (variadic) paramTypes.shift();
          return { returnType: normalized.slice(6, pos), paramTypes: paramTypes.reverse(), variadic };
        }
        end = pos;
      }
    }
    return null;
  }

  function isVoidPointerTypeName(typeName) {
    return normalizeTypeName(typeName) === "void*";
  }

  function isObjectPointerTypeName(typeName) {
    const normalized = normalizeTypeName(typeName);
    return isPointerTypeName(normalized) && !isFunctionPointerTypeName(normalized);
  }

  function isStructTypeName(typeName) {
    return /^(?:struct|union) /.test(normalizeTypeName(typeName));
  }

  function aggregateTagName(typeName) {
    return typeName.slice(typeName.indexOf(" ") + 1);
  }

  const MAX_MATERIALIZED_STRING_DEFAULTS = 65536;
  const stringDefaultLimitDiagnostic = (node, phase) => createDiagnostic(
    "Aggregate initialization exceeds the compiler limit of 65536 implicit string defaults.", node, phase
  );

  function stringDefaultCount(typeName, structTable) {
    if (typeName === "string") return 1;
    if (!isLargeStructTypeName(typeName)) return 0;
    return structTable?.get(aggregateTagName(typeName))?.stringDefaultCount || 0;
  }

  // A string is a word-sized pointer in both profiles. Its offset inside any
  // complete object is always word-aligned, including arrays of records.
  function collectStringDefaultWordOffsets(typeName, structTable, resolveTypeName, count = 1, owner = null, seen = new Set()) {
    const resolved = resolveTypeName(typeName);
    const perElement = stringDefaultCount(resolved, structTable);
    if (!perElement) return [];
    if (resolved === "string") return [0];
    if (perElement * count > MAX_MATERIALIZED_STRING_DEFAULTS) {
      throw stringDefaultLimitDiagnostic(owner, "codegen");
    }
    const tag = aggregateTagName(resolved);
    const record = structTable?.get(tag);
    if (seen.has(tag)) return [];
    seen.add(tag);
    const offsets = [];
    for (const field of record.fields.values()) {
      const nested = collectStringDefaultWordOffsets(field.typeName, structTable, resolveTypeName, 1, owner, seen);
      if (nested.length) {
        const fieldCount = arrayShapeProduct(field.arrayShape);
        for (let i = 0; i < fieldCount; i++) {
          const base = (field.offsetBytes + i * field.elementBytes) / 4;
          for (const word of nested) offsets.push(base + word);
        }
      }
      if (record.isUnion) break;
    }
    seen.delete(tag);
    return offsets;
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
    if (DECLARATION_TYPES.has(raw) || nativeIntegerBytes(raw) || isFloatType(raw)) return true;
    if (raw === "struct" || raw === "union" || raw === "enum") return true;
    if (isPointerTypeName(raw)) return true;
    if (isFunctionPointerTypeName(raw)) return true;
    if (isStructTypeName(raw)) return true;
    return false;
  }

  // o32 has 32-bit int and long with different ranks. Plain char stays
  // unsigned, as in the existing webMARS target.
  function nativeIntegerBytes(type) {
    switch (type) {
      case "char": case "signed char": case "unsigned char": return 1;
      case "short": case "unsigned short": return 2;
      case "int": case "unsigned int": case "long": case "unsigned long": return 4;
      case "long long": case "unsigned long long": return 8;
      default: return 0;
    }
  }

  function isNumericType(typeName) {
    return nativeIntegerBytes(normalizeTypeName(typeName)) !== 0;
  }

  function usualArithmeticType(left, right, c99Enabled = false) {
    if (c99Enabled && (isFloatType(left) || isFloatType(right))) {
      return isDoubleType(left) || isDoubleType(right) ? "double" : "float";
    }
    return usualIntegerType(left, right);
  }

  function promotedIntegerType(type) {
    return nativeIntegerBytes(type) >= 4 ? type : "int";
  }

  function usualIntegerType(left, right) {
    const a = promotedIntegerType(left), b = promotedIntegerType(right);
    if (nativeIntegerBytes(a) === 8 || nativeIntegerBytes(b) === 8) {
      return a === "unsigned long long" || b === "unsigned long long" ? "unsigned long long" : "long long";
    }
    const unsigned = a.startsWith("unsigned") || b.startsWith("unsigned");
    const base = a.endsWith("long") || b.endsWith("long") ? "long" : "int";
    return unsigned ? "unsigned " + base : base;
  }

  function integerOperationType(operator, left, right) {
    return operator === "<<" || operator === ">>" ? promotedIntegerType(left) : usualIntegerType(left, right);
  }

  function normalizeNativeInteger(value, type) {
    switch (type) {
      case "bool": return Number((value | 0) !== 0);
      case "signed char": return (value << 24) >> 24;
      case "char": case "unsigned char": return value & 0xff;
      case "short": return (value << 16) >> 16;
      case "unsigned short": return value & 0xffff;
      default: return value | 0;
    }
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

  function parsePrintfFormatSpecifiersC99(formatText) {
    const text = String(formatText || "");
    const specifiers = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] !== "%") continue;
      if ((i + 1) >= text.length) {
        return { ok: false, message: "Format string cannot end with '%'." };
      }
      if (text[i + 1] === "%") {
        i += 1;
        continue;
      }
      let pos = i + 1;
      while (pos < text.length && "-+ #0".includes(text[pos])) pos += 1;
      if (text[pos] === "*") {
        specifiers.push({ code: "*", expectedType: "int" });
        pos += 1;
      } else {
        while (pos < text.length && text[pos] >= "0" && text[pos] <= "9") pos += 1;
      }
      if (text[pos] === ".") {
        pos += 1;
        if (text[pos] === "*") {
          specifiers.push({ code: ".*", expectedType: "int" });
          pos += 1;
        } else {
          while (pos < text.length && text[pos] >= "0" && text[pos] <= "9") pos += 1;
        }
      }
      let length = "";
      if (text.startsWith("ll", pos) || text.startsWith("hh", pos)) {
        length = text.slice(pos, pos + 2);
        pos += 2;
      } else if ("hlztjL".includes(text[pos] || "\0")) {
        length = text[pos++];
      }
      if (pos >= text.length) {
        return { ok: false, message: "Format string cannot end with '%'." };
      }
      const next = text[pos];
      const isWide = length === "ll" || length === "j";
      if (next === "s") specifiers.push({ code: "s", expectedType: "string" });
      else if (next === "c") specifiers.push({ code: "c", expectedType: "int" });
      else if (next === "d" || next === "i") {
        specifiers.push({ code: next, expectedType: isWide ? "long long" : "int" });
      } else if (next === "u" || next === "o" || next === "x" || next === "X") {
        specifiers.push({ code: next, expectedType: isWide ? "unsigned long long" : "int" });
      } else if ("fFeEgG".includes(next)) {
        specifiers.push({ code: next, expectedType: "double" });
      } else if (next === "p") {
        specifiers.push({ code: "p", expectedType: "void*" });
      } else {
        return { ok: false, message: translateText("Unsupported format specifier '%{next}'.", { next }) };
      }
      i = pos;
    }
    return { ok: true, specifiers };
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
    }
    return product;
  }

  function frameSizeBytes(bind) {
    const localWords = bind.localSlotCount || 0;
    const tempWords = Math.max(1, bind.maxTempWords || 0);
    // Save fp and ra and keep sp eight-byte aligned across calls.
    return Math.ceil((localWords + tempWords + 2) / 2) * 8;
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

  function layoutArrayInitializer(initializer, shape, aggregateElements = false) {
    if (shape.length < 2 && !aggregateElements) {
      const scalars = flattenArrayInitializerElements(initializer);
      if (!scalars.some((element) => element?.type === "designated_initializer")) {
        return { elements: scalars, used: scalars.length, overflow: false };
      }
    }
    const elements = [];
    const strides = shape.map((_, dimension) => arrayShapeProduct(shape, dimension + 1) || 1);
    const overridden = [];
    function replaceSlot(index, expression) {
      if (elements[index]) overridden.push(elements[index]);
      if (expression) elements[index] = expression;
      else delete elements[index];
    }
    let overflow = false;
    let designatorError = null;
    function place(group, dimension, offset) {
      let used = 0;
      let extent = 0;
      for (const entry of group.elements) {
        let element = entry;
        if (entry?.type === "designated_initializer") {
          if (!Number.isSafeInteger(entry.index)) {
            designatorError = { node: entry, message: translateText("A member designator requires a struct initializer.") };
            continue;
          }
          if (shape[dimension] > 0 && entry.index >= shape[dimension]) {
            overflow = true;
            continue;
          }
          const target = entry.index * strides[dimension];
          // Emission materializes initialized slots. Bound sparse designators before allocating an array.
          if (offset + target + strides[dimension] > 65536) {
            designatorError = { node: entry, message: translateText("Designated array initialization exceeds the compiler limit of 65536 scalar slots.") };
            continue;
          }
          used = target;
          element = entry.expression;
        }
        if (element?.type !== "array_initializer") {
          replaceSlot(offset + used, element);
          used += 1;
          extent = Math.max(extent, used);
          continue;
        }

        // A brace group initializes the next subarray, or a scalar when braces
        // were elided and an outer subarray has already been started.
        let child = dimension + 1;
        while (child < shape.length && used % strides[child - 1] !== 0) child += 1;
        if (child < shape.length) {
          // A new brace group replaces any earlier initializer for this subarray.
          if (used < extent) {
            for (let i = 0; i < strides[child - 1]; i++) replaceSlot(offset + used + i, null);
          }
          place(element, child, offset + used);
        } else if (aggregateElements) {
          replaceSlot(offset + used, element);
        } else {
          const scalars = flattenArrayInitializerElements(element);
          if (scalars.some((scalar) => scalar?.type === "designated_initializer")) {
            designatorError = { node: element, message: translateText("A scalar initializer cannot contain a designator.") };
          }
          if (scalars.length) replaceSlot(offset + used, scalars[0]);
          if (scalars.length > 1) overflow = true;
        }
        used += strides[child - 1];
        extent = Math.max(extent, used);
      }
      if (shape[dimension] > 0 && extent > shape[dimension] * strides[dimension]) overflow = true;
      return extent;
    }
    const used = place(initializer, 0, 0);
    return { elements, used, overflow, designatorError, overridden };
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
        if (parts.length && parts[parts.length - 1] !== "..") parts.pop();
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
  const INCLUDE_PREFIX = /^\s*#\s*(?:use|include)\s*$/;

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
    const native = isNativeSubset(subset);
    const c99 = isC99Subset(subset);
    const subsetIsS1OrHigher = subsetLevel(subset) >= subsetLevel("C0-S1");
    const includeResolver = typeof options.includeResolver === "function"
      ? options.includeResolver
      : null;
    const useLibrarySources = normalizeUseLibrarySourceMap(options.useLibrarySources);
    for (const [name, library] of normalizeUseLibrarySourceMap(DEFAULT_USE_LIBRARIES)) {
      if (!useLibrarySources.has(name)) useLibrarySources.set(name, library);
    }
    if (native && useLibrarySources.has("stdlib_native")) {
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
    const preprocessor = native ? registry.createMiniCPreprocessor(expression => {
      const lexed = tokenize(expression, { native: true, c99, allowAnnotations: false });
      if (lexed.diagnostics.length) return NaN;
      return createParser(lexed.tokens, { native: true, c99 }).parsePreprocessingConstant();
    }, { c99 }) : null;

    function systemHeader(name) {
      if (!native && (name === "stdarg.h" || name === "stdarg")) {
        return { error: "<stdarg.h> requires the C1-NATIVE profile." };
      }
      return useLibrarySources.get(name) ?? useLibrarySources.get(stripUseLibrarySuffix(name));
    }

    const resolveIncludeSource = ({ kind, target, fromSourceName, line }) => {
      // Quoted paths retain leading ../ until the resolver joins the containing directory.
      const normalizedTarget = normalizePathLike(target, kind === "file");
      if (!normalizedTarget) return null;
      if (kind === "lib") {
        const library = systemHeader(normalizedTarget.toLowerCase());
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

    const TRIGRAPH_MAP = { "=": "#", "/": "\\", "'": "^", "(": "[", ")": "]", "!": "|", "<": "{", ">": "}", "-": "~" };
    const processUnit = (unitSource, unitName) => {
      const normalizedSource = c99
        ? String(unitSource ?? "")
          .replace(/\?\?([=\/'()!<>-])/g, (_, ch) => TRIGRAPH_MAP[ch])
          .replace(/(^|\n)([ \t]*)%:/g, "$1$2#")
          .replace(/%:%:/g, "##")
        : String(unitSource ?? "");
      const lines = normalizedSource.replace(/\r\n/g, "\n").split("\n");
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
      let logicalLineOffset = 0;
      let logicalFileName = unitName;
      const conditions = [];
      const pendingLines = [];
      const active = () => conditions[conditions.length - 1]?.active !== false;
      function flushLines() {
        if (!pendingLines.length) return;
        try {
          const expanded = preprocessor.expandLines(pendingLines, logicalFileName);
          expanded.forEach((text, index) => appendLine(text, pendingLines[index].line));
        } catch (error) {
          diagnostics.push(directiveDiagnostic(error.message, pendingLines[error.macroLine || 0].line, 1));
        }
        pendingLines.length = 0;
      }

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
        if (seenNonUseContent && !(preprocessor && text.startsWith("#include"))) {
          diagnostics.push(diagnostic("#use/#include directives must appear before all other declarations and statements."));
          return;
        }

        const kind = match[1] == null ? "file" : "lib";
        const target = (match[1] ?? match[2]).trim();
        if (!target || (kind === "lib" && !normalizePathLike(target))) {
          diagnostics.push(diagnostic(translateText("Invalid #use target '{target}'.", { target })));
          return;
        }
        let resolved = resolveIncludeSource({ kind, target, fromSourceName: unitName, line });
        // The quoted C include form searches for a project file first. A plain header
        // name can then resolve through the system library catalog (C99 6.10.2p3).
        if (!resolved && kind === "file" && text.startsWith("#include") && /^[^/\\]+\.h$/i.test(target)
          && (preprocessor || target.toLowerCase() === "stdarg.h")) {
          resolved = systemHeader(target.toLowerCase());
        }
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
        if (!preprocessor && resolved.sourceName === "<libs/stdarg.h>") {
          diagnostics.push(diagnostic("<stdarg.h> requires the C1-NATIVE profile."));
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
        const line = index + 1;
        let lineText = lines[index];
        let continuations;
        if (preprocessor && lineText.endsWith("\\") && index + 1 < lines.length) {
          const parts = [];
          continuations = [];
          let length = 0;
          while (lineText.endsWith("\\") && index + 1 < lines.length) {
            parts.push(lineText.slice(0, -1));
            length += lineText.length - 1;
            continuations.push(length);
            lineText = lines[++index];
          }
          parts.push(lineText);
          lineText = parts.join("");
        }
        const scanned = scanMiniCIncludeLine(lineText, commentDepth);
        commentDepth = scanned.commentDepth;
        const trimmed = scanned.code.trim();
        if (!trimmed.startsWith("#")) {
          if (!active()) continue;
          if (trimmed) seenNonUseContent = true;
          if (preprocessor && (pendingLines.length || preprocessor.hasMacros()
              || /\b(?:__(?:LINE|FILE|STDC|STDC_VERSION|STDC_HOSTED)__|_Pragma)\b/.test(scanned.code))) {
            pendingLines.push({ raw: lineText, code: scanned.code, line, logicalLine: line + logicalLineOffset, continuations });
          }
          else appendLine(lineText, line);
          continue;
        }

        flushLines();
        // Comments crossing line boundaries must remain balanced after removing the directive.
        const start = scanned.code.search(/\S/);
        const prefix = lineText.slice(0, start);
        if (active() && prefix.trim()) appendLine(prefix, line);
        if (preprocessor) {
          const directive = /^#\s*(\w+)([\s\S]*)$/.exec(trimmed);
          if (directive) {
            const [, name, rest] = directive;
            const operandOffset = start + trimmed.length - rest.trimStart().length;
            const operandContinuations = continuations?.map(offset => offset - operandOffset);
            try {
              if (!preprocessor.handleDirective(name, rest.trim(), conditions, line, logicalFileName, operandContinuations)) {
                if (c99 && name === "line") {
                  const expanded = preprocessor.expandText(rest.trim(), logicalFileName, line + logicalLineOffset, operandContinuations);
                  const lineNumText = expanded[0]?.value || "";
                  if (!/^[1-9][0-9]*$/.test(lineNumText) || expanded.length > 2) {
                    throw Error("Invalid #line directive operand.");
                  }
                  const targetLine = Number(lineNumText);
                  if (!Number.isSafeInteger(targetLine) || targetLine > 2147483647) {
                    throw Error("Invalid #line directive line number.");
                  }
                  if (expanded.length === 2) {
                    if (!/^".*"$/.test(expanded[1].value)) throw Error("Expected a string literal filename in #line directive.");
                    try {
                      logicalFileName = JSON.parse(expanded[1].value);
                    } catch {
                      logicalFileName = expanded[1].value.slice(1, -1);
                    }
                  }
                  logicalLineOffset = targetLine - (line + 1);
                } else {
                  const operand = name === "include" ? preprocessor.includeOperand(rest.trim(), logicalFileName, line + logicalLineOffset, operandContinuations) : rest;
                  processDirective("#" + name + operand, line, start + 1);
                }
              }
            } catch (error) {
              diagnostics.push(directiveDiagnostic(error.message, line, start + 1));
            }
          } else if (active() && trimmed !== "#") processDirective(trimmed, line, start + 1);
        } else processDirective(trimmed, line, start + 1);
        if (active() && commentDepth) {
          const end = scanned.code.trimEnd().length;
          appendLine(" ".repeat(end) + lineText.slice(end), line);
        }
      }
      flushLines();
      if (conditions.length) diagnostics.push(directiveDiagnostic("Unterminated conditional directive (expected #endif).", conditions[0].line, 1));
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
    const match = message.match(/\brequires?\s+(?:compiler\s+)?subset\s+(C99(?:\/ISO)?|C1(?:[\/_-]NATIVE)?|C0-S[0-4])\b/i);
    if (!match) return "";
    const required = String(match[1] || "").toUpperCase();
    if (required.startsWith("C99")) return "C99";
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
    const preservedDiagnostics = isNativeSubset(requiredSubset) ? [] : independentDiagnostics;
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
      case "va_start":
      case "va_end":
        return Math.max(estimateExprTemps(node.list), node.list?.type === "identifier" ? 0 : 1);
      case "va_arg":
        return estimateExprTemps(node.list);
      case "va_copy":
        return Math.max(estimateExprTemps(node.list), 1 + estimateExprTemps(node.source));
      case "unary":
        return estimateExprTemps(node.argument);
      case "cast":
      case "designated_initializer":
        return estimateExprTemps(node.expression);
      case "struct_literal":
      case "array_literal":
      case "scalar_literal":
        return estimateExprTemps(node.initializer);
      case "member":
        return estimateExprTemps(node.target);
      case "array_initializer": {
        const elements = Array.isArray(node.elements) ? node.elements : [];
        return elements.reduce((peak, element, index) => Math.max(peak, index + estimateExprTemps(element)), 0);
      }
      case "assign":
        if (node.structCopyBytes) {
          return Math.max(estimateExprTemps(node.target), 1 + estimateExprTemps(node.value));
        }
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
        let saved = 0;
        const args = Array.isArray(node.args) ? node.args : [];
        if (node.recordArguments) {
          return args.reduce((count, arg) => Math.max(count, estimateExprTemps(arg)), estimateExprTemps(node.indirectCallee));
        }
        for (let i = 0; i < args.length; i += 1) {
          peak = Math.max(peak, saved + estimateExprTemps(args[i]));
          const kind = node.signature?.paramKinds?.[i];
          const printfType = i > 0 && Array.isArray(node._printfArgTypes) ? node._printfArgTypes[i - 1] : null;
          const isWidePrintfArg = printfType === "double" || printfType === "long long" || printfType === "unsigned long long";
          saved += isWidePrintfArg ? 2 : (!node.signature?.intrinsic && (kind === "array" || kind === "address") ? 2 : 1);
        }
        if (node.callIndirect) {
          peak = Math.max(peak, saved + estimateExprTemps(node.indirectCallee));
          saved += 1;
        }
        return Math.max(peak, saved);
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
        return node.isVla
          ? (Array.isArray(node.vlaDimExprs)
            ? node.vlaDimExprs.reduce((peak, d) => Math.max(peak, d ? estimateExprTemps(d) : 0), 0)
            : estimateExprTemps(node.lengthExpr))
          : (node.initializer ? estimateExprTemps(node.initializer) : 0);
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
    // Index checks describe the containing array. Only a row that has
    // decayed to a pointer carries a bound for the resulting value.
    if (node.type === "index") return node.decayLength ? { length: node.decayLength } : null;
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
      if (!node || node.type === "null_literal" || node.isNullPointerConstant) return POINTER_NULL;
      if (node.type === "index") return node.decayLength ? POINTER_FIXED : POINTER_RAW;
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
      if (node?.type === "index") return node.decayLength || null;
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
    const c99SubsetEnabled = activeSubsetLevel >= subsetLevel("C99");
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
      const array = fixedArrayType(normalized);
      if (array) return resolveAliasType(array.elementType, depth + 1) + normalized.slice(array.elementType.length);
      if (typedefTable.has(normalized)) {
        return resolveAliasType(typedefTable.get(normalized), depth + 1);
      }
      return normalized;
    };

    const storageBytes = typeName => objectLayout(resolveAliasType(typeName), structTable, nativeSubsetEnabled).sizeBytes;
    const typeWordSize = typeName => Math.ceil(storageBytes(typeName) / 4);

    const pointerElementAccessBytes = (pointerTypeNameValue) => {
      const resolvedPointerType = resolveAliasType(pointerTypeNameValue || "int*");
      const element = dereferenceTypeName(resolvedPointerType);
      const array = fixedArrayType(element);
      return array ? arrayShapeProduct(array.shape) * storageBytes(array.elementType) : storageBytes(element);
    };

    const isNativeByteArray = (typeName, declarationKind, arrayShape) => (
      nativeSubsetEnabled
      && declarationKind === "array"
      && nativeIntegerBytes(resolveAliasType(typeName)) === 1
      && normalizeArrayShape(arrayShape, []).length === 1
    );

    // Compare callback signatures structurally so a typedef inside a nested
    // prototype is interchangeable with its spelling at the definition.
    const sameDeclaredType = (leftType, rightType) => {
      if (leftType === rightType) return true;
      const pending = [[leftType, rightType]];
      const compared = new Set();
      while (pending.length) {
        const [leftName, rightName] = pending.pop();
        const left = resolveAliasType(leftName);
        const right = resolveAliasType(rightName);
        if (left === right) continue;
        if (!nativeSubsetEnabled) return false;
        const a = parseFunctionPointerTypeName(left);
        const b = parseFunctionPointerTypeName(right);
        if (!a || !b || a.variadic !== b.variadic || a.paramTypes.length !== b.paramTypes.length) return false;
        const pair = left + "|" + right;
        if (compared.has(pair)) continue;
        compared.add(pair);
        pending.push([a.returnType, b.returnType]);
        for (let i = 0; i < a.paramTypes.length; i++) pending.push([a.paramTypes[i], b.paramTypes[i]]);
      }
      return true;
    };

    // C99 6.3.2.3: only an integer constant expression with value zero
    // converts implicitly. A variable that currently contains zero does not.
    const acceptsNullPointer = (target, source, expression) => {
      if (!isPointerTypeName(target) && !isFunctionPointerTypeName(target)) return false;
      if (isNullTypeName(source)) return true;
      if (!nativeSubsetEnabled || (!isNumericType(source) && !isBooleanType(source))) return false;
      if (options.evaluateIntegerConstant(expression) !== 0) return false;
      expression.isNullPointerConstant = true;
      return true;
    };

    const isComplexTypeName = (typeName) => {
      if (!c99SubsetEnabled) return false;
      const t = resolveAliasType(typeName);
      return t === "struct __wm_cdouble" || t === "struct __wm_cfloat";
    };

    const promoteComplexPairType = (leftType, rightType) => {
      const l = resolveAliasType(leftType);
      const r = resolveAliasType(rightType);
      if (l === "struct __wm_cdouble" || r === "struct __wm_cdouble") return "struct __wm_cdouble";
      if (isDoubleType(l) || isDoubleType(r)) return "struct __wm_cdouble";
      return "struct __wm_cfloat";
    };

    const makeComplexCoerceNode = (node, targetType, sourceType) => {
      const target = resolveAliasType(targetType);
      const source = resolveAliasType(sourceType);
      if (!c99SubsetEnabled || !node || target === source) return node;
      if (target === "struct __wm_cdouble") {
        if (source === "struct __wm_cfloat") {
          return { type: "call", callee: "__wm_cf_to_cd", args: [node], line: node.line, column: node.column };
        }
        if (isFloatType(source) || isNumericType(source) || source === "bool") {
          return { type: "call", callee: "__wm_cfrom_d", args: [node], line: node.line, column: node.column };
        }
      } else if (target === "struct __wm_cfloat") {
        if (source === "struct __wm_cdouble") {
          return { type: "call", callee: "__wm_cd_to_cf", args: [node], line: node.line, column: node.column };
        }
        if (isFloatType(source) || isNumericType(source) || source === "bool") {
          return { type: "call", callee: "__wm_cfrom_f", args: [node], line: node.line, column: node.column };
        }
      }
      return node;
    };

    const typeCompatibleProfile = (targetType, sourceType, sourceExpr) => {
      if (typeCompatible(targetType, sourceType)) return true;
      if (!nativeSubsetEnabled) return false;

      const target = resolveAliasType(targetType);
      const source = resolveAliasType(sourceType);
      if (c99SubsetEnabled && isComplexTypeName(target)
        && (isComplexTypeName(source) || isFloatType(source) || isNumericType(source) || source === "bool")) {
        return true;
      }
      if (acceptsNullPointer(target, source, sourceExpr)) return true;
      if (isFunctionPointerTypeName(target) && isFunctionPointerTypeName(source)) return sameDeclaredType(target, source);
      if ((target === "string" && source === "char*") || (target === "char*" && source === "string")) {
        return true;
      }
      // Scalar integer initializers, assignments, arguments and returns all
      // permit conversion between integer types (C99 6.5.16.1).
      if ((isNumericType(target) || target === "bool") && (isNumericType(source) || source === "bool")) {
        return true;
      }
      if (c99SubsetEnabled
        && (isFloatType(target) || isNumericType(target) || target === "bool")
        && (isFloatType(source) || isNumericType(source) || source === "bool")) {
        return true;
      }
      return false;
    };

    // Native integer arithmetic promotes bool; C0 keeps it distinct.
    const isArithmeticOperand = (typeName) => {
      const type = nativeSubsetEnabled ? resolveAliasType(typeName) : typeName;
      return isNumericType(type) || (nativeSubsetEnabled && isBooleanType(type)) || (c99SubsetEnabled && isFloatType(type));
    };

    // C accepts scalar conditions, including pointers to functions.
    const isConditionType = (typeName) => {
      if (!nativeSubsetEnabled) return isBooleanType(typeName);
      const type = resolveAliasType(typeName);
      return isBooleanType(type) || isNumericType(type) || (c99SubsetEnabled && isFloatType(type)) || isPointerTypeName(type)
        || isFunctionPointerTypeName(type) || isNullTypeName(type);
    };

    const isDefinedStructType = (typeName) => {
      const resolved = resolveAliasType(typeName);
      if (!isLargeStructTypeName(resolved)) return false;
      const structName = aggregateTagName(resolved);
      const structInfo = structTable.get(structName);
      return !!structInfo && structInfo.forward !== true;
    };

    const structFieldInfo = (typeName, fieldName) => {
      const resolved = resolveAliasType(typeName);
      if (!isStructTypeName(resolved)) return null;
      const structName = aggregateTagName(resolved);
      const structInfo = structTable.get(structName);
      if (!structInfo) return null;
      const field = structInfo.fields.get(String(fieldName || ""));
      if (!field) return null;
      return field;
    };

    const abiRecord = type => {
      if (!nativeSubsetEnabled || !isDefinedStructType(type)) return null;
      const { sizeBytes, alignBytes } = structTable.get(aggregateTagName(type));
      return { sizeBytes, alignBytes };
    };
    const signatureFromNode = (node, intrinsic = false) => ({
      name: String(node?.name || ""),
      params: Array.isArray(node?.params) ? node.params.length : 0,
      paramTypes: Array.isArray(node?.params) ? node.params.map((param) => resolveAliasType(param?.valueType || "int")) : [],
      constPointerParams: Array.isArray(node?.params)
        ? node.params.map(param => param.isConst && isPointerTypeName(resolveAliasType(param.valueType))) : [],
      paramKinds: Array.isArray(node?.params)
        ? node.params.map((param) => normalizeParamKind(param?.declarationKind === "array" ? "array" : "scalar"))
        : [],
      paramArrayShapes: Array.isArray(node?.params)
        ? node.params.map((param) => (param?.declarationKind === "array"
          ? normalizeArrayShape(param?.arrayShape, [0])
          : []))
        : [],
      paramIsVla: Array.isArray(node?.params)
        ? node.params.map((param) => param?.isVla === true)
        : [],
      returnType: resolveAliasType(node?.returnType || "int"),
      intrinsic: intrinsic === true,
      defined: intrinsic === true,
      minSubset: intrinsic === true ? normalizeSubsetName(node?.minSubset || "C0-S0") : "C0-S0",
      variadic: node?.isVariadic === true || node?.variadic === true
    });

    const signaturesCompatible = (left, right) => {
      if (!left || !right) return false;
      if (!sameDeclaredType(left.returnType, right.returnType)) return false;
      if (Boolean(left.variadic) !== Boolean(right.variadic)) return false;
      const leftTypes = Array.isArray(left.paramTypes) ? left.paramTypes : [];
      const rightTypes = Array.isArray(right.paramTypes) ? right.paramTypes : [];
      if (leftTypes.length !== rightTypes.length) return false;
      const leftKinds = Array.isArray(left.paramKinds) ? left.paramKinds : [];
      const rightKinds = Array.isArray(right.paramKinds) ? right.paramKinds : [];
      const leftShapes = Array.isArray(left.paramArrayShapes) ? left.paramArrayShapes : [];
      const rightShapes = Array.isArray(right.paramArrayShapes) ? right.paramArrayShapes : [];
      for (let i = 0; i < leftTypes.length; i += 1) {
        if (!sameDeclaredType(leftTypes[i], rightTypes[i])) return false;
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
      const layout = layoutRecord(entry.fields || [], entry.isUnion, resolveAliasType, structTable, nativeSubsetEnabled);
      if (!layout) {
        diagnostics.push(createDiagnostic("Aggregate exceeds the supported o32 object size.", entry, "semantic"));
        return;
      }
      let containsConstMember = false;
      let defaultStrings = 0;
      (entry.fields || []).forEach((field, index) => {
        const fieldName = String(field?.name || "").trim();
        if (!fieldName) return;
        if (fields.has(fieldName)) {
          diagnostics.push(createDiagnostic(translateText("Duplicate field '{fieldName}' in struct '{structName}'.", { fieldName, structName }), field, "semantic"));
          return;
        }
        const member = layout.members[index];
        const fieldType = member.typeName;
        if (!c99SubsetEnabled && nativeIntegerBytes(fieldType) === 8) {
          diagnostics.push(createDiagnostic("64-bit integer members of records are not supported yet.", field, "semantic"));
        }
        if (!member.flexibleArray && (!entry.isUnion || !fields.size)) {
          defaultStrings += stringDefaultCount(fieldType, structTable) * arrayShapeProduct(member.arrayShape);
        }
        if (nativeSubsetEnabled && isLargeStructTypeName(fieldType) && !isDefinedStructType(fieldType)) {
          diagnostics.push(createDiagnostic(`Field '${fieldName}' has incomplete type '${fieldType}'.`, field, "semantic"));
        }
        const isConstMember = field.isConst === true && !isPointerTypeName(fieldType);
        containsConstMember ||= isConstMember || (isLargeStructTypeName(fieldType)
          && structTable.get(aggregateTagName(fieldType))?.containsConstMember === true);
        fields.set(fieldName, {
          name: fieldName,
          ...member,
          isConst: isConstMember,
          wordSize: Math.ceil(member.sizeBytes / 4)
        });
      });
      structTable.set(structName, {
        name: structName,
        forward: false,
        isUnion: entry.isUnion === true,
        containsConstMember,
        stringDefaultCount: defaultStrings,
        sizeBytes: layout.sizeBytes,
        alignBytes: layout.alignBytes,
        wordSize: Math.ceil(layout.sizeBytes / 4),
        fields
      });
    });

    // With typedefs resolved, identify entry points using the o32 argument
    // area. C array parameters decay to one pointer word in this convention.
    for (const routine of [...prototypes, ...functions]) {
      routine.recordAbi = nativeSubsetEnabled && (isLargeStructTypeName(resolveAliasType(routine.returnType))
        || routine.params.some(param => param.declarationKind !== "array" && isLargeStructTypeName(resolveAliasType(param.valueType))));
      if (!routine.isVariadic && !routine.recordAbi) continue;
      for (const param of routine.params) {
        if (param.declarationKind !== "array") continue;
        param.wasArrayParameter = true;
        param.declarationKind = "scalar";
        param.valueType = arrayPointerTypeName(param.valueType, param.arrayShape.slice(1));
        param.arrayShape = [];
      }
    }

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

    for (const routine of [...prototypes, ...functions]) {
      if (!c99SubsetEnabled) {
        if (nativeIntegerBytes(resolveAliasType(routine.returnType)) === 8 || routine.params.some(
          param => param.declarationKind !== "array" && nativeIntegerBytes(resolveAliasType(param.valueType)) === 8)) {
          diagnostics.push(createDiagnostic("The calling convention does not yet support passing or returning a 64-bit integer by value.", routine, "semantic"));
        }
        if (isDoubleType(resolveAliasType(routine.returnType)) || routine.params.some(
          param => param.declarationKind !== "array" && isDoubleType(resolveAliasType(param.valueType)))) {
          diagnostics.push(createDiagnostic("Passing or returning a double by value is not supported yet; use a pointer.", routine, "semantic"));
        }
      }
    }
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
      if (mainReturnType !== "int" || mainSignature.variadic || (!allowClassicSignature && !allowNativeArgvSignature)) {
        diagnostics.push(createDiagnostic(
          nativeSubsetEnabled
            ? "Function 'main' must match 'int main(void)' or 'int main(int argc, char** argv)'."
            : "Function 'main' must match signature 'int main(void)'.",
          mainNode || functions[0] || null,
          "semantic"
        ));
      }
    }

    const lookupGlobal = name => globalTable.get(name);

    function evaluateStaticExpression(expr, ownerNode, evaluated = true, lookupObject = lookupGlobal) {
      if (!expr || typeof expr !== "object") {
        diagnostics.push(createDiagnostic("Global initializers must be compile-time literal expressions.", ownerNode || expr, "semantic"));
        return { ok: false, kind: "int", typeName: "int", value: 0 };
      }

      if (nativeIntegerBytes(resolveAliasType(expr.literalType || expr.targetType || "")) === 8) {
        if (!c99SubsetEnabled) {
          diagnostics.push(createDiagnostic("64-bit integer constant expressions are not supported in static initializers yet.", expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        if (expr.type === "literal") {
          const typeName = normalizeTypeName(expr.literalType || "long long");
          return { ok: true, kind: "wide", typeName, value: expr.value | 0, lowWord: expr.value | 0, highWord: expr.highWord | 0 };
        }
      }
      if (expr.type === "float_literal" && c99SubsetEnabled) {
        const typeName = expr.floatType === "float" ? "float" : "double";
        return { ok: true, kind: "float", typeName, value: Number(expr.value), lowWord: expr.lowWord | 0, highWord: expr.highWord | 0 };
      }
      if (expr.type === "literal") {
        const typeName = normalizeTypeName(expr.literalType || "int");
        const value = Number(expr.value) | 0;
        return { ok: true, kind: "int", typeName, value };
      }

      if (nativeSubsetEnabled && expr.type === "sizeof") {
        let bytes = expr.builtinBytes;
        if (!bytes && expr.operand?.type === "identifier") {
          const object = lookupObject(expr.operand.name);
          if (object && (!isLargeStructTypeName(object.typeName) || isDefinedStructType(object.typeName))) {
            const count = object.kind === "array" ? arrayShapeProduct(object.arrayShape) : 1;
            bytes = object.kind === "array_ref" ? 4 : count * storageBytes(object.typeName);
          }
        }
        if (bytes) return { ok: true, kind: "int", typeName: "unsigned int", value: bytes };
      }

      if (nativeSubsetEnabled && expr.type === "ternary") {
        const condition = evaluateStaticExpression(expr.condition, ownerNode, evaluated, lookupObject);
        const takeTrue = condition.value !== 0;
        const yes = evaluateStaticExpression(expr.whenTrue, ownerNode, evaluated && takeTrue, lookupObject);
        const no = evaluateStaticExpression(expr.whenFalse, ownerNode, evaluated && !takeTrue, lookupObject);
        if (condition.ok && yes.ok && no.ok && condition.kind === "int" && yes.kind === "int" && no.kind === "int"
          && isArithmeticOperand(yes.typeName) && isArithmeticOperand(no.typeName)) {
          return { ok: true, kind: "int", typeName: usualIntegerType(yes.typeName, no.typeName), value: takeTrue ? yes.value : no.value };
        }
        diagnostics.push(createDiagnostic("Global conditional initializer requires integer constant operands.", expr, "semantic"));
        return { ok: false, kind: "int", typeName: "int", value: 0 };
      }

      if (expr.type === "null_literal") {
        return { ok: true, kind: "int", typeName: "null", value: 0 };
      }

      if (expr.type === "string_literal") {
        return { ok: true, kind: "string", typeName: "string", value: String(expr.value || "") };
      }

      if (expr.type === "identifier") {
        const constantInfo = lookupObject(expr.name)?.staticConstant;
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
        const inner = evaluateStaticExpression(expr.expression, ownerNode, evaluated, lookupObject);
        if (!inner.ok) return inner;
        const targetType = resolveAliasType(expr.targetType || "int");
        if (targetType === "string") {
          if (inner.kind !== "string") {
            diagnostics.push(createDiagnostic("Only string expressions can be cast to string.", expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
          }
          return { ok: true, kind: "string", typeName: "string", value: String(inner.value || "") };
        }
        if (inner.kind === "float") {
          if (isFloatType(targetType)) {
            const buf = new ArrayBuffer(8);
            const view = new DataView(buf);
            if (targetType === "float") {
              view.setFloat32(0, inner.value, true);
              return { ok: true, kind: "float", typeName: "float", value: inner.value, lowWord: view.getInt32(0, true), highWord: 0 };
            }
            view.setFloat64(0, inner.value, true);
            return { ok: true, kind: "float", typeName: "double", value: inner.value, lowWord: view.getInt32(0, true), highWord: view.getInt32(4, true) };
          }
          return { ok: true, kind: "int", typeName: targetType, value: normalizeNativeInteger(Math.trunc(inner.value), targetType) };
        }
        if (inner.kind !== "int") {
          diagnostics.push(createDiagnostic(translateText("Cannot cast string expression to '{targetType}'.", { targetType }), expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        if (c99SubsetEnabled && isFloatType(targetType)) {
          const buf = new ArrayBuffer(8);
          const view = new DataView(buf);
          if (targetType === "float") {
            view.setFloat32(0, inner.value, true);
            return { ok: true, kind: "float", typeName: "float", value: inner.value, lowWord: view.getInt32(0, true), highWord: 0 };
          }
          view.setFloat64(0, inner.value, true);
          return { ok: true, kind: "float", typeName: "double", value: inner.value, lowWord: view.getInt32(0, true), highWord: view.getInt32(4, true) };
        }
        return { ok: true, kind: "int", typeName: targetType, value: normalizeNativeInteger(inner.value, targetType) };
      }

      if (expr.type === "unary") {
        const inner = evaluateStaticExpression(expr.argument, ownerNode, evaluated, lookupObject);
        if (!inner.ok) return inner;
        if (inner.kind === "wide") {
          const val = (BigInt.asUintN(32, BigInt(inner.highWord)) << 32n) | BigInt.asUintN(32, BigInt(inner.lowWord));
          let nextVal = val;
          if (expr.operator === "-") nextVal = BigInt.asUintN(64, -val);
          else if (expr.operator === "~") nextVal = BigInt.asUintN(64, ~val);
          else if (expr.operator !== "+") {
            diagnostics.push(createDiagnostic(translateText("Unary '{operator}' is not valid for 64-bit constant expression.", { operator: expr.operator }), expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
          }
          const lo = Number(BigInt.asIntN(32, nextVal));
          const hi = Number(BigInt.asIntN(32, nextVal >> 32n));
          return { ok: true, kind: "wide", typeName: inner.typeName, value: lo, lowWord: lo, highWord: hi };
        }
        if (inner.kind === "float" && (expr.operator === "-" || expr.operator === "+")) {
          const value = expr.operator === "-" ? -inner.value : inner.value;
          const buf = new ArrayBuffer(8);
          const view = new DataView(buf);
          if (inner.typeName === "float") {
            view.setFloat32(0, value, true);
            return { ok: true, kind: "float", typeName: "float", value, lowWord: view.getInt32(0, true), highWord: 0 };
          }
          view.setFloat64(0, value, true);
          return { ok: true, kind: "float", typeName: "double", value, lowWord: view.getInt32(0, true), highWord: view.getInt32(4, true) };
        }
        if (inner.kind !== "int") {
          diagnostics.push(createDiagnostic(translateText("Unary '{operator}' is not valid for string constant expression.", { operator: expr.operator }), expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        const typeName = promotedIntegerType(inner.typeName);
        if (nativeSubsetEnabled && evaluated && expr.operator === "-" && !typeName.startsWith("unsigned")
          && (inner.value | 0) === -0x80000000) {
          diagnostics.push(createDiagnostic("Arithmetic overflow", expr, "semantic"));
          return { ok: false, kind: "int", typeName, value: 0 };
        }
        switch (expr.operator) {
          case "+":
            return { ok: true, kind: "int", typeName, value: inner.value | 0 };
          case "-":
            return { ok: true, kind: "int", typeName, value: (-(inner.value | 0)) | 0 };
          case "~":
            return { ok: true, kind: "int", typeName, value: (~(inner.value | 0)) | 0 };
          case "!":
            return { ok: true, kind: "int", typeName: "bool", value: (inner.value | 0) === 0 ? 1 : 0 };
          default:
            diagnostics.push(createDiagnostic(translateText("Unsupported unary operator '{operator}' in global initializer.", { operator: expr.operator }), expr, "semantic"));
            return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
      }

      if (expr.type === "binary") {
        const left = evaluateStaticExpression(expr.left, ownerNode, evaluated, lookupObject);
        let lv = left.value | 0;
        const skipsRight = left.ok && left.kind === "int"
          && ((expr.operator === "&&" && lv === 0) || (expr.operator === "||" && lv !== 0));
        // A short-circuited operand still has to be a valid constant expression.
        const right = evaluateStaticExpression(expr.right, ownerNode, evaluated && !skipsRight, lookupObject);
        if (!left.ok || !right.ok) return { ok: false, kind: "int", typeName: "int", value: 0 };
        if (left.kind !== "int" || right.kind !== "int") {
          diagnostics.push(createDiagnostic("Global initializer binary expression requires integer operands.", expr, "semantic"));
          return { ok: false, kind: "int", typeName: "int", value: 0 };
        }
        const typeName = integerOperationType(expr.operator, left.typeName, right.typeName);
        const unsigned = typeName.startsWith("unsigned");
        if (unsigned) lv = lv >>> 0;
        const rv = unsigned ? right.value >>> 0 : right.value | 0;
        const checkedSigned = nativeSubsetEnabled && evaluated && !unsigned;
        function arithmeticWord(value) {
          if (checkedSigned && !(value >= -0x80000000 && value <= 0x7fffffff)) {
            diagnostics.push(createDiagnostic("Arithmetic overflow", expr, "semantic"));
            return { ok: false, kind: "int", typeName, value: 0 };
          }
          return { ok: true, kind: "int", typeName, value: value | 0 };
        }
        if (nativeSubsetEnabled && evaluated && (expr.operator === "<<" || expr.operator === ">>") && (rv < 0 || rv >= 32)) {
          diagnostics.push(createDiagnostic("Invalid shift count in global initializer.", expr, "semantic"));
          return { ok: false, kind: "int", typeName, value: 0 };
        }
        switch (expr.operator) {
          case "+": return arithmeticWord(lv + rv);
          case "-": return arithmeticWord(lv - rv);
          case "*": return arithmeticWord(checkedSigned ? lv * rv : Math.imul(lv, rv));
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
            return { ok: true, kind: "int", typeName, value: value | 0 };
          }
          case "&": return { ok: true, kind: "int", typeName, value: (lv & rv) | 0 };
          case "|": return { ok: true, kind: "int", typeName, value: (lv | rv) | 0 };
          case "^": return { ok: true, kind: "int", typeName, value: (lv ^ rv) | 0 };
          case "<<": return arithmeticWord(checkedSigned ? (lv < 0 ? NaN : lv * 2 ** rv) : lv << rv);
          case ">>": return { ok: true, kind: "int", typeName, value: unsigned ? (lv >>> rv) | 0 : lv >> rv };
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

    function checkFunctionDefinition(signature, node) {
      if (!signature.defined) {
        diagnostics.push(createDiagnostic(
          translateText("Missing definition for declared function '{name}'.", { name: signature.name }),
          node, "semantic", { code: "MC_FUNCTION_NOT_DEFINED" }
        ));
      }
    }

    function bindFunctionDesignator(node, signature, evaluated) {
      if (evaluated) {
        checkFunctionDefinition(signature, node);
        // An indirect call has no argument word for a webMARS array's hidden bound.
        if (signature.paramKinds.includes("array")) {
          diagnostics.push(createDiagnostic("A callback target with an array parameter must use an explicit pointer parameter instead.", node, "semantic"));
        }
      }
      node.symbolKind = "function";
      node.functionLabel = node.name;
      node.inferredType = functionPointerTypeName(signature.returnType, signature.paramTypes, signature.variadic);
      return node.inferredType;
    }

    // Apply the declared conversion before a constant is stored or reused.
    function evaluateGlobalInitializer(expr, owner, targetType, lookupObject = lookupGlobal) {
      if (nativeSubsetEnabled && isObjectPointerTypeName(targetType)) {
        const addressOf = expr?.type === "unary" && expr.operator === "&";
        const target = addressOf ? expr.argument : expr;
        const object = target?.type === "identifier" && lookupObject(target.name);
        if (object?.storage === "global" && (addressOf || object.kind === "array")) {
          if (object.externalOnly) diagnostics.push(createDiagnostic(`External object '${target.name}' has no definition in this program.`, target, "semantic"));
          if (object.isConst && !(owner.isConst && resolveAliasType(owner.valueType) === targetType)) {
            const message = object.kind === "array" ? "Cannot convert a const array to an unqualified pointer."
              : "Cannot convert a const object to an unqualified pointer.";
            diagnostics.push(createDiagnostic(message, expr, "semantic"));
          }
          let typeName = pointerTypeName(object.typeName, 1);
          if (object.kind === "array") {
            expr.boundLength = addressOf ? 1 : object.arrayShape[0];
            typeName = arrayPointerTypeName(object.typeName, addressOf ? object.arrayShape : object.arrayShape.slice(1));
          }
          return { ok: true, kind: "address", typeName, value: object.globalLabel };
        }
      }
      if (nativeSubsetEnabled && isFunctionPointerTypeName(targetType)) {
        const target = expr?.type === "unary" && expr.operator === "&" ? expr.argument : expr;
        const signature = target?.type === "identifier" && !lookupObject(target.name)
          ? signatureTable.get(target.name) : null;
        if (signature && !signature.intrinsic) {
          // C99 6.6p9: a function designator or its address is an address constant.
          const typeName = bindFunctionDesignator(target, signature, true);
          return { ok: true, kind: "function", typeName, value: target.functionLabel };
        }
      }
      const result = evaluateStaticExpression(expr, owner, true, lookupObject);
      if (nativeSubsetEnabled && result.ok && (isNumericType(targetType) || targetType === "bool")
        && (isNumericType(result.typeName) || result.typeName === "bool")) {
        return { ...result, typeName: targetType, value: normalizeNativeInteger(result.value, targetType) };
      }
      return result;
    }

    function convertNativeScalar(expr, targetType, sourceType) {
      const target = resolveAliasType(targetType), source = resolveAliasType(sourceType);
      const bytes = nativeIntegerBytes(target);
      if (!nativeSubsetEnabled || source === target || (target !== "bool" && bytes !== 1 && bytes !== 2
        && bytes !== 8 && nativeIntegerBytes(source) !== 8)
        || (!isNumericType(source) && source !== "bool")) return expr;
      return { type: "cast", targetType: target, inferredType: target, expression: expr, line: expr.line, column: expr.column };
    }

    // C99 6.9.2: tentative definitions in one translation unit share storage.
    const objectDefinitions = new Map();
    if (nativeSubsetEnabled) {
      for (const decl of globals) {
        const previous = objectDefinitions.get(decl.name);
        const externalOnly = decl.storageClass === "extern" && !decl.initializer;
        decl.externalOnly = externalOnly;
        if (!previous) {
          objectDefinitions.set(decl.name, decl);
          continue;
        }
        const sameType = resolveAliasType(previous.valueType) === resolveAliasType(decl.valueType)
          && previous.isConst === decl.isConst && previous.isVolatile === decl.isVolatile
          && previous.declarationKind === decl.declarationKind
          && (decl.declarationKind !== "array" || (arrayParameterShapesCompatible(previous.arrayShape, decl.arrayShape)
            && (!previous.arrayShape[0] || !decl.arrayShape[0] || previous.arrayShape[0] === decl.arrayShape[0])));
        const internal = previous.storageClass === "static";
        if (!sameType || (decl.storageClass !== "extern" && (decl.storageClass === "static") !== internal)) {
          diagnostics.push(createDiagnostic(`Conflicting declarations of '${decl.name}'.`, decl, "semantic"));
        } else if (previous.initializer && decl.initializer) {
          diagnostics.push(createDiagnostic(translateText("Duplicate global symbol '{name}'.", { name: decl.name }), decl, "semantic"));
        } else if (decl.initializer || (previous.externalOnly && !externalOnly)) {
          if (internal) decl.storageClass = "static";
          objectDefinitions.set(decl.name, decl);
        } else if (decl.declarationKind === "array" && !previous.arrayShape[0] && decl.arrayShape[0]) {
          previous.arrayShape = [...decl.arrayShape];
        }
      }
    }
    const declarations = nativeSubsetEnabled ? globals.filter((decl) => objectDefinitions.get(decl.name) === decl) : globals;
    const blockStatics = [];
    let nextStaticLabel = 0;
    function bindStaticObject(globalDecl, scope = globalTable, lookupObject = lookupGlobal) {
      if (!globalDecl || typeof globalDecl !== "object") return;
      const declarationType = normalizeTypeName(globalDecl.valueType || "int");
      const isArray = globalDecl.declarationKind === "array";
      const resolvedDeclType = resolveAliasType(declarationType);
      const nativeRecord = nativeSubsetEnabled && isLargeStructTypeName(resolvedDeclType);
      if (!c99SubsetEnabled && nativeIntegerBytes(resolvedDeclType) === 8) {
        diagnostics.push(createDiagnostic("64-bit integers with static storage are not supported yet.", globalDecl, "semantic"));
      }
      const elementWordSize = Math.max(1, typeWordSize(resolvedDeclType));
      const normalizedShape = isArray
        ? normalizeArrayShape(globalDecl.arrayShape, [Math.max(1, globalDecl.arrayLength | 0)])
        : [];
      const byteArrayStorage = isNativeByteArray(resolvedDeclType, globalDecl.declarationKind, normalizedShape);
      const elementCount = Math.max(1, arrayShapeProduct(normalizedShape));
      const objectBytes = elementCount * storageBytes(resolvedDeclType);
      if (objectBytes > MAX_O32_BYTES) {
        diagnostics.push(createDiagnostic("Array exceeds the supported o32 object size.", globalDecl, "semantic"));
        return;
      }
      const arraySlotCount = Math.ceil(objectBytes / 4);
      const isAggregate = isArray || (!isArray && arraySlotCount > 1 && !isDoubleType(resolvedDeclType) && !(c99SubsetEnabled && nativeIntegerBytes(resolvedDeclType) === 8));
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
      if (nativeRecord && !isDefinedStructType(resolvedDeclType)) {
        diagnostics.push(createDiagnostic(`Object '${globalDecl.name}' requires complete type '${resolvedDeclType}'.`, globalDecl, "semantic"));
      } else if (!nativeSubsetEnabled && !isArray && isLargeStructTypeName(resolvedDeclType)) {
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
      if (scope === globalTable && signatureTable.has(globalDecl.name)) {
        diagnostics.push(createDiagnostic(translateText("Global '{name}' conflicts with an existing function/intrinsic name.", { name: globalDecl.name }), globalDecl, "semantic"));
      }
      if (scope.has(globalDecl.name)) {
        const message = scope === globalTable ? "Duplicate global symbol '{name}'." : "Duplicate local symbol '{name}' in an overlapping scope.";
        diagnostics.push(createDiagnostic(translateText(message, { name: globalDecl.name }), globalDecl, "semantic"));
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
        globalLabel: globalDecl.globalLabel || globalDecl.name,
        externalOnly: globalDecl.externalOnly === true,
        isConst: globalDecl.isConst === true,
        boundLength: byteArrayStorage ? (normalizedShape[0] | 0) : 0,
        byteArrayStorage
      };
      scope.set(globalDecl.name, info);
      if (nativeRecord && isDefinedStructType(resolvedDeclType)) {
        const init = globalDecl.initializer;
        globalDecl.staticRecord = true;
        const bindLeaf = (type, expression, offsetBytes) => {
          const value = expression ? evaluateGlobalInitializer(expression, globalDecl, type, lookupObject)
            : { ok: true, kind: "string", typeName: "string", value: "" };
          if (!value.ok) return [];
          if (!typeCompatibleProfile(type, resolveAliasType(value.typeName), expression)) {
            diagnostics.push(createDiagnostic(`Cannot initialize '${type}' with '${value.typeName}'.`, expression, "semantic"));
            return [];
          }
          return [{ offsetBytes, sizeBytes: storageBytes(type), value }];
        };
        if (init && init.type !== "array_initializer") {
          diagnostics.push(createDiagnostic("Aggregate declarations require brace-based initializer lists.", init, "semantic"));
        } else if (init) {
          globalDecl._staticRecordEntries = isArray
            ? bindRecordArray(resolvedDeclType, init, 0, bindLeaf, normalizedShape, globalDecl.name)
            : bindRecordInitializer(resolvedDeclType, init, 0, bindLeaf);
        }
      } else if (isAggregate && globalDecl.initializer) {
        if (byteArrayStorage && globalDecl.initializer.type === "string_literal") {
          // C11 §6.7.9: the terminating NUL is written only if there is room.
          const byteLength = stringToByteList(globalDecl.initializer.value || "").length - 1;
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
          const { elements, used, overflow, designatorError, overridden = [] } = layoutArrayInitializer(globalDecl.initializer, normalizedShape);
          if (designatorError) diagnostics.push(createDiagnostic(designatorError.message, designatorError.node, "semantic"));
          const aggregateCapacity = elementCount * elementWordSize;
          if (overflow || used > aggregateCapacity) {
            diagnostics.push(createDiagnostic(translateText("Initializer has more elements than array '{name}' capacity.", { name: globalDecl.name }), globalDecl.initializer, "semantic"));
          }
          const bindStaticElement = (element) => {
            const evaluated = evaluateGlobalInitializer(element, globalDecl, resolvedDeclType, lookupObject);
            if (evaluated.ok) {
              const inferredType = evaluated.kind === "string" ? "string" : normalizeTypeName(evaluated.typeName || "int");
              if (!typeCompatibleProfile(resolvedDeclType, resolveAliasType(inferredType), element)) {
                diagnostics.push(createDiagnostic(
                  translateText("Array '{name}' element initializer type '{inferredType}' is incompatible with '{declarationType}'.", { name: globalDecl.name, inferredType, declarationType }),
                  element,
                  "semantic"
                ));
              }
            }
            return evaluated;
          };
          overridden.forEach(bindStaticElement);
          globalDecl._staticInitElements = elements.map(bindStaticElement);
        }
      } else if (globalDecl.initializer) {
        if (globalDecl.initializer.type === "array_initializer") {
          diagnostics.push(createDiagnostic("Brace initializer is only valid for aggregate declarations.", globalDecl, "semantic"));
        } else {
          const evaluated = evaluateGlobalInitializer(globalDecl.initializer, globalDecl, resolvedDeclType, lookupObject);
          if (evaluated.ok) {
            const inferredType = evaluated.kind === "string" ? "string" : normalizeTypeName(evaluated.typeName || "int");
            if (!typeCompatibleProfile(resolvedDeclType, resolveAliasType(inferredType), globalDecl.initializer)) {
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
      if (info.kind === "pointer") {
        trackPointer(info, null, globalDecl.initializer || null);
        globalDecl._pointerBinding = info;
      }
      if (info.isConst && !globalDecl.isVolatile && !info.externalOnly && !isArray && !nativeRecord) {
        info.staticConstant = globalDecl._staticInit || (resolvedDeclType === "string"
          ? { ok: true, kind: "string", typeName: "string", value: "" }
          : { ok: true, kind: "int", typeName: declarationType, value: 0 });
      }
      globalDecl.storage = "global";
      globalDecl.valueType = resolvedDeclType;
      globalDecl.symbolKind = info.kind;
      globalDecl.slotCount = info.slotCount;
      globalDecl.arrayShape = info.arrayShape;
      globalDecl.elementWordSize = info.elementWordSize;
      globalDecl.elementBytes = storageBytes(resolvedDeclType);
      globalDecl.globalLabel = info.globalLabel;
      globalDecl.byteArrayStorage = info.byteArrayStorage === true;
    }
    declarations.forEach(decl => bindStaticObject(decl));

    function bindDefaultStrings(type, count, base, bindLeaf, budget, explicit = []) {
      const entries = [];
      if (budget.unevaluated || budget.remaining < 0) return entries;
      const omittedCount = Math.max(0, count - explicit.reduce(total => total + 1, 0));
      const needed = omittedCount * stringDefaultCount(type, structTable);
      if (!needed) return entries;
      budget.remaining -= needed;
      if (budget.remaining < 0) {
        diagnostics.push(stringDefaultLimitDiagnostic(budget.owner, "semantic"));
        return entries;
      }
      const offsets = collectStringDefaultWordOffsets(type, structTable, resolveAliasType);
      const stride = storageBytes(type);
      for (let i = 0; i < count; i++) {
        if (explicit[i]) continue;
        for (const word of offsets) {
          entries.push(...bindLeaf("string", null, base + i * stride + word * 4));
        }
      }
      return entries;
    }

    // C99 6.7.8: a lone scalar literal (including {0}) can initialize the
    // first scalar inside nested aggregates when inner braces are omitted.
    function nestedInitializer(group, value, aggregate) {
      if (aggregate && group.elements?.length === 1 && group.elements[0] === value
        && value.type === "literal") {
        return { type: "array_initializer", elements: [value], line: value.line, column: value.column };
      }
      return value;
    }

    function bindRecordArray(type, value, offset, bindLeaf, shape, fieldName, budget = { owner: value, remaining: MAX_MATERIALIZED_STRING_DEFAULTS }) {
      const literal = value.type === "array_initializer" && value.elements.length === 1
        ? value.elements[0] : value;
      const capacity = arrayShapeProduct(shape);
      if (shape.length === 1 && nativeIntegerBytes(type) === 1 && literal.type === "string_literal") {
        const bytes = stringToByteList(literal.value);
        if (bytes.length - 1 > capacity) {
          diagnostics.push(createDiagnostic(translateText("String initializer is longer than array '{name}' capacity.", { name: fieldName }), literal, "semantic"));
          return [];
        }
        return bytes.slice(0, capacity).flatMap((byte, i) => bindLeaf(type,
          { type: "literal", literalType: "int", value: byte, line: literal.line, column: literal.column }, offset + i));
      }
      if (value.type !== "array_initializer") {
        diagnostics.push(createDiagnostic("Aggregate declarations require brace-based initializer lists.", value, "semantic"));
        return [];
      }
      const stride = storageBytes(type);
      const { elements, used, overflow, designatorError, overridden = [] } = layoutArrayInitializer(value, shape, isDefinedStructType(type));
      if (designatorError) diagnostics.push(createDiagnostic(designatorError.message, designatorError.node, "semantic"));
      if (overflow || used > capacity) {
        diagnostics.push(createDiagnostic(translateText("Initializer has more elements than array '{name}' capacity.", { name: fieldName }), value, "semantic"));
      }
      overridden.forEach(element => bindRecordInitializer(type, element, offset, bindLeaf, budget));
      return elements.flatMap((element, i) => bindRecordInitializer(type,
        nestedInitializer(value, element, isDefinedStructType(type)), offset + i * stride, bindLeaf, budget))
        .concat(bindDefaultStrings(type, capacity, offset, bindLeaf, budget, elements));
    }

    function bindRecordInitializer(typeName, initializer, offsetBytes, bindLeaf, budget = { owner: initializer, remaining: MAX_MATERIALIZED_STRING_DEFAULTS }) {
      if (initializer.type !== "array_initializer") return bindLeaf(typeName, initializer, offsetBytes);
      if (!isDefinedStructType(typeName)) {
        if (initializer.elements.length !== 1 || initializer.elements[0].type === "designated_initializer") {
          diagnostics.push(createDiagnostic("Expected a single expression to initialize a scalar member.", initializer, "semantic"));
          return [];
        }
        return bindRecordInitializer(typeName, initializer.elements[0], offsetBytes, bindLeaf, budget);
      }
      const aggregate = structTable.get(aggregateTagName(typeName));
      const fields = [...aggregate.fields.values()];
      const entries = new Map();
      let cursor = 0;
      for (const item of initializer.elements) {
        let value = item;
        if (item.type === "designated_initializer") {
          cursor = fields.findIndex(field => field.name === item.field);
          if (cursor < 0) {
            diagnostics.push(createDiagnostic(`Invalid field designator for '${typeName}'.`, item, "semantic"));
            continue;
          }
          value = item.expression;
        }
        const field = fields[cursor++];
        if (!field) {
          diagnostics.push(createDiagnostic(`Too many initializers for '${typeName}'.`, value, "semantic"));
          continue;
        }
        if (aggregate.isUnion) {
          entries.clear();
          cursor = fields.length;
        } else entries.delete(field.name);
        const offset = offsetBytes + field.offsetBytes;
        value = nestedInitializer(initializer, value, field.arrayShape?.length || isDefinedStructType(field.typeName));
        const initialized = field.arrayShape?.length
          ? bindRecordArray(field.typeName, value, offset, bindLeaf, field.arrayShape, field.name, budget)
          : bindRecordInitializer(field.typeName, value, offset, bindLeaf, budget);
        if (field.bitField) initialized.forEach(entry => { entry.bitField = field.bitField; });
        entries.set(field.name, initialized);
      }
      const defaults = aggregate.isUnion ? (entries.size ? [] : fields.slice(0, 1)) : fields;
      for (const field of defaults) {
        if (entries.has(field.name)) continue;
        entries.set(field.name, bindDefaultStrings(field.typeName, arrayShapeProduct(field.arrayShape),
          offsetBytes + field.offsetBytes, bindLeaf, budget));
      }
      return [...entries.values()].flat();
    }

    function bindFunction(fn) {
      const scopeStack = [];
      let nextSlot = 0;
      let unevaluatedOperandDepth = 0;
      const contractOldCaptures = [];

      const pushScope = () => scopeStack.push(new Map());
      const popScope = () => scopeStack.pop();
      const currentScope = () => scopeStack[scopeStack.length - 1];

      const declare = (name, node, slotCount = 1, kind = "scalar", typeName = "int", isConst = false, arrayShape = null) => {
        const firstScope = nativeSubsetEnabled ? scopeStack.length - 1 : 0;
        for (let i = scopeStack.length - 1; i >= firstScope; i -= 1) {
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
        if (nativeIntegerBytes(resolvedType) === 8 && kind !== "array_ref") {
          fn.hasWideObjects = true;
          if (nextSlot % 2) nextSlot += 1;
        }
        if (isDoubleType(resolvedType) && kind !== "array_ref") {
          fn.hasWideObjects = true;
          if (nextSlot % 2) nextSlot += 1;
        }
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
        if (!unevaluatedOperandDepth) nextSlot += normalizedSlotCount;
        if (node.type !== "array_literal") scope.set(name, info);
        return info;
      };

      const lookup = (name, node) => {
        for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
          if (scopeStack[i].has(name)) return scopeStack[i].get(name);
        }
        const symbol = globalTable.get(name);
        if (symbol?.externalOnly && node && !unevaluatedOperandDepth) {
          diagnostics.push(createDiagnostic(`External object '${name}' has no definition in this program.`, node, "semantic"));
        }
        return symbol || null;
      };

      const resolve = (name, node) => {
        const symbol = lookup(name, node);
        if (symbol) return symbol;
        diagnostics.push(createDiagnostic(translateText("Unknown identifier '{name}'.", { name }), node, "semantic"));
        return null;
      };

      const registerContractOldCapture = (callExpr, capturedExpr, valueType) => {
        const capture = {
          index: contractOldCaptures.length,
          expr: capturedExpr,
          valueType: normalizeTypeName(valueType || "int"),
          record: abiRecord(resolveAliasType(valueType)),
          slot: null
        };
        contractOldCaptures.push(capture);
        callExpr.contractOldCapture = capture;
        return capture;
      };

      function bindLocalRecordLeaf(typeName, initializer, offsetBytes) {
        if (!initializer) return [{ offsetBytes, sizeBytes: 4, defaultString: true }];
        const actual = bindExpr(initializer, { allowArrayDecay: true });
        if (!typeCompatibleProfile(typeName, actual, initializer)) {
          diagnostics.push(createDiagnostic(`Cannot initialize '${typeName}' with '${actual}'.`, initializer, "semantic"));
          return [];
        }
        return [{ offsetBytes, sizeBytes: storageBytes(typeName), expression: convertNativeScalar(initializer, typeName, actual),
          copyAlignment: isLargeStructTypeName(typeName) ? structTable.get(aggregateTagName(typeName))?.alignBytes : 0 }];
      }

      function bindExpr(expr, exprOptions = {}) {
        if (!expr || typeof expr !== "object") return "int";
        if (expr.type === "va_start" || expr.type === "va_arg" || expr.type === "va_copy" || expr.type === "va_end") {
          const list = expr.list;
          const listType = bindExpr(list, { allowArrayReference: true });
          const lvalue = list?.type === "identifier" || list?.type === "index" || list?.type === "member"
            || (list?.type === "unary" && list.operator === "*");
          if (listType !== "int*" || !lvalue || list.isConst || list.baseIsConst || list.nonLvalue
            || list.symbolKind === "array" || list.symbolKind === "array_ref") {
            diagnostics.push(createDiagnostic(`${expr.type} requires a modifiable va_list.`, list || expr, "semantic"));
          }
          if (list?._pointerBinding) list._pointerBinding.pointerAddressTaken = true;
          expr.inferredType = "void";
          if (expr.type === "va_start") {
            const last = fn.params[fn.params.length - 1];
            bindExpr(expr.last, { allowArrayReference: true });
            if (!fn.isVariadic || !last || expr.last.type !== "identifier" || expr.last.slot !== last.slot) {
              diagnostics.push(createDiagnostic("va_start requires the final named parameter of the enclosing variadic function.", expr, "semantic"));
            } else if (last.wasArrayParameter || (isArithmeticOperand(last.valueType) && promotedIntegerType(last.valueType) !== last.valueType)) {
              diagnostics.push(createDiagnostic("The final parameter used by va_start must be compatible with its default argument promotion.", expr.last, "semantic"));
            }
          } else if (expr.type === "va_copy") {
            if (bindExpr(expr.source, { allowArrayReference: true }) !== "int*"
              || expr.source.symbolKind === "array" || expr.source.symbolKind === "array_ref") {
              diagnostics.push(createDiagnostic("va_copy requires a va_list source.", expr.source, "semantic"));
            }
          } else if (expr.type === "va_arg") {
            const type = resolveAliasType(expr.valueType);
            const record = abiRecord(type);
            if (record) {
              expr.recordBytes = record.sizeBytes;
              expr.nonLvalue = true;
            } else if (!(nativeIntegerBytes(type) === 4 || isPointerTypeName(type) || isFunctionPointerTypeName(type) || type === "string"
              || (c99SubsetEnabled && (nativeIntegerBytes(type) === 8 || isDoubleType(type))))) {
              diagnostics.push(createDiagnostic(`va_arg requires a promoted word-sized integer or pointer type, got '${type}'.`, expr, "semantic"));
            }
            expr.inferredType = type;
          }
          return expr.inferredType;
        }
        if (expr.type === "array_literal") {
          // One unnamed object per occurrence in the enclosing activation. Its
          // initializer runs each time control evaluates this expression.
          if (!Number.isFinite(expr.slot)) bindStmt(expr);
          expr.baseIsConst = expr.isConst;
          expr.asArrayReference = true;
          expr.boundLength = expr.arrayShape[0];
          expr.inferredType = expr.valueType;
          if (!exprOptions.allowArrayReference) {
            if (expr.isConst) diagnostics.push(createDiagnostic("Cannot convert a const array to an unqualified pointer.", expr, "semantic"));
            expr.inferredType = arrayPointerTypeName(expr.valueType, expr.arrayShape.slice(1));
          }
          return expr.inferredType;
        }
        if (expr.type === "float_literal") {
          expr.inferredType = expr.floatType === "float" ? "float" : "double";
          return expr.inferredType;
        }
        if (expr.type === "scalar_literal") {
          const type = resolveAliasType(expr.valueType);
          const words = nativeIntegerBytes(type) === 8 ? 2 : 1;
          if (words === 2) fn.hasWideObjects = true;
          if (!unevaluatedOperandDepth && !Number.isFinite(expr.slot)) {
            if (words === 2 && nextSlot % 2) nextSlot += 1;
            expr.slot = nextSlot;
            expr.slotCount = words;
            nextSlot += words;
          }
          bindExpr(expr.initializer);
          expr.memoryAccessBytes = storageBytes(type);
          expr.inferredType = type;
          return type;
        }
        if (expr.type === "struct_literal") {
          const type = resolveAliasType(expr.valueType);
          if (!isDefinedStructType(type)) {
            diagnostics.push(createDiagnostic(`Compound literal requires a complete type, got '${type}'.`, expr, "semantic"));
          } else if (unevaluatedOperandDepth) {
            bindRecordInitializer(type, expr.initializer, 0, bindLocalRecordLeaf, { unevaluated: true });
          } else if (!Number.isFinite(expr.slot)) {
            expr.slot = nextSlot;
            expr.slotCount = typeWordSize(type);
            nextSlot += expr.slotCount;
            expr._structInit = bindRecordInitializer(type, expr.initializer, 0, bindLocalRecordLeaf);
          }
          expr.inferredType = type;
          return type;
        }
        if (expr.type === "identifier") {
          const symbol = lookup(expr.name, expr);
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
            expr.memoryAccessBytes = storageBytes(symbol.typeName);
            expr.inferredType = symbol.typeName;
            expr.structAddress = nativeSubsetEnabled && symbol.kind === "struct";
            if (symbol.pointerValues) expr._pointerBinding = symbol;
            if (Number.isFinite(symbol.boundLength) && (symbol.boundLength | 0) > 0) {
              expr.boundLength = symbol.boundLength | 0;
            }
            if (Number.isFinite(symbol.boundSlot)) {
              expr.boundSlot = symbol.boundSlot | 0;
            }
            const isArrayLike = symbol.kind === "array" || symbol.kind === "array_ref";
            if (isArrayLike && nativeSubsetEnabled && exprOptions.allowArrayReference !== true) {
              if (symbol.isConst && !exprOptions.constPointerTarget) {
                diagnostics.push(createDiagnostic("Cannot convert a const array to an unqualified pointer.", expr, "semantic"));
              }
              expr.asArrayReference = true;
              if (expr.arrayShape[0] > 0 && !Number.isFinite(expr.boundSlot)) expr.boundLength = expr.arrayShape[0];
              expr.inferredType = arrayPointerTypeName(symbol.typeName, expr.arrayShape.slice(1));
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
            return bindFunctionDesignator(expr, functionSignature, !unevaluatedOperandDepth);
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
          const pointedArray = pointerTarget && fixedArrayType(pointerElementType);
          if (!pointerTarget && !arrayTarget && expr.target?.type !== "identifier" && expr.target?.type !== "index") {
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
          const nextShape = pointerTarget ? (pointedArray?.shape || []) : targetShape.slice(1);
          const indexStrideBytes = pointerTarget
            ? pointerElementAccessBytes(targetResolvedType)
            : (arrayShapeProduct(targetShape, 1) || 1) * storageBytes(targetResolvedType);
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
              const vlaSym = lookup(expr.target.name, null);
              if (vlaSym?.vlaStrideSlots?.length > 0) {
                expr.vlaStrideSlots = vlaSym.vlaStrideSlots;
                expr.vlaNextStrideSlots = vlaSym.vlaStrideSlots.slice(1);
                expr.vlaElementBytes = vlaSym.vlaElementBytes;
                expr.vlaElementType = vlaSym.vlaElementType;
                expr.asArrayReference = true;
                expr.symbolKind = "pointer";
                expr.inferredType = pointerTypeName(vlaSym.vlaElementType, 1);
                return expr.inferredType;
              }
            } else if (expr.target.storage === "global") {
              expr.baseStorage = "global";
              expr.baseLabel = expr.target.globalLabel;
            } else {
              expr.baseStorage = "local";
              expr.baseSlot = expr.target.slot;
            }
          } else if (expr.target?.type === "index" && Array.isArray(expr.target.vlaNextStrideSlots) && expr.target.vlaNextStrideSlots.length > 0) {
            expr.baseStorage = "computed_pointer";
            expr.vlaStrideSlots = expr.target.vlaNextStrideSlots;
            expr.vlaNextStrideSlots = expr.target.vlaNextStrideSlots.slice(1);
            expr.vlaElementBytes = expr.target.vlaElementBytes;
            expr.vlaElementType = expr.target.vlaElementType;
            expr.asArrayReference = true;
            expr.symbolKind = "pointer";
            expr.inferredType = pointerTypeName(expr.target.vlaElementType, 1);
            return expr.inferredType;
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
          if (nativeSubsetEnabled && !pointerTarget) expr.isConst = expr.baseIsConst;
          expr.elementWordSize = elementWordSize;
          expr.arrayShape = nextShape;
          expr.remainingShape = nextShape;
          expr.byteArrayStorage = expr.target?.byteArrayStorage === true && nextShape.length === 0;
          if (!isNumericType(indexType) && !isBooleanType(indexType)) {
            diagnostics.push(createDiagnostic("Array index must be an integer-compatible expression.", expr.index || expr, "semantic"));
          }
          if (nextShape.length > 0) {
            expr.symbolKind = "array_ref";
            expr.asArrayReference = exprOptions.allowArrayReference === true;
            if (!expr.asArrayReference && nativeSubsetEnabled) {
              if (expr.baseIsConst) diagnostics.push(createDiagnostic("Cannot convert a const array to an unqualified pointer.", expr, "semantic"));
              expr.asArrayReference = true;
              expr.decayLength = nextShape[0];
            }
            if (!expr.asArrayReference) {
              diagnostics.push(createDiagnostic("Array slice requires additional index expression.", expr, "semantic"));
            }
          } else {
            expr.symbolKind = "scalar";
            expr.asArrayReference = false;
          }
          if (pointerTarget) {
            expr.inferredType = pointedArray
              ? (expr.decayLength ? arrayPointerTypeName(pointedArray.elementType, nextShape.slice(1)) : pointedArray.elementType)
              : pointerElementType;
            expr.memoryAccessBytes = pointerElementAccessBytes(targetResolvedType);
            expr.pointerIndex = true;
            expr.canLoadBoundFromHeader = nativeSubsetEnabled !== true;
            const pointerBound = Number.isFinite(expr.target?.boundLength) ? (expr.target.boundLength | 0) : 0;
            if (pointerBound > 0) expr.boundLength = pointerBound;
            if (Number.isFinite(expr.target?.boundSlot)) expr.boundSlot = expr.target.boundSlot | 0;
          } else {
            expr.inferredType = expr.decayLength
              ? arrayPointerTypeName(targetType, nextShape.slice(1))
              : normalizeTypeName(targetType || expr.target.inferredType || "int");
            expr.memoryAccessBytes = storageBytes(targetResolvedType);
            const bound = Number.isFinite(targetShape[0]) ? (targetShape[0] | 0) : 0;
            const skipVlaParamBound = c99SubsetEnabled && expr.target?.type === "identifier" && lookup(expr.target.name, null)?.isVlaParam === true;
            if (bound > 0 && !skipVlaParamBound) expr.boundLength = bound;
            if (!bound && !skipVlaParamBound && Number.isFinite(expr.target?.boundSlot)) expr.boundSlot = expr.target.boundSlot | 0;
          }
          expr.structAddress = nativeSubsetEnabled && !nextShape.length && isLargeStructTypeName(expr.inferredType);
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
          let elementCount = expr.typeShape ? arrayShapeProduct(expr.typeShape) : 1;
          if (!measuredType && expr.operand) {
            unevaluatedOperandDepth += 1;
            measuredType = bindExpr(expr.operand, { allowArrayReference: true });
            unevaluatedOperandDepth -= 1;
            if (expr.operand.bitField) diagnostics.push(createDiagnostic("sizeof cannot be applied to a bit-field.", expr, "semantic"));
            const shape = normalizeArrayShape(expr.operand.arrayShape, []);
            if (expr.operand.type === "identifier" && expr.operand.symbolKind === "array_ref") {
              // An array parameter is adjusted to a pointer in its declaration.
              measuredType = pointerTypeName(measuredType, 1);
            } else if (expr.operand.type === "identifier") {
              const vlaSymbol = lookup(expr.operand.name, null);
              if (vlaSymbol?.isVla) {
                expr.vlaLengthSlot = vlaSymbol.vlaLengthSlot;
                expr.vlaElementBytes = vlaSymbol.vlaElementBytes;
                expr.sizeofBytes = vlaSymbol.vlaElementBytes;
                expr.inferredType = "unsigned int";
                return expr.inferredType;
              }
            }
            if (!expr.vlaLengthSlot && shape.length) {
              if (shape[0] === 0 && expr.operand.symbolKind === "array") {
                diagnostics.push(createDiagnostic("sizeof requires a complete array type.", expr, "semantic"));
              }
              elementCount = shape.reduce((total, dimension) => (
                total * (Number.isFinite(dimension) && dimension > 0 ? (dimension | 0) : 1)
              ), 1);
            }
          }
          const resolvedMeasured = resolveAliasType(measuredType || "int");
          if (nativeSubsetEnabled && isLargeStructTypeName(resolvedMeasured) && !isDefinedStructType(resolvedMeasured)) {
            diagnostics.push(createDiagnostic("sizeof requires a complete aggregate type.", expr, "semantic"));
          }
          const elementBytes = storageBytes(resolvedMeasured);
          expr.sizeofBytes = Math.max(1, elementBytes * Math.max(1, elementCount));
          expr.inferredType = nativeSubsetEnabled ? "unsigned int" : "int";
          return expr.inferredType;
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
          expr.storageByteSize = storageBytes(allocType);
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
          expr.storageByteSize = storageBytes(allocType);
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
          if (!isLargeStructTypeName(structType) || (nativeSubsetEnabled && expr.target.asArrayReference)) {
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
          expr.fieldOffsetBytes = fieldInfo.offsetBytes;
          expr.fieldWordSize = fieldInfo.wordSize | 0;
          if (nativeSubsetEnabled) {
            expr.isConst = fieldInfo.isConst || (!expr.viaPointer && expr.target.isConst === true);
            expr.nonLvalue = !expr.viaPointer && (expr.target.nonLvalue === true
              || ["assign", "comma", "ternary"].includes(expr.target.type));
          }
          expr.memoryAccessBytes = storageBytes(fieldInfo.typeName);
          expr.bitField = fieldInfo.bitField;
          expr.inferredType = fieldInfo.typeName;
          if (expr.bitField?.width < 32 && fieldInfo.typeName === "unsigned int") expr.inferredType = "int";
          if (nativeSubsetEnabled && fieldInfo.arrayShape?.length) {
            expr.symbolKind = "array";
            expr.arrayShape = fieldInfo.arrayShape;
            expr.elementWordSize = typeWordSize(fieldInfo.typeName);
            expr.boundLength = fieldInfo.flexibleArray ? 0 : fieldInfo.arrayShape[0];
            expr.flexibleArray = fieldInfo.flexibleArray === true;
            expr.baseIsConst = expr.isConst;
            expr.asArrayReference = true;
            if (!exprOptions.allowArrayReference) {
              if (expr.isConst) {
                diagnostics.push(createDiagnostic("Cannot convert a const array to an unqualified pointer.", expr, "semantic"));
              }
              expr.inferredType = arrayPointerTypeName(fieldInfo.typeName, fieldInfo.arrayShape.slice(1));
            }
            return expr.inferredType;
          }
          expr.structAddress = nativeSubsetEnabled && isLargeStructTypeName(fieldInfo.typeName);
          expr.symbolKind = isPointerTypeName(fieldInfo.typeName)
            ? "pointer"
            : (isStructTypeName(fieldInfo.typeName) ? "struct" : "scalar");
          return expr.inferredType;
        }
        if (expr.type === "unary") {
          const argType = bindExpr(expr.argument, { allowArrayReference: expr.operator === "&" });
          if (expr.operator === "&") {
            if (expr.argument?.bitField) diagnostics.push(createDiagnostic("Cannot take the address of a bit-field.", expr, "semantic"));
            if (nativeSubsetEnabled && expr.argument.asArrayReference) {
              if (expr.argument.isConst || expr.argument.baseIsConst) diagnostics.push(createDiagnostic("Cannot convert a const array to an unqualified pointer.", expr, "semantic"));
              const shape = expr.argument.arrayShape;
              const adjustedParameter = expr.argument.type === "identifier" && expr.argument.symbolKind === "array_ref";
              expr.inferredType = adjustedParameter ? pointerTypeName(arrayPointerTypeName(argType, shape.slice(1))) : arrayPointerTypeName(argType, shape);
              expr.symbolKind = "pointer";
              return expr.inferredType;
            }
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
              const elementType = argType;
              if (expr.argument.symbolKind === "array_ref") {
                diagnostics.push(createDiagnostic("Unary '&' requires a fully indexed array element.", expr, "semantic"));
              }
              expr.inferredType = pointerTypeName(elementType, 1);
              expr.symbolKind = "pointer";
              return expr.inferredType;
            } else if (expr.argument?.type === "member" || expr.argument?.type === "struct_literal" || expr.argument?.type === "scalar_literal") {
              const fieldType = argType;
              if (expr.argument.symbolKind === "array") diagnostics.push(createDiagnostic("Taking the address of a whole array requires a pointer-to-array type.", expr, "semantic"));
              if (expr.argument.nonLvalue) diagnostics.push(createDiagnostic("Unary '&' requires an lvalue expression.", expr, "semantic"));
              expr.inferredType = pointerTypeName(fieldType, 1);
              expr.symbolKind = "pointer";
              return expr.inferredType;
            } else if (expr.argument?.type === "unary" && expr.argument.operator === "*") {
              const pointerType = nativeSubsetEnabled ? expr.argument.argument.inferredType : argType;
              if (!isPointerTypeName(pointerType)) {
                diagnostics.push(createDiagnostic("Unary '&' requires an lvalue expression.", expr, "semantic"));
                expr.inferredType = "int";
                return "int";
              }
              expr.inferredType = pointerType;
              expr.symbolKind = "pointer";
              return pointerType;
            }
            diagnostics.push(createDiagnostic("Unary '&' requires an lvalue (identifier/index/member/*ptr).", expr, "semantic"));
            expr.inferredType = "int";
            return "int";
          }
          if (expr.operator === "-" || expr.operator === "+") {
            if (c99SubsetEnabled && isComplexTypeName(argType)) {
              const resolvedArg = resolveAliasType(argType);
              if (expr.operator === "+") {
                const inner = expr.argument;
                Object.keys(expr).forEach((k) => { delete expr[k]; });
                Object.assign(expr, inner);
                return resolvedArg;
              } else {
                const callee = resolvedArg === "struct __wm_cdouble" ? "__wm_cneg_d" : "__wm_cneg_f";
                const arg = expr.argument;
                const line = expr.line;
                const column = expr.column;
                Object.keys(expr).forEach((k) => { delete expr[k]; });
                Object.assign(expr, { type: "call", callee, args: [arg], line, column });
                return bindExpr(expr);
              }
            }
            if (!isArithmeticOperand(argType)) {
              diagnostics.push(createDiagnostic(translateText("Unary '{operator}' requires int or char expression.", { operator: expr.operator }), expr, "semantic"));
            }
            const resolvedArg = resolveAliasType(argType);
            expr.inferredType = (c99SubsetEnabled && isFloatType(resolvedArg))
              ? resolvedArg
              : (nativeSubsetEnabled ? promotedIntegerType(resolvedArg) : "int");
            return expr.inferredType;
          }
          if (expr.operator === "~") {
            if (!isArithmeticOperand(argType)) {
              diagnostics.push(createDiagnostic("Unary '~' requires int or char expression.", expr, "semantic"));
            }
            expr.inferredType = nativeSubsetEnabled ? promotedIntegerType(resolveAliasType(argType)) : "int";
            return expr.inferredType;
          }
          if (expr.operator === "!") {
            if (!isConditionType(argType) && !isNumericType(argType)) {
              diagnostics.push(createDiagnostic("Invalid operand type for logical negation.", expr, "semantic"));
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
            const array = nativeSubsetEnabled && fixedArrayType(expr.inferredType);
            if (array) {
              expr.symbolKind = "array_ref";
              expr.asArrayReference = true;
              expr.arrayShape = array.shape;
              expr.elementWordSize = typeWordSize(array.elementType);
              expr.boundLength = array.shape[0];
              expr.inferredType = exprOptions.allowArrayReference ? array.elementType : arrayPointerTypeName(array.elementType, array.shape.slice(1));
              return expr.inferredType;
            }
            expr.memoryAccessBytes = pointerElementAccessBytes(argType);
            expr.symbolKind = isLargeStructTypeName(expr.inferredType) ? "struct" : "scalar";
            expr.structAddress = nativeSubsetEnabled && expr.symbolKind === "struct";
            return expr.inferredType;
          }
          expr.inferredType = argType;
          return argType;
        }
        if (expr.type === "cast") {
          const targetType = resolveAliasType(expr.targetType || "int");
          const sourceType = bindExpr(expr.expression);
          if (c99SubsetEnabled && isComplexTypeName(targetType) && !isComplexTypeName(sourceType)
            && (isFloatType(sourceType) || isNumericType(sourceType) || sourceType === "bool")) {
            const wrapped = makeComplexCoerceNode(expr.expression, targetType, sourceType);
            Object.keys(expr).forEach((k) => { delete expr[k]; });
            Object.assign(expr, wrapped);
            return bindExpr(expr);
          }
          if (c99SubsetEnabled && isComplexTypeName(targetType) && isComplexTypeName(sourceType)) {
            if (targetType === sourceType) {
              const inner = expr.expression;
              Object.keys(expr).forEach((k) => { delete expr[k]; });
              Object.assign(expr, inner);
              return targetType;
            }
            const wrapped = makeComplexCoerceNode(expr.expression, targetType, sourceType);
            Object.keys(expr).forEach((k) => { delete expr[k]; });
            Object.assign(expr, wrapped);
            return bindExpr(expr);
          }
          if (c99SubsetEnabled && isComplexTypeName(sourceType) && (isFloatType(targetType) || isNumericType(targetType) || targetType === "bool")) {
            const reMember = {
              type: "member",
              target: expr.expression,
              field: "re",
              viaPointer: false,
              line: expr.line,
              column: expr.column
            };
            expr.expression = reMember;
            bindExpr(reMember);
            expr.targetType = targetType;
            expr.inferredType = targetType;
            return targetType;
          }
          if (nativeSubsetEnabled && (isLargeStructTypeName(targetType) || isLargeStructTypeName(sourceType))) {
            diagnostics.push(createDiagnostic("C casts require scalar types.", expr, "semantic"));
          } else if (targetType === "string") {
            if (!isStringType(sourceType)) {
              diagnostics.push(createDiagnostic("Only string expressions can be cast to string.", expr, "semantic"));
            }
          } else if (isStringType(sourceType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot cast string to '{targetType}'.", { targetType }), expr, "semantic"));
          } else if (targetType === "void*") {
            if (sourceType === "void*") {
              expr.voidPointerCast = null;
            } else if (!acceptsNullPointer(targetType, sourceType, expr.expression) && !isObjectPointerTypeName(sourceType)) {
              diagnostics.push(createDiagnostic("Cast to void* requires object pointer or NULL expression.", expr, "semantic"));
            } else if (isObjectPointerTypeName(sourceType) && exprOptions.skipVoidTagBoxing !== true && !c99SubsetEnabled) {
              expr.voidPointerCast = {
                mode: "box",
                tagType: resolveAliasType(sourceType),
                tagId: runtimeVoidTagId(resolveAliasType(sourceType))
              };
            }
          } else if (sourceType === "void*" && isObjectPointerTypeName(targetType) && !c99SubsetEnabled) {
            expr.voidPointerCast = {
              mode: "unwrap",
              tagType: resolveAliasType(targetType),
              tagId: runtimeVoidTagId(resolveAliasType(targetType))
            };
          } else if (sourceType === "void*" && isObjectPointerTypeName(targetType) && c99SubsetEnabled) {
            expr.voidPointerCast = null;
          } else if (sourceType === "void*" && !isObjectPointerTypeName(targetType)) {
            diagnostics.push(createDiagnostic(translateText("Cannot cast void* to '{targetType}'.", { targetType }), expr, "semantic"));
          }
          if (nativeSubsetEnabled) expr.targetType = targetType;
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
              expr.target.inferredType = targetType;
              expr.target.memoryAccessBytes = storageBytes(targetType);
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
            if (expr.target?.target?.isConst === true || expr.target.isConst) {
              diagnostics.push(createDiagnostic("Cannot assign through const struct target.", expr.target, "semantic"));
            } else if (expr.target.nonLvalue || expr.target.symbolKind === "array") {
              diagnostics.push(createDiagnostic("Assignment requires a modifiable struct member.", expr.target, "semantic"));
            }
          } else if (expr.target?.type === "struct_literal" || expr.target?.type === "scalar_literal") {
            targetType = bindExpr(expr.target);
            if (expr.target.isConst) diagnostics.push(createDiagnostic("Cannot assign to const compound literal.", expr.target, "semantic"));
          } else if (expr.target?.type === "unary" && expr.target.operator === "*") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
            if (expr.target.asArrayReference) diagnostics.push(createDiagnostic("Assignment requires a modifiable object.", expr.target, "semantic"));
          } else {
            diagnostics.push(createDiagnostic("Assignment target must be an lvalue (identifier/index/member/*ptr).", expr.target || expr, "semantic"));
          }
          const valueType = bindExpr(expr.value);
          if (targetSymbol?.pointerValues) {
            targetSymbol.pointerValues.push(assignmentOperator === "=" ? expr.value : undefined);
            expr.target._pointerBinding = targetSymbol;
          }
          if (nativeSubsetEnabled && isLargeStructTypeName(targetType)) {
            if (!isDefinedStructType(targetType)) {
              diagnostics.push(createDiagnostic("Cannot copy an incomplete struct.", expr, "semantic"));
            } else if (structTable.get(aggregateTagName(targetType))?.containsConstMember) {
              diagnostics.push(createDiagnostic("Cannot assign a struct containing a const member.", expr, "semantic"));
            } else if (assignmentOperator === "=") {
              expr.structCopyBytes = storageBytes(targetType);
              expr.structCopyAlignment = structTable.get(aggregateTagName(targetType)).alignBytes;
            }
          } else if (isLargeStructTypeName(targetType) && expr.target?.type === "identifier") {
            diagnostics.push(createDiagnostic(
              "Direct struct assignment is not supported; assign fields individually.",
              expr,
              "semantic"
            ));
          }
          if (assignmentOperator === "=") {
            if (c99SubsetEnabled && isComplexTypeName(targetType) && resolveAliasType(targetType) !== resolveAliasType(valueType)) {
              const wrapped = makeComplexCoerceNode(expr.value, targetType, valueType);
              if (wrapped !== expr.value) {
                expr.value = wrapped;
                bindExpr(expr.value);
              }
            }
            expr.value = convertNativeScalar(expr.value, targetType, valueType);
            if (!typeCompatibleProfile(targetType, valueType, expr.value)) {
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
              const isPtrAddSub = c99SubsetEnabled && (reducedOperator === "+" || reducedOperator === "-")
                && isPointerTypeName(resolveAliasType(targetType)) && isNumericType(resolveAliasType(valueType));
              if (isPtrAddSub) {
                expr.pointerArithmeticBytes = pointerElementAccessBytes(resolveAliasType(targetType));
                expr.unsignedOperation = false;
              } else {
                const compoundTargetOk = isArithmeticOperand(targetType);
                const compoundValueOk = isArithmeticOperand(valueType);
                const arithmeticType = integerOperationType(reducedOperator, resolveAliasType(targetType), resolveAliasType(valueType));
                expr.unsignedOperation = nativeSubsetEnabled && arithmeticType.startsWith("unsigned");
                if (!compoundTargetOk || !compoundValueOk) {
                  diagnostics.push(createDiagnostic(
                    translateText("Operator '{assignmentOperator}' requires int/char operands.", { assignmentOperator }),
                    expr,
                    "semantic"
                  ));
                }
              }
            }
          }
          expr.operator = assignmentOperator;
          expr.inferredType = targetType;
          expr.resultConversion = nativeSubsetEnabled ? resolveAliasType(targetType) : resolveAliasType(targetType) === "char" ? "char" : null;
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
              expr.target.inferredType = targetType;
              expr.target.memoryAccessBytes = storageBytes(targetType);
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
            if (expr.target.isConst || expr.target.nonLvalue || expr.target.symbolKind === "array") {
              diagnostics.push(createDiagnostic("Update requires a modifiable struct member.", expr.target, "semantic"));
            }
          } else if (expr.target?.type === "unary" && expr.target.operator === "*") {
            targetType = bindExpr(expr.target, { allowArrayReference: true });
            if (expr.target.asArrayReference) diagnostics.push(createDiagnostic("Update requires a modifiable object.", expr.target, "semantic"));
          } else {
            diagnostics.push(createDiagnostic("Update target must be an lvalue (identifier/index/member/*ptr).", expr.target || expr, "semantic"));
          }
          const resolvedTargetType = resolveAliasType(targetType);
          const pointerUpdateAllowed = isPointerTypeName(resolvedTargetType);
          const updateToBool = nativeSubsetEnabled && resolvedTargetType === "bool";
          const updateToFloat = c99SubsetEnabled && isFloatType(resolvedTargetType);
          if (!isNumericType(targetType) && !pointerUpdateAllowed && !updateToBool && !updateToFloat) {
            diagnostics.push(createDiagnostic(translateText("Operator '{updateOperator}' requires int/char or pointer target.", { updateOperator }), expr, "semantic"));
          }
          expr.operator = updateOperator === "--" ? "--" : "++";
          expr.isPostfix = expr.isPostfix === true;
          expr.inferredType = targetType;
          expr.resultConversion = nativeSubsetEnabled ? resolvedTargetType : resolvedTargetType === "char" ? "char" : null;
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
          if (c99SubsetEnabled && (isComplexTypeName(resolvedLeftType) || isComplexTypeName(resolvedRightType))
            && ["+", "-", "*", "/", "==", "!="].includes(expr.operator)) {
            const targetComplex = promoteComplexPairType(resolvedLeftType, resolvedRightType);
            const suffix = targetComplex === "struct __wm_cdouble" ? "d" : "f";
            const leftArg = makeComplexCoerceNode(expr.left, targetComplex, resolvedLeftType);
            const rightArg = makeComplexCoerceNode(expr.right, targetComplex, resolvedRightType);
            const opMap = {
              "+": `__wm_cadd_${suffix}`,
              "-": `__wm_csub_${suffix}`,
              "*": `__wm_cmul_${suffix}`,
              "/": `__wm_cdiv_${suffix}`,
              "==": `__wm_ceq_${suffix}`,
              "!=": `__wm_ceq_${suffix}`
            };
            const isNeq = expr.operator === "!=";
            const line = expr.line;
            const column = expr.column;
            const callNode = { type: "call", callee: opMap[expr.operator], args: [leftArg, rightArg], line, column };
            Object.keys(expr).forEach((k) => { delete expr[k]; });
            if (isNeq) {
              Object.assign(expr, { type: "unary", operator: "!", argument: callNode, line, column });
            } else {
              Object.assign(expr, callNode);
            }
            return bindExpr(expr);
          }
          const leftPointer = isPointerTypeName(resolvedLeftType);
          const rightPointer = isPointerTypeName(resolvedRightType);
          const compatibleObjectPointers = nativeSubsetEnabled && leftPointer && rightPointer
            && !isVoidPointerTypeName(resolvedLeftType) && sameDeclaredType(resolvedLeftType, resolvedRightType);
          const leftNumeric = isArithmeticOperand(leftType);
          const rightNumeric = isArithmeticOperand(rightType);
          const floatOp = c99SubsetEnabled && (isFloatType(resolvedLeftType) || isFloatType(resolvedRightType));
          const arithmeticType = floatOp
            ? usualArithmeticType(resolvedLeftType, resolvedRightType, true)
            : (nativeSubsetEnabled ? integerOperationType(expr.operator, resolvedLeftType, resolvedRightType) : "int");
          expr.unsignedOperation = !floatOp && arithmeticType.startsWith("unsigned");
          expr.floatOperationType = floatOp ? arithmeticType : null;
          if (expr.operator === "&&" || expr.operator === "||") {
            if (!isConditionType(leftType) || !isConditionType(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires bool operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          if (["+", "-", "*", "/", "%"].includes(expr.operator)) {
            if (expr.operator === "+" || expr.operator === "-") {
              if (expr.operator === "-" && compatibleObjectPointers) {
                const element = dereferenceTypeName(resolvedLeftType);
                const base = fixedArrayType(element)?.elementType || element;
                if (isLargeStructTypeName(base) && !isDefinedStructType(base)) {
                  diagnostics.push(createDiagnostic("Pointer subtraction requires a complete element type.", expr, "semantic"));
                }
                expr.pointerDifferenceBytes = pointerElementAccessBytes(resolvedLeftType);
                expr.inferredType = "int";
                return expr.inferredType;
              }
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
            if (!isArithmeticOperand(leftType) || !isArithmeticOperand(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires int/char operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = arithmeticType;
            return arithmeticType;
          }
          if (["&", "|", "^", "<<", ">>"].includes(expr.operator)) {
            if (floatOp || !isArithmeticOperand(leftType) || !isArithmeticOperand(rightType)) {
              diagnostics.push(createDiagnostic(translateText("Operator '{operator}' requires int/char operands.", { operator: expr.operator }), expr, "semantic"));
            }
            expr.inferredType = arithmeticType;
            return arithmeticType;
          }
          if (["<", "<=", ">", ">="].includes(expr.operator)) {
            if (compatibleObjectPointers) {
              expr.unsignedOperation = true;
            } else if (!isArithmeticOperand(leftType) || !isArithmeticOperand(rightType)
              || (!nativeSubsetEnabled && normalizeTypeName(leftType) !== normalizeTypeName(rightType))) {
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
            const compatiblePointers = (bothPointers || bothFunctionPointers)
              && (!nativeSubsetEnabled || typeCompatibleProfile(normalizedLeft, normalizedRight));
            const pointerAndNull = acceptsNullPointer(normalizedLeft, normalizedRight, expr.right)
              || acceptsNullPointer(normalizedRight, normalizedLeft, expr.left);
            const arithmeticPair = nativeSubsetEnabled && isArithmeticOperand(leftType) && isArithmeticOperand(rightType);
            const allowed = (arithmeticPair || (normalizedLeft === normalizedRight) || compatiblePointers || pointerAndNull)
              && !isStringType(normalizedLeft)
              && !isStringType(normalizedRight)
              && (!nativeSubsetEnabled || !(isLargeStructTypeName(normalizedLeft) || isLargeStructTypeName(normalizedRight)));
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
          if (!isConditionType(condType) && !isNumericType(condType)) {
            diagnostics.push(createDiagnostic("Invalid condition type for the conditional operator.", expr.condition || expr, "semantic"));
          }
          const trueType = bindExpr(expr.whenTrue, exprOptions);
          const falseType = bindExpr(expr.whenFalse, exprOptions);
          // C11 6.5.15: the arithmetic operands undergo integer promotions
          // regardless of which branch executes, including two char operands.
          if (nativeSubsetEnabled && isArithmeticOperand(trueType) && isArithmeticOperand(falseType)) {
            expr.inferredType = usualArithmeticType(resolveAliasType(trueType), resolveAliasType(falseType), c99SubsetEnabled);
            return expr.inferredType;
          }
          const falseConvertsToTrue = typeCompatibleProfile(trueType, falseType, expr.whenFalse);
          if (!falseConvertsToTrue && !typeCompatibleProfile(falseType, trueType, expr.whenTrue)) {
            diagnostics.push(createDiagnostic(
              translateText("Ternary branches require compatible types; got '{trueType}' and '{falseType}'.", { trueType, falseType }),
              expr,
              "semantic"
            ));
            expr.inferredType = trueType;
            return trueType;
          }
          expr.inferredType = falseConvertsToTrue ? trueType : falseType;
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
            const valueType = bindExpr(expr.args[1], { allowArrayReference: true });
            if (valueType !== "void*" && !isNullTypeName(valueType)) {
              diagnostics.push(createDiagnostic("contract_hastag(...) requires a void* value.", expr.args[1] || expr, "semantic"));
            }
            expr.inferredType = "bool";
            return "bool";
          }
          const calleeSymbol = nativeSubsetEnabled && expr.callee ? lookup(expr.callee, expr) : null;
          let signature = expr.callee && !calleeSymbol ? signatureTable.get(expr.callee) : null;
          let callIndirect = false;
          if (!signature && nativeSubsetEnabled && expr.calleeExpr) {
            const calleeType = bindExpr(expr.calleeExpr);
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
                  returnType: resolveAliasType(parsedFunctionPointer.returnType),
                  intrinsic: false,
                  defined: true,
                  minSubset: "C1-NATIVE",
                  variadic: parsedFunctionPointer.variadic
                };
                callIndirect = true;
                expr.callIndirect = true;
                expr.indirectCallee = expr.calleeExpr;
              }
            }
          }
          if (!signature && calleeSymbol && calleeSymbol.kind !== "array" && calleeSymbol.kind !== "array_ref") {
            if (isFunctionPointerTypeName(calleeSymbol.typeName)) {
              const parsedFunctionPointer = parseFunctionPointerTypeName(calleeSymbol.typeName);
              if (parsedFunctionPointer) {
                const paramTypes = parsedFunctionPointer.paramTypes || [];
                signature = {
                  name: String(expr.callee || ""),
                  params: paramTypes.length,
                  paramTypes,
                  paramKinds: Array.from({ length: paramTypes.length }, () => "scalar"),
                  paramArrayShapes: Array.from({ length: paramTypes.length }, () => []),
                  returnType: resolveAliasType(parsedFunctionPointer.returnType),
                  intrinsic: false,
                  defined: true,
                  minSubset: "C1-NATIVE",
                  variadic: parsedFunctionPointer.variadic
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
              constPointerTarget: signature?.constPointerParams?.[index],
              allowArrayReference: expectedKind === "array" || expectedKind === "address",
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
          if (!unevaluatedOperandDepth) checkFunctionDefinition(signature, expr);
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
          if (nativeSubsetEnabled && !signature.intrinsic) {
            const result = abiRecord(signature.returnType);
            const records = args.map((arg, i) => expectedParamKinds[i] === "array"
              ? null : abiRecord(resolveAliasType(expectedParamTypes[i] || argTypes[i])));
            const isWideType = t => nativeIntegerBytes(t) === 8 || isDoubleType(t);
            const wideParamTypes = args.map((arg, i) => expectedParamKinds[i] === "array"
              ? null : resolveAliasType(expectedParamTypes[i] || argTypes[i]));
            const needsWideCall = c99SubsetEnabled && !result && !records.some(Boolean)
              && (isWideType(resolveAliasType(signature.returnType)) || wideParamTypes.some(t => t && isWideType(t)));
            if (needsWideCall) {
              expr.hasWideArgs = true;
              expr.wideParamTypes = wideParamTypes;
              expr.argumentWords = wideParamTypes.reduce((count, t) => count + (t && isWideType(t) ? 2 : 1), 0);
            }
            if (result || records.some(Boolean)) {
              expr.recordArguments = records;
              if (result) {
                expr.nonLvalue = true;
                if (!unevaluatedOperandDepth && !Number.isFinite(expr.recordResultSlot)) {
                  expr.recordResultSlot = nextSlot;
                  nextSlot += Math.ceil(result.sizeBytes / 4);
                }
              }
              const words = records.reduce((count, record, i) => {
                if (record) return count + Math.ceil(record.sizeBytes / 4);
                const t = wideParamTypes[i];
                return count + (t && isWideType(t) ? 2 : 1);
              }, result ? 1 : 0);
              expr.argumentWords = words;
              if (Math.ceil(words / 2) * 8 > MAX_O32_BYTES) {
                diagnostics.push(createDiagnostic("Argument area exceeds the supported o32 size.", expr, "semantic"));
              }
            }
          }
          if (signature.variadic && !signature.intrinsic) {
            for (let i = signature.params; i < args.length; i++) {
              const type = resolveAliasType(argTypes[i]);
              if (nativeIntegerBytes(type) === 8 && !c99SubsetEnabled) {
                diagnostics.push(createDiagnostic("The calling convention does not yet support 64-bit variadic arguments.", args[i], "semantic"));
              } else if (c99SubsetEnabled && type === "float") {
                // C99 §6.5.2.2p6: default argument promotions convert float to double.
                const argument = args[i];
                args[i] = { type: "cast", targetType: "double", inferredType: "double",
                  expression: argument, line: argument.line, column: argument.column };
                argTypes[i] = "double";
                expr.hasWideArgs = true;
                if (Array.isArray(expr.wideParamTypes)) expr.wideParamTypes[i] = "double";
                else {
                  expr.wideParamTypes = args.map((a, idx) => expectedParamKinds[idx] === "array"
                    ? null : resolveAliasType(expectedParamTypes[idx] || argTypes[idx]));
                  expr.wideParamTypes[i] = "double";
                }
              } else if (c99SubsetEnabled && (nativeIntegerBytes(type) === 8 || isDoubleType(type))) {
                expr.hasWideArgs = true;
                if (!Array.isArray(expr.wideParamTypes)) {
                  expr.wideParamTypes = args.map((a, idx) => expectedParamKinds[idx] === "array"
                    ? null : resolveAliasType(expectedParamTypes[idx] || argTypes[idx]));
                }
                expr.wideParamTypes[i] = type;
              } else if (isArithmeticOperand(type) && !isFloatType(type)) {
                const promoted = promotedIntegerType(type);
                if (promoted !== type) {
                  const argument = args[i];
                  args[i] = { type: "cast", targetType: promoted, inferredType: promoted,
                    expression: argument, line: argument.line, column: argument.column };
                }
              } else if (!(abiRecord(type) || isPointerTypeName(type) || isFunctionPointerTypeName(type) || type === "string" || isNullTypeName(type))) {
                diagnostics.push(createDiagnostic(`Unsupported variadic argument of type '${type}'.`, args[i], "semantic"));
              }
            }
          }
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
              const isVlaTarget = c99SubsetEnabled && signature.paramIsVla?.[i] === true;
              const isVlaSource = isVlaTarget && isPointerTypeName(resolveAliasType(actual));
              const expectedElementType = Array.isArray(expected)
                ? normalizeTypeName(expected[0] || "int")
                : normalizeTypeName(expected);
              if (isVlaSource) {
                const elemFromPtr = dereferenceTypeName(resolveAliasType(actual));
                if (!sameDeclaredType(expectedElementType, elemFromPtr)) {
                  diagnostics.push(createDiagnostic(
                    translateText("Argument {index} of '{callee}' expects '{expectedElementType}[]', got '{actual}[]'.", { index: i + 1, callee: expr.callee, expectedElementType, actual }),
                    argNode,
                    "semantic"
                  ));
                }
                continue;
              }
              if (!isArrayLike) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' must be an array reference.", { index: i + 1, callee: expr.callee }),
                  argNode,
                  "semantic"
                ));
              } else if (nativeSubsetEnabled ? !sameDeclaredType(expectedElementType, actual) : !typeCompatibleProfile(expectedElementType, actual)) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' expects '{expectedElementType}[]', got '{actual}[]'.", { index: i + 1, callee: expr.callee, expectedElementType, actual }),
                  argNode,
                  "semantic"
                ));
              } else if (!isVlaTarget) {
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
              if (!accepted.some((candidate) => typeCompatibleProfile(candidate, actual, argNode))) {
                diagnostics.push(createDiagnostic(
                  translateText("Argument {index} of '{callee}' expects {accepted}, got '{actual}'.", { index: i + 1, callee: expr.callee, accepted: accepted.join(" or "), actual }),
                  argNode,
                  "semantic"
                ));
              }
            } else if (!typeCompatibleProfile(expected, actual, argNode)) {
              diagnostics.push(createDiagnostic(
                translateText("Argument {index} of '{callee}' expects '{typeName}', got '{actual}'.", { index: i + 1, callee: expr.callee, typeName: normalizeTypeName(expected), actual }),
                argNode,
                "semantic"
              ));
            } else if (expectedKind === "scalar") {
              if (c99SubsetEnabled && isComplexTypeName(expected) && resolveAliasType(expected) !== resolveAliasType(actual)) {
                const wrapped = makeComplexCoerceNode(argNode, expected, actual);
                if (wrapped !== argNode) {
                  args[i] = wrapped;
                  bindExpr(args[i]);
                }
              }
              args[i] = convertNativeScalar(args[i], expected, actual);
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
              const parsedFormat = c99SubsetEnabled
                ? parsePrintfFormatSpecifiersC99(formatArg.value || "")
                : parsePrintfFormatSpecifiers(formatArg.value || "");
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
                    const specCode = expectedSpecs[i]?.code || "";
                    const expectedType = normalizeTypeName(expectedSpecs[i]?.expectedType || "int");
                    const actualType = normalizeTypeName(argTypes[i + 1] || "int");
                    const resolvedActual = resolveAliasType(actualType);
                    const pointerOk = specCode === "p" && (
                      isPointerTypeName(resolvedActual)
                      || isFunctionPointerTypeName(resolvedActual)
                      || isNullTypeName(resolvedActual)
                      || resolvedActual === "string"
                      || (acceptsNullPointer("void*", resolvedActual, args[i + 1]))
                    );
                    if (!pointerOk && !typeCompatibleProfile(expectedType, actualType, args[i + 1])) {
                      diagnostics.push(createDiagnostic(
                        translateText("Format argument {index} of '{callee}' expects '{expectedType}', got '{actualType}'.", { index: i + 1, callee: expr.callee, expectedType, actualType }),
                        args[i + 1] || expr,
                        "semantic"
                      ));
                    }
                  }
                  if (c99SubsetEnabled) {
                    expr._printfArgTypes = expectedSpecs.map((spec) => normalizeTypeName(spec?.expectedType || "int"));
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
        if (stmt.type === "declaration" || stmt.type === "array_literal") {
          if (nativeSubsetEnabled && stmt.storageClass === "static") {
            let label;
            do { label = `__static_${nextStaticLabel++}_${stmt.name}`; }
            while (globalTable.has(label) || signatureTable.has(label));
            const data = { ...stmt, globalLabel: label };
            bindStaticObject(data, currentScope(), lookup);
            blockStatics.push(data);
            return;
          }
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
          if (stmt.isVla) {
            const dimExprs = Array.isArray(stmt.vlaDimExprs) && stmt.vlaDimExprs.length
              ? stmt.vlaDimExprs
              : (stmt.colsExpr ? [stmt.lengthExpr, stmt.colsExpr] : [stmt.lengthExpr]);
            for (const dimExpr of dimExprs) {
              if (!dimExpr) continue;
              const dimType = bindExpr(dimExpr);
              if (!isArithmeticOperand(dimType)) {
                diagnostics.push(createDiagnostic("Variable-length array size must have an integer type.", dimExpr, "semantic"));
              }
            }
            const ptrType = pointerTypeName(resolvedDeclType, 1);
            const symbol = declare(stmt.name, stmt, 1, "pointer", ptrType, stmt.isConst === true, null);
            if (symbol) {
              const dimSlots = dimExprs.map(() => {
                const s = nextSlot;
                if (!unevaluatedOperandDepth) nextSlot += 1;
                return s;
              });
              symbol.isVla = true;
              symbol.vlaElementBytes = storageBytes(resolvedDeclType);
              symbol.vlaElementType = resolvedDeclType;
              symbol.vlaLengthSlot = dimSlots[0];
              symbol.vlaDimSlots = dimSlots;
              if (dimSlots.length >= 2) {
                symbol.isVla2D = true;
                symbol.vlaColsSlot = dimSlots[1];
                symbol.vlaStrideSlots = dimSlots.slice(1);
                stmt.vlaColsSlot = dimSlots[1];
                stmt.vlaStrideSlots = symbol.vlaStrideSlots;
              }
              stmt.vlaDimExprs = dimExprs;
              stmt.vlaDimSlots = dimSlots;
              stmt.slot = symbol.slot;
              stmt.vlaSlot = symbol.slot;
              stmt.vlaLengthSlot = symbol.vlaLengthSlot;
              stmt.vlaElementBytes = symbol.vlaElementBytes;
              stmt.symbolKind = "pointer";
              stmt.valueType = ptrType;
            }
            return;
          }
          const nativeStruct = nativeSubsetEnabled && !isArray && isLargeStructTypeName(resolvedDeclType);
          if (nativeSubsetEnabled && isLargeStructTypeName(resolvedDeclType) && !isDefinedStructType(resolvedDeclType)) {
            diagnostics.push(createDiagnostic(`Variable '${stmt.name}' has incomplete type '${resolvedDeclType}'.`, stmt, "semantic"));
          } else if (!nativeSubsetEnabled && !isArray && isLargeStructTypeName(resolvedDeclType)) {
            diagnostics.push(createDiagnostic(
              translateText("Direct variable of type '{resolvedDeclType}' is not supported in C0; use pointer or array.", { resolvedDeclType }),
              stmt,
              "semantic"
            ));
          }
          const normalizedShape = isArray
            ? normalizeArrayShape(stmt.arrayShape, [Math.max(1, stmt.arrayLength | 0)])
            : [];
          const byteArrayStorage = isNativeByteArray(resolvedDeclType, stmt.declarationKind, normalizedShape);
          const elementCount = Math.max(1, arrayShapeProduct(normalizedShape));
          const objectBytes = elementCount * storageBytes(resolvedDeclType);
          if (objectBytes > MAX_O32_BYTES) {
            diagnostics.push(createDiagnostic("Array exceeds the supported o32 object size.", stmt, "semantic"));
            return;
          }
          const slotCount = Math.ceil(objectBytes / 4);
          if (nativeSubsetEnabled && !unevaluatedOperandDepth && (nextSlot + slotCount) * 4 > MAX_O32_BYTES) {
            diagnostics.push(createDiagnostic("Stack frame exceeds the supported o32 size.", stmt, "semantic"));
            return;
          }
          const isAggregate = isArray || (slotCount > 1 && nativeIntegerBytes(resolvedDeclType) !== 8 && !isDoubleType(resolvedDeclType));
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
            stmt.elementBytes = storageBytes(resolvedDeclType);
            stmt.isConst = symbol.isConst === true;
            stmt.boundLength = Number.isFinite(symbol.boundLength) ? (symbol.boundLength | 0) : 0;
            stmt.byteArrayStorage = symbol.byteArrayStorage === true;
            if (symbol.kind === "pointer") {
              trackPointer(symbol, fn, stmt.initializer || null);
              stmt._pointerBinding = symbol;
            }
          }
          if (stmt.initializer) {
            if (nativeStruct && isDefinedStructType(resolvedDeclType)) {
              if (c99SubsetEnabled && isComplexTypeName(resolvedDeclType) && stmt.initializer.type !== "array_initializer") {
                const initType = bindExpr(stmt.initializer);
                const wrapped = makeComplexCoerceNode(stmt.initializer, resolvedDeclType, initType);
                if (wrapped !== stmt.initializer) stmt.initializer = wrapped;
              }
              stmt._structInit = bindRecordInitializer(resolvedDeclType, stmt.initializer, 0, bindLocalRecordLeaf);
            } else if (isArray && nativeSubsetEnabled && isDefinedStructType(resolvedDeclType)) {
              stmt._structInit = bindRecordArray(resolvedDeclType, stmt.initializer, 0, bindLocalRecordLeaf, normalizedShape, stmt.name);
            } else if (isAggregate) {
              if (byteArrayStorage && stmt.initializer.type === "string_literal") {
                const byteLength = stringToByteList(stmt.initializer.value || "").length - 1;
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
                const { elements, used, overflow, designatorError, overridden = [] } = layoutArrayInitializer(stmt.initializer, normalizedShape);
                if (designatorError) diagnostics.push(createDiagnostic(designatorError.message, designatorError.node, "semantic"));
                const aggregateCapacity = elementCount;
                if (overflow || used > aggregateCapacity) {
                  diagnostics.push(createDiagnostic(translateText("Initializer has more elements than array '{name}' capacity.", { name: stmt.name }), stmt.initializer, "semantic"));
                }
                const bindElement = (element) => {
                  const elementType = bindExpr(element);
                  if (!typeCompatibleProfile(stmt.valueType || declarationType, elementType, element)) {
                    diagnostics.push(createDiagnostic(
                      translateText("Cannot initialize array '{name}' element of type '{value}' with '{elementType}'.", { name: stmt.name, value: stmt.valueType || declarationType, elementType }),
                      element,
                      "semantic"
                    ));
                  }
                  return convertNativeScalar(element, resolvedDeclType, elementType);
                };
                overridden.forEach(bindElement);
                stmt._arrayInitElements = elements.map(bindElement);
              }
            } else {
              if (stmt.initializer.type === "array_initializer") {
                diagnostics.push(createDiagnostic("Scalar declarations cannot use brace initializer lists.", stmt.initializer, "semantic"));
              } else {
                const initType = bindExpr(stmt.initializer, { constPointerTarget: stmt.isConst && isPointerTypeName(resolvedDeclType) });
                stmt.initializer = convertNativeScalar(stmt.initializer, resolvedDeclType, initType);
                if (!typeCompatibleProfile(stmt.valueType || declarationType, initType, stmt.initializer)) {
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
            const returnedType = bindExpr(stmt.expression, { constPointerTarget: fn.returnIsConst && isPointerTypeName(fnReturnType) });
            if (c99SubsetEnabled && isComplexTypeName(fnReturnType) && resolveAliasType(fnReturnType) !== resolveAliasType(returnedType)) {
              const wrapped = makeComplexCoerceNode(stmt.expression, fnReturnType, returnedType);
              if (wrapped !== stmt.expression) {
                stmt.expression = wrapped;
                bindExpr(stmt.expression);
              }
            }
            stmt.expression = convertNativeScalar(stmt.expression, fnReturnType, returnedType);
            if (fnReturnType !== "void" && !typeCompatibleProfile(fnReturnType, returnedType, stmt.expression)) {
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
          if (!isNumericType(discriminantType) && !(nativeSubsetEnabled && isBooleanType(discriminantType))) {
            diagnostics.push(createDiagnostic("The controlling expression of a switch must have integer type.", stmt.discriminant || stmt, "semantic"));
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
              const constantValue = section.constantValue;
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
      const functionReturnType = nativeSubsetEnabled ? resolveAliasType(fn.returnType) : normalizeTypeName(fn.returnType || "int");
      const resultRecord = abiRecord(functionReturnType);
      if (resultRecord) {
        fn.recordReturn = resultRecord;
        fn.recordReturnSlot = nextSlot++;
      } else if (isLargeStructTypeName(functionReturnType)) {
        diagnostics.push(createDiagnostic(
          nativeSubsetEnabled ? `Function '${fn.name}' requires complete return type '${functionReturnType}'.`
            : translateText("Function '{name}' cannot return large type '{functionReturnType}'; use pointer or array.", { name: fn.name, functionReturnType }),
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
        const record = param.declarationKind !== "array" && abiRecord(paramType);
        const wideScalar = c99SubsetEnabled && !record && param.declarationKind !== "array"
          && (nativeIntegerBytes(paramType) === 8 || isDoubleType(paramType));
        if (record) param.recordLayout = record;
        if (wideScalar) {
          param.isWideScalar = true;
          fn.hasWideAbi = true;
          fn.hasWideObjects = true;
        }
        if (!record && param.declarationKind !== "array" && isLargeStructTypeName(paramType)) {
          diagnostics.push(createDiagnostic(
            nativeSubsetEnabled ? `Parameter '${param.name}' requires complete type '${paramType}'.`
              : translateText("Parameter '{name}' cannot use large type '{paramType}' directly; use pointer or array.", { name: param.name, paramType }),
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
          record ? Math.ceil(record.sizeBytes / 4) : (wideScalar ? 2 : 1),
          paramKind === "array"
            ? "array_ref"
            : (isPointerTypeName(paramType) ? "pointer" : (isLargeStructTypeName(paramType) ? "struct" : "scalar")),
          paramType,
          param.isConst === true,
          paramShape
        );
        if (symbol) {
          param.slot = symbol.slot;
          if (c99SubsetEnabled && param.isVla) {
            symbol.isVlaParam = true;
          }
          if (c99SubsetEnabled && param.isVla && Array.isArray(param.vlaDimExprs) && param.vlaDimExprs.length >= 2) {
            const innerExprs = param.vlaDimExprs.slice(1);
            const strideSlots = [];
            for (const dimExpr of innerExprs) {
              if (!dimExpr) {
                diagnostics.push(createDiagnostic("VLA parameter requires explicit inner dimension expressions.", param, "semantic"));
                strideSlots.push(nextSlot++);
                continue;
              }
              const dimType = bindExpr(dimExpr);
              if (!isNumericType(dimType)) {
                diagnostics.push(createDiagnostic("Variable-length array size must have an integer type.", dimExpr, "semantic"));
              }
              strideSlots.push(nextSlot++);
            }
            symbol.isVla = true;
            symbol.isVlaParam = true;
            symbol.isVla2D = true;
            symbol.vlaElementType = paramType;
            symbol.vlaElementBytes = storageBytes(paramType);
            symbol.vlaStrideSlots = strideSlots;
            symbol.vlaColsSlot = strideSlots[0];
            param.vlaStrideExprs = innerExprs;
            param.vlaStrideSlots = strideSlots;
          }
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

      fn.argumentWords = (fn.params || []).reduce((words, param) => words
        + (param.recordLayout ? Math.ceil(param.recordLayout.sizeBytes / 4) : 1)
        + (Number.isFinite(param.boundSlot) ? 1 : 0), resultRecord ? 1 : 0);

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
        if (expr.type === "va_start" || expr.type === "va_arg" || expr.type === "va_end" || expr.type === "va_copy") {
          analyzeExprInitialization(expr.list, state);
          if (expr.source) analyzeExprInitialization(expr.source, state);
          return;
        }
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
        if (expr.type === "struct_literal" || expr.type === "array_literal") {
          analyzeExprInitialization(expr.initializer, state);
          return;
        }
        if (expr.type === "cast" || expr.type === "designated_initializer") {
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
        if (nativeSubsetEnabled && stmt.type === "switch") {
          const sections = stmt.sections || [];
          if (!sections.some(section => section.isDefault) || pendingGotos.length) return { fallsThrough: true };
          // Each label is an entry point. Work back from the last section so
          // stacked labels and normal fallthrough inherit the next outcome.
          let fallsThrough = true;
          for (let i = sections.length - 1; i >= 0; i -= 1) {
            const statements = sections[i].statements || [];
            for (const inner of statements) {
              let mayJump = false;
              walkNode(inner, node => {
                if (node.type === "break" || node.type === "continue") mayJump = true;
              });
              if (mayJump) return { fallsThrough: true };
              if (!returnFlow(inner).fallsThrough) {
                fallsThrough = false;
                break;
              }
            }
            if (fallsThrough) return { fallsThrough: true };
          }
          return { fallsThrough: false };
        }
        return { fallsThrough: true };
      };

      declaredLabels = new Set();
      pendingGotos = [];
      // The outermost function block shares its ordinary names with parameters.
      if (nativeSubsetEnabled && fn.body?.type === "block") {
        fn.body.statements.forEach(stmt => bindStmt(stmt, 0));
      } else {
        bindStmt(fn.body, 0);
      }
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
      const implicitMainZero = nativeSubsetEnabled && fn.name === "main" && functionReturnType === "int";
      if (functionReturnType !== "void" && !implicitMainZero && returnFlow(fn.body).fallsThrough) {
        diagnostics.push(createDiagnostic(
          translateText("Function '{name}' may exit without returning '{functionReturnType}'.", { name: fn.name, functionReturnType }),
          fn,
          "semantic"
        ));
      }
      let contractResultSlot = null;
      if ((fn.contracts?.ensures || []).length > 0 && functionReturnType !== "void") {
        contractResultSlot = nextSlot;
        nextSlot += resultRecord ? 1 : Math.max(1, typeWordSize(functionReturnType));
      }
      contractOldCaptures.forEach((capture) => {
        capture.slot = nextSlot;
        nextSlot += Math.max(1, typeWordSize(capture.valueType));
      });
      popScope();

      fn._bind = {
        implicitMainZero,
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
    if (nativeSubsetEnabled) {
      for (const fn of functions) {
        if (!fn._bind) continue;
        const incomingSlot = fn.isVariadic || fn.recordAbi ? Math.max(3, fn.argumentWords) : Math.max(0, fn.argumentWords - 5);
        if (frameSizeBytes(fn._bind) + incomingSlot * 4 > MAX_O32_BYTES) {
          diagnostics.push(createDiagnostic("Stack frame exceeds the supported o32 size.", fn, "semantic"));
        }
      }
    }
    if (nativeSubsetEnabled) programAst.globals = declarations.filter((decl) => !decl.externalOnly).concat(blockStatics);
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
    arrayShapeProduct, flattenArrayInitializerElements, stringToByteList,
    nativeIntegerBytes, promotedIntegerType, usualIntegerType, integerOperationType, normalizeNativeInteger
  };
  const { tokenize, createParser } = registry.createMiniCSyntax({
    ...phaseContext,
    FUNCTION_RETURN_TYPES, DECLARATION_TYPES, pointerTypeName, arrayPointerTypeName, functionPointerTypeName, isDeclarationTypeName,
    layoutArrayInitializer, layoutRecord, objectLayout, MAX_O32_BYTES, builtinSizeofBytes, isLargeStructTypeName
  });
  const generateProgram = registry.createMiniCCodegen({
    ...phaseContext,
    COMPOUND_ASSIGN_TO_BINARY, VOID_PTR_TAG_MAGIC, isPointerTypeName, isFunctionPointerTypeName,
    isStructTypeName, aggregateTagName, collectStringDefaultWordOffsets, normalizeParamKind, pointerBound,
    walkNode, containsRoutineCall, frameSizeBytes, isFloatType, isDoubleType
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
    const native = isNativeSubset(subset);
    const c99 = isC99Subset(subset);
    const tokenized = tokenize(preprocessed.source, { native, c99 });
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

    const parser = createParser(tokenized.tokens, { native, c99 });
    const ast = parser.parseProgram();
    if (c99 && !parser.diagnostics.length && /\b(?:_Complex|_Imaginary|__wm_c(?:double|float))\b/.test(preprocessed.source)) {
      const COMPLEX_RUNTIME_C = `
struct __wm_cdouble { double re; double im; };
struct __wm_cfloat { float re; float im; };
static inline struct __wm_cdouble __wm_cfrom_d(double r) { struct __wm_cdouble z = { r, 0.0 }; return z; }
static inline struct __wm_cfloat __wm_cfrom_f(float r) { struct __wm_cfloat z = { r, 0.0f }; return z; }
static inline struct __wm_cdouble __wm_cf_to_cd(struct __wm_cfloat a) { struct __wm_cdouble z = { (double)a.re, (double)a.im }; return z; }
static inline struct __wm_cfloat __wm_cd_to_cf(struct __wm_cdouble a) { struct __wm_cfloat z = { (float)a.re, (float)a.im }; return z; }
static inline struct __wm_cdouble __wm_cneg_d(struct __wm_cdouble a) { struct __wm_cdouble z = { -a.re, -a.im }; return z; }
static inline struct __wm_cfloat __wm_cneg_f(struct __wm_cfloat a) { struct __wm_cfloat z = { -a.re, -a.im }; return z; }
static inline struct __wm_cdouble __wm_cadd_d(struct __wm_cdouble a, struct __wm_cdouble b) { struct __wm_cdouble z = { a.re + b.re, a.im + b.im }; return z; }
static inline struct __wm_cdouble __wm_csub_d(struct __wm_cdouble a, struct __wm_cdouble b) { struct __wm_cdouble z = { a.re - b.re, a.im - b.im }; return z; }
static inline struct __wm_cdouble __wm_cmul_d(struct __wm_cdouble a, struct __wm_cdouble b) { struct __wm_cdouble z = { a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re }; return z; }
static inline struct __wm_cdouble __wm_cdiv_d(struct __wm_cdouble a, struct __wm_cdouble b) { double d = b.re * b.re + b.im * b.im; struct __wm_cdouble z = { (a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d }; return z; }
static inline int __wm_ceq_d(struct __wm_cdouble a, struct __wm_cdouble b) { return a.re == b.re && a.im == b.im; }
static inline struct __wm_cfloat __wm_cadd_f(struct __wm_cfloat a, struct __wm_cfloat b) { struct __wm_cfloat z = { a.re + b.re, a.im + b.im }; return z; }
static inline struct __wm_cfloat __wm_csub_f(struct __wm_cfloat a, struct __wm_cfloat b) { struct __wm_cfloat z = { a.re - b.re, a.im - b.im }; return z; }
static inline struct __wm_cfloat __wm_cmul_f(struct __wm_cfloat a, struct __wm_cfloat b) { struct __wm_cfloat z = { a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re }; return z; }
static inline struct __wm_cfloat __wm_cdiv_f(struct __wm_cfloat a, struct __wm_cfloat b) { float d = b.re * b.re + b.im * b.im; struct __wm_cfloat z = { (a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d }; return z; }
static inline int __wm_ceq_f(struct __wm_cfloat a, struct __wm_cfloat b) { return a.re == b.re && a.im == b.im; }
`;
      const rtTokens = tokenize(COMPLEX_RUNTIME_C, { native: true, c99: true });
      if (!rtTokens.diagnostics.length) {
        const rtParser = createParser(rtTokens.tokens, { native: true, c99: true });
        const rtAst = rtParser.parseProgram();
        if (!rtParser.diagnostics.length) {
          const existingStructs = new Set((ast.structs || []).map(s => s.name));
          const existingFuncs = new Set((ast.functions || []).map(f => f.name));
          ast.structs = [...(rtAst.structs || []).filter(s => !existingStructs.has(s.name)), ...(ast.structs || [])];
          ast.functions = [...(ast.functions || []), ...(rtAst.functions || []).filter(f => !existingFuncs.has(f.name))];
        }
      }
    }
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

    const semantic = analyzeProgram(ast, { subset, evaluateIntegerConstant: parser.evaluateIntegerConstant });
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

  function compileUnits(units, options = {}) {
    // Multi-TU C99 linker: validates each unit's syntax/semantics independently
    // by mangling file-scope static symbols with a unique TU prefix, then
    // merges the units into a single translation unit for emission.
    if (!Array.isArray(units) || units.length === 0) {
      return compile("", options);
    }
    if (units.length === 1) {
      return compile(units[0].source, { ...options, sourceName: units[0].sourceName || options.sourceName || "program.c" });
    }
    const subset = normalizeSubsetName(options.subset || "C99");
    const combined = [];
    for (let i = 0; i < units.length; i += 1) {
      const unit = units[i] || {};
      const unitName = String(unit.sourceName || `unit_${i}.c`);
      const prefix = `__tu${i}_`;
      // Collect top-level static identifiers in this unit to prevent collisions.
      const preprocessed = preprocessUseDirectives(String(unit.source ?? ""), {
        sourceName: unitName,
        subset,
        includeResolver: options.includeResolver,
        useLibrarySources: options.useLibrarySources
      });
      if (preprocessed.diagnostics.length) {
        return {
          ok: false, sourceName: unitName, generatedAsmName: deriveGeneratedAsmName(unitName),
          asm: "", subset, targetAbi: "o32", logs: [], warnings: preprocessed.warnings,
          failureStage: "include", errors: preprocessed.diagnostics
        };
      }
      let unitText = preprocessed.source;
      const staticNames = new Set();
      const staticDeclRe = /(?:^|\n)[ \t]*static[ \t]+(?:inline[ \t]+)?(?:const[ \t]+)?(?:volatile[ \t]+)?(?:unsigned[ \t]+|signed[ \t]+)?(?:long[ \t]+long|long|short|char|int|float|double|_Bool|bool|void|struct[ \t]+\w+|union[ \t]+\w+)[ \t*\w]*?\b([A-Za-z_]\w*)[ \t]*(?=\(|=|;|\[)/g;
      let match;
      while ((match = staticDeclRe.exec(unitText)) !== null) {
        const name = match[1];
        if (name && name !== "main") staticNames.add(name);
      }
      if (staticNames.size > 0) {
        const pattern = new RegExp(`\\b(${[...staticNames].join("|")})\\b`, "g");
        unitText = unitText.replace(pattern, (name) => `${prefix}${name}`);
      }
      // Strip file-scope `static` keyword after mangling so combined TU compiles cleanly.
      unitText = unitText.replace(/(^|\n)([ \t]*)static[ \t]+/g, "$1$2");
      combined.push(`/* TU: ${unitName} */\n${unitText}`);
    }
    return compile(combined.join("\n\n"), {
      ...options,
      subset,
      sourceName: units[0].sourceName || options.sourceName || "linked.c"
    });
  }

  registry.miniCCompiler = Object.freeze({
    isSourceFile(fileName = "") {
      return metadata.isSourceFile(fileName);
    },
    deriveGeneratedAsmName,
    defaultTemplate: DEFAULT_TEMPLATE,
    compile,
    compileUnits
  });
})(typeof window !== "undefined" ? window : globalThis);
