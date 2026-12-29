(function initRuntimeBenchmarksModule(rootScope) {
  const root = rootScope || (typeof window !== "undefined" ? window : globalThis);
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.runtimeBenchmarks) return;

  const DEFAULT_HISTORY_LIMIT = 120;
  const DEFAULT_REFRESH_INTERVAL_MS = 250;

  function finiteNonNegative(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
  }

  function cloneMetadata(metadata) {
    return metadata && typeof metadata === "object" ? { ...metadata } : {};
  }

  function createBenchmarkCollector(options = {}) {
    const clock = typeof options.now === "function"
      ? options.now
      : () => (
          root.performance && typeof root.performance.now === "function"
            ? root.performance.now()
            : Date.now()
        );
    const wallClock = typeof options.dateNow === "function" ? options.dateNow : () => Date.now();
    const historyLimit = Math.max(1, Math.floor(finiteNonNegative(options.historyLimit, DEFAULT_HISTORY_LIMIT)));
    const refreshIntervalMs = finiteNonNegative(options.refreshIntervalMs, DEFAULT_REFRESH_INTERVAL_MS);
    const metrics = new Map();
    const history = [];
    const activeSessions = new Set();
    const listeners = new Set();
    let latest = null;
    let sessionSequence = 0;

    function readNow() {
      const value = Number(clock());
      return Number.isFinite(value) ? value : 0;
    }

    function serializeSample(sample) {
      if (!sample) return null;
      return {
        name: sample.name,
        durationMs: sample.durationMs,
        cpuMs: sample.cpuMs,
        cpuPercent: sample.cpuPercent,
        units: sample.units,
        unitsPerSecond: sample.unitsPerSecond,
        outcome: sample.outcome,
        startedAt: sample.startedAt,
        completedAt: sample.completedAt,
        metadata: cloneMetadata(sample.metadata)
      };
    }

    function serializeMetric(metric) {
      return {
        name: metric.name,
        count: metric.count,
        totalDurationMs: metric.totalDurationMs,
        totalCpuMs: metric.totalCpuMs,
        averageDurationMs: metric.count > 0 ? metric.totalDurationMs / metric.count : 0,
        averageCpuPercent: metric.totalDurationMs > 0
          ? Math.min(100, (metric.totalCpuMs / metric.totalDurationMs) * 100)
          : 0,
        minDurationMs: metric.minDurationMs,
        maxDurationMs: metric.maxDurationMs,
        last: serializeSample(metric.last)
      };
    }

    function serializeActive(session, at = readNow()) {
      if (!session || session.closed) return null;
      const durationMs = Math.max(0, at - session.startedAt);
      const cpuMs = Math.min(durationMs, finiteNonNegative(session.cpuMs));
      const units = finiteNonNegative(session.units);
      return {
        name: session.name,
        durationMs,
        cpuMs,
        cpuPercent: durationMs > 0 ? Math.min(100, (cpuMs / durationMs) * 100) : 0,
        units,
        unitsPerSecond: durationMs > 0 ? (units * 1000) / durationMs : 0,
        outcome: "running",
        startedAt: session.startedWallAt,
        completedAt: null,
        metadata: cloneMetadata(session.metadata)
      };
    }

    function snapshot() {
      const metricSnapshot = {};
      metrics.forEach((metric, name) => {
        metricSnapshot[name] = serializeMetric(metric);
      });
      const sessions = Array.from(activeSessions);
      let active = null;
      for (let index = sessions.length - 1; index >= 0; index -= 1) {
        if (!sessions[index].closed) {
          active = sessions[index];
          break;
        }
      }
      return {
        version: 1,
        updatedAt: Number(wallClock()) || Date.now(),
        active: serializeActive(active),
        latest: serializeSample(latest),
        metrics: metricSnapshot,
        history: history.map(serializeSample)
      };
    }

    function notify() {
      if (!listeners.size) return;
      const current = snapshot();
      listeners.forEach((listener) => {
        try {
          listener(current);
        } catch {
          // Benchmark rendering must never interrupt the measured operation.
        }
      });
    }

    function record(name, sample = {}) {
      const normalizedName = String(name || "operation").trim() || "operation";
      const durationMs = finiteNonNegative(sample.durationMs);
      const cpuMs = Math.min(durationMs, finiteNonNegative(sample.cpuMs, durationMs));
      const units = finiteNonNegative(sample.units);
      const completedAt = Number(sample.completedAt) || Number(wallClock()) || Date.now();
      const normalized = {
        name: normalizedName,
        durationMs,
        cpuMs,
        cpuPercent: durationMs > 0 ? Math.min(100, (cpuMs / durationMs) * 100) : 0,
        units,
        unitsPerSecond: durationMs > 0 ? (units * 1000) / durationMs : 0,
        outcome: String(sample.outcome || "ok"),
        startedAt: Number(sample.startedAt) || completedAt,
        completedAt,
        metadata: cloneMetadata(sample.metadata)
      };
      const previous = metrics.get(normalizedName);
      const metric = previous || {
        name: normalizedName,
        count: 0,
        totalDurationMs: 0,
        totalCpuMs: 0,
        minDurationMs: Number.POSITIVE_INFINITY,
        maxDurationMs: 0,
        last: null
      };
      metric.count += 1;
      metric.totalDurationMs += normalized.durationMs;
      metric.totalCpuMs += normalized.cpuMs;
      metric.minDurationMs = Math.min(metric.minDurationMs, normalized.durationMs);
      metric.maxDurationMs = Math.max(metric.maxDurationMs, normalized.durationMs);
      metric.last = normalized;
      metrics.set(normalizedName, metric);
      latest = normalized;
      history.push(normalized);
      if (history.length > historyLimit) history.splice(0, history.length - historyLimit);
      notify();
      return serializeSample(normalized);
    }

    function start(name, metadata = {}) {
      sessionSequence += 1;
      const startedAt = readNow();
      const session = {
        id: sessionSequence,
        name: String(name || "operation").trim() || "operation",
        startedAt,
        startedWallAt: Number(wallClock()) || Date.now(),
        cpuMs: 0,
        units: 0,
        metadata: cloneMetadata(metadata),
        lastPublishedAt: startedAt,
        closed: false
      };
      activeSessions.add(session);
      notify();
      return session;
    }

    function addCpu(session, cpuMs, units = 0) {
      if (!session || session.closed || !activeSessions.has(session)) return false;
      session.cpuMs += finiteNonNegative(cpuMs);
      session.units += finiteNonNegative(units);
      const current = readNow();
      if ((current - session.lastPublishedAt) >= refreshIntervalMs) {
        session.lastPublishedAt = current;
        notify();
      }
      return true;
    }

    function finish(session, details = {}) {
      if (!session || session.closed || !activeSessions.has(session)) return null;
      const finishedAt = readNow();
      session.closed = true;
      activeSessions.delete(session);
      const durationMs = finiteNonNegative(details.durationMs, Math.max(0, finishedAt - session.startedAt));
      const cpuMs = Object.prototype.hasOwnProperty.call(details, "cpuMs")
        ? finiteNonNegative(details.cpuMs)
        : finiteNonNegative(session.cpuMs);
      const units = Object.prototype.hasOwnProperty.call(details, "units")
        ? finiteNonNegative(details.units)
        : finiteNonNegative(session.units);
      return record(session.name, {
        durationMs,
        cpuMs,
        units,
        outcome: details.outcome || "ok",
        startedAt: session.startedWallAt,
        completedAt: Number(wallClock()) || Date.now(),
        metadata: {
          ...session.metadata,
          ...cloneMetadata(details.metadata)
        }
      });
    }

    function measure(name, callback, metadata = {}) {
      const session = start(name, metadata);
      const cpuStartedAt = readNow();
      try {
        const result = callback();
        const cpuMs = Math.max(0, readNow() - cpuStartedAt);
        finish(session, {
          cpuMs,
          outcome: result && typeof result === "object" && result.ok === false ? "error" : "ok"
        });
        return result;
      } catch (error) {
        const cpuMs = Math.max(0, readNow() - cpuStartedAt);
        finish(session, {
          cpuMs,
          outcome: "error",
          metadata: { error: error instanceof Error ? error.message : String(error || "Unknown error") }
        });
        throw error;
      }
    }

    function subscribe(listener, settings = {}) {
      if (typeof listener !== "function") return () => {};
      listeners.add(listener);
      if (settings.emitCurrent === true) listener(snapshot());
      return () => listeners.delete(listener);
    }

    function clear() {
      metrics.clear();
      history.splice(0, history.length);
      latest = null;
      notify();
    }

    return Object.freeze({
      start,
      addCpu,
      finish,
      measure,
      record,
      snapshot,
      subscribe,
      clear
    });
  }

  const TASK_HISTORY_LIMIT = 60;
  const TASK_DEFAULT_INTERVAL_MS = 1000;
  const TASK_SUBSYSTEMS = Object.freeze([
    "vm",
    "tools",
    "ui",
    "compile",
    "assemble",
    "longtask"
  ]);

  function pushRing(arr, value, limit) {
    arr.push(value);
    if (arr.length > limit) arr.splice(0, arr.length - limit);
  }

  function createTaskMonitor(options = {}) {
    const clock = typeof options.now === "function"
      ? options.now
      : () => (
          root.performance && typeof root.performance.now === "function"
            ? root.performance.now()
            : Date.now()
        );
    const getEngine = typeof options.getEngine === "function" ? options.getEngine : () => null;
    const getRuntimeInfo = typeof options.getRuntimeInfo === "function" ? options.getRuntimeInfo : () => ({});
    const historyLimit = Math.max(10, Math.floor(finiteNonNegative(options.historyLimit, TASK_HISTORY_LIMIT)));
    let intervalMs = Math.max(150, Math.floor(finiteNonNegative(options.intervalMs, TASK_DEFAULT_INTERVAL_MS)));
    let paused = false;
    let startedAt = Number(clock()) || 0;
    let lastSampleAt = startedAt;
    let timerId = null;
    let rafId = null;
    let lastRafAt = 0;
    let longTaskObserver = null;
    let visibilityBound = false;
    const listeners = new Map();
    let graphicsSubscribers = 0;
    let historySubscribers = 0;

    const createSubsystemState = (id) => ({
      id,
      windowMs: 0,
      windowOps: 0,
      totalMs: 0,
      totalOps: 0,
      peakWindowMs: 0,
      lastCpuPercent: 0,
      peakCpuPercent: 0,
      lastOpsPerSec: 0
    });
    const subsystems = new Map(TASK_SUBSYSTEMS.map((id) => [id, createSubsystemState(id)]));
    let prevCounters = null;
    let frameTimes = [];
    let jankFramesInWindow = 0;
    let totalJankFrames = 0;
    let totalLongTasks = 0;
    let lastSnapshot = null;

    const peaks = {
      cpuPercent: 0,
      mips: 0,
      instrPerSec: 0,
      readsPerSec: 0,
      writesPerSec: 0,
      bytesReadPerSec: 0,
      bytesWrittenPerSec: 0,
      frameMs: 0,
      heapBytes: 0
    };

    const history = {
      cpu: [],
      vmCpu: [],
      toolsCpu: [],
      uiCpu: [],
      otherCpu: [],
      longTaskCpu: [],
      mips: [],
      reads: [],
      writes: [],
      frameAvg: [],
      frameMax: [],
      fps: [],
      heap: []
    };

    function readNow() {
      const value = Number(clock());
      return Number.isFinite(value) ? value : 0;
    }

    function readHeapMemory() {
      const mem = root.performance?.memory;
      if (!mem || !Number.isFinite(mem.usedJSHeapSize)) return null;
      return {
        usedBytes: Math.max(0, Number(mem.usedJSHeapSize) || 0),
        totalBytes: Math.max(0, Number(mem.totalJSHeapSize) || 0),
        limitBytes: Math.max(0, Number(mem.jsHeapSizeLimit) || 0)
      };
    }

    function addTime(id, durationMs, ops = 0) {
      const entry = subsystems.get(id);
      if (!entry) return;
      const ms = finiteNonNegative(durationMs);
      const count = finiteNonNegative(ops);
      if (ms > 0) {
        entry.windowMs += ms;
        entry.totalMs += ms;
      }
      if (count > 0) {
        entry.windowOps += count;
        entry.totalOps += count;
      }
    }

    function measure(id, fn, ops = 1) {
      const t0 = readNow();
      try {
        return fn();
      } finally {
        addTime(id, Math.max(0, readNow() - t0), ops);
      }
    }

    function ensureLongTaskObserver() {
      if (longTaskObserver || typeof root.PerformanceObserver !== "function") return;
      try {
        const supported = root.PerformanceObserver.supportedEntryTypes;
        if (Array.isArray(supported) && !supported.includes("longtask")) return;
        longTaskObserver = new root.PerformanceObserver((list) => {
          const entries = list.getEntries ? list.getEntries() : [];
          for (let i = 0; i < entries.length; i += 1) {
            const dur = Number(entries[i]?.duration) || 0;
            if (dur > 0) {
              totalLongTasks += 1;
              addTime("longtask", dur, 1);
            }
          }
        });
        longTaskObserver.observe({ type: "longtask", buffered: false });
      } catch {
        longTaskObserver = null;
      }
    }

    function stopLongTaskObserver() {
      if (!longTaskObserver) return;
      try { longTaskObserver.disconnect(); } catch { /* ignore */ }
      longTaskObserver = null;
    }

    function onRaf(now) {
      rafId = null;
      if (paused || listeners.size === 0 || graphicsSubscribers === 0) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (lastRafAt > 0) {
        const dt = now - lastRafAt;
        if (dt > 0 && dt < 2000) {
          frameTimes.push(dt);
          if (dt > 33.3) {
            jankFramesInWindow += 1;
            totalJankFrames += 1;
          }
        }
      }
      lastRafAt = now;
      if (typeof root.requestAnimationFrame === "function") {
        rafId = root.requestAnimationFrame(onRaf);
      }
    }

    function handleVisibilityChange() {
      if (paused || listeners.size === 0) return;
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        lastSampleAt = readNow();
        lastRafAt = 0;
        if (graphicsSubscribers > 0 && rafId === null && typeof root.requestAnimationFrame === "function") {
          rafId = root.requestAnimationFrame(onRaf);
        }
      }
    }

    function startLoops() {
      if (paused || listeners.size === 0) return;
      if (timerId === null) {
        lastSampleAt = readNow();
        ensureLongTaskObserver();
        if (!visibilityBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
          document.addEventListener("visibilitychange", handleVisibilityChange);
          visibilityBound = true;
        }
        timerId = root.setInterval(() => {
          if (paused || listeners.size === 0) return;
          if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
          sample();
        }, intervalMs);
      }
      if (graphicsSubscribers > 0 && typeof root.requestAnimationFrame === "function" && rafId === null) {
        lastRafAt = 0;
        rafId = root.requestAnimationFrame(onRaf);
      }
    }

    function stopRaf() {
      if (rafId !== null && typeof root.cancelAnimationFrame === "function") {
        root.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastRafAt = 0;
    }

    function stopLoops() {
      if (timerId !== null) {
        root.clearInterval(timerId);
        timerId = null;
      }
      stopRaf();
      if (listeners.size === 0) {
        stopLongTaskObserver();
        if (visibilityBound && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
          document.removeEventListener("visibilitychange", handleVisibilityChange);
          visibilityBound = false;
        }
      }
    }

    function computePercentile(sorted, p) {
      if (!sorted.length) return 0;
      const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
      return sorted[idx];
    }

    function sample() {
      const now = readNow();
      const elapsedMs = Math.max(1, now - lastSampleAt);
      const elapsedSec = elapsedMs / 1000;
      lastSampleAt = now;

      const engine = getEngine();
      const counters = typeof engine?.getPerfCounters === "function" ? engine.getPerfCounters() : null;
      const runtimeInfo = getRuntimeInfo() || {};

      let deltaInstr = 0;
      let deltaCompiled = 0;
      let deltaReads = 0;
      let deltaWrites = 0;
      let deltaBytesRead = 0;
      let deltaBytesWritten = 0;
      let deltaSyscalls = 0;

      if (counters && prevCounters) {
        // Use monotonic steps delta if instructions counter wasn't incremented by an alternate path.
        const rawInstrDelta = counters.instructions - prevCounters.instructions;
        const rawStepsDelta = counters.steps - prevCounters.steps;
        deltaInstr = rawInstrDelta >= 0 ? rawInstrDelta : Math.max(0, rawStepsDelta);
        if (deltaInstr === 0 && rawStepsDelta > 0) deltaInstr = rawStepsDelta;
        deltaCompiled = Math.max(0, counters.compiledSteps - prevCounters.compiledSteps);
        deltaReads = Math.max(0, counters.memReads - prevCounters.memReads);
        deltaWrites = Math.max(0, counters.memWrites - prevCounters.memWrites);
        deltaBytesRead = Math.max(0, counters.bytesRead - prevCounters.bytesRead);
        deltaBytesWritten = Math.max(0, counters.bytesWritten - prevCounters.bytesWritten);
        deltaSyscalls = Math.max(0, counters.syscalls - prevCounters.syscalls);
      }
      if (counters) prevCounters = { ...counters };

      const instrPerSec = deltaInstr / elapsedSec;
      const mips = instrPerSec / 1e6;
      const readsPerSec = deltaReads / elapsedSec;
      const writesPerSec = deltaWrites / elapsedSec;
      const bytesReadPerSec = deltaBytesRead / elapsedSec;
      const bytesWrittenPerSec = deltaBytesWritten / elapsedSec;
      const syscallsPerSec = deltaSyscalls / elapsedSec;
      const compiledRatio = deltaInstr > 0 ? Math.min(100, (deltaCompiled / deltaInstr) * 100) : 0;

      // Compute subsystem busy percentages without double-counting nested longtask time.
      const subRows = [];
      let instrumentedBusyMs = 0;
      let longTaskMs = 0;
      for (const entry of subsystems.values()) {
        const wMs = entry.windowMs;
        const wOps = entry.windowOps;
        const cpuPct = Math.min(100, (wMs / elapsedMs) * 100);
        entry.lastCpuPercent = cpuPct;
        entry.lastOpsPerSec = wOps / elapsedSec;
        if (wMs > entry.peakWindowMs) entry.peakWindowMs = wMs;
        if (cpuPct > entry.peakCpuPercent) entry.peakCpuPercent = cpuPct;
        if (entry.id === "longtask") longTaskMs = wMs;
        else instrumentedBusyMs += wMs;
        subRows.push({
          id: entry.id,
          windowMs: wMs,
          totalMs: entry.totalMs,
          peakWindowMs: entry.peakWindowMs,
          cpuPercent: cpuPct,
          peakCpuPercent: entry.peakCpuPercent,
          opsPerSec: entry.lastOpsPerSec,
          totalOps: entry.totalOps,
          active: wMs > 0.05 || wOps > 0
        });
        entry.windowMs = 0;
        entry.windowOps = 0;
      }

      const vmCpu = Math.min(100, (subRows.find((r) => r.id === "vm")?.windowMs || 0) / elapsedMs * 100);
      const toolsCpu = Math.min(100, (subRows.find((r) => r.id === "tools")?.windowMs || 0) / elapsedMs * 100);
      const uiCpu = Math.min(100, (subRows.find((r) => r.id === "ui")?.windowMs || 0) / elapsedMs * 100);
      const otherCpu = Math.min(100, (
        (subRows.find((r) => r.id === "compile")?.windowMs || 0)
        + (subRows.find((r) => r.id === "assemble")?.windowMs || 0)
      ) / elapsedMs * 100);
      const uninstrumentedLongMs = Math.max(0, longTaskMs - instrumentedBusyMs);
      const longTaskCpu = Math.min(100, (uninstrumentedLongMs / elapsedMs) * 100);
      const cpuPercent = Math.min(100, ((instrumentedBusyMs + uninstrumentedLongMs) / elapsedMs) * 100);

      // Frame / graphics metrics.
      const samples = frameTimes;
      frameTimes = [];
      const jankCount = jankFramesInWindow;
      jankFramesInWindow = 0;
      const frameCount = samples.length;
      let frameAvgMs = 0;
      let frameP95Ms = 0;
      let frameMaxMs = 0;
      if (frameCount > 0) {
        let sum = 0;
        for (let i = 0; i < frameCount; i += 1) {
          sum += samples[i];
          if (samples[i] > frameMaxMs) frameMaxMs = samples[i];
        }
        frameAvgMs = sum / frameCount;
        const sorted = samples.slice().sort((a, b) => a - b);
        frameP95Ms = computePercentile(sorted, 0.95);
      }
      const fps = frameCount > 0 ? Math.min(240, Math.round(frameCount / elapsedSec)) : 0;

      const heap = readHeapMemory();

      if (cpuPercent > peaks.cpuPercent) peaks.cpuPercent = cpuPercent;
      if (mips > peaks.mips) peaks.mips = mips;
      if (instrPerSec > peaks.instrPerSec) peaks.instrPerSec = instrPerSec;
      if (readsPerSec > peaks.readsPerSec) peaks.readsPerSec = readsPerSec;
      if (writesPerSec > peaks.writesPerSec) peaks.writesPerSec = writesPerSec;
      if (bytesReadPerSec > peaks.bytesReadPerSec) peaks.bytesReadPerSec = bytesReadPerSec;
      if (bytesWrittenPerSec > peaks.bytesWrittenPerSec) peaks.bytesWrittenPerSec = bytesWrittenPerSec;
      if (frameMaxMs > peaks.frameMs) peaks.frameMs = frameMaxMs;
      if (heap && heap.usedBytes > peaks.heapBytes) peaks.heapBytes = heap.usedBytes;

      pushRing(history.cpu, cpuPercent, historyLimit);
      pushRing(history.vmCpu, vmCpu, historyLimit);
      pushRing(history.toolsCpu, toolsCpu, historyLimit);
      pushRing(history.uiCpu, uiCpu, historyLimit);
      pushRing(history.otherCpu, otherCpu, historyLimit);
      pushRing(history.longTaskCpu, longTaskCpu, historyLimit);
      pushRing(history.mips, instrPerSec, historyLimit);
      pushRing(history.reads, readsPerSec, historyLimit);
      pushRing(history.writes, writesPerSec, historyLimit);
      pushRing(history.frameAvg, frameAvgMs, historyLimit);
      pushRing(history.frameMax, frameMaxMs, historyLimit);
      pushRing(history.fps, fps, historyLimit);
      pushRing(history.heap, heap ? heap.usedBytes : 0, historyLimit);

      // Reuse history arrays directly when no listener requested cloned history,
      // and avoid per-tick array cloning in the compact mini bar.
      const historyView = historySubscribers > 0 ? {
        cpu: history.cpu,
        vmCpu: history.vmCpu,
        toolsCpu: history.toolsCpu,
        uiCpu: history.uiCpu,
        otherCpu: history.otherCpu,
        longTaskCpu: history.longTaskCpu,
        mips: history.mips,
        reads: history.reads,
        writes: history.writes,
        frameAvg: history.frameAvg,
        frameMax: history.frameMax,
        fps: history.fps,
        heap: history.heap
      } : history;

      lastSnapshot = {
        timestamp: Date.now(),
        uptimeMs: Math.max(0, now - startedAt),
        intervalMs,
        elapsedMs,
        paused,
        runState: String(runtimeInfo.runState || (counters?.halted ? "halted" : "idle")),
        activeTools: Number(runtimeInfo.activeTools) || 0,
        cpu: {
          percent: cpuPercent,
          vm: vmCpu,
          tools: toolsCpu,
          ui: uiCpu,
          other: otherCpu,
          longTask: longTaskCpu,
          idle: Math.max(0, 100 - cpuPercent)
        },
        throughput: {
          instrPerSec,
          mips,
          readsPerSec,
          writesPerSec,
          bytesReadPerSec,
          bytesWrittenPerSec,
          syscallsPerSec,
          compiledRatio
        },
        graphics: {
          fps,
          frameCount,
          frameAvgMs,
          frameP95Ms,
          frameMaxMs,
          jankCount,
          totalJankFrames,
          totalLongTasks
        },
        heap,
        peaks: { ...peaks },
        counters,
        subsystems: subRows,
        history: historyView
      };

      listeners.forEach((_meta, listener) => {
        try {
          listener(lastSnapshot);
        } catch {
          // Monitor rendering must never disrupt execution.
        }
      });
      return lastSnapshot;
    }

    function resetPeaks() {
      peaks.cpuPercent = 0;
      peaks.mips = 0;
      peaks.instrPerSec = 0;
      peaks.readsPerSec = 0;
      peaks.writesPerSec = 0;
      peaks.bytesReadPerSec = 0;
      peaks.bytesWrittenPerSec = 0;
      peaks.frameMs = 0;
      peaks.heapBytes = 0;
      totalJankFrames = 0;
      totalLongTasks = 0;
      subsystems.forEach((entry) => {
        entry.peakWindowMs = 0;
        entry.peakCpuPercent = 0;
      });
      if (lastSnapshot) {
        lastSnapshot = {
          ...lastSnapshot,
          peaks: { ...peaks },
          graphics: { ...lastSnapshot.graphics, totalJankFrames: 0, totalLongTasks: 0 }
        };
        listeners.forEach((_meta, listener) => {
          try { listener(lastSnapshot); } catch { /* ignore */ }
        });
      }
    }

    function setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      if (paused) stopLoops();
      else if (listeners.size > 0) startLoops();
      if (lastSnapshot) {
        lastSnapshot = { ...lastSnapshot, paused };
        listeners.forEach((_meta, listener) => {
          try { listener(lastSnapshot); } catch { /* ignore */ }
        });
      }
    }

    function setIntervalMs(nextMs) {
      const clamped = Math.max(200, Math.min(5000, Math.floor(Number(nextMs) || TASK_DEFAULT_INTERVAL_MS)));
      if (clamped === intervalMs) return;
      intervalMs = clamped;
      if (timerId !== null) {
        stopLoops();
        startLoops();
      }
    }

    function subscribe(listener, settings = {}) {
      if (typeof listener !== "function") return () => {};
      const wantsGraphics = settings.trackGraphics === true;
      const wantsHistory = settings.includeHistory === true;
      const prev = listeners.get(listener);
      if (prev) {
        if (prev.wantsGraphics) graphicsSubscribers -= 1;
        if (prev.wantsHistory) historySubscribers -= 1;
      }
      listeners.set(listener, { wantsGraphics, wantsHistory });
      if (wantsGraphics) graphicsSubscribers += 1;
      if (wantsHistory) historySubscribers += 1;
      if (!paused) startLoops();
      if (settings.emitCurrent === true && lastSnapshot) listener(lastSnapshot);
      return () => {
        const entry = listeners.get(listener);
        if (!entry) return;
        listeners.delete(listener);
        if (entry.wantsGraphics) graphicsSubscribers = Math.max(0, graphicsSubscribers - 1);
        if (entry.wantsHistory) historySubscribers = Math.max(0, historySubscribers - 1);
        if (graphicsSubscribers === 0) stopRaf();
        if (listeners.size === 0) stopLoops();
      };
    }

    function snapshot() {
      return lastSnapshot || sample();
    }

    function resetCountersBaseline() {
      const engine = getEngine();
      prevCounters = typeof engine?.getPerfCounters === "function" ? { ...engine.getPerfCounters() } : null;
    }

    return Object.freeze({
      addTime,
      measure,
      sample,
      snapshot,
      subscribe,
      resetPeaks,
      setPaused,
      setIntervalMs,
      resetCountersBaseline,
      isActive: () => !paused && listeners.size > 0,
      isPaused: () => paused,
      getIntervalMs: () => intervalMs
    });
  }

  registry.runtimeBenchmarks = Object.freeze({
    createBenchmarkCollector,
    createTaskMonitor
  });
})(typeof window !== "undefined" ? window : globalThis);
