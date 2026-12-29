// Tokenizes Mini-C source and parses declarations, statements and expressions into an AST.
(function registerMiniCSyntax(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMiniCSyntax) return;

  registry.createMiniCSyntax = function createMiniCSyntax({
    translateText, createDiagnostic, normalizeTypeName, normalizeArrayShape,
    arrayShapeProduct, layoutArrayInitializer, layoutRecord, objectLayout, MAX_O32_BYTES, stringToByteList, builtinSizeofBytes,
    nativeIntegerBytes, promotedIntegerType, usualIntegerType, integerOperationType, normalizeNativeInteger,
    FUNCTION_RETURN_TYPES, DECLARATION_TYPES, pointerTypeName, arrayPointerTypeName, functionPointerTypeName, isDeclarationTypeName, isLargeStructTypeName
  }) {
    const KEYWORDS = new Set([
      "int", "void", "bool", "char", "string",
      "struct", "typedef",
      "const",
      "true", "false",
      "NULL", "alloc", "alloc_array",
      "assert", "error", "requires", "ensures", "invariant", "loop_invariant",
      "return", "if", "else", "while", "do", "for", "break", "continue", "sizeof",
      "switch", "case", "default", "enum", "goto"
    ]);
    const INTEGER_SPECIFIERS = new Set(["char", "int", "signed", "unsigned", "short", "long"]);
    const NATIVE_KEYWORDS = new Set([
      "_Static_assert", "static", "extern", "inline", "volatile", "union",
      "asm", "__asm", "__asm__", "__volatile__", "__attribute__", "__attribute",
      "typeof", "__typeof__", "__extension__",
      ...INTEGER_SPECIFIERS
    ]);
    const C99_KEYWORDS = new Set(["restrict", "float", "double", "_Complex", "_Imaginary"]);
    const MULTI_CHAR_PUNCT = [
      "<<=", ">>=", "...",
      "->",
      "<=", ">=", "==", "!=", "&&", "||", "<<", ">>",
      "++", "--",
      "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^="
    ];
    const SINGLE_CHAR_PUNCT = new Set([
      "(", ")", "{", "}", "[", "]", ";", ",",
      ".", "?", ":",
      "+", "-", "*", "/", "%", "=",
      "<", ">", "!", "&", "|", "^", "~"
    ]);
    const ASSIGNMENT_OPERATORS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="]);
    const STDARG_BUILTINS = new Set(["__builtin_va_start", "__builtin_va_arg", "__builtin_va_copy", "__builtin_va_end"]);

    // C reads a leading zero as octal. Parsing it as decimal produced a silently
    // wrong value, so the radix is decided here once and reported to the caller,
    // which lets the C0 profiles reject a notation their reference does not define.
    function parseIntegerDigits(rawValue, allowBinary = false) {
      const raw = String(rawValue ?? "").trim();
      if (!raw) return { ok: false, value: 0, radix: 10, reason: "Empty integer literal." };
      if (/^0[xX][0-9a-fA-F]+$/.test(raw)) {
        return { ok: true, value: Number.parseInt(raw.slice(2), 16), radix: 16 };
      }
      if (/^0[xX]/.test(raw)) {
        return { ok: false, value: 0, radix: 16, reason: `Malformed hexadecimal literal '${raw}'.` };
      }
      if (allowBinary && /^0[bB][01]+$/.test(raw)) {
        return { ok: true, value: Number.parseInt(raw.slice(2), 2), radix: 2 };
      }
      if (allowBinary && /^0[bB]/.test(raw)) {
        return { ok: false, value: 0, radix: 2, reason: `Malformed binary literal '${raw}'.` };
      }
      if (/^0[0-9]+$/.test(raw)) {
        if (/[89]/.test(raw)) {
          return { ok: false, value: 0, radix: 8, reason: `Invalid digit in octal literal '${raw}'.` };
        }
        return { ok: true, value: Number.parseInt(raw.slice(1), 8), radix: 8 };
      }
      if (/^[0-9]+$/.test(raw)) {
        return { ok: true, value: Number.parseInt(raw, 10), radix: 10 };
      }
      return { ok: false, value: 0, radix: 10, reason: `Malformed integer literal '${raw}'.` };
    }

    function convertIntegerLiteral(rawValue, native = false) {
      const suffix = native ? (rawValue.match(/[uUlL]+$/) || [""])[0] : "";
      const digits = suffix ? rawValue.slice(0, -suffix.length) : rawValue;
      const parsed = parseIntegerDigits(digits, native);
      if (!parsed.ok || !native) return parsed;
      if (!/^(?:[uU]?(?:ll|LL|l|L)?|(?:ll|LL|l|L)[uU])$/.test(suffix)) {
        return { ...parsed, ok: false, reason: `Unsupported integer suffix in '${rawValue}'.` };
      }
      const exact = BigInt(
        parsed.radix === 8 ? "0o" + digits.slice(1)
          : parsed.radix === 2 ? "0b" + digits.slice(2)
            : digits
      );
      const unsignedSuffix = /u/i.test(suffix);
      const longLongSuffix = /ll/i.test(suffix);
      const allowUnsigned = unsignedSuffix || parsed.radix !== 10;
      if (!longLongSuffix && exact <= (allowUnsigned ? 0xffffffffn : 0x7fffffffn)) {
        const base = /l/i.test(suffix) ? "long" : "int";
        return { ...parsed, literalType: unsignedSuffix || exact > 0x7fffffffn ? "unsigned " + base : base };
      }
      if (exact > (allowUnsigned ? 0xffffffffffffffffn : 0x7fffffffffffffffn)) {
        return { ...parsed, ok: false, reason: `Integer literal '${rawValue}' exceeds the supported 64-bit range.` };
      }
      return { ...parsed, literalType: unsignedSuffix || exact > 0x7fffffffffffffffn ? "unsigned long long" : "long long",
        value: Number(BigInt.asIntN(32, exact)), highWord: Number(BigInt.asIntN(32, exact >> 32n)) };
    }

    function tokenize(sourceText, { startLine = 1, startColumn = 1, allowAnnotations = true, native = false, c99 = false } = {}) {
      const source = String(sourceText ?? "");
      const tokens = [];
      const diagnostics = [];
      let sawImaginary = false;
      let index = 0;
      let line = startLine;
      let column = startColumn;
      let lineStart = 0;

      const atEnd = () => index >= source.length;
      const peek = (offset = 0) => source[index + offset] || "";
      const advance = () => {
        const ch = source[index++] || "";
        if (ch === "\n") {
          line += 1;
          column = 1;
          lineStart = index;
        } else {
          column += 1;
        }
        return ch;
      };
      const match = (value) => {
        if (source.slice(index, index + value.length) !== value) return false;
        for (let i = 0; i < value.length; i += 1) advance();
        return true;
      };
      const addToken = (type, value, tokenLine, tokenColumn) => {
        tokens.push({ type, value, line: tokenLine, column: tokenColumn });
      };

      function addContractAnnotation(comment, tokenLine, tokenColumn) {
        const header = comment.match(/^\s*(requires|ensures|loop_invariant|invariant|assert)\b/i);
        if (!header) return;
        const annotationKind = header[1].toLowerCase();
        const kind = annotationKind === "loop_invariant" ? "invariant" : annotationKind;
        const rawExpression = comment.slice(header[0].length);
        const expression = rawExpression.trim().replace(/;$/, "").trimEnd() || "1";
        const keywordColumn = tokenColumn + 3 + header[0].length - header[1].length;
        const expressionColumn = tokenColumn + 3 + header[0].length
          + rawExpression.length - rawExpression.trimStart().length;
        const body = tokenize(expression, {
          startLine: tokenLine, startColumn: expressionColumn, allowAnnotations: false, native, c99
        });
        tokens.push({ type: "keyword", value: kind, line: tokenLine, column: keywordColumn, annotation: true });
        addToken("punct", "(", tokenLine, expressionColumn);
        for (const token of body.tokens) {
          if (token.type !== "eof") tokens.push(token);
        }
        for (const diagnostic of body.diagnostics) diagnostics.push(diagnostic);
        addToken("punct", ")", tokenLine, expressionColumn + expression.length);
        addToken("punct", ";", tokenLine, expressionColumn + expression.length);
      }

      function readContractBuiltin(tokenLine, tokenColumn) {
        const nextLine = source.indexOf("\n", index);
        const remaining = source.slice(index, nextLine < 0 ? undefined : nextLine);
        const call = remaining.match(/^\\(length|old)\b(?=\s*\()/);
        if (call) {
          match(call[0]);
          addToken("identifier", "contract_" + call[1], tokenLine, tokenColumn);
          return true;
        }
        if (/^\\result\b/.test(remaining)) {
          match("\\result");
          addToken("identifier", "contract_result", tokenLine, tokenColumn);
          addToken("punct", "(", tokenLine, tokenColumn);
          addToken("punct", ")", tokenLine, tokenColumn);
          return true;
        }
        const tag = remaining.match(/^\\hastag(\s*\(\s*)([^,]+?)\s*,/);
        if (!tag) return false;
        match(tag[0]);
        const nameLength = "\\hastag".length;
        addToken("identifier", "contract_hastag", tokenLine, tokenColumn);
        addToken("punct", "(", tokenLine, tokenColumn + nameLength + tag[1].indexOf("("));
        addToken("string", tag[2].trim(), tokenLine, tokenColumn + nameLength + tag[1].length);
        addToken("punct", ",", tokenLine, tokenColumn + tag[0].length - 1);
        return true;
      }
      const isIdentifierStart = (ch) => /[A-Za-z_]/.test(ch);
      const isIdentifierPart = (ch) => /[A-Za-z0-9_]/.test(ch);
      const isAsciiCharacter = (value) => {
        if (typeof value !== "string" || value.length === 0) return false;
        const code = value.charCodeAt(0);
        return Number.isFinite(code) && code >= 0 && code <= 127;
      };
      const isPrintableAsciiCharacter = (value) => {
        if (!isAsciiCharacter(value)) return false;
        const code = value.charCodeAt(0);
        return code >= 32 && code <= 126;
      };
      const decodeEscape = (escapeChar, options = {}) => {
        const allowNull = options.allowNull !== false;
        switch (escapeChar) {
          case "a": return { ok: true, value: String.fromCharCode(7) };
          case "b": return { ok: true, value: "\b" };
          case "f": return { ok: true, value: "\f" };
          case "n": return { ok: true, value: "\n" };
          case "r": return { ok: true, value: "\r" };
          case "t": return { ok: true, value: "\t" };
          case "v": return { ok: true, value: "\v" };
          case "0":
            if (!allowNull) {
              return { ok: false, reason: "Null escape '\\0' is not allowed in string literals." };
            }
            return { ok: true, value: "\0" };
          case "\"": return { ok: true, value: "\"" };
          case "'": return { ok: true, value: "'" };
          case "\\": return { ok: true, value: "\\" };
          case "?": return c99 ? { ok: true, value: "?" } : { ok: false, reason: "Unknown escape sequence '\\?'." };
          default:
            return { ok: false, reason: `Unknown escape sequence '\\${escapeChar}'.` };
        }
      };

      const readEscapedCharacter = (options = {}) => {
        if (atEnd()) return { ok: false, value: "", reason: "Unexpected end of literal." };
        const first = advance();
        if (first !== "\\") {
          if (!isAsciiCharacter(first)) {
            return { ok: false, value: "", reason: "Only ASCII characters are supported in Mini-C literals." };
          }
          if (options.printableOnly !== false && !isPrintableAsciiCharacter(first)) {
            return {
              ok: false,
              value: "",
              reason: "Literal contains a non-printable ASCII character; use an escape sequence instead."
            };
          }
          return { ok: true, value: first };
        }
        if (atEnd()) return { ok: false, value: "", reason: "Incomplete escape sequence at end of literal." };
        const escapeChar = advance();

        const finishNumericEscape = (code, description) => {
          if (!Number.isFinite(code) || code < 0 || code > 255) {
            return { ok: false, value: "", reason: `${description} is outside the 0..255 byte range.` };
          }
          if (code === 0 && options.allowNull === false) {
            return { ok: false, value: "", reason: "Null escape '\\0' is not allowed in string literals." };
          }
          return { ok: true, value: String.fromCharCode(code) };
        };

        if (c99 && (escapeChar === "u" || escapeChar === "U")) {
          const hexLen = escapeChar === "u" ? 4 : 8;
          let hex = "";
          for (let i = 0; i < hexLen && !atEnd() && /[0-9a-fA-F]/.test(peek()); i += 1) {
            hex += advance();
          }
          if (hex.length !== hexLen) {
            return { ok: false, value: "", reason: `Universal character name '\\${escapeChar}' requires ${hexLen} hex digits.` };
          }
          const cp = parseInt(hex, 16);
          if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
            return { ok: false, value: "", reason: "Invalid universal character name code point." };
          }
          if (cp <= 0x7f) return finishNumericEscape(cp, "Universal character name");
          return { ok: true, value: String.fromCodePoint(cp) };
        }
        if (escapeChar === "x" || escapeChar === "X") {
          // C11 6.4.4.4: a hex escape consumes every hex digit in this token.
          const start = index;
          const limit = native ? source.length : start + 2;
          while (index < limit && /[0-9a-fA-F]/.test(peek())) advance();
          if (index === start) {
            return { ok: false, value: "", reason: "Hexadecimal escape '\\x' needs at least one digit." };
          }
          return finishNumericEscape(Number.parseInt(source.slice(start, index), 16), "Hexadecimal escape sequence");
        }

        if (/[0-7]/.test(escapeChar)) {
          let digits = escapeChar;
          while (digits.length < 3 && !atEnd() && /[0-7]/.test(peek())) digits += advance();
          return finishNumericEscape(Number.parseInt(digits, 8), `Escape sequence '\\${digits}'`);
        }

        if (native && escapeChar === "?") return { ok: true, value: "?" };
        return decodeEscape(escapeChar, options);
      };

      while (!atEnd()) {
        const ch = peek();
        if (/\s/.test(ch)) {
          advance();
          continue;
        }

        const tokenLine = line;
        const tokenColumn = column;

        if (ch === "/" && peek(1) === "/") {
          const annotation = allowAnnotations && peek(2) === "@" && !source.slice(lineStart, index).trim();
          const commentStart = index + 3;
          while (!atEnd() && peek() !== "\n") advance();
          if (annotation) addContractAnnotation(source.slice(commentStart, index), tokenLine, tokenColumn);
          continue;
        }

        if (ch === "#") {
          while (!atEnd() && peek() !== "\n") advance();
          continue;
        }

        if (ch === "/" && peek(1) === "*") {
          advance();
          advance();
          let depth = 1;
          let terminated = false;
          while (!atEnd() && depth > 0) {
            if (peek() === "/" && peek(1) === "*") {
              advance();
              advance();
              depth += 1;
              continue;
            }
            if (peek() === "*" && peek(1) === "/") {
              advance();
              advance();
              depth -= 1;
              if (depth === 0) {
                terminated = true;
                break;
              }
              continue;
            }
            advance();
          }
          if (!terminated) diagnostics.push(createDiagnostic("Unterminated block comment.", { line: tokenLine, column: tokenColumn }));
          continue;
        }

        if (ch === "\\" && readContractBuiltin(tokenLine, tokenColumn)) continue;

        if (isIdentifierStart(ch)) {
          let value = "";
          while (!atEnd() && isIdentifierPart(peek())) value += advance();
          if (native && value === "_Bool") value = "bool";
          const type = KEYWORDS.has(value) || (native && NATIVE_KEYWORDS.has(value)) || (c99 && C99_KEYWORDS.has(value)) ? "keyword" : "identifier";
          addToken(type, value, tokenLine, tokenColumn);
          continue;
        }

        if (c99 && ch === "<" && peek(1) === ":" && (peek(2) !== ":" || peek(3) === ":" || peek(3) === ">")) {
          advance(); advance(); addToken("punct", "[", tokenLine, tokenColumn); continue;
        }
        if (c99 && ch === ":" && peek(1) === ">") {
          advance(); advance(); addToken("punct", "]", tokenLine, tokenColumn); continue;
        }
        if (c99 && ch === "<" && peek(1) === "%") {
          advance(); advance(); addToken("punct", "{", tokenLine, tokenColumn); continue;
        }
        if (c99 && ch === "%" && peek(1) === ">") {
          advance(); advance(); addToken("punct", "}", tokenLine, tokenColumn); continue;
        }
        if (c99 && (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(peek(1))))) {
          const isHex = ch === "0" && (peek(1) === "x" || peek(1) === "X");
          if (isHex) {
            // C99 §6.4.4.2 hexadecimal floating-point constant: 0x[h].[h]p[+-]d[fFlL]
            let look = 2;
            while (/[0-9a-fA-F]/.test(peek(look))) look += 1;
            if (peek(look) === ".") {
              look += 1;
              while (/[0-9a-fA-F]/.test(peek(look))) look += 1;
            }
            if (peek(look) === "p" || peek(look) === "P") {
              let raw = advance() + advance();
              while (/[0-9a-fA-F]/.test(peek())) raw += advance();
              if (peek() === ".") {
                raw += advance();
                while (/[0-9a-fA-F]/.test(peek())) raw += advance();
              }
              raw += advance(); // p or P
              if (peek() === "+" || peek() === "-") raw += advance();
              while (/[0-9]/.test(peek())) raw += advance();
              let suffix = "";
              if (/[fFlL]/.test(peek())) suffix += advance();
              let isImag = false;
              if (/[iIjJ]/.test(peek())) {
                isImag = true;
                sawImaginary = true;
                suffix += advance();
                if (!/[fFlL]/.test(suffix) && /[fFlL]/.test(peek())) suffix += advance();
              }
              addToken(isImag ? "imaginary" : "float", raw + suffix, tokenLine, tokenColumn);
              continue;
            }
          }
          if (!isHex) {
            let look = 0;
            while (/[0-9]/.test(peek(look))) look += 1;
            const hasDot = peek(look) === ".";
            if (hasDot) {
              look += 1;
              while (/[0-9]/.test(peek(look))) look += 1;
            }
            const hasExp = peek(look) === "e" || peek(look) === "E";
            if (hasDot || hasExp) {
              let raw = "";
              while (/[0-9]/.test(peek())) raw += advance();
              if (peek() === ".") {
                raw += advance();
                while (/[0-9]/.test(peek())) raw += advance();
              }
              if (peek() === "e" || peek() === "E") {
                raw += advance();
                if (peek() === "+" || peek() === "-") raw += advance();
                while (/[0-9]/.test(peek())) raw += advance();
              }
              let suffix = "";
              if (/[fFlL]/.test(peek())) suffix += advance();
              let isImag = false;
              if (/[iIjJ]/.test(peek())) {
                isImag = true;
                sawImaginary = true;
                suffix += advance();
                if (!/[fFlL]/.test(suffix) && /[fFlL]/.test(peek())) suffix += advance();
              }
              addToken(isImag ? "imaginary" : "float", raw + suffix, tokenLine, tokenColumn);
              continue;
            }
          }
        }
        if (/[0-9]/.test(ch)) {
          let value = "";
          const isHexInt = ch === "0" && (peek(1) === "x" || peek(1) === "X");
          const isBinInt = native && ch === "0" && (peek(1) === "b" || peek(1) === "B");
          if (isHexInt) {
            value += advance();
            value += advance();
            while (!atEnd() && /[0-9a-fA-F]/.test(peek())) value += advance();
          } else if (isBinInt) {
            value += advance();
            value += advance();
            while (!atEnd() && /[01]/.test(peek())) value += advance();
          } else {
            while (!atEnd() && /[0-9]/.test(peek())) value += advance();
          }
          let hadIntSuffix = false;
          if (native) {
            while (!atEnd() && /[uUlL]/.test(peek())) {
              hadIntSuffix = true;
              value += advance();
            }
          }
          if (c99 && /[iIjJ]/.test(peek()) && !hadIntSuffix) {
            if (isHexInt && value.length <= 2) {
              diagnostics.push(createDiagnostic("Hexadecimal literal requires at least one hex digit.", { line: tokenLine, column: tokenColumn }));
              while (!atEnd() && /[a-zA-Z0-9_]/.test(peek())) advance();
              continue;
            }
            sawImaginary = true;
            let imagSuffix = advance();
            if (/[fFlL]/.test(peek())) imagSuffix += advance();
            addToken("imaginary", value + imagSuffix, tokenLine, tokenColumn);
            continue;
          }
          addToken("number", value, tokenLine, tokenColumn);
          continue;
        }

        if (ch === "'") {
          advance();
          if (atEnd() || peek() === "\n") {
            diagnostics.push(createDiagnostic("Unterminated character literal.", { line: tokenLine, column: tokenColumn }));
            continue;
          }
          const literal = readEscapedCharacter();
          if (!literal.ok) {
            diagnostics.push(createDiagnostic(literal.reason || "Invalid character literal.", { line: tokenLine, column: tokenColumn }));
            continue;
          }
          if (!match("'")) {
            diagnostics.push(createDiagnostic("Invalid character literal (expected closing quote).", { line: tokenLine, column: tokenColumn }));
            while (!atEnd() && peek() !== "\n" && peek() !== "'") advance();
            if (peek() === "'") advance();
            continue;
          }
          const code = (literal.value && literal.value.length > 0) ? literal.value.charCodeAt(0) : 0;
          addToken("char", `${code | 0}`, tokenLine, tokenColumn);
          continue;
        }

        if (ch === "\"") {
          advance();
          let value = "";
          let terminated = false;
          let invalidReason = "";
          while (!atEnd()) {
            if (peek() === "\"") {
              advance();
              terminated = true;
              break;
            }
            if (peek() === "\n") break;
            const literal = readEscapedCharacter({ allowNull: false });
            if (!literal.ok) {
              invalidReason = literal.reason || "Invalid string literal.";
              break;
            }
            value += literal.value;
          }
          if (invalidReason) {
            diagnostics.push(createDiagnostic(invalidReason, { line: tokenLine, column: tokenColumn }));
            while (!atEnd() && peek() !== "\n" && peek() !== "\"") advance();
            if (peek() === "\"") advance();
            continue;
          }
          if (!terminated) {
            diagnostics.push(createDiagnostic("Unterminated string literal.", { line: tokenLine, column: tokenColumn }));
            while (!atEnd() && peek() !== "\n" && peek() !== "\"") advance();
            if (peek() === "\"") advance();
            continue;
          }
          addToken("string", value, tokenLine, tokenColumn);
          continue;
        }

        let matched = false;
        for (let i = 0; i < MULTI_CHAR_PUNCT.length; i += 1) {
          const op = MULTI_CHAR_PUNCT[i];
          if (match(op)) {
            addToken("punct", op, tokenLine, tokenColumn);
            matched = true;
            break;
          }
        }
        if (matched) continue;

        if (SINGLE_CHAR_PUNCT.has(ch)) {
          advance();
          addToken("punct", ch, tokenLine, tokenColumn);
          continue;
        }

        diagnostics.push(createDiagnostic(translateText("Unexpected character '{ch}'.", { ch }), { line: tokenLine, column: tokenColumn }));
        advance();
      }

      addToken("eof", "", line, column);
      return { tokens, diagnostics, sawImaginary };
    }

    function createParser(tokens, { native = false, c99 = false } = {}) {
      let position = 0;
      let enclosingFunction = null;
      const diagnostics = [];
      const warnings = [];
      const typedefNames = new Set();
      const constantTypedefTypes = new Map();
      const completeRecordLayouts = new Map();
      const functionTypedefNames = new Set();
      const tagScopes = [new Map()];
      const fileTagNames = new Set();
      const structs = [];
      let nextLocalTag = 0;
      const isRecordKeyword = token => token?.type === "keyword" && (token.value === "struct" || token.value === "union");

      const findLastMatch = (list, predicate) => {
        for (let i = list.length - 1; i >= 0; i -= 1) {
          if (predicate(list[i])) return list[i];
        }
        return undefined;
      };

      function registerTag(name, token, declaration = false) {
        if (!name || !native) return name;
        const scope = tagScopes[tagScopes.length - 1];
        const binding = declaration ? scope.get(name) : findLastMatch(tagScopes, table => table.has(name))?.get(name);
        if (binding) {
          if (binding.kind !== token.value) {
            diagnostics.push(createDiagnostic(`Tag '${name}' was already declared as '${binding.kind}'.`, token, "parse"));
          } else if (declaration && token.value === "enum") {
            diagnostics.push(createDiagnostic(`Duplicate enum definition '${name}'.`, token, "parse"));
          }
          return binding.name;
        }
        // The suffix cannot occur in a source identifier. Preserve distinct
        // lexical types in the shared table used by semantic analysis.
        const normalized = normalizeTypeName(name);
        const firstFileTag = tagScopes.length === 1 && !fileTagNames.has(normalized);
        const internalName = firstFileTag ? name : `${name}@${++nextLocalTag}`;
        if (tagScopes.length === 1) fileTagNames.add(normalized);
        if (token.value === "enum" && !declaration) diagnostics.push(createDiagnostic(`Undefined enum tag '${name}'.`, token, "parse"));
        scope.set(name, { name: internalName, kind: token.value });
        return internalName;
      }

      const current = () => tokens[position] || tokens[tokens.length - 1];
      const previous = () => tokens[Math.max(0, position - 1)] || tokens[0];
      const peekToken = (offset = 0) => tokens[Math.min(tokens.length - 1, Math.max(0, position + offset))] || tokens[tokens.length - 1];
      const atEnd = () => current().type === "eof";
      const advance = () => {
        if (!atEnd()) position += 1;
        return previous();
      };
      const check = (type, value = null) => {
        const token = current();
        if (!token || token.type !== type) return false;
        if (value == null) return true;
        return token.value === value;
      };
      const match = (type, value = null) => {
        if (!check(type, value)) return false;
        advance();
        return true;
      };
      const consume = (type, value, message) => {
        if (check(type, value)) return advance();
        diagnostics.push(createDiagnostic(message, current(), "parse"));
        return null;
      };
      const MAX_PARSER_NESTING = 128;
      const PARSER_NESTING_LIMIT = Symbol("parser nesting limit");
      const parserNesting = Object.create(null);
      let parserNestingErrorReported = false;
      function withParserNesting(kind, parse) {
        const depth = parserNesting[kind] || 0;
        if (depth >= MAX_PARSER_NESTING) {
          if (!parserNestingErrorReported) {
            parserNestingErrorReported = true;
            diagnostics.push(createDiagnostic(
              `Maximum parser nesting depth (${MAX_PARSER_NESTING}) exceeded.`,
              current(),
              "parse"
            ));
          }
          throw PARSER_NESTING_LIMIT;
        }
        parserNesting[kind] = depth + 1;
        try {
          return parse();
        } finally {
          parserNesting[kind] = depth;
        }
      }

      function synchronizeStatement() {
        while (!atEnd()) {
          if (previous().value === ";") return;
          if (check("punct", "}")) return;
          advance();
        }
      }

      function synchronizeTopLevel() {
        while (!atEnd()) {
          if (previous().value === ";" || previous().value === "}") return;
          advance();
        }
      }

      function isTypeToken(token, allowVoid = true) {
        if (!token) return false;
        if (token.type === "identifier") {
          return isVisibleTypedef(String(token.value || "").trim());
        }
        if (token.type === "keyword" && token.value === "enum") return true;
        if (isRecordKeyword(token)) {
          return peekToken(1)?.type === "identifier" || (c99 && peekToken(1)?.value === "{") || isGccAttributeKeyword(peekToken(1));
        }
        if (token.type !== "keyword") return false;
        if (c99 && (token.value === "float" || token.value === "double" || token.value === "_Complex" || token.value === "_Imaginary")) return true;
        if (native && INTEGER_SPECIFIERS.has(token.value)) return true;
        const normalized = normalizeTypeName(token.value);
        return allowVoid ? FUNCTION_RETURN_TYPES.has(normalized) : DECLARATION_TYPES.has(normalized);
      }

      function isGccAttributeKeyword(token = current()) {
        return native && token?.type === "keyword" && (token.value === "__attribute__" || token.value === "__attribute");
      }

      function isAsmKeyword(token = current()) {
        return native && token?.type === "keyword" && (token.value === "asm" || token.value === "__asm" || token.value === "__asm__");
      }

      function parseGccAttributes() {
        const attrs = [];
        while (isGccAttributeKeyword()) {
          advance();
          if (!match("punct", "(") || !match("punct", "(")) {
            diagnostics.push(createDiagnostic("Expected '((' after '__attribute__'.", current(), "parse"));
            break;
          }
          while (!atEnd() && !check("punct", ")")) {
            const rawTok = current();
            if (rawTok?.type !== "identifier" && rawTok?.type !== "keyword") {
              if (match("punct", ",")) continue;
              break;
            }
            const rawName = String(advance().value || "");
            const name = rawName.replace(/^__+|__+$/g, "");
            const args = [];
            if (match("punct", "(")) {
              while (!atEnd() && !check("punct", ")")) {
                if (check("string")) {
                  args.push(advance().value);
                } else if (check("number")) {
                  const conv = convertIntegerLiteral(advance().value, native);
                  args.push(conv.ok ? conv.value : 0);
                } else if (check("identifier") || check("keyword")) {
                  args.push(advance().value);
                } else {
                  advance();
                }
                match("punct", ",");
              }
              match("punct", ")");
            }
            attrs.push({ name, rawName, args });
            match("punct", ",");
          }
          match("punct", ")");
          match("punct", ")");
        }
        return attrs;
      }

      function parseConcatStringLiteral() {
        if (!check("string")) return "";
        let value = "";
        while (check("string")) {
          value += String(advance().value ?? "");
        }
        return value;
      }

      function parseInlineAsmStatement(isTopLevel = false) {
        const asmTok = advance();
        let isVolatile = false;
        while (match("keyword", "volatile") || match("keyword", "__volatile__")) {
          isVolatile = true;
        }
        consume("punct", "(", "Expected '(' after inline assembly keyword.");
        const template = parseConcatStringLiteral();
        const outputs = [];
        const inputs = [];
        const clobbers = [];
        if (!isTopLevel && match("punct", ":")) {
          while (!atEnd() && !check("punct", ":") && !check("punct", ")")) {
            const constraint = check("string") ? advance().value : "";
            consume("punct", "(", "Expected '(' after inline asm output constraint.");
            const expr = parseExpression();
            consume("punct", ")", "Expected ')' after inline asm output operand.");
            outputs.push({ constraint, expression: expr });
            if (!match("punct", ",")) break;
          }
          if (match("punct", ":")) {
            while (!atEnd() && !check("punct", ":") && !check("punct", ")")) {
              const constraint = check("string") ? advance().value : "";
              consume("punct", "(", "Expected '(' after inline asm input constraint.");
              const expr = parseExpression();
              consume("punct", ")", "Expected ')' after inline asm input operand.");
              inputs.push({ constraint, expression: expr });
              if (!match("punct", ",")) break;
            }
            if (match("punct", ":")) {
              while (!atEnd() && !check("punct", ")")) {
                if (check("string")) clobbers.push(advance().value);
                else advance();
                if (!match("punct", ",")) break;
              }
            }
          }
        }
        consume("punct", ")", "Expected ')' after inline assembly operands.");
        consume("punct", ";", "Expected ';' after inline assembly statement.");
        if (isTopLevel) {
          return { type: "top_level_asm", template, line: asmTok.line, column: asmTok.column };
        }
        return {
          type: "inline_asm",
          volatile: isVolatile,
          template,
          outputs,
          inputs,
          clobbers,
          line: asmTok.line,
          column: asmTok.column
        };
      }

      function isTypeQualifier(token = current()) {
        return token?.type === "keyword" && (token.value === "const" || (native && token.value === "volatile") || (c99 && token.value === "restrict"));
      }

      function isFileSpecifier() {
        return native && (check("keyword", "extern") || check("keyword", "static") || check("keyword", "inline"));
      }

      function parseTypeSpecifier(options = {}) {
        const allowVoid = options.allowVoid !== false;
        const allowConst = options.allowConst !== false;
        let isConst = false;
        let isVolatile = false;
        let storageClass = "";
        let isInline = false;
        let constToken = null;

        function readSpecifiers() {
          while ((allowConst && isTypeQualifier()) || (options.fileScope && isFileSpecifier())
            || (native && options.blockScope && check("keyword", "static"))) {
            const token = advance();
            if (token.value === "const") {
              isConst = true;
              constToken = token;
            } else if (token.value === "volatile") isVolatile = true;
            else if (c99 && token.value === "restrict") { /* accepted C99 qualifier */ }
            else if (token.value === "inline") isInline = true;
            else if (storageClass) diagnostics.push(createDiagnostic("Multiple storage classes in one declaration.", token, "parse"));
            else storageClass = token.value;
            if (!native) break;
          }
        }
        readSpecifiers();

        let typeToken = null;
        let baseTypeName = "";
        let typeofExpr = null;
        if (native && (match("keyword", "typeof") || match("keyword", "__typeof__"))) {
          typeToken = previous();
          consume("punct", "(", "Expected '(' after 'typeof'.");
          if (isTypeToken(current(), true)) {
            const inner = parseTypeSpecifier({ allowVoid: true, allowConst: true });
            baseTypeName = inner.typeName || "int";
          } else {
            typeofExpr = parseExpression();
            baseTypeName = "int";
          }
          consume("punct", ")", "Expected ')' after 'typeof' operand.");
        } else if (native && check("keyword", "enum") && (peekToken(1).value === "{" || (peekToken(1).type === "identifier" && peekToken(2).value === "{"))) {
          typeToken = current();
          parseEnumItem(false);
          baseTypeName = "int";
        } else if (check("keyword", "enum")) {
          typeToken = advance();
          if (check("identifier")) registerTag(advance().value, typeToken);
          baseTypeName = "int";
        } else if (native && isRecordKeyword(current()) && (peekToken(2).value === "{" || (c99 && peekToken(1).value === "{") || isGccAttributeKeyword(peekToken(1)))) {
          typeToken = current();
          const record = withParserNesting("record", () => parseStructItem(false));
          structs.push(record);
          baseTypeName = normalizeTypeName(`${typeToken.value} ${record.name}`);
        } else if (isRecordKeyword(current())) {
          const structToken = advance();
          const structNameToken = consume("identifier", null, `Expected tag name after '${structToken.value}'.`);
          const structName = String(structNameToken?.value || "").trim();
          const resolved = registerTag(structName, structToken, check("punct", ";"));
          typeToken = structToken;
          baseTypeName = normalizeTypeName(`${structToken.value} ${resolved || "__error_struct"}`);
        } else if (check("identifier") && isVisibleTypedef(String(current().value || "").trim())) {
          typeToken = advance();
          baseTypeName = normalizeTypeName(typeToken.value);
        } else if (c99 && (
          (check("keyword", "_Complex") || check("keyword", "_Imaginary"))
          || ((check("keyword", "float") || check("keyword", "double")) && (peekToken(1)?.value === "_Complex" || peekToken(1)?.value === "_Imaginary"))
          || (check("keyword", "long") && peekToken(1)?.value === "double" && (peekToken(2)?.value === "_Complex" || peekToken(2)?.value === "_Imaginary"))
        )) {
          typeToken = current();
          let floatBase = "double";
          while (check("keyword", "_Complex") || check("keyword", "_Imaginary")
            || check("keyword", "float") || check("keyword", "double") || check("keyword", "long")) {
            const part = advance().value;
            if (part === "float") floatBase = "float";
            else if (part === "double") floatBase = "double";
          }
          baseTypeName = floatBase === "float" ? "struct __wm_cfloat" : "struct __wm_cdouble";
        } else if (c99 && check("keyword", "long") && peekToken(1)?.type === "keyword" && peekToken(1)?.value === "double") {
          typeToken = advance();
          advance();
          baseTypeName = "double";
        } else if (native && check("keyword") && INTEGER_SPECIFIERS.has(current().value)) {
          typeToken = current();
          const parts = new Set();
          let longCount = 0;
          let invalid = false;
          while (check("keyword") && INTEGER_SPECIFIERS.has(current().value)) {
            const part = advance().value;
            if (part === "long") longCount += 1;
            if (parts.has(part) && (part !== "long" || longCount > 2)) invalid = true;
            parts.add(part);
            readSpecifiers();
          }
          if (invalid || (parts.has("signed") && parts.has("unsigned"))
            || (parts.has("long") && parts.has("short"))
            || (parts.has("char") && (parts.has("short") || parts.has("long") || parts.has("int")))) {
            diagnostics.push(createDiagnostic("Unsupported or conflicting integer type specifiers.", typeToken, "parse"));
          }
          const base = longCount === 2 ? "long long" : ["char", "short", "long"].find(part => parts.has(part)) || "int";
          baseTypeName = parts.has("unsigned") ? "unsigned " + base
            : base === "char" && parts.has("signed") ? "signed char" : base;
        } else if (check("keyword") && isTypeToken(current(), allowVoid)) {
          typeToken = advance();
          baseTypeName = normalizeTypeName(typeToken.value);
        }

        if (typeToken) {
          if (native) readSpecifiers();
          let pointerDepth = 0;
          let topLevelConst = isConst;
          let constMask = isConst ? 1 : 0;
          while (match("punct", "*")) {
            pointerDepth += 1;
            // C99 §6.7.5.1: qualifiers before '*' apply to the pointee, not the pointer object.
            if (c99) {
              constMask <<= 1;
              topLevelConst = false;
              while (isTypeQualifier()) {
                const q = advance();
                if (q.value === "const") {
                  topLevelConst = true;
                  constMask |= 1;
                }
              }
            }
          }
          const functionTypedef = functionTypedefNames.has(baseTypeName);
          const effectivePointerDepth = functionTypedef
            ? Math.max(0, pointerDepth - 1)
            : pointerDepth;
          return {
            typeName: effectivePointerDepth > 0 ? pointerTypeName(baseTypeName, effectivePointerDepth) : baseTypeName,
            pointerDepth,
            baseTypeName,
            isConst: topLevelConst,
            pointeeConst: pointerDepth > 0 && (c99 ? ((constMask & 2) !== 0) : isConst),
            constMask,
            isVolatile,
            storageClass,
            isInline,
            typeToken,
            constToken,
            ...(typeofExpr ? { typeofExpr } : {})
          };
        }

        diagnostics.push(createDiagnostic("Expected type specifier.", current(), "parse"));
        if (!atEnd()) advance();
        return {
          typeName: "int",
          baseTypeName: "int",
          pointerDepth: 0,
          isConst,
          typeToken: constToken || previous(),
          constToken
        };
      }

      function parseProgram() {
        const functions = [];
        const prototypes = [];
        const globals = [];
        const typedefs = [];
        const topLevelAsm = [];
        const functionLinkage = new Map();
        let pendingContracts = [];
        try {
          while (!atEnd()) {
            if (check("eof")) break;
            if (isFunctionAnnotation()) {
              pendingContracts.push(parseContractAssert(advance()));
              continue;
            }
            const startPos = position;
            const topLevelItem = parseTopLevelItem();
            const progressed = position > startPos;
            if (progressed && topLevelItem) {
              if (native && (topLevelItem.type === "prototype" || topLevelItem.type === "function")) {
                const { name, storageClass } = topLevelItem;
                if (storageClass === "static" && functionLinkage.get(name) === "external") {
                  diagnostics.push(createDiagnostic(`Conflicting linkage for function '${name}'.`, topLevelItem, "semantic"));
                }
                if (!functionLinkage.has(name)) functionLinkage.set(name, storageClass === "static" ? "internal" : "external");
              }
              if (topLevelItem.type === "function") {
                topLevelItem.body.statements = pendingContracts.concat(topLevelItem.body.statements);
                functions.push(topLevelItem);
              } else {
                if (pendingContracts.length) warnDanglingContract(pendingContracts[0]);
                if (topLevelItem.type === "prototype") prototypes.push(topLevelItem);
                else if (topLevelItem.type === "declaration") globals.push(topLevelItem);
                else if (topLevelItem.type === "declaration_list") {
                  for (const declaration of topLevelItem.declarations) globals.push(declaration);
                }
                else if (topLevelItem.type === "struct_decl") structs.push(topLevelItem);
                else if (topLevelItem.type === "typedef_decl") typedefs.push(topLevelItem);
                else if (topLevelItem.type === "top_level_asm") topLevelAsm.push(topLevelItem);
              }
              pendingContracts = [];
            }
            else if (!progressed) {
              diagnostics.push(createDiagnostic("Parser stalled at top level; skipping token.", current(), "parse"));
              if (!atEnd()) advance();
            } else {
              synchronizeTopLevel();
            }
          }
        } catch (error) {
          if (error !== PARSER_NESTING_LIMIT) throw error;
        }
        if (pendingContracts.length) warnDanglingContract(pendingContracts[0]);
        return { type: "program", functions, prototypes, globals, structs, typedefs, ...(topLevelAsm.length ? { topLevelAsm } : {}) };
      }

      function isFunctionAnnotation() {
        return current()?.annotation === true && (check("keyword", "requires") || check("keyword", "ensures"));
      }

      function warnDanglingContract(contract) {
        warnings.push(createDiagnostic("Dangling function contract annotation without a following function definition.", contract, "preprocess"));
      }

      function parsePrototypeFromHeader(returnType, nameToken, params, isVariadic) {
        return {
          type: "prototype",
          name: nameToken?.value || "__error",
          returnType,
          params,
          isVariadic,
          line: nameToken?.line || current().line,
          column: nameToken?.column || current().column
        };
      }

      function parseTopLevelItem() {
        while (native && match("keyword", "__extension__")) { /* GCC extension marker */ }
        if (isAsmKeyword()) return parseInlineAsmStatement(true);
        const leadingAttrs = parseGccAttributes();
        if (check("keyword", "_Static_assert")) return parseStaticAssertion();
        if (check("keyword", "typedef")) return parseTypedefItem();
        if (!native && check("keyword", "enum")) return parseEnumItem();
        if (isRecordKeyword(current())) {
          const lookaheadName = peekToken(1);
          const lookaheadBody = peekToken(2);
          if (lookaheadName?.type === "identifier" && ((!native && lookaheadBody?.value === "{") || lookaheadBody?.value === ";")) {
            return parseStructItem();
          }
        }
        if (!isTypeToken(current(), true) && !isTypeQualifier() && !isFileSpecifier() && !(native && (check("keyword", "typeof") || check("keyword", "__typeof__")))) {
          diagnostics.push(createDiagnostic("Expected top-level declaration or function definition.", current(), "parse"));
          if (!atEnd()) advance();
          return null;
        }

        const tagDefinition = isRecordKeyword(current()) || check("keyword", "enum");
        const typeSpec = parseTypeSpecifier({ allowVoid: true, allowConst: true, fileScope: true });
        if (native && tagDefinition && match("punct", ";")) return { type: "empty" };
        const midAttrs = parseGccAttributes();
        const combinedAttrs = leadingAttrs.concat(midAttrs);
        if (combinedAttrs.length) typeSpec.attributes = combinedAttrs;
        const returnOrDeclType = typeSpec.typeName;
        if (startsGroupedPointer()) return parseDeclarationList(typeSpec, null, true, true);
        let nameToken;
        if (startsParenthesizedScalar()) {
          let parenDepth = 0;
          while (match("punct", "(")) parenDepth += 1;
          nameToken = consume("identifier", null, "Expected identifier after type specifier.");
          const innerArray = nameToken ? parseArrayLengthSpec(typeSpec.typeToken, nameToken.value, { elementType: typeSpec.typeName }) : null;
          while (parenDepth > 0) {
            consume("punct", ")", "Expected ')' after declarator.");
            parenDepth -= 1;
          }
          if (!nameToken) return null;
          const outerArray = check("punct", "[")
            ? parseArrayLengthSpec(typeSpec.typeToken, nameToken.value, { elementType: typeSpec.typeName })
            : null;
          const combinedArray = (innerArray && outerArray)
            ? {
                ...outerArray,
                isVla: Boolean(innerArray.isVla || outerArray.isVla),
                arrayShape: [...innerArray.arrayShape, ...outerArray.arrayShape]
              }
            : (innerArray || outerArray);
          if (combinedArray) {
            return parseDeclarationList({ ...typeSpec, groupedArray: combinedArray }, nameToken, true, true);
          }
        } else {
          nameToken = consume("identifier", null, "Expected identifier after type specifier.");
        }
        if (!nameToken) return null;

        if (match("punct", "(")) {
          const routine = withOrdinaryScope(() => parseRoutineHeader(returnOrDeclType, nameToken));
          routine.storageClass = typeSpec.storageClass;
          routine.returnIsConst = typeSpec.isConst;
          if (typeSpec.attributes?.length || routine.attributes?.length) {
            routine.attributes = (typeSpec.attributes || []).concat(routine.attributes || []);
          }
          return routine;
        }

        return native
          ? parseDeclarationList(typeSpec, nameToken, true, true)
          : parseDeclarationFromHeader(typeSpec, nameToken, true, true);
      }

      function parseRoutineHeader(returnOrDeclType, nameToken) {
        const { params, isVariadic } = parseParameters();
        consume("punct", ")", "Expected ')' after function parameters.");
        const trailingAttrs = parseGccAttributes();
        const headerContracts = [];
        while (isFunctionAnnotation()) headerContracts.push(parseContractAssert(advance()));
        if (match("punct", ";")) {
          if (headerContracts.length) warnDanglingContract(headerContracts[0]);
          const proto = parsePrototypeFromHeader(returnOrDeclType, nameToken, params, isVariadic);
          if (trailingAttrs.length && proto) proto.attributes = trailingAttrs;
          return proto;
        }
        if (native) {
          for (const param of params) {
            if (param.unnamed) diagnostics.push(createDiagnostic("Expected parameter name.", param, "parse"));
          }
        }
        if (native) enclosingFunction = { name: nameToken.value, usesName: false };
        // Parameters in a definition share the scope of the outermost block.
        const body = parseBlockBody();
        // C99 6.4.2.2 gives each function its own static const char array.
        if (enclosingFunction?.usesName) {
          const { line, column, value } = nameToken;
          const length = value.length + 1;
          body.statements.unshift({
            type: "declaration", storage: "local", storageClass: "static", declarationKind: "array",
            valueType: "char", isConst: true, arrayShape: [length], arrayLength: length, name: "__func__",
            initializer: { type: "string_literal", value, line, column }, line, column
          });
        }
        enclosingFunction = null;
        if (headerContracts.length) body.statements = headerContracts.concat(body.statements);
        return {
          type: "function",
          name: nameToken.value,
          returnType: returnOrDeclType,
          params,
          isVariadic,
          ...(trailingAttrs.length ? { attributes: trailingAttrs } : {}),
          body,
          line: nameToken.line || current().line,
          column: nameToken.column || current().column
        };
      }

      const enumConstants = new Map();
      const ordinaryScopes = [];

      function withOrdinaryScope(parse) {
        if (!native) return parse();
        ordinaryScopes.push(new Map());
        tagScopes.push(new Map());
        try {
          return parse();
        } finally {
          ordinaryScopes.pop();
          tagScopes.pop();
        }
      }

      function noteOrdinaryName(token) {
        if (!native || !token) return;
        const scope = ordinaryScopes[ordinaryScopes.length - 1];
        if (scope?.get(token.value) != null) diagnostics.push(createDiagnostic(`Identifier '${token.value}' conflicts with an enumerator.`, token, "parse"));
        scope?.set(token.value, null);
      }

      function isVisibleTypedef(name) {
        return typedefNames.has(name) && !ordinaryScopes.some(scope => scope.has(name));
      }

      function resolveConstantType(typeName) {
        const base = typeName.replace(/\*+$/, "");
        const target = constantTypedefTypes.get(base);
        return target ? target + typeName.slice(base.length) : typeName;
      }

      function isVisibleEnumerator(name) {
        return enumeratorValue(name) != null;
      }

      function enumeratorValue(name) {
        const local = findLastMatch(ordinaryScopes, scope => scope.has(name));
        return local ? local.get(name) : enumConstants.get(name);
      }

      function parseEnumItem(consumeSemicolon = true) {
        const enumToken = consume("keyword", "enum", "Expected 'enum'.");
        let enumName = "";
        if (check("identifier")) enumName = String(advance().value || "").trim();
        consume("punct", "{", "Expected '{' to start the enumerator list.");
        let nextValue = 0;
        const members = [];
        while (!atEnd() && !check("punct", "}")) {
          const nameToken = consume("identifier", null, "Expected enumerator name.");
          if (!nameToken) break;
          const memberName = String(nameToken.value || "").trim();
          if (match("punct", "=")) {
            if (native) {
              const start = current();
              const value = evaluateIntegerConstant(parseConditional());
              if (!fitsSignedWord(value)) {
                diagnostics.push(createDiagnostic("Expected a supported integer constant expression after '=' in an enumerator.", start, "parse"));
              }
              nextValue = Number.isFinite(value) ? value : 0;
            } else {
              const valueToken = consume("number", null, "Expected a constant value after '=' in an enumerator.");
              if (valueToken) {
                const converted = convertIntegerLiteral(valueToken.value);
                if (!converted.ok) diagnostics.push(createDiagnostic(converted.reason, valueToken, "parse"));
                else nextValue = converted.value | 0;
              }
            }
          } else if (native && !fitsSignedWord(nextValue)) {
            diagnostics.push(createDiagnostic("Implicit enumerator value is outside the signed integer range.", nameToken, "parse"));
            nextValue = 0;
          }
          const constants = ordinaryScopes[ordinaryScopes.length - 1] || enumConstants;
          if (constants.has(memberName)) {
            diagnostics.push(createDiagnostic(translateText("Duplicate enumerator '{name}'.", { name: memberName }), nameToken, "parse"));
          }
          constants.set(memberName, nextValue | 0);
          members.push({ name: memberName, value: nextValue | 0 });
          nextValue = (nextValue | 0) + 1;
          if (!match("punct", ",")) break;
        }
        consume("punct", "}", "Expected '}' to close the enumerator list.");
        if (consumeSemicolon) consume("punct", ";", "Expected ';' after an enum declaration.");
        registerTag(enumName, enumToken, true);
        return { type: "enum_declaration", name: enumName, members, line: enumToken.line, column: enumToken.column };
      }

      function parseStructItem(consumeSemicolon = true) {
        const structToken = advance();
        const preAttrs = parseGccAttributes();
        const nameToken = (c99 && check("punct", "{"))
          ? { value: `__anon_record_${++nextLocalTag}`, line: structToken.line, column: structToken.column }
          : consume("identifier", null, "Expected tag name.");
        const structName = registerTag(nameToken?.value || "__error_struct", structToken, true);
        if (match("punct", ";")) {
          return {
            type: "struct_decl",
            isUnion: structToken.value === "union",
            name: structName,
            fields: [],
            forward: true,
            line: structToken?.line || current().line,
            column: structToken?.column || current().column
          };
        }
        consume("punct", "{", "Expected '{' to start struct body.");
        const fields = [];
        let sawFlexibleMember = false;
        function addField(typeName, isConst, fieldSpec = null) {
          const unnamed = native && check("punct", ":");
          const pointer = startsGroupedPointer() ? parseGroupedPointer({ typeName, typeToken: current() }, false) : null;
          let token = null;
          if (unnamed) token = current();
          else if (pointer) token = pointer.nameToken;
          else if (startsParenthesizedScalar()) {
            let depth = 0;
            while (match("punct", "(")) depth += 1;
            token = consume("identifier", null, "Expected struct field name.");
            while (depth > 0) { consume("punct", ")", "Expected ')' after declarator."); depth -= 1; }
          } else {
            token = consume("identifier", null, "Expected struct field name.");
          }
          if (!token) return false;
          if (sawFlexibleMember) {
            diagnostics.push(createDiagnostic("A flexible array member must be the last field of a struct.", token, "parse"));
          }
          if (pointer) {
            typeName = pointer.valueType;
            isConst = pointer.isConst;
          }
          const array = pointer?.arraySpec || (!unnamed && native && parseArrayLengthSpec(token, token.value, { allowOmittedLeading: c99, elementType: typeName }));
          const flexibleArray = Boolean(c99 && array && array.arrayShape.length === 1 && array.arrayShape[0] === 0);
          if (flexibleArray) {
            if (structToken.value === "union") {
              diagnostics.push(createDiagnostic("A flexible array member is not allowed in a union.", token, "parse"));
            }
            if (!fields.some(f => f.name)) {
              diagnostics.push(createDiagnostic("A struct with a flexible array member must have at least one other named member.", token, "parse"));
            }
            sawFlexibleMember = true;
          }
          if (pointer?.arraySpec && !array.arrayShape[0] && !flexibleArray) diagnostics.push(createDiagnostic("An array member requires an explicit length.", token, "parse"));
          let bitWidth = null;
          if (native && match("punct", ":")) {
            const base = resolveConstantType(typeName);
            const limit = base === "bool" ? 1 : 32;
            bitWidth = evaluateIntegerConstant(parseConditional());
            if (!["bool", "int", "unsigned int"].includes(base) || array) {
              diagnostics.push(createDiagnostic("A bit-field requires a bool, int or unsigned int base type.", token, "parse"));
            }
            if (!Number.isInteger(bitWidth) || bitWidth < 0 || bitWidth > limit || (!unnamed && bitWidth === 0)) {
              diagnostics.push(createDiagnostic("Invalid bit-field width for the declared type.", token, "parse"));
              bitWidth = 0;
            }
          }
          fields.push({ type: "field", name: unnamed ? "" : token.value, valueType: typeName, isConst, pointeeConst: fieldSpec?.pointeeConst === true, constMask: fieldSpec?.constMask || 0, bitWidth,
            flexibleArray, arrayShape: array?.arrayShape || [], line: token.line, column: token.column });
          return true;
        }
        while (!atEnd() && !check("punct", "}")) {
          if (check("keyword", "_Static_assert")) {
            parseStaticAssertion();
            continue;
          }
          const fieldType = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          if (!addField(fieldType.typeName, fieldType.isConst, fieldType)) break;
          while (native && match("punct", ",")) {
            let pointerDepth = 0;
            while (match("punct", "*")) pointerDepth += 1;
            const base = fieldType.baseTypeName;
            const depth = functionTypedefNames.has(base) ? Math.max(0, pointerDepth - 1) : pointerDepth;
            const extraConstMask = depth > 0 && fieldType.pointeeConst ? (1 << depth) : (fieldType.isConst ? 1 : 0);
            if (!addField(depth > 0 ? pointerTypeName(base, depth) : base, depth > 0 ? false : fieldType.isConst, { pointeeConst: depth > 0 && (extraConstMask & 2) !== 0, constMask: extraConstMask })) break;
          }
          consume("punct", ";", "Expected ';' after struct field declaration.");
        }
        consume("punct", "}", "Expected '}' after struct body.");
        const postAttrs = parseGccAttributes();
        const structAttrs = preAttrs.concat(postAttrs);
        const packed = structAttrs.some((a) => a.name === "packed");
        const alignedAttr = structAttrs.find((a) => a.name === "aligned");
        const alignOverride = (alignedAttr && Number.isFinite(Number(alignedAttr.args[0])) && Number(alignedAttr.args[0]) > 0)
          ? (Number(alignedAttr.args[0]) | 0)
          : 0;
        if (consumeSemicolon) consume("punct", ";", "Expected ';' after struct declaration.");
        if (native) {
          const layout = layoutRecord(fields, structToken.value === "union", resolveConstantType, completeRecordLayouts, true, { packed, alignOverride });
          if (layout) completeRecordLayouts.set(normalizeTypeName(structName), layout);
        }
        return {
          type: "struct_decl",
          isUnion: structToken.value === "union",
          name: structName,
          fields,
          forward: false,
          ...(structAttrs.length ? { attributes: structAttrs, packed, alignOverride } : {}),
          line: structToken?.line || current().line,
          column: structToken?.column || current().column
        };
      }

      function parseTypedefItem() {
        const typedefToken = consume("keyword", "typedef", "Expected 'typedef'.");
        const aliasedType = parseTypeSpecifier({ allowVoid: false, allowConst: true });
        let aliasToken = null;
        let valueType = normalizeTypeName(aliasedType.typeName || "int");
        if (check("punct", "(") && peekToken(1)?.value === "*") {
          const pointer = parseGroupedPointer(aliasedType, false);
          aliasToken = pointer.nameToken;
          valueType = pointer.valueType;
          if (pointer.arraySpec) diagnostics.push(createDiagnostic("Typedefs for array types are unsupported.", aliasToken, "parse"));
        } else if (startsParenthesizedScalar()) {
          let depth = 0;
          while (match("punct", "(")) depth += 1;
          aliasToken = consume("identifier", null, "Expected typedef alias name.");
          while (depth > 0) { consume("punct", ")", "Expected ')' after declarator."); depth -= 1; }
        } else {
          aliasToken = consume("identifier", null, "Expected typedef alias name.");
          if (check("punct", "(")) {
            consume("punct", "(", "Expected '(' after typedef function alias.");
            valueType = parseCallbackSignature(aliasedType.typeName);
            const functionAliasName = String(aliasToken?.value || "").trim();
            if (functionAliasName) functionTypedefNames.add(native ? normalizeTypeName(functionAliasName) : functionAliasName);
          }
        }
        consume("punct", ";", "Expected ';' after typedef declaration.");
        const aliasName = String(aliasToken?.value || "").trim();
        if (aliasName) {
          typedefNames.add(aliasName);
          if (native) constantTypedefTypes.set(normalizeTypeName(aliasName), resolveConstantType(valueType));
        }
        return {
          type: "typedef_decl",
          alias: aliasName || "__error_typedef",
          valueType,
          pointeeConst: aliasedType?.pointeeConst === true,
          constMask: aliasedType?.constMask || 0,
          line: typedefToken?.line || current().line,
          column: typedefToken?.column || current().column
        };
      }

      function parseCallbackSignature(returnType) {
        const { params, isVariadic } = withParserNesting("callback", () => withOrdinaryScope(parseParameters));
        consume("punct", ")", "Expected ')' after callback parameters.");
        const types = params.map(param => param.declarationKind === "array" ? pointerTypeName(param.valueType) : param.valueType);
        return functionPointerTypeName(returnType, types, isVariadic);
      }

      function startsGroupedPointer() {
        if (!native || !check("punct", "(")) return false;
        let look = 1;
        while (peekToken(look)?.value === "(") look += 1;
        return peekToken(look)?.value === "*";
      }

      function startsParenthesizedScalar() {
        if (!native || !check("punct", "(")) return false;
        let look = 1;
        while (peekToken(look)?.value === "(") look += 1;
        const tok = peekToken(look);
        if (!tok || tok.type !== "identifier") return false;
        if (KEYWORDS.has(tok.value) || (native && NATIVE_KEYWORDS.has(tok.value)) || (c99 && C99_KEYWORDS.has(tok.value))) return false;
        const afterIdent = peekToken(look + 1)?.value;
        return afterIdent === ")" || afterIdent === "[";
      }

      function parseGroupedPointer(typeSpec, allowUnnamed) {
        let parenDepth = 0;
        while (match("punct", "(")) parenDepth += 1;
        let ptrDepth = 0;
        let isConst = false;
        while (match("punct", "*")) {
          ptrDepth += 1;
          isConst = false;
          while (isTypeQualifier()) {
            if (current().value === "const") isConst = true;
            advance();
          }
        }
        const nameToken = allowUnnamed && check("punct", ")") ? null
          : consume("identifier", null, "Expected pointer name.");
        const arraySpec = native && parseArrayLengthSpec(typeSpec.typeToken, nameToken?.value, { elementType: "void*", allowVla: c99 });
        while (parenDepth > 0) {
          consume("punct", ")", "Expected ')' after pointer declarator.");
          parenDepth -= 1;
        }
        const basePtrType = ptrDepth > 1 ? pointerTypeName(typeSpec.typeName, ptrDepth - 1) : typeSpec.typeName;
        if (native && check("punct", "[")) {
          const target = parseArrayLengthSpec(typeSpec.typeToken, nameToken?.value, { elementType: basePtrType, allowOmittedLeading: false, allowVla: c99 });
          if (resolveConstantType(basePtrType) === "void") diagnostics.push(createDiagnostic("An array cannot have void elements.", typeSpec.typeToken, "parse"));
          return { nameToken, isConst, valueType: arrayPointerTypeName(basePtrType, target.arrayShape), arraySpec };
        }
        if (native && !check("punct", "(")) {
          return { nameToken, isConst, valueType: pointerTypeName(typeSpec.typeName, ptrDepth), arraySpec };
        }
        consume("punct", "(", "Expected '(' before callback parameters.");
        return { nameToken, isConst, valueType: parseCallbackSignature(basePtrType), arraySpec };
      }

      function parseParameters() {
        const params = [];
        let isVariadic = false;
        if (check("keyword", "void") && peekToken(1)?.type === "punct" && peekToken(1)?.value === ")") {
          advance();
        }
        while (!atEnd() && !check("punct", ")")) {
          if (match("punct", "...")) {
            isVariadic = true;
            if (!native) diagnostics.push(createDiagnostic("Variadic functions require the C1-NATIVE profile (or C99).", previous(), "parse"));
            if (!params.length) diagnostics.push(createDiagnostic("A variadic function requires at least one fixed parameter.", previous(), "parse"));
            break;
          }
          const paramTypeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          // C11 6.7.6.3p8: both R cb(P) and R (*cb)(P) pass a function pointer.
          let valueType = paramTypeSpec.typeName;
          let isConst = paramTypeSpec.isConst;
          let nameToken;
          let groupedArray;
          if (startsGroupedPointer()) {
            ({ nameToken, isConst, valueType, arraySpec: groupedArray } = parseGroupedPointer(paramTypeSpec, true));
          } else if (startsParenthesizedScalar()) {
            let depth = 0;
            while (match("punct", "(")) depth += 1;
            nameToken = consume("identifier", null, "Expected parameter name.");
            while (depth > 0) { consume("punct", ")", "Expected ')' after declarator."); depth -= 1; }
          } else {
            const unnamed = native && (check("punct", ",") || check("punct", ")") || check("punct", "(") || check("punct", "["));
            nameToken = unnamed ? null : consume("identifier", null, "Expected parameter name.");
            if (native && match("punct", "(")) {
              isConst = false;
              valueType = parseCallbackSignature(valueType);
            }
          }
          const paramName = String(nameToken?.value || "__error_param");
          const arraySpec = valueType !== paramTypeSpec.typeName ? groupedArray : parseArrayLengthSpec(paramTypeSpec?.typeToken || nameToken, paramName, {
            elementType: valueType,
            allowOmittedLeading: true,
            allowOmittedInner: false,
            allowVlaParam: c99
          });
          if (native && resolveConstantType(valueType) === "void") {
            if (!nameToken && !arraySpec && !params.length && !isConst && !paramTypeSpec.isVolatile && check("punct", ")")) break;
            diagnostics.push(createDiagnostic("A void parameter must be the only parameter and have no name.", paramTypeSpec.typeToken, "parse"));
          }
          noteOrdinaryName(nameToken);
          const declarationKind = arraySpec ? "array" : "scalar";
          let arrayShape = arraySpec ? normalizeArrayShape(arraySpec.arrayShape, [1]) : [1];
          if (arraySpec) {
            // C-style parameter decay: first dimension is pointer-like and treated as unknown.
            if (arrayShape.length) arrayShape[0] = 0;
            if (!arraySpec.isVla) {
              for (let i = 1; i < arrayShape.length; i += 1) {
                if (!Number.isFinite(arrayShape[i]) || arrayShape[i] <= 0) {
                  diagnostics.push(createDiagnostic(translateText("Array parameter '{paramName}' requires positive inner dimensions.", { paramName }), nameToken || paramTypeSpec?.typeToken, "parse"));
                  arrayShape[i] = 1;
                }
              }
            }
          }
          params.push({
            type: "param",
            unnamed: !nameToken,
            name: nameToken?.value || "__error_param",
            valueType,
            isConst: isConst === true,
            pointeeConst: paramTypeSpec?.pointeeConst === true,
            constMask: paramTypeSpec?.constMask || 0,
            declarationKind,
            arrayShape,
            isVla: arraySpec?.isVla === true,
            vlaDimExprs: arraySpec?.vlaDimExprs || null,
            line: nameToken?.line || current().line,
            column: nameToken?.column || current().column
          });
          if (!match("punct", ",")) break;
          if (native && check("punct", ")")) diagnostics.push(createDiagnostic("Expected a parameter or '...' after ','.", current(), "parse"));
        }
        return { params, isVariadic };
      }

      function parseBlock() {
        return withOrdinaryScope(parseBlockBody);
      }

      function parseBlockBody() {
        const startToken = consume("punct", "{", "Expected '{' to start block.");
        const statements = [];
        while (!atEnd() && !check("punct", "}")) {
          if (check("keyword", "_Static_assert")) {
            parseStaticAssertion();
            continue;
          }
          const startPos = position;
          const stmt = parseStatement();
          // A declaration list is a parser convenience, not a scope: its declarations
          // belong to this block, one after the other.
          if (stmt && stmt.type === "declaration_list") statements.push(...stmt.declarations);
          else if (stmt) statements.push(stmt);
          if (position <= startPos) {
            diagnostics.push(createDiagnostic("Parser stalled inside block; skipping token.", current(), "parse"));
            if (!atEnd()) advance();
          } else if (!stmt) {
            synchronizeStatement();
          }
        }
        consume("punct", "}", "Expected '}' to close block.");
        return {
          type: "block",
          statements,
          line: startToken?.line || current().line,
          column: startToken?.column || current().column
        };
      }

      function parseStatement() {
        return withParserNesting("statement", parseStatementBody);
      }

      function parseStatementBody() {
        if (match("punct", "{")) {
          position -= 1;
          return parseBlock();
        }
        if (isAsmKeyword()) return parseInlineAsmStatement(false);
        if (native && check("keyword", "typedef")) return parseTypedefItem();
        if (native && (isRecordKeyword(current()) || check("keyword", "enum"))) {
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          if (match("punct", ";")) return { type: "empty" };
          return parseDeclaration(typeSpec);
        }
        if ((check("keyword") && (isDeclarationTypeName(current().value) || (native && (INTEGER_SPECIFIERS.has(current().value) || current().value === "typeof" || current().value === "__typeof__"))))
          || (check("identifier") && isVisibleTypedef(String(current().value || "").trim()))
          || isTypeQualifier() || (native && check("keyword", "static"))) {
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true, blockScope: true });
          return parseDeclaration(typeSpec);
        }
        if (match("keyword", "assert")) return parseAssert(previous());
        if (match("keyword", "error")) return parseError(previous());
        if (match("keyword", "requires")
          || match("keyword", "ensures")
          || match("keyword", "invariant")
          || match("keyword", "loop_invariant")) {
          return parseContractAssert(previous());
        }
        if (match("keyword", "return")) return parseReturn(previous());
        if (match("keyword", "if")) return parseIf(previous());
        if (match("keyword", "while")) return parseWhile(previous());
        if (match("keyword", "do")) return parseDoWhile(previous());
        if (match("keyword", "switch")) return parseSwitch(previous());
        if (match("keyword", "goto")) {
          const keywordToken = previous();
          const targetToken = consume("identifier", null, "Expected a label name after 'goto'.");
          consume("punct", ";", "Expected ';' after a goto statement.");
          return {
            type: "goto",
            label: String(targetToken?.value || ""),
            line: keywordToken.line,
            column: keywordToken.column
          };
        }
        if (check("identifier") && peekToken(1)?.type === "punct" && peekToken(1)?.value === ":") {
          const nameToken = advance();
          advance();
          return {
            type: "label",
            name: String(nameToken.value || ""),
            line: nameToken.line,
            column: nameToken.column
          };
        }
        if (match("keyword", "for")) return parseFor(previous());
        if (match("keyword", "break")) return parseBreak(previous());
        if (match("keyword", "continue")) return parseContinue(previous());
        if (match("punct", ";")) {
          return { type: "empty", line: previous().line, column: previous().column };
        }
        const expr = parseCommaExpression();
        consume("punct", ";", "Expected ';' after expression.");
        return { type: "expr_stmt", expression: expr, line: expr?.line || current().line, column: expr?.column || current().column };
      }

      // C11 6.7.10: a declaration checked during translation, with no MIPS output.
      function parseStaticAssertion() {
        const followsLabel = previous().type === "punct" && previous().value === ":";
        const token = advance();
        if (followsLabel) {
          diagnostics.push(createDiagnostic("A label must precede a statement; put the static assertion in a block.", token, "parse"));
        }
        consume("punct", "(", "Expected '(' after '_Static_assert'.");
        const condition = parseConditional();
        consume("punct", ",", "Expected a diagnostic string after the static assertion condition.");
        const message = check("string") ? parsePrimary().value : null;
        if (message === null) {
          diagnostics.push(createDiagnostic("A static assertion requires a string literal.", current(), "parse"));
        }
        consume("punct", ")", "Expected ')' after the static assertion message.");
        consume("punct", ";", "Expected ';' after the static assertion.");
        const value = evaluateIntegerConstant(condition);
        if (!Number.isFinite(value)) {
          diagnostics.push(createDiagnostic("A static assertion requires an integer constant expression.", token, "parse"));
        } else if (value === 0 && message !== null) {
          diagnostics.push(createDiagnostic("Static assertion failed: " + message, token, "parse"));
        }
        return { type: "static_assert", line: token.line, column: token.column };
      }

      function parseAssert(keywordToken) {
        consume("punct", "(", "Expected '(' after 'assert'.");
        const expression = parseExpression();
        consume("punct", ")", "Expected ')' after assert expression.");
        consume("punct", ";", "Expected ';' after assert statement.");
        return {
          type: "assert",
          expression,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseError(keywordToken) {
        consume("punct", "(", "Expected '(' after 'error'.");
        const expression = parseExpression();
        consume("punct", ")", "Expected ')' after error expression.");
        consume("punct", ";", "Expected ';' after error statement.");
        return {
          type: "error",
          expression,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseContractAssert(keywordToken) {
        consume("punct", "(", translateText("Expected '(' after '{value}'.", { value: keywordToken?.value || "contract" }));
        const expression = parseExpression();
        consume("punct", ")", "Expected ')' after contract expression.");
        consume("punct", ";", "Expected ';' after contract statement.");
        return {
          type: "assert",
          contractKind: String(keywordToken?.value || "assert"),
          expression,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      const fitsSignedWord = value => Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;

      // Supported subset of C11 integer constant expressions (§6.6): arithmetic
      // with literals, visible enumerators and sizeof of built-in object types.
      function evaluateIntegerConstant(expr) {
        return foldIntegerConstant(expr, 0, true)?.value ?? NaN;
      }

      function foldIntegerConstant(expr, depth, evaluated) {
        if (!expr || depth >= MAX_PARSER_NESTING) return null;
        const fold = (child, live = evaluated) => foldIntegerConstant(child, depth + 1, live);
        const result = (type, value) => ({ type, value: type.startsWith("unsigned") ? value >>> 0 : value });
        if (expr.type === "literal") {
          const type = expr.literalType || "int";
          if (nativeIntegerBytes(type) === 8) return null;
          if (!fitsSignedWord(expr.value) && !(type.startsWith("unsigned") && expr.value <= 0xffffffff)) return null;
          return result(type, expr.value);
        }
        if (expr.type === "sizeof") return expr.builtinBytes ? result("unsigned int", expr.builtinBytes) : null;
        if (expr.type === "cast") {
          const type = expr.constantTargetType;
          const inner = fold(expr.expression);
          if (!inner || nativeIntegerBytes(type) === 8 || (!nativeIntegerBytes(type) && type !== "bool")) return null;
          return result(type, normalizeNativeInteger(inner.value, type));
        }
        if (expr.type === "ternary") {
          const cond = fold(expr.condition);
          if (!cond) return null;
          const yes = fold(expr.whenTrue, evaluated && cond.value !== 0);
          const no = fold(expr.whenFalse, evaluated && cond.value === 0);
          return yes && no ? result(usualIntegerType(yes.type, no.type), cond.value ? yes.value : no.value) : null;
        }
        if (expr.type === "unary") {
          const inner = fold(expr.argument);
          if (!inner) return null;
          const type = promotedIntegerType(inner.type), value = inner.value;
          if (expr.operator === "!") return result("int", Number(value === 0));
          if (expr.operator === "+") return result(type, value);
          if (expr.operator === "~") return result(type, ~value);
          if (expr.operator !== "-" || (evaluated && !type.startsWith("unsigned") && !fitsSignedWord(-value))) return null;
          return result(type, evaluated ? -value : 0);
        }
        if (expr.type !== "binary") return null;
        const a = fold(expr.left);
        if (!a) return null;
        const skip = (expr.operator === "&&" && !a.value) || (expr.operator === "||" && a.value);
        const b = fold(expr.right, evaluated && !skip);
        if (!b) return null;
        const type = integerOperationType(expr.operator, a.type, b.type);
        const unsigned = type.startsWith("unsigned");
        const left = unsigned ? a.value >>> 0 : a.value;
        const right = unsigned && expr.operator !== "<<" && expr.operator !== ">>" ? b.value >>> 0 : b.value;
        let value;
        switch (expr.operator) {
          case "+": value = left + right; break;
          case "-": value = left - right; break;
          case "*": value = unsigned ? Math.imul(left, right) : left * right; break;
          case "/": case "%":
            if (evaluated && (right === 0 || (left === -0x80000000 && right === -1))) return null;
            value = expr.operator === "/" ? Math.trunc(left / right) : left % right;
            break;
          case "<<": case ">>":
            if (evaluated && (right < 0 || right >= 32 || (expr.operator === "<<" && left < 0))) return null;
            if (expr.operator === "<<") value = unsigned ? left << right : left * (2 ** right);
            else value = unsigned ? left >>> right : left >> right;
            break;
          case "&": value = left & right; break;
          case "|": value = left | right; break;
          case "^": value = left ^ right; break;
          case "<": return result("int", Number(left < right));
          case "<=": return result("int", Number(left <= right));
          case ">": return result("int", Number(left > right));
          case ">=": return result("int", Number(left >= right));
          case "==": return result("int", Number(left === right));
          case "!=": return result("int", Number(left !== right));
          case "&&": return result("int", Number(!!left && !!right));
          case "||": return result("int", Number(!!left || !!right));
          default: return null;
        }
        if (evaluated && !unsigned && !fitsSignedWord(value)) return null;
        return result(type, evaluated ? value : 0);
      }

      function isBareArrayExtent() {
        const next = peekToken(1);
        return next.type === "punct" && next.value === "]"
          && (check("number") || (check("identifier") && isVisibleEnumerator(current().value)));
      }

      function parseArrayLengthSpec(typeToken, ownerName, options = {}) {
        if (!match("punct", "[")) return null;
        const allowOmittedLeading = options.allowOmittedLeading !== false;
        const allowOmittedInner = options.allowOmittedInner === true;
        const allowVla = options.allowVla === true;
        const allowVlaParam = options.allowVlaParam === true;
        const arrayShape = [];
        const rawDimExprs = [];
        let sawVla = false;
        let dimensionIndex = 0;

        while (true) {
          let lengthValue = 1;
          let dimExpr = null;
          if (check("punct", "]")) {
            consume("punct", "]", "Expected ']' after array length.");
            const allowOmittedCurrent = dimensionIndex === 0 ? allowOmittedLeading : allowOmittedInner;
            if (!allowOmittedCurrent) {
              diagnostics.push(createDiagnostic(translateText("Array '{value}' requires explicit length for dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), typeToken, "parse"));
            }
            lengthValue = 0;
            dimExpr = null;
          } else if (native && !isBareArrayExtent()) {
            const extentStart = current();
            const extentExpr = parseExpression();
            const value = evaluateIntegerConstant(extentExpr);
            if (!Number.isFinite(value)) {
              if (c99 && (allowVla || allowVlaParam)) {
                sawVla = true;
                dimExpr = extentExpr;
                lengthValue = 1;
              } else {
                diagnostics.push(createDiagnostic("Expected a supported integer constant expression for the array length.", extentStart, "parse"));
              }
            } else if (value <= 0) {
              diagnostics.push(createDiagnostic(translateText("Array '{value}' must have a positive length in dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), extentStart, "parse"));
            } else {
              lengthValue = value;
              dimExpr = extentExpr;
            }
            consume("punct", "]", "Expected ']' after array length.");
          } else {
            if (check("identifier") && isVisibleEnumerator(current().value)) {
              const enumToken = advance();
              const enumValue = enumeratorValue(enumToken.value) | 0;
              if (enumValue <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array '{value}' must have a positive length in dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), enumToken, "parse"));
              } else {
                lengthValue = enumValue;
              }
              consume("punct", "]", "Expected ']' after array length.");
              arrayShape.push(lengthValue);
              dimensionIndex += 1;
              if (!match("punct", "[")) break;
              continue;
            }
            const lengthToken = consume("number", null, "Expected constant array length inside '[...]'.");
            if (lengthToken && typeof lengthToken.value === "string") {
              const converted = convertIntegerLiteral(lengthToken.value, native);
              if (!converted.ok) {
                diagnostics.push(createDiagnostic(converted.reason, lengthToken, "parse"));
              }
              const parsed = converted.ok && converted.highWord === undefined ? converted.value
                : converted.ok && converted.highWord === 0 ? converted.value >>> 0 : Number.NaN;
              if (!Number.isFinite(parsed) || parsed <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array '{value}' must have a positive length in dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), lengthToken, "parse"));
              } else {
                lengthValue = parsed;
              }
            }
            consume("punct", "]", "Expected ']' after array length.");
          }

          arrayShape.push(lengthValue);
          rawDimExprs.push(dimExpr);
          dimensionIndex += 1;
          if (!match("punct", "[")) break;
        }

        if (sawVla) {
          return {
            arrayShape: arrayShape.map((d) => (d > 0 ? d : 0)),
            isVla: true,
            isVla2D: rawDimExprs.length >= 2,
            lengthExpr: rawDimExprs[0],
            colsExpr: rawDimExprs.length >= 2 ? rawDimExprs[1] : null,
            vlaDimExprs: rawDimExprs,
            line: typeToken?.line || current().line,
            column: typeToken?.column || current().column
          };
        }
        if (native && !checkArrayLayout(arrayShape, options.elementType, typeToken)) arrayShape.fill(1);
        return {
          arrayShape,
          line: typeToken?.line || current().line,
          column: typeToken?.column || current().column
        };
      }

      function checkArrayLayout(shape, elementType, token) {
        const elementBytes = objectLayout(resolveConstantType(elementType), completeRecordLayouts, native).sizeBytes;
        const bytes = shape.reduce((size, extent) => size * (extent || 1), elementBytes);
        if (bytes <= MAX_O32_BYTES) return true;
        diagnostics.push(createDiagnostic("Computed array dimensions exceed the supported o32 layout size.", token, "parse"));
        return false;
      }

      function parseArrayInitializer(typeToken) {
        return withParserNesting("arrayInitializer", () => parseArrayInitializerBody(typeToken));
      }

      function parseArrayInitializerBody(typeToken) {
        const opener = consume("punct", "{", "Expected '{' to start array initializer.");
        const elements = [];
        while (!atEnd() && !check("punct", "}")) {
          let designator = null;
          if (native && (check("punct", "[") || check("punct", "."))) {
            const token = advance();
            designator = { type: "designated_initializer", line: token.line, column: token.column };
            if (token.value === ".") {
              designator.field = consume("identifier", null, "Expected member name after '.'.")?.value || "";
            } else {
              const index = evaluateIntegerConstant(parseExpression());
              if (!Number.isSafeInteger(index) || index < 0) {
                diagnostics.push(createDiagnostic("Array designator requires a nonnegative integer constant expression.", token, "parse"));
              }
              designator.index = Number.isSafeInteger(index) && index >= 0 ? index : 0;
              consume("punct", "]", "Expected ']' after the array designator.");
            }
            consume("punct", "=", "Expected '=' after the initializer designator.");
          }
          const expression = check("punct", "{") ? parseArrayInitializer(typeToken) : parseExpression();
          elements.push(designator ? { ...designator, expression } : expression);
          if (!match("punct", ",")) break;
        }
        consume("punct", "}", "Expected '}' to close array initializer.");
        return {
          type: "array_initializer",
          elements,
          line: opener?.line || typeToken?.line || current().line,
          column: opener?.column || typeToken?.column || current().column
        };
      }

      function parseDeclarationFromHeader(typeSpec, nameToken, requireSemicolon = true, isGlobal = false) {
        if (typeSpec?.isInline) diagnostics.push(createDiagnostic("The inline specifier requires a function declaration.", nameToken, "parse"));
        const name = nameToken?.value || (isGlobal ? "__error_global" : "__error_local");
        const declaredType = normalizeTypeName(typeSpec?.typeName || "int");
        const typeToken = typeSpec?.typeToken || current();
        const arraySpec = typeSpec.groupedArray || parseArrayLengthSpec(typeToken, name, {
          elementType: declaredType,
          allowOmittedLeading: true,
          allowOmittedInner: false,
          allowVla: c99 && !isGlobal && typeSpec.storageClass !== "static" && typeSpec.storageClass !== "extern"
        });
        noteOrdinaryName(nameToken);
        return finishObjectDeclaration(typeSpec, nameToken, arraySpec, name, requireSemicolon, isGlobal);
      }

      function finishObjectDeclaration(typeSpec, nameToken, arraySpec, name, requireSemicolon, isGlobal, compound = false) {
        const declaredType = normalizeTypeName(typeSpec?.typeName || "int");
        const typeToken = typeSpec?.typeToken || current();
        let initializer = null;
        const nativeCharArray = native && arraySpec?.arrayShape.length === 1
          && nativeIntegerBytes(resolveConstantType(declaredType)) === 1;
        if (compound || match("punct", "=")) {
          if ((arraySpec || (native && isLargeStructTypeName(resolveConstantType(declaredType)))) && check("punct", "{")) {
            initializer = parseArrayInitializer(typeToken);
          } else if (native && check("punct", "{")) {
            // C11 §6.7.9p11: the enclosed expression has ordinary scalar initialization semantics.
            const list = parseArrayInitializer(typeToken);
            if (list.elements.length === 1 && list.elements[0].type !== "array_initializer" && list.elements[0].type !== "designated_initializer") {
              initializer = list.elements[0];
            } else {
              diagnostics.push(createDiagnostic("A scalar brace initializer must contain one expression.", list, "parse"));
            }
          } else initializer = parseExpression();
        }
        // C11 §6.7.9 permits one optional pair of braces around the literal.
        if (nativeCharArray && initializer?.type === "array_initializer"
          && initializer.elements.length === 1 && initializer.elements[0].type === "string_literal") {
          initializer = initializer.elements[0];
        }
        let arrayShape = arraySpec ? normalizeArrayShape(arraySpec.arrayShape, [1]) : [1];
        if (arraySpec) {
          if (arrayShape.some((dim, index) => index > 0 && (!Number.isFinite(dim) || dim <= 0))) {
            diagnostics.push(createDiagnostic(translateText("Array '{name}' requires positive lengths for inner dimensions.", { name }), nameToken || typeToken, "parse"));
            arrayShape = arrayShape.map((dim, index) => {
              if (index === 0) return dim;
              return Number.isFinite(dim) && dim > 0 ? (dim | 0) : 1;
            });
          }
          if (!Number.isFinite(arrayShape[0]) || arrayShape[0] <= 0) {
            if (initializer?.type === "array_initializer") {
              const aggregateElements = native && isLargeStructTypeName(resolveConstantType(declaredType));
              const { used, designatorError } = layoutArrayInitializer(initializer, arrayShape, aggregateElements);
              const innerStride = arrayShapeProduct(arrayShape, 1) || 1;
              const inferredLeading = Math.ceil(used / innerStride);
              if (designatorError) {
                diagnostics.push(createDiagnostic(designatorError.message, designatorError.node, "parse"));
                arrayShape[0] = 1;
              } else if (inferredLeading <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array '{name}' with omitted leading dimension requires initializer elements.", { name }), initializer, "parse"));
                arrayShape[0] = 1;
              } else {
                arrayShape[0] = inferredLeading | 0;
                if (native) checkArrayLayout(arrayShape, declaredType, initializer);
              }
            } else if ((declaredType === "char" || nativeCharArray) && initializer?.type === "string_literal") {
              arrayShape[0] = Math.max(1, stringToByteList(initializer.value || "").length) | 0;
            } else if (native && isGlobal && typeSpec.storageClass === "extern" && !initializer) {
              arrayShape[0] = 0;
            } else {
              diagnostics.push(createDiagnostic(translateText("Array '{name}' with omitted leading dimension requires a brace initializer list.", { name }), nameToken || typeToken, "parse"));
              arrayShape[0] = 1;
            }
          }
        }
        if (arraySpec?.isVla) {
          if (initializer) {
            diagnostics.push(createDiagnostic("Variable-sized object may not be initialized.", initializer, "parse"));
          }
          if (requireSemicolon) consume("punct", ";", "Expected ';' after variable declaration.");
          return {
            type: "declaration",
            storage: "local",
            valueType: declaredType,
            isConst: typeSpec?.isConst === true,
            pointeeConst: typeSpec?.pointeeConst === true,
            constMask: typeSpec?.constMask || 0,
            isVolatile: typeSpec?.isVolatile === true,
            storageClass: typeSpec?.storageClass || "",
            declarationKind: "array",
            isVla: true,
            isVla2D: Boolean(arraySpec.isVla2D),
            lengthExpr: arraySpec.lengthExpr,
            colsExpr: arraySpec.colsExpr || null,
            vlaDimExprs: arraySpec.vlaDimExprs || (arraySpec.colsExpr ? [arraySpec.lengthExpr, arraySpec.colsExpr] : [arraySpec.lengthExpr]),
            arrayShape: (arraySpec.vlaDimExprs || []).map(() => 1),
            arrayLength: 0,
            name,
            initializer: null,
            line: typeToken?.line || current().line,
            column: typeToken?.column || current().column
          };
        }
        const postDeclAttrs = parseGccAttributes();
        const declAttrs = (typeSpec?.attributes || []).concat(postDeclAttrs);
        if (requireSemicolon) consume("punct", ";", "Expected ';' after variable declaration.");
        return {
          type: compound ? "array_literal" : "declaration",
          storage: isGlobal ? "global" : "local",
          valueType: declaredType,
          isConst: typeSpec?.isConst === true,
          pointeeConst: typeSpec?.pointeeConst === true,
          constMask: typeSpec?.constMask || 0,
          isVolatile: typeSpec?.isVolatile === true,
          storageClass: typeSpec?.storageClass || "",
          declarationKind: arraySpec ? "array" : "scalar",
          arrayShape,
          arrayLength: arrayShape[0] || 1,
          name,
          initializer,
          ...(typeSpec?.typeofExpr ? { typeofExpr: typeSpec.typeofExpr } : {}),
          ...(declAttrs.length ? { attributes: declAttrs } : {}),
          line: typeToken?.line || current().line,
          column: typeToken?.column || current().column
        };
      }

      function parseDeclarationFromKeyword(typeSpec, requireSemicolon = true) {
        return parseDeclarationList(typeSpec, null, requireSemicolon, false);
      }

      function parseDeclarationList(typeSpec, nameToken, requireSemicolon, isGlobal) {
        function parseDeclarator(spec, existingName) {
          if (!existingName && startsGroupedPointer()) {
            const pointer = parseGroupedPointer(spec, false);
            if (check("punct", "[")) {
              diagnostics.push(createDiagnostic("A function cannot return an array.", current(), "parse"));
            }
            return parseDeclarationFromHeader({ ...spec, typeName: pointer.valueType, isConst: pointer.isConst, groupedArray: pointer.arraySpec }, pointer.nameToken, false, isGlobal);
          }
          if (!existingName && startsParenthesizedScalar()) {
            let parenDepth = 0;
            while (match("punct", "(")) parenDepth += 1;
            const name = consume("identifier", null, "Expected variable name after type specifier.");
            const innerArray = name ? parseArrayLengthSpec(spec.typeToken, name.value, { elementType: spec.typeName, allowVla: c99 }) : null;
            while (parenDepth > 0) {
              consume("punct", ")", "Expected ')' after declarator.");
              parenDepth -= 1;
            }
            const outerArray = (name && check("punct", "["))
              ? parseArrayLengthSpec(spec.typeToken, name.value, { elementType: spec.typeName, allowVla: c99 })
              : null;
            const combinedArray = (innerArray && outerArray)
              ? {
                  ...outerArray,
                  isVla: Boolean(innerArray.isVla || outerArray.isVla),
                  arrayShape: [...innerArray.arrayShape, ...outerArray.arrayShape]
                }
              : (innerArray || outerArray);
            return parseDeclarationFromHeader(combinedArray ? { ...spec, groupedArray: combinedArray } : spec, name, false, isGlobal);
          }
          const name = existingName || consume("identifier", null, "Expected variable name after type specifier.");
          return parseDeclarationFromHeader(spec, name, false, isGlobal);
        }
        // C allows one type specifier to introduce several declarators. The first one
        // is parsed without the terminator so the list can be continued.
        const first = parseDeclarator(typeSpec, nameToken);
        const declarations = [first];
        while (check("punct", ",")) {
          advance();
          // In C the pointer stars belong to the declarator, not to the type: in
          // 'int* p, q' only p is a pointer, so each declarator counts its own.
          let pointerDepth = 0;
          let pointerIsConst = false;
          while (match("punct", "*")) {
            pointerDepth += 1;
            pointerIsConst = false;
            // C99 §6.7.5.1: allow qualifiers directly on pointer declarators (e.g. int * const p, int * restrict p).
            if (c99) {
              while (isTypeQualifier()) {
                if (current().value === "const") pointerIsConst = true;
                advance();
              }
            }
          }
          const base = typeSpec?.baseTypeName || normalizeTypeName(typeSpec?.typeName || "int");
          const depth = native && functionTypedefNames.has(base) ? Math.max(0, pointerDepth - 1) : pointerDepth;
          const declaratorSpec = {
            ...typeSpec,
            groupedArray: null,
            pointerDepth,
            isConst: pointerDepth > 0 ? pointerIsConst : (typeSpec?.isConst === true),
            typeName: depth > 0 ? pointerTypeName(base, depth) : base
          };
          declarations.push(parseDeclarator(declaratorSpec, null));
        }
        if (requireSemicolon) consume("punct", ";", "Expected ';' after variable declaration.");
        if (declarations.length === 1) return first;
        return {
          type: "declaration_list",
          declarations,
          line: first.line,
          column: first.column
        };
      }

      function parseDeclaration(typeSpec) {
        return parseDeclarationFromKeyword(typeSpec, true);
      }

      function parseReturn(keywordToken) {
        let expression = null;
        if (!check("punct", ";")) expression = parseFullExpression();
        consume("punct", ";", "Expected ';' after return statement.");
        return {
          type: "return",
          expression,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseIf(keywordToken) {
        consume("punct", "(", "Expected '(' after 'if'.");
        const condition = parseFullExpression();
        consume("punct", ")", "Expected ')' after if condition.");
        const thenBranch = parseStatement();
        const elseBranch = match("keyword", "else") ? parseStatement() : null;
        return {
          type: "if",
          condition,
          thenBranch,
          elseBranch,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseSwitch(keywordToken) {
        return withOrdinaryScope(() => parseSwitchBody(keywordToken));
      }

      function parseSwitchBody(keywordToken) {
        consume("punct", "(", "Expected '(' after 'switch'.");
        const discriminant = parseCommaExpression();
        consume("punct", ")", "Expected ')' after switch discriminant.");
        consume("punct", "{", "Expected '{' to start the switch body.");
        const sections = [];
        let current_section = null;
        while (!atEnd() && !check("punct", "}")) {
          if (check("keyword", "_Static_assert")) {
            parseStaticAssertion();
            continue;
          }
          if (match("keyword", "case")) {
            const caseToken = previous();
            const test = parseExpression();
            const folded = evaluateIntegerConstant(test);
            consume("punct", ":", "Expected ':' after a case label.");
            const constantValue = Number.isFinite(folded) ? folded | 0 : null;
            current_section = { test, constantValue, isDefault: false, statements: [], line: caseToken.line, column: caseToken.column };
            sections.push(current_section);
            continue;
          }
          if (match("keyword", "default")) {
            const defaultToken = previous();
            consume("punct", ":", "Expected ':' after 'default'.");
            current_section = { test: null, isDefault: true, statements: [], line: defaultToken.line, column: defaultToken.column };
            sections.push(current_section);
            continue;
          }
          const startPos = position;
          const stmt = parseStatement();
          if (!current_section) {
            diagnostics.push(createDiagnostic("Statements inside a switch must follow a 'case' or 'default' label.", stmt || current(), "parse"));
          } else if (stmt && stmt.type === "declaration_list") {
            current_section.statements.push(...stmt.declarations);
          } else if (stmt) {
            current_section.statements.push(stmt);
          }
          if (position <= startPos && !atEnd()) advance();
        }
        consume("punct", "}", "Expected '}' to close the switch body.");
        return {
          type: "switch",
          discriminant,
          sections,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseCommaExpression() {
        let expr = parseExpression();
        while (check("punct", ",")) {
          const operator = advance();
          const right = parseExpression();
          expr = {
            type: "comma",
            left: expr,
            right,
            line: operator.line,
            column: operator.column
          };
        }
        return expr;
      }

      // WG14 N1570 §6.5.17: a full expression can include comma operators.
      // Keep parseExpression at assignment precedence in comma-separated lists,
      // and retain the historical grammar of the C0 profiles.
      function parseFullExpression() {
        return native ? parseCommaExpression() : parseExpression();
      }

      function parseDoWhile(keywordToken) {
        const body = parseStatement();
        consume("keyword", "while", "Expected 'while' after the body of 'do'.");
        consume("punct", "(", "Expected '(' after 'while'.");
        const condition = parseFullExpression();
        consume("punct", ")", "Expected ')' after do-while condition.");
        consume("punct", ";", "Expected ';' after do-while statement.");
        return {
          type: "do_while",
          condition,
          body,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseWhile(keywordToken) {
        consume("punct", "(", "Expected '(' after 'while'.");
        const condition = parseFullExpression();
        consume("punct", ")", "Expected ')' after while condition.");
        const body = parseStatement();
        return {
          type: "while",
          condition,
          body,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseForInitDeclaration(typeSpec) {
        return parseDeclarationFromKeyword(typeSpec, false);
      }

      function parseFor(keywordToken) {
        return withOrdinaryScope(() => parseForBody(keywordToken));
      }

      function parseForBody(keywordToken) {
        consume("punct", "(", "Expected '(' after 'for'.");
        let init = null;
        if (!check("punct", ";")) {
          if ((check("keyword") && (isDeclarationTypeName(current().value) || (native && INTEGER_SPECIFIERS.has(current().value))))
            || isTypeQualifier()
            || (native && check("identifier") && isVisibleTypedef(current().value))) {
            const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
            init = parseForInitDeclaration(typeSpec);
          } else {
            init = parseCommaExpression();
          }
        }
        consume("punct", ";", "Expected ';' after for-init clause.");

        let condition = null;
        if (!check("punct", ";")) condition = parseFullExpression();
        consume("punct", ";", "Expected ';' after for-condition clause.");

        let update = null;
        if (!check("punct", ")")) update = parseCommaExpression();
        consume("punct", ")", "Expected ')' after for-update clause.");

        const body = parseStatement();
        return {
          type: "for",
          init,
          condition,
          update,
          body,
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseBreak(keywordToken) {
        consume("punct", ";", "Expected ';' after 'break'.");
        return {
          type: "break",
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseContinue(keywordToken) {
        consume("punct", ";", "Expected ';' after 'continue'.");
        return {
          type: "continue",
          line: keywordToken?.line || current().line,
          column: keywordToken?.column || current().column
        };
      }

      function parseExpression() {
        return withParserNesting("expression", parseExpressionBody);
      }

      function parseExpressionBody() {
        return parseAssignment();
      }

      function parseAssignment() {
        return withParserNesting("assignment", parseAssignmentBody);
      }

      function parseAssignmentBody() {
        const expr = parseConditional();
        if (!check("punct") || !ASSIGNMENT_OPERATORS.has(String(current().value || ""))) return expr;
        const operatorToken = advance();
        const valueExpr = parseAssignment();
        return {
          type: "assign",
          operator: operatorToken.value || "=",
          target: expr,
          value: valueExpr,
          line: operatorToken.line || expr?.line || current().line,
          column: operatorToken.column || expr?.column || current().column
        };
      }

      function parseConditional() {
        return withParserNesting("conditional", parseConditionalBody);
      }

      function parseConditionalBody() {
        const condition = parseLogicalOr();
        if (!match("punct", "?")) return condition;
        const questionToken = previous();
        const whenTrue = parseFullExpression();
        consume("punct", ":", "Expected ':' in conditional expression.");
        const whenFalse = parseConditional();
        return {
          type: "ternary",
          condition,
          whenTrue,
          whenFalse,
          line: questionToken.line || condition?.line || current().line,
          column: questionToken.column || condition?.column || current().column
        };
      }

      function parseLogicalOr() {
        let expr = parseLogicalAnd();
        while (match("punct", "||")) {
          const operator = previous();
          const right = parseLogicalAnd();
          expr = { type: "binary", operator: "||", left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseLogicalAnd() {
        let expr = parseBitwiseOr();
        while (match("punct", "&&")) {
          const operator = previous();
          const right = parseBitwiseOr();
          expr = { type: "binary", operator: "&&", left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseBitwiseOr() {
        let expr = parseBitwiseXor();
        while (match("punct", "|")) {
          const operator = previous();
          const right = parseBitwiseXor();
          expr = { type: "binary", operator: "|", left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseBitwiseXor() {
        let expr = parseBitwiseAnd();
        while (match("punct", "^")) {
          const operator = previous();
          const right = parseBitwiseAnd();
          expr = { type: "binary", operator: "^", left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseBitwiseAnd() {
        let expr = parseEquality();
        while (match("punct", "&")) {
          const operator = previous();
          const right = parseEquality();
          expr = { type: "binary", operator: "&", left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseEquality() {
        let expr = parseRelational();
        while (match("punct", "==") || match("punct", "!=")) {
          const operator = previous();
          const right = parseRelational();
          expr = { type: "binary", operator: operator.value, left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseRelational() {
        let expr = parseShift();
        while (
          match("punct", "<")
          || match("punct", "<=")
          || match("punct", ">")
          || match("punct", ">=")
        ) {
          const operator = previous();
          const right = parseShift();
          expr = { type: "binary", operator: operator.value, left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseShift() {
        let expr = parseAdditive();
        while (match("punct", "<<") || match("punct", ">>")) {
          const operator = previous();
          const right = parseAdditive();
          expr = { type: "binary", operator: operator.value, left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseAdditive() {
        let expr = parseMultiplicative();
        while (match("punct", "+") || match("punct", "-")) {
          const operator = previous();
          const right = parseMultiplicative();
          expr = { type: "binary", operator: operator.value, left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function parseMultiplicative() {
        let expr = parseUnary();
        while (match("punct", "*") || match("punct", "/") || match("punct", "%")) {
          const operator = previous();
          const right = parseUnary();
          expr = { type: "binary", operator: operator.value, left: expr, right, line: operator.line, column: operator.column };
        }
        return expr;
      }

      function looksLikeCastExpression() {
        if (!check("punct", "(")) return false;
        let offset = 1;
        let token = peekToken(offset);
        if (!token) return false;

        while (isTypeQualifier(token)) {
          offset += 1;
          token = peekToken(offset);
          if (!token) return false;
          if (!native) break;
        }

        if (isRecordKeyword(token)) {
          const structNameToken = peekToken(offset + 1);
          if (!structNameToken || structNameToken.type !== "identifier") return false;
          offset += 2;
        } else if (token.type === "identifier" && isVisibleTypedef(String(token.value || "").trim())) {
          offset += 1;
        } else if (c99 && token.type === "keyword" && (token.value === "float" || token.value === "double" || token.value === "_Complex" || token.value === "_Imaginary"
          || (token.value === "long" && peekToken(offset + 1)?.value === "double"))) {
          do {
            token = peekToken(++offset);
          } while (token && token.type === "keyword" && (token.value === "float" || token.value === "double" || token.value === "_Complex" || token.value === "_Imaginary" || token.value === "long" || isTypeQualifier(token)));
        } else if (native && token.type === "keyword" && INTEGER_SPECIFIERS.has(token.value)) {
          do {
            token = peekToken(++offset);
          } while (token.type === "keyword" && (INTEGER_SPECIFIERS.has(token.value) || token.value === "const" || token.value === "volatile"));
        } else if (isTypeToken(token, false)) {
          offset += 1;
        } else {
          return false;
        }

        while (native && isTypeQualifier(peekToken(offset))) offset++;
        if (c99 && peekToken(offset)?.type === "punct" && peekToken(offset)?.value === "(" && peekToken(offset + 1)?.value === "*") {
          let depth = 0;
          do {
            const t = peekToken(offset++);
            if (!t) return false;
            if (t.value === "(") depth += 1;
            else if (t.value === ")") depth -= 1;
          } while (depth > 0);
          while (peekToken(offset)?.value === "[") {
            let b = 0;
            do {
              const t = peekToken(offset++);
              if (!t) return false;
              if (t.value === "[") b += 1;
              else if (t.value === "]") b -= 1;
            } while (b > 0);
          }
          return peekToken(offset)?.value === ")";
        }
        while (true) {
          const pointerToken = peekToken(offset);
          if (!pointerToken || pointerToken.type !== "punct" || pointerToken.value !== "*") break;
          offset += 1;
          while (true) {
            const qualToken = peekToken(offset);
            if (!qualToken || qualToken.type !== "keyword"
              || (qualToken.value !== "const" && qualToken.value !== "volatile" && qualToken.value !== "restrict")) {
              break;
            }
            offset += 1;
          }
        }

        const closingToken = peekToken(offset);
        return Boolean(closingToken && closingToken.type === "punct"
          && (closingToken.value === ")" || (native && closingToken.value === "[")));
      }

      function parseUnary() {
        return withParserNesting("unary", parseUnaryBody);
      }

      function literalAfterType(typeSpec, token, arraySpec) {
        if (arraySpec && check("punct", "{")) {
          const literal = finishObjectDeclaration(typeSpec, token, arraySpec, "compound literal", false, false, true);
          return parsePostfixExpression(literal);
        }
        if (!native || !isLargeStructTypeName(resolveConstantType(typeSpec.typeName)) || !check("punct", "{")) {
          if (c99 && !arraySpec && check("punct", "{")) {
            const list = parseArrayInitializer(token);
            if (list.elements.length !== 1 || list.elements[0].type === "array_initializer" || list.elements[0].type === "designated_initializer") {
              diagnostics.push(createDiagnostic("A scalar compound literal must contain one expression.", list, "parse"));
              return null;
            }
            return parsePostfixExpression({
              type: "scalar_literal",
              valueType: typeSpec.typeName,
              isConst: typeSpec.isConst === true,
              initializer: list.elements[0],
              line: token.line,
              column: token.column
            });
          }
          return null;
        }
        return parsePostfixExpression({
          type: "struct_literal", valueType: typeSpec.typeName, isConst: typeSpec.isConst === true,
          initializer: parseArrayInitializer(token), line: token.line, column: token.column
        });
      }

      function parseUnaryBody() {
        if (check("keyword", "sizeof")) {
          const keywordToken = advance();
          let operand = null;
          let typeSpec = null;
          let typeShape = null;
          if (check("punct", "(")) {
            const save = position;
            advance();
            let typeOffset = 0;
            while (native && isTypeQualifier(peekToken(typeOffset))) typeOffset++;
            const base = peekToken(typeOffset);
            const hasVoid = native && base.type === "keyword" && base.value === "void";
            const typeStart = typeOffset > 0 || hasVoid || isTypeToken(current(), false) || isRecordKeyword(current());
            if (typeStart) {
              typeSpec = parseTypeSpecifier({ allowVoid: hasVoid });
              if (native && typeSpec.typeName === "void") {
                diagnostics.push(createDiagnostic("Cannot apply 'sizeof' to incomplete type 'void'.", typeSpec.typeToken, "parse"));
              }
              if (c99 && startsGroupedPointer()) {
                const grouped = parseGroupedPointer(typeSpec, true);
                typeSpec = { ...typeSpec, typeName: grouped.valueType };
              }
              const arraySpec = native && parseArrayLengthSpec(typeSpec.typeToken, "type name", { elementType: typeSpec.typeName });
              consume("punct", ")", "Expected ')' after the type in 'sizeof'.");
              operand = literalAfterType(typeSpec, keywordToken, arraySpec);
              if (operand) typeSpec = null;
              else if (arraySpec) {
                typeShape = arraySpec.arrayShape;
                if (!typeShape[0]) diagnostics.push(createDiagnostic("sizeof requires a complete array type.", keywordToken, "parse"));
              }
            } else {
              position = save;
            }
          }
          if (!typeSpec && !operand) operand = parseUnary();
          const sizeSpec = typeSpec || (operand?.type === "array_literal" && { typeName: operand.valueType });
          const measured = sizeSpec && resolveConstantType(sizeSpec.typeName);
          let builtinBytes = 0;
          if (enclosingFunction && operand?.type === "identifier" && operand.name === "__func__") {
            builtinBytes = enclosingFunction.name.length + 1;
          }
          if (native && measured && sizeSpec.typeToken?.value !== "enum") {
            if (isLargeStructTypeName(measured)) {
              if (measured === "struct __wm_cdouble") builtinBytes = 16;
              else if (measured === "struct __wm_cfloat") builtinBytes = 8;
              else {
                const record = completeRecordLayouts.get(measured.slice(measured.indexOf(" ") + 1));
                if (!record) diagnostics.push(createDiagnostic("sizeof requires a complete aggregate type.", keywordToken, "parse"));
                else builtinBytes = record.sizeBytes;
              }
            } else builtinBytes = builtinSizeofBytes(measured);
            if (typeShape || operand?.type === "array_literal") builtinBytes *= arrayShapeProduct(typeShape || operand.arrayShape);
          }
          return {
            type: "sizeof",
            typeName: typeSpec ? typeSpec.typeName : null,
            typeShape,
            builtinBytes,
            operand,
            line: keywordToken.line,
            column: keywordToken.column
          };
        }
        if (!native && check("punct", "+") && !check("punct", "++")) {
          advance();
          return parseUnary();
        }
        if (match("punct", "++") || match("punct", "--")) {
          const operator = previous();
          const target = parseUnary();
          return {
            type: "update",
            operator: operator.value,
            target,
            isPostfix: false,
            line: operator.line,
            column: operator.column
          };
        }
        if (looksLikeCastExpression()) {
          const openToken = consume("punct", "(", "Expected '(' before cast type.");
          let typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          if (c99 && startsGroupedPointer()) {
            const grouped = parseGroupedPointer(typeSpec, true);
            typeSpec = { ...typeSpec, typeName: grouped.valueType };
          }
          const arraySpec = native && parseArrayLengthSpec(typeSpec.typeToken, "compound literal", { elementType: typeSpec.typeName });
          consume("punct", ")", "Expected ')' after cast type.");
          const literal = literalAfterType(typeSpec, openToken, arraySpec);
          if (literal) return literal;
          if (arraySpec) diagnostics.push(createDiagnostic("An array compound literal requires a brace initializer.", openToken, "parse"));
          const expression = parseUnary();
          return {
            type: "cast",
            targetType: normalizeTypeName(typeSpec?.typeName || "int"),
            constantTargetType: native ? resolveConstantType(typeSpec.typeName) : null,
            expression,
            line: openToken?.line || current().line,
            column: openToken?.column || current().column
          };
        }
        if (match("punct", "!") || match("punct", "-") || match("punct", "+") || match("punct", "~") || match("punct", "*") || match("punct", "&")) {
          const operator = previous();
          // Preserve the previously accepted spelling of INT_MIN.
          if (native && operator.value === "-" && check("number", "2147483648")) {
            advance();
            return { type: "literal", value: -0x80000000, literalType: "int", line: operator.line, column: operator.column };
          }
          const argument = parseUnary();
          return { type: "unary", operator: operator.value, argument, line: operator.line, column: operator.column };
        }
        return parsePrimary();
      }

      function parseStdargBuiltin(callee) {
        // va_arg's second operand is a type name. The other builtins take expressions.
        const kind = callee.name.slice("__builtin_".length);
        const expr = { type: kind, list: parseExpression(), line: callee.line, column: callee.column };
        if (kind !== "va_end") {
          consume("punct", ",", "Expected ',' between stdarg operands.");
          if (kind === "va_arg") {
            expr.valueType = parseTypeSpecifier({ allowVoid: true, allowConst: true }).typeName;
          } else if (kind === "va_start") expr.last = parseExpression();
          else expr.source = parseExpression();
        }
        consume("punct", ")", "Expected ')' after stdarg operands.");
        return expr;
      }

      function parsePostfixExpression(baseExpr) {
        let expr = baseExpr;
        while (!atEnd()) {
          if (match("punct", "(")) {
            if (native && expr.type === "identifier" && STDARG_BUILTINS.has(expr.name)) {
              expr = parseStdargBuiltin(expr);
              continue;
            }
            const args = [];
            if (!check("punct", ")")) {
              while (!atEnd()) {
                args.push(parseExpression());
                if (!match("punct", ",")) break;
              }
            }
            consume("punct", ")", "Expected ')' after function arguments.");
            expr = expr.type === "identifier"
              ? {
                type: "call",
                callee: expr.name,
                args,
                line: expr.line,
                column: expr.column
              }
              : {
                type: "call",
                callee: null,
                calleeExpr: expr,
                args,
                line: expr?.line || current().line,
                column: expr?.column || current().column
              };
            continue;
          }
          if (match("punct", "[")) {
            const indexExpr = parseFullExpression();
            consume("punct", "]", "Expected ']' after index expression.");
            expr = {
              type: "index",
              target: expr,
              index: indexExpr,
              line: expr?.line || current().line,
              column: expr?.column || current().column
            };
            continue;
          }
          if (match("punct", ".") || match("punct", "->")) {
            const operator = previous();
            const fieldToken = consume("identifier", null, "Expected field name after member operator.");
            expr = {
              type: "member",
              target: expr,
              field: String(fieldToken?.value || "__error_field"),
              viaPointer: operator.value === "->",
              line: operator.line || expr?.line || current().line,
              column: operator.column || expr?.column || current().column
            };
            continue;
          }
          if (match("punct", "++") || match("punct", "--")) {
            const operator = previous();
            expr = {
              type: "update",
              operator: operator.value,
              target: expr,
              isPostfix: true,
              line: operator.line,
              column: operator.column
            };
            continue;
          }
          break;
        }
        return expr;
      }

      function parsePrimary() {
        if (native && check("punct", "(") && peekToken(1)?.type === "punct" && peekToken(1)?.value === "{") {
          const openTok = advance();
          const block = parseBlock();
          consume("punct", ")", "Expected ')' after statement expression.");
          return {
            type: "stmt_expr",
            statements: block.statements || [],
            line: openTok.line,
            column: openTok.column
          };
        }
        if (match("keyword", "true")) {
          const token = previous();
          return { type: "literal", value: 1, literalType: "bool", line: token.line, column: token.column };
        }
        if (match("keyword", "false")) {
          const token = previous();
          return { type: "literal", value: 0, literalType: "bool", line: token.line, column: token.column };
        }
        if (match("keyword", "NULL")) {
          const token = previous();
          return { type: "null_literal", value: 0, literalType: "null", line: token.line, column: token.column };
        }
        if (match("keyword", "alloc")) {
          const keyword = previous();
          consume("punct", "(", "Expected '(' after alloc.");
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: false });
          consume("punct", ")", "Expected ')' after alloc type.");
          return {
            type: "alloc",
            allocType: normalizeTypeName(typeSpec.typeName || "int"),
            line: keyword.line || current().line,
            column: keyword.column || current().column
          };
        }
        if (match("keyword", "alloc_array")) {
          const keyword = previous();
          consume("punct", "(", "Expected '(' after alloc_array.");
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: false });
          consume("punct", ",", "Expected ',' after alloc_array element type.");
          const lengthExpr = parseExpression();
          consume("punct", ")", "Expected ')' after alloc_array arguments.");
          return {
            type: "alloc_array",
            allocType: normalizeTypeName(typeSpec.typeName || "int"),
            length: lengthExpr,
            line: keyword.line || current().line,
            column: keyword.column || current().column
          };
        }
        if (check("identifier") && isVisibleEnumerator(String(current().value || "").trim())) {
          const token = advance();
          return {
            type: "literal",
            value: enumeratorValue(token.value) | 0,
            literalType: "int",
            literalRadix: 10,
            line: token.line,
            column: token.column
          };
        }
        if (match("number")) {
          const token = previous();
          const rawValue = String(token.value || "");
          const converted = convertIntegerLiteral(rawValue, native);
          const literalValue = converted.value;
          if (!converted.ok) {
            diagnostics.push(createDiagnostic(converted.reason, token, "parse"));
          }
          if (!native && converted.ok && Number.isFinite(literalValue)) {
            const maxC0Literal = 0x80000000;
            if (literalValue < 0 || literalValue > maxC0Literal) {
              diagnostics.push(createDiagnostic(
                "Integer literal out of C0 range (expected 0..2^31).",
                token,
                "parse"
              ));
            }
          }
          return {
            type: "literal",
            value: Number.isFinite(literalValue) ? literalValue : 0,
            literalType: converted.literalType || "int",
            highWord: converted.highWord,
            literalRadix: converted.radix,
            line: token.line,
            column: token.column
          };
        }
        if (match("float")) {
          const token = previous();
          const rawValue = String(token.value || "0");
          const isSingle = /[fF]$/.test(rawValue);
          const numericText = rawValue.replace(/[fFlL]$/, "");
          let numericValue;
          if (/^0[xX]/.test(numericText)) {
            const m = /^0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?[pP]([+-]?[0-9]+)$/.exec(numericText);
            if (m) {
              const intPart = m[1] ? parseInt(m[1], 16) : 0;
              let fracPart = 0;
              if (m[2]) {
                for (let i = 0; i < m[2].length; i += 1) {
                  fracPart += parseInt(m[2][i], 16) * Math.pow(16, -(i + 1));
                }
              }
              numericValue = (intPart + fracPart) * Math.pow(2, parseInt(m[3], 10));
            } else {
              numericValue = NaN;
            }
          } else {
            numericValue = Number(numericText);
          }
          const buffer = new ArrayBuffer(8);
          const view = new DataView(buffer);
          let lowWord = 0;
          let highWord = 0;
          if (isSingle) {
            view.setFloat32(0, numericValue, true);
            lowWord = view.getInt32(0, true);
            numericValue = view.getFloat32(0, true);
          } else {
            view.setFloat64(0, numericValue, true);
            lowWord = view.getInt32(0, true);
            highWord = view.getInt32(4, true);
          }
          return {
            type: "float_literal",
            value: numericValue,
            floatType: isSingle ? "float" : "double",
            lowWord,
            highWord,
            line: token.line,
            column: token.column
          };
        }
        if (c99 && match("imaginary")) {
          const token = previous();
          const rawValue = String(token.value || "0i");
          const suffixMatch = /[fFlLiIjJ]+$/.exec(rawValue);
          const suffix = suffixMatch ? suffixMatch[0] : "";
          const isSingle = /[fF]/.test(suffix);
          const numericText = suffixMatch ? rawValue.slice(0, suffixMatch.index) : rawValue;
          let numericValue;
          if (/^0[xX]/.test(numericText)) {
            const m = /^0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?[pP]([+-]?[0-9]+)$/.exec(numericText);
            if (m) {
              const intPart = m[1] ? parseInt(m[1], 16) : 0;
              let fracPart = 0;
              if (m[2]) {
                for (let i = 0; i < m[2].length; i += 1) {
                  fracPart += parseInt(m[2][i], 16) * Math.pow(16, -(i + 1));
                }
              }
              numericValue = (intPart + fracPart) * Math.pow(2, parseInt(m[3], 10));
            } else {
              numericValue = /^0[xX][0-9a-fA-F]+$/.test(numericText) ? Number(numericText) : NaN;
            }
          } else {
            numericValue = Number(numericText);
          }
          const buffer = new ArrayBuffer(8);
          const view = new DataView(buffer);
          let lowWord = 0;
          let highWord = 0;
          if (isSingle) {
            view.setFloat32(0, numericValue, true);
            lowWord = view.getInt32(0, true);
            numericValue = view.getFloat32(0, true);
          } else {
            view.setFloat64(0, numericValue, true);
            lowWord = view.getInt32(0, true);
            highWord = view.getInt32(4, true);
          }
          const zeroNode = {
            type: "float_literal",
            value: 0,
            floatType: isSingle ? "float" : "double",
            lowWord: 0,
            highWord: 0,
            line: token.line,
            column: token.column
          };
          const imagNode = {
            type: "float_literal",
            value: numericValue,
            floatType: isSingle ? "float" : "double",
            lowWord,
            highWord,
            line: token.line,
            column: token.column
          };
          return {
            type: "struct_literal",
            valueType: isSingle ? "struct __wm_cfloat" : "struct __wm_cdouble",
            isConst: false,
            initializer: {
              type: "array_initializer",
              elements: [zeroNode, imagNode],
              line: token.line,
              column: token.column
            },
            line: token.line,
            column: token.column
          };
        }
        if (match("char")) {
          const token = previous();
          const literalValue = Number.parseInt(token.value, 10);
          return {
            type: "literal",
            value: Number.isFinite(literalValue) ? (literalValue | 0) : 0,
            literalType: native ? "int" : "char",
            line: token.line,
            column: token.column
          };
        }
        if (match("string")) {
          const token = previous();
          let value = String(token.value || "");
          if (native && check("string")) {
            // WG14 N1570 §6.4.5: join the contents after decoding each token's escapes.
            const parts = [value];
            while (match("string")) parts.push(previous().value);
            value = parts.join("");
          }
          return { type: "string_literal", value, line: token.line, column: token.column };
        }
        if (match("identifier")) {
          const nameToken = previous();
          if (enclosingFunction && nameToken.value === "__func__") enclosingFunction.usesName = true;
          return parsePostfixExpression({ type: "identifier", name: nameToken.value, line: nameToken.line, column: nameToken.column });
        }
        if (match("punct", "(")) {
          // Parentheses hold a full expression, so the comma operator is allowed here.
          const expr = parseCommaExpression();
          consume("punct", ")", "Expected ')' after grouped expression.");
          return parsePostfixExpression(expr);
        }
        const token = current();
        diagnostics.push(createDiagnostic("Expected expression.", token, "parse"));
        if (!atEnd()) advance();
        return { type: "literal", value: 0, line: token.line, column: token.column };
      }

      return {
        parseProgram,
        evaluateIntegerConstant,
        parsePreprocessingConstant() {
          try {
            const expression = parseConditional();
            if (!atEnd() || diagnostics.length) return NaN;
            const foldWide = (expr, depth = 0, skipEval = false) => {
              if (!expr || depth >= MAX_PARSER_NESTING) return null;
              const rec = (c, skip = skipEval) => foldWide(c, depth + 1, skip);
              if (expr.type === "literal") {
                const unsigned = String(expr.literalType || "").startsWith("unsigned");
                if (skipEval) return { unsigned, value: 0n };
                const lo = BigInt.asUintN(32, BigInt(expr.value | 0));
                const hi = expr.highWord !== undefined
                  ? BigInt.asUintN(32, BigInt(expr.highWord | 0))
                  : (unsigned ? 0n : (BigInt(expr.value | 0) < 0n ? 0xffffffffn : 0n));
                const u = (hi << 32n) | lo;
                return { unsigned, value: unsigned ? u : BigInt.asIntN(64, u) };
              }
              if (expr.type === "unary") {
                const a = rec(expr.argument);
                if (!a) return null;
                if (expr.operator === "!") return { unsigned: false, value: skipEval ? 0n : (a.value === 0n ? 1n : 0n) };
                if (expr.operator === "+") return a;
                if (expr.operator === "-") return { unsigned: a.unsigned, value: skipEval ? 0n : (a.unsigned ? BigInt.asUintN(64, -a.value) : BigInt.asIntN(64, -a.value)) };
                if (expr.operator === "~") return { unsigned: a.unsigned, value: skipEval ? 0n : (a.unsigned ? BigInt.asUintN(64, ~a.value) : BigInt.asIntN(64, ~a.value)) };
                return null;
              }
              if (expr.type === "ternary") {
                const c = rec(expr.condition);
                if (!c) return null;
                const takeTrue = !skipEval && c.value !== 0n;
                const y = rec(expr.whenTrue, skipEval || !takeTrue);
                const n = rec(expr.whenFalse, skipEval || takeTrue);
                if (!y || !n) return null;
                const unsigned = y.unsigned || n.unsigned;
                if (skipEval) return { unsigned, value: 0n };
                const chosen = takeTrue ? y.value : n.value;
                return { unsigned, value: unsigned ? BigInt.asUintN(64, chosen) : BigInt.asIntN(64, chosen) };
              }
              if (expr.type === "binary") {
                if (expr.operator === "&&") {
                  const l = rec(expr.left);
                  if (!l) return null;
                  if (skipEval || l.value === 0n) return { unsigned: false, value: 0n };
                  const r = rec(expr.right);
                  return r ? { unsigned: false, value: r.value !== 0n ? 1n : 0n } : null;
                }
                if (expr.operator === "||") {
                  const l = rec(expr.left);
                  if (!l) return null;
                  if (!skipEval && l.value !== 0n) return { unsigned: false, value: 1n };
                  const r = rec(expr.right, skipEval);
                  return r ? { unsigned: false, value: (!skipEval && r.value !== 0n) ? 1n : 0n } : null;
                }
                const l = rec(expr.left), r = rec(expr.right);
                if (!l || !r) return null;
                if (expr.operator === "<<" || expr.operator === ">>") {
                  const shiftUnsigned = l.unsigned;
                  if (skipEval) return { unsigned: shiftUnsigned, value: 0n };
                  const a = shiftUnsigned ? BigInt.asUintN(64, l.value) : BigInt.asIntN(64, l.value);
                  const b = r.unsigned ? BigInt.asUintN(64, r.value) : BigInt.asIntN(64, r.value);
                  if (b < 0n || b >= 64n) return null;
                  const shifted = expr.operator === "<<"
                    ? (BigInt.asUintN(64, a) << b)
                    : (shiftUnsigned ? (BigInt.asUintN(64, a) >> b) : (a >> b));
                  return { unsigned: shiftUnsigned, value: shiftUnsigned ? BigInt.asUintN(64, shifted) : BigInt.asIntN(64, shifted) };
                }
                const unsigned = l.unsigned || r.unsigned;
                if (skipEval) {
                  const isCmp = ["<", "<=", ">", ">=", "==", "!="].includes(expr.operator);
                  return { unsigned: isCmp ? false : unsigned, value: 0n };
                }
                const a = unsigned ? BigInt.asUintN(64, l.value) : BigInt.asIntN(64, l.value);
                const b = unsigned ? BigInt.asUintN(64, r.value) : BigInt.asIntN(64, r.value);
                const wrap = (v) => ({ unsigned, value: unsigned ? BigInt.asUintN(64, v) : BigInt.asIntN(64, v) });
                switch (expr.operator) {
                  case "+": return wrap(a + b);
                  case "-": return wrap(a - b);
                  case "*": return wrap(a * b);
                  case "/": return (b === 0n || (!unsigned && a === -(1n << 63n) && b === -1n)) ? null : wrap(a / b);
                  case "%": return (b === 0n || (!unsigned && a === -(1n << 63n) && b === -1n)) ? null : wrap(a % b);
                  case "&": return wrap(a & b);
                  case "|": return wrap(a | b);
                  case "^": return wrap(a ^ b);
                  case "<": return { unsigned: false, value: a < b ? 1n : 0n };
                  case "<=": return { unsigned: false, value: a <= b ? 1n : 0n };
                  case ">": return { unsigned: false, value: a > b ? 1n : 0n };
                  case ">=": return { unsigned: false, value: a >= b ? 1n : 0n };
                  case "==": return { unsigned: false, value: a === b ? 1n : 0n };
                  case "!=": return { unsigned: false, value: a !== b ? 1n : 0n };
                  default: return null;
                }
              }
              return null;
            };
            if (c99) {
              const wide = foldWide(expression);
              if (wide) return wide.value !== 0n ? 1 : 0;
            }
            const narrow = evaluateIntegerConstant(expression);
            if (Number.isFinite(narrow)) return narrow;
            const wide = foldWide(expression);
            return wide ? (wide.value !== 0n ? 1 : 0) : NaN;
          } catch (error) {
            if (error !== PARSER_NESTING_LIMIT) throw error;
            return NaN;
          }
        },
        diagnostics,
        warnings
      };
    }
    return { tokenize, createParser };
  };
})(typeof window !== "undefined" ? window : globalThis);
