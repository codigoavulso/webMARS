(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-bht-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .bht-tool { display:flex; flex-direction:column; gap:7px; height:100%; padding:8px 10px; box-sizing:border-box; font: 12px "Segoe UI", Tahoma, sans-serif; }
      .bht-tool h2 { margin:0; text-align:center; font-size:15px; font-weight:700; line-height:1.2; color:var(--text-heading); }
      .bht-row { display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:center; padding:4px 8px; border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); }
      .bht-row label { font-weight:600; font-size:11.5px; display:flex; align-items:center; gap:5px; }
      .bht-row select { min-width:72px; }
      .bht-main { display:grid; grid-template-columns:150px minmax(0, 1fr); gap:8px; min-height:0; flex:1; }
      .bht-info { display:flex; flex-direction:column; gap:6px; padding:8px; border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); align-self:start; }
      .bht-info label { font-weight:700; font-size:11px; color:var(--text-muted); }
      .bht-info input { width:100%; box-sizing:border-box; padding:3px 5px; border:1px solid var(--line); border-radius:3px; background:var(--surface); font:11px Consolas, monospace; }
      .bht-table-wrap { border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); overflow:auto; min-height:0; }
      .bht-table { width:100%; border-collapse:collapse; table-layout:fixed; font: 11px "Segoe UI", sans-serif; }
      .bht-table th, .bht-table td { border:1px solid var(--line); padding:2px 5px; text-align:center; }
      .bht-table th { position:sticky; top:0; background:var(--surface-inset); font-weight:700; }
      .bht-table tbody tr.active { outline:2px solid var(--row-active-ring); outline-offset:-2px; }
      .bht-table tbody tr.ok { background:var(--row-good); }
      .bht-table tbody tr.bad { background:var(--row-bad); }
      .bht-log-wrap { border:1px solid var(--line); border-radius:4px; display:flex; flex-direction:column; height:84px; flex:0 0 auto; overflow:hidden; }
      .bht-log-wrap .title { font-weight:700; font-size:11px; padding:2px 6px; border-bottom:1px solid var(--line); background:var(--window-bg); }
      .bht-log { width:100%; flex:1 1 auto; min-height:0; border:0; resize:none; padding:4px 6px; box-sizing:border-box; font-family:Consolas, monospace; font-size:11px; background:var(--surface); }
      .bht-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:4px; border-top:1px solid var(--line); }
      .bht-footer .ctrl { flex:1; text-align:center; font-size:11px; font-weight:600; color:var(--text-muted); }
      .bht-footer .tool-btn { min-width:96px; }
      .bht-footer .tool-btn[data-bht="connect"] { background:var(--accent); border-color:var(--accent-strong); color:var(--text-on-accent,#fff); font-weight:700; }

      /* In the app's stacked/mobile mode the inputs form a compact header and
         the complete predictor table gets the full width below it. */
      .desktop-stacked .bht-tool { gap:6px; padding:6px; }
      .desktop-stacked .bht-tool h2 { font-size:22px; line-height:1.1; }
      .desktop-stacked .bht-row {
        align-items:stretch;
        flex-wrap:wrap;
        gap:5px;
        overflow-x:hidden;
        padding-bottom:2px;
      }
      .desktop-stacked .bht-row label {
        flex:1 1 84px;
        min-width:0;
        flex-direction:column;
        align-items:stretch;
        gap:2px;
        font-size:11px;
      }
      .desktop-stacked .bht-row select { width:100%; min-width:0; }
      .desktop-stacked .bht-main {
        grid-template-columns:minmax(0, 1fr);
        grid-template-rows:auto minmax(150px, 1fr);
        gap:6px;
      }
      .desktop-stacked .bht-info {
        display:grid;
        grid-template-columns:auto minmax(0, 1fr);
        gap:4px 7px;
        align-items:center;
      }
      .desktop-stacked .bht-info input { min-width:0; }
      .desktop-stacked .bht-table-wrap { width:100%; }
      .desktop-stacked .bht-log-wrap { min-height:84px; }
      .desktop-stacked .bht-footer { gap:5px; overflow-x:auto; }
      .desktop-stacked .bht-footer .ctrl { display:none; }
      .desktop-stacked .bht-footer .tool-btn { min-width:max-content; flex:1 0 auto; }
    `;
    document.head.appendChild(style);
  }

  const BRANCH_OPS = new Set([
    "beq", "bne", "bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal",
    "beql", "bnel", "bgtzl", "blezl", "bltzl", "bgezl", "bltzall", "bgezall",
    "bc1t", "bc1f"
  ]);

  function toHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, "0")}`;
  }

  function parseTokens(statement) {
    if (!statement) return [];
    const cleaned = String(statement).split("#")[0].trim();
    if (!cleaned) return [];
    return cleaned.split(/[\s,]+/).filter(Boolean);
  }

  class BHTEntry {
    constructor(historySize, initTake) {
      this.prediction = Boolean(initTake);
      this.history = Array.from({ length: historySize }, () => Boolean(initTake));
      this.correct = 0;
      this.incorrect = 0;
    }

    update(branchTaken) {
      for (let i = 0; i < this.history.length - 1; i += 1) {
        this.history[i] = this.history[i + 1];
      }
      this.history[this.history.length - 1] = Boolean(branchTaken);

      if (branchTaken === this.prediction) {
        this.correct += 1;
        return;
      }

      this.incorrect += 1;
      const allMatch = this.history.every((entry) => entry === Boolean(branchTaken));
      if (allMatch) this.prediction = !this.prediction;
    }

    precision() {
      const total = this.correct + this.incorrect;
      return total === 0 ? 0 : (this.correct * 100) / total;
    }

    historyText() {
      return this.history.map((v) => (v ? "T" : "NT")).join(", ");
    }

    predictionText() {
      return this.prediction ? t("TAKE") : t("NOT TAKE");
    }
  }

  // Original MARS tool: Ingo Kofler.
  host.register({
    id: "bht-simulator",
    label: "BHT Simulator",
    create(ctx) {
      const shell = ctx.createToolWindowShell("bht-simulator", "BHT Simulator", 760, 560, `
        <div class="bht-tool">
          <h2>Branch History Table Simulator</h2>
          <div class="bht-row">
            <label># of BHT entries
              <select data-bht="entries">
                <option value="8">8</option>
                <option value="16" selected>16</option>
                <option value="32">32</option>
              </select>
            </label>
            <label>BHT history size
              <select data-bht="history">
                <option value="1" selected>1</option>
                <option value="2">2</option>
              </select>
            </label>
            <label>Initial value
              <select data-bht="init">
                <option value="nt" selected>NOT TAKE</option>
                <option value="t">TAKE</option>
              </select>
            </label>
          </div>
          <div class="bht-main">
            <div class="bht-info">
              <label for="bht-instruction">Instruction</label>
              <input id="bht-instruction" data-bht="instruction" readonly>
              <label for="bht-address">@ Address</label>
              <input id="bht-address" data-bht="address" readonly>
              <label for="bht-index">-&gt; Index</label>
              <input id="bht-index" data-bht="index" readonly>
            </div>
            <div class="bht-table-wrap">
              <table class="bht-table">
                <thead>
                  <tr><th>Index</th><th>History</th><th>Prediction</th><th>Correct</th><th>Incorrect</th><th>Precision</th></tr>
                </thead>
                <tbody data-bht="rows"></tbody>
              </table>
            </div>
          </div>
          <div class="bht-log-wrap">
            <label class="title" for="bht-log">Log</label>
            <textarea class="bht-log" id="bht-log" data-bht="log" readonly></textarea>
          </div>
          <div class="bht-footer">
            <button class="tool-btn" data-bht="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-bht="reset" type="button">Reset</button>
            <button class="tool-btn" data-bht="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const entriesSelect = root.querySelector("[data-bht='entries']");
      const historySelect = root.querySelector("[data-bht='history']");
      const initSelect = root.querySelector("[data-bht='init']");
      const instructionField = root.querySelector("[data-bht='instruction']");
      const addressField = root.querySelector("[data-bht='address']");
      const indexField = root.querySelector("[data-bht='index']");
      const rowsBody = root.querySelector("[data-bht='rows']");
      const logArea = root.querySelector("[data-bht='log']");
      const connectButton = root.querySelector("[data-bht='connect']");
      const resetButton = root.querySelector("[data-bht='reset']");
      const closeButton = root.querySelector("[data-bht='close']");

      const escapeHtml = typeof ctx.escapeHtml === "function"
        ? ctx.escapeHtml
        : (value) => String(value ?? "").replace(/[&<>\"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
          })[character]);

      let connected = false;
      let entries = 16;
      let historySize = 1;
      let initTake = false;
      let model = [];
      let activeIndex = null;
      let activeClass = "";
      let logLines = [];
      let logHead = 0;
      let lastRuntimeRevision = null;
      let activeHistoryDelta = null;
      let currentInstruction = "";
      let currentAddress = "";
      let currentIndex = "";
      let runtimeRenderQueued = false;
      const MAX_LOG_LINES = 1000;
      const MAX_LOGGED_BRANCHES_PER_BATCH = 128;
      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          if (!delta) return;
          if (delta.entry && delta.entryIndex >= 0 && delta.entryIndex < model.length) {
            const entry = model[delta.entryIndex];
            entry.prediction = delta.entry.prediction === true;
            entry.history = Array.isArray(delta.entry.history) ? [...delta.entry.history] : [];
            entry.correct = delta.entry.correct | 0;
            entry.incorrect = delta.entry.incorrect | 0;
          }
          if (Array.isArray(delta.removedLog) && delta.removedLog.length) {
            logLines = [...delta.removedLog, ...logLines.slice(logHead)];
            logHead = 0;
          }
          const restoredLength = Math.min(
            logLines.length - logHead,
            Math.max(0, delta.logLength | 0)
          );
          logLines.length = logHead + restoredLength;
          currentInstruction = String(delta.instruction || "");
          currentAddress = String(delta.address || "");
          currentIndex = String(delta.index || "");
          activeIndex = Number.isFinite(delta.activeIndex) ? (delta.activeIndex | 0) : null;
          activeClass = String(delta.activeClass || "");
          renderInstructionInfo();
          flushLog();
          renderTable();
        }
      });

      function flushLog() {
        const visibleLines = logLines.slice(logHead);
        logArea.value = visibleLines.length ? `${visibleLines.join("\n")}\n` : "";
        logArea.scrollTop = logArea.scrollHeight;
      }

      function appendLog(line) {
        if (!line) return;
        logLines.push(String(line));
        if (logLines.length - logHead > MAX_LOG_LINES) {
          const removed = logLines[logHead];
          logHead += 1;
          if (activeHistoryDelta && Array.isArray(activeHistoryDelta.removedLog)) {
            activeHistoryDelta.removedLog.push(removed);
          }
        }
        if (logHead >= MAX_LOG_LINES && logHead * 2 >= logLines.length) {
          logLines = logLines.slice(logHead);
          logHead = 0;
        }
      }

      function renderTable() {
        rowsBody.innerHTML = model.map((entry, index) => {
          const classes = [];
          if (index === activeIndex) {
            classes.push("active");
            if (activeClass) classes.push(activeClass);
          }
          return `<tr class="${classes.join(" ")}">
            <td>${index}</td>
            <td>${entry.historyText()}</td>
            <td>${escapeHtml(entry.predictionText())}</td>
            <td>${entry.correct}</td>
            <td>${entry.incorrect}</td>
            <td>${entry.precision().toLocaleString((typeof i18n !== "undefined" && i18n?.getLanguage?.()) || undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          </tr>`;
        }).join("");
      }

      function renderInstructionInfo() {
        instructionField.value = currentInstruction;
        addressField.value = currentAddress;
        indexField.value = currentIndex;
      }

      function scheduleRuntimeRender() {
        if (runtimeRenderQueued) return;
        runtimeRenderQueued = true;
        requestAnimationFrame(() => {
          runtimeRenderQueued = false;
          renderInstructionInfo();
          flushLog();
          renderTable();
        });
      }

      function clearInstructionInfo(shouldRender = true) {
        currentInstruction = "";
        currentAddress = "";
        currentIndex = "";
        activeIndex = null;
        activeClass = "";
        if (shouldRender) {
          renderInstructionInfo();
          renderTable();
        }
      }

      function resetModel() {
        history.clear(Number(ctx.engine?.steps) | 0);
        entries = Number.parseInt(entriesSelect.value, 10) || 16;
        historySize = Number.parseInt(historySelect.value, 10) || 1;
        initTake = initSelect.value === "t";
        model = Array.from({ length: entries }, () => new BHTEntry(historySize, initTake));
        logLines = [];
        logHead = 0;
        flushLog();
        clearInstructionInfo();
      }

      function processRuntimeInstruction(event, shouldRender = true, retainHistory = true, captureLog = true) {
        const statement = String(event?.executedInstruction || "").trim();
        const opcode = String(
          event?.opcode
          || event?.instructionTokens?.[0]
          || parseTokens(statement)[0]
          || ""
        ).toLowerCase();
        if (!BRANCH_OPS.has(opcode)) {
          clearInstructionInfo(shouldRender);
          if (shouldRender) flushLog();
          return;
        }
        const delta = retainHistory
          ? {
              instruction: currentInstruction,
              address: currentAddress,
              index: currentIndex,
              activeIndex,
              activeClass,
              logLength: logLines.length - logHead,
              removedLog: [],
              entryIndex: -1,
              entry: null
            }
          : null;
        if (delta) history.record(event.stepAfter | 0, delta);
        activeHistoryDelta = delta;

        const address = event.executedAddress >>> 0;
        const branchTaken = Number.isFinite(event.controlTransferTarget);
        const targetAddress = branchTaken ? (event.controlTransferTarget >>> 0) : null;
        const idx = ((address >>> 2) % entries) >>> 0;
        const entry = model[idx];
        if (delta) {
          delta.entryIndex = idx;
          delta.entry = {
            prediction: entry.prediction,
            history: [...entry.history],
            correct: entry.correct,
            incorrect: entry.incorrect
          };
        }
        const prediction = entry.prediction;
        const correct = prediction === branchTaken;

        currentInstruction = statement || opcode;
        currentAddress = toHex32(address);
        currentIndex = String(idx);
        activeIndex = idx;
        activeClass = "";
        if (captureLog) {
          appendLog(t("instruction {statement} at address {address}, maps to index {index}", {
            statement: statement || opcode,
            address: toHex32(address),
            index: idx
          }));
          if (targetAddress != null) appendLog(t("branches to address {address}", { address: toHex32(targetAddress) }));
          appendLog(t("prediction is: {prediction}...", { prediction: t(prediction ? "take" : "do not take") }));
        }
        entry.update(branchTaken);
        activeClass = correct ? "ok" : "bad";
        if (captureLog) {
          appendLog(t("branch {outcome}, prediction was {result}", {
            outcome: t(branchTaken ? "taken" : "not taken"),
            result: t(correct ? "correct" : "incorrect")
          }));
          appendLog("");
        }
        activeHistoryDelta = null;
        if (shouldRender) {
          renderInstructionInfo();
          flushLog();
          renderTable();
        }
      }

      // The connect label is rewritten at runtime, so the shell's static-tree
      // pass cannot keep it in the current language on its own.
      function refreshToolText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
        // The prediction column is rebuilt from the model, so it needs a repaint
        // rather than the shell's static-tree pass.
        renderTable();
      }

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshToolText();
        ctx.messagesPane.postMars(t("[tool] BHT Simulator {state}.", { state: connected ? t("connected") : t("disconnected") }));
        if (!connected) clearInstructionInfo();
      });

      [entriesSelect, historySelect, initSelect].forEach((input) => {
        input.addEventListener("change", resetModel);
      });

      resetButton.addEventListener("click", () => {
        resetModel();
      });

      closeButton.addEventListener("click", shell.close);

      resetModel();

      subscribeLanguageChange(refreshToolText);
      refreshToolText();

      return {
        isConnected: () => connected,
        open: shell.open,
        close: shell.close,
        onRuntimeEvent(event, delivery = {}) {
          if (!connected || !event) return;
          if (event.type === "backstep") {
            history.rewind(event.stepAfter | 0);
            return;
          }
          if (event.type !== "instruction") return;
          processRuntimeInstruction(
            event,
            delivery.isLast !== false,
            delivery.retainHistory !== false
          );
          history.pruneBefore(event.historyStartStep | 0);
        },
        onRuntimeEventBatch(events, batch = {}) {
          if (!connected || !Array.isArray(events)) return;
          const historyStart = Number.isFinite(batch.finalHistoryStartStep)
            ? Math.max(0, batch.finalHistoryStartStep | 0)
            : null;
          let loggedBranchesRemaining = MAX_LOGGED_BRANCHES_PER_BATCH;
          let branchCount = 0;
          let firstLoggedIndex = events.length;
          for (let index = events.length - 1; index >= 0; index -= 1) {
            const event = events[index];
            const opcode = String(
              event?.opcode
              || event?.instructionTokens?.[0]
              || parseTokens(event?.executedInstruction)[0]
              || ""
            ).toLowerCase();
            if (!BRANCH_OPS.has(opcode)) continue;
            branchCount += 1;
            if (loggedBranchesRemaining > 0) {
              firstLoggedIndex = index;
              loggedBranchesRemaining -= 1;
            }
          }
          const omittedBranches = Math.max(0, branchCount - MAX_LOGGED_BRANCHES_PER_BATCH);
          if (omittedBranches > 0) {
            appendLog(`[${omittedBranches} earlier branch events processed without individual log lines]`);
          }
          events.forEach((event, index) => {
            if (!event) return;
            if (event.type === "backstep") {
              history.rewind(event.stepAfter | 0);
              return;
            }
            if (event.type !== "instruction") return;
            const step = event.stepAfter | 0;
            processRuntimeInstruction(
              event,
              false,
              historyStart == null || step > historyStart,
              index >= firstLoggedIndex
            );
          });
          if (historyStart != null) history.pruneBefore(historyStart);
          scheduleRuntimeRender();
        },
        onSnapshot(snapshot) {
          if (!snapshot) return;
          const revision = snapshot.runtimeRevision >>> 0;
          if (lastRuntimeRevision !== null && lastRuntimeRevision !== revision) {
            resetModel();
          }
          lastRuntimeRevision = revision;
        },
        onBackstep(event) {
          if (!connected || !event) return;
          history.rewind(event.stepAfter | 0);
          scheduleRuntimeRender();
        }
      };
    }
  });
})();
