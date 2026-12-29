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
      .sv-tool { display:flex; flex-direction:column; gap:10px; height:100%; min-height:0; overflow:auto; box-sizing:border-box; padding:10px 12px; font:12px "Segoe UI", Tahoma, sans-serif; color:var(--text); }
      .sv-toolbar { display:flex; align-items:center; gap:4px 6px; flex-wrap:wrap; font-size:11px; padding:2px 0; }
      .sv-toolbar .tool-btn { padding:2px 7px; font-size:11px; min-height:24px; border-radius:4px; }
      .sv-navigation { display:flex; align-items:center; gap:3px; }
      .sv-field { display:flex; align-items:center; gap:3px; font-weight:600; font-size:11px; color:var(--text-muted); }
      .sv-field select, .sv-field input { font:11px Consolas, "Courier New", monospace; padding:2px 5px; border:1px solid var(--line); border-radius:4px; background:var(--surface); color:var(--text); }
      .sv-field select { max-width:90px; }
      .sv-field input { width:82px; }
      .sv-toolbar, .sv-exec, .sv-tabs, .sv-footer { flex-shrink:0; }
      .sv-tabs .tool-btn { min-height:28px; }
      .sv-check { display:flex; align-items:center; gap:3px; white-space:nowrap; font-size:11px; color:var(--text-muted); cursor:pointer; }
      .sv-zoom { display:flex; align-items:center; gap:3px; }
      .sv-zoom input[type="range"] { width:58px; }
      .sv-zoom .sv-zoom-label { min-width:50px; font-weight:700; color:var(--text-muted); font-size:11px; }
      .sv-icon { min-width:22px; text-align:center; }

      .sv-exec { display:flex; align-items:center; gap:10px; flex-wrap:wrap; border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:6px 10px; position:relative; }
      .sv-exec-group { display:flex; align-items:center; gap:4px; }
      .sv-exec-sep { width:1px; height:20px; background:var(--line-soft); flex:0 0 1px; }
      .sv-connect-btn { display:inline-flex; align-items:center; gap:6px; font-weight:700; border-radius:4px; }
      .sv-exec .tool-btn.sv-connect-btn.is-primary { background:var(--accent); border-color:var(--accent); color:var(--text-on-accent, #ffffff); }
      .sv-exec .tool-btn.sv-connect-btn.is-primary:hover { filter:brightness(1.06); }
      .sv-connect-dot { width:8px; height:8px; border-radius:50%; background:currentColor; opacity:.75; flex:0 0 8px; }
      .sv-connect-btn.is-connected .sv-connect-dot { background:#3fa06a; opacity:1; }
      .sv-advanced { position:relative; flex-basis:auto; }
      .sv-advanced summary { list-style:none; cursor:pointer; display:inline-flex; align-items:center; gap:4px; padding:4px 9px; border:1px solid var(--line); border-radius:4px; background:var(--surface); color:var(--text); font-size:12px; font-weight:600; user-select:none; }
      .sv-advanced summary::-webkit-details-marker { display:none; }
      .sv-advanced summary::after { content:"▾"; font-size:10px; opacity:.75; margin-left:2px; }
      .sv-advanced[open] summary { border-color:var(--accent); background:var(--accent-soft); color:var(--accent-strong); }
      .sv-advanced[open] summary::after { content:"▴"; }
      .sv-advanced .sv-exec-group {
        position:absolute; top:calc(100% + 6px); left:0; z-index:30;
        display:flex; flex-wrap:wrap; gap:6px; width:max-content; max-width:min(380px, 80vw);
        padding:8px 10px; border:1px solid var(--line); border-radius:6px;
        background:var(--surface); box-shadow:0 8px 24px rgba(0, 0, 0, 0.18);
      }
      .sv-tabs { display:none; flex-wrap:wrap; gap:4px; border-bottom:1px solid var(--line); padding-bottom:4px; }
      .sv-tabs [aria-pressed="true"] { background:var(--accent-soft); border-color:var(--accent); font-weight:700; }
      .sv-workspaces {
        display:grid; flex:1 0 470px; gap:12px; min-width:0; min-height:0;
        grid-template-columns:minmax(188px, 19%) minmax(0, 1fr) minmax(282px, 29%);
        grid-template-rows:minmax(360px, 1fr) minmax(134px, 24%);
        grid-template-areas:"map memory frames" "map activity activity";
      }
      .sv-workspace { display:flex; flex-direction:column; gap:8px; min-height:0; min-width:0; }
      .sv-workspace[data-sv-panel="map"] { grid-area:map; }
      .sv-workspace[data-sv-panel="memory"] { grid-area:memory; }
      .sv-workspace[data-sv-panel="frames"] { grid-area:frames; }
      .sv-workspace[data-sv-panel="activity"] { grid-area:activity; }
      .sv-workspace[hidden] { display:none; }
      .sv-exec .tool-btn { padding:4px 9px; border-radius:4px; }
      .sv-exec .tool-btn[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); font-weight:700; }
      .sv-exec .tool-btn:disabled { opacity:.45; }
      .sv-exec-state { margin-left:auto; font:11px Consolas, "Courier New", monospace; color:var(--text-muted); padding:2px 8px; border-radius:10px; background:var(--surface); border:1px solid var(--line-soft); }
      .sv-exec-state:empty { display:none; }
      .sv-exec-state.is-armed { color:var(--accent-strong); border-color:var(--accent); background:var(--accent-soft); font-weight:700; }
      .sv-exec-state.is-stopped { color:var(--warn); border-color:var(--warn); font-weight:700; }

      .sv-main { display:flex; flex:1; flex-direction:column; gap:6px; min-height:0; }
      .sv-main .sv-detail-pane, .sv-main .sv-diagram-pane { flex:1; }
      .sv-mode-bar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; flex-shrink:0; }
      .sv-mode-switch { display:inline-flex; border:1px solid var(--line); border-radius:6px; overflow:hidden; background:var(--surface); }
      .sv-mode-switch .tool-btn { border:0; border-right:1px solid var(--line); border-radius:0; min-height:28px; padding:4px 14px; font-weight:600; }
      .sv-mode-switch .tool-btn:last-child { border-right:0; }
      .sv-mode-switch .tool-btn[aria-pressed="true"] { background:var(--accent-soft); color:var(--accent-strong); font-weight:700; }
      .sv-legend-inline { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-left:auto; font:11px Consolas, "Courier New", monospace; color:var(--text-muted); }
      .sv-legend-inline[hidden] { display:none; }
      .sv-legend-chip { display:inline-flex; align-items:center; gap:4px; white-space:nowrap; }
      .sv-legend-dot { width:9px; height:9px; border-radius:2px; flex:0 0 9px; }
      .sv-diagram-pane { display:flex; flex-direction:column; gap:6px; min-height:0; min-width:0; }
      .sv-diagram-pane[hidden], .sv-detail-pane[hidden], .sv-toolbar[hidden] { display:none; }
      .sv-diagram-pane canvas { flex:1; min-height:0; width:100%; display:block; background:var(--surface); border:1px solid var(--line); border-radius:6px; cursor:default; touch-action:none; box-sizing:border-box; }
      .sv-diagram-pane canvas:focus { outline:2px solid var(--accent); outline-offset:-2px; }
      .sv-map-pane, .sv-detail-pane { display:flex; flex-direction:column; gap:6px; min-height:0; min-width:0; }
      .sv-map-pane { border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:8px; }
      .sv-map-pane canvas[data-sv="map"] { flex:1 1 0; min-height:160px; width:100%; display:block; cursor:pointer; touch-action:none; border-radius:4px; }
      .sv-pane-label { font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:var(--text-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }

      .sv-readout { flex:0 0 auto; min-width:0; display:flex; flex-direction:column; gap:8px; border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:8px; }
      /* A <dl> carries a 1em block margin by default, which alone cost this
         column more height than all five readings put together. */
      .sv-vitals { margin:0; display:grid; grid-template-columns:1fr auto; gap:3px 8px; font:11px Consolas, "Courier New", monospace; }
      .sv-vitals dt { color:var(--text-muted); margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-vitals dd { margin:0; text-align:right; color:var(--text); font-weight:700; }
      .sv-vitals dd.is-warn { color:var(--warn); }
      .sv-marks { display:grid; grid-template-columns:minmax(0, 1fr); gap:4px; }
      .sv-mark {
        display:flex; align-items:center; gap:5px; padding:3px 6px; cursor:pointer; min-width:0;
        border:1px solid var(--line-soft); border-radius:4px; background:var(--surface);
        font:10.5px Consolas, "Courier New", monospace; color:var(--text-muted);
      }
      .sv-mark:hover { border-color:var(--accent); color:var(--text); }
      .sv-mark .sv-swatch { width:8px; height:8px; border-radius:2px; flex:0 0 8px; }
      .sv-mark b { margin-left:auto; color:var(--text); font-weight:700; overflow:hidden; text-overflow:ellipsis; }

      .sv-detail-pane canvas { flex:1; min-height:0; width:100%; display:block; background:var(--surface); border:1px solid var(--line); border-radius:6px; cursor:crosshair; touch-action:none; box-sizing:border-box; }
      .sv-detail-pane canvas:focus { outline:2px solid var(--accent); outline-offset:-2px; }
      .sv-hint { font-size:10px; color:var(--text-faint); padding:0 2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .sv-status { display:flex; flex-wrap:wrap; gap:4px 10px; font:11px Consolas, "Courier New", monospace; color:var(--text-muted); }
      .sv-tool:not(.sv-small) .sv-status { display:none; }
      .sv-status b { color:var(--text); font-weight:700; }

      .sv-card { border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:10px; display:flex; flex-direction:column; gap:8px; min-height:0; }
      .sv-card > h4 { margin:0; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:var(--text-soft); }
      .sv-card.sv-inspector { flex:0 0 auto; max-height:54%; overflow:auto; }
      .sv-card.sv-frames { flex:1; overflow:auto; }
      .sv-frames [data-sv="frames"] { display:flex; flex-direction:column; gap:5px; }
      .sv-decode { margin:0; font:11px Consolas, "Courier New", monospace; white-space:pre-wrap; word-break:break-word; color:var(--text); user-select:text; }
      .sv-header-summary { display:flex; flex-direction:column; gap:8px; font:11px Consolas, "Courier New", monospace; }
      .sv-header-title { display:flex; align-items:center; gap:8px; padding:6px 8px; border-left:4px solid var(--accent); border-radius:4px; background:var(--surface); font-weight:700; font-size:12px; }
      .sv-header-title .sv-frame-size { margin-left:auto; color:var(--text-muted); font-weight:600; font-size:11px; }
      .sv-comp-bar { display:flex; height:8px; width:100%; border-radius:4px; overflow:hidden; background:var(--surface-inset); border:1px solid var(--line-soft); }
      .sv-comp-bar span { display:block; height:100%; }
      .sv-chip-row { display:flex; flex-wrap:wrap; gap:5px; }
      .sv-badge { display:inline-flex; align-items:center; gap:3px; padding:2px 7px; border-radius:4px; font:10.5px Consolas, "Courier New", monospace; font-weight:700; border:1px solid transparent; }
      .sv-meta-grid { display:grid; grid-template-columns:auto 1fr; gap:4px 10px; margin:0; font:11px Consolas, "Courier New", monospace; }
      .sv-meta-grid dt { color:var(--text-faint); margin:0; white-space:nowrap; }
      .sv-meta-grid dd { margin:0; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-meta-grid dd.sv-wrap { white-space:normal; word-break:break-word; }
      .sv-args-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:4px 10px; font:10.5px Consolas, "Courier New", monospace; background:var(--surface); padding:6px 8px; border:1px solid var(--line-soft); border-radius:4px; }
      .sv-args-grid span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .sv-args-grid b { color:var(--accent-strong); font-weight:700; }
      .sv-bits-box { display:flex; flex-direction:column; gap:2px; font:10.5px Consolas, "Courier New", monospace; color:var(--text-muted); background:var(--surface); padding:5px 8px; border:1px solid var(--line-soft); border-radius:4px; }
      .sv-word-note { margin:0; padding-left:16px; font:11px "Segoe UI", Tahoma, sans-serif; color:var(--text-muted); display:flex; flex-direction:column; gap:3px; }
      .sv-legend-card { display:flex; flex-direction:column; gap:8px; font:11.5px "Segoe UI", Tahoma, sans-serif; color:var(--text-muted); }
      .sv-legend-card p { margin:0; color:var(--text); font-weight:600; line-height:1.35; }
      .sv-legend-list { display:flex; flex-direction:column; gap:5px; }
      .sv-legend-row { display:flex; align-items:center; gap:8px; font-size:11px; }
      .sv-legend-row .sv-legend-dot { width:10px; height:10px; border-radius:2px; flex:0 0 10px; }
      .sv-inspector-actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:2px; }
      .sv-inspector-actions .tool-btn { min-height:26px; padding:3px 10px; font-size:11px; border-radius:4px; }
      .sv-frame-row { display:flex; gap:8px; align-items:center; width:100%; text-align:start; color:var(--text); background:var(--surface); padding:7px 9px; border:1px solid var(--line-soft); border-left:4px solid var(--line); border-radius:4px; cursor:pointer; font:11.5px Consolas, "Courier New", monospace; }
      .sv-frame-row:hover { background:var(--surface-inset); border-color:var(--line); }
      .sv-frame-row.is-selected { background:var(--accent-soft); border-color:var(--accent); }
      .sv-frame-row .sv-frame-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
      .sv-frame-row .sv-frame-name { font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-frame-row .sv-frame-sub { font-size:10.5px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sv-frame-row .sv-frame-size { color:var(--text-muted); flex-shrink:0; font-weight:600; }
      .sv-slot {
        display:flex; gap:6px; align-items:baseline; cursor:pointer;
        width:100%; border:0; border-left:3px solid transparent; border-radius:3px; background:transparent; text-align:start; padding:4px 6px 4px 10px; font:10.5px Consolas, "Courier New", monospace; color:var(--text-muted);
      }
      .sv-slot:hover { background:var(--surface-inset); color:var(--text); }
      .sv-slot.is-selected { background:var(--accent-soft); color:var(--text); }
      .sv-slot.is-untouched { opacity:.55; }
      .sv-slot .sv-slot-at { min-width:28px; color:var(--text-faint); }
      .sv-slot .sv-slot-reg { min-width:28px; color:var(--text); font-weight:700; }
      .sv-slot .sv-slot-value { min-width:68px; }
      .sv-slot .sv-slot-note { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-muted); }
      .sv-empty { color:var(--text-faint); font-style:italic; }

      .sv-bottom { display:flex; gap:12px; flex:1; min-height:0; }
      .sv-map-view { display:flex; flex-direction:column; flex:1; min-height:0; gap:10px; }
      .sv-map-view .sv-map-pane { flex:1 1 0; }
      .sv-spark-pane { display:flex; flex-direction:column; gap:6px; flex:0 0 clamp(180px, 28%, 270px); min-width:0; min-height:0; border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:8px; }
      .sv-spark-pane .sv-pane-label { display:block; height:24px; line-height:24px; }
      .sv-spark-pane canvas { flex:1; min-height:0; width:100%; display:block; border-radius:4px; }
      .sv-log-pane { display:flex; flex-direction:column; gap:6px; flex:1 1 auto; min-width:0; min-height:0; border:1px solid var(--line); border-radius:6px; background:var(--surface-raised); padding:8px; }
      .sv-log-head { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-height:24px; }
      .sv-log-head strong { font-size:10.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--text-soft); }
      .sv-log-head .sv-warn-count { color:var(--warn); font-weight:700; font-size:11px; }
      .sv-log-head .sv-filter { display:flex; gap:3px; margin-left:auto; }
      .sv-log-head .sv-filter .tool-btn { margin-left:0; padding:2px 8px; border-radius:4px; font-size:11px; }
      .sv-log-head .tool-btn { margin-left:4px; padding:2px 8px; border-radius:4px; font-size:11px; }
      .sv-log-head .tool-btn[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); color:var(--accent-strong); font-weight:700; }
      .sv-log { flex:1; min-height:0; overflow:auto; border:1px solid var(--line-soft); border-radius:4px; background:var(--surface); font:10.5px Consolas, "Courier New", monospace; padding:4px; display:flex; flex-direction:column; gap:2px; }
      .sv-log-row { display:flex; gap:6px; padding:2px 6px; border-left:3px solid transparent; border-radius:2px; cursor:default; line-height:1.35; }
      button.sv-log-row { width:100%; border:0; border-left:3px solid transparent; background:transparent; color:inherit; text-align:start; cursor:pointer; font:inherit; }
      .sv-log-row:hover { background:var(--surface-inset); }
      .sv-log-row .sv-log-step { color:var(--text-faint); min-width:48px; flex-shrink:0; }
      .sv-log-row .sv-log-text { flex:1; white-space:pre-wrap; word-break:break-word; }
      .sv-log-row.sv-kind-call { border-left-color:#3f8fd6; }
      .sv-log-row.sv-kind-return { border-left-color:#7d6fd1; }
      .sv-log-row.sv-kind-alloc { border-left-color:#d18f3a; }
      .sv-log-row.sv-kind-store { border-left-color:#3fa06a; }
      .sv-log-row.sv-kind-load { border-left-color:#59b1a8; }
      .sv-log-row.sv-kind-warn { border-left-color:var(--warn); background:var(--warn-bg); color:var(--warn); }
      .sv-log-row.sv-kind-stop { border-left-color:var(--accent); background:var(--accent-soft); font-weight:700; }

      .sv-footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:6px; padding-top:2px; }
      .sv-footer .tool-btn { min-width:96px; border-radius:4px; }

      .sv-tooltip {
        position:fixed; z-index:9999; pointer-events:none; max-width:310px;
        padding:8px 10px; border:1px solid var(--line); border-left:4px solid var(--accent);
        border-radius:6px; background:var(--surface); color:var(--text);
        box-shadow:0 8px 24px rgba(0, 0, 0, 0.28);
        font:11px "Segoe UI", Tahoma, sans-serif; line-height:1.4;
      }
      .sv-tooltip[hidden] { display:none; }
      .sv-tip-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; font-weight:700; font-size:11.5px; margin-bottom:3px; color:var(--text); }
      .sv-tip-tag { font:10px Consolas, "Courier New", monospace; color:var(--text-faint); font-weight:600; flex-shrink:0; }
      .sv-tip-body { color:var(--text-muted); margin-bottom:4px; }
      .sv-tip-body:last-child { margin-bottom:0; }
      .sv-tip-meta { font:10.5px Consolas, "Courier New", monospace; color:var(--text); background:var(--surface-raised); border:1px solid var(--line-soft); border-radius:4px; padding:3px 6px; display:flex; flex-direction:column; gap:1px; }
      .sv-legend-inline .sv-legend-chip { cursor:help; }
      .sv-args-grid span[data-sv-arg-index] { cursor:help; padding:1px 3px; border-radius:2px; }
      .sv-args-grid span[data-sv-arg-index]:hover { background:var(--surface-inset); }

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
  const SLOT_COLORS = {
    ra: "#7d6fd1",
    fp: "#d18f3a",
    saved: "#3fa06a",
    arg: "#3f8fd6",
    local: "#59b1a8",
    empty: "#8a94a3"
  };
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
            <button class="tool-btn sv-connect-btn is-primary" data-sv="connect" type="button">Connect to MIPS</button>
            <span class="sv-exec-sep" aria-hidden="true"></span>
            <span class="sv-exec-group">
              <button class="tool-btn" data-sv-run="step" type="button">Step</button>
              <button class="tool-btn" data-sv-run="backstep" type="button">Back</button>
              <button class="tool-btn" data-sv-run="go" type="button">Run</button>
              <button class="tool-btn" data-sv-run="pause" type="button">Pause</button>
            </span>
            <span class="sv-exec-sep" aria-hidden="true"></span>
            <details class="sv-advanced" data-sv="advanced">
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
            <span class="sv-exec-state" data-sv="exec-state" role="status"></span>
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
          <div class="sv-mode-bar">
            <div class="sv-mode-switch" role="group" aria-label="View mode">
              <button class="tool-btn" data-sv-mode="frames" type="button" aria-pressed="true">Frames</button>
              <button class="tool-btn" data-sv-mode="memory" type="button" aria-pressed="false">Memory</button>
            </div>
            <div class="sv-legend-inline" data-sv="legend-inline">
              <span class="sv-legend-chip" data-sv-legend="ra"><span class="sv-legend-dot" style="background:#7d6fd1"></span>$ra</span>
              <span class="sv-legend-chip" data-sv-legend="fp"><span class="sv-legend-dot" style="background:#d18f3a"></span>$fp</span>
              <span class="sv-legend-chip" data-sv-legend="saved"><span class="sv-legend-dot" style="background:#3fa06a"></span>$s*</span>
              <span class="sv-legend-chip" data-sv-legend="arg"><span class="sv-legend-dot" style="background:#3f8fd6"></span>$a*</span>
              <span class="sv-legend-chip" data-sv-legend="local"><span class="sv-legend-dot" style="background:#59b1a8"></span><span data-sv="leg-local">local</span></span>
            </div>
          </div>
          <div class="sv-toolbar" data-sv="mem-toolbar" hidden>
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
            <div class="sv-diagram-pane" data-sv="diagram-pane">
              <canvas data-sv="diagram" tabindex="0" role="img" aria-label="Interactive call frame diagram"></canvas>
              <div class="sv-hint" data-sv="diagram-hint">Click a frame or slot to inspect its header · double-click to open in Memory · wheel scrolls</div>
            </div>
            <div class="sv-detail-pane" data-sv="detail-pane" hidden>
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
              <h4 data-sv="inspector-title">Frame header / inspector</h4>
              <div data-sv="header-summary"></div>
              <pre class="sv-decode" data-sv="decode">Connect the tool and run a program, then click any frame or word.</pre>
            </div>
            <div class="sv-card sv-frames">
              <h4>Call stack</h4>
              <div data-sv="frames"><div class="sv-empty">No active frames.</div></div>
            </div>
          </section>
          <section class="sv-workspace" id="sv-view-activity" data-sv-panel="activity" hidden>
          <div class="sv-bottom">
          <div class="sv-spark-pane">
            <div class="sv-pane-label" data-sv="spark-label" title="Stack depth over time">Stack depth over time</div>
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
          <div class="sv-tooltip" data-sv="tooltip" role="tooltip" hidden></div>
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
      const diagramCanvas = root.querySelector("[data-sv='diagram']");
      const diagramPane = root.querySelector("[data-sv='diagram-pane']");
      const detailPane = root.querySelector("[data-sv='detail-pane']");
      const memToolbar = root.querySelector("[data-sv='mem-toolbar']");
      const modeButtons = [...root.querySelectorAll("[data-sv-mode]")];
      const legendInline = root.querySelector("[data-sv='legend-inline']");
      const diagramHintBox = root.querySelector("[data-sv='diagram-hint']");
      const inspectorTitle = root.querySelector("[data-sv='inspector-title']");
      const headerSummaryBox = root.querySelector("[data-sv='header-summary']");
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
      const tooltipEl = root.querySelector("[data-sv='tooltip']");

      function hideTooltip() {
        if (tooltipEl) tooltipEl.hidden = true;
      }

      function showTooltip(clientX, clientY, data) {
        if (!tooltipEl || !data || !data.title) {
          hideTooltip();
          return;
        }
        const metaLines = Array.isArray(data.metaLines) ? data.metaLines.filter(Boolean) : [];
        const headHtml = `<div class="sv-tip-head"><span>${escapeHtml(data.title)}</span>${data.tag ? `<span class="sv-tip-tag">${escapeHtml(data.tag)}</span>` : ""}</div>`;
        const bodyHtml = data.body ? `<div class="sv-tip-body">${escapeHtml(data.body)}</div>` : "";
        const metaHtml = metaLines.length
          ? `<div class="sv-tip-meta">${metaLines.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</div>`
          : "";
        tooltipEl.innerHTML = headHtml + bodyHtml + metaHtml;
        tooltipEl.style.borderLeftColor = data.color || "var(--accent)";
        tooltipEl.hidden = false;
        const rect = tooltipEl.getBoundingClientRect();
        const pad = 8;
        const offset = 14;
        let left = clientX + offset;
        let top = clientY + offset;
        if (left + rect.width > window.innerWidth - pad) left = clientX - rect.width - offset;
        if (top + rect.height > window.innerHeight - pad) top = clientY - rect.height - offset;
        left = Math.max(pad, Math.min(window.innerWidth - rect.width - pad, left));
        top = Math.max(pad, Math.min(window.innerHeight - rect.height - pad, top));
        tooltipEl.style.left = `${Math.round(left)}px`;
        tooltipEl.style.top = `${Math.round(top)}px`;
      }

      function registerRoleTooltip(reg, cat) {
        if (cat === "arg" || /^\$a[0-3]$/.test(reg || "")) {
          const argMatch = /^\$a([0-3])$/.exec(reg || "");
          if (argMatch) {
            const name = reg;
            return {
              title: t("{reg} · Argument #{num}", { reg: name, num: Number(argMatch[1]) + 1 }),
              body: t("Saves incoming argument {reg} on the stack so nested calls can safely reuse {reg}.", { reg: name })
            };
          }
          return {
            title: t("$a0–$a3 · Arguments"),
            body: t("Saves incoming function arguments on the stack so nested calls can safely reuse these registers.")
          };
        }
        if (cat === "ra" || reg === "$ra") {
          return {
            title: t("$ra · Return address"),
            body: t("Stores where execution resumes when this function runs jr $ra.")
          };
        }
        if (cat === "fp" || reg === "$fp") {
          return {
            title: t("$fp · Saved frame pointer"),
            body: t("Preserves the caller's frame pointer, linking the call chain together.")
          };
        }
        if (cat === "saved" || /^\$s[0-7]$/.test(reg || "")) {
          return {
            title: t("{reg} · Saved register", { reg: reg || "$s0–$s7" }),
            body: t("Callee-saved register preserved in the prologue and restored before returning (MIPS o32).")
          };
        }
        if (cat === "empty") {
          return {
            title: t("Reserved stack word"),
            body: t("Allocated when $sp moved down, not yet written by this frame.")
          };
        }
        return {
          title: reg ? t("{reg} · Local slot", { reg }) : t("Local stack slot"),
          body: t("Stack memory written inside this frame for local variables or temporary values.")
        };
      }

      function segmentRoleDescription(segment) {
        const id = segment?.id || "";
        if (id === "text") return t("Executable machine instructions of your program.");
        if (id === "data") return t("Static and global variables declared in .data.");
        if (id === "extern") return t("Extern global data addressed relative to $gp.");
        if (id === "heap") return t("Dynamic memory allocated at runtime (sbrk / malloc).");
        if (id === "stack") return t("Active call frames, saved registers, and local variables (grows down).");
        if (id === "args") return t("Program argument strings and headroom above the initial $sp.");
        if (id === "ktext") return t("Kernel and exception handler code.");
        if (id === "kdata") return t("Kernel data structures.");
        if (id === "mmio") return t("Memory-mapped I/O registers for devices like the terminal and keyboard.");
        if (id === "free" || id === "free-upper") return t("Unallocated user address space between heap and stack.");
        return t("Reserved or unmapped address range.");
      }

      function pointerChipDescription(id) {
        if (id === "pc") return t("Program Counter: address of the next instruction to execute.");
        if (id === "gp") return t("Global Pointer: base register for accessing .extern/.data globals.");
        if (id === "fp") return t("Frame Pointer: stable anchor inside the current call frame (0 if unused).");
        return t("Stack Pointer: points to the current top (lowest active address) of the stack.");
      }

      function slotTooltipData(address, region) {
        const addr = wordAddress(address);
        const value = readWord(addr);
        const cell = cells.get(addr);
        const segments = buildSegments();
        const seg = segmentAt(addr, segments);
        const sp = currentSp();
        const fp = currentFp();
        const cat = region ? classifySlot(cell, region.frame.id) : "local";
        const pos = describeSpOffset(addr);
        const role = region
          ? registerRoleTooltip(cat === "empty" ? null : cell?.register, cat)
          : {
              title: seg ? t(seg.label) : t("unmapped"),
              body: seg?.id === "stack" && addr < sp
                ? t("below $sp — released memory, contents are leftovers")
                : segmentRoleDescription(seg)
            };
        const metaLines = [
          `${t("Address")}: ${toHex32(addr)}${pos ? ` (${pos})` : ""}`,
          `${t("Word")}: ${toHex32(value)} (${value | 0})`
        ];
        if (region) {
          const frameOff = -(region.frame.spAtCall - addr);
          metaLines.push(`${t("Frame")}: #${region.frame.id} ${region.frame.name}() (${frameOff} B)`);
        }
        const meaning = describeSlotMeaning(value, region && cat !== "empty" ? cell?.register : null);
        if (meaning && meaning !== String(value | 0)) metaLines.push(meaning);
        if (addr === sp) metaLines.push(`$sp → ${t("top of stack")}`);
        if (fp !== 0 && addr === fp) metaLines.push(`$fp → ${t("frame anchor")}`);
        if (cell) {
          metaLines.push(t("step {step} · {instruction}", {
            step: cell.step,
            instruction: cell.instruction || "?"
          }));
        }
        return {
          title: role.title,
          tag: region ? `#${region.frame.id} ${region.frame.name}()` : (seg ? t(seg.label) : ""),
          body: role.body,
          metaLines,
          color: region ? SLOT_COLORS[cat] : (seg ? (SEGMENT_COLORS[seg.id] || "var(--accent)") : "var(--line)")
        };
      }

      function formatReturnValue(value) {
        const v = value | 0;
        return `${toHex32(v)} (${v})`;
      }

      function returnBannerTooltipData() {
        if (!lastReturned) return null;
        return {
          title: t("$v0 · Return value"),
          tag: `${lastReturned.name}()`,
          body: t("In MIPS, return values travel in register $v0 (not on the stack). The caller reads $v0 and combines it with its own values saved in its stack frame."),
          metaLines: [
            `${t("Returned")}: ${formatReturnValue(lastReturned.returnValue)}`,
            `$ra: ${toHex32(lastReturned.returnAddress)}`,
            t("step {step} · {instruction}", { step: lastReturned.step, instruction: "jr $ra" })
          ],
          color: SLOT_COLORS.ra
        };
      }

      function frameTooltipData(region) {
        if (!region) return null;
        const f = region.frame;
        const summary = summarizeFrame(region);
        const regList = summary.savedRegs.map((r) => r.reg).join(", ");
        const metaLines = [
          `${t("Caller")}: ${f.callerName || t("entry")}${f.callSite ? ` @ ${toHex32(f.callSite)}` : ""}`,
          `$ra: ${toHex32(f.returnAddress)}${labelFor(f.returnAddress) ? ` (${labelFor(f.returnAddress)})` : ""}`,
          `$sp: ${toHex32(f.spAtCall)} → ${region.size == null ? "—" : toHex32(region.low)}`
        ];
        if (Array.isArray(f.args)) {
          metaLines.push(`${t("Args")}: $a0=${formatValueShort(f.args[0])}  $a1=${formatValueShort(f.args[1])}`);
        }
        return {
          title: `#${f.id} ${f.name}()`,
          tag: region.size == null ? "—" : `${region.size} B`,
          body: regList
            ? t("Saved on stack: {regs}. Click to inspect header.", { regs: regList })
            : t("No saved registers yet. Click to inspect header."),
          metaLines,
          color: frameColor(f.id)
        };
      }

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
      let displayMode = "frames";
      let diagramScrollY = 0;
      let diagramMaxScrollY = 0;
      let diagramHitBoxes = [];
      let diagramFrameBounds = new Map();
      let hoveredDiagramKey = null;
      let lastReturned = null;
      let inspectorMode = "auto";
      let headerSummaryMarkup = "";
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
      let trackedV0 = null;
      let trackedArgs = null;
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
        trackedV0 = readRegister(2) | 0;
        trackedArgs = [readRegister(4) | 0, readRegister(5) | 0, readRegister(6) | 0, readRegister(7) | 0];
        trackedPc = (latestSnapshot?.pc ?? ctx.engine?.pc ?? 0) >>> 0;
        pendingTransfer = null;
        observerCallTarget = null;
        densityCache = null;
        if (isStackAddress(trackedSp)) {
          deepestSp = trackedSp;
          spSamples.push({ step: Number(latestSnapshot?.steps) || 0, sp: trackedSp });
        }
        selectedFrameId = null;
        lastReturned = null;
        inspectorMode = "auto";
        headerSummaryMarkup = "";
        diagramScrollY = 0;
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
          trackedV0: typeof trackedV0 === "undefined" ? null : trackedV0,
          trackedArgs: typeof trackedArgs !== "undefined" && Array.isArray(trackedArgs) ? trackedArgs.slice() : null,
          trackedPc,
          pendingTransfer,
          deepestSp,
          warnCount,
          lastWriteAddress,
          lastReturned: typeof lastReturned === "undefined" ? null : lastReturned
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
        if (typeof trackedV0 !== "undefined" && typeof delta.trackedV0 !== "undefined") trackedV0 = delta.trackedV0;
        if (typeof trackedArgs !== "undefined" && typeof delta.trackedArgs !== "undefined") {
          trackedArgs = Array.isArray(delta.trackedArgs) ? delta.trackedArgs.slice() : null;
        }
        trackedPc = delta.trackedPc;
        pendingTransfer = delta.pendingTransfer;
        deepestSp = delta.deepestSp;
        lastWriteAddress = delta.lastWriteAddress;
        if (typeof lastReturned !== "undefined" && typeof delta.lastReturned !== "undefined") lastReturned = delta.lastReturned;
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
        const v0Change = findRegisterChange(event.registerChanges, 2);
        const accesses = Array.isArray(event.memoryAccesses) ? event.memoryAccesses : [];
        const segments = spChange || accesses.length || deepestSp == null ? buildSegments() : null;
        const spBefore = Number.isFinite(trackedSp) ? trackedSp >>> 0 : (spChange ? spChange.before >>> 0 : currentSp());

        if (spChange) trackedSp = spChange.after >>> 0;
        if (fpChange) trackedFp = fpChange.after >>> 0;
        if (raChange) trackedRa = raChange.after >>> 0;
        else if (!Number.isFinite(trackedRa)) trackedRa = readRegister(REG_RA) >>> 0;
        if (v0Change) trackedV0 = v0Change.after | 0;
        else if (typeof trackedV0 !== "undefined" && !Number.isFinite(trackedV0)) trackedV0 = readRegister(2) | 0;
        if (typeof trackedArgs !== "undefined") {
          if (!Array.isArray(trackedArgs)) {
            trackedArgs = typeof readRegister === "function"
              ? [readRegister(4) | 0, readRegister(5) | 0, readRegister(6) | 0, readRegister(7) | 0]
              : [0, 0, 0, 0];
          }
          for (let argIdx = 0; argIdx < 4; argIdx += 1) {
            const argChange = findRegisterChange(event.registerChanges, 4 + argIdx);
            if (argChange) trackedArgs[argIdx] = argChange.after | 0;
          }
        }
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
            if (typeof readRegister === "function") {
              lastReturned = {
                id: returned.id,
                name: returned.name,
                returnValue: (typeof trackedV0 !== "undefined" && Number.isFinite(trackedV0))
                  ? (trackedV0 | 0)
                  : (readRegister(2) | 0),
                returnAddress: target >>> 0,
                callerId: returned.callerId || 0,
                callerName: returned.callerName || "",
                step,
                spDelta: (sp - returned.spAtCall) | 0
              };
            }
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
              text: t("{instruction} — returned from {name} to {address} ($v0 = {val}); {count} frame(s) closed, depth is now {depth}", {
                instruction: instruction || "return",
                name: returned.name,
                address: toHex32(target),
                val: typeof lastReturned !== "undefined" && lastReturned ? formatReturnValue(lastReturned.returnValue) : toHex32(readRegister(2)),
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
          const caller = frames.length ? frames[frames.length - 1] : null;
          const capturedArgs = (typeof trackedArgs !== "undefined" && Array.isArray(trackedArgs))
            ? trackedArgs.slice()
            : (typeof readRegister === "function"
              ? [readRegister(4) | 0, readRegister(5) | 0, readRegister(6) | 0, readRegister(7) | 0]
              : null);
          frameSeq += 1;
          frames.push({
            id: frameSeq,
            name: frameName(target),
            target,
            callSite,
            returnAddress,
            spAtCall: sp,
            callerId: caller?.id || 0,
            callerName: caller?.name || "",
            args: capturedArgs,
            stepAtCall: step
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

      function ensureSnapshot(force = false) {
        if ((force || !latestSnapshot) && typeof ctx.engine?.getSnapshot === "function") {
          const snap = ctx.engine.getSnapshot({ includeDataRows: false, shareMemoryWords: true });
          if (snap) {
            latestSnapshot = snap;
            syncLabels(snap, force || !Number.isFinite(lastRuntimeRevision) || (snap.runtimeRevision >>> 0) !== lastRuntimeRevision);
            if (Number.isFinite(snap.runtimeRevision)) {
              lastRuntimeRevision = snap.runtimeRevision >>> 0;
            }
          }
        }
        return latestSnapshot;
      }

      function updateExecState() {
        const snap = ensureSnapshot();
        const assembled = snap?.assembled === true || Boolean(ctx.engine?.program);
        const halted = snap?.halted === true || ctx.engine?.halted === true;
        const backstepDepth = Number(snap?.backstepDepth ?? ctx.engine?.backstepDepth ?? 0);
        const running = ctx.runtimeControls?.isRunning?.() === true;
        untilButtons.forEach((button, kind) => {
          button.setAttribute("aria-pressed", armedStop?.kind === kind ? "true" : "false");
          button.disabled = !connected || !assembled || halted
            || (running && armedStop?.kind !== kind)
            || (kind === "finish" && !activeFrame())
            || (kind === "watch" && selectedAddress == null);
        });
        runButtons.forEach((button, kind) => {
          if (kind === "pause") button.disabled = !running;
          else if (kind === "backstep") button.disabled = !connected || running || !(backstepDepth > 0);
          else button.disabled = !connected || running || !assembled || halted;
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
        const width = Math.max(1, canvas.clientWidth || Math.round(rect.width));
        const height = Math.max(1, canvas.clientHeight || Math.round(rect.height));
        const pixelWidth = Math.max(1, Math.round(width * ratio));
        const pixelHeight = Math.max(1, Math.round(height * ratio));
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        const context = canvas.getContext("2d");
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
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
        const ordered = highTop ? [...segments].reverse() : segments;

        const linearX = 1;
        const linearW = width >= 145 ? 12 : 0;
        const bridgeW = linearW ? 10 : 0;
        const bandLeft = linearW ? (linearX + linearW + bridgeW) : 0;
        const mapTop = linearW ? 14 : 0;
        const availHeight = Math.max(40, height - mapTop);
        let cursor = mapTop;

        // Every band has to fit, however short the strip is on a phone: give each a
        // small floor so tiny live regions stay clickable while large regions keep
        // visually faithful proportions on the shared log scale.
        const minBand = Math.min(13, availHeight / ordered.length);
        const shareTotal = ordered.reduce((sum, segment) => sum + bandShare(segment.end - segment.start), 0) || 1;
        const remainingHeight = Math.max(0, availHeight - minBand * ordered.length);
        const bandHeights = ordered.map((segment) =>
          minBand + bandShare(segment.end - segment.start) / shareTotal * remainingHeight
        );
        const markerLaneWidth = 6;
        const markerStart = width - MARKER_CHIPS.length * markerLaneWidth;
        const stripX = markerStart - 12;
        const linearY = (addr) => {
          const frac = Math.max(0, Math.min(1, addr / ADDRESS_SPACE_END));
          return highTop ? mapTop + availHeight * (1 - frac) : mapTop + availHeight * frac;
        };

        // Header micro-labels for the 4 GiB linear rail and log-scaled bands.
        if (linearW) {
          context.save();
          context.font = "9px Consolas, 'Courier New', monospace";
          context.fillStyle = colors.faint;
          context.textAlign = "center";
          context.fillText("4G", Math.round(linearX + linearW / 2), 7);
          context.textAlign = "left";
          context.fillText("log", bandLeft + 4, 7);
          context.strokeStyle = withAlpha(colors.line, 0.45);
          context.beginPath();
          context.moveTo(0, mapTop - 0.5);
          context.lineTo(width, mapTop - 0.5);
          context.stroke();
          context.restore();
        }

        // Left theoretical 4 GiB linear rail (0x00000000..0xFFFFFFFF).
        if (linearW) {
          context.fillStyle = colors.inset;
          context.fillRect(linearX, mapTop, linearW, availHeight);
          ordered.forEach((segment) => {
            const color = SEGMENT_COLORS[segment.id] || colors.line;
            const ly0 = linearY(highTop ? segment.end : segment.start);
            const ly1 = linearY(highTop ? segment.start : segment.end);
            context.fillStyle = withAlpha(color, segment.id === "free" || segment.id.startsWith("reserved") ? 0.2 : 0.72);
            context.fillRect(linearX, Math.min(ly0, ly1), linearW, Math.max(1, Math.abs(ly1 - ly0)));
          });
          // Exact 2 GiB kernel/user boundary (0x80000000).
          const midY = Math.round(linearY(0x80000000)) + 0.5;
          context.strokeStyle = colors.text;
          context.beginPath();
          context.moveTo(linearX, midY);
          context.lineTo(linearX + linearW, midY);
          context.stroke();
          context.strokeStyle = withAlpha(colors.line, 0.85);
          context.strokeRect(linearX + 0.5, mapTop + 0.5, linearW - 1, availHeight - 1);
        }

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

          // Connector trapezoid from true 4 GiB linear position to log-scaled band.
          if (linearW) {
            const lyA = linearY(highTop ? segment.end : segment.start);
            const lyB = linearY(highTop ? segment.start : segment.end);
            context.fillStyle = withAlpha(color, 0.14);
            context.beginPath();
            context.moveTo(linearX + linearW, lyA);
            context.lineTo(bandLeft, y0);
            context.lineTo(bandLeft, y1);
            context.lineTo(linearX + linearW, lyB);
            context.closePath();
            context.fill();
          }

          // A band the program never touches stays nearly transparent; one it
          // fills goes solid. Colour and height then answer different questions:
          // how big the region is, and how much of it is really in use.
          const baseAlpha = occupancyAlpha(usage.touched[index] || 0, span);
          context.fillStyle = withAlpha(color, baseAlpha);
          context.fillRect(bandLeft, y0, width - bandLeft, y1 - y0);

          // Inside the stack band, separate what the frames hold right now from the
          // ground the stack has given back: both are "stack", only one is live.
          if (segment.id === "stack" && Number.isFinite(deepestSp)) {
            const liveStart = sp >= segment.start && sp < initialSp ? sp : initialSp;
            const fillStackRange = (low, high, alpha) => {
              const a = yForAddress(low);
              const b = yForAddress(high);
              context.fillStyle = withAlpha(color, alpha);
              context.fillRect(bandLeft, Math.min(a, b), width - bandLeft, Math.abs(b - a));
            };
            if (deepestSp < liveStart) fillStackRange(deepestSp, liveStart, 0.14);
            if (liveStart < initialSp) fillStackRange(liveStart, initialSp, 0.26);
          }

          context.fillStyle = color;
          context.fillRect(bandLeft, y0, 3, y1 - y0);
          context.strokeStyle = withAlpha(colors.line, 0.55);
          context.beginPath();
          context.moveTo(bandLeft, y1 + 0.5);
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
            context.fillRect(stripX, y0 + position * bucketHeight, 9, Math.min(y1 - y0 - position * bucketHeight, Math.max(1, bucketHeight)));
          }
          context.strokeStyle = withAlpha(colors.line, 0.75);
          context.strokeRect(stripX + 0.5, y0 + 0.5, 8, Math.max(1, y1 - y0 - 1));

          const textX = bandLeft + 6;
          const textMaxW = Math.max(12, stripX - textX - 4);
          if (bandHeight >= 15) {
            context.fillStyle = colors.text;
            const titleY = bandHeight >= 34 ? Math.round(y0 + 11) : Math.round(y0 + bandHeight / 2);
            context.fillText(t(segment.label), textX, titleY, textMaxW);
          }
          if (bandHeight >= 34) {
            context.fillStyle = segment.id === "stack" ? colors.text : colors.muted;
            context.fillText(`${toHex32(segment.start)} · ${formatSpan(span)}`, textX, Math.round(y0 + 24), textMaxW);
          }
          if (bandHeight >= 48) {
            const occupancy = describeOccupancy(usage.touched[index] || 0, span);
            if (occupancy) {
              context.fillStyle = withAlpha(color, 0.95);
              context.fillText(occupancy, textX, Math.round(y0 + 37), textMaxW);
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
            context.moveTo(bandLeft + 3, y);
            context.lineTo(stripX, y);
            context.stroke();
            context.restore();
          }

          // Viewport indicator only applies to the zoomable Memory detail view.
          if (displayMode === "memory") {
            const overlapLow = Math.max(segment.start, viewLow);
            const overlapHigh = Math.min(segment.end, viewHigh);
            if (overlapHigh > overlapLow) {
              const yA = yForAddress(highTop ? overlapHigh : overlapLow);
              const yB = yForAddress(highTop ? overlapLow : overlapHigh);
              context.strokeStyle = colors.accent;
              context.lineWidth = 2;
              context.strokeRect(bandLeft + 1, Math.min(yA, yB) - 1, markerStart - bandLeft - 2, Math.max(3, Math.abs(yB - yA) + 2));
              context.lineWidth = 1;
            }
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
          context.fillText(t("No $sp movement recorded yet."), 6, height / 2, Math.max(40, width - 12));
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
        const headroom = 24;
        const depthY = (depth) => height - 2 - (depth / maxDepth) * Math.max(8, height - headroom - 2);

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
          if (height >= 96 && y >= 32) context.fillText(t("{bytes} B", { bytes: Math.round(depth) }), 4, y - 6);
        }

        context.beginPath();
        context.moveTo(0, height - 1);
        depths.forEach((depth, index) => context.lineTo(stepX(index), depthY(depth)));
        context.lineTo(width - 1, depthY(depths[depths.length - 1]));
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
        context.lineTo(width - 1, depthY(depths[depths.length - 1]));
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

        // Dedicated top header band keeps the summary clear of the peak line.
        const summary = `${t("max {bytes} B", { bytes: peakDepth })}   ${t("now {bytes} B", { bytes: depths[depths.length - 1] })}`;
        context.fillStyle = colors.surface;
        context.fillRect(1, 1, width - 2, 16);
        context.strokeStyle = withAlpha(colors.line, 0.3);
        context.beginPath();
        context.moveTo(1, 17.5);
        context.lineTo(width - 1, 17.5);
        context.stroke();
        context.fillStyle = colors.muted;
        context.fillText(summary, 6, 9);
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

      // ------------------------------------------------------------- frame diagram

      function classifySlot(cell, frameId) {
        if (!cell || (frameId != null && cell.frameId !== frameId)) return "empty";
        const reg = cell.register || "";
        if (reg === "$ra") return "ra";
        if (reg === "$fp") return "fp";
        if (/^\$s[0-7]$/.test(reg)) return "saved";
        if (/^\$a[0-3]$/.test(reg)) return "arg";
        return "local";
      }

      function slotCategoryLabel(category) {
        if (category === "ra") return t("return");
        if (category === "fp") return t("frame link");
        if (category === "saved") return t("saved reg");
        if (category === "arg") return t("argument");
        if (category === "local") return t("local");
        return t("reserved");
      }

      function formatValueShort(value) {
        return hexValues ? toHex32(value) : String(value | 0);
      }

      function summarizeFrame(region) {
        const counts = { ra: 0, fp: 0, saved: 0, arg: 0, local: 0, empty: 0 };
        const savedRegs = [];
        const seenRegs = new Set();
        const slots = [];
        if (region.size != null && region.size > 0) {
          const first = Math.ceil(region.low / 4) * 4;
          for (let addr = first; addr <= region.high; addr += 4) {
            const cell = cells.get(addr);
            const cat = classifySlot(cell, region.frame.id);
            counts[cat] += 1;
            const reg = cat !== "empty" ? (cell?.register || "") : "";
            if (reg && !seenRegs.has(reg) && (cat === "ra" || cat === "fp" || cat === "saved" || cat === "arg")) {
              seenRegs.add(reg);
              savedRegs.push({ reg, cat, address: addr });
            }
            if (slots.length < MAX_FRAME_SLOTS) {
              slots.push({
                address: addr,
                offset: -(region.frame.spAtCall - addr),
                cell,
                cat,
                value: readWord(addr)
              });
            }
          }
          slots.reverse();
        }
        const total = Math.max(1, counts.ra + counts.fp + counts.saved + counts.arg + counts.local + counts.empty);
        return { counts, savedRegs, slots, total };
      }

      function drawRoundedRect(context, x, y, w, h, r) {
        const radius = Math.min(r, w / 2, h / 2);
        context.beginPath();
        context.moveTo(x + radius, y);
        context.lineTo(x + w - radius, y);
        context.quadraticCurveTo(x + w, y, x + w, y + radius);
        context.lineTo(x + w, y + h - radius);
        context.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        context.lineTo(x + radius, y + h);
        context.quadraticCurveTo(x, y + h, x, y + h - radius);
        context.lineTo(x, y + radius);
        context.quadraticCurveTo(x, y, x + radius, y);
        context.closePath();
      }

      function renderDiagramEmptyState(context, colors, width, height) {
        const pad = 18;
        const cardW = Math.min(460, Math.max(240, width - pad * 2));
        const cardX = Math.round((width - cardW) / 2);
        let y = 18;

        context.textBaseline = "middle";
        context.font = "bold 13px 'Segoe UI', Tahoma, sans-serif";
        context.fillStyle = colors.text;
        context.fillText(connected ? t("Waiting for the first function call") : t("How a MIPS call frame looks"), cardX, y);
        y += 18;
        context.font = "11px 'Segoe UI', Tahoma, sans-serif";
        context.fillStyle = colors.muted;
        context.fillText(
          connected
            ? t("Step or run the program until a jal/jalr call executes.")
            : t("Connect to MIPS, then Step or Run to watch live frames stack up here."),
          cardX, y, cardW
        );
        y += 22;

        // Educational anatomy diagram of a single MIPS o32 call frame.
        const bands = [
          { cat: "arg", label: "$a0–$a3", title: t("Incoming arguments / caller home"), offset: "+0..+12" },
          { cat: "ra", label: "$ra", title: t("Saved return address (where jr $ra jumps)"), offset: "-4" },
          { cat: "fp", label: "$fp", title: t("Saved caller frame pointer (chain link)"), offset: "-8" },
          { cat: "saved", label: "$s0–$s7", title: t("Callee-saved registers preserved for caller"), offset: "-12.." },
          { cat: "local", label: "local", title: t("Local variables, buffers & outgoing call args"), offset: "…" }
        ];
        const headerH = 28;
        const rowH = 30;
        const totalH = headerH + bands.length * rowH + 8;

        context.fillStyle = withAlpha(colors.raised, 0.96);
        drawRoundedRect(context, cardX, y, cardW, totalH, 6);
        context.fill();
        context.strokeStyle = colors.line;
        context.lineWidth = 1.2;
        context.stroke();

        // Header bar.
        context.fillStyle = withAlpha(FRAME_COLORS[0], 0.2);
        context.fillRect(cardX + 1, y + 1, cardW - 2, headerH);
        context.fillStyle = FRAME_COLORS[0];
        context.fillRect(cardX + 1, y + 1, 5, headerH);
        context.font = "bold 11px Consolas, 'Courier New', monospace";
        context.fillStyle = colors.text;
        context.fillText(`#1 ${t("function_name(args)")}`, cardX + 14, y + headerH / 2);
        context.font = "10px Consolas, 'Courier New', monospace";
        context.fillStyle = colors.muted;
        const highTag = t("high addresses ↑");
        context.fillText(highTag, cardX + cardW - context.measureText(highTag).width - 10, y + headerH / 2);

        let ry = y + headerH + 4;
        bands.forEach((band) => {
          const color = SLOT_COLORS[band.cat];
          context.fillStyle = withAlpha(color, 0.14);
          context.fillRect(cardX + 8, ry + 2, cardW - 16, rowH - 4);
          context.fillStyle = color;
          context.fillRect(cardX + 8, ry + 2, 4, rowH - 4);

          context.font = "10px Consolas, 'Courier New', monospace";
          context.fillStyle = colors.faint;
          context.fillText(band.offset, cardX + 18, ry + rowH / 2);
          context.font = "bold 11px Consolas, 'Courier New', monospace";
          context.fillStyle = color;
          context.fillText(band.label, cardX + 70, ry + rowH / 2);
          context.font = "11px 'Segoe UI', Tahoma, sans-serif";
          context.fillStyle = colors.text;
          context.fillText(band.title, cardX + 132, ry + rowH / 2, Math.max(40, cardW - 150));
          diagramHitBoxes.push({
            kind: "demo-band",
            cat: band.cat,
            label: band.label,
            title: band.title,
            offset: band.offset,
            key: `demo:${band.cat}`,
            x: cardX + 8, y: ry + 2, w: cardW - 16, h: rowH - 4
          });
          ry += rowH;
        });

        // $sp pointer marker at the bottom of the sample frame.
        const spY = y + totalH + 14;
        context.strokeStyle = SEGMENT_COLORS.stack;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(cardX, spY - 12);
        context.lineTo(cardX + cardW, spY - 12);
        context.stroke();
        context.fillStyle = SEGMENT_COLORS.stack;
        context.font = "bold 10px Consolas, 'Courier New', monospace";
        context.fillText(`$sp = ${toHex32(currentSp())} (${t("stack grows down ↓")})`, cardX + 6, spY);

        if (lastReturned) {
          const banY = spY + 22;
          if (banY + 26 < height) {
            const hovered = hoveredDiagramKey === "return-banner";
            context.fillStyle = withAlpha(SLOT_COLORS.ra, hovered ? 0.24 : 0.14);
            drawRoundedRect(context, cardX, banY, cardW, 26, 4);
            context.fill();
            context.strokeStyle = withAlpha(SLOT_COLORS.ra, hovered ? 0.9 : 0.58);
            context.lineWidth = hovered ? 1.5 : 1;
            context.stroke();
            const badgeText = t("via register $v0");
            context.font = "bold 9px system-ui, -apple-system, sans-serif";
            const badgeW = Math.min(120, context.measureText(badgeText).width + 12);
            const badgeX = cardX + cardW - badgeW - 6;
            context.fillStyle = withAlpha(SLOT_COLORS.ra, 0.22);
            drawRoundedRect(context, badgeX, banY + 5, badgeW, 16, 3);
            context.fill();
            context.fillStyle = SLOT_COLORS.ra;
            context.textAlign = "center";
            context.fillText(badgeText, badgeX + badgeW / 2, banY + 13);
            context.textAlign = "left";
            context.fillStyle = colors.text;
            context.font = "11px Consolas, 'Courier New', monospace";
            context.fillText(
              t("Last return: {name}() → $v0 = {val}", {
                name: lastReturned.name,
                val: formatReturnValue(lastReturned.returnValue)
              }),
              cardX + 10, banY + 13, Math.max(80, badgeX - cardX - 18)
            );
            diagramHitBoxes.push({
              kind: "return-banner",
              key: "return-banner",
              x: cardX, y: banY, w: cardW, h: 26
            });
          }
        }
      }

      function renderFrameDiagram() {
        const { context, width, height } = prepareCanvas(diagramCanvas);
        const colors = themeColors();
        diagramHitBoxes = [];
        diagramFrameBounds = new Map();
        context.fillStyle = colors.surface;
        context.fillRect(0, 0, width, height);

        const regions = frameRegions();
        if (!regions.length) {
          diagramMaxScrollY = 0;
          diagramScrollY = 0;
          renderDiagramEmptyState(context, colors, width, height);
          return;
        }

        const sp = currentSp();
        const fp = currentFp();
        const ordered = highTop ? [...regions].slice(-MAX_VISIBLE_FRAMES) : [...regions].slice(-MAX_VISIBLE_FRAMES).reverse();
        const arrowGutter = 52;
        const rightMargin = lastReturned ? 32 : 18;
        const cardX = arrowGutter + 4;
        const cardW = Math.max(220, width - cardX - rightMargin);
        const headerH = 50;
        const slotH = 26;
        const cardGap = 22;
        const topPad = 18;
        const bottomPad = 48;

        // Precompute layout boxes.
        const laidOut = [];
        let cursorY = topPad;
        const activeId = regions[regions.length - 1].frame.id;
        ordered.forEach((region) => {
          const summary = summarizeFrame(region);
          const displaySlots = highTop ? summary.slots : [...summary.slots].reverse();
          const moreCount = region.size != null && region.size > MAX_FRAME_SLOTS * 4
            ? Math.ceil(region.size / 4) - MAX_FRAME_SLOTS
            : 0;
          const bodyH = region.size == null || region.size === 0
            ? 24
            : displaySlots.length * slotH + (moreCount > 0 ? 18 : 0) + 6;
          const totalH = headerH + bodyH;
          laidOut.push({ region, summary, displaySlots, moreCount, x: cardX, y: cursorY, w: cardW, h: totalH, isActive: region.frame.id === activeId });
          cursorY += totalH + cardGap;
        });

        const totalContentH = cursorY + bottomPad + (lastReturned ? 32 : 0);
        diagramMaxScrollY = Math.max(0, Math.round(totalContentH - height));
        diagramScrollY = Math.round(Math.max(0, Math.min(diagramMaxScrollY, diagramScrollY)));

        context.save();
        context.translate(0, -diagramScrollY);

        const boxByFrameId = new Map();
        laidOut.forEach((item) => {
          boxByFrameId.set(item.region.frame.id, item);
          diagramFrameBounds.set(item.region.frame.id, { y: Math.round(item.y), h: Math.round(item.h) });
        });

        // 1. Curved call chain arrows in the left gutter (caller -> callee).
        laidOut.forEach((item) => {
          const callerId = item.region.frame.callerId;
          if (!callerId || !boxByFrameId.has(callerId)) return;
          const caller = boxByFrameId.get(callerId);
          const fromY = caller.y + headerH / 2;
          const toY = item.y + headerH / 2;
          const color = frameColor(item.region.frame.id);
          const lane = 12 + ((item.region.frame.id - 1) % 3) * 9;
          context.strokeStyle = withAlpha(color, 0.78);
          context.lineWidth = 1.6;
          context.beginPath();
          context.moveTo(caller.x, fromY);
          context.bezierCurveTo(lane, fromY, lane, toY, item.x - 4, toY);
          context.stroke();
          // Arrowhead.
          context.fillStyle = color;
          context.beginPath();
          context.moveTo(item.x, toY);
          context.lineTo(item.x - 6, toY - 3.5);
          context.lineTo(item.x - 6, toY + 3.5);
          context.closePath();
          context.fill();
        });

        // 2. Draw each frame card.
        laidOut.forEach((item) => {
          const { region, summary, displaySlots, moreCount, x, y, w, h, isActive } = item;
          const f = region.frame;
          const color = frameColor(f.id);
          const isSelected = selectedFrameId === f.id;
          const isHovered = hoveredDiagramKey === `frame:${f.id}`;

          // Skip cards completely outside viewport for fast drawing.
          if (y + h < diagramScrollY - 40 || y > diagramScrollY + height + 40) return;

          // Card container aligned to crisp integer pixels (no shadowBlur to keep text sharp).
          const cx = Math.round(x);
          const cy = Math.round(y);
          const cw = Math.round(w);
          const ch = Math.round(h);
          context.fillStyle = isSelected ? withAlpha(color, 0.08) : colors.raised;
          drawRoundedRect(context, cx, cy, cw, ch, 8);
          context.fill();
          context.strokeStyle = isSelected ? color : (isHovered ? withAlpha(color, 0.85) : (isActive ? color : colors.line));
          context.lineWidth = isSelected || isActive ? 2 : 1;
          drawRoundedRect(context, cx, cy, cw, ch, 8);
          context.stroke();
          context.lineWidth = 1;

          // Header band (prologue / metadata).
          context.fillStyle = withAlpha(color, isActive ? 0.18 : 0.11);
          context.fillRect(cx + 1, cy + 1, cw - 2, headerH - 1);
          context.fillStyle = color;
          context.fillRect(cx + 1, cy + 1, 5, headerH - 1);

          context.textBaseline = "middle";
          context.font = "bold 13px Consolas, 'Courier New', monospace";
          context.fillStyle = colors.text;
          const titleText = `#${f.id} ${f.name}()`;
          context.fillText(titleText, cx + 14, Math.round(cy + 16), Math.max(80, cw - 160));

          // Active / Waiting pill + size badge on the right of the header.
          const sizeLabel = region.size == null ? "—" : `${region.size} B`;
          const statusLabel = isActive ? t("ACTIVE") : t("WAITING");
          context.font = "bold 10px Consolas, 'Courier New', monospace";
          const sizeW = Math.round(context.measureText(sizeLabel).width + 12);
          const statusW = Math.round(context.measureText(statusLabel).width + 12);
          const rightEdge = Math.round(cx + cw - 10);
          context.fillStyle = withAlpha(color, isActive ? 0.24 : 0.14);
          drawRoundedRect(context, rightEdge - sizeW, cy + 7, sizeW, 18, 4);
          context.fill();
          context.fillStyle = colors.text;
          context.fillText(sizeLabel, rightEdge - sizeW + 6, Math.round(cy + 16));

          context.fillStyle = isActive ? withAlpha(SEGMENT_COLORS.data, 0.22) : withAlpha(colors.line, 0.2);
          drawRoundedRect(context, rightEdge - sizeW - statusW - 6, cy + 7, statusW, 18, 4);
          context.fill();
          context.fillStyle = isActive ? SEGMENT_COLORS.data : colors.muted;
          context.fillText(statusLabel, rightEdge - sizeW - statusW, Math.round(cy + 16));

          // Second line of header: caller, captured args, $ra.
          context.font = "10.5px Consolas, 'Courier New', monospace";
          context.fillStyle = colors.muted;
          const argsText = Array.isArray(f.args)
            ? `$a0=${formatValueShort(f.args[0])} $a1=${formatValueShort(f.args[1])}`
            : "";
          const raLabel = labelFor(f.returnAddress) || toHex32(f.returnAddress);
          const subLine = [
            f.callerName ? `${t("from")} ${f.callerName}` : null,
            `$ra→${raLabel}`,
            argsText
          ].filter(Boolean).join("  ·  ");
          context.fillText(subLine, cx + 14, Math.round(cy + 36), Math.max(80, cw - 26));

          // Register header hit box.
          diagramHitBoxes.push({
            kind: "frame",
            frameId: f.id,
            key: `frame:${f.id}`,
            x, y: y - diagramScrollY, w, h: headerH
          });

          // Mini composition bar along bottom edge of header.
          let bx = x + 1;
          const barW = w - 2;
          const cats = ["ra", "fp", "saved", "arg", "local", "empty"];
          cats.forEach((cat) => {
            const count = summary.counts[cat];
            if (!count) return;
            const segW = (count / summary.total) * barW;
            context.fillStyle = withAlpha(SLOT_COLORS[cat], cat === "empty" ? 0.2 : 0.85);
            context.fillRect(bx, y + headerH - 3, segW, 3);
            bx += segW;
          });

          // Body slots.
          let sy = y + headerH + 3;
          if (region.size == null) {
            context.font = "italic 11px Consolas, 'Courier New', monospace";
            context.fillStyle = colors.warn;
            context.fillText(t("$sp is outside the stack region."), x + 12, sy + 10);
            return;
          }
          if (region.size === 0) {
            context.font = "italic 11px Consolas, 'Courier New', monospace";
            context.fillStyle = colors.faint;
            context.fillText(t("This frame reserves no stack space yet."), x + 12, sy + 10);
            return;
          }

          displaySlots.forEach((slot) => {
            const slotColor = SLOT_COLORS[slot.cat];
            const isSlotSelected = selectedAddress === slot.address;
            const isSlotHovered = hoveredDiagramKey === `slot:${slot.address}`;
            const isSp = slot.address === sp;
            const isFp = fp !== 0 && slot.address === fp;

            context.fillStyle = isSlotSelected
              ? withAlpha(colors.accent, 0.22)
              : (isSlotHovered ? withAlpha(slotColor, 0.2) : withAlpha(slotColor, slot.cat === "empty" ? 0.05 : 0.12));
            context.fillRect(x + 6, sy + 1, w - 12, slotH - 2);
            context.fillStyle = withAlpha(slotColor, slot.cat === "empty" ? 0.35 : 0.95);
            context.fillRect(x + 6, sy + 1, 4, slotH - 2);

            if (isSlotSelected) {
              context.strokeStyle = colors.accent;
              context.strokeRect(x + 6.5, sy + 1.5, w - 13, slotH - 3);
            }

            const mid = sy + slotH / 2;
            context.font = "10px Consolas, 'Courier New', monospace";
            context.fillStyle = colors.faint;
            context.fillText(`${slot.offset}`, x + 14, mid);

            context.fillStyle = slot.cat === "empty" ? colors.faint : slotColor;
            context.font = slot.cat === "empty" ? "10px Consolas, 'Courier New', monospace" : "bold 10px Consolas, 'Courier New', monospace";
            const regText = slot.cat === "empty" ? "—" : (slot.cell?.register || slotCategoryLabel(slot.cat));
            context.fillText(regText, x + 52, mid, 50);

            context.font = "11px Consolas, 'Courier New', monospace";
            context.fillStyle = slot.cat === "empty" ? colors.faint : colors.text;
            context.fillText(formatValueShort(slot.value), x + 106, mid);

            const meaning = describeSlotMeaning(slot.value, slot.cat === "empty" ? null : slot.cell?.register);
            if (meaning && w > 280) {
              context.font = "10px Consolas, 'Courier New', monospace";
              context.fillStyle = colors.muted;
              context.fillText(meaning, x + 194, mid, Math.max(20, w - 256));
            }

            // Right-edge live register pointer tags ($sp / $fp).
            let tagX = x + w - 10;
            if (isSp) {
              const tw = context.measureText("$sp").width + 8;
              tagX -= tw;
              context.fillStyle = withAlpha(SEGMENT_COLORS.stack, 0.22);
              drawRoundedRect(context, tagX, sy + 3, tw, 15, 2);
              context.fill();
              context.fillStyle = SEGMENT_COLORS.stack;
              context.font = "bold 10px Consolas, 'Courier New', monospace";
              context.fillText("$sp", tagX + 4, mid);
              tagX -= 4;
            }
            if (isFp) {
              const tw = context.measureText("$fp").width + 8;
              tagX -= tw;
              context.fillStyle = withAlpha(SEGMENT_COLORS.text, 0.22);
              drawRoundedRect(context, tagX, sy + 3, tw, 15, 2);
              context.fill();
              context.fillStyle = SEGMENT_COLORS.text;
              context.font = "bold 10px Consolas, 'Courier New', monospace";
              context.fillText("$fp", tagX + 4, mid);
            }

            diagramHitBoxes.push({
              kind: "slot",
              frameId: f.id,
              address: slot.address,
              key: `slot:${slot.address}`,
              x: x + 6, y: sy - diagramScrollY, w: w - 12, h: slotH
            });
            sy += slotH;
          });

          if (moreCount > 0) {
            context.font = "italic 10px Consolas, 'Courier New', monospace";
            context.fillStyle = colors.faint;
            context.fillText(t("… +{count} more word(s) — double-click to open in Memory", { count: moreCount }), x + 14, sy + 9);
          }
        });

        // 3. Current $sp line below the innermost frame.
        const spBarY = cursorY - 6;
        context.strokeStyle = SEGMENT_COLORS.stack;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(cardX, spBarY);
        context.lineTo(cardX + cardW, spBarY);
        context.stroke();
        context.fillStyle = SEGMENT_COLORS.stack;
        context.font = "bold 10px Consolas, 'Courier New', monospace";
        context.fillText(`$sp = ${toHex32(sp)}`, cardX + 4, spBarY + 12);

        if (lastReturned) {
          const banY = spBarY + 26;
          const banH = 26;
          const hovered = hoveredDiagramKey === "return-banner";
          context.fillStyle = withAlpha(SLOT_COLORS.ra, hovered ? 0.24 : 0.14);
          drawRoundedRect(context, cardX, banY, cardW, banH, 4);
          context.fill();
          context.strokeStyle = withAlpha(SLOT_COLORS.ra, hovered ? 0.9 : 0.58);
          context.lineWidth = hovered ? 1.5 : 1;
          context.stroke();

          const badgeText = t("via register $v0");
          context.font = "bold 9px system-ui, -apple-system, sans-serif";
          const badgeW = Math.min(120, context.measureText(badgeText).width + 12);
          const badgeX = cardX + cardW - badgeW - 6;
          context.fillStyle = withAlpha(SLOT_COLORS.ra, 0.22);
          drawRoundedRect(context, badgeX, banY + 5, badgeW, 16, 3);
          context.fill();
          context.fillStyle = SLOT_COLORS.ra;
          context.textAlign = "center";
          context.fillText(badgeText, badgeX + badgeW / 2, banY + 13);
          context.textAlign = "left";

          context.fillStyle = colors.text;
          context.font = "10.5px Consolas, 'Courier New', monospace";
          context.fillText(
            t("Last return: {name}() → $v0 = {val}", {
              name: lastReturned.name,
              val: formatReturnValue(lastReturned.returnValue)
            }),
            cardX + 10, banY + 13, Math.max(80, badgeX - cardX - 18)
          );
          diagramHitBoxes.push({
            kind: "return-banner",
            key: "return-banner",
            x: cardX, y: banY - diagramScrollY, w: cardW, h: banH
          });

          // Dashed return arrow from the $v0 banner back into the active frame.
          const activeLayout = laidOut.find((item) => item.region.frame.id === activeId);
          if (activeLayout) {
            const sx = cardX + cardW;
            const sy = Math.round(banY + banH / 2) + 0.5;
            const ex = cardX + cardW + 2;
            const ey = Math.round(activeLayout.y + activeLayout.h - 14) + 0.5;
            const cx = Math.min(width - 6, cardX + cardW + 22);
            context.save();
            context.strokeStyle = withAlpha(SLOT_COLORS.ra, 0.85);
            context.lineWidth = 1.6;
            context.setLineDash([4, 3]);
            context.beginPath();
            context.moveTo(sx, sy);
            context.bezierCurveTo(cx, sy, cx, ey, ex, ey);
            context.stroke();
            context.setLineDash([]);
            context.fillStyle = SLOT_COLORS.ra;
            context.beginPath();
            context.moveTo(ex, ey);
            context.lineTo(ex + 6, ey - 3.5);
            context.lineTo(ex + 6, ey + 3.5);
            context.closePath();
            context.fill();
            context.restore();
          }
        }

        context.restore();

        // Subtle scrollbar indicator when overflowing.
        if (diagramMaxScrollY > 0) {
          const barH = Math.max(24, (height / totalContentH) * height);
          const barY = (diagramScrollY / diagramMaxScrollY) * (height - barH);
          context.fillStyle = withAlpha(colors.line, 0.5);
          context.fillRect(width - 5, barY, 3, barH);
        }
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

      function renderHeaderSummary(region) {
        if (!region) {
          if (headerSummaryMarkup !== "") {
            headerSummaryBox.innerHTML = "";
            headerSummaryMarkup = "";
          }
          return;
        }
        const f = region.frame;
        const summary = summarizeFrame(region);
        const color = frameColor(f.id);
        const cats = ["ra", "fp", "saved", "arg", "local", "empty"];
        const compHtml = cats.map((cat) => {
          const count = summary.counts[cat];
          if (!count) return "";
          const pct = (count / summary.total) * 100;
          return `<span style="width:${pct.toFixed(2)}%;background:${SLOT_COLORS[cat]};opacity:${cat === "empty" ? 0.25 : 0.9}" data-sv-comp-cat="${cat}" data-sv-comp-count="${count}"></span>`;
        }).join("");
        const regBadges = summary.savedRegs.length
          ? summary.savedRegs.map(({ reg, cat, address }) => (
            `<button type="button" class="sv-badge" data-sv-jump-addr="${address}" style="background:${withAlpha(SLOT_COLORS[cat], 0.16)};color:${SLOT_COLORS[cat]};border-color:${withAlpha(SLOT_COLORS[cat], 0.5)};cursor:pointer">${escapeHtml(reg)}</button>`
          )).join("")
          : `<span class="sv-empty">${escapeHtml(t("No saved registers yet."))}</span>`;
        const argsGrid = Array.isArray(f.args)
          ? `<div class="sv-args-grid">${f.args.map((v, i) => `<span data-sv-arg-index="${i}" data-sv-arg-val="${v | 0}"><b>$a${i}</b> ${escapeHtml(formatValueShort(v))}</span>`).join("")}</div>`
          : "";
        const raLabel = labelFor(f.returnAddress);
        const markup = `<div class="sv-header-summary">
          <div class="sv-header-title" style="border-left-color:${color}">
            <span>#${f.id} ${escapeHtml(f.name)}()</span>
            <span class="sv-frame-size">${region.size == null ? "—" : `${region.size} B`}</span>
          </div>
          <div class="sv-comp-bar">${compHtml}</div>
          <div class="sv-chip-row">${regBadges}</div>
          <dl class="sv-meta-grid">
            <dt>${escapeHtml(t("Caller"))}</dt><dd>${escapeHtml(f.callerName || t("entry"))}${f.callSite ? ` @ ${toHex32(f.callSite)}` : ""}</dd>
            <dt>$ra</dt><dd>${toHex32(f.returnAddress)}${raLabel ? ` (${escapeHtml(raLabel)})` : ""}</dd>
            <dt>$sp</dt><dd>${toHex32(f.spAtCall)} → ${region.size == null ? "—" : toHex32(region.low)}</dd>
          </dl>
          ${argsGrid}
          <div class="sv-inspector-actions">
            <button type="button" class="tool-btn" data-sv-open-mem="${region.low}">${escapeHtml(t("View in memory"))}</button>
          </div>
        </div>`;
        if (headerSummaryMarkup !== markup) {
          headerSummaryBox.innerHTML = markup;
          headerSummaryMarkup = markup;
        }
      }

      function renderWordSummary(address, activeRegion) {
        const addr = wordAddress(address);
        const value = readWord(addr);
        const segments = buildSegments();
        const segment = segmentAt(addr, segments);
        const cell = cells.get(addr);
        const region = frameForAddress(addr);
        const sp = currentSp();
        const pos = describeSpOffset(addr);
        const bits = (value >>> 0).toString(2).padStart(32, "0");
        const hiBits = `${bits.slice(0, 8)} ${bits.slice(8, 16)}`;
        const loBits = `${bits.slice(16, 24)} ${bits.slice(24, 32)}`;
        const bytesText = `${wordBytes(value).map(toHexByte).join(" ")}  '${asciiOfWord(value)}'`;
        const cat = classifySlot(cell, region?.frame?.id ?? null);
        const borderColor = region ? SLOT_COLORS[cat] : (segment ? (SEGMENT_COLORS[segment.id] || "var(--accent)") : "var(--line)");

        const meaning = [];
        const valueSegment = segmentAt(value >>> 0, segments);
        const valueLabel = labelFor(value >>> 0);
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

        const frameText = region
          ? `#${region.frame.id} ${region.frame.name}()`
          : (segment?.id === "stack" && addr < sp ? t("released") : (segment ? t(segment.label) : t("unmapped")));
        const writtenText = cell
          ? `${t("step {step} by {instruction} at {pc}", {
              step: cell.step,
              instruction: cell.instruction || "?",
              pc: toHex32(cell.pc)
            })}${cell.register ? ` (${cell.register})` : ""}`
          : t("Not written by the program while the tool was connected.");

        const markup = `<div class="sv-header-summary">
          <div class="sv-header-title" style="border-left-color:${borderColor}">
            <span>${toHex32(addr)}${pos ? ` (${escapeHtml(pos)})` : ""}</span>
            <span class="sv-frame-size">${escapeHtml(frameText)}</span>
          </div>
          <dl class="sv-meta-grid">
            <dt>${escapeHtml(t("Word"))}</dt><dd><b>${toHex32(value)}</b> · ${value | 0} / ${value >>> 0}</dd>
            <dt>${escapeHtml(t("bytes"))}</dt><dd>${escapeHtml(bytesText)}</dd>
            <dt>${escapeHtml(t("Written"))}</dt><dd class="sv-wrap">${escapeHtml(writtenText)}</dd>
          </dl>
          <div class="sv-bits-box">
            <span>31..16  ${hiBits}</span>
            <span>15..00  ${loBits}</span>
          </div>
          ${meaning.length ? `<ul class="sv-word-note">${meaning.map((entry) => `<li>${escapeHtml(entry)}</li>`).join("")}</ul>` : ""}
          <div class="sv-inspector-actions">
            ${activeRegion ? `<button type="button" class="tool-btn" data-sv-show-header="1">${escapeHtml(t("Frame header"))}</button>` : ""}
            <button type="button" class="tool-btn" data-sv-open-mem="${addr}">${escapeHtml(t("View in memory"))}</button>
          </div>
        </div>`;
        if (headerSummaryMarkup !== markup) {
          headerSummaryBox.innerHTML = markup;
          headerSummaryMarkup = markup;
        }
      }

      function renderLegendCard() {
        const items = [
          { color: SLOT_COLORS.ra, label: `$ra — ${t("return")}` },
          { color: SLOT_COLORS.fp, label: `$fp — ${t("frame link")}` },
          { color: SLOT_COLORS.saved, label: `$s0–$s7 — ${t("saved reg")}` },
          { color: SLOT_COLORS.arg, label: `$a0–$a3 — ${t("argument")}` },
          { color: SLOT_COLORS.local, label: `${t("local")} / ${t("value")}` }
        ];
        const markup = `<div class="sv-legend-card">
          <p>${escapeHtml(connected ? t("Select a word to decode it.") : t("Connect the tool, then run or step a program."))}</p>
          <div class="sv-legend-list">
            ${items.map((item) => `<div class="sv-legend-row"><span class="sv-legend-dot" style="background:${item.color}"></span><span>${escapeHtml(item.label)}</span></div>`).join("")}
          </div>
        </div>`;
        if (headerSummaryMarkup !== markup) {
          headerSummaryBox.innerHTML = markup;
          headerSummaryMarkup = markup;
        }
      }

      function renderInspector() {
        const regions = frameRegions();
        const targetRegion = selectedFrameId != null
          ? regions.find((r) => r.frame.id === selectedFrameId)
          : (regions.length ? regions[regions.length - 1] : null);
        if (selectedAddress != null && inspectorMode !== "header") {
          inspectorTitle.textContent = t("Word inspector");
          renderWordSummary(selectedAddress, targetRegion);
          decodeBox.hidden = true;
          return;
        }
        if (targetRegion) {
          inspectorTitle.textContent = t("Frame header");
          renderHeaderSummary(targetRegion);
          decodeBox.hidden = true;
          return;
        }
        inspectorTitle.textContent = t("Frame header / inspector");
        renderLegendCard();
        decodeBox.hidden = true;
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
        if (lastReturned) {
          rows.push({ label: t("return ($v0)"), value: formatReturnValue(lastReturned.returnValue) });
        }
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
          return `<button class="sv-mark" type="button" data-sv-mark="${chip.id}">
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
          const f = region.frame;
          const id = f.id;
          const selected = id === selectedFrameId;
          const summary = summarizeFrame(region);
          const regChips = summary.savedRegs.slice(0, 5).map(({ reg, cat }) => (
            `<span style="color:${SLOT_COLORS[cat]};font-weight:700">${escapeHtml(reg)}</span>`
          )).join(" ");
          const callerText = f.callerName ? `${t("from")} ${escapeHtml(f.callerName)}` : escapeHtml(t("entry"));
          const subLine = regChips ? `${callerText} · ${regChips}` : callerText;
          return `<button class="sv-frame-row${selected ? " is-selected" : ""}" type="button" data-frame-id="${id}"
            aria-expanded="${selected}" style="border-left-color:${frameColor(id)}">
            <span class="sv-frame-main">
              <span class="sv-frame-name">#${id} ${escapeHtml(f.name)}()</span>
              <span class="sv-frame-sub">${subLine}</span>
            </span>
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
          const cat = classifySlot(cell, region.frame.id);
          const written = cat !== "empty";
          const source = written ? cell.register : null;
          const isSlotSelected = selectedAddress === addr;
          rows.push(`<button type="button" class="sv-slot${written ? "" : " is-untouched"}${isSlotSelected ? " is-selected" : ""}" data-address="${addr}" style="border-left-color:${withAlpha(SLOT_COLORS[cat], written ? 0.9 : 0.25)}">
            <span class="sv-slot-at">${escapeHtml(offset)}</span>
            <span class="sv-slot-reg" style="color:${written ? SLOT_COLORS[cat] : ""}">${escapeHtml(source || (written ? t("value") : "—"))}</span>
            <span class="sv-slot-value">${formatValueShort(value)}</span>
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
          return label ? t("→ {label}", { label }) : `→ ${toHex32(word)}`;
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

      function setDisplayMode(mode) {
        displayMode = mode === "memory" ? "memory" : "frames";
        modeButtons.forEach((button) => {
          button.setAttribute("aria-pressed", String(button.dataset.svMode === displayMode));
        });
        diagramPane.hidden = displayMode !== "frames";
        detailPane.hidden = displayMode !== "memory";
        memToolbar.hidden = displayMode !== "memory";
        if (legendInline) legendInline.hidden = displayMode !== "frames";
        scheduleRender();
      }

      modeButtons.forEach((button) => button.addEventListener("click", () => setDisplayMode(button.dataset.svMode)));

      function renderAll() {
        renderStatus();
        updateExecState();
        if (!compactLayout || activeView === "memory") {
          if (followSp) centerView(currentSp());
          if (displayMode === "frames") renderFrameDiagram();
          else renderDetail();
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
        if (selectedAddress != null) inspectorMode = "word";
        updateExecState();
        scheduleRender();
      }

      function hitTestDiagram(clientX, clientY) {
        const rect = diagramCanvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        for (let i = diagramHitBoxes.length - 1; i >= 0; i -= 1) {
          const box = diagramHitBoxes[i];
          if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box;
        }
        return null;
      }

      diagramCanvas.addEventListener("pointermove", (event) => {
        const hit = hitTestDiagram(event.clientX, event.clientY);
        const nextKey = hit ? hit.key : null;
        diagramCanvas.style.cursor = hit ? ((hit.kind === "demo-band" || hit.kind === "return-banner") ? "help" : "pointer") : "default";
        if (nextKey !== hoveredDiagramKey) {
          hoveredDiagramKey = nextKey;
          if (hit?.kind !== "demo-band") scheduleRender();
        }
        if (!hit) {
          hideTooltip();
          return;
        }
        if (hit.kind === "return-banner") {
          showTooltip(event.clientX, event.clientY, returnBannerTooltipData());
          return;
        }
        if (hit.kind === "demo-band") {
          const role = registerRoleTooltip(hit.cat === "arg" ? "$a0–$a3" : (hit.cat === "saved" ? "$s0–$s7" : (hit.cat === "ra" ? "$ra" : (hit.cat === "fp" ? "$fp" : null))), hit.cat);
          showTooltip(event.clientX, event.clientY, {
            title: `${hit.label}`,
            tag: hit.offset,
            body: role.body,
            color: SLOT_COLORS[hit.cat]
          });
          return;
        }
        const region = frameRegions().find((r) => r.frame.id === hit.frameId) || null;
        if (hit.kind === "slot") {
          showTooltip(event.clientX, event.clientY, slotTooltipData(hit.address, region));
        } else if (hit.kind === "frame") {
          showTooltip(event.clientX, event.clientY, frameTooltipData(region));
        }
      });

      diagramCanvas.addEventListener("pointerleave", () => {
        hideTooltip();
        if (hoveredDiagramKey != null) {
          hoveredDiagramKey = null;
          scheduleRender();
        }
      });

      diagramCanvas.addEventListener("click", (event) => {
        diagramCanvas.focus({ preventScroll: true });
        const hit = hitTestDiagram(event.clientX, event.clientY);
        if (!hit) return;
        if (hit.kind === "frame") {
          selectedFrameId = hit.frameId;
          selectedAddress = null;
          inspectorMode = "header";
        } else if (hit.kind === "slot") {
          selectedFrameId = hit.frameId;
          selectedAddress = wordAddress(hit.address);
          inspectorMode = "word";
        }
        updateExecState();
        scheduleRender();
      });

      diagramCanvas.addEventListener("dblclick", (event) => {
        const hit = hitTestDiagram(event.clientX, event.clientY);
        if (!hit) return;
        const regions = frameRegions();
        const targetRegion = regions.find((r) => r.frame.id === hit.frameId);
        let targetAddr = hit.kind === "slot" ? wordAddress(hit.address) : (targetRegion ? targetRegion.low : currentSp());
        if (hit.kind === "slot") {
          const val = readWord(targetAddr) >>> 0;
          const seg = segmentAt(val);
          if (val && seg && seg.label !== "reserved" && seg.label !== "free space") {
            targetAddr = wordAddress(val);
          }
        }
        followSp = false;
        followCheck.checked = false;
        selectedAddress = targetAddr;
        inspectorMode = "word";
        setDisplayMode("memory");
        centerView(targetAddr);
        detailCanvas.focus({ preventScroll: true });
      });

      diagramCanvas.addEventListener("wheel", (event) => {
        hideTooltip();
        if (diagramMaxScrollY <= 0) return;
        event.preventDefault();
        diagramScrollY = Math.round(Math.max(0, Math.min(diagramMaxScrollY, diagramScrollY + event.deltaY * 0.8)));
        scheduleRender();
      }, { passive: false });

      diagramCanvas.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") diagramScrollY += 28;
        else if (event.key === "ArrowUp") diagramScrollY -= 28;
        else if (event.key === "PageDown") diagramScrollY += 200;
        else if (event.key === "PageUp") diagramScrollY -= 200;
        else if (event.key === "Home") diagramScrollY = 0;
        else if (event.key === "End") diagramScrollY = diagramMaxScrollY;
        else return;
        diagramScrollY = Math.round(Math.max(0, Math.min(diagramMaxScrollY, diagramScrollY)));
        event.preventDefault();
        scheduleRender();
      });

      headerSummaryBox.addEventListener("click", (event) => {
        const openMem = event.target.closest?.("[data-sv-open-mem]");
        if (openMem) {
          const addr = Number.parseInt(openMem.dataset.svOpenMem, 10);
          if (Number.isFinite(addr)) {
            followSp = false;
            followCheck.checked = false;
            selectedAddress = wordAddress(addr);
            setDisplayMode("memory");
            centerView(selectedAddress);
            detailCanvas.focus({ preventScroll: true });
          }
          return;
        }
        const jumpAddr = event.target.closest?.("[data-sv-jump-addr]");
        if (jumpAddr) {
          const addr = Number.parseInt(jumpAddr.dataset.svJumpAddr, 10);
          if (Number.isFinite(addr)) {
            selectedAddress = wordAddress(addr);
            inspectorMode = "word";
            scheduleRender();
          }
          return;
        }
        if (event.target.closest?.("[data-sv-show-header]")) {
          inspectorMode = "header";
          scheduleRender();
        }
      });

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
        connectButton.classList.toggle("is-primary", !connected);
        connectButton.classList.toggle("is-connected", connected);
        connectButton.innerHTML = `<span class="sv-connect-dot" aria-hidden="true"></span><span>${escapeHtml(connected ? t("Disconnect from MIPS") : t("Connect to MIPS"))}</span>`;
      }

      detailCanvas.addEventListener("wheel", (event) => {
        hideTooltip();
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
        if (dragPointerId !== event.pointerId || !dragOrigin) {
          const hoverAddr = addressFromDetailPoint(event.clientX, event.clientY);
          if (hoverAddr == null) hideTooltip();
          else showTooltip(event.clientX, event.clientY, slotTooltipData(hoverAddr, frameForAddress(hoverAddr)));
          return;
        }
        hideTooltip();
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
      detailCanvas.addEventListener("pointerleave", hideTooltip);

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
        inspectorMode = "word";
        setDisplayMode("memory");
        centerView(address);
        scheduleRender();
      }

      let mapPointerId = null;
      mapCanvas.addEventListener("pointerdown", (event) => {
        mapPointerId = event.pointerId;
        mapCanvas.setPointerCapture(event.pointerId);
        navigateFromMap(event.clientY);
      });

      // Dragging the map scrubs through the address space; hovering shows region info.
      mapCanvas.addEventListener("pointermove", (event) => {
        if (mapPointerId === event.pointerId) {
          hideTooltip();
          navigateFromMap(event.clientY);
          return;
        }
        const rect = mapCanvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        let seg = null;
        if (x <= 14 && mapBands.length) {
          const mapTop = 14;
          const availH = Math.max(40, rect.height - mapTop);
          if (y >= mapTop) {
            const frac = Math.max(0, Math.min(1, (y - mapTop) / availH));
            const addr = (highTop ? (1 - frac) : frac) * ADDRESS_SPACE_END;
            seg = segmentAt(Math.min(0xffffffff, Math.floor(addr)));
          }
        } else {
          const band = mapBands.find((entry) => y >= entry.y0 && y < entry.y1);
          seg = band?.segment || null;
        }
        if (!seg) {
          hideTooltip();
          return;
        }
        const span = seg.end - seg.start;
        const segs = buildSegments();
        const usage = densityCache;
        const segIdx = segs.findIndex((s) => s.id === seg.id);
        const occ = usage && segIdx >= 0 ? describeOccupancy(usage.touched[segIdx] || 0, span) : "";
        const metaLines = [`${toHex32(seg.start)} – ${toHex32(seg.end - 1)}`];
        if (occ) metaLines.push(occ);
        showTooltip(event.clientX, event.clientY, {
          title: t(seg.label),
          tag: formatSpan(span),
          body: segmentRoleDescription(seg),
          metaLines,
          color: SEGMENT_COLORS[seg.id] || "var(--line)"
        });
      });

      const endMapDrag = (event) => {
        if (mapPointerId === event.pointerId) mapPointerId = null;
      };
      mapCanvas.addEventListener("pointerup", endMapDrag);
      mapCanvas.addEventListener("pointercancel", endMapDrag);
      mapCanvas.addEventListener("pointerleave", hideTooltip);

      logBox.addEventListener("click", (event) => {
        const row = event.target.closest?.("[data-address]");
        if (!row) return;
        const address = Number.parseInt(row.dataset.address, 10);
        if (!Number.isFinite(address)) return;
        followSp = false;
        followCheck.checked = false;
        selectedAddress = wordAddress(address);
        inspectorMode = "word";
        setDisplayMode("memory");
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
        setDisplayMode("memory");
        showView("memory");
        selectedAddress = wordAddress(chip.read());
        inspectorMode = "word";
        centerView(selectedAddress);
        detailCanvas.focus({ preventScroll: true });
      });

      framesBox.addEventListener("click", (event) => {
        const slot = event.target.closest?.("[data-address]");
        if (slot) {
          followSp = false;
          followCheck.checked = false;
          selectedAddress = wordAddress(Number(slot.dataset.address));
          inspectorMode = "word";
          setDisplayMode("memory");
          showView("memory");
          centerView(selectedAddress);
          detailCanvas.focus({ preventScroll: true });
          return;
        }
        const row = event.target.closest?.("[data-frame-id]");
        if (!row) return;
        const id = Number(row.dataset.frameId);
        selectedFrameId = selectedFrameId === id ? null : id;
        if (selectedFrameId != null) {
          selectedAddress = null;
          inspectorMode = "header";
          if (displayMode === "frames") {
            const bounds = diagramFrameBounds.get(selectedFrameId);
            const viewH = diagramCanvas.clientHeight || 0;
            if (bounds && viewH > 0) {
              if (bounds.y < diagramScrollY) {
                diagramScrollY = Math.round(Math.max(0, bounds.y - 12));
              } else if (bounds.y + bounds.h > diagramScrollY + viewH) {
                diagramScrollY = Math.round(Math.min(diagramMaxScrollY, bounds.y + bounds.h - viewH + 12));
              }
            }
          }
        }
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
          ensureSnapshot();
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

      const advancedDetails = root.querySelector("[data-sv='advanced']");
      untilButtons.forEach((button, kind) => {
        button.addEventListener("click", () => {
          armStop(kind);
          if (advancedDetails) advancedDetails.open = false;
        });
      });
      root.addEventListener("pointerdown", (event) => {
        if (advancedDetails?.open && !advancedDetails.contains(event.target)) {
          advancedDetails.open = false;
        }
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

      root.addEventListener("pointermove", (event) => {
        const target = event.target;
        if (!target || typeof target.closest !== "function") return;
        if (target === diagramCanvas || target === detailCanvas || target === mapCanvas) return;

        const leg = target.closest("[data-sv-legend]");
        if (leg) {
          const cat = leg.dataset.svLegend;
          const rep = cat === "arg" ? "$a0–$a3" : (cat === "saved" ? "$s0–$s7" : (cat === "ra" ? "$ra" : (cat === "fp" ? "$fp" : null)));
          const role = registerRoleTooltip(rep, cat);
          showTooltip(event.clientX, event.clientY, {
            title: role.title,
            body: role.body,
            color: SLOT_COLORS[cat]
          });
          return;
        }

        const badge = target.closest("[data-sv-jump-addr]");
        if (badge) {
          const addr = Number.parseInt(badge.dataset.svJumpAddr, 10);
          if (Number.isFinite(addr)) {
            showTooltip(event.clientX, event.clientY, slotTooltipData(addr, frameForAddress(addr)));
            return;
          }
        }

        const argCell = target.closest("[data-sv-arg-index]");
        if (argCell) {
          const idx = Number.parseInt(argCell.dataset.svArgIndex, 10);
          const val = Number.parseInt(argCell.dataset.svArgVal, 10) | 0;
          const reg = `$a${idx}`;
          const role = registerRoleTooltip(reg, "arg");
          showTooltip(event.clientX, event.clientY, {
            title: role.title,
            tag: `${toHex32(val)}`,
            body: role.body,
            metaLines: [`${reg} = ${toHex32(val)} (${val})`],
            color: SLOT_COLORS.arg
          });
          return;
        }

        const compSeg = target.closest("[data-sv-comp-cat]");
        if (compSeg) {
          const cat = compSeg.dataset.svCompCat;
          const count = Number.parseInt(compSeg.dataset.svCompCount, 10) || 0;
          const role = registerRoleTooltip(cat === "ra" ? "$ra" : (cat === "fp" ? "$fp" : (cat === "saved" ? "$s0–$s7" : (cat === "arg" ? "$a0–$a3" : null))), cat);
          showTooltip(event.clientX, event.clientY, {
            title: slotCategoryLabel(cat),
            tag: `${count * 4} B`,
            body: role.body,
            metaLines: [`${count} × 4 B`],
            color: SLOT_COLORS[cat]
          });
          return;
        }

        const slotBtn = target.closest(".sv-slot[data-address]");
        if (slotBtn && framesBox.contains(slotBtn)) {
          const addr = Number.parseInt(slotBtn.dataset.address, 10);
          if (Number.isFinite(addr)) {
            showTooltip(event.clientX, event.clientY, slotTooltipData(addr, frameForAddress(addr)));
            return;
          }
        }

        const markBtn = target.closest("[data-sv-mark]");
        if (markBtn) {
          const chip = MARKER_CHIPS.find((entry) => entry.id === markBtn.dataset.svMark);
          if (chip) {
            const addr = chip.read() >>> 0;
            showTooltip(event.clientX, event.clientY, {
              title: chip.label,
              tag: toHex32(addr),
              body: pointerChipDescription(chip.id),
              metaLines: [t("Go to {name} at {address}", { name: chip.label, address: toHex32(addr) })],
              color: chip.color()
            });
            return;
          }
        }

        hideTooltip();
      });

      root.addEventListener("pointerleave", hideTooltip);
      window.addEventListener("blur", hideTooltip);

      closeButton.addEventListener("click", () => {
        hideTooltip();
        cancelArmedStop();
        removeObservers();
        shell.close();
      });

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
        if (diagramHintBox) {
          diagramHintBox.textContent = coarse
            ? t("Tap a frame or slot to inspect its header · double-tap to open in Memory")
            : t("Click a frame or slot to inspect its header · double-click to open in Memory · wheel scrolls");
        }
        const localLeg = root.querySelector("[data-sv='leg-local']");
        if (localLeg) localLeg.textContent = t("local");
        const sparkLabel = root.querySelector("[data-sv='spark-label']");
        if (sparkLabel) sparkLabel.title = sparkLabel.textContent || t("Stack depth over time");
      }

      populateSegmentSelect();
      updateConnectLabel();
      updateHint();
      updateExecState();
      zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
      applyLayoutClasses();
      scheduleRender();

      window.addEventListener("webmars:theme-changed", () => {
        scheduleRender();
      });

      return {
        root: shell.root,
        isConnected: () => connected,
        open() {
          shell.open();
          if (connected) installObservers();
          ensureSnapshot(true);
          // The shell re-applies the static translations, so the labels this tool
          // writes itself have to be restored afterwards.
          updateConnectLabel();
          updateHint();
          updateExecState();
          zoomLabel.textContent = t(ZOOM_LEVELS[zoomIndex].label);
          applyLayoutClasses();
          scheduleRender();
        },
        close() {
          hideTooltip();
          cancelArmedStop();
          removeObservers();
          shell.close();
        },
        onSnapshot(snapshot) {
          if (!snapshot) return;
          latestSnapshot = snapshot;
          const revision = snapshot.runtimeRevision >>> 0;
          syncLabels(snapshot, lastRuntimeRevision !== revision);
          if (lastRuntimeRevision === null) {
            lastRuntimeRevision = revision;
            populateSegmentSelect();
            history.sync(snapshot);
            trackedSp = readRegister(REG_SP) >>> 0;
            trackedFp = readRegister(REG_FP) >>> 0;
            trackedRa = readRegister(REG_RA) >>> 0;
            trackedV0 = readRegister(2) | 0;
            trackedArgs = [readRegister(4) | 0, readRegister(5) | 0, readRegister(6) | 0, readRegister(7) | 0];
            trackedPc = (snapshot.pc ?? ctx.engine?.pc ?? 0) >>> 0;
          } else if (lastRuntimeRevision !== revision) {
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
            trackedV0 = readRegister(2) | 0;
            trackedArgs = [readRegister(4) | 0, readRegister(5) | 0, readRegister(6) | 0, readRegister(7) | 0];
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
