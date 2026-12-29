(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));

  const STYLE_ID = "mars-web-tool-screen-mag-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .smag-tool { display:flex; flex-direction:column; gap:8px; height:100%; box-sizing:border-box; padding:8px; font:12px "Segoe UI", Tahoma, sans-serif; }
      .smag-top { display:flex; gap:8px; align-items:center; }
      .smag-top select { min-width:220px; }
      .smag-view { position:relative; border:1px solid var(--line); background:var(--surface); overflow:auto; flex:1; min-height:220px; }
      .smag-content { position:relative; transform-origin:top left; }
      .smag-overlay { position:absolute; inset:0; pointer-events:auto; }
      .smag-settings { border:1px solid var(--line); background:var(--surface-raised); padding:6px; display:flex; gap:14px; align-items:center; }
      .smag-footer { margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .smag-footer .ctrl { flex:1; text-align:center; font-weight:700; color:var(--text); }
      .smag-footer .tool-btn { min-width:120px; }
      .desktop-stacked .smag-tool { gap:5px; padding:5px; }
      .desktop-stacked .smag-top { flex-wrap:wrap; gap:5px; }
      .desktop-stacked .smag-top > button { flex:1 1 105px; min-width:0; }
      .desktop-stacked .smag-top > label { flex:1 1 105px; min-width:0; display:flex; flex-direction:column; gap:2px; }
      .desktop-stacked .smag-top select { min-width:0; max-width:100%; }
      .desktop-stacked .smag-settings { flex-wrap:wrap; gap:4px 10px; }
      .desktop-stacked .smag-settings label { display:inline-flex; align-items:center; min-height:28px; }
      .desktop-stacked .smag-view { min-height:80px; }
      .desktop-stacked .smag-footer { flex-wrap:wrap; justify-content:stretch; gap:5px; }
      .desktop-stacked .smag-footer .ctrl { display:none; }
      .desktop-stacked .smag-footer .tool-btn { flex:1 1 100px; min-width:0; }
    `;
    document.head.appendChild(style);
  }

  function clearIds(node) {
    if (!(node instanceof HTMLElement)) return;
    node.removeAttribute("id");
    node.querySelectorAll("[id]").forEach((entry) => entry.removeAttribute("id"));
  }

  function buildTargetOptions() {
    return [
      { value: "#mars-desktop", label: "Desktop (all windows)" },
      { value: "#window-main", label: "Main window" },
      { value: "#window-registers", label: "Registers window" },
      { value: "#window-messages", label: "Messages / Run I/O" }
    ];
  }

  host.register({
    id: "screen-magnifier",
    label: "Screen Magnifier",
    create(ctx) {
      const options = buildTargetOptions();
      const shell = ctx.createToolWindowShell("screen-magnifier", "Screen Magnifier", 980, 760, `
        <div class="smag-tool">
          <div class="smag-top">
            <button class="tool-btn" data-sm="capture" type="button">Capture</button>
            <button class="tool-btn" data-sm="settings" type="button">Settings...</button>
            <label>Target
              <select data-sm="target">${options.map((option) => `<option value="${option.value}">${option.label}</option>`).join("")}</select>
            </label>
            <label>Scale
              <input type="number" inputmode="decimal" enterkeyhint="done" min="1" max="4" step="0.5" value="2" data-sm="scale" style="width:72px;">
            </label>
          </div>
          <div class="smag-settings" data-sm="settings-panel" style="display:none;">
            <label><input type="checkbox" data-sm="auto-resize"> Auto capture on resize</label>
            <label><input type="checkbox" data-sm="auto-scale" checked> Auto capture on scale</label>
            <label><input type="checkbox" data-sm="center" checked> Center capture in view</label>
            <label>Scribble width <input type="number" inputmode="numeric" enterkeyhint="done" data-sm="scribble-width" min="1" max="12" step="1" value="2" style="width:56px;"></label>
          </div>
          <div class="smag-view" data-sm="view">
            <div class="smag-content" data-sm="content"></div>
            <canvas class="smag-overlay" data-sm="overlay"></canvas>
          </div>
          <div class="smag-footer">
            <button class="tool-btn" data-sm="clear" type="button">Clear Markup</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-sm="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const captureButton = root.querySelector("[data-sm='capture']");
      const settingsButton = root.querySelector("[data-sm='settings']");
      const settingsPanel = root.querySelector("[data-sm='settings-panel']");
      const targetSelect = root.querySelector("[data-sm='target']");
      const scaleInput = root.querySelector("[data-sm='scale']");
      const view = root.querySelector("[data-sm='view']");
      const content = root.querySelector("[data-sm='content']");
      const overlay = root.querySelector("[data-sm='overlay']");
      const autoResizeCheck = root.querySelector("[data-sm='auto-resize']");
      const autoScaleCheck = root.querySelector("[data-sm='auto-scale']");
      const centerCheck = root.querySelector("[data-sm='center']");
      const scribbleWidthInput = root.querySelector("[data-sm='scribble-width']");
      const clearButton = root.querySelector("[data-sm='clear']");
      const closeButton = root.querySelector("[data-sm='close']");

      const drawCtx = overlay.getContext("2d");
      let drawing = false;
      let scale = 2;
      let resizeObserver = null;
      let lastTargetSelector = targetSelect.value;

      function updateOverlaySize() {
        const rect = view.getBoundingClientRect();
        overlay.width = Math.max(1, Math.floor(rect.width));
        overlay.height = Math.max(1, Math.floor(rect.height));
        overlay.style.width = `${overlay.width}px`;
        overlay.style.height = `${overlay.height}px`;
      }

      function clearMarkup() {
        drawCtx.clearRect(0, 0, overlay.width, overlay.height);
      }

      function drawAt(event) {
        const rect = overlay.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        drawCtx.fillStyle = "rgba(230,0,0,0.85)";
        const r = Math.max(1, Number.parseInt(scribbleWidthInput.value, 10) || 2);
        drawCtx.beginPath();
        drawCtx.arc(x, y, r, 0, Math.PI * 2);
        drawCtx.fill();
      }

      let observedTarget = null;
      let lastObservedWidth = -1;
      let lastObservedHeight = -1;

      function detachResizeObserver() {
        if (resizeObserver) {
          try { resizeObserver.disconnect(); } catch {}
          resizeObserver = null;
        }
        observedTarget = null;
        lastObservedWidth = -1;
        lastObservedHeight = -1;
      }

      function attachResizeObserver(target) {
        if (!target || !autoResizeCheck.checked || typeof ResizeObserver !== "function") {
          detachResizeObserver();
          return;
        }
        if (resizeObserver && observedTarget === target) return;
        detachResizeObserver();
        observedTarget = target;
        const rect = target.getBoundingClientRect();
        lastObservedWidth = Math.round(rect.width);
        lastObservedHeight = Math.round(rect.height);
        let skipInitial = true;
        resizeObserver = new ResizeObserver((entries) => {
          if (skipInitial) {
            skipInitial = false;
            return;
          }
          const entry = entries?.[entries.length - 1];
          const w = Math.round(entry?.contentRect?.width ?? target.getBoundingClientRect().width);
          const h = Math.round(entry?.contentRect?.height ?? target.getBoundingClientRect().height);
          if (w === lastObservedWidth && h === lastObservedHeight) return;
          lastObservedWidth = w;
          lastObservedHeight = h;
          capture({ fromResizeObserver: true });
        });
        resizeObserver.observe(target);
      }

      function capture(options = {}) {
        const selector = targetSelect.value;
        const target = document.querySelector(selector);
        if (!(target instanceof HTMLElement)) {
          ctx.messagesPane.postMars(t("[tool] Screen Magnifier: target '{selector}' not found.", { selector }));
          return;
        }

        const clone = target.cloneNode(true);
        // Prevent exponential O(2^N) self-cloning when capturing #mars-desktop.
        if (clone.id === "window-tool-screen-magnifier") {
          return;
        }
        clone.querySelectorAll?.("#window-tool-screen-magnifier, .smag-content").forEach((node) => {
          node.remove();
        });
        clearIds(clone);

        content.innerHTML = "";
        content.appendChild(clone);
        content.style.transform = `scale(${scale})`;

        const sourceRect = target.getBoundingClientRect();
        content.style.width = `${Math.ceil(sourceRect.width * scale)}px`;
        content.style.height = `${Math.ceil(sourceRect.height * scale)}px`;

        if (centerCheck.checked) {
          view.scrollLeft = Math.max(0, Math.floor((content.offsetWidth - view.clientWidth) / 2));
          view.scrollTop = Math.max(0, Math.floor((content.offsetHeight - view.clientHeight) / 2));
        } else {
          view.scrollLeft = 0;
          view.scrollTop = 0;
        }

        updateOverlaySize();
        clearMarkup();
        if (!options.fromResizeObserver) attachResizeObserver(target);
        lastTargetSelector = selector;
      }

      captureButton.addEventListener("click", capture);

      settingsButton.addEventListener("click", () => {
        settingsPanel.style.display = settingsPanel.style.display === "none" ? "flex" : "none";
      });

      targetSelect.addEventListener("change", () => {
        if (targetSelect.value !== lastTargetSelector) capture();
      });

      scaleInput.addEventListener("change", () => {
        const parsed = Number.parseFloat(scaleInput.value);
        scale = Number.isFinite(parsed) ? Math.max(1, Math.min(4, parsed)) : 2;
        scaleInput.value = scale.toFixed(1).replace(/\.0$/, "");
        if (autoScaleCheck.checked) capture();
      });

      autoResizeCheck.addEventListener("change", () => {
        if (!autoResizeCheck.checked) detachResizeObserver();
        else capture();
      });

      clearButton.addEventListener("click", clearMarkup);
      closeButton.addEventListener("click", () => {
        detachResizeObserver();
        shell.close();
      });

      overlay.addEventListener("pointerdown", (event) => {
        drawing = true;
        drawAt(event);
        overlay.setPointerCapture(event.pointerId);
      });
      overlay.addEventListener("pointermove", (event) => {
        if (!drawing) return;
        drawAt(event);
      });
      overlay.addEventListener("pointerup", (event) => {
        drawing = false;
        try { overlay.releasePointerCapture(event.pointerId); } catch {}
      });

      shell.onResize(() => {
        updateOverlaySize();
      });

      updateOverlaySize();
      capture();

      return {
        root: shell.root,
        isConnected: () => false,
        open() {
          shell.open();
          updateOverlaySize();
          capture();
        },
        close() {
          detachResizeObserver();
          shell.close();
        },
        onSnapshot() {}
      };
    }
  });
})();
