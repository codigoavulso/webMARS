// JSON and Map representations used by saved sessions and engine clients.
(function registerMipsRuntimeState(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMipsRuntimeState) return;

  function createMipsRuntimeState({
    memoryMapFields, toHex, maxRandomState, maxRandomStreams, maxOpenFiles, createTextAddressCheck
  }) {
    const randomStreamLimit = Number.isSafeInteger(maxRandomStreams) && maxRandomStreams > 0
      ? maxRandomStreams
      : 65_536;
    const openFileLimit = Number.isSafeInteger(maxOpenFiles) && maxOpenFiles > 0
      ? maxOpenFiles
      : 32;
    function isRecord(value) {
      return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    const isUint32 = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff;
    const isWordValue = (value) => (
      Number.isSafeInteger(value)
      && value >= -0x80000000
      && value <= 0xffffffff
    );
    const isStepCount = (value) => Number.isSafeInteger(value) && value >= 0;
    const isWordArray = (value, minimumLength) => (
      Array.isArray(value)
      && value.length >= minimumLength
      && value.every(isWordValue)
    );
    const isEntryCollection = (value) => value instanceof Map || Array.isArray(value);

    function encode(machine, options = {}) {
      const includeProgram = options.includeProgram !== false;
      const includeBreakpoints = options.includeBreakpoints !== false;
      const includeExecutionPlan = includeProgram && options.includeExecutionPlan === true;
      return {
        runtimeRevision: machine.runtimeRevision >>> 0,
        assembled: machine.assembled,
        halted: machine.halted,
        pc: machine.pc >>> 0,
        steps: machine.steps,
        heapPointer: machine.heapPointer >>> 0,
        delayedBranchTarget: machine.delayedBranchTarget == null ? null : (machine.delayedBranchTarget >>> 0),
        delayedBranchAddress: machine.delayedBranchAddress == null ? null : (machine.delayedBranchAddress >>> 0),
        llReservationAddress: machine.llReservationAddress == null ? null : (machine.llReservationAddress >>> 0),
        lastMemoryWriteAddress: machine.lastMemoryWriteAddress == null ? null : (machine.lastMemoryWriteAddress >>> 0),
        pendingExternalInterrupt: machine.pendingExternalInterrupt >>> 0,
        ...(machine.system?.isAnyActive?.() ? { systemState: machine.system.exportState() } : {}),
        memoryUsageBytes: machine.getMemoryUsageBytes(),
        maxMemoryBytes: machine.getMaxMemoryBytes(),
        backstepDepth: machine.executionHistory.length,
        backstepHistoryStartStep: machine.getBackstepHistoryStartStep(),
        backstepHistoryBytes: machine.getBackstepHistoryUsageBytes(),
        backstepHistoryBudgetBytes: machine.getBackstepHistoryBudgetBytes(),
        registers: Array.from(machine.registers, (value) => value | 0),
        cop0: Array.from(machine.cop0Registers, (value) => value | 0),
        cop1: Array.from(machine.cop1Registers, (value) => value | 0),
        fpuFlags: Array.from(machine.fpuConditionFlags, (value) => value | 0),
        fpuControlStatus: machine.getFpuControlStatus(),
        memoryWords: Array.from(machine.memoryWords.entries(), ([address, value]) => [address >>> 0, value | 0]),
        ...(machine.zeroTextWords.size ? { zeroTextWords: Array.from(machine.zeroTextWords) } : {}),
        randomStreams: Array.from(machine.randomStreams.entries(), ([stream, state]) => [
          stream | 0,
          Math.trunc(Number(state))
        ]),
        openFiles: Array.from(machine.cloneOpenFilesTable(machine.openFiles).entries(), ([fd, file]) => [
          fd | 0,
          {
            ...file,
            data: Array.from(file.data, (value) => value & 0xff)
          }
        ]),
        virtualFileSystem: Array.from(machine.cloneVirtualFileSystemMap(machine.virtualFileSystem).entries(), ([name, bytes]) => [
          String(name),
          Array.from(bytes, (value) => value & 0xff)
        ]),
        stdinClosed: machine.stdinClosed === true,
        argsRegistry: machine.cloneArgsRegistry(machine.argsRegistry),
        lastProgramArguments: Array.isArray(machine.lastProgramArguments)
          ? machine.lastProgramArguments.map((value) => String(value))
          : [],
        imageHandles: Array.from(machine.cloneImageHandleMap(machine.imageHandles).entries(), ([handle, image]) => [
          handle | 0,
          { ...image }
        ]),
        nextImageHandleId: Math.max(1, machine.nextImageHandleId | 0),
        bitmapMmioConfig: machine.getBitmapMmioConfig(),
        memoryMap: { ...machine.memoryMap },
        source: includeProgram ? String(machine.program.source ?? "") : "",
        textRows: includeProgram
          ? machine.program.textRows.map((row) => ({
              index: row.index | 0,
              address: row.address >>> 0,
              line: row.line | 0,
              source: String(row.source ?? ""),
              basic: String(row.basic ?? row.source ?? ""),
              machineCodeHex: row.machineCodeHex == null ? "" : String(row.machineCodeHex),
              addressHex: row.addressHex == null ? toHex(row.address) : String(row.addressHex),
              code: row.code ?? null
            }))
          : [],
        executionPlan: includeExecutionPlan ? machine.buildExecutionPlan() : [],
        labels: includeProgram
          ? Array.from(machine.program.labels.entries(), ([label, address]) => ({
              label: String(label),
              address: address >>> 0
            }))
          : [],
        warnings: includeProgram ? machine.program.warnings.map((entry) => ({ ...entry })) : [],
        errors: includeProgram ? machine.program.errors.map((entry) => ({ ...entry })) : [],
        ...(includeBreakpoints
          ? {
            breakpoints: Array.from(machine.breakpoints, (address) => address >>> 0),
            breakpointsEnabled: machine.breakpointsEnabled !== false
          }
          : {})
      };
    }

    function validOptionalFields(snapshot, machine) {
      const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
      if (hasOwn(snapshot, "cop0") && !isWordArray(snapshot.cop0, machine.cop0Registers.length)) return false;
      if (hasOwn(snapshot, "cop1") && !isWordArray(snapshot.cop1, machine.cop1Registers.length)) return false;
      if (
        hasOwn(snapshot, "fpuFlags")
        && (
          !Array.isArray(snapshot.fpuFlags)
          || snapshot.fpuFlags.length < machine.fpuConditionFlags.length
          || snapshot.fpuFlags.some((value) => value !== 0 && value !== 1 && value !== false && value !== true)
        )
      ) return false;
      if (hasOwn(snapshot, "fpuControlStatus") && !isWordValue(snapshot.fpuControlStatus)) return false;
      if (hasOwn(snapshot, "pendingExternalInterrupt") && !isUint32(snapshot.pendingExternalInterrupt)) return false;
      if (hasOwn(snapshot, "systemState") && snapshot.systemState !== undefined) {
        const ss = snapshot.systemState;
        const tlbSize = machine.system?.getSummary?.()?.tlbSize;
        if (!isRecord(ss)
          || !Array.isArray(ss.cop0SelBank)
          || ss.cop0SelBank.length !== 32
          || !Array.isArray(ss.tlbEntries)
          || !Number.isSafeInteger(tlbSize)
          || ss.tlbEntries.length !== tlbSize
          || !isRecord(ss.pic) || !isRecord(ss.uart) || !isRecord(ss.disk)) return false;
      }

      for (const field of [
        "delayedBranchTarget",
        "delayedBranchAddress",
        "llReservationAddress",
        "lastMemoryWriteAddress"
      ]) {
        if (hasOwn(snapshot, field) && snapshot[field] !== null && !isUint32(snapshot[field])) return false;
      }

      if (hasOwn(snapshot, "memoryMap")) {
        if (!isRecord(snapshot.memoryMap)) return false;
        for (const field of memoryMapFields) {
          if (hasOwn(snapshot.memoryMap, field) && !isUint32(snapshot.memoryMap[field])) {
            return false;
          }
        }
      }
      if (hasOwn(snapshot, "source") && typeof snapshot.source !== "string") return false;
      if (
        hasOwn(snapshot, "breakpoints")
        && (!Array.isArray(snapshot.breakpoints) || snapshot.breakpoints.some((address) => !isUint32(address)))
      ) return false;
      for (const field of ["virtualFileSystem", "imageHandles"]) {
        if (hasOwn(snapshot, field) && !isEntryCollection(snapshot[field])) return false;
      }
      if (hasOwn(snapshot, "openFiles")) {
        const openFiles = snapshot.openFiles;
        if (!isEntryCollection(openFiles)) return false;
        const entryCount = openFiles instanceof Map ? openFiles.size : openFiles.length;
        if (entryCount > openFileLimit) return false;
        let totalBytes = 0;
        try {
          for (const entry of openFiles) {
            if (!Array.isArray(entry) || entry.length < 2 || !entry[1] || typeof entry[1] !== "object") continue;
            const length = machine.getByteArrayLength(entry[1].data);
            if (length === null || length > machine.getSyscallBufferLimitBytes()) return false;
            totalBytes += length;
            if (!Number.isSafeInteger(totalBytes)
                || totalBytes > machine.getVirtualFileSystemStorageLimitBytes()) return false;
          }
        } catch {
          return false;
        }
      }
      if (hasOwn(snapshot, "randomStreams")) {
        const streams = snapshot.randomStreams;
        if (!isEntryCollection(streams)) return false;
        const count = streams instanceof Map ? streams.size : streams.length;
        if (count > randomStreamLimit) return false;
      }
      for (const field of ["labels", "warnings", "errors", "argsRegistry", "lastProgramArguments"]) {
        if (hasOwn(snapshot, field) && !Array.isArray(snapshot[field])) return false;
      }
      return !hasOwn(snapshot, "stdinClosed") || typeof snapshot.stdinClosed === "boolean";
    }

    function prepareZeroTextWords(snapshot, memoryMap, memoryBytes, textRows) {
      const zeroTextWords = new Set();
      if (!Object.prototype.hasOwnProperty.call(snapshot, "zeroTextWords")) return zeroTextWords;
      if (!Array.isArray(snapshot.zeroTextWords)) return null;
      const isTextAddress = createTextAddressCheck(memoryMap);
      const assembledAddresses = new Set(textRows.map((row) => Number.isFinite(row?.address) ? row.address >>> 0 : 0));
      for (const address of snapshot.zeroTextWords) {
        if (!isUint32(address) || (address & 0x3) !== 0 || !isTextAddress(address) || assembledAddresses.has(address)) {
          return null;
        }
        if (memoryBytes.has(address) || memoryBytes.has((address + 1) >>> 0)
          || memoryBytes.has((address + 2) >>> 0) || memoryBytes.has((address + 3) >>> 0)) return null;
        zeroTextWords.add(address);
      }
      return zeroTextWords;
    }

    // Check required and optional fields before the engine commits any state.
    // Older snapshots may omit devices and coprocessor state.
    function prepareImport(snapshot, rawOptions, machine) {
      if (!isRecord(snapshot)) return null;
      const options = isRecord(rawOptions) ? rawOptions : {};
      const preserveProgram = options.preserveProgram === true;
      const registers = snapshot.registers;
      if (
        typeof snapshot.assembled !== "boolean"
        || typeof snapshot.halted !== "boolean"
        || !isUint32(snapshot.pc)
        || !isStepCount(snapshot.steps)
        || !isUint32(snapshot.heapPointer)
        || !isWordArray(registers, machine.registers.length)
        || !isEntryCollection(snapshot.memoryWords)
        || (!preserveProgram && !Array.isArray(snapshot.textRows))
      ) return null;

      const memoryEntries = snapshot.memoryWords instanceof Map
        ? Array.from(snapshot.memoryWords.entries())
        : snapshot.memoryWords;
      if (memoryEntries.some((entry) => (
        !Array.isArray(entry)
        || entry.length < 2
        || !isUint32(entry[0])
        || ((entry[0] >>> 0) & 0x3) !== 0
        || !isWordValue(entry[1])
      ))) return null;

      if (!validOptionalFields(snapshot, machine)) return null;

      const updateMemoryMap = options.preserveMemoryMap !== true && isRecord(snapshot.memoryMap);
      const memoryMap = updateMemoryMap ? { ...machine.memoryMap, ...snapshot.memoryMap } : machine.memoryMap;
      const heapBase = memoryMap.heapBase >>> 0;
      const heapPointer = snapshot.heapPointer >>> 0;
      const stackPointer = Number.isFinite(registers[29])
        ? registers[29] >>> 0
        : (memoryMap.stackPointer ?? memoryMap.stackBase) >>> 0;
      const memoryBytes = new Map();
      memoryEntries.forEach(([address, value]) => {
        for (let index = 0; index < 4; index += 1) {
          const byteAddress = (address + index) >>> 0;
          const byteValue = (value >>> (index * 8)) & 0xff;
          if (byteValue === 0) memoryBytes.delete(byteAddress);
          else memoryBytes.set(byteAddress, byteValue);
        }
      });
      const textRows = preserveProgram ? machine.program?.textRows ?? [] : snapshot.textRows;
      const zeroTextWords = prepareZeroTextWords(snapshot, memoryMap, memoryBytes, textRows);
      if (!zeroTextWords) return null;
      let heapMappedBytes = 0;
      memoryBytes.forEach((_value, address) => {
        if (address >= heapBase && address < heapPointer) {
          heapMappedBytes += 1;
        }
      });
      return {
        preserveProgram,
        preserveBreakpoints: options.preserveBreakpoints === true,
        updateMemoryMap,
        memoryMap,
        heapBase,
        heapPointer,
        stackPointer,
        memoryBytes,
        zeroTextWords,
        heapMappedBytes,
        pendingExternalInterrupt: snapshot.pendingExternalInterrupt ?? 0,
        accountedBytes: heapPointer - heapBase + memoryBytes.size + zeroTextWords.size - heapMappedBytes
      };
    }

    function registerBank(values, size, ArrayType = Int32Array) {
      const bank = new ArrayType(size);
      if (Array.isArray(values)) bank.set(values.slice(0, size));
      return bank;
    }

    function serviceMap(entries) {
      return new Map(Array.from(entries).filter((entry) => Array.isArray(entry) && entry.length >= 2));
    }

    function readRandomStreams(entries) {
      const streams = new Map();
      for (const entry of entries || []) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const stream = Number(entry[0]);
        const state = Number(entry[1]);
        if (Number.isFinite(stream) && Number.isSafeInteger(state) && state >= 0 && state <= maxRandomState) {
          streams.set(stream | 0, state);
        }
      }
      return streams;
    }

    function nextImageHandleId(snapshot, images) {
      let derivedNextImageHandleId = 1;
      images.forEach((_image, handle) => {
        const sequence = (handle >>> 0) - 0x60000000;
        if (sequence >= derivedNextImageHandleId && sequence < 0x20000000) {
          derivedNextImageHandleId = sequence + 1;
        }
      });
      const requestedNextImageHandleId = Object.prototype.hasOwnProperty.call(snapshot, "nextImageHandleId")
        ? Math.max(1, Number(snapshot.nextImageHandleId) | 0)
        : 1;
      return Math.max(derivedNextImageHandleId, requestedNextImageHandleId);
    }

    function readProgram(snapshot) {
      const labels = Array.isArray(snapshot.labels) ? snapshot.labels : [];
      const textRows = snapshot.textRows.map((row, index) => ({
        index: Number.isFinite(row?.index) ? (row.index | 0) : index,
        address: Number.isFinite(row?.address) ? (row.address >>> 0) : 0,
        addressHex: row?.addressHex ? String(row.addressHex) : toHex(Number.isFinite(row?.address) ? row.address : 0),
        line: Number.isFinite(row?.line) ? (row.line | 0) : 0,
        source: String(row?.source ?? ""),
        basic: String(row?.basic ?? row?.source ?? ""),
        machineCodeHex: row?.machineCodeHex == null ? "" : String(row.machineCodeHex),
        code: row?.code ?? null
      }));
      return {
        source: String(snapshot.source ?? ""),
        textRows,
        textRowByAddress: new Map(textRows.map((row) => [row.address >>> 0, row])),
        labels: new Map(labels.map((entry) => [String(entry?.label ?? ""), Number(entry?.address) >>> 0])),
        warnings: Array.isArray(snapshot.warnings) ? snapshot.warnings.map((entry) => ({ ...entry })) : [],
        errors: Array.isArray(snapshot.errors) ? snapshot.errors.map((entry) => ({ ...entry })) : []
      };
    }

    function prepareResources(snapshot, state, machine) {
      const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
      const openFiles = hasOwn(snapshot, "openFiles")
        ? machine.cloneOpenFilesTable(serviceMap(snapshot.openFiles))
        : new Map();
      machine.createStdioOpenFileTable().forEach((file, fd) => {
        if (!openFiles.has(fd)) openFiles.set(fd, file);
      });
      const imageHandles = hasOwn(snapshot, "imageHandles")
        ? machine.cloneImageHandleMap(serviceMap(snapshot.imageHandles))
        : new Map();
      return {
        openFiles,
        imageHandles,
        nextImageHandleId: nextImageHandleId(snapshot, imageHandles),
        randomStreams: readRandomStreams(hasOwn(snapshot, "randomStreams") ? snapshot.randomStreams : null),
        virtualFileSystem: hasOwn(snapshot, "virtualFileSystem")
          ? machine.cloneVirtualFileSystemMap(serviceMap(snapshot.virtualFileSystem))
          : null,
        argsRegistry: hasOwn(snapshot, "argsRegistry") ? machine.cloneArgsRegistry(snapshot.argsRegistry) : [],
        lastProgramArguments: hasOwn(snapshot, "lastProgramArguments")
          ? snapshot.lastProgramArguments.map((value) => String(value))
          : [],
        program: state.preserveProgram ? null : readProgram(snapshot)
      };
    }

    return { encode, prepareImport, prepareResources, registerBank };
  }

  registry.createMipsRuntimeState = createMipsRuntimeState;
})(typeof window !== "undefined" ? window : globalThis);
