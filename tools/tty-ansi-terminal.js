(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  function formatFallback(message, variables = {}) {
    return String(message ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
      Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match
    ));
  }

  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : formatFallback);
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-tty-ansi-style";
  const MAX_INPUT_QUEUE_BYTES = 8192;
  const MAX_CSI_SEQUENCE_BYTES = 256;
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .tty-ansi-tool {
        font: 11px Tahoma, "Segoe UI", sans-serif;
      }

      .tty-ansi-main {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 8px;
        min-height: 0;
        flex: 1 1 auto;
      }

      .tty-ansi-top {
        display: grid;
        gap: 8px;
      }

      /* Hiding the settings leaves the terminal alone in the window, so the
         stage has to take the row the settings panel used to hold. */
      .tty-ansi-settings-collapsed .tty-ansi-main {
        grid-template-rows: minmax(0, 1fr);
      }

      .tty-ansi-settings-collapsed .tty-ansi-main > .mars-tool-panel:first-child {
        display: none;
      }

      .tty-ansi-controls {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 6px 10px;
        align-items: end;
      }

      .tty-ansi-field {
        display: grid;
        gap: 2px;
        min-width: 0;
      }

      .tty-ansi-toggle {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 28px;
        padding-top: 18px;
        color: var(--text);
        user-select: none;
      }

      .tty-ansi-toggle input {
        margin: 0;
      }

      .tty-ansi-field select,
      .tty-ansi-field input,
      .tty-ansi-field button {
        width: 100%;
      }

      .tty-ansi-hint {
        grid-column: 1 / -1;
        color: var(--text-muted);
        line-height: 1.25;
        font-size: 11px;
      }

      .tty-ansi-stage {
        display: flex;
        min-width: 0;
        min-height: 0;
      }

      .tool-window .tty-ansi-viewport {
        flex: 1 1 auto;
        width: 100%;
        min-width: 0;
        min-height: 0;
        overflow: auto;
        position: relative;
        border: 1px solid var(--line-strong);
        background: linear-gradient(180deg, #0f1622 0%, #080d15 100%);
        padding: 0;
        box-sizing: border-box;
        display: flex;
        justify-content: flex-start;
        align-items: flex-start;
        overscroll-behavior: contain;
      }

      .tty-ansi-canvas {
        flex: 0 0 auto;
        display: block;
        margin: 0 auto;
        outline: none;
        touch-action: none;
        box-shadow: 0 0 0 1px rgba(255,255,255,0.05), 0 12px 28px rgba(0,0,0,0.35);
        background: #000;
      }

      /* A canvas can receive a physical keyboard but cannot summon a mobile
         virtual keyboard. Keep a genuine editable control inside the viewport
         and move focus to it when the user touches the terminal. */
      .tool-window .tty-ansi-keyboard-input {
        position: absolute;
        left: 0;
        top: 0;
        z-index: 1;
        width: 1px;
        height: 1px;
        min-height: 0;
        margin: 0;
        padding: 0;
        border: 0;
        opacity: 0.01;
        overflow: hidden;
        resize: none;
        background: transparent;
        color: transparent;
        caret-color: transparent;
        clip-path: inset(50%);
        font-size: 16px;
      }

      .tty-ansi-status {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 6px 8px;
        color: var(--text);
      }

      .tty-ansi-status-item {
        display: grid;
        gap: 1px;
        min-width: 0;
      }

      .tty-ansi-status-label {
        font-size: 11px;
        color: var(--text-soft);
        white-space: nowrap;
      }

      .tty-ansi-status-value {
        color: var(--text-strong);
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .tty-ansi-status strong {
        color: var(--text-strong);
      }

      @media (max-width: 980px) {
        .tty-ansi-status {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }

      @media (max-width: 840px) {
        .tty-ansi-controls {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 640px) {
        .tty-ansi-status {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 560px) {
        .tty-ansi-controls {
          grid-template-columns: minmax(0, 1fr);
        }

        .tty-ansi-status {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      /* On a phone the settings crowded the terminal out: stacking the fields
         and the six readouts one per row left the canvas barely a fifth of the
         window. Scoped to the stacked layout so the desktop grid is untouched. */
      .desktop-stacked .tty-ansi-controls {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px 8px;
      }

      .desktop-stacked .tty-ansi-toggle {
        padding-top: 0;
        min-height: 24px;
      }

      /* Prose the user reads once; the terminal is what they came for. */
      .desktop-stacked .tty-ansi-hint {
        display: none;
      }

      /* Readouts flow inline instead of one per row. */
      .desktop-stacked .tty-ansi-status {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 12px;
      }

      .desktop-stacked .tty-ansi-status-item {
        display: flex;
        align-items: baseline;
        gap: 4px;
      }

      .desktop-stacked .tty-ansi-status-label::after {
        content: ":";
      }

      /* The terminal takes what the settings no longer need. */
      .desktop-stacked .tty-ansi-main {
        grid-template-rows: auto minmax(140px, 1fr);
      }

      .desktop-stacked .tool-window .tty-ansi-viewport {
        padding: 0;
      }

      /* Preserve the 80x25 aspect ratio on narrow screens. The global mobile
         tool rules cap element widths, so an explicit automatic height is
         needed to avoid turning terminal cells into tall rectangles. */
      .desktop-stacked .tty-ansi-canvas {
        width: 100% !important;
        height: auto !important;
        max-width: 100%;
      }

      /* Android reduces the visual viewport when its keyboard opens. At that
         point the terminal is the useful control: remove settings and footer
         chrome so the complete scaled display sits immediately above it. */
      html.mobile-keyboard-visible .tty-ansi-tool > .tty-ansi-main {
        grid-template-rows: minmax(0, 1fr);
      }

      html.mobile-keyboard-visible .tty-ansi-main > .mars-tool-panel:first-child,
      html.mobile-keyboard-visible .tty-ansi-tool > .mars-tool-display-options,
      html.mobile-keyboard-visible .tty-ansi-tool > .mars-tool-footer {
        display: none;
      }

      html.mobile-keyboard-visible .tty-ansi-stage,
      html.mobile-keyboard-visible .tty-ansi-viewport {
        height: 100%;
      }

      html.mobile-keyboard-visible .tty-ansi-canvas {
        margin-top: auto;
        margin-bottom: 0;
      }
    `;
    document.head.appendChild(style);
  }

  const TERMINAL_GEOMETRY = { columns: 80, rows: 25 };
  const FONT_OPTIONS = [8, 10, 12, 14, 16, 18, 20];
  const DEFAULT_FONT_SIZE = 12;
  const DEFAULT_COLORS = {
    fg: "#d7dde8",
    bg: "#000000"
  };
  const ANSI_PALETTE = [
    "#000000", "#b21818", "#18a050", "#c09018",
    "#2e66d0", "#a63cc8", "#1a9ea4", "#c0c7d1",
    "#565f6b", "#ff5f56", "#27c93f", "#ffbd2e",
    "#4f8cff", "#c678dd", "#29c7cf", "#f2f6ff"
  ];

  const DEC_SPECIAL_GRAPHICS = Object.freeze({
    "`": "\u25c6",
    "a": "\u2592",
    "f": "\u00b0",
    "g": "\u00b1",
    "j": "\u2518",
    "k": "\u2510",
    "l": "\u250c",
    "m": "\u2514",
    "n": "\u253c",
    "o": "\u23ba",
    "p": "\u23bb",
    "q": "\u2500",
    "r": "\u23bc",
    "s": "\u23bd",
    "t": "\u251c",
    "u": "\u2524",
    "v": "\u2534",
    "w": "\u252c",
    "x": "\u2502",
    "y": "\u2264",
    "z": "\u2265",
    "{": "\u03c0",
    "|": "\u2260",
    "}": "\u00a3",
    "~": "\u00b7"
  });

  const CP437_BOX_DRAWING = Object.freeze({
    179: "\u2502",
    180: "\u2524",
    191: "\u2510",
    192: "\u2514",
    193: "\u2534",
    194: "\u252c",
    195: "\u251c",
    196: "\u2500",
    197: "\u253c",
    217: "\u2518",
    218: "\u250c"
  });

  function toHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  }

  function createCell() {
    return {
      ch: " ",
      fg: 7,
      bg: 0,
      bold: false,
      dim: false,
      inverse: false
    };
  }

  // Pointer motion is lossy by nature: only the newest position matters until
  // the guest has room for another report. Presses, releases, wheel reports and
  // keyboard bytes flush this pending value first, which preserves their exact
  // ordering without allowing 1003 motion to grow an unbounded byte backlog.
  function createLatestMouseMotionCoalescer(options = {}) {
    const schedule = typeof options.schedule === "function" ? options.schedule : (callback) => callback();
    const cancel = typeof options.cancel === "function" ? options.cancel : () => {};
    const canFlush = typeof options.canFlush === "function" ? options.canFlush : () => true;
    const emit = typeof options.emit === "function" ? options.emit : () => {};
    let pending = null;
    let frame = null;
    let lastKey = "";

    function flush(force = false) {
      if (!pending || (!force && !canFlush())) return false;
      if (frame !== null) {
        cancel(frame);
        frame = null;
      }
      const next = pending;
      pending = null;
      lastKey = next.key;
      emit(next.bytes);
      return true;
    }

    function scheduleFlush() {
      if (frame !== null) return;
      const scheduling = {};
      frame = scheduling;
      const handle = schedule(() => {
        frame = null;
        flush(false);
      });
      // A test/fallback scheduler may invoke the callback synchronously. Do not
      // overwrite the null it left behind with its return value.
      if (frame === scheduling) frame = handle ?? scheduling;
    }

    return {
      enqueue(bytes, key) {
        const normalizedKey = String(key || "");
        if (pending?.key === normalizedKey || (!pending && lastKey === normalizedKey)) return false;
        pending = {
          bytes: Array.from(bytes || [], (value) => value & 0xff),
          key: normalizedKey
        };
        scheduleFlush();
        return true;
      },
      flush,
      reset() {
        if (frame !== null) cancel(frame);
        frame = null;
        pending = null;
        lastKey = "";
      },
      clearDedupe() {
        lastKey = "";
      },
      pendingByteCount: () => pending?.bytes?.length || 0
    };
  }

  function appendBoundedInputBytes(queue, bytes, limit, head = 0) {
    const pending = Math.max(0, queue.length - head);
    const available = Math.max(0, Math.floor(limit) - pending);
    const accepted = Math.min(bytes.length, available);
    for (let index = 0; index < accepted; index += 1) queue.push(bytes[index] & 0xff);
    return bytes.length - accepted;
  }

  function createBoundedInputQueue(limit) {
    const capacity = Number.isSafeInteger(limit) ? Math.max(0, limit) : 0;
    let bytes = [];
    let head = 0;

    return {
      get length() {
        return bytes.length - head;
      },
      enqueue(values) {
        return appendBoundedInputBytes(bytes, values, capacity, head);
      },
      dequeue() {
        if (head >= bytes.length) return null;
        const value = bytes[head++] & 0xff;
        if (head === bytes.length) {
          bytes = [];
          head = 0;
        } else if (head >= 1024 && head * 2 >= bytes.length) {
          bytes = bytes.slice(head);
          head = 0;
        }
        return value;
      },
      capture() {
        return { bytes, head, tail: bytes.length };
      },
      restore(state) {
        if (Array.isArray(state)) {
          bytes = state.slice(0, capacity).map((value) => value & 0xff);
          head = 0;
          return;
        }
        if (!state || !Array.isArray(state.bytes)) {
          bytes = [];
          head = 0;
          return;
        }
        const tail = Number.isSafeInteger(state.tail)
          ? Math.max(0, Math.min(state.bytes.length, state.tail))
          : state.bytes.length;
        head = Number.isSafeInteger(state.head) ? Math.max(0, Math.min(tail, state.head)) : 0;
        bytes = state.bytes;
        bytes.length = tail;
      },
      clear() {
        bytes = [];
        head = 0;
      }
    };
  }

  function encodeTerminalInput(value, crlfTranslationEnabled, limit) {
    const text = String(value ?? "");
    const capacity = Math.max(0, Math.floor(limit));
    const bytes = [];
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code === 13 || code === 10) {
        if (code === 13 && text.charCodeAt(index + 1) === 10) index += 1;
        const newlineBytes = crlfTranslationEnabled ? 2 : 1;
        if (bytes.length + newlineBytes > capacity) return { bytes, truncated: true };
        bytes.push(13);
        if (crlfTranslationEnabled) bytes.push(10);
      } else {
        if (bytes.length >= capacity) return { bytes, truncated: true };
        bytes.push(code & 0xff);
      }
    }
    return { bytes, truncated: false };
  }

  host.register({
    id: "tty-ansi-terminal",
    label: "TTY Device + ANSI Terminal",
    create(ctx) {
      const escapeHtml = typeof ctx.escapeHtml === "function"
        ? ctx.escapeHtml
        : (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
          })[character]);
      const shell = ctx.createToolWindowShell("tty-ansi-terminal", "TTY Device + ANSI Terminal", 980, 720, `
        <div class="mars-tool-shell tty-ansi-tool">
          <h2 class="mars-tool-heading">TTY Device + ANSI Terminal</h2>
          <div class="mars-tool-display-options">
            <label class="mars-tool-display-fit">
              <input data-tty="fit-window" type="checkbox" checked>
              <span>Fit window to display</span>
            </label>
            <button
              class="tool-btn mars-tool-display-settings-toggle"
              data-tty="settings-toggle"
              type="button"
              aria-expanded="false"
            >Show settings</button>
          </div>
          <div class="tty-ansi-main">
            <section class="mars-tool-panel">
              <div class="mars-tool-panel-title">Terminal Settings</div>
              <div class="mars-tool-panel-body">
                <div class="tty-ansi-top">
                  <div class="tty-ansi-controls">
                    <label class="tty-ansi-field">
                      <span>Font size</span>
                      <select data-tty="fontsize">
                        ${FONT_OPTIONS.map((value) => `<option value="${value}"${value === DEFAULT_FONT_SIZE ? " selected" : ""}>${value}px</option>`).join("")}
                      </select>
                    </label>
                    <label class="tty-ansi-field">
                      <span>Encoding</span>
                      <select data-tty="encoding">
                        <option value="ansi" selected>ANSI + DEC graphics</option>
                        <option value="cp437">ANSI + CP437 box drawing</option>
                      </select>
                    </label>
                    <label class="tty-ansi-field">
                      <span>Geometry</span>
                      <input data-tty="geometry" type="text" value="80 x 25 chars" readonly>
                    </label>
                    <label class="tty-ansi-field">
                      <span>MMIO base</span>
                      <input data-tty="base" type="text" value="${toHex32((ctx.engine?.memoryMap?.mmioBase ?? ctx.defaultMemoryMap?.mmioBase ?? 0xffff0000) >>> 0)}" readonly>
                    </label>
                    <label class="tty-ansi-toggle">
                      <input data-tty="localecho" type="checkbox">
                      <span>Local echo</span>
                    </label>
                    <label class="tty-ansi-toggle">
                      <input data-tty="crlf" type="checkbox" checked>
                      <span>CRLF translation</span>
                    </label>
                    <div class="tty-ansi-hint" data-tty="hint">
                      Click the terminal to type.
                    </div>
                  </div>
                  <div class="tty-ansi-status" data-tty="status"></div>
                </div>
              </div>
            </section>
            <section class="mars-tool-panel tty-ansi-stage">
              <div class="mars-tool-panel-body tty-ansi-viewport">
                <canvas class="tty-ansi-canvas" data-tty="canvas" tabindex="0" aria-label="TTY terminal"></canvas>
                <textarea
                  class="tty-ansi-keyboard-input"
                  data-tty="keyboard-input"
                  aria-label="TTY terminal input"
                  inputmode="text"
                  enterkeyhint="enter"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                ></textarea>
              </div>
            </section>
          </div>
          <div class="mars-tool-footer">
            <button class="tool-btn" data-tty="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <div class="mars-tool-footer-actions">
              <button class="tool-btn" data-tty="reset" type="button">Reset</button>
              <button class="tool-btn" data-tty="help" type="button">Help</button>
              <button class="tool-btn" data-tty="close" type="button">Close</button>
            </div>
          </div>
        </div>
      `);

      const root = shell.root;
      const canvas = root.querySelector("[data-tty='canvas']");
      const keyboardInput = root.querySelector("[data-tty='keyboard-input']");
      const fontSizeSelect = root.querySelector("[data-tty='fontsize']");
      const encodingSelect = root.querySelector("[data-tty='encoding']");
      const localEchoToggle = root.querySelector("[data-tty='localecho']");
      const crlfToggle = root.querySelector("[data-tty='crlf']");
      const settingsToggle = root.querySelector("[data-tty='settings-toggle']");
      const fitWindowToggle = root.querySelector("[data-tty='fit-window']");
      const viewport = root.querySelector(".tty-ansi-viewport");
      const statusNode = root.querySelector("[data-tty='status']");
      const hintNode = root.querySelector("[data-tty='hint']");
      const baseNode = root.querySelector("[data-tty='base']");
      const connectButton = root.querySelector("[data-tty='connect']");
      const resetButton = root.querySelector("[data-tty='reset']");
      const helpButton = root.querySelector("[data-tty='help']");
      const closeButton = root.querySelector("[data-tty='close']");

      const gfx = canvas.getContext("2d", { alpha: false });

      // The terminal is a fixed 80x25 grid of fixed-size cells, so the window
      // can be sized to show all of it and nothing else.
      const displayFit = ctx.createDisplayFitController({
        root,
        viewport,
        display: canvas,
        onChange(enabled) {
          if (fitWindowToggle instanceof HTMLInputElement) fitWindowToggle.checked = enabled;
        }
      });

      let connected = false;
      let lastSnapshot = null;
      let fontSize = DEFAULT_FONT_SIZE;
      let cellWidth = 9;
      let cellHeight = 18;
      let baseline = 14;
      let focusVisible = false;
      let renderFrame = null;
      let statusFrame = null;
      let lastStatusHtml = "";
      let dirtyAll = true;
      let dirty = new Set();
      let cursorOverlayIndex = -1;
      const inputQueue = createBoundedInputQueue(MAX_INPUT_QUEUE_BYTES);
      let inputOverflow = false;
      const activeMousePointers = new Map();
      let savedCursor = { row: 0, col: 0 };
      let terminalState = null;
      let detachMemoryObserver = () => {};
      let syncTimer = null;
      let observerReadCount = 0;
      let observerWriteCount = 0;
      let snapshotReadCount = 0;
      let snapshotWriteCount = 0;
      let polledTxCount = 0;
      let localEchoEnabled = false;
      let crlfTranslationEnabled = true;
      let settingsCollapsed = true;
      let activeHistoryStep = null;
      let suppressHistory = false;
      let suppressDeviceObservers = false;
      const mouseMotionCoalescer = createLatestMouseMotionCoalescer({
        schedule: (callback) => window.requestAnimationFrame(callback),
        cancel: (frame) => window.cancelAnimationFrame(frame),
        canFlush: () => inputQueue.length === 0,
        emit: (bytes) => appendInputBytes(bytes)
      });
      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          if (!delta) return;
          mouseMotionCoalescer.reset();
          activeMousePointers.clear();
          suppressHistory = true;
          try {
            inputQueue.restore(delta.inputQueue);
            savedCursor = {
              row: delta.savedCursor?.row | 0,
              col: delta.savedCursor?.col | 0
            };
            observerReadCount = delta.observerReadCount | 0;
            observerWriteCount = delta.observerWriteCount | 0;
            snapshotReadCount = delta.snapshotReadCount | 0;
            snapshotWriteCount = delta.snapshotWriteCount | 0;
            polledTxCount = delta.polledTxCount | 0;
            if (delta.mmio) {
              const { RECEIVER_CONTROL, RECEIVER_DATA, TRANSMITTER_CONTROL, TRANSMITTER_DATA } = addresses();
              writeByteSafe(RECEIVER_CONTROL, delta.mmio.receiverControl);
              writeByteSafe(RECEIVER_DATA, delta.mmio.receiverData);
              writeByteSafe(TRANSMITTER_CONTROL, delta.mmio.transmitterControl);
              writeByteSafe(TRANSMITTER_DATA, delta.mmio.transmitterData);
            }

            if (delta.fullTerminalState) {
              terminalState = cloneTerminalState(delta.fullTerminalState);
            } else if (terminalState && delta.terminalState) {
              Object.assign(terminalState, delta.terminalState);
              if (delta.cells instanceof Map) {
                delta.cells.forEach((cell, index) => {
                  if (index >= 0 && index < terminalState.cells.length) {
                    terminalState.cells[index] = cloneCell(cell);
                  }
                });
              }
            }
          } finally {
            suppressHistory = false;
          }
          dirty = new Set();
          dirtyAll = true;
          cursorOverlayIndex = -1;
          scheduleRender();
          updateStatus();
        }
      });

      function mmioBase() {
        return (ctx.engine?.memoryMap?.mmioBase ?? ctx.defaultMemoryMap?.mmioBase ?? 0xffff0000) >>> 0;
      }

      function addresses() {
        const base = mmioBase();
        return {
          RECEIVER_CONTROL: base >>> 0,
          RECEIVER_DATA: (base + 4) >>> 0,
          TRANSMITTER_CONTROL: (base + 8) >>> 0,
          TRANSMITTER_DATA: (base + 12) >>> 0
        };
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

      function withoutDeviceObservers(callback) {
        const previous = suppressDeviceObservers;
        suppressDeviceObservers = true;
        try {
          return callback();
        } finally {
          suppressDeviceObservers = previous;
        }
      }

      function captureMmioState() {
        const { RECEIVER_CONTROL, RECEIVER_DATA, TRANSMITTER_CONTROL, TRANSMITTER_DATA } = addresses();
        return withoutDeviceObservers(() => ({
          receiverControl: readByteSafe(RECEIVER_CONTROL),
          receiverData: readByteSafe(RECEIVER_DATA),
          transmitterControl: readByteSafe(TRANSMITTER_CONTROL),
          transmitterData: readByteSafe(TRANSMITTER_DATA)
        }));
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

      function getSnapshotStep(snapshot = null) {
        if (snapshot && Number.isFinite(snapshot.steps)) return snapshot.steps | 0;
        return Number.isFinite(ctx.engine?.steps) ? (ctx.engine.steps | 0) : 0;
      }

      function cloneCell(cell) {
        return {
          ch: String(cell?.ch || " "),
          fg: (cell?.fg | 0) || 0,
          bg: (cell?.bg | 0) || 0,
          bold: !!cell?.bold,
          dim: !!cell?.dim,
          inverse: !!cell?.inverse
        };
      }

      function cloneTerminalState(state) {
        if (!state) return null;
        return {
          rows: state.rows | 0,
          columns: state.columns | 0,
          cursorRow: state.cursorRow | 0,
          cursorCol: state.cursorCol | 0,
          savedRow: state.savedRow | 0,
          savedCol: state.savedCol | 0,
          cells: Array.isArray(state.cells) ? state.cells.map((cell) => cloneCell(cell)) : [],
          currentFg: state.currentFg | 0,
          currentBg: state.currentBg | 0,
          currentBold: !!state.currentBold,
          currentDim: !!state.currentDim,
          currentInverse: !!state.currentInverse,
          wrapPending: !!state.wrapPending,
          cursorVisible: state.cursorVisible !== false,
          parserState: ["normal", "esc", "charset", "csi", "csi-discard"].includes(state.parserState)
            ? state.parserState
            : "normal",
          csiBuffer: String(state.csiBuffer || "").slice(0, MAX_CSI_SEQUENCE_BYTES),
          charsetMode: String(state.charsetMode || "ascii"),
          mouseTrackingMode: state.mouseTrackingMode | 0,
          mouseSgrMode: !!state.mouseSgrMode
        };
      }

      function captureTerminalScalars() {
        if (!terminalState) return null;
        return {
          rows: terminalState.rows | 0,
          columns: terminalState.columns | 0,
          cursorRow: terminalState.cursorRow | 0,
          cursorCol: terminalState.cursorCol | 0,
          savedRow: terminalState.savedRow | 0,
          savedCol: terminalState.savedCol | 0,
          currentFg: terminalState.currentFg | 0,
          currentBg: terminalState.currentBg | 0,
          currentBold: !!terminalState.currentBold,
          currentDim: !!terminalState.currentDim,
          currentInverse: !!terminalState.currentInverse,
          wrapPending: !!terminalState.wrapPending,
          cursorVisible: terminalState.cursorVisible !== false,
          parserState: ["normal", "esc", "charset", "csi", "csi-discard"].includes(terminalState.parserState)
            ? terminalState.parserState
            : "normal",
          csiBuffer: String(terminalState.csiBuffer || "").slice(0, MAX_CSI_SEQUENCE_BYTES),
          charsetMode: String(terminalState.charsetMode || "ascii"),
          mouseTrackingMode: terminalState.mouseTrackingMode | 0,
          mouseSgrMode: !!terminalState.mouseSgrMode
        };
      }

      function ensureHistoryDelta(step = activeHistoryStep ?? getSnapshotStep()) {
        if (suppressHistory) return null;
        return history.ensure(step, () => ({
          inputQueue: inputQueue.capture(),
          savedCursor: {
            row: savedCursor?.row | 0,
            col: savedCursor?.col | 0
          },
          terminalState: captureTerminalScalars(),
          cells: new Map(),
          fullTerminalState: null,
          observerReadCount: observerReadCount | 0,
          observerWriteCount: observerWriteCount | 0,
          snapshotReadCount: snapshotReadCount | 0,
          snapshotWriteCount: snapshotWriteCount | 0,
          polledTxCount: polledTxCount | 0,
          // These reads are bookkeeping, not guest MMIO reads. Suppressing the
          // observer prevents history creation from recursively creating itself.
          mmio: captureMmioState()
        }));
      }

      function withHistoryStep(step, callback) {
        const previousStep = activeHistoryStep;
        activeHistoryStep = Math.max(0, Number(step) | 0);
        try {
          return callback();
        } finally {
          activeHistoryStep = previousStep;
        }
      }

      function recordCellBefore(index) {
        const delta = ensureHistoryDelta();
        if (!delta || delta.fullTerminalState || !(delta.cells instanceof Map)) return;
        const normalizedIndex = index | 0;
        if (delta.cells.has(normalizedIndex)) return;
        const cell = terminalState?.cells?.[normalizedIndex];
        if (cell) delta.cells.set(normalizedIndex, cloneCell(cell));
      }

      function recordFullTerminalBefore() {
        const delta = ensureHistoryDelta();
        if (!delta || delta.fullTerminalState) return;
        delta.fullTerminalState = cloneTerminalState(terminalState);
        delta.cells = new Map();
      }

      function resetTerminalState() {
        if (terminalState && !suppressHistory) recordFullTerminalBefore();
        mouseMotionCoalescer.reset();
        activeMousePointers.clear();
        const cellCount = TERMINAL_GEOMETRY.columns * TERMINAL_GEOMETRY.rows;
        terminalState = {
          rows: TERMINAL_GEOMETRY.rows,
          columns: TERMINAL_GEOMETRY.columns,
          cursorRow: 0,
          cursorCol: 0,
          savedRow: 0,
          savedCol: 0,
          cells: Array.from({ length: cellCount }, () => createCell()),
          currentFg: 7,
          currentBg: 0,
          currentBold: false,
          currentDim: false,
          currentInverse: false,
          wrapPending: false,
          cursorVisible: true,
          parserState: "normal",
          csiBuffer: "",
          charsetMode: "ascii",
          mouseTrackingMode: 0,
          mouseSgrMode: false
        };
        savedCursor = { row: 0, col: 0 };
        dirtyAll = true;
        scheduleRender();
      }

      function idx(row, col) {
        return row * terminalState.columns + col;
      }

      function markCellDirty(row, col) {
        if (!terminalState) return;
        if (row < 0 || row >= terminalState.rows || col < 0 || col >= terminalState.columns) return;
        dirty.add(idx(row, col));
      }

      function writeCell(row, col, ch, attrs = null) {
        if (!terminalState) return;
        if (row < 0 || row >= terminalState.rows || col < 0 || col >= terminalState.columns) return;
        const cellIndex = idx(row, col);
        recordCellBefore(cellIndex);
        const cell = terminalState.cells[cellIndex];
        const next = attrs || {
          fg: terminalState.currentFg,
          bg: terminalState.currentBg,
          bold: terminalState.currentBold,
          dim: terminalState.currentDim,
          inverse: terminalState.currentInverse
        };
        cell.ch = ch;
        cell.fg = next.fg;
        cell.bg = next.bg;
        cell.bold = !!next.bold;
        cell.dim = !!next.dim;
        cell.inverse = !!next.inverse;
        markCellDirty(row, col);
      }

      function scrollUp() {
        if (!terminalState) return;
        for (let row = 1; row < terminalState.rows; row += 1) {
          for (let col = 0; col < terminalState.columns; col += 1) {
            const targetIndex = idx(row - 1, col);
            recordCellBefore(targetIndex);
            const target = terminalState.cells[targetIndex];
            const source = terminalState.cells[idx(row, col)];
            target.ch = source.ch;
            target.fg = source.fg;
            target.bg = source.bg;
            target.bold = source.bold;
            target.dim = source.dim;
            target.inverse = source.inverse;
          }
        }
        for (let col = 0; col < terminalState.columns; col += 1) {
          const cellIndex = idx(terminalState.rows - 1, col);
          recordCellBefore(cellIndex);
          const cell = terminalState.cells[cellIndex];
          cell.ch = " ";
          cell.fg = terminalState.currentFg;
          cell.bg = terminalState.currentBg;
          cell.bold = false;
          cell.dim = false;
          cell.inverse = false;
        }
        dirtyAll = true;
        scheduleRender();
      }

      function lineFeed() {
        if (!terminalState) return;
        terminalState.wrapPending = false;
        terminalState.cursorRow += 1;
        if (terminalState.cursorRow >= terminalState.rows) {
          terminalState.cursorRow = terminalState.rows - 1;
          scrollUp();
        }
      }

      function carriageReturn() {
        if (!terminalState) return;
        terminalState.wrapPending = false;
        terminalState.cursorCol = 0;
      }

      function backspaceDestructive() {
        if (!terminalState) return;
        terminalState.wrapPending = false;
        if (terminalState.cursorCol > 0) {
          terminalState.cursorCol -= 1;
        } else if (terminalState.cursorRow > 0) {
          terminalState.cursorRow -= 1;
          let lastNonSpace = -1;
          for (let col = terminalState.columns - 1; col >= 0; col -= 1) {
            const cell = terminalState.cells[idx(terminalState.cursorRow, col)];
            if (cell && cell.ch !== " ") {
              lastNonSpace = col;
              break;
            }
          }
          terminalState.cursorCol = lastNonSpace >= 0 ? lastNonSpace : 0;
        }
        writeCell(terminalState.cursorRow, terminalState.cursorCol, " ", {
          fg: terminalState.currentFg,
          bg: terminalState.currentBg,
          bold: terminalState.currentBold,
          dim: terminalState.currentDim,
          inverse: terminalState.currentInverse
        });
      }

      function putGlyph(glyph) {
        if (!terminalState) return;
        if (terminalState.wrapPending) {
          terminalState.wrapPending = false;
          terminalState.cursorCol = 0;
          lineFeed();
        }
        writeCell(terminalState.cursorRow, terminalState.cursorCol, glyph);
        if (terminalState.cursorCol >= terminalState.columns - 1) terminalState.wrapPending = true;
        else terminalState.cursorCol += 1;
      }

      function clearLine(mode = 0) {
        if (!terminalState) return;
        terminalState.wrapPending = false;
        let start = 0;
        let end = terminalState.columns - 1;
        if (mode === 0) start = terminalState.cursorCol;
        if (mode === 1) end = terminalState.cursorCol;
        for (let col = start; col <= end; col += 1) {
          writeCell(terminalState.cursorRow, col, " ", {
            fg: terminalState.currentFg,
            bg: terminalState.currentBg,
            bold: false,
            dim: false,
            inverse: false
          });
        }
      }

      function clearScreen(mode = 0) {
        if (!terminalState) return;
        terminalState.wrapPending = false;
        if (mode === 2) {
          for (let row = 0; row < terminalState.rows; row += 1) {
            for (let col = 0; col < terminalState.columns; col += 1) {
              writeCell(row, col, " ", {
                fg: terminalState.currentFg,
                bg: terminalState.currentBg,
                bold: false,
                dim: false,
                inverse: false
              });
            }
          }
          return;
        }
        if (mode === 1) {
          for (let row = 0; row <= terminalState.cursorRow; row += 1) {
            const maxCol = row === terminalState.cursorRow ? terminalState.cursorCol : terminalState.columns - 1;
            for (let col = 0; col <= maxCol; col += 1) {
              writeCell(row, col, " ", {
                fg: terminalState.currentFg,
                bg: terminalState.currentBg,
                bold: false,
                dim: false,
                inverse: false
              });
            }
          }
          return;
        }
        for (let row = terminalState.cursorRow; row < terminalState.rows; row += 1) {
          const startCol = row === terminalState.cursorRow ? terminalState.cursorCol : 0;
          for (let col = startCol; col < terminalState.columns; col += 1) {
            writeCell(row, col, " ", {
              fg: terminalState.currentFg,
              bg: terminalState.currentBg,
              bold: false,
              dim: false,
              inverse: false
            });
          }
        }
      }

      function clampCursor() {
        terminalState.wrapPending = false;
        terminalState.cursorRow = Math.max(0, Math.min(terminalState.rows - 1, terminalState.cursorRow | 0));
        terminalState.cursorCol = Math.max(0, Math.min(terminalState.columns - 1, terminalState.cursorCol | 0));
      }

      function applySgr(params) {
        const values = params.length ? params : [0];
        values.forEach((raw) => {
          const value = Number.parseInt(raw, 10);
          const code = Number.isFinite(value) ? value : 0;
          if (code === 0) {
            terminalState.currentFg = 7;
            terminalState.currentBg = 0;
            terminalState.currentBold = false;
            terminalState.currentDim = false;
            terminalState.currentInverse = false;
            return;
          }
          if (code === 1) {
            terminalState.currentBold = true;
            return;
          }
          if (code === 2) {
            terminalState.currentDim = true;
            return;
          }
          if (code === 22) {
            terminalState.currentBold = false;
            terminalState.currentDim = false;
            return;
          }
          if (code === 7) {
            terminalState.currentInverse = true;
            return;
          }
          if (code === 27) {
            terminalState.currentInverse = false;
            return;
          }
          if (code >= 30 && code <= 37) {
            terminalState.currentFg = code - 30;
            return;
          }
          if (code >= 40 && code <= 47) {
            terminalState.currentBg = code - 40;
            return;
          }
          if (code >= 90 && code <= 97) {
            terminalState.currentFg = (code - 90) + 8;
            return;
          }
          if (code >= 100 && code <= 107) {
            terminalState.currentBg = (code - 100) + 8;
          }
        });
      }

      function handleCsi(finalChar, buffer) {
        if (!terminalState) return;
        const raw = String(buffer || "");
        const privateMode = raw.startsWith("?");
        const normalized = privateMode ? raw.slice(1) : raw;
        const params = normalized.length ? normalized.split(";") : [];
        const num = (index, fallback) => {
          const value = Number.parseInt(params[index] ?? "", 10);
          return Number.isFinite(value) && value !== 0 ? value : fallback;
        };

        switch (finalChar) {
          case "A":
            terminalState.cursorRow -= num(0, 1);
            clampCursor();
            break;
          case "B":
            terminalState.cursorRow += num(0, 1);
            clampCursor();
            break;
          case "C":
            terminalState.cursorCol += num(0, 1);
            clampCursor();
            break;
          case "D":
            terminalState.cursorCol -= num(0, 1);
            clampCursor();
            break;
          case "G":
            terminalState.cursorCol = num(0, 1) - 1;
            clampCursor();
            break;
          case "H":
          case "f":
            terminalState.cursorRow = num(0, 1) - 1;
            terminalState.cursorCol = num(1, 1) - 1;
            clampCursor();
            break;
          case "J":
            clearScreen(Number.parseInt(params[0] ?? "0", 10) || 0);
            break;
          case "K":
            clearLine(Number.parseInt(params[0] ?? "0", 10) || 0);
            break;
          case "m":
            applySgr(params);
            break;
          case "s":
            terminalState.savedRow = terminalState.cursorRow;
            terminalState.savedCol = terminalState.cursorCol;
            break;
          case "u":
            terminalState.cursorRow = terminalState.savedRow | 0;
            terminalState.cursorCol = terminalState.savedCol | 0;
            clampCursor();
            break;
          case "h":
          case "l":
            if (privateMode) {
              const enabled = finalChar === "h";
              params.forEach((parameter) => {
                if (parameter === "25") {
                  terminalState.cursorVisible = enabled;
                } else if (parameter === "1000" || parameter === "1002" || parameter === "1003") {
                  terminalState.mouseTrackingMode = enabled ? Number.parseInt(parameter, 10) : 0;
                  mouseMotionCoalescer.reset();
                  activeMousePointers.clear();
                } else if (parameter === "1006") {
                  terminalState.mouseSgrMode = enabled;
                  mouseMotionCoalescer.reset();
                  activeMousePointers.clear();
                }
              });
            }
            break;
          default:
            break;
        }
        scheduleRender();
      }

      function mapByteToGlyph(byteValue) {
        const byte = byteValue & 0xff;
        if (terminalState.charsetMode === "dec") {
          const glyph = DEC_SPECIAL_GRAPHICS[String.fromCharCode(byte)];
          if (glyph) return glyph;
        }
        if (encodingSelect.value === "cp437" && Object.prototype.hasOwnProperty.call(CP437_BOX_DRAWING, byte)) {
          return CP437_BOX_DRAWING[byte];
        }
        if (byte >= 32 && byte <= 126) return String.fromCharCode(byte);
        if (byte >= 160) return String.fromCharCode(byte);
        return " ";
      }

      function processTerminalByte(byteValue) {
        if (!terminalState) return;
        ensureHistoryDelta();
        const byte = byteValue & 0xff;

        if (terminalState.parserState === "esc") {
          if (byte === 91) {
            terminalState.parserState = "csi";
            terminalState.csiBuffer = "";
            return;
          }
          if (byte === 40) {
            terminalState.parserState = "charset";
            return;
          }
          if (byte === 99) {
            resetTerminalState();
            return;
          }
          if (byte === 55) {
            terminalState.savedRow = terminalState.cursorRow;
            terminalState.savedCol = terminalState.cursorCol;
          } else if (byte === 56) {
            terminalState.cursorRow = terminalState.savedRow | 0;
            terminalState.cursorCol = terminalState.savedCol | 0;
            clampCursor();
          }
          terminalState.parserState = "normal";
          scheduleRender();
          return;
        }

        if (terminalState.parserState === "charset") {
          terminalState.charsetMode = byte === 48 ? "dec" : "ascii";
          terminalState.parserState = "normal";
          return;
        }

        if (terminalState.parserState === "csi-discard") {
          if (byte === 27) terminalState.parserState = "esc";
          else if (byte >= 0x40 && byte <= 0x7e) terminalState.parserState = "normal";
          terminalState.csiBuffer = "";
          return;
        }

        if (terminalState.parserState === "csi") {
          if (byte === 27) {
            terminalState.parserState = "esc";
            terminalState.csiBuffer = "";
            return;
          }
          if (byte >= 0x40 && byte <= 0x7e) {
            handleCsi(String.fromCharCode(byte), terminalState.csiBuffer);
            terminalState.parserState = "normal";
            terminalState.csiBuffer = "";
            return;
          }
          if (terminalState.csiBuffer.length >= MAX_CSI_SEQUENCE_BYTES) {
            terminalState.parserState = "csi-discard";
            terminalState.csiBuffer = "";
            return;
          }
          terminalState.csiBuffer += String.fromCharCode(byte);
          return;
        }

        if (byte === 27) {
          terminalState.parserState = "esc";
          return;
        }
        if (byte === 13) {
          carriageReturn();
          scheduleRender();
          return;
        }
        if (byte === 10) {
          if (crlfTranslationEnabled) carriageReturn();
          lineFeed();
          scheduleRender();
          return;
        }
        if (byte === 8) {
          backspaceDestructive();
          scheduleRender();
          return;
        }
        if (byte === 9) {
          terminalState.wrapPending = false;
          const nextTab = Math.min(terminalState.columns - 1, ((Math.floor(terminalState.cursorCol / 8) + 1) * 8));
          terminalState.cursorCol = nextTab;
          scheduleRender();
          return;
        }
        if (byte === 12) {
          clearScreen(2);
          scheduleRender();
          return;
        }
        if (byte < 32) return;

        putGlyph(mapByteToGlyph(byte));
        scheduleRender();
      }

      function updateMetrics() {
        fontSize = Number.parseInt(fontSizeSelect.value, 10) || DEFAULT_FONT_SIZE;
        cellWidth = Math.max(8, Math.round(fontSize * 0.62));
        cellHeight = Math.max(14, Math.round(fontSize * 1.35));
        baseline = Math.round(cellHeight * 0.78);
        canvas.width = terminalState.columns * cellWidth;
        canvas.height = terminalState.rows * cellHeight;
        canvas.style.width = `${canvas.width}px`;
        canvas.style.height = `${canvas.height}px`;
        gfx.font = `${fontSize}px "Cascadia Mono", Consolas, "Courier New", monospace`;
        gfx.textBaseline = "alphabetic";
        gfx.textAlign = "left";
        dirtyAll = true;
        scheduleRender();
        displayFit.request();
      }

      function effectiveCellColors(cell) {
        let fg = cell.bold && cell.fg < 8 ? cell.fg + 8 : cell.fg;
        let bg = cell.bg;
        if (cell.inverse) {
          const tmp = fg;
          fg = bg;
          bg = tmp;
        }
        return {
          fg: ANSI_PALETTE[fg] || DEFAULT_COLORS.fg,
          bg: ANSI_PALETTE[bg] || DEFAULT_COLORS.bg
        };
      }

      function drawCell(index) {
        const row = Math.floor(index / terminalState.columns);
        const col = index % terminalState.columns;
        const cell = terminalState.cells[index];
        const { fg, bg } = effectiveCellColors(cell);
        const x = col * cellWidth;
        const y = row * cellHeight;
        gfx.fillStyle = bg;
        gfx.fillRect(x, y, cellWidth, cellHeight);
        if (cell.ch && cell.ch !== " ") {
          gfx.fillStyle = fg;
          gfx.globalAlpha = cell.dim ? 0.55 : 1;
          gfx.fillText(cell.ch, x + 1, y + baseline);
          gfx.globalAlpha = 1;
        }
      }

      function drawCursor() {
        if (!focusVisible || !connected || !terminalState || terminalState.cursorVisible === false) return;
        cursorOverlayIndex = idx(terminalState.cursorRow, terminalState.cursorCol);
        const x = terminalState.cursorCol * cellWidth;
        const y = terminalState.cursorRow * cellHeight;
        gfx.fillStyle = "rgba(255,255,255,0.24)";
        gfx.fillRect(x, y + cellHeight - 3, cellWidth, 2);
      }

      function renderNow() {
        renderFrame = null;
        if (!terminalState) return;
        if (cursorOverlayIndex >= 0 && cursorOverlayIndex < terminalState.cells.length) {
          drawCell(cursorOverlayIndex);
          cursorOverlayIndex = -1;
        }
        if (dirtyAll) {
          gfx.fillStyle = DEFAULT_COLORS.bg;
          gfx.fillRect(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < terminalState.cells.length; i += 1) drawCell(i);
          dirtyAll = false;
          dirty.clear();
          drawCursor();
          return;
        }
        if (!dirty.size) {
          drawCursor();
          return;
        }
        const cells = [...dirty.values()];
        dirty.clear();
        cells.forEach((index) => drawCell(index));
        drawCursor();
      }

      function scheduleRender() {
        if (renderFrame !== null) return;
        renderFrame = window.requestAnimationFrame(renderNow);
      }

      function appendInputBytes(bytes) {
        if (!bytes?.length) return;
        if (connected && ctx.engine?.system?.isSystemDevicesActive?.() && typeof ctx.engine.injectSystemUartRx === "function") {
          ctx.engine.injectSystemUartRx(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
          scheduleStatusUpdate();
          return;
        }
        if (workerRxSink) {
          try {
            workerRxSink(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
            return;
          } catch {
            // Fall through to local MMIO queue if worker sink fails.
          }
        }
        const accepted = Math.min(bytes.length, Math.max(0, MAX_INPUT_QUEUE_BYTES - inputQueue.length));
        if (accepted) ensureHistoryDelta(getSnapshotStep());
        const discarded = inputQueue.enqueue(bytes);
        if (discarded && !inputOverflow) {
          inputOverflow = true;
          ctx.messagesPane.postMars(`${t("[warning] TTY input queue limit reached; excess input was discarded.")}\n`);
        }
        feedReceiverFromQueue();
        scheduleStatusUpdate();
      }

      function queueInputBytes(bytes) {
        // A non-motion event is an ordering barrier. Flush the newest pending
        // position before it, even when older bytes are still queued.
        mouseMotionCoalescer.flush(true);
        mouseMotionCoalescer.clearDedupe();
        appendInputBytes(bytes);
      }

      function echoInputBytes(bytes) {
        if (!localEchoEnabled) return;
        bytes.forEach((value) => processTerminalByte(value & 0xff));
      }

      function feedReceiverFromQueue() {
        if (!connected) return;
        if (ctx.engine?.system?.isSystemDevicesActive?.() && typeof ctx.engine.injectSystemUartRx === "function") {
          if (!inputQueue.length) mouseMotionCoalescer.flush(false);
          if (!inputQueue.length) return;
          const pending = [];
          while (inputQueue.length > 0) pending.push(inputQueue.dequeue() & 0xff);
          ctx.engine.injectSystemUartRx(pending);
          return;
        }
        if (!inputQueue.length) mouseMotionCoalescer.flush(false);
        if (!inputQueue.length) return;
        const { RECEIVER_CONTROL, RECEIVER_DATA } = addresses();
        if (isReadyBitSet(RECEIVER_CONTROL)) return;
        ensureHistoryDelta();
        const byte = inputQueue.dequeue() | 0;
        withoutDeviceObservers(() => {
          writeByteSafe(RECEIVER_DATA, byte & 0xff);
          writeByteSafe(RECEIVER_CONTROL, readyBitSet(RECEIVER_CONTROL));
        });
        if ((readByteSafe(RECEIVER_CONTROL) & 0x2) !== 0
          && typeof ctx.engine?.requestExternalInterrupt === "function") {
          const cause = (globalThis.WebMarsExternalInterrupts?.keyboard ?? 0x40) | 0;
          ctx.engine.requestExternalInterrupt(cause);
        }
      }

      function syncDeviceRegisters() {
        if (!connected) return false;
        if (ctx.engine?.system?.isSystemDevicesActive?.()) {
          // System Mode uses UART 16550 at +0x200; never poll/clobber legacy +0x00..+0x0c.
          feedReceiverFromQueue();
          return false;
        }
        let changed = false;
        const { TRANSMITTER_CONTROL, TRANSMITTER_DATA, RECEIVER_CONTROL } = addresses();
        if (!isReadyBitSet(TRANSMITTER_CONTROL)) {
          writeByteSafe(TRANSMITTER_CONTROL, readyBitSet(TRANSMITTER_CONTROL));
          changed = true;
        }
        if (observerWriteCount === 0) {
          const txByte = readByteSafe(TRANSMITTER_DATA);
          if (txByte !== 0) {
            ensureHistoryDelta(getSnapshotStep());
            polledTxCount += 1;
            processTerminalByte(txByte);
            withoutDeviceObservers(() => {
              writeByteSafe(TRANSMITTER_DATA, 0);
              writeByteSafe(TRANSMITTER_CONTROL, readyBitSet(TRANSMITTER_CONTROL));
            });
            changed = true;
          }
        }
        if ((inputQueue.length > 0 || mouseMotionCoalescer.pendingByteCount() > 0)
          && !isReadyBitSet(RECEIVER_CONTROL)) {
          feedReceiverFromQueue();
          changed = true;
        }
        return changed;
      }

      function stopSyncTimer() {
        if (syncTimer == null) return;
        window.clearInterval(syncTimer);
        syncTimer = null;
      }

      function startSyncTimer() {
        stopSyncTimer();
        syncTimer = window.setInterval(() => {
          if (syncDeviceRegisters()) scheduleStatusUpdate();
        }, 16);
      }

      let attachedMmioBase = null;

      function detachSystemUartBridge() {
        try {
          ctx.engine?.attachSystemUart?.(null);
        } catch {
          // Ignore UART detach failures.
        }
      }

      function attachSystemUartBridge() {
        if (!connected || typeof ctx.engine?.attachSystemUart !== "function") return;
        ctx.engine.attachSystemUart({
          onTxByte(byte) {
            if (!connected) return;
            processTerminalByte(byte & 0xff);
            scheduleRender();
            scheduleStatusUpdate();
          }
        });
      }

      function detachMmioObserver() {
        detachSystemUartBridge();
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
        attachSystemUartBridge();
        if (!ctx.engine || typeof ctx.engine.registerMemoryObserver !== "function") return;
        const { RECEIVER_DATA, RECEIVER_CONTROL, TRANSMITTER_DATA, TRANSMITTER_CONTROL } = addresses();
        attachedMmioBase = RECEIVER_DATA >>> 0;
        detachMemoryObserver = ctx.engine.registerMemoryObserver({
          start: RECEIVER_DATA,
          end: TRANSMITTER_DATA,
          onRead(detail) {
            if (!connected || suppressHistory || suppressDeviceObservers) return;
            if ((detail?.address >>> 0) !== (RECEIVER_DATA >>> 0)) return;
            withHistoryStep((detail?.steps | 0) + 1, () => {
              ensureHistoryDelta();
              observerReadCount += 1;
              withoutDeviceObservers(() => {
                writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
                writeByteSafe(RECEIVER_DATA, 0);
              });
              feedReceiverFromQueue();
              scheduleStatusUpdate();
            });
          },
          onWrite(detail) {
            if (!connected || suppressHistory || suppressDeviceObservers) return;
            if ((detail?.address >>> 0) !== (TRANSMITTER_DATA >>> 0)) return;
            withHistoryStep((detail?.steps | 0) + 1, () => {
              ensureHistoryDelta();
              observerWriteCount += 1;
              if (!isReadyBitSet(TRANSMITTER_CONTROL)) return;
              withoutDeviceObservers(() => {
                writeByteSafe(TRANSMITTER_CONTROL, readyBitCleared(TRANSMITTER_CONTROL));
              });
              processTerminalByte(detail?.value | 0);
              withoutDeviceObservers(() => {
                writeByteSafe(TRANSMITTER_DATA, 0);
                writeByteSafe(TRANSMITTER_CONTROL, readyBitSet(TRANSMITTER_CONTROL));
              });
              if ((readByteSafe(TRANSMITTER_CONTROL) & 0x2) !== 0
                && typeof ctx.engine?.requestExternalInterrupt === "function") {
                const cause = (globalThis.WebMarsExternalInterrupts?.display ?? 0x80) | 0;
                ctx.engine.requestExternalInterrupt(cause);
              }
              scheduleStatusUpdate();
            });
          }
        });
      }

      function updateConnectButtonLabel() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      function updateSettingsVisibility() {
        root.classList.toggle("tty-ansi-settings-collapsed", settingsCollapsed);
        if (settingsToggle instanceof HTMLButtonElement) {
          settingsToggle.textContent = settingsCollapsed ? t("Show settings") : t("Hide settings");
          settingsToggle.setAttribute("aria-expanded", settingsCollapsed ? "false" : "true");
        }
        displayFit.request();
      }

      function updateStatus() {
        if (!statusNode || !terminalState) return;
        if (statusFrame !== null) {
          window.cancelAnimationFrame(statusFrame);
          statusFrame = null;
        }
        const { RECEIVER_DATA, TRANSMITTER_DATA } = addresses();
        const items = [
          [t("Cursor"), `${terminalState.cursorCol + 1}, ${terminalState.cursorRow + 1}`],
          [t("Input queue"), `${inputQueue.length + mouseMotionCoalescer.pendingByteCount()}${inputOverflow ? " (limit reached)" : ""}`],
          [t("Local echo"), localEchoEnabled ? t("on") : t("off")],
          [t("CRLF"), crlfTranslationEnabled ? t("on") : t("off")],
          [t("RX"), toHex32(RECEIVER_DATA)],
          [t("TX"), toHex32(TRANSMITTER_DATA)]
        ];
        const nextHtml = items.map(([label, value]) => `
          <div class="tty-ansi-status-item">
            <span class="tty-ansi-status-label">${escapeHtml(label)}</span>
            <span class="tty-ansi-status-value">${escapeHtml(value)}</span>
          </div>
        `).join("");
        if (nextHtml === lastStatusHtml) return;
        lastStatusHtml = nextHtml;
        statusNode.innerHTML = nextHtml;
      }

      function scheduleStatusUpdate() {
        if (statusFrame !== null) return;
        statusFrame = window.requestAnimationFrame(() => {
          statusFrame = null;
          updateStatus();
        });
      }

      function refreshUiText() {
        shell.refreshTranslations?.();
        if (hintNode) {
          hintNode.textContent = t("Click the terminal to type.");
        }
        if (baseNode) baseNode.value = toHex32(mmioBase());
        if (localEchoToggle) localEchoToggle.checked = localEchoEnabled;
        if (crlfToggle) crlfToggle.checked = crlfTranslationEnabled;
        if (fitWindowToggle instanceof HTMLInputElement) fitWindowToggle.checked = displayFit.isEnabled();
        updateSettingsVisibility();
        updateConnectButtonLabel();
        updateStatus();
      }

      function resetDevice() {
        history.clear(getSnapshotStep());
        suppressHistory = true;
        inputQueue.clear();
        inputOverflow = false;
        observerReadCount = 0;
        observerWriteCount = 0;
        snapshotReadCount = 0;
        snapshotWriteCount = 0;
        polledTxCount = 0;
        if (terminalState) {
          terminalState.currentFg = 7;
          terminalState.currentBg = 0;
          terminalState.currentBold = false;
          terminalState.currentDim = false;
          terminalState.currentInverse = false;
          terminalState.wrapPending = false;
          terminalState.cursorVisible = true;
          terminalState.parserState = "normal";
          terminalState.csiBuffer = "";
          terminalState.charsetMode = "ascii";
          terminalState.mouseTrackingMode = 0;
          terminalState.mouseSgrMode = false;
        }
        resetTerminalState();
        suppressHistory = false;
        const { TRANSMITTER_CONTROL, TRANSMITTER_DATA, RECEIVER_CONTROL, RECEIVER_DATA } = addresses();
        writeByteSafe(TRANSMITTER_DATA, 0);
        writeByteSafe(RECEIVER_DATA, 0);
        writeByteSafe(TRANSMITTER_CONTROL, readyBitSet(TRANSMITTER_CONTROL));
        writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
        updateStatus();
      }

      function handleKeydown(event) {
        if (!connected) return;
        if (event.isComposing) return;
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const bytes = [event.key.charCodeAt(0) & 0xff];
          queueInputBytes(bytes);
          echoInputBytes(bytes);
          event.preventDefault();
          return;
        }
        // Ctrl plus a letter is the classic control byte, so full screen
        // programs running on the guest can bind ^S, ^Q, ^X and friends.
        if (event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
          const letter = event.key.toUpperCase().charCodeAt(0);
          if (letter >= 64 && letter <= 95) {
            queueInputBytes([letter & 0x1f]);
            event.preventDefault();
            return;
          }
        }
        if (event.key === "Enter") {
          const bytes = crlfTranslationEnabled ? [13, 10] : [13];
          queueInputBytes(bytes);
          echoInputBytes(bytes);
          event.preventDefault();
          return;
        }
        if (event.key === "Backspace") {
          const bytes = [8];
          queueInputBytes(bytes);
          echoInputBytes(bytes);
          event.preventDefault();
          return;
        }
        if (event.key === "Tab") {
          const bytes = [9];
          queueInputBytes(bytes);
          echoInputBytes(bytes);
          event.preventDefault();
          return;
        }
        if (event.key === "Escape") {
          queueInputBytes([27]);
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowUp") {
          queueInputBytes([27, 91, 65]);
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowDown") {
          queueInputBytes([27, 91, 66]);
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowRight") {
          queueInputBytes([27, 91, 67]);
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowLeft") {
          queueInputBytes([27, 91, 68]);
          event.preventDefault();
        }
      }

      function queueKeyboardText(value) {
        if (!connected) return;
        const text = String(value || "");
        if (!text) return;
        mouseMotionCoalescer.flush(true);
        mouseMotionCoalescer.clearDedupe();
        const capacity = Math.max(0, MAX_INPUT_QUEUE_BYTES - inputQueue.length);
        const { bytes, truncated } = encodeTerminalInput(text, crlfTranslationEnabled, capacity);
        if (truncated && !inputOverflow) {
          inputOverflow = true;
          ctx.messagesPane.postMars(`${t("[warning] TTY input queue limit reached; excess input was discarded.")}\n`);
          scheduleStatusUpdate();
        }
        if (!bytes.length) return;
        queueInputBytes(bytes);
        echoInputBytes(bytes);
      }

      function focusTerminalInput() {
        if (!connected || !(keyboardInput instanceof HTMLElement)) {
          canvas.focus();
          return;
        }
        keyboardInput.value = "";
        keyboardInput.focus({ preventScroll: true });
      }

      let keyboardCompositionActive = false;
      canvas.addEventListener("keydown", handleKeydown);
      keyboardInput?.addEventListener("keydown", handleKeydown);
      keyboardInput?.addEventListener("beforeinput", (event) => {
        if (!connected || event.inputType !== "deleteContentBackward") return;
        if (keyboardInput.value) return;
        queueInputBytes([8]);
        echoInputBytes([8]);
        event.preventDefault();
      });
      keyboardInput?.addEventListener("compositionstart", () => {
        keyboardCompositionActive = true;
      });
      keyboardInput?.addEventListener("compositionend", (event) => {
        keyboardCompositionActive = false;
        const value = keyboardInput.value || event.data || "";
        keyboardInput.value = "";
        queueKeyboardText(value);
      });
      keyboardInput?.addEventListener("input", () => {
        if (keyboardCompositionActive) return;
        const value = keyboardInput.value;
        keyboardInput.value = "";
        queueKeyboardText(value);
      });

      const showTerminalFocus = () => {
        focusVisible = true;
        dirtyAll = true;
        scheduleRender();
      };
      const hideTerminalFocus = () => {
        focusVisible = false;
        dirtyAll = true;
        scheduleRender();
      };
      canvas.addEventListener("focus", showTerminalFocus);
      canvas.addEventListener("blur", hideTerminalFocus);
      keyboardInput?.addEventListener("focus", showTerminalFocus);
      keyboardInput?.addEventListener("blur", hideTerminalFocus);

      function pointerCell(event) {
        const rect = canvas.getBoundingClientRect();
        if (!(rect.width > 0) || !(rect.height > 0)) return null;
        const x = ((event.clientX - rect.left) * canvas.width) / rect.width;
        const y = ((event.clientY - rect.top) * canvas.height) / rect.height;
        return {
          col: Math.max(1, Math.min(terminalState.columns, Math.floor(x / cellWidth) + 1)),
          row: Math.max(1, Math.min(terminalState.rows, Math.floor(y / cellHeight) + 1))
        };
      }

      function mouseButtonCode(event, motion = false, wheelDelta = 0) {
        let code;
        if (wheelDelta !== 0) code = wheelDelta < 0 ? 64 : 65;
        else if (motion) {
          if ((event.buttons & 1) !== 0) code = 32;
          else if ((event.buttons & 4) !== 0) code = 33;
          else if ((event.buttons & 2) !== 0) code = 34;
          else code = 35;
        } else if (event.button === 0) code = 0;
        else if (event.button === 1) code = 1;
        else if (event.button === 2) code = 2;
        else code = 3;
        if (event.shiftKey) code += 4;
        if (event.altKey) code += 8;
        if (event.ctrlKey) code += 16;
        return code;
      }

      function sendMouseEvent(event, kind, wheelDelta = 0, overrides = {}) {
        if (!connected || !terminalState || terminalState.mouseTrackingMode === 0 || !terminalState.mouseSgrMode) return false;
        const cell = overrides.cell || pointerCell(event);
        if (!cell) return false;
        const motion = kind === "move";
        if (motion) {
          if (terminalState.mouseTrackingMode === 1000) return false;
          if (terminalState.mouseTrackingMode === 1002 && event.buttons === 0) return false;
        }
        const code = Number.isFinite(overrides.code)
          ? (overrides.code | 0)
          : mouseButtonCode(event, motion, wheelDelta);
        const suffix = kind === "up" ? "m" : "M";
        const sequence = `\u001b[<${code};${cell.col};${cell.row}${suffix}`;
        const bytes = Array.from(sequence, (character) => character.charCodeAt(0) & 0xff);
        if (motion) {
          mouseMotionCoalescer.enqueue(bytes, `${code};${cell.col};${cell.row}`);
        } else {
          queueInputBytes(bytes);
        }
        return { cell, code };
      }

      function releaseCancelledPointer(event) {
        const active = activeMousePointers.get(event.pointerId);
        if (!active) return false;
        activeMousePointers.delete(event.pointerId);
        return !!sendMouseEvent(event, "up", 0, {
          cell: active.cell,
          code: active.code
        });
      }

      canvas.addEventListener("pointerdown", (event) => {
        const report = sendMouseEvent(event, "down");
        if (report) {
          activeMousePointers.set(event.pointerId, report);
          try {
            canvas.setPointerCapture(event.pointerId);
          } catch {
            // Pointer capture is only an interaction enhancement.
          }
        }
        // Focus after acquiring capture so Firefox doesn't drop the drag.
        if (document.activeElement !== keyboardInput) focusTerminalInput();
        if (connected) event.preventDefault();
      });
      canvas.addEventListener("pointerup", (event) => {
        const active = activeMousePointers.get(event.pointerId);
        const report = sendMouseEvent(event, "up", 0, {
          code: active?.code
        });
        activeMousePointers.delete(event.pointerId);
        try {
          if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        } catch {
          // Ignore release failures when capture was never granted.
        }
        if (report) event.preventDefault();
      });
      canvas.addEventListener("pointermove", (event) => {
        // If a drag lost its mouse-up outside the canvas (buttons === 0),
        // release it cleanly so guest apps never stay stuck dragging.
        if (event.buttons === 0 && activeMousePointers.has(event.pointerId)) {
          releaseCancelledPointer(event);
          return;
        }
        const report = sendMouseEvent(event, "move");
        if (report) {
          const active = activeMousePointers.get(event.pointerId);
          if (active) active.cell = report.cell;
          event.preventDefault();
        }
      });
      canvas.addEventListener("pointercancel", (event) => {
        if (releaseCancelledPointer(event) && event.cancelable) event.preventDefault();
      });
      canvas.addEventListener("lostpointercapture", (event) => {
        releaseCancelledPointer(event);
      });
      canvas.addEventListener("contextmenu", (event) => {
        if (connected && terminalState?.mouseTrackingMode) event.preventDefault();
      });
      canvas.addEventListener("wheel", (event) => {
        if (sendMouseEvent(event, "wheel", event.deltaY)) event.preventDefault();
      }, { passive: false });

      fontSizeSelect.addEventListener("change", updateMetrics);
      encodingSelect.addEventListener("change", () => {
        dirtyAll = true;
        scheduleRender();
      });
      localEchoToggle?.addEventListener("change", () => {
        localEchoEnabled = localEchoToggle.checked === true;
        updateStatus();
      });
      crlfToggle?.addEventListener("change", () => {
        crlfTranslationEnabled = crlfToggle.checked === true;
        updateStatus();
      });
      settingsToggle?.addEventListener("click", () => {
        settingsCollapsed = !settingsCollapsed;
        updateSettingsVisibility();
        dirtyAll = true;
        scheduleRender();
      });
      fitWindowToggle?.addEventListener("change", () => {
        displayFit.setEnabled(fitWindowToggle.checked === true);
      });

      displayFit.setEnabled(true);

      connectButton.addEventListener("click", () => {
        connected = !connected;
        updateConnectButtonLabel();
        if (connected) {
          const { TRANSMITTER_CONTROL, RECEIVER_CONTROL } = addresses();
          writeByteSafe(TRANSMITTER_CONTROL, readyBitSet(TRANSMITTER_CONTROL));
          writeByteSafe(RECEIVER_CONTROL, readyBitCleared(RECEIVER_CONTROL));
          attachMmioObserver();
          startSyncTimer();
          feedReceiverFromQueue();
          history.sync(lastSnapshot);
          focusTerminalInput();
          ctx.messagesPane.postMars(`${t("[tool] TTY ANSI Terminal connected to keyboard/display MMIO {address}.", {
            address: toHex32(mmioBase())
          })}\n`);
        } else {
          mouseMotionCoalescer.reset();
          activeMousePointers.clear();
          detachMmioObserver();
          stopSyncTimer();
          ctx.messagesPane.postMars(`${t("[tool] TTY ANSI Terminal disconnected.")}\n`);
        }
        updateStatus();
      });

      resetButton.addEventListener("click", () => {
        resetDevice();
        focusTerminalInput();
      });

      helpButton.addEventListener("click", () => {
        ctx.messagesPane.postMars(`${t("[tool] TTY ANSI Terminal: writes to transmitter data are rendered as terminal bytes; receiver data is fed from keyboard input. Supported ANSI includes cursor movement, clear screen/line, colors, ESC(0 line drawing, optional local echo, CRLF translation, and destructive backspace Arrow keys send ESC[A-D and Ctrl plus a letter sends the matching control byte.")}\n`);
      });

      closeButton.addEventListener("click", () => {
        mouseMotionCoalescer.reset();
        activeMousePointers.clear();
        detachMmioObserver();
        stopSyncTimer();
        if (statusFrame !== null) {
          window.cancelAnimationFrame(statusFrame);
          statusFrame = null;
        }
        shell.close();
      });
      shell.onResize(() => {
        dirtyAll = true;
        scheduleRender();
      });

      let unsubscribeTtyI18n = null;
      function ensureTtySubscribed() {
        if (!unsubscribeTtyI18n) unsubscribeTtyI18n = subscribeLanguageChange(refreshUiText);
      }
      function releaseTtySubscribed() {
        if (unsubscribeTtyI18n) {
          unsubscribeTtyI18n();
          unsubscribeTtyI18n = null;
        }
      }
      ensureTtySubscribed();
      resetTerminalState();
      updateMetrics();
      if (connected) resetDevice();
      refreshUiText();
      let lastRuntimeRevision = null;

      let workerRxSink = null;
      function attachWorkerBridge(sink) {
        workerRxSink = typeof sink === "function" ? sink : null;
        return () => {
          if (workerRxSink === sink) workerRxSink = null;
        };
      }

      function writeTerminalBytes(bytes) {
        if (!bytes || !bytes.length) return;
        for (let i = 0; i < bytes.length; i += 1) {
          processTerminalByte(bytes[i] & 0xff);
        }
        scheduleRender();
        scheduleStatusUpdate();
      }

      return {
        root: shell.root,
        isConnected: () => connected,
        mmioBase: () => mmioBase() >>> 0,
        writeTerminalBytes,
        attachWorkerBridge,
        open() {
          ensureTtySubscribed();
          shell.open();
          if (connected) {
            attachMmioObserver();
            startSyncTimer();
          }
          canvas.focus();
          dirtyAll = true;
          scheduleRender();
          displayFit.request();
        },
        close() {
          releaseTtySubscribed();
          mouseMotionCoalescer.reset();
          activeMousePointers.clear();
          detachMmioObserver();
          stopSyncTimer();
          if (statusFrame !== null) {
            window.cancelAnimationFrame(statusFrame);
            statusFrame = null;
          }
          shell.close();
        },
        onSnapshot(snapshot) {
          const previous = lastSnapshot;
          lastSnapshot = snapshot;
          if (!connected) {
            updateStatus();
            return;
          }
          if ((addresses().RECEIVER_DATA >>> 0) !== attachedMmioBase) {
            attachMmioObserver();
          }
          const revision = snapshot ? (snapshot.runtimeRevision >>> 0) : null;
          if (lastRuntimeRevision !== null && revision !== null && lastRuntimeRevision !== revision) {
            lastRuntimeRevision = revision;
            mouseMotionCoalescer.reset();
            activeMousePointers.clear();
            observerWriteCount = 0;
            observerReadCount = 0;
            inputQueue.clear();
            resetTerminalState();
            history.clear(getSnapshotStep(snapshot));
            history.sync(snapshot);
            resetDevice();
            dirtyAll = true;
            scheduleRender();
            updateStatus();
            return;
          }
          if (revision !== null) lastRuntimeRevision = revision;
          const nextStep = getSnapshotStep(snapshot);
          const previousStep = getSnapshotStep(previous);
          if (previous == null) {
            history.sync(snapshot);
            syncDeviceRegisters();
            updateStatus();
            return;
          }
          if (nextStep < previousStep) {
            mouseMotionCoalescer.reset();
            activeMousePointers.clear();
            history.rewind(nextStep);
            history.sync(snapshot);
            updateStatus();
            return;
          }
          if (nextStep > previousStep) {
            withHistoryStep(nextStep, syncDeviceRegisters);
            history.sync(snapshot);
            updateStatus();
            return;
          }
          updateStatus();
        },
        onBackstep(event) {
          if (!connected || !event) return;
          mouseMotionCoalescer.reset();
          activeMousePointers.clear();
          history.rewind(event.stepAfter | 0);
          updateStatus();
        }
      };
    }
  });
})();
