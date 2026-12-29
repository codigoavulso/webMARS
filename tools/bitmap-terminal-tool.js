(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>\"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);

  const STYLE_ID = "mars-web-tool-bitmap-terminal-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .bt-tool { display:flex; flex-direction:column; gap:8px; height:100%; padding:8px; box-sizing:border-box; font:12px "Segoe UI", Tahoma, sans-serif; }
      .bt-title { margin:0; text-align:center; font-size:40px; color:var(--text-heading); line-height:1; }
      .bt-main { display:grid; grid-template-columns:260px 1fr; gap:10px; min-height:0; flex:1; }
      .bt-controls { display:flex; flex-direction:column; gap:8px; }
      .bt-controls label { font-weight:700; display:flex; flex-direction:column; gap:4px; }
      .bt-canvas-wrap { border:1px solid var(--line); background:#000; overflow:auto; display:flex; align-items:flex-start; justify-content:flex-start; padding:6px; }
      .bt-canvas { image-rendering:pixelated; background:#000; }
      .bt-kb { border:1px solid var(--line); padding:6px; background:var(--surface-raised); display:flex; flex-direction:column; gap:6px; }
      .bt-kb input { width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid var(--line); font:14px Consolas, monospace; }
      .bt-footer { margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .bt-footer .ctrl { flex:1; text-align:center; font-weight:700; color:var(--text); }
      .bt-footer .tool-btn { min-width:130px; }

      /* Hiding the settings keeps the keyboard block, which is an input to the
         running program rather than a setting, and gives the framebuffer the
         width the select column used to hold. */
      .bt-settings-collapsed .bt-main {
        grid-template-columns:minmax(0, 1fr);
        grid-template-rows:auto minmax(0, 1fr);
      }

      .bt-settings-collapsed .bt-controls > label { display:none; }

      /* Settings stay compact above the framebuffer on phones, leaving the
         remaining height to the screen instead of squeezing it sideways. */
      .desktop-stacked .bt-tool { gap:6px; padding:6px; }
      .desktop-stacked .bt-title { font-size:21px; line-height:1.1; }
      .desktop-stacked .bt-main {
        grid-template-columns:minmax(0, 1fr);
        grid-template-rows:auto minmax(150px, 1fr);
        gap:6px;
      }
      .desktop-stacked .bt-controls {
        display:grid;
        grid-template-columns:repeat(2, minmax(0, 1fr));
        gap:4px 7px;
        overflow:visible;
      }
      .desktop-stacked .bt-controls label {
        gap:2px;
        min-width:0;
        font-size:11px;
      }
      .desktop-stacked .bt-controls select { width:100%; min-width:0; }
      .desktop-stacked .bt-kb {
        grid-column:1 / -1;
        display:grid;
        grid-template-columns:auto minmax(0, 1fr);
        align-items:center;
        gap:3px 7px;
        padding:4px;
      }
      .desktop-stacked .bt-kb strong { grid-row:1; }
      .desktop-stacked .bt-kb [data-bt="mmio"] {
        grid-row:1;
        min-width:0;
        overflow:hidden;
        text-overflow:ellipsis;
        white-space:nowrap;
        font-size:10px;
      }
      .desktop-stacked .bt-kb input { grid-column:1 / -1; padding:5px 7px; }
      .desktop-stacked .bt-canvas-wrap {
        width:100%;
        min-height:150px;
        padding:4px;
      }
      .desktop-stacked .bt-footer { gap:5px; overflow-x:auto; }
      .desktop-stacked .bt-footer .ctrl { display:none; }
      .desktop-stacked .bt-footer .tool-btn { min-width:max-content; flex:1 0 auto; }
    `;
    document.head.appendChild(style);
  }

  const DEFAULT_CONFIG = {
    unitWidth: 1,
    unitHeight: 1,
    displayWidth: 512,
    displayHeight: 256,
    baseAddress: 0x10010000
  };
  const BITMAP_MMIO_TARGET_TERMINAL = 2;

  function createCursorQueue() {
    let values = [];
    let head = 0;
    return {
      get length() { return values.length - head; },
      push(value) {
        values.push(value);
      },
      shift() {
        if (head >= values.length) return undefined;
        const value = values[head];
        values[head] = undefined;
        head += 1;
        if (head === values.length) {
          values = [];
          head = 0;
        } else if (head >= 1024 && head * 2 >= values.length) {
          values = values.slice(head);
          head = 0;
        }
        return value;
      },
      clear() {
        values = [];
        head = 0;
      }
    };
  }

  const BASE_OPTIONS = [
    { value: 0x10008000, label: "0x10008000 (global data)" },
    { value: 0x10010000, label: "0x10010000 (static data)" },
    { value: 0x10040000, label: "0x10040000 (heap)" },
    { value: 0x00400000, label: "0x00400000 (text)" },
    { value: 0xffff0000, label: "0xFFFF0000 (MMIO)" }
  ];

  function toHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  }

  function buildOptions(values, selected) {
    return values.map((value) => `<option value="${value}"${value === selected ? " selected" : ""}>${value}</option>`).join("");
  }

  function buildBaseOptions(selected) {
    return BASE_OPTIONS.map(({ value, label }) => `<option value="${value}"${value === selected ? " selected" : ""}>${escapeHtml(t(label))}</option>`).join("");
  }

  function ensureSelectOption(select, value, label = String(value)) {
    const normalized = String(value >>> 0);
    if (![...select.options].some((option) => option.value === normalized)) {
      const option = document.createElement("option");
      option.value = normalized;
      option.textContent = label;
      select.appendChild(option);
    }
    select.value = normalized;
  }

  host.register({
    id: "bitmap-terminal-tool",
    label: "Bitmap Terminal Tool",
    create(ctx) {
      const shell = ctx.createToolWindowShell("bitmap-terminal-tool", "Bitmap Terminal Tool", 900, 660, `
        <div class="bt-tool">
          <h2 class="bt-title">Bitmap Terminal (Framebuffer + Keyboard)</h2>
          <div class="mars-tool-display-options">
            <label class="mars-tool-display-fit">
              <input data-bt="fit-window" type="checkbox" checked>
              <span>Fit window to display</span>
            </label>
            <button
              class="tool-btn mars-tool-display-settings-toggle"
              data-bt="settings-toggle"
              type="button"
              aria-expanded="false"
            >Show settings</button>
          </div>
          <div class="bt-main">
            <div class="bt-controls">
              <label>Unit Width in Pixels
                <select data-bt="unit-width">${buildOptions([1, 2, 4, 8, 16, 32], DEFAULT_CONFIG.unitWidth)}</select>
              </label>
              <label>Unit Height in Pixels
                <select data-bt="unit-height">${buildOptions([1, 2, 4, 8, 16, 32], DEFAULT_CONFIG.unitHeight)}</select>
              </label>
              <label>Display Width in Pixels
                <select data-bt="display-width">${buildOptions([128, 256, 320, 512, 640, 800, 1024], DEFAULT_CONFIG.displayWidth)}</select>
              </label>
              <label>Display Height in Pixels
                <select data-bt="display-height">${buildOptions([64, 128, 192, 256, 384, 512], DEFAULT_CONFIG.displayHeight)}</select>
              </label>
              <label>Base address for framebuffer
                <select data-bt="base-address">${buildBaseOptions(DEFAULT_CONFIG.baseAddress)}</select>
              </label>
              <div class="bt-kb">
                <strong>Keyboard MMIO</strong>
                <div data-bt="mmio"></div>
          <input data-bt="kb-input" aria-label="Type to enqueue key codes" inputmode="text" enterkeyhint="send" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type to enqueue key codes">
              </div>
            </div>
            <div class="bt-canvas-wrap">
              <canvas class="bt-canvas" data-bt="canvas"></canvas>
            </div>
          </div>
          <div class="bt-footer">
            <button class="tool-btn" data-bt="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-bt="reset" type="button">Reset</button>
            <button class="tool-btn" data-bt="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const unitWidthSelect = root.querySelector("[data-bt='unit-width']");
      const unitHeightSelect = root.querySelector("[data-bt='unit-height']");
      const displayWidthSelect = root.querySelector("[data-bt='display-width']");
      const displayHeightSelect = root.querySelector("[data-bt='display-height']");
      const baseAddressSelect = root.querySelector("[data-bt='base-address']");
      const mmioLabel = root.querySelector("[data-bt='mmio']");
      const kbInput = root.querySelector("[data-bt='kb-input']");
      const canvas = root.querySelector("[data-bt='canvas']");
      const canvasWrap = root.querySelector(".bt-canvas-wrap");
      const settingsToggle = root.querySelector("[data-bt='settings-toggle']");
      const fitWindowToggle = root.querySelector("[data-bt='fit-window']");
      const connectButton = root.querySelector("[data-bt='connect']");
      const resetButton = root.querySelector("[data-bt='reset']");
      const closeButton = root.querySelector("[data-bt='close']");

      const screenContext = canvas.getContext("2d", { alpha: false });
      const sourceCanvas = document.createElement("canvas");
      const sourceContext = sourceCanvas.getContext("2d", { alpha: false });

      // The framebuffer has an exact pixel size, so the window can be sized to
      // show all of it and nothing else.
      const displayFit = ctx.createDisplayFitController({
        root,
        viewport: canvasWrap,
        display: canvas,
        onChange(enabled) {
          if (fitWindowToggle instanceof HTMLInputElement) fitWindowToggle.checked = enabled;
        }
      });

      let settingsCollapsed = true;
      let connected = false;
      let latestSnapshot = null;
      let config = { ...DEFAULT_CONFIG };
      let sourceImageData = null;
      let sourceData = null;
      let sourceWords32 = null;
      let prevFrameWords = null;
      let frameDirtyForce = true;
      let lastRenderAt = 0;
      let framePending = false;
      let keyQueue = createCursorQueue();
      let detachMemoryObserver = () => {};
      let lastBitmapMmioKey = null;
      let bitmapMmioActive = false;
      let manualConfigBeforeMmio = null;

      function mmioBase() {
        return (ctx.engine?.memoryMap?.mmioBase ?? ctx.defaultMemoryMap?.mmioBase ?? 0xffff0000) >>> 0;
      }

      function addresses() {
        const base = mmioBase();
        return {
          RECEIVER_CONTROL: base >>> 0,
          RECEIVER_DATA: (base + 4) >>> 0
        };
      }

      function updateMmioLabel() {
        const { RECEIVER_CONTROL, RECEIVER_DATA } = addresses();
        mmioLabel.textContent = `ReceiverCtrl=${toHex32(RECEIVER_CONTROL)} ReceiverData=${toHex32(RECEIVER_DATA)}`;
      }

      function readByteSafe(address) {
        try {
          const addr = address >>> 0;
          if (typeof ctx.engine.readRawWord === "function") {
            const aligned = (addr & ~3) >>> 0;
            const shift = (addr & 3) * 8;
            return (ctx.engine.readRawWord(aligned) >>> shift) & 0xff;
          }
          return ctx.engine.readByte(addr, false) & 0xff;
        } catch {
          return 0;
        }
      }

      function writeByteSafe(address, value) {
        try {
          const addr = address >>> 0;
          const byte = value & 0xff;
          if (typeof ctx.engine.readRawWord === "function" && typeof ctx.engine.writeDeviceWord === "function") {
            const aligned = (addr & ~3) >>> 0;
            const shift = (addr & 3) * 8;
            const current = ctx.engine.readRawWord(aligned) >>> 0;
            const next = ((current & ~(0xff << shift)) | (byte << shift)) >>> 0;
            ctx.engine.writeDeviceWord(aligned, next);
            return true;
          }
          ctx.engine.writeByte(addr, byte);
          return true;
        } catch {
          return false;
        }
      }

      function readyBitSet(address) {
        return (readByteSafe(address) | 1) & 0xff;
      }

      function readyBitCleared(address) {
        return (readByteSafe(address) & ~1) & 0xff;
      }

      function isReadyBitSet(address) {
        return (readByteSafe(address) & 1) === 1;
      }

      function feedReceiver() {
        if (!connected || !keyQueue.length) return;
        const { RECEIVER_CONTROL, RECEIVER_DATA } = addresses();
        if (isReadyBitSet(RECEIVER_CONTROL)) return;
        const next = keyQueue.shift() | 0;
        writeByteSafe(RECEIVER_DATA, next & 0xff);
        writeByteSafe(RECEIVER_CONTROL, readyBitSet(RECEIVER_CONTROL));
        if ((readByteSafe(RECEIVER_CONTROL) & 0x2) !== 0
          && typeof ctx.engine?.requestExternalInterrupt === "function") {
          const cause = (globalThis.WebMarsExternalInterrupts?.keyboard ?? 0x40) | 0;
          ctx.engine.requestExternalInterrupt(cause);
        }
      }

      let attachedMmioBase = null;

      function detachMmioObserver() {
        try {
          detachMemoryObserver();
        } catch {
          // Ignore observer detach failures.
        }
        detachMemoryObserver = () => {};
        attachedMmioBase = null;
      }

      function attachMmioObserver() {
        detachMmioObserver();
        if (!ctx.engine || typeof ctx.engine.registerMemoryObserver !== "function") return;
        const { RECEIVER_DATA, RECEIVER_CONTROL } = addresses();
        attachedMmioBase = RECEIVER_DATA >>> 0;
        detachMemoryObserver = ctx.engine.registerMemoryObserver({
          start: RECEIVER_DATA,
          end: RECEIVER_DATA,
          onRead(detail) {
            if (!connected) return;
            if ((detail?.address >>> 0) !== (RECEIVER_DATA >>> 0)) return;
            writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
            writeByteSafe(RECEIVER_DATA, 0);
            feedReceiver();
          }
        });
      }

      function isSystemDevicesActive() {
        return ctx.engine?.getSystemStateSummary?.()?.devicesActive === true;
      }

      function queueChar(charCode) {
        if (!Number.isFinite(charCode)) return;
        const byte = charCode & 0xff;
        if (isSystemDevicesActive() && typeof ctx.engine?.injectSystemUartRx === "function") {
          ctx.engine.injectSystemUartRx(byte);
          return;
        }
        keyQueue.push(byte);
        feedReceiver();
      }

      let mouseButtonsMask = 0;
      let lastMoveX = -1;
      let lastMoveY = -1;
      const pointerButtonMap = new Map();

      function resolveOberonButtonBit(event) {
        if (event.button === 1) return 0x02;
        if (event.button === 2) return 0x04;
        if (event.shiftKey || event.ctrlKey || event.metaKey) return 0x02;
        if (event.altKey) return 0x04;
        return 0x01;
      }

      function canvasPointToFramebuffer(event) {
        const rect = canvas.getBoundingClientRect();
        const { cols, rows } = getGrid();
        if (!(rect.width > 0) || !(rect.height > 0)) return { x: 0, y: 0 };
        const x = Math.max(0, Math.min(cols - 1, Math.floor(((event.clientX - rect.left) / rect.width) * cols)));
        const y = Math.max(0, Math.min(rows - 1, Math.floor(((event.clientY - rect.top) / rect.height) * rows)));
        return { x, y };
      }

      function emitMouse(kind, event, buttons) {
        if (!connected || !isSystemDevicesActive() || typeof ctx.engine?.injectSystemMouseEvent !== "function") return;
        const { x, y } = canvasPointToFramebuffer(event);
        if (kind === "move" && x === lastMoveX && y === lastMoveY) return;
        lastMoveX = x;
        lastMoveY = y;
        ctx.engine.injectSystemMouseEvent({ kind, x, y, buttons: buttons & 0x07 });
      }

      canvas.tabIndex = 0;
      canvas.addEventListener("contextmenu", (event) => {
        if (connected && isSystemDevicesActive()) event.preventDefault();
      });
      canvas.addEventListener("pointermove", (event) => {
        emitMouse("move", event, mouseButtonsMask);
      });
      canvas.addEventListener("pointerdown", (event) => {
        if (!connected || !isSystemDevicesActive()) return;
        canvas.focus();
        const bit = resolveOberonButtonBit(event);
        pointerButtonMap.set(event.button, bit);
        mouseButtonsMask = (mouseButtonsMask | bit) & 0x07;
        event.preventDefault();
        emitMouse("down", event, mouseButtonsMask);
      });
      canvas.addEventListener("pointerup", (event) => {
        if (!connected || !isSystemDevicesActive()) return;
        const bit = pointerButtonMap.get(event.button) || resolveOberonButtonBit(event);
        pointerButtonMap.delete(event.button);
        mouseButtonsMask = (mouseButtonsMask & ~bit) & 0x07;
        event.preventDefault();
        emitMouse("up", event, mouseButtonsMask);
      });
      canvas.addEventListener("pointercancel", (event) => {
        if (!connected || !isSystemDevicesActive()) return;
        pointerButtonMap.clear();
        mouseButtonsMask = 0;
        emitMouse("up", event, 0);
      });
      canvas.addEventListener("keydown", (event) => {
        if (!connected || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key.length === 1) {
          queueChar(event.key.charCodeAt(0));
          event.preventDefault();
          return;
        }
        if (event.key === "Enter") {
          queueChar(10);
          event.preventDefault();
          return;
        }
        if (event.key === "Backspace") {
          queueChar(8);
          event.preventDefault();
          return;
        }
        if (event.key === "Tab") {
          queueChar(9);
          event.preventDefault();
          return;
        }
        if (event.key === "Escape") {
          queueChar(27);
          event.preventDefault();
        }
      });

      function getGrid() {
        const cols = Math.max(1, Math.floor(config.displayWidth / config.unitWidth));
        const rows = Math.max(1, Math.floor(config.displayHeight / config.unitHeight));
        return { cols, rows, pixels: cols * rows };
      }

      function getRange() {
        const grid = getGrid();
        const start = config.baseAddress >>> 0;
        return {
          start,
          ...grid
        };
      }

      function ensureImage() {
        const { cols, rows } = getGrid();
        if (!sourceImageData || sourceImageData.width !== cols || sourceImageData.height !== rows) {
          sourceImageData = sourceContext.createImageData(cols, rows);
          sourceData = sourceImageData.data;
          sourceWords32 = new Uint32Array(sourceData.buffer);
          prevFrameWords = new Uint32Array(cols * rows);
          sourceWords32.fill(0xff000000);
          prevFrameWords.fill(0xffffffff);
          frameDirtyForce = true;
        }
      }

      function invalidateFrameCache() {
        frameDirtyForce = true;
        if (prevFrameWords) prevFrameWords.fill(0xffffffff);
      }

      function resizeCanvas() {
        canvas.width = config.displayWidth;
        canvas.height = config.displayHeight;
        canvas.style.width = `${config.displayWidth}px`;
        canvas.style.height = `${config.displayHeight}px`;

        const { cols, rows } = getGrid();
        sourceCanvas.width = cols;
        sourceCanvas.height = rows;
        ensureImage();
        // Assigning canvas.width/height always clears the HTML5 2D buffer to black,
        // so force a complete repaint on the next frame.
        invalidateFrameCache();
        displayFit.request();
      }

      function clearDisplay() {
        screenContext.fillStyle = "#000";
        screenContext.fillRect(0, 0, canvas.width, canvas.height);
      }

      function readMemoryWords(snapshot) {
        if (ctx.engine?.memoryWords instanceof Map) return ctx.engine.memoryWords;
        if (!snapshot) return new Map();
        if (snapshot.memoryWords instanceof Map) return snapshot.memoryWords;
        if (Array.isArray(snapshot.memoryWords)) return new Map(snapshot.memoryWords);
        return new Map();
      }

      function setPixel(index, word) {
        const offset = index * 4;
        const value = (word ?? 0) >>> 0;
        sourceData[offset] = (value >>> 16) & 0xff;
        sourceData[offset + 1] = (value >>> 8) & 0xff;
        sourceData[offset + 2] = value & 0xff;
        sourceData[offset + 3] = 255;
      }

      function redraw(snapshot) {
        if (!connected) {
          frameDirtyForce = true;
          clearDisplay();
          return;
        }

        ensureImage();
        const range = getRange();
        const cols = range.cols;
        const rows = range.rows;
        const start = range.start;
        const force = frameDirtyForce;
        frameDirtyForce = false;
        const drawW = cols * config.unitWidth;
        const drawH = rows * config.unitHeight;
        screenContext.imageSmoothingEnabled = false;

        // Fast path: direct Uint32Array mirror + per-row dirty bitset (zero Map.get() calls!)
        if (typeof ctx.engine?.consumeFramebufferDirtySnapshot === "function") {
          const snap = ctx.engine.consumeFramebufferDirtySnapshot();
          if (snap && snap.cols === cols && snap.rows === rows && snap.base === start) {
            const mirror = snap.mirror;
            const dirtyRows = snap.dirtyRows;
            let bandStart = -1;
            let anyDrawn = false;
            const flushBand = (r0, r1) => {
              const h = r1 - r0 + 1;
              sourceContext.putImageData(sourceImageData, 0, 0, 0, r0, cols, h);
              if (!anyDrawn && force && (drawW !== canvas.width || drawH !== canvas.height)) {
                clearDisplay();
              }
              screenContext.drawImage(
                sourceCanvas,
                0, r0, cols, h,
                0, r0 * config.unitHeight, drawW, h * config.unitHeight
              );
              anyDrawn = true;
            };

            for (let r = 0; r < rows; r += 1) {
              const isDirty = force || ((dirtyRows[r >>> 5] & (1 << (r & 31))) !== 0);
              if (!isDirty) {
                if (bandStart >= 0) { flushBand(bandStart, r - 1); bandStart = -1; }
                continue;
              }
              let rowChanged = false;
              let idx = r * cols;
              for (let c = 0; c < cols; c += 1) {
                const val = mirror[idx];
                if (force || prevFrameWords[idx] !== val) {
                  prevFrameWords[idx] = val;
                  // ImageData RGBA little-endian: 0xAABBGGRR
                  sourceWords32[idx] = (0xff000000 | ((val & 0xff) << 16) | (val & 0xff00) | ((val >>> 16) & 0xff)) >>> 0;
                  rowChanged = true;
                }
                idx += 1;
              }
              if (rowChanged) {
                if (bandStart < 0) bandStart = r;
              } else if (bandStart >= 0) {
                flushBand(bandStart, r - 1);
                bandStart = -1;
              }
            }
            if (bandStart >= 0) flushBand(bandStart, rows - 1);
            lastRenderAt = typeof performance !== "undefined" ? performance.now() : Date.now();
            return;
          }
          if (!force && snap === null && ctx.engine?.bitmapMmioConfig) {
            lastRenderAt = typeof performance !== "undefined" ? performance.now() : Date.now();
            return;
          }
        }

        const memory = readMemoryWords(snapshot);
        let minRow = rows;
        let maxRow = -1;
        let address = start;
        let idx = 0;
        for (let r = 0; r < rows; r += 1) {
          let rowDirty = false;
          for (let c = 0; c < cols; c += 1) {
            const val = (memory.get(address) ?? 0) >>> 0;
            if (force || prevFrameWords[idx] !== val) {
              prevFrameWords[idx] = val;
              sourceWords32[idx] = (0xff000000 | ((val & 0xff) << 16) | (val & 0xff00) | ((val >>> 16) & 0xff)) >>> 0;
              rowDirty = true;
            }
            address = (address + 4) >>> 0;
            idx += 1;
          }
          if (rowDirty) {
            if (r < minRow) minRow = r;
            maxRow = r;
          }
        }

        if (maxRow < 0) {
          lastRenderAt = typeof performance !== "undefined" ? performance.now() : Date.now();
          return;
        }

        const dirtyRows = maxRow - minRow + 1;
        sourceContext.putImageData(sourceImageData, 0, 0, 0, minRow, cols, dirtyRows);
        if (force && (drawW !== canvas.width || drawH !== canvas.height)) {
          clearDisplay();
        }
        screenContext.drawImage(
          sourceCanvas,
          0, minRow, cols, dirtyRows,
          0, minRow * config.unitHeight, drawW, dirtyRows * config.unitHeight
        );
        lastRenderAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      }

      function scheduleRender() {
        if (framePending) return;
        framePending = true;
        window.requestAnimationFrame(() => {
          framePending = false;
          redraw(latestSnapshot);
        });
      }

      function applyConfigToControls() {
        ensureSelectOption(unitWidthSelect, config.unitWidth);
        ensureSelectOption(unitHeightSelect, config.unitHeight);
        ensureSelectOption(displayWidthSelect, config.displayWidth);
        ensureSelectOption(displayHeightSelect, config.displayHeight);
        ensureSelectOption(baseAddressSelect, config.baseAddress, `${toHex32(config.baseAddress)} (program)`);
      }

      function bitmapMmioConfigKey(value) {
        if (!value) return "none";
        return [
          value.protocolVersion,
          value.target,
          value.displayWidth,
          value.displayHeight,
          value.unitWidth,
          value.unitHeight,
          value.baseAddress >>> 0
        ].join(":");
      }

      function syncBitmapMmioConfig(force = false) {
        const runtimeConfig = typeof ctx.engine?.getBitmapMmioConfig === "function"
          ? ctx.engine.getBitmapMmioConfig()
          : null;
        const key = bitmapMmioConfigKey(runtimeConfig);
        if (!force && key === lastBitmapMmioKey) return false;
        lastBitmapMmioKey = key;

        const applies = runtimeConfig && (runtimeConfig.target & BITMAP_MMIO_TARGET_TERMINAL) !== 0;
        if (applies) {
          if (!bitmapMmioActive) manualConfigBeforeMmio = { ...config };
          config = {
            unitWidth: runtimeConfig.unitWidth,
            unitHeight: runtimeConfig.unitHeight,
            displayWidth: runtimeConfig.displayWidth,
            displayHeight: runtimeConfig.displayHeight,
            baseAddress: runtimeConfig.baseAddress >>> 0
          };
          bitmapMmioActive = true;
        } else if (bitmapMmioActive) {
          config = manualConfigBeforeMmio ? { ...manualConfigBeforeMmio } : { ...DEFAULT_CONFIG };
          bitmapMmioActive = false;
          manualConfigBeforeMmio = null;
        } else {
          return false;
        }

        applyConfigToControls();
        resizeCanvas();
        if (connected) scheduleRender();
        return true;
      }

      function isAddressVisible(address) {
        if (!Number.isFinite(address)) return false;
        const range = getRange();
        const addr = address >>> 0;
        // The 32-bit address space wraps; a framebuffer based near 0xffffffff
        // may legitimately include addresses at zero.
        return ((addr - range.start) >>> 0) < (range.pixels * 4);
      }

      function readConfig() {
        config = {
          unitWidth: Number.parseInt(unitWidthSelect.value, 10) || DEFAULT_CONFIG.unitWidth,
          unitHeight: Number.parseInt(unitHeightSelect.value, 10) || DEFAULT_CONFIG.unitHeight,
          displayWidth: Number.parseInt(displayWidthSelect.value, 10) || DEFAULT_CONFIG.displayWidth,
          displayHeight: Number.parseInt(displayHeightSelect.value, 10) || DEFAULT_CONFIG.displayHeight,
          baseAddress: (Number.parseInt(baseAddressSelect.value, 10) || DEFAULT_CONFIG.baseAddress) >>> 0
        };
        bitmapMmioActive = false;
        manualConfigBeforeMmio = null;
        resizeCanvas();
        if (connected) scheduleRender();
      }

      [unitWidthSelect, unitHeightSelect, displayWidthSelect, displayHeightSelect, baseAddressSelect]
        .forEach((control) => control.addEventListener("change", readConfig));

      kbInput.addEventListener("keydown", (event) => {
        if (!connected || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key.length === 1) {
          queueChar(event.key.charCodeAt(0));
          return;
        }
        if (event.key === "Enter") {
          queueChar(10);
          return;
        }
        if (event.key === "Backspace") {
          queueChar(8);
          return;
        }
        if (event.key === "Escape") {
          queueChar(27);
        }
      });

      function updateSettingsVisibility() {
        root.classList.toggle("bt-settings-collapsed", settingsCollapsed);
        if (settingsToggle instanceof HTMLButtonElement) {
          settingsToggle.textContent = settingsCollapsed ? t("Show settings") : t("Hide settings");
          settingsToggle.setAttribute("aria-expanded", settingsCollapsed ? "false" : "true");
        }
        displayFit.request();
      }

      // The connect label is rewritten at runtime, so the shell's static-tree
      // pass cannot keep it in the current language on its own.
      function refreshToolText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
        if (fitWindowToggle instanceof HTMLInputElement) fitWindowToggle.checked = displayFit.isEnabled();
        updateSettingsVisibility();
      }

      settingsToggle?.addEventListener("click", () => {
        settingsCollapsed = !settingsCollapsed;
        updateSettingsVisibility();
      });

      fitWindowToggle?.addEventListener("change", () => {
        displayFit.setEnabled(fitWindowToggle.checked === true);
      });

      displayFit.setEnabled(true);

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshToolText();
        if (connected) {
          syncBitmapMmioConfig(true);
          const { RECEIVER_CONTROL } = addresses();
          writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
          attachMmioObserver();
          feedReceiver();
          invalidateFrameCache();
          scheduleRender();
          kbInput.focus();
        } else {
          detachMmioObserver();
          pointerButtonMap.clear();
          mouseButtonsMask = 0;
          invalidateFrameCache();
          clearDisplay();
        }
      });

      resetButton.addEventListener("click", () => {
        config = { ...DEFAULT_CONFIG };
        bitmapMmioActive = false;
        manualConfigBeforeMmio = null;
        applyConfigToControls();
        keyQueue.clear();
        pointerButtonMap.clear();
        mouseButtonsMask = 0;
        const { RECEIVER_CONTROL } = addresses();
        detachMmioObserver();
        if (connected) writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
        readConfig();
        invalidateFrameCache();
        clearDisplay();
        if (connected) {
          attachMmioObserver();
          feedReceiver();
        }
      });

      closeButton.addEventListener("click", () => {
        detachMmioObserver();
        shell.close();
      });

      readConfig();
      updateMmioLabel();
      clearDisplay();

      subscribeLanguageChange(refreshToolText);
      refreshToolText();

      return {
        root: shell.root,
        preferSnapshotOnly: true,
        isConnected: () => connected,
        open() {
          shell.open();
          updateMmioLabel();
          syncBitmapMmioConfig(true);
          displayFit.request();
          if (connected) {
            attachMmioObserver();
            scheduleRender();
          }
        },
        close() {
          detachMmioObserver();
          shell.close();
        },
        onSnapshot(snapshot) {
          const prevRevision = latestSnapshot?.runtimeRevision;
          const prevSteps = latestSnapshot?.steps;
          latestSnapshot = snapshot;
          syncBitmapMmioConfig(false);
          if (!connected) return;
          if ((addresses().RECEIVER_DATA >>> 0) !== attachedMmioBase) {
            attachMmioObserver();
          }

          const revisionChanged = Number.isFinite(snapshot?.runtimeRevision) && snapshot.runtimeRevision !== prevRevision;
          if (revisionChanged || (snapshot?.steps | 0) === 0) {
            invalidateFrameCache();
            scheduleRender();
            return;
          }
          const writeAddress = Number.isFinite(snapshot?.lastMemoryWriteAddress) ? (snapshot.lastMemoryWriteAddress >>> 0) : null;
          // Because this tool runs via snapshot batches (keeping fast VM slices active),
          // diff the framebuffer on visible writes or whenever execution advanced.
          if ((writeAddress != null && isAddressVisible(writeAddress)) || snapshot?.steps !== prevSteps) {
            scheduleRender();
          }
        },
        onRuntimeEvent(event) {
          const configChanged = syncBitmapMmioConfig(false);
          if (!connected || !event) return;
          if (configChanged || event.type === "backstep") {
            invalidateFrameCache();
            scheduleRender();
            return;
          }
          if (event.type !== "instruction") return;
          const hasVisibleWrite = (Array.isArray(event.memoryAccesses) ? event.memoryAccesses : [])
            .some((access) => access?.kind === "write" && isAddressVisible(access.address));
          if (hasVisibleWrite) scheduleRender();
        },
        onBackstep() {
          syncBitmapMmioConfig(false);
          invalidateFrameCache();
          if (connected) scheduleRender();
        }
      };
    }
  });
})();
