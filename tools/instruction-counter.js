(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-instruction-counter-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .icount-tool { display:flex; flex-direction:column; gap:8px; height:100%; padding:10px 12px; box-sizing:border-box; font:12px "Segoe UI", Tahoma, sans-serif; }
      .icount-title { font-size:14px; font-weight:700; color:var(--text-heading); margin:0; }
      .icount-grid { display:grid; grid-template-columns:auto 84px minmax(0, 1fr); align-items:center; gap:7px 10px; }
      .icount-grid label { font-weight:700; text-align:right; color:var(--text); white-space:nowrap; }
      .icount-grid input { width:100%; box-sizing:border-box; padding:4px 6px; border:1px solid var(--line); border-radius:3px; background:var(--surface-raised); font:700 12px Consolas, monospace; text-align:right; }
      .icount-bar { width:100%; height:22px; border:1px solid var(--line); border-radius:3px; background:var(--surface-muted); position:relative; overflow:hidden; }
      .icount-fill { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(90deg, var(--bar-hi), var(--bar-lo)); }
      .icount-fill[data-ic-fill="r"] { background:linear-gradient(90deg, #42a5f5, #1e88e5); }
      .icount-fill[data-ic-fill="i"] { background:linear-gradient(90deg, #66bb6a, #43a047); }
      .icount-fill[data-ic-fill="j"] { background:linear-gradient(90deg, #ffa726, #fb8c00); }
      .icount-bar span { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:var(--text); font:700 11px Consolas, monospace; text-shadow:0 0 3px var(--surface), 0 0 3px var(--surface); }
      .icount-footer { margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:4px; border-top:1px solid var(--line); }
      .icount-footer .ctrl { flex:1; text-align:center; font-size:11px; font-weight:600; color:var(--text-muted); }
      .icount-footer .tool-btn { min-width:96px; }
      .icount-footer .tool-btn[data-ic="connect"] { background:var(--accent); border-color:var(--accent-strong); color:var(--text-on-accent,#fff); font-weight:700; }

      .desktop-stacked .icount-grid { grid-template-columns:auto 1fr; gap:5px 8px; }
      .desktop-stacked .icount-bar { grid-column:1 / -1; height:20px; }
      .desktop-stacked .icount-footer .tool-btn { min-width:0; flex:1 1 auto; }
    `;
    document.head.appendChild(style);
  }

  const J_OPS = new Set(["j", "jal"]);
  const I_OPS = new Set([
    "addi", "addiu", "andi", "ori", "xori", "slti", "sltiu", "lui",
    "beq", "bne", "blez", "bgtz", "beql", "bnel", "blezl", "bgtzl",
    "bltz", "bgez", "bltzl", "bgezl", "bltzal", "bgezal", "bltzall", "bgezall",
    "lb", "lbu", "lh", "lhu", "lw", "lwl", "lwr", "sb", "sh", "sw", "swl", "swr", "ll", "sc",
    "lwc1", "swc1", "ldc1", "sdc1", "mfc0", "mtc0", "mfc1", "mtc1"
  ]);

  function classify(opcode) {
    const op = String(opcode || "").toLowerCase();
    if (!op) return "R";
    if (J_OPS.has(op)) return "J";
    if (I_OPS.has(op)) return "I";
    return "R";
  }

  // Original MARS tool: Felipe Lessa.
  host.register({
    id: "instruction-counter",
    label: "Instruction Counter",
    create(ctx) {
      const shell = ctx.createToolWindowShell("instruction-counter", "Instruction Counter", 460, 260, `
        <div class="icount-tool">
          <h2 class="icount-title">Counting the number of instructions executed</h2>
          <div class="icount-grid">
            <label for="ic-total">Instructions so far:</label><input id="ic-total" data-ic="total" readonly><div></div>
            <label for="ic-r">R-type:</label><input id="ic-r" data-ic="r" readonly>
            <div class="icount-bar"><div class="icount-fill" data-ic-fill="r"></div><span data-ic-pct="r">0%</span></div>
            <label for="ic-i">I-type:</label><input id="ic-i" data-ic="i" readonly>
            <div class="icount-bar"><div class="icount-fill" data-ic-fill="i"></div><span data-ic-pct="i">0%</span></div>
            <label for="ic-j">J-type:</label><input id="ic-j" data-ic="j" readonly>
            <div class="icount-bar"><div class="icount-fill" data-ic-fill="j"></div><span data-ic-pct="j">0%</span></div>
          </div>
          <div class="icount-footer">
            <button class="tool-btn" data-ic="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-ic="reset" type="button">Reset</button>
            <button class="tool-btn" data-ic="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const fields = {
        total: root.querySelector("[data-ic='total']"),
        r: root.querySelector("[data-ic='r']"),
        i: root.querySelector("[data-ic='i']"),
        j: root.querySelector("[data-ic='j']")
      };
      const bars = {
        r: root.querySelector("[data-ic-fill='r']"),
        i: root.querySelector("[data-ic-fill='i']"),
        j: root.querySelector("[data-ic-fill='j']")
      };
      const pcts = {
        r: root.querySelector("[data-ic-pct='r']"),
        i: root.querySelector("[data-ic-pct='i']"),
        j: root.querySelector("[data-ic-pct='j']")
      };

      let connected = false;
      let total = 0;
      let rCount = 0;
      let iCount = 0;
      let jCount = 0;
      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          total = delta.total | 0;
          rCount = delta.rCount | 0;
          iCount = delta.iCount | 0;
          jCount = delta.jCount | 0;
          render();
        }
      });

      function render() {
        fields.total.value = String(total);
        fields.r.value = String(rCount);
        fields.i.value = String(iCount);
        fields.j.value = String(jCount);

        const denom = total > 0 ? total : 1;
        const rp = Math.round((rCount * 100) / denom);
        const ip = Math.round((iCount * 100) / denom);
        const jp = Math.round((jCount * 100) / denom);

        bars.r.style.width = `${rp}%`;
        bars.i.style.width = `${ip}%`;
        bars.j.style.width = `${jp}%`;

        pcts.r.textContent = `${total === 0 ? 0 : rp}%`;
        pcts.i.textContent = `${total === 0 ? 0 : ip}%`;
        pcts.j.textContent = `${total === 0 ? 0 : jp}%`;
      }

      function resetCounters() {
        history.clear(Number(ctx.engine?.steps) | 0);
        total = 0;
        rCount = 0;
        iCount = 0;
        jCount = 0;
        render();
      }

      function countInstruction(opcode, step, retainHistory) {
        if (retainHistory) history.record(step, { total, rCount, iCount, jCount });
        const category = classify(opcode);

        total += 1;
        if (category === "R") rCount += 1;
        else if (category === "I") iCount += 1;
        else if (category === "J") jCount += 1;
      }

      const connectButton = root.querySelector("[data-ic='connect']");

      // The connect label is rewritten at runtime, so the shell's static-tree
      // pass cannot keep it in the current language on its own.
      function refreshUiText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshUiText();
      });
      root.querySelector("[data-ic='reset']").addEventListener("click", resetCounters);
      root.querySelector("[data-ic='close']").addEventListener("click", shell.close);

      subscribeLanguageChange(refreshUiText);
      resetCounters();
      refreshUiText();

      return {
        open: shell.open,
        close: shell.close,
        onSnapshot: (() => {
          let lastRevision = null;
          return (snapshot) => {
            if (!snapshot) return;
            const revision = snapshot.runtimeRevision >>> 0;
            if (lastRevision !== null && lastRevision !== revision) resetCounters();
            lastRevision = revision;
          };
        })(),
        ...ctx.createInstructionCounterEvents({ isConnected: () => connected, history, countInstruction, render })
      };
    }
  });
})();
