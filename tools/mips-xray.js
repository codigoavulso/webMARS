(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-mips-xray-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .xray-tool { display:flex; flex-direction:column; gap:6px; height:100%; box-sizing:border-box; padding:8px; font:12px "Segoe UI", Tahoma, sans-serif; color:var(--text); }
      .xray-toolbar { display:flex; flex-wrap:wrap; gap:5px 7px; align-items:center; padding:4px 7px; border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); }
      .xray-toolbar .tool-btn[data-xray="connect"].is-primary { background:var(--accent); border-color:var(--accent-strong); color:var(--text-on-accent,#fff); font-weight:700; }
      .xray-toolbar .xray-sep { width:1px; height:18px; background:var(--line); margin:0 1px; }
      .xray-mode-seg { display:inline-flex; flex:0 0 auto; border:1px solid var(--line); border-radius:4px; overflow:hidden; background:var(--surface); }
      .xray-mode-btn { flex:0 0 auto; border:0; background:transparent; padding:3px 8px; min-height:24px; min-width:24px; font:600 11px "Segoe UI", Tahoma, sans-serif; color:var(--text-muted); cursor:pointer; white-space:nowrap; }
      .xray-mode-btn[aria-pressed="true"] { background:var(--accent); color:var(--text-on-accent,#fff); }
      .xray-opt { display:inline-flex; flex:0 0 auto; align-items:center; gap:4px; min-height:24px; font-size:11px; font-weight:600; color:var(--text-muted); cursor:pointer; user-select:none; white-space:nowrap; }
      .xray-opt input { margin:0; flex:0 0 auto; }
      .xray-spacer { flex:1 1 auto; }
      .xray-cycle-pill { font:700 11px Consolas, monospace; padding:2px 8px; border:1px solid var(--line); border-radius:3px; background:var(--surface); color:var(--accent-strong); white-space:nowrap; }
      .xray-stage-strip { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:4px; }
      .xray-stage-pill { display:flex; align-items:center; justify-content:space-between; gap:5px; padding:3px 7px; border:1px solid var(--line); border-radius:3px; background:var(--surface-raised); font:10.5px Consolas, monospace; color:var(--text-muted); overflow:hidden; white-space:nowrap; }
      .xray-stage-pill b { font-weight:700; flex:0 0 auto; }
      .xray-stage-pill span { overflow:hidden; text-overflow:ellipsis; text-align:end; }
      .xray-stage-pill[data-active="true"] { color:var(--text); border-color:var(--accent-strong); background:color-mix(in srgb, var(--accent) 12%, var(--surface-raised)); }
      .xray-stage-pill[data-stage="IF"][data-active="true"] { border-inline-start:3px solid #e53935; }
      .xray-stage-pill[data-stage="ID"][data-active="true"] { border-inline-start:3px solid #d97706; }
      .xray-stage-pill[data-stage="EX"][data-active="true"] { border-inline-start:3px solid #1e88e5; }
      .xray-stage-pill[data-stage="MEM"][data-active="true"] { border-inline-start:3px solid #16a34a; }
      .xray-stage-pill[data-stage="WB"][data-active="true"] { border-inline-start:3px solid #8e24aa; }
      .xray-stage-pill[data-hazard="true"] { border-color:#ef4444 !important; background:color-mix(in srgb, #ef4444 16%, var(--surface-raised)) !important; }
      .xray-main { display:grid; grid-template-columns:minmax(0, 1fr) 316px; gap:8px; min-height:0; flex:1; }
      .xray-image-wrap { border:1px solid var(--line); border-radius:4px; background:var(--surface); overflow:auto; display:flex; align-items:center; justify-content:center; padding:6px; position:relative; }
      .xray-svg { display:block; width:100%; height:auto; max-width:1120px; transform-origin:top left; }
      .xray-svg .xr-block rect, .xray-svg .xr-block polygon, .xray-svg .xr-block ellipse, .xray-svg .xr-block path.xr-shape { fill:var(--surface-raised); stroke:var(--line-strong, #64748b); stroke-width:1.35; }
      .xray-svg .xr-block[data-active="true"] rect, .xray-svg .xr-block[data-active="true"] polygon, .xray-svg .xr-block[data-active="true"] ellipse, .xray-svg .xr-block[data-active="true"] path.xr-shape { stroke:#1e88e5; stroke-width:2.3; fill:color-mix(in srgb, #1e88e5 11%, var(--surface-raised)); }
      .xray-svg .xr-block[data-kind="control"][data-active="true"] rect, .xray-svg .xr-block[data-kind="control"][data-active="true"] ellipse { stroke:#e53935; fill:color-mix(in srgb, #e53935 11%, var(--surface-raised)); }
      .xray-svg .xr-block[data-kind="alert"][data-active="true"] rect { stroke:#ef4444; fill:color-mix(in srgb, #ef4444 18%, var(--surface-raised)); }
      .xray-svg .xr-block[data-kind="fwd"][data-active="true"] rect { stroke:#16a34a; fill:color-mix(in srgb, #16a34a 16%, var(--surface-raised)); }
      .xray-svg .xr-block[data-pinned="true"] rect, .xray-svg .xr-block[data-pinned="true"] polygon, .xray-svg .xr-block[data-pinned="true"] ellipse { stroke:#9333ea !important; stroke-width:2.8 !important; }
      .xray-svg .xr-block { cursor:pointer; }
      .xray-svg .xr-label { fill:var(--text); font:700 9.5px "Segoe UI", Tahoma, sans-serif; text-anchor:middle; pointer-events:none; }
      .xray-svg .xr-sub { fill:var(--text-muted); font:8.5px Consolas, monospace; text-anchor:middle; pointer-events:none; }
      .xray-svg .xr-preg-rect { stroke:rgba(0,0,0,0.35); stroke-width:1.2; }
      .xray-svg .xr-preg-sec { fill:rgba(255,255,255,0.22); stroke:rgba(255,255,255,0.45); stroke-width:0.8; }
      .xray-svg .xr-preg-sec-txt { fill:#fff; font:700 7.2px Consolas, monospace; text-anchor:middle; pointer-events:none; }
      .xray-svg .xr-preg-val { fill:#fff; font:700 8.5px Consolas, monospace; text-anchor:middle; writing-mode:vertical-rl; pointer-events:none; }
      .xray-svg .xr-data polyline, .xray-svg .xr-data line { fill:none; stroke:var(--line-strong, #64748b); stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; opacity:0.35; cursor:help; }
      .xray-svg .xr-data [data-active="true"] { stroke:#1e88e5; stroke-width:2.5; opacity:1; }
      .xray-svg .xr-data [data-fwd="true"] { stroke:#16a34a; stroke-width:2.6; opacity:1; }
      .xray-svg .xr-data [data-hit] { stroke:transparent; stroke-width:9; opacity:0; cursor:help; fill:none; pointer-events:stroke; }
      .xray-svg .xr-ctrl polyline, .xray-svg .xr-ctrl line { fill:none; stroke:#e53935; stroke-width:1.1; stroke-dasharray:4 3; opacity:0.18; }
      .xray-svg .xr-ctrl polyline[data-active="true"], .xray-svg .xr-ctrl line[data-active="true"] { stroke:#e53935; stroke-width:2; stroke-dasharray:none; opacity:0.95; }
      .xray-svg .xr-sig-text { fill:var(--text-muted); font:9px Consolas, monospace; pointer-events:none; stroke:none; }
      .xray-svg .xr-sig-text[data-active="true"] { fill:#dc2626; font-weight:700; stroke:none; }
      :root[data-theme-tone="dark"] .xray-svg .xr-sig-text[data-active="true"] { fill:#fca5a5; }
      .xray-svg .xr-val-pill rect { fill:var(--surface); stroke:#1e88e5; stroke-width:1; opacity:0.96; }
      .xray-svg .xr-val-pill text { fill:#1d4ed8; font:700 8px Consolas, monospace; text-anchor:middle; pointer-events:none; stroke:none; }
      :root[data-theme-tone="dark"] .xray-svg .xr-val-pill text { fill:#93c5fd; }
      .xray-svg .xr-val-pill[data-kind="wb"] rect { stroke:#16a34a; }
      .xray-svg .xr-val-pill[data-kind="wb"] text { fill:#15803d; }
      :root[data-theme-tone="dark"] .xray-svg .xr-val-pill[data-kind="wb"] text { fill:#86efac; }
      .xray-svg .xr-val-pill[data-kind="ctrl"] rect { stroke:#e53935; }
      .xray-svg .xr-val-pill[data-kind="ctrl"] text { fill:#dc2626; }
      :root[data-theme-tone="dark"] .xray-svg .xr-val-pill[data-kind="ctrl"] text { fill:#fca5a5; }
      .xray-svg .xr-val-pill[hidden], .xray-svg .xr-hidden { display:none; }
      .xray-svg .xr-stage-hd { fill:var(--accent-strong); font:700 11.5px "Segoe UI", Tahoma, sans-serif; }
      .xray-svg .xr-flow-overlay { fill:none; stroke:#93c5fd; stroke-width:2.2; stroke-dasharray:4 10; stroke-linecap:round; pointer-events:none; opacity:0; }
      .xray-svg .xr-flow-overlay[data-active="true"] { opacity:0.92; }
      @keyframes xrDashFlow { from { stroke-dashoffset: 28; } to { stroke-dashoffset: 0; } }
      @media (prefers-reduced-motion: no-preference) {
        .xray-svg polyline, .xray-svg line, .xray-svg rect, .xray-svg polygon { transition:stroke 110ms linear, opacity 110ms linear, fill 110ms linear; }
        .xray-svg .xr-flow-overlay[data-active="true"] { animation: xrDashFlow 0.9s linear infinite; }
      }
      .xray-side { border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); display:flex; flex-direction:column; min-height:0; overflow:hidden; }
      .xray-tabs { display:grid; grid-template-columns:repeat(3, 1fr); border-bottom:1px solid var(--line); background:var(--table-head); }
      .xray-tab { border:0; border-inline-end:1px solid var(--line); background:transparent; padding:5px 4px; font:600 11px "Segoe UI", Tahoma, sans-serif; color:var(--text-muted); cursor:pointer; }
      .xray-tab:last-child { border-inline-end:0; }
      .xray-tab[aria-selected="true"] { background:var(--surface-raised); color:var(--accent-strong); box-shadow:inset 0 -2px 0 var(--accent-strong); }
      .xray-pane { flex:1 1 auto; min-height:0; overflow:auto; padding:8px; display:flex; flex-direction:column; gap:7px; }
      .xray-pane[hidden] { display:none; }
      .xray-hero { padding:6px 8px; border:1px solid var(--line); border-radius:4px; background:var(--surface); display:flex; flex-direction:column; gap:3px; }
      .xray-hero-top { display:flex; align-items:center; justify-content:space-between; gap:6px; }
      .xray-hero code { font:700 12.5px Consolas, monospace; color:var(--text); }
      .xray-badge { font:700 9.5px Consolas, monospace; padding:1px 5px; border-radius:3px; background:color-mix(in srgb, var(--accent) 16%, var(--surface)); color:var(--accent-strong); border:1px solid var(--line); }
      .xray-hero-sub { font:10.5px Consolas, monospace; color:var(--text-muted); }
      .xray-kv { display:grid; grid-template-columns:auto minmax(0, 1fr); gap:2px 8px; font:10.5px/1.4 Consolas, monospace; }
      .xray-kv dt { color:var(--text-muted); }
      .xray-kv dd { margin:0; color:var(--text); font-weight:600; word-break:break-word; }
      .xray-bits { display:flex; gap:2px; font:9.5px Consolas, monospace; text-align:center; }
      .xray-bits div { padding:3px 2px; border-radius:2px; border:1px solid var(--line); background:var(--surface); min-width:0; overflow:hidden; }
      .xray-bits b { display:block; font-size:8.5px; color:var(--text-muted); font-weight:700; }
      .xray-bits .bf-op { border-top:2px solid #e53935; flex:6; }
      .xray-bits .bf-rs { border-top:2px solid #29b6f6; flex:5; }
      .xray-bits .bf-rt { border-top:2px solid #16a34a; flex:5; }
      .xray-bits .bf-rd { border-top:2px solid #9333ea; flex:5; }
      .xray-bits .bf-sh { border-top:2px solid #d97706; flex:5; }
      .xray-bits .bf-fn { border-top:2px solid #ec4899; flex:6; }
      .xray-bits .bf-imm { border-top:2px solid #d97706; flex:16; }
      .xray-bits .bf-tgt { border-top:2px solid #9333ea; flex:26; }
      .xray-alu-card { padding:6px 8px; border:1px solid var(--line); border-left:3px solid #1e88e5; border-radius:3px; background:var(--surface); font:10.5px/1.45 Consolas, monospace; }
      .xray-sig-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:3px; }
      .xray-sig { display:flex; align-items:center; justify-content:space-between; padding:2px 6px; border:1px solid var(--line); border-radius:3px; background:var(--surface); font:10px Consolas, monospace; color:var(--text-muted); }
      .xray-sig b { font-weight:700; }
      .xray-sig[data-on="true"] { border-color:#e53935; background:color-mix(in srgb, #e53935 12%, var(--surface)); color:var(--text); }
      .xray-sig[data-on="true"] b { color:#dc2626; }
      :root[data-theme-tone="dark"] .xray-sig[data-on="true"] b { color:#fca5a5; }
      .xray-list { display:flex; flex-direction:column; gap:3px; font:10.5px Consolas, monospace; }
      .xray-list-row { display:flex; justify-content:space-between; gap:6px; padding:3px 6px; border:1px solid var(--line); border-radius:3px; background:var(--surface); }
      .xray-list-row small { color:var(--text-muted); display:block; font-size:9.5px; }
      .xray-flow-step { display:grid; grid-template-columns:34px minmax(0, 1fr); gap:6px; padding:3px 6px; border:1px solid var(--line); border-radius:3px; background:var(--surface); font:10.5px/1.35 Consolas, monospace; }
      .xray-flow-step b { color:var(--accent-strong); }
      .xray-empty { color:var(--text-muted); font-size:11px; font-style:italic; }
      .xray-side-title { font:700 9.5px "Segoe UI", Tahoma, sans-serif; text-transform:uppercase; letter-spacing:0.05em; color:var(--text-muted); margin:2px 0 0; }
      .xray-pin { border-top:1px solid var(--line); padding:6px 8px; background:color-mix(in srgb, #9333ea 8%, var(--surface-raised)); font:10.5px/1.4 Consolas, monospace; }
      .xray-pin[hidden] { display:none; }
      .xray-pin-head { display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px; font-family:"Segoe UI", Tahoma, sans-serif; }
      .xray-pin-head button { border:0; background:transparent; color:var(--text-muted); font-weight:700; cursor:pointer; padding:0 4px; }
      .xray-footer { margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:4px; border-top:1px solid var(--line); }
      .xray-footer .ctrl { flex:1; text-align:center; font-size:11px; font-weight:600; color:var(--text-muted); }
      .xray-footer .tool-btn { min-width:96px; }
      .xray-tooltip { position:fixed; z-index:9999; pointer-events:none; max-width:320px; padding:7px 9px; border:1px solid var(--line); border-radius:5px; background:var(--surface-raised); color:var(--text); box-shadow:0 8px 22px rgba(0,0,0,0.24); font:11.5px/1.38 "Segoe UI", Tahoma, sans-serif; }
      .xray-tooltip[hidden] { display:none; }
      .xray-tip-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:3px; }
      .xray-tip-tag { font:700 9.5px Consolas, monospace; padding:1px 5px; border-radius:3px; background:var(--surface); border:1px solid var(--line); color:var(--text-muted); white-space:nowrap; }
      .xray-tip-meta { margin-top:5px; padding-top:4px; border-top:1px solid var(--line); font:10.5px/1.42 Consolas, monospace; white-space:pre-line; }

      .desktop-stacked .xray-tool { gap:5px; padding:6px; overflow:auto; }
      .desktop-stacked .xray-toolbar { gap:4px; flex-wrap:wrap; overflow-x:visible; }
      .desktop-stacked .xray-toolbar .xray-sep,
      .desktop-stacked .xray-toolbar .xray-spacer { display:none; }
      .desktop-stacked .xray-toolbar .tool-btn { min-width:max-content; flex:0 0 auto; min-height:28px; }
      .desktop-stacked .xray-mode-seg { flex:0 0 auto; max-width:100%; }
      .desktop-stacked .xray-mode-btn { flex:0 0 auto; min-width:max-content; min-height:28px; padding:4px 8px; white-space:nowrap; }
      .desktop-stacked .xray-opt { flex:0 0 auto; min-height:28px; padding:0 4px; max-width:100%; white-space:normal; }
      .desktop-stacked .xray-opt input { flex:0 0 auto; width:16px; height:16px; min-width:16px; }
      .desktop-stacked .xray-tab { min-height:28px; }
      .desktop-stacked .xray-main { display:grid; grid-template-columns:minmax(0, 1fr); grid-template-rows:auto minmax(160px, 1fr); gap:6px; }
      .desktop-stacked .xray-side { order:1; max-height:200px; }
      .desktop-stacked .xray-image-wrap { order:2; width:100%; min-height:160px; }
      .desktop-stacked .xray-footer { gap:5px; flex-wrap:wrap; overflow-x:visible; }
      .desktop-stacked .xray-footer .ctrl { display:none; }
      .desktop-stacked .xray-footer .tool-btn { min-width:max-content; flex:1 0 auto; }
    `;
    document.head.appendChild(style);
  }

  const REG_NAMES = [
    "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
    "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
    "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
    "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra"
  ];
  const BRANCH_OPS = new Set(["beq", "bne", "blez", "bgtz", "bltz", "bgez", "beql", "bnel", "blezl", "bgtzl", "bltzl", "bgezl", "bc1f", "bc1t"]);
  const JUMP_OPS = new Set(["j", "jal", "jr", "jalr"]);
  const LOAD_OPS = new Set(["lb", "lbu", "lh", "lhu", "lw", "lwl", "lwr", "ll", "lwc1", "ldc1"]);
  const STORE_OPS = new Set(["sb", "sh", "sw", "swl", "swr", "sc", "swc1", "sdc1"]);
  const R_ALU_OPS = new Set(["add", "addu", "sub", "subu", "and", "or", "xor", "nor", "slt", "sltu", "sll", "srl", "sra", "sllv", "srlv", "srav", "mul", "mult", "multu", "div", "divu"]);
  const I_ALU_OPS = new Set(["addi", "addiu", "andi", "ori", "xori", "slti", "sltiu", "lui"]);
  const ZERO_EXT_OPS = new Set(["andi", "ori", "xori"]);

  function toHex32(value) {
    return `0x${(Number(value) >>> 0).toString(16).padStart(8, "0")}`;
  }

  function toHexShort(value) {
    const v = Number(value) >>> 0;
    if (v <= 0xffff) return `0x${v.toString(16)}`;
    return `0x${v.toString(16).padStart(8, "0")}`;
  }

  function regName(idx) {
    return REG_NAMES[idx] || `$${idx}`;
  }

  function parseTokens(statement) {
    if (!statement) return [];
    const cleaned = String(statement).split("#")[0].trim();
    if (!cleaned) return [];
    return cleaned.split(/[\s,]+/).filter(Boolean);
  }

  function classify(op) {
    if (!op) return "OTHER";
    if (LOAD_OPS.has(op)) return "LOAD";
    if (STORE_OPS.has(op)) return "STORE";
    if (BRANCH_OPS.has(op)) return "BRANCH";
    if (JUMP_OPS.has(op)) return "JUMP";
    if (op === "syscall") return "SYSCALL";
    if (R_ALU_OPS.has(op)) return "R-TYPE";
    if (I_ALU_OPS.has(op)) return "I-TYPE";
    return "ALU/OTHER";
  }

  function computeSignals(opcode) {
    const op = String(opcode || "").toLowerCase();
    const isLoad = LOAD_OPS.has(op);
    const isStore = STORE_OPS.has(op);
    const isBranch = BRANCH_OPS.has(op);
    const isJump = JUMP_OPS.has(op);
    const isR = R_ALU_OPS.has(op);
    const isI = I_ALU_OPS.has(op);
    const isSyscall = op === "syscall";
    return {
      RegDst: isR ? 1 : 0,
      ALUSrc: (isLoad || isStore || isI) ? 1 : 0,
      MemToReg: isLoad ? 1 : 0,
      RegWrite: (isLoad || isR || isI || op === "jal" || op === "jalr") ? 1 : 0,
      MemRead: isLoad ? 1 : 0,
      MemWrite: isStore ? 1 : 0,
      Branch: isBranch ? 1 : 0,
      Jump: isJump ? 1 : 0,
      ALUOp: isR ? "10" : (isBranch ? "01" : (isSyscall ? "--" : "00"))
    };
  }

  function aluControlInfo(opcode) {
    const op = String(opcode || "").toLowerCase();
    if (op === "and" || op === "andi") return { code: "0000", name: "AND" };
    if (op === "or" || op === "ori") return { code: "0001", name: "OR" };
    if (op === "xor" || op === "xori") return { code: "0011", name: "XOR" };
    if (op === "nor") return { code: "1100", name: "NOR" };
    if (op === "sub" || op === "subu" || BRANCH_OPS.has(op)) return { code: "0110", name: "SUB" };
    if (op === "slt" || op === "sltu" || op === "slti" || op === "sltiu") return { code: "0111", name: "SLT" };
    if (op === "sll" || op === "sllv") return { code: "1000", name: "SLL" };
    if (op === "srl" || op === "srlv") return { code: "1001", name: "SRL" };
    if (op === "sra" || op === "srav") return { code: "1010", name: "SRA" };
    if (op === "lui") return { code: "1011", name: "LUI" };
    if (op === "mul" || op === "mult" || op === "multu") return { code: "1101", name: "MUL" };
    if (op === "div" || op === "divu") return { code: "1110", name: "DIV" };
    return { code: "0010", name: "ADD" };
  }

  function decodeInstruction(event, regsBefore) {
    if (!event) return null;
    const statement = String(event.executedInstruction || "");
    const tokens = Array.isArray(event.instructionTokens) && event.instructionTokens.length
      ? event.instructionTokens
      : parseTokens(statement);
    const opcode = String(event.opcode || tokens[0] || "").toLowerCase();
    const cat = classify(opcode);
    const sigs = computeSignals(opcode);
    const aluCtrl = aluControlInfo(opcode);
    const pc = (event.executedAddress >>> 0);
    const pc4 = (pc + 4) >>> 0;
    const pcAfter = (event.pcAfter >>> 0);
    const word = Number.isFinite(event.machineWord) ? (event.machineWord >>> 0) : null;

    let format = "I";
    let opBits = 0, rs = 0, rt = 0, rd = 0, shamt = 0, funct = 0, imm16 = 0, imm32 = 0, jTarget26 = 0;
    if (word != null) {
      opBits = (word >>> 26) & 0x3f;
      rs = (word >>> 21) & 0x1f;
      rt = (word >>> 16) & 0x1f;
      rd = (word >>> 11) & 0x1f;
      shamt = (word >>> 6) & 0x1f;
      funct = word & 0x3f;
      imm16 = word & 0xffff;
      jTarget26 = word & 0x03ffffff;
      if (opBits === 0) format = "R";
      else if (opBits === 2 || opBits === 3) format = "J";
      else format = "I";
      imm32 = ZERO_EXT_OPS.has(opcode) ? (imm16 >>> 0) : (((imm16 << 16) >> 16) | 0);
    } else if (sigs.Jump) {
      format = "J";
    } else if (sigs.RegDst) {
      format = "R";
    }

    const rc = Array.isArray(event.registerChanges) ? event.registerChanges : [];
    const changedBefore = new Map();
    const changedRows = [];
    for (let i = 0; i + 2 < rc.length; i += 3) {
      const idx = rc[i] | 0;
      const before = rc[i + 1] | 0;
      const after = rc[i + 2] | 0;
      changedBefore.set(idx, before);
      changedRows.push({ index: idx, name: regName(idx), before, after });
    }

    const getBefore = (idx) => {
      if (idx === 0) return 0;
      if (changedBefore.has(idx)) return changedBefore.get(idx);
      if (regsBefore && Number.isFinite(regsBefore[idx])) return regsBefore[idx] | 0;
      return 0;
    };

    const rsVal = getBefore(rs);
    const rtVal = getBefore(rt);
    const aluA = (opcode === "sll" || opcode === "srl" || opcode === "sra") ? shamt : rsVal;
    const aluB = sigs.ALUSrc ? imm32 : rtVal;
    let aluResult = 0;
    if (opcode === "add" || opcode === "addu" || opcode === "addi" || opcode === "addiu" || sigs.MemRead || sigs.MemWrite) {
      aluResult = (aluA + aluB) | 0;
    } else if (opcode === "sub" || opcode === "subu" || sigs.Branch) {
      aluResult = (aluA - aluB) | 0;
    } else if (opcode === "and" || opcode === "andi") {
      aluResult = (aluA & aluB) | 0;
    } else if (opcode === "or" || opcode === "ori") {
      aluResult = (aluA | aluB) | 0;
    } else if (opcode === "xor" || opcode === "xori") {
      aluResult = (aluA ^ aluB) | 0;
    } else if (opcode === "nor") {
      aluResult = (~(aluA | aluB)) | 0;
    } else if (opcode === "slt" || opcode === "slti") {
      aluResult = (aluA < aluB) ? 1 : 0;
    } else if (opcode === "sltu" || opcode === "sltiu") {
      aluResult = ((aluA >>> 0) < (aluB >>> 0)) ? 1 : 0;
    } else if (opcode === "sll" || opcode === "sllv") {
      aluResult = (rtVal << ((opcode === "sll" ? shamt : rsVal) & 31)) | 0;
    } else if (opcode === "srl" || opcode === "srlv") {
      aluResult = (rtVal >>> ((opcode === "srl" ? shamt : rsVal) & 31)) | 0;
    } else if (opcode === "sra" || opcode === "srav") {
      aluResult = (rtVal >> ((opcode === "sra" ? shamt : rsVal) & 31)) | 0;
    } else if (opcode === "lui") {
      aluResult = (imm16 << 16) | 0;
    } else if (opcode === "mul") {
      aluResult = Math.imul(aluA, aluB);
    }

    const zeroFlag = aluResult === 0 ? 1 : 0;
    const branchTaken = sigs.Branch === 1 && pcAfter !== pc4;
    const pcSrc = (branchTaken || sigs.Jump === 1) ? 1 : 0;
    const branchTarget = (pc4 + ((((imm16 << 16) >> 16) << 2) | 0)) >>> 0;
    const jumpTarget = ((pc4 & 0xf0000000) | (jTarget26 << 2)) >>> 0;
    const writeRegIdx = opcode === "jal" ? 31 : (opcode === "jalr" ? (rd || 31) : (sigs.RegDst ? rd : rt));
    const ma = Array.isArray(event.memoryAccesses) ? event.memoryAccesses : [];
    const memVal = ma.length ? (ma[0].value | 0) : null;
    const wbVal = sigs.MemToReg && memVal != null ? memVal : (changedRows[0]?.after ?? aluResult);

    return {
      event, step: event.stepAfter | 0, statement, opcode, cat, format, word,
      pc, pc4, pcAfter, opBits, rs, rt, rd, shamt, funct, imm16, imm32, jTarget26,
      rsVal, rtVal, aluCtrl, aluA, aluB, aluResult, zeroFlag,
      branchTaken, pcSrc, branchTarget, jumpTarget,
      sigs, writeRegIdx, writeRegName: regName(writeRegIdx), wbVal,
      changedRows, memAccesses: ma
    };
  }

  function buildDatapathSvg() {
    const preg = (id, x, color, sections) => `
      <g class="xr-block xr-preg" data-xr-unit="${id}">
        <rect x="${x}" y="114" width="22" height="272" rx="3" fill="${color}" class="xr-preg-rect"></rect>
        <text x="${x + 11}" y="108" class="xr-label" style="fill:${color}">${id}</text>
        ${sections.map((s, i) => `
          <rect x="${x + 2}" y="${117 + i * 16}" width="18" height="14" rx="1" class="xr-preg-sec"></rect>
          <text x="${x + 11}" y="${127 + i * 16}" class="xr-preg-sec-txt">${s}</text>`).join("")}
        <text x="${x + 11}" y="${174 + sections.length * 14 + 44}" class="xr-preg-val" data-xr-preg="${id}"></text>
      </g>`;

    const pill = (id, x, y, w = 68, kind = "data") => `
      <g class="xr-val-pill" data-xr-pill="${id}" data-kind="${kind}" hidden>
        <rect x="${x - w / 2}" y="${y - 8}" width="${w}" height="15" rx="3"></rect>
        <text x="${x}" y="${y + 2.5}" data-xr-pill-txt="${id}"></text>
      </g>`;

    const wire = (id, points, hit = true) =>
      `<polyline data-wire="${id}" points="${points}"></polyline>${hit ? `<polyline data-hit="${id}" points="${points}"></polyline>` : ""}`;

    return `
      <svg class="xray-svg" data-xray="svg" viewBox="0 0 1120 468" role="img" aria-label="Interactive MIPS datapath">
        <!-- Stage labels -->
        <text x="16" y="20" class="xr-stage-hd">IF</text>
        <text x="228" y="20" class="xr-stage-hd">ID</text>
        <text x="488" y="20" class="xr-stage-hd">EX</text>
        <text x="752" y="20" class="xr-stage-hd">MEM</text>
        <text x="962" y="20" class="xr-stage-hd">WB</text>

        <!-- Data Path Layer -->
        <g class="xr-data" data-xr-layer="data">
          ${wire("pc-imem", "80,224 96,224")}
          ${wire("pc-add4", "86,224 86,96 108,96")}
          ${wire("add4-muxpc", "156,96 172,96 172,46 24,46 24,132 34,132")}
          ${wire("muxpc-pc", "60,143 68,143 68,162 47,162 47,200")}
          ${wire("imem-ifid", "176,224 190,224")}
          ${wire("ifid-ctrl", "212,224 228,224 228,96 250,96")}
          ${wire("ifid-regs", "212,224 250,224")}
          ${wire("ifid-sign", "228,224 228,338 250,338")}
          ${wire("ifid-jump", "212,140 212,34 150,34")}
          ${wire("jump-muxpc", "130,34 14,34 14,154 34,154")}
          ${wire("regs-idex1", "366,196 444,196")}
          ${wire("regs-idex2", "366,244 444,244")}
          ${wire("sign-idex", "366,338 444,338")}
          ${wire("ifid-rd", "228,338 228,370 444,370")}
          ${wire("branch-eq", "378,196 378,140 384,140")}
          ${wire("branch-eq", "378,244 378,154 384,154")}
          ${wire("eq-and", "416,147 424,147 424,104 416,104")}
          ${wire("idex-muxa", "466,196 492,196")}
          ${wire("idex-muxb", "466,244 492,244")}
          ${wire("sign-muxb", "466,338 506,338 506,266")}
          ${wire("sign-sl2", "476,338 476,118 496,118")}
          ${wire("sl2-badd", "538,118 576,118")}
          ${wire("badd-muxpc", "624,116 624,24 46,24 46,118")}
          ${wire("mux-alu-a", "520,193 552,193")}
          ${wire("mux-alu-b", "520,245 552,245")}
          ${wire("alu-exmem", "644,218 706,218")}
          ${wire("store-exmem", "476,244 476,280 706,280")}
          ${wire("idex-regdst", "466,370 634,370")}
          ${wire("regdst-exmem", "682,354 706,354")}
          ${wire("exmem-dmem", "728,218 756,218")}
          ${wire("exmem-dmem-w", "728,280 756,280")}
          ${wire("exmem-memwb-alu", "742,218 742,326 914,326")}
          ${wire("dmem-memwb", "876,236 914,236")}
          ${wire("memwb-muxwb-mem", "936,236 966,236")}
          ${wire("memwb-muxwb-alu", "936,326 952,326 952,258 966,258")}
          ${wire("wb-regfile", "998,244 1044,244 1044,404 308,404 308,274")}
          ${wire("fwd-mem-a", "728,218 728,392 482,392 482,182 492,182")}
          ${wire("fwd-wb-b", "936,236 936,412 470,412 470,256 492,256")}
          <!-- Animated flow overlays -->
          <polyline class="xr-flow-overlay" data-flow="if" points="80,224 190,224"></polyline>
          <polyline class="xr-flow-overlay" data-flow="id" points="212,224 250,224"></polyline>
          <polyline class="xr-flow-overlay" data-flow="ex" points="366,196 492,196 552,193 644,218 706,218"></polyline>
          <polyline class="xr-flow-overlay" data-flow="mem" points="728,218 756,218 876,236 914,236"></polyline>
          <polyline class="xr-flow-overlay" data-flow="wb" points="998,244 1044,244 1044,404 308,404 308,274"></polyline>
        </g>

        <!-- Control Path Layer -->
        <g class="xr-ctrl" data-xr-layer="control">
          <polyline data-ctrl-wire="RegDst" points="366,108 444,108 444,344 658,344"></polyline>
          <polyline data-ctrl-wire="ALUSrc" points="366,96 506,96 506,224"></polyline>
          <polyline data-ctrl-wire="Branch" points="366,84 400,84"></polyline>
          <polyline data-ctrl-wire="Jump" points="308,68 308,34 150,34"></polyline>
          <polyline data-ctrl-wire="ALUOp" points="366,118 428,118 428,325 548,325"></polyline>
          <polyline data-ctrl-wire="MemRead" points="366,80 784,80 784,184"></polyline>
          <polyline data-ctrl-wire="MemWrite" points="366,74 846,74 846,184"></polyline>
          <polyline data-ctrl-wire="MemToReg" points="366,68 982,68 982,214"></polyline>
          <polyline data-ctrl-wire="RegWrite" points="366,62 925,62 925,114"></polyline>
          <polyline data-ctrl-wire="PCSrc" points="424,96 424,18 52,18 52,118"></polyline>
          <text x="478" y="56" class="xr-sig-text" data-ctrl-label="RegWrite">RegWrite</text>
          <text x="556" y="56" class="xr-sig-text" data-ctrl-label="MemToReg">MemToReg</text>
          <text x="642" y="56" class="xr-sig-text" data-ctrl-label="MemRead">MemRead</text>
          <text x="722" y="56" class="xr-sig-text" data-ctrl-label="MemWrite">MemWrite</text>
          <text x="478" y="71" class="xr-sig-text" data-ctrl-label="ALUSrc">ALUSrc</text>
          <text x="556" y="71" class="xr-sig-text" data-ctrl-label="RegDst">RegDst</text>
          <text x="642" y="71" class="xr-sig-text" data-ctrl-label="Branch">Branch</text>
          <text x="722" y="71" class="xr-sig-text" data-ctrl-label="Jump">Jump</text>
          <text x="802" y="71" class="xr-sig-text" data-ctrl-label="PCSrc">PCSrc</text>
        </g>

        <!-- Colored Pipeline Register Bars (WebMIPS-v12 signature) -->
        ${preg("IF/ID", 190, "#e53935", [])}
        ${preg("ID/EX", 444, "#d97706", ["WB", "M", "EX"])}
        ${preg("EX/MEM", 706, "#1e88e5", ["WB", "M"])}
        ${preg("MEM/WB", 914, "#16a34a", ["WB"])}

        <!-- IF Stage Units -->
        <g class="xr-block" data-xr-unit="pc">
          <rect x="14" y="200" width="66" height="48" rx="3"></rect>
          <text x="47" y="219" class="xr-label">PC</text>
          <text x="47" y="236" class="xr-sub" style="font-size:8px" data-xr-val="pc">—</text>
        </g>
        <g class="xr-block" data-xr-unit="mux-pc">
          <rect x="34" y="118" width="26" height="50" rx="4"></rect>
          <text x="47" y="146" class="xr-label" style="font-size:8px">MUX</text>
        </g>
        <g class="xr-block" data-xr-unit="add4">
          <polygon points="108,74 156,88 156,110 108,124"></polygon>
          <text x="132" y="102" class="xr-label">+4</text>
        </g>
        <g class="xr-block" data-xr-unit="j-sl2">
          <ellipse cx="140" cy="34" rx="22" ry="11"></ellipse>
          <text x="140" y="37" class="xr-label" style="font-size:7.5px">&lt;&lt;2</text>
        </g>
        <g class="xr-block" data-xr-unit="imem">
          <rect x="96" y="170" width="80" height="108" rx="3"></rect>
          <text x="136" y="212" class="xr-label">IMEM</text>
          <text x="136" y="229" class="xr-sub" data-xr-val="imem">—</text>
          <text x="136" y="244" class="xr-sub" style="font-size:7.5px" data-xr-val="imem-word"></text>
        </g>

        <!-- ID Stage Units -->
        <g class="xr-block" data-xr-unit="control-unit" data-kind="control">
          <rect x="250" y="68" width="116" height="58" rx="5"></rect>
          <text x="308" y="92" class="xr-label">CONTROL</text>
          <text x="308" y="109" class="xr-sub" data-xr-val="ctrl">—</text>
        </g>
        <g class="xr-block" data-xr-unit="and-branch" data-kind="control">
          <path class="xr-shape" d="M396,82 L412,82 A12,12 0 0,1 412,106 L396,106 Z"></path>
          <text x="407" y="97" class="xr-label" style="font-size:8px">&amp;</text>
        </g>
        <g class="xr-block" data-xr-unit="branch-cmp">
          <rect x="384" y="132" width="32" height="30" rx="3"></rect>
          <text x="400" y="151" class="xr-label">=</text>
        </g>
        <g class="xr-block" data-xr-unit="regfile">
          <rect x="250" y="166" width="116" height="108" rx="3"></rect>
          <text x="308" y="200" class="xr-label">REGISTERS</text>
          <text x="308" y="218" class="xr-sub" data-xr-val="regs-rs">—</text>
          <text x="308" y="233" class="xr-sub" data-xr-val="regs-rt">—</text>
          <text x="308" y="250" class="xr-sub" style="font-size:7.5px" data-xr-val="regs-wr"></text>
        </g>
        <g class="xr-block" data-xr-unit="sign-extend">
          <ellipse cx="308" cy="338" rx="58" ry="24"></ellipse>
          <text x="308" y="335" class="xr-label">SIGN EXTEND</text>
          <text x="308" y="349" class="xr-sub" data-xr-val="imm">—</text>
        </g>

        <!-- EX Stage Units -->
        <g class="xr-block" data-xr-unit="sl2">
          <ellipse cx="517" cy="118" rx="22" ry="12"></ellipse>
          <text x="517" y="121" class="xr-label" style="font-size:8px">&lt;&lt;2</text>
        </g>
        <g class="xr-block" data-xr-unit="branch-add">
          <polygon points="576,94 624,108 624,130 576,144"></polygon>
          <text x="600" y="122" class="xr-label" style="font-size:9px">ADD</text>
        </g>
        <g class="xr-block" data-xr-unit="mux-alu">
          <rect x="492" y="172" width="28" height="42" rx="4"></rect>
          <text x="506" y="196" class="xr-label" style="font-size:7.5px">MUX</text>
        </g>
        <g class="xr-block" data-xr-unit="mux-src">
          <rect x="492" y="224" width="28" height="42" rx="4"></rect>
          <text x="506" y="248" class="xr-label" style="font-size:7.5px">MUX</text>
        </g>
        <g class="xr-block" data-xr-unit="alu">
          <polygon points="552,162 644,190 644,246 552,274 552,234 570,218 552,202"></polygon>
          <text x="603" y="210" class="xr-label">ALU</text>
          <text x="603" y="226" class="xr-sub" data-xr-val="alu-op">—</text>
          <text x="603" y="240" class="xr-sub" style="font-size:7.5px" data-xr-val="alu-z"></text>
        </g>
        <g class="xr-block" data-xr-unit="alu-ctrl" data-kind="control">
          <ellipse cx="598" cy="306" rx="50" ry="20"></ellipse>
          <text x="598" y="303" class="xr-label" style="font-size:8.5px">ALU CTRL</text>
          <text x="598" y="316" class="xr-sub" style="font-size:8px" data-xr-val="alu-ctrl">—</text>
        </g>
        <g class="xr-block" data-xr-unit="mux-regdst">
          <rect x="634" y="336" width="48" height="36" rx="4"></rect>
          <text x="658" y="352" class="xr-label" style="font-size:7.5px">RegDst</text>
          <text x="658" y="365" class="xr-sub" style="font-size:8px" data-xr-val="regdst">—</text>
        </g>

        <!-- MEM Stage Units -->
        <g class="xr-block" data-xr-unit="dmem">
          <rect x="756" y="184" width="120" height="118" rx="3"></rect>
          <text x="816" y="226" class="xr-label">DATA</text>
          <text x="816" y="239" class="xr-label">MEMORY</text>
          <text x="816" y="257" class="xr-sub" data-xr-val="dmem">—</text>
          <text x="816" y="272" class="xr-sub" style="font-size:7.5px" data-xr-val="dmem-addr"></text>
        </g>

        <!-- WB Stage Units -->
        <g class="xr-block" data-xr-unit="mux-wb">
          <rect x="966" y="214" width="32" height="58" rx="4"></rect>
          <text x="982" y="246" class="xr-label" style="font-size:8px">MUX</text>
        </g>

        <!-- Bottom Units -->
        <g class="xr-block" data-xr-unit="hazard-unit" data-kind="alert">
          <rect x="228" y="420" width="206" height="34" rx="4"></rect>
          <text x="331" y="434" class="xr-label" style="font-size:8.5px">HAZARD DETECTION UNIT</text>
          <text x="331" y="447" class="xr-sub" style="font-size:7.5px" data-xr-val="hazard">—</text>
        </g>
        <g class="xr-block" data-xr-unit="forwarding-unit" data-kind="fwd">
          <rect x="506" y="420" width="224" height="34" rx="4"></rect>
          <text x="618" y="434" class="xr-label" style="font-size:8.5px">FORWARDING UNIT</text>
          <text x="618" y="447" class="xr-sub" style="font-size:7.5px" data-xr-val="fwd">—</text>
        </g>

        <!-- Live Value Badges on Key Buses -->
        ${pill("pc4", 132, 62, 72, "data")}
        ${pill("rs", 404, 186, 66, "data")}
        ${pill("rt", 404, 255, 66, "data")}
        ${pill("imm", 404, 326, 68, "data")}
        ${pill("alu", 675, 206, 68, "data")}
        ${pill("wb", 1052, 232, 92, "wb")}
      </svg>`;
  }

  host.register({
    id: "mips-xray",
    label: "MIPS X-Ray",
    create(ctx) {
      const shell = ctx.createToolWindowShell("mips-xray", "MIPS X-Ray", 1120, 720, `
        <div class="xray-tool">
          <div class="xray-toolbar">
            <button class="tool-btn is-primary" data-xray="connect" type="button">Connect to MIPS</button>
            <span class="xray-sep" aria-hidden="true"></span>
            <button class="tool-btn" data-xray="step" type="button">Step</button>
            <button class="tool-btn" data-xray="backstep" type="button">Backstep</button>
            <button class="tool-btn" data-xray="run" type="button">Run</button>
            <button class="tool-btn" data-xray="pause" type="button">Pause</button>
            <span class="xray-cycle-pill" data-xray="step-pill">—</span>
            <span class="xray-sep" aria-hidden="true"></span>
            <div class="xray-mode-seg" role="group">
              <button class="xray-mode-btn" type="button" data-xray-mode="single" aria-pressed="true">Single</button>
              <button class="xray-mode-btn" type="button" data-xray-mode="pipeline" aria-pressed="false">Pipeline (5)</button>
            </div>
            <span class="xray-spacer"></span>
            <label class="xray-opt"><input type="checkbox" data-xray="show-data" checked> <span>Data Path</span></label>
            <label class="xray-opt"><input type="checkbox" data-xray="show-ctrl" checked> <span>Control Path</span></label>
            <label class="xray-opt"><input type="checkbox" data-xray="show-vals" checked> <span>Bus values</span></label>
            <span class="xray-sep" aria-hidden="true"></span>
            <button class="tool-btn" data-xray="zoom-out" type="button">−</button>
            <span data-xray="zoom-label" style="font:600 11px Consolas,monospace;min-width:36px;text-align:center">100%</span>
            <button class="tool-btn" data-xray="zoom-in" type="button">+</button>
            <button class="tool-btn" data-xray="zoom-fit" type="button">Fit</button>
          </div>
          <div class="xray-stage-strip" data-xray="stage-strip">
            <div class="xray-stage-pill" data-stage="IF"><b>IF</b><span>—</span></div>
            <div class="xray-stage-pill" data-stage="ID"><b>ID</b><span>—</span></div>
            <div class="xray-stage-pill" data-stage="EX"><b>EX</b><span>—</span></div>
            <div class="xray-stage-pill" data-stage="MEM"><b>MEM</b><span>—</span></div>
            <div class="xray-stage-pill" data-stage="WB"><b>WB</b><span>—</span></div>
          </div>
          <div class="xray-main">
            <div class="xray-image-wrap" data-xray="wrap">${buildDatapathSvg()}</div>
            <div class="xray-side">
              <div class="xray-tabs" role="tablist">
                <button class="xray-tab" type="button" role="tab" data-xray-tab="instruction" aria-selected="true">Instruction</button>
                <button class="xray-tab" type="button" role="tab" data-xray-tab="registers" aria-selected="false">Registers</button>
                <button class="xray-tab" type="button" role="tab" data-xray-tab="memory" aria-selected="false">Memory</button>
              </div>
              <div class="xray-pane" data-xray-pane="instruction">
                <div class="xray-hero" data-xray="hero"></div>
                <div class="xray-bits" data-xray="bits"></div>
                <div class="xray-alu-card" data-xray="alu-card" hidden></div>
                <div class="xray-side-title">Control signals</div>
                <div class="xray-sig-grid" data-xray="signals"></div>
              </div>
              <div class="xray-pane" data-xray-pane="registers" hidden>
                <div class="xray-side-title">Registers Read</div>
                <div class="xray-list" data-xray="reg-read-list"></div>
                <div class="xray-side-title">Registers Changed</div>
                <div class="xray-list" data-xray="reg-list"></div>
              </div>
              <div class="xray-pane" data-xray-pane="memory" hidden>
                <div class="xray-side-title">Memory Accesses</div>
                <div class="xray-list" data-xray="mem-list"></div>
                <div class="xray-side-title">Micro-transfer trace</div>
                <div class="xray-list" data-xray="trace-list"></div>
              </div>
              <div class="xray-pin" data-xray="pin" hidden>
                <div class="xray-pin-head"><strong data-xray="pin-title"></strong><button type="button" data-xray="pin-close" aria-label="Close">×</button></div>
                <div data-xray="pin-body"></div>
              </div>
            </div>
          </div>
          <div class="xray-footer">
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-xray="help" type="button">Help</button>
            <button class="tool-btn" data-xray="close" type="button">Close</button>
          </div>
          <div class="xray-tooltip" data-xray="tooltip" role="tooltip" hidden></div>
        </div>
      `);

      const root = shell.root;
      const connectButton = root.querySelector("[data-xray='connect']");
      const stepButton = root.querySelector("[data-xray='step']");
      const backstepButton = root.querySelector("[data-xray='backstep']");
      const runButton = root.querySelector("[data-xray='run']");
      const pauseButton = root.querySelector("[data-xray='pause']");
      const stepPill = root.querySelector("[data-xray='step-pill']");
      const modeButtons = [...root.querySelectorAll("[data-xray-mode]")];
      const showDataCheck = root.querySelector("[data-xray='show-data']");
      const showCtrlCheck = root.querySelector("[data-xray='show-ctrl']");
      const showValsCheck = root.querySelector("[data-xray='show-vals']");
      const zoomInButton = root.querySelector("[data-xray='zoom-in']");
      const zoomOutButton = root.querySelector("[data-xray='zoom-out']");
      const zoomFitButton = root.querySelector("[data-xray='zoom-fit']");
      const zoomLabel = root.querySelector("[data-xray='zoom-label']");
      const svg = root.querySelector("[data-xray='svg']");
      const heroBox = root.querySelector("[data-xray='hero']");
      const bitsBox = root.querySelector("[data-xray='bits']");
      const aluCard = root.querySelector("[data-xray='alu-card']");
      const signalsBox = root.querySelector("[data-xray='signals']");
      const regReadList = root.querySelector("[data-xray='reg-read-list']");
      const regList = root.querySelector("[data-xray='reg-list']");
      const memList = root.querySelector("[data-xray='mem-list']");
      const traceList = root.querySelector("[data-xray='trace-list']");
      const stageStrip = root.querySelector("[data-xray='stage-strip']");
      const pinBox = root.querySelector("[data-xray='pin']");
      const pinTitle = root.querySelector("[data-xray='pin-title']");
      const pinBody = root.querySelector("[data-xray='pin-body']");
      const pinClose = root.querySelector("[data-xray='pin-close']");
      const tooltipNode = root.querySelector("[data-xray='tooltip']");
      const tabButtons = [...root.querySelectorAll("[data-xray-tab]")];
      const panes = [...root.querySelectorAll("[data-xray-pane]")];
      const helpButton = root.querySelector("[data-xray='help']");
      const closeButton = root.querySelector("[data-xray='close']");

      const escapeHtml = typeof ctx.escapeHtml === "function"
        ? ctx.escapeHtml
        : (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

      let connected = false;
      let zoom = 1;
      let mode = "single";
      let pinnedUnit = null;
      let trackedRegs = new Int32Array(32);
      let currentInfoEvent = null;
      let currentDecoded = null;
      let recentDecoded = [];
      let currentHazard = null;
      let currentFwd = [];

      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          currentInfoEvent = delta?.event || null;
          currentDecoded = delta?.decoded || null;
          recentDecoded = Array.isArray(delta?.recent) ? delta.recent : [];
          if (delta?.regs instanceof Int32Array) trackedRegs = new Int32Array(delta.regs);
          renderAll();
        }
      });

      function seedRegisters(snapshot) {
        const list = snapshot?.registers || ctx.engine?.registers;
        if (!list) return;
        trackedRegs.fill(0);
        if (list instanceof Int32Array || list instanceof Uint32Array) {
          for (let i = 0; i < Math.min(32, list.length); i += 1) trackedRegs[i] = list[i] | 0;
          trackedRegs[0] = 0;
          return;
        }
        for (let i = 0; i < list.length; i += 1) {
          const entry = list[i];
          if (entry && typeof entry === "object") {
            if (Number.isInteger(entry.index) && entry.index >= 0 && entry.index < 32) {
              trackedRegs[entry.index] = entry.value | 0;
            }
          } else if (i < 32) {
            trackedRegs[i] = entry | 0;
          }
        }
        trackedRegs[0] = 0;
      }

      function applyZoom() {
        svg.style.transform = zoom === 1 ? "" : `scale(${zoom})`;
        zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
      }

      function applyLayers() {
        svg.querySelector('[data-xr-layer="data"]')?.classList.toggle("xr-hidden", !showDataCheck.checked);
        svg.querySelector('[data-xr-layer="control"]')?.classList.toggle("xr-hidden", !showCtrlCheck.checked);
        svg.querySelectorAll("[data-xr-pill]").forEach((el) => {
          if (!showValsCheck.checked) el.setAttribute("hidden", "");
        });
        if (showValsCheck.checked) renderDatapath(currentDecoded);
      }

      function hideTooltip() {
        if (tooltipNode) tooltipNode.hidden = true;
      }

      function showTooltip(clientX, clientY, data) {
        if (!tooltipNode || !data?.body) { hideTooltip(); return; }
        const tag = data.tag ? `<span class="xray-tip-tag">${escapeHtml(data.tag)}</span>` : "";
        const meta = data.metaLines?.length ? `<div class="xray-tip-meta">${escapeHtml(data.metaLines.join("\n"))}</div>` : "";
        tooltipNode.innerHTML = `<div class="xray-tip-head"><strong>${escapeHtml(data.title)}</strong>${tag}</div><div>${escapeHtml(data.body)}</div>${meta}`;
        tooltipNode.hidden = false;
        const rect = tooltipNode.getBoundingClientRect();
        let x = clientX + 14;
        let y = clientY + 14;
        if (x + rect.width + 12 > window.innerWidth) x = Math.max(12, clientX - rect.width - 14);
        if (y + rect.height + 12 > window.innerHeight) y = Math.max(12, clientY - rect.height - 14);
        tooltipNode.style.left = `${Math.round(x)}px`;
        tooltipNode.style.top = `${Math.round(y)}px`;
      }

      function unitTooltipData(unit) {
        const d = currentDecoded;
        const map = {
          pc: { title: "PC", tag: "IF · 32b", body: t("Program Counter: holds the address of the instruction fetched in this cycle."), metaLines: d ? [`PC = ${toHex32(d.pc)}`, `Next PC = ${toHex32(d.pcAfter)}`] : [] },
          imem: { title: t("Instruction memory"), tag: "IF · 32b", body: t("Delivers the 32-bit machine instruction located at PC."), metaLines: d ? [d.statement || "-", d.word != null ? `Word = ${toHex32(d.word)}` : ""] : [] },
          add4: { title: "+4", tag: "IF · 32b", body: t("Computes the sequential next instruction address (PC + 4)."), metaLines: d ? [`${toHex32(d.pc)} + 4 = ${toHex32(d.pc4)}`] : [] },
          "j-sl2": { title: "SL2 (J)", tag: "IF · 26→28b", body: t("Shifts the 26-bit jump target left by 2 bits to form a word-aligned address."), metaLines: d && d.sigs.Jump ? [`Target = ${toHex32(d.jumpTarget)}`] : [] },
          "mux-pc": { title: "MUX-PC", tag: "IF · PCSrc", body: t("Selects between PC + 4, branch target, or jump target."), metaLines: d ? [`PCSrc = ${d.pcSrc}`, `Out = ${toHex32(d.pcAfter)}`] : [] },
          "control-unit": { title: t("Control unit"), tag: "ID", body: t("Decodes the opcode to generate the control signals travelling with the instruction."), metaLines: d ? [`op=${d.opBits.toString(2).padStart(6, "0")} (${d.cat})`, `RegWrite=${d.sigs.RegWrite} MemRead=${d.sigs.MemRead} MemWrite=${d.sigs.MemWrite}`, `ALUSrc=${d.sigs.ALUSrc} RegDst=${d.sigs.RegDst} MemToReg=${d.sigs.MemToReg}`, `Branch=${d.sigs.Branch} Jump=${d.sigs.Jump} ALUOp=${d.sigs.ALUOp}`] : [] },
          "and-branch": { title: "AND", tag: "ID · 1b", body: t("Combines Branch and comparison result to decide whether to take a conditional branch."), metaLines: d ? [`Branch=${d.sigs.Branch} & Taken=${d.branchTaken ? 1 : 0} → PCSrc=${d.pcSrc}`] : [] },
          "branch-cmp": { title: "=", tag: "ID", body: t("Compares source registers to determine whether a conditional branch is taken."), metaLines: d && d.sigs.Branch ? [`${regName(d.rs)}=${toHexShort(d.rsVal)} vs ${regName(d.rt)}=${toHexShort(d.rtVal)}`] : [] },
          regfile: { title: t("Register file"), tag: "ID / WB", body: t("Reads two source registers in ID and writes the destination register in WB."), metaLines: d ? [`Read1: ${regName(d.rs)} = ${toHex32(d.rsVal)}`, `Read2: ${regName(d.rt)} = ${toHex32(d.rtVal)}`, d.sigs.RegWrite ? `Write: ${d.writeRegName} = ${toHex32(d.wbVal)}` : "Write: disabled"] : [] },
          "sign-extend": { title: t("Sign extend"), tag: "ID · 16→32b", body: t("Extends the 16-bit immediate field to 32 bits for ALU and branch calculations."), metaLines: d ? [`imm16 = ${toHexShort(d.imm16)}`, `imm32 = ${toHex32(d.imm32)} (${d.imm32 | 0})`] : [] },
          sl2: { title: "SL2", tag: "EX · 32b", body: t("Multiplies the sign-extended branch offset by 4 bytes."), metaLines: d ? [`offset = ${toHex32(d.imm32 << 2)}`] : [] },
          "branch-add": { title: "ADD", tag: "EX · 32b", body: t("Adds PC + 4 and the shifted offset to compute the branch target address."), metaLines: d && d.sigs.Branch ? [`${toHex32(d.pc4)} + offset = ${toHex32(d.branchTarget)}`] : [] },
          "mux-alu": { title: "MUX-A", tag: "EX", body: t("Selects the first ALU operand (register or forwarded value)."), metaLines: d ? [`Out A = ${toHex32(d.aluA)} (${d.aluA | 0})`] : [] },
          "mux-src": { title: "MUX-B", tag: "EX", body: t("Selects the second ALU operand (register rt or sign-extended immediate)."), metaLines: d ? [`ALUSrc = ${d.sigs.ALUSrc}`, `Out B = ${toHex32(d.aluB)} (${d.aluB | 0})`] : [] },
          alu: { title: "ALU", tag: "EX · 32b", body: t("Arithmetic Logic Unit: performs arithmetic, logic, and address addition."), metaLines: d ? [`${d.aluCtrl.name}: ${toHexShort(d.aluA)} , ${toHexShort(d.aluB)}`, `Result = ${toHex32(d.aluResult)} (${d.aluResult | 0})`, `Zero = ${d.zeroFlag}`] : [] },
          "alu-ctrl": { title: "ALU-CTRL", tag: "EX · 4b", body: t("Combines ALUOp and the funct field to pick the exact ALU operation."), metaLines: d ? [`ALUOp=${d.sigs.ALUOp} → ${d.aluCtrl.code} (${d.aluCtrl.name})`] : [] },
          "mux-regdst": { title: "MUX-RD", tag: "EX · 5b", body: t("Selects rd (R-type) instead of rt (I-type) as the destination register."), metaLines: d ? [`RegDst=${d.sigs.RegDst} → ${d.writeRegName} ($${d.writeRegIdx})`] : [] },
          dmem: { title: t("Data memory"), tag: "MEM · 32b", body: t("Serves lw/lb loads and sw/sb stores using the address computed by the ALU."), metaLines: d ? (d.memAccesses.length ? d.memAccesses.map((a) => `${a.kind} @ ${toHex32(a.address)} = ${toHex32(a.value)}`) : [`MemRead=${d.sigs.MemRead} MemWrite=${d.sigs.MemWrite}`]) : [] },
          "mux-wb": { title: "MUX-WB", tag: "WB · 32b", body: t("Selects between the ALU result and loaded memory data for Write Back."), metaLines: d ? [`MemToReg=${d.sigs.MemToReg}`, d.sigs.RegWrite ? `Out → ${d.writeRegName} = ${toHex32(d.wbVal)}` : ""] : [] },
          "hazard-unit": { title: t("Hazard detection unit"), tag: "ID", body: t("Freezes PC and IF/ID and injects a bubble when an operand is not ready."), metaLines: currentHazard ? [currentHazard] : [t("No stall requested in this cycle.")] },
          "forwarding-unit": { title: t("Forwarding unit"), tag: "EX", body: t("Bypasses fresh results from EX/MEM or MEM/WB straight into the ALU to avoid stalls."), metaLines: currentFwd.length ? currentFwd : [t("No value is being forwarded in this cycle.")] },
          "IF/ID": { title: "IF/ID", tag: t("Latch"), body: t("Holds the fetched instruction and next PC between IF and ID until the next clock edge."), metaLines: d ? [d.statement || "-"] : [] },
          "ID/EX": { title: "ID/EX", tag: t("Latch"), body: t("Passes decoded operands, immediate value, and control signals from ID into EX."), metaLines: d ? [`${regName(d.rs)}=${toHexShort(d.rsVal)} ${regName(d.rt)}=${toHexShort(d.rtVal)}`] : [] },
          "EX/MEM": { title: "EX/MEM", tag: t("Latch"), body: t("Buffers the ALU result, store data, and memory/WB control signals between EX and MEM."), metaLines: d ? [`ALU=${toHex32(d.aluResult)} → ${d.writeRegName}`] : [] },
          "MEM/WB": { title: "MEM/WB", tag: t("Latch"), body: t("Carries the ALU or loaded memory result and destination register into WB."), metaLines: d && d.sigs.RegWrite ? [`${d.writeRegName} = ${toHex32(d.wbVal)}`] : [] }
        };
        return map[unit] || null;
      }

      function wireTooltipData(wireId) {
        const d = currentDecoded;
        const defs = {
          "pc-imem": ["PC → IMEM", "32b", d ? toHex32(d.pc) : "—"],
          "pc-add4": ["PC → +4", "32b", d ? toHex32(d.pc) : "—"],
          "add4-muxpc": ["+4 → MUX-PC", "32b", d ? toHex32(d.pc4) : "—"],
          "imem-ifid": ["IMEM → IF/ID", "32b", d && d.word != null ? `${toHex32(d.word)} (${d.opcode})` : "—"],
          "ifid-ctrl": ["IF/ID → CONTROL", "6b op", d ? d.opBits.toString(2).padStart(6, "0") : "—"],
          "ifid-regs": ["IF/ID → REGISTERS", "rs / rt", d ? `${regName(d.rs)}, ${regName(d.rt)}` : "—"],
          "ifid-sign": ["IF/ID → SIGN EXTEND", "16b imm", d ? `${toHexShort(d.imm16)} (${(d.imm16 << 16) >> 16})` : "—"],
          "regs-idex1": ["REGISTERS → ID/EX (A)", "32b", d ? `${regName(d.rs)} = ${toHex32(d.rsVal)}` : "—"],
          "regs-idex2": ["REGISTERS → ID/EX (B)", "32b", d ? `${regName(d.rt)} = ${toHex32(d.rtVal)}` : "—"],
          "sign-idex": ["SIGN EXTEND → ID/EX", "32b", d ? `${toHex32(d.imm32)} (${d.imm32 | 0})` : "—"],
          "mux-alu-a": ["MUX-A → ALU", "32b", d ? `${toHex32(d.aluA)} (${d.aluA | 0})` : "—"],
          "mux-alu-b": ["MUX-B → ALU", "32b", d ? `${toHex32(d.aluB)} (${d.aluB | 0})` : "—"],
          "alu-exmem": ["ALU → EX/MEM", "32b", d ? `${toHex32(d.aluResult)} (${d.aluResult | 0})` : "—"],
          "exmem-dmem": ["EX/MEM → DMEM (addr)", "32b", d ? toHex32(d.aluResult) : "—"],
          "dmem-memwb": ["DMEM → MEM/WB", "32b", d && d.memAccesses.length ? toHex32(d.memAccesses[0].value) : "—"],
          "wb-regfile": ["MUX-WB → REGISTERS", "32b", d && d.sigs.RegWrite ? `${d.writeRegName} = ${toHex32(d.wbVal)}` : "—"],
          "fwd-mem-a": ["EX/MEM → MUX-A (fwd)", "32b", currentFwd.join(", ") || "—"],
          "fwd-wb-b": ["MEM/WB → MUX-B (fwd)", "32b", currentFwd.join(", ") || "—"]
        };
        const info = defs[wireId];
        if (!info) return null;
        return { title: info[0], tag: info[1], body: t("Live bus signal value in the current step."), metaLines: [info[2]] };
      }

      function renderPinned() {
        if (!pinnedUnit) { pinBox.hidden = true; return; }
        const data = unitTooltipData(pinnedUnit);
        if (!data) { pinBox.hidden = true; return; }
        pinTitle.textContent = `${data.title} (${data.tag})`;
        pinBody.textContent = (data.metaLines || []).filter(Boolean).join("\n") || data.body;
        pinBox.hidden = false;
      }

      function analyzePipeline(list) {
        const ifInst = list[list.length - 1] || null;
        const idInst = list[list.length - 2] || null;
        const exInst = list[list.length - 3] || null;
        const memInst = list[list.length - 4] || null;
        const wbInst = list[list.length - 5] || null;

        let hazard = null;
        const fwd = [];
        const idReadsRt = Boolean(idInst && (!idInst.sigs?.ALUSrc || idInst.sigs?.MemWrite || idInst.sigs?.Branch));
        if (exInst?.sigs?.MemRead && exInst.rt > 0 && idInst
          && (exInst.rt === idInst.rs || (idReadsRt && exInst.rt === idInst.rt))) {
          hazard = `load-use: ${regName(exInst.rt)}`;
        }
        if (memInst?.sigs?.RegWrite && memInst.writeRegIdx > 0 && exInst) {
          if (memInst.writeRegIdx === exInst.rs) fwd.push(`EX/MEM → A (${regName(exInst.rs)})`);
          if (memInst.writeRegIdx === exInst.rt && !exInst.sigs.ALUSrc) fwd.push(`EX/MEM → B (${regName(exInst.rt)})`);
        }
        if (wbInst?.sigs?.RegWrite && wbInst.writeRegIdx > 0 && exInst) {
          if (wbInst.writeRegIdx === exInst.rs) fwd.push(`MEM/WB → A (${regName(exInst.rs)})`);
          if (wbInst.writeRegIdx === exInst.rt && !exInst.sigs.ALUSrc) fwd.push(`MEM/WB → B (${regName(exInst.rt)})`);
        }
        return { ifInst, idInst, exInst, memInst, wbInst, hazard, fwd };
      }

      function renderDatapath(d) {
        const active = Boolean(d);
        const isLoad = d?.sigs?.MemRead === 1;
        const isStore = d?.sigs?.MemWrite === 1;
        const isBranch = d?.sigs?.Branch === 1;
        const isJump = d?.sigs?.Jump === 1;
        const writesReg = d?.sigs?.RegWrite === 1;
        const pipe = mode === "pipeline" ? analyzePipeline(recentDecoded) : null;
        currentHazard = pipe?.hazard || null;
        currentFwd = pipe?.fwd || [];

        const setUnit = (name, on) => {
          const el = svg.querySelector(`[data-xr-unit="${name}"]`);
          if (!el) return;
          el.dataset.active = String(Boolean(on));
          el.dataset.pinned = String(pinnedUnit === name);
        };
        const setWire = (name, on, isFwd = false) => {
          svg.querySelectorAll(`[data-wire="${name}"]`).forEach((el) => {
            el.dataset.active = String(Boolean(on));
            el.dataset.fwd = String(Boolean(isFwd));
          });
        };
        const setPill = (id, text) => {
          const g = svg.querySelector(`[data-xr-pill="${id}"]`);
          const txt = svg.querySelector(`[data-xr-pill-txt="${id}"]`);
          if (!g || !txt) return;
          if (!showValsCheck.checked || !text) { g.setAttribute("hidden", ""); return; }
          txt.textContent = text;
          g.removeAttribute("hidden");
        };

        setUnit("pc", active);
        setUnit("add4", active && !isJump);
        setUnit("j-sl2", isJump);
        setUnit("mux-pc", active);
        setUnit("imem", active);
        setUnit("IF/ID", active);
        setUnit("control-unit", active);
        setUnit("and-branch", isBranch);
        setUnit("branch-cmp", isBranch);
        setUnit("regfile", active);
        setUnit("sign-extend", active && (isLoad || isStore || d?.sigs?.ALUSrc === 1 || isBranch));
        setUnit("sl2", isBranch);
        setUnit("branch-add", isBranch);
        setUnit("ID/EX", active);
        setUnit("mux-alu", active && !isJump);
        setUnit("mux-src", active && !isJump);
        setUnit("alu", active && !isJump);
        setUnit("alu-ctrl", active && !isJump);
        setUnit("mux-regdst", writesReg);
        setUnit("EX/MEM", active && !isJump);
        setUnit("dmem", isLoad || isStore || Boolean(pipe?.memInst?.sigs?.MemRead || pipe?.memInst?.sigs?.MemWrite));
        setUnit("MEM/WB", writesReg || Boolean(pipe?.wbInst?.sigs?.RegWrite));
        setUnit("mux-wb", writesReg || Boolean(pipe?.wbInst?.sigs?.RegWrite));
        setUnit("hazard-unit", Boolean(currentHazard));
        setUnit("forwarding-unit", currentFwd.length > 0);

        setWire("pc-imem", active);
        setWire("pc-add4", active && !isJump);
        setWire("add4-muxpc", active && !isJump && !d?.branchTaken);
        setWire("muxpc-pc", active);
        setWire("imem-ifid", active);
        setWire("ifid-ctrl", active);
        setWire("ifid-regs", active);
        setWire("ifid-sign", active && (isLoad || isStore || d?.sigs?.ALUSrc === 1 || isBranch));
        setWire("ifid-jump", isJump);
        setWire("jump-muxpc", isJump);
        setWire("regs-idex1", active);
        setWire("regs-idex2", active && !isJump);
        setWire("sign-idex", active && (isLoad || isStore || d?.sigs?.ALUSrc === 1));
        setWire("ifid-rd", writesReg);
        setWire("branch-eq", isBranch);
        setWire("eq-and", isBranch);
        setWire("sign-sl2", isBranch);
        setWire("sl2-badd", isBranch);
        setWire("badd-muxpc", Boolean(d?.branchTaken));
        setWire("idex-muxa", active && !isJump);
        setWire("idex-muxb", active && !isJump && d?.sigs?.ALUSrc === 0);
        setWire("sign-muxb", active && d?.sigs?.ALUSrc === 1);
        setWire("mux-alu-a", active && !isJump);
        setWire("mux-alu-b", active && !isJump);
        setWire("alu-exmem", active && !isJump);
        setWire("store-exmem", isStore);
        setWire("idex-regdst", writesReg);
        setWire("regdst-exmem", writesReg);
        setWire("exmem-dmem", isLoad || isStore);
        setWire("exmem-dmem-w", isStore);
        setWire("exmem-memwb-alu", writesReg && !isLoad);
        setWire("dmem-memwb", isLoad);
        setWire("memwb-muxwb-mem", isLoad);
        setWire("memwb-muxwb-alu", writesReg && !isLoad);
        setWire("wb-regfile", writesReg);
        setWire("fwd-mem-a", currentFwd.some((f) => f.startsWith("EX/MEM")), true);
        setWire("fwd-wb-b", currentFwd.some((f) => f.startsWith("MEM/WB")), true);

        const setFlow = (name, on) => {
          const el = svg.querySelector(`[data-flow="${name}"]`);
          if (el) el.dataset.active = String(Boolean(on));
        };
        setFlow("if", active);
        setFlow("id", active);
        setFlow("ex", active && !isJump);
        setFlow("mem", isLoad || isStore);
        setFlow("wb", writesReg);

        Object.entries(d?.sigs || {}).forEach(([key, val]) => {
          if (key === "ALUOp") return;
          const on = val === 1;
          svg.querySelectorAll(`[data-ctrl-wire="${key}"], [data-ctrl-label="${key}"]`).forEach((el) => {
            el.dataset.active = String(on);
          });
        });
        svg.querySelectorAll(`[data-ctrl-wire="PCSrc"], [data-ctrl-label="PCSrc"]`).forEach((el) => {
          el.dataset.active = String(d?.pcSrc === 1);
        });

        const setVal = (key, text) => {
          const el = svg.querySelector(`[data-xr-val="${key}"]`);
          if (el) el.textContent = text;
        };
        setVal("pc", d ? toHex32(d.pc) : "—");
        setVal("imem", d ? (d.opcode || "—") : "—");
        setVal("imem-word", d && d.word != null ? toHex32(d.word) : "");
        setVal("ctrl", d ? `${d.cat}` : "—");
        setVal("regs-rs", d ? `${regName(d.rs)}=${toHexShort(d.rsVal)}` : "—");
        setVal("regs-rt", d ? `${regName(d.rt)}=${toHexShort(d.rtVal)}` : "—");
        setVal("regs-wr", d && writesReg ? `W:${d.writeRegName}` : "");
        setVal("imm", d ? toHexShort(d.imm32) : "—");
        setVal("alu-op", d ? `${d.aluCtrl.name}` : "—");
        setVal("alu-z", d ? `Z=${d.zeroFlag}` : "");
        setVal("alu-ctrl", d ? `${d.aluCtrl.code}` : "—");
        setVal("regdst", d ? d.writeRegName : "—");
        setVal("dmem", isLoad ? "READ" : (isStore ? "WRITE" : "—"));
        setVal("dmem-addr", d && d.memAccesses.length ? toHexShort(d.memAccesses[0].address) : "");
        setVal("hazard", currentHazard || "OK");
        setVal("fwd", currentFwd.length ? currentFwd[0] : "—");

        // Live wire badges
        setPill("pc4", d ? toHexShort(d.pc4) : "");
        setPill("rs", d ? `${regName(d.rs)}:${toHexShort(d.rsVal)}` : "");
        setPill("rt", d && d.sigs.ALUSrc === 0 ? `${regName(d.rt)}:${toHexShort(d.rtVal)}` : "");
        setPill("imm", d && (d.sigs.ALUSrc === 1 || isBranch) ? `${d.imm32 | 0}` : "");
        setPill("alu", d && !isJump ? toHexShort(d.aluResult) : "");
        setPill("wb", d && writesReg ? `${d.writeRegName}=${toHexShort(d.wbVal)}` : "");

        // Pipeline register bar texts
        const barSlot = (name, item) => {
          const el = svg.querySelector(`[data-xr-preg="${name}"]`);
          if (el) el.textContent = item ? `${item.statement}`.slice(0, 24) : "";
        };
        if (pipe) {
          barSlot("IF/ID", pipe.idInst);
          barSlot("ID/EX", pipe.exInst);
          barSlot("EX/MEM", pipe.memInst);
          barSlot("MEM/WB", pipe.wbInst);
        } else {
          barSlot("IF/ID", d);
          barSlot("ID/EX", d);
          barSlot("EX/MEM", d);
          barSlot("MEM/WB", d);
        }

        // Top stage strip pills
        const mapPipe = pipe
          ? { IF: pipe.ifInst, ID: pipe.idInst, EX: pipe.exInst, MEM: pipe.memInst, WB: pipe.wbInst }
          : { IF: d, ID: d, EX: d && !isJump ? d : null, MEM: (isLoad || isStore) ? d : null, WB: writesReg ? d : null };
        stageStrip.querySelectorAll(".xray-stage-pill").forEach((pill) => {
          const st = pill.dataset.stage;
          const item = mapPipe[st];
          pill.dataset.active = String(Boolean(item));
          pill.dataset.hazard = String(Boolean(st === "ID" && currentHazard));
          const span = pill.querySelector("span");
          if (span) span.textContent = item ? (item.opcode || "—") : "—";
        });
      }

      function renderInspector(d) {
        if (!d) {
          stepPill.textContent = "—";
          heroBox.innerHTML = `<div class="xray-empty">${escapeHtml(t("No instruction yet."))}</div>`;
          bitsBox.innerHTML = "";
          aluCard.hidden = true;
          signalsBox.innerHTML = Object.keys(computeSignals("")).map((k) => (
            `<div class="xray-sig" data-on="false"><span>${k}</span><b>0</b></div>`
          )).join("");
          regReadList.innerHTML = `<div class="xray-empty">${escapeHtml(t("No instruction yet."))}</div>`;
          regList.innerHTML = `<div class="xray-empty">${escapeHtml(t("No registers changed in this step."))}</div>`;
          memList.innerHTML = `<div class="xray-empty">${escapeHtml(t("No memory accesses in this step."))}</div>`;
          traceList.innerHTML = `<div class="xray-empty">${escapeHtml(t("No instruction yet."))}</div>`;
          renderPinned();
          return;
        }

        stepPill.textContent = t("step {step}", { step: d.step });
        const badgeLabel = d.cat === `${d.format}-TYPE` ? `${d.format}-TYPE` : `${d.format}-TYPE · ${d.cat}`;
        heroBox.innerHTML = `
          <div class="xray-hero-top"><code>${escapeHtml(d.statement || d.opcode)}</code><span class="xray-badge">${escapeHtml(badgeLabel)}</span></div>
          <div class="xray-hero-sub">${toHex32(d.pc)} → ${toHex32(d.pcAfter)}${d.word != null ? ` · ${toHex32(d.word)}` : ""}</div>
        `;

        if (d.word != null) {
          const bin = d.word.toString(2).padStart(32, "0");
          if (d.format === "R") {
            bitsBox.innerHTML = `
              <div class="bf-op"><b>op</b>${bin.slice(0, 6)}</div>
              <div class="bf-rs"><b>rs</b>${bin.slice(6, 11)}</div>
              <div class="bf-rt"><b>rt</b>${bin.slice(11, 16)}</div>
              <div class="bf-rd"><b>rd</b>${bin.slice(16, 21)}</div>
              <div class="bf-sh"><b>sh</b>${bin.slice(21, 26)}</div>
              <div class="bf-fn"><b>fn</b>${bin.slice(26)}</div>`;
          } else if (d.format === "J") {
            bitsBox.innerHTML = `
              <div class="bf-op"><b>op</b>${bin.slice(0, 6)}</div>
              <div class="bf-tgt"><b>target</b>${bin.slice(6)}</div>`;
          } else {
            bitsBox.innerHTML = `
              <div class="bf-op"><b>op</b>${bin.slice(0, 6)}</div>
              <div class="bf-rs"><b>rs</b>${bin.slice(6, 11)}</div>
              <div class="bf-rt"><b>rt</b>${bin.slice(11, 16)}</div>
              <div class="bf-imm"><b>imm</b>${bin.slice(16)}</div>`;
          }
        } else {
          bitsBox.innerHTML = "";
        }

        aluCard.hidden = false;
        aluCard.innerHTML = [
          `<b>ALU ${d.aluCtrl.name}</b> (${d.aluCtrl.code}) · ${toHexShort(d.aluA)}, ${toHexShort(d.aluB)} → <b>${toHex32(d.aluResult)}</b> (${d.aluResult | 0})`,
          `Zero=${d.zeroFlag} · PCSrc=${d.pcSrc} · ${d.sigs.RegWrite ? `WB→${d.writeRegName}=${toHexShort(d.wbVal)}` : "WB=off"}`
        ].join("<br>");

        signalsBox.innerHTML = Object.entries({ ...d.sigs, PCSrc: d.pcSrc }).map(([k, v]) => {
          const on = v === 1 || (k === "ALUOp" && v !== "--");
          return `<div class="xray-sig" data-on="${on}"><span>${k}</span><b>${v}</b></div>`;
        }).join("");

        regReadList.innerHTML = [
          `<div class="xray-list-row"><b>rs: ${regName(d.rs)}</b><span>${toHex32(d.rsVal)} (${d.rsVal | 0})</span></div>`,
          `<div class="xray-list-row"><b>rt: ${regName(d.rt)}</b><span>${toHex32(d.rtVal)} (${d.rtVal | 0})</span></div>`
        ].join("");

        regList.innerHTML = d.changedRows.length
          ? d.changedRows.map((r) => (
              `<div class="xray-list-row"><b>${r.name}</b><span>${toHex32(r.before)} → ${toHex32(r.after)}<small>${r.before | 0} → ${r.after | 0}</small></span></div>`
            )).join("")
          : `<div class="xray-empty">${escapeHtml(t("No registers changed in this step."))}</div>`;

        memList.innerHTML = d.memAccesses.length
          ? d.memAccesses.map((a) => (
              `<div class="xray-list-row"><b>${escapeHtml(a.kind || "mem")} (${a.size || 4}B)</b><span>${toHex32(a.address)} = ${toHex32(a.value)}</span></div>`
            )).join("")
          : `<div class="xray-empty">${escapeHtml(t("No memory accesses in this step."))}</div>`;

        traceList.innerHTML = [
          ["IF", `${toHex32(d.pc)} → ${d.word != null ? toHex32(d.word) : d.opcode}`],
          ["ID", `${regName(d.rs)}=${toHexShort(d.rsVal)}, ${regName(d.rt)}=${toHexShort(d.rtVal)}, imm=${d.imm32 | 0}`],
          ["EX", `${d.aluCtrl.name}(${toHexShort(d.aluA)}, ${toHexShort(d.aluB)}) = ${toHexShort(d.aluResult)} · Z=${d.zeroFlag}`],
          ["MEM", d.memAccesses.length ? `${d.memAccesses[0].kind} @ ${toHex32(d.memAccesses[0].address)}` : "—"],
          ["WB", d.sigs.RegWrite ? `${d.writeRegName} ← ${toHex32(d.wbVal)}` : "—"]
        ].map(([st, desc]) => `<div class="xray-flow-step"><b>${st}</b><span>${escapeHtml(desc)}</span></div>`).join("");

        renderPinned();
      }

      function renderAll() {
        renderDatapath(currentDecoded);
        renderInspector(currentDecoded);
      }

      function refreshUiText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
        renderAll();
      }

      function updateRuntimeInstruction(event, shouldRender = true, retainHistory = true) {
        const decoded = decodeInstruction(event, trackedRegs);
        if (retainHistory) {
          history.record(event.stepAfter | 0, {
            event: currentInfoEvent,
            decoded: currentDecoded,
            recent: recentDecoded.slice(),
            regs: new Int32Array(trackedRegs)
          });
        }
        const rc = Array.isArray(event.registerChanges) ? event.registerChanges : [];
        for (let i = 0; i + 2 < rc.length; i += 3) {
          const idx = rc[i] | 0;
          if (idx > 0 && idx < 32) trackedRegs[idx] = rc[i + 2] | 0;
        }
        currentInfoEvent = event;
        currentDecoded = decoded;
        recentDecoded = [...recentDecoded.slice(-4), decoded];
        if (shouldRender) renderAll();
      }

      connectButton.addEventListener("click", () => {
        connected = !connected;
        if (connected) seedRegisters(ctx.engine?.getSnapshot?.());
        refreshUiText();
      });
      stepButton?.addEventListener("click", () => ctx.runtimeControls?.step?.());
      backstepButton?.addEventListener("click", () => ctx.runtimeControls?.backstep?.());
      runButton?.addEventListener("click", () => ctx.runtimeControls?.go?.());
      pauseButton?.addEventListener("click", () => ctx.runtimeControls?.pause?.());
      showDataCheck.addEventListener("change", applyLayers);
      showCtrlCheck.addEventListener("change", applyLayers);
      showValsCheck.addEventListener("change", applyLayers);
      zoomInButton.addEventListener("click", () => { zoom = Math.min(2.2, zoom + 0.15); applyZoom(); });
      zoomOutButton.addEventListener("click", () => { zoom = Math.max(0.5, zoom - 0.15); applyZoom(); });
      zoomFitButton.addEventListener("click", () => { zoom = 1; applyZoom(); });
      pinClose.addEventListener("click", () => { pinnedUnit = null; renderAll(); });

      modeButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
          mode = btn.dataset.xrayMode;
          modeButtons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
          renderAll();
        });
      });

      tabButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = btn.dataset.xrayTab;
          tabButtons.forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
          panes.forEach((p) => { p.hidden = p.dataset.xrayPane !== target; });
        });
      });

      svg.addEventListener("pointermove", (event) => {
        if (!(event.target instanceof Element)) { hideTooltip(); return; }
        const unitEl = event.target.closest("[data-xr-unit]");
        if (unitEl) { showTooltip(event.clientX, event.clientY, unitTooltipData(unitEl.dataset.xrUnit)); return; }
        const hitWire = event.target.closest("[data-hit]");
        if (hitWire) { showTooltip(event.clientX, event.clientY, wireTooltipData(hitWire.dataset.hit)); return; }
        hideTooltip();
      });
      svg.addEventListener("click", (event) => {
        const unitEl = event.target instanceof Element ? event.target.closest("[data-xr-unit]") : null;
        if (!unitEl) return;
        const unit = unitEl.dataset.xrUnit;
        pinnedUnit = pinnedUnit === unit ? null : unit;
        renderAll();
      });
      svg.addEventListener("pointerleave", hideTooltip);
      root.addEventListener("wheel", hideTooltip, { passive: true });

      helpButton.addEventListener("click", () => {
        ctx.messagesPane.postMars(t("[tool] MIPS X-Ray: this browser version decodes each executed instruction and highlights active datapath units, data buses, and control signals in real time."));
      });
      closeButton.addEventListener("click", () => { hideTooltip(); shell.close(); });

      subscribeLanguageChange(refreshUiText);
      applyZoom();
      applyLayers();
      refreshUiText();

      let lastRuntimeRevision = null;
      return {
        isConnected: () => connected,
        open: shell.open,
        close: () => { hideTooltip(); shell.close(); },
        onSnapshot(snapshot) {
          if (!snapshot) return;
          const prevRev = lastRuntimeRevision;
          const nextRev = Number.isFinite(snapshot.runtimeRevision) ? (snapshot.runtimeRevision >>> 0) : null;
          if (nextRev !== null) lastRuntimeRevision = nextRev;
          const revChanged = prevRev !== null && nextRev !== null && prevRev !== nextRev;
          if ((revChanged || (snapshot.steps | 0) === 0) && (currentInfoEvent || currentDecoded || revChanged)) {
            currentInfoEvent = null;
            currentDecoded = null;
            if (Array.isArray(recentDecoded)) recentDecoded.length = 0;
            history.clear?.(snapshot.steps | 0);
            seedRegisters(snapshot);
            if (typeof renderAll === "function") renderAll();
            return;
          }
          if (!currentInfoEvent || (snapshot.steps | 0) === 0 || (snapshot.steps | 0) === (currentDecoded?.step | 0)) {
            seedRegisters(snapshot);
          }
        },
        onRuntimeEvent(event, delivery = {}) {
          if (!connected || !event) return;
          if (event.type === "backstep") {
            history.rewind(event.stepAfter | 0);
            return;
          }
          if (event.type !== "instruction") return;
          updateRuntimeInstruction(event, delivery.isLast !== false, delivery.retainHistory !== false);
          history.pruneBefore(event.historyStartStep | 0);
        },
        onRuntimeEventBatch(events, batch = {}) {
          if (!connected || !Array.isArray(events) || !events.length) return;
          const historyStart = Number.isFinite(batch.finalHistoryStartStep)
            ? Math.max(0, batch.finalHistoryStartStep | 0)
            : null;
          let instructionEvents = [];
          const flushInstructions = () => {
            if (!instructionEvents.length) return;
            let firstRetainedIndex = 0;
            if (historyStart != null) {
              firstRetainedIndex = instructionEvents.findIndex((event) => (event.stepAfter | 0) > historyStart);
              if (firstRetainedIndex < 0) firstRetainedIndex = instructionEvents.length;
            }
            for (let index = 0; index < firstRetainedIndex; index += 1) {
              updateRuntimeInstruction(instructionEvents[index], false, false);
            }
            for (let index = firstRetainedIndex; index < instructionEvents.length; index += 1) {
              updateRuntimeInstruction(instructionEvents[index], index === instructionEvents.length - 1, true);
            }
            if (firstRetainedIndex === instructionEvents.length) renderAll();
            instructionEvents = [];
          };
          for (const event of events) {
            if (!event) continue;
            if (event.type === "backstep") {
              flushInstructions();
              history.rewind(event.stepAfter | 0);
            } else if (event.type === "instruction") {
              instructionEvents.push(event);
            }
          }
          flushInstructions();
          if (historyStart != null) history.pruneBefore(historyStart);
        },
        onBackstep(event) {
          if (!connected || !event) return;
          history.rewind(event.stepAfter | 0);
        }
      };
    }
  });
})();
