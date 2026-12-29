// Live JavaScript & MIPS VM Task Manager (Help > HTOP).
// 100% local telemetry: no data ever leaves the browser.
(function registerHtopModule(rootScope) {
  "use strict";
  const scope = rootScope || (typeof window !== "undefined" ? window : globalThis);
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});
  if (registry.htop) return;

  const SUBSYSTEM_LABELS = Object.freeze({
    vm: "MIPS VM (execution)",
    tools: "Tools & Observers",
    ui: "UI & Rendering",
    compile: "Mini-C Compiler",
    assemble: "MIPS Assembler",
    longtask: "Browser Long Tasks",
    idle: "Event Loop / Idle"
  });

  function formatRate(value) {
    const n = Number(value) || 0;
    if (n <= 0) return "0";
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
    return `${Math.round(n)}`;
  }

  function formatMips(instrPerSec) {
    const n = Number(instrPerSec) || 0;
    if (n <= 0) return "0 i/s";
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)} MIPS`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)} k/s`;
    return `${Math.round(n)} i/s`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "0 B";
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(n >= 10240 ? 0 : 1)} KB`;
    return `${Math.round(n)} B`;
  }

  function formatMs(ms) {
    const n = Number(ms) || 0;
    if (n <= 0) return "0.0 ms";
    if (n < 0.1) return "<0.1 ms";
    if (n < 10) return `${n.toFixed(2)} ms`;
    if (n < 100) return `${n.toFixed(1)} ms`;
    return `${Math.round(n)} ms`;
  }

  function formatUptime(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (v) => String(v).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toHex32(value) {
    return `0x${(Number(value) >>> 0).toString(16).padStart(8, "0")}`;
  }

  function readThemePalette(el) {
    const cs = scope.getComputedStyle(el);
    const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    return {
      bg: pick("--surface-sunken", "#12161c"),
      grid: pick("--line-soft", "rgba(128,128,128,0.2)"),
      text: pick("--text-muted", "#9aa5b1"),
      strong: pick("--text-strong", "#e6edf3"),
      vm: pick("--ok-accent", "#3fb950"),
      tools: pick("--info", "#58a6ff"),
      ui: pick("--accent", "#2f81f7"),
      other: pick("--accent-strong", "#79c0ff"),
      longtask: pick("--error", "#f85149"),
      warn: pick("--warn", "#d29922")
    };
  }

  function prepareCanvas(canvas, sizeCache) {
    let cached = sizeCache?.get(canvas);
    if (!cached) {
      const rect = canvas.getBoundingClientRect();
      cached = {
        w: Math.max(120, Math.floor(rect.width || canvas.clientWidth || 300)),
        h: Math.max(64, Math.floor(rect.height || canvas.clientHeight || 96))
      };
      sizeCache?.set(canvas, cached);
    }
    const cssW = cached.w;
    const cssH = cached.h;
    const dpr = Math.max(1, Math.min(2, Number(scope.devicePixelRatio) || 1));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: cssW, h: cssH };
  }

  function drawGrid(ctx, w, h, palette, rows = 4) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    for (let i = 1; i < rows; i += 1) {
      const y = Math.round((h * i) / rows) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  function drawStackedCpuChart(canvas, hist, peakCpu, palette, sizeCache) {
    const prep = prepareCanvas(canvas, sizeCache);
    if (!prep) return;
    const { ctx, w, h } = prep;
    drawGrid(ctx, w, h, palette, 4);
    const vm = hist.vmCpu || [];
    const tools = hist.toolsCpu || [];
    const ui = hist.uiCpu || [];
    const other = hist.otherCpu || [];
    const lt = hist.longTaskCpu || [];
    const n = Math.max(vm.length, tools.length, ui.length, other.length, lt.length);
    if (n >= 2) {
      const stepX = w / Math.max(1, 59);
      const offsetX = (60 - n) * stepX;
      const layers = [
        { color: palette.vm, vals: vm },
        { color: palette.tools, vals: tools },
        { color: palette.ui, vals: ui },
        { color: palette.other, vals: other },
        { color: palette.longtask, vals: lt }
      ];
      const base = new Array(n).fill(0);
      for (const layer of layers) {
        const next = base.map((b, i) => Math.min(100, b + (Number(layer.vals[i]) || 0)));
        ctx.fillStyle = layer.color;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(offsetX, h - (base[0] / 100) * h);
        for (let i = 0; i < n; i += 1) {
          ctx.lineTo(offsetX + i * stepX, h - (next[i] / 100) * h);
        }
        for (let i = n - 1; i >= 0; i -= 1) {
          ctx.lineTo(offsetX + i * stepX, h - (base[i] / 100) * h);
        }
        ctx.closePath();
        ctx.fill();
        for (let i = 0; i < n; i += 1) base[i] = next[i];
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.strong;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const x = offsetX + i * stepX;
        const y = h - (base[i] / 100) * h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    if (peakCpu > 0) {
      const yPeak = Math.max(1, Math.min(h - 1, h - (Math.min(100, peakCpu) / 100) * h));
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = palette.warn;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yPeak);
      ctx.lineTo(w, yPeak);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawLineSeriesChart(canvas, seriesList, palette, options = {}) {
    const prep = prepareCanvas(canvas, options.sizeCache);
    if (!prep) return;
    const { ctx, w, h } = prep;
    drawGrid(ctx, w, h, palette, 4);
    let maxVal = Number(options.minScale) || 1;
    for (const s of seriesList) {
      const arr = s.values || [];
      for (let i = 0; i < arr.length; i += 1) {
        if (arr[i] > maxVal) maxVal = arr[i];
      }
    }
    if (options.peak > maxVal) maxVal = options.peak;
    maxVal *= 1.1;

    const stepX = w / Math.max(1, 59);
    for (const s of seriesList) {
      const arr = s.values || [];
      if (arr.length < 2) continue;
      const offsetX = (60 - arr.length) * stepX;
      if (s.fill) {
        ctx.fillStyle = s.color;
        ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.moveTo(offsetX, h);
        for (let i = 0; i < arr.length; i += 1) {
          ctx.lineTo(offsetX + i * stepX, h - (Math.max(0, arr[i]) / maxVal) * (h - 4));
        }
        ctx.lineTo(offsetX + (arr.length - 1) * stepX, h);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 1) {
        const x = offsetX + i * stepX;
        const y = h - (Math.max(0, arr[i]) / maxVal) * (h - 4);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    if (Array.isArray(options.guides)) {
      for (const guide of options.guides) {
        const y = h - (guide.value / maxVal) * (h - 4);
        if (y < 2 || y > h - 2) continue;
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = guide.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.fillStyle = palette.text;
    ctx.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx.fillText(options.formatMax ? options.formatMax(maxVal) : formatRate(maxVal), 4, 11);
  }

  function drawFrameChart(canvas, avgVals, maxVals, palette, sizeCache) {
    const prep = prepareCanvas(canvas, sizeCache);
    if (!prep) return;
    const { ctx, w, h } = prep;
    drawGrid(ctx, w, h, palette, 4);
    let maxVal = 40;
    for (let i = 0; i < maxVals.length; i += 1) {
      if (maxVals[i] > maxVal) maxVal = maxVals[i];
    }
    maxVal = Math.min(250, Math.max(40, maxVal * 1.1));
    const slotW = w / 60;
    const barW = Math.max(1.5, slotW - 1);
    const n = maxVals.length;
    const offset = 60 - n;
    for (let i = 0; i < n; i += 1) {
      const m = Math.max(0, Number(maxVals[i]) || 0);
      const a = Math.max(0, Number(avgVals[i]) || 0);
      const x = (offset + i) * slotW;
      const barH = Math.min(h - 2, (m / maxVal) * (h - 4));
      ctx.fillStyle = m > 33.3 ? palette.longtask : (m > 20 ? palette.warn : palette.tools);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x, h - barH, barW, barH);
      const avgH = Math.min(h - 2, (a / maxVal) * (h - 4));
      ctx.fillStyle = palette.vm;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(x, h - avgH, barW, Math.max(1, avgH));
    }
    ctx.globalAlpha = 1;
    // Reference lines: 16.7ms (60 FPS) and 33.3ms (30 FPS)
    for (const ref of [{ v: 16.7, c: palette.vm, label: "60fps" }, { v: 33.3, c: palette.warn, label: "30fps" }]) {
      const y = h - (ref.v / maxVal) * (h - 4);
      if (y < 4 || y > h - 4) continue;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = ref.c;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = ref.c;
      ctx.font = '9px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(ref.label, w - 30, Math.max(10, y - 2));
    }
  }

  function createHtopWindow(refs, windowManager, taskMonitor, translate) {
    const t = typeof translate === "function" ? translate : (k) => String(k ?? "");
    const win = document.createElement("section");
    win.id = "window-htop";
    win.className = "desktop-window window-hidden tool-window htop-window mobile-panel-window";
    Object.assign(win.style, {
      left: "86px",
      top: "44px",
      width: "920px",
      height: "620px",
      minWidth: "340px",
      minHeight: "360px"
    });

    win.innerHTML = `
      <div class="window-titlebar">
        <span class="window-title" data-htop-i18n="HTOP"></span>
        <div class="window-controls">
          <button class="win-btn" data-win-action="min" type="button">_</button>
          <button class="win-btn" data-win-action="max" type="button">[]</button>
          <button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>
        </div>
      </div>
      <div class="window-content htop-content">
        <header class="htop-toolbar">
          <div class="htop-toolbar-left">
            <span class="htop-state-pill" data-htop="state">Idle</span>
            <span class="htop-uptime" data-htop="uptime">00:00</span>
            <span class="htop-privacy" data-htop-i18n="100% local — no data leaves this browser."></span>
          </div>
          <div class="htop-toolbar-right">
            <label class="htop-rate-label">
              <span data-htop-i18n="Refresh"></span>
              <select class="htop-rate-select" data-htop="rate">
                <option value="250">250 ms</option>
                <option value="500">500 ms</option>
                <option value="1000" selected>1 s</option>
                <option value="2000">2 s</option>
              </select>
            </label>
            <button type="button" class="tool-btn" data-htop="pause" data-htop-i18n="Pause"></button>
            <button type="button" class="tool-btn" data-htop="reset-peaks" data-htop-i18n="Reset peaks"></button>
          </div>
        </header>

        <section class="htop-meters" data-htop="meters">
          <div class="htop-meter-row">
            <span class="htop-meter-key">CPU</span>
            <div class="htop-meter-track" role="img" data-htop="cpu-track">
              <span class="htop-seg htop-seg-vm" data-htop="seg-vm"></span>
              <span class="htop-seg htop-seg-tools" data-htop="seg-tools"></span>
              <span class="htop-seg htop-seg-ui" data-htop="seg-ui"></span>
              <span class="htop-seg htop-seg-other" data-htop="seg-other"></span>
              <span class="htop-seg htop-seg-long" data-htop="seg-long"></span>
            </div>
            <span class="htop-meter-val" data-htop="cpu-val">0%</span>
          </div>
          <div class="htop-meter-row">
            <span class="htop-meter-key">MIPS</span>
            <div class="htop-meter-track">
              <span class="htop-seg htop-seg-vm" data-htop="seg-mips"></span>
            </div>
            <span class="htop-meter-val" data-htop="mips-val">0 i/s</span>
          </div>
          <div class="htop-meter-row">
            <span class="htop-meter-key">MEM</span>
            <div class="htop-meter-track">
              <span class="htop-seg htop-seg-tools" data-htop="seg-reads"></span>
              <span class="htop-seg htop-seg-warn" data-htop="seg-writes"></span>
            </div>
            <span class="htop-meter-val" data-htop="mem-val">R:0 W:0</span>
          </div>
          <div class="htop-meter-row">
            <span class="htop-meter-key">GFX</span>
            <div class="htop-meter-track">
              <span class="htop-seg htop-seg-ui" data-htop="seg-fps"></span>
            </div>
            <span class="htop-meter-val" data-htop="gfx-val">0 fps</span>
          </div>
          <div class="htop-meter-row">
            <span class="htop-meter-key">HEAP</span>
            <div class="htop-meter-track">
              <span class="htop-seg htop-seg-other" data-htop="seg-heap"></span>
            </div>
            <span class="htop-meter-val" data-htop="heap-val">N/A</span>
          </div>
        </section>

        <section class="htop-charts">
          <div class="htop-chart-card">
            <div class="htop-chart-head">
              <strong data-htop-i18n="JS CPU (%)"></strong>
              <span data-htop="chart-cpu-meta">0% · Peak 0%</span>
            </div>
            <canvas class="htop-canvas" data-htop="canvas-cpu" height="92"></canvas>
            <div class="htop-legend">
              <span><i class="htop-dot htop-seg-vm"></i>VM</span>
              <span><i class="htop-dot htop-seg-tools"></i>Tools</span>
              <span><i class="htop-dot htop-seg-ui"></i>UI</span>
              <span><i class="htop-dot htop-seg-other"></i>Comp/Asm</span>
              <span><i class="htop-dot htop-seg-long"></i>Long</span>
            </div>
          </div>
          <div class="htop-chart-card">
            <div class="htop-chart-head">
              <strong data-htop-i18n="MIPS Throughput"></strong>
              <span data-htop="chart-mips-meta">0 i/s · Peak 0 i/s</span>
            </div>
            <canvas class="htop-canvas" data-htop="canvas-mips" height="92"></canvas>
            <div class="htop-legend">
              <span data-htop="chart-mips-sub">Compiled: 0%</span>
            </div>
          </div>
          <div class="htop-chart-card">
            <div class="htop-chart-head">
              <strong data-htop-i18n="Memory I/O (Reads / Writes)"></strong>
              <span data-htop="chart-mem-meta">R: 0/s · W: 0/s</span>
            </div>
            <canvas class="htop-canvas" data-htop="canvas-mem" height="92"></canvas>
            <div class="htop-legend">
              <span><i class="htop-dot htop-seg-tools"></i><span data-htop="legend-reads">Reads</span></span>
              <span><i class="htop-dot htop-seg-warn"></i><span data-htop="legend-writes">Writes</span></span>
            </div>
          </div>
          <div class="htop-chart-card">
            <div class="htop-chart-head">
              <strong data-htop-i18n="Graphics / Frame Time"></strong>
              <span data-htop="chart-gfx-meta">0 fps · 0.0 ms</span>
            </div>
            <canvas class="htop-canvas" data-htop="canvas-gfx" height="92"></canvas>
            <div class="htop-legend">
              <span data-htop="chart-gfx-sub">p95: 0.0 ms · Jank: 0 · Long: 0</span>
            </div>
          </div>
        </section>

        <section class="htop-table-wrap">
          <table class="htop-table">
            <thead>
              <tr>
                <th scope="col"><span data-htop-i18n="Subsystem"></span></th>
                <th scope="col"><span data-htop-i18n="State"></span></th>
                <th scope="col"><button type="button" class="htop-sort-btn" data-sort="cpuPercent">CPU %</button></th>
                <th scope="col" class="htop-bar-col"><span data-htop-i18n="Load"></span></th>
                <th scope="col"><button type="button" class="htop-sort-btn" data-sort="windowMs" data-htop-i18n="Window"></button></th>
                <th scope="col"><button type="button" class="htop-sort-btn" data-sort="peakWindowMs" data-htop-i18n="Peak"></button></th>
                <th scope="col"><button type="button" class="htop-sort-btn" data-sort="totalMs" data-htop-i18n="Total"></button></th>
                <th scope="col"><button type="button" class="htop-sort-btn" data-sort="opsPerSec">Ops/s</button></th>
              </tr>
            </thead>
            <tbody data-htop="tbody"></tbody>
          </table>
        </section>

        <footer class="htop-resources" data-htop="resources"></footer>
      </div>
    `;

    refs.windows.desktop.appendChild(win);
    windowManager.registerWindow(win);

    const q = (sel) => win.querySelector(sel);
    const stateEl = q('[data-htop="state"]');
    const uptimeEl = q('[data-htop="uptime"]');
    const rateSelect = q('[data-htop="rate"]');
    const pauseBtn = q('[data-htop="pause"]');
    const resetPeaksBtn = q('[data-htop="reset-peaks"]');
    const segVm = q('[data-htop="seg-vm"]');
    const segTools = q('[data-htop="seg-tools"]');
    const segUi = q('[data-htop="seg-ui"]');
    const segOther = q('[data-htop="seg-other"]');
    const segLong = q('[data-htop="seg-long"]');
    const segMips = q('[data-htop="seg-mips"]');
    const segReads = q('[data-htop="seg-reads"]');
    const segWrites = q('[data-htop="seg-writes"]');
    const segFps = q('[data-htop="seg-fps"]');
    const segHeap = q('[data-htop="seg-heap"]');
    const cpuVal = q('[data-htop="cpu-val"]');
    const mipsVal = q('[data-htop="mips-val"]');
    const memVal = q('[data-htop="mem-val"]');
    const gfxVal = q('[data-htop="gfx-val"]');
    const heapVal = q('[data-htop="heap-val"]');
    const chartCpuMeta = q('[data-htop="chart-cpu-meta"]');
    const chartMipsMeta = q('[data-htop="chart-mips-meta"]');
    const chartMipsSub = q('[data-htop="chart-mips-sub"]');
    const chartMemMeta = q('[data-htop="chart-mem-meta"]');
    const chartGfxMeta = q('[data-htop="chart-gfx-meta"]');
    const chartGfxSub = q('[data-htop="chart-gfx-sub"]');
    const legendReads = q('[data-htop="legend-reads"]');
    const legendWrites = q('[data-htop="legend-writes"]');
    const canvasCpu = q('[data-htop="canvas-cpu"]');
    const canvasMips = q('[data-htop="canvas-mips"]');
    const canvasMem = q('[data-htop="canvas-mem"]');
    const canvasGfx = q('[data-htop="canvas-gfx"]');
    const tbody = q('[data-htop="tbody"]');
    const resourcesEl = q('[data-htop="resources"]');

    let unsubscribe = null;
    let sortKey = "cpuPercent";
    let sortAsc = false;
    let lastSnapshot = null;
    let resizeObserver = null;
    let cachedPalette = null;
    const canvasSizeCache = new Map();
    const rowCache = new Map();
    const resourceCache = new Map();
    const colorFor = (id) => (
      id === "vm" ? "htop-seg-vm"
        : (id === "tools" ? "htop-seg-tools"
          : (id === "ui" ? "htop-seg-ui"
            : (id === "longtask" ? "htop-seg-long"
              : (id === "idle" ? "htop-seg-idle" : "htop-seg-other"))))
    );
    const getPalette = () => {
      if (!cachedPalette) cachedPalette = readThemePalette(win);
      return cachedPalette;
    };
    const refreshCanvasSizes = () => {
      for (const canvas of [canvasCpu, canvasMips, canvasMem, canvasGfx]) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          canvasSizeCache.set(canvas, {
            w: Math.max(120, Math.floor(rect.width)),
            h: Math.max(64, Math.floor(rect.height))
          });
        }
      }
      win.classList.toggle("htop-narrow", win.clientWidth > 0 && win.clientWidth <= 640);
    };

    function getOrCreateRow(id) {
      let entry = rowCache.get(id);
      if (entry) return entry;
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      const dot = document.createElement("i");
      dot.className = `htop-dot ${colorFor(id)}`;
      const nameText = document.createTextNode("");
      tdName.appendChild(dot);
      tdName.appendChild(nameText);

      const tdState = document.createElement("td");
      const tdCpu = document.createElement("td");
      tdCpu.className = "num";
      const tdBar = document.createElement("td");
      tdBar.className = "htop-bar-col";
      const track = document.createElement("span");
      track.className = "htop-mini-track";
      const seg = document.createElement("span");
      seg.className = `htop-seg ${colorFor(id)}`;
      track.appendChild(seg);
      tdBar.appendChild(track);
      const tdWin = document.createElement("td");
      tdWin.className = "num";
      const tdPeak = document.createElement("td");
      tdPeak.className = "num";
      const tdTotal = document.createElement("td");
      tdTotal.className = "num";
      const tdOps = document.createElement("td");
      tdOps.className = "num";

      tr.append(tdName, tdState, tdCpu, tdBar, tdWin, tdPeak, tdTotal, tdOps);
      entry = { tr, nameText, tdState, tdCpu, seg, tdWin, tdPeak, tdTotal, tdOps };
      rowCache.set(id, entry);
      tbody.appendChild(tr);
      return entry;
    }

    function updateResourceItems(items) {
      for (const [key, label, value] of items) {
        let entry = resourceCache.get(key);
        if (!entry) {
          const span = document.createElement("span");
          span.className = "htop-res-item";
          const b = document.createElement("b");
          const valNode = document.createTextNode("");
          span.appendChild(b);
          span.appendChild(valNode);
          resourcesEl.appendChild(span);
          entry = { b, valNode };
          resourceCache.set(key, entry);
        }
        const labelText = `${label}: `;
        if (entry.b.textContent !== labelText) entry.b.textContent = labelText;
        if (entry.valNode.nodeValue !== value) entry.valNode.nodeValue = value;
      }
    }

    function isVisible() {
      return !win.classList.contains("window-hidden") && !win.classList.contains("window-minimized");
    }

    function applyTranslations() {
      win.querySelectorAll("[data-htop-i18n]").forEach((el) => {
        el.textContent = t(el.dataset.htopI18n);
      });
      pauseBtn.textContent = taskMonitor.isPaused() ? t("Resume") : t("Pause");
      if (lastSnapshot) render(lastSnapshot);
    }

    function render(snap) {
      if (!snap || !isVisible()) return;
      lastSnapshot = snap;
      const palette = getPalette();

      stateEl.textContent = t(snap.paused ? "Paused" : snap.runState);
      stateEl.dataset.state = snap.paused ? "paused" : snap.runState;
      uptimeEl.textContent = formatUptime(snap.uptimeMs);
      pauseBtn.textContent = snap.paused ? t("Resume") : t("Pause");

      // Header stacked bars
      segVm.style.width = `${snap.cpu.vm.toFixed(1)}%`;
      segTools.style.width = `${snap.cpu.tools.toFixed(1)}%`;
      segUi.style.width = `${snap.cpu.ui.toFixed(1)}%`;
      segOther.style.width = `${snap.cpu.other.toFixed(1)}%`;
      segLong.style.width = `${snap.cpu.longTask.toFixed(1)}%`;
      cpuVal.textContent = `${snap.cpu.percent.toFixed(0)}% / ${snap.peaks.cpuPercent.toFixed(0)}%`;

      const mipsScale = Math.max(1000, snap.peaks.instrPerSec || 1000);
      segMips.style.width = `${Math.min(100, (snap.throughput.instrPerSec / mipsScale) * 100).toFixed(1)}%`;
      mipsVal.textContent = `${formatMips(snap.throughput.instrPerSec)} (${formatMips(snap.peaks.instrPerSec)})`;

      const ioScale = Math.max(100, (snap.peaks.readsPerSec + snap.peaks.writesPerSec) || 100);
      segReads.style.width = `${Math.min(100, (snap.throughput.readsPerSec / ioScale) * 100).toFixed(1)}%`;
      segWrites.style.width = `${Math.min(100, (snap.throughput.writesPerSec / ioScale) * 100).toFixed(1)}%`;
      memVal.textContent = `R:${formatRate(snap.throughput.readsPerSec)} W:${formatRate(snap.throughput.writesPerSec)}`;

      segFps.style.width = `${Math.min(100, (snap.graphics.fps / 60) * 100).toFixed(1)}%`;
      gfxVal.textContent = `${snap.graphics.fps} fps · ${formatMs(snap.graphics.frameAvgMs)}`;

      if (snap.heap) {
        const pct = snap.heap.limitBytes > 0 ? Math.min(100, (snap.heap.usedBytes / snap.heap.limitBytes) * 100) : 0;
        segHeap.style.width = `${pct.toFixed(1)}%`;
        heapVal.textContent = `${formatBytes(snap.heap.usedBytes)} / ${formatBytes(snap.heap.limitBytes)}`;
      } else {
        segHeap.style.width = "0%";
        heapVal.textContent = "N/A";
      }

      // Charts (using cached sizes — zero forced layout reflow)
      chartCpuMeta.textContent = `${snap.cpu.percent.toFixed(1)}% · ${t("Peak")} ${snap.peaks.cpuPercent.toFixed(1)}%`;
      drawStackedCpuChart(canvasCpu, snap.history, snap.peaks.cpuPercent, palette, canvasSizeCache);

      chartMipsMeta.textContent = `${formatMips(snap.throughput.instrPerSec)} · ${t("Peak")} ${formatMips(snap.peaks.instrPerSec)}`;
      chartMipsSub.textContent = `${t("Compiled")}: ${snap.throughput.compiledRatio.toFixed(0)}% · Syscalls: ${formatRate(snap.throughput.syscallsPerSec)}/s`;
      drawLineSeriesChart(canvasMips, [{ values: snap.history.mips, color: palette.vm, fill: true }], palette, {
        minScale: 1000,
        peak: snap.peaks.instrPerSec,
        formatMax: formatMips,
        sizeCache: canvasSizeCache
      });

      const c = snap.counters;
      chartMemMeta.textContent = `R: ${formatRate(snap.throughput.readsPerSec)}/s · W: ${formatRate(snap.throughput.writesPerSec)}/s`;
      legendReads.textContent = `${t("Reads")} (${c ? formatRate(c.memReads) : "0"} · ${c ? formatBytes(c.bytesRead) : "0 B"})`;
      legendWrites.textContent = `${t("Writes")} (${c ? formatRate(c.memWrites) : "0"} · ${c ? formatBytes(c.bytesWritten) : "0 B"})`;
      drawLineSeriesChart(canvasMem, [
        { values: snap.history.reads, color: palette.tools, fill: true },
        { values: snap.history.writes, color: palette.warn, fill: false }
      ], palette, {
        minScale: 100,
        peak: Math.max(snap.peaks.readsPerSec, snap.peaks.writesPerSec),
        formatMax: (v) => `${formatRate(v)}/s`,
        sizeCache: canvasSizeCache
      });

      chartGfxMeta.textContent = `${snap.graphics.fps} fps · ${formatMs(snap.graphics.frameAvgMs)}`;
      chartGfxSub.textContent = `p95: ${formatMs(snap.graphics.frameP95Ms)} · max: ${formatMs(snap.graphics.frameMaxMs)} · Jank: ${snap.graphics.totalJankFrames} · Long: ${snap.graphics.totalLongTasks}`;
      drawFrameChart(canvasGfx, snap.history.frameAvg, snap.history.frameMax, palette, canvasSizeCache);

      // Sortable subsystem table (updated in place — zero innerHTML churn)
      const rows = [
        ...snap.subsystems,
        {
          id: "idle",
          windowMs: Math.max(0, snap.elapsedMs * (snap.cpu.idle / 100)),
          totalMs: 0,
          peakWindowMs: snap.elapsedMs,
          cpuPercent: snap.cpu.idle,
          peakCpuPercent: 100,
          opsPerSec: 0,
          totalOps: 0,
          active: false
        }
      ];
      rows.sort((a, b) => {
        if (a.id === "idle" && b.id !== "idle") return 1;
        if (b.id === "idle" && a.id !== "idle") return -1;
        const diff = (Number(a[sortKey]) || 0) - (Number(b[sortKey]) || 0);
        return sortAsc ? diff : -diff;
      });
      const labelIdle = t("Idle");
      const labelRunning = t("Running");
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const entry = getOrCreateRow(row.id);
        entry.tr.classList.toggle("htop-row-active", Boolean(row.active));
        const localizedName = t(SUBSYSTEM_LABELS[row.id] || row.id);
        if (entry.nameText.nodeValue !== localizedName) entry.nameText.nodeValue = localizedName;
        const stText = row.id === "idle" ? labelIdle : (row.active ? labelRunning : labelIdle);
        if (entry.tdState.textContent !== stText) entry.tdState.textContent = stText;
        entry.tdCpu.textContent = `${row.cpuPercent.toFixed(1)}%`;
        entry.seg.style.width = `${Math.min(100, row.cpuPercent).toFixed(1)}%`;
        entry.tdWin.textContent = formatMs(row.windowMs);
        entry.tdPeak.textContent = row.id === "idle" ? "—" : formatMs(row.peakWindowMs);
        entry.tdTotal.textContent = row.id === "idle" ? "—" : formatMs(row.totalMs);
        entry.tdOps.textContent = row.id === "idle" ? "—" : formatRate(row.opsPerSec);
        if (tbody.children[i] !== entry.tr) tbody.appendChild(entry.tr);
      }

      // MIPS VM resources grid (updated in place)
      if (c) {
        updateResourceItems([
          ["pc", "PC", toHex32(c.pc)],
          ["steps", "Steps", formatRate(c.steps)],
          ["syscalls", "Syscalls", formatRate(c.syscalls)],
          ["words", t("Words"), formatRate(c.memoryWordCount)],
          ["bytes", t("Bytes"), formatRate(c.memoryByteCount)],
          ["heap", "Heap", formatBytes(c.heapBytes)],
          ["undo", "Undo", `${c.historyCount}/${c.historyCapacity} · ${formatBytes(c.historyBytes)}`],
          ["compiled", "Compiled", formatRate(c.compiledCount)],
          ["observers", "Observers", `${c.observerCount} (${snap.activeTools} tools)`],
          ["cache", "Cache", `${c.pagedCacheCount} pages`],
          ["bp", "Breakpoints", String(c.breakpointsCount)]
        ]);
      }
    }

    function ensureSubscribed() {
      if (unsubscribe) return;
      cachedPalette = null;
      refreshCanvasSizes();
      unsubscribe = taskMonitor.subscribe(render, {
        emitCurrent: true,
        trackGraphics: true,
        includeHistory: true
      });
      if (typeof scope.ResizeObserver === "function" && !resizeObserver) {
        resizeObserver = new scope.ResizeObserver(() => {
          refreshCanvasSizes();
          if (lastSnapshot && isVisible()) render(lastSnapshot);
        });
        resizeObserver.observe(win);
      }
    }

    function stopSubscribed() {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    }

    pauseBtn.addEventListener("click", () => {
      taskMonitor.setPaused(!taskMonitor.isPaused());
    });
    resetPeaksBtn.addEventListener("click", () => {
      taskMonitor.resetPeaks();
    });
    rateSelect.addEventListener("change", () => {
      taskMonitor.setIntervalMs(Number(rateSelect.value));
    });
    win.querySelectorAll(".htop-sort-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.sort;
        if (!key) return;
        if (sortKey === key) sortAsc = !sortAsc;
        else { sortKey = key; sortAsc = false; }
        if (lastSnapshot) render(lastSnapshot);
      });
    });
    win.addEventListener("webmars:window-closed", stopSubscribed);
    if (typeof scope.MutationObserver === "function") {
      const visibilityObserver = new scope.MutationObserver(() => {
        if (isVisible()) {
          if (unsubscribe === null) {
            ensureSubscribed();
            render(taskMonitor.snapshot());
          }
        } else if (unsubscribe !== null) {
          stopSubscribed();
        }
      });
      visibilityObserver.observe(win, { attributes: true, attributeFilter: ["class"] });
    }
    win.addEventListener("webmars:theme-changed", () => {
      cachedPalette = null;
      if (lastSnapshot && isVisible()) render(lastSnapshot);
    });

    applyTranslations();

    return {
      open() {
        windowManager.show(win.id);
        cachedPalette = null;
        ensureSubscribed();
        render(taskMonitor.snapshot());
      },
      refreshTranslations: applyTranslations,
      close() {
        stopSubscribed();
        windowManager.hide(win.id);
      }
    };
  }

  registry.htop = Object.freeze({
    createHtopWindow,
    formatRate,
    formatMips,
    formatBytes,
    formatMs,
    formatUptime
  });
})(typeof window !== "undefined" ? window : globalThis);
