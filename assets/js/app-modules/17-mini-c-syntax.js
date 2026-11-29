// Tokenizes Mini-C source and parses declarations, statements and expressions into an AST.
(function registerMiniCSyntax(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMiniCSyntax) return;

  registry.createMiniCSyntax = function createMiniCSyntax({
    translateText, createDiagnostic, normalizeTypeName, normalizeArrayShape,
    arrayShapeProduct, layoutArrayInitializer, stringToByteList,
    FUNCTION_RETURN_TYPES, DECLARATION_TYPES, pointerTypeName, functionPointerTypeName, isDeclarationTypeName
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
    const MULTI_CHAR_PUNCT = [
      "<<=", ">>=",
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

    // C reads a leading zero as octal. Parsing it as decimal produced a silently
    // wrong value, so the radix is decided here once and reported to the caller,
    // which lets the C0 profiles reject a notation their reference does not define.
    function convertIntegerLiteral(rawValue) {
      const raw = String(rawValue ?? "").trim();
      if (!raw) return { ok: false, value: 0, radix: 10, reason: "Empty integer literal." };
      if (/^0[xX][0-9a-fA-F]+$/.test(raw)) {
        return { ok: true, value: Number.parseInt(raw.slice(2), 16), radix: 16 };
      }
      if (/^0[xX]/.test(raw)) {
        return { ok: false, value: 0, radix: 16, reason: `Malformed hexadecimal literal '${raw}'.` };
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

    function tokenize(sourceText, { startLine = 1, startColumn = 1, allowAnnotations = true } = {}) {
      const source = String(sourceText ?? "");
      const tokens = [];
      const diagnostics = [];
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
          startLine: tokenLine, startColumn: expressionColumn, allowAnnotations: false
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

        // Numeric escapes: '\xNN' and the octal '\NNN', both of which C uses to write
        // a byte that has no printable spelling.
        const finishNumericEscape = (code, spelling) => {
          if (!Number.isFinite(code) || code < 0 || code > 255) {
            return { ok: false, value: "", reason: `Escape sequence '\\${spelling}' is outside the 0..255 byte range.` };
          }
          if (code === 0 && options.allowNull === false) {
            return { ok: false, value: "", reason: "Null escape '\\0' is not allowed in string literals." };
          }
          return { ok: true, value: String.fromCharCode(code) };
        };

        if (escapeChar === "x" || escapeChar === "X") {
          let digits = "";
          while (digits.length < 2 && !atEnd() && /[0-9a-fA-F]/.test(peek())) digits += advance();
          if (!digits) {
            return { ok: false, value: "", reason: "Hexadecimal escape '\\x' needs at least one digit." };
          }
          return finishNumericEscape(Number.parseInt(digits, 16), `x${digits}`);
        }

        if (/[0-7]/.test(escapeChar)) {
          let digits = escapeChar;
          while (digits.length < 3 && !atEnd() && /[0-7]/.test(peek())) digits += advance();
          return finishNumericEscape(Number.parseInt(digits, 8), digits);
        }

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
          const type = KEYWORDS.has(value) ? "keyword" : "identifier";
          addToken(type, value, tokenLine, tokenColumn);
          continue;
        }

        if (/[0-9]/.test(ch)) {
          let value = "";
          if (ch === "0" && (peek(1) === "x" || peek(1) === "X")) {
            value += advance();
            value += advance();
            while (!atEnd() && /[0-9a-fA-F]/.test(peek())) value += advance();
          } else {
            while (!atEnd() && /[0-9]/.test(peek())) value += advance();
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
      return { tokens, diagnostics };
    }

    function createParser(tokens) {
      let position = 0;
      const diagnostics = [];
      const warnings = [];
      const typedefNames = new Set();
      const enumTypeNames = new Set();
      const functionTypedefNames = new Set();
      const structNames = new Set();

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
          return typedefNames.has(String(token.value || "").trim());
        }
        if (token.type === "keyword" && token.value === "enum") return true;
        if (token.type === "keyword" && token.value === "struct") {
          return peekToken(1)?.type === "identifier";
        }
        if (token.type !== "keyword") return false;
        const normalized = normalizeTypeName(token.value);
        return allowVoid ? FUNCTION_RETURN_TYPES.has(normalized) : DECLARATION_TYPES.has(normalized);
      }

      function parseTypeSpecifier(options = {}) {
        const allowVoid = options.allowVoid !== false;
        const allowConst = options.allowConst !== false;
        let isConst = false;
        let constToken = null;

        if (allowConst && match("keyword", "const")) {
          isConst = true;
          constToken = previous();
        }

        let typeToken = null;
        let baseTypeName = "";
        if (check("keyword", "enum")) {
          typeToken = advance();
          if (check("identifier")) advance();
          baseTypeName = "int";
        } else if (check("keyword", "struct")) {
          const structToken = advance();
          const structNameToken = consume("identifier", null, "Expected struct name after 'struct'.");
          const structName = String(structNameToken?.value || "").trim();
          if (structName) structNames.add(structName);
          typeToken = structToken;
          baseTypeName = normalizeTypeName(`struct ${structName || "__error_struct"}`);
        } else if (check("identifier") && typedefNames.has(String(current().value || "").trim())) {
          typeToken = advance();
          baseTypeName = normalizeTypeName(typeToken.value);
        } else if (check("keyword") && isTypeToken(current(), allowVoid)) {
          typeToken = advance();
          baseTypeName = normalizeTypeName(typeToken.value);
        }

        if (typeToken) {
          let pointerDepth = 0;
          while (match("punct", "*")) pointerDepth += 1;
          const functionTypedef = functionTypedefNames.has(baseTypeName);
          const effectivePointerDepth = functionTypedef
            ? Math.max(0, pointerDepth - 1)
            : pointerDepth;
          return {
            typeName: effectivePointerDepth > 0 ? pointerTypeName(baseTypeName, effectivePointerDepth) : baseTypeName,
            pointerDepth,
            baseTypeName,
            isConst,
            typeToken,
            constToken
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
        const structs = [];
        const typedefs = [];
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
              if (topLevelItem.type === "function") {
                topLevelItem.body.statements = pendingContracts.concat(topLevelItem.body.statements);
                functions.push(topLevelItem);
              } else {
                if (pendingContracts.length) warnDanglingContract(pendingContracts[0]);
                if (topLevelItem.type === "prototype") prototypes.push(topLevelItem);
                else if (topLevelItem.type === "declaration") globals.push(topLevelItem);
                else if (topLevelItem.type === "struct_decl") structs.push(topLevelItem);
                else if (topLevelItem.type === "typedef_decl") typedefs.push(topLevelItem);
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
        return { type: "program", functions, prototypes, globals, structs, typedefs };
      }

      function isFunctionAnnotation() {
        return current()?.annotation === true && (check("keyword", "requires") || check("keyword", "ensures"));
      }

      function warnDanglingContract(contract) {
        warnings.push(createDiagnostic("Dangling function contract annotation without a following function definition.", contract, "preprocess"));
      }

      function parsePrototypeFromHeader(returnType, nameToken, params) {
        return {
          type: "prototype",
          name: nameToken?.value || "__error",
          returnType,
          params,
          line: nameToken?.line || current().line,
          column: nameToken?.column || current().column
        };
      }

      function parseTopLevelItem() {
        if (check("keyword", "typedef")) return parseTypedefItem();
        if (check("keyword", "enum")) return parseEnumItem();
        if (check("keyword", "struct")) {
          const lookaheadName = peekToken(1);
          const lookaheadBody = peekToken(2);
          if (lookaheadName?.type === "identifier" && (lookaheadBody?.value === "{" || lookaheadBody?.value === ";")) {
            return parseStructItem();
          }
        }
        if (!isTypeToken(current(), true) && !check("keyword", "const")) {
          diagnostics.push(createDiagnostic("Expected top-level declaration or function definition.", current(), "parse"));
          if (!atEnd()) advance();
          return null;
        }

        const typeSpec = parseTypeSpecifier({ allowVoid: true, allowConst: true });
        const returnOrDeclType = typeSpec.typeName;
        const nameToken = consume("identifier", null, "Expected identifier after type specifier.");
        if (!nameToken) return null;

        if (match("punct", "(")) {
          const params = parseParameters();
          consume("punct", ")", "Expected ')' after function parameters.");
          const headerContracts = [];
          while (isFunctionAnnotation()) headerContracts.push(parseContractAssert(advance()));
          if (match("punct", ";")) {
            if (headerContracts.length) warnDanglingContract(headerContracts[0]);
            return parsePrototypeFromHeader(returnOrDeclType, nameToken, params);
          }
          const body = parseBlock();
          if (headerContracts.length) body.statements = headerContracts.concat(body.statements);
          return {
            type: "function",
            name: nameToken.value,
            returnType: returnOrDeclType,
            params,
            body,
            line: nameToken.line || current().line,
            column: nameToken.column || current().column
          };
        }

        return parseDeclarationFromHeader(typeSpec, nameToken, true, true);
      }

      const enumConstants = new Map();

      function parseEnumItem() {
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
            const valueToken = consume("number", null, "Expected a constant value after '=' in an enumerator.");
            if (valueToken) {
              const converted = convertIntegerLiteral(valueToken.value);
              if (!converted.ok) diagnostics.push(createDiagnostic(converted.reason, valueToken, "parse"));
              else nextValue = converted.value | 0;
            }
          }
          if (enumConstants.has(memberName)) {
            diagnostics.push(createDiagnostic(translateText("Duplicate enumerator '{name}'.", { name: memberName }), nameToken, "parse"));
          }
          enumConstants.set(memberName, nextValue | 0);
          members.push({ name: memberName, value: nextValue | 0 });
          nextValue = (nextValue | 0) + 1;
          if (!match("punct", ",")) break;
        }
        consume("punct", "}", "Expected '}' to close the enumerator list.");
        consume("punct", ";", "Expected ';' after an enum declaration.");
        if (enumName) enumTypeNames.add(enumName);
        return { type: "enum_declaration", name: enumName, members, line: enumToken.line, column: enumToken.column };
      }

      function parseStructItem() {
        const structToken = consume("keyword", "struct", "Expected 'struct'.");
        const nameToken = consume("identifier", null, "Expected struct name.");
        const structName = String(nameToken?.value || "").trim() || "__error_struct";
        if (structName) structNames.add(structName);
        if (match("punct", ";")) {
          return {
            type: "struct_decl",
            name: structName,
            fields: [],
            forward: true,
            line: structToken?.line || current().line,
            column: structToken?.column || current().column
          };
        }
        consume("punct", "{", "Expected '{' to start struct body.");
        const fields = [];
        while (!atEnd() && !check("punct", "}")) {
          const fieldType = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          const fieldNameToken = consume("identifier", null, "Expected struct field name.");
          if (!fieldNameToken) break;
          consume("punct", ";", "Expected ';' after struct field declaration.");
          fields.push({
            type: "field",
            name: String(fieldNameToken.value || "__error_field"),
            valueType: normalizeTypeName(fieldType.typeName || "int"),
            line: fieldNameToken.line || current().line,
            column: fieldNameToken.column || current().column
          });
        }
        consume("punct", "}", "Expected '}' after struct body.");
        consume("punct", ";", "Expected ';' after struct declaration.");
        return {
          type: "struct_decl",
          name: structName,
          fields,
          forward: false,
          line: structToken?.line || current().line,
          column: structToken?.column || current().column
        };
      }

      function parseTypedefItem() {
        const typedefToken = consume("keyword", "typedef", "Expected 'typedef'.");
        const aliasedType = parseTypeSpecifier({ allowVoid: false, allowConst: true });
        let aliasToken = null;
        let valueType = normalizeTypeName(aliasedType.typeName || "int");
        if (check("punct", "(") && peekToken(1)?.type === "punct" && peekToken(1)?.value === "*") {
          consume("punct", "(", "Expected '(' to start function pointer typedef.");
          consume("punct", "*", "Expected '*' in function pointer typedef.");
          aliasToken = consume("identifier", null, "Expected typedef alias name.");
          consume("punct", ")", "Expected ')' after function pointer typedef name.");
          consume("punct", "(", "Expected '(' after function pointer typedef name.");
          const params = parseParameters();
          consume("punct", ")", "Expected ')' after function pointer typedef parameters.");
          valueType = functionPointerTypeName(
            aliasedType.typeName || "int",
            params.map((param) => (param.declarationKind === "array"
              ? pointerTypeName(param.valueType || "int", 1)
              : normalizeTypeName(param.valueType || "int")))
          );
        } else {
          aliasToken = consume("identifier", null, "Expected typedef alias name.");
          if (check("punct", "(")) {
            consume("punct", "(", "Expected '(' after typedef function alias.");
            const params = parseParameters();
            consume("punct", ")", "Expected ')' after typedef function parameters.");
            valueType = functionPointerTypeName(
              aliasedType.typeName || "int",
              params.map((param) => (param.declarationKind === "array"
                ? pointerTypeName(param.valueType || "int", 1)
                : normalizeTypeName(param.valueType || "int")))
            );
            const functionAliasName = String(aliasToken?.value || "").trim();
            if (functionAliasName) functionTypedefNames.add(functionAliasName);
          }
        }
        consume("punct", ";", "Expected ';' after typedef declaration.");
        const aliasName = String(aliasToken?.value || "").trim();
        if (aliasName) typedefNames.add(aliasName);
        return {
          type: "typedef_decl",
          alias: aliasName || "__error_typedef",
          valueType,
          line: typedefToken?.line || current().line,
          column: typedefToken?.column || current().column
        };
      }

      function parseParameters() {
        const params = [];
        if (check("punct", ")")) return params;
        if (check("keyword", "void") && peekToken(1)?.type === "punct" && peekToken(1)?.value === ")") {
          advance();
          return params;
        }
        while (!atEnd() && !check("punct", ")")) {
          const paramTypeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          const nameToken = consume("identifier", null, "Expected parameter name.");
          const paramName = String(nameToken?.value || "__error_param");
          const arraySpec = parseArrayLengthSpec(paramTypeSpec?.typeToken || nameToken, paramName, {
            allowOmittedLeading: true,
            allowOmittedInner: false
          });
          const declarationKind = arraySpec ? "array" : "scalar";
          let arrayShape = arraySpec ? normalizeArrayShape(arraySpec.arrayShape, [1]) : [1];
          if (arraySpec) {
            // C-style parameter decay: first dimension is pointer-like and treated as unknown.
            if (arrayShape.length) arrayShape[0] = 0;
            for (let i = 1; i < arrayShape.length; i += 1) {
              if (!Number.isFinite(arrayShape[i]) || arrayShape[i] <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array parameter '{paramName}' requires positive inner dimensions.", { paramName }), nameToken || paramTypeSpec?.typeToken, "parse"));
                arrayShape[i] = 1;
              }
            }
          }
          params.push({
            type: "param",
            name: nameToken?.value || "__error_param",
            valueType: paramTypeSpec.typeName,
            isConst: paramTypeSpec.isConst === true,
            declarationKind,
            arrayShape,
            line: nameToken?.line || current().line,
            column: nameToken?.column || current().column
          });
          if (!match("punct", ",")) break;
        }
        return params;
      }

      function parseBlock() {
        const startToken = consume("punct", "{", "Expected '{' to start block.");
        const statements = [];
        while (!atEnd() && !check("punct", "}")) {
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
        if ((check("keyword") && isDeclarationTypeName(current().value))
          || (check("identifier") && typedefNames.has(String(current().value || "").trim()))
          || check("keyword", "const")) {
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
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

      function parseArrayLengthSpec(typeToken, ownerName, options = {}) {
        if (!match("punct", "[")) return null;
        const allowOmittedLeading = options.allowOmittedLeading !== false;
        const allowOmittedInner = options.allowOmittedInner === true;
        const arrayShape = [];
        let dimensionIndex = 0;

        while (true) {
          let lengthValue = 1;
          if (check("punct", "]")) {
            consume("punct", "]", "Expected ']' after array length.");
            const allowOmittedCurrent = dimensionIndex === 0 ? allowOmittedLeading : allowOmittedInner;
            if (!allowOmittedCurrent) {
              diagnostics.push(createDiagnostic(translateText("Array '{value}' requires explicit length for dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), typeToken, "parse"));
            }
            lengthValue = 0;
          } else {
            if (check("identifier") && enumConstants.has(String(current().value || "").trim())) {
              const enumToken = advance();
              const enumValue = enumConstants.get(String(enumToken.value || "").trim()) | 0;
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
              const converted = convertIntegerLiteral(lengthToken.value);
              if (!converted.ok) {
                diagnostics.push(createDiagnostic(converted.reason, lengthToken, "parse"));
              }
              const parsed = converted.ok ? converted.value : Number.NaN;
              if (!Number.isFinite(parsed) || parsed <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array '{value}' must have a positive length in dimension {index}.", { value: ownerName || "value", index: dimensionIndex + 1 }), lengthToken, "parse"));
              } else {
                lengthValue = parsed | 0;
              }
            }
            consume("punct", "]", "Expected ']' after array length.");
          }

          arrayShape.push(lengthValue);
          dimensionIndex += 1;
          if (!match("punct", "[")) break;
        }

        return {
          arrayShape,
          line: typeToken?.line || current().line,
          column: typeToken?.column || current().column
        };
      }

      function parseArrayInitializer(typeToken) {
        return withParserNesting("arrayInitializer", () => parseArrayInitializerBody(typeToken));
      }

      function parseArrayInitializerBody(typeToken) {
        const opener = consume("punct", "{", "Expected '{' to start array initializer.");
        const elements = [];
        while (!atEnd() && !check("punct", "}")) {
          if (check("punct", "{")) elements.push(parseArrayInitializer(typeToken));
          else elements.push(parseExpression());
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
        const name = nameToken?.value || (isGlobal ? "__error_global" : "__error_local");
        const declaredType = normalizeTypeName(typeSpec?.typeName || "int");
        const typeToken = typeSpec?.typeToken || current();
        const arraySpec = parseArrayLengthSpec(typeToken, name, {
          allowOmittedLeading: true,
          allowOmittedInner: false
        });
        let initializer = null;
        if (match("punct", "=")) {
          if (arraySpec && check("punct", "{")) initializer = parseArrayInitializer(typeToken);
          else initializer = parseExpression();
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
              const { used } = layoutArrayInitializer(initializer, arrayShape);
              const innerStride = arrayShapeProduct(arrayShape, 1) || 1;
              const inferredLeading = Math.ceil(used / innerStride);
              if (inferredLeading <= 0) {
                diagnostics.push(createDiagnostic(translateText("Array '{name}' with omitted leading dimension requires initializer elements.", { name }), initializer, "parse"));
                arrayShape[0] = 1;
              } else {
                arrayShape[0] = inferredLeading | 0;
              }
            } else if (declaredType === "char" && initializer?.type === "string_literal") {
              arrayShape[0] = Math.max(1, stringToByteList(initializer.value || "").length) | 0;
            } else {
              diagnostics.push(createDiagnostic(translateText("Array '{name}' with omitted leading dimension requires a brace initializer list.", { name }), nameToken || typeToken, "parse"));
              arrayShape[0] = 1;
            }
          }
        }
        if (requireSemicolon) consume("punct", ";", "Expected ';' after variable declaration.");
        return {
          type: "declaration",
          storage: isGlobal ? "global" : "local",
          valueType: declaredType,
          isConst: typeSpec?.isConst === true,
          declarationKind: arraySpec ? "array" : "scalar",
          arrayShape,
          arrayLength: arrayShape[0] || 1,
          name,
          initializer,
          line: typeToken?.line || current().line,
          column: typeToken?.column || current().column
        };
      }

      function parseDeclarationFromKeyword(typeSpec, requireSemicolon = true) {
        const nameToken = consume("identifier", null, "Expected variable name after type specifier.");
        // C allows one type specifier to introduce several declarators. The first one
        // is parsed without the terminator so the list can be continued.
        const first = parseDeclarationFromHeader(typeSpec, nameToken, false, false);
        const declarations = [first];
        while (check("punct", ",")) {
          advance();
          // In C the pointer stars belong to the declarator, not to the type: in
          // 'int* p, q' only p is a pointer, so each declarator counts its own.
          let pointerDepth = 0;
          while (match("punct", "*")) pointerDepth += 1;
          const nextName = consume("identifier", null, "Expected variable name after ',' in declaration.");
          if (!nextName) break;
          const base = typeSpec?.baseTypeName || normalizeTypeName(typeSpec?.typeName || "int");
          const declaratorSpec = {
            ...typeSpec,
            pointerDepth,
            typeName: pointerDepth > 0 ? pointerTypeName(base, pointerDepth) : base
          };
          declarations.push(parseDeclarationFromHeader(declaratorSpec, nextName, false, false));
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
        if (!check("punct", ";")) expression = parseExpression();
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
        const condition = parseExpression();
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
        consume("punct", "(", "Expected '(' after 'switch'.");
        const discriminant = parseCommaExpression();
        consume("punct", ")", "Expected ')' after switch discriminant.");
        consume("punct", "{", "Expected '{' to start the switch body.");
        const sections = [];
        let current_section = null;
        while (!atEnd() && !check("punct", "}")) {
          if (match("keyword", "case")) {
            const caseToken = previous();
            const test = parseExpression();
            consume("punct", ":", "Expected ':' after a case label.");
            current_section = { test, isDefault: false, statements: [], line: caseToken.line, column: caseToken.column };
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

      function parseDoWhile(keywordToken) {
        const body = parseStatement();
        consume("keyword", "while", "Expected 'while' after the body of 'do'.");
        consume("punct", "(", "Expected '(' after 'while'.");
        const condition = parseExpression();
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
        const condition = parseExpression();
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
        consume("punct", "(", "Expected '(' after 'for'.");
        let init = null;
        if (!check("punct", ";")) {
          if ((check("keyword") && isDeclarationTypeName(current().value))
            || check("keyword", "const")) {
            const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
            init = parseForInitDeclaration(typeSpec);
          } else {
            init = parseCommaExpression();
          }
        }
        consume("punct", ";", "Expected ';' after for-init clause.");

        let condition = null;
        if (!check("punct", ";")) condition = parseExpression();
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
        const whenTrue = parseExpression();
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

        if (token.type === "keyword" && token.value === "const") {
          offset += 1;
          token = peekToken(offset);
          if (!token) return false;
        }

        if (token.type === "keyword" && token.value === "struct") {
          const structNameToken = peekToken(offset + 1);
          if (!structNameToken || structNameToken.type !== "identifier") return false;
          offset += 2;
        } else if (token.type === "identifier" && typedefNames.has(String(token.value || "").trim())) {
          offset += 1;
        } else if (isTypeToken(token, false)) {
          offset += 1;
        } else {
          return false;
        }

        while (true) {
          const pointerToken = peekToken(offset);
          if (!pointerToken || pointerToken.type !== "punct" || pointerToken.value !== "*") break;
          offset += 1;
        }

        const closingToken = peekToken(offset);
        return Boolean(closingToken && closingToken.type === "punct" && closingToken.value === ")");
      }

      function parseUnary() {
        return withParserNesting("unary", parseUnaryBody);
      }

      function parseUnaryBody() {
        if (check("keyword", "sizeof")) {
          const keywordToken = advance();
          let operand = null;
          let typeSpec = null;
          if (check("punct", "(")) {
            const save = position;
            advance();
            const typeStart = isTypeToken(current(), false)
              || check("keyword", "struct")
              || (check("identifier") && typedefNames.has(String(current().value || "").trim()));
            if (typeStart) {
              typeSpec = parseTypeSpecifier({ allowVoid: false });
              consume("punct", ")", "Expected ')' after the type in 'sizeof'.");
            } else {
              position = save;
            }
          }
          if (!typeSpec) operand = parseUnary();
          return {
            type: "sizeof",
            typeName: typeSpec ? typeSpec.typeName : null,
            operand,
            line: keywordToken.line,
            column: keywordToken.column
          };
        }
        if (check("punct", "+") && !check("punct", "++")) {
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
          const typeSpec = parseTypeSpecifier({ allowVoid: false, allowConst: true });
          consume("punct", ")", "Expected ')' after cast type.");
          const expression = parseUnary();
          return {
            type: "cast",
            targetType: normalizeTypeName(typeSpec?.typeName || "int"),
            expression,
            line: openToken?.line || current().line,
            column: openToken?.column || current().column
          };
        }
          if (match("punct", "!") || match("punct", "-") || match("punct", "+") || match("punct", "~") || match("punct", "*") || match("punct", "&")) {
            const operator = previous();
            const argument = parseUnary();
            return { type: "unary", operator: operator.value, argument, line: operator.line, column: operator.column };
          }
        return parsePrimary();
      }

      function parsePostfixExpression(baseExpr) {
        let expr = baseExpr;
        while (!atEnd()) {
          if (match("punct", "(")) {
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
            const indexExpr = parseExpression();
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
        if (check("identifier") && enumConstants.has(String(current().value || "").trim())) {
          const token = advance();
          return {
            type: "literal",
            value: enumConstants.get(String(token.value || "").trim()) | 0,
            literalType: "int",
            literalRadix: 10,
            line: token.line,
            column: token.column
          };
        }
        if (match("number")) {
          const token = previous();
          const rawValue = String(token.value || "");
          const converted = convertIntegerLiteral(rawValue);
          const literalValue = converted.value;
          if (!converted.ok) {
            diagnostics.push(createDiagnostic(converted.reason, token, "parse"));
          }
          if (converted.ok && Number.isFinite(literalValue)) {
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
            literalType: "int",
            literalRadix: converted.radix,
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
            literalType: "char",
            line: token.line,
            column: token.column
          };
        }
        if (match("string")) {
          const token = previous();
          return { type: "string_literal", value: String(token.value || ""), line: token.line, column: token.column };
        }
        if (match("identifier")) {
          const nameToken = previous();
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
        diagnostics,
        warnings
      };
    }
    return { tokenize, createParser };
  };
})(typeof window !== "undefined" ? window : globalThis);
