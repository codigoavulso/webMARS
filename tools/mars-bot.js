(() => {
  const host = window.MarsWebTools;
  if (!host || typeof host.register !== "function") return;
  const i18n = host.i18n || window.WebMarsI18n;
  const t = i18n?.t?.bind(i18n)
    || (typeof translateText === "function" ? translateText : (message) => String(message ?? ""));
  const subscribeLanguageChange = (listener) => i18n?.subscribe?.(listener) || (() => {});

  const STYLE_ID = "mars-web-tool-mars-bot-style";
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .mbot-tool { display:flex; flex-direction:column; gap:7px; height:100%; box-sizing:border-box; padding:8px; font:12px "Segoe UI", Tahoma, sans-serif; }
      .mbot-canvas-wrap { border:1px solid var(--line); border-radius:4px; background:var(--surface); padding:0; overflow:hidden; flex:1; min-height:0; }
      .mbot-canvas { display:block; width:100%; height:100%; background:var(--surface); }
      .mbot-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:4px; border-top:1px solid var(--line); }
      .mbot-footer .ctrl { flex:1; text-align:center; font-size:11px; font-weight:600; color:var(--text-muted); }
      .mbot-footer .tool-btn { min-width:96px; }
      .mbot-footer .tool-btn[data-mb="connect"] { background:var(--accent); border-color:var(--accent-strong); color:var(--text-on-accent,#fff); font-weight:700; }
      .mbot-info { border:1px solid var(--line); border-radius:4px; background:var(--surface-raised); padding:6px 8px; font:11px/1.4 Consolas, monospace; white-space:pre-wrap; min-height:52px; }
    `;
    document.head.appendChild(style);
  }

  const ADDR_HEADING = 0xffff8010 >>> 0;
  const ADDR_LEAVETRACK = 0xffff8020 >>> 0;
  const ADDR_WHERE_X = 0xffff8030 >>> 0;
  const ADDR_WHERE_Y = 0xffff8040 >>> 0;
  const ADDR_MOVE = 0xffff8050 >>> 0;

  host.register({
    id: "mars-bot",
    label: "Mars Bot",
    create(ctx) {
      const shell = ctx.createToolWindowShell("mars-bot", "Mars Bot", 640, 480, `
        <div class="mbot-tool">
          <div class="mbot-canvas-wrap"><canvas class="mbot-canvas" data-mb="canvas" width="760" height="560"></canvas></div>
          <div class="mbot-info" data-mb="info"></div>
          <div class="mbot-footer">
            <button class="tool-btn" data-mb="connect" type="button">Connect to MIPS</button>
            <div class="ctrl">Tool Control</div>
            <button class="tool-btn" data-mb="clear" type="button">Clear</button>
            <button class="tool-btn" data-mb="close" type="button">Close</button>
          </div>
        </div>
      `);

      const root = shell.root;
      const canvas = root.querySelector("[data-mb='canvas']");
      const info = root.querySelector("[data-mb='info']");
      const connectButton = root.querySelector("[data-mb='connect']");
      const clearButton = root.querySelector("[data-mb='clear']");
      const closeButton = root.querySelector("[data-mb='close']");
      const g = canvas.getContext("2d");

      let connected = false;
      let lastSnapshot = null;
      let lastRuntimeRevision = null;
      let heading = 0;
      let leaveTrack = false;
      let moving = false;
      let x = 0;
      let y = 0;
      let tracks = [];
      let frameTimer = null;
      let runtimeInfoPending = false;
      const history = ctx.createToolDeltaHistory({
        applyInverse(delta) {
          if (!delta) return;
          heading = Number(delta.heading) || 0;
          leaveTrack = delta.leaveTrack === true;
          moving = delta.moving === true;
          x = Number(delta.x) || 0;
          y = Number(delta.y) || 0;
          if (Array.isArray(delta.originalTracks)) {
            tracks = delta.originalTracks.map((segment) => ({ ...segment }));
          } else {
            if (Array.isArray(delta.removedTracks) && delta.removedTracks.length) {
              tracks = [...delta.removedTracks.map((segment) => ({ ...segment })), ...tracks];
            }
            tracks.length = Math.min(tracks.length, Math.max(0, delta.trackLength | 0));
          }
          writeWordSafe(ADDR_WHERE_X, Math.round(x));
          writeWordSafe(ADDR_WHERE_Y, Math.round(y));
          syncMovementTimer();
          render();
          updateInfo();
        }
      });

      function writeWordSafe(address, value) {
        try {
          const addr = (address >>> 0) & ~3;
          if (typeof ctx.engine.writeDeviceWord === "function") {
            ctx.engine.writeDeviceWord(addr >>> 0, value | 0);
            return;
          }
          ctx.engine.writeWord(addr >>> 0, value | 0);
        } catch {
          // ignore
        }
      }

      function updateInfo() {
        const yesNo = (value) => (value ? t("yes") : t("no"));
        info.textContent = [
          t("Heading: {value}", { value: heading }),
          t("Position: ({x}, {y})", { x: x.toFixed(2), y: y.toFixed(2) }),
          t("Moving: {value}", { value: yesNo(moving) }),
          t("Leave Track: {value}", { value: yesNo(leaveTrack) }),
          `MMIO: heading=${ADDR_HEADING.toString(16)} move=${ADDR_MOVE.toString(16)} x=${ADDR_WHERE_X.toString(16)} y=${ADDR_WHERE_Y.toString(16)}`
        ].join("\n");
      }

      function getSnapshotStep(snapshot = null) {
        if (snapshot && Number.isFinite(snapshot.steps)) return snapshot.steps | 0;
        return Number.isFinite(ctx.engine?.steps) ? (ctx.engine.steps | 0) : 0;
      }

      function ensureHistoryDelta(step) {
        return history.ensure(step, () => ({
          heading,
          leaveTrack,
          moving,
          x,
          y,
          trackLength: tracks.length,
          removedTracks: []
        }));
      }

      function clearState() {
        history.clear(getSnapshotStep());
        heading = 0;
        leaveTrack = false;
        moving = false;
        x = 0;
        y = 0;
        tracks = [];
        if (connected) {
          writeWordSafe(ADDR_WHERE_X, 0);
          writeWordSafe(ADDR_WHERE_Y, 0);
        }
        syncMovementTimer();
        render();
        updateInfo();
      }

      function render() {
        const isDark = document.documentElement.getAttribute("data-theme-tone") === "dark";
        const rootStyles = getComputedStyle(document.documentElement);
        g.fillStyle = rootStyles.getPropertyValue("--surface").trim() || "#f0f2f5";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.strokeStyle = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
        g.lineWidth = 1;
        g.beginPath();
        for (let gx = 0; gx <= canvas.width; gx += 40) {
          g.moveTo(gx + 0.5, 0);
          g.lineTo(gx + 0.5, canvas.height);
        }
        for (let gy = 0; gy <= canvas.height; gy += 40) {
          g.moveTo(0, gy + 0.5);
          g.lineTo(canvas.width, gy + 0.5);
        }
        g.stroke();

        g.strokeStyle = "#1d5ec0";
        g.lineWidth = 2;
        g.beginPath();
        tracks.forEach((segment) => {
          g.moveTo(segment.x1, segment.y1);
          g.lineTo(segment.x2, segment.y2);
        });
        g.stroke();

        const cx = Math.round(x) + 10;
        const cy = Math.round(y) + 10;
        const mathAngle = (((360 - heading) + 90) % 360) * (Math.PI / 180);
        g.fillStyle = "#1f2937";
        g.fillRect(Math.round(x), Math.round(y), 20, 20);
        g.strokeStyle = "#60a5fa";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(mathAngle) * 12, cy - Math.sin(mathAngle) * 12);
        g.stroke();
      }

      function stepMovement() {
        if (!connected || !moving) {
          stopTimer();
          return;
        }

        const historyDelta = ensureHistoryDelta(getSnapshotStep());
        const oldX = x;
        const oldY = y;

        const mathAngle = ((360 - heading) + 90) % 360;
        x += Math.cos((mathAngle * Math.PI) / 180);
        y += -Math.sin((mathAngle * Math.PI) / 180);

        x = Math.max(0, Math.min(canvas.width - 20, x));
        y = Math.max(0, Math.min(canvas.height - 20, y));

        if (leaveTrack) {
          tracks.push({ x1: oldX + 10, y1: oldY + 10, x2: x + 10, y2: y + 10 });
          if (tracks.length > 6000) {
            const removed = tracks.splice(0, tracks.length - 6000);
            if (historyDelta && !historyDelta.originalTracks && Array.isArray(historyDelta.removedTracks)) {
              if (historyDelta.removedTracks.length + removed.length > 6000) {
                // Keep a single bounded pre-step snapshot so backstep never drops oldest segments.
                historyDelta.originalTracks = [
                  ...historyDelta.removedTracks,
                  ...removed,
                  ...tracks
                ].slice(0, Math.max(0, historyDelta.trackLength | 0));
                historyDelta.removedTracks = [];
              } else {
                historyDelta.removedTracks.push(...removed.map((segment) => ({ ...segment })));
              }
            }
          }
        }

        writeWordSafe(ADDR_WHERE_X, Math.round(x));
       writeWordSafe(ADDR_WHERE_Y, Math.round(y));
        render();
        updateInfo();
      }

      function ensureTimer() {
        if (!connected || !moving || frameTimer != null) return;
        frameTimer = window.setInterval(stepMovement, 40);
      }

      function stopTimer() {
        if (frameTimer == null) return;
        window.clearInterval(frameTimer);
        frameTimer = null;
      }

      function syncMovementTimer() {
        if (connected && moving) ensureTimer();
        else stopTimer();
      }

      function processWrite(write, targetStep = getSnapshotStep(), retainHistory = true) {
        if (!write) return;
        if (retainHistory) ensureHistoryDelta(targetStep);
        if (write.address === ADDR_HEADING) {
          heading = write.value | 0;
        } else if (write.address === ADDR_LEAVETRACK) {
          const next = (write.value | 0) !== 0;
          if (next !== leaveTrack) {
            leaveTrack = next;
          }
        } else if (write.address === ADDR_MOVE) {
          moving = (write.value | 0) !== 0;
        }
        syncMovementTimer();
        runtimeInfoPending = true;
      }

      // The connect label is rewritten at runtime, so the shell's static-tree
      // pass cannot keep it in the current language on its own.
      function refreshToolText() {
        connectButton.textContent = connected ? t("Disconnect from MIPS") : t("Connect to MIPS");
      }

      connectButton.addEventListener("click", () => {
        connected = !connected;
        refreshToolText();
        if (connected) {
          history.sync(lastSnapshot);
          ctx.messagesPane.postMars(t("[tool] Mars Bot connected."));
        }
        syncMovementTimer();
      });

      clearButton.addEventListener("click", clearState);
      closeButton.addEventListener("click", () => {
        stopTimer();
        shell.close();
      });

      clearState();
      window.addEventListener("webmars:theme-changed", render);

      subscribeLanguageChange(refreshToolText);
      refreshToolText();

      return {
        root: shell.root,
        isConnected: () => connected,
        open() {
          shell.open();
          syncMovementTimer();
        },
        close() {
          stopTimer();
          shell.close();
        },
        onSnapshot(snapshot) {
          const previous = lastSnapshot;
          const previousRevision = lastRuntimeRevision;
          lastSnapshot = snapshot;
          if (!connected || !snapshot) return;
          const nextRevision = Number.isFinite(snapshot.runtimeRevision) ? (snapshot.runtimeRevision >>> 0) : null;
          if (nextRevision !== null) lastRuntimeRevision = nextRevision;

          const nextStep = getSnapshotStep(snapshot);
          const previousStep = getSnapshotStep(previous);
          if (previous && previousRevision !== null && nextRevision !== null && nextRevision !== previousRevision) {
            clearState();
            history.sync(snapshot);
            return;
          }
          if (!previous) {
            history.sync(snapshot);
            return;
          }

          if (nextStep < previousStep) {
            history.rewind(nextStep);
            history.sync(snapshot);
            return;
          }
          if (nextStep === previousStep) return;

          history.sync(snapshot);
        },
        onRuntimeEvent(event, delivery = {}) {
          if (!connected || !event) return;
          if (event.type === "backstep") {
            history.rewind(event.stepAfter | 0);
            return;
          }
          if (event.type !== "instruction") return;
          const write = (Array.isArray(event.memoryAccesses) ? event.memoryAccesses : [])
            .find((access) => (
              access?.kind === "write"
              && [ADDR_HEADING, ADDR_LEAVETRACK, ADDR_MOVE].includes(access.address >>> 0)
            ));
          if (write) {
            processWrite(
              { address: write.address >>> 0, value: write.value | 0 },
              event.stepAfter | 0,
              delivery.retainHistory !== false
            );
          }
          history.pruneBefore(event.historyStartStep | 0);
        },
        onRuntimeBatchEnd() {
          if (!connected || !runtimeInfoPending) return;
          runtimeInfoPending = false;
          updateInfo();
        },
        onBackstep(event) {
          if (!connected || !event) return;
          history.rewind(event.stepAfter | 0);
        }
      };
    }
  });
})();
