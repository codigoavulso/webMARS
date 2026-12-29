// Dedicated background compute worker for webMARS.
// Runs Mini-C compilation, MIPS assembly, and background MIPS VM execution
// completely off the browser main thread so the UI stays responsive at 60 fps.
// Uses classic importScripts + postMessage/Transferables (no COOP/COEP needed).
(function initWebMarsComputeWorker(workerScope) {
  "use strict";

  // Minimal DOM-free shims so the classic engine & compiler scripts run cleanly.
  if (typeof workerScope.window === "undefined") workerScope.window = workerScope;
  if (typeof workerScope.globalThis === "undefined") workerScope.globalThis = workerScope;
  if (typeof workerScope.localStorage === "undefined") {
    const store = new Map();
    workerScope.localStorage = {
      getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
      setItem: (k, v) => { store.set(String(k), String(v)); },
      removeItem: (k) => { store.delete(String(k)); },
      clear: () => { store.clear(); }
    };
  }

  const workerUrl = String(workerScope.location?.href || "");
  const baseRoot = workerUrl ? new URL("../../../", workerUrl).href : "../../../";
  const resolveAsset = (rel) => `${baseRoot}${rel}`;

  const ENGINE_SCRIPTS = Object.freeze([
    "assets/js/app-modules/00-i18n.js",
    "assets/js/reference/pseudo-ops.generated.js",
    "assets/js/reference/instructions.generated.js",
    "assets/js/reference/syscalls.generated.js",
    "assets/js/app-modules/00-core-store.js",
    "assets/js/app-modules/00-mips-assembly.js",
    "assets/js/app-modules/00-mips-history.js",
    "assets/js/app-modules/00-mips-runtime-state.js",
    "assets/js/app-modules/00-mips-syscalls.js",
    "assets/js/app-modules/00-mips-system.js",
    "assets/js/app-modules/00-core.js"
  ]);
  const COMPILER_SCRIPTS = Object.freeze([
    "assets/js/app-modules/17-mini-c-interface.js",
    "assets/js/app-modules/17-mini-c-preprocessor.js",
    "assets/js/app-modules/17-mini-c-syntax.js",
    "assets/js/app-modules/17-mini-c-codegen.js",
    "assets/js/app-modules/17-mini-c-compiler.js",
    "assets/js/app-modules/17-toolchain-build.js"
  ]);

  let engineLoaded = false;
  let compilerLoaded = false;
  let engine = null;
  let activeRun = null;

  function loadScriptGroup(list) {
    if (typeof workerScope.importScripts !== "function") {
      throw new Error("importScripts is unavailable in this worker environment.");
    }
    workerScope.importScripts(...list.map(resolveAsset));
  }

  function ensureEngineLoaded() {
    if (engineLoaded && typeof workerScope.createMarsEngine === "function") return;
    loadScriptGroup(ENGINE_SCRIPTS);
    engineLoaded = true;
  }

  function ensureCompilerLoaded() {
    const existing = workerScope.WebMarsModules?.miniCCompiler
      || globalThis.WebMarsModules?.miniCCompiler
      || workerScope.MiniCCompiler
      || globalThis.MiniCCompiler;
    if (compilerLoaded && typeof existing?.compile === "function") return;
    if (!engineLoaded) ensureEngineLoaded();
    loadScriptGroup(COMPILER_SCRIPTS);
    compilerLoaded = true;
  }

  function normalizeIncludePath(path) {
    const raw = String(path || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
    const parts = raw.split("/");
    const resolved = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part || part === ".") continue;
      if (part === "..") {
        if (resolved.length === 0) return "";
        resolved.pop();
        continue;
      }
      resolved.push(part);
    }
    return resolved.join("/");
  }

  function buildIncludeResolver(includeMap, libraryFilesMap) {
    const localMap = new Map();
    if (includeMap && typeof includeMap === "object") {
      for (const [key, value] of Object.entries(includeMap)) {
        if (typeof value === "string") localMap.set(normalizeIncludePath(key), value);
      }
    }
    const libFiles = new Map();
    if (libraryFilesMap && typeof libraryFilesMap === "object") {
      for (const [key, value] of Object.entries(libraryFilesMap)) {
        if (typeof value === "string") libFiles.set(normalizeIncludePath(key), value);
      }
    }
    const lookup = (map, candidate) => {
      const clean = normalizeIncludePath(candidate);
      if (map.has(clean)) return { sourceName: clean, source: map.get(clean) };
      const lower = clean.toLowerCase();
      for (const [k, v] of map.entries()) {
        if (k.toLowerCase() === lower || k.toLowerCase().endsWith(`/${lower}`)) {
          return { sourceName: k, source: v };
        }
      }
      return null;
    };
    return (req) => {
      if (req && typeof req === "object") {
        const target = String(req.relativeTarget ?? req.target ?? "").trim();
        const from = String(req.fromSourceName || "");
        const isLib = req.kind === "lib" || /^<libs\//.test(from);
        if (isLib) {
          const hit = lookup(libFiles, target);
          if (hit) return hit;
        }
        const fromDir = from.replace(/\\/g, "/").split("/").slice(0, -1).join("/");
        if (fromDir && !/^[a-zA-Z]:/.test(target)) {
          const joined = lookup(localMap, `${fromDir}/${target}`);
          if (joined) return joined;
        }
        return lookup(localMap, target) || lookup(libFiles, target);
      }
      return lookup(localMap, req) || lookup(libFiles, req);
    };
  }

  function getOrCreateEngine(settings, memoryMap) {
    ensureEngineLoaded();
    if (!engine) {
      engine = workerScope.createMarsEngine({
        settings: settings || {},
        memoryMap: memoryMap || undefined
      });
      if (typeof engine.setRuntimeHooks === "function") {
        engine.setRuntimeHooks({
          readInput: () => ({ wait: true }),
          confirmInput: () => ({ wait: true }),
          messageDialog: () => ({ wait: true })
        });
      }
    } else {
      if (settings && typeof engine.updateSettings === "function") engine.updateSettings(settings);
      if (memoryMap && typeof engine.setMemoryMap === "function") engine.setMemoryMap(memoryMap);
    }
    return engine;
  }

  function createTtyBridge(mmioBase) {
    const base = mmioBase >>> 0;
    const RX_CTRL = base;
    const RX_DATA = (base + 4) >>> 0;
    const TX_CTRL = (base + 8) >>> 0;
    const TX_DATA = (base + 12) >>> 0;
    const rxQueue = [];
    let rxHead = 0;
    const MAX_RX_QUEUE_BYTES = 16_384;
    const txChunks = [];
    let suppressing = false;

    const writeByteSafe = (addr, val) => {
      suppressing = true;
      try { engine.writeByte(addr, val & 0xff); } finally { suppressing = false; }
    };
    const readByteSafe = (addr) => engine.readByte(addr) & 0xff;

    function feedRx() {
      if (rxHead >= rxQueue.length) {
        if (rxHead > 0) {
          rxQueue.length = 0;
          rxHead = 0;
        }
        return;
      }
      if ((readByteSafe(RX_CTRL) & 1) !== 0) return;
      const byte = rxQueue[rxHead++] & 0xff;
      if (rxHead > 1024 && rxHead * 2 >= rxQueue.length) {
        rxQueue.splice(0, rxHead);
        rxHead = 0;
      }
      writeByteSafe(RX_DATA, byte);
      writeByteSafe(RX_CTRL, readByteSafe(RX_CTRL) | 1);
    }

    writeByteSafe(TX_CTRL, 1);
    writeByteSafe(RX_CTRL, 0);

    const detach = engine.registerMemoryObserver({
      start: RX_CTRL,
      end: TX_DATA,
      onRead(detail) {
        if (suppressing) return;
        if ((detail?.address >>> 0) === RX_DATA) {
          writeByteSafe(RX_CTRL, readByteSafe(RX_CTRL) & ~1);
          writeByteSafe(RX_DATA, 0);
          feedRx();
        }
      },
      onWrite(detail) {
        if (suppressing) return;
        if ((detail?.address >>> 0) === TX_DATA) {
          txChunks.push(detail.value & 0xff);
          writeByteSafe(TX_DATA, 0);
          writeByteSafe(TX_CTRL, readByteSafe(TX_CTRL) | 1);
        }
      }
    });

    return {
      enqueueRx(bytes) {
        if (!bytes || !bytes.length) return;
        const pending = rxQueue.length - rxHead;
        const allowed = Math.max(0, MAX_RX_QUEUE_BYTES - pending);
        const count = Math.min(bytes.length, allowed);
        for (let i = 0; i < count; i += 1) rxQueue.push(bytes[i] & 0xff);
        feedRx();
      },
      txSize: () => txChunks.length,
      drainTx() {
        if (txChunks.length === 0) return null;
        const out = new Uint8Array(txChunks.length);
        for (let i = 0; i < txChunks.length; i += 1) out[i] = txChunks[i];
        txChunks.length = 0;
        return out;
      },
      detach
    };
  }

  function exportMemoryDelta() {
    if (!engine?.memoryWords) return null;
    const size = engine.memoryWords.size;
    if (size === 0 || size > 4_194_304) return null;
    const packed = new Uint32Array(size * 2);
    let idx = 0;
    engine.memoryWords.forEach((value, address) => {
      packed[idx++] = address >>> 0;
      packed[idx++] = value >>> 0;
    });
    return packed;
  }

  function exportCompactRegisters() {
    if (!engine?.registers) return null;
    const regs = new Int32Array(engine.registers.length);
    regs.set(engine.registers);
    return regs;
  }

  function exportExtraState() {
    if (!engine) return null;
    const cop0 = engine.cop0Registers ? new Int32Array(engine.cop0Registers) : null;
    const cop1 = engine.cop1Registers ? new Int32Array(engine.cop1Registers) : null;
    const fpuFlags = engine.fpuConditionFlags ? new Uint8Array(engine.fpuConditionFlags) : null;
    return {
      heapPointer: engine.heapPointer >>> 0,
      fpuControlStatus: engine.fpuControlStatus | 0,
      cop0,
      cop1,
      fpuFlags
    };
  }

  // Prefer MessageChannel inside the background worker to avoid the 4ms HTML
  // setTimeout clamping while still yielding cleanly to incoming messages.
  const yieldChannel = typeof workerScope.MessageChannel === "function"
    ? new workerScope.MessageChannel()
    : null;
  let pendingYieldCallback = null;
  if (yieldChannel) {
    yieldChannel.port1.onmessage = () => {
      const fn = pendingYieldCallback;
      pendingYieldCallback = null;
      if (typeof fn === "function") fn();
    };
  }
  function scheduleImmediate(run, fn) {
    if (yieldChannel) {
      pendingYieldCallback = fn;
      run.yieldPending = true;
      yieldChannel.port2.postMessage(0);
    } else {
      run.timerId = workerScope.setTimeout(fn, 0);
    }
  }

  function stopActiveRun(reason = "stopped", discardState = false) {
    if (!activeRun) return null;
    const run = activeRun;
    activeRun = null;
    run.cancelled = true;
    if (run.timerId !== null) {
      workerScope.clearTimeout(run.timerId);
      run.timerId = null;
    }
    if (run.yieldPending) {
      run.yieldPending = false;
      pendingYieldCallback = null;
    }
    const txBytes = run.ttyBridge ? run.ttyBridge.drainTx() : null;
    if (run.ttyBridge) run.ttyBridge.detach();
    const memoryDelta = discardState ? null : exportMemoryDelta();
    const registers = discardState ? null : exportCompactRegisters();
    const extraState = discardState ? null : exportExtraState();
    const transfer = [];
    if (txBytes) transfer.push(txBytes.buffer);
    if (memoryDelta) transfer.push(memoryDelta.buffer);
    if (registers) transfer.push(registers.buffer);
    if (extraState?.cop0) transfer.push(extraState.cop0.buffer);
    if (extraState?.cop1) transfer.push(extraState.cop1.buffer);
    if (extraState?.fpuFlags) transfer.push(extraState.fpuFlags.buffer);
    workerScope.postMessage({
      type: "runEnd",
      sessionId: run.sessionId,
      reason,
      discarded: discardState === true,
      pc: engine ? (engine.pc >>> 0) : 0,
      steps: engine ? (engine.steps || 0) : 0,
      halted: engine ? engine.halted === true : false,
      lastMemoryWriteAddress: engine?.lastMemoryWriteAddress ?? null,
      runIo: run.ioBuffer,
      perfCounters: typeof engine?.getPerfCounters === "function" ? engine.getPerfCounters() : null,
      txBytes,
      registers,
      memoryDelta,
      extraState
    }, transfer);
    run.ioBuffer = "";
    return reason;
  }

  function startRun(message) {
    if (activeRun) stopActiveRun("replaced");
    const sessionId = message.sessionId;
    const eng = getOrCreateEngine(message.settings, message.memoryMap);

    if (typeof message.source === "string") {
      const assembled = eng.assemble(message.source, message.assembleOptions || {});
      if (!assembled?.ok) {
        workerScope.postMessage({
          type: "runError",
          sessionId,
          message: assembled?.errors?.[0]?.message || "Assembly failed in worker.",
          errors: assembled?.errors || []
        });
        return;
      }
    }

    if (Array.isArray(message.breakpoints) && eng.breakpoints?.add) {
      eng.breakpoints.clear();
      for (const addr of message.breakpoints) eng.breakpoints.add(addr >>> 0);
    }

    if (Array.isArray(message.initialRegisters)) {
      for (let i = 0; i < Math.min(eng.registers.length, message.initialRegisters.length); i += 1) {
        eng.registers[i] = message.initialRegisters[i] | 0;
      }
      if (eng.registers.length > 0) eng.registers[0] = 0;
    }
    if (Number.isFinite(message.initialPc)) eng.pc = message.initialPc >>> 0;
    if (message.initialMemory instanceof Uint32Array) {
      eng.memoryWords?.clear?.();
      eng.memoryBytes?.clear?.();
      eng._memPages?.clear?.();
      const pairs = message.initialMemory;
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const addr = pairs[i] >>> 0;
        const word = pairs[i + 1] | 0;
        if (word !== 0) {
          eng.memoryWords?.set(addr, word);
          if (eng.memoryBytes) {
            const b0 = word & 0xff;
            const b1 = (word >>> 8) & 0xff;
            const b2 = (word >>> 16) & 0xff;
            const b3 = (word >>> 24) & 0xff;
            if (b0 !== 0) eng.memoryBytes.set(addr, b0);
            if (b1 !== 0) eng.memoryBytes.set((addr + 1) >>> 0, b1);
            if (b2 !== 0) eng.memoryBytes.set((addr + 2) >>> 0, b2);
            if (b3 !== 0) eng.memoryBytes.set((addr + 3) >>> 0, b3);
          }
        }
      }
    }

    const ttyBridge = Number.isFinite(message.ttyMmioBase)
      ? createTtyBridge(message.ttyMmioBase >>> 0)
      : null;

    const run = {
      sessionId,
      cancelled: false,
      paused: false,
      timerId: null,
      ttyBridge,
      ioBuffer: "",
      lastEmitAt: 0,
      sliceMs: Math.max(4, Math.min(16, Number(message.sliceMs) || 8)),
      emitIntervalMs: Math.max(16, Math.min(200, Number(message.emitIntervalMs) || 33)),
      chunkSteps: Math.max(256, Math.min(16384, Number(message.chunkSteps) || 4096))
    };
    activeRun = run;

    function emitProgress(extra = {}) {
      const txBytes = run.ttyBridge ? run.ttyBridge.drainTx() : null;
      const transfer = [];
      if (txBytes) transfer.push(txBytes.buffer);
      const runIo = run.ioBuffer;
      run.ioBuffer = "";
      workerScope.postMessage({
        type: "runProgress",
        sessionId: run.sessionId,
        pc: eng.pc >>> 0,
        steps: eng.steps || 0,
        halted: eng.halted === true,
        lastMemoryWriteAddress: eng.lastMemoryWriteAddress ?? null,
        runIo,
        perfCounters: typeof eng.getPerfCounters === "function" ? eng.getPerfCounters() : null,
        txBytes,
        ...extra
      }, transfer);
      run.lastEmitAt = performance.now();
    }

    function pump() {
      if (run.cancelled || activeRun !== run || run.paused) return;
      run.timerId = null;
      run.yieldPending = false;
      let delayMs = 0;
      const sliceStartedAt = performance.now();
      const nowFn = () => performance.now();

      // Run multiple fast slices + non-blocking syscalls inside one worker turn
      // so syscall-heavy loops (e.g. printf/MARS-OS) do not pay a timer hop per syscall.
      while (!run.cancelled && activeRun === run && !run.paused) {
        const remainingMs = run.sliceMs - (performance.now() - sliceStartedAt);
        if (remainingMs <= 0) break;

        const fastSlice = typeof eng.runFastSlice === "function"
          ? eng.runFastSlice(remainingMs, nowFn, run.chunkSteps)
          : null;

        if (fastSlice && fastSlice.stopped) {
          stopActiveRun(fastSlice.lastResult?.exception ? "exception" : "normal");
          return;
        }

        if (!fastSlice || fastSlice.executed === 0) {
          const step = eng.step({ includeSnapshot: false, includeMessage: true, includeRuntimeEvent: false });
          if (step.runIo && step.message) run.ioBuffer += step.message;
          if (!step.ok) {
            emitProgress({ faultGroup: step.faultGroup, faultDetail: step.faultDetail, message: step.message });
            stopActiveRun("error");
            return;
          }
          if (step.waitingForInput) {
            emitProgress({ waitingForInput: true });
            stopActiveRun("input");
            return;
          }
          if (step.stoppedOnBreakpoint) {
            stopActiveRun("breakpoint");
            return;
          }
          if (step.done) {
            emitProgress({ haltReason: step.haltReason, message: step.message });
            stopActiveRun(step.exception ? "exception" : "normal");
            return;
          }
          if (step.sleepMs > 0) {
            delayMs = Math.min(50, step.sleepMs | 0);
            break;
          }
        }
        if (run.ttyBridge && run.ttyBridge.txSize() >= 4096) break;
        if (run.ioBuffer.length >= 1024) break;
      }

      const now = performance.now();
      if ((now - run.lastEmitAt) >= run.emitIntervalMs
          || run.ioBuffer.length >= 256
          || (run.ttyBridge && run.ttyBridge.txSize() >= 4096)) {
        emitProgress();
      }
      if (delayMs > 0) run.timerId = workerScope.setTimeout(pump, delayMs);
      else scheduleImmediate(run, pump);
    }

    run.lastEmitAt = performance.now();
    scheduleImmediate(run, pump);
  }

  workerScope.onmessage = function onWorkerMessage(event) {
    const data = event?.data;
    if (!data || typeof data !== "object") return;
    const { id, cmd } = data;

    try {
      if (cmd === "ping") {
        workerScope.postMessage({ id, ok: true });
        return;
      }
      if (cmd === "compile") {
        ensureCompilerLoaded();
        const compiler = workerScope.WebMarsModules?.miniCCompiler
          || globalThis.WebMarsModules?.miniCCompiler
          || workerScope.MiniCCompiler
          || globalThis.MiniCCompiler;
        if (typeof compiler?.compile !== "function") {
          throw new Error("Mini-C compiler did not register inside compute worker.");
        }
        const startedAt = performance.now();
        const result = compiler.compile(String(data.source || ""), {
          ...(data.options || {}),
          includeResolver: buildIncludeResolver(data.includeMap, data.libraryFilesMap),
          useLibrarySources: data.useLibrarySources && typeof data.useLibrarySources === "object" && !Array.isArray(data.useLibrarySources)
            ? data.useLibrarySources
            : {}
        });
        const durationMs = Math.max(0, performance.now() - startedAt);
        workerScope.postMessage({ id, ok: true, result, durationMs });
        return;
      }
      if (cmd === "assemble") {
        const eng = getOrCreateEngine(data.settings, data.memoryMap);
        const startedAt = performance.now();
        const result = eng.assemble(String(data.source || ""), data.options || {});
        const durationMs = Math.max(0, performance.now() - startedAt);
        workerScope.postMessage({ id, ok: true, result, durationMs });
        return;
      }
      if (cmd === "startRun") {
        startRun(data);
        if (id != null) workerScope.postMessage({ id, ok: true });
        return;
      }
      if (cmd === "pauseRun") {
        if (activeRun && activeRun.sessionId === data.sessionId) {
          activeRun.paused = true;
          if (activeRun.timerId !== null) {
            workerScope.clearTimeout(activeRun.timerId);
            activeRun.timerId = null;
          }
          stopActiveRun("paused");
        }
        return;
      }
      if (cmd === "stopRun") {
        if (activeRun && (!data.sessionId || activeRun.sessionId === data.sessionId)) {
          stopActiveRun("user", data.discardState === true);
        }
        return;
      }
      if (cmd === "inputBytes") {
        if (activeRun?.ttyBridge && data.bytes) {
          activeRun.ttyBridge.enqueueRx(data.bytes);
        }
        return;
      }
      if (cmd === "setBreakpoints") {
        if (engine?.breakpoints?.add && Array.isArray(data.breakpoints)) {
          engine.breakpoints.clear();
          for (const addr of data.breakpoints) engine.breakpoints.add(addr >>> 0);
        }
        return;
      }
      if (cmd === "dispose") {
        stopActiveRun("disposed");
        engine = null;
        if (id != null) workerScope.postMessage({ id, ok: true });
      }
    } catch (error) {
      workerScope.postMessage({
        id,
        ok: false,
        error: error instanceof Error ? (error.message || String(error)) : String(error || "Worker error")
      });
    }
  };
})(typeof self !== "undefined" ? self : globalThis);
