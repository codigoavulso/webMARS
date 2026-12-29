// C1 preprocessing tokens and macro replacement (WG14 N1256, sections 6.4 and 6.10).
(function registerMiniCPreprocessor(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const identifier = /^[A-Za-z_][A-Za-z_0-9]*$/;
  const ppToken = /L?"(?:\\.|[^"\\])*"?|L?'(?:\\.|[^'\\])*'?|[A-Za-z_]\w*|(?:\d|\.\d)(?:[eEpP][+-]|[\w.])*|>>=|<<=|\.\.\.|%:%:|%:|<:(?!:(?!:|>))|:>|<%|%>|##|\+\+|--|->|&&|\|\||<<|>>|[=!<>+\-*/%&|^]=|[^\s]/g;
  const tokenLimit = 200000;

  // Keep original trivia for source output, including Mini-C contract comments.
  function tokensOf(code, original = code, line = 0, sourceLine = 1, continuations = []) {
    const tokens = [];
    let end = 0;
    let segment = 0;
    for (const match of code.matchAll(ppToken)) {
      if (match.index > end) tokens.push({ value: original.slice(end, match.index), trivia: true, line });
      while (segment < continuations.length && match.index >= continuations[segment]) segment++;
      tokens.push({ value: match[0], line, sourceLine: sourceLine + segment });
      end = match.index + match[0].length;
    }
    if (end < original.length) tokens.push({ value: original.slice(end), trivia: true, line });
    return tokens;
  }

  // A stringified argument keeps token spelling and collapses intervening trivia.
  function compact(tokens) {
    let space = false;
    const parts = [];
    for (const part of tokens) {
      if (part.trivia) space = true;
      else {
        parts.push(space ? { ...part, spaceBefore: true } : part);
        space = false;
      }
    }
    return parts;
  }

  function stringify(parts) {
    const spelling = parts.map((part, i) => (i && part.spaceBefore ? " " : "") + part.value).join("");
    return JSON.stringify(spelling);
  }

  const basePredefined = name => name === "__LINE__" || name === "__FILE__";
  const c99Predefined = Object.freeze({
    __STDC__: "1",
    __STDC_VERSION__: "199901L",
    __STDC_HOSTED__: "0"
  });

  registry.createMiniCPreprocessor = function createMiniCPreprocessor(evaluateExpression, { c99 = false } = {}) {
    const macros = new Map();
    let generatedTokens = 0;
    let generatedChars = 0;
    let expandingLine = 0;
    const isPredefined = name => basePredefined(name) || (c99 && Object.prototype.hasOwnProperty.call(c99Predefined, name));

    function predefinedValue(name, token, file) {
      if (name === "__LINE__") return String(token.sourceLine);
      if (name === "__FILE__") return JSON.stringify(file);
      return c99Predefined[name];
    }

    function countReplacement(value) {
      generatedTokens++;
      generatedChars += value.length + 2;
      if (generatedTokens > tokenLimit || generatedChars > 4 * 1024 * 1024) {
        throw Error("Macro expansion size limit exceeded.");
      }
    }

    function expand(tokens, file, depth = 0) {
      if (depth > 64) throw Error("Macro expansion nesting limit exceeded.");
      const pending = tokens.slice().reverse();
      const output = [];
      while (pending.length) {
        const token = pending.pop();
        expandingLine = token.line || 0;
        if (!token.trivia && c99 && token.value === "_Pragma") {
          // C99 §6.10.9: _Pragma("...") acts like #pragma; consume operator and string literal.
          let next = pending.length - 1;
          while (next >= 0 && pending[next].trivia) next--;
          if (pending[next]?.value === "(") {
            let arg = next - 1;
            while (arg >= 0 && pending[arg].trivia) arg--;
            let close = arg - 1;
            while (close >= 0 && pending[close].trivia) close--;
            if (arg >= 0 && /^L?"(?:\\.|[^"\\])*"$/.test(pending[arg].value) && close >= 0 && pending[close].value === ")") {
              pending.length = close;
              output.push({ value: " ", trivia: true, line: token.line });
              continue;
            }
          }
        }
        if (!token.trivia && isPredefined(token.value)) {
          const value = predefinedValue(token.value, token, file);
          countReplacement(value);
          output.push({ ...token, value, generated: true });
          continue;
        }
        const macro = !token.trivia && macros.get(token.value);
        if (!macro || token.hidden?.has(token.value)) {
          output.push(token);
          continue;
        }
        const argumentsByName = new Map();
        let enclosing = token.hidden;
        if (macro.params) {
          let next = pending.length - 1;
          while (next >= 0 && pending[next].trivia) next--;
          if (pending[next]?.value !== "(") {
            output.push(token);
            continue;
          }
          pending.length = next;
          const args = [[]];
          let nesting = 0;
          let closingToken;
          while (pending.length) {
            const part = pending.pop();
            if (part.value === ")" && !nesting) { closingToken = part; break; }
            if (part.value === "," && !nesting) { args.push([]); continue; }
            if (part.value === "(") nesting++;
            if (part.value === ")") nesting--;
            args[args.length - 1].push(part);
          }
          if (!closingToken) throw Error("Unclosed argument list for macro '" + token.value + "'.");
          if (macro.variadic) {
            const fixedCount = macro.params.length;
            if (!fixedCount && args.length === 1 && !args[0].some(part => !part.trivia)) {
              args.length = 0;
            }
            if (args.length < fixedCount) {
              throw Error("Wrong number of arguments for macro '" + token.value + "'.");
            }
            for (let i = 0; i < fixedCount; i++) argumentsByName.set(macro.params[i], compact(args[i]));
            const rest = [];
            for (let i = fixedCount; i < args.length; i++) {
              if (i > fixedCount) rest.push({ value: ",", line: token.line, sourceLine: token.sourceLine });
              for (const part of args[i]) rest.push(part);
            }
            argumentsByName.set("__VA_ARGS__", compact(rest));
          } else {
            if (!macro.params.length && args.length === 1 && !args[0].some(part => !part.trivia)) args.pop();
            if (args.length !== macro.params.length) throw Error("Wrong number of arguments for macro '" + token.value + "'.");
            for (let i = 0; i < args.length; i++) argumentsByName.set(macro.params[i], compact(args[i]));
          }
          // A call may start in one expansion and consume ')' from the original input.
          // Only macros disabled at both boundaries stay disabled in its replacement.
          if (enclosing) enclosing = [...enclosing].filter(name => closingToken.hidden?.has(name));
        }
        const hidden = new Set(enclosing);
        hidden.add(token.value);
        if (hidden.size > 64) throw Error("Macro expansion nesting limit exceeded.");
        const expandedArgs = new Map();
        const replacement = [];
        function insert(part, spaceBefore) {
          countReplacement(part.value);
          replacement.push({ value: part.value, line: token.line, sourceLine: token.sourceLine, generated: true, spaceBefore,
            hidden: part.hidden ? new Set([...hidden, ...part.hidden]) : hidden });
        }
        const isPasteOp = (value) => value === "##" || (c99 && value === "%:%:");
        const isStringizeOp = (value) => value === "#" || (c99 && value === "%:");
        let paste = false;
        for (let i = 0; i < macro.body.length; i++) {
          const part = macro.body[i];
          if (isPasteOp(part.value)) { paste = true; continue; }
          let items;
          if (macro.params && isStringizeOp(part.value)) {
            items = [{ value: stringify(argumentsByName.get(macro.body[++i].value)) }];
          } else if (argumentsByName.has(part.value)) {
            const raw = argumentsByName.get(part.value);
            if (paste || isPasteOp(macro.body[i + 1]?.value)) items = raw;
            else {
              if (!expandedArgs.has(part.value)) expandedArgs.set(part.value, compact(expand(raw, file, depth + 1)));
              items = expandedArgs.get(part.value);
            }
          } else items = [part];
          // An empty operand acts as a placemarker until all adjacent pastes finish.
          if (!items.length && (paste || isPasteOp(macro.body[i + 1]?.value))) items = [{ value: "" }];
          for (let j = 0; j < items.length; j++) {
            const item = items[j];
            if (j === 0 && paste) {
              const left = replacement.pop();
              const value = left.value + item.value;
              if (left.value && item.value && tokensOf(value).length !== 1) {
                throw Error("Token pasting does not form a single preprocessing token: '" + value + "'.");
              }
              const disabled = !left.value ? item.hidden : !item.value ? left.hidden
                : left.hidden && new Set([...left.hidden].filter(name => item.hidden?.has(name)));
              insert({ value, hidden: disabled }, left.spaceBefore);
            } else insert(item, j === 0 ? part.spaceBefore : item.spaceBefore);
          }
          paste = false;
        }
        if (replacement.length) replacement[0].spaceBefore = token.spaceBefore;
        if (!replacement.some(part => part.value)) output.push({ value: " ", trivia: true, line: token.line });
        for (let i = replacement.length - 1; i >= 0; i--) if (replacement[i].value) pending.push(replacement[i]);
      }
      return output;
    }

    function define(text) {
      const name = /^[A-Za-z_]\w*/.exec(text)?.[0];
      if (!name || name === "defined" || isPredefined(name)) throw Error("Expected a non-reserved macro name after #define.");
      let body = text.slice(name.length);
      let params = null;
      let variadic = false;
      if (body.startsWith("(")) {
        const end = body.indexOf(")");
        if (end < 0) throw Error("Unclosed macro parameter list.");
        const list = body.slice(1, end).trim();
        params = list ? list.split(",").map(param => param.trim()) : [];
        if (params.length && params[params.length - 1] === "...") {
          if (!c99) throw Error("Variadic macros require the C99 profile.");
          variadic = true;
          params.pop();
        }
        if (params.includes("...")) {
          throw Error("'...' must be the last parameter in a variadic macro.");
        }
        if (params.some(param => !identifier.test(param) || param === "__VA_ARGS__") || new Set(params).size !== params.length) {
          throw Error("Expected distinct, named macro parameters.");
        }
        body = body.slice(end + 1);
      }
      const replacement = compact(tokensOf(body));
      const allowedStringify = variadic ? [...params, "__VA_ARGS__"] : params;
      if (!variadic && replacement.some(item => item.value === "__VA_ARGS__")) {
        throw Error("__VA_ARGS__ can only appear in the expansion of a C99 variadic macro.");
      }
      const isPasteOp = (value) => value === "##" || (c99 && value === "%:%:");
      const isStringizeOp = (value) => value === "#" || (c99 && value === "%:");
      for (let i = 0; i < replacement.length; i++) {
        if (isPasteOp(replacement[i].value) && (!i || i === replacement.length - 1 || isPasteOp(replacement[i - 1].value))) {
          throw Error("Token pasting requires an operand on each side of ##.");
        }
        if (params && isStringizeOp(replacement[i].value) && !allowedStringify.includes(replacement[i + 1]?.value)) {
          throw Error("Stringification requires a macro parameter after #.");
        }
      }
      const previous = macros.get(name);
      if (previous && (previous.variadic !== variadic
          || JSON.stringify(params) !== JSON.stringify(previous.params)
          || replacement.length !== previous.body.length
          || replacement.some((item, index) => item.value !== previous.body[index].value
            || (index > 0 && item.spaceBefore !== previous.body[index].spaceBefore)))) {
        throw Error("Incompatible redefinition of macro '" + name + "'.");
      }
      macros.set(name, { params, variadic, body: replacement });
    }

    function condition(text, file, line, continuations) {
      const parts = compact(tokensOf(text, text, 0, line, continuations));
      const resolved = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part.value !== "defined") { resolved.push(part); continue; }
        const grouped = parts[i + 1]?.value === "(";
        if (grouped) i++;
        const name = parts[++i]?.value || "";
        if (!identifier.test(name) || (grouped && parts[++i]?.value !== ")")) throw Error("Expected an identifier after defined.");
        resolved.push({ ...part, value: macros.has(name) || isPredefined(name) ? "1" : "0" });
      }
      const expression = expand(resolved, file).map(part => identifier.test(part.value) ? "0" : part.value).join(" ");
      const value = evaluateExpression(expression);
      if (!Number.isFinite(value)) throw Error("Expected a supported integer constant expression in #if/#elif.");
      return value !== 0;
    }

    function includeOperand(text, file, line, continuations) {
      if (/^[<"]/.test(text)) return text;
      const expanded = expand(tokensOf(text, text, 0, line, continuations), file).filter(part => !part.trivia);
      if (expanded.length === 1 && /^".*"$/.test(expanded[0].value)) return expanded[0].value;
      if (expanded[0]?.value === "<" && expanded[expanded.length - 1]?.value === ">") {
        return expanded.map(part => part.value).join("");
      }
      throw Error("Expected a quoted or bracketed header name after #include.");
    }

    function expandText(text, file, line, continuations) {
      return expand(tokensOf(text, text, 0, line, continuations), file).filter(part => !part.trivia);
    }

    function handleDirective(name, text, stack, line, file, continuations) {
      const parent = stack[stack.length - 1];
      const active = parent?.active !== false;
      function macroName() {
        if (!identifier.test(text)) throw Error("Expected one macro name after #" + name + ".");
        return text;
      }
      if (name === "if" || name === "ifdef" || name === "ifndef") {
        const frame = { active: false, taken: false, parentActive: active, sawElse: false, line };
        stack.push(frame);
        if (active) frame.active = name === "if"
          ? condition(text, file, line, continuations)
          : (macros.has(macroName()) || isPredefined(text)) === (name === "ifdef");
        frame.taken = frame.active;
      } else if (name === "elif" || name === "else" || name === "endif") {
        if (!parent) throw Error("Unmatched #" + name + ".");
        if (name !== "elif" && text) throw Error("Unexpected tokens after #" + name + ".");
        if (name === "endif") stack.pop();
        else {
          if (parent.sawElse) throw Error("Unexpected #" + name + " after #else.");
          parent.sawElse = name === "else";
          parent.active = parent.parentActive && !parent.taken && (parent.sawElse || condition(text, file, line, continuations));
          parent.taken ||= parent.active;
        }
      } else if (!active) return true;
      else if (name === "define") define(text);
      else if (name === "undef") {
        if (isPredefined(macroName())) throw Error("Cannot undefine a predefined macro.");
        macros.delete(text);
      } else if (name === "error") throw Error("#error " + text);
      else if (c99 && name === "pragma") return true;
      else return false;
      return true;
    }

    function expandLines(lines, file) {
      const tokens = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const token of tokensOf(line.code, line.raw, i, line.logicalLine ?? line.line, line.continuations)) tokens.push(token);
        // Physical lines are rendered separately. This sentinel separates tokens during lookup.
        tokens.push({ value: "", trivia: true, line: i });
      }
      const result = lines.map(() => []);
      try {
        for (const part of expand(tokens, file)) {
          result[part.line].push(part.generated ? " " + part.value + " " : part.value);
        }
      } catch (error) {
        error.macroLine = expandingLine;
        throw error;
      }
      return result.map(parts => parts.join(""));
    }
    return { handleDirective, includeOperand, expandText, expandLines, hasMacros: () => macros.size > 0, hasPredefined: isPredefined };
  };
})(typeof window !== "undefined" ? window : globalThis);
