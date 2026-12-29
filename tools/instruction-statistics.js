(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-instruction-stats-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .istats-tool { display:flex; flex-direction:column; gap:8px; height:100%; padding:10px 12px; box-sizing:border-box; font:12px "Segoe UI", Tahoma, sans-serif; }
      .istats-grid { display:grid; grid-template-columns:auto 84px minmax(0, 1fr); gap:6px 10px; align-items:center; }
      .istats-grid label { font-weight:700; text-align:right; color:var(--text); white-space:nowrap; }
      .istats-grid input { width:100%; box-sizing:border-box; border:1px solid var(--line); border-radius:3px; background:var(--surface-raised); padding:4px 6px; font:700 12px Consolas, monospace; text-align:right; }
      .istats-bar { border:1px solid var(--line); border-radius:3px; height:22px; position:relative; overflow:hidden; background:var(--surface-muted); }
      .istats-fill { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(90deg, var(--bar-hi), var(--bar-lo)); }
      .istats-fill[data-is-fill="alu"] { background:linear-gradient(90deg, #42a5f5, #1e88e5); }
      .istats-fill[data-is-fill="jump"] { background:linear-gradient(90deg, #ab47bc, #8e24aa); }
      .istats-fill[data-is-fill="branch"] { background:linear-gradient(90deg, #ffa726, #fb8c00); }
      .istats-fill[data-is-fill="memory"] { background:linear-gradient(90deg, #ef5350, #e53935); }
      .istats-fill[data-is-fill="other"] { background:linear-gradient(90deg, #78909c, #546e7a); }
      .istats-bar span { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font:700 11px Consolas, monospace; color:var(--text); text-shadow:0 0 3px var(--surface), 0 0 3px var(--surface); }
      .istats-footer { margin-top:auto; display:flex; gap:8px; align-items:center; justify-content:space-between; padding-top:4px; border-top:1px solid var(--line); }
      .istats-footer .ctrl { flex:1; text-align:center; font-size:11px; font-weight:600; color:var(--text-muted); }
      .istats-footer .tool-btn { min-width:96px; }
      .istats-footer .tool-btn[data-is="connect"] { background:var(--accent); border-color:var(--accent-strong); color:var(--text-on-accent,#fff); font-weight:700; }

      .desktop-stacked .istats-grid { grid-template-columns:auto 1fr; gap:5px 8px; }
      .desktop-stacked .istats-bar { grid-column:1 / -1; height:20px; }
      .desktop-stacked .istats-footer .tool-btn { min-width:0; flex:1 1 auto; }
    `;
    document.head.appendChild(style);
  }

  const BRANCH_OPS = new Set([
    "beq", "bne", "blez", "bgtz", "beql", "bnel", "blezl", "bgtzl",
    "bltz", "bgez", "bltzl", "bgezl", "bltzal", "bgezal", "bltzall", "bgezall", "bc1f", "bc1t"
  ]);
  const JUMP_OPS = new Set(["j", "jal", "jr", "jalr"]);
  const MEMORY_OPS = new Set([
    "lb", "lbu", "lh", "lhu", "lw", "lwl", "lwr", "sb", "sh", "sw", "swl", "swr", "ll", "sc",
    "lwc1", "swc1", "ldc1", "sdc1"
  ]);
  const ALU_OPS = new Set([
    "add", "addu", "sub", "subu", "addi", "addiu", "mul", "mult", "multu", "div", "divu", "madd", "maddu", "msub", "msubu",
    "and", "andi", "or", "ori", "xor", "xori", "nor", "slt", "sltu", "slti", "sltiu", "lui",
    "sll", "srl", "sra", "sllv", "srlv", "srav", "clz", "clo",
    "mfhi", "mthi", "mflo", "mtlo",
    "add.s", "sub.s", "mul.s", "div.s", "add.d", "sub.d", "mul.d", "div.d",
    "mov.s", "mov.d", "movf", "movt", "movf.s", "movt.s", "movf.d", "movt.d", "movn", "movz", "movn.s", "movz.s", "movn.d", "movz.d",
    "neg.s", "neg.d", "abs.s", "abs.d", "sqrt.s", "sqrt.d",
    "c.eq.s", "c.lt.s", "c.le.s", "c.eq.d", "c.lt.d", "c.le.d",
    "cvt.s.d", "cvt.s.w", "cvt.d.s", "cvt.d.w", "cvt.w.s", "cvt.w.d", "round.w.s", "round.w.d", "trunc.w.s", "trunc.w.d", "ceil.w.s", "ceil.w.d", "floor.w.s", "floor.w.d"
  ]);

  function classify(opcode) {
    const op = String(opcode || "").toLowerCase();
    if (!op) return "Other";
    if (ALU_OPS.has(op)) return "ALU";
    if (JUMP_OPS.has(op)) return "Jump";
    if (BRANCH_OPS.has(op)) return "Branch";
    if (MEMORY_OPS.has(op)) return "Memory";
    return "Other";
  }

  function undoInstructionStatisticsCount(total, counters, category) {
    if (!counters || !Object.prototype.hasOwnProperty.call(counters, category)) return total;
    counters[category] = Math.max(0, counters[category] - 1);
    return Math.max(0, total - 1);
  }

  // Original MARS tool: Ingo Kofler.
  host.register({
    id: "instruction-statistics",
    label: "Instruction Statistics",
    create(ctx) {
      const shell = ctx.createToolWindowShell("instruction-statistics", "Instruction Statistics", 460, 300, `
        <div class="istats-tool">
          <div class="istats-grid">
            <label for="is-total">Total:</label>
            <input id="is-total" data-is="total" readonly>
            <div></div>
            <label for="is-alu">ALU:</label>
            <input id="is-alu" data-is="alu" readonly>
            <div class="istats-bar"><div class="istats-fill" data-is-fill="alu"></div><span data-is-pct="alu">0%</span></div>
            <label for="is-jump">Jump:</label>
            <input id="is-jump" data-is="jump" readonly>
            <div class="istats-bar"><div class="istats-fill" data-is-fill="jump"></div><span data-is-pct="jump">0%</span></div>
            <label for="is-branch">Branch:</label>
            <input id="is-branch" data-is="branch" readonly>
            <div class="istats-bar"><div class="istats-fill" data-is-fill="branch"></div><span data-is-pct="branch">0%</span></div>
            <label for="is-memory">Memory:</label>
            <input id="is-memory" data-is="memory" readonly>
            <div class="istats-bar"><div class="istats-fill" data-is-fill="memory"></div><span data-is-pct="memory">0%</span></div>
            <label for="is-other">Other:</label>
            <input id="is-other" data-is="other" readonly>
            <div class="istats-bar"><div class="istats-fill" data-is-fill="other"></div><span data-is-pct="other">0%</span></div>
          </div>
          <div class="istats-footer">
            <button class="tool-btn" data-is="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-is="reset" type="button">Reset</button>
            <button class="tool-btn" data-is="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const fields = {
        total: root.querySelector("[data-is='total']"),
        ALU: root.querySelector("[data-is='alu']"),
        Jump: root.querySelector("[data-is='jump']"),
        Branch: root.querySelector("[data-is='branch']"),
        Memory: root.querySelector("[data-is='memory']"),
        Other: root.querySelector("[data-is='other']")
      };
      const bars = {
        ALU: root.querySelector("[data-is-fill='alu']"),
        Jump: root.querySelector("[data-is-fill='jump']"),
        Branch: root.querySelector("[data-is-fill='branch']"),
        Memory: root.querySelector("[data-is-fill='memory']"),
        Other: root.querySelector("[data-is-fill='other']")
      };
      const pcts = {
        ALU: root.querySelector("[data-is-pct='alu']"),
        Jump: root.querySelector("[data-is-pct='jump']"),
        Branch: root.querySelector("[data-is-pct='branch']"),
        Memory: root.querySelector("[data-is-pct='memory']"),
        Other: root.querySelector("[data-is-pct='other']")
      };

      let connected = false;
      let total = 0;
      const counters = { ALU: 0, Jump: 0, Branch: 0, Memory: 0, Other: 0 };
      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          total = undoInstructionStatisticsCount(total, counters, delta.category);
          render();
        }
      });

      function render() {
        fields.total.value = String(total);
        const denom = total > 0 ? total : 1;
        Object.keys(counters).forEach((category) => {
          const value = counters[category];
          fields[category].value = String(value);
          const pct = total === 0 ? 0 : Math.round((value * 100) / denom);
          bars[category].style.width = `${pct}%`;
          pcts[category].textContent = `${pct}%`;
        });
      }

      function resetCounters() {
        history.clear(Number(ctx.engine?.steps) | 0);
        total = 0;
        Object.keys(counters).forEach((category) => { counters[category] = 0; });
        render();
      }

      function countInstruction(opcode, step, retainHistory) {
        const category = classify(opcode);
        if (retainHistory) history.record(step, { category });
        total += 1;
        counters[category] += 1;
      }

      const connectButton = root.querySelector("[data-is='connect']");

      // The connect label is rewritten at runtime, so the shell's static-tree
      // pass cannot keep it in the current language on its own.
      function refreshUiText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshUiText();
      });
      root.querySelector("[data-is='reset']").addEventListener("click", resetCounters);
      root.querySelector("[data-is='close']").addEventListener("click", shell.close);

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
