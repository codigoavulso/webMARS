(() => {
  const globalScope = typeof window !== "undefined" ? window : globalThis;
  const HELP_STYLE_ID = "mars-java-help-styles";
  const MARS_HELP_TITLE = "webMARS Help";
  const ABOUT_MARS_TITLE = "About webMARS";
  const DOC_VIEWER_TITLE = "Document Viewer";
  const ABOUT_INFO_PAGE_FILE = "about-card.html";

  const helpResources = globalScope.WebMarsModules.createHelpResources({
    loadText: loadTextResource,
    getLanguage: () => globalScope.WebMarsI18n?.getLanguage?.()
  });

  function translate(message, variables = {}) {
    if (typeof translateText === "function") return translateText(message, variables);
    return String(message ?? "");
  }

  function escape(value) {
    if (typeof escapeHtml === "function") return escapeHtml(value);
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ensureHelpStyles() {
    if (typeof document === "undefined") return;
    if (document.getElementById(HELP_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = HELP_STYLE_ID;
    style.textContent = `
      .mars-java-help-window,
      .mars-java-about-window,
      .mars-java-doc-window {
        min-width: 520px;
        min-height: 320px;
      }

      .mars-java-about-window {
        min-width: 440px;
        min-height: 300px;
      }

      .mars-help-window-content,
      .mars-help-doc-content,
      .mars-help-about-content {
        background: var(--classic-face);
        color: var(--text-strong);
        display: grid;
        height: 100%;
        min-height: 0;
        overflow: hidden;
      }

      .mars-help-window-content {
        grid-template-rows: auto minmax(0, 1fr) auto;
      }

      .mars-help-tab-row {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: 3px;
        padding: 6px 7px 0;
        border-bottom: 1px solid var(--line-strong);
        background: var(--classic-face);
      }

      .mars-help-subtab-row {
        padding-top: 5px;
      }

      .mars-help-tab {
        border: 1px solid var(--line-strong);
        border-bottom: none;
        border-radius: 0;
        background: linear-gradient(var(--classic-btn-hi-2), var(--classic-btn-lo-2));
        color: var(--text-strong);
        min-height: 24px;
        padding: 3px 10px 4px;
        font: 11px Tahoma, sans-serif;
        cursor: pointer;
      }

      .mars-help-tab.active {
        background: var(--surface);
        position: relative;
        top: 1px;
      }

      .mars-help-body {
        min-height: 0;
        padding: 0 7px 7px;
        overflow: hidden;
      }

      .mars-help-panel-shell {
        height: 100%;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        border: 1px solid var(--line-strong);
        background: var(--surface);
        overflow: hidden;
      }

      .mars-help-panel-shell.single-page {
        grid-template-rows: minmax(0, 1fr);
      }

      .mars-help-panel-host {
        min-height: 0;
        background: var(--surface);
        overflow: hidden;
      }

      .mars-help-panel-fill,
      .mars-help-text-wrap,
      .mars-help-error-wrap,
      .mars-help-loading-wrap {
        height: 100%;
        overflow: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
      }

      .mars-help-text,
      .mars-help-error,
      .mars-help-loading {
        margin: 0;
        padding: 12px;
        white-space: pre-wrap;
        font: 12px "Courier New", monospace;
      }

      .mars-help-error {
        color: var(--error);
      }

      .mars-help-loading {
        color: var(--text-muted);
      }

      .mars-help-frame,
      .mars-help-doc-frame {
        display: block;
        width: 100%;
        height: 100%;
        border: none;
        background: var(--surface);
      }

      .mars-help-footer {
        display: flex;
        justify-content: center;
        padding: 0 0 8px;
        background: var(--classic-face);
      }

      .mars-help-footer .tool-btn {
        min-width: 92px;
      }

      .mars-help-mips-layout {
        height: 100%;
        display: grid;
        grid-template-rows: 132px 6px minmax(0, 1fr);
        border: 1px solid var(--line-strong);
        background: var(--surface);
        overflow: hidden;
      }

      .mars-help-mips-remarks-wrap {
        min-height: 0;
        overflow: auto;
        background: var(--remark-bg);
        border-bottom: 1px solid var(--remark-line);
      }

      .mars-help-mips-remarks {
        padding: 8px 12px;
        font: 12px Tahoma, sans-serif;
      }

      /* Automatic layout refuses to size a column below its longest operand
         list, so in a narrow pane the table grew past the panel and the
         descriptions were clipped. Fixed layout honours the declared split and
         lets the prose wrap instead. */
      .mars-help-mips-remarks table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
      }

      .mars-help-remarks-key {
        width: 42%;
      }

      /* white-space is set explicitly: these cells were computing nowrap, which
         is what pushed the descriptions past the panel edge rather than
         wrapping them onto a second line. */
      .mars-help-mips-remarks th,
      .mars-help-mips-remarks td {
        padding: 2px 8px;
        vertical-align: top;
        white-space: normal;
        overflow-wrap: break-word;
      }

      .mars-help-mips-remarks th {
        text-align: left;
        font-weight: 700;
      }

      .mars-help-mips-remarks code {
        font: 12px "Courier New", monospace;
      }

      .mars-help-mips-divider {
        background: linear-gradient(var(--classic-strip-hi), var(--classic-strip-lo));
        border-top: 1px solid var(--classic-strip-line-top);
        border-bottom: 1px solid var(--classic-strip-line-bottom);
        cursor: row-resize;
      }

      .mars-help-list {
        display: grid;
        align-content: start;
        min-height: 100%;
        background: var(--surface);
        font: 12px "Courier New", monospace;
        container-type: inline-size;
      }

      /* The example column used to demand 260px before the description got
         anything, which on a phone left the prose about ninety pixels and ten
         words per line. Proportional tracks let the description keep the
         larger share once the example has enough for a typical operand list. */
      .mars-help-list-row {
        display: grid;
        grid-template-columns: minmax(150px, 0.85fr) minmax(0, 1.15fr);
        gap: 12px;
        padding: 3px 8px;
        border-bottom: 1px solid var(--line-subtle);
        align-items: start;
      }

      .mars-help-list-row.alt {
        background: var(--flat-face-2);
      }

      .mars-help-list-example {
        white-space: pre-wrap;
      }

      /* The description is prose, not code. Monospace cost it roughly a third
         of its characters per line for no benefit. */
      .mars-help-list-description {
        white-space: pre-wrap;
        font: 12px Tahoma, "Segoe UI", sans-serif;
      }

      /* Keyed to the pane rather than the viewport: this list is just as
         cramped in a narrow help window on the desktop as it is on a phone. */
      @container (max-width: 430px) {
        .mars-help-list-row {
          grid-template-columns: minmax(0, 1fr);
          gap: 0;
          padding: 5px 8px;
        }

        .mars-help-list-description {
          color: var(--text-muted);
        }
      }

      .mars-help-empty {
        padding: 12px;
        font: 12px Tahoma, sans-serif;
      }

      .mars-help-about-content {
        background: linear-gradient(var(--surface-inset), var(--classic-face));
        grid-template-rows: minmax(0, 1fr) auto;
      }

      .mars-help-about-main {
        min-height: 0;
        padding: 8px 10px;
        overflow: hidden;
      }

      .mars-help-about-main .mars-help-panel-fill {
        height: 100%;
        border: 1px solid var(--line-strong);
        border-radius: 8px;
        box-shadow: inset 0 0 0 1px var(--focus-ring);
        background: var(--surface);
        overflow: hidden;
      }

      .mars-help-about-main .mars-help-frame {
        background: var(--surface-muted);
      }

      .mars-help-doc-content {
        grid-template-rows: auto minmax(0, 1fr) auto;
      }

      .mars-help-url-row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 8px;
        align-items: center;
        padding: 8px 10px 0;
        background: var(--classic-face);
      }

      .mars-help-url-row label {
        font: 11px Tahoma, sans-serif;
      }

      .mars-help-url-row input {
        min-width: 0;
        border: 1px solid var(--line-strong);
        background: var(--surface);
        padding: 4px 6px;
        font: 12px "Courier New", monospace;
      }

      .mars-help-doc-host {
        margin: 8px 10px;
        border: 1px solid var(--line-strong);
        background: var(--surface);
        min-height: 0;
        overflow: hidden;
      }
    `;
    document.head.appendChild(style);
  }

  function loadTextResource(path) {
    const url = globalScope.WebMarsAppVersion?.withVersion?.(path) || path;
    const readTextResource = globalScope.WebMarsModules?.httpResponse?.loadTextResource;
    if (typeof readTextResource !== "function") return Promise.reject(new Error("The bounded text resource reader is unavailable."));
    return readTextResource(url, {
      fallbackOnHttpError: true,
      networkError: (fetchError) => fetchError instanceof Error ? fetchError : new Error("Failed to load resource.")
    });
  }

  function renderTopTabs(activeId) {
    return helpResources.sections.map((section) => `
      <button class="mars-help-tab ${section.id === activeId ? "active" : ""}" type="button" data-help-section="${section.id}">
        ${escape(translate(section.label))}
      </button>
    `).join("");
  }

  function renderSubTabs(section, activePageId) {
    return section.pages.map((page) => `
      <button class="mars-help-tab ${page.id === activePageId ? "active" : ""}" type="button" data-help-page="${page.id}">
        ${escape(translate(page.label))}
      </button>
    `).join("");
  }

  function renderMipsRemarks() {
    const groups = [
      {
        heading: "Operand Key for Example Instructions",
        rows: [
          ["label, target", "any textual label"],
          ["$t1, $t2, $t3", "any integer register"],
          ["$f2, $f4, $f6", "even-numbered floating point register"],
          ["$f0, $f1, $f3", "any floating point register"],
          ["$8", "any Coprocessor 0 register"],
          ["1", "condition flag (0 to 7)"],
          ["10", "unsigned 5-bit integer (0 to 31)"],
          ["-100", "signed 16-bit integer (-32768 to 32767)"],
          ["100", "unsigned 16-bit integer (0 to 65535)"],
          ["100000", "signed 32-bit integer (-2147483648 to 2147483647)"]
        ]
      },
      {
        heading: "Load & Store addressing mode, basic instructions",
        rows: [
          ["-100($t2)", "sign-extended 16-bit integer added to contents of $t2"]
        ]
      },
      {
        heading: "Load & Store addressing modes, pseudo instructions",
        rows: [
          ["($t2)", "contents of $t2"],
          ["-100", "signed 16-bit integer"],
          ["100", "unsigned 16-bit integer"],
          ["100000", "signed 32-bit integer"],
          ["100($t2)", "zero-extended unsigned 16-bit integer added to contents of $t2"],
          ["100000($t2)", "signed 32-bit integer added to contents of $t2"],
          ["label", "32-bit address of label"],
          ["label($t2)", "32-bit address of label added to contents of $t2"],
          ["label+100000", "32-bit integer added to label's address"],
          ["label+100000($t2)", "sum of 32-bit integer, label's address, and contents of $t2"]
        ]
      }
    ];

    const body = groups.map((group) => {
      const rows = group.rows.map(([example, description]) => `
        <tr>
          <td><code>${escape(example)}</code></td>
          <td>${escape(translate(description))}</td>
        </tr>
      `).join("");
      return `
        <tr><th colspan="2">${escape(translate(group.heading))}</th></tr>
        ${rows}
      `;
    }).join("");

    return `
      <div class="mars-help-mips-remarks">
        <table>
          <colgroup><col class="mars-help-remarks-key"><col></colgroup>
          ${body}
        </table>
      </div>
    `;
  }

  function renderReferenceList(items, kind) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      return `<div class="mars-help-empty">${escape(translate("No help data is available for this section."))}</div>`;
    }

    return `
      <div class="mars-help-list">
        ${list.map((entry, index) => {
          const example = kind === "directives" ? entry.name : entry.example;
          return `
            <div class="mars-help-list-row ${index % 2 === 0 ? "alt" : ""}">
              <span class="mars-help-list-example">${escape(example || "")}</span>
              <span class="mars-help-list-description">${escape(entry.description || "")}</span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function buildWindowShell(id, className, title, width, height, bodyHtml, options = {}) {
    const left = Number.isFinite(options.left) ? options.left : 120;
    const top = Number.isFinite(options.top) ? options.top : 64;
    const minWidth = Number.isFinite(options.minWidth) ? options.minWidth : 520;
    const minHeight = Number.isFinite(options.minHeight) ? options.minHeight : 320;
    const controlsHtml = options.closeOnly
      ? `<button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>`
      : `
        <button class="win-btn" data-win-action="min" type="button">_</button>
        <button class="win-btn" data-win-action="max" type="button">[]</button>
        <button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>
      `;

    const win = document.createElement("section");
    win.className = `desktop-window window-hidden tool-window ${className}`;
    win.id = id;
    win.style.left = `${left}px`;
    win.style.top = `${top}px`;
    win.style.width = `${width}px`;
    win.style.height = `${height}px`;
    win.style.minWidth = `${minWidth}px`;
    win.style.minHeight = `${minHeight}px`;
    win.innerHTML = `
      <div class="window-titlebar">
        <span class="window-title">${escape(translate(title))}</span>
        <div class="window-controls">${controlsHtml}</div>
      </div>
      ${bodyHtml}
    `;
    return win;
  }

  function classifyHelpLink(anchor, resolvedUrl) {
    if (!(anchor instanceof HTMLAnchorElement) || !(resolvedUrl instanceof URL)) return "blocked";
    const protocol = String(resolvedUrl.protocol || "").toLowerCase();
    if (protocol === "mailto:" || protocol === "tel:") return "external";
    // Help links may be edited independently from the app code. Never route
    // active or local-resource schemes into a same-origin document iframe.
    if (protocol !== "http:" && protocol !== "https:") return "blocked";
    const target = String(anchor.getAttribute("target") || "").trim().toLowerCase();
    if (target && target !== "_self") return "external";
    if (anchor.hasAttribute("download")) return "external";
    if (typeof window === "undefined" || !window.location) return "blocked";
    return resolvedUrl.origin !== window.location.origin ? "external" : "internal";
  }

  function openExternalHelpLink(resolvedUrl, anchor) {
    const href = String(resolvedUrl instanceof URL ? resolvedUrl.href : resolvedUrl || "").trim();
    if (!href || typeof window === "undefined") return false;
    let protocol;
    try {
      protocol = new URL(href, window.location.href).protocol.toLowerCase();
    } catch {
      return false;
    }
    if (!["http:", "https:", "mailto:", "tel:"].includes(protocol)) return false;
    const requestedTarget = anchor instanceof HTMLAnchorElement
      ? String(anchor.getAttribute("target") || "").trim().toLowerCase()
      : "";
    const target = requestedTarget && requestedTarget !== "_self" ? requestedTarget : "_blank";
    // Named external windows can also be controlled by their destination.
    const features = "noopener,noreferrer";
    const opened = window.open(href, target, features);
    if (opened && typeof opened.focus === "function") {
      opened.focus();
      return true;
    }
    if (/^(mailto|tel):/i.test(href)) {
      window.location.href = href;
      return true;
    }
    return false;
  }

  const FRAME_THEME_STYLE_ID = "webmars-frame-theme";
  const HELP_FRAME_SELECTOR = "iframe.mars-help-frame, iframe.mars-help-doc-frame";
  let helpFrameThemeWatcherBound = false;

  function readThemeToken(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  // Help documents that predate the shared stylesheet carry no theme tokens,
  // so non-default themes are pushed into them as plain declarations.
  function getCurrentHelpThemeState() {
    const activeTheme = document.documentElement.getAttribute("data-theme") || "";
    const explicitTone = document.documentElement.getAttribute("data-theme-tone") || "";
    const isDark = explicitTone === "dark"
      || activeTheme === "dark"
      || activeTheme === "dracula"
      || activeTheme === "gruvbox-dark"
      || activeTheme === "antigravity-dark";
    return { activeTheme, isDark };
  }

  function buildHelpFrameFallbackCss(isDark) {
    return `
      html { color-scheme: ${isDark ? "dark" : "light"}; }
      body { background: ${readThemeToken("--surface", isDark ? "#171d24" : "#ffffff")}; color: ${readThemeToken("--text", isDark ? "#d6dfe9" : "#24354b")}; }
      a { color: ${readThemeToken("--accent-strong", isDark ? "#7fbaf0" : "#1f5f99")}; }
      table, th, td { border-color: ${readThemeToken("--line", isDark ? "#3b4757" : "#9db0c8")}; }
      th { background: ${readThemeToken("--table-head", isDark ? "#1e2530" : "#fcf6ef")}; color: ${readThemeToken("--text-heading", isDark ? "#e6edf4" : "#1f2f45")}; }
      hr { border-color: ${readThemeToken("--line", isDark ? "#3b4757" : "#9db0c8")}; }
    `;
  }

  function applyHelpFrameTheme(frame) {
    try {
      const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
      if (!doc || !doc.documentElement) return;

      const { activeTheme, isDark } = getCurrentHelpThemeState();
      if (activeTheme) {
        doc.documentElement.setAttribute("data-theme", activeTheme);
      } else {
        doc.documentElement.removeAttribute("data-theme");
      }
      doc.documentElement.setAttribute("data-theme-tone", isDark ? "dark" : "light");

      const existing = doc.getElementById(FRAME_THEME_STYLE_ID);
      const usesSharedStylesheet = Boolean(doc.querySelector('link[href*="webmars-help.css"]'));
      if (!activeTheme || usesSharedStylesheet) {
        existing?.remove();
        return;
      }
      const style = existing || doc.createElement("style");
      style.id = FRAME_THEME_STYLE_ID;
      style.textContent = buildHelpFrameFallbackCss(isDark);
      if (!existing) (doc.head || doc.documentElement).appendChild(style);
    } catch {
      // Ignore frames the browser does not allow us to reach.
    }
  }

  function ensureHelpFrameThemeWatcher() {
    if (helpFrameThemeWatcherBound || typeof globalScope.addEventListener !== "function") return;
    helpFrameThemeWatcherBound = true;
    globalScope.addEventListener("webmars:theme-changed", () => {
      document.querySelectorAll(HELP_FRAME_SELECTOR).forEach(applyHelpFrameTheme);
    });
  }

  function bindHelpFrameLinks(frame, openDocument) {
    ensureHelpFrameThemeWatcher();
    frame.addEventListener("load", () => {
      applyHelpFrameTheme(frame);
      try {
        const doc = frame.contentDocument;
        if (!doc) return;
        globalScope.WebMarsAppVersion?.applyVersionTokens?.(doc);
        doc.addEventListener("click", (event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          const anchor = target.closest("a[href]");
          if (!(anchor instanceof HTMLAnchorElement)) return;
          const href = anchor.getAttribute("href");
          if (!href || href.startsWith("#")) return;
          const resolved = new URL(href, frame.contentWindow?.location?.href || frame.src);
          const disposition = classifyHelpLink(anchor, resolved);
          if (disposition !== "internal") {
            event.preventDefault();
            event.stopPropagation();
            if (disposition === "external") openExternalHelpLink(resolved, anchor);
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          openDocument(resolved.href, anchor.textContent?.trim() || DOC_VIEWER_TITLE, { alreadyResolved: true });
        }, { capture: true });
      } catch {
        // Ignore iframe bridge issues on browsers with restricted access.
      }
    });
  }

  globalScope.createMarsJavaStyleHelpSystem = function createMarsJavaStyleHelpSystem(refs, messagesPane, windowManager) {
    ensureHelpStyles();

    const desktop = refs.windows.desktop;
    const helpWin = buildWindowShell(
      "window-help",
      "mars-java-help-window",
      MARS_HELP_TITLE,
      800,
      600,
      `
        <div class="window-content mars-help-window-content">
          <div class="mars-help-tab-row" id="mars-help-top-tabs"></div>
          <div class="mars-help-body" id="mars-help-body"></div>
          <div class="mars-help-footer">
            <button class="tool-btn" id="mars-help-close" type="button">Close</button>
          </div>
        </div>
      `,
      { left: 118, top: 56, minWidth: 680, minHeight: 500 }
    );

    const aboutWin = buildWindowShell(
      "window-help-about",
      // Floats as a dialog on the desktop, but it is plain content: on mobile
      // it joins the panel tabs instead of hovering over them.
      "mars-java-about-window dialog-window mobile-panel-window",
      ABOUT_MARS_TITLE,
      500,
      280,
      `
        <div class="window-content mars-help-about-content">
          <div class="mars-help-about-main" id="mars-help-about-host"></div>
          <div class="mars-help-footer">
            <button class="tool-btn" id="mars-help-about-close" type="button">Close</button>
          </div>
        </div>
      `,
      { left: 210, top: 110, minWidth: 250, minHeight: 200 }
    );

    const docWin = buildWindowShell(
      "window-help-doc",
      "mars-java-doc-window",
      DOC_VIEWER_TITLE,
      760,
      560,
      `
        <div class="window-content mars-help-doc-content">
          <div class="mars-help-url-row">
            <label for="mars-help-doc-url">URL:</label>
            <input id="mars-help-doc-url" type="text" readonly>
          </div>
          <div class="mars-help-doc-host">
            <iframe id="mars-help-doc-frame" class="mars-help-doc-frame" title="${escape(translate(DOC_VIEWER_TITLE))}"></iframe>
          </div>
          <div class="mars-help-footer">
            <button class="tool-btn" id="mars-help-doc-close" type="button">Close</button>
          </div>
        </div>
      `,
      { left: 148, top: 78, minWidth: 620, minHeight: 420 }
    );

    const manualWin = buildWindowShell(
      "window-help-manual",
      "mars-java-doc-window mars-manual-window mobile-panel-window",
      "Open the Manual",
      1080,
      700,
      `<div class="window-content" style="display:flex;flex-direction:column;min-height:0;padding:0;overflow:hidden">
        <div class="mars-help-footer" style="flex:none;justify-content:space-between">
          <span id="mars-manual-lang">webMARS · Manual</span>
          <a class="tool-btn" id="mars-manual-detach" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:inherit">Open in new tab</a>
        </div>
        <iframe id="mars-manual-frame" title="${escape(translate("Open the Manual"))}" style="flex:1;width:100%;min-height:0;border:0"></iframe>
      </div>`,
      { left: 60, top: 30, minWidth: 340, minHeight: 300 }
    );

    desktop.appendChild(manualWin);
    windowManager.registerWindow(manualWin);
    const refreshManualTranslations = typeof translateStaticTree === "function" ? translateStaticTree(manualWin) : () => {};
    const manualFrame = manualWin.querySelector("#mars-manual-frame");
    const manualDetach = manualWin.querySelector("#mars-manual-detach");
    let manualBaseUrl = "";

    function syncManualTheme() {
      if (!manualBaseUrl) return;
      manualFrame.contentWindow?.postMessage({
        type: "webmars:manual-theme",
        theme: getCurrentHelpThemeState().isDark ? "dark" : "light"
      }, new URL(manualBaseUrl).origin);
    }

    function openManual(url = "./manual/") {
      const target = new URL(url || "./manual/", globalScope.location.href);
      if (!["http:", "https:"].includes(target.protocol)) return;
      // Config normalizes service URLs without a trailing slash. A static
      // directory needs it so the Manual's relative modules resolve below it.
      if (!target.pathname.endsWith("/") && !/\.[a-z0-9]+$/i.test(target.pathname)) target.pathname += "/";
      target.searchParams.delete("embedded");
      target.searchParams.delete("theme");
      if (target.href !== manualBaseUrl) {
        manualBaseUrl = target.href;
        manualDetach.href = manualBaseUrl;
        target.searchParams.set("embedded", "1");
        target.searchParams.set("theme", getCurrentHelpThemeState().isDark ? "dark" : "light");
        manualFrame.src = target.href;
      }
      refreshManualTranslations();
      windowManager.show(manualWin.id);
    }

    manualFrame.addEventListener("load", () => {
      syncManualTheme();
      const updateManualLink = () => {
        const target = new URL(manualFrame.contentWindow.location.href);
        if (!["http:", "https:"].includes(target.protocol)) return;
        target.searchParams.delete("embedded");
        target.searchParams.delete("theme");
        manualDetach.href = target.href;
      };
      try {
        manualFrame.contentWindow.addEventListener("hashchange", updateManualLink);
        updateManualLink();
      } catch { /* Separate-origin manuals keep their configured public URL. */ }
    });
    globalScope.addEventListener("webmars:theme-changed", syncManualTheme);

    desktop.appendChild(helpWin);
    desktop.appendChild(aboutWin);
    desktop.appendChild(docWin);
    windowManager.registerWindow(helpWin);
    windowManager.registerWindow(aboutWin);
    windowManager.registerWindow(docWin);

    const refreshHelpWindowTranslations = typeof translateStaticTree === "function" ? translateStaticTree(helpWin) : () => {};
    const refreshAboutWindowTranslations = typeof translateStaticTree === "function" ? translateStaticTree(aboutWin) : () => {};
    const refreshDocumentWindowTranslations = typeof translateStaticTree === "function" ? translateStaticTree(docWin) : () => {};

    const helpTitleNode = helpWin.querySelector(".window-title");
    const helpTopTabsNode = helpWin.querySelector("#mars-help-top-tabs");
    const helpBodyNode = helpWin.querySelector("#mars-help-body");
    const helpCloseButton = helpWin.querySelector("#mars-help-close");
    const aboutTitleNode = aboutWin.querySelector(".window-title");
    const aboutHostNode = aboutWin.querySelector("#mars-help-about-host");
    const aboutCloseButton = aboutWin.querySelector("#mars-help-about-close");
    const docTitleNode = docWin.querySelector(".window-title");
    const docUrlNode = docWin.querySelector("#mars-help-doc-url");
    const docFrameNode = docWin.querySelector("#mars-help-doc-frame");
    const docCloseButton = docWin.querySelector("#mars-help-doc-close");
    const docTitleCloseButton = docWin.querySelector('[data-win-action="close"]');

    const state = {
      sectionId: "mips",
      pages: {
        webmars: "info",
        mips: "basic",
        mars: "intro",
        license: "main",
        bugs: "main",
        ack: "main",
        song: "main"
      },
      renderToken: 0,
      aboutToken: 0,
      docToken: 0,
      mipsSplitRatio: 0.22,
      docUrl: "",
      docTitle: DOC_VIEWER_TITLE
    };

    function postMarsError(message) {
      if (!messagesPane || typeof messagesPane.postMars !== "function") return;
      messagesPane.postMars(`${translate(message)}\n`, { translate: false });
    }

    function applyMipsSplit(layout) {
      if (!(layout instanceof HTMLElement)) return;
      const totalHeight = Math.max(220, layout.clientHeight || layout.getBoundingClientRect().height || 0);
      const topHeight = Math.max(96, Math.min(Math.round(totalHeight * 0.48), Math.round(totalHeight * state.mipsSplitRatio)));
      layout.style.gridTemplateRows = `${topHeight}px 6px minmax(0, 1fr)`;
    }

    function scheduleMipsSplit(layout) {
      if (!(layout instanceof HTMLElement)) return;
      requestAnimationFrame(() => {
        if (!layout.isConnected) return;
        applyMipsSplit(layout);
      });
    }

    let activeMipsResizeObserver = null;

    function bindMipsDivider(layout, divider) {
      if (!(layout instanceof HTMLElement) || !(divider instanceof HTMLElement)) return;
      scheduleMipsSplit(layout);
      if (activeMipsResizeObserver) {
        activeMipsResizeObserver.disconnect();
        activeMipsResizeObserver = null;
      }
      if (typeof ResizeObserver === "function") {
        const observer = new ResizeObserver(() => {
          if (!layout.isConnected) {
            observer.disconnect();
            if (activeMipsResizeObserver === observer) activeMipsResizeObserver = null;
            return;
          }
          scheduleMipsSplit(layout);
        });
        observer.observe(layout);
        activeMipsResizeObserver = observer;
      }
      divider.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        const startY = event.clientY;
        const currentRows = layout.style.gridTemplateRows.split(" ");
        const initialTop = Number.parseFloat(currentRows[0] || "132") || 132;

        const onPointerMove = (moveEvent) => {
          const totalHeight = Math.max(220, layout.clientHeight || layout.getBoundingClientRect().height || 0);
          const nextTop = Math.max(96, Math.min(Math.round(totalHeight * 0.48), initialTop + (moveEvent.clientY - startY)));
          state.mipsSplitRatio = nextTop / totalHeight;
          applyMipsSplit(layout);
        };

        const stop = () => {
          document.removeEventListener("pointermove", onPointerMove);
          document.removeEventListener("pointerup", stop);
          document.removeEventListener("pointercancel", stop);
        };

        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", stop, { once: true });
        document.addEventListener("pointercancel", stop, { once: true });
      });
    }

    function renderLoading(host) {
      if (!(host instanceof HTMLElement)) return;
      host.innerHTML = `<div class="mars-help-loading-wrap"><pre class="mars-help-loading">${escape(translate("Loading..."))}</pre></div>`;
    }

    function renderError(host, message) {
      if (!(host instanceof HTMLElement)) return;
      host.innerHTML = `<div class="mars-help-error-wrap"><pre class="mars-help-error">${escape(translate(message))}</pre></div>`;
    }

    function wirePageTabs(container, sectionId) {
      container.querySelectorAll("[data-help-page]").forEach((button) => {
        button.addEventListener("click", () => {
          const pageId = button.getAttribute("data-help-page") || "";
          state.pages[sectionId] = pageId;
          void renderHelpWindow();
        });
      });
    }

    function wireSectionTabs() {
      helpTopTabsNode.querySelectorAll("[data-help-section]").forEach((button) => {
        button.addEventListener("click", () => {
          const sectionId = button.getAttribute("data-help-section") || "";
          state.sectionId = helpResources.getSection(sectionId).id;
          void renderHelpWindow();
        });
      });
    }

    async function renderGeneratedList(host, page, token) {
      renderLoading(host);
      const reference = await helpResources.getReference();
      if (token !== state.renderToken) return;
      const items = reference?.[page.listKey] || [];
      host.innerHTML = `<div class="mars-help-panel-fill">${renderReferenceList(items, page.listKey)}</div>`;
    }

    async function renderTextPage(host, page, token) {
      renderLoading(host);
      const path = await helpResources.resolvePath(page.file);
      if (token !== state.renderToken) return;
      try {
        const text = await loadTextResource(path);
        if (token !== state.renderToken) return;
        host.innerHTML = `
          <div class="mars-help-text-wrap">
            <pre class="mars-help-text">${escape(text)}</pre>
          </div>
        `;
      } catch {
        if (token !== state.renderToken) return;
        renderError(host, "Failed to load this help page.");
        postMarsError("[error] Failed to load selected help file.");
      }
    }

    async function renderHtmlPage(host, page, token) {
      renderLoading(host);
      const path = await helpResources.resolvePath(page.file);
      if (token !== state.renderToken) return;
      host.innerHTML = `<div class="mars-help-panel-fill"><iframe class="mars-help-frame" title="${escape(translate(page.label))}"></iframe></div>`;
      const frame = host.querySelector("iframe");
      if (!(frame instanceof HTMLIFrameElement)) return;
      bindHelpFrameLinks(frame, openDocument);
      frame.addEventListener("error", () => {
        postMarsError("[error] Failed to load selected help file.");
      });
      frame.src = path;
    }

    async function renderPage(host, page, token) {
      if (token !== state.renderToken) return;
      try {
        if (page.type === "generated-list") {
          await renderGeneratedList(host, page, token);
        } else if (page.type === "text") {
          await renderTextPage(host, page, token);
        } else if (page.type === "html") {
          await renderHtmlPage(host, page, token);
        } else {
          renderError(host, "This help page type is not implemented.");
        }
      } catch {
        if (token !== state.renderToken) return;
        renderError(host, "Failed to load this help page.");
        postMarsError("[error] Failed to load selected help file.");
      }
    }

    async function renderHelpWindow() {
      const token = ++state.renderToken;
      const section = helpResources.getSection(state.sectionId);
      const page = helpResources.getPage(section, state.pages[section.id]);

      helpTitleNode.textContent = translate(MARS_HELP_TITLE);
      helpTopTabsNode.innerHTML = renderTopTabs(section.id);
      wireSectionTabs();

      if (section.kind === "mips") {
        helpBodyNode.innerHTML = `
          <div class="mars-help-mips-layout" id="mars-help-mips-layout">
            <div class="mars-help-mips-remarks-wrap">${renderMipsRemarks()}</div>
            <div class="mars-help-mips-divider" id="mars-help-mips-divider"></div>
            <div class="mars-help-panel-shell">
              <div class="mars-help-tab-row mars-help-subtab-row" id="mars-help-sub-tabs">${renderSubTabs(section, page.id)}</div>
              <div class="mars-help-panel-host" id="mars-help-panel-host"></div>
            </div>
          </div>
        `;
        bindMipsDivider(
          helpBodyNode.querySelector("#mars-help-mips-layout"),
          helpBodyNode.querySelector("#mars-help-mips-divider")
        );
      } else {
        const singlePage = section.pages.length <= 1 ? " single-page" : "";
        helpBodyNode.innerHTML = `
          <div class="mars-help-panel-shell${singlePage}">
            ${section.pages.length > 1 ? `<div class="mars-help-tab-row mars-help-subtab-row" id="mars-help-sub-tabs">${renderSubTabs(section, page.id)}</div>` : ""}
            <div class="mars-help-panel-host" id="mars-help-panel-host"></div>
          </div>
        `;
      }

      const subTabsNode = helpBodyNode.querySelector("#mars-help-sub-tabs");
      if (subTabsNode instanceof HTMLElement) wirePageTabs(subTabsNode, section.id);
      const host = helpBodyNode.querySelector("#mars-help-panel-host");
      if (!(host instanceof HTMLElement)) return;

      await renderPage(host, page, token);
      if (token !== state.renderToken) return;
    }

    async function renderAboutWindow() {
      const token = ++state.aboutToken;
      aboutTitleNode.textContent = translate(ABOUT_MARS_TITLE);
      if (!(aboutHostNode instanceof HTMLElement)) return;
      renderLoading(aboutHostNode);
      try {
        const path = await helpResources.resolvePath(ABOUT_INFO_PAGE_FILE);
        if (token !== state.aboutToken) return;
        aboutHostNode.innerHTML = `<div class="mars-help-panel-fill"><iframe class="mars-help-frame" title="${escape(translate("Info"))}"></iframe></div>`;
        const frame = aboutHostNode.querySelector("iframe");
        if (!(frame instanceof HTMLIFrameElement)) return;
        bindHelpFrameLinks(frame, openDocument);
        frame.addEventListener("error", () => {
          postMarsError("[error] Failed to load selected help file.");
        });
        frame.src = globalScope.WebMarsAppVersion?.withVersion(path) || path;
      } catch {
        if (token !== state.aboutToken) return;
        renderError(aboutHostNode, "Failed to load this help page.");
        postMarsError("[error] Failed to load selected help file.");
      }
    }

    async function openDocument(pathOrFile, title = DOC_VIEWER_TITLE, options = {}) {
      const token = ++state.docToken;
      const resolvedUrl = await helpResources.resolvePath(pathOrFile, options);
      if (token !== state.docToken || !resolvedUrl) return;
      const resolvedTitle = String(title || options.viewerTitle || DOC_VIEWER_TITLE).trim() || DOC_VIEWER_TITLE;
      state.docTitle = resolvedTitle;
      state.docUrl = resolvedUrl;
      docTitleNode.textContent = translate(state.docTitle || DOC_VIEWER_TITLE);
      docUrlNode.value = resolvedUrl;
      docFrameNode.src = resolvedUrl;
      windowManager.show(docWin.id);
    }

    function cancelPendingDocumentOpen() {
      state.docToken += 1;
    }

    bindHelpFrameLinks(docFrameNode, openDocument);
    docFrameNode.addEventListener("error", () => {
      postMarsError("[error] Failed to load selected help document.");
    });

    helpCloseButton.addEventListener("click", () => windowManager.hide(helpWin.id));
    aboutCloseButton.addEventListener("click", () => windowManager.hide(aboutWin.id));
    docCloseButton.addEventListener("click", () => {
      cancelPendingDocumentOpen();
      windowManager.hide(docWin.id);
    });
    // The window manager's close action is delegated to the same button. Run
    // cancellation during capture so a pending URL resolution cannot reopen it.
    docTitleCloseButton?.addEventListener("click", cancelPendingDocumentOpen, { capture: true });

    window.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      if (!manualWin.classList.contains("window-hidden")) {
        windowManager.hide(manualWin.id);
        return;
      }
      if (!docWin.classList.contains("window-hidden")) {
        cancelPendingDocumentOpen();
        windowManager.hide(docWin.id);
        return;
      }
      if (!aboutWin.classList.contains("window-hidden")) {
        windowManager.hide(aboutWin.id);
        return;
      }
      if (!helpWin.classList.contains("window-hidden")) {
        windowManager.hide(helpWin.id);
      }
    });

    return {
      open(sectionId = "mips", pageId = "basic") {
        const section = helpResources.getSection(sectionId);
        state.sectionId = section.id;
        state.pages[section.id] = helpResources.getPage(section, pageId).id;
        void renderHelpWindow();
        windowManager.show(helpWin.id);
      },
      openAbout() {
        void renderAboutWindow();
        refreshAboutWindowTranslations();
        windowManager.show(aboutWin.id);
      },
      openDocument,
      openManual,
      close() {
        windowManager.hide(helpWin.id);
      },
      refreshTranslations() {
        refreshHelpWindowTranslations();
        refreshAboutWindowTranslations();
        refreshDocumentWindowTranslations();
        refreshManualTranslations();
        helpTitleNode.textContent = translate(MARS_HELP_TITLE);
        aboutTitleNode.textContent = translate(ABOUT_MARS_TITLE);
        docTitleNode.textContent = translate(state.docTitle || DOC_VIEWER_TITLE);
        docUrlNode.value = state.docUrl || "";
        if (!helpWin.classList.contains("window-hidden")) {
          void renderHelpWindow();
        }
        if (!aboutWin.classList.contains("window-hidden")) {
          void renderAboutWindow();
        }
      }
    };
  };
})();
