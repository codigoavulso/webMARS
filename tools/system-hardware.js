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

  const STYLE_ID = "mars-web-tool-system-hardware-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .shw-tool { display:flex; flex-direction:column; gap:8px; height:100%; box-sizing:border-box; padding:8px; font:12px "Segoe UI", Tahoma, sans-serif; color:var(--text); overflow:hidden; }
      .shw-status { border:1px solid var(--line); background:var(--surface-inset); padding:6px 8px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; font:11px Consolas, "Courier New", monospace; }
      .shw-badge { font-weight:700; color:var(--text-heading); }
      .shw-badge.shw-on { color:var(--accent-strong); }
      .shw-badge.shw-off { color:var(--warn); }
      .shw-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
      .shw-card { border:1px solid var(--line); background:var(--surface-raised); padding:8px; display:flex; flex-direction:column; gap:6px; min-width:0; }
      .shw-card > h4 { margin:0; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--text-soft); display:flex; align-items:center; justify-content:space-between; gap:6px; }
      .shw-kv { width:100%; border-collapse:collapse; font:11px Consolas, "Courier New", monospace; }
      .shw-kv th, .shw-kv td { border:1px solid var(--line); padding:2px 5px; text-align:left; }
      .shw-kv th { background:var(--surface-inset); color:var(--text-soft); font-weight:700; }
      .shw-kv td.shw-val { text-align:right; color:var(--text-heading); }
      .shw-actions { display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
      .shw-tlb-wrap { flex:1; min-height:110px; overflow:auto; border:1px solid var(--line); background:var(--surface); }
      .shw-tlb { width:100%; border-collapse:collapse; font:11px Consolas, "Courier New", monospace; }
      .shw-tlb th, .shw-tlb td { border:1px solid var(--line); padding:2px 5px; text-align:right; white-space:nowrap; }
      .shw-tlb th { position:sticky; top:0; background:var(--surface-inset); color:var(--text-soft); font-weight:700; z-index:1; }
      .shw-tlb tr.shw-valid td { color:var(--text-heading); }
      .shw-tlb tr.shw-empty td { color:var(--text-faint); }
      .shw-check { display:inline-flex; align-items:center; gap:4px; font-weight:400; text-transform:none; letter-spacing:0; color:var(--text-muted); }
      .shw-note { font-size:11px; color:var(--text-muted); }
      .shw-footer { margin-top:auto; display:flex; align-items:center; gap:8px; justify-content:flex-end; }
      .shw-footer .tool-btn { min-width:100px; }
      @media (prefers-reduced-motion: no-preference) {
        .shw-card, .shw-badge { transition:color .12s ease, border-color .12s ease; }
      }
      @media (max-width: 720px) {
        .shw-grid { grid-template-columns:minmax(0, 1fr); }
      }
    `;
    document.head.appendChild(style);
  }

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  }

  function toHex16(value) {
    return `0x${((value >>> 0) & 0xffff).toString(16).padStart(4, "0")}`;
  }

  function toHexByte(value) {
    return `0x${((value >>> 0) & 0xff).toString(16).padStart(2, "0")}`;
  }

  function readSummary(ctx, snapshot) {
    if (typeof ctx.engine?.getSystemStateSummary === "function") {
      return ctx.engine.getSystemStateSummary();
    }
    if (snapshot?.systemSummary && typeof snapshot.systemSummary === "object") {
      return snapshot.systemSummary;
    }
    if (snapshot?.systemState && typeof snapshot.systemState === "object") {
      return snapshot.systemState;
    }
    return null;
  }

  host.register({
    id: "system-hardware",
    label: "MIPS32 System Hardware",
    create(ctx) {
      const shell = ctx.createToolWindowShell("system-hardware", "MIPS32 System Hardware", 920, 640, `
        <div class="shw-tool">
          <div class="shw-status">
            <span class="shw-badge shw-off" data-shw="mode-badge"></span>
            <span class="shw-note" data-shw="status-note"></span>
          </div>
          <div class="shw-grid">
            <div class="shw-card">
              <h4 data-shw="cpu-heading">CPU / Privilege / Timer</h4>
              <table class="shw-kv"><tbody data-shw="cpu-body"></tbody></table>
            </div>
            <div class="shw-card">
              <h4 data-shw="pic-heading">Interrupt Controller (PIC)</h4>
              <table class="shw-kv"><tbody data-shw="pic-body"></tbody></table>
            </div>
            <div class="shw-card">
              <h4 data-shw="uart-heading">UART 16550</h4>
              <table class="shw-kv"><tbody data-shw="uart-body"></tbody></table>
            </div>
            <div class="shw-card">
              <h4 data-shw="disk-heading">Block Disk Controller</h4>
              <table class="shw-kv"><tbody data-shw="disk-body"></tbody></table>
              <div class="shw-actions">
                <button class="tool-btn" data-shw="disk-load" type="button">Load Disk Image (.img)</button>
                <button class="tool-btn" data-shw="disk-export" type="button">Export Disk Image (.img)</button>
                <input type="file" data-shw="disk-file" accept=".img,.bin,.fs,application/octet-stream" hidden>
              </div>
            </div>
          </div>
          <div class="shw-card" style="flex:1; min-height:0;">
            <h4>
              <span data-shw="tlb-heading">TLB Entries</span>
              <label class="shw-check">
                <input type="checkbox" data-shw="tlb-valid-only" checked>
                <span data-shw="tlb-valid-label">Valid entries only</span>
              </label>
            </h4>
            <div class="shw-tlb-wrap">
              <table class="shw-tlb">
                <thead>
                  <tr data-shw="tlb-head"></tr>
                </thead>
                <tbody data-shw="tlb-body"></tbody>
              </table>
            </div>
          </div>
          <div class="shw-footer">
            <button class="tool-btn" data-shw="refresh" type="button">Refresh</button>
            <button class="tool-btn" data-shw="close" type="button">Close</button>
          </div>
        </div>
      `);

      const q = (key) => shell.root.querySelector(`[data-shw="${key}"]`);
      const modeBadge = q("mode-badge");
      const statusNote = q("status-note");
      const cpuHeading = q("cpu-heading");
      const cpuBody = q("cpu-body");
      const picHeading = q("pic-heading");
      const picBody = q("pic-body");
      const uartBody = q("uart-body");
      const diskHeading = q("disk-heading");
      const diskBody = q("disk-body");
      const diskLoadBtn = q("disk-load");
      const diskExportBtn = q("disk-export");
      const diskFileInput = q("disk-file");
      const tlbHeading = q("tlb-heading");
      const tlbValidOnly = q("tlb-valid-only");
      const tlbValidLabel = q("tlb-valid-label");
      const tlbHead = q("tlb-head");
      const tlbBody = q("tlb-body");
      const refreshBtn = q("refresh");
      const closeBtn = q("close");

      let lastSnapshot = null;

      function kvRows(pairs) {
        return pairs.map(([label, value]) => (
          `<tr><th>${escapeHtml(label)}</th><td class="shw-val">${escapeHtml(value)}</td></tr>`
        )).join("");
      }

      function renderTableHeaders() {
        if (!tlbHead) return;
        tlbHead.innerHTML = [
          t("Index"),
          "VPN2",
          t("Mask"),
          "ASID",
          "G",
          "EntryLo0",
          "EntryLo1"
        ].map((label) => `<th>${escapeHtml(label)}</th>`).join("");
      }

      function render(snapshot = lastSnapshot) {
        lastSnapshot = snapshot || null;
        const summary = readSummary(ctx, lastSnapshot);
        const active = Boolean(summary && (
          summary.systemMode || summary.timerActive || summary.mmuActive
          || summary.privilegeActive || summary.devicesActive
        ));
        if (modeBadge) {
          modeBadge.textContent = active
            ? t("MIPS32 System Mode: Active")
            : t("MIPS32 System Mode: Inactive");
          modeBadge.className = `shw-badge ${active ? "shw-on" : "shw-off"}`;
        }
        if (statusNote) {
          statusNote.textContent = active
            ? t("Hardware extensions active (COP0 timer, TLB, PIC, UART 16550, Block Disk).")
            : t("Enable MIPS32 System Mode in Settings to activate privileged hardware.");
        }

        const cop0 = Array.isArray(lastSnapshot?.cop0) ? lastSnapshot.cop0 : [];
        if (cpuBody) {
          cpuBody.innerHTML = kvRows([
            [t("Privilege"), summary?.kernelMode ? t("Kernel") : t("User")],
            ["EBase", toHex32(summary?.ebase ?? 0)],
            [t("Timer"), summary?.timerArmed ? (summary?.timerInterruptPending ? t("Pending IRQ") : t("Armed")) : t("Off")],
            ["Count ($9)", toHex32(cop0[9] ?? 0)],
            ["Compare ($11)", toHex32(cop0[11] ?? 0)],
            ["Status ($12)", toHex32(cop0[12] ?? 0)]
          ]);
        }

        if (picBody) {
          const pic = summary?.pic || {};
          picBody.innerHTML = kvRows([
            [t("Pending"), toHex16(pic.pending ?? 0)],
            [t("Enable"), toHex16(pic.enable ?? 0)],
            [t("Active"), toHex16(pic.active ?? 0)],
            [t("Threshold"), String(pic.threshold ?? 0)],
            [t("Nest depth"), String(pic.nestDepth ?? 0)]
          ]);
        }

        if (uartBody) {
          const uart = summary?.uart || {};
          uartBody.innerHTML = kvRows([
            [t("RX FIFO"), String(uart.rxCount ?? 0)],
            [t("TX Buffer"), String(uart.txCount ?? 0)],
            ["IER", toHexByte(uart.ier ?? 0)],
            ["LCR", toHexByte(uart.lcr ?? 0)],
            ["MCR", toHexByte(uart.mcr ?? 0)],
            [t("Overrun"), uart.overrun ? t("Yes") : t("None")]
          ]);
        }

        if (diskBody) {
          const disk = summary?.disk || {};
          diskBody.innerHTML = kvRows([
            [t("Capacity"), `${disk.capacity ?? 0} ${t("sectors")}`],
            [t("Used sectors"), String(disk.usedSectors ?? 0)],
            [t("Read-only"), disk.readOnly ? t("Yes") : t("Off")],
            ["LBA", String(disk.lba ?? 0)],
            ["DMA", toHex32(disk.dmaAddr ?? 0)],
            [t("Status"), toHex32(disk.status ?? 0)],
            [t("Error"), String(disk.error ?? 0)]
          ]);
        }

        if (tlbBody) {
          const entries = Array.isArray(summary?.tlbEntries) ? summary.tlbEntries : [];
          const onlyValid = tlbValidOnly?.checked === true;
          const rows = [];
          for (let i = 0; i < entries.length; i += 1) {
            const e = entries[i] || {};
            const valid = ((e.lo0 | 0) & 2) !== 0 || ((e.lo1 | 0) & 2) !== 0;
            if (onlyValid && !valid) continue;
            rows.push(
              `<tr class="${valid ? "shw-valid" : "shw-empty"}">`
              + `<td>${i}</td>`
              + `<td>${toHex32(e.vpn2 ?? 0)}</td>`
              + `<td>${toHex32(e.mask ?? 0)}</td>`
              + `<td>${toHexByte(e.asid ?? 0)}</td>`
              + `<td>${e.global ? "1" : "0"}</td>`
              + `<td>${toHex32(e.lo0 ?? 0)}</td>`
              + `<td>${toHex32(e.lo1 ?? 0)}</td>`
              + `</tr>`
            );
          }
          if (!rows.length) {
            rows.push(`<tr><td colspan="7" style="text-align:center;color:var(--text-faint);">${escapeHtml(t("No valid TLB entries."))}</td></tr>`);
          }
          tlbBody.innerHTML = rows.join("");
        }
      }

      function refreshUiText() {
        shell.refreshTranslations?.();
        if (cpuHeading) cpuHeading.textContent = t("CPU / Privilege / Timer");
        if (picHeading) picHeading.textContent = t("Interrupt Controller (PIC)");
        if (diskHeading) diskHeading.textContent = t("Block Disk Controller");
        if (diskLoadBtn) diskLoadBtn.textContent = t("Load Disk Image (.img)");
        if (diskExportBtn) diskExportBtn.textContent = t("Export Disk Image (.img)");
        if (tlbHeading) tlbHeading.textContent = t("TLB Entries");
        if (tlbValidLabel) tlbValidLabel.textContent = t("Valid entries only");
        if (refreshBtn) refreshBtn.textContent = t("Refresh");
        if (closeBtn) closeBtn.textContent = t("Close");
        renderTableHeaders();
        render(lastSnapshot);
      }

      function handleDiskFileSelected(event) {
        const input = event?.target;
        const file = input?.files?.[0];
        if (!file || typeof ctx.engine?.attachBlockDiskImage !== "function") return;
        const MAX_DISK_IMAGE_BYTES = 32 * 1024 * 1024;
        if (file.size > MAX_DISK_IMAGE_BYTES) {
          ctx.messagesPane?.postMars?.(`${t("[error] Failed to load file.")}\n`);
          if (input) input.value = "";
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          ctx.messagesPane?.postMars?.(`${t("[error] Failed to load file.")}\n`);
        };
        reader.onload = () => {
          const buf = reader.result;
          if (!(buf instanceof ArrayBuffer)) return;
          const bytes = new Uint8Array(buf);
          try {
            ctx.engine.attachBlockDiskImage(bytes);
            ctx.messagesPane?.postMars?.(`${t("[tool] Loaded disk image '{name}' ({bytes} bytes).", {
              name: file.name,
              bytes: bytes.length
            })}\n`);
            render(ctx.engine?.getSnapshot?.() || lastSnapshot);
          } catch {
            ctx.messagesPane?.postMars?.(`${t("[error] Failed to load file.")}\n`);
          }
        };
        reader.readAsArrayBuffer(file);
        if (input) input.value = "";
      }

      function handleDiskExport() {
        if (typeof ctx.engine?.exportBlockDiskImage !== "function") return;
        const bytes = ctx.engine.exportBlockDiskImage();
        const blob = new Blob([bytes], { type: "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "disk.img";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        ctx.messagesPane?.postMars?.(`${t("[tool] Exported disk image ({bytes} bytes).", {
          bytes: bytes.length
        })}\n`);
      }

      diskLoadBtn?.addEventListener("click", () => diskFileInput?.click());
      diskFileInput?.addEventListener("change", handleDiskFileSelected);
      diskExportBtn?.addEventListener("click", handleDiskExport);
      tlbValidOnly?.addEventListener("change", () => render(lastSnapshot));
      refreshBtn?.addEventListener("click", () => render(ctx.engine?.getSnapshot?.() || lastSnapshot));
      closeBtn?.addEventListener("click", () => {
        releaseSubscribed();
        shell.close();
      });

      let unsubscribeI18n = null;
      function ensureSubscribed() {
        if (!unsubscribeI18n) unsubscribeI18n = subscribeLanguageChange(refreshUiText);
      }
      function releaseSubscribed() {
        if (unsubscribeI18n) {
          unsubscribeI18n();
          unsubscribeI18n = null;
        }
      }
      ensureSubscribed();
      refreshUiText();

      return {
        root: shell.root,
        open() {
          ensureSubscribed();
          shell.open();
          render(ctx.engine?.getSnapshot?.() || lastSnapshot);
        },
        close() {
          releaseSubscribed();
          shell.close();
        },
        onSnapshot(snapshot) {
          render(snapshot);
        }
      };
    }
  });
})();
