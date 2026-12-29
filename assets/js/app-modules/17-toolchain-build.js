// Internal webMARS MIPS32 Toolchain:
//   - ELF32-LE-MIPS binary parser & builders (ET_REL & ET_EXEC)
//   - Relocatable object assembler (assembleToElfObject)
//   - GNU LD linker script parser (parseLinkerScript)
//   - Multi-object ELF32-MIPS linker (linkElfObjects)
//   - Kconfig & Makefile build system (parseKconfig, parseMakefile, buildProject)
(function registerToolchainBuild(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.toolchainBuild) return;

  const ELF_MAGIC = Object.freeze([0x7f, 0x45, 0x4c, 0x46]);
  const ELFCLASS32 = 1;
  const ELFDATA2LSB = 1;
  const EV_CURRENT = 1;
  const ET_REL = 1;
  const ET_EXEC = 2;
  const EM_MIPS = 8;

  const SHT_NULL = 0;
  const SHT_PROGBITS = 1;
  const SHT_SYMTAB = 2;
  const SHT_STRTAB = 3;
  const SHT_NOBITS = 8;
  const SHT_REL = 9;

  const SHF_WRITE = 1;
  const SHF_ALLOC = 2;
  const SHF_EXECINSTR = 4;

  const STB_LOCAL = 0;
  const STB_GLOBAL = 1;
  const STB_WEAK = 2;

  const STT_NOTYPE = 0;
  const STT_OBJECT = 1;
  const STT_FUNC = 2;
  const STT_SECTION = 3;

  const PT_LOAD = 1;
  const PF_X = 1;
  const PF_W = 2;
  const PF_R = 4;

  const R_MIPS_NONE = 0;
  const R_MIPS_32 = 2;
  const R_MIPS_26 = 4;
  const R_MIPS_HI16 = 5;
  const R_MIPS_LO16 = 6;
  const R_MIPS_PC16 = 10;

  const REG_MAP = Object.freeze({
    zero: 0, at: 1, v0: 2, v1: 3, a0: 4, a1: 5, a2: 6, a3: 7,
    t0: 8, t1: 9, t2: 10, t3: 11, t4: 12, t5: 13, t6: 14, t7: 15,
    s0: 16, s1: 17, s2: 18, s3: 19, s4: 20, s5: 21, s6: 22, s7: 23,
    t8: 24, t9: 25, k0: 26, k1: 27, gp: 28, sp: 29, fp: 30, s8: 30, ra: 31
  });

  const COP0_MAP = Object.freeze({
    index: 0, random: 1, entrylo0: 2, entrylo1: 3, context: 4, pagemask: 5,
    wired: 6, vaddr: 8, badvaddr: 8, count: 9, entryhi: 10, compare: 11,
    status: 12, cause: 13, epc: 14, prid: 15, config: 16, taglo: 28, errorepc: 30
  });

  const toHex = (value) => `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  const clamp32 = (value) => value | 0;
  const signExtend16 = (value) => ((Number(value) || 0) << 16) >> 16;
  const zeroExtend16 = (value) => (Number(value) || 0) & 0xffff;

  function alignUp(value, alignment) {
    const a = Math.max(1, alignment | 0);
    return Math.ceil(value / a) * a;
  }

  function resolveGpr(token) {
    const raw = String(token ?? "").trim().toLowerCase().replace(/^\$/, "");
    if (/^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      return n >= 0 && n < 32 ? n : null;
    }
    return Object.prototype.hasOwnProperty.call(REG_MAP, raw) ? REG_MAP[raw] : null;
  }

  function resolveCop0(token) {
    const raw = String(token ?? "").trim().toLowerCase().replace(/^\$/, "");
    if (/^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      return n >= 0 && n < 32 ? n : null;
    }
    return Object.prototype.hasOwnProperty.call(COP0_MAP, raw) ? COP0_MAP[raw] : null;
  }

  function resolveFpr(token) {
    const raw = String(token ?? "").trim().toLowerCase().replace(/^\$/, "");
    if (/^f\d+$/.test(raw)) {
      const n = Number.parseInt(raw.slice(1), 10);
      return n >= 0 && n < 32 ? n : null;
    }
    return null;
  }

  function getAssemblyHelpers() {
    if (!registry.createMipsAssembly) {
      throw new Error("00-mips-assembly.js must be loaded before 17-toolchain-build.js.");
    }
    return registry.createMipsAssembly({ clamp32, signExtend16, zeroExtend16, toHex });
  }

  class StringTable {
    constructor() {
      this.bytes = [0];
      this.offsets = new Map([["", 0]]);
    }
    add(str) {
      const s = String(str ?? "");
      if (this.offsets.has(s)) return this.offsets.get(s);
      const off = this.bytes.length;
      for (let i = 0; i < s.length; i += 1) this.bytes.push(s.charCodeAt(i) & 0xff);
      this.bytes.push(0);
      this.offsets.set(s, off);
      return off;
    }
    toUint8Array() {
      return Uint8Array.from(this.bytes);
    }
  }

  function readCString(bytes, offset) {
    if (offset < 0 || offset >= bytes.length) return "";
    let end = offset;
    while (end < bytes.length && bytes[end] !== 0) end += 1;
    let out = "";
    for (let i = offset; i < end; i += 1) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function writeBytes(view, target, offset, bytes) {
    target.set(bytes, offset);
    return view;
  }

  // ---- ELF32-LE-MIPS Parser ----
  function parseElf32(rawBytes) {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : Uint8Array.from(rawBytes || []);
    if (bytes.length < 52) return { ok: false, error: "ELF buffer too small." };
    for (let i = 0; i < 4; i += 1) {
      if (bytes[i] !== ELF_MAGIC[i]) return { ok: false, error: "Invalid ELF magic." };
    }
    if (bytes[4] !== ELFCLASS32) return { ok: false, error: "Only ELF32 is supported." };
    if (bytes[5] !== ELFDATA2LSB) return { ok: false, error: "Only little-endian ELF is supported." };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const e_type = view.getUint16(16, true);
    const e_machine = view.getUint16(18, true);
    if (e_machine !== EM_MIPS) return { ok: false, error: `Unsupported ELF machine ${e_machine} (expected EM_MIPS=8).` };
    const e_entry = view.getUint32(24, true);
    const e_phoff = view.getUint32(28, true);
    const e_shoff = view.getUint32(32, true);
    const e_phentsize = view.getUint16(42, true);
    const e_phnum = view.getUint16(44, true);
    const e_shentsize = view.getUint16(46, true);
    const e_shnum = view.getUint16(48, true);
    const e_shstrndx = view.getUint16(50, true);

    const phdrs = [];
    for (let i = 0; i < e_phnum; i += 1) {
      const off = e_phoff + i * e_phentsize;
      if (off + 32 > bytes.length) break;
      phdrs.push({
        p_type: view.getUint32(off, true),
        p_offset: view.getUint32(off + 4, true),
        p_vaddr: view.getUint32(off + 8, true),
        p_paddr: view.getUint32(off + 12, true),
        p_filesz: view.getUint32(off + 16, true),
        p_memsz: view.getUint32(off + 20, true),
        p_flags: view.getUint32(off + 24, true),
        p_align: view.getUint32(off + 28, true)
      });
    }

    const shdrs = [];
    for (let i = 0; i < e_shnum; i += 1) {
      const off = e_shoff + i * e_shentsize;
      if (off + 40 > bytes.length) break;
      shdrs.push({
        index: i,
        sh_name: view.getUint32(off, true),
        sh_type: view.getUint32(off + 4, true),
        sh_flags: view.getUint32(off + 8, true),
        sh_addr: view.getUint32(off + 12, true),
        sh_offset: view.getUint32(off + 16, true),
        sh_size: view.getUint32(off + 20, true),
        sh_link: view.getUint32(off + 24, true),
        sh_info: view.getUint32(off + 28, true),
        sh_addralign: view.getUint32(off + 32, true),
        sh_entsize: view.getUint32(off + 36, true),
        name: ""
      });
    }

    const shstr = shdrs[e_shstrndx];
    const shstrBytes = shstr ? bytes.subarray(shstr.sh_offset, shstr.sh_offset + shstr.sh_size) : new Uint8Array(0);
    shdrs.forEach((sh) => {
      sh.name = readCString(shstrBytes, sh.sh_name);
      if (sh.sh_type !== SHT_NOBITS && sh.sh_offset + sh.sh_size <= bytes.length) {
        sh.data = bytes.slice(sh.sh_offset, sh.sh_offset + sh.sh_size);
      } else {
        sh.data = new Uint8Array(0);
      }
    });

    const symbols = [];
    const symtab = shdrs.find((s) => s.sh_type === SHT_SYMTAB);
    if (symtab) {
      const strtab = shdrs[symtab.sh_link];
      const strBytes = strtab ? strtab.data : new Uint8Array(0);
      const count = Math.floor(symtab.sh_size / 16);
      const sView = new DataView(symtab.data.buffer, symtab.data.byteOffset, symtab.data.byteLength);
      for (let i = 0; i < count; i += 1) {
        const off = i * 16;
        const st_name = sView.getUint32(off, true);
        const st_value = sView.getUint32(off + 4, true);
        const st_size = sView.getUint32(off + 8, true);
        const st_info = sView.getUint8(off + 12);
        const st_shndx = sView.getUint16(off + 14, true);
        symbols.push({
          index: i,
          name: readCString(strBytes, st_name),
          value: st_value,
          size: st_size,
          bind: st_info >>> 4,
          type: st_info & 0x0f,
          shndx: st_shndx
        });
      }
    }

    const relocations = [];
    shdrs.forEach((sh) => {
      if (sh.sh_type !== SHT_REL) return;
      const rView = new DataView(sh.data.buffer, sh.data.byteOffset, sh.data.byteLength);
      const count = Math.floor(sh.sh_size / 8);
      for (let i = 0; i < count; i += 1) {
        const r_offset = rView.getUint32(i * 8, true);
        const r_info = rView.getUint32(i * 8 + 4, true);
        relocations.push({
          sectionIndex: sh.sh_info,
          offset: r_offset,
          symIndex: r_info >>> 8,
          type: r_info & 0xff
        });
      }
    });

    return {
      ok: true,
      bytes,
      header: { type: e_type, machine: e_machine, entry: e_entry, phoff: e_phoff, shoff: e_shoff },
      phdrs,
      sections: shdrs,
      symbols,
      relocations
    };
  }

  // ---- Relocatable ELF32-MIPS Assembler ----
  function sectionFlagsAndType(name) {
    if (name === ".bss" || name.startsWith(".bss.")) {
      return { type: SHT_NOBITS, flags: SHF_ALLOC | SHF_WRITE, align: 4 };
    }
    if (name === ".rodata" || name.startsWith(".rodata.")) {
      return { type: SHT_PROGBITS, flags: SHF_ALLOC, align: 4 };
    }
    if (name === ".text" || name.startsWith(".text.") || name === ".ktext" || name.startsWith(".ktext.")) {
      return { type: SHT_PROGBITS, flags: SHF_ALLOC | SHF_EXECINSTR, align: 4 };
    }
    return { type: SHT_PROGBITS, flags: SHF_ALLOC | SHF_WRITE, align: 4 };
  }

  function parseNumericExpr(raw, equs) {
    let s = String(raw ?? "").trim();
    if (!s) return NaN;
    if (equs && equs.has(s)) s = String(equs.get(s));
    if (/^[-+]?0x[0-9a-f]+$/i.test(s)) return Number.parseInt(s, 16);
    if (/^[-+]?0b[01]+$/i.test(s)) {
      const sign = s.startsWith("-") ? -1 : 1;
      return sign * Number.parseInt(s.replace(/^[-+]?0b/i, ""), 2);
    }
    if (/^[-+]?\d+$/.test(s)) return Number.parseInt(s, 10);
    // Support simple arithmetic (e.g. 0x80000000 + 0x200, 64K, 1M)
    if (/[KMG]$/i.test(s)) {
      const unit = s[s.length - 1].toUpperCase();
      const base = parseNumericExpr(s.slice(0, -1), equs);
      if (Number.isFinite(base)) {
        return base * (unit === "K" ? 1024 : unit === "M" ? 1024 * 1024 : 1024 * 1024 * 1024);
      }
    }
    return NaN;
  }

  function assembleToElfObject(asmSource, options = {}) {
    const asm = getAssemblyHelpers();
    const sourceName = String(options.sourceName || "module.s");
    const errors = [];
    const sections = new Map();
    const equs = new Map();
    const globals = new Set();
    const weaks = new Set();
    const symbolDefs = new Map(); // name -> { sectionName, offset, bind, type }
    const relocs = []; // { sectionName, offset, symName, type }

    function getSection(name) {
      if (!sections.has(name)) {
        const meta = sectionFlagsAndType(name);
        sections.set(name, {
          name,
          type: meta.type,
          flags: meta.flags,
          align: meta.align,
          bytes: [],
          size: 0
        });
      }
      return sections.get(name);
    }

    function pushByte(sec, b) {
      if (sec.type !== SHT_NOBITS) sec.bytes.push(b & 0xff);
      sec.size += 1;
    }

    function pushWord(sec, w) {
      const v = w >>> 0;
      pushByte(sec, v & 0xff);
      pushByte(sec, (v >>> 8) & 0xff);
      pushByte(sec, (v >>> 16) & 0xff);
      pushByte(sec, (v >>> 24) & 0xff);
    }

    function alignSection(sec, alignment) {
      const a = Math.max(1, alignment | 0);
      if (a > sec.align) sec.align = a;
      while (sec.size % a !== 0) pushByte(sec, 0);
    }

    let currentSec = getSection(".text");
    const pendingRelocs = []; // resolved after local defs for same-section branches

    function emitInstr(sec, basic, lineNo) {
      const tokens = asm.tokenizeStatement(basic);
      if (!tokens.length) return;
      const op = String(tokens[0]).toLowerCase();
      const args = tokens.slice(1);
      const isSym = (tok) => typeof tok === "string" && /^[A-Za-z_.$][\w.$]*$/.test(tok) && resolveGpr(tok) === null && !Number.isFinite(parseNumericExpr(tok, equs));

      // Check pseudos first
      if (op === "nop") { pushWord(sec, 0); return; }
      if (op === "move" && args.length === 2) {
        emitInstr(sec, `addu ${args[0]}, ${args[1]}, $zero`, lineNo);
        return;
      }
      if (op === "b" && args.length === 1) {
        emitInstr(sec, `beq $zero, $zero, ${args[0]}`, lineNo);
        return;
      }
      if (op === "beqz" && args.length === 2) {
        emitInstr(sec, `beq ${args[0]}, $zero, ${args[1]}`, lineNo);
        return;
      }
      if (op === "bnez" && args.length === 2) {
        emitInstr(sec, `bne ${args[0]}, $zero, ${args[1]}`, lineNo);
        return;
      }
      if (op === "blt" && args.length === 3) {
        emitInstr(sec, `slt $at, ${args[0]}, ${args[1]}`, lineNo);
        emitInstr(sec, `bne $at, $zero, ${args[2]}`, lineNo);
        return;
      }
      if (op === "ble" && args.length === 3) {
        emitInstr(sec, `slt $at, ${args[1]}, ${args[0]}`, lineNo);
        emitInstr(sec, `beq $at, $zero, ${args[2]}`, lineNo);
        return;
      }
      if (op === "bgt" && args.length === 3) {
        emitInstr(sec, `slt $at, ${args[1]}, ${args[0]}`, lineNo);
        emitInstr(sec, `bne $at, $zero, ${args[2]}`, lineNo);
        return;
      }
      if (op === "bge" && args.length === 3) {
        emitInstr(sec, `slt $at, ${args[0]}, ${args[1]}`, lineNo);
        emitInstr(sec, `beq $at, $zero, ${args[2]}`, lineNo);
        return;
      }
      if (op === "li" && args.length === 2) {
        const val = parseNumericExpr(args[1], equs);
        if (!Number.isFinite(val)) {
          errors.push({ line: lineNo, message: `Invalid immediate '${args[1]}' in li.` });
          pushWord(sec, 0);
          return;
        }
        const v32 = val | 0;
        if (v32 >= -32768 && v32 <= 32767) {
          emitInstr(sec, `addiu ${args[0]}, $zero, ${v32}`, lineNo);
        } else {
          const hi = (v32 >>> 16) & 0xffff;
          const lo = v32 & 0xffff;
          emitInstr(sec, `lui ${args[0]}, ${hi}`, lineNo);
          if (lo !== 0) emitInstr(sec, `ori ${args[0]}, ${args[0]}, ${lo}`, lineNo);
        }
        return;
      }
      if (op === "la" && args.length === 2) {
        const rt = resolveGpr(args[0]);
        if (rt === null) { errors.push({ line: lineNo, message: `Invalid register '${args[0]}'.` }); return; }
        const num = parseNumericExpr(args[1], equs);
        if (Number.isFinite(num)) {
          emitInstr(sec, `li ${args[0]}, ${num}`, lineNo);
          return;
        }
        const hiOff = sec.size;
        pushWord(sec, (0x0f << 26) | (rt << 16)); // lui rt, 0
        pendingRelocs.push({ sectionName: sec.name, offset: hiOff, symName: args[1], type: R_MIPS_HI16, addend: 0 });
        const loOff = sec.size;
        pushWord(sec, (0x09 << 26) | (rt << 21) | (rt << 16)); // addiu rt, rt, 0
        pendingRelocs.push({ sectionName: sec.name, offset: loOff, symName: args[1], type: R_MIPS_LO16, addend: 0 });
        return;
      }

      // Build plan row for basic instruction encoding
      const row = {
        opcode: op,
        address: sec.size,
        rs: 0, rt: 0, rd: 0, fs: 0, ft: 0, fd: 0, base: 0, immediate: 0, target: 0, cc: 0, sel: 0
      };
      if (["syscall", "eret", "tlbr", "tlbwi", "tlbwr", "tlbp", "wait"].includes(op)) {
        // no operands
      } else if (op === "break") {
        row.immediate = args.length ? (parseNumericExpr(args[0], equs) | 0) : 0;
      } else if (op === "sync") {
        row.immediate = args.length ? (parseNumericExpr(args[0], equs) & 0x1f) : 0;
      } else if (op === "di" || op === "ei") {
        row.rt = args.length ? (resolveGpr(args[0]) ?? 0) : 0;
      } else if (op === "rdhwr") {
        row.rt = resolveGpr(args[0]) ?? 0;
        const n = resolveGpr(args[1]);
        row.rd = n !== null ? n : (parseNumericExpr(args[1], equs) & 0x1f);
      } else if (op === "mfc0" || op === "mtc0") {
        row.rt = resolveGpr(args[0]) ?? 0;
        row.rd = resolveCop0(args[1]) ?? 0;
        row.sel = args.length >= 3 ? (parseNumericExpr(args[2], equs) & 0x7) : 0;
      } else if (op === "mfc1" || op === "mtc1" || op === "cfc1" || op === "ctc1") {
        row.rt = resolveGpr(args[0]) ?? 0;
        row.fs = resolveFpr(args[1]) ?? (Number.parseInt(String(args[1] || "0").replace(/^\$/, ""), 10) || 0);
      } else if (["add", "addu", "sub", "subu", "and", "or", "xor", "nor", "slt", "sltu", "mul", "movn", "movz"].includes(op)) {
        row.rd = resolveGpr(args[0]) ?? 0;
        row.rs = resolveGpr(args[1]) ?? 0;
        row.rt = resolveGpr(args[2]) ?? 0;
      } else if (["clz", "clo"].includes(op)) {
        row.rd = resolveGpr(args[0]) ?? 0;
        row.rs = resolveGpr(args[1]) ?? 0;
      } else if (["addi", "addiu", "andi", "ori", "xori", "slti", "sltiu"].includes(op)) {
        row.rt = resolveGpr(args[0]) ?? 0;
        row.rs = resolveGpr(args[1]) ?? 0;
        row.immediate = parseNumericExpr(args[2], equs) | 0;
      } else if (op === "lui") {
        row.rt = resolveGpr(args[0]) ?? 0;
        row.immediate = parseNumericExpr(args[1], equs) | 0;
      } else if (["sll", "srl", "sra"].includes(op)) {
        row.rd = resolveGpr(args[0]) ?? 0;
        row.rt = resolveGpr(args[1]) ?? 0;
        row.immediate = parseNumericExpr(args[2], equs) & 0x1f;
      } else if (["sllv", "srlv", "srav"].includes(op)) {
        row.rd = resolveGpr(args[0]) ?? 0;
        row.rt = resolveGpr(args[1]) ?? 0;
        row.rs = resolveGpr(args[2]) ?? 0;
      } else if (["mult", "multu", "div", "divu", "madd", "maddu", "msub", "msubu"].includes(op)) {
        row.rs = resolveGpr(args[0]) ?? 0;
        row.rt = resolveGpr(args[1]) ?? 0;
      } else if (["mfhi", "mflo"].includes(op)) {
        row.rd = resolveGpr(args[0]) ?? 0;
      } else if (["mthi", "mtlo"].includes(op)) {
        row.rs = resolveGpr(args[0]) ?? 0;
      } else if (op === "jr") {
        row.rs = resolveGpr(args[0]) ?? 0;
      } else if (op === "jalr") {
        if (args.length === 1) { row.rd = 31; row.rs = resolveGpr(args[0]) ?? 0; }
        else { row.rd = resolveGpr(args[0]) ?? 31; row.rs = resolveGpr(args[1]) ?? 0; }
      } else if (op === "j" || op === "jal") {
        if (isSym(args[0])) {
          pendingRelocs.push({ sectionName: sec.name, offset: sec.size, symName: args[0], type: R_MIPS_26, addend: 0 });
        } else {
          row.target = parseNumericExpr(args[0], equs) >>> 0;
        }
      } else if (["beq", "bne"].includes(op)) {
        row.rs = resolveGpr(args[0]) ?? 0;
        row.rt = resolveGpr(args[1]) ?? 0;
        if (isSym(args[2])) {
          pendingRelocs.push({ sectionName: sec.name, offset: sec.size, symName: args[2], type: R_MIPS_PC16, addend: 0 });
          row.target = (sec.size + 4) >>> 0;
        } else {
          row.target = parseNumericExpr(args[2], equs) >>> 0;
        }
      } else if (["bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal"].includes(op)) {
        row.rs = resolveGpr(args[0]) ?? 0;
        if (isSym(args[1])) {
          pendingRelocs.push({ sectionName: sec.name, offset: sec.size, symName: args[1], type: R_MIPS_PC16, addend: 0 });
          row.target = (sec.size + 4) >>> 0;
        } else {
          row.target = parseNumericExpr(args[1], equs) >>> 0;
        }
      } else if (["lw", "sw", "lb", "lbu", "sb", "lh", "lhu", "sh", "ll", "sc", "lwl", "lwr", "swl", "swr"].includes(op)) {
        row.rt = resolveGpr(args[0]) ?? 0;
        const parsed = asm.extractOffsetAndBase(args[1]);
        if (parsed) {
          row.base = resolveGpr(parsed.base) ?? 0;
          row.immediate = Number.isFinite(parsed.offset) ? (parsed.offset | 0) : 0;
        } else if (isSym(args[1])) {
          // Absolute label load/store: expand via $at
          const hiOff = sec.size;
          pushWord(sec, (0x0f << 26) | (1 << 16)); // lui $at, 0
          pendingRelocs.push({ sectionName: sec.name, offset: hiOff, symName: args[1], type: R_MIPS_HI16, addend: 0 });
          row.base = 1;
          row.immediate = 0;
          pendingRelocs.push({ sectionName: sec.name, offset: sec.size, symName: args[1], type: R_MIPS_LO16, addend: 0 });
        } else {
          row.base = 0;
          row.immediate = parseNumericExpr(args[1], equs) | 0;
        }
      } else if (["lwc1", "swc1", "ldc1", "sdc1"].includes(op)) {
        row.fs = resolveFpr(args[0]) ?? 0;
        const parsed = asm.extractOffsetAndBase(args[1]);
        if (parsed) {
          row.base = resolveGpr(parsed.base) ?? 0;
          row.immediate = Number.isFinite(parsed.offset) ? (parsed.offset | 0) : 0;
        }
      } else if (op.includes(".s") || op.includes(".d")) {
        const parts = args.map((a) => resolveFpr(a) ?? 0);
        row.fd = parts[0] ?? 0;
        row.fs = parts[1] ?? 0;
        row.ft = parts[2] ?? 0;
      }

      const encoded = asm.encodeInstructionWordFromPlanRow(row);
      if (encoded == null) {
        errors.push({ line: lineNo, message: `Unsupported instruction '${basic}' in ELF object assembler.` });
        pushWord(sec, 0);
        return;
      }
      pushWord(sec, encoded);
    }

    const lines = String(asmSource ?? "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineNo = i + 1;
      const rawLine = lines[i];
      // Pick up `# .weak <sym>` hints emitted by Mini-C codegen
      const weakHint = /^\s*#\s*\.weak\s+([A-Za-z_.$][\w.$]*)/.exec(rawLine);
      if (weakHint) { weaks.add(weakHint[1]); continue; }

      let stmt = asm.stripComment(rawLine).trim();
      if (!stmt) continue;

      // Consume leading label(s)
      while (true) {
        const lm = /^([A-Za-z_.$][\w.$]*):(.*)$/.exec(stmt);
        if (!lm) break;
        const label = lm[1];
        if (symbolDefs.has(label)) {
          errors.push({ line: lineNo, message: `Duplicate label '${label}' in '${sourceName}'.` });
        } else {
          symbolDefs.set(label, {
            sectionName: currentSec.name,
            offset: currentSec.size,
            bind: weaks.has(label) ? STB_WEAK : (globals.has(label) ? STB_GLOBAL : STB_LOCAL),
            type: (currentSec.flags & SHF_EXECINSTR) ? STT_FUNC : STT_OBJECT
          });
        }
        stmt = lm[2].trim();
        if (!stmt) break;
      }
      if (!stmt) continue;

      if (stmt.startsWith(".")) {
        const m = /^(\.[A-Za-z0-9_]+)(?:\s+(.*))?$/.exec(stmt);
        const dir = m ? m[1].toLowerCase() : "";
        const rest = (m?.[2] || "").trim();
        if (dir === ".text" || dir === ".ktext" || dir === ".data" || dir === ".rodata" || dir === ".kdata" || dir === ".bss") {
          currentSec = getSection(dir);
        } else if (dir === ".section") {
          const secName = rest.split(/[\s,]+/)[0].replace(/^"|"$/g, "");
          if (secName) currentSec = getSection(secName);
        } else if (dir === ".globl" || dir === ".global") {
          asm.splitArguments(rest).forEach((sym) => globals.add(sym.trim()));
        } else if (dir === ".weak") {
          asm.splitArguments(rest).forEach((sym) => weaks.add(sym.trim()));
        } else if (dir === ".eqv" || dir === ".equ") {
          const parts = rest.split(/[\s,]+/);
          if (parts.length >= 2) equs.set(parts[0], parts.slice(1).join(" "));
        } else if (dir === ".align") {
          const pow = parseNumericExpr(rest, equs);
          if (Number.isFinite(pow) && pow >= 0) alignSection(currentSec, 1 << Math.min(pow | 0, 12));
        } else if (dir === ".space") {
          const n = parseNumericExpr(rest, equs);
          if (Number.isFinite(n) && n >= 0) {
            for (let k = 0; k < (n | 0); k += 1) pushByte(currentSec, 0);
          }
        } else if (dir === ".byte") {
          asm.splitArguments(rest).forEach((arg) => pushByte(currentSec, parseNumericExpr(arg, equs) | 0));
        } else if (dir === ".half") {
          asm.splitArguments(rest).forEach((arg) => {
            const v = parseNumericExpr(arg, equs) & 0xffff;
            pushByte(currentSec, v & 0xff);
            pushByte(currentSec, (v >>> 8) & 0xff);
          });
        } else if (dir === ".word") {
          asm.splitArguments(rest).forEach((arg) => {
            const a = arg.trim();
            const n = parseNumericExpr(a, equs);
            if (Number.isFinite(n)) {
              pushWord(currentSec, n >>> 0);
            } else {
              pendingRelocs.push({ sectionName: currentSec.name, offset: currentSec.size, symName: a, type: R_MIPS_32, addend: 0 });
              pushWord(currentSec, 0);
            }
          });
        } else if (dir === ".asciiz" || dir === ".ascii") {
          const str = asm.parseStringLiteral(rest);
          if (str !== null) {
            for (let k = 0; k < str.length; k += 1) pushByte(currentSec, str.charCodeAt(k) & 0xff);
            if (dir === ".asciiz") pushByte(currentSec, 0);
          }
        } else if (dir === ".set") {
          // ignored
        }
        continue;
      }

      emitInstr(currentSec, stmt, lineNo);
    }

    if (errors.length > 0) return { ok: false, elf: null, errors };

    // Upgrade bindings for labels declared .globl/.weak AFTER definition
    symbolDefs.forEach((def, name) => {
      if (weaks.has(name)) def.bind = STB_WEAK;
      else if (globals.has(name)) def.bind = STB_GLOBAL;
    });

    // Resolve same-section PC16 branches directly; keep rest as ELF relocations
    pendingRelocs.forEach((r) => {
      if (r.type === R_MIPS_PC16 && symbolDefs.has(r.symName)) {
        const def = symbolDefs.get(r.symName);
        if (def.sectionName === r.sectionName) {
          const sec = sections.get(r.sectionName);
          const view = new DataView(Uint8Array.from(sec.bytes).buffer);
          const word = view.getUint32(r.offset, true);
          const delta = ((def.offset - (r.offset + 4)) | 0) >> 2;
          const patched = ((word & 0xffff0000) | (delta & 0xffff)) >>> 0;
          sec.bytes[r.offset] = patched & 0xff;
          sec.bytes[r.offset + 1] = (patched >>> 8) & 0xff;
          sec.bytes[r.offset + 2] = (patched >>> 16) & 0xff;
          sec.bytes[r.offset + 3] = (patched >>> 24) & 0xff;
          return;
        }
      }
      relocs.push(r);
    });

    // Build ELF32 ET_REL binary
    const shstrtab = new StringTable();
    const strtab = new StringTable();
    const secList = [...sections.values()].filter((s) => s.size > 0);
    const secIndexByName = new Map();
    const outSections = []; // 1-indexed in final ELF (index 0 = SHT_NULL)

    secList.forEach((sec) => {
      const idx = outSections.length + 1;
      secIndexByName.set(sec.name, idx);
      outSections.push({
        name: sec.name,
        sh_name: shstrtab.add(sec.name),
        sh_type: sec.type,
        sh_flags: sec.flags,
        sh_addr: 0,
        sh_addralign: sec.align,
        sh_link: 0,
        sh_info: 0,
        sh_entsize: 0,
        data: sec.type === SHT_NOBITS ? new Uint8Array(0) : Uint8Array.from(sec.bytes),
        nobitsSize: sec.size
      });
    });

    // Symbol table: null, section syms, locals, globals/weaks/undefined
    const symEntries = [{ name: 0, value: 0, size: 0, info: 0, shndx: 0 }];
    const symIndexByName = new Map();
    const localSyms = [];
    const globalSyms = [];

    symbolDefs.forEach((def, name) => {
      if (!secIndexByName.has(def.sectionName)) return;
      const entry = {
        symName: name,
        name: strtab.add(name),
        value: def.offset >>> 0,
        size: 0,
        info: ((def.bind & 0xf) << 4) | (def.type & 0xf),
        shndx: secIndexByName.get(def.sectionName)
      };
      if (def.bind === STB_LOCAL) localSyms.push(entry);
      else globalSyms.push(entry);
    });

    // Undefined external symbols referenced by relocations
    const undefNames = new Set();
    relocs.forEach((r) => {
      if (!symbolDefs.has(r.symName)) undefNames.add(r.symName);
    });
    undefNames.forEach((name) => {
      globalSyms.push({
        symName: name,
        name: strtab.add(name),
        value: 0,
        size: 0,
        info: (STB_GLOBAL << 4) | STT_NOTYPE,
        shndx: 0 // SHN_UNDEF
      });
    });

    localSyms.forEach((e) => { symIndexByName.set(e.symName, symEntries.length); symEntries.push(e); });
    const firstGlobalSym = symEntries.length;
    globalSyms.forEach((e) => { symIndexByName.set(e.symName, symEntries.length); symEntries.push(e); });

    const symtabData = new Uint8Array(symEntries.length * 16);
    const symView = new DataView(symtabData.buffer);
    symEntries.forEach((e, i) => {
      symView.setUint32(i * 16, e.name, true);
      symView.setUint32(i * 16 + 4, e.value, true);
      symView.setUint32(i * 16 + 8, e.size, true);
      symView.setUint8(i * 16 + 12, e.info);
      symView.setUint8(i * 16 + 13, 0);
      symView.setUint16(i * 16 + 14, e.shndx, true);
    });

    const symtabIndex = outSections.length + 1;
    const strtabIndex = symtabIndex + 1;
    outSections.push({
      name: ".symtab",
      sh_name: shstrtab.add(".symtab"),
      sh_type: SHT_SYMTAB,
      sh_flags: 0,
      sh_addr: 0,
      sh_addralign: 4,
      sh_link: strtabIndex,
      sh_info: firstGlobalSym,
      sh_entsize: 16,
      data: symtabData,
      nobitsSize: symtabData.length
    });
    const strtabBytes = strtab.toUint8Array();
    outSections.push({
      name: ".strtab",
      sh_name: shstrtab.add(".strtab"),
      sh_type: SHT_STRTAB,
      sh_flags: 0,
      sh_addr: 0,
      sh_addralign: 1,
      sh_link: 0,
      sh_info: 0,
      sh_entsize: 0,
      data: strtabBytes,
      nobitsSize: strtabBytes.length
    });

    // Group relocations per target section
    const relsBySec = new Map();
    relocs.forEach((r) => {
      if (!relsBySec.has(r.sectionName)) relsBySec.set(r.sectionName, []);
      relsBySec.get(r.sectionName).push(r);
    });
    relsBySec.forEach((list, secName) => {
      const targetIdx = secIndexByName.get(secName);
      if (!targetIdx) return;
      const relData = new Uint8Array(list.length * 8);
      const rView = new DataView(relData.buffer);
      list.forEach((r, i) => {
        const sIdx = symIndexByName.get(r.symName) ?? 0;
        rView.setUint32(i * 8, r.offset >>> 0, true);
        rView.setUint32(i * 8 + 4, ((sIdx << 8) | (r.type & 0xff)) >>> 0, true);
      });
      outSections.push({
        name: `.rel${secName}`,
        sh_name: shstrtab.add(`.rel${secName}`),
        sh_type: SHT_REL,
        sh_flags: 0,
        sh_addr: 0,
        sh_addralign: 4,
        sh_link: symtabIndex,
        sh_info: targetIdx,
        sh_entsize: 8,
        data: relData,
        nobitsSize: relData.length
      });
    });

    const shstrIdx = outSections.length + 1;
    const shstrName = shstrtab.add(".shstrtab");
    const shstrBytes = shstrtab.toUint8Array();
    outSections.push({
      name: ".shstrtab",
      sh_name: shstrName,
      sh_type: SHT_STRTAB,
      sh_flags: 0,
      sh_addr: 0,
      sh_addralign: 1,
      sh_link: 0,
      sh_info: 0,
      sh_entsize: 0,
      data: shstrBytes,
      nobitsSize: shstrBytes.length
    });

    // Lay out file bytes
    let cursor = 52;
    outSections.forEach((s) => {
      if (s.sh_type === SHT_NOBITS) {
        s.sh_offset = cursor;
      } else {
        cursor = alignUp(cursor, s.sh_addralign);
        s.sh_offset = cursor;
        cursor += s.data.length;
      }
    });
    const shoff = alignUp(cursor, 4);
    const totalSize = shoff + (outSections.length + 1) * 40;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);

    // ELF header
    out.set(ELF_MAGIC, 0);
    out[4] = ELFCLASS32;
    out[5] = ELFDATA2LSB;
    out[6] = EV_CURRENT;
    view.setUint16(16, ET_REL, true);
    view.setUint16(18, EM_MIPS, true);
    view.setUint32(20, EV_CURRENT, true);
    view.setUint32(32, shoff, true);
    view.setUint16(40, 52, true);
    view.setUint16(46, 40, true);
    view.setUint16(48, outSections.length + 1, true);
    view.setUint16(50, shstrIdx, true);

    outSections.forEach((s, idx) => {
      if (s.sh_type !== SHT_NOBITS && s.data.length) out.set(s.data, s.sh_offset);
      const off = shoff + (idx + 1) * 40;
      view.setUint32(off, s.sh_name, true);
      view.setUint32(off + 4, s.sh_type, true);
      view.setUint32(off + 8, s.sh_flags, true);
      view.setUint32(off + 12, s.sh_addr, true);
      view.setUint32(off + 16, s.sh_offset, true);
      view.setUint32(off + 20, s.sh_type === SHT_NOBITS ? s.nobitsSize : s.data.length, true);
      view.setUint32(off + 24, s.sh_link, true);
      view.setUint32(off + 28, s.sh_info, true);
      view.setUint32(off + 32, s.sh_addralign, true);
      view.setUint32(off + 36, s.sh_entsize, true);
    });

    return { ok: true, sourceName, elf: out, errors: [] };
  }

  // ---- GNU LD Linker Script Parser ----
  function evalLdExpr(expr, dot, symbols, regions) {
    let s = String(expr ?? "").trim();
    if (!s) return dot >>> 0;
    s = s.replace(/ALIGN\s*\(\s*([^)]+)\s*\)/gi, (_, n) => {
      const a = evalLdExpr(n, dot, symbols, regions);
      return String(alignUp(dot, a));
    });
    s = s.replace(/ORIGIN\s*\(\s*([A-Za-z_]\w*)\s*\)/gi, (_, name) => String(regions.get(name)?.origin ?? 0));
    s = s.replace(/LENGTH\s*\(\s*([A-Za-z_]\w*)\s*\)/gi, (_, name) => String(regions.get(name)?.length ?? 0));
    s = s.replace(/\b(\d+)([KMG])\b/gi, (_, n, u) => String(Number(n) * (u.toUpperCase() === "K" ? 1024 : u.toUpperCase() === "M" ? 1048576 : 1073741824)));
    // Replace `.` standalone token
    s = s.replace(/(?<![A-Za-z0-9_])\.(?![A-Za-z0-9_])/g, () => String(dot >>> 0));
    // Replace known symbols
    s = s.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => (symbols.has(name) ? String(symbols.get(name) >>> 0) : name));
    if (!/^[0-9xXa-fA-F\s+\-*/()|&<>]+$/.test(s)) return dot >>> 0;
    try {
      // Safe numeric expression evaluation (only hex/dec/bitwise/arithmetic chars allowed)
      const val = Function(`"use strict"; return (${s}) >>> 0;`)();
      return Number.isFinite(val) ? (val >>> 0) : (dot >>> 0);
    } catch {
      return dot >>> 0;
    }
  }

  function parseLinkerScript(source) {
    const clean = String(source ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    let entry = "";
    const entryMatch = /\bENTRY\s*\(\s*([A-Za-z_.$][\w.$]*)\s*\)/.exec(clean);
    if (entryMatch) entry = entryMatch[1];

    const regions = new Map();
    const memMatch = /\bMEMORY\s*\{([\s\S]*?)\}/.exec(clean);
    if (memMatch) {
      memMatch[1].split(/\r?\n/).forEach((line) => {
        const rm = /^\s*([A-Za-z_]\w*)(?:\s*\([^)]*\))?\s*:\s*ORIGIN\s*=\s*([^,]+),\s*LENGTH\s*=\s*(.+?)\s*$/i.exec(line);
        if (!rm) return;
        const origin = evalLdExpr(rm[2], 0, new Map(), regions);
        const length = evalLdExpr(rm[3], 0, new Map(), regions);
        regions.set(rm[1], { name: rm[1], origin, length });
      });
    }

    const items = [];
    const secStart = clean.search(/\bSECTIONS\s*\{/);
    if (secStart >= 0) {
      let i = clean.indexOf("{", secStart) + 1;
      let depth = 1;
      let bodyStart = i;
      while (i < clean.length && depth > 0) {
        if (clean[i] === "{") depth += 1;
        else if (clean[i] === "}") depth -= 1;
        i += 1;
      }
      const secBody = clean.slice(bodyStart, i - 1);
      let pos = 0;
      while (pos < secBody.length) {
        while (pos < secBody.length && /\s/.test(secBody[pos])) pos += 1;
        if (pos >= secBody.length) break;

        // Output section block: `.name [addr] : { ... } [> region]`
        const braceIdx = secBody.indexOf("{", pos);
        const semiIdx = secBody.indexOf(";", pos);
        if (semiIdx >= 0 && (braceIdx < 0 || semiIdx < braceIdx)) {
          const stmt = secBody.slice(pos, semiIdx).trim();
          pos = semiIdx + 1;
          const prov = /^PROVIDE\s*\(\s*([A-Za-z_.$][\w.$]*)\s*=\s*(.+)\s*\)$/i.exec(stmt);
          if (prov) {
            items.push({ kind: "assign", name: prov[1], expr: prov[2].trim(), provide: true });
          } else {
            const assign = /^([A-Za-z_.$][\w.$]*|\.)\s*=\s*(.+)$/.exec(stmt);
            if (assign) {
              items.push({ kind: "assign", name: assign[1], expr: assign[2].trim(), provide: false });
            }
          }
          continue;
        }
        if (braceIdx >= 0) {
          const header = secBody.slice(pos, braceIdx).trim();
          let innerDepth = 1;
          let j = braceIdx + 1;
          while (j < secBody.length && innerDepth > 0) {
            if (secBody[j] === "{") innerDepth += 1;
            else if (secBody[j] === "}") innerDepth -= 1;
            j += 1;
          }
          const innerBody = secBody.slice(braceIdx + 1, j - 1);
          pos = j;
          let region = "";
          const regMatch = /^\s*>\s*([A-Za-z_]\w*)/.exec(secBody.slice(pos));
          if (regMatch) {
            region = regMatch[1];
            pos += regMatch[0].length;
          }
          const hm = /^(\.[A-Za-z0-9_.-]+)(?:\s+([^:]+?))?\s*:/.exec(header);
          if (hm) {
            const commands = [];
            const cmdRe = /PROVIDE\s*\(\s*([A-Za-z_.$][\w.$]*)\s*=\s*([^;)]+)\s*\)\s*;?|\*\s*\(\s*([^)]+)\s*\)|([A-Za-z_.$][\w.$]*|\.)\s*=\s*([^;]+);/gi;
            let cm;
            while ((cm = cmdRe.exec(innerBody)) !== null) {
              if (cm[1]) {
                commands.push({ kind: "assign", name: cm[1], expr: cm[2].trim(), provide: true });
              } else if (cm[3]) {
                cm[3].trim().split(/\s+/).forEach((pat) => {
                  if (pat) commands.push({ kind: "input", pattern: pat });
                });
              } else if (cm[4]) {
                commands.push({ kind: "assign", name: cm[4], expr: cm[5].trim(), provide: false });
              }
            }
            items.push({ kind: "section", name: hm[1], addrExpr: (hm[2] || "").trim(), region, commands });
          }
        } else {
          break;
        }
      }
    }

    return { entry, regions, items };
  }

  function matchSectionPattern(secName, pattern) {
    const escaped = String(pattern).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`).test(secName);
  }

  const DEFAULT_LINKER_SCRIPT = `
ENTRY(_start)
SECTIONS {
  . = 0x80000000;
  .ktext : { *(.ktext) *(.ktext.*) }
  . = 0x00400000;
  .text : { *(.text) *(.text.*) }
  . = 0x10010000;
  .rodata : { *(.rodata) *(.rodata.*) }
  .data : { *(.data) *(.data.*) }
  .bss : { *(.bss) *(.bss.*) }
  . = 0x90000000;
  .kdata : { *(.kdata) *(.kdata.*) }
}
`;

  // ---- Multi-Object ELF32-MIPS Linker ----
  function linkElfObjects(elfObjects, linkerScriptSource = "", options = {}) {
    const errors = [];
    const parsedObjects = [];
    for (let i = 0; i < elfObjects.length; i += 1) {
      const item = elfObjects[i];
      const raw = item?.elf || item;
      const name = item?.name || `obj${i}.o`;
      const parsed = parseElf32(raw);
      if (!parsed.ok) {
        errors.push({ object: name, message: parsed.error });
        continue;
      }
      parsedObjects.push({ name, parsed, sectionPlacements: new Map() });
    }
    if (errors.length) return { ok: false, elf: null, errors };

    const script = parseLinkerScript(linkerScriptSource || DEFAULT_LINKER_SCRIPT);
    const claimedInput = new Set(); // `${objIdx}:${shIdx}`
    const outputSections = [];
    const ldSymbols = new Map();
    const provideSymbols = [];
    const regionCursor = new Map();
    script.regions.forEach((r, name) => regionCursor.set(name, r.origin));

    let dot = 0x00400000;
    script.items.forEach((item) => {
      if (item.kind === "assign") {
        if (item.name === ".") {
          dot = evalLdExpr(item.expr, dot, ldSymbols, script.regions);
        } else if (item.provide) {
          provideSymbols.push({ name: item.name, value: evalLdExpr(item.expr, dot, ldSymbols, script.regions) });
        } else {
          ldSymbols.set(item.name, evalLdExpr(item.expr, dot, ldSymbols, script.regions));
        }
        return;
      }
      if (item.kind === "section") {
        if (item.addrExpr) {
          dot = evalLdExpr(item.addrExpr, dot, ldSymbols, script.regions);
        } else if (item.region && regionCursor.has(item.region)) {
          dot = regionCursor.get(item.region);
        }
        const outSec = {
          name: item.name,
          vaddr: dot >>> 0,
          bytes: [],
          size: 0,
          flags: 0,
          type: SHT_NOBITS,
          isNobits: true
        };
        const baseDot = dot;
        item.commands.forEach((cmd) => {
          if (cmd.kind === "assign") {
            if (cmd.name === ".") {
              const target = evalLdExpr(cmd.expr, dot, ldSymbols, script.regions);
              const gap = target - dot;
              if (gap > 0 && gap <= 64 * 1024 * 1024) {
                if (!outSec.isNobits) {
                  for (let g = 0; g < gap; g += 1) outSec.bytes.push(0);
                }
                outSec.size += gap;
                dot = target >>> 0;
              } else if (gap > 64 * 1024 * 1024) {
                errors.push({ message: `Linker script location counter gap too large (${gap} bytes) in section '${item.name}'.` });
              }
            } else if (cmd.provide) {
              provideSymbols.push({ name: cmd.name, value: evalLdExpr(cmd.expr, dot, ldSymbols, script.regions) >>> 0 });
            } else {
              ldSymbols.set(cmd.name, evalLdExpr(cmd.expr, dot, ldSymbols, script.regions) >>> 0);
            }
            return;
          }
          if (cmd.kind === "input") {
            parsedObjects.forEach((obj, objIdx) => {
              obj.parsed.sections.forEach((sh) => {
                if (sh.sh_type !== SHT_PROGBITS && sh.sh_type !== SHT_NOBITS) return;
                if ((sh.sh_flags & SHF_ALLOC) === 0) return;
                const key = `${objIdx}:${sh.index}`;
                if (claimedInput.has(key)) return;
                if (!matchSectionPattern(sh.name, cmd.pattern)) return;
                claimedInput.add(key);
                const alignedDot = alignUp(dot, Math.max(1, sh.sh_addralign));
                while (dot < alignedDot) {
                  if (!outSec.isNobits) outSec.bytes.push(0);
                  outSec.size += 1;
                  dot += 1;
                }
                const placedAddr = dot >>> 0;
                const placedOffset = outSec.size;
                obj.sectionPlacements.set(sh.index, { outSec, vaddr: placedAddr, offset: placedOffset });
                outSec.flags |= sh.sh_flags;
                if (sh.sh_type === SHT_PROGBITS) {
                  outSec.isNobits = false;
                  outSec.type = SHT_PROGBITS;
                  while (outSec.bytes.length < outSec.size) outSec.bytes.push(0);
                  for (let b = 0; b < sh.data.length; b += 1) outSec.bytes.push(sh.data[b]);
                  outSec.size += sh.data.length;
                  dot += sh.data.length;
                } else {
                  outSec.size += sh.sh_size;
                  dot += sh.sh_size;
                }
              });
            });
          }
        });
        if (outSec.size > 0 || item.addrExpr) {
          if (outSec.size > 0) outputSections.push(outSec);
          if (item.region && regionCursor.has(item.region)) regionCursor.set(item.region, dot >>> 0);
        } else {
          dot = baseDot;
        }
      }
    });

    // Place any unclaimed allocatable sections at the end
    parsedObjects.forEach((obj, objIdx) => {
      obj.parsed.sections.forEach((sh) => {
        if ((sh.sh_type !== SHT_PROGBITS && sh.sh_type !== SHT_NOBITS) || (sh.sh_flags & SHF_ALLOC) === 0) return;
        const key = `${objIdx}:${sh.index}`;
        if (claimedInput.has(key)) return;
        claimedInput.add(key);
        dot = alignUp(dot, Math.max(4, sh.sh_addralign));
        const outSec = {
          name: sh.name,
          vaddr: dot >>> 0,
          bytes: sh.sh_type === SHT_PROGBITS ? Array.from(sh.data) : [],
          size: sh.sh_size,
          flags: sh.sh_flags,
          type: sh.sh_type,
          isNobits: sh.sh_type === SHT_NOBITS
        };
        obj.sectionPlacements.set(sh.index, { outSec, vaddr: dot >>> 0, offset: 0 });
        outputSections.push(outSec);
        dot += sh.sh_size;
      });
    });

    // Build merged global symbol table (strong overrides weak)
    const globalSymbols = new Map(); // name -> { value, bind, type, owner }
    ldSymbols.forEach((value, name) => {
      globalSymbols.set(name, { value: value >>> 0, bind: STB_GLOBAL, type: STT_NOTYPE, owner: "linker-script" });
    });

    parsedObjects.forEach((obj) => {
      obj.parsed.symbols.forEach((sym) => {
        if (sym.index === 0 || sym.shndx === 0 || sym.bind === STB_LOCAL) return;
        const placement = obj.sectionPlacements.get(sym.shndx);
        if (!placement) return;
        const addr = (placement.vaddr + sym.value) >>> 0;
        const existing = globalSymbols.get(sym.name);
        if (!existing) {
          globalSymbols.set(sym.name, { value: addr, bind: sym.bind, type: sym.type, owner: obj.name });
        } else if (existing.bind === STB_WEAK && sym.bind === STB_GLOBAL) {
          globalSymbols.set(sym.name, { value: addr, bind: sym.bind, type: sym.type, owner: obj.name });
        } else if (existing.bind === STB_GLOBAL && sym.bind === STB_GLOBAL && existing.owner !== "linker-script") {
          errors.push({ message: `Duplicate strong symbol '${sym.name}' (defined in '${existing.owner}' and '${obj.name}').` });
        }
      });
    });

    // Apply PROVIDE symbols only if not already defined
    provideSymbols.forEach(({ name, value }) => {
      if (!globalSymbols.has(name)) {
        globalSymbols.set(name, { value: value >>> 0, bind: STB_GLOBAL, type: STT_NOTYPE, owner: "linker-script" });
      }
    });

    if (errors.length) return { ok: false, elf: null, errors };

    // Apply MIPS relocations
    const writeU32 = (outSec, off, val) => {
      outSec.bytes[off] = val & 0xff;
      outSec.bytes[off + 1] = (val >>> 8) & 0xff;
      outSec.bytes[off + 2] = (val >>> 16) & 0xff;
      outSec.bytes[off + 3] = (val >>> 24) & 0xff;
    };
    const readU32 = (outSec, off) => (
      (outSec.bytes[off] | (outSec.bytes[off + 1] << 8) | (outSec.bytes[off + 2] << 16) | (outSec.bytes[off + 3] << 24)) >>> 0
    );

    parsedObjects.forEach((obj) => {
      obj.parsed.relocations.forEach((rel) => {
        const placement = obj.sectionPlacements.get(rel.sectionIndex);
        if (!placement || placement.outSec.isNobits) return;
        const sym = obj.parsed.symbols[rel.symIndex];
        if (!sym) return;
        let symAddr = null;
        if (sym.bind === STB_LOCAL && sym.shndx !== 0) {
          const sp = obj.sectionPlacements.get(sym.shndx);
          if (sp) symAddr = (sp.vaddr + sym.value) >>> 0;
        } else if (globalSymbols.has(sym.name)) {
          symAddr = globalSymbols.get(sym.name).value >>> 0;
        }
        if (symAddr === null) {
          errors.push({ message: `Undefined symbol '${sym.name}' referenced in '${obj.name}'.` });
          return;
        }
        const outSec = placement.outSec;
        const off = placement.offset + rel.offset;
        const P = (placement.vaddr + rel.offset) >>> 0;
        const word = readU32(outSec, off);

        if (rel.type === R_MIPS_32) {
          writeU32(outSec, off, (word + symAddr) >>> 0);
        } else if (rel.type === R_MIPS_26) {
          if (((symAddr & 0xf0000000) >>> 0) !== (((P + 4) & 0xf0000000) >>> 0)) {
            errors.push({
              message: `R_MIPS_26 jump target '${sym.name}' (0x${symAddr.toString(16)}) out of 256MB region from 0x${P.toString(16)}.`
            });
            return;
          }
          const patched = ((word & 0xfc000000) | ((symAddr >>> 2) & 0x03ffffff)) >>> 0;
          writeU32(outSec, off, patched);
        } else if (rel.type === R_MIPS_HI16) {
          const hi = ((symAddr + 0x8000) >>> 16) & 0xffff;
          writeU32(outSec, off, ((word & 0xffff0000) | hi) >>> 0);
        } else if (rel.type === R_MIPS_LO16) {
          const lo = symAddr & 0xffff;
          writeU32(outSec, off, ((word & 0xffff0000) | lo) >>> 0);
        } else if (rel.type === R_MIPS_PC16) {
          const delta = ((symAddr - (P + 4)) | 0) >> 2;
          writeU32(outSec, off, ((word & 0xffff0000) | (delta & 0xffff)) >>> 0);
        }
      });
    });

    if (errors.length) return { ok: false, elf: null, errors };

    const entryName = options.entry || script.entry || "_start";
    let entryPoint = 0;
    if (globalSymbols.has(entryName)) entryPoint = globalSymbols.get(entryName).value >>> 0;
    else if (globalSymbols.has("main")) entryPoint = globalSymbols.get("main").value >>> 0;
    else {
      const firstExec = outputSections.find((s) => (s.flags & SHF_EXECINSTR) !== 0);
      entryPoint = firstExec ? firstExec.vaddr : 0;
    }

    // Build ELF32 ET_EXEC binary with PT_LOAD program headers + .symtab/.strtab
    const phnum = outputSections.length;
    const phoff = 52;
    let fileCursor = phoff + phnum * 32;
    const shstrtab = new StringTable();
    const strtab = new StringTable();

    const phdrs = outputSections.map((s) => {
      if (s.isNobits) {
        return { p_type: PT_LOAD, p_offset: fileCursor, p_vaddr: s.vaddr, p_paddr: s.vaddr, p_filesz: 0, p_memsz: s.size, p_flags: PF_R | ((s.flags & SHF_WRITE) ? PF_W : 0) | ((s.flags & SHF_EXECINSTR) ? PF_X : 0), p_align: 4, sec: s };
      }
      fileCursor = alignUp(fileCursor, 4);
      const offset = fileCursor;
      fileCursor += s.bytes.length;
      return { p_type: PT_LOAD, p_offset: offset, p_vaddr: s.vaddr, p_paddr: s.vaddr, p_filesz: s.bytes.length, p_memsz: s.size, p_flags: PF_R | ((s.flags & SHF_WRITE) ? PF_W : 0) | ((s.flags & SHF_EXECINSTR) ? PF_X : 0), p_align: 4, sec: s };
    });

    // Build merged symbol table
    const symEntries = [{ name: 0, value: 0, size: 0, info: 0, shndx: 0 }];
    globalSymbols.forEach((sym, name) => {
      symEntries.push({
        name: strtab.add(name),
        value: sym.value >>> 0,
        size: 0,
        info: ((sym.bind & 0xf) << 4) | (sym.type & 0xf),
        shndx: 1
      });
    });
    const symData = new Uint8Array(symEntries.length * 16);
    const sView = new DataView(symData.buffer);
    symEntries.forEach((e, i) => {
      sView.setUint32(i * 16, e.name, true);
      sView.setUint32(i * 16 + 4, e.value, true);
      sView.setUint32(i * 16 + 8, e.size, true);
      sView.setUint8(i * 16 + 12, e.info);
      sView.setUint16(i * 16 + 14, e.shndx, true);
    });
    const symtabOff = alignUp(fileCursor, 4);
    fileCursor = symtabOff + symData.length;
    const strBytes = strtab.toUint8Array();
    const strtabOff = fileCursor;
    fileCursor += strBytes.length;

    const shList = phdrs.map((p) => ({
      sh_name: shstrtab.add(p.sec.name),
      sh_type: p.sec.type,
      sh_flags: p.sec.flags,
      sh_addr: p.p_vaddr,
      sh_offset: p.p_offset,
      sh_size: p.sec.size,
      sh_link: 0,
      sh_info: 0,
      sh_addralign: 4,
      sh_entsize: 0
    }));
    const symtabShIdx = shList.length + 1;
    const strtabShIdx = symtabShIdx + 1;
    shList.push({
      sh_name: shstrtab.add(".symtab"),
      sh_type: SHT_SYMTAB, sh_flags: 0, sh_addr: 0,
      sh_offset: symtabOff, sh_size: symData.length,
      sh_link: strtabShIdx, sh_info: 1, sh_addralign: 4, sh_entsize: 16
    });
    shList.push({
      sh_name: shstrtab.add(".strtab"),
      sh_type: SHT_STRTAB, sh_flags: 0, sh_addr: 0,
      sh_offset: strtabOff, sh_size: strBytes.length,
      sh_link: 0, sh_info: 0, sh_addralign: 1, sh_entsize: 0
    });
    const shstrShIdx = shList.length + 1;
    const shstrName = shstrtab.add(".shstrtab");
    const shstrBytes = shstrtab.toUint8Array();
    const shstrOff = fileCursor;
    fileCursor += shstrBytes.length;
    shList.push({
      sh_name: shstrName,
      sh_type: SHT_STRTAB, sh_flags: 0, sh_addr: 0,
      sh_offset: shstrOff, sh_size: shstrBytes.length,
      sh_link: 0, sh_info: 0, sh_addralign: 1, sh_entsize: 0
    });

    const shoff = alignUp(fileCursor, 4);
    const totalBytes = shoff + (shList.length + 1) * 40;
    const out = new Uint8Array(totalBytes);
    const view = new DataView(out.buffer);

    out.set(ELF_MAGIC, 0);
    out[4] = ELFCLASS32;
    out[5] = ELFDATA2LSB;
    out[6] = EV_CURRENT;
    view.setUint16(16, ET_EXEC, true);
    view.setUint16(18, EM_MIPS, true);
    view.setUint32(20, EV_CURRENT, true);
    view.setUint32(24, entryPoint, true);
    view.setUint32(28, phoff, true);
    view.setUint32(32, shoff, true);
    view.setUint16(40, 52, true);
    view.setUint16(42, 32, true);
    view.setUint16(44, phdrs.length, true);
    view.setUint16(46, 40, true);
    view.setUint16(48, shList.length + 1, true);
    view.setUint16(50, shstrShIdx, true);

    phdrs.forEach((p, idx) => {
      if (!p.sec.isNobits && p.sec.bytes.length) out.set(p.sec.bytes, p.p_offset);
      const off = phoff + idx * 32;
      view.setUint32(off, p.p_type, true);
      view.setUint32(off + 4, p.p_offset, true);
      view.setUint32(off + 8, p.p_vaddr, true);
      view.setUint32(off + 12, p.p_paddr, true);
      view.setUint32(off + 16, p.p_filesz, true);
      view.setUint32(off + 20, p.p_memsz, true);
      view.setUint32(off + 24, p.p_flags, true);
      view.setUint32(off + 28, p.p_align, true);
    });
    out.set(symData, symtabOff);
    out.set(strBytes, strtabOff);
    out.set(shstrBytes, shstrOff);
    shList.forEach((s, idx) => {
      const off = shoff + (idx + 1) * 40;
      view.setUint32(off, s.sh_name, true);
      view.setUint32(off + 4, s.sh_type, true);
      view.setUint32(off + 8, s.sh_flags, true);
      view.setUint32(off + 12, s.sh_addr, true);
      view.setUint32(off + 16, s.sh_offset, true);
      view.setUint32(off + 20, s.sh_size, true);
      view.setUint32(off + 24, s.sh_link, true);
      view.setUint32(off + 28, s.sh_info, true);
      view.setUint32(off + 32, s.sh_addralign, true);
      view.setUint32(off + 36, s.sh_entsize, true);
    });

    const symbolObj = {};
    globalSymbols.forEach((v, k) => { symbolObj[k] = v.value >>> 0; });
    return {
      ok: true,
      elf: out,
      entryPoint,
      sections: outputSections.map((s) => ({ name: s.name, vaddr: s.vaddr, size: s.size, flags: s.flags })),
      symbols: symbolObj,
      errors: []
    };
  }

  // ---- Kconfig Parser ----
  function evalKconfigDep(expr, values) {
    let s = String(expr ?? "").trim();
    if (!s) return true;
    s = s.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => {
      if (name === "true" || name === "false") return name;
      const key = name.startsWith("CONFIG_") ? name.slice(7) : name;
      return values.get(key) === "y" || values.get(key) === true ? "true" : "false";
    });
    if (!/^[truefalse\s!&|()]+$/.test(s)) return false;
    try {
      return Boolean(Function(`"use strict"; return (${s});`)());
    } catch {
      return false;
    }
  }

  function parseKconfig(kconfigText, dotConfigText = "") {
    const entries = new Map();
    let cur = null;
    String(kconfigText ?? "").split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      if (!line || line.startsWith("#")) return;
      const cm = /^config\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
      if (cm) {
        cur = { name: cm[1], type: "bool", defaultVal: undefined, dependsOn: "", selects: [] };
        entries.set(cur.name, cur);
        return;
      }
      if (!cur) return;
      const tm = /^(bool|tristate|int|hex|string)\b/.exec(line);
      if (tm) { cur.type = tm[1]; return; }
      const dm = /^default\s+(.+)$/.exec(line);
      if (dm) { cur.defaultVal = dm[1].trim(); return; }
      const dep = /^depends\s+on\s+(.+)$/.exec(line);
      if (dep) { cur.dependsOn = dep[1].trim(); return; }
      const sel = /^select\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
      if (sel) { cur.selects.push(sel[1]); }
    });

    const values = new Map();
    // Apply defaults first
    entries.forEach((e) => {
      if (e.defaultVal !== undefined) {
        values.set(e.name, e.defaultVal.replace(/^"|"$/g, ""));
      } else {
        values.set(e.name, e.type === "bool" || e.type === "tristate" ? "n" : (e.type === "string" ? "" : "0"));
      }
    });

    // Apply .config overrides
    String(dotConfigText ?? "").split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      const unset = /^#\s*CONFIG_([A-Za-z0-9_]+)\s+is not set$/.exec(line);
      if (unset) { values.set(unset[1], "n"); return; }
      const set = /^CONFIG_([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (set) values.set(set[1], set[2].trim().replace(/^"|"$/g, ""));
    });

    // Propagate selects and enforce depends on until fixed point
    const maxPasses = Math.max(4, entries.size + 2);
    for (let pass = 0; pass < maxPasses; pass += 1) {
      let changed = false;
      entries.forEach((e) => {
        if ((e.type === "bool" || e.type === "tristate") && values.get(e.name) === "y") {
          e.selects.forEach((target) => {
            if (values.get(target) !== "y") {
              values.set(target, "y");
              changed = true;
            }
          });
        }
      });
      entries.forEach((e) => {
        if (e.dependsOn && !evalKconfigDep(e.dependsOn, values)) {
          if ((e.type === "bool" || e.type === "tristate") && values.get(e.name) !== "n") {
            values.set(e.name, "n");
            changed = true;
          }
        }
      });
      if (!changed) break;
    }

    const config = {};
    const headerLines = ["/* Generated by webMARS Kconfig */"];
    values.forEach((val, name) => {
      const full = `CONFIG_${name}`;
      config[full] = val;
      const entry = entries.get(name);
      if (entry?.type === "bool" || entry?.type === "tristate" || val === "y" || val === "n") {
        if (val === "y") headerLines.push(`#define ${full} 1`);
      } else if (entry?.type === "string") {
        headerLines.push(`#define ${full} ${JSON.stringify(String(val))}`);
      } else {
        headerLines.push(`#define ${full} ${val}`);
      }
    });

    return { config, autoconfHeader: headerLines.join("\n") + "\n" };
  }

  // ---- Makefile Parser ----
  function expandMakeVars(text, vars) {
    let out = String(text ?? "");
    for (let i = 0; i < 6; i += 1) {
      const next = out.replace(/\$\(([^)]+)\)|\$\{([^}]+)\}/g, (_, a, b) => {
        const key = (a || b || "").trim();
        return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : "";
      });
      if (next === out) break;
      out = next;
    }
    return out;
  }

  function parseMakefile(makefileText, initialVars = {}) {
    const vars = { ...initialVars };
    const condStack = [];
    const active = () => condStack.every(Boolean);

    String(makefileText ?? "").split(/\r?\n/).forEach((raw) => {
      let stripped = "";
      let q = "";
      let esc = false;
      for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i];
        if (q) {
          stripped += ch;
          if (esc) esc = false;
          else if (ch === "\\") esc = true;
          else if (ch === q) q = "";
        } else if (ch === "\"" || ch === "'") {
          q = ch;
          stripped += ch;
        } else if (ch === "#") {
          break;
        } else {
          stripped += ch;
        }
      }
      const line = stripped.trim();
      if (!line) return;
      const ifeq = /^ifeq\s*\(([^,]*),\s*([^)]*)\)$/.exec(line);
      if (ifeq) {
        condStack.push(active() && expandMakeVars(ifeq[1].trim(), vars) === expandMakeVars(ifeq[2].trim(), vars));
        return;
      }
      const ifneq = /^ifneq\s*\(([^,]*),\s*([^)]*)\)$/.exec(line);
      if (ifneq) {
        condStack.push(active() && expandMakeVars(ifneq[1].trim(), vars) !== expandMakeVars(ifneq[2].trim(), vars));
        return;
      }
      const ifdef = /^ifdef\s+([A-Za-z0-9_]+)$/.exec(line);
      if (ifdef) { condStack.push(active() && Boolean(vars[ifdef[1]])); return; }
      const ifndef = /^ifndef\s+([A-Za-z0-9_]+)$/.exec(line);
      if (ifndef) { condStack.push(active() && !vars[ifndef[1]]); return; }
      if (line === "else") {
        if (condStack.length) condStack[condStack.length - 1] = !condStack[condStack.length - 1];
        return;
      }
      if (line === "endif") { condStack.pop(); return; }
      if (!active()) return;

      const assign = /^([A-Za-z0-9_.-]+(?:\$\([^)]+\))?)\s*(\+=|:=|\?=|=)\s*(.*)$/.exec(line);
      if (!assign) return;
      const key = expandMakeVars(assign[1].trim(), vars);
      const op = assign[2];
      const rhs = expandMakeVars(assign[3].trim(), vars);
      if (op === "+=") vars[key] = vars[key] ? `${vars[key]} ${rhs}`.trim() : rhs;
      else if (op === "?=") { if (!(key in vars)) vars[key] = rhs; }
      else vars[key] = rhs;
    });

    const objs = String(vars["obj-y"] || "").split(/\s+/).filter(Boolean);
    const cflags = String(vars.CFLAGS || "").split(/\s+/).filter(Boolean);
    const defines = {};
    const includeDirs = [];
    cflags.forEach((flag) => {
      if (flag.startsWith("-D")) {
        const body = flag.slice(2);
        const eq = body.indexOf("=");
        if (eq >= 0) defines[body.slice(0, eq)] = body.slice(eq + 1);
        else defines[body] = "1";
      } else if (flag.startsWith("-I") && flag.length > 2) {
        includeDirs.push(flag.slice(2));
      }
    });

    return {
      vars,
      objects: objs,
      cflags,
      defines,
      includeDirs,
      ldscript: vars.LDSCRIPT || "",
      entry: vars.ENTRY || "",
      target: vars.TARGET || "kernel.elf"
    };
  }

  // ---- Project Build Pipeline (Kconfig + Makefile + Mini-C + ELF Linker) ----
  function buildProject(virtualFiles, options = {}) {
    const rawFiles = new Map();
    let makefileDir = null;
    Object.entries(virtualFiles || {}).forEach(([k, v]) => {
      const normalized = String(k).replace(/\\/g, "/").replace(/^\.\//, "");
      if (!normalized) return;
      rawFiles.set(normalized, String(v ?? ""));
      const parts = normalized.split("/");
      if (parts[parts.length - 1] === "Makefile" && makefileDir === null) {
        makefileDir = parts.slice(0, -1).join("/");
      }
    });
    const files = new Map();
    if (!rawFiles.has("Makefile") && makefileDir) {
      const prefix = `${makefileDir}/`;
      rawFiles.forEach((v, k) => {
        files.set(k.startsWith(prefix) ? k.slice(prefix.length) : k, v);
      });
    } else {
      rawFiles.forEach((v, k) => files.set(k, v));
    }

    let kconfigResult = { config: {}, autoconfHeader: "" };
    if (files.has("Kconfig") || files.has(".config") || files.has("defconfig")) {
      const configOverride = files.get(".config") ?? files.get("defconfig") ?? "";
      kconfigResult = parseKconfig(files.get("Kconfig") || "", configOverride);
      files.set("autoconf.h", kconfigResult.autoconfHeader);
      files.set("include/autoconf.h", kconfigResult.autoconfHeader);
    }

    const makefile = parseMakefile(files.get("Makefile") || "", kconfigResult.config);
    const compiler = registry.miniCCompiler;
    const errors = [];
    const builtObjects = [];

    const normalizeRelPath = (p) => {
      const parts = String(p ?? "").replace(/\\/g, "/").split("/");
      const out = [];
      for (const part of parts) {
        if (!part || part === ".") continue;
        if (part === "..") {
          if (out.length === 0) return "";
          out.pop();
        } else {
          out.push(part);
        }
      }
      return out.join("/");
    };

    const includeResolver = (req) => {
      const target = normalizeRelPath(req?.relativeTarget ?? req?.target ?? req ?? "");
      if (!target) return null;
      if (files.has(target)) return { sourceName: target, source: files.get(target) };
      for (const dir of makefile.includeDirs) {
        const candidate = normalizeRelPath(`${dir}/${target}`);
        if (candidate && files.has(candidate)) return { sourceName: candidate, source: files.get(candidate) };
      }
      return null;
    };

    const defineLines = Object.entries(makefile.defines).map(([k, v]) => `#define ${k} ${v}`);
    const definePrefix = defineLines.join("\n");
    const defineLineOffset = defineLines.length;

    for (const objName of makefile.objects) {
      const base = objName.replace(/\.o$/, "");
      const cPath = files.has(`${base}.c`) ? `${base}.c` : null;
      const sPath = files.has(`${base}.s`) ? `${base}.s` : (files.has(`${base}.asm`) ? `${base}.asm` : null);
      if (cPath) {
        if (!compiler?.compile) {
          errors.push({ file: cPath, message: "Mini-C compiler module is not loaded." });
          continue;
        }
        const rawSrc = files.get(cPath);
        const src = definePrefix ? `${definePrefix}\n${rawSrc}` : rawSrc;
        const compiled = compiler.compile(src, {
          sourceName: cPath,
          subset: options.subset || "C99",
          objectUnit: true,
          includeResolver
        });
        if (!compiled.ok) {
          const adjusted = Array.isArray(compiled.errors)
            ? compiled.errors.map((err) => (
                err && typeof err === "object" && Number.isFinite(err.line)
                  ? { ...err, line: Math.max(1, err.line - defineLineOffset) }
                  : err
              ))
            : compiled.errors;
          errors.push({ file: cPath, message: `Mini-C compile failed`, errors: adjusted });
          continue;
        }
        const assembled = assembleToElfObject(compiled.asm, { sourceName: objName });
        if (!assembled.ok) {
          errors.push({ file: cPath, message: "ELF object assembly failed", errors: assembled.errors });
          continue;
        }
        builtObjects.push({ name: objName, elf: assembled.elf });
      } else if (sPath) {
        const assembled = assembleToElfObject(files.get(sPath), { sourceName: objName });
        if (!assembled.ok) {
          errors.push({ file: sPath, message: "ELF object assembly failed", errors: assembled.errors });
          continue;
        }
        builtObjects.push({ name: objName, elf: assembled.elf });
      } else {
        errors.push({ file: objName, message: `No source file found for object '${objName}'.` });
      }
    }

    if (errors.length) {
      return { ok: false, elf: null, objects: builtObjects, config: kconfigResult.config, autoconfHeader: kconfigResult.autoconfHeader, errors };
    }

    const ldText = (makefile.ldscript && files.has(makefile.ldscript))
      ? files.get(makefile.ldscript)
      : (files.get("kernel.ld") || DEFAULT_LINKER_SCRIPT);

    const linked = linkElfObjects(builtObjects, ldText, { entry: makefile.entry || undefined });
    return {
      ...linked,
      target: makefile.target,
      objects: builtObjects,
      config: kconfigResult.config,
      autoconfHeader: kconfigResult.autoconfHeader
    };
  }

  registry.toolchainBuild = Object.freeze({
    ELF_MAGIC, ET_REL, ET_EXEC, EM_MIPS,
    PT_LOAD, PF_X, PF_W, PF_R,
    STB_LOCAL, STB_GLOBAL, STB_WEAK,
    R_MIPS_NONE, R_MIPS_32, R_MIPS_26, R_MIPS_HI16, R_MIPS_LO16, R_MIPS_PC16,
    parseElf32,
    assembleToElfObject,
    parseLinkerScript,
    linkElfObjects,
    parseKconfig,
    parseMakefile,
    buildProject
  });
})(typeof window !== "undefined" ? window : globalThis);
