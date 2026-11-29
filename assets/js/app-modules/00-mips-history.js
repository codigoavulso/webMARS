// Stores the bounded instruction history and the inverse deltas used by backstep and syscall rollback.
(function registerMipsHistory(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.mipsHistory) return;

  const BACKSTEP_HISTORY_BUDGET_CAP_BYTES = 64 * 1024 * 1024;
  const BACKSTEP_HISTORY_BUDGET_MIN_BYTES = 512 * 1024;
  const BACKSTEP_HISTORY_BUDGET_DIVISOR = 8;
  const GENERIC_MAP_ENTRY_ESTIMATE_BYTES = 40;
  const STRING_CHAR_ESTIMATE_BYTES = 2;

  function storedBytes(entry) {
    const estimate = entry?.estimatedBytes;
    if (Number.isSafeInteger(estimate)) return estimate > 0 ? estimate : 0;
    const bytes = Number(estimate);
    return Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
  }

  class ExecutionHistory {
    constructor() {
      this.clear();
    }

    get length() {
      return this.count;
    }

    clear() {
      this.bytes = 0;
      this.entries = [];
      this.head = 0;
      this.count = 0;
    }

    push(value) {
      this.entries.push(value);
      this.count += 1;
      this.bytes += storedBytes(value);
      return this.count;
    }

    record(state, maxSteps) {
      if (!state || typeof state !== "object") return false;
      if (maxSteps <= 0) {
        this.clear();
        return false;
      }
      const estimated = Number(state.estimatedBytes);
      const size = Number.isFinite(estimated) && estimated > 0
        ? Math.floor(estimated)
        : estimateCapturedStateBytes(state);
      // The byte budget reports pressure. Every instruction in the step window remains reversible.
      this.trim(maxSteps - 1);
      state.estimatedBytes = size;
      // `size` is already normalized above; calling push() would coerce and
      // validate the same per-instruction estimate a second time.
      this.entries.push(state);
      this.count += 1;
      this.bytes += size;
      return true;
    }

    trim(maxSteps) {
      const limit = Math.max(0, maxSteps);
      while (this.count > limit) this.shift();
    }

    startStep(currentStep) {
      if (this.count === 0) return currentStep;
      const oldest = this.peekOldest();
      return Number.isFinite(oldest?.s) ? normalizeStepCount(oldest.s) : Math.max(0, currentStep - this.count);
    }

    pop() {
      if (this.count === 0) return undefined;
      const value = this.entries.pop();
      this.bytes = Math.max(0, this.bytes - storedBytes(value));
      this.count -= 1;
      if (this.count === 0) this.clear();
      return value;
    }

    shift() {
      if (this.count === 0) return undefined;
      const value = this.entries[this.head];
      this.bytes = Math.max(0, this.bytes - storedBytes(value));
      this.entries[this.head] = null;
      this.head += 1;
      this.count -= 1;
      if (this.head >= 4096 && this.head * 2 >= this.entries.length) {
        this.entries = this.entries.slice(this.head);
        this.head = 0;
      } else if (this.count === 0) {
        this.clear();
      }
      return value;
    }

    peekOldest() {
      return this.count > 0 ? this.entries[this.head] : null;
    }

    at(index) {
      const normalized = Number(index) | 0;
      if (normalized < 0 || normalized >= this.count) return undefined;
      return this.entries[this.head + normalized];
    }

    forEach(callback) {
      if (typeof callback !== "function") return;
      for (let index = 0; index < this.count; index += 1) {
        callback(this.entries[this.head + index], index, this);
      }
    }

    *[Symbol.iterator]() {
      for (let index = this.head; index < this.entries.length; index += 1) {
        yield this.entries[index];
      }
    }
  }

  class BackstepMemoryRun {
    constructor(start, maxLength) {
      this.start = start >>> 0;
      this.maxLength = maxLength;
      this.length = 0;
      this.chunks = [];
    }

    push(value) {
      let chunk = this.chunks[this.chunks.length - 1];
      if (!chunk || chunk.length >= chunk.bytes.length) {
        const previousCapacity = chunk?.bytes?.length ?? 0;
        const capacity = previousCapacity === 0
          ? 16
          : Math.min(4096, previousCapacity * 4);
        chunk = {
          bytes: new Uint8Array(capacity),
          length: 0
        };
        this.chunks.push(chunk);
      }
      chunk.bytes[chunk.length] = value & 0xff;
      chunk.length += 1;
      this.length += 1;
    }

    compact() {
      const bytes = new Uint8Array(this.length);
      let targetOffset = 0;
      this.chunks.forEach((chunk) => {
        if (chunk.length <= 0) return;
        bytes.set(chunk.bytes.subarray(0, chunk.length), targetOffset);
        targetOffset += chunk.length;
      });
      return bytes;
    }
  }

  class BackstepMemoryJournal {
    constructor() {
      this.runs = [];
      this.byteLength = 0;
    }

    containsAddress(address) {
      return this.runs.some(run => ((address - run.start) >>> 0) < run.length);
    }

    contiguousLimit(start) {
      let maxLength = 0x100000000;
      // Unsigned distances preserve adjacency across 0xffffffff and 0.
      for (let index = 0; index < this.runs.length - 1; index += 1) {
        const distance = (this.runs[index].start - start) >>> 0;
        if (distance < maxLength) maxLength = distance;
      }
      return maxLength;
    }

    record(address, previousByte) {
      const addr = address >>> 0;
      const last = this.runs[this.runs.length - 1];
      if (last && addr === ((last.start + last.length) >>> 0)) {
        // Find the next saved byte once, when the run first needs to grow.
        last.maxLength ??= this.contiguousLimit(last.start);
        if (last.length >= last.maxLength) return true;
        last.push(previousByte);
        this.byteLength += 1;
        return true;
      }

      if (this.containsAddress(addr)) return true;
      const run = new BackstepMemoryRun(addr, this.runs.length === 0 ? 0x100000000 : null);
      run.push(previousByte);
      this.runs.push(run);
      this.byteLength += 1;
      return true;
    }

    compact() {
      if (this.byteLength === 0) return null;
      const compacted = new Array(this.runs.length * 2);
      let offset = 0;
      this.runs.forEach((run) => {
        compacted[offset] = run.start >>> 0;
        compacted[offset + 1] = run.compact();
        offset += 2;
      });
      return compacted;
    }
  }

  const normalizeStepCount = (value, fallback = 0) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) return fallback;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(numeric));
  };

  function historyPolicy(settings, maxMemoryBytes) {
    const maxBacksteps = Math.max(0, Number(settings.maxBacksteps) | 0);
    const configured = Number(settings.maxBackstepHistoryBytes);
    if (Number.isFinite(configured) && configured > 0) {
      return { maxBacksteps, budgetBytes: Math.floor(configured) };
    }
    if (!Number.isFinite(maxMemoryBytes) || maxMemoryBytes <= 0) {
      return { maxBacksteps, budgetBytes: BACKSTEP_HISTORY_BUDGET_CAP_BYTES };
    }
    const derived = Math.floor(maxMemoryBytes / BACKSTEP_HISTORY_BUDGET_DIVISOR);
    const budgetBytes = Math.max(BACKSTEP_HISTORY_BUDGET_MIN_BYTES, Math.min(BACKSTEP_HISTORY_BUDGET_CAP_BYTES, derived));
    return { maxBacksteps, budgetBytes };
  }

  function estimateMemoryRuns(runs) {
    if (!Array.isArray(runs)) return 0;
    return 32 + runs.reduce((total, value, index) => (
      total + (index % 2 === 0 ? 8 : (value instanceof Uint8Array ? 32 + value.byteLength : 0))
    ), 0);
  }

  function estimateStringStorageBytes(value) {
    return String(value ?? "").length * STRING_CHAR_ESTIMATE_BYTES;
  }

  function estimateByteArrayStorageBytes(value) {
    if (value instanceof Uint8Array) return value.byteLength >>> 0;
    if (Array.isArray(value)) return value.length >>> 0;
    if (value && ArrayBuffer.isView(value)) return value.byteLength >>> 0;
    if (typeof value === "string") return value.length >>> 0;
    return 0;
  }

  function estimateOpenFilesTableBytes(source) {
    if (!(source instanceof Map)) return 0;
    let total = 0;
    source.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      total += GENERIC_MAP_ENTRY_ESTIMATE_BYTES;
      total += estimateStringStorageBytes(entry.name);
      total += estimateByteArrayStorageBytes(entry.data);
    });
    return total;
  }

  function estimateVirtualFileSystemBytes(source) {
    if (!(source instanceof Map)) return 0;
    let total = 0;
    source.forEach((bytes, name) => {
      total += GENERIC_MAP_ENTRY_ESTIMATE_BYTES;
      total += estimateStringStorageBytes(name);
      total += estimateByteArrayStorageBytes(bytes);
    });
    return total;
  }

  function estimateCapturedStateBytes(state) {
    if (!state || typeof state !== "object") return 0;
    const estimateNumericArray = (value) => Array.isArray(value)
      ? 32 + (value.length * 8)
      : 0;
    const registerBytes =
      estimateNumericArray(state.r)
      + estimateNumericArray(state.c0)
      + estimateNumericArray(state.c1)
      + estimateNumericArray(state.ff);
    const memoryChangesBytes = estimateMemoryRuns(state.m);
    const zeroTextWordBytes = state.zeroTextWords instanceof Map
      ? 32 + state.zeroTextWords.size * GENERIC_MAP_ENTRY_ESTIMATE_BYTES
      : 0;
    const openFilesBytes = estimateOpenFilesTableBytes(state.of);
    const virtualFileSystemBytes = estimateVirtualFileSystemBytes(state.vf);
    const randomStreamsBytes = state.rs instanceof Map
      ? (state.rs.size * GENERIC_MAP_ENTRY_ESTIMATE_BYTES)
      : 0;
    const argsRegistryBytes = Array.isArray(state.ar)
      ? state.ar.reduce((total, entry) => (
          total
          + GENERIC_MAP_ENTRY_ESTIMATE_BYTES
          + estimateStringStorageBytes(entry?.kind)
          + estimateStringStorageBytes(entry?.name)
        ), 0)
      : 0;
    const imageHandlesBytes = state.ih instanceof Map
      ? Array.from(state.ih.values()).reduce((total, image) => (
          total
          + GENERIC_MAP_ENTRY_ESTIMATE_BYTES
          + estimateStringStorageBytes(image?.path)
        ), 0)
      : 0;
    return Math.max(
      112,
      112
      + registerBytes
      + memoryChangesBytes
      + zeroTextWordBytes
      + openFilesBytes
      + virtualFileSystemBytes
      + randomStreamsBytes
      + argsRegistryBytes
      + imageHandlesBytes
    );
  }

  function applyUndoPairs(target, pairs) {
    if (!target || !Array.isArray(pairs)) return;
    for (let offset = 0; offset + 1 < pairs.length; offset += 2) {
      const index = pairs[offset] | 0;
      if (index < 0 || index >= target.length) continue;
      target[index] = pairs[offset + 1] | 0;
    }
  }

  function recordIndexedUndo(journal, key, target, index) {
    const normalizedIndex = index | 0;
    if (!journal || !target || normalizedIndex < 0 || normalizedIndex >= target.length) return;
    let pairs = journal[key];
    if (!Array.isArray(pairs)) {
      pairs = [];
      journal[key] = pairs;
      journal.estimatedBytes = Math.max(112, Number(journal.estimatedBytes) || 0) + 32;
    } else {
      for (let offset = 0; offset + 1 < pairs.length; offset += 2) {
        if ((pairs[offset] | 0) === normalizedIndex) return;
      }
    }
    pairs.push(normalizedIndex, target[normalizedIndex] | 0);
    journal.estimatedBytes += 16;
  }

  function recordMemoryByte(journal, address, previousByte) {
    if (!journal || journal.captureResources !== true) return;
    if (!(journal.memoryChanges instanceof BackstepMemoryJournal)) journal.memoryChanges = new BackstepMemoryJournal();
    journal.memoryChanges.record(address, previousByte);
  }

  function finishMemoryJournal(journal) {
    if (journal.memoryChanges instanceof BackstepMemoryJournal) {
      const runs = journal.memoryChanges.compact();
      if (runs) {
        journal.m = runs;
        journal.estimatedBytes += estimateMemoryRuns(runs);
      }
    }
    journal.memoryChanges = null;
  }

  registry.mipsHistory = Object.freeze({
    ExecutionHistory, historyPolicy, normalizeStepCount,
    recordMemoryByte, finishMemoryJournal, recordIndexedUndo, applyUndoPairs,
    mapEntryBytes: GENERIC_MAP_ENTRY_ESTIMATE_BYTES,
    estimateStringStorageBytes, estimateByteArrayStorageBytes, estimateOpenFilesTableBytes,
    estimateVirtualFileSystemBytes, estimateCapturedStateBytes
  });
})(typeof window !== "undefined" ? window : globalThis);
