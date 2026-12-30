const DEFAULT_SETTINGS = {
  version: "4.5",
  cloudApiBase: "",
  extendedAssembler: true,
  bareMachine: false,
  assembleOnOpen: false,
  assembleAll: false,
  delayedBranching: false,
  warningsAreErrors: false,
  startAtMain: false,
  strictMarsCompatibility: false,
  selfModifyingCode: false,
  popupSyscallInput: true,
  programArguments: false,
  programArgumentsLine: "",
  systemMode: false,
  cop0TimerEnabled: false,
  mmuEnabled: false,
  privilegeSeparation: false,
  systemDevicesEnabled: false,
  maxMessageCharacters: 200000,
  maxErrors: 200,
  maxBacksteps: 100,
  maxUserStorageBytes: 1024 * 1024,
  maxMemoryBytes: 0x7fffffff,
  fileExtensions: ["asm", "s"],
  asciiNonPrint: "."
};

const DEFAULT_MEMORY_MAP = {
  textBase: 0x00400000,
  externBase: 0x10000000,
  dataSegmentBase: 0x10000000,
  globalPointer: 0x10008000,
  dataBase: 0x10010000,
  heapBase: 0x10040000,
  stackPointer: 0x7fffeffc,
  stackBase: 0x7ffffffc,
  kernelBase: 0x80000000,
  kernelTextBase: 0x80000000,
  kernelDataBase: 0x90000000,
  exceptionHandlerAddress: 0x80000180,
  mmioBase: 0xffff0000
};
const JAVA_MARS_ENDIANNESS = "little";
const EMPTY_RUNTIME_EVENT_LIST = Object.freeze([]);
const EMPTY_SNAPSHOT_OPTIONS = Object.freeze({});
const RETURN_RUNTIME_PAYLOAD = (payload) => payload;
const GO_STEP_OPTIONS = Object.freeze({
  includeSnapshot: false,
  includeMessage: false,
  deferMessage: true
});
const MEMORY_CONFIG_PRESETS = {
  Default: {
    id: "Default",
    label: "Default",
    ...DEFAULT_MEMORY_MAP
  },
  CompactDataAtZero: {
    id: "CompactDataAtZero",
    label: "Compact, Data at Address 0",
    textBase: 0x00003000,
    externBase: 0x00001000,
    dataSegmentBase: 0x00000000,
    globalPointer: 0x00001800,
    dataBase: 0x00000000,
    heapBase: 0x00002000,
    stackPointer: 0x00002ffc,
    stackBase: 0x00002ffc,
    kernelBase: 0x00004000,
    kernelTextBase: 0x00004000,
    kernelDataBase: 0x00005000,
    exceptionHandlerAddress: 0x00004180,
    mmioBase: 0x00007f00
  },
  CompactTextAtZero: {
    id: "CompactTextAtZero",
    label: "Compact, Text at Address 0",
    textBase: 0x00000000,
    externBase: 0x00001000,
    dataSegmentBase: 0x00001000,
    globalPointer: 0x00001800,
    dataBase: 0x00002000,
    heapBase: 0x00003000,
    stackPointer: 0x00003ffc,
    stackBase: 0x00003ffc,
    kernelBase: 0x00004000,
    kernelTextBase: 0x00004000,
    kernelDataBase: 0x00005000,
    exceptionHandlerAddress: 0x00004180,
    mmioBase: 0x00007f00
  }
};
const INITIAL_SOURCE = `# MARS 4.5 web shell
# Example program
.text
main:
li $t0, 5
li $t1, 7
add $t2, $t0, $t1
move $a0, $t2
li $v0, 1
syscall
li $a0, 10
li $v0, 11
syscall
li $v0, 10
syscall`;

const RUNTIME_STRING_SCAN_HARD_LIMIT = 1024 * 1024;
const VFS_STORAGE_KEY = "webmars-vfs-v1";
const MAX_VFS_STORAGE_METADATA_CHARS = 1024 * 1024;
const MAX_VFS_STORAGE_FILES = 8192;
const BITMAP_MMIO_PROTOCOL = Object.freeze({
  magic: 0x57424d50,
  version: 1,
  targetDisplay: 1,
  targetTerminal: 2,
  targetBoth: 3,
  commandApply: 1,
  commandClear: 2,
  offsets: Object.freeze({
    signature: 0x20,
    version: 0x24,
    target: 0x28,
    displayWidth: 0x2c,
    displayHeight: 0x30,
    unitWidth: 0x34,
    unitHeight: 0x38,
    framebuffer: 0x3c,
    command: 0x40
  }),
  maxDisplayDimension: 2048,
  maxUnitDimension: 256,
  maxFramebufferPixels: 1024 * 1024
});
globalThis.WebMarsBitmapMmio = BITMAP_MMIO_PROTOCOL;
const STRICT_MARS_SEGMENT_BYTES = 4 * 1024 * 1024;
const STRICT_MARS_MMIO_BYTES = 64 * 1024;
const MAX_DECODED_INSTRUCTION_CACHE_ENTRIES = 16_384;
const HEAP_STACK_GUARD_BYTES = 4;
const SYSCALL_BUFFER_HARD_LIMIT_BYTES = 16 * 1024 * 1024;
const SYSCALL_STRING_HARD_LIMIT_CHARACTERS = 1024 * 1024;
const SYSCALL_ARRAY_HARD_LIMIT_ELEMENTS = 1024 * 1024;
const SYSCALL_IMAGE_HARD_LIMIT_PIXELS = 1024 * 1024;
const SYSCALL_IMAGE_HARD_LIMIT_DIMENSION = 32768;
const DATA_DIRECTIVE_REPETITION_HARD_LIMIT = 1024 * 1024;
const UINT32_WRAP = 0x1_0000_0000n;
const UINT32_ADDRESS_SPACE = 0x1_0000_0000;

function normalizeMemoryRangeLength(byteLength) {
  const length = Number(byteLength);
  return Number.isSafeInteger(length) ? Math.max(1, length) : 1;
}

function unsignedRangeContains(address, byteLength, start, sizeBytes) {
  const numericLength = Number(byteLength);
  const numericWindowSize = Number(sizeBytes);
  const length = BigInt(Number.isSafeInteger(numericLength) ? Math.max(1, numericLength) : 1);
  const windowSize = BigInt(Number.isSafeInteger(numericWindowSize) ? Math.max(1, numericWindowSize) : 1);
  const addrStart = BigInt(address >>> 0);
  const windowStart = BigInt(start >>> 0);
  const windowEnd = windowStart + windowSize;
  const addrEnd = addrStart + length;

  if (windowEnd <= UINT32_WRAP) {
    return addrStart >= windowStart && addrEnd <= windowEnd;
  }

  const wrappedEnd = windowEnd - UINT32_WRAP;
  const startInWindow = addrStart >= windowStart || addrStart < wrappedEnd;
  const endAddress = (addrEnd - 1n) % UINT32_WRAP;
  const endInWindow = endAddress >= windowStart || endAddress < wrappedEnd;
  return startInWindow && endInWindow;
}

function nearestHigherAddress(start, candidates, fallback = 0x1_0000_0000) {
  const base = Number(start) >>> 0;
  let boundary = fallback;
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (!Number.isFinite(value)) continue;
    const address = value >>> 0;
    if (address > base && address < boundary) boundary = address;
  }
  return boundary;
}

function compactAddressSpaceEnd(mmioBase) {
  const base = mmioBase >>> 0;
  if (base >= 0x10000) return 0x1_0000_0000;
  let end = 1;
  while (end <= base && end < 0x1_0000_0000) end *= 2;
  return end;
}

function getBitmapMmioAddresses(memoryMap = DEFAULT_MEMORY_MAP) {
  const mmioBase = (memoryMap?.mmioBase ?? DEFAULT_MEMORY_MAP.mmioBase) >>> 0;
  const addresses = { mmioBase };
  Object.entries(BITMAP_MMIO_PROTOCOL.offsets).forEach(([name, offset]) => {
    addresses[name] = (mmioBase + offset) >>> 0;
  });
  return addresses;
}

function cloneBitmapMmioConfig(config) {
  if (!config || typeof config !== "object") return null;
  return {
    protocolVersion: Number(config.protocolVersion) | 0,
    target: Number(config.target) | 0,
    displayWidth: Number(config.displayWidth) | 0,
    displayHeight: Number(config.displayHeight) | 0,
    unitWidth: Number(config.unitWidth) | 0,
    unitHeight: Number(config.unitHeight) | 0,
    baseAddress: Number(config.baseAddress) >>> 0,
    controlAddress: Number(config.controlAddress) >>> 0
  };
}

function bitmapMmioConfigsEqual(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    (left.protocolVersion | 0) === (right.protocolVersion | 0)
    && (left.target | 0) === (right.target | 0)
    && (left.displayWidth | 0) === (right.displayWidth | 0)
    && (left.displayHeight | 0) === (right.displayHeight | 0)
    && (left.unitWidth | 0) === (right.unitWidth | 0)
    && (left.unitHeight | 0) === (right.unitHeight | 0)
    && (left.baseAddress >>> 0) === (right.baseAddress >>> 0)
    && (left.controlAddress >>> 0) === (right.controlAddress >>> 0)
  );
}

function normalizeBitmapMmioConfig(config, memoryMap = DEFAULT_MEMORY_MAP) {
  if (!config || typeof config !== "object") return null;
  const addresses = getBitmapMmioAddresses(memoryMap);
  const target = Number(config.target);
  const displayWidth = Number(config.displayWidth);
  const displayHeight = Number(config.displayHeight);
  const unitWidth = Number(config.unitWidth);
  const unitHeight = Number(config.unitHeight);
  const baseAddress = Number(config.baseAddress) >>> 0;
  const protocolVersion = Number(config.protocolVersion);

  if (protocolVersion !== BITMAP_MMIO_PROTOCOL.version) return null;
  if (![BITMAP_MMIO_PROTOCOL.targetDisplay, BITMAP_MMIO_PROTOCOL.targetTerminal, BITMAP_MMIO_PROTOCOL.targetBoth].includes(target)) {
    return null;
  }
  if (
    !Number.isSafeInteger(displayWidth)
    || !Number.isSafeInteger(displayHeight)
    || displayWidth < 1
    || displayHeight < 1
    || displayWidth > BITMAP_MMIO_PROTOCOL.maxDisplayDimension
    || displayHeight > BITMAP_MMIO_PROTOCOL.maxDisplayDimension
  ) return null;
  if (
    !Number.isSafeInteger(unitWidth)
    || !Number.isSafeInteger(unitHeight)
    || unitWidth < 1
    || unitHeight < 1
    || unitWidth > BITMAP_MMIO_PROTOCOL.maxUnitDimension
    || unitHeight > BITMAP_MMIO_PROTOCOL.maxUnitDimension
    || unitWidth > displayWidth
    || unitHeight > displayHeight
    || displayWidth % unitWidth !== 0
    || displayHeight % unitHeight !== 0
  ) return null;
  if ((baseAddress & 0x3) !== 0) return null;

  const columns = displayWidth / unitWidth;
  const rows = displayHeight / unitHeight;
  const pixelCount = columns * rows;
  const framebufferBytes = pixelCount * 4;
  const framebufferEnd = baseAddress + framebufferBytes;
  const controlStart = addresses.signature;
  const controlEnd = addresses.command + 4;
  if (
    !Number.isSafeInteger(pixelCount)
    || pixelCount < 1
    || pixelCount > BITMAP_MMIO_PROTOCOL.maxFramebufferPixels
    || !Number.isSafeInteger(framebufferEnd)
    || framebufferEnd > 0x1_0000_0000
    || (baseAddress < controlEnd && controlStart < framebufferEnd)
  ) return null;

  return {
    protocolVersion: BITMAP_MMIO_PROTOCOL.version,
    target,
    displayWidth,
    displayHeight,
    unitWidth,
    unitHeight,
    baseAddress,
    controlAddress: addresses.signature
  };
}

const strictMemoryRangesCache = new WeakMap();
let lastStrictMemoryMap = null;
let lastStrictMemoryEntry = null;

function getStrictMemoryRangesEntry(memoryMap = DEFAULT_MEMORY_MAP) {
  const cacheKey = memoryMap && typeof memoryMap === "object" ? memoryMap : null;
  if (
    cacheKey !== null
    && cacheKey === lastStrictMemoryMap
    && lastStrictMemoryEntry !== null
    && lastStrictMemoryEntry.textBase === cacheKey.textBase
    && lastStrictMemoryEntry.dataSegmentBase === cacheKey.dataSegmentBase
    && lastStrictMemoryEntry.dataBase === cacheKey.dataBase
    && lastStrictMemoryEntry.kernelTextBase === cacheKey.kernelTextBase
    && lastStrictMemoryEntry.kernelBase === cacheKey.kernelBase
    && lastStrictMemoryEntry.kernelDataBase === cacheKey.kernelDataBase
    && lastStrictMemoryEntry.mmioBase === cacheKey.mmioBase
    && lastStrictMemoryEntry.stackBase === cacheKey.stackBase
    && lastStrictMemoryEntry.stackPointer === cacheKey.stackPointer
  ) return lastStrictMemoryEntry;

  const cached = cacheKey ? strictMemoryRangesCache.get(cacheKey) : null;
  if (
    cached
    && cached.textBase === cacheKey.textBase
    && cached.dataSegmentBase === cacheKey.dataSegmentBase
    && cached.dataBase === cacheKey.dataBase
    && cached.kernelTextBase === cacheKey.kernelTextBase
    && cached.kernelBase === cacheKey.kernelBase
    && cached.kernelDataBase === cacheKey.kernelDataBase
    && cached.mmioBase === cacheKey.mmioBase
    && cached.stackBase === cacheKey.stackBase
    && cached.stackPointer === cacheKey.stackPointer
  ) {
    lastStrictMemoryMap = cacheKey;
    lastStrictMemoryEntry = cached;
    return cached;
  }

  const map = { ...DEFAULT_MEMORY_MAP, ...(memoryMap ?? {}) };
  const textStart = map.textBase >>> 0;
  const dataStart = (map.dataSegmentBase ?? map.dataBase ?? DEFAULT_MEMORY_MAP.dataSegmentBase) >>> 0;
  const kernelTextStart = (map.kernelTextBase ?? map.kernelBase ?? DEFAULT_MEMORY_MAP.kernelTextBase) >>> 0;
  const kernelDataStart = (map.kernelDataBase ?? DEFAULT_MEMORY_MAP.kernelDataBase) >>> 0;
  const mmioStart = (map.mmioBase ?? DEFAULT_MEMORY_MAP.mmioBase) >>> 0;
  const allStarts = [textStart, dataStart, kernelTextStart, kernelDataStart, mmioStart];
  const textEnd = nearestHigherAddress(textStart, allStarts);
  const dataEnd = nearestHigherAddress(dataStart, allStarts);
  const kernelTextEnd = nearestHigherAddress(kernelTextStart, [kernelDataStart, mmioStart]);
  const kernelDataEnd = nearestHigherAddress(kernelDataStart, [mmioStart]);
  const mmioEnd = compactAddressSpaceEnd(mmioStart);
  const stackBase = (map.stackBase ?? map.stackPointer ?? DEFAULT_MEMORY_MAP.stackBase) >>> 0;
  const stackEnd = Math.min(dataEnd, stackBase + 4);
  const stackStart = Math.max(dataStart, stackEnd - STRICT_MARS_SEGMENT_BYTES);

  const ranges = [
    { segment: "text", start: textStart, size: textEnd - textStart },
    { segment: "data", start: dataStart, size: dataEnd - dataStart },
    { segment: "ktext", start: kernelTextStart, size: kernelTextEnd - kernelTextStart },
    { segment: "kdata", start: kernelDataStart, size: kernelDataEnd - kernelDataStart },
    { segment: "stack", start: stackStart, size: stackEnd - stackStart },
    {
      segment: "mmio",
      start: mmioStart,
      size: Math.min(STRICT_MARS_MMIO_BYTES, mmioEnd - mmioStart)
    }
  ];
  const entry = {
    textBase: cacheKey ? cacheKey.textBase : undefined,
    dataSegmentBase: cacheKey ? cacheKey.dataSegmentBase : undefined,
    dataBase: cacheKey ? cacheKey.dataBase : undefined,
    kernelTextBase: cacheKey ? cacheKey.kernelTextBase : undefined,
    kernelBase: cacheKey ? cacheKey.kernelBase : undefined,
    kernelDataBase: cacheKey ? cacheKey.kernelDataBase : undefined,
    mmioBase: cacheKey ? cacheKey.mmioBase : undefined,
    stackBase: cacheKey ? cacheKey.stackBase : undefined,
    stackPointer: cacheKey ? cacheKey.stackPointer : undefined,
    textStart,
    textEnd,
    ktextStart: kernelTextStart,
    ktextEnd: kernelTextEnd,
    ranges
  };
  if (cacheKey) {
    strictMemoryRangesCache.set(cacheKey, entry);
    lastStrictMemoryMap = cacheKey;
    lastStrictMemoryEntry = entry;
  }
  return entry;
}

function buildStrictMemoryRanges(memoryMap = DEFAULT_MEMORY_MAP) {
  return getStrictMemoryRangesEntry(memoryMap).ranges;
}

const textAddressCheckCache = new WeakMap();

function createTextAddressCheck(memoryMap) {
  const ranges = buildStrictMemoryRanges(memoryMap);
  const cached = textAddressCheckCache.get(ranges);
  if (cached) return cached;
  const textRanges = ranges.filter(({ segment }) => segment === "text" || segment === "ktext");
  const check = (address) => {
    const addr = address >>> 0;
    return textRanges.some(({ start, size }) => addr >= start && addr < start + size);
  };
  textAddressCheckCache.set(ranges, check);
  return check;
}

function findFirstTextAddressInRange(memoryMap, address, byteLength) {
  const start = address >>> 0;
  const length = Number(byteLength);
  const end = start + length;
  const entry = getStrictMemoryRangesEntry(memoryMap);
  const textStart = entry.textStart;
  const textEnd = entry.textEnd;
  const ktextStart = entry.ktextStart;
  const ktextEnd = entry.ktextEnd;
  // Fast non-wrapping miss path (covers nearly every data/stack/heap store).
  if (end <= UINT32_ADDRESS_SPACE) {
    let firstAddress = null;
    if (start < textEnd && end > textStart) {
      firstAddress = start > textStart ? start : textStart;
    }
    if (start < ktextEnd && end > ktextStart) {
      const candidate = start > ktextStart ? start : ktextStart;
      if (firstAddress === null || candidate < firstAddress) firstAddress = candidate;
    }
    return firstAddress === null ? null : (firstAddress >>> 0);
  }
  const firstPartEnd = UINT32_ADDRESS_SPACE;
  const wrappedEnd = end - UINT32_ADDRESS_SPACE;
  let firstOffset = Infinity;
  let firstAddress = null;
  for (let i = 0; i < 2; i += 1) {
    const rangeStart = i === 0 ? textStart : ktextStart;
    const rangeEnd = i === 0 ? textEnd : ktextEnd;
    const candidate = Math.max(start, rangeStart);
    if (candidate < Math.min(firstPartEnd, rangeEnd)) {
      const offset = candidate - start;
      if (offset < firstOffset) {
        firstOffset = offset;
        firstAddress = candidate >>> 0;
      }
    }
    if (wrappedEnd > 0 && rangeStart < wrappedEnd && rangeEnd > 0) {
      const offset = UINT32_ADDRESS_SPACE - start + rangeStart;
      if (offset < firstOffset) {
        firstOffset = offset;
        firstAddress = rangeStart;
      }
    }
  }
  return firstAddress;
}

function findStrictSegmentForAddress(memoryMap, address, byteLength = 1) {
  const ranges = buildStrictMemoryRanges(memoryMap);
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    if (unsignedRangeContains(address, byteLength, range.start, range.size)) {
      return range.segment;
    }
  }
  return null;
}

function isStrictSegmentAddressValid(memoryMap, segment, address, byteLength = 1) {
  const ranges = buildStrictMemoryRanges(memoryMap);
  const target = ranges.find((range) => range.segment === segment);
  if (!target) return false;
  return unsignedRangeContains(address, byteLength, target.start, target.size);
}

function heapAddressLimit(memoryMap = DEFAULT_MEMORY_MAP, runtimeStackPointer = null) {
  const map = { ...DEFAULT_MEMORY_MAP, ...(memoryMap ?? {}) };
  const heapBase = map.heapBase >>> 0;
  const dataRange = buildStrictMemoryRanges(map).find((range) => range.segment === "data");
  const collisionCandidates = [
    runtimeStackPointer,
    map.stackPointer,
    map.stackBase,
    map.kernelTextBase,
    map.kernelBase,
    dataRange ? dataRange.start + dataRange.size : null
  ]
    .filter((value) => Number.isFinite(Number(value)))
    .map((value) => Number(value) >>> 0)
    .filter((address) => address > heapBase);
  const collisionAddress = collisionCandidates.length
    ? Math.min(...collisionCandidates)
    : 0x1_0000_0000;
  return Math.max(heapBase, collisionAddress - HEAP_STACK_GUARD_BYTES);
}

function clampByte(value) {
  return Number(value) & 0xff;
}

function cloneByteArray(value) {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (Array.isArray(value)) {
    return Uint8Array.from(value.map(clampByte));
  }
  if (value && ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  if (typeof value === "string") {
    const out = new Uint8Array(value.length);
    for (let i = 0; i < value.length; i += 1) out[i] = value.charCodeAt(i) & 0xff;
    return out;
  }
  return new Uint8Array(0);
}

function textToBytes(text) {
  return cloneByteArray(String(text ?? ""));
}

function bytesToStorageHex(bytes) {
  const payload = cloneByteArray(bytes);
  let out = "";
  for (let i = 0; i < payload.length; i += 1) out += payload[i].toString(16).padStart(2, "0");
  return out;
}

function storageHexToBytes(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return new Uint8Array(0);
  if (!/^[\da-f]+$/i.test(raw) || (raw.length % 2) !== 0) return new Uint8Array(0);
  const out = new Uint8Array(raw.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16) & 0xff;
  }
  return out;
}

const coreModules = (typeof window !== "undefined" ? window : globalThis).WebMarsModules;
const mipsHistory = coreModules?.mipsHistory;
const mipsSyscalls = coreModules?.mipsSyscalls;
const mipsSystem = coreModules?.mipsSystem;
const { STDIN_FD, STDOUT_FD, STDERR_FD, FILE_OPEN_RDONLY, FILE_OPEN_WRONLY, SYSCALL_MAX_FILES } = mipsSyscalls;
if (typeof coreModules?.coreStore?.createStore !== "function") {
  throw new Error("[mars-web] coreStore module was not loaded before core runtime.");
}

const USER_REGISTER_NAMES = [
  "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
  "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
  "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
  "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra"
];

const EXTRA_REGISTER_NAMES = ["$hi", "$lo"];

const REGISTER_ALIASES = {
  zero: 0,
  at: 1,
  v0: 2,
  v1: 3,
  a0: 4,
  a1: 5,
  a2: 6,
  a3: 7,
  t0: 8,
  t1: 9,
  t2: 10,
  t3: 11,
  t4: 12,
  t5: 13,
  t6: 14,
  t7: 15,
  s0: 16,
  s1: 17,
  s2: 18,
  s3: 19,
  s4: 20,
  s5: 21,
  s6: 22,
  s7: 23,
  t8: 24,
  t9: 25,
  k0: 26,
  k1: 27,
  gp: 28,
  sp: 29,
  fp: 30,
  s8: 30,
  ra: 31,
  hi: 32,
  lo: 33
};

const HEX_BYTES = Array.from({ length: 256 }, (_unused, i) => i.toString(16).padStart(2, "0"));
const toHex = (value, size = 8) => {
  const v = value >>> 0;
  if (size === 8) {
    return `0x${HEX_BYTES[v >>> 24]}${HEX_BYTES[(v >>> 16) & 0xff]}${HEX_BYTES[(v >>> 8) & 0xff]}${HEX_BYTES[v & 0xff]}`;
  }
  return `0x${v.toString(16).padStart(size, "0")}`;
};

const clamp32 = (value) => value | 0;
const mipsRuntimeState = coreModules.createMipsRuntimeState({
  memoryMapFields: Object.keys(DEFAULT_MEMORY_MAP),
  toHex,
  maxRandomState: mipsSyscalls.maxRandomState,
  maxRandomStreams: mipsSyscalls.maxRandomStreams,
  maxOpenFiles: mipsSyscalls.SYSCALL_MAX_FILES,
  createTextAddressCheck
});
const { normalizeStepCount } = mipsHistory;
const signExtend16 = (value) => ((Number(value) || 0) << 16) >> 16;
const zeroExtend16 = (value) => (Number(value) || 0) & 0xffff;
const FPU_SCRATCH_BUFFER = new ArrayBuffer(8);
const FPU_SCRATCH_VIEW = new DataView(FPU_SCRATCH_BUFFER);
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const FPU_SCRATCH_F32 = IS_LITTLE_ENDIAN ? new Float32Array(FPU_SCRATCH_BUFFER) : null;
const FPU_SCRATCH_F64 = IS_LITTLE_ENDIAN ? new Float64Array(FPU_SCRATCH_BUFFER) : null;
const FPU_SCRATCH_I32 = IS_LITTLE_ENDIAN ? new Int32Array(FPU_SCRATCH_BUFFER) : null;
const float32ToBits = (value) => {
  FPU_SCRATCH_VIEW.setFloat32(0, Number(value), false);
  return FPU_SCRATCH_VIEW.getInt32(0, false);
};
const bitsToFloat32 = (bits) => {
  FPU_SCRATCH_VIEW.setInt32(0, clamp32(bits), false);
  return FPU_SCRATCH_VIEW.getFloat32(0, false);
};
const float64HighWord = (value) => {
  FPU_SCRATCH_VIEW.setFloat64(0, Number(value), false);
  return FPU_SCRATCH_VIEW.getInt32(0, false);
};
const float64LowWord = (value) => {
  FPU_SCRATCH_VIEW.setFloat64(0, Number(value), false);
  return FPU_SCRATCH_VIEW.getInt32(4, false);
};
const wordsToFloat64 = (highWord, lowWord) => {
  FPU_SCRATCH_VIEW.setInt32(0, clamp32(highWord), false);
  FPU_SCRATCH_VIEW.setInt32(4, clamp32(lowWord), false);
  return FPU_SCRATCH_VIEW.getFloat64(0, false);
};
const composeWord = (b0, b1, b2, b3) => {
  return clamp32((((b3 & 0xff) << 24) | ((b2 & 0xff) << 16) | ((b1 & 0xff) << 8) | (b0 & 0xff)) >>> 0);
};
const getWordByte = (word, index) => {
  return (word >>> ((index & 0x3) * 8)) & 0xff;
};
const setWordByte = (word, index, byte) => {
  const shift = (index & 0x3) * 8;
  return clamp32((word & ~(0xff << shift)) | ((byte & 0xff) << shift));
};
const clz32 = (value) => {
  return Math.clz32((Number(value) || 0) >>> 0);
};
const clo32 = (value) => {
  return Math.clz32(~((Number(value) || 0) >>> 0));
};
const saturatingInt32 = (value) => {
  if (!Number.isFinite(value) || value < -2147483648 || value > 2147483647) return 2147483647;
  return clamp32(value);
};
const roundNearestEven32 = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return numeric;
  const floor = Math.floor(numeric);
  const frac = numeric - floor;
  if (frac < 0.5) return floor;
  if (frac > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
};
const floorNumber = (value) => {
  return Math.floor(Number(value));
};
const ceilNumber = (value) => {
  return Math.ceil(Number(value));
};
const truncNumber = (value) => {
  return Math.trunc(Number(value));
};
const add32 = (a, b) => {
  return clamp32((Number(a) || 0) + (Number(b) || 0));
};
const sub32 = (a, b) => {
  return clamp32((Number(a) || 0) - (Number(b) || 0));
};
const addOverflow32 = (a, b) => {
  const lhs = clamp32(a);
  const rhs = clamp32(b);
  const sum = clamp32(lhs + rhs);
  return (lhs >= 0 && rhs >= 0 && sum < 0) || (lhs < 0 && rhs < 0 && sum >= 0);
};
const subOverflow32 = (a, b) => {
  const lhs = clamp32(a);
  const rhs = clamp32(b);
  const diff = clamp32(lhs - rhs);
  return (lhs >= 0 && rhs < 0 && diff < 0) || (lhs < 0 && rhs >= 0 && diff >= 0);
};
const mulSignedLo32 = (a, b) => Math.imul(a | 0, b | 0);
const mulSignedHi32 = (a, b) => {
  const product = BigInt.asIntN(64, BigInt(a | 0) * BigInt(b | 0));
  return clamp32(Number(BigInt.asIntN(32, product >> 32n)));
};
const mulUnsignedLo32 = (a, b) => Math.imul(a | 0, b | 0);
const mulUnsignedHi32 = (a, b) => {
  const product = BigInt.asUintN(64, BigInt(a >>> 0) * BigInt(b >>> 0));
  return clamp32(Number(BigInt.asUintN(32, product >> 32n)));
};
const divSignedQuot32 = (a, b) => {
  if ((b | 0) === 0) return 0;
  return clamp32((a | 0) / (b | 0));
};
const divSignedRem32 = (a, b) => {
  if ((b | 0) === 0) return 0;
  return clamp32((a | 0) % (b | 0));
};
const divUnsignedQuot32 = (a, b) => {
  if ((b >>> 0) === 0) return 0;
  return clamp32(Math.floor((a >>> 0) / (b >>> 0)) >>> 0);
};
const divUnsignedRem32 = (a, b) => {
  if ((b >>> 0) === 0) return 0;
  return clamp32(((a >>> 0) % (b >>> 0)) >>> 0);
};
const translateText = (message, variables = {}) => {
  const i18n = typeof window !== "undefined" ? window.WebMarsI18n : globalThis.WebMarsI18n;
  if (i18n && typeof i18n.t === "function") return i18n.t(message, variables);
  return String(message ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match
  ));
};

// Keep the named instruction helpers shared by the runtime and the editor.
var {
  stripToken, parseImmediate, extractOffsetAndBase, normalizeRegisterToken,
  stripComment, splitArguments, parseStringLiteral, tokenizeStatement, findOutsideLiterals,
  replaceIdentifiersOutsideLiterals, replaceMacroParametersOutsideLiterals, isPotentialSymbolExpression,
  parseMacroInvocation, encodeInstructionWordFromPlanRow, decodeInstructionWordToStatement,
  tokenizePseudoSourceStatement, matchPseudoPatternToken, expandPseudoFromReferenceEntry
} = coreModules.createMipsAssembly({ clamp32, signExtend16, zeroExtend16, toHex });

function normalizePathLike(value) {
  return String(value ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/\.\//g, "/")
    .replace(/\/$/, "");
}

function pathBasenameLike(value) {
  const normalized = normalizePathLike(value);
  if (!normalized) return "";
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function pathDirnameLike(value) {
  const normalized = normalizePathLike(value);
  if (!normalized) return "";
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(0, idx) : "";
}

function pathJoinLike(base, rel) {
  const left = normalizePathLike(base);
  const right = normalizePathLike(rel);
  if (!left) return right;
  if (!right) return left;
  if (right.startsWith("/")) return right.slice(1);
  const parts = `${left}/${right}`.split("/");
  const stack = [];
  parts.forEach((part) => {
    if (!part || part === ".") return;
    if (part === "..") {
      if (stack.length) stack.pop();
      return;
    }
    stack.push(part);
  });
  return stack.join("/");
}

let cachedReferencePseudoOpsSource = null;
let cachedReferencePseudoOpsIndex = null;
let cachedReferenceBasicInstructionsSource = null;
let cachedReferenceBasicInstructionsIndex = null;

function getReferenceDataStore() {
  if (typeof window !== "undefined") return window.WebMarsReferenceData || null;
  return globalThis.WebMarsReferenceData || null;
}

function getReferencePseudoOpsIndex() {
  const referenceData = getReferenceDataStore();
  const pseudoOps = Array.isArray(referenceData?.pseudoOps) ? referenceData.pseudoOps : null;
  if (!pseudoOps || !pseudoOps.length) return null;
  if (cachedReferencePseudoOpsSource === pseudoOps && cachedReferencePseudoOpsIndex instanceof Map) {
    return cachedReferencePseudoOpsIndex;
  }

  const index = new Map();
  pseudoOps.forEach((entry) => {
    const op = String(entry?.op || "").toLowerCase();
    if (!op) return;
    if (!index.has(op)) index.set(op, []);
    index.get(op).push(entry);
  });
  cachedReferencePseudoOpsSource = pseudoOps;
  cachedReferencePseudoOpsIndex = index;
  return index;
}

function getReferenceBasicInstructionsIndex() {
  const referenceData = getReferenceDataStore();
  const basicInstructions = Array.isArray(referenceData?.basicInstructions) ? referenceData.basicInstructions : null;
  if (!basicInstructions || !basicInstructions.length) return null;
  if (cachedReferenceBasicInstructionsSource === basicInstructions && cachedReferenceBasicInstructionsIndex instanceof Map) {
    return cachedReferenceBasicInstructionsIndex;
  }

  const index = new Map();
  basicInstructions.forEach((entry, order) => {
    const example = String(entry?.example ?? "").trim();
    const description = String(entry?.description ?? "").trim();
    const tokens = tokenizeStatement(example);
    if (!tokens.length) return;
    const opcode = String(tokens[0] ?? "").toLowerCase();
    const spec = {
      opcode,
      example,
      description,
      tokens,
      operandCount: Math.max(0, tokens.length - 1),
      order
    };
    if (!index.has(opcode)) index.set(opcode, []);
    index.get(opcode).push(spec);
  });

  cachedReferenceBasicInstructionsSource = basicInstructions;
  cachedReferenceBasicInstructionsIndex = index;
  return cachedReferenceBasicInstructionsIndex;
}

function predictAlignedDataLabelAddress(state, statement) {
  if (!state || (state.segment !== "data" && state.segment !== "kdata")) return null;
  const effectiveStatement = String(statement ?? "").trim();
  const colonIndex = effectiveStatement.indexOf(":");
  const directiveSource = colonIndex >= 0
    ? effectiveStatement.slice(colonIndex + 1).trim()
    : effectiveStatement;
  const explicitDirective = directiveSource.startsWith(".")
    ? String(directiveSource.split(/\s+/)[0] || "").toLowerCase()
    : String(state.currentDataDirective || ".word").toLowerCase();
  const scalarAlignment = explicitDirective === ".half" ? 2
    : explicitDirective === ".word" || explicitDirective === ".float" ? 4
    : explicitDirective === ".double" ? 8
    : 0;
  if (!scalarAlignment) {
    return state.segment === "kdata" ? (state.kernelDataAddress >>> 0) : (state.dataAddress >>> 0);
  }
  const autoAlign = state.segment === "kdata" ? state.autoAlignKernelData !== false : state.autoAlignData !== false;
  const baseAddress = state.segment === "kdata" ? (state.kernelDataAddress >>> 0) : (state.dataAddress >>> 0);
  if (!autoAlign) return baseAddress;
  return ((baseAddress + scalarAlignment - 1) & ~(scalarAlignment - 1)) >>> 0;
}

function getReferenceSyscallMatrix() {
  const referenceData = getReferenceDataStore();
  return Array.isArray(referenceData?.syscallMatrix) ? referenceData.syscallMatrix : [];
}

const MANUAL_PSEUDO_EXPANSION_OPS = new Set([
  "nop", "move", "not", "abs", "neg", "negu",
  "li", "la",
  "add", "addu", "sub", "subu", "subi", "subiu",
  "addi", "addiu", "andi", "ori", "xori",
  "and", "or", "xor",
  "b", "beqz", "bnez", "beq", "bne",
  "blt", "bltu", "bgt", "bgtu", "ble", "bleu", "bge", "bgeu",
  "div", "divu", "rem", "remu",
  "seq", "sne", "sgt", "sgtu", "sge", "sgeu", "sle", "sleu",
  "rol", "ror",
  "mul", "mulu", "mulo", "mulou",
  "mfc1.d", "mtc1.d",
  "l.s", "s.s", "l.d", "s.d",
  "ld", "sd",
  "lb", "lbu", "lh", "lhu", "lw", "ll", "lwc1", "ldc1",
  "sb", "sh", "sw", "sc", "swc1", "sdc1",
  "lwl", "lwr", "swl", "swr",
  "ulw", "usw", "ulh", "ulhu", "ush"
]);

const EXCEPTION_CODES = {
  TLB_MOD: 1,
  TLB_LOAD: 2,
  TLB_STORE: 3,
  ADDRESS_LOAD: 4,
  ADDRESS_STORE: 5,
  SYSCALL: 8,
  BREAKPOINT: 9,
  RESERVED: 10,
  COPROCESSOR_UNUSABLE: 11,
  OVERFLOW: 12,
  TRAP: 13,
  DIVIDE_BY_ZERO: 15
};

const EXCEPTION_GROUPS = {
  [EXCEPTION_CODES.TLB_MOD]: "tlb",
  [EXCEPTION_CODES.TLB_LOAD]: "tlb",
  [EXCEPTION_CODES.TLB_STORE]: "tlb",
  [EXCEPTION_CODES.ADDRESS_LOAD]: "address",
  [EXCEPTION_CODES.ADDRESS_STORE]: "address",
  [EXCEPTION_CODES.SYSCALL]: "syscall",
  [EXCEPTION_CODES.BREAKPOINT]: "trap",
  [EXCEPTION_CODES.RESERVED]: "instruction",
  [EXCEPTION_CODES.COPROCESSOR_UNUSABLE]: "instruction",
  [EXCEPTION_CODES.OVERFLOW]: "arithmetic",
  [EXCEPTION_CODES.TRAP]: "trap",
  [EXCEPTION_CODES.DIVIDE_BY_ZERO]: "arithmetic"
};

const EXCEPTION_DETAILS = {
  [EXCEPTION_CODES.TLB_MOD]: "run_tlb_modified",
  [EXCEPTION_CODES.TLB_LOAD]: "run_tlb_load",
  [EXCEPTION_CODES.TLB_STORE]: "run_tlb_store",
  [EXCEPTION_CODES.ADDRESS_LOAD]: "run_memory_read",
  [EXCEPTION_CODES.ADDRESS_STORE]: "run_memory_write",
  [EXCEPTION_CODES.SYSCALL]: "run_syscall",
  [EXCEPTION_CODES.BREAKPOINT]: "run_break_instruction",
  [EXCEPTION_CODES.RESERVED]: "run_reserved_instruction",
  [EXCEPTION_CODES.COPROCESSOR_UNUSABLE]: "run_coprocessor_unusable",
  [EXCEPTION_CODES.OVERFLOW]: "run_overflow",
  [EXCEPTION_CODES.TRAP]: "run_trap",
  [EXCEPTION_CODES.DIVIDE_BY_ZERO]: "run_divide_by_zero"
};

const PRIVILEGED_SYSTEM_OPCODES = new Set([
  "mfc0", "mtc0", "eret", "tlbr", "tlbwi", "tlbwr", "tlbp", "wait", "di", "ei"
]);

// Shared opcode groups used by the interpreter's per-instruction dispatch.
// Keeping these sets outside executeInstruction avoids allocating fresh arrays
// for every candidate group on every retired instruction.
const EXECUTION_OPCODE_GROUPS = Object.freeze({
  delaySlot: new Set(["beq", "bne", "bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal", "bc1f", "bc1t", "j", "jal", "jr", "jalr"]),
  trapRegister: new Set(["teq", "tne", "tge", "tgeu", "tlt", "tltu"]),
  trapImmediate: new Set(["teqi", "tnei", "tgei", "tgeiu", "tlti", "tltiu"]),
  arithmetic: new Set(["add", "addu", "sub", "subu", "and", "or", "xor", "nor", "slt", "sltu", "mul", "movn", "movz"]),
  count: new Set(["clz", "clo"]),
  immediateArithmetic: new Set(["addi", "addiu", "andi", "ori", "xori", "slti", "sltiu"]),
  shifts: new Set(["sll", "srl", "sra"]),
  variableShifts: new Set(["sllv", "srlv", "srav"]),
  multiply: new Set(["mult", "multu", "div", "divu", "madd", "maddu", "msub", "msubu"]),
  hiLo: new Set(["mfhi", "mflo", "mthi", "mtlo"]),
  cop0: new Set(["mfc0", "mtc0"]),
  cop1: new Set(["mfc1", "mtc1"]),
  cop1Control: new Set(["cfc1", "ctc1"]),
  memory: new Set(["lw", "sw", "lb", "lbu", "sb", "lh", "lhu", "sh", "ll", "sc", "lwl", "lwr", "swl", "swr", "lwc1", "swc1", "ldc1", "sdc1"]),
  cop1Memory: new Set(["lwc1", "swc1", "ldc1", "sdc1"]),
  memoryWrite: new Set(["sw", "sb", "sh", "sc", "swl", "swr", "swc1", "sdc1"]),
  signedBranches: new Set(["bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal"]),
  cop1Branches: new Set(["bc1f", "bc1t"]),
  floatBinary: new Set(["add.s", "sub.s", "mul.s", "div.s", "add.d", "sub.d", "mul.d", "div.d"]),
  floatUnary: new Set(["mov.s", "mov.d", "neg.s", "neg.d", "abs.s", "abs.d", "sqrt.s", "sqrt.d"]),
  conditionalMove: new Set(["movf", "movt"]),
  floatConditionalMove: new Set(["movf.s", "movt.s", "movf.d", "movt.d"]),
  floatConditionalMoveRegister: new Set(["movn.s", "movz.s", "movn.d", "movz.d"]),
  floatCompare: new Set(["c.eq.s", "c.lt.s", "c.le.s", "c.eq.d", "c.lt.d", "c.le.d"]),
  floatConvert: new Set(["cvt.s.d", "cvt.s.w", "cvt.d.s", "cvt.d.w", "cvt.w.s", "cvt.w.d", "round.w.s", "round.w.d", "trunc.w.s", "trunc.w.d", "ceil.w.s", "ceil.w.d", "floor.w.s", "floor.w.d"])
});
const EMPTY_INSTRUCTION_RESULT = Object.freeze({});
const HISTORY_CAPTURE_OPTIONS = Object.freeze({ captureMemory: true });
const RUNTIME_EVENT_CAPTURE_OPTIONS = Object.freeze({ captureMemory: false });
// Keep the synchronous engine helper bounded. The browser run loop is scheduled
// separately; non-UI callers can resume another batch when this limit is hit.
const MAX_ENGINE_GO_STEPS = 500000;
const MAX_PREPROCESS_STATEMENTS = 250_000;
const MAX_PREPROCESS_TEXT_UNITS = 16 * 1024 * 1024;
const MAX_INCLUDE_DEPTH = 64;

const COP0_REGISTERS = {
  ...(mipsSystem?.SYSTEM_COP0_REGISTERS || {}),
  vaddr: 8,
  badvaddr: 8,
  status: 12,
  cause: 13,
  epc: 14
};

const COP0_DEFAULT_STATUS = 0x0000ff11;
const EXCEPTION_HANDLER_ADDRESS = 0x80000180;

// Device interrupt causes as Java MARS 4.5 defines them: mars.simulator.Exceptions
// for the keyboard and display, mars.tools.DigitalLabSim for the timer and the hexa
// keyboard. The value is stored two bits left, which lands it on the Cause IP field
// and leaves the exception code at 0 (Int), exactly like Exceptions.setRegisters.
const EXTERNAL_INTERRUPT_CAUSES = Object.freeze({
  keyboard: 0x40,
  display: 0x80,
  timer: 0x100,
  hexaKeyboard: 0x200
});
const EXTERNAL_INTERRUPT_CAUSE_MASK = 0x3ff;
const COP0_STATUS_INTERRUPT_ENABLE = 1 << 0;
const COP0_STATUS_EXCEPTION_LEVEL = 1 << 1;
const COP0_STATUS_INTERRUPT_MASK = 0x0000ff00;
globalThis.WebMarsExternalInterrupts = EXTERNAL_INTERRUPT_CAUSES;

class MarsMemoryAccessError extends Error {
  constructor(message, accessKind, badAddress) {
    super(String(message ?? "Memory access error."));
    this.name = "MarsMemoryAccessError";
    this.memoryAccessKind = accessKind === "write" ? "write" : "read";
    this.badAddress = badAddress >>> 0;
  }
}

class MarsSyscallLimitError extends Error {
  constructor(message) {
    super(String(message ?? "Syscall resource limit exceeded."));
    this.name = "MarsSyscallLimitError";
  }
}

function normalizeMemoryAccessError(error, accessKind, badAddress) {
  if (
    error instanceof MarsMemoryAccessError
    || (error && typeof error === "object" && (error.memoryAccessKind === "read" || error.memoryAccessKind === "write"))
  ) {
    return error;
  }
  return new MarsMemoryAccessError(
    error instanceof Error ? error.message : String(error ?? "Memory access error."),
    accessKind,
    badAddress
  );
}

const localizeSyscallText = translateText;
const dispatchMipsSyscall = mipsSyscalls.createMipsSyscallDispatcher({
  localizeSyscallText, toHex, clamp32, cloneByteArray, textToBytes, MarsMemoryAccessError,
  syscallException: EXCEPTION_CODES.SYSCALL
});

class CapturedMachineState {
  constructor(engine, captureMemory) {
    this.pc = engine.pc >>> 0;
    this.steps = engine.steps;
    this.halted = engine.halted;
    this.captureResources = captureMemory;
    this.fpuControlStatus = engine.fpuControlStatus | 0;
    this.heapPointer = engine.heapPointer >>> 0;
    this.reservedHeapMappedBytes = engine.reservedHeapMappedBytes;
    this.delayedBranchTarget = engine.delayedBranchTarget == null ? null : (engine.delayedBranchTarget >>> 0);
    this.delayedBranchAddress = engine.delayedBranchAddress == null ? null : (engine.delayedBranchAddress >>> 0);
    this.llReservationAddress = engine.llReservationAddress == null ? null : (engine.llReservationAddress >>> 0);
    this.lastMemoryWriteAddress = engine.lastMemoryWriteAddress == null ? null : (engine.lastMemoryWriteAddress >>> 0);
    this.stdinClosed = engine.stdinClosed === true;
    this.nextImageHandleId = engine.nextImageHandleId | 0;
    // Config changes replace this object; retain its reference for per-step
    // history and clone only if finalization observes a replacement.
    this.bitmapMmioConfig = engine.bitmapMmioConfig;
    this.pendingExternalInterrupt = engine.pendingExternalInterrupt | 0;
    this.systemUndo = (captureMemory && engine.system?.isAnyActive?.())
      ? engine.system.captureUndo()
      : null;
    this.estimatedBytes = 128;
    // Inline 1st GPR undo slot avoids allocating an array on most instructions.
    this.r0i = -1;
    this.r0v = 0;
    this.r = null;
    this.c0 = null;
    // Inline 1st & 2nd COP1 undo slots avoid allocating arrays for .s/.d instructions.
    this.f0i = -1;
    this.f0v = 0;
    this.f1i = -1;
    this.f1v = 0;
    this.c1 = null;
    this.ff = null;
    // Inline 1..4 contiguous memory byte undo slot avoids allocating BackstepMemoryJournal on sb/sh/sw.
    this.m0a = 0;
    this.m0n = 0;
    this.m0b0 = 0;
    this.m0b1 = 0;
    this.m0b2 = 0;
    this.m0b3 = 0;
    this.memoryChanges = null;
    this.m = null;
    // Finalized snapshot delta slots (undefined = unchanged; null = actual nullable value).
    this.p = 0;
    this.s = 0;
    this.h = undefined;
    this.fc = undefined;
    this.hp = undefined;
    this.hm = undefined;
    this.db = undefined;
    this.da = undefined;
    this.ll = undefined;
    this.mw = undefined;
    this.si = undefined;
    this.xi = undefined;
    this.ni = undefined;
    this.of = null;
    this.vf = null;
    this.rs = null;
    this.ar = null;
    this.ih = null;
    this.bc = undefined;
    this.openFiles = null;
    this.virtualFileSystem = null;
    this.randomStreams = null;
    this.argsRegistry = null;
    this.imageHandles = null;
    this.zeroTextWords = null;
    this.isSimple = true;
  }

  resetSimple(pc, steps, prevLastMemWrite, engine = null) {
    this.pc = pc;
    this.steps = steps;
    this.p = pc;
    this.s = steps;
    if (engine !== null) {
      this.halted = engine.halted;
      this.fpuControlStatus = engine.fpuControlStatus | 0;
      this.heapPointer = engine.heapPointer >>> 0;
      this.reservedHeapMappedBytes = engine.reservedHeapMappedBytes;
      this.delayedBranchTarget = engine.delayedBranchTarget == null ? null : (engine.delayedBranchTarget >>> 0);
      this.delayedBranchAddress = engine.delayedBranchAddress == null ? null : (engine.delayedBranchAddress >>> 0);
      this.llReservationAddress = engine.llReservationAddress == null ? null : (engine.llReservationAddress >>> 0);
      this.stdinClosed = engine.stdinClosed === true;
      this.nextImageHandleId = engine.nextImageHandleId | 0;
      this.bitmapMmioConfig = engine.bitmapMmioConfig;
      this.pendingExternalInterrupt = engine.pendingExternalInterrupt | 0;
    }
    this.lastMemoryWriteAddress = prevLastMemWrite;
    this.r0i = -1;
    this.r0v = 0;
    this.r = null;
    if (this.f0i >= 0) {
      this.f0i = -1;
      this.f0v = 0;
      this.f1i = -1;
      this.f1v = 0;
      this.c1 = null;
    }
    this.m0n = 0;
    this.m = null;
    this.memoryChanges = null;
    this.h = undefined;
    this.fc = undefined;
    this.hp = undefined;
    this.hm = undefined;
    this.db = undefined;
    this.da = undefined;
    this.ll = undefined;
    this.mw = undefined;
    this.si = undefined;
    this.xi = undefined;
    this.ni = undefined;
    this.bc = undefined;
    this.estimatedBytes = 128;
  }

  toDeltaObject() {
    const out = {
      p: this.p >>> 0,
      s: this.s,
      estimatedBytes: this.estimatedBytes
    };
    if (this.h !== undefined) out.h = this.h;
    if (this.r0i >= 0) {
      if (Array.isArray(this.r) && this.r.length > 0) {
        out.r = [this.r0i | 0, this.r0v | 0, ...this.r];
      } else {
        out.r = [this.r0i | 0, this.r0v | 0];
      }
    } else if (Array.isArray(this.r)) {
      out.r = this.r;
    }
    if (Array.isArray(this.c0)) out.c0 = this.c0;
    if (this.f0i >= 0 || this.f1i >= 0) {
      const c1Out = [];
      if (this.f0i >= 0) c1Out.push(this.f0i | 0, this.f0v | 0);
      if (this.f1i >= 0) c1Out.push(this.f1i | 0, this.f1v | 0);
      if (Array.isArray(this.c1) && this.c1.length > 0) {
        for (let i = 0; i < this.c1.length; i += 1) c1Out.push(this.c1[i]);
      }
      out.c1 = c1Out;
    } else if (Array.isArray(this.c1)) {
      out.c1 = this.c1;
    }
    if (Array.isArray(this.ff)) out.ff = this.ff;
    if (this.fc !== undefined) out.fc = this.fc;
    if (this.hp !== undefined) out.hp = this.hp;
    if (this.hm !== undefined) out.hm = this.hm;
    if (this.db !== undefined) out.db = this.db;
    if (this.da !== undefined) out.da = this.da;
    if (this.ll !== undefined) out.ll = this.ll;
    if (this.mw !== undefined) out.mw = this.mw;
    if (this.si !== undefined) out.si = this.si;
    if (this.xi !== undefined) out.xi = this.xi;
    if (this.ni !== undefined) out.ni = this.ni;
    if (this.of instanceof Map) out.of = this.of;
    if (this.vf instanceof Map) out.vf = this.vf;
    if (this.rs instanceof Map) out.rs = this.rs;
    if (Number.isSafeInteger(this.ar)) out.ar = this.ar;
    if (this.ih instanceof Map) out.ih = this.ih;
    if (this.bc !== undefined) out.bc = this.bc;
    if (this.zeroTextWords instanceof Map) out.zeroTextWords = this.zeroTextWords;
    if (this.m0n > 0) {
      const bytes = new Uint8Array(this.m0n);
      if (this.m0n >= 1) bytes[0] = this.m0b0;
      if (this.m0n >= 2) bytes[1] = this.m0b1;
      if (this.m0n >= 3) bytes[2] = this.m0b2;
      if (this.m0n >= 4) bytes[3] = this.m0b3;
      out.m = [this.m0a >>> 0, bytes];
    } else if (Array.isArray(this.m)) {
      out.m = this.m;
    }
    return out;
  }
}

function recordMemoryByteIntoJournal(journal, addr, previousByte) {
  if (journal instanceof CapturedMachineState && journal.captureResources === true && journal.memoryChanges === null) {
    const n = journal.m0n;
    if (n === 0) {
      journal.m0a = addr;
      journal.m0b0 = previousByte;
      journal.m0n = 1;
      journal.estimatedBytes += 16;
      return;
    }
    if (((addr - journal.m0a) >>> 0) < n) return;
    if (n < 4 && addr === ((journal.m0a + n) >>> 0)) {
      if (n === 1) journal.m0b1 = previousByte;
      else if (n === 2) journal.m0b2 = previousByte;
      else journal.m0b3 = previousByte;
      journal.m0n = n + 1;
      journal.estimatedBytes += 1;
      return;
    }
    const base = journal.m0a >>> 0;
    journal.m0n = 0;
    if (n >= 1) mipsHistory.recordMemoryByte(journal, base, journal.m0b0);
    if (n >= 2) mipsHistory.recordMemoryByte(journal, (base + 1) >>> 0, journal.m0b1);
    if (n >= 3) mipsHistory.recordMemoryByte(journal, (base + 2) >>> 0, journal.m0b2);
    if (n >= 4) mipsHistory.recordMemoryByte(journal, (base + 3) >>> 0, journal.m0b3);
  }
  mipsHistory.recordMemoryByte(journal, addr, previousByte);
}

function recordWordDeltaToJournal(journal, addr, oldWord, newWord) {
  const diff = (oldWord ^ newWord) >>> 0;
  if (diff === 0) return;
  if (journal.m0n === 0 && journal.memoryChanges === null) {
    const mask = ((diff & 0xff) ? 1 : 0)
      | ((diff & 0xff00) ? 2 : 0)
      | ((diff & 0xff0000) ? 4 : 0)
      | ((diff & 0xff000000) ? 8 : 0);
    let startOff = 0;
    let len = 0;
    if (mask === 1) { startOff = 0; len = 1; }
    else if (mask === 2) { startOff = 1; len = 1; }
    else if (mask === 4) { startOff = 2; len = 1; }
    else if (mask === 8) { startOff = 3; len = 1; }
    else if (mask === 3) { startOff = 0; len = 2; }
    else if (mask === 6) { startOff = 1; len = 2; }
    else if (mask === 12) { startOff = 2; len = 2; }
    else if (mask === 7) { startOff = 0; len = 3; }
    else if (mask === 14) { startOff = 1; len = 3; }
    else if (mask === 15) { startOff = 0; len = 4; }
    if (len > 0) {
      journal.m0a = (addr + startOff) >>> 0;
      journal.m0n = len;
      journal.m0b0 = (oldWord >>> (startOff * 8)) & 0xff;
      if (len >= 2) journal.m0b1 = (oldWord >>> ((startOff + 1) * 8)) & 0xff;
      if (len >= 3) journal.m0b2 = (oldWord >>> ((startOff + 2) * 8)) & 0xff;
      if (len === 4) journal.m0b3 = (oldWord >>> 24) & 0xff;
      journal.estimatedBytes += 15 + len;
      return;
    }
  }
  if (diff & 0xff) recordMemoryByteIntoJournal(journal, addr, oldWord & 0xff);
  if (diff & 0xff00) recordMemoryByteIntoJournal(journal, (addr + 1) >>> 0, (oldWord >>> 8) & 0xff);
  if (diff & 0xff0000) recordMemoryByteIntoJournal(journal, (addr + 2) >>> 0, (oldWord >>> 16) & 0xff);
  if (diff & 0xff000000) recordMemoryByteIntoJournal(journal, (addr + 3) >>> 0, (oldWord >>> 24) & 0xff);
}

function recordCompiledCop1Undo(prevState, index, oldBits, cop1) {
  if (prevState.f0i < 0) {
    prevState.f0i = index;
    prevState.f0v = oldBits;
    prevState.estimatedBytes += 16;
  } else if (prevState.f0i === index) {
    return;
  } else if (prevState.f1i < 0) {
    prevState.f1i = index;
    prevState.f1v = oldBits;
    prevState.estimatedBytes += 16;
  } else if (prevState.f1i !== index) {
    mipsHistory.recordIndexedUndo(prevState, "c1", cop1, index);
    prevState.isSimple = false;
  }
}

function writeCompiledCop1(cop1, prevState, index, value) {
  const next = value | 0;
  const prev = cop1[index] | 0;
  if (prev === next) return;
  if (prevState !== null) recordCompiledCop1Undo(prevState, index, prev, cop1);
  cop1[index] = next;
}

function execCompiledFpuOp(opId, dst, srcB, srcC, regs, cop1, f32, f64, fpuFlags, prevState) {
  switch (opId) {
    case OP_MFC1:
      writeCompiledReg(regs, prevState, dst, cop1[srcB]);
      return;
    case OP_MTC1:
      writeCompiledCop1(cop1, prevState, srcB, regs[dst]);
      return;
    case OP_ADD_S:
    case OP_SUB_S:
    case OP_MUL_S:
    case OP_DIV_S: {
      let nextBits;
      if (f32 !== null) {
        const av = f32[srcB];
        const bv = f32[srcC];
        FPU_SCRATCH_F32[0] = opId === OP_ADD_S ? (av + bv) : (opId === OP_SUB_S ? (av - bv) : (opId === OP_MUL_S ? (av * bv) : (av / bv)));
        nextBits = FPU_SCRATCH_I32[0];
      } else {
        const av = bitsToFloat32(cop1[srcB] | 0);
        const bv = bitsToFloat32(cop1[srcC] | 0);
        nextBits = float32ToBits(opId === OP_ADD_S ? (av + bv) : (opId === OP_SUB_S ? (av - bv) : (opId === OP_MUL_S ? (av * bv) : (av / bv))));
      }
      writeCompiledCop1(cop1, prevState, dst, nextBits);
      return;
    }
    case OP_ADD_D:
    case OP_SUB_D:
    case OP_MUL_D:
    case OP_DIV_D: {
      let lo;
      let hi;
      if (f64 !== null) {
        const av = f64[srcB >>> 1];
        const bv = f64[srcC >>> 1];
        FPU_SCRATCH_F64[0] = opId === OP_ADD_D ? (av + bv) : (opId === OP_SUB_D ? (av - bv) : (opId === OP_MUL_D ? (av * bv) : (av / bv)));
        lo = FPU_SCRATCH_I32[0];
        hi = FPU_SCRATCH_I32[1];
      } else {
        const av = wordsToFloat64(cop1[srcB + 1] | 0, cop1[srcB] | 0);
        const bv = wordsToFloat64(cop1[srcC + 1] | 0, cop1[srcC] | 0);
        const out = opId === OP_ADD_D ? (av + bv) : (opId === OP_SUB_D ? (av - bv) : (opId === OP_MUL_D ? (av * bv) : (av / bv)));
        lo = float64LowWord(out);
        hi = float64HighWord(out);
      }
      writeCompiledCop1(cop1, prevState, dst + 1, hi);
      writeCompiledCop1(cop1, prevState, dst, lo);
      return;
    }
    case OP_MOV_S:
      writeCompiledCop1(cop1, prevState, dst, cop1[srcB]);
      return;
    case OP_NEG_S:
    case OP_ABS_S:
    case OP_SQRT_S: {
      let nextBits;
      if (f32 !== null) {
        const v = f32[srcB];
        FPU_SCRATCH_F32[0] = opId === OP_NEG_S ? -v : (opId === OP_ABS_S ? Math.abs(v) : Math.sqrt(v));
        nextBits = FPU_SCRATCH_I32[0];
      } else {
        const v = bitsToFloat32(cop1[srcB] | 0);
        nextBits = float32ToBits(opId === OP_NEG_S ? -v : (opId === OP_ABS_S ? Math.abs(v) : Math.sqrt(v)));
      }
      writeCompiledCop1(cop1, prevState, dst, nextBits);
      return;
    }
    case OP_MOV_D:
      writeCompiledCop1(cop1, prevState, dst, cop1[srcB]);
      writeCompiledCop1(cop1, prevState, dst + 1, cop1[srcB + 1]);
      return;
    case OP_NEG_D:
    case OP_ABS_D:
    case OP_SQRT_D: {
      let lo;
      let hi;
      if (f64 !== null) {
        const v = f64[srcB >>> 1];
        FPU_SCRATCH_F64[0] = opId === OP_NEG_D ? -v : (opId === OP_ABS_D ? Math.abs(v) : Math.sqrt(v));
        lo = FPU_SCRATCH_I32[0];
        hi = FPU_SCRATCH_I32[1];
      } else {
        const v = wordsToFloat64(cop1[srcB + 1] | 0, cop1[srcB] | 0);
        const out = opId === OP_NEG_D ? -v : (opId === OP_ABS_D ? Math.abs(v) : Math.sqrt(v));
        lo = float64LowWord(out);
        hi = float64HighWord(out);
      }
      writeCompiledCop1(cop1, prevState, dst + 1, hi);
      writeCompiledCop1(cop1, prevState, dst, lo);
      return;
    }
    case OP_C_EQ_S:
    case OP_C_LT_S:
    case OP_C_LE_S: {
      const av = f32 !== null ? f32[srcB] : bitsToFloat32(cop1[srcB] | 0);
      const bv = f32 !== null ? f32[srcC] : bitsToFloat32(cop1[srcC] | 0);
      const res = (opId === OP_C_EQ_S ? (av === bv) : (opId === OP_C_LT_S ? (av < bv) : (av <= bv))) ? 1 : 0;
      const cc = dst & 7;
      if ((fpuFlags[cc] | 0) !== res) {
        if (prevState !== null) {
          mipsHistory.recordIndexedUndo(prevState, "ff", fpuFlags, cc);
          prevState.isSimple = false;
        }
        fpuFlags[cc] = res;
      }
      return;
    }
    case OP_C_EQ_D:
    case OP_C_LT_D:
    case OP_C_LE_D: {
      const av = f64 !== null ? f64[srcB >>> 1] : wordsToFloat64(cop1[srcB + 1] | 0, cop1[srcB] | 0);
      const bv = f64 !== null ? f64[srcC >>> 1] : wordsToFloat64(cop1[srcC + 1] | 0, cop1[srcC] | 0);
      const res = (opId === OP_C_EQ_D ? (av === bv) : (opId === OP_C_LT_D ? (av < bv) : (av <= bv))) ? 1 : 0;
      const cc = dst & 7;
      if ((fpuFlags[cc] | 0) !== res) {
        if (prevState !== null) {
          mipsHistory.recordIndexedUndo(prevState, "ff", fpuFlags, cc);
          prevState.isSimple = false;
        }
        fpuFlags[cc] = res;
      }
      return;
    }
    case OP_CVT_S_D: {
      const v = f64 !== null ? f64[srcB >>> 1] : wordsToFloat64(cop1[srcB + 1] | 0, cop1[srcB] | 0);
      let nextBits;
      if (f32 !== null) {
        FPU_SCRATCH_F32[0] = v;
        nextBits = FPU_SCRATCH_I32[0];
      } else {
        nextBits = float32ToBits(v);
      }
      writeCompiledCop1(cop1, prevState, dst, nextBits);
      return;
    }
    case OP_CVT_D_S: {
      const v = f32 !== null ? f32[srcB] : bitsToFloat32(cop1[srcB] | 0);
      let lo;
      let hi;
      if (f64 !== null) {
        FPU_SCRATCH_F64[0] = v;
        lo = FPU_SCRATCH_I32[0];
        hi = FPU_SCRATCH_I32[1];
      } else {
        lo = float64LowWord(v);
        hi = float64HighWord(v);
      }
      writeCompiledCop1(cop1, prevState, dst + 1, hi);
      writeCompiledCop1(cop1, prevState, dst, lo);
      return;
    }
    case OP_CVT_S_W: {
      const v = cop1[srcB] | 0;
      let nextBits;
      if (f32 !== null) {
        FPU_SCRATCH_F32[0] = v;
        nextBits = FPU_SCRATCH_I32[0];
      } else {
        nextBits = float32ToBits(v);
      }
      writeCompiledCop1(cop1, prevState, dst, nextBits);
      return;
    }
    case OP_CVT_D_W: {
      const v = cop1[srcB] | 0;
      let lo;
      let hi;
      if (f64 !== null) {
        FPU_SCRATCH_F64[0] = v;
        lo = FPU_SCRATCH_I32[0];
        hi = FPU_SCRATCH_I32[1];
      } else {
        lo = float64LowWord(v);
        hi = float64HighWord(v);
      }
      writeCompiledCop1(cop1, prevState, dst + 1, hi);
      writeCompiledCop1(cop1, prevState, dst, lo);
      return;
    }
  }
}

function writeCompiledReg(regs, prevState, index, value) {
  if (index <= 0) return;
  const next = value | 0;
  if (regs[index] === next) return;
  if (prevState !== null) {
    if (prevState.r0i < 0) {
      prevState.r0i = index;
      prevState.r0v = regs[index] | 0;
      prevState.estimatedBytes += 16;
    } else if (prevState.r0i !== index) {
      mipsHistory.recordIndexedUndo(prevState, "r", regs, index);
    }
  }
  regs[index] = next;
}

const OP_FALLBACK = 0;
const OP_NOP = 1;
const OP_ADDI = 2;
const OP_ADDIU = 3;
const OP_ANDI = 4;
const OP_ORI = 5;
const OP_XORI = 6;
const OP_SLTI = 7;
const OP_SLTIU = 8;
const OP_LUI = 9;
const OP_ADD = 10;
const OP_ADDU = 11;
const OP_SUB = 12;
const OP_SUBU = 13;
const OP_AND = 14;
const OP_OR = 15;
const OP_XOR = 16;
const OP_NOR = 17;
const OP_SLT = 18;
const OP_SLTU = 19;
const OP_MUL = 20;
const OP_MOVN = 21;
const OP_MOVZ = 22;
const OP_CLZ = 23;
const OP_CLO = 24;
const OP_SLL = 25;
const OP_SRL = 26;
const OP_SRA = 27;
const OP_SLLV = 28;
const OP_SRLV = 29;
const OP_SRAV = 30;
const OP_BEQ = 31;
const OP_BNE = 32;
const OP_BGTZ = 33;
const OP_BLEZ = 34;
const OP_BLTZ = 35;
const OP_BGEZ = 36;
const OP_J = 37;
const OP_JAL = 38;
const OP_JR = 39;
const OP_JALR = 40;
const OP_LW = 41;
const OP_SW = 42;
const OP_LB = 43;
const OP_LBU = 44;
const OP_SB = 45;
const OP_LH = 46;
const OP_LHU = 47;
const OP_SH = 48;
const OP_MFHI = 49;
const OP_MFLO = 50;
const OP_MTHI = 51;
const OP_MTLO = 52;
const OP_MULT = 53;
const OP_MULTU = 54;
const OP_DIV = 55;
const OP_DIVU = 56;
const OP_LWC1 = 57;
const OP_SWC1 = 58;
const OP_LDC1 = 59;
const OP_SDC1 = 60;
const OP_MFC1 = 61;
const OP_MTC1 = 62;
const OP_ADD_S = 63;
const OP_SUB_S = 64;
const OP_MUL_S = 65;
const OP_DIV_S = 66;
const OP_ADD_D = 67;
const OP_SUB_D = 68;
const OP_MUL_D = 69;
const OP_DIV_D = 70;
const OP_MOV_S = 71;
const OP_NEG_S = 72;
const OP_ABS_S = 73;
const OP_SQRT_S = 74;
const OP_MOV_D = 75;
const OP_NEG_D = 76;
const OP_ABS_D = 77;
const OP_SQRT_D = 78;
const OP_C_EQ_S = 79;
const OP_C_LT_S = 80;
const OP_C_LE_S = 81;
const OP_C_EQ_D = 82;
const OP_C_LT_D = 83;
const OP_C_LE_D = 84;
const OP_BC1T = 85;
const OP_BC1F = 86;
const OP_CVT_S_D = 87;
const OP_CVT_D_S = 88;
const OP_CVT_S_W = 89;
const OP_CVT_D_W = 90;

const COMPILED_OPCODE_MAP = Object.assign(Object.create(null), {
  nop: OP_NOP,
  addi: OP_ADDI,
  addiu: OP_ADDIU,
  andi: OP_ANDI,
  ori: OP_ORI,
  xori: OP_XORI,
  slti: OP_SLTI,
  sltiu: OP_SLTIU,
  lui: OP_LUI,
  add: OP_ADD,
  addu: OP_ADDU,
  sub: OP_SUB,
  subu: OP_SUBU,
  and: OP_AND,
  or: OP_OR,
  xor: OP_XOR,
  nor: OP_NOR,
  slt: OP_SLT,
  sltu: OP_SLTU,
  mul: OP_MUL,
  movn: OP_MOVN,
  movz: OP_MOVZ,
  clz: OP_CLZ,
  clo: OP_CLO,
  sll: OP_SLL,
  srl: OP_SRL,
  sra: OP_SRA,
  sllv: OP_SLLV,
  srlv: OP_SRLV,
  srav: OP_SRAV,
  beq: OP_BEQ,
  bne: OP_BNE,
  bgtz: OP_BGTZ,
  blez: OP_BLEZ,
  bltz: OP_BLTZ,
  bgez: OP_BGEZ,
  j: OP_J,
  jal: OP_JAL,
  jr: OP_JR,
  jalr: OP_JALR,
  lw: OP_LW,
  sw: OP_SW,
  lb: OP_LB,
  lbu: OP_LBU,
  sb: OP_SB,
  lh: OP_LH,
  lhu: OP_LHU,
  sh: OP_SH,
  mfhi: OP_MFHI,
  mflo: OP_MFLO,
  mthi: OP_MTHI,
  mtlo: OP_MTLO,
  mult: OP_MULT,
  multu: OP_MULTU,
  div: OP_DIV,
  divu: OP_DIVU,
  lwc1: OP_LWC1,
  swc1: OP_SWC1,
  ldc1: OP_LDC1,
  sdc1: OP_SDC1,
  mfc1: OP_MFC1,
  mtc1: OP_MTC1,
  "add.s": OP_ADD_S,
  "sub.s": OP_SUB_S,
  "mul.s": OP_MUL_S,
  "div.s": OP_DIV_S,
  "add.d": OP_ADD_D,
  "sub.d": OP_SUB_D,
  "mul.d": OP_MUL_D,
  "div.d": OP_DIV_D,
  "mov.s": OP_MOV_S,
  "neg.s": OP_NEG_S,
  "abs.s": OP_ABS_S,
  "sqrt.s": OP_SQRT_S,
  "mov.d": OP_MOV_D,
  "neg.d": OP_NEG_D,
  "abs.d": OP_ABS_D,
  "sqrt.d": OP_SQRT_D,
  "c.eq.s": OP_C_EQ_S,
  "c.lt.s": OP_C_LT_S,
  "c.le.s": OP_C_LE_S,
  "c.eq.d": OP_C_EQ_D,
  "c.lt.d": OP_C_LT_D,
  "c.le.d": OP_C_LE_D,
  bc1t: OP_BC1T,
  bc1f: OP_BC1F,
  "cvt.s.d": OP_CVT_S_D,
  "cvt.d.s": OP_CVT_D_S,
  "cvt.s.w": OP_CVT_S_W,
  "cvt.d.w": OP_CVT_D_W
});

const MAX_COMPILED_TEXT_WORDS = 262144;
const COMPILED_FLAG_DELAY_SLOT = 1;
const COMPILED_FLAG_ABS_ADDR = 2;
const COMPILED_FLAG_VALID = 4;

// Compact typed-array decoded instruction table for fast System Mode (ELF) execution.
// Preserves full MIPS32 delay-slot semantics, kseg0/kseg1 direct mapping, and MMIO/TLB fallbacks.
function buildSystemCompiledTable(textRows) {
  if (!Array.isArray(textRows) || textRows.length === 0) return null;
  let minAddr = 0xffffffff;
  let maxAddr = 0;
  let countValid = 0;
  for (let i = 0; i < textRows.length; i += 1) {
    const addr = textRows[i].address >>> 0;
    if ((addr & 3) !== 0) continue;
    if (addr < minAddr) minAddr = addr;
    if (addr > maxAddr) maxAddr = addr;
    countValid += 1;
  }
  if (countValid === 0 || maxAddr < minAddr) return null;
  const count = ((maxAddr - minAddr) >>> 2) + 1;
  if (count <= 0 || count > MAX_COMPILED_TEXT_WORDS) return null;

  const words = new Uint32Array(count);
  const ops = new Uint8Array(count);
  const rs = new Uint8Array(count);
  const rt = new Uint8Array(count);
  const rd = new Uint8Array(count);
  const shamt = new Uint8Array(count);
  const funct = new Uint8Array(count);
  const simm = new Int32Array(count);
  const uimm = new Uint32Array(count);
  const valid = new Uint8Array(count);

  for (let i = 0; i < textRows.length; i += 1) {
    const row = textRows[i];
    const addr = row.address >>> 0;
    if (addr < minAddr || addr > maxAddr || (addr & 3) !== 0) continue;
    const rawHex = row.machineCodeHex;
    const word = (typeof rawHex === "string" ? (Number.parseInt(rawHex, 16) >>> 0) : (row.machineCodeWord >>> 0));
    const idx = (addr - minAddr) >>> 2;
    words[idx] = word;
    ops[idx] = (word >>> 26) & 0x3f;
    rs[idx] = (word >>> 21) & 0x1f;
    rt[idx] = (word >>> 16) & 0x1f;
    rd[idx] = (word >>> 11) & 0x1f;
    shamt[idx] = (word >>> 6) & 0x1f;
    funct[idx] = word & 0x3f;
    const imm16 = word & 0xffff;
    uimm[idx] = imm16;
    simm[idx] = (imm16 << 16) >> 16;
    valid[idx] = 1;
  }

  const physBase = (minAddr >= 0x80000000 && minAddr < 0xc0000000) ? ((minAddr & 0x1fffffff) >>> 0) : minAddr;
  const physEnd = (physBase + (count << 2)) >>> 0;
  return {
    base: minAddr >>> 0,
    end: (minAddr + (count << 2)) >>> 0,
    physBase,
    physEnd,
    words,
    ops,
    rs,
    rt,
    rd,
    shamt,
    funct,
    simm,
    uimm,
    valid
  };
}

function buildCompiledTextTable(entries, textBase) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  let minAddr = 0xffffffff;
  let maxAddr = 0;
  let userCount = 0;
  const baseLimit = textBase >>> 0;
  for (let i = 0; i < entries.length; i += 1) {
    const addr = entries[i].row.address >>> 0;
    if (addr < baseLimit || (addr & 3) !== 0) continue;
    if (((addr - baseLimit) >>> 2) >= MAX_COMPILED_TEXT_WORDS) continue;
    if (addr < minAddr) minAddr = addr;
    if (addr > maxAddr) maxAddr = addr;
    userCount += 1;
  }
  if (userCount === 0) return null;
  const count = ((maxAddr - minAddr) >>> 2) + 1;
  if (count <= 0 || count > MAX_COMPILED_TEXT_WORDS) return null;

  const opIds = new Uint8Array(count);
  const a = new Int8Array(count);
  const b = new Int8Array(count);
  const c = new Int8Array(count);
  const imm = new Int32Array(count);
  const target = new Uint32Array(count);
  const flags = new Uint8Array(count);
  const machineWords = new Uint32Array(count);
  const statements = new Array(count);
  const rows = new Array(count);

  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i];
    const row = item.row;
    const addr = row.address >>> 0;
    if (addr < minAddr || addr > maxAddr || (addr & 3) !== 0) continue;
    const idx = (addr - minAddr) >>> 2;
    machineWords[idx] = item.machineCodeWord >>> 0;
    rows[idx] = row;
    let slotFlags = COMPILED_FLAG_VALID;
    const plan = item.planRow;
    if (!plan || plan.delegate || !plan.valid) {
      flags[idx] = slotFlags;
      continue;
    }
    const opId = COMPILED_OPCODE_MAP[plan.opcode] || OP_FALLBACK;
    if (opId === OP_FALLBACK) {
      flags[idx] = slotFlags;
      continue;
    }
    opIds[idx] = opId;
    if (opId === OP_ADDI || opId === OP_ADDIU || opId === OP_SLTI || opId === OP_SLTIU) {
      a[idx] = plan.rt;
      b[idx] = plan.rs;
      imm[idx] = signExtend16(plan.immediate | 0);
    } else if (opId === OP_ANDI || opId === OP_ORI || opId === OP_XORI) {
      a[idx] = plan.rt;
      b[idx] = plan.rs;
      imm[idx] = zeroExtend16(plan.immediate);
    } else if (opId === OP_LUI) {
      a[idx] = plan.rt;
      imm[idx] = clamp32(zeroExtend16(plan.immediate) << 16);
    } else if (opId >= OP_ADD && opId <= OP_MOVZ) {
      a[idx] = plan.rd;
      b[idx] = plan.rs;
      c[idx] = plan.rt;
    } else if (opId === OP_CLZ || opId === OP_CLO) {
      a[idx] = plan.rd;
      b[idx] = plan.rs;
    } else if (opId >= OP_SLL && opId <= OP_SRA) {
      a[idx] = plan.rd;
      b[idx] = plan.rt;
      imm[idx] = plan.immediate & 0x1f;
    } else if (opId >= OP_SLLV && opId <= OP_SRAV) {
      a[idx] = plan.rd;
      b[idx] = plan.rt;
      c[idx] = plan.rs;
    } else if (opId === OP_BEQ || opId === OP_BNE) {
      a[idx] = plan.rs;
      b[idx] = plan.rt;
      target[idx] = plan.target >>> 0;
      slotFlags |= COMPILED_FLAG_DELAY_SLOT;
    } else if (opId >= OP_BGTZ && opId <= OP_BGEZ) {
      a[idx] = plan.rs;
      target[idx] = plan.target >>> 0;
      slotFlags |= COMPILED_FLAG_DELAY_SLOT;
    } else if (opId === OP_J || opId === OP_JAL) {
      target[idx] = plan.target >>> 0;
      slotFlags |= COMPILED_FLAG_DELAY_SLOT;
    } else if (opId === OP_JR || opId === OP_JALR) {
      a[idx] = plan.rd;
      b[idx] = plan.rs;
      slotFlags |= COMPILED_FLAG_DELAY_SLOT;
    } else if (opId >= OP_LW && opId <= OP_SH) {
      a[idx] = plan.rt;
      b[idx] = plan.base;
      imm[idx] = plan.immediate | 0;
      if (plan.base < 0) {
        target[idx] = plan.absolute >>> 0;
        slotFlags |= COMPILED_FLAG_ABS_ADDR;
      }
    } else if (opId === OP_MFHI || opId === OP_MFLO) {
      a[idx] = plan.rd;
    } else if (opId === OP_MTHI || opId === OP_MTLO) {
      b[idx] = plan.rs;
    } else if (opId >= OP_MULT && opId <= OP_DIVU) {
      a[idx] = plan.rs;
      b[idx] = plan.rt;
    } else if (opId >= OP_LWC1 && opId <= OP_SDC1) {
      if ((opId === OP_LDC1 || opId === OP_SDC1) && (plan.fs & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      a[idx] = plan.fs;
      b[idx] = plan.base;
      imm[idx] = plan.immediate | 0;
      if (plan.base < 0) {
        target[idx] = plan.absolute >>> 0;
        slotFlags |= COMPILED_FLAG_ABS_ADDR;
      }
    } else if (opId === OP_MFC1 || opId === OP_MTC1) {
      a[idx] = plan.rt;
      b[idx] = plan.fs;
    } else if (opId >= OP_ADD_S && opId <= OP_DIV_D) {
      if (opId >= OP_ADD_D && ((plan.fd | plan.fs | plan.ft) & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      a[idx] = plan.fd;
      b[idx] = plan.fs;
      c[idx] = plan.ft;
    } else if (opId >= OP_MOV_S && opId <= OP_SQRT_D) {
      if (opId >= OP_MOV_D && ((plan.fd | plan.fs) & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      a[idx] = plan.fd;
      b[idx] = plan.fs;
    } else if (opId >= OP_C_EQ_S && opId <= OP_C_LE_D) {
      if (opId >= OP_C_EQ_D && ((plan.fs | plan.ft) & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      a[idx] = plan.cc & 7;
      b[idx] = plan.fs;
      c[idx] = plan.ft;
    } else if (opId === OP_BC1T || opId === OP_BC1F) {
      a[idx] = plan.cc & 7;
      target[idx] = plan.target >>> 0;
      slotFlags |= COMPILED_FLAG_DELAY_SLOT;
    } else if (opId >= OP_CVT_S_D && opId <= OP_CVT_D_W) {
      if (opId === OP_CVT_S_D && (plan.fs & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      if ((opId === OP_CVT_D_S || opId === OP_CVT_D_W) && (plan.fd & 1) !== 0) {
        opIds[idx] = OP_FALLBACK;
        flags[idx] = slotFlags;
        continue;
      }
      a[idx] = plan.fd;
      b[idx] = plan.fs;
    }
    flags[idx] = slotFlags;
  }

  return {
    base: minAddr >>> 0,
    end: (maxAddr + 4) >>> 0,
    count,
    opIds,
    a,
    b,
    c,
    imm,
    target,
    flags,
    machineWords,
    statements,
    opcodes: new Array(count),
    tokens: new Array(count),
    operands: new Array(count),
    rows
  };
}

class MarsEngine {
  constructor({ settings, memoryMap }) {
    this.settings = { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
    this.memoryMap = { ...DEFAULT_MEMORY_MAP, ...(memoryMap ?? {}) };
    this.backstepHistoryPolicy = null;
    this.runtimeHooks = {};
    this.memoryAccessObservers = new Set();
    this.memoryAccessObserverCount = 0;
    this.nextMemoryObserverGeneration = 0;
    this._memObsMin = 0xffffffff;
    this._memObsMax = 0;
    this.instructionObservers = new Set();
    this.instructionObserverCount = 0;
    this.instructionObserverGenerations = new WeakMap();
    this.nextInstructionObserverGeneration = 0;
    this.sourceFiles = new Map();
    this.defaultSourceName = "main.s";
    this.activeSourceName = this.defaultSourceName;
    this.lastProgramArguments = [];
    this.persistentVirtualFileSystem = this.loadVirtualFileSystemFromStorage();
    this.reset();
  }

  setRuntimeHooks(hooks = {}) {
    this.runtimeHooks = hooks && typeof hooks === "object" ? hooks : {};
  }

  setMemoryMap(memoryMap = {}) {
    this.memoryMap = { ...this.memoryMap, ...memoryMap };
    this.backstepHistoryPolicy = null;
    this.reset();
  }

  setSettings(settings = {}) {
    const prevAny = Boolean(this.system?.isAnyActive?.());
    const prevPriv = Boolean(this.system?.isPrivilegeActive?.());
    this.settings = { ...this.settings, ...(settings && typeof settings === "object" ? settings : {}) };
    this.backstepHistoryPolicy = null;
    this.trimExecutionHistory();
    const nextAny = Boolean(this.system?.isAnyActive?.());
    const nextPriv = Boolean(this.system?.isPrivilegeActive?.());
    if (this.system && (prevAny !== nextAny || prevPriv !== nextPriv)) {
      if (nextAny && !prevAny) {
        this.system.reset();
        if (nextPriv && (this.cop0Registers[COP0_REGISTERS.status] | 0) === COP0_DEFAULT_STATUS) {
          this.cop0Registers[COP0_REGISTERS.status] = 0x0000ff01;
        }
      } else if (!nextAny && prevAny) {
        this.system.reset();
        this.cop0Registers[COP0_REGISTERS.status] = COP0_DEFAULT_STATUS;
      }
      if (this.program?.textRows?.length) {
        this.program.physicalTextRowByAddress = this.system.isMmuActive()
          ? new Map(this.program.textRows.map((row) => [
              ((row.address >>> 0) >= 0x80000000 && (row.address >>> 0) < 0xc0000000)
                ? ((row.address & 0x1fffffff) >>> 0)
                : (row.address >>> 0),
              row
            ]))
          : null;
      }
    }
    return { ...this.settings };
  }

  recomputeMemoryObserverBounds() {
    let min = 0xffffffff;
    let max = 0;
    this.memoryAccessObservers.forEach((entry) => {
      if (!entry) return;
      const s = entry.start >>> 0;
      const e = entry.end >>> 0;
      if (s < min) min = s;
      if (e > max) max = e;
    });
    this._memObsMin = min;
    this._memObsMax = max;
  }

  registerMemoryObserver(observer = {}) {
    if (!observer || typeof observer !== "object") return () => {};
    const start = Number.isFinite(observer.start) ? (observer.start >>> 0) : 0;
    const end = Number.isFinite(observer.end) ? (observer.end >>> 0) : start;
    const entry = {
      start: Math.min(start, end) >>> 0,
      end: Math.max(start, end) >>> 0,
      onRead: typeof observer.onRead === "function" ? observer.onRead : null,
      onWrite: typeof observer.onWrite === "function" ? observer.onWrite : null,
      generation: ++this.nextMemoryObserverGeneration
    };
    this.memoryAccessObservers.add(entry);
    this.memoryAccessObserverCount += 1;
    if (entry.start < this._memObsMin) this._memObsMin = entry.start;
    if (entry.end > this._memObsMax) this._memObsMax = entry.end;
    return () => {
      if (this.memoryAccessObservers.delete(entry)) {
        this.memoryAccessObserverCount -= 1;
        this.recomputeMemoryObserverBounds();
      }
    };
  }

  registerInstructionObserver(observer) {
    const handler = typeof observer === "function"
      ? observer
      : (typeof observer?.afterInstruction === "function" ? observer.afterInstruction : null);
    if (!handler) return () => {};
    if (!this.instructionObservers.has(handler)) {
      this.instructionObservers.add(handler);
      this.instructionObserverCount += 1;
      this.instructionObserverGenerations.set(handler, ++this.nextInstructionObserverGeneration);
    }
    return () => {
      if (this.instructionObservers.delete(handler)) {
        this.instructionObserverCount -= 1;
        this.instructionObserverGenerations.delete(handler);
      }
    };
  }

  notifyInstructionObservers(detail = {}, detailIsOwned = false) {
    const observers = this.instructionObservers;
    // Set#forEach visits entries appended while it is running. Bound this
    // dispatch to the observers present at entry so a self-registering
    // observer cannot trap the simulator inside one instruction.
    const observerLimit = this.instructionObserverCount;
    const generationLimit = this.nextInstructionObserverGeneration;
    let notified = 0;
    observers.forEach((observer) => {
      // A callback can remove a pending observer and append a new one into
      // Set#forEach's live iteration. Do not let that new registration replace
      // an observer that existed when this dispatch began.
      if (
        this.nextInstructionObserverGeneration !== generationLimit
        && this.instructionObserverGenerations.get(observer) > generationLimit
      ) return;
      if (notified >= observerLimit) return;
      notified += 1;
      try {
        if (detailIsOwned === true && observerLimit === 1) {
          detail.steps = this.steps;
          detail.pc = this.pc >>> 0;
          observer(detail);
        } else {
          observer({
            ...detail,
            steps: this.steps,
            pc: this.pc >>> 0
          });
        }
      } catch {
        // A device observer must never interrupt the simulated program.
      }
    });
  }

  notifyMemoryObservers(kind, address, size, value) {
    if (this.activeRuntimeMemoryAccesses !== null) {
      const accessKind = kind === "write" ? "write" : "read";
      const accessAddress = address >>> 0;
      const accessSize = Math.max(1, size | 0);
      let accesses = this.activeRuntimeMemoryAccesses;
      if (accesses === EMPTY_RUNTIME_EVENT_LIST) {
        accesses = [];
        this.activeRuntimeMemoryAccesses = accesses;
      }
      const previous = accesses[accesses.length - 1];
      const outsideMmio = accessAddress < (this.memoryMap.mmioBase >>> 0);
      const followsPrevious = previous
        && previous.kind === accessKind
        && previous.unitSize === accessSize
        && outsideMmio
        && previous.address < (this.memoryMap.mmioBase >>> 0)
        && (previous.address + previous.size) === accessAddress;
      if (followsPrevious) {
        previous.size += accessSize;
        previous.accessCount += 1;
        previous.value = value | 0;
      } else {
        accesses.push({
          kind: accessKind,
          address: accessAddress,
          size: accessSize,
          unitSize: accessSize,
          accessCount: 1,
          value: value | 0
        });
      }
    }
    const observers = this.memoryAccessObservers;
    if (observers.size === 0) return;
    // Set#forEach visits entries appended during dispatch. Cap callbacks at
    // the count present at entry to prevent a self-registering observer from
    // trapping a memory access in an endless iteration.
    const observerLimit = this.memoryAccessObserverCount;
    const generationLimit = this.nextMemoryObserverGeneration;
    let notified = 0;
    const start = address >>> 0;
    const width = Math.max(1, size | 0);
    const end = (start + width - 1) >>> 0;
    observers.forEach((observer) => {
      // A callback can remove a pending entry and append a new one into the
      // live Set iteration. Keep new registrations out of this access.
      if (this.nextMemoryObserverGeneration !== generationLimit
          && observer.generation > generationLimit) return;
      if (notified >= observerLimit) return;
      notified += 1;
      if (!observer) return;
      if (end < (observer.start >>> 0) || start > (observer.end >>> 0)) return;
      const handler = kind === "write" ? observer.onWrite : observer.onRead;
      if (typeof handler !== "function") return;
      try {
        handler({
          kind,
          address: start >>> 0,
          size: width,
          value: value | 0,
          steps: this.steps
        });
      } catch {
        // Ignore observer failures to keep simulation stable.
      }
    });
  }

  setSourceFiles(files = new Map()) {
    this.sourceFiles = new Map();
    const ingest = (name, source) => {
      const normalizedName = normalizePathLike(name);
      if (!normalizedName) return;
      const text = String(source ?? "");
      this.sourceFiles.set(normalizedName, text);
      const base = pathBasenameLike(normalizedName);
      if (base && !this.sourceFiles.has(base)) this.sourceFiles.set(base, text);
    };

    if (files instanceof Map) {
      files.forEach((source, name) => ingest(name, source));
      return;
    }

    if (Array.isArray(files)) {
      files.forEach((entry) => {
        if (!entry || typeof entry !== "object") return;
        ingest(entry.name || entry.path || entry.label, entry.source);
      });
      return;
    }

    if (files && typeof files === "object") {
      Object.entries(files).forEach(([name, source]) => ingest(name, source));
    }
  }

  createStdioOpenFileTable() {
    const table = new Map();
    table.set(STDIN_FD, {
      fd: STDIN_FD,
      name: "STDIN",
      flag: FILE_OPEN_RDONLY,
      cursor: 0,
      stdio: true,
      data: new Uint8Array(0)
    });
    table.set(STDOUT_FD, {
      fd: STDOUT_FD,
      name: "STDOUT",
      flag: FILE_OPEN_WRONLY,
      cursor: 0,
      stdio: true,
      data: new Uint8Array(0)
    });
    table.set(STDERR_FD, {
      fd: STDERR_FD,
      name: "STDERR",
      flag: FILE_OPEN_WRONLY,
      cursor: 0,
      stdio: true,
      data: new Uint8Array(0)
    });
    return table;
  }

  cloneVirtualFileSystemMap(source) {
    const map = new Map();
    if (!(source instanceof Map)) return map;
    source.forEach((value, key) => {
      map.set(String(key), cloneByteArray(value));
    });
    return map;
  }

  cloneOpenFilesTable(source) {
    const map = new Map();
    if (!(source instanceof Map)) return map;
    source.forEach((value, key) => {
      if (!value || typeof value !== "object") return;
      map.set(key | 0, {
        fd: Number.isFinite(value.fd) ? (value.fd | 0) : (key | 0),
        name: String(value.name ?? ""),
        flag: Number.isFinite(value.flag) ? (value.flag | 0) : FILE_OPEN_RDONLY,
        cursor: Math.max(0, Number(value.cursor) | 0),
        stdio: Boolean(value.stdio),
        data: cloneByteArray(value.data)
      });
    });
    return map;
  }

  cloneArgsRegistry(source) {
    if (!Array.isArray(source)) return [];
    return source
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        kind: String(entry.kind || ""),
        name: String(entry.name || ""),
        address: Number.isFinite(entry.address) ? (entry.address >>> 0) : 0
      }));
  }

  cloneImageHandleMap(source) {
    const map = new Map();
    if (!(source instanceof Map)) return map;
    source.forEach((value, key) => {
      if (!value || typeof value !== "object") return;
      map.set(key | 0, {
        id: Number.isFinite(value.id) ? (value.id | 0) : (key | 0),
        width: Math.max(0, Number(value.width) | 0),
        height: Math.max(0, Number(value.height) | 0),
        dataAddress: Number.isFinite(value.dataAddress) ? (value.dataAddress >>> 0) : 0,
        path: value.path == null ? "" : String(value.path)
      });
    });
    return map;
  }

  createByteArrayUndo(previousValue, nextValue) {
    if (previousValue == null) return { existed: false };
    const previous = previousValue instanceof Uint8Array
      ? previousValue
      : cloneByteArray(previousValue);
    const next = nextValue == null
      ? new Uint8Array(0)
      : (nextValue instanceof Uint8Array ? nextValue : cloneByteArray(nextValue));
    const sharedLength = Math.min(previous.length, next.length);
    let start = 0;
    while (start < sharedLength && previous[start] === next[start]) start += 1;
    let suffixLength = 0;
    while (
      suffixLength < (sharedLength - start)
      && previous[previous.length - 1 - suffixLength] === next[next.length - 1 - suffixLength]
    ) {
      suffixLength += 1;
    }
    const previousEnd = previous.length - suffixLength;
    return {
      existed: true,
      oldLength: previous.length,
      nextLength: next.length,
      start,
      suffixLength,
      oldBytes: previous.slice(start, previousEnd)
    };
  }

  applyByteArrayUndo(currentValue, undo) {
    if (!undo || undo.existed !== true) return null;
    const current = currentValue == null ? new Uint8Array(0) : cloneByteArray(currentValue);
    const oldLength = Math.max(0, Number(undo.oldLength) | 0);
    const nextLength = Math.max(0, Number(undo.nextLength) | 0);
    const start = Math.max(0, Math.min(oldLength, Number(undo.start) | 0));
    const suffixLength = Math.max(0, Math.min(
      oldLength - start,
      nextLength,
      Number(undo.suffixLength) | 0
    ));
    const output = new Uint8Array(oldLength);
    if (start > 0) output.set(current.slice(0, start), 0);
    const oldBytes = cloneByteArray(undo.oldBytes);
    if (oldBytes.length) output.set(oldBytes.slice(0, oldLength - start), start);
    if (suffixLength > 0) {
      output.set(
        current.slice(Math.max(0, nextLength - suffixLength), nextLength),
        oldLength - suffixLength
      );
    }
    return output;
  }

  reserveHeapBytes(byteCount = 0, alignment = 4) {
    const requestedSize = Number(byteCount);
    const requestedAlignment = Number(alignment);
    const size = Number.isFinite(requestedSize) ? Math.max(0, Math.floor(requestedSize)) : Number.POSITIVE_INFINITY;
    const align = Number.isFinite(requestedAlignment) ? Math.max(1, Math.floor(requestedAlignment)) : 1;
    const currentPointer = this.heapPointer >>> 0;
    const alignedPointer = Math.ceil(currentPointer / align) * align;
    const nextPointer = alignedPointer + size;
    if (
      !Number.isSafeInteger(size)
      || !Number.isSafeInteger(alignedPointer)
      || !Number.isSafeInteger(nextPointer)
      || alignedPointer > 0xffffffff
      || nextPointer > 0xffffffff
    ) {
      throw new Error(translateText("Heap address space exceeded."));
    }
    this.growHeapToChecked(nextPointer);
    return alignedPointer >>> 0;
  }

  allocateCString(text = "") {
    const normalized = String(text ?? "");
    this.assertBoundedSyscallLength(
      normalized.length,
      this.getSyscallStringLimitCharacters(),
      "string"
    );
    const payload = textToBytes(normalized);
    const address = this.reserveHeapBytes(payload.length + 1, 4);
    for (let i = 0; i < payload.length; i += 1) this.setByte((address + i) >>> 0, payload[i]);
    this.setByte((address + payload.length) >>> 0, 0);
    return address >>> 0;
  }

  allocateScalarWord(value = 0) {
    const address = this.reserveHeapBytes(4, 4);
    this.writeWord(address, value | 0);
    return address >>> 0;
  }

  allocateWordArray(values = []) {
    const items = Array.isArray(values) ? values : [];
    this.assertBoundedSyscallLength(
      items.length,
      this.getSyscallArrayLimitElements(),
      "array"
    );
    const baseAddress = this.reserveHeapBytes(4 + (items.length * 4), 4);
    this.writeWord(baseAddress, items.length | 0);
    for (let i = 0; i < items.length; i += 1) {
      this.writeWord((baseAddress + 4 + (i * 4)) >>> 0, items[i] | 0);
    }
    return (baseAddress + 4) >>> 0;
  }

  getArrayLength(address) {
    const ptr = address >>> 0;
    if (ptr === 0) return 0;
    return this.readWord((ptr - 4) >>> 0) | 0;
  }

  readArrayWords(address, explicitLength = null) {
    const ptr = address >>> 0;
    const requestedLength = explicitLength == null ? this.getArrayLength(ptr) : Number(explicitLength);
    const length = this.assertBoundedSyscallLength(
      Math.max(0, requestedLength),
      this.getSyscallArrayLimitElements(),
      "array"
    );
    this.assertBoundedSyscallAddressRange(ptr, length * 4, "array");
    const values = [];
    for (let i = 0; i < length; i += 1) {
      values.push(this.readWord((ptr + (i * 4)) >>> 0) | 0);
    }
    return values;
  }

  readStackArgument(wordIndex = 0) {
    const index = Math.max(0, Number(wordIndex) | 0);
    return this.readWord(((this.registers[29] >>> 0) + (index * 4)) >>> 0) | 0;
  }

  createImageHandle(width, height, dataAddress, path = "") {
    const dimensions = this.getBoundedImageDimensions(width, height, "image");
    const handle = (0x60000000 + (this.nextImageHandleId | 0)) | 0;
    this.markImageHandlesDirty(handle);
    this.nextImageHandleId = (this.nextImageHandleId + 1) | 0;
    this.imageHandles.set(handle, {
      id: handle,
      width: dimensions.width,
      height: dimensions.height,
      dataAddress: dataAddress >>> 0,
      path: String(path || "")
    });
    return handle | 0;
  }

  getImageHandle(handleValue) {
    return this.imageHandles.get(handleValue | 0) || null;
  }

  readImagePixels(handleValue) {
    const handle = this.getImageHandle(handleValue);
    if (!handle) return [];
    const dimensions = this.getBoundedImageDimensions(handle.width, handle.height, "image");
    return this.readArrayWords(handle.dataAddress, dimensions.pixelCount);
  }

  serializeImageHandle(handleValue) {
    const handle = this.getImageHandle(handleValue);
    if (!handle) return null;
    return {
      kind: "webmars-image-v1",
      width: handle.width | 0,
      height: handle.height | 0,
      data: this.readImagePixels(handleValue).map((entry) => entry | 0)
    };
  }

  loadVirtualFileSystemFromStorage() {
    if (typeof window === "undefined") return new Map();
    try {
      const storage = window.localStorage;
      if (!storage) return new Map();
      const raw = storage.getItem(VFS_STORAGE_KEY);
      if (!raw) return new Map();
      const storageLimit = this.getVirtualFileSystemStorageLimitBytes();
      // VFS payloads are hex-encoded, so stored source data may use at most
      // two characters per configured byte. Leave a bounded allowance for
      // JSON keys and structure, but reject oversized records before parsing.
      if (raw.length > storageLimit * 2 + MAX_VFS_STORAGE_METADATA_CHARS) return new Map();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return new Map();
      const names = Object.keys(parsed);
      if (names.length > MAX_VFS_STORAGE_FILES) return new Map();
      const entries = new Map();
      let totalBytes = 0;
      for (const name of names) {
        const payload = parsed[name];
        if (payload && typeof payload === "object" && typeof payload.hex === "string") {
          const hex = payload.hex.trim();
          const byteLength = /^[\da-f]+$/i.test(hex) && (hex.length % 2) === 0 ? hex.length / 2 : 0;
          totalBytes += byteLength;
          if (totalBytes > storageLimit) return new Map();
          entries.set(name, storageHexToBytes(hex));
          continue;
        }
        if (typeof payload === "string") {
          const hex = payload.trim();
          const byteLength = /^[\da-f]+$/i.test(hex) && (hex.length % 2) === 0 ? hex.length / 2 : 0;
          totalBytes += byteLength;
          if (totalBytes > storageLimit) return new Map();
          entries.set(name, storageHexToBytes(hex));
        }
      }
      return entries;
    } catch {
      return new Map();
    }
  }

  persistVirtualFileSystemToStorage(files) {
    if (!this.isVirtualFileSystemWithinStorageLimit(files)) return false;

    let candidate;
    try {
      candidate = this.cloneVirtualFileSystemMap(files);
      if (typeof window !== "undefined") {
        const storage = window.localStorage;
        if (!storage) return false;
        const payload = Object.create(null);
        candidate.forEach((bytes, name) => {
          payload[name] = { hex: bytesToStorageHex(bytes) };
        });
        storage.setItem(VFS_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      return false;
    }
    this.persistentVirtualFileSystem = candidate;
    return true;
  }

  getVirtualFileBytes(name) {
    const key = String(name ?? "");
    if (!this.virtualFileSystem.has(key)) return null;
    const bytes = this.virtualFileSystem.get(key);
    const length = this.getByteArrayLength(bytes);
    if (length === null || length > this.getSyscallBufferLimitBytes()) return null;
    return cloneByteArray(bytes);
  }

  setVirtualFileBytes(name, bytes) {
    const key = String(name ?? "");
    const sourceLength = this.getByteArrayLength(bytes);
    if (
      sourceLength === null
      || sourceLength > this.getSyscallBufferLimitBytes()
      || !this.isProjectedVirtualFileSystemWithinStorageLimit(key, sourceLength)
    ) {
      return false;
    }
    let payload;
    try {
      payload = cloneByteArray(bytes);
    } catch {
      return false;
    }
    const files = new Map(this.virtualFileSystem);
    files.set(key, payload);
    if (!this.persistVirtualFileSystemToStorage(files)) return false;
    this.markVirtualFileSystemDirty(key, payload);
    this.virtualFileSystem = files;
    return true;
  }

  allocateFileDescriptor() {
    for (let fd = STDERR_FD + 1; fd < SYSCALL_MAX_FILES; fd += 1) {
      if (!this.openFiles.has(fd)) return fd;
    }
    return -1;
  }

  filenameAlreadyOpen(name) {
    const target = String(name ?? "");
    for (const file of this.openFiles.values()) {
      if (String(file?.name ?? "") === target) return true;
    }
    return false;
  }

  reset() {
    this.runtimeRevision = ((this.runtimeRevision ?? 0) + 1) >>> 0;
    this.assembled = false;
    this.halted = false;
    this.pc = this.memoryMap.textBase >>> 0;
    this.steps = 0;
    this.registers = new Int32Array(USER_REGISTER_NAMES.length + EXTRA_REGISTER_NAMES.length);
    this.registers[28] = clamp32(this.memoryMap.globalPointer ?? DEFAULT_MEMORY_MAP.globalPointer);
    this.registers[29] = clamp32(this.memoryMap.stackPointer ?? this.memoryMap.stackBase ?? DEFAULT_MEMORY_MAP.stackPointer);

    // Coprocessor state
    this.cop0Registers = new Int32Array(32);
    this.cop0Registers[COP0_REGISTERS.status] = COP0_DEFAULT_STATUS;
    this.system = mipsSystem
      ? mipsSystem.createMipsSystem(this, { toHex, translateText })
      : null;
    if (this.system && this._systemUartHooks) {
      this.system.attachUart(this._systemUartHooks);
    }
    this.cop1Registers = new Int32Array(32);
    this._cop1Float32 = IS_LITTLE_ENDIAN ? new Float32Array(this.cop1Registers.buffer, this.cop1Registers.byteOffset, 32) : null;
    this._cop1Float64 = (IS_LITTLE_ENDIAN && (this.cop1Registers.byteOffset & 7) === 0)
      ? new Float64Array(this.cop1Registers.buffer, this.cop1Registers.byteOffset, 16)
      : null;
    this.fpuConditionFlags = new Uint8Array(8);
    this.fpuControlStatus = 0;

    this.memoryBytes = new Map();
    this.memoryWords = new Map();
    this._memPages = new Map();
    this._dirtyMemPages = [];
    this._fbDirtySeq = 0;
    this._fbDirtyMin = 0xffffffff;
    this._fbDirtyMax = 0;
    this._fbMirror = null;
    this._fbMirrorBase = 0;
    this._fbMirrorCols = 0;
    this._fbMirrorRows = 0;
    this._fbMirrorSpan = 0;
    this._fbDirtyRows = null;
    this._fbDirtyHasRows = false;
    this.zeroTextWords = new Set();
    this.reservedHeapMappedBytes = 0;
    this.breakpoints = new Set();
    this.breakpointsEnabled = true;
    this.decodedInstructionCache = new Map();
    this.compiledText = null;
    this.systemCompiled = null;
    this._fbMirror = null;
    this._fbDirtyRows = null;
    this._fbDirtyHasRows = false;
    this._fbMirrorSpan = 0;
    this._tracedScratchState = null;
    this._regHexValues = new Int32Array(35);
    this._regHexStrings = new Array(35).fill("0x00000000");
    this.executionHistory = new mipsHistory.ExecutionHistory();
    this.activeHistoryJournal = null;
    this.activeSyscallJournal = null;
    this.activeRuntimeMemoryAccesses = null;

    this.heapPointer = this.memoryMap.heapBase >>> 0;
    this.randomStreams = new Map();
    this.delayedBranchTarget = null;
    this.delayedBranchAddress = null;
    this.llReservationAddress = null;
    this.breakpointResumeAddress = null;
    this.lastMemoryWriteAddress = null;
    this.bitmapMmioConfig = null;
    this.pendingExternalInterrupt = 0;
    this._perfInstructions = 0;
    this._perfCompiledSteps = 0;
    this._perfMemReads = 0;
    this._perfMemWrites = 0;
    this._perfBytesRead = 0;
    this._perfBytesWritten = 0;
    this._perfSyscalls = 0;

    this.openFiles = this.createStdioOpenFileTable();
    this.virtualFileSystem = this.cloneVirtualFileSystemMap(this.persistentVirtualFileSystem);
    this.stdinClosed = false;
    this.argsRegistry = [];
    this.lastProgramArguments = [];
    this.imageHandles = new Map();
    this.nextImageHandleId = 1;

    this.program = {
      source: "",
      textRows: [],
      textRowByAddress: new Map(),
      labels: new Map(),
      sortedLabels: [],
      warnings: [],
      errors: []
    };
  }

  getBitmapMmioAddresses() {
    return { ...getBitmapMmioAddresses(this.memoryMap) };
  }

  getBitmapMmioConfig() {
    return cloneBitmapMmioConfig(this.bitmapMmioConfig);
  }

  readRawWord(address) {
    const addr = address >>> 0;
    return (
      this.memoryWords.get(addr)
      ?? composeWord(
        this.getByte(addr),
        this.getByte((addr + 1) >>> 0),
        this.getByte((addr + 2) >>> 0),
        this.getByte((addr + 3) >>> 0)
      )
    ) >>> 0;
  }

  handleBitmapMmioCommandWrite(address, value) {
    const mmioBase = (this.memoryMap?.mmioBase ?? DEFAULT_MEMORY_MAP.mmioBase) >>> 0;
    const commandAddress = (mmioBase + BITMAP_MMIO_PROTOCOL.offsets.command) >>> 0;
    if ((address >>> 0) !== commandAddress) return;
    const addresses = getBitmapMmioAddresses(this.memoryMap);

    const command = value >>> 0;
    if (command === BITMAP_MMIO_PROTOCOL.commandClear) {
      this.bitmapMmioConfig = null;
      this._fbMirror = null;
      this._fbDirtyRows = null;
      this._fbDirtyHasRows = false;
      this._fbMirrorSpan = 0;
      return;
    }
    if (command !== BITMAP_MMIO_PROTOCOL.commandApply) return;
    if (this.readRawWord(addresses.signature) !== BITMAP_MMIO_PROTOCOL.magic) return;
    if (this.readRawWord(addresses.version) !== BITMAP_MMIO_PROTOCOL.version) return;

    const config = normalizeBitmapMmioConfig({
      protocolVersion: this.readRawWord(addresses.version),
      target: this.readRawWord(addresses.target),
      displayWidth: this.readRawWord(addresses.displayWidth),
      displayHeight: this.readRawWord(addresses.displayHeight),
      unitWidth: this.readRawWord(addresses.unitWidth),
      unitHeight: this.readRawWord(addresses.unitHeight),
      baseAddress: this.readRawWord(addresses.framebuffer)
    }, this.memoryMap);
    if (config) {
      this.bitmapMmioConfig = config;
      this._fbMirror = null;
      this._fbDirtyRows = null;
      this._fbDirtyHasRows = false;
      this._fbMirrorSpan = 0;
    }
  }

  applyUndoPairs(target, pairs) {
    mipsHistory.applyUndoPairs(target, pairs);
  }

  createRuntimeChangeTriples(undoPairs, currentValues) {
    if (!Array.isArray(undoPairs) || !currentValues || undoPairs.length === 0) {
      return EMPTY_RUNTIME_EVENT_LIST;
    }
    const triples = new Array((undoPairs.length / 2) * 3);
    let targetOffset = 0;
    for (let offset = 0; offset + 1 < undoPairs.length; offset += 2) {
      const index = undoPairs[offset] | 0;
      triples[targetOffset] = index;
      triples[targetOffset + 1] = undoPairs[offset + 1] | 0;
      triples[targetOffset + 2] = index >= 0 && index < currentValues.length
        ? (currentValues[index] | 0)
        : 0;
      targetOffset += 3;
    }
    return triples;
  }

  createRuntimeEvent(journal, details = {}) {
    if (!journal || typeof journal !== "object") return null;
    let registerChanges;
    if (journal.r0i >= 0) {
      const inlineIdx = journal.r0i | 0;
      const inlineCur = inlineIdx < this.registers.length ? (this.registers[inlineIdx] | 0) : 0;
      const rest = journal.r;
      if (Array.isArray(rest) && rest.length > 0) {
        registerChanges = new Array(3 + (rest.length / 2) * 3);
        registerChanges[0] = inlineIdx;
        registerChanges[1] = journal.r0v | 0;
        registerChanges[2] = inlineCur;
        let targetOffset = 3;
        for (let offset = 0; offset + 1 < rest.length; offset += 2) {
          const index = rest[offset] | 0;
          registerChanges[targetOffset] = index;
          registerChanges[targetOffset + 1] = rest[offset + 1] | 0;
          registerChanges[targetOffset + 2] = index >= 0 && index < this.registers.length
            ? (this.registers[index] | 0)
            : 0;
          targetOffset += 3;
        }
      } else {
        registerChanges = [inlineIdx, journal.r0v | 0, inlineCur];
      }
    } else {
      registerChanges = this.createRuntimeChangeTriples(journal.r, this.registers);
    }
    const cop0Changes = this.createRuntimeChangeTriples(journal.c0, this.cop0Registers);
    let cop1Changes;
    if (journal.f0i >= 0 || journal.f1i >= 0) {
      const restC1 = Array.isArray(journal.c1) ? journal.c1 : EMPTY_RUNTIME_EVENT_LIST;
      const inlineCount = (journal.f0i >= 0 ? 1 : 0) + (journal.f1i >= 0 ? 1 : 0);
      cop1Changes = new Array((inlineCount + (restC1.length / 2)) * 3);
      let c1Offset = 0;
      if (journal.f0i >= 0) {
        const fi = journal.f0i | 0;
        cop1Changes[c1Offset] = fi;
        cop1Changes[c1Offset + 1] = journal.f0v | 0;
        cop1Changes[c1Offset + 2] = fi < this.cop1Registers.length ? (this.cop1Registers[fi] | 0) : 0;
        c1Offset += 3;
      }
      if (journal.f1i >= 0) {
        const fi = journal.f1i | 0;
        cop1Changes[c1Offset] = fi;
        cop1Changes[c1Offset + 1] = journal.f1v | 0;
        cop1Changes[c1Offset + 2] = fi < this.cop1Registers.length ? (this.cop1Registers[fi] | 0) : 0;
        c1Offset += 3;
      }
      for (let offset = 0; offset + 1 < restC1.length; offset += 2) {
        const index = restC1[offset] | 0;
        cop1Changes[c1Offset] = index;
        cop1Changes[c1Offset + 1] = restC1[offset + 1] | 0;
        cop1Changes[c1Offset + 2] = index >= 0 && index < this.cop1Registers.length
          ? (this.cop1Registers[index] | 0)
          : 0;
        c1Offset += 3;
      }
    } else {
      cop1Changes = this.createRuntimeChangeTriples(journal.c1, this.cop1Registers);
    }
    const fpuFlagChanges = this.createRuntimeChangeTriples(journal.ff, this.fpuConditionFlags);
    if (registerChanges !== EMPTY_RUNTIME_EVENT_LIST) Object.freeze(registerChanges);
    if (cop0Changes !== EMPTY_RUNTIME_EVENT_LIST) Object.freeze(cop0Changes);
    if (cop1Changes !== EMPTY_RUNTIME_EVENT_LIST) Object.freeze(cop1Changes);
    if (fpuFlagChanges !== EMPTY_RUNTIME_EVENT_LIST) Object.freeze(fpuFlagChanges);
    const memoryAccesses = Array.isArray(details.memoryAccesses) && details.memoryAccesses.length
      ? details.memoryAccesses
      : EMPTY_RUNTIME_EVENT_LIST;
    if (memoryAccesses !== EMPTY_RUNTIME_EVENT_LIST) {
      for (let index = 0; index < memoryAccesses.length; index += 1) {
        const access = memoryAccesses[index];
        if (access && typeof access === "object") Object.freeze(access);
      }
      Object.freeze(memoryAccesses);
    }
    return Object.freeze({
      type: "instruction",
      stepBefore: journal.s,
      stepAfter: this.steps,
      pcBefore: journal.p >>> 0,
      pcAfter: this.pc >>> 0,
      executedAddress: Number.isFinite(details.executedAddress) ? (details.executedAddress >>> 0) : (journal.p >>> 0),
      executedInstruction: String(details.executedInstruction || ""),
      opcode: String(details.opcode || ""),
      instructionTokens: Array.isArray(details.instructionTokens)
        ? details.instructionTokens
        : EMPTY_RUNTIME_EVENT_LIST,
      instructionOperands: Array.isArray(details.instructionOperands)
        ? details.instructionOperands
        : EMPTY_RUNTIME_EVENT_LIST,
      machineWord: Number.isFinite(details.machineWord) ? (details.machineWord >>> 0) : null,
      controlTransferTarget: Number.isFinite(details.controlTransferTarget)
        ? (details.controlTransferTarget >>> 0)
        : null,
      controlTransferPending: details.controlTransferPending === true,
      registerChanges,
      cop0Changes,
      cop1Changes,
      fpuFlagChanges,
      memoryAccesses,
      lastMemoryWriteAddress: this.lastMemoryWriteAddress == null ? null : (this.lastMemoryWriteAddress >>> 0),
      exception: details.exception === true,
      interrupt: details.interrupt === true,
      halted: this.halted === true,
      haltReason: details.haltReason ?? null,
      backstepDepth: this.executionHistory.length,
      historyStartStep: this.getBackstepHistoryStartStep()
    });
  }

  getActiveUndoJournals() {
    const journals = [];
    if (this.activeHistoryJournal) journals.push(this.activeHistoryJournal);
    if (this.activeSyscallJournal && this.activeSyscallJournal !== this.activeHistoryJournal) {
      journals.push(this.activeSyscallJournal);
    }
    return journals;
  }

  recordIndexedUndoForJournal(journal, key, target, index) {
    if (key === "r" && journal instanceof CapturedMachineState) {
      const normalizedIndex = index | 0;
      if (normalizedIndex < 0 || normalizedIndex >= target.length) return;
      if (journal.r0i < 0) {
        journal.r0i = normalizedIndex;
        journal.r0v = target[normalizedIndex] | 0;
        journal.estimatedBytes += 16;
        return;
      }
      if (journal.r0i === normalizedIndex) return;
    } else if (key === "c1" && journal instanceof CapturedMachineState) {
      const normalizedIndex = index | 0;
      if (normalizedIndex < 0 || normalizedIndex >= target.length) return;
      if (journal.f0i < 0) {
        journal.f0i = normalizedIndex;
        journal.f0v = target[normalizedIndex] | 0;
        journal.estimatedBytes += 16;
        return;
      }
      if (journal.f0i === normalizedIndex) return;
      if (journal.f1i < 0) {
        journal.f1i = normalizedIndex;
        journal.f1v = target[normalizedIndex] | 0;
        journal.estimatedBytes += 16;
        return;
      }
      if (journal.f1i === normalizedIndex) return;
      journal.isSimple = false;
    } else if (key !== "r" && journal instanceof CapturedMachineState) {
      journal.isSimple = false;
    }
    mipsHistory.recordIndexedUndo(journal, key, target, index);
  }

  recordIndexedUndo(key, target, index) {
    const historyJournal = this.activeHistoryJournal;
    if (historyJournal) {
      this.recordIndexedUndoForJournal(historyJournal, key, target, index);
    }
    const syscallJournal = this.activeSyscallJournal;
    if (syscallJournal && syscallJournal !== historyJournal) {
      this.recordIndexedUndoForJournal(syscallJournal, key, target, index);
    }
  }

  setRegisterValue(index, value) {
    const normalizedIndex = index | 0;
    if (normalizedIndex < 0 || normalizedIndex >= this.registers.length) return;
    const next = clamp32(value);
    if (this.registers[normalizedIndex] === next) return;
    this.recordIndexedUndo("r", this.registers, normalizedIndex);
    this.registers[normalizedIndex] = next;
  }

  setCop0Value(index, value) {
    const normalizedIndex = index | 0;
    if (normalizedIndex < 0 || normalizedIndex >= this.cop0Registers.length) return;
    const next = clamp32(value);
    if ((this.cop0Registers[normalizedIndex] | 0) === next) return;
    this.recordIndexedUndo("c0", this.cop0Registers, normalizedIndex);
    this.cop0Registers[normalizedIndex] = next;
  }

  setCop1Value(index, value) {
    const normalizedIndex = index | 0;
    if (normalizedIndex < 0 || normalizedIndex >= this.cop1Registers.length) return;
    const next = clamp32(value);
    if ((this.cop1Registers[normalizedIndex] | 0) === next) return;
    this.recordIndexedUndo("c1", this.cop1Registers, normalizedIndex);
    this.cop1Registers[normalizedIndex] = next;
  }

  setFpuFlagValue(index, value) {
    const normalizedIndex = index | 0;
    if (normalizedIndex < 0 || normalizedIndex >= this.fpuConditionFlags.length) return;
    const next = value ? 1 : 0;
    if ((this.fpuConditionFlags[normalizedIndex] | 0) === next) return;
    this.recordIndexedUndo("ff", this.fpuConditionFlags, normalizedIndex);
    this.fpuConditionFlags[normalizedIndex] = next;
  }

  captureState(options = {}) {
    return new CapturedMachineState(this, options.captureMemory === true);
  }

  finalizeCapturedState(state) {
    if (!state || typeof state !== "object") return null;
    const journal = state;
    journal.p = state.pc >>> 0;
    const stepCount = state.steps;
    // Captured engine counts are normally already safe integers; keep the
    // defensive normalizer for imported or otherwise unusual state values.
    journal.s = Number.isSafeInteger(stepCount) && stepCount >= 0
      ? stepCount
      : normalizeStepCount(stepCount);
    if (state.memoryChanges !== null && state.memoryChanges !== undefined) {
      mipsHistory.finishMemoryJournal(state);
    }
    if (state.halted !== this.halted) journal.h = state.halted === true;
    if ((state.fpuControlStatus | 0) !== (this.fpuControlStatus | 0)) {
      journal.fc = state.fpuControlStatus | 0;
      journal.isSimple = false;
    }
    if ((state.heapPointer >>> 0) !== (this.heapPointer >>> 0)) {
      journal.hp = state.heapPointer >>> 0;
      journal.isSimple = false;
    }
    if (Number(state.reservedHeapMappedBytes) !== Number(this.reservedHeapMappedBytes)) {
      journal.hm = Number(state.reservedHeapMappedBytes);
    }
    if (state.delayedBranchTarget !== this.delayedBranchTarget) {
      journal.db = state.delayedBranchTarget;
      journal.isSimple = false;
    }
    if (state.delayedBranchAddress !== this.delayedBranchAddress) {
      journal.da = state.delayedBranchAddress;
      journal.isSimple = false;
    }
    if (state.llReservationAddress !== this.llReservationAddress) journal.ll = state.llReservationAddress;
    if (state.lastMemoryWriteAddress !== this.lastMemoryWriteAddress) journal.mw = state.lastMemoryWriteAddress;
    if (state.stdinClosed !== this.stdinClosed) {
      journal.si = state.stdinClosed === true;
      journal.isSimple = false;
    }
    if ((state.pendingExternalInterrupt | 0) !== (this.pendingExternalInterrupt | 0)) {
      journal.xi = state.pendingExternalInterrupt | 0;
      journal.isSimple = false;
    }
    if ((state.nextImageHandleId | 0) !== (this.nextImageHandleId | 0)) {
      journal.ni = state.nextImageHandleId | 0;
      journal.isSimple = false;
    }
    if (state.openFiles instanceof Map) {
      journal.of = state.openFiles;
      journal.isSimple = false;
    }
    if (state.virtualFileSystem instanceof Map) {
      journal.vf = state.virtualFileSystem;
      journal.isSimple = false;
    }
    if (state.randomStreams instanceof Map) {
      journal.rs = state.randomStreams;
      journal.isSimple = false;
    }
    if (Number.isSafeInteger(state.argsRegistry)) {
      journal.ar = state.argsRegistry;
      journal.isSimple = false;
    }
    if (state.imageHandles instanceof Map) {
      journal.ih = state.imageHandles;
      journal.isSimple = false;
    }
    if (state.bitmapMmioConfig !== this.bitmapMmioConfig && !bitmapMmioConfigsEqual(state.bitmapMmioConfig, this.bitmapMmioConfig)) {
      journal.bc = cloneBitmapMmioConfig(state.bitmapMmioConfig);
      state.estimatedBytes += 64;
      journal.isSimple = false;
    }
    state.openFiles = null;
    state.virtualFileSystem = null;
    state.randomStreams = null;
    state.imageHandles = null;
    state.bitmapMmioConfig = null;
    journal.estimatedBytes = Math.max(112, Number(state.estimatedBytes) || 0);
    return journal;
  }

  restoreState(state, { allowUnpersistedVfs = false } = {}) {
    if (state.vf instanceof Map) {
      const files = new Map(this.virtualFileSystem);
      state.vf.forEach((undo, nameValue) => {
        const name = String(nameValue ?? "");
        const restored = this.applyByteArrayUndo(files.get(name), undo);
        if (restored == null) files.delete(name);
        else files.set(name, restored);
      });
      if (!this.persistVirtualFileSystemToStorage(files) && !allowUnpersistedVfs) return false;
      this.virtualFileSystem = files;
    }

    this.pc = state.p >>> 0;
    this.steps = normalizeStepCount(state.s);
    if (state.h !== undefined) this.halted = state.h === true;
    if (state.r0i >= 0 && state.r0i < this.registers.length) {
      this.registers[state.r0i] = state.r0v | 0;
    }
    this.applyUndoPairs(this.registers, state.r);
    this.applyUndoPairs(this.cop0Registers, state.c0);
    if (state.f0i >= 0 && state.f0i < this.cop1Registers.length) {
      this.cop1Registers[state.f0i] = state.f0v | 0;
    }
    if (state.f1i >= 0 && state.f1i < this.cop1Registers.length) {
      this.cop1Registers[state.f1i] = state.f1v | 0;
    }
    this.applyUndoPairs(this.cop1Registers, state.c1);
    this.applyUndoPairs(this.fpuConditionFlags, state.ff);
    if (state.fc !== undefined) this.fpuControlStatus = clamp32(state.fc);
    if (state.hp !== undefined) this.heapPointer = state.hp >>> 0;
    if (state.xi !== undefined) this.pendingExternalInterrupt = state.xi | 0;
    if (state.systemUndo && this.system) {
      this.system.restoreUndo(state.systemUndo);
    }
    this.activeHistoryJournal = null;
    this.activeRuntimeMemoryAccesses = null;

    if (state.rs instanceof Map) {
      state.rs.forEach((previous, stream) => {
        if (previous == null) this.randomStreams.delete(stream | 0);
        else this.randomStreams.set(stream | 0, previous);
      });
    }

    if (state.of instanceof Map) {
      state.of.forEach((undo, fdValue) => {
        const fd = fdValue | 0;
        if (!undo || undo.existed !== true) {
          this.openFiles.delete(fd);
          return;
        }
        const current = this.openFiles.get(fd);
        this.openFiles.set(fd, {
          fd,
          name: String(undo.name ?? ""),
          flag: Number(undo.flag) | 0,
          cursor: Math.max(0, Number(undo.cursor) | 0),
          stdio: Boolean(undo.stdio),
          data: undo.restoreDataFromVfs === true
            ? cloneByteArray(this.virtualFileSystem.get(undo.name))
            : (this.applyByteArrayUndo(current?.data, undo.data) ?? new Uint8Array(0))
        });
      });
    }

    if (state.si !== undefined) this.stdinClosed = state.si === true;
    if (Number.isSafeInteger(state.ar)) {
      this.argsRegistry.length = Math.max(0, Math.min(this.argsRegistry.length, state.ar));
    }
    if (state.ih instanceof Map) {
      state.ih.forEach((previous, handleValue) => {
        const handle = handleValue | 0;
        if (previous == null) {
          this.imageHandles.delete(handle);
          return;
        }
        const restored = this.cloneImageHandleMap(new Map([[handle, previous]])).get(handle);
        if (restored) this.imageHandles.set(handle, restored);
      });
    }
    if (state.ni !== undefined) this.nextImageHandleId = Math.max(1, Number(state.ni) | 0);
    if (state.bc !== undefined) {
      this.bitmapMmioConfig = cloneBitmapMmioConfig(state.bc);
    }

    const inlineMemLen = state.m0n | 0;
    if (inlineMemLen > 0) {
      const start = state.m0a >>> 0;
      if (inlineMemLen >= 1) this.setByteRaw(start, state.m0b0);
      if (inlineMemLen >= 2) this.setByteRaw((start + 1) >>> 0, state.m0b1);
      if (inlineMemLen >= 3) this.setByteRaw((start + 2) >>> 0, state.m0b2);
      if (inlineMemLen >= 4) this.setByteRaw((start + 3) >>> 0, state.m0b3);
      const firstWord = (start & ~0x3) >>> 0;
      const lastWord = (((start + inlineMemLen - 1) >>> 0) & ~0x3) >>> 0;
      this.syncWordCache(firstWord);
      if (lastWord !== firstWord) this.syncWordCache(lastWord);
    }

    const memoryChanges = Array.isArray(state.m) ? state.m : [];
    if (memoryChanges.length) {
      const dirtyWords = new Set();
      for (let offset = 0; offset + 1 < memoryChanges.length; offset += 2) {
        const start = memoryChanges[offset] >>> 0;
        const bytes = memoryChanges[offset + 1];
        if (!(bytes instanceof Uint8Array)) continue;
        for (let index = 0; index < bytes.length; index += 1) {
          const addr = (start + index) >>> 0;
          this.setByteRaw(addr, bytes[index]);
          dirtyWords.add(addr & ~0x3);
        }
      }
      dirtyWords.forEach((baseAddress) => this.syncWordCache(baseAddress));
    }
    state.zeroTextWords?.forEach((present, address) => this.setZeroTextWordPresent(address, present));
    if (state.hm !== undefined) {
      const restoredHeapMappedBytes = Number(state.hm);
      this.reservedHeapMappedBytes = Math.max(0, Math.min(
        this.memoryBytes.size,
        this.getHeapReservationBytes(),
        Number.isSafeInteger(restoredHeapMappedBytes) ? restoredHeapMappedBytes : 0
      ));
    }

    if (state.db !== undefined) {
      this.delayedBranchTarget = state.db == null ? null : (state.db >>> 0);
    }
    if (state.da !== undefined) {
      this.delayedBranchAddress = state.da == null ? null : (state.da >>> 0);
    }
    if (state.ll !== undefined) {
      this.llReservationAddress = state.ll == null ? null : (state.ll >>> 0);
    }
    this.breakpointResumeAddress = null;
    if (state.mw !== undefined) {
      this.lastMemoryWriteAddress = state.mw == null ? null : (state.mw >>> 0);
    }
    return true;
  }

  exportRuntimeState(options = {}) {
    return mipsRuntimeState.encode(this, options);
  }

  importRuntimeState(snapshot = {}, options = {}) {
    const state = mipsRuntimeState.prepareImport(snapshot, options, this);
    if (!state) return false;
    if (Object.prototype.hasOwnProperty.call(snapshot, "virtualFileSystem")
        && !this.isImportedVirtualFileSystemWithinStorageLimit(snapshot.virtualFileSystem)) return false;
    const heapLimit = heapAddressLimit(state.memoryMap, state.stackPointer);
    if (state.heapPointer < state.heapBase || state.heapPointer > heapLimit) {
      throw new Error(translateText(
        "Heap address space exceeded: {address} reaches the stack, guard, or kernel region.",
        { address: toHex(state.heapPointer) }
      ));
    }
    this.assertMemoryUsageWithinLimit(state.accountedBytes);

    let resources;
    let bitmapMmioConfig;
    try {
      resources = mipsRuntimeState.prepareResources(snapshot, state, this);
      bitmapMmioConfig = Object.prototype.hasOwnProperty.call(snapshot, "bitmapMmioConfig")
        ? normalizeBitmapMmioConfig(snapshot.bitmapMmioConfig, state.memoryMap)
        : null;
    } catch {
      return false;
    }
    if (resources.virtualFileSystem && !this.persistVirtualFileSystemToStorage(resources.virtualFileSystem)) return false;

    if (state.updateMemoryMap) {
      this.memoryMap = state.memoryMap;
      this.backstepHistoryPolicy = null;
    }

    this.assembled = snapshot.assembled;
    this.halted = snapshot.halted;
    this.pc = snapshot.pc >>> 0;
    this.steps = normalizeStepCount(snapshot.steps);
    this.heapPointer = state.heapPointer;
    this.delayedBranchTarget = snapshot.delayedBranchTarget == null ? null : (snapshot.delayedBranchTarget >>> 0);
    this.delayedBranchAddress = snapshot.delayedBranchAddress == null ? null : (snapshot.delayedBranchAddress >>> 0);
    this.llReservationAddress = snapshot.llReservationAddress == null ? null : (snapshot.llReservationAddress >>> 0);
    this.breakpointResumeAddress = null;
    this.lastMemoryWriteAddress = snapshot.lastMemoryWriteAddress == null ? null : (snapshot.lastMemoryWriteAddress >>> 0);
    this.pendingExternalInterrupt = state.pendingExternalInterrupt & EXTERNAL_INTERRUPT_CAUSE_MASK;
    if (this.system) {
      this.system.reset();
      if (snapshot.systemState && typeof snapshot.systemState === "object") {
        if (!this.system.importState(snapshot.systemState)) return false;
      }
    }
    this.bitmapMmioConfig = bitmapMmioConfig;
    const registerCount = USER_REGISTER_NAMES.length + EXTRA_REGISTER_NAMES.length;
    this.registers = mipsRuntimeState.registerBank(snapshot.registers, registerCount);
    this.cop0Registers = mipsRuntimeState.registerBank(snapshot.cop0, 32);
    this.cop1Registers = mipsRuntimeState.registerBank(snapshot.cop1, 32);
    this._cop1Float32 = IS_LITTLE_ENDIAN ? new Float32Array(this.cop1Registers.buffer, this.cop1Registers.byteOffset, 32) : null;
    this._cop1Float64 = (IS_LITTLE_ENDIAN && (this.cop1Registers.byteOffset & 7) === 0)
      ? new Float64Array(this.cop1Registers.buffer, this.cop1Registers.byteOffset, 16)
      : null;
    this.fpuConditionFlags = mipsRuntimeState.registerBank(snapshot.fpuFlags, 8, Uint8Array);
    this.fpuControlStatus = Number.isFinite(snapshot.fpuControlStatus)
      ? clamp32(snapshot.fpuControlStatus)
      : 0;
    this.memoryWords = new Map();
    this._memPages = new Map();
    this._dirtyMemPages = [];
    this.reservedHeapMappedBytes = state.heapMappedBytes;
    this.memoryBytes = state.memoryBytes;
    this.zeroTextWords = state.zeroTextWords;
    const importedDirtyWords = new Set();
    this.memoryBytes.forEach((_value, address) => importedDirtyWords.add(address & ~0x3));
    importedDirtyWords.forEach((baseAddress) => this.syncWordCache(baseAddress));

    this.executionHistory = new mipsHistory.ExecutionHistory();
    this.compiledText = null;
    this.systemCompiled = null;
    this._fbMirror = null;
    this._fbDirtyRows = null;
    this._fbDirtyHasRows = false;
    this._fbMirrorSpan = 0;
    this._tracedScratchState = null;
    this._regHexValues = new Int32Array(35);
    this._regHexStrings = new Array(35).fill("0x00000000");
    this.activeHistoryJournal = null;
    this.activeSyscallJournal = null;
    this.activeRuntimeMemoryAccesses = null;

    this.randomStreams = resources.randomStreams;
    this.openFiles = resources.openFiles;
    if (resources.virtualFileSystem) this.virtualFileSystem = resources.virtualFileSystem;
    this.stdinClosed = Object.prototype.hasOwnProperty.call(snapshot, "stdinClosed") && snapshot.stdinClosed === true;
    this.argsRegistry = resources.argsRegistry;
    this.lastProgramArguments = resources.lastProgramArguments;
    this.imageHandles = resources.imageHandles;
    this.nextImageHandleId = resources.nextImageHandleId;
    if (resources.program) {
      this.program = resources.program;
      if (!this.program.sortedLabels && this.program.labels instanceof Map) {
        this.program.sortedLabels = [...this.program.labels.entries()]
          .map(([label, address]) => ({ label, address, addressHex: toHex(address) }))
          .sort((a, b) => a.address - b.address);
      }
      if (this.system?.isMmuActive?.() && Array.isArray(this.program.textRows)) {
        this.program.physicalTextRowByAddress = new Map(this.program.textRows.map((row) => [
          ((row.address >>> 0) >= 0x80000000 && (row.address >>> 0) < 0xc0000000)
            ? ((row.address & 0x1fffffff) >>> 0)
            : (row.address >>> 0),
          row
        ]));
      }
    }

    if (!state.preserveBreakpoints && Array.isArray(snapshot.breakpoints)) {
      this.breakpoints = new Set(
        snapshot.breakpoints.map((address) => Number(address) >>> 0)
      );
    }
    if (!state.preserveBreakpoints && Object.prototype.hasOwnProperty.call(snapshot, "breakpointsEnabled")) {
      this.breakpointsEnabled = snapshot.breakpointsEnabled !== false;
    }

    this.forceZeroRegister();
    // A revision is a local cache generation, not serialized machine data.
    // Re-importing the same snapshot must still invalidate every consumer that
    // cached the previous program or timeline, so never copy the payload's
    // revision verbatim.
    this.runtimeRevision = ((this.runtimeRevision ?? 0) + 1) >>> 0;
    return true;
  }

  getReferenceInstructionCandidates(opcode) {
    const key = String(opcode ?? "").toLowerCase();
    const index = getReferenceBasicInstructionsIndex();
    const base = (index instanceof Map ? index.get(key) : null) ?? [];
    if (this.settings?.strictMarsCompatibility === true || !mipsSystem?.SYSTEM_INSTRUCTION_CANDIDATES) {
      return base;
    }
    const extra = mipsSystem.SYSTEM_INSTRUCTION_CANDIDATES[key];
    if (!extra) return base;
    return base.length ? base.concat(extra) : extra;
  }

  chooseReferenceInstructionExample(opcode, operandCount = 0) {
    const candidates = this.getReferenceInstructionCandidates(opcode);
    if (!candidates.length) return String(opcode ?? "").toLowerCase();
    const desired = Math.max(0, operandCount | 0);
    const sorted = [...candidates].sort((left, right) => {
      const delta = Math.abs(left.operandCount - desired) - Math.abs(right.operandCount - desired);
      if (delta !== 0) return delta;
      return (left.order | 0) - (right.order | 0);
    });
    return sorted[0]?.example || candidates[0]?.example || String(opcode ?? "").toLowerCase();
  }

  pushInstructionCountError(lineNumber, opcodeToken, operandCount, errors) {
    const candidates = this.getReferenceInstructionCandidates(opcodeToken);
    const example = this.chooseReferenceInstructionExample(opcodeToken, operandCount);
    if (!candidates.length) {
      errors.push({
        line: lineNumber,
        code: "assemble_unknown_operator",
        message: translateText('"{opcode}" is not a recognized operator', {
          opcode: opcodeToken
        })
      });
      return;
    }

    const expectedCounts = candidates.map((entry) => entry.operandCount);
    const minOperands = Math.min(...expectedCounts);
    const message = operandCount < minOperands
      ? `Too few or incorrectly formatted operands. Expected: ${example}`
      : `Too many or incorrectly formatted operands. Expected: ${example}`;
    errors.push({
      line: lineNumber,
      code: "assemble_operand_count",
      message: translateText('"{opcode}": {message}', {
        opcode: opcodeToken,
        message
      })
    });
  }

  pushInstructionFormatError(lineNumber, opcodeToken, operandCount, errors) {
    const candidates = this.getReferenceInstructionCandidates(opcodeToken);
    const example = this.chooseReferenceInstructionExample(opcodeToken, operandCount);
    if (!candidates.length) {
      errors.push({
        line: lineNumber,
        code: "assemble_unknown_operator",
        message: translateText('"{opcode}" is not a recognized operator', {
          opcode: opcodeToken
        })
      });
      return;
    }

    errors.push({
      line: lineNumber,
      code: "assemble_operand_format",
      message: translateText('"{opcode}": {message}', {
        opcode: opcodeToken,
        message: translateText("Too few or incorrectly formatted operands. Expected: {example}", { example })
      })
    });
  }

  pushInstructionOperandError(lineNumber, token, message, errors) {
    errors.push({
      line: lineNumber,
      code: "assemble_operand_format",
      message: translateText('"{token}": {message}', {
        token: String(token ?? ""),
        message
      })
    });
  }

  extractFirstUnresolvedSymbol(token) {
    const expression = stripToken(String(token ?? ""));
    if (!expression) return null;
    const matches = expression.match(/[A-Za-z_.$][\w.$]*/g);
    if (!matches) return null;
    for (let i = 0; i < matches.length; i += 1) {
      const symbol = matches[i];
      if (this.program.labels.has(symbol)) continue;
      return symbol;
    }
    return null;
  }

  pushUndefinedSymbolError(lineNumber, token, errors) {
    const symbol = this.extractFirstUnresolvedSymbol(token);
    if (!symbol) return false;
    errors.push({
      line: lineNumber,
      code: "assemble_undefined_symbol",
      message: translateText('Symbol "{symbol}" not found in symbol table.', {
        symbol
      })
    });
    return true;
  }

  validateInstructionStatement(statement, lineNumber, address, errors, options = {}) {
    const tokens = tokenizeStatement(statement);
    if (!tokens.length) return true;

    const opcodeToken = String(tokens[0] ?? "");
    const opcode = opcodeToken.toLowerCase();
    const operandCount = Math.max(0, tokens.length - 1);
    const allowUnresolvedSymbols = options?.allowUnresolvedSymbols === true;
    const nextPc = ((address >>> 0) + 4) >>> 0;

    const candidates = this.getReferenceInstructionCandidates(opcode);
    if (!candidates.length) {
      errors.push({
        line: lineNumber,
        code: "assemble_unknown_operator",
        message: translateText('"{opcode}" is not a recognized operator', {
          opcode: opcodeToken
        })
      });
      return false;
    }

    const allowedCounts = new Set(candidates.map((entry) => entry.operandCount));
    if (!allowedCounts.has(operandCount)) {
      this.pushInstructionCountError(lineNumber, opcodeToken, operandCount, errors);
      return false;
    }

    const reg = (index) => this.resolveRegister(tokens[index]);
    const freg = (index) => this.resolveFloatRegister(tokens[index]);
    const cop0 = (index) => this.resolveCop0Register(tokens[index]);
    const cop1Control = (index) => this.resolveCop1ControlRegister(tokens[index]);

    const reportType = (index, message = "operand is of incorrect type") => {
      this.pushInstructionOperandError(lineNumber, tokens[index], message, errors);
      return false;
    };
    const reportRange = (index) => reportType(index, "operand is out of range");
    const reportFormat = () => {
      this.pushInstructionFormatError(lineNumber, opcodeToken, operandCount, errors);
      return false;
    };
    const reportUndefined = (index) => {
      if (this.pushUndefinedSymbolError(lineNumber, tokens[index], errors)) return false;
      return reportType(index);
    };

    const expectRegister = (index) => reg(index) !== null || reportType(index);
    const expectFloatRegister = (index) => freg(index) !== null || reportType(index);
    const expectCop0Register = (index) => cop0(index) !== null || reportType(index);
    const expectCop1ControlRegister = (index) => cop1Control(index) !== null || reportType(index);
    const expectImmediate = (index, range = null) => {
      const raw = String(tokens[index] ?? "").trim();
      if (!raw) return reportType(index);
      const parsed = parseImmediate(raw);
      const value = Number.isFinite(parsed) ? parsed : this.resolveValueUnclamped(raw);
      if (!Number.isFinite(value)) {
        if (allowUnresolvedSymbols && isPotentialSymbolExpression(raw)) return true;
        return reportUndefined(index);
      }
      if (range && (value < range.min || value > range.max)) return reportRange(index);
      return true;
    };
    const expectMemory = (index) => {
      const raw = String(tokens[index] ?? "").trim();
      if (!raw) return reportFormat();
      const memOp = this.resolveExecutionMemoryOperand(raw, { preserveRange: true });
      if (memOp) {
        if (memOp.base < 0) return reportFormat();
        if (memOp.offset < -32768 || memOp.offset > 32767) return reportRange(index);
        return true;
      }

      const compact = raw.replace(/\s+/g, "");
      const hasParenSyntax = compact.includes("(") || compact.includes(")");
      const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(compact);
      if (memMatch) {
        if (this.resolveRegister(memMatch[2]) === null) return reportFormat();
        const offsetExpr = String(memMatch[1] ?? "").trim();
        if (!offsetExpr) return true;
        if (Number.isFinite(this.resolveValue(offsetExpr))) return true;
        if (allowUnresolvedSymbols && isPotentialSymbolExpression(offsetExpr)) return true;
        if (!allowUnresolvedSymbols && this.pushUndefinedSymbolError(lineNumber, offsetExpr, errors)) return false;
        return reportFormat();
      }

      if (hasParenSyntax) return reportFormat();

      if (!allowUnresolvedSymbols && this.pushUndefinedSymbolError(lineNumber, raw, errors)) return false;
      if (allowUnresolvedSymbols && isPotentialSymbolExpression(raw)) return true;
      return reportFormat();
    };
    const expectBranchTarget = (index) => {
      const raw = String(tokens[index] ?? "").trim();
      const immediate = parseImmediate(raw);
      if (Number.isFinite(immediate)) {
        if (immediate < -32768 || immediate > 32767) return reportRange(index);
        return true;
      }
      const target = this.branchTarget(raw, nextPc);
      if (target !== null) {
        const byteDelta = (((target >>> 0) - nextPc) | 0);
        if ((byteDelta & 0x3) !== 0 || byteDelta < -131072 || byteDelta > 131068) {
          return reportRange(index);
        }
        return true;
      }
      if (allowUnresolvedSymbols && isPotentialSymbolExpression(raw)) return true;
      if (!allowUnresolvedSymbols && this.pushUndefinedSymbolError(lineNumber, raw, errors)) return false;
      return reportType(index);
    };
    const expectJumpTarget = (index) => {
      const raw = String(tokens[index] ?? "").trim();
      const label = this.resolveLabelAddress(raw);
      const immediate = parseImmediate(raw);
      const expression = this.resolveValueUnclamped(raw);
      const target = label !== null
        ? label
        : Number.isFinite(immediate)
          ? immediate
          : expression;
      if (Number.isFinite(target)) {
        if (target < 0 || target > 0xffffffff) return reportRange(index);
        const absolute = target >>> 0;
        if ((absolute & 0x3) !== 0 || (absolute & 0xf0000000) !== (nextPc & 0xf0000000)) {
          return reportRange(index);
        }
        return true;
      }
      if (allowUnresolvedSymbols && isPotentialSymbolExpression(raw)) return true;
      if (!allowUnresolvedSymbols && this.pushUndefinedSymbolError(lineNumber, raw, errors)) return false;
      return reportType(index);
    };

    if (["nop", "syscall", "eret", "tlbr", "tlbwi", "tlbwr", "tlbp", "wait"].includes(opcode)) return true;
    if (opcode === "sync") {
      return operandCount === 0 || expectImmediate(1, { min: 0, max: 31 });
    }
    if (opcode === "di" || opcode === "ei") {
      return operandCount === 0 || expectRegister(1);
    }
    if (opcode === "rdhwr") {
      return expectRegister(1) && (reg(2) !== null || expectImmediate(2, { min: 0, max: 31 }));
    }
    if (opcode === "break") {
      return operandCount === 0 || expectImmediate(1, { min: 0, max: 0xfffff });
    }
    if (["teq", "tne", "tge", "tgeu", "tlt", "tltu"].includes(opcode)) return expectRegister(1) && expectRegister(2);
    if (["teqi", "tnei", "tgei", "tgeiu", "tlti", "tltiu"].includes(opcode)) return expectRegister(1) && expectImmediate(2, { min: -32768, max: 32767 });
    if (["add", "addu", "sub", "subu", "and", "or", "xor", "nor", "slt", "sltu", "mul", "movn", "movz"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectRegister(3);
    if (["clz", "clo"].includes(opcode)) return expectRegister(1) && expectRegister(2);
    if (["addi", "addiu", "slti", "sltiu"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectImmediate(3, { min: -32768, max: 32767 });
    if (["andi", "ori", "xori"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectImmediate(3, { min: 0, max: 65535 });
    if (opcode === "lui") return expectRegister(1) && expectImmediate(2, { min: 0, max: 65535 });
    if (["sll", "srl", "sra"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectImmediate(3, { min: 0, max: 31 });
    if (["sllv", "srlv", "srav"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectRegister(3);
    if (["mult", "multu", "div", "divu", "madd", "maddu", "msub", "msubu"].includes(opcode)) return expectRegister(1) && expectRegister(2);
    if (["mfhi", "mflo", "mthi", "mtlo"].includes(opcode)) return expectRegister(1);
    if (["mfc0", "mtc0"].includes(opcode)) {
      return expectRegister(1) && expectCop0Register(2) && (operandCount === 2 || expectImmediate(3, { min: 0, max: 7 }));
    }
    if (["mfc1", "mtc1"].includes(opcode)) return expectRegister(1) && expectFloatRegister(2);
    if (["cfc1", "ctc1"].includes(opcode)) return expectRegister(1) && expectCop1ControlRegister(2);
    if (["lw", "sw", "lb", "lbu", "sb", "lh", "lhu", "sh", "ll", "sc", "lwl", "lwr", "swl", "swr"].includes(opcode)) return expectRegister(1) && expectMemory(2);
    if (["lwc1", "swc1", "ldc1", "sdc1"].includes(opcode)) return expectFloatRegister(1) && expectMemory(2);
    if (["beq", "bne"].includes(opcode)) return expectRegister(1) && expectRegister(2) && expectBranchTarget(3);
    if (["bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal"].includes(opcode)) return expectRegister(1) && expectBranchTarget(2);
    if (["bc1f", "bc1t"].includes(opcode)) {
      return operandCount === 1
        ? expectBranchTarget(1)
        : expectImmediate(1, { min: 0, max: 7 }) && expectBranchTarget(2);
    }
    if (["j", "jal"].includes(opcode)) return expectJumpTarget(1);
    if (opcode === "jr") return expectRegister(1);
    if (opcode === "jalr") return operandCount === 1 ? expectRegister(1) : expectRegister(1) && expectRegister(2);
    if (["movf", "movt"].includes(opcode)) {
      return operandCount === 2
        ? expectRegister(1) && expectRegister(2)
        : expectRegister(1) && expectRegister(2) && expectImmediate(3, { min: 0, max: 7 });
    }
    if (["add.s", "sub.s", "mul.s", "div.s", "add.d", "sub.d", "mul.d", "div.d"].includes(opcode)) return expectFloatRegister(1) && expectFloatRegister(2) && expectFloatRegister(3);
    if (["mov.s", "mov.d", "neg.s", "neg.d", "abs.s", "abs.d", "sqrt.s", "sqrt.d"].includes(opcode)) return expectFloatRegister(1) && expectFloatRegister(2);
    if (["movf.s", "movt.s", "movf.d", "movt.d"].includes(opcode)) {
      return operandCount === 2
        ? expectFloatRegister(1) && expectFloatRegister(2)
        : expectFloatRegister(1) && expectFloatRegister(2) && expectImmediate(3, { min: 0, max: 7 });
    }
    if (["movn.s", "movz.s", "movn.d", "movz.d"].includes(opcode)) return expectFloatRegister(1) && expectFloatRegister(2) && expectRegister(3);
    if (["c.eq.s", "c.lt.s", "c.le.s", "c.eq.d", "c.lt.d", "c.le.d"].includes(opcode)) {
      return operandCount === 2
        ? expectFloatRegister(1) && expectFloatRegister(2)
        : expectImmediate(1, { min: 0, max: 7 }) && expectFloatRegister(2) && expectFloatRegister(3);
    }
    if (["cvt.s.d", "cvt.s.w", "cvt.d.s", "cvt.d.w", "cvt.w.s", "cvt.w.d", "round.w.s", "round.w.d", "trunc.w.s", "trunc.w.d", "ceil.w.s", "ceil.w.d", "floor.w.s", "floor.w.d"].includes(opcode)) return expectFloatRegister(1) && expectFloatRegister(2);

    const row = this.buildExecutionPlanRow({
      address: address >>> 0,
      line: lineNumber,
      basic: statement
    });
    if (!row.valid || row.delegate) {
      if (!allowUnresolvedSymbols && operandCount > 0 && this.pushUndefinedSymbolError(lineNumber, tokens[tokens.length - 1], errors)) {
        return false;
      }
      return reportType(1);
    }
    return true;
  }

  resolveExecutionMemoryOperand(token, options = null) {
    const preserveRange = options?.preserveRange === true;
    const normOffset = (value) => (preserveRange ? value : clamp32(value));
    const parsed = extractOffsetAndBase(String(token ?? ""));
    if (parsed) {
      const base = this.resolveRegister(parsed.base);
      if (base === null || !Number.isFinite(parsed.offset)) return null;
      return {
        base,
        offset: normOffset(parsed.offset),
        absolute: null
      };
    }

    const clean = String(token ?? "").trim().replace(/\s+/g, "");
    if (!clean) return null;

    const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(clean);
    if (memMatch) {
      const base = this.resolveRegister(memMatch[2]);
      if (base === null) return null;
      const offsetExpr = memMatch[1].trim();
      const offset = offsetExpr ? (preserveRange ? this.resolveValueUnclamped(offsetExpr) : this.resolveValue(offsetExpr)) : 0;
      if (!Number.isFinite(offset)) return null;
      return {
        base,
        offset: normOffset(offset),
        absolute: null
      };
    }

    const stripped = stripToken(String(token ?? ""));
    if (!stripped) return null;

    const direct = preserveRange ? this.resolveValueUnclamped(stripped) : this.resolveValue(stripped);
    if (Number.isFinite(direct)) {
      return {
        base: -1,
        offset: normOffset(direct),
        absolute: direct >>> 0
      };
    }

    return null;
  }

  buildExecutionPlanRow(row) {
    const basic = String(row?.basic ?? row?.source ?? "").trim();
    const entry = {
      address: Number(row?.address) >>> 0,
      line: Number(row?.line) | 0,
      basic,
      opcode: "nop",
      rd: -1,
      rs: -1,
      rt: -1,
      fs: -1,
      ft: -1,
      fd: -1,
      base: -1,
      immediate: 0,
      target: 0,
      cc: 0,
      absolute: 0,
      delegate: false,
      delegateReason: "",
      valid: true
    };

    const tokens = tokenizeStatement(basic);
    if (!tokens.length) return entry;

    const opcode = String(tokens[0] ?? "").toLowerCase();
    const nextPc = (entry.address + 4) >>> 0;
    const reg = (index) => this.resolveRegister(tokens[index]);
    const freg = (index) => this.resolveFloatRegister(tokens[index]);
    const cop0 = (index) => this.resolveCop0Register(tokens[index]);
    const cop1Control = (index) => this.resolveCop1ControlRegister(tokens[index]);
    const imm = (index) => this.resolveValue(tokens[index]);
    const markDelegate = (reason = "unsupported") => ({
      ...entry,
      opcode,
      delegate: true,
      delegateReason: reason,
      valid: false
    });

    entry.opcode = opcode;

    if (opcode === "nop") return entry;
    if (opcode === "syscall") return markDelegate("syscall");

    if (opcode === "eret") return entry;
    if (["tlbr", "tlbwi", "tlbwr", "tlbp", "wait"].includes(opcode)) return entry;
    if (opcode === "sync") {
      const stype = tokens.length >= 2 ? imm(1) : 0;
      entry.immediate = Number.isFinite(stype) ? (stype & 0x1f) : 0;
      return entry;
    }
    if (opcode === "di" || opcode === "ei") {
      entry.rt = tokens.length >= 2 ? reg(1) : 0;
      return entry.rt === null ? markDelegate() : entry;
    }
    if (opcode === "rdhwr") {
      entry.rt = reg(1);
      const namedReg = tokens[2] ? reg(2) : null;
      const hwNum = namedReg !== null
        ? namedReg
        : (tokens[2] ? (normalizeRegisterToken(tokens[2]).match(/^\d+$/) ? Number.parseInt(normalizeRegisterToken(tokens[2]), 10) : imm(2)) : Number.NaN);
      entry.rd = Number.isFinite(hwNum) ? (hwNum & 0x1f) : null;
      return (entry.rt === null || entry.rd === null) ? markDelegate() : entry;
    }

    if (opcode === "break") {
      const code = tokens.length >= 2 ? imm(1) : 0;
      entry.immediate = Number.isFinite(code) ? (code | 0) : 0;
      return entry;
    }

    if (["teq", "tne", "tge", "tgeu", "tlt", "tltu"].includes(opcode)) {
      entry.rs = reg(1);
      entry.rt = reg(2);
      return (entry.rs === null || entry.rt === null) ? markDelegate() : entry;
    }

    if (["teqi", "tnei", "tgei", "tgeiu", "tlti", "tltiu"].includes(opcode)) {
      const value = imm(2);
      entry.rs = reg(1);
      entry.immediate = Number.isFinite(value) ? (value | 0) : 0;
      return (entry.rs === null || !Number.isFinite(value)) ? markDelegate() : entry;
    }

    if (["add", "addu", "sub", "subu", "and", "or", "xor", "nor", "slt", "sltu", "mul", "movn", "movz"].includes(opcode)) {
      entry.rd = reg(1);
      entry.rs = reg(2);
      entry.rt = reg(3);
      return (entry.rd === null || entry.rs === null || entry.rt === null) ? markDelegate() : entry;
    }

    if (["clz", "clo"].includes(opcode)) {
      entry.rd = reg(1);
      entry.rs = reg(2);
      return (entry.rd === null || entry.rs === null) ? markDelegate() : entry;
    }

    if (["addi", "addiu", "andi", "ori", "xori", "slti", "sltiu"].includes(opcode)) {
      const value = imm(3);
      entry.rt = reg(1);
      entry.rs = reg(2);
      entry.immediate = Number.isFinite(value) ? (value | 0) : 0;
      return (entry.rt === null || entry.rs === null || !Number.isFinite(value)) ? markDelegate() : entry;
    }

    if (opcode === "lui") {
      const value = imm(2);
      entry.rt = reg(1);
      entry.immediate = Number.isFinite(value) ? (value | 0) : 0;
      return (entry.rt === null || !Number.isFinite(value)) ? markDelegate() : entry;
    }

    if (["sll", "srl", "sra"].includes(opcode)) {
      const value = imm(3);
      entry.rd = reg(1);
      entry.rt = reg(2);
      entry.immediate = Number.isFinite(value) ? (value | 0) : 0;
      return (entry.rd === null || entry.rt === null || !Number.isFinite(value)) ? markDelegate() : entry;
    }

    if (["sllv", "srlv", "srav"].includes(opcode)) {
      entry.rd = reg(1);
      entry.rt = reg(2);
      entry.rs = reg(3);
      return (entry.rd === null || entry.rt === null || entry.rs === null) ? markDelegate() : entry;
    }

    if (["mult", "multu", "div", "divu", "madd", "maddu", "msub", "msubu"].includes(opcode)) {
      entry.rs = reg(1);
      entry.rt = reg(2);
      return (entry.rs === null || entry.rt === null) ? markDelegate() : entry;
    }

    if (["mfhi", "mflo", "mthi", "mtlo"].includes(opcode)) {
      const sourceMove = opcode === "mthi" || opcode === "mtlo";
      if (sourceMove) entry.rs = reg(1);
      else entry.rd = reg(1);
      return (sourceMove ? entry.rs : entry.rd) === null ? markDelegate() : entry;
    }

    if (["mfc0", "mtc0"].includes(opcode)) {
      entry.rt = reg(1);
      entry.rd = cop0(2);
      entry.sel = tokens.length >= 4 ? ((imm(3) | 0) & 0x7) : 0;
      return (entry.rt === null || entry.rd === null) ? markDelegate() : entry;
    }

    if (["mfc1", "mtc1"].includes(opcode)) {
      entry.rt = reg(1);
      entry.fs = freg(2);
      return (entry.rt === null || entry.fs === null) ? markDelegate() : entry;
    }

    if (["cfc1", "ctc1"].includes(opcode)) {
      entry.rt = reg(1);
      entry.fs = cop1Control(2);
      return (entry.rt === null || entry.fs === null) ? markDelegate() : entry;
    }

    if (["lw", "sw", "lb", "lbu", "sb", "lh", "lhu", "sh", "ll", "sc", "lwl", "lwr", "swl", "swr", "lwc1", "swc1", "ldc1", "sdc1"].includes(opcode)) {
      const operand = this.resolveExecutionMemoryOperand(tokens[2]);
      if (!operand) return markDelegate();
      entry.base = operand.base ?? -1;
      entry.immediate = operand.offset | 0;
      entry.absolute = operand.absolute == null ? 0 : (operand.absolute >>> 0);
      if (["lwc1", "swc1", "ldc1", "sdc1"].includes(opcode)) {
        entry.fs = freg(1);
        return entry.fs === null ? markDelegate() : entry;
      }
      entry.rt = reg(1);
      return entry.rt === null ? markDelegate() : entry;
    }

    if (opcode === "beq" || opcode === "bne") {
      const target = this.branchTarget(tokens[3], nextPc);
      entry.rs = reg(1);
      entry.rt = reg(2);
      entry.target = target == null ? 0 : (target >>> 0);
      return (entry.rs === null || entry.rt === null || target === null) ? markDelegate() : entry;
    }

    if (["bgtz", "blez", "bltz", "bgez", "bgezal", "bltzal"].includes(opcode)) {
      const target = this.branchTarget(tokens[2], nextPc);
      entry.rs = reg(1);
      entry.target = target == null ? 0 : (target >>> 0);
      return (entry.rs === null || target === null) ? markDelegate() : entry;
    }

    if (["bc1f", "bc1t"].includes(opcode)) {
      let cc = 0;
      let targetToken = tokens[1];
      if (tokens.length >= 3) {
        const maybeCc = imm(1);
        if (Number.isFinite(maybeCc)) {
          cc = (maybeCc | 0) & 0x7;
          targetToken = tokens[2];
        }
      }
      const target = this.branchTarget(targetToken, nextPc);
      entry.cc = cc;
      entry.target = target == null ? 0 : (target >>> 0);
      return target === null ? markDelegate() : entry;
    }

    if (opcode === "j" || opcode === "jal") {
      const target = this.resolveLabelAddress(tokens[1]);
      if (target !== null) {
        entry.target = target >>> 0;
        return entry;
      }
      const absolute = parseImmediate(tokens[1]);
      if (Number.isFinite(absolute)) {
        entry.target = absolute >>> 0;
        return entry;
      }
      const resolved = this.resolveValue(tokens[1]);
      if (!Number.isFinite(resolved)) return markDelegate();
      entry.target = resolved >>> 0;
      return entry;
    }

    if (opcode === "jr" || opcode === "jalr") {
      if (opcode === "jalr") {
        entry.rd = tokens.length >= 3 ? reg(1) : 31;
        entry.rs = tokens.length >= 3 ? reg(2) : reg(1);
      } else {
        entry.rs = reg(1);
        entry.rd = -1;
      }
      return entry.rs === null || (opcode === "jalr" && entry.rd === null) ? markDelegate() : entry;
    }

    if (opcode === "movf" || opcode === "movt") {
      entry.rd = reg(1);
      entry.rs = reg(2);
      const condition = tokens.length >= 4 ? imm(3) : 0;
      entry.cc = Number.isFinite(condition) ? ((condition | 0) & 0x7) : 0;
      return (entry.rd === null || entry.rs === null) ? markDelegate() : entry;
    }

    if (["add.s", "sub.s", "mul.s", "div.s", "add.d", "sub.d", "mul.d", "div.d"].includes(opcode)) {
      entry.fd = freg(1);
      entry.fs = freg(2);
      entry.ft = freg(3);
      return (entry.fd === null || entry.fs === null || entry.ft === null) ? markDelegate("fpu") : entry;
    }

    if (["mov.s", "mov.d", "neg.s", "neg.d", "abs.s", "abs.d", "sqrt.s", "sqrt.d"].includes(opcode)) {
      entry.fd = freg(1);
      entry.fs = freg(2);
      return (entry.fd === null || entry.fs === null) ? markDelegate("fpu") : entry;
    }

    if (["movf.s", "movt.s", "movf.d", "movt.d"].includes(opcode)) {
      entry.fd = freg(1);
      entry.fs = freg(2);
      const condition = tokens.length >= 4 ? imm(3) : 0;
      entry.cc = Number.isFinite(condition) ? ((condition | 0) & 0x7) : 0;
      return (entry.fd === null || entry.fs === null || !Number.isFinite(condition)) ? markDelegate("fpu") : entry;
    }

    if (["movn.s", "movz.s", "movn.d", "movz.d"].includes(opcode)) {
      entry.fd = freg(1);
      entry.fs = freg(2);
      entry.rt = reg(3);
      return (entry.fd === null || entry.fs === null || entry.rt === null) ? markDelegate("fpu") : entry;
    }

    if (["c.eq.s", "c.lt.s", "c.le.s", "c.eq.d", "c.lt.d", "c.le.d"].includes(opcode)) {
      const hasConditionCode = tokens.length >= 4;
      const condition = hasConditionCode ? imm(1) : 0;
      entry.cc = Number.isFinite(condition) ? ((condition | 0) & 0x7) : 0;
      entry.fs = freg(hasConditionCode ? 2 : 1);
      entry.ft = freg(hasConditionCode ? 3 : 2);
      return (entry.fs === null || entry.ft === null || !Number.isFinite(condition)) ? markDelegate("fpu") : entry;
    }

    if (["cvt.s.d", "cvt.s.w", "cvt.d.s", "cvt.d.w", "cvt.w.s", "cvt.w.d", "round.w.s", "round.w.d", "trunc.w.s", "trunc.w.d", "ceil.w.s", "ceil.w.d", "floor.w.s", "floor.w.d"].includes(opcode)) {
      entry.fd = freg(1);
      entry.fs = freg(2);
      return (entry.fd === null || entry.fs === null) ? markDelegate("fpu") : entry;
    }

    return markDelegate("unsupported");
  }

  buildExecutionPlan() {
    return this.program.textRows.map((row) => this.buildExecutionPlanRow(row));
  }

  estimateStringStorageBytes(value) {
    return mipsHistory.estimateStringStorageBytes(value);
  }

  estimateByteArrayStorageBytes(value) {
    return mipsHistory.estimateByteArrayStorageBytes(value);
  }

  estimateOpenFilesTableBytes(source) {
    return mipsHistory.estimateOpenFilesTableBytes(source);
  }

  estimateVirtualFileSystemBytes(source) {
    return mipsHistory.estimateVirtualFileSystemBytes(source);
  }

  estimateCapturedStateBytes(state) {
    return mipsHistory.estimateCapturedStateBytes(state);
  }

  recordMemoryChange(address, nextValue = null, knownPreviousByte = -1) {
    const historyJournal = this.activeHistoryJournal;
    const syscallJournal = this.activeSyscallJournal;
    if (!historyJournal && !syscallJournal) return;

    const addr = address >>> 0;
    const previousByte = knownPreviousByte >= 0 ? (knownPreviousByte & 0xff) : this.getByte(addr);
    if (nextValue != null && previousByte === (nextValue & 0xff)) return;
    if (historyJournal) recordMemoryByteIntoJournal(historyJournal, addr, previousByte);
    if (syscallJournal && syscallJournal !== historyJournal) {
      recordMemoryByteIntoJournal(syscallJournal, addr, previousByte);
    }
  }

  markOpenFilesDirty(fdValue, nextFile = null, options = {}) {
    const fd = Number(fdValue) | 0;
    const journals = this.getActiveUndoJournals().filter((journal) =>
      journal.captureResources === true
      && !(journal.openFiles instanceof Map && journal.openFiles.has(fd))
    );
    if (!journals.length) return;

    const previous = this.openFiles.get(fd);
    const vfsBytes = options.restoreDataFromVfs === true && previous
      ? this.virtualFileSystem.get(previous.name)
      : null;
    const descriptorBytes = previous?.data;
    let restoreDataFromVfs = vfsBytes instanceof Uint8Array
      && descriptorBytes instanceof Uint8Array
      && descriptorBytes.length === vfsBytes.length;
    for (let index = 0; restoreDataFromVfs && index < vfsBytes.length; index += 1) {
      restoreDataFromVfs = descriptorBytes[index] === vfsBytes[index];
    }
    const undo = previous
      ? {
          existed: true,
          fd,
          name: String(previous.name ?? ""),
          flag: Number(previous.flag) | 0,
          cursor: Math.max(0, Number(previous.cursor) | 0),
          stdio: Boolean(previous.stdio),
          restoreDataFromVfs,
          data: restoreDataFromVfs ? null : this.createByteArrayUndo(descriptorBytes, nextFile?.data)
        }
      : { existed: false };
    const estimatedBytes = mipsHistory.mapEntryBytes
      + this.estimateStringStorageBytes(undo.name)
      + (undo.data?.oldBytes instanceof Uint8Array ? undo.data.oldBytes.byteLength : 0);
    journals.forEach((journal) => {
      if (!(journal.openFiles instanceof Map)) {
        journal.openFiles = new Map();
        journal.estimatedBytes += 32;
      }
      journal.openFiles.set(fd, undo);
      journal.estimatedBytes += estimatedBytes;
      if (journal instanceof CapturedMachineState) journal.isSimple = false;
    });
  }

  markVirtualFileSystemDirty(nameValue, nextValue = null) {
    const name = String(nameValue ?? "");
    this.getActiveUndoJournals().forEach((journal) => {
      if (!journal || journal.captureResources !== true) return;
      if (!(journal.virtualFileSystem instanceof Map)) {
        journal.virtualFileSystem = new Map();
        journal.estimatedBytes += 32;
      }
      if (journal.virtualFileSystem.has(name)) return;
      const undo = this.createByteArrayUndo(
        this.virtualFileSystem.has(name) ? this.virtualFileSystem.get(name) : null,
        nextValue
      );
      journal.virtualFileSystem.set(name, undo);
      journal.estimatedBytes += mipsHistory.mapEntryBytes
        + this.estimateStringStorageBytes(name)
        + (undo.oldBytes instanceof Uint8Array ? undo.oldBytes.byteLength : 0);
      if (journal instanceof CapturedMachineState) journal.isSimple = false;
    });
  }

  markRandomStreamsDirty(streamValue) {
    const stream = Number(streamValue) | 0;
    this.getActiveUndoJournals().forEach((journal) => {
      if (!journal || journal.captureResources !== true) return;
      if (!(journal.randomStreams instanceof Map)) {
        journal.randomStreams = new Map();
        journal.estimatedBytes += 32;
      }
      if (journal.randomStreams.has(stream)) return;
      journal.randomStreams.set(stream, this.randomStreams.has(stream) ? this.randomStreams.get(stream) : null);
      journal.estimatedBytes += mipsHistory.mapEntryBytes;
      if (journal instanceof CapturedMachineState) journal.isSimple = false;
    });
  }

  markArgsRegistryDirty() {
    this.getActiveUndoJournals().forEach((journal) => {
      if (!journal || journal.captureResources !== true || Number.isSafeInteger(journal.argsRegistry)) return;
      journal.argsRegistry = this.argsRegistry.length;
      journal.estimatedBytes += 16;
      if (journal instanceof CapturedMachineState) journal.isSimple = false;
    });
  }

  markImageHandlesDirty(handleValue) {
    const handle = Number(handleValue) | 0;
    this.getActiveUndoJournals().forEach((journal) => {
      if (!journal || journal.captureResources !== true) return;
      if (!(journal.imageHandles instanceof Map)) {
        journal.imageHandles = new Map();
        journal.estimatedBytes += 32;
      }
      if (journal.imageHandles.has(handle)) return;
      const previous = this.imageHandles.get(handle);
      const cloned = previous
        ? this.cloneImageHandleMap(new Map([[handle, previous]])).get(handle)
        : null;
      journal.imageHandles.set(handle, cloned ?? null);
      journal.estimatedBytes += mipsHistory.mapEntryBytes
        + this.estimateStringStorageBytes(cloned?.path);
      if (journal instanceof CapturedMachineState) journal.isSimple = false;
    });
  }

  clearExecutionHistory() {
    this.executionHistory.clear();
  }

  discardOldestExecutionHistory() {
    return this.executionHistory.shift() ?? null;
  }

  get executionHistoryBytes() {
    return this.executionHistory.bytes;
  }

  set executionHistoryBytes(value) {
    this.executionHistory.bytes = value;
  }

  getBackstepHistoryUsageBytes() {
    return this.executionHistory.bytes >>> 0;
  }

  getBackstepHistoryStartStep() {
    return this.executionHistory.startStep(this.steps);
  }

  getBackstepHistoryBudgetBytes() {
    return this.getBackstepHistoryPolicy().budgetBytes;
  }

  getBackstepHistoryPolicy() {
    return this.backstepHistoryPolicy ||= mipsHistory.historyPolicy(this.settings, this.getMaxMemoryBytes());
  }

  trimExecutionHistory() {
    this.executionHistory.trim(this.getBackstepHistoryPolicy().maxBacksteps);
  }

  prepareExecutionHistoryCapture() {
    // The history policy stays cached between configuration changes. Avoid a
    // method call on every retired instruction once the cache is warm.
    const { maxBacksteps } = this.backstepHistoryPolicy || this.getBackstepHistoryPolicy();
    if (maxBacksteps <= 0) {
      if (this.executionHistory.length || this.executionHistoryBytes) this.clearExecutionHistory();
      return false;
    }

    return true;
  }

  pushExecutionHistory(state) {
    const maxBacksteps = (this.backstepHistoryPolicy || this.getBackstepHistoryPolicy()).maxBacksteps;
    return this.executionHistory.record(state, maxBacksteps);
  }

  forceZeroRegister() {
    if (this.registers[0] !== 0) this.setRegisterValue(0, 0);
  }

  toSigned64(value) {
    const masked = BigInt.asUintN(64, value);
    return BigInt.asIntN(64, masked);
  }

  getHiLoBigInt() {
    const hi = BigInt(this.registers[32] >>> 0);
    const lo = BigInt(this.registers[33] >>> 0);
    return (hi << 32n) | lo;
  }

  setHiLoBigInt(value) {
    const masked = BigInt.asUintN(64, value);
    this.setRegisterValue(32, Number((masked >> 32n) & 0xffffffffn));
    this.setRegisterValue(33, Number(masked & 0xffffffffn));
  }

  getConditionFlag(index = 0) {
    if (!Number.isFinite(index)) return 0;
    const idx = Math.max(0, Math.min(7, index | 0));
    return this.fpuConditionFlags[idx] ? 1 : 0;
  }

  setConditionFlag(index, value) {
    if (!Number.isFinite(index)) return;
    const idx = Math.max(0, Math.min(7, index | 0));
    this.setFpuFlagValue(idx, value);
  }

  getFpuControlStatus() {
    let status = (this.fpuControlStatus >>> 0) & 0x017fffff;
    if (this.fpuConditionFlags[0]) status |= 0x00800000;
    for (let index = 1; index < this.fpuConditionFlags.length; index += 1) {
      if (this.fpuConditionFlags[index]) status |= (1 << (24 + index));
    }
    return clamp32(status);
  }

  setFpuControlStatus(value) {
    const status = clamp32(value);
    this.fpuControlStatus = status;
    this.setFpuFlagValue(0, (status >>> 23) & 0x1);
    for (let index = 1; index < this.fpuConditionFlags.length; index += 1) {
      this.setFpuFlagValue(index, (status >>> (24 + index)) & 0x1);
    }
  }

  getFpuRoundingMode() {
    return this.getFpuControlStatus() & 0x3;
  }

  roundUsingFpuControl(value) {
    const mode = this.getFpuRoundingMode();
    if (mode === 1) return truncNumber(value);
    if (mode === 2) return ceilNumber(value);
    if (mode === 3) return floorNumber(value);
    return roundNearestEven32(value);
  }

  resolveFloatRegister(token) {
    const normalized = normalizeRegisterToken(token);
    if (/^f\d+$/.test(normalized)) {
      const index = Number.parseInt(normalized.slice(1), 10);
      if (index >= 0 && index < 32) return index;
    }
    return null;
  }

  resolveCop1ControlRegister(token) {
    const normalized = normalizeRegisterToken(token);
    if (normalized === "fcsr") return 31;
    const numericToken = normalized.startsWith("f") ? normalized.slice(1) : normalized;
    if (/^\d+$/.test(numericToken)) {
      const index = Number.parseInt(numericToken, 10);
      if (index >= 0 && index < 32) return index;
    }
    return null;
  }

  readCop1ControlRegister(index) {
    return (index | 0) === 31 ? this.getFpuControlStatus() : 0;
  }

  writeCop1ControlRegister(index, value) {
    if ((index | 0) === 31) this.setFpuControlStatus(value);
  }

  resolveCop0Register(token) {
    const normalized = normalizeRegisterToken(token);
    if (/^\d+$/.test(normalized)) {
      const index = Number.parseInt(normalized, 10);
      if (index >= 0 && index < 32) return index;
    }
    if (Object.prototype.hasOwnProperty.call(COP0_REGISTERS, normalized)) {
      return COP0_REGISTERS[normalized];
    }
    return null;
  }

  getFloat32(registerIndex) {
    return bitsToFloat32(this.cop1Registers[registerIndex] | 0);
  }

  setFloat32(registerIndex, value) {
    this.setCop1Value(registerIndex, float32ToBits(value));
  }

  getFloat64(registerIndex) {
    if ((registerIndex & 1) !== 0) {
      throw new Error(translateText("Double-precision register must be even: $f{register}", { register: registerIndex }));
    }
    return wordsToFloat64(
      this.cop1Registers[registerIndex + 1] | 0,
      this.cop1Registers[registerIndex] | 0
    );
  }

  setFloat64(registerIndex, value) {
    if ((registerIndex & 1) !== 0) {
      throw new Error(translateText("Double-precision register must be even: $f{register}", { register: registerIndex }));
    }
    this.setCop1Value(registerIndex + 1, float64HighWord(value));
    this.setCop1Value(registerIndex, float64LowWord(value));
  }

  getByte(address) {
    return this.memoryBytes.get(address >>> 0) ?? 0;
  }

  isTextAddress(address) {
    return createTextAddressCheck(this.memoryMap)(address >>> 0);
  }

  isStrictMarsCompatibilityEnabled() {
    return this.settings?.strictMarsCompatibility === true;
  }

  assertAddressInStrictMemoryModel(address, byteLength = 1, operationLabel = "memory access") {
    if (!this.isStrictMarsCompatibilityEnabled()) return;
    const addr = address >>> 0;
    const length = normalizeMemoryRangeLength(byteLength);
    const segment = findStrictSegmentForAddress(this.memoryMap, addr, length);
    if (segment) return;
    throw new MarsMemoryAccessError(
      translateText(
        "Strict MARS memory mode rejected {operation} at {address} ({length} byte(s)).",
        {
          operation: operationLabel,
          address: toHex(addr),
          length
        }
      ),
      String(operationLabel).toLowerCase().includes("write") ? "write" : "read",
      addr
    );
  }

  assertWritableAddress(address, byteLength = 1) {
    if (this.settings.selfModifyingCode || this.system?.isMmuActive?.()) return;
    const size = normalizeMemoryRangeLength(byteLength);
    if (size > 1) {
      const firstTextAddress = findFirstTextAddressInRange(this.memoryMap, address, size);
      if (firstTextAddress === null) return;
      throw new MarsMemoryAccessError(
        translateText("Self-modifying code is disabled for text segment writes ({address}).", {
          address: toHex(firstTextAddress)
        }),
        "write",
        firstTextAddress
      );
    }
    const isTextAddress = createTextAddressCheck(this.memoryMap);
    for (let i = 0; i < size; i += 1) {
      const addr = (address + i) >>> 0;
      if (isTextAddress(addr)) {
        throw new MarsMemoryAccessError(
          translateText("Self-modifying code is disabled for text segment writes ({address}).", {
            address: toHex(addr)
          }),
          "write",
          addr
        );
      }
    }
  }

  getMemoryUsageBytes() {
    // An explicitly written zero text word occupies one entry in sparse memory.
    return this.memoryBytes.size + this.zeroTextWords.size;
  }

  getHeapReservationBytes() {
    const heapBase = this.memoryMap.heapBase >>> 0;
    const pointer = this.heapPointer >>> 0;
    if (pointer < heapBase) return 0;
    return pointer - heapBase;
  }

  isReservedHeapAddress(address, heapPointer = this.heapPointer) {
    const heapBase = this.memoryMap.heapBase >>> 0;
    const heapLimit = Number(heapPointer);
    const addr = address >>> 0;
    return Number.isSafeInteger(heapLimit)
      && heapLimit >= heapBase
      && addr >= heapBase
      && addr < heapLimit;
  }

  countMappedBytesInReservedHeap(heapPointer = this.heapPointer) {
    let count = 0;
    this.memoryBytes.forEach((_value, address) => {
      if (this.isReservedHeapAddress(address, heapPointer)) count += 1;
    });
    return count;
  }

  getAccountedMemoryUsageBytes() {
    return this.getHeapReservationBytes()
      + this.getMemoryUsageBytes()
      - this.reservedHeapMappedBytes;
  }

  getMaxMemoryBytes() {
    const configured = Number(this.settings.maxMemoryBytes);
    if (Number.isFinite(configured) && configured > 0) {
      return Math.min(0x7fffffff, Math.floor(configured));
    }
    return 0x7fffffff;
  }

  getSyscallBufferLimitBytes() {
    return SYSCALL_BUFFER_HARD_LIMIT_BYTES;
  }

  getSyscallStringLimitCharacters() {
    return SYSCALL_STRING_HARD_LIMIT_CHARACTERS;
  }

  getSyscallArrayLimitElements() {
    return SYSCALL_ARRAY_HARD_LIMIT_ELEMENTS;
  }

  getVirtualFileSystemStorageLimitBytes() {
    const configured = Number(this.settings.maxUserStorageBytes);
    const requested = Number.isFinite(configured) && configured > 0
      ? Math.floor(configured)
      : SYSCALL_BUFFER_HARD_LIMIT_BYTES;
    return Math.max(1, Math.min(SYSCALL_BUFFER_HARD_LIMIT_BYTES, requested));
  }

  getByteArrayLength(value) {
    if (value instanceof Uint8Array || Array.isArray(value) || typeof value === "string") {
      return Number.isSafeInteger(value.length) && value.length >= 0 ? value.length : null;
    }
    if (value && ArrayBuffer.isView(value)) {
      return Number.isSafeInteger(value.byteLength) && value.byteLength >= 0 ? value.byteLength : null;
    }
    return 0;
  }

  assertBoundedSyscallLength(value, maximum, label = "buffer") {
    const length = Number(value);
    const limit = Number(maximum);
    if (
      !Number.isSafeInteger(length)
      || length < 0
      || !Number.isSafeInteger(limit)
      || limit < 0
      || length > limit
    ) {
      throw new MarsSyscallLimitError(translateText(
        "{label} length exceeds the syscall limit ({limit}).",
        { label: String(label || "buffer"), limit }
      ));
    }
    return length;
  }

  assertBoundedSyscallAddressRange(address, byteLength, label = "buffer") {
    const length = this.assertBoundedSyscallLength(
      byteLength,
      this.getSyscallBufferLimitBytes(),
      label
    );
    const start = BigInt(address >>> 0);
    if (start + BigInt(length) > UINT32_WRAP) {
      throw new MarsSyscallLimitError(translateText(
        "{label} range exceeds the address space.",
        { label: String(label || "buffer") }
      ));
    }
    return length;
  }

  getBoundedImageDimensions(widthValue, heightValue, label = "image") {
    const width = Number(widthValue);
    const height = Number(heightValue);
    if (
      !Number.isSafeInteger(width)
      || !Number.isSafeInteger(height)
      || width <= 0
      || height <= 0
      || width > SYSCALL_IMAGE_HARD_LIMIT_DIMENSION
      || height > SYSCALL_IMAGE_HARD_LIMIT_DIMENSION
    ) {
      throw new MarsSyscallLimitError(translateText(
        "{label} dimensions exceed the syscall limit.",
        { label: String(label || "image") }
      ));
    }
    const pixelCount = width * height;
    this.assertBoundedSyscallLength(pixelCount, SYSCALL_IMAGE_HARD_LIMIT_PIXELS, `${label} pixel`);
    return { width, height, pixelCount };
  }

  isVirtualFileSystemWithinStorageLimit(source) {
    if (!(source instanceof Map) || source.size > MAX_VFS_STORAGE_FILES) return false;
    const limit = this.getVirtualFileSystemStorageLimitBytes();
    let total = 0;
    for (const bytes of source.values()) {
      const length = this.getByteArrayLength(bytes);
      if (length === null) return false;
      total += length;
      if (!Number.isSafeInteger(total) || total > limit) return false;
    }
    return true;
  }

  isImportedVirtualFileSystemWithinStorageLimit(entries) {
    if (!(entries instanceof Map) && !Array.isArray(entries)) return false;
    const entryCount = entries instanceof Map ? entries.size : entries.length;
    if (entryCount > MAX_VFS_STORAGE_FILES) return false;

    const byteLengths = new Map();
    try {
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const name = String(entry[0] ?? "");
        const length = this.getByteArrayLength(entry[1]);
        if (length === null || length > this.getSyscallBufferLimitBytes()) return false;
        byteLengths.set(name, length);
      }
    } catch {
      return false;
    }
    if (byteLengths.size > MAX_VFS_STORAGE_FILES) return false;

    let total = 0;
    for (const length of byteLengths.values()) {
      total += length;
      if (!Number.isSafeInteger(total) || total > this.getVirtualFileSystemStorageLimitBytes()) return false;
    }
    return true;
  }

  isProjectedVirtualFileSystemWithinStorageLimit(name, replacementLength) {
    const length = Number(replacementLength);
    if (!Number.isSafeInteger(length) || length < 0) return false;
    const key = String(name ?? "");
    const files = this.virtualFileSystem;
    if (!(files instanceof Map) || files.size > MAX_VFS_STORAGE_FILES
        || (!files.has(key) && files.size >= MAX_VFS_STORAGE_FILES)) return false;
    const limit = this.getVirtualFileSystemStorageLimitBytes();
    let total = length;
    for (const [existingName, bytes] of files.entries()) {
      if (existingName === key) continue;
      const existingLength = this.getByteArrayLength(bytes);
      if (existingLength === null) return false;
      total += existingLength;
      if (!Number.isSafeInteger(total) || total > limit) return false;
    }
    return total <= limit;
  }

  assertMemoryUsageWithinLimit(requestedUsage) {
    const limit = this.getMaxMemoryBytes();
    if (!Number.isFinite(limit) || limit <= 0) return;
    const requested = Number(requestedUsage);
    if (!Number.isFinite(requested) || requested > limit) {
      throw new Error(translateText("Memory limit exceeded: {requested} bytes requested (limit {limit} bytes).", {
        requested,
        limit
      }));
    }
  }

  ensureMemoryCapacity(extraBytes = 0) {
    const requestedGrowth = Number(extraBytes);
    const growth = Number.isFinite(requestedGrowth)
      ? Math.max(0, Math.floor(requestedGrowth))
      : Number.POSITIVE_INFINITY;
    if (!growth) return;
    const used = this.getAccountedMemoryUsageBytes();
    this.assertMemoryUsageWithinLimit(used + growth);
  }

  growHeapToChecked(nextHeapPointer) {
    const currentHeap = this.heapPointer >>> 0;
    const heapBase = this.memoryMap.heapBase >>> 0;
    const nextHeap = Number(nextHeapPointer);
    const stackPointer = this.registers?.[29] >>> 0;
    const heapLimit = heapAddressLimit(this.memoryMap, stackPointer);
    if (
      !Number.isSafeInteger(nextHeap)
      || nextHeap < currentHeap
      || nextHeap < heapBase
      || nextHeap > 0xffffffff
    ) {
      throw new Error(translateText("Heap address space exceeded."));
    }
    if (nextHeap > heapLimit) {
      throw new Error(translateText(
        "Heap address space exceeded: {address} reaches the stack, guard, or kernel region.",
        { address: toHex(nextHeap) }
      ));
    }

    let newlyCoveredMappedBytes = 0;
    if (nextHeap > currentHeap) {
      this.memoryBytes.forEach((_value, address) => {
        const addr = address >>> 0;
        if (addr >= currentHeap && addr < nextHeap) newlyCoveredMappedBytes += 1;
      });
    }
    const projectedHeapMappedBytes = this.reservedHeapMappedBytes + newlyCoveredMappedBytes;
    const requested = (nextHeap - heapBase)
      + this.getMemoryUsageBytes()
      - projectedHeapMappedBytes;
    this.assertMemoryUsageWithinLimit(requested);
    this.heapPointer = nextHeap >>> 0;
    this.reservedHeapMappedBytes = projectedHeapMappedBytes;
  }

  ensureMemoryWriteCapacity(entries, trackDynamicText = false, byteRangeStart = undefined) {
    const isByteRange = byteRangeStart !== undefined;
    const writeEntries = isByteRange
      ? entries
      : (Array.isArray(entries) ? entries : Array.from(entries ?? []));

    const isTextAddress = trackDynamicText && this.assembled && this.settings.selfModifyingCode === true
      ? createTextAddressCheck(this.memoryMap)
      : null;
    const textWrites = isTextAddress ? new Map() : null;
    let requested = this.getAccountedMemoryUsageBytes();
    const heapBase = this.memoryMap.heapBase >>> 0;
    const heapLimit = this.heapPointer >>> 0;
    const hasReservedHeap = heapLimit >= heapBase;
    // Internal writers provide one entry for each successive byte, so a Map
    // used only to deduplicate this short list would add work to every store.
    for (let index = 0; index < writeEntries.length; index += 1) {
      const entry = isByteRange ? null : writeEntries[index];
      const address = (isByteRange ? (byteRangeStart + index) : entry[0]) >>> 0;
      const value = (isByteRange ? writeEntries[index] : entry[1]) & 0xff;
      if (textWrites) {
        const wordAddress = (address & ~0x3) >>> 0;
        if (isTextAddress(wordAddress) && !this.program.textRowByAddress.has(wordAddress)) {
          const previousWord = textWrites.get(wordAddress) ?? this.readRawWord(wordAddress);
          textWrites.set(wordAddress, setWordByte(previousWord, address & 0x3, value));
        }
      }
      if (hasReservedHeap && address >= heapBase && address < heapLimit) continue;
      const mappedBefore = this.memoryBytes.has(address);
      const mappedAfter = value !== 0;
      if (mappedBefore === mappedAfter) continue;
      requested += mappedAfter ? 1 : -1;
    }
    let zeroTextWordChanges;
    textWrites?.forEach((value, address) => {
      const present = value === 0;
      if (present === this.zeroTextWords.has(address)) return;
      (zeroTextWordChanges ??= []).push([address, present]);
      requested += present ? 1 : -1;
    });
    this.assertMemoryUsageWithinLimit(requested);
    return zeroTextWordChanges;
  }

  ensureMemoryWordWriteCapacity(address, numeric, cachedWord = undefined) {
    const smcActive = this.assembled && this.settings.selfModifyingCode === true;
    const accounted = this.getAccountedMemoryUsageBytes();
    if (!smcActive && accounted + 4 <= this.getMaxMemoryBytes()) {
      return undefined;
    }
    const addr = address >>> 0;
    const word = numeric >>> 0;
    const previousWord = cachedWord === null
      ? null
      : (cachedWord === undefined ? this.memoryWords.get(addr) : cachedWord);
    const heapBase = this.memoryMap.heapBase >>> 0;
    const heapLimit = this.heapPointer >>> 0;
    const hasReservedHeap = heapLimit >= heapBase;
    const isTextAddress = smcActive
      ? createTextAddressCheck(this.memoryMap)
      : null;
    let requested = accounted;
    let zeroTextWordChanges;

    // An aligned word store replaces the whole text word, so its final value
    // is known without building the per-byte textWrites map used by the
    // general range writer.
    if (isTextAddress && isTextAddress(addr) && !this.program.textRowByAddress.has(addr)) {
      const present = word === 0;
      if (present !== this.zeroTextWords.has(addr)) {
        zeroTextWordChanges = [[addr, present]];
        requested += present ? 1 : -1;
      }
    }

    for (let index = 0; index < 4; index += 1) {
      const byteAddress = (addr + index) >>> 0;
      if (hasReservedHeap && byteAddress >= heapBase && byteAddress < heapLimit) continue;
      const byteValue = (word >>> (index * 8)) & 0xff;
      const mappedBefore = previousWord === null || previousWord === undefined
        ? this.memoryBytes.has(byteAddress)
        : ((previousWord >>> (index * 8)) & 0xff) !== 0;
      const mappedAfter = byteValue !== 0;
      if (mappedBefore !== mappedAfter) requested += mappedAfter ? 1 : -1;
    }
    this.assertMemoryUsageWithinLimit(requested);
    return zeroTextWordChanges;
  }

  ensureMemoryByteWriteCapacity(address, numeric, cachedWord = undefined) {
    const addr = address >>> 0;
    const byteValue = numeric & 0xff;
    const wordAddress = (addr & ~0x3) >>> 0;
    const previousWord = cachedWord === null
      ? null
      : (cachedWord === undefined ? this.memoryWords.get(wordAddress) : cachedWord);
    const heapBase = this.memoryMap.heapBase >>> 0;
    const heapLimit = this.heapPointer >>> 0;
    const hasReservedHeap = heapLimit >= heapBase;
    let requested = this.getAccountedMemoryUsageBytes();
    let zeroTextWordChanges;

    if (this.assembled && this.settings.selfModifyingCode === true) {
      if (this.isTextAddress(wordAddress) && !this.program.textRowByAddress.has(wordAddress)) {
        const previousTextWord = this.readRawWord(wordAddress);
        const nextWord = setWordByte(previousTextWord, addr & 0x3, byteValue);
        const present = nextWord === 0;
        if (present !== this.zeroTextWords.has(wordAddress)) {
          zeroTextWordChanges = [[wordAddress, present]];
          requested += present ? 1 : -1;
        }
      }
    }

    if (!hasReservedHeap || addr < heapBase || addr >= heapLimit) {
      const mappedBefore = previousWord === null || previousWord === undefined
        ? this.memoryBytes.has(addr)
        : ((previousWord >>> ((addr & 0x3) * 8)) & 0xff) !== 0;
      const mappedAfter = byteValue !== 0;
      if (mappedBefore !== mappedAfter) requested += mappedAfter ? 1 : -1;
    }
    this.assertMemoryUsageWithinLimit(requested);
    return zeroTextWordChanges;
  }

  ensureMemoryHalfWriteCapacity(address, numeric, cachedWord = undefined) {
    const addr = address >>> 0;
    const half = zeroExtend16(numeric);
    const wordAddress = (addr & ~0x3) >>> 0;
    const previousWord = cachedWord === null
      ? null
      : (cachedWord === undefined ? this.memoryWords.get(wordAddress) : cachedWord);
    const heapBase = this.memoryMap.heapBase >>> 0;
    const heapLimit = this.heapPointer >>> 0;
    const hasReservedHeap = heapLimit >= heapBase;
    let requested = this.getAccountedMemoryUsageBytes();
    let zeroTextWordChanges;

    if (this.assembled && this.settings.selfModifyingCode === true) {
      const wordAddress = (addr & ~0x3) >>> 0;
      if (this.isTextAddress(wordAddress) && !this.program.textRowByAddress.has(wordAddress)) {
        let nextWord = this.readRawWord(wordAddress);
        nextWord = setWordByte(nextWord, addr & 0x3, half & 0xff);
        nextWord = setWordByte(nextWord, (addr + 1) & 0x3, (half >>> 8) & 0xff);
        const present = nextWord === 0;
        if (present !== this.zeroTextWords.has(wordAddress)) {
          zeroTextWordChanges = [[wordAddress, present]];
          requested += present ? 1 : -1;
        }
      }
    }

    for (let index = 0; index < 2; index += 1) {
      const byteAddress = (addr + index) >>> 0;
      if (hasReservedHeap && byteAddress >= heapBase && byteAddress < heapLimit) continue;
      const byteValue = (half >>> (index * 8)) & 0xff;
      const mappedBefore = previousWord === null || previousWord === undefined
        ? this.memoryBytes.has(byteAddress)
        : ((previousWord >>> ((byteAddress & 0x3) * 8)) & 0xff) !== 0;
      const mappedAfter = byteValue !== 0;
      if (mappedBefore !== mappedAfter) requested += mappedAfter ? 1 : -1;
    }
    this.assertMemoryUsageWithinLimit(requested);
    return zeroTextWordChanges;
  }

  setZeroTextWordPresent(address, present) {
    if (present) this.zeroTextWords.add(address);
    else this.zeroTextWords.delete(address);
  }

  applyZeroTextWordChanges(changes) {
    if (!changes) return;
    const journals = this.getActiveUndoJournals();
    for (const [address, present] of changes) {
      for (const journal of journals) {
        if (!journal.captureResources) continue;
        if (!journal.zeroTextWords) {
          journal.zeroTextWords = new Map();
          journal.estimatedBytes += 32;
        }
        if (journal.zeroTextWords.has(address)) continue;
        journal.zeroTextWords.set(address, this.zeroTextWords.has(address));
        journal.estimatedBytes += mipsHistory.mapEntryBytes;
        if (journal instanceof CapturedMachineState) journal.isSimple = false;
      }
      this.setZeroTextWordPresent(address, present);
    }
  }

  invalidateLoadLinkedReservationForWrites(entries, byteRangeStart = undefined) {
    if (this.llReservationAddress == null) return false;
    const reservedAddress = this.llReservationAddress >>> 0;
    if (byteRangeStart !== undefined) {
      const startAddress = byteRangeStart >>> 0;
      const byteLength = entries.length;
      const overlapsReservation = byteLength > 0 && (
        (((reservedAddress - startAddress) >>> 0) < byteLength)
        || (((startAddress - reservedAddress) >>> 0) < 4)
      );
      if (overlapsReservation) this.llReservationAddress = null;
      return overlapsReservation;
    }
    const writeEntries = Array.isArray(entries) ? entries : Array.from(entries ?? []);
    let overlapsReservation = false;
    for (const [address] of writeEntries) {
      if ((((address >>> 0) - reservedAddress) >>> 0) >= 4) continue;
      overlapsReservation = true;
      break;
    }
    if (overlapsReservation) this.llReservationAddress = null;
    return overlapsReservation;
  }

  writeBytesAtomic(address, values) {
    const addr = address >>> 0;
    const isNativeArray = Array.isArray(values)
      && values[Symbol.iterator] === Array.prototype[Symbol.iterator]
    const isNativeUint8Array = values instanceof Uint8Array
      && values[Symbol.iterator] === Uint8Array.prototype[Symbol.iterator];
    const sourceValues = isNativeArray || isNativeUint8Array
      ? values
      : Array.from(values ?? []);
    if (!sourceValues.length) return;
    // Byte buffers can be consumed directly; snapshot other iterables into a
    // compact byte array so capacity checks and writes see the same values.
    const byteValues = isNativeUint8Array
      ? sourceValues
      : Uint8Array.from(sourceValues, (value) => value & 0xff);
    let zeroTextWordChanges;
    try {
      this.assertAddressInStrictMemoryModel(addr, byteValues.length, "write");
      this.assertWritableAddress(addr, byteValues.length);
      zeroTextWordChanges = this.ensureMemoryWriteCapacity(byteValues, true, addr);
    } catch (error) {
      throw normalizeMemoryAccessError(error, "write", addr);
    }
    this.invalidateLoadLinkedReservationForWrites(byteValues, addr);

    if (this.activeHistoryJournal || this.activeSyscallJournal) {
      for (let index = 0; index < byteValues.length; index += 1) {
        this.recordMemoryChange((addr + index) >>> 0, byteValues[index]);
      }
    }
    for (let index = 0; index < byteValues.length; index += 1) {
      this.setByteRaw((addr + index) >>> 0, byteValues[index]);
    }
    const dirtyWordCount = Math.ceil(((addr & 0x3) + byteValues.length) / 4);
    const firstDirtyWord = addr & ~0x3;
    for (let index = 0; index < dirtyWordCount; index += 1) {
      this.syncWordCache((firstDirtyWord + (index * 4)) >>> 0);
    }
    this.applyZeroTextWordChanges(zeroTextWordChanges);
    this.lastMemoryWriteAddress = ((addr + byteValues.length - 1) & ~0x3) >>> 0;
  }

  writeAssemblyBytesAtomic(address, values) {
    const addr = address >>> 0;
    const bytes = Array.from(values ?? [], (value) => value & 0xff);
    if (!bytes.length) return;
    const entries = bytes.map((value, index) => [((addr + index) >>> 0), value]);
    this.ensureMemoryWriteCapacity(entries);
    entries.forEach(([entryAddress, value]) => this.setByteRaw(entryAddress, value));
    const dirtyWords = new Set(entries.map(([entryAddress]) => entryAddress & ~0x3));
    dirtyWords.forEach((baseAddress) => this.syncWordCache(baseAddress));
    if (this.system?.isMmuActive?.() && addr >= 0x80000000 && addr < 0xc0000000) {
      const physAddr = (addr & 0x1fffffff) >>> 0;
      const physEntries = bytes.map((value, index) => [((physAddr + index) >>> 0), value]);
      physEntries.forEach(([entryAddress, value]) => this.setByteRaw(entryAddress, value));
      const physDirty = new Set(physEntries.map(([entryAddress]) => entryAddress & ~0x3));
      physDirty.forEach((baseAddress) => this.syncWordCache(baseAddress));
    }
  }

  writeAssemblyInstructionWord(address, value) {
    const addr = address >>> 0;
    const word = value >>> 0;
    if (this.assembled || (addr & 0x3) !== 0) {
      this.writeAssemblyBytesAtomic(addr, [
        word & 0xff,
        (word >>> 8) & 0xff,
        (word >>> 16) & 0xff,
        (word >>> 24) & 0xff
      ]);
      return;
    }

    this.ensureMemoryWordWriteCapacity(addr, word);
    this.setByteRaw(addr, word & 0xff);
    this.setByteRaw(addr + 1, (word >>> 8) & 0xff);
    this.setByteRaw(addr + 2, (word >>> 16) & 0xff);
    this.setByteRaw(addr + 3, (word >>> 24) & 0xff);
    const cachedWord = word | 0;
    if (cachedWord === 0) this.memoryWords.delete(addr);
    else this.memoryWords.set(addr, cachedWord);
    if (this.system?.isMmuActive?.() && addr >= 0x80000000 && addr < 0xc0000000) {
      const physAddr = (addr & 0x1fffffff) >>> 0;
      this.setByteRaw(physAddr, word & 0xff);
      this.setByteRaw(physAddr + 1, (word >>> 8) & 0xff);
      this.setByteRaw(physAddr + 2, (word >>> 16) & 0xff);
      this.setByteRaw(physAddr + 3, (word >>> 24) & 0xff);
      if (cachedWord === 0) this.memoryWords.delete(physAddr);
      else this.memoryWords.set(physAddr, cachedWord);
    }
  }

  readPhysicalByte(address) {
    return this.getByte(address >>> 0) & 0xff;
  }

  writePhysicalByte(address, value) {
    const addr = address >>> 0;
    const byteValue = value & 0xff;
    const wordAddress = (addr & ~0x3) >>> 0;
    if (this.memoryBytes.has(addr) === false && byteValue !== 0) {
      this.ensureMemoryWriteCapacity(addr, 1);
    }
    if (this.activeHistoryJournal || this.activeSyscallJournal) this.recordMemoryChange(addr, byteValue);
    this.setByteRaw(addr, byteValue);
    this.syncWordCache(wordAddress);
    if (this.zeroTextWords.has(wordAddress)) this.zeroTextWords.delete(wordAddress);
    if (this.llReservationAddress != null && ((this.llReservationAddress >>> 0) & ~0x3) === wordAddress) {
      this.llReservationAddress = null;
    }
  }

  setByteRaw(address, value) {
    const addr = address >>> 0;
    const masked = value & 0xff;
    const heapBase = this.memoryMap.heapBase >>> 0;
    // Heap pointers enter engine state as uint32 values; keep this hot check
    // to numeric comparisons rather than the generic range helper.
    const heapLimit = this.heapPointer >>> 0;
    if (addr >= heapBase && addr < heapLimit) {
      const mappedBefore = this.memoryBytes.has(addr);
      const mappedAfter = masked !== 0;
      if (mappedBefore !== mappedAfter) this.reservedHeapMappedBytes += mappedAfter ? 1 : -1;
    }
    if (masked === 0) this.memoryBytes.delete(addr);
    else this.memoryBytes.set(addr, masked);
    const memPages = this._memPages;
    if (memPages !== undefined && memPages.size > 0) {
      const page = memPages.get(addr >>> 12);
      if (page !== undefined) {
        const wordIdx = (addr >>> 2) & 1023;
        page.words[wordIdx] = setWordByte(page.words[wordIdx], addr & 3, masked);
      }
    }
    const compiledText = this.compiledText;
    if (this.assembled && compiledText !== null && addr >= compiledText.base && addr < compiledText.end) {
      const slot = (addr - compiledText.base) >>> 2;
      compiledText.opIds[slot] = OP_FALLBACK;
      compiledText.flags[slot] &= ~COMPILED_FLAG_VALID;
    }
  }

  _getOrLoadMemPage(pageIdx) {
    let memPages = this._memPages;
    if (memPages === undefined) {
      memPages = new Map();
      this._memPages = memPages;
      this._dirtyMemPages = [];
    }
    let page = memPages.get(pageIdx);
    if (page !== undefined) return page;
    if (memPages.size >= 64) {
      this._flushDirtyMemPages();
      memPages.clear();
    }
    const words = new Int32Array(1024);
    const dirty = new Uint32Array(32);
    const baseAddr = (pageIdx << 12) >>> 0;
    const endAddr = (baseAddr + 4096) >>> 0;
    const memWords = this.memoryWords;
    if (memWords.size > 0) {
      if (memWords.size <= 1024) {
        memWords.forEach((value, addr) => {
          if (addr >= baseAddr && addr < endAddr) {
            words[(addr - baseAddr) >>> 2] = value | 0;
          }
        });
      } else {
        for (let i = 0; i < 1024; i += 1) {
          const val = memWords.get((baseAddr + (i << 2)) >>> 0);
          if (val !== undefined) words[i] = val | 0;
        }
      }
    }
    page = { pageIdx, baseAddr, words, dirty, hasDirty: false };
    memPages.set(pageIdx, page);
    return page;
  }

  _flushDirtyMemPages() {
    const dirtyPages = this._dirtyMemPages;
    if (!dirtyPages || dirtyPages.length === 0) return;
    const memWords = this.memoryWords;
    for (let p = 0; p < dirtyPages.length; p += 1) {
      const page = dirtyPages[p];
      if (!page.hasDirty) continue;
      page.hasDirty = false;
      const dirty = page.dirty;
      const words = page.words;
      const baseAddr = page.baseAddr;
      for (let d = 0; d < 32; d += 1) {
        let mask = dirty[d];
        if (mask === 0) continue;
        dirty[d] = 0;
        const wordBase = d << 5;
        while (mask !== 0) {
          const bit = 31 - Math.clz32(mask & -mask);
          mask &= mask - 1;
          const wordIdx = wordBase + bit;
          const addr = (baseAddr + (wordIdx << 2)) >>> 0;
          const newWord = words[wordIdx] | 0;
          const prevWordRaw = memWords.get(addr);
          const prevWord = prevWordRaw === undefined ? 0 : (prevWordRaw | 0);
          if (prevWord !== newWord) {
            const newU = newWord >>> 0;
            const prevU = prevWord >>> 0;
            if ((newU & 0xff) !== (prevU & 0xff)) this.setByteRaw(addr, newU & 0xff);
            if (((newU >>> 8) & 0xff) !== ((prevU >>> 8) & 0xff)) this.setByteRaw((addr + 1) >>> 0, (newU >>> 8) & 0xff);
            if (((newU >>> 16) & 0xff) !== ((prevU >>> 16) & 0xff)) this.setByteRaw((addr + 2) >>> 0, (newU >>> 16) & 0xff);
            if ((newU >>> 24) !== (prevU >>> 24)) this.setByteRaw((addr + 3) >>> 0, newU >>> 24);
            if (newWord === 0) memWords.delete(addr);
            else memWords.set(addr, newWord);
          }
        }
      }
    }
    dirtyPages.length = 0;
  }

  setByte(address, value) {
    const addr = address >>> 0;
    this.assertAddressInStrictMemoryModel(addr, 1, "write");
    this.assertWritableAddress(addr, 1);
    const masked = value & 0xff;
    const wordAddress = (addr & ~0x3) >>> 0;
    const cachedWord = this.memoryWords.get(wordAddress);
    const zeroTextWordChanges = this.ensureMemoryByteWriteCapacity(addr, masked, cachedWord ?? null);
    if (this.llReservationAddress != null) {
      const reservedAddress = this.llReservationAddress >>> 0;
      if (((addr - reservedAddress) >>> 0) < 4) this.llReservationAddress = null;
    }
    if (this.activeHistoryJournal || this.activeSyscallJournal) this.recordMemoryChange(addr, masked);
    this.setByteRaw(addr, masked);
    if (cachedWord === undefined) {
      this.syncWordCache(wordAddress);
    } else {
      const nextWord = setWordByte(cachedWord, addr & 0x3, masked);
      if (nextWord === 0) this.memoryWords.delete(wordAddress);
      else this.memoryWords.set(wordAddress, nextWord);
    }
    this.applyZeroTextWordChanges(zeroTextWordChanges);
    this.lastMemoryWriteAddress = (addr & ~0x3) >>> 0;
  }

  syncWordCache(baseAddress) {
    const base = baseAddress >>> 0;
    const b0 = this.getByte(base);
    const b1 = this.getByte(base + 1);
    const b2 = this.getByte(base + 2);
    const b3 = this.getByte(base + 3);
    const word = composeWord(b0, b1, b2, b3);
    if (word === 0) this.memoryWords.delete(base);
    else this.memoryWords.set(base, word);
  }

  readByte(address, signed = true) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "read");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        const raw = this.system.readMmio(tx.paddr, 1) & 0xff;
        this._perfMemReads += 1;
        this._perfBytesRead += 1;
        return signed ? ((raw << 24) >> 24) : raw;
      }
      addr = tx.paddr;
    }
    this.assertAddressInStrictMemoryModel(addr, 1, "read");
    const value = this.getByte(addr);
    const result = signed ? ((value << 24) >> 24) : value;
    this._perfMemReads += 1;
    this._perfBytesRead += 1;
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("read", addr, 1, result);
    }
    return result;
  }

  writeByte(address, value) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "write");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        this.system.writeMmio(tx.paddr, 1, value & 0xff);
        this._perfMemWrites += 1;
        this._perfBytesWritten += 1;
        return;
      }
      addr = tx.paddr;
    }
    this.writeByteAtomic(addr, value);
    this._perfMemWrites += 1;
    this._perfBytesWritten += 1;
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("write", addr, 1, value & 0xff);
    }
  }

  writeByteAtomic(address, value) {
    const addr = address >>> 0;
    const byteValue = value & 0xff;
    const wordAddress = (addr & ~0x3) >>> 0;
    let cachedWord;
    let zeroTextWordChanges;
    try {
      this.assertAddressInStrictMemoryModel(addr, 1, "write");
      this.assertWritableAddress(addr, 1);
      cachedWord = this.memoryWords.get(wordAddress);
      zeroTextWordChanges = this.ensureMemoryByteWriteCapacity(addr, byteValue, cachedWord ?? null);
    } catch (error) {
      throw normalizeMemoryAccessError(error, "write", addr);
    }

    if (this.llReservationAddress != null) {
      const reservedAddress = this.llReservationAddress >>> 0;
      if (((addr - reservedAddress) >>> 0) < 4) this.llReservationAddress = null;
    }
    if (this.activeHistoryJournal || this.activeSyscallJournal) this.recordMemoryChange(addr, byteValue);
    this.setByteRaw(addr, byteValue);
    if (cachedWord === undefined) {
      this.syncWordCache(wordAddress);
    } else {
      const nextWord = setWordByte(cachedWord, addr & 0x3, byteValue);
      if (nextWord === 0) this.memoryWords.delete(wordAddress);
      else this.memoryWords.set(wordAddress, nextWord);
    }
    this.applyZeroTextWordChanges(zeroTextWordChanges);
    this.lastMemoryWriteAddress = (addr & ~0x3) >>> 0;
  }

  readHalf(address, signed = true) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "read");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        const raw = this.system.readMmio(tx.paddr, 2) & 0xffff;
        this._perfMemReads += 1;
        this._perfBytesRead += 2;
        return signed ? signExtend16(raw) : zeroExtend16(raw);
      }
      addr = tx.paddr;
    }
    this.assertAddressInStrictMemoryModel(addr, 2, "read");
    if (addr % 2 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("Address not aligned on halfword boundary: {address}", { address: toHex(addr) }),
        "read",
        addr
      );
    }
    const cachedWord = this.memoryWords.get((addr & ~0x3) >>> 0);
    const value = cachedWord === undefined
      ? ((this.getByte(addr) | (this.getByte(addr + 1) << 8)) & 0xffff)
      : ((cachedWord >>> ((addr & 0x2) << 3)) & 0xffff);
    const result = signed ? signExtend16(value) : zeroExtend16(value);
    this._perfMemReads += 1;
    this._perfBytesRead += 2;
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("read", addr, 2, result);
    }
    return result;
  }

  writeHalf(address, value) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "write");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        this.system.writeMmio(tx.paddr, 2, value & 0xffff);
        this._perfMemWrites += 1;
        this._perfBytesWritten += 2;
        return;
      }
      addr = tx.paddr;
    }
    const numeric = this.writeHalfAtomic(addr, value);
    this._perfMemWrites += 1;
    this._perfBytesWritten += 2;
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("write", addr, 2, numeric);
    }
  }

  writeHalfAtomic(address, value) {
    const addr = address >>> 0;
    this.assertAddressInStrictMemoryModel(addr, 2, "write");
    if (addr % 2 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("Address not aligned on halfword boundary: {address}", { address: toHex(addr) }),
        "write",
        addr
      );
    }
    const half = zeroExtend16(value);
    const wordAddress = (addr & ~0x3) >>> 0;
    const cachedWord = this.memoryWords.get(wordAddress);
    let zeroTextWordChanges;
    try {
      this.assertWritableAddress(addr, 2);
      zeroTextWordChanges = this.ensureMemoryHalfWriteCapacity(addr, half, cachedWord ?? null);
    } catch (error) {
      throw normalizeMemoryAccessError(error, "write", addr);
    }

    if (this.llReservationAddress != null) {
      const reservedAddress = this.llReservationAddress >>> 0;
      if (
        (((addr - reservedAddress) >>> 0) < 4)
        || (((reservedAddress - addr) >>> 0) < 2)
      ) {
        this.llReservationAddress = null;
      }
    }

    if (this.activeHistoryJournal || this.activeSyscallJournal) {
      for (let index = 0; index < 2; index += 1) {
        const byteAddress = (addr + index) >>> 0;
        this.recordMemoryChange(byteAddress, (half >>> (index * 8)) & 0xff);
      }
    }
    for (let index = 0; index < 2; index += 1) {
      const byteAddress = (addr + index) >>> 0;
      this.setByteRaw(byteAddress, (half >>> (index * 8)) & 0xff);
    }
    if (cachedWord === undefined) {
      this.syncWordCache(wordAddress);
    } else {
      let nextWord = setWordByte(cachedWord, addr & 0x3, half & 0xff);
      nextWord = setWordByte(nextWord, (addr + 1) & 0x3, (half >>> 8) & 0xff);
      if (nextWord === 0) this.memoryWords.delete(wordAddress);
      else this.memoryWords.set(wordAddress, nextWord);
    }
    this.applyZeroTextWordChanges(zeroTextWordChanges);
    this.lastMemoryWriteAddress = wordAddress >>> 0;
    return half;
  }

  readWord(address) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "read");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        const result = this.system.readMmio(tx.paddr, 4) | 0;
        this._perfMemReads += 1;
        this._perfBytesRead += 4;
        return result;
      }
      addr = tx.paddr;
    }
    this.assertAddressInStrictMemoryModel(addr, 4, "read");
    if (addr % 4 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("Address not aligned on word boundary: {address}", { address: toHex(addr) }),
        "read",
        addr
      );
    }
    // The word cache is sparse but complete for nonzero aligned words; a miss
    // therefore represents four zero bytes without consulting the byte map.
    const result = this.memoryWords.get(addr) ?? 0;
    this._perfMemReads += 1;
    this._perfBytesRead += 4;
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("read", addr, 4, result);
    }
    return result;
  }

  writeWordAtomic(address, value) {
    const addr = address >>> 0;
    this.assertAddressInStrictMemoryModel(addr, 4, "write");
    if (addr % 4 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("Address not aligned on word boundary: {address}", { address: toHex(addr) }),
        "write",
        addr
      );
    }
    const word = value >>> 0;
    const previousWord = this.memoryWords.get(addr);
    let zeroTextWordChanges;
    try {
      this.assertWritableAddress(addr, 4);
      zeroTextWordChanges = this.ensureMemoryWordWriteCapacity(addr, word, previousWord ?? null);
    } catch (error) {
      throw normalizeMemoryAccessError(error, "write", addr);
    }

    if (this.llReservationAddress != null) {
      const reservedAddress = this.llReservationAddress >>> 0;
      if (
        (((addr - reservedAddress) >>> 0) < 4)
        || (((reservedAddress - addr) >>> 0) < 4)
      ) {
        this.llReservationAddress = null;
      }
    }

    const prevWord = previousWord === undefined ? 0 : (previousWord >>> 0);
    if (this.activeHistoryJournal || this.activeSyscallJournal) {
      for (let index = 0; index < 4; index += 1) {
        const shift = index * 8;
        const byteAddress = (addr + index) >>> 0;
        this.recordMemoryChange(byteAddress, (word >>> shift) & 0xff, (prevWord >>> shift) & 0xff);
      }
    }
    if (prevWord !== word) {
      for (let index = 0; index < 4; index += 1) {
        const shift = index * 8;
        const nextByte = (word >>> shift) & 0xff;
        if (nextByte !== ((prevWord >>> shift) & 0xff)) {
          this.setByteRaw((addr + index) >>> 0, nextByte);
        }
      }
      // The four bytes above came from this exact aligned value, so rebuilding
      // the cache from four Map reads is redundant on every `sw`/word store.
      const cachedWord = word | 0;
      if (cachedWord === 0) this.memoryWords.delete(addr);
      else this.memoryWords.set(addr, cachedWord);
    }
    this.applyZeroTextWordChanges(zeroTextWordChanges);
    this.lastMemoryWriteAddress = addr;
    return word;
  }

  writeWord(address, value) {
    let addr = address >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      const tx = this.system.translateAddress(addr, "write");
      if (!tx.ok) throw new mipsSystem.MarsSystemException(tx.code, tx.message, tx.badVaddr, tx.refill, tx.detail);
      if (tx.isMmio && this.system.handlesMmioAddress(tx.paddr)) {
        this.system.writeMmio(tx.paddr, 4, value | 0);
        this._perfMemWrites += 1;
        this._perfBytesWritten += 4;
        return;
      }
      addr = tx.paddr;
    }
    const numeric = this.writeWordAtomic(addr, value);
    this._perfMemWrites += 1;
    this._perfBytesWritten += 4;
    this.markFramebufferDirty(addr, 4);
    this.handleBitmapMmioCommandWrite(addr, numeric);
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("write", addr, 4, numeric | 0);
    }
  }

  // Updates device-owned MMIO words (e.g. System Clock counters) while preserving
  // backstep history, without polluting program memoryAccesses or lastMemoryWriteAddress.
  writeDeviceWord(address, value) {
    const addr = address >>> 0;
    const prevLastWrite = this.lastMemoryWriteAddress;
    try {
      return this.writeWordAtomic(addr, value);
    } finally {
      this.lastMemoryWriteAddress = prevLastWrite;
    }
  }

  readDoubleWords(address) {
    const addr = address >>> 0;
    this.assertAddressInStrictMemoryModel(addr, 8, "read");
    if (addr % 8 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("address not aligned on doubleword boundary: {address}", { address: toHex(addr) }),
        "read",
        addr
      );
    }
    const lowWord = this.readWord(addr);
    const highWord = this.readWord((addr + 4) >>> 0);
    return { lowWord, highWord };
  }

  writeDoubleWords(address, lowWord, highWord) {
    const addr = address >>> 0;
    this.assertAddressInStrictMemoryModel(addr, 8, "write");
    if (addr % 8 !== 0) {
      throw new MarsMemoryAccessError(
        translateText("address not aligned on doubleword boundary: {address}", { address: toHex(addr) }),
        "write",
        addr
      );
    }
    const low = lowWord >>> 0;
    const high = highWord >>> 0;
    if (this.system?.isMemoryHookActive?.()) {
      // Translate & verify both words atomically before mutating memory
      const tx0 = this.system.translateAddress(addr, "write");
      if (!tx0.ok) throw tx0.exception;
      const tx1 = this.system.translateAddress((addr + 4) >>> 0, "write");
      if (!tx1.ok) throw tx1.exception;
      this.writeWord(addr, low | 0);
      this.writeWord((addr + 4) >>> 0, high | 0);
      return;
    }
    this.writeBytesAtomic(addr, [
      low & 0xff,
      (low >>> 8) & 0xff,
      (low >>> 16) & 0xff,
      (low >>> 24) & 0xff,
      high & 0xff,
      (high >>> 8) & 0xff,
      (high >>> 16) & 0xff,
      (high >>> 24) & 0xff
    ]);
    if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
      this.notifyMemoryObservers("write", addr, 4, low | 0);
      this.notifyMemoryObservers("write", (addr + 4) >>> 0, 4, high | 0);
    }
  }
  readNullTerminatedString(address, maxLen = RUNTIME_STRING_SCAN_HARD_LIMIT) {
    const requestedLimit = Number(maxLen);
    const scanLimit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, RUNTIME_STRING_SCAN_HARD_LIMIT)
      : RUNTIME_STRING_SCAN_HARD_LIMIT;
    const chunks = [];
    let chunk = "";
    let cursor = address >>> 0;
    for (let i = 0; i < scanLimit; i += 1) {
      const byte = this.readByte(cursor, false);
      if (byte === 0) {
        if (chunk) chunks.push(chunk);
        return chunks.join("");
      }
      chunk += String.fromCharCode(byte);
      if (chunk.length >= 8192) {
        chunks.push(chunk);
        chunk = "";
      }
      if (cursor === 0xffffffff) {
        throw new MarsSyscallLimitError(
          translateText("String at {address} is not null-terminated.", { address: toHex(address) })
        );
      }
      cursor = (cursor + 1) >>> 0;
    }
    throw new MarsSyscallLimitError(
      translateText("String at {address} exceeds the maximum supported length of {length} byte(s).", {
        address: toHex(address),
        length: scanLimit
      })
    );
  }

  writeString(address, text, includeNull = true, maxBytes = Number.MAX_SAFE_INTEGER) {
    let cursor = address >>> 0;
    let written = 0;
    for (let i = 0; i < text.length && written < maxBytes; i += 1) {
      this.setByte(cursor, text.charCodeAt(i) & 0xff);
      cursor = (cursor + 1) >>> 0;
      written += 1;
    }
    if (includeNull && written < maxBytes) {
      this.setByte(cursor, 0);
      written += 1;
    }
    return written;
  }

  parseProgramArguments(argumentLine) {
    const line = String(argumentLine ?? "").trim();
    if (!line) return [];
    const tokens = [];
    let current = "";
    let quote = "";
    let oddBackslashes = false;
    for (const ch of line) {
      const canDelimit = !oddBackslashes && (ch === '"' || ch === "'");
      oddBackslashes = ch === "\\" && !oddBackslashes;
      // Only quote grouping is special here; preserve the actual backslashes
      // as argument data rather than interpreting them as shell escapes.
      if (canDelimit && (!quote || ch === quote)) {
        quote = quote ? "" : ch;
        continue;
      }
      if (!quote && /\s/.test(ch)) {
        if (current) { tokens.push(current); current = ""; }
        continue;
      }
      current += ch;
    }
    if (current) tokens.push(current);
    return tokens;
  }

  applyProgramArguments(argumentLine) {
    const args = this.parseProgramArguments(argumentLine);
    this.lastProgramArguments = [...args];
    if (!args.length) return;

    let stackCursor = (this.memoryMap.stackPointer ?? this.memoryMap.stackBase ?? DEFAULT_MEMORY_MAP.stackPointer) >>> 0;
    const argPointers = [];

    for (let i = args.length - 1; i >= 0; i -= 1) {
      const bytes = Array.from(args[i]).map((ch) => ch.charCodeAt(0) & 0xff);
      stackCursor = (stackCursor - (bytes.length + 1)) >>> 0;
      this.assertWritableAddress(stackCursor, bytes.length + 1);
      bytes.forEach((byte, index) => this.setByte((stackCursor + index) >>> 0, byte));
      this.setByte((stackCursor + bytes.length) >>> 0, 0);
      argPointers.unshift(stackCursor >>> 0);
    }

    stackCursor &= ~0x3;
    stackCursor = (stackCursor - 4) >>> 0;
    this.writeWord(stackCursor, 0);
    for (let i = argPointers.length - 1; i >= 0; i -= 1) {
      stackCursor = (stackCursor - 4) >>> 0;
      this.writeWord(stackCursor, argPointers[i] >>> 0);
    }

    this.registers[4] = clamp32(args.length);
    this.registers[5] = clamp32(stackCursor);
    this.registers[29] = clamp32(stackCursor);
    this.forceZeroRegister();
  }
  // Devices ask for an interrupt exactly like a MARS tool sets
  // Simulator.externalInterruptingDevice: the request is latched and consumed before
  // the next instruction runs.
  requestExternalInterrupt(cause) {
    const value = Number(cause) | 0;
    if (!Number.isFinite(value) || value <= 0) return false;
    this.pendingExternalInterrupt = (
      this.pendingExternalInterrupt | value
    ) & EXTERNAL_INTERRUPT_CAUSE_MASK;
    return true;
  }

  clearExternalInterrupt() {
    this.pendingExternalInterrupt = 0;
  }

  isExternalInterruptEnabled() {
    const status = this.cop0Registers[COP0_REGISTERS.status] | 0;
    return (status & COP0_STATUS_EXCEPTION_LEVEL) === 0
      && (status & COP0_STATUS_INTERRUPT_ENABLE) !== 0;
  }

  // MARS delivers a device interrupt unconditionally and leaves the gating to the
  // device. The default Status (0x0000ff11) enables IE and every IM bit, so programs
  // written for MARS behave identically here, while a program that deliberately masks
  // an interrupt line gets the MIPS behaviour it asked for.
  canDeliverExternalInterrupt(cause = this.pendingExternalInterrupt) {
    const value = (Number(cause) | 0) & EXTERNAL_INTERRUPT_CAUSE_MASK;
    if (value <= 0 || !this.isExternalInterruptEnabled()) return false;
    const status = this.cop0Registers[COP0_REGISTERS.status] | 0;
    const pendingBits = (value << 2) & COP0_STATUS_INTERRUPT_MASK;
    if (pendingBits === 0) return true;
    return (status & pendingBits) !== 0;
  }

  deliverExternalInterrupt() {
    const value = this.pendingExternalInterrupt & EXTERNAL_INTERRUPT_CAUSE_MASK;
    this.pendingExternalInterrupt = 0;
    if (value <= 0) return null;
    this.llReservationAddress = null;
    const preserved = this.cop0Registers[COP0_REGISTERS.cause] & 0x7fffff83;
    this.setCop0Value(COP0_REGISTERS.cause, preserved | ((value << 2) >>> 0));
    this.setCop0Value(COP0_REGISTERS.epc, this.pc);
    this.setCop0Value(
      COP0_REGISTERS.status,
      this.cop0Registers[COP0_REGISTERS.status] | COP0_STATUS_EXCEPTION_LEVEL
    );

    const handlerAddress = (this.system?.isMmuActive?.()
      ? this.system.getExceptionVector(0, false, false)
      : (this.memoryMap.exceptionHandlerAddress ?? EXCEPTION_HANDLER_ADDRESS)) >>> 0;
    const message = translateText("External interrupt {cause}.", { cause: toHex(value) });
    if (this.hasInstructionAt(handlerAddress)) {
      return { nextPc: handlerAddress, message, exception: true, interrupt: true, faultGroup: "interrupt", faultDetail: "run_interrupt" };
    }
    return { halt: true, message, exception: true, interrupt: true, faultGroup: "interrupt", faultDetail: "run_interrupt" };
  }

  raiseException(cause, message, badAddress = null, detail = null) {
    this.llReservationAddress = null;
    const code = cause | 0;
    const faultGroup = EXCEPTION_GROUPS[code] ?? "other";
    const faultDetail = detail ?? EXCEPTION_DETAILS[code] ?? "run_other";
    const exceptionLevelActive = (this.cop0Registers[COP0_REGISTERS.status] & (1 << 1)) !== 0;
    const preserved = this.cop0Registers[COP0_REGISTERS.cause]
      & (exceptionLevelActive ? 0xffffff83 : 0x7fffff83);
    this.setCop0Value(COP0_REGISTERS.cause, preserved | ((code & 0x1f) << 2));
    if (Number.isFinite(badAddress)) {
      this.setCop0Value(COP0_REGISTERS.vaddr, badAddress);
    }
    if (!exceptionLevelActive) {
      this.setCop0Value(COP0_REGISTERS.epc, this.pc);
    }
    this.setCop0Value(
      COP0_REGISTERS.status,
      this.cop0Registers[COP0_REGISTERS.status] | (1 << 1)
    );

    const handlerAddress = (this.system?.isMmuActive?.()
      ? this.system.getExceptionVector(code, false, exceptionLevelActive)
      : (this.memoryMap.exceptionHandlerAddress ?? EXCEPTION_HANDLER_ADDRESS)) >>> 0;
    if (this.hasInstructionAt(handlerAddress)) {
      return {
        nextPc: handlerAddress,
        message: message ?? translateText("exception {code}", { code }),
        exception: true,
        faultGroup,
        faultDetail,
        exceptionContextCaptured: !exceptionLevelActive
      };
    }

    return {
      halt: true,
      message: message ?? translateText("exception {code}", { code }),
      exception: true,
      faultGroup,
      faultDetail,
      exceptionContextCaptured: !exceptionLevelActive
    };
  }

  raiseSystemException(err) {
    this.llReservationAddress = null;
    const code = (err?.exceptionCode ?? err?.code ?? EXCEPTION_CODES.RESERVED) | 0;
    const badAddress = Number.isFinite(err?.badAddress) ? (err.badAddress >>> 0)
      : (Number.isFinite(err?.badVaddr) ? (err.badVaddr >>> 0) : null);
    const refill = err?.refill === true;
    const faultGroup = EXCEPTION_GROUPS[code] ?? "other";
    const faultDetail = err?.detail ?? EXCEPTION_DETAILS[code] ?? "run_other";
    const exceptionLevelActive = (this.cop0Registers[COP0_REGISTERS.status] & (1 << 1)) !== 0;
    const preserved = this.cop0Registers[COP0_REGISTERS.cause]
      & (exceptionLevelActive ? 0xffffff83 : 0x7fffff83);
    this.setCop0Value(COP0_REGISTERS.cause, preserved | ((code & 0x1f) << 2));
    if (badAddress !== null) {
      if (
        code === EXCEPTION_CODES.TLB_MOD
        || code === EXCEPTION_CODES.TLB_LOAD
        || code === EXCEPTION_CODES.TLB_STORE
      ) {
        this.system?.updateTlbExceptionRegs?.(badAddress);
      } else {
        this.setCop0Value(COP0_REGISTERS.vaddr, badAddress | 0);
      }
    }
    if (!exceptionLevelActive) {
      this.setCop0Value(COP0_REGISTERS.epc, this.pc);
    }
    this.setCop0Value(
      COP0_REGISTERS.status,
      this.cop0Registers[COP0_REGISTERS.status] | (1 << 1)
    );
    const handlerAddress = this.system?.getExceptionVector
      ? this.system.getExceptionVector(code, refill, exceptionLevelActive)
      : ((this.memoryMap.exceptionHandlerAddress ?? EXCEPTION_HANDLER_ADDRESS) >>> 0);
    if (this.hasInstructionAt(handlerAddress)) {
      return {
        nextPc: handlerAddress,
        message: err?.message ?? translateText("exception {code}", { code }),
        exception: true,
        faultGroup,
        faultDetail,
        exceptionContextCaptured: !exceptionLevelActive
      };
    }
    return {
      halt: true,
      message: err?.message ?? translateText("exception {code}", { code }),
      exception: true,
      faultGroup,
      faultDetail,
      exceptionContextCaptured: !exceptionLevelActive
    };
  }

  attachSystemUart(hooks) {
    this._systemUartHooks = hooks && typeof hooks === "object" ? hooks : null;
    this.system?.attachUart?.(this._systemUartHooks);
  }

  injectSystemUartRx(data) {
    this.system?.injectUartRx?.(data);
  }

  readSystemUartTx() {
    return this.system?.readUartTx?.() ?? new Uint8Array(0);
  }

  injectSystemMouseEvent(event) {
    this.system?.injectMouseEvent?.(event);
  }

  attachBlockDiskImage(bytes, options = {}) {
    this.system?.attachDiskImage?.(bytes, options);
  }

  exportBlockDiskImage() {
    return this.system?.exportDiskImage?.() ?? new Uint8Array(0);
  }

  getSystemStateSummary() {
    return this.system?.getSummary?.() ?? null;
  }

  loadElf(rawBytes, options = {}) {
    const bytes = rawBytes instanceof Uint8Array
      ? rawBytes
      : (rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : Uint8Array.from(rawBytes || []));
    if (bytes.length < 52 || bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46) {
      return { ok: false, errors: [{ message: "Invalid ELF32 header magic." }] };
    }
    if (bytes[4] !== 1 || bytes[5] !== 1) {
      return { ok: false, errors: [{ message: "Only ELF32 little-endian binaries are supported." }] };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eType = view.getUint16(16, true);
    const eMachine = view.getUint16(18, true);
    if (eType !== 2) {
      return { ok: false, errors: [{ message: `ELF e_type=${eType} is not executable (expected ET_EXEC=2).` }] };
    }
    if (eMachine !== 8) {
      return { ok: false, errors: [{ message: `ELF e_machine=${eMachine} is not MIPS (expected EM_MIPS=8).` }] };
    }
    const eEntry = view.getUint32(24, true);
    const ePhoff = view.getUint32(28, true);
    const eShoff = view.getUint32(32, true);
    const ePhentsize = view.getUint16(42, true);
    const ePhnum = view.getUint16(44, true);
    const eShentsize = view.getUint16(46, true);
    const eShnum = view.getUint16(48, true);

    if (ePhnum > 0 && ePhentsize < 32) {
      return { ok: false, errors: [{ message: `Invalid ELF32 program header entry size: ${ePhentsize}.` }] };
    }
    if (eShnum > 0 && eShentsize < 40) {
      return { ok: false, errors: [{ message: `Invalid ELF32 section header entry size: ${eShentsize}.` }] };
    }
    const maxBssBytes = Math.min(this.getMaxMemoryBytes(), 64 * 1024 * 1024);
    const parsedSegments = [];
    for (let i = 0; i < ePhnum; i += 1) {
      const off = ePhoff + i * ePhentsize;
      if (off < 0 || off + 32 > bytes.length) {
        return { ok: false, errors: [{ message: `Truncated ELF32 program header #${i}.` }] };
      }
      const pType = view.getUint32(off, true);
      if (pType !== 1) continue; // PT_LOAD
      const pOffset = view.getUint32(off + 4, true);
      const pVaddr = view.getUint32(off + 8, true);
      const pFilesz = view.getUint32(off + 16, true);
      const pMemsz = view.getUint32(off + 20, true);
      const pFlags = view.getUint32(off + 24, true);
      if (pFilesz > pMemsz) {
        return { ok: false, errors: [{ message: `ELF32 segment #${i} has p_filesz > p_memsz.` }] };
      }
      if (pOffset + pFilesz > bytes.length) {
        return { ok: false, errors: [{ message: `ELF32 segment #${i} extends past end of file.` }] };
      }
      if (pMemsz > 0 && (pVaddr + pMemsz) > 0x1_0000_0000) {
        return { ok: false, errors: [{ message: `ELF32 segment #${i} wraps 32-bit address space.` }] };
      }
      if ((pMemsz - pFilesz) > maxBssBytes) {
        return { ok: false, errors: [{ message: `ELF32 segment #${i} BSS exceeds memory limit.` }] };
      }
      parsedSegments.push({ pOffset, pVaddr, pFilesz, pMemsz, pFlags });
    }

    this.reset();
    const textRows = [];
    const segments = [];
    const labels = new Map();

    for (const seg of parsedSegments) {
      const { pOffset, pVaddr, pFilesz, pMemsz, pFlags } = seg;
      if (pFilesz > 0) {
        const segBytes = bytes.subarray(pOffset, pOffset + pFilesz);
        this.writeAssemblyBytesAtomic(pVaddr, segBytes);
      }
      // BSS (pMemsz > pFilesz) relies on sparse zero-initialized memory.
      const isExec = (pFlags & 1) !== 0;
      if (isExec) {
        for (let pos = 0; pos + 4 <= pFilesz; pos += 4) {
          const addr = (pVaddr + pos) >>> 0;
          const bOff = pOffset + pos;
          const word = (bytes[bOff] | (bytes[bOff + 1] << 8) | (bytes[bOff + 2] << 16) | (bytes[bOff + 3] << 24)) >>> 0;
          const decoded = decodeInstructionWordToStatement(word, addr) || "nop";
          const codeHex = toHex(word);
          textRows.push({
            index: textRows.length,
            address: addr,
            addressHex: toHex(addr),
            line: textRows.length + 1,
            source: decoded,
            basic: decoded,
            code: codeHex,
            machineCodeHex: codeHex
          });
        }
      }
      segments.push({ vaddr: pVaddr, filesz: pFilesz, memsz: pMemsz, flags: pFlags });
    }

    // Load symbol table (.symtab + .strtab) if present
    if (eShoff > 0 && eShnum > 0) {
      const shdrs = [];
      for (let i = 0; i < eShnum; i += 1) {
        const off = eShoff + i * eShentsize;
        if (off + 40 > bytes.length) break;
        shdrs.push({
          type: view.getUint32(off + 4, true),
          offset: view.getUint32(off + 16, true),
          size: view.getUint32(off + 20, true),
          link: view.getUint32(off + 24, true)
        });
      }
      const symtab = shdrs.find((s) => s.type === 2);
      if (symtab && shdrs[symtab.link]) {
        const strtab = shdrs[symtab.link];
        const count = Math.floor(symtab.size / 16);
        for (let i = 1; i < count; i += 1) {
          const off = symtab.offset + i * 16;
          if (off + 16 > bytes.length) break;
          const nameOff = view.getUint32(off, true);
          const value = view.getUint32(off + 4, true);
          let end = strtab.offset + nameOff;
          let name = "";
          while (end < bytes.length && end < strtab.offset + strtab.size && bytes[end] !== 0) {
            name += String.fromCharCode(bytes[end]);
            end += 1;
          }
          if (name) labels.set(name, value >>> 0);
        }
      }
    }

    this.program.source = String(options.sourceName || "kernel.elf");
    this.program.textRows = textRows;
    this.program.textRowByAddress = new Map(textRows.map((row) => [row.address >>> 0, row]));
    this.program.physicalTextRowByAddress = this.system?.isMmuActive?.()
      ? new Map(textRows.map((row) => [
          ((row.address >>> 0) >= 0x80000000 && (row.address >>> 0) < 0xc0000000)
            ? ((row.address & 0x1fffffff) >>> 0)
            : (row.address >>> 0),
          row
        ]))
      : null;
    this.program.labels = labels;
    this.program.sortedLabels = [...labels.entries()]
      .map(([label, address]) => ({ label, address, addressHex: toHex(address) }))
      .sort((a, b) => a.address - b.address);
    this.program.warnings = [];
    this.program.errors = [];
    this.compiledText = null;
    this.systemCompiled = this.system?.isAnyActive?.() ? buildSystemCompiledTable(textRows) : null;
    this.pc = eEntry >>> 0;
    this.assembled = true;
    this.halted = false;
    return {
      ok: true,
      entryPoint: this.pc,
      segments,
      symbolCount: labels.size,
      instructionCount: textRows.length
    };
  }

  parseFpuCondition(tokens, index) {
    if (tokens.length > index + 2) {
      const cc = this.resolveValue(tokens[index]);
      if (Number.isFinite(cc)) return (cc | 0) & 0x7;
    }
    return 0;
  }

  resolveMemoryAddress(token, baseRegisterValue = 0) {
    const parsed = extractOffsetAndBase(token);
    if (parsed) {
      const base = this.resolveRegister(parsed.base);
      if (base === null) return null;
      return (((this.registers[base] | 0) + parsed.offset) >>> 0);
    }

    const clean = stripToken(token);
    const absolute = this.resolveValue(clean);
    if (Number.isFinite(absolute)) return absolute >>> 0;
    if (Number.isFinite(baseRegisterValue)) return (baseRegisterValue >>> 0);
    return null;
  }

  resolvePreparedMemoryAddress(token, preparedInstruction = null) {
    if (!preparedInstruction || typeof preparedInstruction !== "object") {
      return this.resolveMemoryAddress(token);
    }
    if (preparedInstruction.memoryAddressOperandResolved !== true) {
      preparedInstruction.memoryAddressOperand = this.resolveExecutionMemoryOperand(token);
      preparedInstruction.memoryAddressOperandResolved = true;
    }
    const operand = preparedInstruction.memoryAddressOperand;
    if (!operand) return null;
    if (operand.base < 0) return operand.absolute == null ? null : (operand.absolute >>> 0);
    return (((this.registers[operand.base] | 0) + operand.offset) >>> 0);
  }

  parseFloatingArgs(tokens, precision) {
    if (tokens.length < 4) return null;
    return {
      fd: this.resolveFloatRegister(tokens[1]),
      fs: this.resolveFloatRegister(tokens[2]),
      ft: this.resolveFloatRegister(tokens[3])
    };
  }

  parseRoundingMode(opcode) {
    if (opcode.startsWith("round.")) return "round";
    if (opcode.startsWith("ceil.")) return "ceil";
    if (opcode.startsWith("floor.")) return "floor";
    if (opcode.startsWith("trunc.")) return "trunc";
    return null;
  }

  parseMacroHeader(statement) {
    return parseMacroInvocation(statement.replace(/^\.macro\b/i, ""));
  }

  parseMacroInvocationArguments(statement, name) {
    const parsed = parseMacroInvocation(statement);
    if (!parsed || parsed.name !== name) return [];
    return parsed.args;
  }

  applyEqv(statement, eqvMap, maximumLength = Number.MAX_SAFE_INTEGER) {
    return replaceIdentifiersOutsideLiterals(statement, (identifier) => (
      eqvMap.has(identifier) ? eqvMap.get(identifier) : identifier
    ), maximumLength);
  }

  expandPseudoFromReference(statement, firstPass = false, allowExtendedAssembler = this.settings.extendedAssembler) {
    if (!allowExtendedAssembler) return null;

    const sourceTokens = tokenizePseudoSourceStatement(statement);
    if (!sourceTokens.length) return null;

    const referenceIndex = getReferencePseudoOpsIndex();
    if (!(referenceIndex instanceof Map)) return null;

    const op = String(sourceTokens[0]).toLowerCase();
    const candidates = referenceIndex.get(op);
    if (!Array.isArray(candidates) || !candidates.length) return null;

    for (const entry of candidates) {
      const patternTokens = Array.isArray(entry?.sourceTokens) ? entry.sourceTokens : [];
      if (patternTokens.length !== sourceTokens.length) continue;

      let matched = true;
      for (let i = 0; i < patternTokens.length; i += 1) {
        if (!matchPseudoPatternToken(this, patternTokens[i], sourceTokens[i], firstPass)) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;

      const expanded = expandPseudoFromReferenceEntry(this, entry, sourceTokens, firstPass);
      if (Array.isArray(expanded) && expanded.length) return expanded;
    }

    return null;
  }

  expandPseudo(statement, firstPass = false, setOptions = null) {
    const tokens = tokenizeStatement(statement);
    if (!tokens.length) return [];

    const op = tokens[0].toLowerCase();
    const args = tokens.slice(1);

    const asImmediate = (token) => {
      const direct = parseImmediate(token);
      if (Number.isFinite(direct)) return direct;
      if (firstPass) return 0;
      const resolved = this.resolveValue(token);
      return Number.isFinite(resolved) ? resolved : 0;
    };

    const high16Carry = (value) => ((value >>> 16) + ((value & 0x8000) ? 1 : 0)) & 0xffff;
    const high16Logical = (value) => (value >>> 16) & 0xffff;
    const low16 = (value) => value & 0xffff;

    const isImmediateToken = (token) => {
      if (Number.isFinite(parseImmediate(token))) return true;
      if (firstPass) return false;
      return Number.isFinite(this.resolveValue(token));
    };

    const fitsSigned16 = (value) => value >= -32768 && value <= 32767;
    const fitsUnsigned16 = (value) => value >= 0 && value <= 65535;

    const loadToAt = (token, preferUnsignedOri = true) => {
      const direct = parseImmediate(token);
      if (!Number.isFinite(direct)) {
        const asUnsigned = asImmediate(token) >>> 0;
        return [`lui $at, ${high16Logical(asUnsigned)}`, `ori $at, $at, ${low16(asUnsigned)}`];
      }
      if (fitsSigned16(direct)) return [`addiu $at, $zero, ${direct}`];
      if (preferUnsignedOri && fitsUnsigned16(direct)) return [`ori $at, $zero, ${direct}`];
      const asUnsigned = direct >>> 0;
      return [`lui $at, ${high16Logical(asUnsigned)}`, `ori $at, $at, ${low16(asUnsigned)}`];
    };
    const delaySlotNop = this.settings.delayedBranching ? ["nop"] : [];
    const branchOffset = this.settings.delayedBranching ? 2 : 1;

    const nextIntegerRegister = (token) => {
      const index = this.resolveRegister(token);
      if (index === null || index < 0 || index > 31) return token;
      return `$${(index + 1) & 31}`;
    };

    const nextFloatRegister = (token) => {
      const index = this.resolveFloatRegister(token);
      if (index === null || index < 0 || index >= 31) return token;
      return `$f${index + 1}`;
    };

    const addToAddressToken = (token, delta) => {
      const clean = String(token).trim().replace(/\s+/g, "");
      const match = /^(.*)\((\$?[\w\d]+)\)$/.exec(clean);
      if (!match) {
        if (delta === 0) return token;
        return `${token}${delta >= 0 ? "+" : ""}${delta}`;
      }

      const prefix = match[1] || "0";
      const base = match[2];
      const numeric = parseImmediate(prefix);
      if (Number.isFinite(numeric)) {
        return `${numeric + delta}(${base})`;
      }
      if (delta === 0) return `${prefix}(${base})`;
      return `${prefix}${delta >= 0 ? "+" : ""}${delta}(${base})`;
    };

    const allowExtendedAssembler = this.settings.extendedAssembler && (setOptions?.macro !== false);
    if (!allowExtendedAssembler) return [statement];

    if (!MANUAL_PSEUDO_EXPANSION_OPS.has(op)) {
      const referenceExpanded = this.expandPseudoFromReference(statement, firstPass, allowExtendedAssembler);
      if (Array.isArray(referenceExpanded) && referenceExpanded.length) return referenceExpanded;
    }

    switch (op) {
      case "nop":
        return ["sll $zero, $zero, 0"];
      case "move":
        // Operand order follows the MARS template `addu RG1, $0, RG2`, so the
        // encoded word matches MARS 4.5 byte for byte. `addu rd, rs, $zero`
        // computes the same value but assembles to a different instruction,
        // which the differential suite reports as a conformance difference.
        return args.length >= 2 ? [`addu ${args[0]}, $zero, ${args[1]}`] : [statement];
      case "not":
        return args.length >= 2 ? [`nor ${args[0]}, ${args[1]}, $zero`] : [statement];
      case "abs":
        return args.length >= 2
          ? [`sra $at, ${args[1]}, 31`, `xor ${args[0]}, $at, ${args[1]}`, `subu ${args[0]}, ${args[0]}, $at`]
          : [statement];
      case "neg":
        return args.length >= 2 ? [`sub ${args[0]}, $zero, ${args[1]}`] : [statement];
      case "negu":
        return args.length >= 2 ? [`subu ${args[0]}, $zero, ${args[1]}`] : [statement];

      case "li": {
        if (args.length < 2) return [statement];
        const direct = parseImmediate(args[1]);
        if (!Number.isFinite(direct)) {
          const asUnsigned = asImmediate(args[1]) >>> 0;
          return [`lui ${args[0]}, ${high16Logical(asUnsigned)}`, `ori ${args[0]}, ${args[0]}, ${low16(asUnsigned)}`];
        }
        if (fitsSigned16(direct)) return [`addiu ${args[0]}, $zero, ${direct}`];
        if (fitsUnsigned16(direct)) return [`ori ${args[0]}, $zero, ${direct}`];
        const asUnsigned = direct >>> 0;
        return [`lui ${args[0]}, ${high16Logical(asUnsigned)}`, `ori ${args[0]}, ${args[0]}, ${low16(asUnsigned)}`];
      }

      case "la": {
        if (args.length !== 2) return [statement];
        const destination = args[0];
        const addressToken = String(args[1]).trim();
        const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(addressToken.replace(/\s+/g, ""));

        if (memMatch) {
          const offsetToken = (memMatch[1] && memMatch[1].length > 0) ? memMatch[1] : "0";
          const baseToken = memMatch[2];
          const offsetImmediate = parseImmediate(offsetToken);
          if (!Number.isFinite(offsetImmediate)) {
            const offsetUnsigned = asImmediate(offsetToken) >>> 0;
            return [
              `lui $at, ${high16Logical(offsetUnsigned)}`,
              `ori $at, $at, ${low16(offsetUnsigned)}`,
              `addu ${destination}, ${baseToken}, $at`
            ];
          }
          if (fitsSigned16(offsetImmediate)) return [`addiu ${destination}, ${baseToken}, ${offsetImmediate}`];
          if (fitsUnsigned16(offsetImmediate)) {
            return [`ori $at, $zero, ${offsetImmediate >>> 0}`, `addu ${destination}, ${baseToken}, $at`];
          }
          const offsetUnsigned = offsetImmediate >>> 0;
          return [
            `lui $at, ${high16Logical(offsetUnsigned)}`,
            `ori $at, $at, ${low16(offsetUnsigned)}`,
            `addu ${destination}, ${baseToken}, $at`
          ];
        }

        const directImmediate = parseImmediate(addressToken);
        if (!Number.isFinite(directImmediate)) {
          const resolvedValue = firstPass ? 0 : this.resolveValue(addressToken);
          const asUnsigned = (Number.isFinite(resolvedValue) ? resolvedValue : 0) >>> 0;
          return [
            `lui $at, ${high16Logical(asUnsigned)}`,
            `ori ${destination}, $at, ${low16(asUnsigned)}`
          ];
        }
        const value = directImmediate;
        if (fitsSigned16(value)) return [`addiu ${destination}, $zero, ${value}`];
        if (fitsUnsigned16(value)) return [`ori ${destination}, $zero, ${value >>> 0}`];
        const asUnsigned = value >>> 0;
        return [
          `lui $at, ${high16Logical(asUnsigned)}`,
          `ori ${destination}, $at, ${low16(asUnsigned)}`
        ];
      }

      case "add":
      case "addu":
      case "sub":
      case "subu": {
        if (args.length >= 3 && isImmediateToken(args[2])) {
          const rt = args[0];
          const rs = args[1];
          const imm = args[2];
          if ((op === "add" || op === "addu") && fitsSigned16(asImmediate(imm))) {
            const instruction = op === "add" ? "addi" : "addiu";
            return [`${instruction} ${rt}, ${rs}, ${asImmediate(imm)}`];
          }
          return [...loadToAt(imm), `${op} ${rt}, ${rs}, $at`];
        }
        return [statement];
      }

      case "subi":
      case "subiu": {
        if (args.length < 3) return [statement];
        const instruction = op === "subi" ? "sub" : "subu";
        return [...loadToAt(args[2]), `${instruction} ${args[0]}, ${args[1]}, $at`];
      }

      case "addi":
      case "addiu":
      case "andi":
      case "ori":
      case "xori": {
        if (args.length >= 3) {
          const rt = args[0];
          const rs = args[1];
          const direct = parseImmediate(args[2]);
          if (Number.isFinite(direct)) {
            if ((op === "addi" || op === "addiu") && fitsSigned16(direct)) return [statement];
            if ((op === "andi" || op === "ori" || op === "xori") && fitsUnsigned16(direct)) return [statement];
            const logicalOp = op === "andi" ? "and" : (op === "ori" ? "or" : (op === "xori" ? "xor" : (op === "addi" ? "add" : "addu")));
            return [...loadToAt(args[2]), `${logicalOp} ${rt}, ${rs}, $at`];
          }
          if (this.resolveRegister(args[2]) === null) {
            const logicalOp = op === "andi" ? "and" : (op === "ori" ? "or" : (op === "xori" ? "xor" : (op === "addi" ? "add" : "addu")));
            return [...loadToAt(args[2]), `${logicalOp} ${rt}, ${rs}, $at`];
          }
        }
        return [statement];
      }

      case "and":
      case "or":
      case "xor": {
        const immediate = args.length === 2 ? args[1] : args[2];
        if (args.length < 2 || !isImmediateToken(immediate)) return [statement];
        const source = args.length === 2 ? args[0] : args[1];
        const value = asImmediate(immediate);
        if (fitsUnsigned16(value)) return [`${op}i ${args[0]}, ${source}, ${value >>> 0}`];
        return [...loadToAt(immediate), `${op} ${args[0]}, ${source}, $at`];
      }

      case "b":
        return args.length >= 1 ? [`bgez $zero, ${args[0]}`] : [statement];
      case "beqz":
        return args.length >= 2 ? [`beq ${args[0]}, $zero, ${args[1]}`] : [statement];
      case "bnez":
        return args.length >= 2 ? [`bne ${args[0]}, $zero, ${args[1]}`] : [statement];

      case "beq":
      case "bne": {
        if (args.length >= 3 && isImmediateToken(args[1])) {
          return [...loadToAt(args[1]), `${op} $at, ${args[0]}, ${args[2]}`];
        }
        return [statement];
      }

      case "blt":
      case "bltu":
      case "bgt":
      case "bgtu":
      case "ble":
      case "bleu":
      case "bge":
      case "bgeu": {
        if (args.length < 3) return [statement];
        const label = args[2];
        const unsigned = op.endsWith("u");
        const sltOp = unsigned ? "sltu" : "slt";
        const left = args[0];
        const right = args[1];
        const rightIsImmediate = isImmediateToken(right);
        const loadRight = rightIsImmediate ? loadToAt(right, unsigned) : [];
        const rightOperand = rightIsImmediate ? "$at" : right;

        if (op.startsWith("blt")) {
          return [...loadRight, `${sltOp} $at, ${left}, ${rightOperand}`, `bne $at, $zero, ${label}`];
        }
        if (op.startsWith("bgt")) {
          return [...loadRight, `${sltOp} $at, ${rightOperand}, ${left}`, `bne $at, $zero, ${label}`];
        }
        if (op.startsWith("ble")) {
          return [...loadRight, `${sltOp} $at, ${rightOperand}, ${left}`, `beq $at, $zero, ${label}`];
        }
        return [...loadRight, `${sltOp} $at, ${left}, ${rightOperand}`, `beq $at, $zero, ${label}`];
      }

      case "div":
      case "divu":
      case "rem":
      case "remu": {
        if (args.length < 3) return [statement];
        const divide = op.endsWith("u") ? "divu" : "div";
        const result = op.startsWith("rem") ? "mfhi" : "mflo";
        if (isImmediateToken(args[2])) {
          return [...loadToAt(args[2]), `${divide} ${args[1]}, $at`, `${result} ${args[0]}`];
        }
        return [
          `bne ${args[2]}, $zero, ${branchOffset}`,
          ...delaySlotNop,
          "break",
          `${divide} ${args[1]}, ${args[2]}`,
          `${result} ${args[0]}`
        ];
      }
      case "seq":
      case "sne":
      case "sgt":
      case "sgtu":
      case "sge":
      case "sgeu":
      case "sle":
      case "sleu": {
        if (args.length < 3) return [statement];
        const dst = args[0];
        const left = args[1];
        const right = args[2];
        const unsigned = op.endsWith("u");
        const sltOp = unsigned ? "sltu" : "slt";
        const rightIsImmediate = isImmediateToken(right);
        const setup = rightIsImmediate ? loadToAt(right, unsigned) : [];
        const rightOperand = rightIsImmediate ? "$at" : right;

        if (op.startsWith("seq")) {
          return [...setup, `subu ${dst}, ${left}, ${rightOperand}`, `ori $at, $zero, 1`, `sltu ${dst}, ${dst}, $at`];
        }
        if (op.startsWith("sne")) {
          return [...setup, `subu ${dst}, ${left}, ${rightOperand}`, `sltu ${dst}, $zero, ${dst}`];
        }
        if (op.startsWith("sgt")) {
          return [...setup, `${sltOp} ${dst}, ${rightOperand}, ${left}`];
        }
        if (op.startsWith("sge")) {
          return [...setup, `${sltOp} ${dst}, ${left}, ${rightOperand}`, `ori $at, $zero, 1`, `subu ${dst}, $at, ${dst}`];
        }
        if (op.startsWith("sle")) {
          return [...setup, `${sltOp} ${dst}, ${rightOperand}, ${left}`, `ori $at, $zero, 1`, `subu ${dst}, $at, ${dst}`];
        }
        return [statement];
      }

      case "rol":
      case "ror": {
        if (args.length < 3) return [statement];
        const dst = args[0];
        const src = args[1];
        const amountToken = args[2];
        if (isImmediateToken(amountToken)) {
          const amount = asImmediate(amountToken) & 0x1f;
          const inverse = (32 - amount) & 0x1f;
          if (op === "rol") {
            return [`srl $at, ${src}, ${inverse}`, `sll ${dst}, ${src}, ${amount}`, `or ${dst}, ${dst}, $at`];
          }
          return [`sll $at, ${src}, ${inverse}`, `srl ${dst}, ${src}, ${amount}`, `or ${dst}, ${dst}, $at`];
        }
        if (op === "rol") {
          return [`subu $at, $zero, ${amountToken}`, `srlv $at, ${src}, $at`, `sllv ${dst}, ${src}, ${amountToken}`, `or ${dst}, ${dst}, $at`];
        }
        return [`subu $at, $zero, ${amountToken}`, `sllv $at, ${src}, $at`, `srlv ${dst}, ${src}, ${amountToken}`, `or ${dst}, ${dst}, $at`];
      }

      case "mul": {
        if (args.length < 3) return [statement];
        if (isImmediateToken(args[2])) {
          return [...loadToAt(args[2]), `mul ${args[0]}, ${args[1]}, $at`];
        }
        return [statement];
      }
      case "mulu":
      case "mulo":
      case "mulou": {
        if (args.length < 3) return [statement];
        const [dst, left, right] = args;
        const immediate = isImmediateToken(right);
        const setup = immediate ? loadToAt(right) : [];
        const operand = immediate ? "$at" : right;
        const result = `mflo ${dst}`;
        if (op === "mulu") return [...setup, `multu ${left}, ${operand}`, result];
        if (op === "mulou") {
          return [
            ...setup, `multu ${left}, ${operand}`, "mfhi $at",
            `beq $at, $zero, ${branchOffset}`, ...delaySlotNop, "break", result
          ];
        }
        return [
          ...setup, `mult ${left}, ${operand}`, "mfhi $at", result,
          `sra ${dst}, ${dst}, 31`, `beq $at, ${dst}, ${branchOffset}`,
          ...delaySlotNop, "break", result
        ];
      }

      case "mfc1.d":
        return args.length >= 2
          ? [`mfc1 ${args[0]}, ${args[1]}`, `mfc1 ${nextIntegerRegister(args[0])}, ${nextFloatRegister(args[1])}`]
          : [statement];
      case "mtc1.d":
        return args.length >= 2
          ? [`mtc1 ${args[0]}, ${args[1]}`, `mtc1 ${nextIntegerRegister(args[0])}, ${nextFloatRegister(args[1])}`]
          : [statement];

      case "l.s":
      case "s.s":
      case "l.d":
      case "s.d":
      case "lb":
      case "lbu":
      case "lh":
      case "lhu":
      case "lw":
      case "ll":
      case "lwc1":
      case "ldc1":
      case "sb":
      case "sh":
      case "sw":
      case "sc":
      case "swc1":
      case "sdc1":
      case "lwl":
      case "lwr":
      case "swl":
      case "swr": {
        if (args.length !== 2) return [statement];
        const memOp = op === "l.s" ? "lwc1"
          : (op === "s.s" ? "swc1"
            : (op === "l.d" ? "ldc1"
              : (op === "s.d" ? "sdc1" : op)));
        const target = args[0];
        const memoryToken = String(args[1]).trim();
        const compactMemoryToken = memoryToken.replace(/\s+/g, "");
        const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(compactMemoryToken);
        const hasParenSyntax = compactMemoryToken.includes("(") || compactMemoryToken.includes(")");

        if (memMatch) {
          const offsetToken = (memMatch[1] && memMatch[1].length > 0) ? memMatch[1] : "0";
          const baseToken = memMatch[2];
          if (this.resolveRegister(baseToken) === null) return [statement];
          const offsetImmediate = parseImmediate(offsetToken);
          if (Number.isFinite(offsetImmediate) && fitsSigned16(offsetImmediate)) {
            return memOp === op ? [statement] : [`${memOp} ${target}, ${offsetImmediate}(${baseToken})`];
          }
          return [
            ...loadToAt(offsetToken, false),
            `addu $at, $at, ${baseToken}`,
            `${memOp} ${target}, 0($at)`
          ];
        }

        if (hasParenSyntax) return [statement];

        const absolute = parseImmediate(memoryToken);
        if (Number.isFinite(absolute)) {
          if (fitsSigned16(absolute)) {
            return [`${memOp} ${target}, ${absolute}($zero)`];
          }
          const absoluteUnsigned = absolute >>> 0;
          const absoluteLow16Signed = signExtend16(absoluteUnsigned & 0xffff);
          return [
            `lui $at, ${high16Carry(absoluteUnsigned)}`,
            `${memOp} ${target}, ${absoluteLow16Signed}($at)`
          ];
        }

        if (firstPass) {
          return [
            "lui $at, 0",
            `${memOp} ${target}, 0($at)`
          ];
        }

        const absoluteValue = this.resolveValue(memoryToken);
        if (!Number.isFinite(absoluteValue)) {
          return [
            "lui $at, 0",
            `${memOp} ${target}, 0($at)`
          ];
        }

        const absoluteUnsigned = absoluteValue >>> 0;
        const absoluteLow16Signed = signExtend16(absoluteUnsigned & 0xffff);
        return [
          `lui $at, ${high16Carry(absoluteUnsigned)}`,
          `${memOp} ${target}, ${absoluteLow16Signed}($at)`
        ];
      }
      case "ld":
      case "sd":
      case "ulw":
      case "usw":
      case "ulh":
      case "ulhu":
      case "ush": {
        if (args.length !== 2) return [statement];
        const target = args[0];
        const span = (op === "ld" || op === "sd") ? 4 : ((op === "ulw" || op === "usw") ? 3 : 1);
        const memoryToken = String(args[1]).trim();
        const compactMemoryToken = memoryToken.replace(/\s+/g, "");
        const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(compactMemoryToken);
        const hasParenSyntax = compactMemoryToken.includes("(") || compactMemoryToken.includes(")");
        let base = "$at";
        let offset = 0;
        let setup = null;

        if (memMatch) {
          const offsetToken = (memMatch[1] && memMatch[1].length > 0) ? memMatch[1] : "0";
          const baseToken = memMatch[2];
          if (this.resolveRegister(baseToken) === null) return [statement];
          const offsetImmediate = parseImmediate(offsetToken);
          if (Number.isFinite(offsetImmediate) && fitsSigned16(offsetImmediate) && fitsSigned16(offsetImmediate + span)) {
            base = baseToken;
            offset = offsetImmediate;
          } else {
            setup = [...loadToAt(offsetToken, false), `addu $at, $at, ${baseToken}`];
          }
        } else if (hasParenSyntax) {
          return [statement];
        } else {
          const absolute = parseImmediate(memoryToken);
          if (Number.isFinite(absolute) && fitsSigned16(absolute) && fitsSigned16(absolute + span)) {
            base = "$zero";
            offset = absolute;
          } else {
            const addrUnsigned = Number.isFinite(absolute)
              ? (absolute >>> 0)
              : (firstPass ? 0 : (asImmediate(memoryToken) >>> 0));
            setup = [`lui $at, ${high16Logical(addrUnsigned)}`, `ori $at, $at, ${low16(addrUnsigned)}`];
          }
        }

        if (op === "ld") {
          const targetReg = this.resolveRegister(target);
          const baseReg = !setup ? this.resolveRegister(base) : null;
          if (!setup && targetReg !== null && targetReg !== 0 && targetReg === baseReg) {
            const addrSetup = offset === 0
              ? [`addu $at, $zero, ${base}`]
              : [`addiu $at, $zero, ${offset}`, `addu $at, $at, ${base}`];
            return [...addrSetup, `lw ${target}, 0($at)`, `lw ${nextIntegerRegister(target)}, 4($at)`];
          }
          return [...(setup || []), `lw ${target}, ${offset}(${base})`, `lw ${nextIntegerRegister(target)}, ${offset + 4}(${base})`];
        }
        if (op === "sd") {
          return [...(setup || []), `sw ${target}, ${offset}(${base})`, `sw ${nextIntegerRegister(target)}, ${offset + 4}(${base})`];
        }
        if (op === "ulw") {
          const targetReg = this.resolveRegister(target);
          const baseReg = !setup ? this.resolveRegister(base) : null;
          if (!setup && targetReg !== null && targetReg !== 0 && targetReg === baseReg) {
            const addrSetup = offset === 0
              ? [`addu $at, $zero, ${base}`]
              : [`addiu $at, $zero, ${offset}`, `addu $at, $at, ${base}`];
            return [...addrSetup, `lwl ${target}, 3($at)`, `lwr ${target}, 0($at)`];
          }
          return [...(setup || []), `lwl ${target}, ${offset + 3}(${base})`, `lwr ${target}, ${offset}(${base})`];
        }
        if (op === "usw") {
          return [...(setup || []), `swl ${target}, ${offset + 3}(${base})`, `swr ${target}, ${offset}(${base})`];
        }
        if (op === "ulh" || op === "ulhu") {
          const hiLoad = op === "ulh" ? "lb" : "lbu";
          if (!setup) {
            return [`${hiLoad} $at, ${offset + 1}(${base})`, `lbu ${target}, ${offset}(${base})`, "sll $at, $at, 8", `or ${target}, ${target}, $at`];
          }
          return [...setup, `lbu ${target}, 0($at)`, `${hiLoad} $at, 1($at)`, "sll $at, $at, 8", `or ${target}, ${target}, $at`];
        }
        if (!setup) {
          return [`sb ${target}, ${offset}(${base})`, `srl $at, ${target}, 8`, `sb $at, ${offset + 1}(${base})`];
        }
        if (this.resolveRegister(target) === 0) {
          return [...setup, "sb $zero, 0($at)", "sb $zero, 1($at)"];
        }
        if (memMatch) {
          const offsetToken = (memMatch[1] && memMatch[1].length > 0) ? memMatch[1] : "0";
          const baseToken = memMatch[2];
          const offsetImmediate = parseImmediate(offsetToken);
          const targetReg = this.resolveRegister(target);
          const baseReg = this.resolveRegister(baseToken);
          if (targetReg !== null && targetReg === baseReg && Number.isFinite(offsetImmediate) && offsetImmediate === 32767) {
            return [
              `sb ${target}, 32767(${baseToken})`,
              `srl $at, ${target}, 8`,
              `addiu ${baseToken}, ${baseToken}, 1`,
              `sb $at, 32767(${baseToken})`,
              `addiu ${baseToken}, ${baseToken}, -1`
            ];
          }
        }
        return [
          ...setup,
          `sb ${target}, 0($at)`,
          `sll $at, ${target}, 24`,
          `srl ${target}, ${target}, 8`,
          `or ${target}, ${target}, $at`,
          ...setup,
          `sb ${target}, 1($at)`,
          `srl $at, ${target}, 24`,
          `sll ${target}, ${target}, 8`,
          `or ${target}, ${target}, $at`
        ];
      }

      default:
        return [statement];
    }
  }
  processDataDirective(statement, lineNumber, state, errors, warnings, unresolvedFixups, sizeOnly = false, truncationWarningKeys = null, diagnosticPrefix = "") {
    const tokens = tokenizeStatement(statement);
    if (!tokens.length) return;

    const directive = tokens[0].toLowerCase();
    const body = statement.slice(tokens[0].length).trim();
    const args = splitArguments(body);

    const dataField = state.segment === "kdata" ? "kernelDataAddress" : "dataAddress";
    const alignField = state.segment === "kdata" ? "autoAlignKernelData" : "autoAlignData";

    const getAddr = () => state[dataField] >>> 0;
    const setAddr = (value) => {
      state[dataField] = value >>> 0;
    };
    const autoAlignEnabled = () => state[alignField] !== false;
    const setAutoAlign = (enabled) => {
      state[alignField] = Boolean(enabled);
    };
    const alignAddress = (alignment) => {
      if (!Number.isFinite(alignment) || alignment <= 1) return;
      const addr = getAddr();
      setAddr((addr + alignment - 1) & ~(alignment - 1));
    };

    const enforceStrictSegmentRange = (segmentName, address, byteLength, contextLabel) => {
      if (!this.isStrictMarsCompatibilityEnabled()) return true;
      const start = address >>> 0;
      const numericSize = Number(byteLength);
      const size = Number.isSafeInteger(numericSize) ? Math.max(0, numericSize) : 0;
      if (size === 0) return true;
      if (isStrictSegmentAddressValid(this.memoryMap, segmentName, start, size)) return true;
      errors.push({
        line: lineNumber,
        code: "assemble_memory_limit",
        message: translateText(
          "Strict MARS segment limit exceeded for {context} at {address} ({bytes} byte(s)).",
          {
            context: contextLabel,
            address: toHex(start),
            bytes: size
          }
        )
      });
      return false;
    };

    const enforceStrictDataRange = (byteLength, contextLabel) => (
      enforceStrictSegmentRange(state.segment === "kdata" ? "kdata" : "data", getAddr(), byteLength, contextLabel)
    );

    const writeDataBytes = (address, values, contextLabel) => {
      try {
        this.writeBytesAtomic(address, values);
        if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
          Array.from(values ?? []).forEach((value, index) => {
            this.notifyMemoryObservers("write", ((address >>> 0) + index) >>> 0, 1, value & 0xff);
          });
        }
        return true;
      } catch (error) {
        errors.push({
          line: lineNumber,
          code: "assemble_memory_limit",
          message: translateText(
            "Cannot emit {context} at {address}: {message}",
            {
              context: contextLabel,
              address: toHex(address),
              message: error instanceof Error ? error.message : String(error)
            }
          )
        });
        return false;
      }
    };

    const writeIntegerBySize = (address, size, value) => {
      const numeric = Number(value) >>> 0;
      const addr = address >>> 0;
      if (size === 1) {
        return writeDataBytes(addr, [numeric & 0xff], directive);
      }
      if (size === 2) {
        return writeDataBytes(addr, [
          numeric & 0xff,
          (numeric >>> 8) & 0xff
        ], directive);
      }
      return writeDataBytes(addr, [
        numeric & 0xff,
        (numeric >>> 8) & 0xff,
        (numeric >>> 16) & 0xff,
        (numeric >>> 24) & 0xff
      ], directive);
    };

    const warnIfTruncated = (value, byteSize) => {
      if (byteSize === 1 && (value < -128 || value > 127)) {
        warnings.push({ line: lineNumber, message: translateText("Value '{value}' is out-of-range for .byte and may be truncated.", { value }) });
      }
      if (byteSize === 2 && (value < -32768 || value > 32767)) {
        warnings.push({ line: lineNumber, message: translateText("Value '{value}' is out-of-range for .half and may be truncated.", { value }) });
      }
    };

    const parseRepeatedArg = (arg) => {
      const separator = findOutsideLiterals(arg, ":");
      if (separator <= 0 || separator === arg.length - 1) return { valueToken: arg, repetitions: 1 };
      const valueToken = arg.slice(0, separator).trim();
      const countToken = arg.slice(separator + 1).trim();
      const count = parseImmediate(countToken);
      if (
        !Number.isSafeInteger(count)
        || count <= 0
        || count > DATA_DIRECTIVE_REPETITION_HARD_LIMIT
      ) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("Invalid repetition factor '{factor}' in '{arg}'.", {
          factor: countToken,
          arg
        }) });
        return null;
      }
      return {
        valueToken,
        repetitions: count
      };
    };

    if (directive === ".align") {
      if (args.length !== 1) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".align" requires one operand') });
        return;
      }
      const value = parseImmediate(args[0]);
      if (!Number.isFinite(value) || Math.trunc(value) !== value || value < 0) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".align" requires a non-negative integer') });
        return;
      }
      if (value === 0) {
        setAutoAlign(false);
        return;
      }
      setAutoAlign(true);
      const alignment = 1 << Math.min(value | 0, 16);
      alignAddress(alignment);
      return;
    }

    if (directive === ".space") {
      if (args.length !== 1) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".space" requires one operand') });
        return;
      }
      const count = parseImmediate(args[0]);
      if (!Number.isSafeInteger(count) || count < 0) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".space" requires a non-negative integer') });
        return;
      }
      const currentAddress = getAddr();
      if (count > 0xffffffff || count > (0xffffffff - currentAddress)) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".space" requires a non-negative integer') });
        return;
      }
      const amount = count;
      // Fresh assembly memory is already zero-initialized, so materializing
      // every byte here only wastes browser memory for sparse segments.
      if (!enforceStrictDataRange(amount, directive)) return;
      setAddr(getAddr() + amount);
      return;
    }

      if (directive === ".set") {
        if (args.length < 1) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".set" requires at least one argument.') });
          return;
        }
      if (sizeOnly) {
        warnings.push({
          line: lineNumber,
          message: translateText("MARS currently ignores the .set directive.")
        });
      }
      return;
    }

    if (directive === ".globl") {
      if (args.length < 1) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".globl" directive requires at least one argument.') });
        return;
      }
      if (!(state.globalDeclarations instanceof Set)) state.globalDeclarations = new Set();
      for (const token of args) {
        const symbol = stripToken(token);
        if (!/^[A-Za-z_.$][\w.$]*$/.test(symbol)) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".globl" directive argument must be label.') });
          return;
        }
        state.globalDeclarations.add(symbol);
      }
      return;
    }

    if (directive === ".extern") {
      if (args.length !== 2) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".extern" directive requires two operands (label and size).') });
        return;
      }
      const symbol = stripToken(args[0]);
      const size = parseImmediate(args[1]);
      if (!/^[A-Za-z_.$][\w.$]*$/.test(symbol)) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("Invalid .extern symbol '{symbol}'.", { symbol: args[0] }) });
        return;
      }
      if (!Number.isSafeInteger(size) || size < 0 || size > 0xffffffff) {
        errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".extern" requires a non-negative integer size') });
        return;
      }
      if (state.labelsMap instanceof Map) {
        if (!state.labelsMap.has(symbol)) {
          const externalBase = state.externAddress >>> 0;
          if (size > (0xffffffff - externalBase)) {
            errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".extern" requires a non-negative integer size') });
            return;
          }
          if (!enforceStrictSegmentRange("data", externalBase, size, directive)) return;
          state.labelsMap.set(symbol, externalBase);
          state.externAddress = (state.externAddress + size) >>> 0;
        }
      } else {
        const externalBase = state.externAddress >>> 0;
        if (size > (0xffffffff - externalBase)) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText('".extern" requires a non-negative integer size') });
          return;
        }
        if (!enforceStrictSegmentRange("data", externalBase, size, directive)) return;
        state.externAddress = (state.externAddress + size) >>> 0;
      }
      return;
    }

    // .include is resolved during preprocessSourceLines and should not reach here.
    if (directive === ".include") {
      return;
    }
    const scalarSize = {
      ".byte": 1,
      ".half": 2,
      ".word": 4,
      ".float": 4,
      ".double": 8
    };

    if (Object.prototype.hasOwnProperty.call(scalarSize, directive)) {
      const size = scalarSize[directive];
      if (autoAlignEnabled() && size > 1) {
        alignAddress(size);
      }

      for (const [argIndex, arg] of args.entries()) {
        const repetition = parseRepeatedArg(arg);
        if (!repetition) continue;
        const repeatedBytes = repetition.repetitions * size;
        const currentAddress = getAddr();
        if (
          !Number.isSafeInteger(repeatedBytes)
          || repeatedBytes > (0xffffffff - currentAddress)
        ) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("Invalid repetition factor '{factor}' in '{arg}'.", {
            factor: repetition.repetitions,
            arg
          }) });
          return;
        }
        if (!enforceStrictDataRange(repeatedBytes, directive)) return;

        const token = repetition.valueToken;
        const isFloat = directive === ".float" || directive === ".double";
        let value;
        if (isFloat) {
          const raw = stripToken(token);
          value = /^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.test(raw)
            ? Number(raw)
            : Number.NaN;
          if (!Number.isFinite(value)) {
            errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("Invalid {directive} value '{token}'.", {
              directive,
              token
            }) });
            setAddr(currentAddress + repeatedBytes);
            continue;
          }
        } else {
          value = parseImmediate(token);
          if (!Number.isFinite(value)) {
            if (!sizeOnly) {
              unresolvedFixups.push({
                address: currentAddress,
                token,
                size,
                line: lineNumber,
                repetitions: repetition.repetitions
              });
            }
            setAddr(currentAddress + repeatedBytes);
            continue;
          }
          // Emit one warning per source operand across both passes instead of
          // repeating it for every value in a repetition directive.
          const warningKey = `${diagnosticPrefix}:${argIndex}`;
          if (!truncationWarningKeys?.has(warningKey)) {
            const warningCount = warnings.length;
            warnIfTruncated(value, size);
            if (warnings.length > warningCount) truncationWarningKeys?.add(warningKey);
          }
        }

        if (sizeOnly) {
          setAddr(currentAddress + repeatedBytes);
          continue;
        }

        let floatBytes = null;
        if (isFloat) {
          const buffer = new ArrayBuffer(size);
          const view = new DataView(buffer);
          if (size === 4) view.setFloat32(0, value, JAVA_MARS_ENDIANNESS === "little");
          else view.setFloat64(0, value, JAVA_MARS_ENDIANNESS === "little");
          floatBytes = Array.from({ length: size }, (_unused, index) => view.getUint8(index));
        }

        let writeAddress = currentAddress;
        for (let rep = 0; rep < repetition.repetitions; rep += 1) {
          if (isFloat) {
            if (!writeDataBytes(writeAddress, floatBytes, directive)) return;
          } else if (!writeIntegerBySize(writeAddress, size, value)) {
            return;
          }
          writeAddress += size;
        }
        setAddr(writeAddress);
      }
      return;
    }

    if (directive === ".ascii" || directive === ".asciiz") {
      for (const arg of args) {
        const decoded = parseStringLiteral(arg);
        if (decoded === null) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("Invalid string literal '{arg}'.", { arg }) });
          continue;
        }
        const totalBytes = decoded.length + (directive === ".asciiz" ? 1 : 0);
        if (!enforceStrictDataRange(totalBytes, directive)) return;
        const base = getAddr();
        if (!sizeOnly) {
          const values = Array.from(
            { length: decoded.length },
            (_unused, index) => decoded.charCodeAt(index) & 0xff
          );
          if (directive === ".asciiz") values.push(0);
          if (!writeDataBytes(base, values, directive)) return;
        }
        setAddr(base + totalBytes);
      }
      return;
    }

    errors.push({
      line: lineNumber,
      code: "assemble_directive",
      message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
    });
  }
  preprocessSourceLines(sourceCode, warnings, errors, options = {}) {
    const includeMap = new Map();
    const sourceName = normalizePathLike(options.sourceName || this.activeSourceName || this.defaultSourceName) || this.defaultSourceName;

    const registerSource = (name, source) => {
      const normalized = normalizePathLike(name);
      if (!normalized) return;
      const text = String(source ?? "");
      includeMap.set(normalized, text);
    };

    if (this.sourceFiles instanceof Map) {
      this.sourceFiles.forEach((source, name) => registerSource(name, source));
    }

    if (options.includeMap instanceof Map) {
      options.includeMap.forEach((source, name) => registerSource(name, source));
    }

    registerSource(sourceName, sourceCode);

    const flattened = [];
    let flattenedTextUnits = 0;
    let includeExpansionAborted = false;
    const stopIncludeExpansion = (lineNumber, fileName, reason) => {
      if (includeExpansionAborted) return;
      includeExpansionAborted = true;
      errors.push({
        line: lineNumber,
        code: "assemble_include",
        message: translateText("[{fileName}] {reason}", { fileName, reason })
      });
    };
    const resolveInclude = (requested, currentFile) => {
      const cleanRequest = normalizePathLike(requested);
      const candidates = Array.from(new Set([
        pathJoinLike(pathDirnameLike(currentFile), cleanRequest),
        cleanRequest
      ].filter(Boolean)));
      for (const candidate of candidates) {
        if (includeMap.has(candidate)) return candidate;
      }
      return "";
    };

    const walk = (fileName, stack = []) => {
      if (includeExpansionAborted) return;
      const normalizedName = normalizePathLike(fileName);
      const sourceText = includeMap.get(normalizedName);
      if (typeof sourceText !== "string") {
        errors.push({
          line: 0,
          code: "assemble_include",
          message: translateText("Error reading include file {includeName}", {
            includeName: projectPathBasename(normalizedName)
          })
        });
        return;
      }
      if (sourceText.length > MAX_PREPROCESS_TEXT_UNITS) {
        stopIncludeExpansion(0, normalizedName, "Included source exceeds the preprocessing limit.");
        return;
      }
      const lines = sourceText.replace(/\r\n/g, "\n").split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (includeExpansionAborted) return;
        const lineNumber = i + 1;
        const statement = stripComment(lines[i]).trim();
        if (!statement) continue;

        if (/^\.include\b/i.test(statement)) {
          const includeMatch = /^\.include\s+["']([^"']+)["']/i.exec(statement);
          if (!includeMatch) {
            errors.push({ line: lineNumber, code: "assemble_include", message: translateText("[{fileName}] malformed .include directive.", { fileName: normalizedName }) });
            continue;
          }
          const resolved = resolveInclude(includeMatch[1], normalizedName);
          if (!resolved) {
            const includeName = normalizePathLike(includeMatch[1]) || includeMatch[1];
            errors.push({
              line: lineNumber,
              code: "assemble_include",
              message: translateText("Error reading include file {includeName}", {
                includeName
              })
            });
            continue;
          }
          if (stack.includes(resolved)) {
            errors.push({ line: lineNumber, code: "assemble_include", message: translateText("[{fileName}] circular include detected for '{resolved}'.", {
              fileName: normalizedName,
              resolved
            }) });
            continue;
          }
          if (stack.length >= MAX_INCLUDE_DEPTH) {
            stopIncludeExpansion(lineNumber, normalizedName, "Include nesting depth exceeded.");
            return;
          }
          walk(resolved, [...stack, resolved]);
          continue;
        }

        if (flattened.length >= MAX_PREPROCESS_STATEMENTS
            || statement.length > MAX_PREPROCESS_TEXT_UNITS - flattenedTextUnits) {
          stopIncludeExpansion(lineNumber, normalizedName, "Included source expansion limit exceeded.");
          return;
        }
        flattenedTextUnits += statement.length;
        flattened.push({ lineNumber, fileName: normalizedName, statement });
      }
    };

    walk(sourceName, [sourceName]);
    if (includeExpansionAborted) return [];

    const eqvMap = new Map();
    const macros = new Map();
    const output = [];
    let macroCounter = 0;
    let macroExpansionStatements = 0;
    let macroExpansionTextUnits = 0;
    let macroExpansionAborted = false;
    const stopMacroExpansion = (lineObj, message) => {
      if (macroExpansionAborted) return;
      macroExpansionAborted = true;
      errors.push({
        line: lineObj.lineNumber,
        code: "assemble_macro",
        message: translateText(`[{fileName}] ${message}`, { fileName: lineObj.fileName })
      });
    };

    const emit = (lineObj, depth = 0) => {
      if (macroExpansionAborted) return;
      if (depth > 20) {
        stopMacroExpansion(lineObj, "Macro expansion depth exceeded.");
        return;
      }

      const rawStatement = String(lineObj.statement ?? "");
      if (macroExpansionStatements >= MAX_PREPROCESS_STATEMENTS
          || rawStatement.length > MAX_PREPROCESS_TEXT_UNITS - macroExpansionTextUnits) {
        stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
        return;
      }
      macroExpansionStatements += 1;
      macroExpansionTextUnits += rawStatement.length;
      const eqvMaximumLength = MAX_PREPROCESS_TEXT_UNITS - (macroExpansionTextUnits - rawStatement.length);
      const eqvResult = this.applyEqv(rawStatement, eqvMap, eqvMaximumLength);
      if (eqvResult === null) {
        stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
        return;
      }
      const eqvApplied = eqvResult.trim();
      const extraTextUnits = Math.max(0, eqvApplied.length - rawStatement.length);
      if (extraTextUnits > MAX_PREPROCESS_TEXT_UNITS - macroExpansionTextUnits) {
        stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
        return;
      }
      macroExpansionTextUnits += extraTextUnits;
      if (!eqvApplied) return;

      const parsedInvocation = parseMacroInvocation(eqvApplied);
      if (!parsedInvocation) {
        output.push({ lineNumber: lineObj.lineNumber, fileName: lineObj.fileName, statement: eqvApplied });
        return;
      }
      const macroName = parsedInvocation.name;
      const args = parsedInvocation.args;
      const key = `${macroName}/${args.length}`;

      if (macros.has(key)) {
        const def = macros.get(key);
        const argMap = new Map();
        def.args.forEach((name, index) => argMap.set(name, args[index] ?? ""));

        const labelSet = new Set();
        def.body.forEach((entry) => {
          const labelMatch = /^([A-Za-z_.$][\w.$]*):/.exec(entry.statement);
          if (labelMatch) labelSet.add(labelMatch[1]);
        });

        const suffix = `_M${macroCounter}`;
        macroCounter += 1;

        for (const entry of def.body) {
          if (macroExpansionAborted) break;
          let expanded = replaceMacroParametersOutsideLiterals(
            entry.statement,
            argMap,
            MAX_PREPROCESS_TEXT_UNITS - macroExpansionTextUnits
          );
          if (expanded === null) {
            stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
            break;
          }
          expanded = replaceIdentifiersOutsideLiterals(expanded, (identifier) => (
            labelSet.has(identifier) ? `${identifier}${suffix}` : identifier
          ), MAX_PREPROCESS_TEXT_UNITS - macroExpansionTextUnits);
          if (expanded === null) {
            stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
            break;
          }
          if (expanded.length > MAX_PREPROCESS_TEXT_UNITS - macroExpansionTextUnits) {
            stopMacroExpansion(lineObj, "Macro expansion limit exceeded.");
            break;
          }
          emit({ lineNumber: lineObj.lineNumber, fileName: lineObj.fileName, statement: expanded }, depth + 1);
        }
        return;
      }

      const hasMacroWithDifferentArity = Array.from(macros.keys()).some((macroKey) => (
        macroKey.startsWith(`${macroName}/`)
      ));
      if (hasMacroWithDifferentArity) {
        errors.push({
          line: lineObj.lineNumber,
          code: "assemble_macro",
          message: translateText('Forward reference or invalid parameters for macro "{macroName}"', {
            macroName
          })
        });
        return;
      }

      output.push({ lineNumber: lineObj.lineNumber, fileName: lineObj.fileName, statement: eqvApplied });
    };

    for (let i = 0; i < flattened.length; i += 1) {
      if (macroExpansionAborted) break;
      const lineEntry = flattened[i];
      const { lineNumber, fileName } = lineEntry;
      const statement = lineEntry.statement;
      if (!statement) continue;

      if (/^\.eqv\b/i.test(statement)) {
        const body = statement.replace(/^\.eqv\b/i, "").trim();
        const match = /^([A-Za-z_.$][\w.$]*)\s+(.+)$/.exec(body);
        if (!match) {
          errors.push({ line: lineNumber, code: "assemble_directive", message: translateText("[{fileName}] Malformed .eqv directive.", { fileName }) });
          continue;
        }
        eqvMap.set(match[1], match[2].trim());
        continue;
      }

      if (/^\.macro\b/i.test(statement)) {
        const header = this.parseMacroHeader(statement);
        if (!header) {
          errors.push({ line: lineNumber, code: "assemble_macro", message: translateText("[{fileName}] Malformed .macro header.", { fileName }) });
          continue;
        }

        const key = `${header.name}/${header.args.length}`;
        if (macros.has(key)) {
          warnings.push({ line: lineNumber, message: translateText("[{fileName}] Duplicate macro '{macroName}' ignored.", {
            fileName,
            macroName: `${header.name}/${header.args.length}`
          }) });
        }

        const bodyLines = [];
        let closed = false;
        while (i + 1 < flattened.length) {
          i += 1;
          const innerEntry = flattened[i];
          const innerLine = stripComment(innerEntry.statement).trim();
          if (/^\.macro\b/i.test(innerLine)) {
            errors.push({ line: innerEntry.lineNumber, code: "assemble_macro", message: translateText("[{fileName}] Nested macros are not allowed.", {
              fileName: innerEntry.fileName
            }) });
            continue;
          }
          if (/^\.end_macro\b/i.test(innerLine)) {
            if (!/^\.end_macro\b\s*$/i.test(innerLine)) {
              errors.push({ line: innerEntry.lineNumber, code: "assemble_macro", message: translateText("[{fileName}] invalid text after .END_MACRO", {
                fileName: innerEntry.fileName
              }) });
            }
            closed = true;
            break;
          }
          if (innerLine) bodyLines.push({ lineNumber: innerEntry.lineNumber, fileName: innerEntry.fileName, statement: innerLine });
        }

        if (!closed) {
          errors.push({ line: lineNumber, code: "assemble_macro", message: translateText("[{fileName}] Macro '{macroName}' missing .end_macro.", {
            fileName,
            macroName: header.name
          }) });
          continue;
        }

        if (!macros.has(key)) {
          macros.set(key, {
            name: header.name,
            args: header.args,
            body: bodyLines
          });
        }
        continue;
      }

      if (/^\.end_macro\b/i.test(statement)) {
        if (!/^\.end_macro\b\s*$/i.test(statement)) {
          errors.push({ line: lineNumber, code: "assemble_macro", message: translateText("[{fileName}] invalid text after .END_MACRO", { fileName }) });
        } else {
          errors.push({ line: lineNumber, code: "assemble_macro", message: translateText("[{fileName}] .END_MACRO without .MACRO", { fileName }) });
        }
        continue;
      }

      emit({ lineNumber, fileName, statement });
    }

    return output;
  }
  assemble(sourceCode, options = {}) {
    this.reset();
    const normalizedSource = String(sourceCode ?? "");
    const sourceName = normalizePathLike(options.sourceName || this.activeSourceName || this.defaultSourceName) || this.defaultSourceName;
    this.activeSourceName = sourceName;
    this.program.source = normalizedSource;

    const warnings = [];
    const errors = [];
    const lines = this.preprocessSourceLines(normalizedSource, warnings, errors, {
      sourceName,
      includeMap: options.includeMap
    });

    const labels = new Map();
    const textRows = [];
    const finalizeAssemblyFailure = () => {
      if (this.settings.warningsAreErrors && warnings.length > 0) {
        warnings.forEach((warning) => {
          errors.push({
            line: warning.line,
            code: "assemble_warning_as_error",
            message: translateText("Warning treated as error: {message}", { message: warning.message })
          });
        });
      }

      if (Number.isFinite(this.settings.maxErrors) && this.settings.maxErrors > 0 && errors.length > this.settings.maxErrors) {
        errors.length = this.settings.maxErrors;
      }

      this.program.labels = new Map();
      this.program.textRows = [];
      this.program.textRowByAddress = new Map();
      this.program.warnings = warnings;
      this.program.errors = errors;
      this.memoryBytes = new Map();
      this.memoryWords = new Map();
      this._memPages = new Map();
      this._dirtyMemPages = [];
      this.reservedHeapMappedBytes = 0;
      this.lastMemoryWriteAddress = null;
      this.assembled = false;
      this.halted = false;
      this.pc = this.memoryMap.textBase >>> 0;

      return {
        ok: false,
        warnings,
        errors
      };
    };

    if (errors.length > 0) {
      return finalizeAssemblyFailure();
    }

    const pass1State = {
      segment: "text",
      textAddress: this.memoryMap.textBase >>> 0,
      dataAddress: this.memoryMap.dataBase >>> 0,
      externAddress: (this.memoryMap.externBase ?? DEFAULT_MEMORY_MAP.externBase) >>> 0,
      kernelTextAddress: (this.memoryMap.kernelTextBase ?? this.memoryMap.kernelBase ?? DEFAULT_MEMORY_MAP.kernelTextBase) >>> 0,
      kernelDataAddress: (this.memoryMap.kernelDataBase ?? DEFAULT_MEMORY_MAP.kernelDataBase) >>> 0,
      autoAlignData: true,
      autoAlignKernelData: true,
      currentDataDirective: ".word",
      labelsMap: labels,
      setOptions: {
        reorder: true,
        at: true,
        macro: true
      }
    };
    const strictEnabled = this.isStrictMarsCompatibilityEnabled();
    const validateStrictSegmentRange = (segmentName, address, byteLength, lineNumber, contextLabel) => {
      if (!strictEnabled) return true;
      const start = address >>> 0;
      const numericSize = Number(byteLength);
      const size = Number.isSafeInteger(numericSize) ? Math.max(0, numericSize) : 0;
      if (size === 0) return true;
      if (isStrictSegmentAddressValid(this.memoryMap, segmentName, start, size)) return true;
      errors.push({
        line: lineNumber,
        code: "assemble_memory_limit",
        message: translateText(
          "Strict MARS segment limit exceeded for {context} at {address} ({bytes} byte(s)).",
          {
            context: contextLabel,
            address: toHex(start),
            bytes: size
          }
        )
      });
      return false;
    };
    const updateSegmentAddress = (state, directive, argToken, lineNumber = 0) => {
      const hasArg = argToken != null && String(argToken).trim() !== "";
      const parsed = hasArg ? this.resolveValue(argToken) : Number.NaN;
      const explicit = Number.isFinite(parsed) ? (parsed >>> 0) : null;
      if (hasArg && explicit === null) {
        errors.push({
          line: lineNumber,
          code: "assemble_directive",
          message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
        });
        return false;
      }
      if (directive === ".text") {
        state.segment = "text";
        if (explicit !== null) {
          if ((explicit & 0x3) !== 0) {
            errors.push({
              line: lineNumber,
              code: "assemble_directive",
              message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
            });
            return false;
          }
          if (!validateStrictSegmentRange("text", explicit, 1, lineNumber, ".text directive")) return false;
          state.textAddress = explicit;
        }
      } else if (directive === ".data") {
        state.segment = "data";
        if (explicit !== null) {
          if (!validateStrictSegmentRange("data", explicit, 1, lineNumber, ".data directive")) return false;
          state.dataAddress = explicit;
        }
        state.autoAlignData = true;
        state.currentDataDirective = ".word";
      } else if (directive === ".ktext") {
        state.segment = "ktext";
        if (explicit !== null) {
          if ((explicit & 0x3) !== 0) {
            errors.push({
              line: lineNumber,
              code: "assemble_directive",
              message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
            });
            return false;
          }
          if (!validateStrictSegmentRange("ktext", explicit, 1, lineNumber, ".ktext directive")) return false;
          state.kernelTextAddress = explicit;
        }
      } else if (directive === ".kdata") {
        state.segment = "kdata";
        if (explicit !== null) {
          if (!validateStrictSegmentRange("kdata", explicit, 1, lineNumber, ".kdata directive")) return false;
          state.kernelDataAddress = explicit;
        }
        state.autoAlignKernelData = true;
        state.currentDataDirective = ".word";
      } else {
        errors.push({
          line: lineNumber,
          code: "assemble_directive",
          message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
        });
        return false;
      }
      return true;
    };

    const isDataListDirective = (directive) => [
      ".byte", ".half", ".word", ".float", ".double", ".ascii", ".asciiz"
    ].includes(directive);
    const isGlobalDirective = (directive) => directive === ".globl" || directive === ".set" || directive === ".extern" || directive === ".include";
    const recognizedDirectives = new Set([
      ".text", ".data", ".ktext", ".kdata", ".byte", ".half", ".word", ".float", ".double",
      ".ascii", ".asciiz", ".align", ".space", ".extern", ".globl", ".set", ".eqv",
      ".macro", ".end_macro", ".include"
    ]);
    const truncationWarningKeys = new Set();
    let pass1DataDirectiveOrdinal = 0;
    lines.forEach((entry) => {
      let statement = entry.statement;
      if (!statement) return;

      const labelMatch = /^([A-Za-z_.$][\w.$]*):/.exec(statement);
      if (labelMatch) {
        const label = labelMatch[1];
        let address = pass1State.textAddress;
        if (pass1State.segment === "data") address = predictAlignedDataLabelAddress(pass1State, statement) ?? pass1State.dataAddress;
        else if (pass1State.segment === "ktext") address = pass1State.kernelTextAddress;
        else if (pass1State.segment === "kdata") address = predictAlignedDataLabelAddress(pass1State, statement) ?? pass1State.kernelDataAddress;

        if (labels.has(label)) {
          errors.push({ line: entry.lineNumber, code: "assemble_duplicate_label", message: translateText("Duplicate label '{label}'.", { label }) });
        } else {
          labels.set(label, address >>> 0);
        }
        statement = statement.slice(labelMatch[0].length).trim();
      }

      if (!statement) return;

      if (/^\.(text|data|ktext|kdata)\b/i.test(statement)) {
        const directive = statement.split(/\s+/)[0].toLowerCase();
        const args = splitArguments(statement.slice(directive.length).trim());
        if (!updateSegmentAddress(pass1State, directive, args[0], entry.lineNumber)) return;
        return;
      }

      if (/^\./.test(statement)) {
        const directive = statement.split(/\s+/)[0].toLowerCase();
        if (!recognizedDirectives.has(directive)) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_directive",
            message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
          });
          return;
        }
        const canProcessInCurrentSegment = pass1State.segment === "data" || pass1State.segment === "kdata" || isGlobalDirective(directive);
        if (canProcessInCurrentSegment) {
          this.processDataDirective(statement, entry.lineNumber, pass1State, errors, warnings, [], true, truncationWarningKeys, `directive-${pass1DataDirectiveOrdinal++}`);
          if (isDataListDirective(directive)) pass1State.currentDataDirective = directive;
        } else {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_directive",
            message: translateText('"{directive}" directive cannot appear in text segment', { directive })
          });
        }
        return;
      }

      if (pass1State.segment === "data" || pass1State.segment === "kdata") {
        const continuation = `${pass1State.currentDataDirective} ${statement}`;
        this.processDataDirective(continuation, entry.lineNumber, pass1State, errors, warnings, [], true, truncationWarningKeys, `directive-${pass1DataDirectiveOrdinal++}`);
        return;
      }

      if (pass1State.segment !== "text" && pass1State.segment !== "ktext") {
        errors.push({ line: entry.lineNumber, code: "assemble_directive", message: translateText("Instruction found in non-text segment.") });
        return;
      }
      const expanded = this.expandPseudo(statement, true, pass1State.setOptions);
      const validationBaseAddress = pass1State.segment === "text" ? pass1State.textAddress : pass1State.kernelTextAddress;
      for (let i = 0; i < expanded.length; i += 1) {
        const basic = expanded[i];
        const address = (validationBaseAddress + (i * 4)) >>> 0;
        if (!this.validateInstructionStatement(basic, entry.lineNumber, address, errors, { allowUnresolvedSymbols: true })) {
          return;
        }
      }
      if (pass1State.segment === "text") {
        if (!validateStrictSegmentRange("text", pass1State.textAddress, expanded.length * 4, entry.lineNumber, "instruction expansion")) return;
        pass1State.textAddress = (pass1State.textAddress + expanded.length * 4) >>> 0;
      } else {
        if (!validateStrictSegmentRange("ktext", pass1State.kernelTextAddress, expanded.length * 4, entry.lineNumber, "instruction expansion")) return;
        pass1State.kernelTextAddress = (pass1State.kernelTextAddress + expanded.length * 4) >>> 0;
      }
    });


    if (errors.length > 0) {
      return finalizeAssemblyFailure();
    }

    this.program.labels = labels;

    const pass2State = {
      segment: "text",
      textAddress: this.memoryMap.textBase >>> 0,
      dataAddress: this.memoryMap.dataBase >>> 0,
      externAddress: (this.memoryMap.externBase ?? DEFAULT_MEMORY_MAP.externBase) >>> 0,
      kernelTextAddress: (this.memoryMap.kernelTextBase ?? this.memoryMap.kernelBase ?? DEFAULT_MEMORY_MAP.kernelTextBase) >>> 0,
      kernelDataAddress: (this.memoryMap.kernelDataBase ?? DEFAULT_MEMORY_MAP.kernelDataBase) >>> 0,
      autoAlignData: true,
      autoAlignKernelData: true,
      currentDataDirective: ".word",
      labelsMap: labels,
      setOptions: {
        reorder: true,
        at: true,
        macro: true
      }
    };
    const unresolvedFixups = [];
    const compiledEntries = [];
    let pass2DataDirectiveOrdinal = 0;

    lines.forEach((entry) => {
      let statement = entry.statement;
      if (!statement) return;

      const labelMatch = /^([A-Za-z_.$][\w.$]*):/.exec(statement);
      if (labelMatch) {
        statement = statement.slice(labelMatch[0].length).trim();
      }
      if (!statement) return;

      if (/^\.(text|data|ktext|kdata)\b/i.test(statement)) {
        const directive = statement.split(/\s+/)[0].toLowerCase();
        const args = splitArguments(statement.slice(directive.length).trim());
        if (!updateSegmentAddress(pass2State, directive, args[0], entry.lineNumber)) return;
        return;
      }

      if (/^\./.test(statement)) {
        const directive = statement.split(/\s+/)[0].toLowerCase();
        if (!recognizedDirectives.has(directive)) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_directive",
            message: translateText('"{directive}" directive is invalid or not implemented in MARS', { directive })
          });
          return;
        }
        const canProcessInCurrentSegment = pass2State.segment === "data" || pass2State.segment === "kdata" || isGlobalDirective(directive);
        if (canProcessInCurrentSegment) {
          this.processDataDirective(statement, entry.lineNumber, pass2State, errors, warnings, unresolvedFixups, false, truncationWarningKeys, `directive-${pass2DataDirectiveOrdinal++}`);
          if (isDataListDirective(directive)) pass2State.currentDataDirective = directive;
        } else {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_directive",
            message: translateText('"{directive}" directive cannot appear in text segment', { directive })
          });
        }
        return;
      }

      if (pass2State.segment === "data" || pass2State.segment === "kdata") {
        const continuation = `${pass2State.currentDataDirective} ${statement}`;
        this.processDataDirective(continuation, entry.lineNumber, pass2State, errors, warnings, unresolvedFixups, false, truncationWarningKeys, `directive-${pass2DataDirectiveOrdinal++}`);
        return;
      }
      if (pass2State.segment !== "text" && pass2State.segment !== "ktext") return;

      const expanded = this.expandPseudo(statement, false, pass2State.setOptions);
      const currentTextAddress = pass2State.segment === "text" ? pass2State.textAddress : pass2State.kernelTextAddress;
      const currentTextSegment = pass2State.segment === "text" ? "text" : "ktext";
      if (!validateStrictSegmentRange(currentTextSegment, currentTextAddress, expanded.length * 4, entry.lineNumber, "instruction emission")) {
        return;
      }
      for (let i = 0; i < expanded.length; i += 1) {
        const basic = expanded[i];
        const address = (currentTextAddress + (i * 4)) >>> 0;
        if (!this.validateInstructionStatement(basic, entry.lineNumber, address, errors, { allowUnresolvedSymbols: false })) {
          return;
        }
      }
      const origTokens = tokenizeStatement(statement);
      const origOp = String(origTokens[0] ?? "").toLowerCase();
      const singleMemOps = ["lw", "sw", "lb", "lbu", "lh", "lhu", "ll", "sb", "sh", "sc", "lwl", "lwr", "swl", "swr", "lwc1", "swc1", "ldc1", "sdc1", "l.s", "s.s", "l.d", "s.d"];
      const multiMemOps = ["ush", "ulh", "ulhu", "ulw", "usw", "ld", "sd"];
      if (this.settings.extendedAssembler && origTokens.length === 3 && (multiMemOps.includes(origOp) || singleMemOps.includes(origOp) || origOp === "la")) {
        const memCompactCheck = String(origTokens[2] ?? "").trim().replace(/\s+/g, "");
        const memMatchCheck = /^(.*)\((\$?[\w\d]+)\)$/.exec(memCompactCheck);
        const rawOffTok = memMatchCheck ? (memMatchCheck[1] || "0") : (!memCompactCheck.includes("(") ? memCompactCheck : null);
        const rawOffImm = rawOffTok !== null ? parseImmediate(rawOffTok) : Number.NaN;
        if (Number.isFinite(rawOffImm) && (rawOffImm < -2147483648 || rawOffImm > 4294967295)) {
          this.pushInstructionOperandError(entry.lineNumber, origTokens[2], "operand is out of range", errors);
          return;
        }
      }
      if (this.settings.extendedAssembler && origTokens.length === 3 && (multiMemOps.includes(origOp) || singleMemOps.includes(origOp) || origOp === "la")) {
        const targetReg = this.resolveRegister(origTokens[1]);
        const memCompact = String(origTokens[2] ?? "").trim().replace(/\s+/g, "");
        const memMatch = /^(.*)\((\$?[\w\d]+)\)$/.exec(memCompact);
        const baseReg = memMatch ? this.resolveRegister(memMatch[2]) : null;
        const offsetToken = memMatch ? (memMatch[1] || "0") : null;
        const offsetImm = offsetToken !== null ? parseImmediate(offsetToken) : Number.NaN;
        const span = (origOp === "ld" || origOp === "sd") ? 4 : ((origOp === "ulw" || origOp === "usw") ? 3 : ((origOp === "ulh" || origOp === "ulhu" || origOp === "ush") ? 1 : 0));
        const needsSetup = memMatch
          ? !(Number.isFinite(offsetImm) && offsetImm >= -32768 && offsetImm <= 32767 && offsetImm + span >= -32768 && offsetImm + span <= 32767)
          : !(Number.isFinite(parseImmediate(memCompact)) && parseImmediate(memCompact) >= -32768 && parseImmediate(memCompact) <= 32767 && parseImmediate(memCompact) + span >= -32768 && parseImmediate(memCompact) + span <= 32767);
        if (origOp === "la") {
          if (needsSetup && baseReg === 1) {
            errors.push({
              line: entry.lineNumber,
              code: "assemble_encoding",
              message: `Cannot expand '${origOp}' using reserved register '$at'.`
            });
            return;
          }
        } else if (singleMemOps.includes(origOp)) {
          const isFloatMem = ["lwc1", "swc1", "ldc1", "sdc1", "l.s", "s.s", "l.d", "s.d"].includes(origOp);
          if (needsSetup && ((!isFloatMem && targetReg === 1) || baseReg === 1)) {
            errors.push({
              line: entry.lineNumber,
              code: "assemble_encoding",
              message: `Cannot expand '${origOp}' using reserved register '$at'.`
            });
            return;
          }
        } else if (origOp === "ush" && (baseReg === 1 || (needsSetup && (targetReg === 1 || (targetReg !== null && targetReg === baseReg && !(Number.isFinite(offsetImm) && offsetImm === 32767)))))) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_encoding",
            message: `Cannot expand '${origOp}' with conflicting register operand '${origTokens[1]}'.`
          });
          return;
        } else if ((origOp === "ulh" || origOp === "ulhu") && (targetReg === 1 || baseReg === 1)) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_encoding",
            message: `Cannot expand '${origOp}' using reserved register '$at'.`
          });
          return;
        } else if (origOp !== "ush" && ((needsSetup && (targetReg === 1 || baseReg === 1)) || ((origOp === "ld" || origOp === "ulw") && targetReg === 1 && baseReg === 1))) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_encoding",
            message: `Cannot expand '${origOp}' using reserved register '$at'.`
          });
          return;
        }
      }
      for (let index = 0; index < expanded.length; index += 1) {
        const basic = expanded[index];
        const address = pass2State.segment === "text" ? pass2State.textAddress : pass2State.kernelTextAddress;
        const planRow = this.buildExecutionPlanRow({
          address: address >>> 0,
          line: entry.lineNumber,
          basic
        });
        const machineCodeWord = (planRow && ((planRow.valid !== false && planRow.delegate !== true) || planRow.delegateReason === "syscall"))
          ? encodeInstructionWordFromPlanRow(planRow)
          : null;
        if (machineCodeWord == null) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_encoding",
            message: translateText(
              "Instruction '{instruction}' has no machine-code encoding.",
              { instruction: basic }
            )
          });
          break;
        }
        try {
          this.writeAssemblyInstructionWord(address, machineCodeWord);
        } catch (error) {
          errors.push({
            line: entry.lineNumber,
            code: "assemble_memory_limit",
            message: translateText(
              "Cannot emit instruction at {address}: {message}",
              {
                address: toHex(address),
                message: error instanceof Error ? error.message : String(error)
              }
            )
          });
          break;
        }
        const addressHex = toHex(address);
        const textRow = {
          index: textRows.length,
          address: address >>> 0,
          addressHex,
          line: entry.lineNumber,
          source: index === 0 ? statement : "",
          basic,
          code: toHex(machineCodeWord),
          machineCodeHex: toHex(machineCodeWord)
        };
        textRows.push(textRow);
        compiledEntries.push({ row: textRow, planRow, machineCodeWord });

        if (pass2State.segment === "text") {
          pass2State.textAddress = (pass2State.textAddress + 4) >>> 0;
        } else {
          pass2State.kernelTextAddress = (pass2State.kernelTextAddress + 4) >>> 0;
        }
      }
    });

    const writeFixupValue = (address, size, value) => {
      const addr = address >>> 0;
      const numeric = Number(value) >>> 0;
      let values;
      if (size === 1) {
        values = [numeric & 0xff];
      } else if (size === 2) {
        values = [
          numeric & 0xff,
          (numeric >>> 8) & 0xff
        ];
      } else {
        values = [
          numeric & 0xff,
          (numeric >>> 8) & 0xff,
          (numeric >>> 16) & 0xff,
          (numeric >>> 24) & 0xff
        ];
      }
      this.writeBytesAtomic(addr, values);
    };

    unresolvedFixups.forEach((fixup) => {
      const resolved = this.resolveValue(fixup.token);
      if (!Number.isFinite(resolved)) {
        errors.push({ line: fixup.line, code: "assemble_undefined_symbol", message: translateText("Cannot resolve '{token}' in data directive.", {
          token: fixup.token
        }) });
        return;
      }
      const repetitions = Number.isSafeInteger(fixup.repetitions) && fixup.repetitions > 0
        ? fixup.repetitions
        : 1;
      let address = fixup.address >>> 0;
      for (let index = 0; index < repetitions; index += 1) {
        try {
          writeFixupValue(address, fixup.size, resolved);
        } catch (error) {
          errors.push({
            line: fixup.line,
            code: "assemble_memory_limit",
            message: translateText(
              "Cannot emit data fixup at {address}: {message}",
              {
                address: toHex(address),
                message: error instanceof Error ? error.message : String(error)
              }
            )
          });
          break;
        }
        address += fixup.size;
      }
    });
    if (errors.length > 0) {
      return finalizeAssemblyFailure();
    }

    this.program.labels = labels;
    this.program.sortedLabels = labels.size === 0
      ? []
      : [...labels.entries()]
          .map(([label, address]) => ({
            label,
            address,
            addressHex: toHex(address)
          }))
          .sort((a, b) => a.address - b.address);
    this.program.textRows = textRows;
    this.program.textRowByAddress = new Map(textRows.map((row) => [row.address >>> 0, row]));
    this.program.physicalTextRowByAddress = this.system?.isMmuActive?.()
      ? new Map(textRows.map((row) => [
          ((row.address >>> 0) >= 0x80000000 && (row.address >>> 0) < 0xc0000000)
            ? ((row.address & 0x1fffffff) >>> 0)
            : (row.address >>> 0),
          row
        ]))
      : null;
    this.compiledText = buildCompiledTextTable(compiledEntries, this.memoryMap.textBase >>> 0);
    this.systemCompiled = null;
    this.program.warnings = warnings;
    this.program.errors = errors;
    this.lastMemoryWriteAddress = null;

    this.assembled = true;
    this.halted = false;

    if (this.settings.startAtMain && labels.has("main")) {
      this.pc = labels.get("main") >>> 0;
    } else {
      this.pc = this.memoryMap.textBase >>> 0;
    }

    const shouldApplyProgramArguments = options.programArgumentsEnabled ?? this.settings.programArguments;
    const argumentLine = String(options.programArguments ?? this.settings.programArgumentsLine ?? "");
    if (shouldApplyProgramArguments) {
      try {
        this.applyProgramArguments(argumentLine);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push({ line: 0, code: "assemble_program_arguments", message: translateText("Program arguments error: {message}", { message }) });
        this.program.errors = errors;
        this.assembled = false;
        return { ok: false, warnings, errors };
      }
    }

    return {
      ok: true,
      warnings,
      errors: []
    };
  }
  toggleBreakpoint(address) {
    const key = address >>> 0;
    if (this.breakpoints.has(key)) {
      this.breakpoints.delete(key);
      if (this.breakpointResumeAddress === key) this.breakpointResumeAddress = null;
      return false;
    }
    this.breakpoints.add(key);
    return true;
  }

  clearBreakpoints() {
    this.breakpoints.clear();
    this.breakpointResumeAddress = null;
  }

  toggleAllBreakpoints() {
    this.breakpointsEnabled = !this.breakpointsEnabled;
    if (!this.breakpointsEnabled) this.breakpointResumeAddress = null;
    return this.breakpointsEnabled;
  }

  stop() {
    if (!this.assembled) {
      return { ok: false, message: translateText("Program is not assembled.") };
    }
    this.halted = true;
    return {
      ok: true,
      done: true,
      haltReason: "user",
      message: translateText("Execution stopped."),
      snapshot: this.getSnapshot()
    };
  }

  getSyscallMatrix() {
    return getReferenceSyscallMatrix().map((entry) => ({ ...entry }));
  }

  auditSyscallMatrix() {
    const matrix = this.getSyscallMatrix();
    const missingInWeb = matrix.filter((entry) => entry.implementedInWeb !== true);
    const constructorMismatches = matrix.filter((entry) => (
      (Number.isFinite(entry.constructorNumber) && entry.constructorNumber !== entry.number)
      || (entry.constructorName && entry.constructorName !== entry.name)
    ));
    return {
      total: matrix.length,
      implemented: matrix.length - missingInWeb.length,
      missingInWeb,
      constructorMismatches
    };
  }

  hasDynamicInstruction(address) {
    return this.settings.selfModifyingCode === true && this.isTextAddress(address)
      && (this.zeroTextWords.has(address)
        || this.memoryWords.has(address)
        || this.memoryBytes.has(address)
        || this.memoryBytes.has((address + 1) >>> 0)
        || this.memoryBytes.has((address + 2) >>> 0)
        || this.memoryBytes.has((address + 3) >>> 0));
  }

  hasInstructionAt(address) {
    const addr = address >>> 0;
    const assembled = this.program.textRowByAddress?.has(addr)
      ?? this.program.textRows.some((row) => row.address === addr);
    if (assembled) return true;
    if (this.hasDynamicInstruction(addr)) return true;
    if (this.system?.isMmuActive?.() || this.system?.isPrivilegeActive?.()) {
      const tx = this.system.translateAddress(addr, "fetch");
      if (!tx.ok) return true; // Let step() fetch & raise the exact TLB/privilege fault.
      if (this.program.physicalTextRowByAddress?.has(tx.paddr)) return true;
      if (this.memoryWords.has(tx.paddr) || this.zeroTextWords.has(tx.paddr)) return true;
    }
    return false;
  }

  canUseCompiledExecution() {
    return this.compiledText !== null
      && !this.system?.isAnyActive?.()
      && this.step === PROTO_STEP
      && this.executeInstruction === PROTO_EXECUTE_INSTRUCTION
      && this.captureState === PROTO_CAPTURE_STATE
      && this.branchTarget === PROTO_BRANCH_TARGET
      && this.resolveLabelAddress === PROTO_RESOLVE_LABEL_ADDRESS
      && this.resolveExecutionMemoryOperand === PROTO_RESOLVE_EXECUTION_MEMORY_OPERAND
      && this.resolvePreparedFloatRegisterOperand === PROTO_RESOLVE_PREPARED_FLOAT_REGISTER_OPERAND
      && this.setRegisterValue === PROTO_SET_REGISTER_VALUE
      && this.recordIndexedUndo === PROTO_RECORD_INDEXED_UNDO
      && this.recordMemoryChange === PROTO_RECORD_MEMORY_CHANGE
      && this.getActiveUndoJournals === PROTO_GET_ACTIVE_UNDO_JOURNALS
      && this.getByte === PROTO_GET_BYTE
      && this.getBackstepHistoryPolicy === PROTO_GET_BACKSTEP_HISTORY_POLICY
      && this.readWord === PROTO_READ_WORD
      && this.writeWord === PROTO_WRITE_WORD
      && this.syncWordCache === PROTO_SYNC_WORD_CACHE
      && this.ensureMemoryWordWriteCapacity === PROTO_ENSURE_MEM_WORD_CAP
      && this.setCop1Value === PROTO_SET_COP1_VALUE
      && this.setConditionFlag === PROTO_SET_CONDITION_FLAG;
  }

  _execCompiledMemorySlow(opId, addr, dst, prevState, prevLastMemWrite) {
    const regs = this.registers;
    const cop1 = this.cop1Registers;
    const prevHeapMapped = this.reservedHeapMappedBytes;
    const prevLl = this.llReservationAddress;
    const prevBitmap = this.bitmapMmioConfig;
    this.lastMemoryWriteAddress = null;
    let exceptionResult = null;
    try {
      if (opId === OP_LW) writeCompiledReg(regs, prevState, dst, this.readWord(addr));
      else if (opId === OP_SW) this.writeWord(addr, regs[dst]);
      else if (opId === OP_LB) writeCompiledReg(regs, prevState, dst, this.readByte(addr, true));
      else if (opId === OP_LBU) writeCompiledReg(regs, prevState, dst, this.readByte(addr, false));
      else if (opId === OP_SB) this.writeByte(addr, regs[dst]);
      else if (opId === OP_LH) writeCompiledReg(regs, prevState, dst, this.readHalf(addr, true));
      else if (opId === OP_LHU) writeCompiledReg(regs, prevState, dst, this.readHalf(addr, false));
      else if (opId === OP_SH) this.writeHalf(addr, regs[dst]);
      else if (opId === OP_LWC1) writeCompiledCop1(cop1, prevState, dst, this.readWord(addr));
      else if (opId === OP_SWC1) this.writeWord(addr, cop1[dst]);
      else if (opId === OP_LDC1) {
        const { lowWord, highWord } = this.readDoubleWords(addr);
        writeCompiledCop1(cop1, prevState, dst, lowWord);
        writeCompiledCop1(cop1, prevState, dst + 1, highWord);
      } else {
        this.writeDoubleWords(addr, cop1[dst], cop1[dst + 1]);
      }
    } catch (error) {
      const writeOp = opId === OP_SW || opId === OP_SB || opId === OP_SH || opId === OP_SWC1 || opId === OP_SDC1;
      exceptionResult = this.raiseException(
        writeOp ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD,
        error?.message ?? translateText("memory exception"),
        addr
      );
    }
    if (prevState !== null) {
      if (prevLastMemWrite !== this.lastMemoryWriteAddress) prevState.mw = prevLastMemWrite;
      if (prevHeapMapped !== this.reservedHeapMappedBytes) prevState.hm = prevHeapMapped;
      if (prevLl !== this.llReservationAddress) prevState.ll = prevLl;
      if (prevBitmap !== this.bitmapMmioConfig && !bitmapMmioConfigsEqual(prevBitmap, this.bitmapMmioConfig)) {
        prevState.bc = cloneBitmapMmioConfig(prevBitmap);
        prevState.estimatedBytes += 64;
        prevState.isSimple = false;
      }
    }
    return exceptionResult;
  }

  runCompiledBatch(maxBatchSteps) {
    const ct = this.compiledText;
    const base = ct.base;
    const end = ct.end;
    const opIds = ct.opIds;
    const aArr = ct.a;
    const bArr = ct.b;
    const cArr = ct.c;
    const immArr = ct.imm;
    const targetArr = ct.target;
    const flagsArr = ct.flags;
    const wordsArr = ct.machineWords;
    const rowsArr = ct.rows;
    const regs = this.registers;
    const cop1 = this.cop1Registers;
    const f32 = this._cop1Float32;
    const f64 = this._cop1Float64;
    const fpuFlags = this.fpuConditionFlags;
    const history = this.executionHistory;
    const policy = this.backstepHistoryPolicy || this.getBackstepHistoryPolicy();
    const maxBacksteps = policy.maxBacksteps;
    const recordHistory = maxBacksteps > 0;
    if (!recordHistory && (history.count !== 0 || history.bytes !== 0)) {
      this.clearExecutionHistory();
    }
    const hasObservers = this.instructionObservers.size > 0;
    const strictMode = this.settings?.strictMarsCompatibility === true;
    let hasMemObs = this.memoryAccessObservers.size > 0;
    let memObsMin = this._memObsMin;
    let memObsMax = this._memObsMax;
    let fastMemAllowed = !strictMode && this.activeRuntimeMemoryAccesses === null;
    const strictEntry = getStrictMemoryRangesEntry(this.memoryMap);
    const textStart = strictEntry.textStart;
    const textEnd = strictEntry.textEnd;
    const ktextStart = strictEntry.ktextStart;
    const ktextEnd = strictEntry.ktextEnd;
    const heapBase = this.memoryMap.heapBase >>> 0;
    let heapLimit = this.heapPointer >>> 0;
    const mmioBase = (this.memoryMap?.mmioBase ?? DEFAULT_MEMORY_MAP.mmioBase) >>> 0;
    const bitmapCmdAddr = (mmioBase + BITMAP_MMIO_PROTOCOL.offsets.command) >>> 0;
    let memHeadroom = -1;
    let memPagesRef = this._memPages;
    let dirtyPages = this._dirtyMemPages;
    if (!Array.isArray(dirtyPages)) {
      dirtyPages = [];
      this._dirtyMemPages = dirtyPages;
    }
    let lastPageIdx = -1;
    let lastPage = null;
    let lastPageWords = null;

    let histEntries = history.entries;
    let histSizes = history.entrySizes;
    let histHead = history.head;
    let histCount = history.count;
    let histCap = history.capacity;
    let histBytes = history.bytes;

    let pc = this.pc >>> 0;
    let steps = this.steps;
    let lastMemWrite = this.lastMemoryWriteAddress;
    let batchExecuted = 0;
    let batchReads = 0;
    let batchWrites = 0;
    let batchReadBytes = 0;
    let batchWriteBytes = 0;
    let lastExecutedPc = pc;
    let lastExecutedIdx = -1;

    while (batchExecuted < maxBatchSteps) {
      if (pc < base || pc >= end || (pc & 3) !== 0) break;
      const idx = (pc - base) >>> 2;
      const opId = opIds[idx];
      if (opId === OP_FALLBACK || (flagsArr[idx] & COMPILED_FLAG_VALID) === 0) break;

      let prevState = null;
      let recycled = null;
      const iterInitialLastMemWrite = lastMemWrite;
      if (recordHistory) {
        if (histCount === maxBacksteps && histCap === maxBacksteps) {
          const candidate = histEntries[histHead];
          if (candidate !== null && candidate !== undefined && candidate.isSimple === true) {
            recycled = candidate;
            candidate.pc = pc;
            candidate.steps = steps;
            candidate.p = pc;
            candidate.s = steps;
            candidate.halted = this.halted;
            candidate.fpuControlStatus = this.fpuControlStatus | 0;
            candidate.heapPointer = this.heapPointer >>> 0;
            candidate.reservedHeapMappedBytes = this.reservedHeapMappedBytes;
            candidate.delayedBranchTarget = this.delayedBranchTarget == null ? null : (this.delayedBranchTarget >>> 0);
            candidate.delayedBranchAddress = this.delayedBranchAddress == null ? null : (this.delayedBranchAddress >>> 0);
            candidate.llReservationAddress = this.llReservationAddress == null ? null : (this.llReservationAddress >>> 0);
            candidate.stdinClosed = this.stdinClosed === true;
            candidate.nextImageHandleId = this.nextImageHandleId | 0;
            candidate.bitmapMmioConfig = this.bitmapMmioConfig;
            candidate.pendingExternalInterrupt = this.pendingExternalInterrupt | 0;
            candidate.lastMemoryWriteAddress = lastMemWrite;
            candidate.r0i = -1;
            candidate.r0v = 0;
            candidate.r = null;
            if (candidate.f0i >= 0) {
              candidate.f0i = -1;
              candidate.f0v = 0;
              candidate.f1i = -1;
              candidate.f1v = 0;
              candidate.c1 = null;
            }
            candidate.m0n = 0;
            candidate.m = null;
            candidate.memoryChanges = null;
            candidate.h = undefined;
            candidate.fc = undefined;
            candidate.hp = undefined;
            candidate.hm = undefined;
            candidate.db = undefined;
            candidate.da = undefined;
            candidate.ll = undefined;
            candidate.mw = undefined;
            candidate.si = undefined;
            candidate.xi = undefined;
            candidate.ni = undefined;
            candidate.bc = undefined;
            candidate.estimatedBytes = 128;
            prevState = candidate;
          }
        }
        if (prevState === null) {
          this.pc = pc;
          this.steps = steps;
          this.lastMemoryWriteAddress = lastMemWrite;
          prevState = new CapturedMachineState(this, true);
        }
      }

      const dst = aArr[idx];
      const srcB = bArr[idx];
      const srcC = cArr[idx];
      const imm = immArr[idx];
      let nextPc = (pc + 4) >>> 0;
      let controlTransferTarget;
      let exceptionResult = null;
      let touchedMemory = false;

      switch (opId) {
        case OP_NOP:
          break;
        case OP_ADDI: {
          const av = regs[srcB] | 0;
          const sum = (av + imm) | 0;
          if (((av ^ sum) & (imm ^ sum)) < 0) {
            if (dirtyPages.length > 0) this._flushDirtyMemPages();
            history.head = histHead;
            history.count = histCount;
            history.bytes = histBytes;
            this.pc = pc;
            this.steps = steps;
            this.activeHistoryJournal = prevState;
            exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
          } else if (dst > 0 && regs[dst] !== sum) {
            if (prevState !== null) {
              prevState.r0i = dst;
              prevState.r0v = regs[dst] | 0;
              prevState.estimatedBytes = 144;
            }
            regs[dst] = sum;
          }
          break;
        }
        case OP_ADDIU:
          if (dst > 0) {
            const val = (regs[srcB] + imm) | 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_ANDI:
          if (dst > 0) {
            const val = regs[srcB] & imm;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_ORI:
          if (dst > 0) {
            const val = regs[srcB] | imm;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_XORI:
          if (dst > 0) {
            const val = regs[srcB] ^ imm;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SLTI:
          if (dst > 0) {
            const val = (regs[srcB] | 0) < imm ? 1 : 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SLTIU:
          if (dst > 0) {
            const val = (regs[srcB] >>> 0) < (imm >>> 0) ? 1 : 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_LUI:
          if (dst > 0 && regs[dst] !== imm) {
            if (prevState !== null) {
              prevState.r0i = dst;
              prevState.r0v = regs[dst] | 0;
              prevState.estimatedBytes = 144;
            }
            regs[dst] = imm;
          }
          break;
        case OP_ADD: {
          const av = regs[srcB] | 0;
          const bv = regs[srcC] | 0;
          const sum = (av + bv) | 0;
          if (((av ^ sum) & (bv ^ sum)) < 0) {
            if (dirtyPages.length > 0) this._flushDirtyMemPages();
            history.head = histHead;
            history.count = histCount;
            history.bytes = histBytes;
            this.pc = pc;
            this.steps = steps;
            this.activeHistoryJournal = prevState;
            exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
          } else if (dst > 0 && regs[dst] !== sum) {
            if (prevState !== null) {
              prevState.r0i = dst;
              prevState.r0v = regs[dst] | 0;
              prevState.estimatedBytes = 144;
            }
            regs[dst] = sum;
          }
          break;
        }
        case OP_ADDU:
          if (dst > 0) {
            const val = (regs[srcB] + regs[srcC]) | 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SUB: {
          const av = regs[srcB] | 0;
          const bv = regs[srcC] | 0;
          const diff = (av - bv) | 0;
          if (((av ^ bv) & (av ^ diff)) < 0) {
            if (dirtyPages.length > 0) this._flushDirtyMemPages();
            history.head = histHead;
            history.count = histCount;
            history.bytes = histBytes;
            this.pc = pc;
            this.steps = steps;
            this.activeHistoryJournal = prevState;
            exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
          } else if (dst > 0 && regs[dst] !== diff) {
            if (prevState !== null) {
              prevState.r0i = dst;
              prevState.r0v = regs[dst] | 0;
              prevState.estimatedBytes = 144;
            }
            regs[dst] = diff;
          }
          break;
        }
        case OP_SUBU:
          if (dst > 0) {
            const val = (regs[srcB] - regs[srcC]) | 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_AND:
          if (dst > 0) {
            const val = regs[srcB] & regs[srcC];
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_OR:
          if (dst > 0) {
            const val = regs[srcB] | regs[srcC];
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_XOR:
          if (dst > 0) {
            const val = regs[srcB] ^ regs[srcC];
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_NOR:
          if (dst > 0) {
            const val = ~(regs[srcB] | regs[srcC]);
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SLT:
          if (dst > 0) {
            const val = (regs[srcB] | 0) < (regs[srcC] | 0) ? 1 : 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SLTU:
          if (dst > 0) {
            const val = (regs[srcB] >>> 0) < (regs[srcC] >>> 0) ? 1 : 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_MUL: {
          const av = regs[srcB] | 0;
          const bv = regs[srcC] | 0;
          const lo = Math.imul(av, bv);
          writeCompiledReg(regs, prevState, 32, mulSignedHi32(av, bv));
          writeCompiledReg(regs, prevState, 33, lo);
          writeCompiledReg(regs, prevState, dst, lo);
          break;
        }
        case OP_MOVN:
          if ((regs[srcC] | 0) !== 0) writeCompiledReg(regs, prevState, dst, regs[srcB]);
          break;
        case OP_MOVZ:
          if ((regs[srcC] | 0) === 0) writeCompiledReg(regs, prevState, dst, regs[srcB]);
          break;
        case OP_CLZ:
          writeCompiledReg(regs, prevState, dst, Math.clz32(regs[srcB] >>> 0));
          break;
        case OP_CLO:
          writeCompiledReg(regs, prevState, dst, Math.clz32(~(regs[srcB] >>> 0)));
          break;
        case OP_SLL:
          if (dst > 0) {
            const val = (regs[srcB] << imm) | 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SRL:
          if (dst > 0) {
            const val = (regs[srcB] >>> imm) | 0;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SRA:
          if (dst > 0) {
            const val = regs[srcB] >> imm;
            if (regs[dst] !== val) {
              if (prevState !== null) {
                prevState.r0i = dst;
                prevState.r0v = regs[dst] | 0;
                prevState.estimatedBytes = 144;
              }
              regs[dst] = val;
            }
          }
          break;
        case OP_SLLV:
          writeCompiledReg(regs, prevState, dst, (regs[srcB] << (regs[srcC] & 0x1f)) | 0);
          break;
        case OP_SRLV:
          writeCompiledReg(regs, prevState, dst, (regs[srcB] >>> (regs[srcC] & 0x1f)) | 0);
          break;
        case OP_SRAV:
          writeCompiledReg(regs, prevState, dst, regs[srcB] >> (regs[srcC] & 0x1f));
          break;
        case OP_BEQ:
          if (regs[dst] === regs[srcB]) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BNE:
          if (regs[dst] !== regs[srcB]) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BGTZ:
          if ((regs[dst] | 0) > 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BLEZ:
          if ((regs[dst] | 0) <= 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BLTZ:
          if ((regs[dst] | 0) < 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BGEZ:
          if ((regs[dst] | 0) >= 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_J:
          controlTransferTarget = targetArr[idx];
          nextPc = controlTransferTarget;
          break;
        case OP_JAL: {
          const link = (pc + 4) | 0;
          if (regs[31] !== link) {
            if (prevState !== null) {
              prevState.r0i = 31;
              prevState.r0v = regs[31] | 0;
              prevState.estimatedBytes = 144;
            }
            regs[31] = link;
          }
          controlTransferTarget = targetArr[idx];
          nextPc = controlTransferTarget;
          break;
        }
        case OP_JR:
          controlTransferTarget = regs[srcB] >>> 0;
          nextPc = controlTransferTarget;
          break;
        case OP_JALR:
          controlTransferTarget = regs[srcB] >>> 0;
          writeCompiledReg(regs, prevState, dst, (pc + 4) | 0);
          nextPc = controlTransferTarget;
          break;
        case OP_LW:
        case OP_SW:
        case OP_LB:
        case OP_LBU:
        case OP_SB:
        case OP_LH:
        case OP_LHU:
        case OP_SH:
        case OP_LWC1:
        case OP_SWC1:
        case OP_LDC1:
        case OP_SDC1: {
          const addr = ((flagsArr[idx] & COMPILED_FLAG_ABS_ADDR) !== 0
            ? targetArr[idx]
            : ((regs[srcB] + imm) >>> 0)) >>> 0;
          if (fastMemAllowed && (!hasMemObs || (addr + 7) < memObsMin || addr > memObsMax)) {
            if (opId === OP_LW || opId === OP_LWC1) {
              if ((addr & 3) === 0) {
                const pageIdx = addr >>> 12;
                if (pageIdx !== lastPageIdx) {
                  lastPage = this._getOrLoadMemPage(pageIdx);
                  lastPageIdx = pageIdx;
                  lastPageWords = lastPage.words;
                }
                const wordVal = lastPageWords[(addr >>> 2) & 1023] | 0;
                batchReads += 1;
                batchReadBytes += 4;
                if (opId === OP_LW) writeCompiledReg(regs, prevState, dst, wordVal);
                else writeCompiledCop1(cop1, prevState, dst, wordVal);
                break;
              }
            } else if (opId === OP_SW || opId === OP_SWC1) {
              const inHeap = addr >= heapBase && addr <= 0xfffffffb && (addr + 4) <= heapLimit;
              const outHeap = addr <= 0xfffffffb && ((addr + 4) <= heapBase || addr >= heapLimit);
              if (!inHeap && outHeap && memHeadroom < 0) {
                memHeadroom = this.getMaxMemoryBytes() - this.getAccountedMemoryUsageBytes();
              }
              if (
                (addr & 3) === 0
                && addr !== bitmapCmdAddr
                && this.llReservationAddress === null
                && addr <= 0xfffffffb
                && (addr + 4 <= textStart || addr >= textEnd)
                && (addr + 4 <= ktextStart || addr >= ktextEnd)
                && (inHeap || (outHeap && memHeadroom >= 4))
              ) {
                const pageIdx = addr >>> 12;
                if (pageIdx !== lastPageIdx) {
                  lastPage = this._getOrLoadMemPage(pageIdx);
                  lastPageIdx = pageIdx;
                  lastPageWords = lastPage.words;
                }
                const wordIdx = (addr >>> 2) & 1023;
                const oldWord = lastPageWords[wordIdx] | 0;
                const writeVal = (opId === OP_SW ? regs[dst] : cop1[dst]) | 0;
                if (oldWord !== writeVal) {
                  if (prevState !== null) {
                    recordWordDeltaToJournal(prevState, addr, oldWord >>> 0, writeVal >>> 0);
                  }
                  lastPageWords[wordIdx] = writeVal;
                  const dirtyIdx = wordIdx >>> 5;
                  const dirtyBit = 1 << (wordIdx & 31);
                  if ((lastPage.dirty[dirtyIdx] & dirtyBit) === 0) {
                    lastPage.dirty[dirtyIdx] |= dirtyBit;
                    if (!lastPage.hasDirty) {
                      lastPage.hasDirty = true;
                      dirtyPages.push(lastPage);
                    }
                  }
                  if (!inHeap) {
                    const oldU = oldWord >>> 0;
                    const newU = writeVal >>> 0;
                    if (((oldU & 0xff) === 0) !== ((newU & 0xff) === 0)) memHeadroom -= (newU & 0xff) !== 0 ? 1 : -1;
                    if (((oldU & 0xff00) === 0) !== ((newU & 0xff00) === 0)) memHeadroom -= (newU & 0xff00) !== 0 ? 1 : -1;
                    if (((oldU & 0xff0000) === 0) !== ((newU & 0xff0000) === 0)) memHeadroom -= (newU & 0xff0000) !== 0 ? 1 : -1;
                    if (((oldU & 0xff000000) === 0) !== ((newU & 0xff000000) === 0)) memHeadroom -= (newU & 0xff000000) !== 0 ? 1 : -1;
                  }
                }
                touchedMemory = true;
                batchWrites += 1;
                batchWriteBytes += 4;
                lastMemWrite = addr;
                if (prevState !== null && iterInitialLastMemWrite !== lastMemWrite) prevState.mw = iterInitialLastMemWrite;
                break;
              }
            } else if (opId === OP_LB || opId === OP_LBU) {
              const pageIdx = addr >>> 12;
              if (pageIdx !== lastPageIdx) {
                lastPage = this._getOrLoadMemPage(pageIdx);
                lastPageIdx = pageIdx;
                lastPageWords = lastPage.words;
              }
              const b = (lastPageWords[(addr >>> 2) & 1023] >>> ((addr & 3) << 3)) & 0xff;
              batchReads += 1;
              batchReadBytes += 1;
              writeCompiledReg(regs, prevState, dst, opId === OP_LB ? ((b << 24) >> 24) : b);
              break;
            } else if (opId === OP_LH || opId === OP_LHU) {
              if ((addr & 1) === 0) {
                const pageIdx = addr >>> 12;
                if (pageIdx !== lastPageIdx) {
                  lastPage = this._getOrLoadMemPage(pageIdx);
                  lastPageIdx = pageIdx;
                  lastPageWords = lastPage.words;
                }
                const h = (lastPageWords[(addr >>> 2) & 1023] >>> ((addr & 2) << 3)) & 0xffff;
                batchReads += 1;
                batchReadBytes += 2;
                writeCompiledReg(regs, prevState, dst, opId === OP_LH ? ((h << 16) >> 16) : h);
                break;
              }
            } else if (opId === OP_SB || opId === OP_SH) {
              const isHalf = opId === OP_SH;
              const width = isHalf ? 2 : 1;
              if ((!isHalf || (addr & 1) === 0) && this.llReservationAddress === null) {
                const endAddr = addr + width;
                const inHeap = addr >= heapBase && endAddr <= heapLimit && endAddr <= 0xffffffff;
                const outHeap = endAddr <= 0xffffffff && (endAddr <= heapBase || addr >= heapLimit);
                if (!inHeap && outHeap && memHeadroom < 0) {
                  memHeadroom = this.getMaxMemoryBytes() - this.getAccountedMemoryUsageBytes();
                }
                if (
                  (endAddr <= textStart || addr >= textEnd)
                  && (endAddr <= ktextStart || addr >= ktextEnd)
                  && (endAddr <= bitmapCmdAddr || addr >= (bitmapCmdAddr + 4))
                  && (inHeap || (outHeap && memHeadroom >= width))
                ) {
                  const pageIdx = addr >>> 12;
                  if (pageIdx !== lastPageIdx) {
                    lastPage = this._getOrLoadMemPage(pageIdx);
                    lastPageIdx = pageIdx;
                    lastPageWords = lastPage.words;
                  }
                  const wordIdx = (addr >>> 2) & 1023;
                  const wordAddr = (addr & ~3) >>> 0;
                  const oldWord = lastPageWords[wordIdx] | 0;
                  const shift = (addr & (isHalf ? 2 : 3)) << 3;
                  const mask = (isHalf ? 0xffff : 0xff) << shift;
                  const writeVal = ((oldWord & ~mask) | (((regs[dst] & (isHalf ? 0xffff : 0xff)) << shift))) | 0;
                  if (oldWord !== writeVal) {
                    if (prevState !== null) {
                      recordWordDeltaToJournal(prevState, wordAddr, oldWord >>> 0, writeVal >>> 0);
                    }
                    lastPageWords[wordIdx] = writeVal;
                    const dirtyIdx = wordIdx >>> 5;
                    const dirtyBit = 1 << (wordIdx & 31);
                    if ((lastPage.dirty[dirtyIdx] & dirtyBit) === 0) {
                      lastPage.dirty[dirtyIdx] |= dirtyBit;
                      if (!lastPage.hasDirty) {
                        lastPage.hasDirty = true;
                        dirtyPages.push(lastPage);
                      }
                    }
                    if (!inHeap) {
                      const oldU = oldWord >>> 0;
                      const newU = writeVal >>> 0;
                      if (((oldU & 0xff) === 0) !== ((newU & 0xff) === 0)) memHeadroom -= (newU & 0xff) !== 0 ? 1 : -1;
                      if (((oldU & 0xff00) === 0) !== ((newU & 0xff00) === 0)) memHeadroom -= (newU & 0xff00) !== 0 ? 1 : -1;
                      if (((oldU & 0xff0000) === 0) !== ((newU & 0xff0000) === 0)) memHeadroom -= (newU & 0xff0000) !== 0 ? 1 : -1;
                      if (((oldU & 0xff000000) === 0) !== ((newU & 0xff000000) === 0)) memHeadroom -= (newU & 0xff000000) !== 0 ? 1 : -1;
                    }
                  }
                  touchedMemory = true;
                  batchWrites += 1;
                  batchWriteBytes += width;
                  lastMemWrite = addr;
                  if (prevState !== null && iterInitialLastMemWrite !== lastMemWrite) prevState.mw = iterInitialLastMemWrite;
                  break;
                }
              }
            } else if (opId === OP_LDC1) {
              if ((addr & 7) === 0 && (addr & 4095) <= 4088) {
                const pageIdx = addr >>> 12;
                if (pageIdx !== lastPageIdx) {
                  lastPage = this._getOrLoadMemPage(pageIdx);
                  lastPageIdx = pageIdx;
                  lastPageWords = lastPage.words;
                }
                const wordIdx = (addr >>> 2) & 1023;
                batchReads += 1;
                batchReadBytes += 8;
                writeCompiledCop1(cop1, prevState, dst, lastPageWords[wordIdx]);
                writeCompiledCop1(cop1, prevState, dst + 1, lastPageWords[wordIdx + 1]);
                break;
              }
            }
          }
          if (dirtyPages.length > 0) this._flushDirtyMemPages();
          history.head = histHead;
          history.count = histCount;
          history.bytes = histBytes;
          touchedMemory = true;
          this.pc = pc;
          this.steps = steps;
          this.activeHistoryJournal = prevState;
          exceptionResult = this._execCompiledMemorySlow(opId, addr, dst, prevState, lastMemWrite);
          lastMemWrite = this.lastMemoryWriteAddress;
          memHeadroom = -1;
          heapLimit = this.heapPointer >>> 0;
          if (this._memPages !== memPagesRef) {
            memPagesRef = this._memPages;
            lastPageIdx = -1;
            lastPage = null;
            lastPageWords = null;
          }
          break;
        }
        case OP_BC1T:
          if (fpuFlags[dst & 7] !== 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        case OP_BC1F:
          if (fpuFlags[dst & 7] === 0) {
            controlTransferTarget = targetArr[idx];
            nextPc = controlTransferTarget;
          }
          break;
        default:
          if (opId >= OP_MFC1) {
            execCompiledFpuOp(opId, dst, srcB, srcC, regs, cop1, f32, f64, fpuFlags, prevState);
          }
          break;
        case OP_MFHI:
          writeCompiledReg(regs, prevState, dst, regs[32]);
          break;
        case OP_MFLO:
          writeCompiledReg(regs, prevState, dst, regs[33]);
          break;
        case OP_MTHI:
          writeCompiledReg(regs, prevState, 32, regs[srcB]);
          break;
        case OP_MTLO:
          writeCompiledReg(regs, prevState, 33, regs[srcB]);
          break;
        case OP_MULT: {
          const av = regs[dst] | 0;
          const bv = regs[srcB] | 0;
          writeCompiledReg(regs, prevState, 32, mulSignedHi32(av, bv));
          writeCompiledReg(regs, prevState, 33, Math.imul(av, bv));
          break;
        }
        case OP_MULTU: {
          const av = regs[dst] | 0;
          const bv = regs[srcB] | 0;
          writeCompiledReg(regs, prevState, 32, mulUnsignedHi32(av, bv));
          writeCompiledReg(regs, prevState, 33, Math.imul(av, bv));
          break;
        }
        case OP_DIV: {
          const bv = regs[srcB] | 0;
          if (bv !== 0) {
            const av = regs[dst] | 0;
            writeCompiledReg(regs, prevState, 33, divSignedQuot32(av, bv));
            writeCompiledReg(regs, prevState, 32, divSignedRem32(av, bv));
          }
          break;
        }
        case OP_DIVU: {
          const bv = regs[srcB] >>> 0;
          if (bv !== 0) {
            const av = regs[dst] >>> 0;
            writeCompiledReg(regs, prevState, 33, divUnsignedQuot32(av, bv));
            writeCompiledReg(regs, prevState, 32, divUnsignedRem32(av, bv));
          }
          break;
        }
      }

      if (!touchedMemory && lastMemWrite !== null) {
        if (prevState !== null) prevState.mw = lastMemWrite;
        lastMemWrite = null;
      }

      if (regs[0] !== 0) regs[0] = 0;
      steps += 1;
      lastExecutedPc = pc;
      lastExecutedIdx = idx;

      if (exceptionResult !== null) {
        if (dirtyPages.length > 0) this._flushDirtyMemPages();
        history.head = histHead;
        history.count = histCount;
        history.bytes = histBytes;
        this.delayedBranchTarget = null;
        this.delayedBranchAddress = null;
        if (typeof exceptionResult.nextPc === "number") nextPc = exceptionResult.nextPc >>> 0;
        if (exceptionResult.halt) this.halted = true;
        this.pc = nextPc >>> 0;
        this.steps = steps;
        this.lastMemoryWriteAddress = lastMemWrite;
        if (hasObservers) {
          let statement = ct.statements[idx];
          if (statement === undefined) {
            statement = decodeInstructionWordToStatement(wordsArr[idx], pc) ?? "";
            ct.statements[idx] = statement;
          }
          this.notifyInstructionObservers({
            type: "instruction",
            executedAddress: pc,
            executedInstruction: statement,
            controlTransferTarget,
            controlTransferPending: false,
            machineWord: wordsArr[idx],
            exception: exceptionResult.exception === true,
            interrupt: false,
            haltReason: exceptionResult.haltReason
          });
        }
        if (prevState !== null) {
          const finalized = this.finalizeCapturedState(prevState);
          if (recycled !== null) history.commitRecycledSlot(finalized, maxBacksteps);
          else history.record(finalized, maxBacksteps);
        }
        this.activeHistoryJournal = null;
        const resultObj = {
          ok: true,
          done: this.halted,
          exception: exceptionResult.exception === true,
          haltReason: exceptionResult.haltReason,
          executedAddress: pc,
          message: exceptionResult.message
        };
        if (exceptionResult.faultGroup) {
          resultObj.faultGroup = exceptionResult.faultGroup;
          resultObj.faultDetail = exceptionResult.faultDetail;
        }
        if (this.halted || exceptionResult.haltReason) {
          return { executed: batchExecuted, stopped: true, lastResult: resultObj };
        }
        return { executed: batchExecuted + 1, stopped: false, lastResult: resultObj };
      }

      if (this.delayedBranchTarget !== null || this.delayedBranchAddress !== null) {
        this.delayedBranchTarget = null;
        this.delayedBranchAddress = null;
      }

      if ((nextPc & 3) !== 0) {
        if (dirtyPages.length > 0) this._flushDirtyMemPages();
        history.head = histHead;
        history.count = histCount;
        history.bytes = histBytes;
        this.pc = nextPc >>> 0;
        this.steps = steps;
        this.lastMemoryWriteAddress = lastMemWrite;
        this.activeHistoryJournal = prevState;
        const fetchException = this.raiseException(
          EXCEPTION_CODES.ADDRESS_LOAD,
          translateText("Address not aligned on word boundary: {address}", { address: toHex(nextPc >>> 0) }),
          nextPc >>> 0,
          "run_instruction_fetch"
        );
        this.delayedBranchTarget = null;
        this.delayedBranchAddress = null;
        if (typeof fetchException.nextPc === "number") this.pc = fetchException.nextPc >>> 0;
        if (fetchException.halt) this.halted = true;
        if (hasObservers) {
          let statement = ct.statements[idx];
          if (statement === undefined) {
            statement = decodeInstructionWordToStatement(wordsArr[idx], pc) ?? "";
            ct.statements[idx] = statement;
          }
          this.notifyInstructionObservers({
            type: "instruction",
            executedAddress: pc,
            executedInstruction: statement,
            controlTransferTarget,
            controlTransferPending: false,
            machineWord: wordsArr[idx],
            exception: fetchException.exception === true,
            interrupt: false,
            haltReason: fetchException.haltReason
          });
        }
        if (prevState !== null) {
          const finalized = this.finalizeCapturedState(prevState);
          if (recycled !== null) history.commitRecycledSlot(finalized, maxBacksteps);
          else history.record(finalized, maxBacksteps);
        }
        this.activeHistoryJournal = null;
        const resultObj = {
          ok: true,
          done: this.halted,
          exception: fetchException.exception === true,
          haltReason: fetchException.haltReason,
          executedAddress: pc,
          message: fetchException.message
        };
        if (fetchException.faultGroup) {
          resultObj.faultGroup = fetchException.faultGroup;
          resultObj.faultDetail = fetchException.faultDetail;
        }
        if (this.halted || fetchException.haltReason) {
          return { executed: batchExecuted, stopped: true, lastResult: resultObj };
        }
        return { executed: batchExecuted + 1, stopped: false, lastResult: resultObj };
      }

      const inBounds = nextPc >= base && nextPc < end;
      const hasNext = (inBounds && ((flagsArr[(nextPc - base) >>> 2] & COMPILED_FLAG_VALID) !== 0))
        || this.hasInstructionAt(nextPc);
      if (!hasNext) {
        if (dirtyPages.length > 0) this._flushDirtyMemPages();
        history.head = histHead;
        history.count = histCount;
        history.bytes = histBytes;
        this.halted = true;
        if (prevState !== null) prevState.h = false;
        this.pc = nextPc;
        this.steps = steps;
        this.lastMemoryWriteAddress = lastMemWrite;
        if (hasObservers) {
          let statement = ct.statements[idx];
          if (statement === undefined) {
            statement = decodeInstructionWordToStatement(wordsArr[idx], pc) ?? "";
            ct.statements[idx] = statement;
          }
          this.notifyInstructionObservers({
            type: "instruction",
            executedAddress: pc,
            executedInstruction: statement,
            controlTransferTarget,
            controlTransferPending: false,
            machineWord: wordsArr[idx],
            exception: false,
            interrupt: false,
            haltReason: "cliff"
          }, true);
        }
        if (prevState !== null) {
          if (prevState.memoryChanges !== null) {
            mipsHistory.finishMemoryJournal(prevState);
            prevState.isSimple = false;
          }
          if (recycled !== null) {
            history.commitRecycledSlot(prevState, maxBacksteps);
          } else {
            prevState.p = pc;
            prevState.s = steps - 1;
            history.record(prevState, maxBacksteps);
          }
        }
        this.activeHistoryJournal = null;
        return {
          executed: batchExecuted,
          stopped: true,
          lastResult: {
            ok: true,
            done: true,
            exception: false,
            haltReason: "cliff",
            executedAddress: pc,
            message: translateText("Program completed.")
          }
        };
      }

      if (hasObservers) {
        if (dirtyPages.length > 0) this._flushDirtyMemPages();
        history.head = histHead;
        history.count = histCount;
        history.bytes = histBytes;
        this.pc = nextPc;
        this.steps = steps;
        this.lastMemoryWriteAddress = lastMemWrite;
        this.activeHistoryJournal = prevState;
        const preObsFpu = this.fpuControlStatus | 0;
        const preObsHeap = this.heapPointer >>> 0;
        const preObsHeapMapped = this.reservedHeapMappedBytes;
        const preObsLl = this.llReservationAddress;
        const preObsBitmap = this.bitmapMmioConfig;
        const preObsStdin = this.stdinClosed;
        const preObsNextImg = this.nextImageHandleId | 0;
        let statement = ct.statements[idx];
        if (statement === undefined) {
          statement = decodeInstructionWordToStatement(wordsArr[idx], pc) ?? "";
          ct.statements[idx] = statement;
        }
        this.notifyInstructionObservers({
          type: "instruction",
          executedAddress: pc,
          executedInstruction: statement,
          controlTransferTarget,
          controlTransferPending: false,
          machineWord: wordsArr[idx],
          exception: false,
          interrupt: false,
          haltReason: undefined
        }, true);
        if (prevState !== null) {
          if (
            recycled !== null
            && prevState.isSimple === true
            && !this.halted
            && (this.fpuControlStatus | 0) === preObsFpu
            && (this.heapPointer >>> 0) === preObsHeap
            && this.reservedHeapMappedBytes === preObsHeapMapped
            && this.llReservationAddress === preObsLl
            && this.bitmapMmioConfig === preObsBitmap
            && this.pendingExternalInterrupt === 0
            && this.stdinClosed === preObsStdin
            && (this.nextImageHandleId | 0) === preObsNextImg
            && this.delayedBranchTarget === null
            && this.delayedBranchAddress === null
            && prevState.openFiles === null
            && prevState.virtualFileSystem === null
            && prevState.randomStreams === null
            && prevState.argsRegistry === null
            && prevState.imageHandles === null
            && prevState.memoryChanges === null
          ) {
            if (iterInitialLastMemWrite !== this.lastMemoryWriteAddress) prevState.mw = iterInitialLastMemWrite;
            prevState.bitmapMmioConfig = null;
            if (history.count === maxBacksteps && history.capacity === maxBacksteps && history.entries[history.head] === prevState) {
              const head = history.head;
              const size = prevState.estimatedBytes;
              const evictedSize = history.entrySizes[head] || 0;
              history.entrySizes[head] = size;
              const nextHead = head + 1;
              history.head = nextHead === maxBacksteps ? 0 : nextHead;
              const nextBytes = history.bytes - evictedSize;
              history.bytes = (nextBytes > 0 ? nextBytes : 0) + size;
            } else {
              history.commitRecycledSlot(prevState, maxBacksteps);
            }
          } else {
            const finalized = this.finalizeCapturedState(prevState);
            if (recycled !== null) history.commitRecycledSlot(finalized, maxBacksteps);
            else this.pushExecutionHistory(finalized);
          }
        }
        this.activeHistoryJournal = null;
        histEntries = history.entries;
        histSizes = history.entrySizes;
        histHead = history.head;
        histCount = history.count;
        histCap = history.capacity;
        histBytes = history.bytes;
        pc = this.pc >>> 0;
        steps = this.steps;
        lastMemWrite = this.lastMemoryWriteAddress;
        hasMemObs = this.memoryAccessObservers.size > 0;
        memObsMin = this._memObsMin;
        memObsMax = this._memObsMax;
        fastMemAllowed = !strictMode && this.activeRuntimeMemoryAccesses === null;
        heapLimit = this.heapPointer >>> 0;
        memHeadroom = -1;
        if (this._memPages !== memPagesRef) {
          memPagesRef = this._memPages;
          lastPageIdx = -1;
          lastPage = null;
          lastPageWords = null;
        }
        batchExecuted += 1;
        if (
          this.halted
          || this.pendingExternalInterrupt !== 0
          || (this.breakpointsEnabled !== false && this.breakpoints.size > 0)
          || this.settings.delayedBranching === true
          || this.settings.selfModifyingCode === true
          || this.instructionObservers.size === 0
        ) {
          break;
        }
      } else {
        if (prevState !== null) {
          if (prevState.memoryChanges !== null) {
            mipsHistory.finishMemoryJournal(prevState);
            prevState.isSimple = false;
          }
          if ((prevState.pendingExternalInterrupt | 0) !== (this.pendingExternalInterrupt | 0)) {
            prevState.xi = prevState.pendingExternalInterrupt | 0;
            prevState.isSimple = false;
          }
          if (recycled !== null && histCount === maxBacksteps && histCap === maxBacksteps && histEntries[histHead] === recycled) {
            const size = recycled.estimatedBytes;
            const evictedSize = histSizes[histHead] || 0;
            histSizes[histHead] = size;
            const nextHead = histHead + 1;
            histHead = nextHead === maxBacksteps ? 0 : nextHead;
            const nextBytes = histBytes - evictedSize;
            histBytes = (nextBytes > 0 ? nextBytes : 0) + size;
          } else {
            history.head = histHead;
            history.count = histCount;
            history.bytes = histBytes;
            if (recycled === null) {
              prevState.p = pc;
              prevState.s = steps - 1;
              history.record(prevState, maxBacksteps);
            } else {
              history.commitRecycledSlot(prevState, maxBacksteps);
            }
            histEntries = history.entries;
            histSizes = history.entrySizes;
            histHead = history.head;
            histCount = history.count;
            histCap = history.capacity;
            histBytes = history.bytes;
          }
        }
        pc = nextPc;
        batchExecuted += 1;
        if (this.pendingExternalInterrupt !== 0) break;
      }
    }

    if (dirtyPages.length > 0) this._flushDirtyMemPages();
    history.head = histHead;
    history.count = histCount;
    history.bytes = histBytes;
    this.pc = pc;
    this.steps = steps;
    this._perfInstructions += batchExecuted;
    this._perfCompiledSteps += batchExecuted;
    this._perfMemReads += batchReads;
    this._perfMemWrites += batchWrites;
    this._perfBytesRead += batchReadBytes;
    this._perfBytesWritten += batchWriteBytes;
    this.lastMemoryWriteAddress = lastMemWrite;
    this.activeHistoryJournal = null;
    return {
      executed: batchExecuted,
      stopped: this.halted,
      lastResult: lastExecutedIdx >= 0
        ? {
            ok: true,
            done: this.halted,
            exception: false,
            haltReason: undefined,
            executedAddress: lastExecutedPc,
            messageCode: rowsArr[lastExecutedIdx] ? "executed-line" : undefined,
            message: ""
          }
        : null
    };
  }

  ensureFramebufferMirror() {
    const bm = this.bitmapMmioConfig;
    if (!bm) {
      this._fbMirror = null;
      this._fbDirtyRows = null;
      this._fbMirrorSpan = 0;
      this._fbDirtyHasRows = false;
      return null;
    }
    const cols = Math.max(1, Math.floor(bm.displayWidth / bm.unitWidth));
    const rows = Math.max(1, Math.floor(bm.displayHeight / bm.unitHeight));
    const pixels = cols * rows;
    const base = bm.baseAddress >>> 0;
    const span = pixels * 4;
    if (
      this._fbMirror
      && this._fbMirrorBase === base
      && this._fbMirrorCols === cols
      && this._fbMirrorRows === rows
    ) {
      return this._fbMirror;
    }
    const mirror = new Uint32Array(pixels);
    const mem = this.memoryWords;
    let addr = base;
    for (let i = 0; i < pixels; i += 1) {
      mirror[i] = (mem.get(addr) ?? 0) >>> 0;
      addr = (addr + 4) >>> 0;
    }
    const dirtyRows = new Uint32Array(Math.ceil(rows / 32));
    dirtyRows.fill(0xffffffff);
    this._fbMirror = mirror;
    this._fbMirrorBase = base;
    this._fbMirrorCols = cols;
    this._fbMirrorRows = rows;
    this._fbMirrorSpan = span;
    this._fbDirtyRows = dirtyRows;
    this._fbDirtyHasRows = true;
    return mirror;
  }

  markFramebufferDirty(paddr, byteLen = 4) {
    const bm = this.bitmapMmioConfig;
    if (!bm) return;
    const start = bm.baseAddress >>> 0;
    const cols = Math.max(1, Math.floor(bm.displayWidth / bm.unitWidth));
    const rows = Math.max(1, Math.floor(bm.displayHeight / bm.unitHeight));
    const span = (cols * rows) * 4;
    const offset = ((paddr >>> 0) - start) >>> 0;
    if (offset >= span) return;
    const end = Math.min(span - 1, offset + Math.max(1, byteLen | 0) - 1);
    const addrLo = (start + offset) >>> 0;
    const addrHi = (start + end) >>> 0;
    if (addrLo < this._fbDirtyMin) this._fbDirtyMin = addrLo;
    if (addrHi > this._fbDirtyMax) this._fbDirtyMax = addrHi;
    this._fbDirtySeq = (this._fbDirtySeq + 1) >>> 0;
    if (this._fbMirror && this._fbMirrorBase === start && this._fbMirrorSpan === span) {
      const wLo = offset >>> 2;
      const wHi = end >>> 2;
      const mem = this.memoryWords;
      for (let w = wLo; w <= wHi; w += 1) {
        this._fbMirror[w] = (mem.get((start + (w << 2)) >>> 0) ?? 0) >>> 0;
      }
      const rLo = (wLo / cols) | 0;
      const rHi = (wHi / cols) | 0;
      for (let r = rLo; r <= rHi; r += 1) {
        this._fbDirtyRows[r >>> 5] |= (1 << (r & 31));
      }
      this._fbDirtyHasRows = true;
    }
  }

  consumeFramebufferDirtyRange() {
    if (this._fbDirtyMax < this._fbDirtyMin) return null;
    const out = { seq: this._fbDirtySeq >>> 0, minAddr: this._fbDirtyMin >>> 0, maxAddr: this._fbDirtyMax >>> 0 };
    this._fbDirtyMin = 0xffffffff;
    this._fbDirtyMax = 0;
    return out;
  }

  consumeFramebufferDirtySnapshot() {
    const mirror = this.ensureFramebufferMirror();
    if (!mirror || !this._fbDirtyHasRows) return null;
    const rows = this._fbDirtyRows;
    const copy = new Uint32Array(rows);
    rows.fill(0);
    this._fbDirtyHasRows = false;
    this._fbDirtyMin = 0xffffffff;
    this._fbDirtyMax = 0;
    return {
      mirror,
      dirtyRows: copy,
      cols: this._fbMirrorCols,
      rows: this._fbMirrorRows,
      base: this._fbMirrorBase
    };
  }

  getFramebufferDirtySeq() {
    return this._fbDirtySeq >>> 0;
  }

  runSystemFastSlice(timeBudgetMs = 6, nowFn = null, chunkSteps = 2048) {
    const sys = this.system;
    const sc = this.systemCompiled;
    if (
      !sys
      || !sc
      || !this.assembled
      || this.halted
      || this.pendingExternalInterrupt !== 0
      || (this.breakpointsEnabled !== false && this.breakpoints.size > 0)
      || this.instructionObservers.size > 0
      || (this.memoryAccessObservers.size > 0 && (this._memObsMin < 0xc0000000 || this._memObsMax < this._memObsMin))
      || this.activeRuntimeMemoryAccesses !== null
      || this.settings.selfModifyingCode === true
      || this.delayedBranchTarget !== null
      || this.delayedBranchAddress !== null
      || !sys.isKernelMode()
      || sys.hasDeliverableInterrupt()
    ) {
      return null;
    }

    const base = sc.base;
    const end = sc.end;
    const physBase = sc.physBase;
    const physEnd = sc.physEnd;
    const ops = sc.ops;
    const rsArr = sc.rs;
    const rtArr = sc.rt;
    const rdArr = sc.rd;
    const shamtArr = sc.shamt;
    const functArr = sc.funct;
    const simmArr = sc.simm;
    const uimmArr = sc.uimm;
    const validArr = sc.valid;
    const regs = this.registers;
    const mem = this.memoryWords;
    const mbytes = this.memoryBytes;
    const mmuActive = sys.isMmuActive();
    const tickActive = sys.isTickActive();
    const sysDevActive = sys.isSystemDevicesActive();
    const mmioBase = (this.memoryMap?.mmioBase ?? DEFAULT_MEMORY_MAP.mmioBase) >>> 0;
    const sysMmioStart = (mmioBase + 0x100) >>> 0;
    const sysMmioEnd = (mmioBase + 0x420) >>> 0;
    const sysMmioInline = sysDevActive && (
      this.memoryAccessObservers.size === 0
      || (this._memObsMax >= this._memObsMin && (this._memObsMax < sysMmioStart || this._memObsMin >= sysMmioEnd))
    );
    const maxBytes = this.getMaxMemoryBytes();
    const maxWordsSafe = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.max(0, Math.floor(maxBytes / 4) - 1024) : 0x7fffffff;
    const bm = this.bitmapMmioConfig;
    const fbMirror = bm ? this.ensureFramebufferMirror() : null;
    const fbStart = fbMirror ? this._fbMirrorBase : 0;
    const fbSpan = fbMirror ? this._fbMirrorSpan : 0;
    const fbCols = fbMirror ? this._fbMirrorCols : 0;
    const fbDirtyRows = fbMirror ? this._fbDirtyRows : null;
    let fbDirtyLo = this._fbDirtyMin;
    let fbDirtyHi = this._fbDirtyMax;
    let fbDirtyBump = false;

    const hasClock = typeof nowFn === "function";
    const startedAt = hasClock ? nowFn() : 0;
    const budget = Number.isFinite(timeBudgetMs) && timeBudgetMs > 0 ? timeBudgetMs : 6;
    const chunk = Math.max(1, chunkSteps | 0);
    const maxSliceSteps = Math.min(MAX_ENGINE_GO_STEPS, Math.max(chunk, 32768));

    let pc = this.pc >>> 0;
    let steps = this.steps;
    let lastMemWrite = this.lastMemoryWriteAddress;
    let executed = 0;
    let memReads = 0;
    let memWrites = 0;
    let bytesRead = 0;
    let bytesWritten = 0;
    let pendingDelay = -1;
    let delayOrigin = 0;
    let lastExecPc = pc;
    let stopped = false;

    const syncOut = () => {
      this.pc = pc >>> 0;
      this.steps = steps;
      this._perfInstructions += executed;
      this._perfCompiledSteps += executed;
      this._perfMemReads += memReads;
      this._perfMemWrites += memWrites;
      this._perfBytesRead += bytesRead;
      this._perfBytesWritten += bytesWritten;
      this.lastMemoryWriteAddress = lastMemWrite;
      if (fbDirtyBump) {
        this._fbDirtyMin = fbDirtyLo;
        this._fbDirtyMax = fbDirtyHi;
        this._fbDirtyHasRows = true;
        this._fbDirtySeq = (this._fbDirtySeq + 1) >>> 0;
      }
      if (pendingDelay >= 0) {
        this.delayedBranchTarget = pendingDelay >>> 0;
        this.delayedBranchAddress = delayOrigin >>> 0;
      } else {
        this.delayedBranchTarget = null;
        this.delayedBranchAddress = null;
      }
      if (executed > 0 && (this.executionHistory.count !== 0 || this.executionHistory.bytes !== 0)) {
        this.clearExecutionHistory();
      }
    };

    while (executed < maxSliceSteps || (pendingDelay >= 0 && executed < maxSliceSteps + 2)) {
      if (pc < base || pc >= end || (pc & 3) !== 0) break;
      const idx = (pc - base) >>> 2;
      if (validArr[idx] === 0) break;

      const op = ops[idx];
      let branchTarget = -1;
      let isFallback = false;

      if (op === 0) {
        const fn = functArr[idx];
        const rs = rsArr[idx];
        const rt = rtArr[idx];
        const rd = rdArr[idx];
        switch (fn) {
          case 0x00: { // sll / nop
            if (rd !== 0) regs[rd] = (regs[rt] << shamtArr[idx]) | 0;
            break;
          }
          case 0x02: { // srl
            if (rd !== 0) regs[rd] = (regs[rt] >>> shamtArr[idx]) | 0;
            break;
          }
          case 0x03: { // sra
            if (rd !== 0) regs[rd] = (regs[rt] >> shamtArr[idx]) | 0;
            break;
          }
          case 0x04: { // sllv
            if (rd !== 0) regs[rd] = (regs[rt] << (regs[rs] & 31)) | 0;
            break;
          }
          case 0x06: { // srlv
            if (rd !== 0) regs[rd] = (regs[rt] >>> (regs[rs] & 31)) | 0;
            break;
          }
          case 0x07: { // srav
            if (rd !== 0) regs[rd] = (regs[rt] >> (regs[rs] & 31)) | 0;
            break;
          }
          case 0x08: { // jr
            if (pendingDelay >= 0) { isFallback = true; break; }
            branchTarget = regs[rs] >>> 0;
            break;
          }
          case 0x09: { // jalr
            if (pendingDelay >= 0) { isFallback = true; break; }
            const link = (pc + 8) >>> 0;
            branchTarget = regs[rs] >>> 0;
            if (rd !== 0) regs[rd] = link | 0;
            break;
          }
          case 0x10: { // mfhi
            if (rd !== 0) regs[rd] = regs[32] | 0;
            break;
          }
          case 0x11: { // mthi
            regs[32] = regs[rs] | 0;
            break;
          }
          case 0x12: { // mflo
            if (rd !== 0) regs[rd] = regs[33] | 0;
            break;
          }
          case 0x13: { // mtlo
            regs[33] = regs[rs] | 0;
            break;
          }
          case 0x18: { // mult
            const av = regs[rs] | 0;
            const bv = regs[rt] | 0;
            regs[33] = Math.imul(av, bv);
            regs[32] = mulSignedHi32(av, bv);
            break;
          }
          case 0x19: { // multu
            const av = regs[rs] >>> 0;
            const bv = regs[rt] >>> 0;
            regs[33] = Math.imul(av, bv);
            regs[32] = mulUnsignedHi32(av, bv);
            break;
          }
          case 0x1a: { // div
            const bv = regs[rt] | 0;
            if (bv !== 0) {
              const av = regs[rs] | 0;
              regs[33] = (av === -2147483648 && bv === -1) ? av : ((av / bv) | 0);
              regs[32] = (av === -2147483648 && bv === -1) ? 0 : ((av % bv) | 0);
            }
            break;
          }
          case 0x1b: { // divu
            const bv = regs[rt] >>> 0;
            if (bv !== 0) {
              const av = regs[rs] >>> 0;
              regs[33] = Math.trunc(av / bv) | 0;
              regs[32] = (av % bv) | 0;
            }
            break;
          }
          case 0x21: { // addu
            if (rd !== 0) regs[rd] = (regs[rs] + regs[rt]) | 0;
            break;
          }
          case 0x23: { // subu
            if (rd !== 0) regs[rd] = (regs[rs] - regs[rt]) | 0;
            break;
          }
          case 0x24: { // and
            if (rd !== 0) regs[rd] = (regs[rs] & regs[rt]) | 0;
            break;
          }
          case 0x25: { // or
            if (rd !== 0) regs[rd] = (regs[rs] | regs[rt]) | 0;
            break;
          }
          case 0x26: { // xor
            if (rd !== 0) regs[rd] = (regs[rs] ^ regs[rt]) | 0;
            break;
          }
          case 0x27: { // nor
            if (rd !== 0) regs[rd] = (~(regs[rs] | regs[rt])) | 0;
            break;
          }
          case 0x2a: { // slt
            if (rd !== 0) regs[rd] = (regs[rs] | 0) < (regs[rt] | 0) ? 1 : 0;
            break;
          }
          case 0x2b: { // sltu
            if (rd !== 0) regs[rd] = (regs[rs] >>> 0) < (regs[rt] >>> 0) ? 1 : 0;
            break;
          }
          default:
            isFallback = true;
            break;
        }
      } else {
        switch (op) {
          case 0x01: { // REGIMM (bltz, bgez)
            if (pendingDelay >= 0) { isFallback = true; break; }
            const rtCode = rtArr[idx];
            const val = regs[rsArr[idx]] | 0;
            if (rtCode === 0) {
              if (val < 0) branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            } else if (rtCode === 1) {
              if (val >= 0) branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            } else {
              isFallback = true;
            }
            break;
          }
          case 0x02: { // j
            if (pendingDelay >= 0) { isFallback = true; break; }
            branchTarget = (((pc + 4) & 0xf0000000) | ((sc.words[idx] & 0x03ffffff) << 2)) >>> 0;
            break;
          }
          case 0x03: { // jal
            if (pendingDelay >= 0) { isFallback = true; break; }
            const link = (pc + 8) >>> 0;
            branchTarget = (((pc + 4) & 0xf0000000) | ((sc.words[idx] & 0x03ffffff) << 2)) >>> 0;
            regs[31] = link | 0;
            break;
          }
          case 0x04: { // beq
            if (pendingDelay >= 0) { isFallback = true; break; }
            if ((regs[rsArr[idx]] | 0) === (regs[rtArr[idx]] | 0)) {
              branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            }
            break;
          }
          case 0x05: { // bne
            if (pendingDelay >= 0) { isFallback = true; break; }
            if ((regs[rsArr[idx]] | 0) !== (regs[rtArr[idx]] | 0)) {
              branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            }
            break;
          }
          case 0x06: { // blez
            if (pendingDelay >= 0) { isFallback = true; break; }
            if ((regs[rsArr[idx]] | 0) <= 0) {
              branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            }
            break;
          }
          case 0x07: { // bgtz
            if (pendingDelay >= 0) { isFallback = true; break; }
            if ((regs[rsArr[idx]] | 0) > 0) {
              branchTarget = (pc + 4 + (simmArr[idx] << 2)) >>> 0;
            }
            break;
          }
          case 0x09: { // addiu
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] + simmArr[idx]) | 0;
            break;
          }
          case 0x0a: { // slti
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] | 0) < simmArr[idx] ? 1 : 0;
            break;
          }
          case 0x0b: { // sltiu
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] >>> 0) < (simmArr[idx] >>> 0) ? 1 : 0;
            break;
          }
          case 0x0c: { // andi
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] & uimmArr[idx]) | 0;
            break;
          }
          case 0x0d: { // ori
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] | uimmArr[idx]) | 0;
            break;
          }
          case 0x0e: { // xori
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (regs[rsArr[idx]] ^ uimmArr[idx]) | 0;
            break;
          }
          case 0x0f: { // lui
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (uimmArr[idx] << 16) | 0;
            break;
          }
          case 0x20: { // lb
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if (addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            const w = mem.get((paddr & ~3) >>> 0) | 0;
            const byte = (w >>> ((paddr & 3) << 3)) & 0xff;
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (byte << 24) >> 24;
            memReads += 1;
            bytesRead += 1;
            break;
          }
          case 0x21: { // lh
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if ((addr & 1) !== 0 || addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            const w = mem.get((paddr & ~3) >>> 0) | 0;
            const half = (w >>> ((paddr & 2) << 3)) & 0xffff;
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (half << 16) >> 16;
            memReads += 1;
            bytesRead += 2;
            break;
          }
          case 0x23: { // lw
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if ((addr & 3) !== 0) { isFallback = true; break; }
            if (addr >= 0x80000000 && addr < 0xc0000000) {
              const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
              const t = rtArr[idx];
              if (t !== 0) regs[t] = mem.get(paddr) | 0;
              memReads += 1;
              bytesRead += 4;
              break;
            }
            if (sysMmioInline && addr >= sysMmioStart && addr < sysMmioEnd && sys.handlesMmioAddress(addr)) {
              const t = rtArr[idx];
              const v = sys.readMmio(addr, 4) | 0;
              if (t !== 0) regs[t] = v;
              memReads += 1;
              bytesRead += 4;
              break;
            }
            isFallback = true;
            break;
          }
          case 0x24: { // lbu
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if (addr >= 0x80000000 && addr < 0xc0000000) {
              const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
              const w = mem.get((paddr & ~3) >>> 0) | 0;
              const t = rtArr[idx];
              if (t !== 0) regs[t] = (w >>> ((paddr & 3) << 3)) & 0xff;
              memReads += 1;
              bytesRead += 1;
              break;
            }
            if (sysMmioInline && addr >= sysMmioStart && addr < sysMmioEnd && sys.handlesMmioAddress(addr)) {
              const t = rtArr[idx];
              const v = sys.readMmio(addr, 1) & 0xff;
              if (t !== 0) regs[t] = v;
              memReads += 1;
              bytesRead += 1;
              break;
            }
            isFallback = true;
            break;
          }
          case 0x25: { // lhu
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if ((addr & 1) !== 0 || addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            const w = mem.get((paddr & ~3) >>> 0) | 0;
            const t = rtArr[idx];
            if (t !== 0) regs[t] = (w >>> ((paddr & 2) << 3)) & 0xffff;
            memReads += 1;
            bytesRead += 2;
            break;
          }
          case 0x28: { // sb
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if (sysMmioInline && addr >= sysMmioStart && addr < sysMmioEnd && sys.handlesMmioAddress(addr)) {
              sys.writeMmio(addr, 1, regs[rtArr[idx]] & 0xff);
              memWrites += 1;
              bytesWritten += 1;
              break;
            }
            if (addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            const aligned = (paddr & ~3) >>> 0;
            if (aligned >= physBase && aligned < physEnd) { isFallback = true; break; }
            const byte = regs[rtArr[idx]] & 0xff;
            const shift = (paddr & 3) << 3;
            const prev = mem.get(aligned);
            if (prev === undefined && mem.size >= maxWordsSafe) { isFallback = true; break; }
            const next = (((prev | 0) & ~(0xff << shift)) | (byte << shift)) | 0;
            if (next === 0) mem.delete(aligned);
            else mem.set(aligned, next);
            if (byte === 0) mbytes.delete(paddr);
            else mbytes.set(paddr, byte);
            if (this.llReservationAddress === aligned) this.llReservationAddress = null;
            lastMemWrite = aligned;
            memWrites += 1;
            bytesWritten += 1;
            break;
          }
          case 0x29: { // sh
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if ((addr & 1) !== 0 || addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            const aligned = (paddr & ~3) >>> 0;
            if (aligned >= physBase && aligned < physEnd) { isFallback = true; break; }
            const half = regs[rtArr[idx]] & 0xffff;
            const shift = (paddr & 2) << 3;
            const prev = mem.get(aligned);
            if (prev === undefined && mem.size >= maxWordsSafe) { isFallback = true; break; }
            const next = (((prev | 0) & ~(0xffff << shift)) | (half << shift)) | 0;
            if (next === 0) mem.delete(aligned);
            else mem.set(aligned, next);
            const b0 = half & 0xff;
            const b1 = (half >>> 8) & 0xff;
            if (b0 === 0) mbytes.delete(paddr); else mbytes.set(paddr, b0);
            const p1 = (paddr + 1) >>> 0;
            if (b1 === 0) mbytes.delete(p1); else mbytes.set(p1, b1);
            if (this.llReservationAddress === aligned) this.llReservationAddress = null;
            lastMemWrite = aligned;
            memWrites += 1;
            bytesWritten += 2;
            break;
          }
          case 0x2b: { // sw
            const addr = (regs[rsArr[idx]] + simmArr[idx]) >>> 0;
            if ((addr & 3) !== 0) { isFallback = true; break; }
            if (sysMmioInline && addr >= sysMmioStart && addr < sysMmioEnd && sys.handlesMmioAddress(addr)) {
              sys.writeMmio(addr, 4, regs[rtArr[idx]] | 0);
              memWrites += 1;
              bytesWritten += 4;
              break;
            }
            if (addr < 0x80000000 || addr >= 0xc0000000) { isFallback = true; break; }
            const paddr = mmuActive ? ((addr & 0x1fffffff) >>> 0) : addr;
            if (paddr >= physBase && paddr < physEnd) { isFallback = true; break; }
            const val = regs[rtArr[idx]] | 0;
            if (val === 0) {
              mem.delete(paddr);
              mbytes.delete(paddr);
              mbytes.delete((paddr + 1) >>> 0);
              mbytes.delete((paddr + 2) >>> 0);
              mbytes.delete((paddr + 3) >>> 0);
            } else {
              if (!mem.has(paddr) && mem.size >= maxWordsSafe) { isFallback = true; break; }
              mem.set(paddr, val);
              const b0 = val & 0xff;
              const b1 = (val >>> 8) & 0xff;
              const b2 = (val >>> 16) & 0xff;
              const b3 = (val >>> 24) & 0xff;
              if (b0 === 0) mbytes.delete(paddr); else mbytes.set(paddr, b0);
              const p1 = (paddr + 1) >>> 0;
              if (b1 === 0) mbytes.delete(p1); else mbytes.set(p1, b1);
              const p2 = (paddr + 2) >>> 0;
              if (b2 === 0) mbytes.delete(p2); else mbytes.set(p2, b2);
              const p3 = (paddr + 3) >>> 0;
              if (b3 === 0) mbytes.delete(p3); else mbytes.set(p3, b3);
            }
            if (this.llReservationAddress === paddr) this.llReservationAddress = null;
            const fbOff = (paddr - fbStart) >>> 0;
            if (fbSpan > 0 && fbOff < fbSpan) {
              const fbWordIdx = fbOff >>> 2;
              fbMirror[fbWordIdx] = val >>> 0;
              const fbRow = (fbWordIdx / fbCols) | 0;
              fbDirtyRows[fbRow >>> 5] |= (1 << (fbRow & 31));
              if (paddr < fbDirtyLo) fbDirtyLo = paddr;
              if (paddr > fbDirtyHi) fbDirtyHi = paddr;
              fbDirtyBump = true;
            }
            lastMemWrite = paddr;
            memWrites += 1;
            bytesWritten += 4;
            break;
          }
          default:
            isFallback = true;
            break;
        }
      }

      if (isFallback) break;
      if (regs[0] !== 0) regs[0] = 0;

      lastExecPc = pc;
      steps += 1;
      executed += 1;
      if (tickActive) sys.onInstructionRetired();

      if (pendingDelay >= 0) {
        pc = pendingDelay >>> 0;
        pendingDelay = -1;
        if (sys.hasDeliverableInterrupt()) break;
      } else if (branchTarget >= 0) {
        pendingDelay = branchTarget >>> 0;
        delayOrigin = pc;
        pc = (pc + 4) >>> 0;
      } else {
        pc = (pc + 4) >>> 0;
        if (sys.hasDeliverableInterrupt()) break;
      }

      if (pendingDelay < 0 && (executed & 2047) === 0 && hasClock && (nowFn() - startedAt) >= budget) break;
    }

    syncOut();
    if (executed === 0) return null;
    return {
      executed,
      stopped,
      lastResult: {
        ok: true,
        done: stopped,
        exception: false,
        executedAddress: lastExecPc,
        message: ""
      },
      lastMemoryWriteAddress: lastMemWrite
    };
  }

  runFastSlice(timeBudgetMs = 6, nowFn = null, chunkSteps = 2048) {
    if (this.system?.isAnyActive?.()) {
      return this.runSystemFastSlice(timeBudgetMs, nowFn, chunkSteps);
    }
    if (
      !this.assembled
      || this.halted
      || this.pendingExternalInterrupt !== 0
      || (this.breakpointsEnabled !== false && this.breakpoints.size > 0)
      || this.settings.delayedBranching === true
      || this.settings.selfModifyingCode === true
      || !this.canUseCompiledExecution()
    ) {
      return null;
    }
    const ct = this.compiledText;
    const startPc = this.pc >>> 0;
    if (startPc < ct.base || startPc >= ct.end || (startPc & 3) !== 0) return null;
    const startIdx = (startPc - ct.base) >>> 2;
    if ((ct.flags[startIdx] & COMPILED_FLAG_VALID) === 0 || ct.opIds[startIdx] === OP_FALLBACK) return null;

    const hasClock = typeof nowFn === "function";
    const startedAt = hasClock ? nowFn() : 0;
    const budget = Number.isFinite(timeBudgetMs) && timeBudgetMs > 0 ? timeBudgetMs : 6;
    const chunk = Math.max(1, chunkSteps | 0);
    let totalExecuted = 0;
    let lastResult = null;
    let sliceLastMemWrite = null;

    while (totalExecuted < MAX_ENGINE_GO_STEPS) {
      const remaining = MAX_ENGINE_GO_STEPS - totalExecuted;
      const batch = this.runCompiledBatch(chunk < remaining ? chunk : remaining);
      totalExecuted += batch.executed;
      if (this.lastMemoryWriteAddress != null) sliceLastMemWrite = this.lastMemoryWriteAddress >>> 0;
      if (batch.lastResult) lastResult = batch.lastResult;
      if (batch.stopped || batch.executed === 0) break;
      if (hasClock && (nowFn() - startedAt) >= budget) break;
      if (
        !this.assembled
        || this.halted
        || this.pendingExternalInterrupt !== 0
        || (this.breakpointsEnabled !== false && this.breakpoints.size > 0)
        || this.settings.delayedBranching === true
        || this.settings.selfModifyingCode === true
      ) {
        break;
      }
    }

    return {
      executed: totalExecuted,
      stopped: this.halted || lastResult?.done === true || lastResult?.haltReason != null,
      lastResult,
      lastMemoryWriteAddress: sliceLastMemWrite
    };
  }

  stepCompiledHotPath(currentPc, includeMessage, deferMessage, includeRuntimeEvent = false) {
    const ct = this.compiledText;
    const idx = (currentPc - ct.base) >>> 2;
    const opId = ct.opIds[idx];
    const machineWord = ct.machineWords[idx];
    const row = ct.rows[idx];
    this.breakpointResumeAddress = null;

    const history = this.executionHistory;
    const policy = this.backstepHistoryPolicy || this.getBackstepHistoryPolicy();
    const maxBacksteps = policy.maxBacksteps;
    const stepBefore = this.steps;
    const hasObservers = this.instructionObservers.size > 0;
    const canRecycle = maxBacksteps > 0 && !hasObservers && this.memoryAccessObservers.size === 0 && this.settings.selfModifyingCode !== true;
    let prevState = null;
    let recycled = null;
    if (maxBacksteps > 0) {
      recycled = canRecycle ? history.acquireRecycledSlot(maxBacksteps) : null;
      if (recycled !== null) {
        recycled.resetSimple(currentPc, stepBefore, this.lastMemoryWriteAddress, this);
        prevState = recycled;
      } else {
        prevState = new CapturedMachineState(this, true);
      }
    } else {
      if (history.count !== 0 || history.bytes !== 0) this.clearExecutionHistory();
      if (includeRuntimeEvent) {
        let scratch = this._tracedScratchState;
        if (scratch === null) {
          scratch = new CapturedMachineState(this, false);
          this._tracedScratchState = scratch;
        }
        scratch.resetSimple(currentPc, stepBefore, this.lastMemoryWriteAddress, this);
        scratch.captureResources = false;
        prevState = scratch;
      }
    }

    this.activeHistoryJournal = prevState;
    this.activeRuntimeMemoryAccesses = includeRuntimeEvent ? EMPTY_RUNTIME_EVENT_LIST : null;
    const prevLastMemWrite = this.lastMemoryWriteAddress;
    const prevHeapMapped = this.reservedHeapMappedBytes;
    const prevLl = this.llReservationAddress;
    const prevBitmap = this.bitmapMmioConfig;
    this.lastMemoryWriteAddress = null;

    const regs = this.registers;
    const cop1 = this.cop1Registers;
    const f32 = this._cop1Float32;
    const f64 = this._cop1Float64;
    const fpuFlags = this.fpuConditionFlags;
    const dst = ct.a[idx];
    const srcB = ct.b[idx];
    const srcC = ct.c[idx];
    const imm = ct.imm[idx];
    let nextPc = (currentPc + 4) >>> 0;
    let controlTransferTarget;
    let exceptionResult = null;

    switch (opId) {
      case OP_NOP:
        break;
      case OP_ADDI: {
        const av = regs[srcB] | 0;
        const sum = (av + imm) | 0;
        if (((av ^ sum) & (imm ^ sum)) < 0) {
          exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
        } else {
          writeCompiledReg(regs, prevState, dst, sum);
        }
        break;
      }
      case OP_ADDIU:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] + imm) | 0);
        break;
      case OP_ANDI:
        writeCompiledReg(regs, prevState, dst, regs[srcB] & imm);
        break;
      case OP_ORI:
        writeCompiledReg(regs, prevState, dst, regs[srcB] | imm);
        break;
      case OP_XORI:
        writeCompiledReg(regs, prevState, dst, regs[srcB] ^ imm);
        break;
      case OP_SLTI:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] | 0) < imm ? 1 : 0);
        break;
      case OP_SLTIU:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] >>> 0) < (imm >>> 0) ? 1 : 0);
        break;
      case OP_LUI:
        writeCompiledReg(regs, prevState, dst, imm);
        break;
      case OP_ADD: {
        const av = regs[srcB] | 0;
        const bv = regs[srcC] | 0;
        const sum = (av + bv) | 0;
        if (((av ^ sum) & (bv ^ sum)) < 0) {
          exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
        } else {
          writeCompiledReg(regs, prevState, dst, sum);
        }
        break;
      }
      case OP_ADDU:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] + regs[srcC]) | 0);
        break;
      case OP_SUB: {
        const av = regs[srcB] | 0;
        const bv = regs[srcC] | 0;
        const diff = (av - bv) | 0;
        if (((av ^ bv) & (av ^ diff)) < 0) {
          exceptionResult = this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
        } else {
          writeCompiledReg(regs, prevState, dst, diff);
        }
        break;
      }
      case OP_SUBU:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] - regs[srcC]) | 0);
        break;
      case OP_AND:
        writeCompiledReg(regs, prevState, dst, regs[srcB] & regs[srcC]);
        break;
      case OP_OR:
        writeCompiledReg(regs, prevState, dst, regs[srcB] | regs[srcC]);
        break;
      case OP_XOR:
        writeCompiledReg(regs, prevState, dst, regs[srcB] ^ regs[srcC]);
        break;
      case OP_NOR:
        writeCompiledReg(regs, prevState, dst, ~(regs[srcB] | regs[srcC]));
        break;
      case OP_SLT:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] | 0) < (regs[srcC] | 0) ? 1 : 0);
        break;
      case OP_SLTU:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] >>> 0) < (regs[srcC] >>> 0) ? 1 : 0);
        break;
      case OP_MUL: {
        const av = regs[srcB] | 0;
        const bv = regs[srcC] | 0;
        const lo = Math.imul(av, bv);
        writeCompiledReg(regs, prevState, 32, mulSignedHi32(av, bv));
        writeCompiledReg(regs, prevState, 33, lo);
        writeCompiledReg(regs, prevState, dst, lo);
        break;
      }
      case OP_MOVN:
        if ((regs[srcC] | 0) !== 0) writeCompiledReg(regs, prevState, dst, regs[srcB]);
        break;
      case OP_MOVZ:
        if ((regs[srcC] | 0) === 0) writeCompiledReg(regs, prevState, dst, regs[srcB]);
        break;
      case OP_CLZ:
        writeCompiledReg(regs, prevState, dst, Math.clz32(regs[srcB] >>> 0));
        break;
      case OP_CLO:
        writeCompiledReg(regs, prevState, dst, Math.clz32(~(regs[srcB] >>> 0)));
        break;
      case OP_SLL:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] << imm) | 0);
        break;
      case OP_SRL:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] >>> imm) | 0);
        break;
      case OP_SRA:
        writeCompiledReg(regs, prevState, dst, regs[srcB] >> imm);
        break;
      case OP_SLLV:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] << (regs[srcC] & 0x1f)) | 0);
        break;
      case OP_SRLV:
        writeCompiledReg(regs, prevState, dst, (regs[srcB] >>> (regs[srcC] & 0x1f)) | 0);
        break;
      case OP_SRAV:
        writeCompiledReg(regs, prevState, dst, regs[srcB] >> (regs[srcC] & 0x1f));
        break;
      case OP_BEQ:
        if (regs[dst] === regs[srcB]) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BNE:
        if (regs[dst] !== regs[srcB]) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BGTZ:
        if ((regs[dst] | 0) > 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BLEZ:
        if ((regs[dst] | 0) <= 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BLTZ:
        if ((regs[dst] | 0) < 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BGEZ:
        if ((regs[dst] | 0) >= 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_J:
        controlTransferTarget = ct.target[idx];
        nextPc = controlTransferTarget;
        break;
      case OP_JAL:
        writeCompiledReg(regs, prevState, 31, (currentPc + 4) | 0);
        controlTransferTarget = ct.target[idx];
        nextPc = controlTransferTarget;
        break;
      case OP_JR:
        controlTransferTarget = regs[srcB] >>> 0;
        nextPc = controlTransferTarget;
        break;
      case OP_JALR: {
        controlTransferTarget = regs[srcB] >>> 0;
        writeCompiledReg(regs, prevState, dst, (currentPc + 4) | 0);
        nextPc = controlTransferTarget;
        break;
      }
      case OP_LW:
      case OP_SW:
      case OP_LB:
      case OP_LBU:
      case OP_SB:
      case OP_LH:
      case OP_LHU:
      case OP_SH:
      case OP_LWC1:
      case OP_SWC1:
      case OP_LDC1:
      case OP_SDC1: {
        const addr = ((ct.flags[idx] & COMPILED_FLAG_ABS_ADDR) !== 0
          ? ct.target[idx]
          : ((regs[srcB] + imm) >>> 0)) >>> 0;
        try {
          if (opId === OP_LW) writeCompiledReg(regs, prevState, dst, this.readWord(addr));
          else if (opId === OP_SW) this.writeWord(addr, regs[dst]);
          else if (opId === OP_LB) writeCompiledReg(regs, prevState, dst, this.readByte(addr, true));
          else if (opId === OP_LBU) writeCompiledReg(regs, prevState, dst, this.readByte(addr, false));
          else if (opId === OP_SB) this.writeByte(addr, regs[dst]);
          else if (opId === OP_LH) writeCompiledReg(regs, prevState, dst, this.readHalf(addr, true));
          else if (opId === OP_LHU) writeCompiledReg(regs, prevState, dst, this.readHalf(addr, false));
          else if (opId === OP_SH) this.writeHalf(addr, regs[dst]);
          else if (opId === OP_LWC1) writeCompiledCop1(cop1, prevState, dst, this.readWord(addr));
          else if (opId === OP_SWC1) this.writeWord(addr, cop1[dst]);
          else if (opId === OP_LDC1) {
            const { lowWord, highWord } = this.readDoubleWords(addr);
            writeCompiledCop1(cop1, prevState, dst, lowWord);
            writeCompiledCop1(cop1, prevState, dst + 1, highWord);
          } else {
            this.writeDoubleWords(addr, cop1[dst], cop1[dst + 1]);
          }
        } catch (error) {
          const writeOp = opId === OP_SW || opId === OP_SB || opId === OP_SH || opId === OP_SWC1 || opId === OP_SDC1;
          exceptionResult = this.raiseException(
            writeOp ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD,
            error?.message ?? translateText("memory exception"),
            addr
          );
        }
        break;
      }
      case OP_BC1T:
        if (fpuFlags[dst & 7] !== 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      case OP_BC1F:
        if (fpuFlags[dst & 7] === 0) {
          controlTransferTarget = ct.target[idx];
          nextPc = controlTransferTarget;
        }
        break;
      default:
        if (opId >= OP_MFC1) {
          execCompiledFpuOp(opId, dst, srcB, srcC, regs, cop1, f32, f64, fpuFlags, prevState);
        }
        break;
      case OP_MFHI:
        writeCompiledReg(regs, prevState, dst, regs[32]);
        break;
      case OP_MFLO:
        writeCompiledReg(regs, prevState, dst, regs[33]);
        break;
      case OP_MTHI:
        writeCompiledReg(regs, prevState, 32, regs[srcB]);
        break;
      case OP_MTLO:
        writeCompiledReg(regs, prevState, 33, regs[srcB]);
        break;
      case OP_MULT: {
        const av = regs[dst] | 0;
        const bv = regs[srcB] | 0;
        writeCompiledReg(regs, prevState, 32, mulSignedHi32(av, bv));
        writeCompiledReg(regs, prevState, 33, Math.imul(av, bv));
        break;
      }
      case OP_MULTU: {
        const av = regs[dst] | 0;
        const bv = regs[srcB] | 0;
        writeCompiledReg(regs, prevState, 32, mulUnsignedHi32(av, bv));
        writeCompiledReg(regs, prevState, 33, Math.imul(av, bv));
        break;
      }
      case OP_DIV: {
        const bv = regs[srcB] | 0;
        if (bv !== 0) {
          const av = regs[dst] | 0;
          writeCompiledReg(regs, prevState, 33, divSignedQuot32(av, bv));
          writeCompiledReg(regs, prevState, 32, divSignedRem32(av, bv));
        }
        break;
      }
      case OP_DIVU: {
        const bv = regs[srcB] >>> 0;
        if (bv !== 0) {
          const av = regs[dst] >>> 0;
          writeCompiledReg(regs, prevState, 33, divUnsignedQuot32(av, bv));
          writeCompiledReg(regs, prevState, 32, divUnsignedRem32(av, bv));
        }
        break;
      }
    }

    if (regs[0] !== 0) regs[0] = 0;

    this.steps += 1;
    this._perfInstructions += 1;
    if (this.system?.isTickActive?.()) {
      this.system.onInstructionRetired();
    }
    this._perfCompiledSteps += 1;
    let isException = false;
    let haltReason;
    let resultMessage;
    let faultGroup;
    let faultDetail;
    if (exceptionResult !== null) {
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      if (typeof exceptionResult.nextPc === "number") nextPc = exceptionResult.nextPc >>> 0;
      if (exceptionResult.halt) this.halted = true;
      isException = exceptionResult.exception === true;
      haltReason = exceptionResult.haltReason;
      resultMessage = exceptionResult.message;
      faultGroup = exceptionResult.faultGroup;
      faultDetail = exceptionResult.faultDetail;
    } else if (this.delayedBranchTarget !== null || this.delayedBranchAddress !== null) {
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
    }

    this.pc = nextPc >>> 0;
    if (!isException && !this.halted && (this.pc & 3) !== 0) {
      const invalidPc = this.pc >>> 0;
      const fetchException = this.raiseException(
        EXCEPTION_CODES.ADDRESS_LOAD,
        translateText("Address not aligned on word boundary: {address}", { address: toHex(invalidPc) }),
        invalidPc,
        "run_instruction_fetch"
      );
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      if (typeof fetchException.nextPc === "number") this.pc = fetchException.nextPc >>> 0;
      if (fetchException.halt) this.halted = true;
      isException = fetchException.exception === true;
      haltReason = fetchException.haltReason;
      resultMessage = fetchException.message;
      faultGroup = fetchException.faultGroup;
      faultDetail = fetchException.faultDetail;
    }

    const landedPc = this.pc >>> 0;
    let fellOffBottom = false;
    if (!this.halted) {
      const hasNext = landedPc >= ct.base && landedPc < ct.end && (landedPc & 3) === 0
        ? ((ct.flags[(landedPc - ct.base) >>> 2] & COMPILED_FLAG_VALID) !== 0 || this.hasInstructionAt(landedPc))
        : this.hasInstructionAt(landedPc);
      if (!hasNext) {
        this.halted = true;
        fellOffBottom = true;
        haltReason = haltReason ?? "cliff";
        resultMessage = resultMessage ?? translateText("Program completed.");
      }
    }

    let statement = ct.statements[idx];
    if (hasObservers) {
      if (statement === undefined) {
        statement = decodeInstructionWordToStatement(machineWord, currentPc) ?? "";
        ct.statements[idx] = statement;
      }
      this.notifyInstructionObservers({
        type: "instruction",
        executedAddress: currentPc,
        executedInstruction: statement,
        controlTransferTarget,
        controlTransferPending: false,
        machineWord,
        exception: isException,
        interrupt: false,
        haltReason
      }, true);
    } else if (statement === undefined && (includeMessage || includeRuntimeEvent)) {
      statement = decodeInstructionWordToStatement(machineWord, currentPc) ?? "";
      ct.statements[idx] = statement;
    }

    let runtimeMemoryAccesses = EMPTY_RUNTIME_EVENT_LIST;
    if (includeRuntimeEvent) {
      runtimeMemoryAccesses = this.activeRuntimeMemoryAccesses !== null
        && this.activeRuntimeMemoryAccesses !== EMPTY_RUNTIME_EVENT_LIST
        ? this.activeRuntimeMemoryAccesses
        : EMPTY_RUNTIME_EVENT_LIST;
      this.activeRuntimeMemoryAccesses = null;
    }

    if (maxBacksteps > 0 && prevState !== null) {
      if (recycled !== null && !isException && exceptionResult === null) {
        if (prevState.memoryChanges !== null) {
          mipsHistory.finishMemoryJournal(prevState);
          prevState.isSimple = false;
        }
        if (this.halted) prevState.h = false;
        if ((prevState.pendingExternalInterrupt | 0) !== (this.pendingExternalInterrupt | 0)) {
          prevState.xi = prevState.pendingExternalInterrupt | 0;
          prevState.isSimple = false;
        }
        if (prevLastMemWrite !== this.lastMemoryWriteAddress) prevState.mw = prevLastMemWrite;
        if (prevHeapMapped !== this.reservedHeapMappedBytes) prevState.hm = prevHeapMapped;
        if (prevLl !== this.llReservationAddress) prevState.ll = prevLl;
        if (prevBitmap !== this.bitmapMmioConfig && !bitmapMmioConfigsEqual(prevBitmap, this.bitmapMmioConfig)) {
          prevState.bc = cloneBitmapMmioConfig(prevBitmap);
          prevState.estimatedBytes += 64;
          prevState.isSimple = false;
        }
        history.commitRecycledSlot(prevState, maxBacksteps);
      } else {
        const finalized = this.finalizeCapturedState(prevState);
        if (recycled !== null) history.commitRecycledSlot(finalized, maxBacksteps);
        else this.pushExecutionHistory(finalized);
      }
    }
    this.activeHistoryJournal = null;

    let runtimeEvent = null;
    if (includeRuntimeEvent && prevState !== null) {
      let opcodeStr = ct.opcodes[idx];
      if (opcodeStr === undefined) {
        if (statement === undefined) {
          statement = decodeInstructionWordToStatement(machineWord, currentPc) ?? "";
          ct.statements[idx] = statement;
        }
        const toks = statement ? Object.freeze(tokenizeStatement(statement)) : EMPTY_RUNTIME_EVENT_LIST;
        opcodeStr = toks[0]?.toLowerCase() ?? "";
        ct.opcodes[idx] = opcodeStr;
        ct.tokens[idx] = toks;
        ct.operands[idx] = toks.length > 1 ? Object.freeze(toks.slice(1)) : EMPTY_RUNTIME_EVENT_LIST;
      }
      prevState.p = currentPc;
      prevState.s = stepBefore;
      runtimeEvent = this.createRuntimeEvent(prevState, {
        executedAddress: currentPc,
        executedInstruction: statement ?? "",
        opcode: opcodeStr,
        instructionTokens: ct.tokens[idx],
        instructionOperands: ct.operands[idx],
        machineWord,
        controlTransferTarget,
        controlTransferPending: false,
        memoryAccesses: runtimeMemoryAccesses,
        exception: isException,
        interrupt: false,
        haltReason
      });
    }

    const payload = {
      ok: true,
      done: this.halted,
      sleepMs: 0,
      runIo: false,
      exception: isException,
      haltReason,
      executedAddress: currentPc,
      executedInstruction: statement ?? "",
      machineWord,
      runtimeEvent,
      message: resultMessage ?? (
        includeMessage && row
          ? translateText("Executed line {line}.", { line: row.line })
          : ""
      ),
      messageCode: fellOffBottom || resultMessage || (!includeMessage && !deferMessage) || !row
        ? undefined
        : "executed-line"
    };
    if (faultGroup) {
      payload.faultGroup = faultGroup;
      payload.faultDetail = faultDetail;
    }
    return payload;
  }

  step(options = {}) {
    const includeSnapshot = options.includeSnapshot !== false;
    const includeRuntimeEvent = options.includeRuntimeEvent === true;
    const includeMessage = options.includeMessage !== false;
    const deferMessage = options.deferMessage === true;
    if (
      !includeSnapshot
      && this.assembled
      && !this.halted
      && this.pendingExternalInterrupt === 0
      && (this.breakpointsEnabled === false || this.breakpoints.size === 0)
      && this.settings.delayedBranching !== true
      && this.settings.selfModifyingCode !== true
      && this.canUseCompiledExecution()
    ) {
      const fastPc = this.pc >>> 0;
      const ct = this.compiledText;
      if (fastPc >= ct.base && fastPc < ct.end && (fastPc & 3) === 0) {
        const fastIdx = (fastPc - ct.base) >>> 2;
        if ((ct.flags[fastIdx] & COMPILED_FLAG_VALID) !== 0 && ct.opIds[fastIdx] !== OP_FALLBACK) {
          return this.stepCompiledHotPath(fastPc, includeMessage, deferMessage, includeRuntimeEvent);
        }
      }
    }
    const snapshotOptions = options && typeof options.snapshotOptions === "object"
      ? options.snapshotOptions
      : EMPTY_SNAPSHOT_OPTIONS;
    const attachSnapshot = includeSnapshot
      ? (payload) => {
          payload.snapshot = this.getSnapshot(snapshotOptions);
          return payload;
        }
      : RETURN_RUNTIME_PAYLOAD;

    if (!this.assembled) {
      return { ok: false, message: translateText("Program is not assembled.") };
    }

    if (this.halted) {
      return attachSnapshot({ ok: true, done: true, message: translateText("Program already halted.") });
    }

    const currentPc = this.pc >>> 0;
    const resumingPastBreakpoint = this.breakpointResumeAddress === currentPc;
    if (this.breakpointResumeAddress != null && !resumingPastBreakpoint) {
      this.breakpointResumeAddress = null;
    }

    if (
      this.breakpointsEnabled !== false
      && this.breakpoints.size > 0
      && this.breakpoints.has(currentPc)
      && !resumingPastBreakpoint
    ) {
      this.breakpointResumeAddress = currentPc;
      return attachSnapshot({
        ok: true,
        done: false,
        stoppedOnBreakpoint: true,
        message: translateText("Breakpoint hit at {address}.", { address: toHex(currentPc) })
      });
    }

    let fetchAddr = currentPc;
    let fetchFault = null;
    if (this.system?.isMmuActive?.() || this.system?.isPrivilegeActive?.()) {
      const tx = this.system.translateAddress(currentPc, "fetch");
      if (!tx.ok) {
        fetchFault = tx;
      } else {
        fetchAddr = tx.paddr;
      }
    }

    const textRowByAddress = this.program.textRowByAddress;
    const row = textRowByAddress
      ? (textRowByAddress.get(currentPc) ?? this.program.physicalTextRowByAddress?.get(fetchAddr) ?? null)
      : this.program.textRows.find((entry) => entry.address === currentPc);
    if (!fetchFault && !row && !this.hasDynamicInstruction(fetchAddr) && !(this.system?.isMmuActive?.() && this.memoryWords.has(fetchAddr))) {
      this.breakpointResumeAddress = null;
      this.halted = true;
      return attachSnapshot({
        ok: true,
        done: true,
        message: translateText("Program completed."),
        haltReason: "cliff"
      });
    }

    const cachedWord = this.memoryWords.get(fetchAddr);
    // Sparse memory caches omit zero words. A zero assembled instruction is
    // already recorded on its text row, so avoid four byte reads in this case.
    const assembledZeroWord = row?.machineCodeHex === "0x00000000";
    const machineWord = fetchFault ? 0 : (cachedWord ?? (
      assembledZeroWord || (this.zeroTextWords.size > 0 && this.zeroTextWords.has(fetchAddr))
        ? 0
        : composeWord(
          this.getByte(fetchAddr),
          this.getByte((fetchAddr + 1) >>> 0),
          this.getByte((fetchAddr + 2) >>> 0),
          this.getByte((fetchAddr + 3) >>> 0)
        )
    )) >>> 0;
    const cachedInstruction = this.decodedInstructionCache.get(currentPc);
    let decodedEntry = cachedInstruction?.machineWord === machineWord ? cachedInstruction : null;
    if (!decodedEntry) {
      const statement = decodeInstructionWordToStatement(machineWord, currentPc);
      const tokens = statement ? Object.freeze(tokenizeStatement(statement)) : EMPTY_RUNTIME_EVENT_LIST;
      const opcode = tokens[0]?.toLowerCase() ?? "";
      decodedEntry = {
        machineWord,
        statement,
        tokens,
        operands: tokens.length > 1 ? Object.freeze(tokens.slice(1)) : EMPTY_RUNTIME_EVENT_LIST,
        opcode,
        registerOperands: new Array(tokens.length),
        floatRegisterOperands: new Array(tokens.length),
        immediateOperands: new Array(tokens.length),
        hasDelaySlot: EXECUTION_OPCODE_GROUPS.delaySlot.has(opcode)
      };
      if (!cachedInstruction && this.decodedInstructionCache.size >= MAX_DECODED_INSTRUCTION_CACHE_ENTRIES) {
        // Dynamic text can visit an enormous address range. Keep the FIFO
        // eviction on misses so repeated instruction-cache hits stay cheap.
        const oldestAddress = this.decodedInstructionCache.keys().next().value;
        if (oldestAddress !== undefined) this.decodedInstructionCache.delete(oldestAddress);
      }
      this.decodedInstructionCache.set(currentPc, decodedEntry);
    }
    const decodedInstruction = decodedEntry.statement;
    const captureHistory = this.prepareExecutionHistoryCapture();
    const previousState = (captureHistory || includeRuntimeEvent)
      ? this.captureState(captureHistory ? HISTORY_CAPTURE_OPTIONS : RUNTIME_EVENT_CAPTURE_OPTIONS)
      : null;
    this.activeHistoryJournal = previousState;
    this.activeRuntimeMemoryAccesses = includeRuntimeEvent ? EMPTY_RUNTIME_EVENT_LIST : null;
    const lastMemoryWriteAddress = this.lastMemoryWriteAddress;
    this.lastMemoryWriteAddress = null;
    let runtimeMemoryAccesses = EMPTY_RUNTIME_EVENT_LIST;
    let result;
    // A latched device interrupt is taken in place of the instruction at the current
    // PC, which is where EPC points and where eret resumes.
    const marsInterrupt = this.pendingExternalInterrupt !== 0 && this.canDeliverExternalInterrupt();
    const systemInterrupt = !marsInterrupt && (this.system?.hasDeliverableInterrupt?.() === true);
    const interruptDelivered = marsInterrupt || systemInterrupt;
    try {
      result = marsInterrupt
        ? this.deliverExternalInterrupt()
        : systemInterrupt
        ? this.system.deliverInterrupt()
        : fetchFault
        ? this.raiseSystemException(fetchFault)
        : decodedInstruction
        ? this.executeInstruction(decodedInstruction, decodedEntry.tokens, decodedEntry)
        : this.raiseException(
            EXCEPTION_CODES.RESERVED,
            translateText("Unsupported machine instruction {instruction}.", { instruction: toHex(machineWord) })
          );
    } catch (error) {
      if (error?.isSystemException === true) {
        result = this.raiseSystemException(error);
      } else if (
        error instanceof MarsMemoryAccessError
        || (error && typeof error === "object" && (error.memoryAccessKind === "read" || error.memoryAccessKind === "write"))
      ) {
        const accessKind = error.memoryAccessKind === "write" ? "write" : "read";
        result = this.raiseException(
          accessKind === "write" ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD,
          error?.message ?? translateText("Memory exception."),
          Number.isFinite(error?.badAddress) ? (error.badAddress >>> 0) : null
        );
      } else {
        result = this.raiseException(EXCEPTION_CODES.RESERVED, error?.message ?? translateText("Runtime exception."), null, "run_other");
      }
    } finally {
      runtimeMemoryAccesses = this.activeRuntimeMemoryAccesses !== null
        && this.activeRuntimeMemoryAccesses !== EMPTY_RUNTIME_EVENT_LIST
        ? this.activeRuntimeMemoryAccesses
        : EMPTY_RUNTIME_EVENT_LIST;
      this.activeRuntimeMemoryAccesses = null;
    }

    if (result?.waitForInput) {
      this.activeHistoryJournal = null;
      this.lastMemoryWriteAddress ??= lastMemoryWriteAddress;
      return attachSnapshot({
        ok: true,
        done: false,
        waitingForInput: true,
        executedAddress: currentPc,
        executedInstruction: decodedInstruction ?? "",
        machineWord,
        message: result.message ?? translateText("Waiting for input.")
      });
    }
    this.breakpointResumeAddress = null;

    this.steps += 1;
    this._perfInstructions += 1;
    if (this.system?.isTickActive?.()) {
      this.system.onInstructionRetired();
    }

    const sequentialPc = (this.pc + 4) >>> 0;
    const pendingBranchTarget = this.delayedBranchTarget == null ? null : (this.delayedBranchTarget >>> 0);
    const pendingBranchAddress = this.delayedBranchAddress == null ? null : (this.delayedBranchAddress >>> 0);
    const hasDelaySlot = decodedEntry.hasDelaySlot === true;

    let resolvedNextPc = sequentialPc;

    if (
      result.exception
      && result.exceptionContextCaptured !== false
      && pendingBranchAddress !== null
    ) {
      this.setCop0Value(
        COP0_REGISTERS.cause,
        (this.cop0Registers[COP0_REGISTERS.cause] >>> 0) | 0x80000000
      );
      if (!result.interrupt) {
        this.setCop0Value(COP0_REGISTERS.epc, pendingBranchAddress);
      }
    }

    if (result.exception || result.noDelay) {
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      if (typeof result.nextPc === "number") {
        resolvedNextPc = result.nextPc >>> 0;
      }
    } else if (this.settings.delayedBranching) {
      resolvedNextPc = pendingBranchAddress !== null
        ? (pendingBranchTarget ?? sequentialPc)
        : sequentialPc;
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      if (hasDelaySlot) {
        if (pendingBranchAddress === null) resolvedNextPc = sequentialPc;
        this.delayedBranchAddress = currentPc;
        this.delayedBranchTarget = typeof result.nextPc === "number"
          ? (result.nextPc >>> 0)
          : null;
      } else if (typeof result.nextPc === "number") {
        resolvedNextPc = result.nextPc >>> 0;
      }
    } else if (pendingBranchTarget !== null) {
      // Finish an in-flight delay slot handed off from runSystemFastSlice()
      // even when the UI delayedBranching preference is disabled.
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      resolvedNextPc = typeof result.nextPc === "number"
        ? (result.nextPc >>> 0)
        : pendingBranchTarget;
    } else {
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      if (typeof result.nextPc === "number") {
        resolvedNextPc = result.nextPc >>> 0;
      }
    }

    this.pc = resolvedNextPc >>> 0;
    if (!result.exception && !result.halt && (this.pc & 0x3) !== 0) {
      const invalidPc = this.pc >>> 0;
      const hasDelayedBd = pendingBranchAddress !== null;
      const exlWasActive = (this.cop0Registers[COP0_REGISTERS.status] & COP0_STATUS_EXCEPTION_LEVEL) !== 0;
      if (hasDelayedBd && !exlWasActive) {
        this.pc = pendingBranchAddress >>> 0;
      }
      const fetchException = this.raiseException(
        EXCEPTION_CODES.ADDRESS_LOAD,
        translateText("Address not aligned on word boundary: {address}", { address: toHex(invalidPc) }),
        invalidPc,
        "run_instruction_fetch"
      );
      if (hasDelayedBd && !exlWasActive) {
        this.setCop0Value(COP0_REGISTERS.cause, (this.cop0Registers[COP0_REGISTERS.cause] | 0x80000000) >>> 0);
        if (typeof fetchException.nextPc !== "number") this.pc = invalidPc;
      }
      this.delayedBranchTarget = null;
      this.delayedBranchAddress = null;
      result = { ...result, ...fetchException };
      if (typeof fetchException.nextPc === "number") {
        this.pc = fetchException.nextPc >>> 0;
      }
    }
    if (result.halt) {
      this.halted = true;
    }

    const nextPc = this.pc >>> 0;
    let fellOffBottom = false;
    if (!this.halted && !this.hasInstructionAt(nextPc)) {
      this.halted = true;
      fellOffBottom = true;
      result = {
        ...result,
        haltReason: result.haltReason ?? "cliff",
        message: result.message ?? translateText("Program completed.")
      };
    }

    const sleepMs = Number.isFinite(result.sleepMs) ? Math.max(0, result.sleepMs | 0) : 0;
    const controlTransferPending = this.delayedBranchAddress === currentPc && this.delayedBranchTarget !== null;
    if (this.instructionObservers.size > 0) {
      this.notifyInstructionObservers({
        type: "instruction",
        executedAddress: currentPc,
        // An interrupt replaced the instruction, so nothing at this address ran yet.
        executedInstruction: interruptDelivered ? "" : (decodedInstruction ?? ""),
        controlTransferTarget: result.nextPc,
        controlTransferPending,
        machineWord,
        exception: result.exception === true,
        interrupt: interruptDelivered,
        haltReason: result.haltReason
      });
    }
    let runtimeEvent = null;
    if (previousState) {
      const journal = this.finalizeCapturedState(previousState);
      if (captureHistory) this.pushExecutionHistory(journal);
      if (includeRuntimeEvent) {
        runtimeEvent = this.createRuntimeEvent(journal, {
          executedAddress: currentPc,
          executedInstruction: interruptDelivered ? "" : (decodedInstruction ?? ""),
          opcode: interruptDelivered ? "" : decodedEntry.opcode,
          instructionTokens: interruptDelivered ? EMPTY_RUNTIME_EVENT_LIST : decodedEntry.tokens,
          instructionOperands: interruptDelivered ? EMPTY_RUNTIME_EVENT_LIST : decodedEntry.operands,
          machineWord,
          controlTransferTarget: result.nextPc,
          controlTransferPending,
          memoryAccesses: runtimeMemoryAccesses,
          exception: result.exception === true,
          interrupt: interruptDelivered,
          haltReason: result.haltReason
        });
      }
    }
    this.activeHistoryJournal = null;

    return attachSnapshot({
      ok: true,
      done: this.halted,
      sleepMs,
      runIo: result.runIo === true,
      exception: result.exception === true,
      ...(result.faultGroup ? { faultGroup: result.faultGroup, faultDetail: result.faultDetail } : {}),
      haltReason: result.haltReason,
      executedAddress: currentPc,
      executedInstruction: decodedInstruction ?? "",
      machineWord,
      runtimeEvent,
      message: result.message ?? (
        includeMessage && row
          ? translateText("Executed line {line}.", { line: row.line })
          : ""
      ),
      messageCode: fellOffBottom || result.message || (!includeMessage && !deferMessage) || !row
        ? undefined
        : "executed-line"
    });
  }
  go(maxSteps = 500) {
    if (!this.assembled) {
      return { ok: false, message: translateText("Program is not assembled.") };
    }

    let requestedSteps;
    try {
      requestedSteps = Number(maxSteps);
    } catch {
      requestedSteps = NaN;
    }
    if (!Number.isSafeInteger(requestedSteps) || requestedSteps < 0) {
      return { ok: false, message: translateText("Maximum execution steps must be a non-negative integer.") };
    }
    const stepLimit = Math.min(requestedSteps, MAX_ENGINE_GO_STEPS);

    const initialStepCount = this.steps;
    let executed = 0;
    let lastResult = null;

    while (executed < stepLimit) {
      if (
        !this.halted
        && this.pendingExternalInterrupt === 0
        && (this.breakpointsEnabled === false || this.breakpoints.size === 0)
        && this.settings.delayedBranching !== true
        && this.settings.selfModifyingCode !== true
        && this.canUseCompiledExecution()
      ) {
        const fastPc = this.pc >>> 0;
        const ct = this.compiledText;
        if (fastPc >= ct.base && fastPc < ct.end && (fastPc & 3) === 0) {
          const fastIdx = (fastPc - ct.base) >>> 2;
          if ((ct.flags[fastIdx] & COMPILED_FLAG_VALID) !== 0 && ct.opIds[fastIdx] !== OP_FALLBACK) {
            const batch = this.runCompiledBatch(stepLimit - executed);
            executed += batch.executed;
            if (batch.lastResult) lastResult = batch.lastResult;
            if (batch.stopped || executed >= stepLimit) break;
            continue;
          }
        }
      }

      // The run loop returns one final snapshot; constructing a full snapshot
      // for every intermediate instruction needlessly walks the visible state.
      // Only the last step's user-facing message is returned by go(). Defer
      // formatting ordinary line messages until the loop has stopped.
      const stepResult = this.step(GO_STEP_OPTIONS);
      lastResult = stepResult;

      if (!stepResult.ok) {
        return stepResult;
      }

      if (
        stepResult.stoppedOnBreakpoint
        || stepResult.done
        || stepResult.waitingForInput
        || stepResult.haltReason
      ) {
        break;
      }

      executed += 1;
    }

    const stoppedOnBreakpoint = lastResult?.stoppedOnBreakpoint === true;
    const waitingForInput = lastResult?.waitingForInput === true;
    const exception = lastResult?.exception === true && lastResult?.done === true;
    const haltReason = lastResult?.haltReason ?? null;
    const stepLimitReached = (
      !this.halted
      && !stoppedOnBreakpoint
      && !waitingForInput
      && !exception
      && haltReason === null
      && executed >= stepLimit
    );
    const textRowByAddress = this.program.textRowByAddress;
    const finalRow = lastResult?.messageCode === "executed-line"
      ? (textRowByAddress
        ? textRowByAddress.get(lastResult.executedAddress)
        : this.program.textRows.find((row) => row.address === lastResult.executedAddress))
      : null;
    const message = finalRow
      ? translateText("Executed line {line}.", { line: finalRow.line })
      : lastResult?.message ?? translateText("Execution stopped.");

    return {
      ok: true,
      done: this.halted,
      stoppedOnBreakpoint,
      waitingForInput,
      exception,
      ...(exception && lastResult?.faultGroup ? { faultGroup: lastResult.faultGroup, faultDetail: lastResult.faultDetail } : {}),
      haltReason,
      stepLimitReached,
      message,
      stepsExecuted: Math.max(0, this.steps - initialStepCount),
      snapshot: this.getSnapshot()
    };
  }

  backstep() {
    if (this.executionHistory.length === 0) {
      return { ok: false, message: translateText("No backstep history available.") };
    }

    const stepBefore = this.steps;
    const pcBefore = this.pc >>> 0;
    const previousState = this.executionHistory.peekNewestRaw();
    if (!this.restoreState(previousState)) {
      return { ok: false, message: translateText("[error] Failed to save to browser storage.") };
    }
    this.executionHistory.popRaw();
    this._fbMirror = null;
    this._fbDirtyRows = null;
    this._fbDirtyHasRows = false;
    this._fbMirrorSpan = 0;

    return {
      ok: true,
      message: translateText("Returned to {address}.", { address: toHex(this.pc) }),
      runtimeEvent: {
        type: "backstep",
        stepBefore,
        stepAfter: this.steps,
        pcBefore,
        pcAfter: this.pc >>> 0,
        backstepDepth: this.executionHistory.length,
        historyStartStep: this.getBackstepHistoryStartStep()
      },
      snapshot: this.getSnapshot()
    };
  }
  getSnapshot(options = {}) {
    const shareMemoryWords = options.shareMemoryWords === true;
    const includeTextRows = options.includeTextRows !== false;
    const includeLabels = options.includeLabels !== false;
    const includeDataRows = options.includeDataRows !== false;
    const includeRegisters = options.includeRegisters !== false;
    const includeMemoryWords = options.includeMemoryWords !== false;

    let rows = [];
    if (includeTextRows) {
      const textRows = this.program.textRows;
      const rowCount = textRows.length;
      const currentPc = this.pc;
      const hasBreakpoints = this.breakpoints.size > 0;
      rows = new Array(rowCount);
      for (let i = 0; i < rowCount; i += 1) {
        const row = textRows[i];
        rows[i] = {
          index: row.index,
          address: row.address,
          line: row.line,
          source: row.source,
          basic: row.basic,
          code: row.code,
          machineCodeHex: row.machineCodeHex,
          addressHex: row.addressHex || toHex(row.address),
          isCurrent: row.address === currentPc,
          breakpoint: hasBreakpoints && this.breakpoints.has(row.address)
        };
      }
    }

    let labels = [];
    if (includeLabels) {
      const cachedLabels = this.program.sortedLabels;
      if (Array.isArray(cachedLabels) && cachedLabels.length === this.program.labels.size) {
        const labelCount = cachedLabels.length;
        labels = new Array(labelCount);
        for (let i = 0; i < labelCount; i += 1) {
          const item = cachedLabels[i];
          labels[i] = { label: item.label, address: item.address, addressHex: item.addressHex };
        }
      } else {
        labels = [...this.program.labels.entries()]
          .map(([label, address]) => ({
            label,
            address,
            addressHex: toHex(address)
          }))
          .sort((a, b) => a.address - b.address);
      }
    }

    const dataRows = [];
    if (includeDataRows) {
      const dataBase = this.memoryMap.dataBase >>> 0;
      for (let i = 0; i < 32; i += 1) {
        const address = (dataBase + i * 4) >>> 0;
        const value = this.memoryWords.get(address) ?? 0;
        dataRows.push({
          address,
          addressHex: toHex(address),
          value,
          valueUnsigned: value >>> 0,
          valueHex: toHex(value)
        });
      }
    }

    const hexValues = this._regHexValues;
    const hexStrings = this._regHexStrings;
    const pcVal = this.pc | 0;
    let pcHex = hexStrings[0];
    if (hexValues[0] !== pcVal) {
      hexValues[0] = pcVal;
      pcHex = toHex(pcVal);
      hexStrings[0] = pcHex;
    }

    const registerRows = [];
    if (includeRegisters) {
      registerRows.push({
        index: "pc",
        name: "$pc",
        value: pcVal,
        valueUnsigned: pcVal >>> 0,
        valueHex: pcHex
      });

      for (let i = 0; i < USER_REGISTER_NAMES.length; i += 1) {
        const value = this.registers[i] | 0;
        const slot = i + 1;
        let valueHex = hexStrings[slot];
        if (hexValues[slot] !== value) {
          hexValues[slot] = value;
          valueHex = toHex(value);
          hexStrings[slot] = valueHex;
        }
        registerRows.push({
          index: i,
          name: USER_REGISTER_NAMES[i],
          value,
          valueUnsigned: value >>> 0,
          valueHex
        });
      }

      for (let i = 0; i < EXTRA_REGISTER_NAMES.length; i += 1) {
        const index = USER_REGISTER_NAMES.length + i;
        const value = this.registers[index] | 0;
        const slot = index + 1;
        let valueHex = hexStrings[slot];
        if (hexValues[slot] !== value) {
          hexValues[slot] = value;
          valueHex = toHex(value);
          hexStrings[slot] = valueHex;
        }
        registerRows.push({
          index,
          name: EXTRA_REGISTER_NAMES[i],
          value,
          valueUnsigned: value >>> 0,
          valueHex
        });
      }
    }

    const cop0Len = this.cop0Registers.length;
    const cop0Copy = new Array(cop0Len);
    for (let i = 0; i < cop0Len; i += 1) cop0Copy[i] = this.cop0Registers[i];
    const cop1Len = this.cop1Registers.length;
    const cop1Copy = new Array(cop1Len);
    for (let i = 0; i < cop1Len; i += 1) cop1Copy[i] = this.cop1Registers[i];
    const fpuLen = this.fpuConditionFlags.length;
    const fpuCopy = new Array(fpuLen);
    for (let i = 0; i < fpuLen; i += 1) fpuCopy[i] = this.fpuConditionFlags[i];

    return {
      runtimeRevision: this.runtimeRevision >>> 0,
      assembled: this.assembled,
      halted: this.halted,
      steps: this.steps,
      backstepDepth: this.executionHistory.length,
      backstepHistoryStartStep: this.getBackstepHistoryStartStep(),
      backstepHistoryBytes: this.getBackstepHistoryUsageBytes(),
      backstepHistoryBudgetBytes: this.getBackstepHistoryBudgetBytes(),
      memoryUsageBytes: this.getMemoryUsageBytes(),
      maxMemoryBytes: this.getMaxMemoryBytes(),
      pc: this.pc,
      pcHex,
      textRowsIncluded: includeTextRows,
      textRowCount: this.program.textRows.length,
      textRows: rows,
      dataRows,
      labelsIncluded: includeLabels,
      labels,
      registers: registerRows,
      memoryWords: includeMemoryWords
        ? (shareMemoryWords ? this.memoryWords : new Map(this.memoryWords))
        : new Map(),
      llReservationAddress: this.llReservationAddress == null ? null : (this.llReservationAddress >>> 0),
      lastMemoryWriteAddress: this.lastMemoryWriteAddress == null ? null : (this.lastMemoryWriteAddress >>> 0),
      bitmapMmioConfig: cloneBitmapMmioConfig(this.bitmapMmioConfig),
      pendingExternalInterrupt: this.pendingExternalInterrupt | 0,
      cop0: cop0Copy,
      cop1: cop1Copy,
      fpuFlags: fpuCopy,
      fpuControlStatus: this.getFpuControlStatus(),
      ...(this.system?.isAnyActive?.() ? { systemSummary: this.system.getSummary() } : {}),
      warnings: this.program.warnings.length === 0 ? [] : this.program.warnings.map((warning) => ({ ...warning })),
      errors: this.program.errors.length === 0 ? [] : this.program.errors.map((error) => ({ ...error }))
    };
  }  branchTarget(token, nextPc) {
    const label = this.resolveLabelAddress(token);
    if (label !== null) return label;

    const immediate = parseImmediate(token);
    if (Number.isFinite(immediate)) return (nextPc + (immediate << 2)) >>> 0;

    const expression = this.resolveValue(token);
    if (Number.isFinite(expression)) return expression >>> 0;
    return null;
  }
  resolvePreparedBranchTarget(token, nextPc, preparedInstruction = null) {
    if (!preparedInstruction || typeof preparedInstruction !== "object") {
      return this.branchTarget(token, nextPc);
    }
    if (
      preparedInstruction.branchTargetResolved !== true
      || preparedInstruction.branchTargetToken !== token
      || preparedInstruction.branchTargetNextPc !== (nextPc >>> 0)
    ) {
      preparedInstruction.branchTargetToken = token;
      preparedInstruction.branchTargetNextPc = nextPc >>> 0;
      preparedInstruction.branchTargetValue = this.branchTarget(token, nextPc);
      preparedInstruction.branchTargetResolved = true;
    }
    return preparedInstruction.branchTargetValue;
  }
  resolvePreparedJumpTarget(token, preparedInstruction = null) {
    if (!preparedInstruction || typeof preparedInstruction !== "object") {
      const label = this.resolveLabelAddress(token);
      if (label !== null) return label;
      const absolute = parseImmediate(token);
      if (Number.isFinite(absolute)) return absolute >>> 0;
      const resolved = this.resolveValue(token);
      return Number.isFinite(resolved) ? (resolved >>> 0) : null;
    }
    if (
      preparedInstruction.jumpTargetResolved !== true
      || preparedInstruction.jumpTargetToken !== token
    ) {
      let target = this.resolveLabelAddress(token);
      if (target === null) {
        const absolute = parseImmediate(token);
        target = Number.isFinite(absolute) ? (absolute >>> 0) : null;
      }
      if (target === null) {
        const resolved = this.resolveValue(token);
        target = Number.isFinite(resolved) ? (resolved >>> 0) : null;
      }
      preparedInstruction.jumpTargetToken = token;
      preparedInstruction.jumpTargetValue = target;
      preparedInstruction.jumpTargetResolved = true;
    }
    return preparedInstruction.jumpTargetValue;
  }
  resetPerfCounters() {
    this._perfInstructions = 0;
    this._perfCompiledSteps = 0;
    this._perfMemReads = 0;
    this._perfMemWrites = 0;
    this._perfBytesRead = 0;
    this._perfBytesWritten = 0;
    this._perfSyscalls = 0;
  }

  getPerfCounters() {
    return {
      instructions: this._perfInstructions || 0,
      compiledSteps: this._perfCompiledSteps || 0,
      memReads: this._perfMemReads || 0,
      memWrites: this._perfMemWrites || 0,
      bytesRead: this._perfBytesRead || 0,
      bytesWritten: this._perfBytesWritten || 0,
      syscalls: this._perfSyscalls || 0,
      steps: this.steps || 0,
      pc: this.pc >>> 0,
      halted: this.halted === true,
      assembled: this.assembled === true,
      memoryWordCount: this.memoryWords?.size || 0,
      memoryByteCount: this.memoryBytes?.size || 0,
      heapBytes: this.memoryMap?.heapBase != null ? Math.max(0, (this.heapPointer >>> 0) - (this.memoryMap.heapBase >>> 0)) : 0,
      historyCount: this.executionHistory?.count || 0,
      historyBytes: this.executionHistory?.bytes || 0,
      historyCapacity: this.backstepHistoryPolicy?.maxBacksteps || 0,
      compiledCount: this.compiledText?.opIds?.length || 0,
      breakpointsCount: this.breakpoints?.size || 0,
      observerCount: (this.instructionObservers?.size || 0) + (this.memoryAccessObservers?.size || 0),
      pagedCacheCount: this._memPages?.size || 0
    };
  }

  executeSyscall() {
    this._perfSyscalls += 1;
    const service = this.registers[2] | 0;
    const outerHistoryJournal = this.activeHistoryJournal;
    const syscallTransaction = this.captureState({ captureMemory: true });
    this.activeSyscallJournal = syscallTransaction;

    try {
      return dispatchMipsSyscall(this, service);
    } catch (error) {
      const rollbackJournal = this.finalizeCapturedState(syscallTransaction);
      this.activeSyscallJournal = null;
      this.activeHistoryJournal = null;
      // A host storage failure cannot prevent the machine from unwinding a syscall.
      this.restoreState(rollbackJournal, { allowUnpersistedVfs: true });
      this.activeHistoryJournal = outerHistoryJournal;
      if (error instanceof MarsMemoryAccessError) throw error;
      return this.raiseException(
        EXCEPTION_CODES.SYSCALL,
        error instanceof Error ? error.message : (error || localizeSyscallText("syscall resource limit exceeded"))
      );
    } finally {
      if (this.activeSyscallJournal === syscallTransaction) {
        this.activeSyscallJournal = null;
      }
    }
  }
  resolvePreparedRegisterOperand(tokens, operands, index) {
    if (!Array.isArray(operands)) return this.resolveRegister(tokens[index]);
    const cached = operands[index];
    if (cached !== undefined) return cached;
    const resolved = this.resolveRegister(tokens[index]);
    operands[index] = resolved;
    return resolved;
  }
  resolvePreparedFloatRegisterOperand(tokens, operands, index) {
    if (!Array.isArray(operands)) return this.resolveFloatRegister(tokens[index]);
    const cached = operands[index];
    if (cached !== undefined) return cached;
    const resolved = this.resolveFloatRegister(tokens[index]);
    operands[index] = resolved;
    return resolved;
  }
  resolvePreparedImmediateOperand(tokens, operands, index) {
    if (!Array.isArray(operands)) return this.resolveValue(tokens[index]);
    const cached = operands[index];
    if (cached !== undefined) return cached;
    const resolved = this.resolveValue(tokens[index]);
    operands[index] = resolved;
    return resolved;
  }
  executeInstruction(source, preparedTokens = null, preparedInstruction = null) {
    const tokens = Array.isArray(preparedTokens) ? preparedTokens : tokenizeStatement(source);
    if (!tokens.length) return EMPTY_INSTRUCTION_RESULT;

    const opcode = preparedInstruction?.opcode || tokens[0].toLowerCase();
    const registerOperands = preparedInstruction?.registerOperands;
    const floatRegisterOperands = preparedInstruction?.floatRegisterOperands;
    const immediateOperands = preparedInstruction?.immediateOperands;
    const asSigned16 = signExtend16;
    const saturatingInt = saturatingInt32;
    const roundNearestEven = roundNearestEven32;

    if (opcode === "syscall") {
      const syscallResult = this.executeSyscall();
      if (!syscallResult?.waitForInput) this.llReservationAddress = null;
      return syscallResult;
    }
    if (opcode === "nop") {
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (this.system?.isPrivilegeActive?.() && PRIVILEGED_SYSTEM_OPCODES.has(opcode) && this.system.isUserMode()) {
      return this.raiseSystemException({
        exceptionCode: EXCEPTION_CODES.COPROCESSOR_UNUSABLE,
        detail: "run_coprocessor_unusable",
        message: translateText("Privileged instruction '{opcode}' executed in user mode.", { opcode })
      });
    }

    if (opcode === "eret") {
      this.llReservationAddress = null;
      const status = this.cop0Registers[COP0_REGISTERS.status] | 0;
      if ((status & (1 << 2)) !== 0) {
        // ERL set: clear ERL and return to ErrorEPC ($30)
        this.setCop0Value(COP0_REGISTERS.status, status & ~(1 << 2));
        this.forceZeroRegister();
        return { nextPc: this.cop0Registers[COP0_REGISTERS.errorepc] >>> 0, noDelay: true };
      }
      this.setCop0Value(
        COP0_REGISTERS.status,
        status & ~(1 << 1)
      );
      this.forceZeroRegister();
      return { nextPc: this.cop0Registers[COP0_REGISTERS.epc] >>> 0, noDelay: true };
    }

    if (opcode === "tlbr") { this.system?.executeTlbr?.(); return EMPTY_INSTRUCTION_RESULT; }
    if (opcode === "tlbwi") { this.system?.executeTlbwi?.(); return EMPTY_INSTRUCTION_RESULT; }
    if (opcode === "tlbwr") { this.system?.executeTlbwr?.(); return EMPTY_INSTRUCTION_RESULT; }
    if (opcode === "tlbp") { this.system?.executeTlbp?.(); return EMPTY_INSTRUCTION_RESULT; }
    if (opcode === "sync") { return EMPTY_INSTRUCTION_RESULT; }
    if (opcode === "wait") {
      if (this.pendingExternalInterrupt !== 0 || this.system?.hasDeliverableInterrupt?.()) {
        return EMPTY_INSTRUCTION_RESULT;
      }
      // In System Mode with no pending interrupt or queued device input,
      // yield one UI frame (~16 ms) instead of pinning a CPU core at 100%.
      if (this.system?.isSystemDevicesActive?.() && !this.system.hasPendingInput?.()) {
        return { sleepMs: 16 };
      }
      return { sleepMs: 1 };
    }
    if (opcode === "di" || opcode === "ei") {
      const rt = tokens.length >= 2 ? this.resolvePreparedRegisterOperand(tokens, registerOperands, 1) : 0;
      const oldStatus = this.cop0Registers[COP0_REGISTERS.status] | 0;
      if (rt !== null && rt !== 0) this.setRegisterValue(rt, oldStatus);
      this.setCop0Value(COP0_REGISTERS.status, opcode === "ei" ? (oldStatus | 1) : (oldStatus & ~1));
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }
    if (opcode === "rdhwr" && tokens.length >= 3) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rdNorm = normalizeRegisterToken(tokens[2]);
      const rd = /^\d+$/.test(rdNorm) ? Number.parseInt(rdNorm, 10) : this.resolvePreparedImmediateOperand(tokens, immediateOperands, 2);
      if (rt !== null && Number.isFinite(rd)) {
        const hw = rd | 0;
        let val = 0;
        if (hw === 2) val = this.cop0Registers[COP0_REGISTERS.count] | 0;
        else if (hw === 3) val = 1;
        else if (hw === 29) val = this.system ? this.system.readCop0(4, 2) : 0;
        this.setRegisterValue(rt, val);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (opcode === "break") {
      const code = tokens.length >= 2 ? (this.resolvePreparedImmediateOperand(tokens, immediateOperands, 1) | 0) : 0;
      // Mini-C uses break 7 to signal division by zero.
      const detail = code === 7 ? "run_divide_by_zero" : "run_break_instruction";
      return this.raiseException(EXCEPTION_CODES.BREAKPOINT, translateText("break instruction executed; code = {code}", { code }), null, detail);
    }

    if (opcode === "lui" && tokens.length >= 3) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const value = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 2);
      if (rt !== null && Number.isFinite(value)) this.setRegisterValue(rt, clamp32(zeroExtend16(value) << 16));
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "addi" || opcode === "addiu" || opcode === "andi") && tokens.length >= 4) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const value = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3);
      if (rt !== null && rs !== null && Number.isFinite(value)) {
        const sourceValue = this.registers[rs] | 0;
        if (opcode === "andi") {
          this.setRegisterValue(rt, sourceValue & zeroExtend16(value));
        } else {
          const immediate = asSigned16(value | 0);
          if (opcode === "addi") {
            if (addOverflow32(sourceValue, immediate)) {
              return this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
            }
          }
          this.setRegisterValue(rt, add32(sourceValue, immediate));
        }
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "beq" || opcode === "bne") && tokens.length >= 4) {
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const target = this.resolvePreparedBranchTarget(tokens[3], (this.pc + 4) >>> 0, preparedInstruction);
      if (rs !== null && rt !== null && target !== null) {
        const take = opcode === "beq"
          ? this.registers[rs] === this.registers[rt]
          : this.registers[rs] !== this.registers[rt];
        if (take) return { nextPc: target };
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "j" || opcode === "jal") && tokens.length >= 2) {
      const target = this.resolvePreparedJumpTarget(tokens[1], preparedInstruction);
      if (target !== null) {
        if (opcode === "jal") {
          const linkPc = (this.pc + 4 + (this.settings.delayedBranching ? 4 : 0)) >>> 0;
          this.setRegisterValue(31, clamp32(linkPc));
        }
        this.forceZeroRegister();
        return { nextPc: target };
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "lw" || opcode === "sw") && tokens.length >= 3) {
      const address = this.resolvePreparedMemoryAddress(tokens[2], preparedInstruction);
      if (!Number.isFinite(address)) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      const addr = address >>> 0;
      const gpr = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      if (gpr === null) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      try {
        if (opcode === "lw") this.setRegisterValue(gpr, this.readWord(addr));
        else this.writeWord(addr, this.registers[gpr]);
      } catch (error) {
        if (error?.isSystemException === true) return this.raiseSystemException(error);
        const writeOp = opcode === "sw";
        return this.raiseException(
          writeOp ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD,
          error?.message ?? translateText("memory exception"),
          addr
        );
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "lb" || opcode === "lbu" || opcode === "sb" || opcode === "lh" || opcode === "lhu" || opcode === "sh") && tokens.length >= 3) {
      const address = this.resolvePreparedMemoryAddress(tokens[2], preparedInstruction);
      if (!Number.isFinite(address)) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      const addr = address >>> 0;
      const gpr = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      if (gpr === null) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      const writeOp = opcode === "sb" || opcode === "sh";
      try {
        if (opcode === "lb") this.setRegisterValue(gpr, this.readByte(addr, true));
        else if (opcode === "lbu") this.setRegisterValue(gpr, this.readByte(addr, false));
        else if (opcode === "sb") this.writeByte(addr, this.registers[gpr]);
        else if (opcode === "lh") this.setRegisterValue(gpr, this.readHalf(addr, true));
        else if (opcode === "lhu") this.setRegisterValue(gpr, this.readHalf(addr, false));
        else this.writeHalf(addr, this.registers[gpr]);
      } catch (error) {
        if (error?.isSystemException === true) return this.raiseSystemException(error);
        return this.raiseException(
          writeOp ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD,
          error?.message ?? translateText("memory exception"),
          addr
        );
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "add" || opcode === "addu" || opcode === "sub" || opcode === "subu") && tokens.length >= 4) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 3);
      if (rd !== null && rs !== null && rt !== null) {
        const a = this.registers[rs] | 0;
        const b = this.registers[rt] | 0;
        if (opcode === "add" && addOverflow32(a, b)) {
          return this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
        }
        if (opcode === "sub" && subOverflow32(a, b)) {
          return this.raiseException(EXCEPTION_CODES.OVERFLOW, translateText("arithmetic overflow"));
        }
        this.setRegisterValue(rd, opcode === "sub" || opcode === "subu" ? sub32(a, b) : add32(a, b));
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.arithmetic.has(opcode) && tokens.length >= 4) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 3);
      if (rd !== null && rs !== null && rt !== null) {
        const a = this.registers[rs] | 0;
        const b = this.registers[rt] | 0;
        if (opcode === "and") this.setRegisterValue(rd, a & b);
        else if (opcode === "or") this.setRegisterValue(rd, a | b);
        else if (opcode === "xor") this.setRegisterValue(rd, a ^ b);
        else if (opcode === "nor") this.setRegisterValue(rd, ~(a | b));
        else if (opcode === "slt") this.setRegisterValue(rd, a < b ? 1 : 0);
        else if (opcode === "sltu") this.setRegisterValue(rd, (a >>> 0) < (b >>> 0) ? 1 : 0);
        else if (opcode === "mul") {
          this.setRegisterValue(32, mulSignedHi32(a, b));
          this.setRegisterValue(33, mulSignedLo32(a, b));
          this.setRegisterValue(rd, this.registers[33]);
        } else if (opcode === "movn") {
          if (b !== 0) this.setRegisterValue(rd, a);
        } else if (opcode === "movz") {
          if (b === 0) this.setRegisterValue(rd, a);
        }
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.immediateArithmetic.has(opcode) && tokens.length >= 4) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const value = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3);
      if (rt !== null && rs !== null && Number.isFinite(value)) {
        const a = this.registers[rs] | 0;
        const s16 = asSigned16(value | 0);
        if (opcode === "ori") this.setRegisterValue(rt, a | zeroExtend16(value));
        else if (opcode === "xori") this.setRegisterValue(rt, a ^ zeroExtend16(value));
        else if (opcode === "slti") this.setRegisterValue(rt, a < s16 ? 1 : 0);
        else this.setRegisterValue(rt, (a >>> 0) < (s16 >>> 0) ? 1 : 0);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.count.has(opcode) && tokens.length >= 3) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      if (rd !== null && rs !== null) {
        const value = this.registers[rs] | 0;
        this.setRegisterValue(rd, opcode === "clz" ? clz32(value) : clo32(value));
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.trapRegister.has(opcode) && tokens.length >= 3) {
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      if (rs !== null && rt !== null) {
        const a = this.registers[rs] | 0;
        const b = this.registers[rt] | 0;
        let trap = false;
        if (opcode === "teq") trap = a === b;
        else if (opcode === "tne") trap = a !== b;
        else if (opcode === "tge") trap = a >= b;
        else if (opcode === "tgeu") trap = (a >>> 0) >= (b >>> 0);
        else if (opcode === "tlt") trap = a < b;
        else trap = (a >>> 0) < (b >>> 0);
        if (trap) return this.raiseException(EXCEPTION_CODES.TRAP, translateText("trap"));
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.trapImmediate.has(opcode) && tokens.length >= 3) {
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const iv = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 2);
      if (rs !== null && Number.isFinite(iv)) {
        const a = this.registers[rs] | 0;
        const b = asSigned16(iv | 0);
        let trap = false;
        if (opcode === "teqi") trap = a === b;
        else if (opcode === "tnei") trap = a !== b;
        else if (opcode === "tgei") trap = a >= b;
        else if (opcode === "tgeiu") trap = (a >>> 0) >= (b >>> 0);
        else if (opcode === "tlti") trap = a < b;
        else trap = (a >>> 0) < (b >>> 0);
        if (trap) return this.raiseException(EXCEPTION_CODES.TRAP, translateText("trap"));
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.shifts.has(opcode) && tokens.length >= 4) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const shamt = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3);
      if (rd !== null && rt !== null && Number.isFinite(shamt)) {
        const amount = shamt & 0x1f;
        if (opcode === "sll") this.setRegisterValue(rd, clamp32((this.registers[rt] << amount) >>> 0));
        else if (opcode === "srl") this.setRegisterValue(rd, clamp32(this.registers[rt] >>> amount));
        else this.setRegisterValue(rd, this.registers[rt] >> amount);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.variableShifts.has(opcode) && tokens.length >= 4) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 3);
      if (rd !== null && rt !== null && rs !== null) {
        const amount = this.registers[rs] & 0x1f;
        if (opcode === "sllv") this.setRegisterValue(rd, clamp32((this.registers[rt] << amount) >>> 0));
        else if (opcode === "srlv") this.setRegisterValue(rd, clamp32(this.registers[rt] >>> amount));
        else this.setRegisterValue(rd, this.registers[rt] >> amount);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.multiply.has(opcode) && tokens.length >= 3) {
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      if (rs !== null && rt !== null) {
        const a = this.registers[rs] | 0;
        const b = this.registers[rt] | 0;
        if (opcode === "mult" || opcode === "multu") {
          if (opcode === "mult") {
            this.setRegisterValue(32, mulSignedHi32(a, b));
            this.setRegisterValue(33, mulSignedLo32(a, b));
          } else {
            this.setRegisterValue(32, mulUnsignedHi32(a, b));
            this.setRegisterValue(33, mulUnsignedLo32(a, b));
          }
        } else if (opcode === "div" || opcode === "divu") {
          if (b !== 0) {
            if (opcode === "div") {
              this.setRegisterValue(33, divSignedQuot32(a, b));
              this.setRegisterValue(32, divSignedRem32(a, b));
            } else {
              this.setRegisterValue(33, divUnsignedQuot32(a, b));
              this.setRegisterValue(32, divUnsignedRem32(a, b));
            }
          }
        } else {
          const signed = opcode === "madd" || opcode === "msub";
          const add = opcode === "madd" || opcode === "maddu";
          const current = signed ? BigInt.asIntN(64, this.getHiLoBigInt()) : BigInt.asUintN(64, this.getHiLoBigInt());
          const product = signed ? BigInt.asIntN(64, BigInt(a) * BigInt(b)) : BigInt.asUintN(64, BigInt(a >>> 0) * BigInt(b >>> 0));
          this.setHiLoBigInt(add ? (current + product) : (current - product));
        }
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.hiLo.has(opcode) && tokens.length >= 2) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      if (rd !== null) {
        if (opcode === "mfhi") this.setRegisterValue(rd, this.registers[32]);
        else if (opcode === "mflo") this.setRegisterValue(rd, this.registers[33]);
        else if (opcode === "mthi") this.setRegisterValue(32, this.registers[rd]);
        else this.setRegisterValue(33, this.registers[rd]);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.cop0.has(opcode) && tokens.length >= 3) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const rd = this.resolveCop0Register(tokens[2]);
      const sel = tokens.length >= 4 ? ((this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3) | 0) & 0x7) : 0;
      if (rt !== null && rd !== null) {
        if (opcode === "mfc0") {
          const sysActive = Boolean(this.system?.isAnyActive?.());
          this.setRegisterValue(rt, sysActive ? this.system.readCop0(rd, sel) : (this.cop0Registers[rd] | 0));
        } else {
          const val = this.registers[rt] | 0;
          if (this.system?.isAnyActive?.()) this.system.writeCop0(rd, sel, val);
          else this.setCop0Value(rd, val);
        }
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.cop1.has(opcode) && tokens.length >= 3) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2);
      if (rt !== null && fs !== null) {
        if (opcode === "mfc1") this.setRegisterValue(rt, this.cop1Registers[fs] | 0);
        else this.setCop1Value(fs, this.registers[rt] | 0);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.cop1Control.has(opcode) && tokens.length >= 3) {
      const rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const control = this.resolveCop1ControlRegister(tokens[2]);
      if (rt !== null && control !== null) {
        if (opcode === "cfc1") this.setRegisterValue(rt, this.readCop1ControlRegister(control));
        else this.writeCop1ControlRegister(control, this.registers[rt]);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.memory.has(opcode) && tokens.length >= 3) {
      const address = this.resolvePreparedMemoryAddress(tokens[2], preparedInstruction);
      if (!Number.isFinite(address)) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      const addr = address >>> 0;
      const fpuMemoryOp = EXECUTION_OPCODE_GROUPS.cop1Memory.has(opcode);
      const gpr = fpuMemoryOp ? null : this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const fpr = fpuMemoryOp ? this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1) : null;
      if (fpuMemoryOp && fpr === null) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      if (!fpuMemoryOp && gpr === null) {
        this.forceZeroRegister();
        return EMPTY_INSTRUCTION_RESULT;
      }
      try {
        if (opcode === "ll") {
          const loadedValue = this.readWord(addr);
          this.setRegisterValue(gpr, loadedValue);
          if (this.system?.isMemoryHookActive?.()) {
            const tx = this.system.translateAddress(addr, "read");
            this.llReservationAddress = tx.ok ? (tx.paddr >>> 0) : addr;
          } else {
            this.llReservationAddress = addr;
          }
        }
        else if (opcode === "sc") {
          this.assertAddressInStrictMemoryModel(addr, 4, "write");
          if (addr % 4 !== 0) {
            throw new Error(translateText("Address not aligned on word boundary: {address}", { address: toHex(addr) }));
          }
          let checkAddr = addr;
          if (this.system?.isMemoryHookActive?.()) {
            const tx = this.system.translateAddress(addr, "write");
            if (!tx.ok) throw tx.exception;
            checkAddr = tx.paddr >>> 0;
          } else {
            this.assertWritableAddress(addr, 4);
          }
          const source = this.registers[gpr] | 0;
          const succeeded = this.llReservationAddress != null
            && (this.llReservationAddress >>> 0) === checkAddr;
          this.llReservationAddress = null;
          if (succeeded) this.writeWord(addr, source);
          this.setRegisterValue(gpr, succeeded ? 1 : 0);
        }
        else if (opcode === "lwl") {
          const baseAddress = (addr - (addr & 0x3)) >>> 0;
          this.assertAddressInStrictMemoryModel(baseAddress, (addr & 0x3) + 1, "read");
          let result = this.registers[gpr] | 0;
          for (let i = 0; i <= addr % 4; i += 1) result = setWordByte(result, 3 - i, this.readByte((addr - i) >>> 0, false));
          this.setRegisterValue(gpr, result);
        } else if (opcode === "lwr") {
          this.assertAddressInStrictMemoryModel(addr, 4 - (addr & 0x3), "read");
          let result = this.registers[gpr] | 0;
          for (let i = 0; i <= 3 - (addr % 4); i += 1) result = setWordByte(result, i, this.readByte((addr + i) >>> 0, false));
          this.setRegisterValue(gpr, result);
        } else if (opcode === "swl") {
          const source = this.registers[gpr] | 0;
          const width = (addr % 4) + 1;
          const baseAddress = (addr - width + 1) >>> 0;
          if (this.system?.isMemoryHookActive?.()) {
            for (let i = 0; i < width; i += 1) {
              const tx = this.system.translateAddress((baseAddress + i) >>> 0, "write");
              if (!tx.ok) throw tx.exception;
            }
            for (let i = 0; i < width; i += 1) {
              this.writeByte((baseAddress + i) >>> 0, getWordByte(source, 4 - width + i));
            }
          } else {
            const values = Array.from(
              { length: width },
              (_unused, index) => getWordByte(source, 4 - width + index)
            );
            this.writeBytesAtomic(baseAddress, values);
            if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
              for (let i = 0; i < width; i += 1) {
                this.notifyMemoryObservers("write", (addr - i) >>> 0, 1, getWordByte(source, 3 - i));
              }
            }
          }
        } else if (opcode === "swr") {
          const source = this.registers[gpr] | 0;
          const width = 4 - (addr % 4);
          if (this.system?.isMemoryHookActive?.()) {
            for (let i = 0; i < width; i += 1) {
              const tx = this.system.translateAddress((addr + i) >>> 0, "write");
              if (!tx.ok) throw tx.exception;
            }
            for (let i = 0; i < width; i += 1) {
              this.writeByte((addr + i) >>> 0, getWordByte(source, i));
            }
          } else {
            const values = Array.from({ length: width }, (_unused, index) => getWordByte(source, index));
            this.writeBytesAtomic(addr, values);
            if (this.activeRuntimeMemoryAccesses !== null || this.memoryAccessObservers.size > 0) {
              for (let i = 0; i < width; i += 1) {
                this.notifyMemoryObservers("write", (addr + i) >>> 0, 1, getWordByte(source, i));
              }
            }
          }
        } else if (opcode === "lwc1") this.setCop1Value(fpr, this.readWord(addr));
        else if (opcode === "swc1") this.writeWord(addr, this.cop1Registers[fpr]);
        else if (opcode === "ldc1") {
          if ((fpr & 1) !== 0) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("first register must be even-numbered"));
          const { lowWord, highWord } = this.readDoubleWords(addr);
          this.setCop1Value(fpr, lowWord);
          this.setCop1Value(fpr + 1, highWord);
        } else if (opcode === "sdc1") {
          if ((fpr & 1) !== 0) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("first register must be even-numbered"));
          this.writeDoubleWords(addr, this.cop1Registers[fpr], this.cop1Registers[fpr + 1]);
        }
      } catch (error) {
        if (error?.isSystemException === true) return this.raiseSystemException(error);
        const writeOp = EXECUTION_OPCODE_GROUPS.memoryWrite.has(opcode);
        return this.raiseException(writeOp ? EXCEPTION_CODES.ADDRESS_STORE : EXCEPTION_CODES.ADDRESS_LOAD, error?.message ?? translateText("memory exception"), addr);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.signedBranches.has(opcode) && tokens.length >= 3) {
      const rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      const target = this.resolvePreparedBranchTarget(tokens[2], (this.pc + 4) >>> 0, preparedInstruction);
      if (rs !== null && target !== null) {
        const value = this.registers[rs] | 0;
        const linkInstruction = opcode === "bgezal" || opcode === "bltzal";
        let take = false;
        if (opcode === "bgtz") take = value > 0;
        else if (opcode === "blez") take = value <= 0;
        else if (opcode === "bltz" || opcode === "bltzal") take = value < 0;
        else take = value >= 0;
        if (take) {
          if (linkInstruction) {
            const linkPc = (this.pc + 4 + (this.settings.delayedBranching ? 4 : 0)) >>> 0;
            this.setRegisterValue(31, clamp32(linkPc));
          }
          this.forceZeroRegister();
          return { nextPc: target };
        }
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.cop1Branches.has(opcode) && tokens.length >= 2) {
      let cc = 0;
      let targetToken = tokens[1];
      if (tokens.length >= 3) {
        const maybeCc = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 1);
        if (Number.isFinite(maybeCc)) {
          cc = (maybeCc | 0) & 0x7;
          targetToken = tokens[2];
        }
      }
      const target = this.resolvePreparedBranchTarget(targetToken, (this.pc + 4) >>> 0, preparedInstruction);
      if (target !== null) {
        const flag = this.getConditionFlag(cc);
        const take = opcode === "bc1t" ? flag === 1 : flag === 0;
        if (take) return { nextPc: target };
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if ((opcode === "jr" || opcode === "jalr") && tokens.length >= 2) {
      const rs = opcode === "jalr" && tokens.length >= 3 ? this.resolvePreparedRegisterOperand(tokens, registerOperands, 2) : this.resolvePreparedRegisterOperand(tokens, registerOperands, 1);
      if (rs !== null) {
        const jumpTarget = this.registers[rs] >>> 0;
        if (opcode === "jalr") {
          const rd = tokens.length >= 3 ? this.resolvePreparedRegisterOperand(tokens, registerOperands, 1) : 31;
          if (rd !== null) {
            const linkPc = (this.pc + 4 + (this.settings.delayedBranching ? 4 : 0)) >>> 0;
            this.setRegisterValue(rd, clamp32(linkPc));
          }
        }
        this.forceZeroRegister();
        return { nextPc: jumpTarget };
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.floatBinary.has(opcode) && tokens.length >= 4) {
      const kind = opcode.endsWith(".s") ? "s" : "d";
      const fd = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1), fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2), ft = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 3);
      if (fd === null || fs === null || ft === null) return EMPTY_INSTRUCTION_RESULT;
      if (kind === "d" && ((fd & 1) || (fs & 1) || (ft & 1))) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("double-precision register must be even-numbered"));
      const a = kind === "s" ? this.getFloat32(fs) : this.getFloat64(fs);
      const b = kind === "s" ? this.getFloat32(ft) : this.getFloat64(ft);
      let out = 0;
      if (opcode.startsWith("add")) out = a + b;
      else if (opcode.startsWith("sub")) out = a - b;
      else if (opcode.startsWith("mul")) out = a * b;
      else out = a / b;
      if (kind === "s") this.setFloat32(fd, out);
      else this.setFloat64(fd, out);
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.floatUnary.has(opcode) && tokens.length >= 3) {
      const kind = opcode.endsWith(".s") ? "s" : "d";
      const fd = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1), fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2);
      if (fd === null || fs === null) return EMPTY_INSTRUCTION_RESULT;
      if (kind === "d" && ((fd & 1) || (fs & 1))) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("double-precision register must be even-numbered"));
      if (opcode.startsWith("mov")) {
        if (kind === "s") this.setCop1Value(fd, this.cop1Registers[fs] | 0);
        else { this.setCop1Value(fd, this.cop1Registers[fs] | 0); this.setCop1Value(fd + 1, this.cop1Registers[fs + 1] | 0); }
        return EMPTY_INSTRUCTION_RESULT;
      }
      const input = kind === "s" ? this.getFloat32(fs) : this.getFloat64(fs);
      const out = opcode.startsWith("neg") ? -input : (opcode.startsWith("abs") ? Math.abs(input) : Math.sqrt(input));
      if (kind === "s") this.setFloat32(fd, out); else this.setFloat64(fd, out);
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.conditionalMove.has(opcode) && tokens.length >= 3) {
      const rd = this.resolvePreparedRegisterOperand(tokens, registerOperands, 1), rs = this.resolvePreparedRegisterOperand(tokens, registerOperands, 2);
      const cc = tokens.length >= 4 ? ((this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3) | 0) & 0x7) : 0;
      if (rd !== null && rs !== null) {
        const flag = this.getConditionFlag(cc);
        const take = opcode === "movt" ? flag === 1 : flag === 0;
        if (take) this.setRegisterValue(rd, this.registers[rs]);
      }
      this.forceZeroRegister();
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.floatConditionalMove.has(opcode) && tokens.length >= 3) {
      const kind = opcode.endsWith(".s") ? "s" : "d";
      const fd = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1), fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2);
      const cc = tokens.length >= 4 ? ((this.resolvePreparedImmediateOperand(tokens, immediateOperands, 3) | 0) & 0x7) : 0;
      if (fd === null || fs === null) return EMPTY_INSTRUCTION_RESULT;
      if (kind === "d" && ((fd & 1) || (fs & 1))) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("double-precision register must be even-numbered"));
      const flag = this.getConditionFlag(cc);
      const take = opcode.startsWith("movt") ? flag === 1 : flag === 0;
      if (take) {
        if (kind === "s") this.setCop1Value(fd, this.cop1Registers[fs] | 0);
        else { this.setCop1Value(fd, this.cop1Registers[fs] | 0); this.setCop1Value(fd + 1, this.cop1Registers[fs + 1] | 0); }
      }
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.floatConditionalMoveRegister.has(opcode) && tokens.length >= 4) {
      const kind = opcode.endsWith(".s") ? "s" : "d";
      const fd = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1), fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2), rt = this.resolvePreparedRegisterOperand(tokens, registerOperands, 3);
      if (fd === null || fs === null || rt === null) return EMPTY_INSTRUCTION_RESULT;
      if (kind === "d" && ((fd & 1) || (fs & 1))) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("double-precision register must be even-numbered"));
      const take = opcode.startsWith("movn") ? (this.registers[rt] | 0) !== 0 : (this.registers[rt] | 0) === 0;
      if (take) {
        if (kind === "s") this.setCop1Value(fd, this.cop1Registers[fs] | 0);
        else {
          this.setCop1Value(fd, this.cop1Registers[fs] | 0);
          this.setCop1Value(fd + 1, this.cop1Registers[fs + 1] | 0);
        }
      }
      return EMPTY_INSTRUCTION_RESULT;
    }
    if (EXECUTION_OPCODE_GROUPS.floatCompare.has(opcode)) {
      let cc = 0;
      let fsToken = tokens[1], ftToken = tokens[2];
      if (tokens.length >= 4) {
        const maybeCc = this.resolvePreparedImmediateOperand(tokens, immediateOperands, 1);
        if (Number.isFinite(maybeCc)) { cc = (maybeCc | 0) & 0x7; fsToken = tokens[2]; ftToken = tokens[3]; }
      }
      const fs = this.resolveFloatRegister(fsToken), ft = this.resolveFloatRegister(ftToken);
      if (fs === null || ft === null) return EMPTY_INSTRUCTION_RESULT;
      const kind = opcode.endsWith(".s") ? "s" : "d";
      if (kind === "d" && ((fs & 1) || (ft & 1))) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("double-precision register must be even-numbered"));
      const a = kind === "s" ? this.getFloat32(fs) : this.getFloat64(fs);
      const b = kind === "s" ? this.getFloat32(ft) : this.getFloat64(ft);
      let result = false;
      if (opcode.includes("c.eq")) result = a === b;
      else if (opcode.includes("c.lt")) result = a < b;
      else result = a <= b;
      this.setConditionFlag(cc, result ? 1 : 0);
      return EMPTY_INSTRUCTION_RESULT;
    }

    if (EXECUTION_OPCODE_GROUPS.floatConvert.has(opcode) && tokens.length >= 3) {
      const fd = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 1), fs = this.resolvePreparedFloatRegisterOperand(tokens, floatRegisterOperands, 2);
      if (fd === null || fs === null) return EMPTY_INSTRUCTION_RESULT;
      if (opcode.endsWith(".d") && (fs & 1)) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("second register must be even-numbered"));
      if (opcode.startsWith("cvt.d.") && (fd & 1)) return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("first register must be even-numbered"));

      if (opcode === "cvt.s.d") { this.setFloat32(fd, this.getFloat64(fs)); return EMPTY_INSTRUCTION_RESULT; }
      if (opcode === "cvt.d.s") { this.setFloat64(fd, this.getFloat32(fs)); return EMPTY_INSTRUCTION_RESULT; }
      if (opcode === "cvt.s.w") { this.setFloat32(fd, this.cop1Registers[fs] | 0); return EMPTY_INSTRUCTION_RESULT; }
      if (opcode === "cvt.d.w") { this.setFloat64(fd, this.cop1Registers[fs] | 0); return EMPTY_INSTRUCTION_RESULT; }
      if (opcode === "cvt.w.s" || opcode === "cvt.w.d") {
        const source = opcode.endsWith(".s") ? this.getFloat32(fs) : this.getFloat64(fs);
        this.setCop1Value(fd, saturatingInt(this.roundUsingFpuControl(source)));
        return EMPTY_INSTRUCTION_RESULT;
      }

      const source = opcode.endsWith(".s") ? this.getFloat32(fs) : this.getFloat64(fs);
      let rounded = 0;
      if (opcode.startsWith("round")) rounded = roundNearestEven(source);
      else if (opcode.startsWith("trunc")) rounded = truncNumber(source);
      else if (opcode.startsWith("ceil")) rounded = ceilNumber(source);
      else rounded = floorNumber(source);
      this.setCop1Value(fd, saturatingInt(rounded));
      return EMPTY_INSTRUCTION_RESULT;
    }

    return this.raiseException(EXCEPTION_CODES.RESERVED, translateText("Unsupported instruction '{opcode}'", { opcode }));
  }
  resolveValue(token) {
    return this.resolveValueWithMode(token, false);
  }
  resolveValueUnclamped(token) {
    return this.resolveValueWithMode(token, true);
  }
  resolveValueWithMode(token, preserveRange = false) {
    const immediate = parseImmediate(token);
    if (Number.isFinite(immediate)) {
      return immediate;
    }

    const expression = String(token ?? "").replace(/,/g, "").trim();
    if (!expression) return Number.NaN;

    const simpleMatch = /^([A-Za-z_.$][\w.$]*)([-+]\d+)?$/.exec(expression);
    if (simpleMatch && this.program.labels.has(simpleMatch[1])) {
      const base = this.program.labels.get(simpleMatch[1]) >>> 0;
      const delta = simpleMatch[2] ? Number.parseInt(simpleMatch[2], 10) : 0;
      return preserveRange ? (base + delta) : clamp32(base + delta);
    }

    const label = this.resolveLabelAddress(token);
    if (label !== null) {
      return label;
    }

    let unresolved = false;
    const substituted = expression.replace(/0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\b0[0-9]+\b|[A-Za-z_.$][\w.$]*/g, (symbol) => {
      if (/^0[xXbBoO]/.test(symbol)) {
        const numericLiteral = Number(symbol);
        if (Number.isFinite(numericLiteral)) return `${numericLiteral}`;
        unresolved = true;
        return symbol;
      }
      if (/^0[0-9]+$/.test(symbol)) {
        return `${Number.parseInt(symbol, 10)}`;
      }
      if (this.program.labels.has(symbol)) {
        return `${this.program.labels.get(symbol) >>> 0}`;
      }
      unresolved = true;
      return symbol;
    });

    if (unresolved) return Number.NaN;
    if (!/^[0-9a-fxX()\s+\-*/%<>&|^~]+$/.test(substituted)) return Number.NaN;

    try {
      const evaluated = Function(`"use strict"; return (${substituted});`)();
      if (!Number.isFinite(evaluated)) return Number.NaN;
      return preserveRange ? Math.trunc(evaluated) : clamp32(evaluated);
    } catch {
      return Number.NaN;
    }
  }
  resolveLabelAddress(token) {
    const label = stripToken(token);
    if (this.program.labels.has(label)) {
      return this.program.labels.get(label) >>> 0;
    }
    return null;
  }
  resolveRegister(token) {
    const normalized = normalizeRegisterToken(token);

    if (/^\d+$/.test(normalized)) {
      const index = Number.parseInt(normalized, 10);
      if (index >= 0 && index < USER_REGISTER_NAMES.length) {
        return index;
      }
      return null;
    }

    if (Object.prototype.hasOwnProperty.call(REGISTER_ALIASES, normalized)) {
      return REGISTER_ALIASES[normalized];
    }

    return null;
  }
}

const PROTO_STEP = MarsEngine.prototype.step;
const PROTO_EXECUTE_INSTRUCTION = MarsEngine.prototype.executeInstruction;
const PROTO_CAPTURE_STATE = MarsEngine.prototype.captureState;
const PROTO_BRANCH_TARGET = MarsEngine.prototype.branchTarget;
const PROTO_RESOLVE_LABEL_ADDRESS = MarsEngine.prototype.resolveLabelAddress;
const PROTO_RESOLVE_EXECUTION_MEMORY_OPERAND = MarsEngine.prototype.resolveExecutionMemoryOperand;
const PROTO_RESOLVE_PREPARED_FLOAT_REGISTER_OPERAND = MarsEngine.prototype.resolvePreparedFloatRegisterOperand;
const PROTO_SET_REGISTER_VALUE = MarsEngine.prototype.setRegisterValue;
const PROTO_RECORD_INDEXED_UNDO = MarsEngine.prototype.recordIndexedUndo;
const PROTO_RECORD_MEMORY_CHANGE = MarsEngine.prototype.recordMemoryChange;
const PROTO_GET_ACTIVE_UNDO_JOURNALS = MarsEngine.prototype.getActiveUndoJournals;
const PROTO_GET_BYTE = MarsEngine.prototype.getByte;
const PROTO_GET_BACKSTEP_HISTORY_POLICY = MarsEngine.prototype.getBackstepHistoryPolicy;
const PROTO_READ_WORD = MarsEngine.prototype.readWord;
const PROTO_WRITE_WORD = MarsEngine.prototype.writeWord;
const PROTO_SYNC_WORD_CACHE = MarsEngine.prototype.syncWordCache;
const PROTO_ENSURE_MEM_WORD_CAP = MarsEngine.prototype.ensureMemoryWordWriteCapacity;
const PROTO_SET_COP1_VALUE = MarsEngine.prototype.setCop1Value;
const PROTO_SET_CONDITION_FLAG = MarsEngine.prototype.setConditionFlag;

function createMarsEngine(options = {}) {
  return new MarsEngine(options);
}
