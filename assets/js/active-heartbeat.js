/* Ephemeral session heartbeat: no account identity, storage, UI, or runtime/program data. */
(() => {
  "use strict";
  // Version 4 owns local sampling and emits only session batches.
  if (window.WebMarsUsage?.version === 4) return;
  if (typeof window.WebMarsUsage?.trackHeartbeat !== "function") return;

  const now = () => window.performance.now();
  const isActive = () => document.visibilityState === "visible";
  let lastSample = now();
  const samplingStartedAt = lastSample;
  let lastPing = lastSample;
  let active = isActive();
  let activeMs = 0;
  let sentMilliseconds = 0;
  let running = true;
  // Sampling also bounds time counted across browser/OS suspension. Reading
  // without typing counts; hidden tabs do not. A visible background tab still
  // contributes time, even when another window or tab has focus.
  function sample() {
    const time = now();
    if (running && active) activeMs += Math.max(0, Math.min(5000, time - lastSample));
    lastSample = time;
    active = running && isActive();
    return time;
  }
  function tick() {
    const time = sample();
    const interval = lastPing - samplingStartedAt < 300000 ? 60000 : 300000;
    if (!running || !active || time - lastPing < interval) return;
    lastPing = time;
    flush();
  }
  function flush() {
    const activeMilliseconds = Math.round(activeMs);
    if (activeMilliseconds <= sentMilliseconds) return;
    sentMilliseconds = activeMilliseconds;
    try {
      if (typeof window.WebMarsUsage.trackHeartbeatMs === "function") {
        window.WebMarsUsage.trackHeartbeatMs(activeMilliseconds);
      } else {
        window.WebMarsUsage.trackHeartbeat(activeMilliseconds / 1000);
      }
    } catch { /* A failed metric must never affect the simulator. */ }
  }
  document.addEventListener("visibilitychange", sample);
  window.addEventListener("webmars:metrics-session-ending", () => { lastPing = sample(); flush(); });
  window.addEventListener("pagehide", () => { sample(); flush(); running = false; active = false; });
  window.addEventListener("pageshow", () => {
    running = true;
    lastSample = now();
    active = isActive();
    // Resuming the back/forward cache must not generate an immediate burst.
    lastPing = lastSample;
  });
  window.setInterval(tick, 5000);
})();
