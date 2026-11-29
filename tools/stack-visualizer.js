(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  function formatFallback(template, variables = {}) {
    return String(template ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
      Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match
    ));
  }

  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : formatFallback);
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-stack-visualizer-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .sv-tool { display:flex; flex-direction:column; gap:8px; height:100%; min-height:0; overflow:auto; box-sizing:border-box; padding:8px; font:12px "Segoe UI", Tahoma, sans-serif; color:var(--text); }
      .sv-toolbar { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .sv-toolbar .tool-btn { padding:4px 9px; }
      .sv-navigation { display:flex; align-items:center; gap:4px; }
      .sv-field { display:flex; align-items:center; gap:4px; font-weight:700; }
      .sv-field select, .sv-field input { font:12px Consolas, "Courier New", monospace; padding:2px 4px; border:1px solid var(--line); background:var(--surface); color:var(--text); }
      .sv-field select { max-width:128px; }
      .sv-field input { width:104px; }
      .sv-toolbar, .sv-exec, .sv-tabs, .sv-footer { flex-shrink:0; }
      .sv-toolbar .tool-btn, .sv-tabs .tool-btn { min-height:28px; }
      .sv-check { display:flex; align-items:center; gap:4px; white-space:nowrap; }
      .sv-zoom { display:flex; align-items:center; gap:4px; }
      .sv-zoom input[type="range"] { width:96px; }
      .sv-zoom .sv-zoom-label { min-width:74px; font-weight:700; color:var(--text-muted); }
      .sv-icon { min-width:26px; text-align:center; }

      .sv-exec { display:flex; align-items:center; gap:8px; flex-wrap:wrap; border:1px solid var(--line); background:var(--surface-raised); padding:4px 6px; }
      .sv-exec-group { display:flex; align-items:center; gap:3px; }
      .sv-advanced { flex-basis:100%; }
      .sv-advanced summary { cursor:pointer; width:max-content; margin-bottom:4px; }
      .sv-advanced .sv-exec-group { flex-wrap:wrap; }
      .sv-tabs { display:none; flex-wrap:wrap; gap:4px; border-bottom:1px solid var(--line); padding-bottom:4px; }
      .sv-tabs [aria-pressed="true"] { background:var(--accent-soft); border-color:var(--accent); font-weight:700; }
      .sv-workspaces {
        display:grid; flex:1 0 445px; gap:8px; min-width:0; min-height:0;
        grid-template-columns:minmax(170px, 18%) minmax(0, 1fr) minmax(218px, 25%);
        grid-template-rows:minmax(300px, 1fr) minmax(137px, 29%);
        grid-template-areas:"map memory frames" "map activity activity";
      }
      .sv-workspace { display:flex; flex-direction:column; gap:5px; min-height:0; min-width:0; }
      .sv-workspace[data-sv-panel="map"] { grid-area:map; }
      .sv-workspace[data-sv-panel="memory"] { grid-area:memory; }
      .sv-workspace[data-sv-panel="frames"] { grid-area:frames; }
      .sv-workspace[data-sv-panel="activity"] { grid-area:activity; }
      .sv-workspace[hidden] { display:none; }
      .sv-exec .tool-btn { padding:3px 8px; }
      .sv-exec .tool-btn[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); font-weight:700; }
      .sv-exec .tool-btn:disabled { opacity:.5; }
      .sv-exec-state { margin-left:auto; font:11px Consolas, "Courier New", monospace; color:var(--text-muted); }
      .sv-exec-state.is-armed { color:var(--accent); font-weight:700; }
      .sv-exec-state.is-stopped { color:var(--warn); font-weight:700; }

      .sv-main { display:flex; flex:1; flex-direction:column; gap:6px; min-height:0; }
      .sv-main .sv-detail-pane { flex:1; }
      .sv-map-pane, .sv-detail-pane { display:flex; flex-direction:column; gap:4px; min-height:0; min-width:0; }
      .sv-map-pane { border:1px solid var(--line); background:var(--surface); padding:4px; }
      .sv-map-pane canvas[data-sv="map"] { flex:1 1 0; min-height:140px; width:100%; display:block; cursor:pointer; touch-action:none; }
      .sv-pane-label { font-size:10px; text-transform:uppercase; letter-spacing:.04em; color:var(--text-faint); }

      .sv-readout { flex:0 0 auto; min-width:0; display:flex; flex-direction:column; gap:4px; }
      /* A <dl> carries a 1em block margin by default, which alone cost this
         column more height than all five readings put together. */
      .sv-vitals { margin:0; display:grid; grid-template-columns:1fr auto; gap:1px 6px; font:11px Consolas, "Courier New", monospace; }
      .sv-vitals dt { color:var(--text-faint); margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-vitals dd { margin:0; text-align:right; color:var(--text); font-weight:700; }
      .sv-vitals dd.is-warn { color:var(--warn); }
      .sv-marks { display:grid; grid-template-columns:minmax(0, 1fr); gap:3px; }
      .sv-mark {
        display:flex; align-items:center; gap:3px; padding:1px 4px; cursor:pointer; min-width:0;
        border:1px solid var(--line); background:var(--surface-raised);
        font:10px Consolas, "Courier New", monospace; color:var(--text-muted);
      }
      .sv-mark:hover { border-color:var(--accent); color:var(--text); }
      .sv-mark .sv-swatch { width:7px; height:7px; flex:0 0 7px; }
      .sv-mark b { margin-left:auto; color:var(--text); font-weight:700; overflow:hidden; text-overflow:ellipsis; }

      .sv-detail-pane canvas { flex:1; min-height:0; width:100%; display:block; background:var(--surface); outline:1px solid var(--line); outline-offset:-1px; cursor:crosshair; touch-action:none; }
      .sv-detail-pane canvas:focus { outline-color:var(--accent); }
      .sv-hint { font-size:10px; color:var(--text-faint); }
      .sv-status { display:flex; flex-wrap:wrap; gap:4px 10px; font:11px Consolas, "Courier New", monospace; color:var(--text-muted); }
      .sv-tool:not(.sv-small) .sv-status { display:none; }
      .sv-status b { color:var(--text); font-weight:700; }

      .sv-card { border:1px solid var(--line); background:var(--surface-raised); padding:6px; display:flex; flex-direction:column; gap:4px; min-height:0; }
      .sv-card > h4 { margin:0; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--text-soft); }
      .sv-card.sv-inspector { flex:0 0 40%; overflow:auto; }
      .sv-card.sv-frames { flex:1; overflow:auto; }
      .sv-decode { margin:0; font:11px Consolas, "Courier New", monospace; white-space:pre-wrap; word-break:break-word; color:var(--text); user-select:text; }
      .sv-frame-row { display:flex; gap:6px; align-items:baseline; width:100%; text-align:start; color:var(--text); background:var(--surface); padding:5px 6px; border:0; border-left:4px solid var(--line); cursor:pointer; font:11px Consolas, "Courier New", monospace; }
      .sv-frame-row:hover { background:var(--surface-inset); }
      .sv-frame-row.is-selected { background:var(--accent-soft); }
      .sv-frame-row .sv-frame-name { font-weight:700; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-frame-row .sv-frame-size { color:var(--text-muted); }
      .sv-slot {
        display:flex; gap:6px; align-items:baseline; cursor:pointer;
        width:100%; border:0; background:transparent; text-align:start; padding:4px 4px 4px 14px; font:11px Consolas, "Courier New", monospace; color:var(--text-muted);
      }
      .sv-slot:hover { background:var(--surface-inset); color:var(--text); }
      .sv-slot.is-untouched { opacity:.5; }
      .sv-slot .sv-slot-at { min-width:52px; color:var(--text-faint); }
      .sv-slot .sv-slot-reg { min-width:34px; color:var(--text); font-weight:700; }
      .sv-slot .sv-slot-value { min-width:74px; }
      .sv-slot .sv-slot-note { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-faint); }
      .sv-empty { color:var(--text-faint); font-style:italic; }

      .sv-bottom { display:flex; gap:8px; flex:1; min-height:0; }
      .sv-map-view { display:flex; flex-direction:column; flex:1; min-height:0; gap:6px; }
      .sv-map-view .sv-map-pane { flex:1 1 0; }
      .sv-spark-pane { display:flex; flex-direction:column; gap:4px; flex:0 0 clamp(165px, 33%, 320px); min-width:0; min-height:0; }
      .sv-spark-pane canvas { flex:1; min-height:0; width:100%; display:block; }
      .sv-log-pane { display:flex; flex-direction:column; gap:4px; flex:1 1 auto; min-width:0; min-height:0; }
      .sv-log-head { display:flex; align-items:center; flex-wrap:wrap; gap:5px; }
      .sv-log-head strong { font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--text-soft); }
      .sv-log-head .sv-warn-count { color:var(--warn); font-weight:700; }
      .sv-log-head .sv-filter { display:flex; gap:2px; margin-left:auto; }
      .sv-log-head .sv-filter .tool-btn { margin-left:0; padding:2px 8px; }
      .sv-log-head .tool-btn { margin-left:6px; padding:2px 8px; }
      .sv-log-head .tool-btn[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); color:var(--text); font-weight:700; }
      .sv-log { flex:1; min-height:0; overflow:auto; border:1px solid var(--line); background:var(--surface); font:11px Consolas, "Courier New", monospace; padding:2px; }
      .sv-log-row { display:flex; gap:6px; padding:1px 4px; border-left:3px solid transparent; cursor:default; }
      button.sv-log-row { width:100%; border:0; border-left:3px solid transparent; background:transparent; color:inherit; text-align:start; cursor:pointer; font:inherit; }
      .sv-log-row:hover { background:var(--surface-inset); }
      .sv-log-row .sv-log-step { color:var(--text-faint); min-width:56px; }
      .sv-log-row .sv-log-text { flex:1; white-space:pre-wrap; word-break:break-word; }
      .sv-log-row.sv-kind-call { border-left-color:#3f8fd6; }
      .sv-log-row.sv-kind-return { border-left-color:#7d6fd1; }
      .sv-log-row.sv-kind-alloc { border-left-color:#d18f3a; }
      .sv-log-row.sv-kind-store { border-left-color:#3fa06a; }
      .sv-log-row.sv-kind-load { border-left-color:#59b1a8; }
      .sv-log-row.sv-kind-warn { border-left-color:var(--warn); background:var(--warn-bg); color:var(--warn); }
      .sv-log-row.sv-kind-stop { border-left-color:var(--accent); background:var(--accent-soft); font-weight:700; }

      .sv-footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:5px; }
      .sv-footer .tool-btn { min-width:110px; }

      .sv-tool.sv-small .sv-tabs { display:flex; }
      .sv-tool.sv-small .sv-workspaces { display:flex; flex-basis:320px; }
      .sv-tool.sv-small .sv-workspace { flex:1; }
      .sv-tool.sv-small .sv-main { min-height:234px; }
      .sv-tool.sv-small .sv-inspector { flex:0 0 auto; min-height:82px; max-height:112px; }
      .sv-tool.sv-small .sv-bottom { flex-direction:column; }
      .sv-tool.sv-small .sv-spark-pane { flex:0 0 100px; }
      .sv-tool.sv-small .sv-footer .tool-btn { min-width:0; }
      .sv-tool.sv-small .sv-marks { grid-template-columns:repeat(2, minmax(0, 1fr)); }
      .sv-tool .tool-btn:focus-visible, .sv-tool button:focus-visible, .sv-tool canvas:focus-visible {
        outline:2px solid var(--accent); outline-offset:-2px;
      }
      .desktop-stacked .sv-tool .tool-btn { min-height:32px; }
    `;
    document.head.appendChild(style);
  }

  const REGISTER_NAMES = [
    "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
    "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
    "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
    "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra"
  ];
  const REG_GP = 28;
  const REG_SP = 29;
  const REG_FP = 30;
  const REG_RA = 31;

  const STORE_OPS = new Set(["sw", "sh", "sb", "swl", "swr", "sc", "swc1", "sdc1"]);
  const LOAD_OPS = new Set(["lw", "lh", "lhu", "lb", "lbu", "lwl", "lwr", "ll", "lwc1", "ldc1"]);

  // Zoom levels run from a compressed overview of a whole segment down to the
  // individual bits of one word.
  const ZOOM_LEVELS = [
    { bytesPerRow: 64, rowHeight: 8, mode: "blocks", label: "Overview" },
    { bytesPerRow: 16, rowHeight: 16, mode: "blocks", label: "Blocks" },
    { bytesPerRow: 4, rowHeight: 24, mode: "word", label: "Words" },
    { bytesPerRow: 4, rowHeight: 62, mode: "bytes", label: "Bytes" },
    { bytesPerRow: 4, rowHeight: 92, mode: "bits", label: "Bits" }
  ];

  const FRAME_COLORS = ["#4f8fd6", "#3fa06a", "#d18f3a", "#b565c9", "#59b1a8", "#c9694f"];
  const SEGMENT_COLORS = {
    reserved: "#7b8794",
    text: "#4f8fd6",
    extern: "#7d6fd1",
    data: "#3fa06a",
    heap: "#d18f3a",
    free: "#8a94a3",
    stack: "#d2553c",
    args: "#a8705f",
    ktext: "#7f8a99",
    kdata: "#69788a",
    mmio: "#b44db4"
  };

  const MAX_NARRATION = 400;
  const MAX_CELLS = 20000;
  const MAX_TRACKED_FRAMES = 4096;
  const MAX_FRAME_SLOTS = 32;
  const MAX_VISIBLE_FRAMES = 128;
  const ADDRESS_SPACE_END = 0x100000000;

  function wordAddress(address) {
    return (address & ~3) >>> 0;
  }

  function clampViewTop(address, rows, stride, descending) {
    const last = ADDRESS_SPACE_END - stride;
    const span = Math.min(last, (rows - 1) * stride);
    const aligned = Math.floor(address / stride) * stride;
    return descending ? Math.min(last, Math.max(span, aligned)) : Math.max(0, Math.min(last - span, aligned));
  }

  function linkRegister(op, operands) {
    if (op === "jal" || op === "bgezal" || op === "bltzal") return REG_RA;
    if (op !== "jalr") return 0;
    return operands.length < 2 ? REG_RA : Math.max(0, REGISTER_NAMES.indexOf(normalizeRegisterToken(operands[0])));
  }
  const MAX_SP_SAMPLES = 720;
  const MAX_DENSITY_SCAN = 60000;
  const DENSITY_REFRESH_MS = 250;

  function createBoundedRingBuffer(capacity) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new RangeError("Ring buffer capacity must be a positive safe integer.");
    }
    const values = new Array(capacity);
    let head = 0;
    let length = 0;

    function get(index) {
      return Number.isInteger(index) && index >= 0 && index < length
        ? values[(head + index) % capacity]
        : undefined;
    }

    return {
      get length() { return length; },
      get,
      at(index) {
        const offset = index < 0 ? length + index : index;
        return get(offset);
      },
      push(value) {
        if (length === capacity) {
          const removed = values[head];
          values[head] = value;
          head = (head + 1) % capacity;
          return removed;
        }
        values[(head + length) % capacity] = value;
        length += 1;
        return undefined;
      },
      pop() {
        if (length === 0) return undefined;
        const index = (head + length - 1) % capacity;
        const removed = values[index];
        values[index] = undefined;
        length -= 1;
        if (length === 0) head = 0;
        return removed;
      },
      unshift(...items) {
        if (items.length > capacity - length) {
          throw new RangeError("Ring buffer restore exceeds its capacity.");
        }
        for (let index = items.length - 1; index >= 0; index -= 1) {
          head = (head + capacity - 1) % capacity;
          values[head] = items[index];
          length += 1;
        }
        return length;
      },
      map(callback, thisArg) {
        if (typeof callback !== "function") throw new TypeError("Ring buffer map callback must be a function.");
        const result = new Array(length);
        for (let index = 0; index < length; index += 1) {
          result[index] = callback.call(thisArg, get(index), index, this);
        }
        return result;
      }
    };
  }

  function toHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  }

  function toHexByte(value) {
    return (value & 0xff).toString(16).padStart(2, "0");
  }

  function parseAddressText(text) {
    const cleaned = String(text ?? "").trim();
    if (!cleaned) return null;
    const parsed = /^0[xX][0-9a-fA-F]+$/.test(cleaned)
      ? Number.parseInt(cleaned.slice(2), 16)
      : (/^[0-9]+$/.test(cleaned) ? Number.parseInt(cleaned, 10) : Number.NaN);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0xffffffff) return null;
    return parsed >>> 0;
  }

  function parseInstruction(statement) {
    const cleaned = String(statement ?? "").split("#")[0].trim();
    if (!cleaned) return { op: "", operands: [] };
    const parts = cleaned.split(/\s+/);
    const op = (parts.shift() || "").toLowerCase();
    const operands = parts.join(" ").split(",").map((operand) => operand.trim()).filter(Boolean);
    return { op, operands };
  }

  function normalizeRegisterToken(token) {
    const match = /^\$([a-z0-9]+)$/i.exec(String(token ?? "").trim());
    if (!match) return null;
    const name = `$${match[1].toLowerCase()}`;
    if (name === "$s8") return "$fp";
    if (REGISTER_NAMES.includes(name)) return name;
    const numeric = /^\d+$/.test(match[1]) ? Number(match[1]) : -1;
    if (Number.isInteger(numeric) && numeric >= 0 && numeric < REGISTER_NAMES.length) return REGISTER_NAMES[numeric];
    return name;
  }

  // "8($sp)" -> { offset: 8, base: "$sp" }
  function parseMemoryOperand(operand) {
    const match = /^(-?(?:0[xX][0-9a-fA-F]+|\d+))?\s*\(\s*(\$[a-z0-9]+)\s*\)$/i.exec(String(operand ?? "").trim());
    if (!match) return null;
    const rawOffset = match[1] ?? "0";
    const offset = /^-?0[xX]/.test(rawOffset)
      ? Number.parseInt(rawOffset, 16)
      : Number.parseInt(rawOffset, 10);
    return {
      offset: Number.isFinite(offset) ? offset : 0,
      base: normalizeRegisterToken(match[2])
    };
  }

  function findRegisterChange(triples, index) {
    if (!Array.isArray(triples)) return null;
    for (let offset = 0; offset + 2 < triples.length; offset += 3) {
      if ((triples[offset] | 0) === index) {
        return { before: triples[offset + 1] | 0, after: triples[offset + 2] | 0 };
      }
    }
    return null;
  }

  function asciiChar(byte) {
    return byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : ".";
  }

  function wordBytes(word) {
    const value = word >>> 0;
    return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
  }

  function asciiOfWord(word) {
    return wordBytes(word).map(asciiChar).join("");
  }

  host.register({
    id: "stack-visualizer",
    label: "Stack Visualizer",
    create(ctx) {
      const shell = ctx.createToolWindowShell("stack-visualizer", "Stack Visualizer", 1060, 700, `
        <div class="sv-tool">
          <div class="sv-exec">
            <button class="tool-btn" data-sv="connect" type="button">Connect to MIPS</button>
            <span class="sv-exec-group">
              <button class="tool-btn" data-sv-run="step" type="button">Step</button>
              <button class="tool-btn" data-sv-run="backstep" type="button">Back</button>
              <button class="tool-btn" data-sv-run="go" type="button">Run</button>
              <button class="tool-btn" data-sv-run="pause" type="button">Pause</button>
            </span>
            <span class="sv-exec-state" data-sv="exec-state" role="status"></span>
            <details class="sv-advanced">
              <summary>Run until</summary>
              <div class="sv-exec-group">
                <button class="tool-btn" data-sv-until="call" type="button" aria-pressed="false">next call</button>
                <button class="tool-btn" data-sv-until="over" type="button" aria-pressed="false">step over</button>
                <button class="tool-btn" data-sv-until="finish" type="button" aria-pressed="false">frame returns</button>
                <button class="tool-btn" data-sv-until="sp" type="button" aria-pressed="false">$sp moves</button>
                <button class="tool-btn" data-sv-until="watch" type="button" aria-pressed="false">word changes</button>
                <label class="sv-check"><input type="checkbox" data-sv="break-warn"><span>Pause on warning</span></label>
              </div>
            </details>
          </div>
          <div class="sv-tabs">
            <button class="tool-btn" data-sv-view="memory" type="button" aria-pressed="true" aria-controls="sv-view-memory">Memory</button>
            <button class="tool-btn" data-sv-view="map" type="button" aria-pressed="false" aria-controls="sv-view-map">Memory space</button>
            <button class="tool-btn" data-sv-view="frames" type="button" aria-pressed="false" aria-controls="sv-view-frames">Call stack</button>
            <button class="tool-btn" data-sv-view="activity" type="button" aria-pressed="false" aria-controls="sv-view-activity">Activity</button>
          </div>
          <div class="sv-status" data-sv="status"></div>
          <div class="sv-workspaces">
          <section class="sv-workspace" id="sv-view-memory" data-sv-panel="memory">
          <div class="sv-toolbar">
            <label class="sv-field"><span>Region</span><select data-sv="segment"></select></label>
            <span class="sv-navigation">
            <label class="sv-field"><span>Address</span><input data-sv="goto" type="text" spellcheck="false" placeholder="0x7fffeffc" autocomplete="off"></label>
            <button class="tool-btn" data-sv="goto-button" type="button">Go to</button>
            </span>
            <span class="sv-zoom">
              <button class="tool-btn sv-icon" data-sv="zoom-out" type="button" aria-label="Zoom out">&minus;</button>
              <input type="range" min="0" max="4" step="1" value="2" data-sv="zoom" aria-label="Zoom">
              <button class="tool-btn sv-icon" data-sv="zoom-in" type="button" aria-label="Zoom in">+</button>
              <span class="sv-zoom-label" data-sv="zoom-label">Words</span>
            </span>
            <label class="sv-check"><input type="checkbox" data-sv="follow" checked><span>Follow $sp</span></label>
            <label class="sv-check"><input type="checkbox" data-sv="hex" checked><span>Hex values</span></label>
            <label class="sv-check"><input type="checkbox" data-sv="high-top" checked><span>High addresses on top</span></label>
          </div>
          <div class="sv-main">
            <div class="sv-detail-pane">
              <canvas data-sv="detail" tabindex="0" role="img" aria-label="Memory window: use the arrow keys to scroll and plus or minus to zoom"></canvas>
              <div class="sv-hint" data-sv="hint">Wheel scrolls &middot; Ctrl+wheel zooms &middot; click inspects a word &middot; double-click follows it as a pointer</div>
            </div>
          </div>
          </section>
          <section class="sv-workspace" id="sv-view-map" data-sv-panel="map" hidden>
          <div class="sv-map-view">
            <div class="sv-map-pane">
              <div class="sv-pane-label">Memory space</div>
              <canvas data-sv="map" role="img" aria-label="Map of the address space with the current stack pointer"></canvas>
            </div>
          <div class="sv-readout">
            <div class="sv-pane-label">Vital signs</div>
            <dl class="sv-vitals" data-sv="vitals"></dl>
            <div class="sv-marks" data-sv="marks"></div>
          </div>
          </div>
          </section>
          <section class="sv-workspace" id="sv-view-frames" data-sv-panel="frames" hidden>
            <div class="sv-card sv-inspector">
              <h4>Word inspector</h4>
              <pre class="sv-decode" data-sv="decode">Connect the tool and run a program, then click any word.</pre>
            </div>
            <div class="sv-card sv-frames">
              <h4>Call stack</h4>
              <div data-sv="frames"><div class="sv-empty">No active frames.</div></div>
            </div>
          </section>
          <section class="sv-workspace" id="sv-view-activity" data-sv-panel="activity" hidden>
          <div class="sv-bottom">
          <div class="sv-spark-pane">
            <div class="sv-pane-label">Stack depth over time</div>
            <canvas data-sv="spark" role="img" aria-label="Stack depth over time"></canvas>
          </div>
          <div class="sv-log-pane">
            <div class="sv-log-head">
              <strong>What the stack is doing</strong>
              <span class="sv-warn-count" data-sv="warn-count"></span>
              <span class="sv-filter">
                <button class="tool-btn" data-sv-filter="all" type="button" aria-pressed="true">All</button>
                <button class="tool-btn" data-sv-filter="calls" type="button" aria-pressed="false">Calls</button>
                <button class="tool-btn" data-sv-filter="memory" type="button" aria-pressed="false">Saves</button>
                <button class="tool-btn" data-sv-filter="warn" type="button" aria-pressed="false">Warnings</button>
              </span>
              <button class="tool-btn" data-sv="clear-log" type="button">Clear log</button>
            </div>
            <div class="sv-log" data-sv="log"></div>
          </div>
          </div>
          </section>
          </div>
          <div class="sv-footer">
            <button class="tool-btn" data-sv="reset" type="button">Reset</button>
            <button class="tool-btn" data-sv="help" type="button">Help</button>
            <button class="tool-btn" data-sv="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const connectButton = root.querySelector("[data-sv='connect']");
      const segmentSelect = root.querySelector("[data-sv='segment']");
      const gotoInput = root.querySelector("[data-sv='goto']");
      const zoomInput = root.querySelector("[data-sv='zoom']");
      const zoomLabel = root.querySelector("[data-sv='zoom-label']");
      const zoomInButton = root.querySelector("[data-sv='zoom-in']");
      const zoomOutButton = root.querySelector("[data-sv='zoom-out']");
      const followCheck = root.querySelector("[data-sv='follow']");
      const hexCheck = root.querySelector("[data-sv='hex']");
      const highTopCheck = root.querySelector("[data-sv='high-top']");
      const mapCanvas = root.querySelector("[data-sv='map']");
      const sparkCanvas = root.querySelector("[data-sv='spark']");
      const detailCanvas = root.querySelector("[data-sv='detail']");
      const execStateBox = root.querySelector("[data-sv='exec-state']");
      const breakWarnCheck = root.querySelector("[data-sv='break-warn']");
      const runButtons = new Map([...root.querySelectorAll("[data-sv-run]")]
        .map((button) => [button.dataset.svRun, button]));
      const untilButtons = new Map([...root.querySelectorAll("[data-sv-until]")]
        .map((button) => [button.dataset.svUntil, button]));
      const statusBox = root.querySelector("[data-sv='status']");
      const vitalsBox = root.querySelector("[data-sv='vitals']");
      const marksBox = root.querySelector("[data-sv='marks']");
      const hintBox = root.querySelector("[data-sv='hint']");
      const filterButtons = [...root.querySelectorAll("[data-sv-filter]")];
      const decodeBox = root.querySelector("[data-sv='decode']");
      const framesBox = root.querySelector("[data-sv='frames']");
      const logBox = root.querySelector("[data-sv='log']");
      const warnCountLabel = root.querySelector("[data-sv='warn-count']");
      const clearLogButton = root.querySelector("[data-sv='clear-log']");
      const resetButton = root.querySelector("[data-sv='reset']");
      const helpButton = root.querySelector("[data-sv='help']");
      const closeButton = root.querySelector("[data-sv='close']");

      const escapeHtml = typeof ctx.escapeHtml === "function"
        ? ctx.escapeHtml
        : (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
          })[character]);

      const viewButtons = [...root.querySelectorAll("[data-sv-view]")];
      const panels = [...root.querySelectorAll("[data-sv-panel]")];
      const inspector = root.querySelector(".sv-inspector");
      const memoryPane = root.querySelector(".sv-main");
      const framesPane = root.querySelector("[data-sv-panel='frames']");
      let activeView = "memory";
      let compactLayout = false;
      let detailHeight = 320;
      let frameMarkup = "";
      let marksMarkup = "";
      let connected = false;
      let latestSnapshot = null;
      let lastRuntimeRevision = null;
      let labelByAddress = new Map();
      let labelCount = -1;

      // Provenance of the words the program wrote: who wrote them, when and why.
      let cells = new Map();
      let stackWordCount = 0;
      let frames = [];
      let frameSeq = 0;
      let frameTrackingLimitReached = false;
      let narration = [];
      let narrationSeq = 0;
      let narrationEpoch = 0;
      let spSamples = createBoundedRingBuffer(MAX_SP_SAMPLES);
      let deepestSp = null;
      let warnCount = 0;
      let lastWriteAddress = null;

      let trackedSp = null;
      let trackedFp = null;
      let trackedRa = null;
      let trackedPc = null;
      let pendingTransfer = null;
      let observerCallTarget = null;

      let zoomIndex = 2;
      let viewTopAddress = null;
      let selectedAddress = null;
      let selectedFrameId = null;
      let followSp = true;
      let hexValues = true;
      let highTop = true;
      let logFilter = "all";

      let renderScheduled = false;
      let renderFailureReported = false;
      let renderedNarrationSeq = -1;
      let renderedNarrationHead = null;
      let densityCache = null;
      let densityStamp = 0;
      let detailRowMap = [];
      let mapBands = [];
      let dragPointerId = null;
      let dragOrigin = null;
      const activePointers = new Map();
      let pinchOrigin = null;

      // Execution control: an armed condition watches the running program and stops
      // it on the very next instruction once the condition holds.
      let armedStop = null;
      let armedBreakpoint = null;
      let pauseOnWarning = false;
      let watchAddress = null;
      let watchedValue = 0;
      let pendingStepOver = false;
      let observerSp = null;
      let releaseObservers = null;
      let pendingStopMessage = "";
      let lastStopReason = "";
      let pendingResume = false;
      let queuedObserverStop = null;

      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          applyInverseDelta(delta);
        }
      });

      function memoryMap() {
        const engineMap = ctx.engine?.memoryMap;
        const base = ctx.defaultMemoryMap || {};
        return { ...base, ...(engineMap || {}) };
      }

      function memoryWords() {
        if (ctx.engine?.memoryWords instanceof Map) return ctx.engine.memoryWords;
        if (latestSnapshot?.memoryWords instanceof Map) return latestSnapshot.memoryWords;
        return null;
      }

      function readWord(address) {
        if (typeof ctx.engine?.readRawWord === "function") return ctx.engine.readRawWord(wordAddress(address)) | 0;
        const words = memoryWords();
        if (!words) return 0;
        return (words.get(address >>> 0) ?? 0) | 0;
      }

      function hasWord(address) {
        const words = memoryWords();
        if (!words) return false;
        return words.has(address >>> 0) || cells.has(address >>> 0);
      }

      function readRegister(index) {
        const registers = ctx.engine?.registers;
        if (registers && index < registers.length) return registers[index] | 0;
        const rows = latestSnapshot?.registers;
        if (Array.isArray(rows)) {
          const row = rows.find((entry) => entry.index === index);
          if (row) return row.value | 0;
        }
        return 0;
      }

      function currentSp() {
        if (Number.isFinite(trackedSp)) return trackedSp >>> 0;
        return readRegister(REG_SP) >>> 0;
      }

      function currentFp() {
        if (Number.isFinite(trackedFp)) return trackedFp >>> 0;
        return readRegister(REG_FP) >>> 0;
      }

      function currentPc() {
        if (Number.isFinite(trackedPc)) return trackedPc >>> 0;
        if (Number.isFinite(latestSnapshot?.pc)) return latestSnapshot.pc >>> 0;
        return (ctx.engine?.pc ?? 0) >>> 0;
      }

      // ---------------------------------------------------------------- segments

      function buildSegments() {
        const map = memoryMap();
        const textBase = map.textBase >>> 0;
        const externBase = (map.externBase ?? map.dataSegmentBase ?? 0x10000000) >>> 0;
        const dataBase = (map.dataBase ?? 0x10010000) >>> 0;
        const heapBase = (map.heapBase ?? 0x10040000) >>> 0;
        const kernelTextBase = (map.kernelTextBase ?? map.kernelBase ?? 0x80000000) >>> 0;
        const kernelDataBase = (map.kernelDataBase ?? 0x90000000) >>> 0;
        const mmioBase = (map.mmioBase ?? 0xffff0000) >>> 0;
        const stackBase = (map.stackBase ?? map.stackPointer ?? 0x7ffffffc) >>> 0;
        const stackPointer = (map.stackPointer ?? stackBase) >>> 0;

        const stackEnd = stackBase + 4;
        const heapEnd = Math.min(stackEnd, Math.max(heapBase, Number(ctx.engine?.heapPointer) || heapBase));
        const stackFloor = Math.max(heapEnd, stackEnd - 0x400000);
        const observed = [currentSp(), deepestSp, stackPointer]
          .filter((address) => address != null && address >= stackFloor && address < stackEnd);
        const stackStart = Math.max(stackFloor, Math.min(stackPointer, ...observed));
        const stackTop = Math.min(stackEnd, Math.max(stackStart + 4, stackPointer + 4));
        const dataStart = Math.min((map.dataSegmentBase ?? externBase) >>> 0, dataBase, externBase);
        const textEnd = [dataStart, kernelTextBase, kernelDataBase, mmioBase]
          .filter((start) => start > textBase).reduce((end, start) => Math.min(end, start), 0x100000000);
        const userDataEnd = textBase > dataStart ? textBase : kernelTextBase;
        const mmioEnd = mmioBase < 0x10000
          ? 2 ** Math.ceil(Math.log2(mmioBase + 1))
          : Math.min(0x100000000, mmioBase + 0x10000);

        const regions = [
          { id: "text", label: ".text", start: textBase, end: textEnd },
          { id: "extern", label: ".extern", start: externBase, end: externBase < dataBase ? dataBase : heapBase },
          { id: "data", label: ".data", start: dataBase, end: dataBase < externBase ? externBase : heapBase },
          { id: "heap", label: "heap", start: heapBase, end: heapEnd },
          { id: "free", label: "free space", start: heapEnd, end: stackStart },
          { id: "stack", label: "stack", start: stackStart, end: stackTop },
          { id: "args", label: "Stack headroom", start: stackTop, end: stackEnd },
          { id: "free-upper", label: "free space", start: stackEnd, end: userDataEnd },
          { id: "ktext", label: ".ktext", start: kernelTextBase, end: kernelDataBase },
          { id: "kdata", label: ".kdata", start: kernelDataBase, end: mmioBase },
          { id: "mmio", label: "MMIO", start: mmioBase, end: mmioEnd }
        ].filter(({ start, end }) => end > start).sort((a, b) => a.start - b.start);
        const segments = [];
        let cursor = 0;
        for (const region of regions) {
          if (region.start > cursor) segments.push({ id: `reserved-${cursor}`, label: "reserved", start: cursor, end: region.start });
          const start = Math.max(cursor, region.start);
          if (region.end > start) segments.push({ ...region, start });
          cursor = Math.max(cursor, region.end);
        }
        if (cursor < 0x100000000) segments.push({ id: `reserved-${cursor}`, label: "reserved", start: cursor, end: 0x100000000 });
        return segments;
      }

      function segmentAt(address, segments = buildSegments()) {
        const addr = address >>> 0;
        return segments.find((segment) => addr >= segment.start && addr < segment.end) || null;
      }

      function isStackAddress(address, segments = buildSegments()) {
        const map = memoryMap();
        const stackEnd = ((map.stackBase ?? map.stackPointer) >>> 0) + 4;
        const address32 = address >>> 0;
        const region = segmentAt(address32, segments);
        if (region?.id === "stack" || region?.id === "args") return true;
        // A write just below $sp is still a stack access, but a write in the
        // middle of the user address space is not. MARS maps a 4 MiB stack.
        return region?.id === "free" && address32 >= stackEnd - 0x400000 && address32 < stackEnd;
      }

      function isPotentialStackAddress(address) {
        const map = memoryMap();
        const stackEnd = ((map.stackBase ?? map.stackPointer) >>> 0) + 4;
        const address32 = address >>> 0;
        // Stack and argument regions, plus the adjacent free-space warning
        // window, are all confined to the final 4 MiB below stackEnd.
        return address32 >= stackEnd - 0x400000 && address32 < stackEnd;
      }

      function labelFor(address) {
        return labelByAddress.get(address >>> 0) || null;
      }

      // A new program often has the same number of labels as the previous one, so
      // the count alone cannot decide whether the symbol table is still current.
      function syncLabels(snapshot, force = false) {
        const rows = Array.isArray(snapshot?.labels) ? snapshot.labels : null;
        if (rows) {
          if (!force && rows.length === labelCount) return;
          labelByAddress = new Map(rows.map((entry) => [Number(entry.address) >>> 0, String(entry.label)]));
          labelCount = rows.length;
          return;
        }
        const engineLabels = ctx.engine?.program?.labels;
        if (engineLabels instanceof Map && (force || engineLabels.size !== labelCount)) {
          labelByAddress = new Map([...engineLabels.entries()].map(([label, address]) => [address >>> 0, label]));
          labelCount = engineLabels.size;
        }
      }

      // ------------------------------------------------------------ tracked state

      function resetTracking(preserveView = true) {
        history.clear(Number(latestSnapshot?.steps) | 0);
        cells = new Map();
        stackWordCount = 0;
        frames = [];
        frameSeq = 0;
        frameTrackingLimitReached = false;
        narration = [];
        narrationSeq = 0;
        spSamples = createBoundedRingBuffer(MAX_SP_SAMPLES);
        deepestSp = null;
        warnCount = 0;
        lastWriteAddress = null;
        trackedSp = readRegister(REG_SP) >>> 0;
        trackedFp = readRegister(REG_FP) >>> 0;
        trackedRa = readRegister(REG_RA) >>> 0;
        trackedPc = (latestSnapshot?.pc ?? ctx.engine?.pc ?? 0) >>> 0;
        pendingTransfer = null;
        observerCallTarget = null;
        densityCache = null;
        if (isStackAddress(trackedSp)) {
          deepestSp = trackedSp;
          spSamples.push({ step: Number(latestSnapshot?.steps) || 0, sp: trackedSp });
        }
        selectedFrameId = null;
        renderedNarrationSeq = -1;
        renderedNarrationHead = null;
        if (!preserveView) {
          selectedAddress = null;
          viewTopAddress = null;
        }
      }

      function createDelta() {
        return {
          cells: new Map(),
          framesPushed: 0,
          framesPopped: [],
          frameSeq,
          frameTrackingLimitReached,
          narrationAdded: 0,
          narrationShifted: [],
          narrationSeq,
          narrationEpoch,
          spAdded: 0,
          spShifted: [],
          trackedSp,
          trackedFp,
          trackedRa,
          trackedPc,
          pendingTransfer,
          deepestSp,
          warnCount,
          lastWriteAddress
        };
      }

      function applyInverseDelta(delta) {
        if (!delta) return;
        delta.cells.forEach((previous, address) => {
          setCell(address, previous);
        });
        if (delta.narrationEpoch === narrationEpoch) {
          narration.length = Math.max(0, narration.length - delta.narrationAdded);
          narration.unshift(...delta.narrationShifted);
          narrationSeq = delta.narrationSeq;
          warnCount = delta.warnCount;
        }
        if (delta.spAdded > 0) {
          for (let index = 0; index < delta.spAdded; index += 1) spSamples.pop();
        }
        if (delta.spShifted.length) spSamples.unshift(...delta.spShifted);
        if (delta.framesPushed > 0) frames.length = Math.max(0, frames.length - delta.framesPushed);
        if (delta.framesPopped.length) frames.push(...delta.framesPopped);
        frameSeq = delta.frameSeq;
        frameTrackingLimitReached = delta.frameTrackingLimitReached === true;
        trackedSp = delta.trackedSp;
        trackedFp = delta.trackedFp;
        trackedRa = delta.trackedRa;
        trackedPc = delta.trackedPc;
        pendingTransfer = delta.pendingTransfer;
        deepestSp = delta.deepestSp;
        lastWriteAddress = delta.lastWriteAddress;
        renderedNarrationSeq = -1;
      }

      function setCell(address, entry) {
        const addr = address >>> 0;
        const previous = cells.get(addr);
        const wasStack = previous?.stack === true;
        const isStack = entry?.stack === true;
        if (wasStack !== isStack) stackWordCount += isStack ? 1 : -1;
        if (entry == null) cells.delete(addr);
        else cells.set(addr, entry);
      }

      function recordCell(delta, address, entry) {
        const addr = address >>> 0;
        if (!cells.has(addr) && cells.size >= MAX_CELLS) return;
        if (delta && !delta.cells.has(addr)) delta.cells.set(addr, cells.get(addr) ?? null);
        setCell(addr, entry);
      }

      function pushNarration(delta, entry) {
        narrationSeq += 1;
        narration.push({ seq: narrationSeq, ...entry });
        if (delta) delta.narrationAdded += 1;
        while (narration.length > MAX_NARRATION) {
          const removed = narration.shift();
          if (delta && removed.seq <= delta.narrationSeq) delta.narrationShifted.push(removed);
          else if (delta) delta.narrationAdded -= 1;
        }
        if (entry.kind === "warn") {
          warnCount += 1;
          requestWarningStop(entry.text);
        }
      }

      function pushSpSample(delta, step, sp) {
        const removed = spSamples.push({ step: step | 0, sp: sp >>> 0 });
        if (delta) delta.spAdded += 1;
        if (removed && delta) delta.spShifted.push(removed);
      }

      // ------------------------------------------------------------ event decoding

      function frameName(address) {
        return labelFor(address) || toHex32(address);
      }

      function createFrameRegionLookup(regions) {
        const source = Array.isArray(regions) ? regions : [];
        const validRegions = [];
        let orderedAndDisjoint = true;
        let previousLow = Number.POSITIVE_INFINITY;
        let previousHigh = Number.POSITIVE_INFINITY;
        for (const region of source) {
          if (!region || !(region.size >= 4)) continue;
          if (region.low > previousLow || region.high > previousHigh
              || (validRegions.length && previousLow <= region.high)) {
            orderedAndDisjoint = false;
          }
          previousLow = region.low;
          previousHigh = region.high;
          validRegions.push(region);
        }

        function find(address, reverse = false) {
          const target = address >>> 0;
          if (orderedAndDisjoint) {
            // Frames are stored outer-to-inner while the MIPS stack grows down.
            // Their non-overlapping ranges therefore have descending bounds.
            let start = 0;
            let end = validRegions.length;
            while (start < end) {
              const middle = (start + end) >>> 1;
              if (validRegions[middle].low > target) start = middle + 1;
              else end = middle;
            }
            const region = validRegions[start];
            return region && target <= region.high ? region : null;
          }

          // Broken/unusual stack motion can make regions overlap or reorder.
          // Keep the established outermost/innermost selection in that case.
          if (reverse) {
            for (let index = source.length - 1; index >= 0; index -= 1) {
              const region = source[index];
              if (region?.size >= 4 && target >= region.low && target <= region.high) return region;
            }
            return null;
          }
          return source.find((region) => region?.size >= 4 && target >= region.low && target <= region.high) || null;
        }

        return { find };
      }

      function activeFrame() {
        return frames.length ? frames[frames.length - 1] : null;
      }

      function frameRegions() {
        const sp = currentSp();
        const segments = buildSegments();
        return frames.map((frame, index) => {
          const upper = frame.spAtCall;
          const lower = index + 1 < frames.length ? frames[index + 1].spAtCall : sp;
          const low = Math.min(upper, lower);
          const valid = isStackAddress(upper, segments) && isStackAddress(lower, segments);
          return { frame, low, high: upper - 4, size: valid ? upper - low : null };
        });
      }

      function frameForAddress(address) {
        const addr = address >>> 0;
        const regions = frameRegions();
        for (let index = regions.length - 1; index >= 0; index -= 1) {
          const region = regions[index];
          if (region.size >= 4 && addr >= region.low && addr <= region.high) return region;
        }
        return null;
      }

      function describeSpOffset(address) {
        const sp = currentSp();
        const addr = address >>> 0;
        if (addr === sp) return "$sp";
        const delta = addr - sp;
        if (delta > 0 && delta < 0x10000) return `$sp+${delta}`;
        const fp = currentFp();
        if (fp !== 0) {
          const fpDelta = addr - fp;
          if (fpDelta >= 0 && fpDelta < 0x10000) return fpDelta === 0 ? "$fp" : `$fp+${fpDelta}`;
        }
        return null;
      }

      function stackPointerWarning(sp, segments = buildSegments()) {
        if (sp % 4 !== 0) {
          return t("$sp is no longer word aligned ({address}); MIPS loads and stores of words will trap.", {
            address: toHex32(sp)
          });
        }
        if (!isStackAddress(sp, segments)) return t("$sp is outside the stack region.");
        return null;
      }

      function handleInstructionEvent(event, retainHistory) {
        const step = event.stepAfter | 0;
        const delta = retainHistory ? history.ensure(step, createDelta) : null;
        const parsed = event.opcode
          ? { op: event.opcode, operands: event.instructionOperands || [] }
          : parseInstruction(event.executedInstruction);
        const spChange = findRegisterChange(event.registerChanges, REG_SP);
        const fpChange = findRegisterChange(event.registerChanges, REG_FP);
        const raChange = findRegisterChange(event.registerChanges, REG_RA);
        const accesses = Array.isArray(event.memoryAccesses) ? event.memoryAccesses : [];
        const segments = spChange || accesses.length || deepestSp == null ? buildSegments() : null;
        const spBefore = Number.isFinite(trackedSp) ? trackedSp >>> 0 : (spChange ? spChange.before >>> 0 : currentSp());

        if (spChange) trackedSp = spChange.after >>> 0;
        if (fpChange) trackedFp = fpChange.after >>> 0;
        if (raChange) trackedRa = raChange.after >>> 0;
        else if (!Number.isFinite(trackedRa)) trackedRa = readRegister(REG_RA) >>> 0;
        trackedPc = event.pcAfter >>> 0;

        const sp = currentSp();
        if ((spChange || deepestSp == null) && isStackAddress(sp, segments) && (deepestSp == null || sp < deepestSp)) deepestSp = sp;

        // 1. Stack pointer movement: the frame being reserved or released.
        if (spChange && spChange.after !== spChange.before) {
          const moved = sp - spBefore;
          const isStack = isStackAddress(sp, segments) && isStackAddress(spBefore, segments);
          if (isStack) pushSpSample(delta, step, sp);
          if (isStack) {
            pushNarration(delta, {
              step,
              kind: "alloc",
              address: sp,
              text: moved < 0
                ? t("{instruction} — reserved {bytes} bytes ({words} word(s)): $sp {from} → {to}", {
                    instruction: event.executedInstruction || "$sp change",
                    bytes: Math.abs(moved),
                    words: Math.abs(moved) / 4,
                    from: toHex32(spChange.before),
                    to: toHex32(spChange.after)
                  })
                : t("{instruction} — released {bytes} bytes ({words} word(s)): $sp {from} → {to}", {
                    instruction: event.executedInstruction || "$sp change",
                    bytes: Math.abs(moved),
                    words: Math.abs(moved) / 4,
                    from: toHex32(spChange.before),
                    to: toHex32(spChange.after)
                  })
            });
          }
          const warning = stackPointerWarning(sp, segments);
          if (warning) pushNarration(delta, { step, kind: "warn", address: sp, text: warning });
        }

        // 2. Memory traffic that touches the stack.
        const storedRegister = STORE_OPS.has(parsed.op) ? normalizeRegisterToken(parsed.operands[0]) : null;
        const loadedRegister = LOAD_OPS.has(parsed.op) ? normalizeRegisterToken(parsed.operands[0]) : null;
        const memoryOperand = parseMemoryOperand(parsed.operands[1]);

        accesses.forEach((access) => {
          const address = access.address >>> 0;
          const firstWord = wordAddress(address);
          const size = Math.max(1, access.size || 1);
          const lastWord = wordAddress(address + size - 1);
          const inStack = isStackAddress(firstWord, segments);
          const accessValue = size <= 4 && (access.accessCount ?? 1) === 1
            ? toHex32(access.value)
            : t("{bytes} B", { bytes: size });

          if (access.kind === "write") {
            lastWriteAddress = lastWord;
            const count = Math.min(MAX_CELLS, ((lastWord - firstWord) >>> 0) / 4 + 1);
            for (let index = 0; index < count; index += 1) {
              const word = (firstWord + index * 4) >>> 0;
              recordCell(delta, word, {
                step,
                pc: event.executedAddress >>> 0,
                instruction: event.executedInstruction || "",
                register: storedRegister,
                base: memoryOperand?.base ?? null,
                frameId: activeFrame()?.id ?? 0,
                stack: isStackAddress(word, segments)
              });
            }
            if (!inStack) return;

            pushNarration(delta, {
              step,
              kind: "store",
              address: firstWord,
              text: t("{instruction} — stored {source} = {value} at {address}{position}", {
                instruction: event.executedInstruction || parsed.op,
                source: storedRegister || t("a value"),
                value: accessValue,
                address: toHex32(address),
                position: describeSpOffset(firstWord) ? ` (${describeSpOffset(firstWord)})` : ""
              })
            });
            if (address < sp) {
              pushNarration(delta, {
                step,
                kind: "warn",
                address: firstWord,
                text: t("Wrote {address} below $sp ({sp}): that area is not reserved and any call may overwrite it.", {
                  address: toHex32(address),
                  sp: toHex32(sp)
                })
              });
            }
            return;
          }

          if (!inStack) return;
          pushNarration(delta, {
            step,
            kind: "load",
            address: firstWord,
            text: t("{instruction} — loaded {value} from {address}{position} into {target}", {
              instruction: event.executedInstruction || parsed.op,
              value: accessValue,
              address: toHex32(address),
              position: describeSpOffset(firstWord) ? ` (${describeSpOffset(firstWord)})` : "",
              target: loadedRegister || t("a register")
            })
          });
          if (address < sp) {
            pushNarration(delta, {
              step,
              kind: "warn",
              address: firstWord,
              text: t("Read {address} below $sp ({sp}): this address is outside the currently reserved stack.", {
                address: toHex32(address),
                sp: toHex32(sp)
              })
            });
          }
        });

        const previousTransfer = pendingTransfer;
        pendingTransfer = null;
        if (!event.exception && !event.interrupt) {
          if (previousTransfer && (event.pcAfter >>> 0) === previousTransfer.target) {
            applyTransfer(previousTransfer, delta, step, sp);
          }
          if (Number.isFinite(event.controlTransferTarget)) {
            const link = linkRegister(parsed.op, parsed.operands);
            const transfer = {
              op: parsed.op,
              target: event.controlTransferTarget >>> 0,
              returnAddress: link === REG_RA ? trackedRa : (findRegisterChange(event.registerChanges, link)?.after
                ?? ((event.executedAddress + (event.controlTransferPending ? 8 : 4)) >>> 0)),
              link,
              instruction: event.executedInstruction,
              callSite: event.executedAddress >>> 0
            };
            if (event.controlTransferPending) pendingTransfer = transfer;
            else applyTransfer(transfer, delta, step, sp);
          }
        }

      }

      function applyTransfer(transfer, delta, step, sp) {
        const { op, target, link, instruction, callSite } = transfer;
        if (frameTrackingLimitReached) return;
        const isCall = link > 0;
        const isJump = op === "j" || op === "jr" || op === "jalr";
        if (target != null && isJump && !isCall && frames.length) {
          for (let index = frames.length - 1; index >= 0; index -= 1) {
            if (frames[index].returnAddress !== target) continue;
            const removed = frames.splice(index);
            if (delta) delta.framesPopped.unshift(...removed);
            const returned = removed[0];
            if (returned.spAtCall !== sp) {
              pushNarration(delta, {
                step,
                kind: "warn",
                address: sp,
                text: t("{name} returned with $sp at {actual} instead of {expected}: the frame was not fully released.", {
                  name: returned.name,
                  actual: toHex32(sp),
                  expected: toHex32(returned.spAtCall)
                })
              });
            }
            pushNarration(delta, {
              step,
              kind: "return",
              address: sp,
              text: t("{instruction} — returned from {name} to {address}; {count} frame(s) closed, depth is now {depth}", {
                instruction: instruction || "return",
                name: returned.name,
                address: toHex32(target),
                count: removed.length,
                depth: frames.length
              })
            });
            break;
          }
        }

        if (isCall) {
          if (frames.length >= MAX_TRACKED_FRAMES) {
            frameTrackingLimitReached = true;
            pushNarration(delta, {
              step,
              kind: "warn",
              address: sp,
              text: t("Stack frame tracking reached the {limit}-frame safety limit; deeper calls are no longer tracked until reset.", {
                limit: MAX_TRACKED_FRAMES
              })
            });
            return;
          }
          const returnAddress = transfer.returnAddress >>> 0;
          frameSeq += 1;
          frames.push({
            id: frameSeq,
            name: frameName(target),
            target,
            callSite,
            returnAddress,
            spAtCall: sp
          });
          if (delta) delta.framesPushed += 1;
          pushNarration(delta, {
            step,
            kind: "call",
            address: sp,
            text: t("{instruction} — called {name}; $ra = {ra}, $sp = {sp}, depth is now {depth}", {
              instruction: instruction || "call",
              name: frameName(target),
              ra: toHex32(returnAddress),
              sp: toHex32(sp),
              depth: frames.length
            })
          });
          if (frames.length === 40) {
            pushNarration(delta, {
              step,
              kind: "warn",
              address: sp,
              text: t("Call depth reached {depth}: deep recursion consumes one frame per call and can exhaust the stack.", {
                depth: frames.length
              })
            });
          }
        }

      }

      // --------------------------------------------------------- execution control

      // A breakpoint is how the runtime already stops a run cleanly, so an armed
      // condition turns into a one-shot breakpoint on the next instruction.
      function placeBreakpoint(address) {
        const engine = ctx.engine;
        const target = address >>> 0;
        if (!engine || typeof engine.toggleBreakpoint !== "function") return;
        clearArmedBreakpoint();
        const owned = engine.breakpoints instanceof Set ? !engine.breakpoints.has(target) : true;
        if (owned) engine.toggleBreakpoint(target);
        armedBreakpoint = { address: target, owned };
      }

      function clearArmedBreakpoint() {
        const engine = ctx.engine;
        if (!armedBreakpoint) return;
        if (armedBreakpoint.owned
          && engine?.breakpoints instanceof Set
          && engine.breakpoints.has(armedBreakpoint.address)) {
          engine.toggleBreakpoint(armedBreakpoint.address);
        }
        armedBreakpoint = null;
      }

      function stopAtNextInstruction() {
        const nextPc = (ctx.engine?.pc ?? 0) >>> 0;
        placeBreakpoint(nextPc);
      }

      function armedLabel(kind, detail = {}) {
        switch (kind) {
          case "call": return t("next call");
          case "over": return t("step over");
          case "finish": return t("{name} returns", { name: detail.name || t("the current frame") });
          case "sp": return t("$sp moves");
          case "watch": return t("{address} changes", { address: toHex32(detail.address >>> 0) });
          default: return t("condition");
        }
      }

      function updateExecState() {
        const running = ctx.runtimeControls?.isRunning?.() === true;
        untilButtons.forEach((button, kind) => {
          button.setAttribute("aria-pressed", armedStop?.kind === kind ? "true" : "false");
          button.disabled = !connected || latestSnapshot?.assembled !== true || latestSnapshot.halted
            || (running && armedStop?.kind !== kind)
            || (kind === "finish" && !activeFrame())
            || (kind === "watch" && selectedAddress == null);
        });
        runButtons.forEach((button, kind) => {
          if (kind === "pause") button.disabled = !running;
          else if (kind === "backstep") button.disabled = running || !(latestSnapshot?.backstepDepth > 0);
          else button.disabled = running || latestSnapshot?.assembled !== true || latestSnapshot.halted;
        });
        if (armedStop) {
          execStateBox.className = "sv-exec-state is-armed";
          execStateBox.textContent = t("waiting for: {condition}", { condition: armedStop.label });
          return;
        }
        if (lastStopReason) {
          execStateBox.className = "sv-exec-state is-stopped";
          execStateBox.textContent = lastStopReason;
          return;
        }
        execStateBox.className = "sv-exec-state";
        execStateBox.textContent = connected ? "" : t("not connected");
      }

      function reportStop(message) {
        keepToolVisible();
        lastStopReason = message;
        pushNarration(null, { step: Number(latestSnapshot?.steps) | 0, kind: "stop", text: message });
        ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer paused: {reason}", { reason: message })}\n`);
        updateExecState();
        scheduleRender();
      }

      function cancelArmedStop(silent = false) {
        clearArmedBreakpoint();
        armedStop = null;
        pendingStepOver = false;
        queuedObserverStop = null;
        observerCallTarget = null;
        if (!silent) updateExecState();
      }

      // Running a program focuses the main window, which on mobile replaces the
      // whole screen; a tool that drives execution has to come back to the front.
      function keepToolVisible() {
        if (ctx.desktop?.classList?.contains("desktop-stacked") !== true) return;
        try {
          ctx.windowManager?.show?.(root.id);
        } catch {
          // Panel selection is best effort.
        }
      }

      function requestImmediateStop(message) {
        armedStop = null;
        stopAtNextInstruction();
        pendingStopMessage = message;
      }

      // Diagnostics found while decoding an event stop the program too, one event
      // batch later than the observers above.
      function requestWarningStop(text) {
        if (!pauseOnWarning || pendingStopMessage) return;
        // While stepping the user is already in control; there is nothing to halt.
        if (ctx.runtimeControls?.isRunning?.() !== true) {
          lastStopReason = text;
          updateExecState();
          return;
        }
        requestImmediateStop(text);
      }

      // Observers run inside the engine, so a condition is evaluated the moment it
      // happens instead of one event batch later.
      function installObservers() {
        const engine = ctx.engine;
        if (!engine || releaseObservers) return;
        const disposers = [];
        observerSp = currentSp();

        // Inside a memory observer the engine has not advanced the program counter
        // yet, so the stop is queued and armed when the instruction finishes.
        const armAt = (nextPc, message) => {
          armedStop = null;
          placeBreakpoint(nextPc);
          pendingStopMessage = message;
        };

        if (typeof engine.registerInstructionObserver === "function") {
          disposers.push(engine.registerInstructionObserver((detail) => {
            const nextPc = detail?.pc >>> 0;
            if (queuedObserverStop) {
              const message = queuedObserverStop;
              queuedObserverStop = null;
              armAt(nextPc, message);
              return;
            }
            const spNow = engine.registers ? engine.registers[REG_SP] >>> 0 : observerSp;
            const previousSp = observerSp;
            observerSp = spNow;
            if (pauseOnWarning && spNow !== previousSp) {
              const warning = stackPointerWarning(spNow);
              if (warning) {
                armAt(nextPc, warning);
                return;
              }
            }
            if (!armedStop) return;
            if (armedStop.kind === "call") {
              const priorTarget = observerCallTarget;
              observerCallTarget = null;
              if (detail.exception || detail.interrupt) return;
              if (priorTarget != null && nextPc === priorTarget) {
                armAt(nextPc, t("next call"));
                return;
              }
              const parsed = parseInstruction(detail.executedInstruction);
              if (linkRegister(parsed.op, parsed.operands) && Number.isFinite(detail.controlTransferTarget)) {
                if (detail.controlTransferPending) observerCallTarget = detail.controlTransferTarget >>> 0;
                else armAt(nextPc, t("stopped at a call: {instruction}", { instruction: detail.executedInstruction }));
              }
              return;
            }
            if (armedStop.kind === "sp" && spNow !== previousSp) {
              armAt(nextPc, t("$sp moved {from} → {to}", {
                from: toHex32(previousSp),
                to: toHex32(spNow)
              }));
            }
          }));
        }

        if (typeof engine.registerMemoryObserver === "function") {
          disposers.push(engine.registerMemoryObserver({
            start: 0,
            end: 0xffffffff,
            onRead(access) {
              const sp = engine.registers[REG_SP] >>> 0;
              if (
                !queuedObserverStop
                && pauseOnWarning
                && access.address < sp
                && isPotentialStackAddress(access.address)
                && isStackAddress(access.address)
              ) {
                queuedObserverStop = t("Read {address} below $sp ({sp}): this address is outside the currently reserved stack.", {
                  address: toHex32(access.address), sp: toHex32(sp)
                });
              }
            },
            onWrite(access) {
              if (queuedObserverStop) return;
              const firstWord = wordAddress(access.address);
              const lastByte = access.address + access.size - 1;
              if (armedStop?.kind === "watch" && access.address <= watchAddress + 3 && lastByte >= watchAddress) {
                const value = readWord(watchAddress);
                if (value !== watchedValue) {
                  queuedObserverStop = t("{address} changed from {before} to {after}", {
                    address: toHex32(watchAddress), before: toHex32(watchedValue), after: toHex32(value)
                  });
                  return;
                }
              }
              // Same rule as the narrated diagnostic, checked early enough to stop
              // the program on the offending instruction.
              if (!pauseOnWarning) return;
              if (
                access.address < (engine.registers[REG_SP] >>> 0)
                && isPotentialStackAddress(firstWord)
                && isStackAddress(firstWord)
              ) {
                queuedObserverStop = t("wrote {address} below $sp", { address: toHex32(access.address) });
              }
            }
          }));
        }

        releaseObservers = () => {
          disposers.forEach((dispose) => {
            try {
              dispose();
            } catch {
              // A tool must never break engine teardown.
            }
          });
        };
      }

      function removeObservers() {
        if (!releaseObservers) return;
        releaseObservers();
        releaseObservers = null;
      }

      function armStop(kind) {
        if (!connected) {
          ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer: connect the tool before driving execution.")}\n`);
          return;
        }
        if (armedStop?.kind === kind) {
          cancelArmedStop();
          return;
        }
        cancelArmedStop(true);
        lastStopReason = "";

        if (kind === "finish") {
          const frame = activeFrame();
          if (!frame) {
            ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer: no open frame to return from.")}\n`);
            updateExecState();
            return;
          }
          armedStop = { kind, label: armedLabel(kind, { name: frame.name }), frameId: frame.id };
          placeBreakpoint(frame.returnAddress);
          pendingStopMessage = t("{name} returned to {address}", {
            name: frame.name,
            address: toHex32(frame.returnAddress)
          });
          updateExecState();
          ctx.runtimeControls?.go?.();
          keepToolVisible();
          return;
        }

        if (kind === "watch") {
          if (selectedAddress == null) {
            ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer: select a word first, then watch it.")}\n`);
            updateExecState();
            return;
          }
          watchAddress = wordAddress(selectedAddress);
          watchedValue = readWord(watchAddress);
          armedStop = { kind, label: armedLabel(kind, { address: watchAddress }) };
          installObservers();
          updateExecState();
          ctx.runtimeControls?.go?.();
          keepToolVisible();
          return;
        }

        if (kind === "over") {
          // One step first: if it opened a frame, run on until that frame returns.
          armedStop = { kind, label: armedLabel(kind), depth: frames.length };
          pendingStepOver = true;
          updateExecState();
          ctx.runtimeControls?.step?.();
          keepToolVisible();
          return;
        }

        armedStop = { kind, label: armedLabel(kind) };
        installObservers();
        observerSp = currentSp();
        updateExecState();
        ctx.runtimeControls?.go?.();
        keepToolVisible();
      }

      // "Step over" needs the step to finish before it can tell whether a frame was
      // opened, so the follow-up run is scheduled outside the command that ran it.
      function resolveStepOver() {
        if (!pendingStepOver) return;
        if (pendingTransfer?.link > 0 && !pendingResume) {
          pendingResume = true;
          window.setTimeout(() => {
            pendingResume = false;
            if (pendingStepOver) ctx.runtimeControls?.step?.();
            keepToolVisible();
          }, 0);
          return;
        }
        if (pendingResume) return;
        pendingStepOver = false;
        const opened = armedStop && frames.length > (armedStop.depth | 0) ? activeFrame() : null;
        if (!opened) {
          cancelArmedStop(true);
          lastStopReason = t("stepped one instruction; there was no call to step over");
          updateExecState();
          scheduleRender();
          return;
        }
        armedStop = { kind: "over", label: armedLabel("finish", { name: opened.name }), frameId: opened.id };
        placeBreakpoint(opened.returnAddress);
        pendingStopMessage = t("stepped over {name}, back at {address}", {
          name: opened.name,
          address: toHex32(opened.returnAddress)
        });
        updateExecState();
        pendingResume = true;
        window.setTimeout(() => {
          pendingResume = false;
          if (armedStop?.kind === "over") ctx.runtimeControls?.go?.();
          keepToolVisible();
        }, 0);
      }

      // Called once the runtime has actually come to a stop.
      function settleAfterStop() {
        if (pendingResume || ctx.runtimeControls?.isRunning?.() === true) return;
        if (armedBreakpoint && (ctx.engine?.pc >>> 0) === armedBreakpoint.address) {
          const frameStillOpen = armedStop?.frameId != null && frames.some(({ id }) => id === armedStop.frameId);
          if (frameStillOpen && armedBreakpoint.owned && !latestSnapshot?.halted) {
            const condition = armedStop;
            pendingResume = true;
            window.setTimeout(() => {
              pendingResume = false;
              if (armedStop === condition) {
                ctx.runtimeControls?.go?.();
                keepToolVisible();
              }
            }, 0);
            return;
          }
          clearArmedBreakpoint();
          armedStop = null;
          const message = frameStillOpen ? t("execution stopped before the condition was reached")
            : pendingStopMessage || t("reached the armed condition");
          pendingStopMessage = "";
          reportStop(message);
          return;
        }
        if ((armedStop || armedBreakpoint) && !pendingStepOver) {
          // The program halted or the user intervened before the condition held.
          cancelArmedStop(true);
          pendingStopMessage = "";
          lastStopReason = t("execution stopped before the condition was reached");
          updateExecState();
        }
      }

      // -------------------------------------------------------------- canvas setup

      function prepareCanvas(canvas) {
        const ratio = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        // The canvases have no border or padding, so this is also the drawing
        // area. Rounding it in CSS pixels would make the browser rescale it.
        const width = Math.max(1, rect.width);
        const height = Math.max(1, rect.height);
        const pixelWidth = Math.round(width * ratio);
        const pixelHeight = Math.round(height * ratio);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        const context = canvas.getContext("2d");
        context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
        context.clearRect(0, 0, width, height);
        return { context, width, height };
      }

      function themeColors() {
        const style = window.getComputedStyle(root);
        const read = (name, fallback) => {
          const value = style.getPropertyValue(name).trim();
          return value || fallback;
        };
        return {
          surface: read("--surface", "#ffffff"),
          raised: read("--surface-raised", "#f7fbff"),
          inset: read("--surface-inset", "#e7edf5"),
          line: read("--line", "#9db0c8"),
          lineSoft: read("--line-soft", "#b7c4d4"),
          text: read("--text", "#24354b"),
          muted: read("--text-muted", "#4e5a69"),
          faint: read("--text-faint", "#7c8794"),
          accent: read("--accent", "#2f6ea9"),
          highlight: read("--highlight", "#fff6b2"),
          warn: read("--warn", "#8f5a13")
        };
      }

      function frameColor(frameId) {
        if (!frameId) return SEGMENT_COLORS.stack;
        return FRAME_COLORS[(frameId - 1) % FRAME_COLORS.length];
      }

      function withAlpha(color, alpha) {
        const hex = String(color).replace("#", "");
        if (hex.length !== 6) return color;
        const value = Number.parseInt(hex, 16);
        return `rgba(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${alpha})`;
      }

      // --------------------------------------------------------------- memory map

      function computeDensity(segments, buckets) {
        const now = performance.now();
        const key = `${buckets}:${segments.map(({ id, start, end }) => `${id}:${start}:${end}`).join(",")}`;
        // Both exits hand back the whole record: returning just the bucket array
        // on a cache hit left the caller without the per-segment totals.
        if (densityCache && now - densityStamp < DENSITY_REFRESH_MS && densityCache.key === key) {
          return densityCache;
        }
        const data = segments.map(() => new Float32Array(buckets));
        // The same scan answers "how much of this segment has the program actually
        // touched", which the band labels report next to the density strip.
        const touched = segments.map(() => 0);
        let truncated = false;
        const words = memoryWords();
        if (words) {
          let scanned = 0;
          for (const address of words.keys()) {
            if (scanned >= MAX_DENSITY_SCAN) { truncated = true; break; }
            scanned += 1;
            const addr = address >>> 0;
            for (let index = 0; index < segments.length; index += 1) {
              const segment = segments[index];
              if (addr < segment.start || addr >= segment.end) continue;
              const span = segment.end - segment.start;
              const bucket = Math.min(buckets - 1, Math.floor(((addr - segment.start) / span) * buckets));
              data[index][bucket] += 1;
              touched[index] += 1;
              break;
            }
          }
        }
        densityCache = { key, data, touched, truncated };
        densityStamp = now;
        return densityCache;
      }

      // Bytes are what a student counts, but a whole segment is measured in
      // megabytes, so the share only earns its place once it rounds above zero.
      function describeOccupancy(words, span) {
        const bytes = words * 4;
        if (!bytes) return "";
        const share = span > 0 ? (bytes / span) * 100 : 0;
        if (share >= 0.5) return t("{bytes} B · {percent}%", { bytes, percent: Math.round(share) });
        return t("{bytes} B", { bytes });
      }

      function formatSpan(bytes) {
        const value = Math.max(0, Number(bytes) || 0);
        if (value >= 0x40000000) return t("{value} GB", { value: +(value / 0x40000000).toFixed(2) });
        if (value >= 0x100000) return t("{value} MB", { value: +(value / 0x100000).toFixed(value >= 0x1000000 ? 0 : 1) });
        if (value >= 0x400) return t("{value} KB", { value: +(value / 0x400).toFixed(value >= 0x2800 ? 0 : 1) });
        return t("{bytes} B", { bytes: value });
      }

      // The address space runs from a 44-byte stack band to a 252 MB text band.
      // On a linear axis everything but the giants is a sub-pixel line, so the
      // heights share one logarithmic law instead: equal ratios take equal space,
      // and each band prints its own size so the scale can be checked by eye.
      function bandShare(span) {
        return Math.log2(1 + Math.max(1, span));
      }

      // Colour carries the second dimension: how much of the band the program has
      // actually written into, on the same log footing as the heights.
      function occupancyAlpha(words, span) {
        if (!words || span <= 0) return 0.07;
        // .text holds the whole program yet fills a millionth of its 252 MB, so a
        // pure share would leave it as pale as untouched memory. Carrying data at
        // all earns a visible floor; the share then drives everything above it.
        const share = Math.min(1, (words * 4) / span);
        return 0.2 + 0.38 * Math.min(1, Math.log10(1 + share * 999) / 3);
      }

      function mapYForAddress(band, address, highOnTop) {
        const fraction = (address - band.segment.start) / (band.segment.end - band.segment.start);
        const offset = Math.max(0, Math.min(1, fraction)) * (band.y1 - band.y0);
        return highOnTop ? band.y1 - offset : band.y0 + offset;
      }

      function mapAddressAtY(band, y, highOnTop) {
        const fraction = (highOnTop ? band.y1 - y : y - band.y0) / (band.y1 - band.y0);
        const { start, end } = band.segment;
        return Math.max(start, Math.min(end - 1, start + Math.floor((end - start) * fraction)));
      }

      function renderMap() {
        const { context, width, height } = prepareCanvas(mapCanvas);
        const colors = themeColors();
        const segments = buildSegments();
        const usage = computeDensity(segments, 24);
        const density = usage.data;
        const sp = currentSp();
        const map = memoryMap();
        const initialSp = (map.stackPointer ?? map.stackBase) >>> 0;
        const level = ZOOM_LEVELS[zoomIndex];
        const viewSpan = level.bytesPerRow * visibleRowCount();
        const viewLow = highTop ? Math.max(0, (viewTopAddress ?? defaultViewAddress()) - viewSpan + level.bytesPerRow)
          : (viewTopAddress ?? defaultViewAddress());
        const viewHigh = Math.min(ADDRESS_SPACE_END, viewLow + viewSpan);

        context.font = "10px Consolas, 'Courier New', monospace";
        context.textBaseline = "middle";

        mapBands = [];
        let cursor = 0;
        const ordered = highTop ? [...segments].reverse() : segments;

        // Every band has to fit, however short the strip is on a phone: give each a
        // floor, then rescale the whole column back to the available height.
        const minBand = Math.min(20, height / ordered.length);
        const shareTotal = ordered.reduce((sum, segment) => sum + bandShare(segment.end - segment.start), 0) || 1;
        const remainingHeight = height - minBand * ordered.length;
        const bandHeights = ordered.map((segment) =>
          minBand + bandShare(segment.end - segment.start) / shareTotal * remainingHeight
        );
        const markerLaneWidth = 6;
        const markerStart = width - MARKER_CHIPS.length * markerLaneWidth;
        const stripX = markerStart - 13;

        ordered.forEach((segment, bandIndex) => {
          const y0 = cursor;
          const y1 = bandIndex === ordered.length - 1 ? height : cursor + bandHeights[bandIndex];
          cursor = y1;
          const band = { segment, y0, y1 };
          const bandHeight = y1 - y0;
          const index = segments.indexOf(segment);
          const color = SEGMENT_COLORS[segment.id] || colors.line;

          const span = segment.end - segment.start;
          const yForAddress = (address) => mapYForAddress(band, address, highTop);

          // A band the program never touches stays nearly transparent; one it
          // fills goes solid. Colour and height then answer different questions:
          // how big the region is, and how much of it is really in use.
          const baseAlpha = occupancyAlpha(usage.touched[index] || 0, span);
          context.fillStyle = withAlpha(color, baseAlpha);
          context.fillRect(0, y0, width, y1 - y0);

          // Inside the stack band, separate what the frames hold right now from the
          // ground the stack has given back: both are "stack", only one is live.
          if (segment.id === "stack" && Number.isFinite(deepestSp)) {
            const liveStart = sp >= segment.start && sp < initialSp ? sp : initialSp;
            const fillStackRange = (low, high, alpha) => {
              const a = yForAddress(low);
              const b = yForAddress(high);
              context.fillStyle = withAlpha(color, alpha);
              context.fillRect(0, Math.min(a, b), width, Math.abs(b - a));
            };
            if (deepestSp < liveStart) fillStackRange(deepestSp, liveStart, 0.2);
            if (liveStart < initialSp) fillStackRange(liveStart, initialSp, 0.45);
          }

          context.fillStyle = color;
          context.fillRect(0, y0, 4, y1 - y0);
          context.strokeStyle = withAlpha(colors.line, 0.6);
          context.beginPath();
          context.moveTo(0, y1 + 0.5);
          context.lineTo(width, y1 + 0.5);
          context.stroke();

          // Usage strip: where inside this segment the program actually keeps data.
          const buckets = density[index];
          const bucketHeight = (y1 - y0) / buckets.length;
          for (let bucket = 0; bucket < buckets.length; bucket += 1) {
            if (buckets[bucket] <= 0) continue;
            const intensity = Math.min(1, 0.25 + Math.log10(1 + buckets[bucket]) / 2.4);
            const position = highTop ? buckets.length - 1 - bucket : bucket;
            context.fillStyle = withAlpha(color, intensity);
            context.fillRect(stripX, y0 + position * bucketHeight, 10, Math.min(y1 - y0 - position * bucketHeight, Math.max(1, bucketHeight)));
          }
          context.strokeStyle = withAlpha(colors.line, 0.8);
          context.strokeRect(stripX + 0.5, y0 + 0.5, 9, Math.max(1, y1 - y0 - 1));

          if (bandHeight >= 11) {
            context.fillStyle = colors.text;
            context.fillText(t(segment.label), 8, y0 + Math.min(10, bandHeight / 2), stripX - 12);
          }
          if (bandHeight >= 26) {
            // The start address and the span together let a reader confirm the
            // heights: a band twice as tall covers far more than twice the bytes,
            // because the axis is logarithmic, and the printed size says by how much.
            context.fillStyle = colors.faint;
            context.fillText(`${toHex32(segment.start)} · ${formatSpan(span)}`, 8, y0 + 22, stripX - 12);
          }
          // How much of this band the program has really written into. Without it
          // the density strip is the only clue, and it is nearly invisible.
          if (bandHeight >= 38) {
            const occupancy = describeOccupancy(usage.touched[index] || 0, span);
            if (occupancy) {
              context.fillStyle = withAlpha(color, 0.95);
              context.fillText(occupancy, 8, y0 + 34, stripX - 12);
            }
          }

          mapBands.push(band);

          // The high-water line only says something once the stack has retreated
          // from its deepest point; before that it sits under $sp and adds noise.
          if (segment.id === "stack" && Number.isFinite(deepestSp) && (deepestSp >>> 0) < (sp >>> 0)) {
            const y = yForAddress(deepestSp);
            context.save();
            context.setLineDash([3, 3]);
            context.strokeStyle = withAlpha(SEGMENT_COLORS.stack, 0.9);
            context.beginPath();
            context.moveTo(4, y);
            context.lineTo(stripX, y);
            context.stroke();
            context.restore();
          }

          // Viewport indicator for the detail pane.
          const overlapLow = Math.max(segment.start, viewLow);
          const overlapHigh = Math.min(segment.end, viewHigh);
          if (overlapHigh > overlapLow) {
            const yA = yForAddress(highTop ? overlapHigh : overlapLow);
            const yB = yForAddress(highTop ? overlapLow : overlapHigh);
            context.strokeStyle = colors.accent;
            context.lineWidth = 2;
            context.strokeRect(1, Math.min(yA, yB) - 1, markerStart - 2, Math.max(3, Math.abs(yB - yA) + 2));
            context.lineWidth = 1;
          }
        });

        // Separate lanes keep coincident addresses visible. The chips under the
        // map give the name and exact address.
        MARKER_CHIPS.forEach((chip, index) => {
          const address = chip.read() >>> 0;
          if (chip.id === "fp" && address === 0) return;
          const band = mapBands.find(({ segment }) => address >= segment.start && address < segment.end);
          if (!band) return;
          const y = mapYForAddress(band, address, highTop);
          const pixel = Math.max(Math.ceil(band.y0), Math.min(Math.floor(band.y1) - 2, Math.round(y) - 1));
          context.fillStyle = chip.color();
          context.fillRect(markerStart + index * markerLaneWidth, pixel, markerLaneWidth - 1, 2);
        });
      }

      function renderSpark() {
        const { context, width, height } = prepareCanvas(sparkCanvas);
        const colors = themeColors();
        context.fillStyle = colors.surface;
        context.fillRect(0, 0, width, height);
        context.strokeStyle = withAlpha(colors.line, 0.8);
        context.strokeRect(0.5, 0.5, width - 1, height - 1);
        context.font = "9px Consolas, 'Courier New', monospace";
        context.textBaseline = "middle";

        if (spSamples.length < 2) {
          context.fillStyle = colors.faint;
          context.fillText(t("No $sp movement recorded yet."), 6, height / 2);
          return;
        }

        const map = memoryMap();
        const base = (map.stackPointer ?? map.stackBase ?? 0x7fffeffc) >>> 0;
        const depths = spSamples.map((sample) => Math.max(0, base - (sample.sp >>> 0)));
        const peakDepth = Math.max(...depths);
        const maxDepth = Math.max(16, peakDepth);
        const firstStep = spSamples.get(0).step;
        const lastStep = Math.max(firstStep + 1, spSamples.get(spSamples.length - 1).step, Number(latestSnapshot?.steps) || 0);
        const stepX = (index) => (width - 2) * (spSamples.get(index).step - firstStep) / (lastStep - firstStep);
        const headroom = 14;
        const depthY = (depth) => height - 2 - (depth / maxDepth) * (height - headroom);

        // With room to breathe the chart can carry a scale: without one a curve
        // says the stack moved but never how far.
        const gridSteps = height >= 96 ? 4 : 2;
        context.strokeStyle = withAlpha(colors.line, 0.35);
        context.fillStyle = colors.faint;
        for (let step = 1; step <= gridSteps; step += 1) {
          const depth = (maxDepth / gridSteps) * step;
          const y = Math.round(depthY(depth)) + 0.5;
          context.beginPath();
          context.moveTo(1, y);
          context.lineTo(width - 1, y);
          context.stroke();
          if (height >= 96) context.fillText(t("{bytes} B", { bytes: Math.round(depth) }), 4, y - 6);
        }

        context.beginPath();
        context.moveTo(0, height - 1);
        depths.forEach((depth, index) => context.lineTo(stepX(index), depthY(depth)));
        context.lineTo(width - 1, depthY(depths.at(-1)));
        context.lineTo(width - 1, height - 1);
        context.closePath();
        context.fillStyle = withAlpha(SEGMENT_COLORS.stack, 0.28);
        context.fill();

        context.beginPath();
        depths.forEach((depth, index) => {
          const x = stepX(index);
          const y = depthY(depth);
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.lineTo(width - 1, depthY(depths.at(-1)));
        context.strokeStyle = SEGMENT_COLORS.stack;
        context.stroke();

        // The peak is the number a reader is usually hunting for.
        const peakY = Math.round(depthY(peakDepth)) + 0.5;
        context.save();
        context.setLineDash([3, 3]);
        context.strokeStyle = withAlpha(SEGMENT_COLORS.stack, 0.85);
        context.beginPath();
        context.moveTo(1, peakY);
        context.lineTo(width - 1, peakY);
        context.stroke();
        context.restore();

        const summary = `${t("max {bytes} B", { bytes: peakDepth })}   ${t("now {bytes} B", { bytes: depths[depths.length - 1] })}`;
        context.fillStyle = colors.surface;
        context.fillRect(4, 2, context.measureText(summary).width + 6, 12);
        context.fillStyle = colors.muted;
        context.fillText(summary, 7, 8);
      }

      // ------------------------------------------------------------- detail canvas

      // Drawing and hit testing must agree on where each word block sits.
      function blockGeometry(width, level) {
        const words = Math.max(1, level.bytesPerRow / 4);
        const startX = 96;
        const available = Math.max(words * 2, width - startX - 4);
        return { words, startX, blockWidth: Math.max(1, Math.min(26, (available / words) - 1)) };
      }

      function visibleRowCount() {
        const level = ZOOM_LEVELS[zoomIndex];
        const height = detailCanvas.getBoundingClientRect().height;
        if (height > 0) detailHeight = height;
        return Math.max(1, Math.floor((detailHeight - 20) / level.rowHeight));
      }

      function rowAddress(index) {
        const level = ZOOM_LEVELS[zoomIndex];
        const top = (viewTopAddress ?? defaultViewAddress()) >>> 0;
        const offset = index * level.bytesPerRow;
        return highTop ? top - offset : top + offset;
      }

      function defaultViewAddress() {
        const sp = currentSp();
        const level = ZOOM_LEVELS[zoomIndex];
        const half = Math.floor(visibleRowCount() / 2) * level.bytesPerRow;
        return clampViewTop(highTop ? sp + half : sp - half, visibleRowCount(), level.bytesPerRow, highTop);
      }

      function centerView(address) {
        const level = ZOOM_LEVELS[zoomIndex];
        const rows = visibleRowCount();
        const aligned = (address >>> 0) - ((address >>> 0) % level.bytesPerRow);
        const half = Math.floor(rows / 2) * level.bytesPerRow;
        viewTopAddress = clampViewTop(highTop ? aligned + half : aligned - half, rows, level.bytesPerRow, highTop);
      }

      function scrollView(rows) {
        const level = ZOOM_LEVELS[zoomIndex];
        const offset = rows * level.bytesPerRow;
        const next = (viewTopAddress ?? defaultViewAddress()) + (highTop ? -offset : offset);
        viewTopAddress = clampViewTop(next, visibleRowCount(), level.bytesPerRow, highTop);
        followSp = false;
        followCheck.checked = false;
      }

      function renderDetail() {
        const { context, width, height } = prepareCanvas(detailCanvas);
        const colors = themeColors();
        const level = ZOOM_LEVELS[zoomIndex];
        const segments = buildSegments();
        const sp = currentSp();
        const fp = currentFp();
        const regions = frameRegions();
        const regionLookup = createFrameRegionLookup(regions);
        const rows = Math.max(1, Math.floor((height - 20) / level.rowHeight));
        viewTopAddress = clampViewTop(viewTopAddress ?? defaultViewAddress(), rows, level.bytesPerRow, highTop);

        context.fillStyle = colors.surface;
        context.fillRect(0, 0, width, height);
        context.font = "12px Consolas, 'Courier New', monospace";
        context.textBaseline = "middle";
        const charWidth = context.measureText("0").width || 7;

        const gutter = 20;
        // Visual order is fixed, but a narrow pane drops the least useful columns
        // first: which register was stored and which frame owns the word matter
        // more than the decimal and ASCII readings.
        const COLUMN_PLAN = [
          { id: "address", chars: 10, priority: 1 },
          { id: "value", chars: 10, priority: 2 },
          { id: "decimal", chars: 12, priority: 5 },
          { id: "ascii", chars: 6, priority: 6 },
          { id: "register", chars: 6, priority: 3 },
          { id: "note", chars: 20, priority: 4 }
        ];
        let columns = [];
        if (level.mode !== "blocks") {
          let plan = COLUMN_PLAN.map((column) => ({ ...column }));
          const layout = () => {
            let cursorX = gutter + 6;
            plan.forEach((column) => {
              column.x = cursorX;
              column.width = column.chars * charWidth;
              cursorX += column.width + 10;
            });
            return cursorX;
          };
          while (layout() > width && plan.length > 2) {
            const weakest = plan.reduce((worst, column) => (column.priority > worst.priority ? column : worst), plan[0]);
            if (weakest.id === "note" && weakest.chars > 10) weakest.chars = 10;
            else plan = plan.filter((column) => column !== weakest);
          }
          columns = plan;
        }
        const columnX = (id) => columns.find((column) => column.id === id)?.x ?? null;

        // Header
        context.fillStyle = colors.raised;
        context.fillRect(0, 0, width, 18);
        context.fillStyle = colors.muted;
        if (level.mode === "blocks") {
          context.fillText(t("address"), gutter + 6, 9);
          context.fillText(t("{bytes} bytes per row — each block is one word", { bytes: level.bytesPerRow }), gutter + 100, 9);
        } else {
          const headers = {
            address: t("address"),
            value: t("value"),
            decimal: t("decimal"),
            ascii: t("ascii"),
            register: t("stored"),
            note: t("frame / meaning")
          };
          columns.forEach((column) => context.fillText(headers[column.id] || "", column.x, 9, column.width));
        }
        context.strokeStyle = withAlpha(colors.line, 0.8);
        context.beginPath();
        context.moveTo(0, 18.5);
        context.lineTo(width, 18.5);
        context.stroke();

        detailRowMap = [];

        for (let row = 0; row < rows; row += 1) {
          const address = rowAddress(row);
          const y = 20 + row * level.rowHeight;
          const rowSegment = segmentAt(address, segments);
          detailRowMap.push({ y0: y, y1: y + level.rowHeight, address });

          if (!rowSegment) {
            context.fillStyle = withAlpha(colors.faint, 0.08);
            context.fillRect(0, y, width, level.rowHeight - 1);
          }

          if (level.mode === "blocks") {
            const { words, startX, blockWidth } = blockGeometry(width, level);
            context.fillStyle = colors.faint;
            context.font = "10px Consolas, 'Courier New', monospace";
            context.fillText(toHex32(address), 2, y + level.rowHeight / 2);
            context.font = "12px Consolas, 'Courier New', monospace";
            for (let index = 0; index < words; index += 1) {
              const wordAddress = (address + index * 4) >>> 0;
              const x = startX + index * (blockWidth + 1);
              drawWordBlock(context, colors, x, y + 1, blockWidth, level.rowHeight - 3, wordAddress, sp, segments, regionLookup);
            }
            continue;
          }

          const value = readWord(address);
          const cell = cells.get(address);
          const region = regionLookup.find(address);
          const inStack = rowSegment?.id === "stack";
          const live = inStack && address >= sp && segmentAt(sp, segments)?.id === "stack";

          // Row background states: live frame, released area, plain memory.
          if (inStack) {
            if (live) {
              const color = region ? frameColor(region.frame.id) : SEGMENT_COLORS.stack;
              context.fillStyle = withAlpha(color, region ? 0.16 : 0.08);
            } else {
              context.fillStyle = withAlpha(colors.faint, 0.13);
            }
            context.fillRect(0, y, width, level.rowHeight - 1);
          } else if (rowSegment) {
            context.fillStyle = withAlpha(SEGMENT_COLORS[rowSegment.id] || colors.line, 0.05);
            context.fillRect(0, y, width, level.rowHeight - 1);
          }

          if (region) {
            context.fillStyle = frameColor(region.frame.id);
            context.fillRect(2, y, 5, level.rowHeight - 1);
            if (address === region.high) {
              context.fillStyle = frameColor(region.frame.id);
              context.fillRect(2, y, 12, 3);
            }
          }

          if (address === selectedAddress) {
            context.strokeStyle = colors.accent;
            context.lineWidth = 2;
            context.strokeRect(1, y + 0.5, width - 2, level.rowHeight - 2);
            context.lineWidth = 1;
          }
          if (address === lastWriteAddress) {
            context.fillStyle = withAlpha(colors.highlight, 0.55);
            context.fillRect(gutter, y + 1, width - gutter, level.rowHeight - 3);
          }

          const hasValue = hasWord(address);
          context.fillStyle = hasValue || live ? colors.text : colors.faint;
          const middle = y + (level.mode === "word" ? level.rowHeight / 2 : 13);

          const addressX = columnX("address");
          if (addressX != null) context.fillText(toHex32(address), addressX, middle);
          const valueX = columnX("value");
          if (valueX != null) {
            context.fillText(hexValues ? toHex32(value) : String(value >>> 0), valueX, middle);
          }
          const decimalX = columnX("decimal");
          if (decimalX != null) context.fillText(String(value | 0), decimalX, middle);
          const asciiX = columnX("ascii");
          if (asciiX != null) {
            context.fillStyle = colors.muted;
            context.fillText(asciiOfWord(value), asciiX, middle);
          }
          const registerX = columnX("register");
          if (registerX != null && cell?.register) {
            context.fillStyle = SEGMENT_COLORS.data;
            context.fillText(cell.register, registerX, middle);
          }
          const noteX = columnX("note");
          if (noteX != null) {
            context.fillStyle = colors.muted;
            context.fillText(noteForAddress(address, region, cell, live, inStack, segments), noteX, middle, Math.max(1, width - noteX - 42));
          }

          // Pointer markers on the right edge.
          const markers = [];
          if (address === sp) markers.push({ text: "$sp", color: SEGMENT_COLORS.stack });
          if (address === fp && fp !== 0) markers.push({ text: "$fp", color: SEGMENT_COLORS.text });
          if (markers.length) {
            let markerX = width - 6;
            markers.forEach((marker) => {
              const textWidth = context.measureText(marker.text).width;
              markerX -= textWidth + 8;
              context.fillStyle = withAlpha(marker.color, 0.22);
              context.fillRect(markerX - 3, y + 2, textWidth + 6, 15);
              context.fillStyle = marker.color;
              context.fillText(marker.text, markerX, y + 10);
            });
          }

          if (level.mode === "bytes" || level.mode === "bits") {
            drawByteDetail(context, colors, gutter + 6, y + 24, width - gutter - 12, address, value, level.mode === "bits", charWidth);
          }
        }
      }

      function noteForAddress(address, region, cell, live, inStack, segments) {
        if (region) {
          // Recursion repeats the same function name, so the frame number is what
          // tells two activations apart.
          const position = describeSpOffset(address);
          const suffix = position ? ` (${position})` : "";
          const name = `#${region.frame.id} ${region.frame.name}${suffix}`;
          return address === region.high ? `${name} ${t("frame top")}` : name;
        }
        if (inStack && !live) return t("released");
        if (cell?.instruction) return cell.instruction;
        const segment = segmentAt(address, segments);
        if (!segment) return t("unmapped");
        const label = labelFor(address);
        return label ? `${t(segment.label)} · ${label}` : t(segment.label);
      }

      function drawWordBlock(context, colors, x, y, width, height, address, sp, segments, regionLookup) {
        const segment = segmentAt(address, segments);
        const inStack = segment?.id === "stack";
        const region = regionLookup.find(address);
        const live = inStack && address >= sp && segmentAt(sp, segments)?.id === "stack";
        const present = hasWord(address);
        let color = colors.faint;
        let alpha = 0.12;
        if (region) {
          color = frameColor(region.frame.id);
          alpha = present ? 0.85 : 0.3;
        } else if (inStack) {
          color = live ? SEGMENT_COLORS.stack : colors.faint;
          alpha = present ? 0.6 : 0.16;
        } else if (segment) {
          color = SEGMENT_COLORS[segment.id] || colors.line;
          alpha = present ? 0.7 : 0.12;
        }
        context.fillStyle = withAlpha(color, alpha);
        context.fillRect(x, y, width, height);
        if (address === sp) {
          context.strokeStyle = SEGMENT_COLORS.stack;
          context.lineWidth = 2;
          context.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);
          context.lineWidth = 1;
        }
        if (address === selectedAddress) {
          context.strokeStyle = colors.accent;
          context.lineWidth = 2;
          context.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);
          context.lineWidth = 1;
        }
      }

      function drawByteDetail(context, colors, x, y, width, address, value, withBits, charWidth) {
        const bytes = wordBytes(value);
        const boxWidth = Math.min(84, Math.max(52, (width - 24) / 4));
        context.font = "11px Consolas, 'Courier New', monospace";
        bytes.forEach((byte, index) => {
          const boxX = x + index * (boxWidth + 6);
          context.fillStyle = withAlpha(colors.line, 0.16);
          context.fillRect(boxX, y, boxWidth, 18);
          context.strokeStyle = withAlpha(colors.line, 0.7);
          context.strokeRect(boxX + 0.5, y + 0.5, boxWidth - 1, 17);
          context.fillStyle = colors.text;
          context.fillText(`+${index} ${toHexByte(byte)} '${asciiChar(byte)}'`, boxX + 4, y + 9);
        });
        context.fillStyle = colors.faint;
        context.fillText(t("byte {address} is the least significant one (little endian)", {
          address: toHex32(address)
        }), x, y + 30);

        if (!withBits) {
          context.font = "12px Consolas, 'Courier New', monospace";
          return;
        }
        const bits = (value >>> 0).toString(2).padStart(32, "0");
        const bitWidth = Math.max(6, Math.min(14, (width - 20) / 32));
        for (let index = 0; index < 32; index += 1) {
          const bitX = x + index * bitWidth;
          const set = bits[index] === "1";
          context.fillStyle = set ? withAlpha(colors.accent, 0.75) : withAlpha(colors.line, 0.18);
          context.fillRect(bitX, y + 36, bitWidth - 1, 14);
          if (bitWidth >= 9) {
            context.fillStyle = set ? "#ffffff" : colors.faint;
            context.fillText(bits[index], bitX + bitWidth / 2 - charWidth / 2, y + 43);
          }
        }
        context.fillStyle = colors.faint;
        context.fillText("31", x, y + 58);
        context.fillText("0", x + 31 * bitWidth, y + 58);
        context.font = "12px Consolas, 'Courier New', monospace";
      }

      // ------------------------------------------------------------- side panels

      function describeWord(address) {
        const addr = wordAddress(address);
        const value = readWord(addr);
        const segments = buildSegments();
        const segment = segmentAt(addr, segments);
        const cell = cells.get(addr);
        const region = frameForAddress(addr);
        const sp = currentSp();
        const lines = [];

        lines.push(`${t("Address")}: ${toHex32(addr)}${describeSpOffset(addr) ? `  (${describeSpOffset(addr)})` : ""}`);
        lines.push(`${t("Segment")}: ${segment ? t(segment.label) : t("unmapped")}`);
        if (region) {
          lines.push(`${t("Frame")}: #${region.frame.id} ${region.frame.name} (${toHex32(region.low)} … ${toHex32(region.high)})`);
        } else if (segment?.id === "stack" && addr < sp) {
          lines.push(`${t("Frame")}: ${t("below $sp — released memory, contents are leftovers")}`);
        }
        lines.push("");
        lines.push(`${t("Word")}: ${toHex32(value)}`);
        lines.push(`  ${t("signed")}   ${value | 0}`);
        lines.push(`  ${t("unsigned")} ${value >>> 0}`);
        lines.push(`  ${t("binary")}   ${(value >>> 0).toString(2).padStart(32, "0").replace(/(.{8})(?=.)/g, "$1 ")}`);
        lines.push(`  ${t("bytes")}    ${wordBytes(value).map(toHexByte).join(" ")}  '${asciiOfWord(value)}'`);
        lines.push("");

        const meaning = [];
        const valueSegment = segmentAt(value >>> 0, segments);
        const valueLabel = labelFor(value >>> 0);
        // "reserved" and "free space" are not real targets, so a value landing there
        // is a plain number rather than a pointer.
        if (valueSegment && valueSegment.label !== "reserved" && valueSegment.label !== "free space") {
          meaning.push(t("Possible pointer to {segment}{label}.", {
            segment: t(valueSegment.label),
            label: valueLabel ? ` (${valueLabel})` : ""
          }));
        }
        if ((value | 0) >= -1024 && (value | 0) <= 1024) {
          meaning.push(t("It is a small number ({decimal}), the usual shape of a counter or an argument.", {
            decimal: value | 0
          }));
        }
        const owningFrame = frames.find((frame) => frame.returnAddress === (value >>> 0));
        if (owningFrame) {
          meaning.push(t("It is the return address of frame #{id} {name}.", {
            id: owningFrame.id,
            name: owningFrame.name
          }));
        }
        if (wordBytes(value).every((byte) => byte >= 0x20 && byte <= 0x7e)) {
          meaning.push(t("All four bytes are printable, so this may be text: '{text}'.", { text: asciiOfWord(value) }));
        }
        if (!meaning.length) meaning.push(t("No pointer or text interpretation stands out; treat it as a plain number."));
        lines.push(`${t("Interpretation")}:`);
        meaning.forEach((entry) => lines.push(`  ${entry}`));
        lines.push("");

        if (cell) {
          lines.push(`${t("Written")}: ${t("step {step} by {instruction} at {pc}", {
            step: cell.step,
            instruction: cell.instruction || "?",
            pc: toHex32(cell.pc)
          })}`);
          if (cell.register) lines.push(`  ${t("Source register")}: ${cell.register}`);
          if (cell.base) lines.push(`  ${t("Addressed through")}: ${cell.base}`);
        } else {
          lines.push(t("Not written by the program while the tool was connected."));
        }
        return lines.join("\n");
      }

      // Until a word is selected the card is free real estate, so it explains how
      // to read the colours instead of showing an empty box.
      function legendText() {
        return [
          connected
            ? t("Select a word to decode it.")
            : t("Connect the tool, then run or step a program."),
          "",
          `${t("Reading the view")}:`,
          `  ${t("coloured band = one call frame, numbered as it was opened")}`,
          `  ${t("grey 'released' = below $sp, already given back")}`,
          `  ${t("stored column = the register whose value was written there")}`,
          `  ${t("$sp / $fp tags = where those registers point right now")}`,
          "",
          `${t("Segments")}: ${buildSegments()
            .filter((segment) => segment.label !== "reserved" && segment.label !== "free space")
            .map((segment) => t(segment.label))
            .join(" · ")}`,
          `  ${t("the left strip colours each one and marks pc, $gp, $fp and $sp")}`
        ].join("\n");
      }

      function renderInspector() {
        decodeBox.textContent = selectedAddress == null ? legendText() : describeWord(selectedAddress);
      }

      function renderStatus() {
        const sp = currentSp();
        const fp = currentFp();
        const map = memoryMap();
        const base = (map.stackPointer ?? map.stackBase ?? 0x7fffeffc) >>> 0;
        const used = isStackAddress(sp) ? Math.max(0, base - sp) : null;
        const deepest = Number.isFinite(deepestSp) ? Math.max(0, base - deepestSp) : 0;
        statusBox.innerHTML = [
          `$sp <b>${toHex32(sp)}</b>`,
          fp !== 0 ? `$fp <b>${toHex32(fp)}</b>` : null,
          `${escapeHtml(t("depth"))} <b>${frames.length}</b>`,
          `${escapeHtml(t("in use"))} <b>${used == null ? "—" : `${used} B`}</b>`,
          `${escapeHtml(t("deepest"))} <b>${deepest} B</b>`
        ].filter(Boolean).join(" ");
      }

      // The numbers a reader wants while stepping, in one place and always the
      // same place, so a changing digit is easy to spot out of the corner of an eye.
      function renderVitals() {
        const map = memoryMap();
        const base = (map.stackPointer ?? map.stackBase ?? 0x7fffeffc) >>> 0;
        const sp = currentSp();
        const used = isStackAddress(sp) ? Math.max(0, base - sp) : null;
        const peak = Number.isFinite(deepestSp) ? Math.max(0, base - (deepestSp >>> 0)) : 0;
        const rows = [
          { label: t("in use"), value: used == null ? "—" : t("{bytes} B", { bytes: used }) },
          { label: t("peak depth"), value: t("{bytes} B", { bytes: peak }) },
          { label: t("open frames"), value: String(frames.length) },
          { label: t("words written"), value: String(stackWordCount) },
          { label: t("warnings"), value: String(warnCount), warn: warnCount > 0 }
        ];
        vitalsBox.innerHTML = rows.map((row) => (
          `<dt>${escapeHtml(row.label)}</dt><dd${row.warn ? ' class="is-warn"' : ""}>${escapeHtml(row.value)}</dd>`
        )).join("");
      }

      const MARKER_CHIPS = [
        { id: "pc", label: "pc", color: () => themeColors().accent, read: () => currentPc() },
        { id: "gp", label: "$gp", color: () => SEGMENT_COLORS.extern, read: () => readRegister(REG_GP) >>> 0 },
        { id: "fp", label: "$fp", color: () => SEGMENT_COLORS.text, read: () => currentFp() },
        { id: "sp", label: "$sp", color: () => SEGMENT_COLORS.stack, read: () => currentSp() }
      ];

      function renderMarks() {
        const markup = MARKER_CHIPS.map((chip) => {
          const address = chip.read() >>> 0;
          const title = t("Go to {name} at {address}", { name: chip.label, address: toHex32(address) });
          return `<button class="sv-mark" type="button" data-sv-mark="${chip.id}" title="${escapeHtml(title)}">
            <span class="sv-swatch" style="background:${chip.color()}"></span>${escapeHtml(chip.label)} <b>${toHex32(address)}</b>
          </button>`;
        }).join("");
        if (marksMarkup !== markup) {
          marksBox.innerHTML = markup;
          marksMarkup = markup;
        }
      }

      // The region picker doubles as a "you are here" indicator.
      function syncRegionSelect() {
        const level = ZOOM_LEVELS[zoomIndex];
        const middle = ((viewTopAddress ?? defaultViewAddress())
          + (highTop ? -1 : 1) * Math.floor(visibleRowCount() / 2) * level.bytesPerRow) >>> 0;
        const segment = segmentAt(middle);
        const available = buildSegments().map(({ id }) => id);
        if ([...segmentSelect.options].map(({ value }) => value).join() !== available.join()) populateSegmentSelect();
        if (segment && segmentSelect.value !== segment.id) segmentSelect.value = segment.id;
      }

      function renderFrames() {
        const regions = frameRegions();
        const markup = regions.length ? regions.slice(-MAX_VISIBLE_FRAMES).reverse().map((region) => {
          const id = region.frame.id;
          const selected = id === selectedFrameId;
          return `<button class="sv-frame-row${selected ? " is-selected" : ""}" type="button" data-frame-id="${id}"
            aria-expanded="${selected}" style="border-left-color:${frameColor(id)}">
            <span class="sv-frame-name">#${id} ${escapeHtml(region.frame.name)}</span>
            <span class="sv-frame-size">${region.size == null ? "—" : `${region.size} B`}</span>
          </button>${selected ? describeFrameSlots(region) : ""}`;
        }).join("") + (regions.length > MAX_VISIBLE_FRAMES
          ? `<p class="sv-empty">${escapeHtml(t("Showing the {count} innermost frames.", { count: MAX_VISIBLE_FRAMES }))}</p>`
          : "") : `<div class="sv-empty">${escapeHtml(t("No active frames."))}</div>`;
        if (frameMarkup === markup) return;
        const focusedFrame = document.activeElement?.dataset.frameId;
        const focusedSlot = document.activeElement?.dataset.address;
        framesBox.innerHTML = markup;
        frameMarkup = markup;
        if (focusedFrame) framesBox.querySelector(`[data-frame-id="${focusedFrame}"]`)?.focus({ preventScroll: true });
        else if (focusedSlot) framesBox.querySelector(`[data-address="${focusedSlot}"]`)?.focus({ preventScroll: true });
      }

      function describeFrameSlots(region) {
        if (region.size == null) return `<p class="sv-empty">${escapeHtml(t("$sp is outside the stack region."))}</p>`;
        if (region.size === 0) return `<p class="sv-empty">${escapeHtml(t("This frame reserves no stack space."))}</p>`;
        const rows = [];
        const first = Math.ceil(region.low / 4) * 4;
        for (let addr = first; addr <= region.high && rows.length < MAX_FRAME_SLOTS; addr += 4) {
          const cell = cells.get(addr);
          const value = readWord(addr);
          const offset = `-${region.frame.spAtCall - addr}`;
          const written = cell?.frameId === region.frame.id;
          const source = written ? cell.register : null;
          rows.push(`<button type="button" class="sv-slot${written ? "" : " is-untouched"}" data-address="${addr}">
            <span class="sv-slot-at">${escapeHtml(offset)}</span>
            <span class="sv-slot-reg">${escapeHtml(source || (written ? t("value") : "—"))}</span>
            <span class="sv-slot-value">${toHex32(value)}</span>
            <span class="sv-slot-note">${escapeHtml(describeSlotMeaning(value, source))}</span>
          </button>`);
        }
        if (first + rows.length * 4 <= region.high) {
          rows.push(`<button type="button" class="tool-btn" data-address="${first + rows.length * 4}">${escapeHtml(t("Continue in memory"))}</button>`);
        }
        return rows.join("");
      }

      function describeSlotMeaning(value, register) {
        const word = value >>> 0;
        if (register === "$ra") {
          const label = labelFor(word);
          return t("return to {target}", { target: label || toHex32(word) });
        }
        const label = labelFor(word);
        if (label) return t("→ {label}", { label });
        const segment = segmentAt(word);
        if (segment && segment.label !== "reserved" && segment.label !== "free space") {
          return t("→ {segment}", { segment: t(segment.label) });
        }
        if ((value | 0) >= -1024 && (value | 0) <= 1024) return String(value | 0);
        return "";
      }

      const FILTER_KINDS = {
        calls: new Set(["call", "return", "alloc"]),
        memory: new Set(["store", "load"]),
        warn: new Set(["warn"])
      };

      function narrationMatchesFilter(entry) {
        // Why the program stopped is relevant under every filter.
        if (entry.kind === "stop") return true;
        const kinds = FILTER_KINDS[logFilter];
        return !kinds || kinds.has(entry.kind);
      }

      function renderNarration() {
        const visible = logFilter === "all" ? narration : narration.filter(narrationMatchesFilter);
        const first = visible.length ? visible[0].seq : null;
        const last = visible.length ? visible[visible.length - 1].seq : -1;
        const canAppend = renderedNarrationSeq >= 0
          && first === renderedNarrationHead
          && last >= renderedNarrationSeq;

        const stickToBottom = logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 12;
        const rowHtml = (entry) => {
          const tag = entry.address == null ? "div" : "button";
          return `<${tag} class="sv-log-row sv-kind-${entry.kind}"${entry.address != null ? ` type="button" data-address="${entry.address >>> 0}"` : ""}>` +
            `<span class="sv-log-step">${escapeHtml(t("step {step}", { step: entry.step }))}</span>
             <span class="sv-log-text">${escapeHtml(entry.text)}</span></${tag}>`;
        };


        if (!canAppend) {
          logBox.innerHTML = visible.map(rowHtml).join("");
        } else {
          const pending = visible.filter((entry) => entry.seq > renderedNarrationSeq);
          if (pending.length) logBox.insertAdjacentHTML("beforeend", pending.map(rowHtml).join(""));
        }
        renderedNarrationSeq = last;
        renderedNarrationHead = first;
        if (stickToBottom) logBox.scrollTop = logBox.scrollHeight;
        warnCountLabel.textContent = warnCount > 0 ? t("{count} warning(s)", { count: warnCount }) : "";
      }

      function renderAll() {
        renderStatus();
        updateExecState();
        if (!compactLayout || activeView === "memory") {
          if (followSp) centerView(currentSp());
          renderDetail();
          syncRegionSelect();
          renderInspector();
        }
        if (!compactLayout || activeView === "map") {
          renderMap();
          renderVitals();
          renderMarks();
        }
        if (!compactLayout || activeView === "frames") {
          renderFrames();
        }
        if (!compactLayout || activeView === "activity") {
          renderSpark();
          renderNarration();
        }
      }

      function showView(view) {
        activeView = view;
        viewButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.svView === view)));
        panels.forEach((panel) => { panel.hidden = compactLayout && panel.dataset.svPanel !== view; });
        scheduleRender();
      }

      viewButtons.forEach((button) => button.addEventListener("click", () => showView(button.dataset.svView)));

      function scheduleRender() {
        if (renderScheduled) return;
        renderScheduled = true;
        window.requestAnimationFrame(() => {
          renderScheduled = false;
          if (root.classList.contains("window-hidden")) return;
          try {
            renderAll();
          } catch (error) {
            // A rendering failure must never break runtime delivery to other tools,
            // but it must not disappear either.
            if (!renderFailureReported) {
              renderFailureReported = true;
              console.error("[mars-web] Stack Visualizer failed to render.", error);
              ctx.messagesPane.postMars(`${t("[error] Stack Visualizer failed to render: {message}", {
                message: error instanceof Error ? error.message : String(error)
              })}\n`);
            }
          }
        });
      }

      // ------------------------------------------------------------- interaction

      function addressFromDetailPoint(clientX, clientY) {
        const rect = detailCanvas.getBoundingClientRect();
        const y = clientY - rect.top;
        const x = clientX - rect.left;
        const row = detailRowMap.find((entry) => y >= entry.y0 && y < entry.y1);
        if (!row) return null;
        const level = ZOOM_LEVELS[zoomIndex];
        if (level.mode !== "blocks") return row.address;
        const { words, startX, blockWidth } = blockGeometry(rect.width, level);
        const index = Math.floor((x - startX) / (blockWidth + 1));
        if (index < 0 || index >= words) return null;
        return (row.address + index * 4) >>> 0;
      }

      function selectAddress(address) {
        selectedAddress = address == null ? null : wordAddress(address);
        updateExecState();
        scheduleRender();
      }

      function applyZoom(nextIndex, anchorAddress = null) {
        const clamped = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, nextIndex));
        if (clamped === zoomIndex) return;
        const anchor = anchorAddress ?? (followSp ? currentSp() : selectedAddress ?? rowAddress(Math.floor(visibleRowCount() / 2)));
        if (anchorAddress != null) {
          followSp = false;
          followCheck.checked = false;
        }
        zoomIndex = clamped;
        zoomInput.value = String(zoomIndex);
        zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
        centerView(anchor);
        scheduleRender();
      }

      function populateSegmentSelect() {
        const segments = buildSegments();
        const current = segmentSelect.value;
        segmentSelect.innerHTML = segments
          .map((segment) => `<option value="${segment.id}">${escapeHtml(t(segment.label))}</option>`)
          .join("");
        segmentSelect.value = segments.some((segment) => segment.id === current) ? current : "stack";
      }

      function jumpToSegment(id) {
        const segments = buildSegments();
        const segment = segments.find((entry) => entry.id === id);
        if (!segment) return;
        followSp = false;
        followCheck.checked = false;
        // Every segment is interesting where it begins; the stack is the exception
        // because it fills downwards from its base.
        const sp = currentSp();
        const address = id === "stack" && sp >= segment.start && sp < segment.end ? sp : segment.start;
        selectedAddress = wordAddress(address);
        centerView(address);
      }

      function updateConnectLabel() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      detailCanvas.addEventListener("wheel", (event) => {
        event.preventDefault();
        if (event.ctrlKey) {
          applyZoom(zoomIndex + (event.deltaY < 0 ? 1 : -1), addressFromDetailPoint(event.clientX, event.clientY));
          return;
        }
        scrollView(event.deltaY > 0 ? 3 : -3);
        scheduleRender();
      }, { passive: false });

      function pinchDistance() {
        const points = [...activePointers.values()];
        if (points.length < 2) return 0;
        return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      }

      detailCanvas.addEventListener("pointerdown", (event) => {
        detailCanvas.focus();
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (activePointers.size === 2) {
          // A second finger turns the gesture into a zoom, so the pan is dropped.
          dragPointerId = null;
          dragOrigin = null;
          pinchOrigin = { distance: pinchDistance(), zoom: zoomIndex, address: selectedAddress };
          return;
        }
        const address = addressFromDetailPoint(event.clientX, event.clientY);
        if (address != null) selectAddress(address);
        dragPointerId = event.pointerId;
        dragOrigin = { y: event.clientY, top: viewTopAddress ?? defaultViewAddress() };
        detailCanvas.setPointerCapture(event.pointerId);
      });

      detailCanvas.addEventListener("pointermove", (event) => {
        if (activePointers.has(event.pointerId)) {
          activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }
        if (pinchOrigin && activePointers.size >= 2) {
          const distance = pinchDistance();
          if (distance > 0 && pinchOrigin.distance > 0) {
            const ratio = distance / pinchOrigin.distance;
            if (ratio > 1.25) applyZoom(pinchOrigin.zoom + 1, pinchOrigin.address);
            else if (ratio < 0.8) applyZoom(pinchOrigin.zoom - 1, pinchOrigin.address);
          }
          return;
        }
        if (dragPointerId !== event.pointerId || !dragOrigin) return;
        const level = ZOOM_LEVELS[zoomIndex];
        const movedRows = Math.round((event.clientY - dragOrigin.y) / level.rowHeight);
        if (movedRows === 0) return;
        const offset = movedRows * level.bytesPerRow;
        const next = dragOrigin.top + (highTop ? offset : -offset);
        viewTopAddress = clampViewTop(next, visibleRowCount(), level.bytesPerRow, highTop);
        followSp = false;
        followCheck.checked = false;
        scheduleRender();
      });

      const endDrag = (event) => {
        activePointers.delete(event.pointerId);
        if (activePointers.size < 2) pinchOrigin = null;
        if (dragPointerId !== event.pointerId) return;
        dragPointerId = null;
        dragOrigin = null;
      };
      detailCanvas.addEventListener("pointerup", endDrag);
      detailCanvas.addEventListener("pointercancel", endDrag);

      detailCanvas.addEventListener("dblclick", (event) => {
        const address = addressFromDetailPoint(event.clientX, event.clientY);
        if (address == null) return;
        const value = readWord(address) >>> 0;
        const target = segmentAt(value);
        if (!value || !target || target.label === "reserved" || target.label === "free space") return;
        followSp = false;
        followCheck.checked = false;
        selectedAddress = wordAddress(value);
        centerView(value);
        scheduleRender();
      });

      detailCanvas.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") scrollView(1);
        else if (event.key === "ArrowUp") scrollView(-1);
        else if (event.key === "PageDown") scrollView(visibleRowCount());
        else if (event.key === "PageUp") scrollView(-visibleRowCount());
        else if (event.key === "+" || event.key === "=") applyZoom(zoomIndex + 1);
        else if (event.key === "-") applyZoom(zoomIndex - 1);
        else if (event.key === "Home") {
          followSp = true;
          followCheck.checked = true;
        } else if (event.key === "Enter" || event.key === " ") {
          selectAddress(rowAddress(Math.floor(visibleRowCount() / 2)));
        } else return;
        event.preventDefault();
        scheduleRender();
      });

      function navigateFromMap(clientY) {
        const rect = mapCanvas.getBoundingClientRect();
        const y = clientY - rect.top;
        const band = mapBands.find((entry) => y >= entry.y0 && y < entry.y1);
        if (!band) return;
        const address = mapAddressAtY(band, y, highTop);
        followSp = false;
        followCheck.checked = false;
        segmentSelect.value = band.segment.id;
        selectedAddress = wordAddress(address);
        centerView(address);
        scheduleRender();
      }

      let mapPointerId = null;
      mapCanvas.addEventListener("pointerdown", (event) => {
        mapPointerId = event.pointerId;
        mapCanvas.setPointerCapture(event.pointerId);
        navigateFromMap(event.clientY);
      });

      // Dragging the map scrubs through the address space.
      mapCanvas.addEventListener("pointermove", (event) => {
        if (mapPointerId !== event.pointerId) return;
        navigateFromMap(event.clientY);
      });

      const endMapDrag = (event) => {
        if (mapPointerId === event.pointerId) mapPointerId = null;
      };
      mapCanvas.addEventListener("pointerup", endMapDrag);
      mapCanvas.addEventListener("pointercancel", endMapDrag);

      logBox.addEventListener("click", (event) => {
        const row = event.target.closest?.("[data-address]");
        if (!row) return;
        const address = Number.parseInt(row.dataset.address, 10);
        if (!Number.isFinite(address)) return;
        followSp = false;
        followCheck.checked = false;
        selectedAddress = wordAddress(address);
        showView("memory");
        centerView(address);
        detailCanvas.focus({ preventScroll: true });
      });

      marksBox.addEventListener("click", (event) => {
        const button = event.target.closest?.("[data-sv-mark]");
        if (!button) return;
        const chip = MARKER_CHIPS.find((entry) => entry.id === button.dataset.svMark);
        if (!chip) return;
        // Jumping to $sp and then following it again would fight the user, so any
        // jump releases the follow lock exactly like the log and frame rows do.
        followSp = false;
        followCheck.checked = false;
        showView("memory");
        selectedAddress = wordAddress(chip.read());
        centerView(selectedAddress);
        detailCanvas.focus({ preventScroll: true });
      });

      framesBox.addEventListener("click", (event) => {
        const slot = event.target.closest?.("[data-address]");
        if (slot) {
          followSp = false;
          followCheck.checked = false;
          selectedAddress = wordAddress(Number(slot.dataset.address));
          showView("memory");
          centerView(selectedAddress);
          detailCanvas.focus({ preventScroll: true });
          return;
        }
        const row = event.target.closest?.("[data-frame-id]");
        if (!row) return;
        const id = Number(row.dataset.frameId);
        selectedFrameId = selectedFrameId === id ? null : id;
        scheduleRender();
      });

      segmentSelect.addEventListener("change", () => {
        jumpToSegment(segmentSelect.value);
        scheduleRender();
      });

      function goToAddress() {
        const address = parseAddressText(gotoInput.value);
        gotoInput.setAttribute("aria-invalid", String(address == null));
        if (address == null) {
          gotoInput.setCustomValidity(t("Invalid address."));
          gotoInput.reportValidity();
          ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer: '{value}' is not a valid address.", {
            value: gotoInput.value
          })}\n`);
          return;
        }
        followSp = false;
        followCheck.checked = false;
        gotoInput.setCustomValidity("");
        selectedAddress = wordAddress(address);
        centerView(address);
        scheduleRender();
      }

      gotoInput.addEventListener("input", () => {
        gotoInput.setCustomValidity("");
        gotoInput.removeAttribute("aria-invalid");
      });
      gotoInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") goToAddress();
      });
      root.querySelector("[data-sv='goto-button']").addEventListener("click", goToAddress);

      zoomInput.addEventListener("input", () => applyZoom(Number.parseInt(zoomInput.value, 10) || 0));
      zoomInButton.addEventListener("click", () => applyZoom(zoomIndex + 1));
      zoomOutButton.addEventListener("click", () => applyZoom(zoomIndex - 1));

      followCheck.addEventListener("change", () => {
        followSp = followCheck.checked === true;
        scheduleRender();
      });
      hexCheck.addEventListener("change", () => {
        hexValues = hexCheck.checked === true;
        scheduleRender();
      });
      highTopCheck.addEventListener("change", () => {
        highTop = highTopCheck.checked === true;
        centerView(followSp ? currentSp() : selectedAddress ?? rowAddress(Math.floor(visibleRowCount() / 2)));
        scheduleRender();
      });

      connectButton.addEventListener("click", () => {
        connected = !connected;
        updateConnectLabel();
        if (connected) {
          resetTracking(false);
          populateSegmentSelect();
          centerView(currentSp());
          if (pauseOnWarning) installObservers();
          ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer connected: watching $sp, call frames and stack memory.")}\n`);
        } else {
          cancelArmedStop(true);
          removeObservers();
          ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer disconnected.")}\n`);
        }
        lastStopReason = "";
        updateExecState();
        scheduleRender();
      });

      runButtons.forEach((button, kind) => {
        button.addEventListener("click", () => {
          if (kind !== "pause") cancelArmedStop(true);
          lastStopReason = "";
          ctx.runtimeControls?.[kind]?.();
          keepToolVisible();
          updateExecState();
        });
      });

      untilButtons.forEach((button, kind) => {
        button.addEventListener("click", () => armStop(kind));
      });

      breakWarnCheck.addEventListener("change", () => {
        pauseOnWarning = breakWarnCheck.checked === true;
        if (connected && pauseOnWarning) installObservers();
        else if (!armedStop) removeObservers();
        updateExecState();
      });

      filterButtons.forEach((button) => {
        button.addEventListener("click", () => {
          logFilter = button.dataset.svFilter || "all";
          filterButtons.forEach((entry) => {
            entry.setAttribute("aria-pressed", entry === button ? "true" : "false");
          });
          renderedNarrationSeq = -1;
          renderedNarrationHead = null;
          scheduleRender();
        });
      });

      clearLogButton.addEventListener("click", () => {
        narration = [];
        narrationEpoch += 1;
        warnCount = 0;
        renderedNarrationSeq = -1;
        renderedNarrationHead = null;
        scheduleRender();
      });

      resetButton.addEventListener("click", () => {
        cancelArmedStop(true);
        lastStopReason = "";
        pendingStopMessage = "";
        resetTracking(false);
        populateSegmentSelect();
        centerView(currentSp());
        updateExecState();
        scheduleRender();
      });

      helpButton.addEventListener("click", () => {
        showView("memory");
        selectedAddress = null;
        scheduleRender();
        ctx.messagesPane.postMars(`${t("[tool] Stack Visualizer: the left strip is the whole address space, the middle pane is a zoomable window into memory (wheel scrolls, Ctrl+wheel zooms from blocks to bits) and the log explains every $sp movement, save, restore, call and return.")}\n`);
      });

      closeButton.addEventListener("click", shell.close);

      subscribeLanguageChange(() => {
        shell.refreshTranslations?.();
        populateSegmentSelect();
        updateConnectLabel();
        updateHint();
        updateExecState();
        zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
        renderedNarrationSeq = -1;
        scheduleRender();
      });

      const toolRoot = root.querySelector(".sv-tool");

      function applyLayoutClasses(detail = {}) {
        const width = Number.isFinite(detail.width) && detail.width > 0
          ? detail.width
          : (toolRoot.clientWidth || 0);
        const height = Number.isFinite(detail.height) && detail.height > 0
          ? detail.height
          : (toolRoot.clientHeight || 0);
        if (!width || !height) return;
        compactLayout = width < 810;
        toolRoot.classList.toggle("sv-small", compactLayout);
        const inspectorParent = compactLayout ? memoryPane : framesPane;
        if (inspector.parentElement !== inspectorParent) {
          if (compactLayout) memoryPane.append(inspector);
          else framesPane.prepend(inspector);
        }
        showView(activeView);
        updateHint();
      }

      shell.onResize((detail) => {
        applyLayoutClasses(detail);
        scheduleRender();
      });

      function updateHint() {
        const coarse = (typeof window.matchMedia === "function"
          && window.matchMedia("(pointer: coarse)").matches)
          || ctx.desktop?.classList?.contains("desktop-stacked") === true;
        hintBox.textContent = coarse
          ? t("Drag to scroll · pinch to zoom · tap a word to decode it · double-tap follows it as a pointer")
          : t("Wheel scrolls · Ctrl+wheel zooms · click inspects a word · double-click follows it as a pointer");
      }

      populateSegmentSelect();
      updateConnectLabel();
      updateHint();
      updateExecState();
      zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
      applyLayoutClasses();
      scheduleRender();

      return {
        isConnected: () => connected,
        open() {
          shell.open();
          // The shell re-applies the static translations, so the labels this tool
          // writes itself have to be restored afterwards.
          updateConnectLabel();
          updateHint();
          updateExecState();
          zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
          applyLayoutClasses();
          scheduleRender();
        },
        close: shell.close,
        onSnapshot(snapshot) {
          if (!snapshot) return;
          latestSnapshot = snapshot;
          const revision = snapshot.runtimeRevision >>> 0;
          syncLabels(snapshot, lastRuntimeRevision !== revision);
          if (lastRuntimeRevision !== revision) {
            lastRuntimeRevision = revision;
            cancelArmedStop(true);
            pendingStopMessage = "";
            lastStopReason = "";
            resetTracking(false);
            populateSegmentSelect();
          } else {
            history.sync(snapshot);
            trackedSp = readRegister(REG_SP) >>> 0;
            trackedFp = readRegister(REG_FP) >>> 0;
            trackedRa = readRegister(REG_RA) >>> 0;
            trackedPc = (snapshot.pc ?? ctx.engine?.pc ?? 0) >>> 0;
          }
          if (viewTopAddress == null) centerView(currentSp());
          resolveStepOver();
          settleAfterStop();
          updateExecState();
          scheduleRender();
        },
        onRuntimeEvent(event, delivery = {}) {
          if (!connected || !event) return;
          if (event.type === "backstep") {
            history.rewind(event.stepAfter | 0);
            return;
          }
          if (event.type !== "instruction") return;
          handleInstructionEvent(event, delivery.retainHistory !== false);
          history.pruneBefore(event.historyStartStep | 0);
        },
        onRuntimeBatchEnd() {
          if (connected) scheduleRender();
        },
        onBackstep(event) {
          if (!connected || !event) return;
          history.rewind(event.stepAfter | 0);
          scheduleRender();
        }
      };
    }
  });
})();
