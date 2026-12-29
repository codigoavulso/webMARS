// Main-thread client for the dedicated background compute Web Worker.
// Provides async off-thread Mini-C compilation, MIPS assembly, and background
// VM execution with automatic fallback when Web Workers are unavailable.
(function registerComputeWorkerClient(rootScope) {
  "use strict";
  const scope = rootScope || (typeof window !== "undefined" ? window : globalThis);
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});
  if (registry.computeWorker) return;

  const DEFAULT_WORKER_PATH = "assets/js/workers/compute-worker.js";
  const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

  function createComputeWorkerClient(options = {}) {
    const WorkerCtor = options.Worker || scope.Worker;
    const workerPath = String(options.workerPath || DEFAULT_WORKER_PATH);
    let worker = null;
    let workerFailed = false;
    let nextId = 1;
    let nextSessionId = 1;
    const pending = new Map();
    const runSessions = new Map();

    function isAvailable() {
      if (workerFailed) return false;
      if (typeof WorkerCtor !== "function") return false;
      if (scope.location?.protocol === "file:") return false;
      return true;
    }

    function rejectAllPending(reason) {
      pending.forEach((entry) => {
        if (entry.timer) scope.clearTimeout?.(entry.timer);
        entry.reject(reason);
      });
      pending.clear();
      runSessions.forEach((handlers) => {
        try { handlers.onError?.({ message: reason.message || String(reason) }); } catch { /* ignore */ }
      });
      runSessions.clear();
    }

    function ensureWorker() {
      if (!isAvailable()) return null;
      if (worker) return worker;
      try {
        worker = new WorkerCtor(workerPath);
      } catch {
        workerFailed = true;
        return null;
      }
      worker.onmessage = (event) => {
        const data = event?.data;
        if (!data || typeof data !== "object") return;
        if (data.type === "runProgress") {
          runSessions.get(data.sessionId)?.onProgress?.(data);
          return;
        }
        if (data.type === "runEnd") {
          const handlers = runSessions.get(data.sessionId);
          runSessions.delete(data.sessionId);
          handlers?.onEnd?.(data);
          return;
        }
        if (data.type === "runError") {
          const handlers = runSessions.get(data.sessionId);
          runSessions.delete(data.sessionId);
          handlers?.onError?.(data);
          return;
        }
        const entry = pending.get(data.id);
        if (!entry) return;
        pending.delete(data.id);
        if (entry.timer) scope.clearTimeout?.(entry.timer);
        if (data.ok) entry.resolve(data);
        else entry.reject(new Error(data.error || "Compute worker request failed."));
      };
      worker.onerror = () => {
        workerFailed = true;
        const failed = worker;
        worker = null;
        try { failed?.terminate?.(); } catch { /* ignore */ }
        rejectAllPending(new Error("Compute worker terminated unexpectedly."));
      };
      return worker;
    }

    function request(payload, transfer = [], timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
      const instance = ensureWorker();
      if (!instance) return Promise.reject(new Error("Compute worker unavailable."));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = typeof scope.setTimeout === "function"
          ? scope.setTimeout(() => {
              pending.delete(id);
              reject(new Error("Compute worker request timed out."));
            }, timeoutMs)
          : null;
        pending.set(id, { resolve, reject, timer });
        try {
          instance.postMessage({ ...payload, id }, transfer);
        } catch (error) {
          pending.delete(id);
          if (timer) scope.clearTimeout?.(timer);
          reject(error);
        }
      });
    }

    async function compile(source, compileOptions = {}, includeMap = null, useLibrarySources = {}, libraryFilesMap = null) {
      const res = await request({
        cmd: "compile",
        source: String(source || ""),
        options: compileOptions,
        includeMap,
        useLibrarySources,
        libraryFilesMap
      });
      return res.result;
    }

    async function assemble(source, assembleOptions = {}, settings = null, memoryMap = null) {
      const res = await request({
        cmd: "assemble",
        source: String(source || ""),
        options: assembleOptions,
        settings,
        memoryMap
      });
      return res.result;
    }

    function startRun(config, handlers = {}) {
      const instance = ensureWorker();
      if (!instance) return null;
      const sessionId = nextSessionId++;
      runSessions.set(sessionId, handlers);
      const transfer = [];
      if (config.initialMemory instanceof Uint32Array) transfer.push(config.initialMemory.buffer);
      try {
        instance.postMessage({ ...config, cmd: "startRun", sessionId }, transfer);
      } catch {
        runSessions.delete(sessionId);
        return null;
      }
      return {
        sessionId,
        pause() {
          try { instance.postMessage({ cmd: "pauseRun", sessionId }); } catch { /* ignore */ }
        },
        stop(opts = {}) {
          try {
            instance.postMessage({
              cmd: "stopRun",
              sessionId,
              discardState: opts?.discardState === true
            });
          } catch { /* ignore */ }
        },
        sendInput(bytes) {
          const payload = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes || []);
          try {
            instance.postMessage({ cmd: "inputBytes", sessionId, bytes: payload }, [payload.buffer]);
          } catch { /* ignore */ }
        },
        setBreakpoints(breakpoints) {
          try {
            instance.postMessage({ cmd: "setBreakpoints", sessionId, breakpoints: Array.from(breakpoints || []) });
          } catch { /* ignore */ }
        }
      };
    }

    function terminate() {
      const instance = worker;
      worker = null;
      if (instance) {
        try { instance.terminate(); } catch { /* ignore */ }
      }
      rejectAllPending(new Error("Compute worker disposed."));
    }

    return Object.freeze({
      isAvailable,
      compile,
      assemble,
      startRun,
      terminate
    });
  }

  registry.computeWorker = Object.freeze({
    createComputeWorkerClient,
    defaultClient: createComputeWorkerClient()
  });
})(typeof window !== "undefined" ? window : globalThis);
