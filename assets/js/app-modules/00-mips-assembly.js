// MIPS source syntax, instruction word encoding/decoding, and reference pseudo-instruction matching.
(function registerMipsAssembly(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMipsAssembly) return;

  registry.createMipsAssembly = function createMipsAssembly({ clamp32, signExtend16, zeroExtend16, toHex }) {
    function stripToken(token) {
      return token.replace(/[(),]/g, "").trim();
    }

    function parseImmediate(token) {
      const literal = token.trim();
      if (/^'(?:\\.|[^\\'])'$/.test(literal)) {
        const body = literal.slice(1, -1);
        if (!body.startsWith("\\")) {
          return body.charCodeAt(0);
        }
        const esc = body[1];
        if (esc === "n") return "\n".charCodeAt(0);
        if (esc === "t") return "\t".charCodeAt(0);
        if (esc === "r") return "\r".charCodeAt(0);
        if (esc === "0") return 0;
        if (esc === "'") return "'".charCodeAt(0);
        if (esc === '"') return '"'.charCodeAt(0);
        if (esc === "\\") return "\\".charCodeAt(0);
        return esc.charCodeAt(0);
      }
      const clean = stripToken(literal).replace(/_/g, "");
      if (/^[-+]?0x[\da-f]+$/i.test(clean)) {
        return parseInt(clean, 16);
      }
      if (/^[-+]?0b[01]+$/i.test(clean)) {
        const sign = clean.startsWith("-") ? -1 : 1;
        const bits = clean.replace(/^[-+]?0b/i, "");
        return sign * parseInt(bits, 2);
      }
      if (/^[-+]?\d+$/.test(clean)) {
        return parseInt(clean, 10);
      }
      return Number.NaN;
    }

    function extractOffsetAndBase(token) {
      const clean = token.replace(/\s+/g, "");
      const match = /^([-+]?0x[\da-f]+|[-+]?\d+)?\((\$?[\w\d]+)\)$/i.exec(clean);
      if (!match) {
        return null;
      }
      return {
        offset: match[1] ? parseImmediate(match[1]) : 0,
        base: match[2]
      };
    }

    function normalizeRegisterToken(token) {
      return stripToken(token).toLowerCase().replace(/^\$/, "");
    }

    // A backslash escapes the next character inside a literal, including
    // another backslash. Delimiters themselves count as literal characters.
    function createLiteralScanner() {
      let quote = "";
      let escaped = false;
      return (ch) => {
        if (quote) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === quote) quote = "";
          return true;
        }
        if (ch !== '"' && ch !== "'") return false;
        quote = ch;
        return true;
      };
    }

    function findOutsideLiterals(text, separator) {
      const inLiteral = createLiteralScanner();
      for (let i = 0; i < text.length; i += 1) {
        if (!inLiteral(text[i]) && text[i] === separator) return i;
      }
      return -1;
    }

    function stripComment(line) {
      const index = findOutsideLiterals(line, "#");
      return index < 0 ? line : line.slice(0, index);
    }

    function splitArguments(text) {
      const values = [];
      let current = "";
      const inLiteral = createLiteralScanner();

      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (!inLiteral(ch) && ch === ",") {
          const token = current.trim();
          if (token) values.push(token);
          current = "";
          continue;
        }

        current += ch;
      }

      const token = current.trim();
      if (token) values.push(token);
      return values;
    }

    function parseStringLiteral(token) {
      const raw = String(token ?? "").trim();
      if (!raw.startsWith('"') || !raw.endsWith('"')) return null;

      let output = "";
      for (let i = 1; i < raw.length - 1; i += 1) {
        const ch = raw[i];
        if (ch !== "\\") {
          output += ch;
          continue;
        }

        i += 1;
        if (i >= raw.length - 1) break;
        const esc = raw[i];
        if (esc === "n") output += "\n";
        else if (esc === "t") output += "\t";
        else if (esc === "r") output += "\r";
        else if (esc === "0") output += "\0";
        else if (esc === "\\") output += "\\";
        else if (esc === '"') output += '"';
        else if (esc === "'") output += "'";
        else output += esc;
      }

      return output;
    }

    function tokenizeAssemblerStatement(statement, splitAddress) {
      const input = String(statement ?? "").trim();
      if (!input) return [];

      const tokens = [];
      let current = "";
      const inLiteral = createLiteralScanner();

      const flush = () => {
        const token = current.trim();
        if (token) tokens.push(token);
        current = "";
      };

      for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inLiteral(ch)) {
          current += ch;
          continue;
        }

        if (splitAddress && (ch === "(" || ch === ")")) {
          flush();
          tokens.push(ch);
          continue;
        }

        if (splitAddress && (ch === "+" || ch === "-")) {
          const trimmed = current.trim();
          const next = input.slice(i + 1).trimStart();
          if (trimmed && /^[A-Za-z_.$][\w.$]*$/.test(trimmed) && /^(?:0x[\da-f]+|\d+)/i.test(next)) {
            flush();
            tokens.push(ch);
            continue;
          }
        }

        if (ch === "," || /\s/.test(ch)) {
          flush();
          continue;
        }

        current += ch;
      }

      flush();
      return tokens;
    }

    function tokenizeStatement(statement) {
      return tokenizeAssemblerStatement(statement, false);
    }

    function isAssemblerIdentifierStart(ch) {
      return /[A-Za-z_.$]/.test(String(ch ?? ""));
    }

    function isAssemblerIdentifierPart(ch) {
      return /[\w.$]/.test(String(ch ?? ""));
    }

    function replaceIdentifiersOutsideLiterals(statement, replacer, maximumLength = Number.MAX_SAFE_INTEGER) {
      const input = String(statement ?? "");
      if (!input) return "";
      if (!Number.isSafeInteger(maximumLength) || maximumLength < 0) return null;

      let output = "";
      let outputLength = 0;
      let current = "";
      const inLiteral = createLiteralScanner();

      const append = (value) => {
        const text = String(value ?? "");
        if (text.length > maximumLength - outputLength) return false;
        output += text;
        outputLength += text.length;
        return true;
      };

      const flush = () => {
        if (!current) return true;
        const replacement = typeof replacer === "function" ? replacer(current) : current;
        if (!append(replacement == null ? current : replacement)) return false;
        current = "";
        return true;
      };

      for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inLiteral(ch)) {
          if (!flush() || !append(ch)) return null;
          continue;
        }

        if (ch === "#") {
          if (!flush() || !append(input.slice(i))) return null;
          return output;
        }

        if (!current) {
          if (isAssemblerIdentifierStart(ch)) {
            current = ch;
          } else if (!append(ch)) return null;
          continue;
        }

        if (isAssemblerIdentifierPart(ch)) {
          current += ch;
          continue;
        }

        if (!flush()) return null;
        if (isAssemblerIdentifierStart(ch)) {
          current = ch;
        } else if (!append(ch)) return null;
      }

      return flush() ? output : null;
    }

    function replaceMacroParametersOutsideLiterals(statement, replacements, maximumLength = Number.MAX_SAFE_INTEGER) {
      const input = String(statement ?? "");
      if (!input || !(replacements instanceof Map) || replacements.size === 0) return input;
      if (!Number.isSafeInteger(maximumLength) || maximumLength < 0) return null;

      let output = "";
      let outputLength = 0;
      const inLiteral = createLiteralScanner();
      const append = (value) => {
        const text = String(value ?? "");
        if (text.length > maximumLength - outputLength) return false;
        output += text;
        outputLength += text.length;
        return true;
      };

      for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inLiteral(ch)) {
          if (!append(ch)) return null;
          continue;
        }

        if (ch === "#") {
          return append(input.slice(i)) ? output : null;
        }

        if ((ch === "%" || ch === "$") && i + 1 < input.length && isAssemblerIdentifierPart(input[i + 1])) {
          let end = i + 1;
          while (end < input.length && isAssemblerIdentifierPart(input[end])) end += 1;
          const token = input.slice(i, end);
          if (!append(replacements.has(token) ? replacements.get(token) : token)) return null;
          i = end - 1;
          continue;
        }

        if (!append(ch)) return null;
      }

      return output;
    }

    function isPotentialSymbolExpression(text) {
      const expression = stripToken(String(text ?? ""));
      if (!expression) return false;
      let sawIdentifier = false;
      const substituted = expression.replace(/[A-Za-z_.$][\w.$]*/g, () => {
        sawIdentifier = true;
        return "1";
      });
      if (!sawIdentifier) return false;
      return /^[0-9a-fxX()\s+\-*/%<>&|^~]+$/.test(substituted);
    }

    function parseMacroInvocation(statement) {
      const input = String(statement ?? "").trim();
      if (!input) return null;
      const match = /^([A-Za-z_.$][\w.$]*)(.*)$/.exec(input);
      if (!match) return null;
      let argsText = String(match[2] ?? "").trim();
      if (argsText.startsWith("(") && argsText.endsWith(")")) {
        argsText = argsText.slice(1, -1).trim();
      }
      return {
        name: match[1],
        args: argsText ? tokenizeStatement(argsText) : []
      };
    }

    function encodeRFormatWord(rs, rt, rd, shamt, funct) {
      return (
        (((rs ?? 0) & 0x1f) << 21)
        | (((rt ?? 0) & 0x1f) << 16)
        | (((rd ?? 0) & 0x1f) << 11)
        | (((shamt ?? 0) & 0x1f) << 6)
        | ((funct ?? 0) & 0x3f)
      ) >>> 0;
    }

    function encodeIFormatWord(opcode, rs, rt, immediate) {
      return (
        (((opcode ?? 0) & 0x3f) << 26)
        | (((rs ?? 0) & 0x1f) << 21)
        | (((rt ?? 0) & 0x1f) << 16)
        | ((immediate ?? 0) & 0xffff)
      ) >>> 0;
    }

    function encodeJFormatWord(opcode, targetAddress) {
      return (
        (((opcode ?? 0) & 0x3f) << 26)
        | (((targetAddress ?? 0) >>> 2) & 0x03ffffff)
      ) >>> 0;
    }

    function encodeCopMoveWord(opcode, rs, rt, rdOrFs, sel = 0) {
      return (
        (((opcode ?? 0) & 0x3f) << 26)
        | (((rs ?? 0) & 0x1f) << 21)
        | (((rt ?? 0) & 0x1f) << 16)
        | (((rdOrFs ?? 0) & 0x1f) << 11)
        | ((sel ?? 0) & 0x7)
      ) >>> 0;
    }

    function encodeCop1FunctionWord(fmt, ft, fs, fd, funct) {
      return (
        (0x11 << 26)
        | (((fmt ?? 0) & 0x1f) << 21)
        | (((ft ?? 0) & 0x1f) << 16)
        | (((fs ?? 0) & 0x1f) << 11)
        | (((fd ?? 0) & 0x1f) << 6)
        | ((funct ?? 0) & 0x3f)
      ) >>> 0;
    }

    function computeBranchImmediateField(address, target) {
      const nextPc = ((address >>> 0) + 4) >>> 0;
      const signedDelta = (((target >>> 0) - nextPc) | 0) >> 2;
      return signedDelta & 0xffff;
    }

    function encodeInstructionWordFromPlanRow(row) {
      if (!row || typeof row !== "object") return null;
      const opcode = String(row.opcode ?? "").toLowerCase();
      const rs = row.rs ?? 0;
      const rt = row.rt ?? 0;
      const rd = row.rd ?? 0;
      const fs = row.fs ?? 0;
      const ft = row.ft ?? 0;
      const fd = row.fd ?? 0;
      const base = row.base ?? 0;
      const imm = row.immediate ?? 0;
      const cc = row.cc ?? 0;
      const address = row.address ?? 0;
      const target = row.target ?? 0;

      if (opcode === "nop") return 0;
      if (opcode === "syscall") return 0x0000000c;
      if (opcode === "eret") return 0x42000018;
      if (opcode === "tlbr") return 0x42000001;
      if (opcode === "tlbwi") return 0x42000002;
      if (opcode === "tlbwr") return 0x42000006;
      if (opcode === "tlbp") return 0x42000008;
      if (opcode === "wait") return 0x42000020;
      if (opcode === "sync") return (((imm & 0x1f) << 6) | 0x0f) >>> 0;
      if (opcode === "di") return (0x41606000 | (((rt >= 0 ? rt : 0) & 0x1f) << 16)) >>> 0;
      if (opcode === "ei") return (0x41606020 | (((rt >= 0 ? rt : 0) & 0x1f) << 16)) >>> 0;
      if (opcode === "rdhwr") return (0x7c00003b | ((rt & 0x1f) << 16) | ((rd & 0x1f) << 11)) >>> 0;
      if (opcode === "break") return ((((imm >>> 0) & 0xfffff) << 6) | 0x0d) >>> 0;

      switch (opcode) {
        case "add": return encodeRFormatWord(rs, rt, rd, 0, 0x20);
        case "addu": return encodeRFormatWord(rs, rt, rd, 0, 0x21);
        case "sub": return encodeRFormatWord(rs, rt, rd, 0, 0x22);
        case "subu": return encodeRFormatWord(rs, rt, rd, 0, 0x23);
        case "and": return encodeRFormatWord(rs, rt, rd, 0, 0x24);
        case "or": return encodeRFormatWord(rs, rt, rd, 0, 0x25);
        case "xor": return encodeRFormatWord(rs, rt, rd, 0, 0x26);
        case "nor": return encodeRFormatWord(rs, rt, rd, 0, 0x27);
        case "slt": return encodeRFormatWord(rs, rt, rd, 0, 0x2a);
        case "sltu": return encodeRFormatWord(rs, rt, rd, 0, 0x2b);
        case "movn": return encodeRFormatWord(rs, rt, rd, 0, 0x0b);
        case "movz": return encodeRFormatWord(rs, rt, rd, 0, 0x0a);
        case "sll": return encodeRFormatWord(0, rt, rd, imm, 0x00);
        case "srl": return encodeRFormatWord(0, rt, rd, imm, 0x02);
        case "sra": return encodeRFormatWord(0, rt, rd, imm, 0x03);
        case "sllv": return encodeRFormatWord(rs, rt, rd, 0, 0x04);
        case "srlv": return encodeRFormatWord(rs, rt, rd, 0, 0x06);
        case "srav": return encodeRFormatWord(rs, rt, rd, 0, 0x07);
        case "mult": return encodeRFormatWord(rs, rt, 0, 0, 0x18);
        case "multu": return encodeRFormatWord(rs, rt, 0, 0, 0x19);
        case "div": return encodeRFormatWord(rs, rt, 0, 0, 0x1a);
        case "divu": return encodeRFormatWord(rs, rt, 0, 0, 0x1b);
        case "mfhi": return encodeRFormatWord(0, 0, rd, 0, 0x10);
        case "mflo": return encodeRFormatWord(0, 0, rd, 0, 0x12);
        case "mthi": return encodeRFormatWord(rs, 0, 0, 0, 0x11);
        case "mtlo": return encodeRFormatWord(rs, 0, 0, 0, 0x13);
        case "jr": return encodeRFormatWord(rs, 0, 0, 0, 0x08);
        case "jalr": return encodeRFormatWord(rs, 0, rd, 0, 0x09);
        case "teq": return encodeRFormatWord(rs, rt, 0, 0, 0x34);
        case "tne": return encodeRFormatWord(rs, rt, 0, 0, 0x36);
        case "tge": return encodeRFormatWord(rs, rt, 0, 0, 0x30);
        case "tgeu": return encodeRFormatWord(rs, rt, 0, 0, 0x31);
        case "tlt": return encodeRFormatWord(rs, rt, 0, 0, 0x32);
        case "tltu": return encodeRFormatWord(rs, rt, 0, 0, 0x33);
        case "movf": return encodeRFormatWord(rs, ((cc & 0x7) << 2), rd, 0, 0x01);
        case "movt": return encodeRFormatWord(rs, ((cc & 0x7) << 2) | 0x1, rd, 0, 0x01);

        case "addi": return encodeIFormatWord(0x08, rs, rt, imm);
        case "addiu": return encodeIFormatWord(0x09, rs, rt, imm);
        case "andi": return encodeIFormatWord(0x0c, rs, rt, imm);
        case "ori": return encodeIFormatWord(0x0d, rs, rt, imm);
        case "xori": return encodeIFormatWord(0x0e, rs, rt, imm);
        case "slti": return encodeIFormatWord(0x0a, rs, rt, imm);
        case "sltiu": return encodeIFormatWord(0x0b, rs, rt, imm);
        case "lui": return encodeIFormatWord(0x0f, 0, rt, imm);
        case "lw": return encodeIFormatWord(0x23, base, rt, imm);
        case "sw": return encodeIFormatWord(0x2b, base, rt, imm);
        case "lb": return encodeIFormatWord(0x20, base, rt, imm);
        case "lbu": return encodeIFormatWord(0x24, base, rt, imm);
        case "sb": return encodeIFormatWord(0x28, base, rt, imm);
        case "lh": return encodeIFormatWord(0x21, base, rt, imm);
        case "lhu": return encodeIFormatWord(0x25, base, rt, imm);
        case "sh": return encodeIFormatWord(0x29, base, rt, imm);
        case "ll": return encodeIFormatWord(0x30, base, rt, imm);
        case "sc": return encodeIFormatWord(0x38, base, rt, imm);
        case "lwl": return encodeIFormatWord(0x22, base, rt, imm);
        case "lwr": return encodeIFormatWord(0x26, base, rt, imm);
        case "swl": return encodeIFormatWord(0x2a, base, rt, imm);
        case "swr": return encodeIFormatWord(0x2e, base, rt, imm);
        case "beq": return encodeIFormatWord(0x04, rs, rt, computeBranchImmediateField(address, target));
        case "bne": return encodeIFormatWord(0x05, rs, rt, computeBranchImmediateField(address, target));
        case "bgtz": return encodeIFormatWord(0x07, rs, 0, computeBranchImmediateField(address, target));
        case "blez": return encodeIFormatWord(0x06, rs, 0, computeBranchImmediateField(address, target));
        case "bltz": return encodeIFormatWord(0x01, rs, 0x00, computeBranchImmediateField(address, target));
        case "bgez": return encodeIFormatWord(0x01, rs, 0x01, computeBranchImmediateField(address, target));
        case "bltzal": return encodeIFormatWord(0x01, rs, 0x10, computeBranchImmediateField(address, target));
        case "bgezal": return encodeIFormatWord(0x01, rs, 0x11, computeBranchImmediateField(address, target));
        case "teqi": return encodeIFormatWord(0x01, rs, 0x0c, imm);
        case "tnei": return encodeIFormatWord(0x01, rs, 0x0e, imm);
        case "tgei": return encodeIFormatWord(0x01, rs, 0x08, imm);
        case "tgeiu": return encodeIFormatWord(0x01, rs, 0x09, imm);
        case "tlti": return encodeIFormatWord(0x01, rs, 0x0a, imm);
        case "tltiu": return encodeIFormatWord(0x01, rs, 0x0b, imm);
        case "mfc0": return encodeCopMoveWord(0x10, 0x00, rt, rd, row.sel ?? 0);
        case "mtc0": return encodeCopMoveWord(0x10, 0x04, rt, rd, row.sel ?? 0);
        case "mfc1": return encodeCopMoveWord(0x11, 0x00, rt, fs);
        case "mtc1": return encodeCopMoveWord(0x11, 0x04, rt, fs);
        case "cfc1": return encodeCopMoveWord(0x11, 0x02, rt, fs);
        case "ctc1": return encodeCopMoveWord(0x11, 0x06, rt, fs);
        case "lwc1": return encodeIFormatWord(0x31, base, fs, imm);
        case "swc1": return encodeIFormatWord(0x39, base, fs, imm);
        case "ldc1": return encodeIFormatWord(0x35, base, fs, imm);
        case "sdc1": return encodeIFormatWord(0x3d, base, fs, imm);
        case "bc1f": return encodeIFormatWord(0x11, 0x08, ((cc & 0x7) << 2), computeBranchImmediateField(address, target));
        case "bc1t": return encodeIFormatWord(0x11, 0x08, ((cc & 0x7) << 2) | 0x1, computeBranchImmediateField(address, target));
        case "j": return encodeJFormatWord(0x02, target);
        case "jal": return encodeJFormatWord(0x03, target);
        case "mul": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rt & 0x1f) << 16) | ((rd & 0x1f) << 11) | 0x02) >>> 0);
        case "madd": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rt & 0x1f) << 16) | 0x00) >>> 0);
        case "maddu": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rt & 0x1f) << 16) | 0x01) >>> 0);
        case "msub": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rt & 0x1f) << 16) | 0x04) >>> 0);
        case "msubu": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rt & 0x1f) << 16) | 0x05) >>> 0);
        // MIPS32 requires rt to carry the destination alongside rd, and MARS emits
        // it that way. The decoder still reads rd, so only the printed word changes.
        case "clz": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rd & 0x1f) << 16) | ((rd & 0x1f) << 11) | 0x20) >>> 0);
        case "clo": return (((0x1c << 26) | ((rs & 0x1f) << 21) | ((rd & 0x1f) << 16) | ((rd & 0x1f) << 11) | 0x21) >>> 0);
        default: {
          const fmt = opcode.endsWith(".s") ? 0x10
            : opcode.endsWith(".d") ? 0x11
            : null;
          const arithmeticFunct = {
            add: 0x00,
            sub: 0x01,
            mul: 0x02,
            div: 0x03
          }[opcode.split(".")[0]];
          if (fmt !== null && arithmeticFunct != null) {
            return encodeCop1FunctionWord(fmt, ft, fs, fd, arithmeticFunct);
          }

          const unaryFunct = {
            sqrt: 0x04,
            abs: 0x05,
            mov: 0x06,
            neg: 0x07
          }[opcode.split(".")[0]];
          if (fmt !== null && unaryFunct != null) {
            return encodeCop1FunctionWord(fmt, 0, fs, fd, unaryFunct);
          }

          if (fmt !== null && (opcode.startsWith("movf.") || opcode.startsWith("movt."))) {
            const conditionField = ((cc & 0x7) << 2) | (opcode.startsWith("movt.") ? 1 : 0);
            return encodeCop1FunctionWord(fmt, conditionField, fs, fd, 0x11);
          }
          if (fmt !== null && (opcode.startsWith("movz.") || opcode.startsWith("movn."))) {
            return encodeCop1FunctionWord(fmt, rt, fs, fd, opcode.startsWith("movn.") ? 0x13 : 0x12);
          }

          const compareFunct = opcode.startsWith("c.eq.") ? 0x32
            : opcode.startsWith("c.lt.") ? 0x3c
            : opcode.startsWith("c.le.") ? 0x3e
            : null;
          if (fmt !== null && compareFunct !== null) {
            return encodeCop1FunctionWord(fmt, ft, fs, (cc & 0x7) << 2, compareFunct);
          }

          const conversionMatch = /^(cvt|round|trunc|ceil|floor)\.([sdw])\.([sdw])$/.exec(opcode);
          if (conversionMatch) {
            const [, operation, destinationKind, sourceKind] = conversionMatch;
            const sourceFmt = sourceKind === "s" ? 0x10 : sourceKind === "d" ? 0x11 : 0x14;
            const funct = operation === "cvt"
              ? (destinationKind === "s" ? 0x20 : destinationKind === "d" ? 0x21 : 0x24)
              : operation === "round" ? 0x0c
              : operation === "trunc" ? 0x0d
              : operation === "ceil" ? 0x0e
              : 0x0f;
            return encodeCop1FunctionWord(sourceFmt, 0, fs, fd, funct);
          }
          return null;
        }
      }
    }

    function decodeInstructionWordToStatement(machineWord, address) {
      const word = machineWord >>> 0;
      const pc = address >>> 0;
      const opcode = word >>> 26;
      const rs = (word >>> 21) & 0x1f;
      const rt = (word >>> 16) & 0x1f;
      const rd = (word >>> 11) & 0x1f;
      const shamt = (word >>> 6) & 0x1f;
      const funct = word & 0x3f;
      const signedImmediate = signExtend16(word & 0xffff);
      const unsignedImmediate = word & 0xffff;
      const gpr = (index) => `$${index & 0x1f}`;
      const fpr = (index) => `$f${index & 0x1f}`;
      const memory = `${signedImmediate}(${gpr(rs)})`;
      const branch = (name, operands) => `${name} ${operands.join(", ")}, ${signedImmediate}`;

      if (opcode === 0) {
        if (word === 0) return "nop";
        const r3 = {
          0x20: "add",
          0x21: "addu",
          0x22: "sub",
          0x23: "subu",
          0x24: "and",
          0x25: "or",
          0x26: "xor",
          0x27: "nor",
          0x2a: "slt",
          0x2b: "sltu",
          0x0a: "movz",
          0x0b: "movn"
        }[funct];
        if (r3) return `${r3} ${gpr(rd)}, ${gpr(rs)}, ${gpr(rt)}`;
        const shifts = { 0x00: "sll", 0x02: "srl", 0x03: "sra" }[funct];
        if (shifts) return `${shifts} ${gpr(rd)}, ${gpr(rt)}, ${shamt}`;
        const variableShifts = { 0x04: "sllv", 0x06: "srlv", 0x07: "srav" }[funct];
        if (variableShifts) return `${variableShifts} ${gpr(rd)}, ${gpr(rt)}, ${gpr(rs)}`;
        if (funct === 0x01) {
          const cc = (rt >>> 2) & 0x7;
          return `${(rt & 1) === 1 ? "movt" : "movf"} ${gpr(rd)}, ${gpr(rs)}, ${cc}`;
        }
        if (funct === 0x08) return `jr ${gpr(rs)}`;
        if (funct === 0x09) return `jalr ${gpr(rd)}, ${gpr(rs)}`;
        if (funct === 0x0c) return "syscall";
        if (funct === 0x0d) return `break ${(word >>> 6) & 0xfffff}`;
        if (funct === 0x0f) {
          const stype = (word >>> 6) & 0x1f;
          return stype === 0 ? "sync" : `sync ${stype}`;
        }
        if (funct === 0x10) return `mfhi ${gpr(rd)}`;
        if (funct === 0x11) return `mthi ${gpr(rs)}`;
        if (funct === 0x12) return `mflo ${gpr(rd)}`;
        if (funct === 0x13) return `mtlo ${gpr(rs)}`;
        const multiply = { 0x18: "mult", 0x19: "multu", 0x1a: "div", 0x1b: "divu" }[funct];
        if (multiply) return `${multiply} ${gpr(rs)}, ${gpr(rt)}`;
        const trap = { 0x30: "tge", 0x31: "tgeu", 0x32: "tlt", 0x33: "tltu", 0x34: "teq", 0x36: "tne" }[funct];
        if (trap) return `${trap} ${gpr(rs)}, ${gpr(rt)}`;
        return null;
      }

      if (opcode === 0x1c) {
        const special2Pair = { 0x00: "madd", 0x01: "maddu", 0x04: "msub", 0x05: "msubu" }[funct];
        if (special2Pair) return `${special2Pair} ${gpr(rs)}, ${gpr(rt)}`;
        if (funct === 0x02) return `mul ${gpr(rd)}, ${gpr(rs)}, ${gpr(rt)}`;
        if (funct === 0x20 || funct === 0x21) return `${funct === 0x20 ? "clz" : "clo"} ${gpr(rd)}, ${gpr(rs)}`;
        return null;
      }

      if (opcode === 0x01) {
        const regimmBranch = {
          0x00: "bltz",
          0x01: "bgez",
          0x10: "bltzal",
          0x11: "bgezal"
        }[rt];
        if (regimmBranch) return branch(regimmBranch, [gpr(rs)]);
        const regimmTrap = {
          0x08: "tgei",
          0x09: "tgeiu",
          0x0a: "tlti",
          0x0b: "tltiu",
          0x0c: "teqi",
          0x0e: "tnei"
        }[rt];
        if (regimmTrap) return `${regimmTrap} ${gpr(rs)}, ${signedImmediate}`;
        return null;
      }

      const immediateOps = {
        0x08: "addi",
        0x09: "addiu",
        0x0a: "slti",
        0x0b: "sltiu"
      };
      if (immediateOps[opcode]) return `${immediateOps[opcode]} ${gpr(rt)}, ${gpr(rs)}, ${signedImmediate}`;
      const logicalImmediateOps = { 0x0c: "andi", 0x0d: "ori", 0x0e: "xori" };
      if (logicalImmediateOps[opcode]) return `${logicalImmediateOps[opcode]} ${gpr(rt)}, ${gpr(rs)}, ${unsignedImmediate}`;
      if (opcode === 0x0f) return `lui ${gpr(rt)}, ${unsignedImmediate}`;
      if (opcode === 0x04) return branch("beq", [gpr(rs), gpr(rt)]);
      if (opcode === 0x05) return branch("bne", [gpr(rs), gpr(rt)]);
      if (opcode === 0x06) return branch("blez", [gpr(rs)]);
      if (opcode === 0x07) return branch("bgtz", [gpr(rs)]);

      if (opcode === 0x02 || opcode === 0x03) {
        const target = ((((pc + 4) >>> 0) & 0xf0000000) | ((word & 0x03ffffff) << 2)) >>> 0;
        return `${opcode === 0x02 ? "j" : "jal"} ${toHex(target)}`;
      }

      const memoryOps = {
        0x20: "lb",
        0x21: "lh",
        0x22: "lwl",
        0x23: "lw",
        0x24: "lbu",
        0x25: "lhu",
        0x26: "lwr",
        0x28: "sb",
        0x29: "sh",
        0x2a: "swl",
        0x2b: "sw",
        0x2e: "swr",
        0x30: "ll",
        0x38: "sc"
      };
      if (memoryOps[opcode]) return `${memoryOps[opcode]} ${gpr(rt)}, ${memory}`;
      const fpuMemoryOps = { 0x31: "lwc1", 0x35: "ldc1", 0x39: "swc1", 0x3d: "sdc1" };
      if (fpuMemoryOps[opcode]) return `${fpuMemoryOps[opcode]} ${fpr(rt)}, ${memory}`;

      if (opcode === 0x1f && funct === 0x3b && rs === 0) {
        return `rdhwr ${gpr(rt)}, $${rd}`;
      }

      if (opcode === 0x10) {
        if (word === 0x42000018) return "eret";
        if (word === 0x42000001) return "tlbr";
        if (word === 0x42000002) return "tlbwi";
        if (word === 0x42000006) return "tlbwr";
        if (word === 0x42000008) return "tlbp";
        if ((word & 0xfe00003f) === 0x42000020) return "wait";
        if (rs === 0x0b && rd === 12 && (word & 0x7ff) === 0x000) {
          return rt === 0 ? "di" : `di ${gpr(rt)}`;
        }
        if (rs === 0x0b && rd === 12 && (word & 0x7ff) === 0x020) {
          return rt === 0 ? "ei" : `ei ${gpr(rt)}`;
        }
        const sel = word & 0x7;
        if (rs === 0x00) return sel === 0 ? `mfc0 ${gpr(rt)}, $${rd}` : `mfc0 ${gpr(rt)}, $${rd}, ${sel}`;
        if (rs === 0x04) return sel === 0 ? `mtc0 ${gpr(rt)}, $${rd}` : `mtc0 ${gpr(rt)}, $${rd}, ${sel}`;
        return null;
      }

      if (opcode !== 0x11) return null;
      if (rs === 0x00) return `mfc1 ${gpr(rt)}, ${fpr(rd)}`;
      if (rs === 0x02) return `cfc1 ${gpr(rt)}, $${rd}`;
      if (rs === 0x04) return `mtc1 ${gpr(rt)}, ${fpr(rd)}`;
      if (rs === 0x06) return `ctc1 ${gpr(rt)}, $${rd}`;
      if (rs === 0x08) {
        const cc = (rt >>> 2) & 0x7;
        const name = (rt & 1) === 1 ? "bc1t" : "bc1f";
        return `${name} ${cc}, ${signedImmediate}`;
      }

      const kind = rs === 0x10 ? "s" : rs === 0x11 ? "d" : rs === 0x14 ? "w" : null;
      if (!kind) return null;
      const fd = (word >>> 6) & 0x1f;
      const arithmetic = { 0x00: "add", 0x01: "sub", 0x02: "mul", 0x03: "div" }[funct];
      if (arithmetic && kind !== "w") return `${arithmetic}.${kind} ${fpr(fd)}, ${fpr(rd)}, ${fpr(rt)}`;
      const unary = { 0x04: "sqrt", 0x05: "abs", 0x06: "mov", 0x07: "neg" }[funct];
      if (unary && kind !== "w") return `${unary}.${kind} ${fpr(fd)}, ${fpr(rd)}`;
      if (funct === 0x11 && kind !== "w") {
        const cc = (rt >>> 2) & 0x7;
        return `${(rt & 1) === 1 ? "movt" : "movf"}.${kind} ${fpr(fd)}, ${fpr(rd)}, ${cc}`;
      }
      if ((funct === 0x12 || funct === 0x13) && kind !== "w") {
        return `${funct === 0x13 ? "movn" : "movz"}.${kind} ${fpr(fd)}, ${fpr(rd)}, ${gpr(rt)}`;
      }
      if ([0x32, 0x3c, 0x3e].includes(funct) && kind !== "w") {
        const comparison = funct === 0x32 ? "c.eq" : funct === 0x3c ? "c.lt" : "c.le";
        const cc = (fd >>> 2) & 0x7;
        return `${comparison}.${kind} ${cc}, ${fpr(rd)}, ${fpr(rt)}`;
      }

      const conversion = funct === 0x20 ? "cvt.s"
        : funct === 0x21 ? "cvt.d"
        : funct === 0x24 ? "cvt.w"
        : funct === 0x0c ? "round.w"
        : funct === 0x0d ? "trunc.w"
        : funct === 0x0e ? "ceil.w"
        : funct === 0x0f ? "floor.w"
        : null;
      if (conversion) return `${conversion}.${kind} ${fpr(fd)}, ${fpr(rd)}`;
      return null;
    }

    function tokenizePseudoSourceStatement(statement) {
      return tokenizeAssemblerStatement(statement, true);
    }

    function isPseudoPlainLabelToken(token) {
      return /^[A-Za-z_.$][\w.$]*$/.test(String(token ?? "").trim());
    }

    function parsePseudoLabelExpression(token) {
      const clean = String(token ?? "").trim();
      const match = /^([A-Za-z_.$][\w.$]*)([-+](?:0x[\da-f]+|\d+))$/i.exec(clean);
      if (!match) return null;
      const delta = parseImmediate(match[2]);
      if (!Number.isFinite(delta)) return null;
      return { label: match[1], delta };
    }

    function fitsPseudoSigned16(value) {
      return Number.isFinite(value) && value >= -32768 && value <= 32767;
    }

    function fitsPseudoUnsigned16(value) {
      return Number.isFinite(value) && value >= 0 && value <= 65535;
    }

    function fitsPseudoUnsigned5(value) {
      return Number.isFinite(value) && value >= 0 && value <= 31;
    }

    function low16SignedValue(value) {
      return signExtend16(value);
    }

    function low16UnsignedValue(value) {
      return zeroExtend16(value);
    }

    function high16CarryValue(value) {
      const normalized = Number(value) >>> 0;
      return ((normalized >>> 16) + ((normalized & 0x8000) ? 1 : 0)) & 0xffff;
    }

    function high16LogicalValue(value) {
      return (Number(value) >>> 16) & 0xffff;
    }

    function resolvePseudoTokenValue(engine, token, firstPass = false) {
      const direct = parseImmediate(token);
      if (Number.isFinite(direct)) return direct;
      if (firstPass) return Number.NaN;
      const resolved = engine.resolveValue(token);
      return Number.isFinite(resolved) ? resolved : Number.NaN;
    }

    function resolvePseudoTemplateValue(engine, token, firstPass = false) {
      const resolved = resolvePseudoTokenValue(engine, token, firstPass);
      return Number.isFinite(resolved) ? resolved : 0;
    }

    function resolvePseudoTokenAddress(engine, token, firstPass = false) {
      const resolved = resolvePseudoTokenValue(engine, token, firstPass);
      return Number.isFinite(resolved) ? (resolved >>> 0) : Number.NaN;
    }

    function composePseudoSourceValueToken(sourceTokens, index) {
      const base = String(sourceTokens[index] ?? "").trim();
      if (!base) return "";
      const op = String(sourceTokens[index + 1] ?? "").trim();
      const rhs = String(sourceTokens[index + 2] ?? "").trim();
      if ((op === "+" || op === "-") && rhs) return `${base}${op}${rhs}`;
      return base;
    }

    function nextPseudoRegisterToken(engine, token) {
      const floatIndex = engine.resolveFloatRegister(token);
      if (floatIndex !== null) return floatIndex < 31 ? `$f${floatIndex + 1}` : String(token);
      const registerIndex = engine.resolveRegister(token);
      if (registerIndex !== null) return registerIndex < 31 ? `$${registerIndex + 1}` : String(token);
      return String(token);
    }

    function matchPseudoPatternToken(engine, patternToken, actualToken, firstPass = false) {
      const pattern = String(patternToken ?? "").trim();
      const actual = String(actualToken ?? "").trim();

      if (pattern === "(" || pattern === ")") return pattern === actual;

      if (/^\$f\d+$/i.test(pattern)) {
        return engine.resolveFloatRegister(actual) !== null;
      }
      if (/^\$/.test(pattern)) {
        return engine.resolveRegister(actual) !== null;
      }

      if (pattern.toLowerCase() === "label") {
        return isPseudoPlainLabelToken(actual);
      }

      if (/^label[-+](?:0x[\da-f]+|\d+)$/i.test(pattern)) {
        return parsePseudoLabelExpression(actual) !== null;
      }

      const numericPattern = parseImmediate(pattern);
      if (Number.isFinite(numericPattern)) {
        const actualValue = resolvePseudoTokenValue(engine, actual, firstPass);
        if (!Number.isFinite(actualValue)) return false;
        if (numericPattern === 10) return fitsPseudoUnsigned5(actualValue);
        if (numericPattern === -100) return fitsPseudoSigned16(actualValue);
        if (numericPattern === 100) return fitsPseudoUnsigned16(actualValue);
        if (Math.abs(numericPattern) === 100000) {
          return !fitsPseudoSigned16(actualValue) && !fitsPseudoUnsigned16(actualValue);
        }
      }

      return pattern.toLowerCase() === actual.toLowerCase();
    }

    function renderPseudoInstructionTokens(tokens) {
      if (!Array.isArray(tokens) || !tokens.length) return "";
      if (tokens.length === 1) return String(tokens[0]);

      const opcode = String(tokens[0]);
      const operands = [];
      let current = "";
      let parenDepth = 0;

      for (let i = 1; i < tokens.length; i += 1) {
        const token = String(tokens[i]);
        if (token === "(") {
          current += "(";
          parenDepth += 1;
          continue;
        }
        if (token === ")") {
          current += ")";
          parenDepth = Math.max(0, parenDepth - 1);
          continue;
        }
        if (!current) {
          current = token;
          continue;
        }
        if (parenDepth > 0) {
          current += token;
          continue;
        }
        operands.push(current);
        current = token;
      }

      if (current) operands.push(current);
      return operands.length ? `${opcode} ${operands.join(", ")}` : opcode;
    }

    function resolvePseudoTemplateToken(engine, token, sourceTokens, firstPass = false) {
      const templateToken = String(token ?? "").trim();
      if (!templateToken) return "";

      if (/^RG(\d+)$/i.test(templateToken)) {
        const index = Number.parseInt(templateToken.slice(2), 10);
        return String(sourceTokens[index] ?? "");
      }

      if (/^NR(\d+)$/i.test(templateToken)) {
        const index = Number.parseInt(templateToken.slice(2), 10);
        return nextPseudoRegisterToken(engine, sourceTokens[index] ?? "");
      }

      if (/^OP(\d+)$/i.test(templateToken)) {
        const index = Number.parseInt(templateToken.slice(2), 10);
        return String(sourceTokens[index] ?? "");
      }

      if (templateToken === "LAB") {
        return String(sourceTokens[sourceTokens.length - 1] ?? "");
      }

      if (templateToken === "S32") {
        const value = resolvePseudoTemplateValue(engine, sourceTokens[sourceTokens.length - 1], firstPass);
        return String(32 - value);
      }

      const branchOffsetMatch = /^BROFF(\d)(\d)$/i.exec(templateToken);
      if (branchOffsetMatch) {
        return engine.settings.delayedBranching ? branchOffsetMatch[2] : branchOffsetMatch[1];
      }

      const valueTokenMatch = /^(VHL|VH|VL)(\d+)(?:P([1-4]))?(U)?$/i.exec(templateToken);
      if (valueTokenMatch) {
        const kind = valueTokenMatch[1].toUpperCase();
        const index = Number.parseInt(valueTokenMatch[2], 10);
        const plus = Number.parseInt(valueTokenMatch[3] || "0", 10);
        const unsigned = valueTokenMatch[4] === "U";
        const value = (resolvePseudoTemplateValue(engine, sourceTokens[index], firstPass) + plus) >>> 0;
        if (kind === "VL") return String(unsigned ? low16UnsignedValue(value) : low16SignedValue(value));
        if (kind === "VH") return String(high16CarryValue(value));
        return String(high16LogicalValue(value));
      }

      const labelTokenMatch = /^(LH|LL)(\d+)(?:P([1-4]))?(U)?$/i.exec(templateToken);
      if (labelTokenMatch) {
        const kind = labelTokenMatch[1].toUpperCase();
        const index = Number.parseInt(labelTokenMatch[2], 10);
        const plus = Number.parseInt(labelTokenMatch[3] || "0", 10);
        const unsigned = labelTokenMatch[4] === "U";
        const value = (resolvePseudoTokenAddress(engine, sourceTokens[index], firstPass) + plus) >>> 0;
        if (kind === "LL") return String(unsigned ? low16UnsignedValue(value) : low16SignedValue(value));
        return String(high16CarryValue(value));
      }

      const labelPlusMatch = /^(LLP)(P([1-4]))?(U)?$/i.exec(templateToken);
      if (labelPlusMatch) {
        const plus = Number.parseInt(labelPlusMatch[3] || "0", 10);
        const unsigned = labelPlusMatch[4] === "U";
        const value = (resolvePseudoTokenAddress(engine, composePseudoSourceValueToken(sourceTokens, 2), firstPass) + plus) >>> 0;
        return String(unsigned ? low16UnsignedValue(value) : low16SignedValue(value));
      }

      const labelHighMatch = /^(LHPA)(P([1-4]))?$/i.exec(templateToken);
      if (labelHighMatch) {
        const plus = Number.parseInt(labelHighMatch[3] || "0", 10);
        const value = (resolvePseudoTokenAddress(engine, composePseudoSourceValueToken(sourceTokens, 2), firstPass) + plus) >>> 0;
        return String(high16CarryValue(value));
      }

      if (templateToken === "LHPN") {
        const value = resolvePseudoTokenAddress(engine, composePseudoSourceValueToken(sourceTokens, 2), firstPass);
        return String(high16LogicalValue(value));
      }

      if (templateToken === "LHL") {
        const value = resolvePseudoTokenAddress(engine, composePseudoSourceValueToken(sourceTokens, 2), firstPass);
        return String(high16LogicalValue(value));
      }

      return templateToken;
    }

    function canUseCompactPseudoTemplates(engine, entry, sourceTokens, firstPass = false) {
      if (!Array.isArray(entry?.compactTemplateTokens) || !entry.compactTemplateTokens.length) return false;
      if (firstPass) return false;

      const labelSourceTokens = new Set();
      entry.compactTemplateTokens.forEach((templateTokens) => {
        templateTokens.forEach((token) => {
          const tokenText = String(token ?? "").trim();
          const indexedLabel = /^(?:LL|LH)(\d+)/i.exec(tokenText);
          if (indexedLabel) {
            labelSourceTokens.add(Number.parseInt(indexedLabel[1], 10));
          } else if (/^(?:LLP|LLPU|LLPP\d|LHPA|LHPAP\d|LHPN|LHL)$/i.test(tokenText)) {
            labelSourceTokens.add(2);
          }
        });
      });

      if (!labelSourceTokens.size) return false;
      for (const index of labelSourceTokens) {
        const value = resolvePseudoTokenAddress(engine, sourceTokens[index], false);
        if (!Number.isFinite(value) || !fitsPseudoSigned16(clamp32(value))) return false;
      }
      return true;
    }

    function expandPseudoFromReferenceEntry(engine, entry, sourceTokens, firstPass = false) {
      const normalizedEntry = entry && typeof entry === "object" ? entry : null;
      if (!normalizedEntry) return null;
      const templateSet = canUseCompactPseudoTemplates(engine, normalizedEntry, sourceTokens, firstPass)
        ? normalizedEntry.compactTemplateTokens
        : normalizedEntry.defaultTemplateTokens;
      if (!Array.isArray(templateSet) || !templateSet.length) return null;

      const expanded = [];
      for (const templateTokens of templateSet) {
        if (!Array.isArray(templateTokens) || !templateTokens.length) return null;
        if (templateTokens.length === 1 && String(templateTokens[0]).trim() === "DBNOP") {
          if (engine.settings.delayedBranching) expanded.push("nop");
          continue;
        }
        const resolvedTokens = templateTokens.map((token) => resolvePseudoTemplateToken(engine, token, sourceTokens, firstPass));
        if (resolvedTokens.some((token) => token == null || token === "")) return null;
        const rendered = renderPseudoInstructionTokens(resolvedTokens);
        if (!rendered) return null;
        expanded.push(rendered);
      }

      return expanded.length ? expanded : null;
    }
    return Object.freeze({
      stripToken, parseImmediate, extractOffsetAndBase, normalizeRegisterToken,
      stripComment, splitArguments, parseStringLiteral, tokenizeStatement, findOutsideLiterals,
      replaceIdentifiersOutsideLiterals, replaceMacroParametersOutsideLiterals, isPotentialSymbolExpression,
      parseMacroInvocation, encodeInstructionWordFromPlanRow, decodeInstructionWordToStatement,
      tokenizePseudoSourceStatement, matchPseudoPatternToken, expandPseudoFromReferenceEntry
    });
  };
})(typeof window !== "undefined" ? window : globalThis);
