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

  const STYLE_ID = "mars-web-tool-digital-lab-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .dlab-tool {
        font: 11px Tahoma, "Segoe UI", sans-serif;
      }

      .dlab-main {
        display: grid;
        grid-template-columns: minmax(180px, 0.9fr) minmax(190px, 1.1fr);
        gap: 8px;
        min-height: 0;
        flex: 1 1 auto;
      }

      .dlab-display-body {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        height: 100%;
      }

      .dlab-digit {
        width: 80px;
        height: 108px;
        border: 1px solid var(--line);
        border-radius: 3px;
        background: var(--surface);
        image-rendering: crisp-edges;
      }

      .dlab-keypad-body {
        display: grid;
        grid-template-columns: repeat(4, minmax(38px, 1fr));
        gap: 5px;
      }

      .dlab-key.active {
        background: #35b54a;
        border-color: #2f9440;
        color: #ffffff;
      }

      .dlab-key {
        min-width: 38px;
        min-height: 36px;
        padding: 0;
        margin: 0;
        font: 12px Tahoma, "Segoe UI", sans-serif;
        appearance: none;
        -webkit-appearance: none;
        background: var(--flat-hi) !important;
        background-image: none !important;
        border: 1px solid var(--flat-line-soft);
        border-color: var(--flat-line-soft);
        color: var(--flat-text);
        font-weight: 700;
        cursor: pointer;
        border-radius: 2px;
      }

      .dlab-tool .tool-btn[data-dl="connect"] {
        background: var(--accent);
        border-color: var(--accent-strong);
        color: var(--text-on-accent, #fff);
        font-weight: 700;
      }

      .dlab-key.active {
        background: #35b54a !important;
        background-image: none !important;
        border-color: #2f9440 !important;
        color: var(--text-on-accent) !important;
      }

      .dlab-key.active:focus,
      .dlab-key.active:hover,
      .dlab-key.active:active {
        background: #35b54a !important;
        background-image: none !important;
        border-color: #2f9440 !important;
        color: var(--text-on-accent) !important;
      }

      .dlab-key:hover {
        background: var(--flat-face-2) !important;
        background-image: none !important;
        border-color: var(--flat-line-strong);
      }

      .dlab-key:active {
        background: var(--flat-lo) !important;
        background-image: none !important;
      }

      @media (max-width: 760px) {
        .dlab-main {
          grid-template-columns: 1fr;
        }
      }
    `;
    document.head.appendChild(style);
  }

  const KEY_LAYOUT = [
    ["0", "1", "2", "3"],
    ["4", "5", "6", "7"],
    ["8", "9", "a", "b"],
    ["c", "d", "e", "f"]
  ];

  const ROW_BITS = [0x1, 0x2, 0x4, 0x8];
  const COL_BITS = [0x1, 0x2, 0x4, 0x8];

  function drawSevenSegment(canvas, valueByte) {
    const ctx2d = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue("--surface").trim() || "#ffffff";
    const isDark = document.documentElement.getAttribute("data-theme-tone") === "dark";
    ctx2d.clearRect(0, 0, w, h);
    ctx2d.fillStyle = bg;
    ctx2d.fillRect(0, 0, w, h);

    const on = isDark ? "#ff4d4d" : "#ff2020";
    const off = isDark ? "rgba(255,255,255,0.10)" : "#d3d3d3";
    const thick = Math.max(5, Math.floor(w * 0.1));
    const margin = Math.max(5, Math.floor(w * 0.14));

    const segments = [
      { bit: 0, x: margin + thick, y: margin, width: w - 2 * margin - 2 * thick, height: thick },
      { bit: 1, x: w - margin - thick, y: margin + thick, width: thick, height: h / 2 - margin - thick * 1.5 },
      { bit: 2, x: w - margin - thick, y: h / 2 + thick / 2, width: thick, height: h / 2 - margin - thick * 1.5 },
      { bit: 3, x: margin + thick, y: h - margin - thick, width: w - 2 * margin - 2 * thick, height: thick },
      { bit: 4, x: margin, y: h / 2 + thick / 2, width: thick, height: h / 2 - margin - thick * 1.5 },
      { bit: 5, x: margin, y: margin + thick, width: thick, height: h / 2 - margin - thick * 1.5 },
      { bit: 6, x: margin + thick, y: Math.floor(h / 2 - thick / 2), width: w - 2 * margin - 2 * thick, height: thick }
    ];

    segments.forEach((segment) => {
      const enabled = ((valueByte >>> segment.bit) & 1) === 1;
      ctx2d.fillStyle = enabled ? on : off;
      ctx2d.fillRect(segment.x, segment.y, segment.width, segment.height);
    });

    const dpOn = ((valueByte >>> 7) & 1) === 1;
    ctx2d.fillStyle = dpOn ? on : off;
    ctx2d.beginPath();
    ctx2d.arc(w - margin * 0.8, h - margin * 0.8, Math.max(3, thick * 0.4), 0, Math.PI * 2);
    ctx2d.fill();
  }

  // Original MARS tool: Didier Teifreto.
  host.register({
    id: "digital-lab-sim",
    label: "Digital Lab Sim",
    create(ctx) {
      const shell = ctx.createToolWindowShell("digital-lab-sim", "Digital Lab Sim", 470, 320, `
        <div class="mars-tool-shell dlab-tool">
          <h2 class="mars-tool-heading">Digital Lab Sim</h2>
          <div class="dlab-main">
            <section class="mars-tool-panel">
              <div class="mars-tool-panel-title">Seven Segment Display</div>
              <div class="mars-tool-panel-body dlab-display-body">
                <canvas class="dlab-digit" width="60" height="80" data-dl="digit-left"></canvas>
                <canvas class="dlab-digit" width="60" height="80" data-dl="digit-right"></canvas>
              </div>
            </section>
            <section class="mars-tool-panel">
              <div class="mars-tool-panel-title">Hexadecimal Keyboard</div>
              <div class="mars-tool-panel-body dlab-keypad-body" data-dl="keypad"></div>
            </section>
          </div>
          <div class="mars-tool-footer dlab-footer">
            <button class="tool-btn" data-dl="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <div class="mars-tool-footer-actions">
              <button class="tool-btn" data-dl="reset" type="button">Reset</button>
              <button class="tool-btn" data-dl="help" type="button">Help</button>
              <button class="tool-btn" data-dl="close" type="button">Close</button>
            </div>
          </div>
        </div>
      `);

      const root = shell.root;
      const leftDigit = root.querySelector("[data-dl='digit-left']");
      const rightDigit = root.querySelector("[data-dl='digit-right']");
      const keypadRoot = root.querySelector("[data-dl='keypad']");
      const connectButton = root.querySelector("[data-dl='connect']");
      const resetButton = root.querySelector("[data-dl='reset']");
      const helpButton = root.querySelector("[data-dl='help']");
      const closeButton = root.querySelector("[data-dl='close']");

      let connected = false;
      let pressedKey = null;
      let counterValueMax = 30;
      let counterValue = counterValueMax;
      let releaseCounterObserver = null;
      // mars.tools.DigitalLabSim.EXTERNAL_INTERRUPT_TIMER
      const TIMER_INTERRUPT_CAUSE = (globalThis.WebMarsExternalInterrupts?.timer ?? 0x100) | 0;
      const HEXA_KEYBOARD_INTERRUPT_CAUSE = (globalThis.WebMarsExternalInterrupts?.hexaKeyboard ?? 0x200) | 0;

      const keyButtons = [];

      function mmioBase() {
        return (ctx.engine?.memoryMap?.mmioBase ?? ctx.defaultMemoryMap?.mmioBase ?? 0xffff0000) >>> 0;
      }

      function addresses() {
        const base = mmioBase();
        return {
          DISPLAY_1: (base + 0x10) >>> 0,
          DISPLAY_2: (base + 0x11) >>> 0,
          KEYBOARD_CTRL: (base + 0x12) >>> 0,
          COUNTER_CTRL: (base + 0x13) >>> 0,
          KEYBOARD_OUT: (base + 0x14) >>> 0
        };
      }

      let lastDisplay1 = -1;
      let lastDisplay2 = -1;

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
            const currentByte = (current >>> shift) & 0xff;
            if (currentByte === byte) return;
            const next = ((current & ~(0xff << shift)) | (byte << shift)) >>> 0;
            ctx.engine.writeDeviceWord(aligned, next);
            return;
          }
          ctx.engine.writeByte(addr, byte);
        } catch {
          // ignore writes rejected by memory config
        }
      }

      function refreshUiText() {
        shell.refreshTranslations?.();
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      function highlightKeypad() {
        keyButtons.forEach((entry) => {
          const isActive = Boolean(pressedKey && entry.row === pressedKey.row && entry.col === pressedKey.col);
          entry.button.classList.toggle("active", isActive);
          entry.button.setAttribute("aria-pressed", isActive ? "true" : "false");
        });
      }

      function updateKeyboardOutput() {
        const a = addresses();
        if (!connected) return;
        const control = readByteSafe(a.KEYBOARD_CTRL);
        const activeRows = control & 0x0f;
        let out = 0;

        if (pressedKey) {
          const rowBit = ROW_BITS[pressedKey.row];
          if ((activeRows & rowBit) !== 0) {
            out = (COL_BITS[pressedKey.col] << 4) | rowBit;
          }
        }

        writeByteSafe(a.KEYBOARD_OUT, out);
      }

      function requestInterrupt(cause) {
        if (typeof ctx.engine?.requestExternalInterrupt !== "function") return;
        ctx.engine.requestExternalInterrupt(cause);
      }

      function updateDisplaysFromMemory(force = false) {
        const a = addresses();
        const rightValue = readByteSafe(a.DISPLAY_1);
        const leftValue = readByteSafe(a.DISPLAY_2);
        if (force || rightValue !== lastDisplay1) {
          lastDisplay1 = rightValue;
          drawSevenSegment(rightDigit, rightValue);
        }
        if (force || leftValue !== lastDisplay2) {
          lastDisplay2 = leftValue;
          drawSevenSegment(leftDigit, leftValue);
        }
      }

      function updateFromMemory() {
        updateDisplaysFromMemory(true);
        updateKeyboardOutput();
      }

      // MARS ticks this counter once per executed instruction and raises the timer
      // interrupt when it wraps, provided the program enabled it and the CPU is not
      // already inside an exception.
      function tickCounter() {
        if (!connected) return;
        const enabled = (readByteSafe(addresses().COUNTER_CTRL) & 0xff) !== 0;
        if (!enabled) {
          counterValue = counterValueMax;
          return;
        }
        if (counterValue > 0) {
          counterValue -= 1;
          return;
        }
        counterValue = counterValueMax;
        requestInterrupt(TIMER_INTERRUPT_CAUSE);
      }

      function installCounterObserver() {
        if (releaseCounterObserver || typeof ctx.engine?.registerInstructionObserver !== "function") return;
        releaseCounterObserver = ctx.engine.registerInstructionObserver(() => {
          try {
            tickCounter();
          } catch {
            // A device must never interrupt the simulated program.
          }
        });
      }

      function removeCounterObserver() {
        if (!releaseCounterObserver) return;
        releaseCounterObserver();
        releaseCounterObserver = null;
      }

      KEY_LAYOUT.forEach((row, rowIndex) => {
        row.forEach((label, colIndex) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "dlab-key";
          button.textContent = label;
          button.addEventListener("click", () => {
            const sameKey = Boolean(pressedKey && pressedKey.row === rowIndex && pressedKey.col === colIndex);
            if (sameKey) {
              pressedKey = null;
              if (connected) writeByteSafe(addresses().KEYBOARD_OUT, 0);
            } else {
              pressedKey = {
                label,
                row: rowIndex,
                col: colIndex,
                code: ((COL_BITS[colIndex] << 4) | ROW_BITS[rowIndex]) >>> 0
              };
              if (connected && (readByteSafe(addresses().KEYBOARD_CTRL) & 0x80) !== 0) {
                requestInterrupt(HEXA_KEYBOARD_INTERRUPT_CAUSE);
              }
            }
            highlightKeypad();
            if (connected) updateKeyboardOutput();
          });
          keyButtons.push({ row: rowIndex, col: colIndex, button });
          keypadRoot.appendChild(button);
        });
      });

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshUiText();
        if (connected) {
          installCounterObserver();
          updateFromMemory();
          ctx.messagesPane.postMars(`${t("[tool] Digital Lab Sim connected.")}\n`);
          return;
        }
        removeCounterObserver();
        ctx.messagesPane.postMars(`${t("[tool] Digital Lab Sim disconnected.")}\n`);
        writeByteSafe(addresses().KEYBOARD_OUT, 0);
      });

      resetButton.addEventListener("click", () => {
        pressedKey = null;
        counterValue = counterValueMax;
        lastDisplay1 = 0;
        lastDisplay2 = 0;
        highlightKeypad();
        drawSevenSegment(leftDigit, 0);
        drawSevenSegment(rightDigit, 0);
        if (connected) writeByteSafe(addresses().KEYBOARD_OUT, 0);
      });

      helpButton.addEventListener("click", () => {
        ctx.messagesPane.postMars(`${t("[tool] Digital Lab Sim: display bytes at mmio+0x10/0x11 drive seven-segment; keyboard scan row bits in mmio+0x12 and read code from mmio+0x14.")}\n`);
      });

      closeButton.addEventListener("click", () => {
        removeCounterObserver();
        shell.close();
      });

      subscribeLanguageChange(refreshUiText);
      window.addEventListener("webmars:theme-changed", updateFromMemory);
      drawSevenSegment(leftDigit, 0);
      drawSevenSegment(rightDigit, 0);
      refreshUiText();

      return {
        root: shell.root,
        isConnected: () => connected,
        open() {
          shell.open();
          if (connected) installCounterObserver();
          refreshUiText();
        },
        close() {
          removeCounterObserver();
          shell.close();
        },
        onRuntimeEvent(event) {
          if (!connected || !event || event.type !== "instruction") return;
          updateDisplaysFromMemory(false);
          updateKeyboardOutput();
        },
        onSnapshot(snapshot) {
          if (!connected || !snapshot) return;
          updateFromMemory();
        }
      };
    }
  });
})();
