// Service handlers use the engine's memory, register and device APIs.
// The engine owns the journal that makes those operations reversible.
(function registerMipsSyscalls(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.mipsSyscalls) return;

  const SYSCALL_MAX_FILES = 32;
  const MAX_RANDOM_STREAMS = 65_536;
  const STDIN_FD = 0;
  const STDOUT_FD = 1;
  const STDERR_FD = 2;
  const FILE_OPEN_RDONLY = 0;
  const FILE_OPEN_WRONLY = 1;
  const FILE_OPEN_APPEND = 9;

  const WEBMARS_RUNIO_EOF_MARKER = "/eof";
  const WEBMARS_CUSTOM_SYSCALLS = Object.freeze({
    flush: 60,
    eof: 61,
    readline: 62,
    printf: 63,
    format: 64,
    fileRead: 65,
    fileClosed: 66,
    fileClose: 67,
    fileEof: 68,
    fileReadline: 69,
    argsFlag: 70,
    argsInt: 71,
    argsString: 72,
    argsParse: 73,
    stringLength: 74,
    stringCharAt: 75,
    stringJoin: 76,
    stringSub: 77,
    stringCompare: 78,
    stringFromInt: 79,
    stringFromChar: 80,
    stringToLower: 81,
    stringTerminated: 82,
    stringToCharArray: 83,
    stringFromCharArray: 84,
    charChr: 85,
    parseBool: 86,
    parseInt: 87,
    numTokens: 88,
    intTokens: 89,
    parseTokens: 90,
    parseInts: 91,
    int2Hex: 92,
    imageWidth: 93,
    imageHeight: 94,
    imageCreate: 95,
    imageClone: 96,
    imageSubimage: 97,
    imageLoad: 98,
    imageSave: 99,
    imageData: 100,
    cstrTerminated: 101,
    cstrFromString: 102,
    stringFromCstr: 103
  });

  const MIDI_DEFAULTS = Object.freeze({
    pitch: 60,
    duration: 1000,
    instrument: 0,
    volume: 100
  });

  const JAVA_RANDOM_MULTIPLIER = 0x5deece66dn;
  const JAVA_RANDOM_ADDEND = 0xbn;
  const JAVA_RANDOM_MASK = (1n << 48n) - 1n;

  const javaRandomStateFromSeed = (seed) => Number(
    (BigInt(Number(seed) | 0) ^ JAVA_RANDOM_MULTIPLIER) & JAVA_RANDOM_MASK
  );
  const advanceJavaRandomState = (state, bits) => {
    const width = Math.max(1, Math.min(32, Math.trunc(Number(bits) || 0)));
    const current = BigInt(Math.trunc(Number(state))) & JAVA_RANDOM_MASK;
    const nextState = ((current * JAVA_RANDOM_MULTIPLIER) + JAVA_RANDOM_ADDEND) & JAVA_RANDOM_MASK;
    return {
      state: Number(nextState),
      value: Number(nextState >> BigInt(48 - width))
    };
  };

  function parseStrictIntegerBase(text, base) {
    const raw = String(text ?? "").trim();
    const numericBase = Number(base) | 0;
    if (!Number.isFinite(numericBase) || numericBase < 2 || numericBase > 36) return null;
    if (!raw.length) return null;
    let sign = 1;
    let cursor = 0;
    if (raw[0] === "+") cursor = 1;
    else if (raw[0] === "-") {
      sign = -1;
      cursor = 1;
    }
    if (cursor >= raw.length) return null;
    let value = 0;
    for (let i = cursor; i < raw.length; i += 1) {
      const ch = raw[i];
      const code = ch.charCodeAt(0);
      let digit = -1;
      if (code >= 48 && code <= 57) digit = code - 48;
      else if (code >= 65 && code <= 90) digit = code - 55;
      else if (code >= 97 && code <= 122) digit = code - 87;
      if (digit < 0 || digit >= numericBase) return null;
      value = (value * numericBase) + digit;
      if (!Number.isFinite(value)) return null;
    }
    value *= sign;
    if (value < -2147483648 || value > 2147483647) return null;
    return value | 0;
  }

  const parseStrictInteger = (text) => {
    const raw = String(text ?? "").trim();
    if (!/^[+-]?\d+$/.test(raw)) return null;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return null;
    if (parsed < -2147483648 || parsed > 2147483647) return null;
    return parsed | 0;
  };
  const parseStrictFiniteFloat = (text) => {
    const raw = String(text ?? "").trim();
    if (!/^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const normalizeMidiByte = (value, fallback) => {
    const parsed = value | 0;
    if (parsed < 0 || parsed > 127) return fallback;
    return parsed;
  };

  const parseWhitespaceTokens = (text) => {
    const normalized = String(text ?? "").trim();
    return normalized.length ? normalized.split(/\s+/g) : [];
  };

  function createMipsSyscallDispatcher({
    localizeSyscallText, toHex, clamp32, cloneByteArray, textToBytes, MarsMemoryAccessError, syscallException
  }) {
    const BYTE_TO_STRING_CHUNK_SIZE = 0x4000;

    function bytesToText(bytes) {
      // All call sites pass engine-owned snapshots or fresh syscall buffers;
      // reading a Uint8Array is safe without cloning it first.
      const payload = bytes instanceof Uint8Array ? bytes : cloneByteArray(bytes);
      let out = "";
      for (let offset = 0; offset < payload.length; offset += BYTE_TO_STRING_CHUNK_SIZE) {
        out += String.fromCharCode(...payload.subarray(offset, offset + BYTE_TO_STRING_CHUNK_SIZE));
      }
      return out;
    }

    const normalizeHookResult = (result, fallbackValue = null) => {
      if (result && typeof result === "object") {
        if (result.wait || result.pending) {
          const pendingMessage = typeof result.message === "string" && result.message.trim().length
            ? result.message
            : localizeSyscallText("Waiting for input.");
          return { waitForInput: true, message: pendingMessage };
        }
        if (result.cancelled === true) {
          return { cancelled: true };
        }
        if (Object.prototype.hasOwnProperty.call(result, "value")) {
          return { value: result.value };
        }
      }
      if (result === undefined) return { value: fallbackValue };
      return { value: result };
    };

    return function dispatchSyscall(machine, service) {
      const runtimeHooks = machine.runtimeHooks && typeof machine.runtimeHooks === "object" ? machine.runtimeHooks : {};

      const promptInput = (label, fallback = "", meta = {}) => {
        if (typeof runtimeHooks.readInput === "function") {
          const popup = meta.forcePopup === true ? true : (machine.settings.popupSyscallInput === true);
          const hooked = normalizeHookResult(runtimeHooks.readInput({
            label,
            fallback,
            popup,
            service,
            ...meta
          }), fallback);
          if (hooked.waitForInput) return hooked;
          if (hooked.cancelled) return { cancelled: true };
          return { value: hooked.value == null ? null : String(hooked.value) };
        }

        return { value: fallback };
      };

      const confirmInput = (message, meta = {}) => {
        if (typeof runtimeHooks.confirmInput === "function") {
          const popup = meta.forcePopup === true ? true : (machine.settings.popupSyscallInput === true);
          const hooked = normalizeHookResult(runtimeHooks.confirmInput({
            message,
            popup,
            service,
            ...meta
          }), meta.forcePopup ? 2 : true);
          if (hooked.waitForInput) return hooked;
          return { value: hooked.value };
        }

        return { value: meta.forcePopup ? 2 : true };
      };

      const showMessageDialog = (message, meta = {}) => {
        if (typeof runtimeHooks.messageDialog === "function") {
          const popup = meta.forcePopup !== false;
          const hooked = normalizeHookResult(runtimeHooks.messageDialog({
            message,
            popup,
            service,
            ...meta
          }), true);
          if (hooked.waitForInput) return hooked;
          return { value: hooked.value };
        }
        return { value: true };
      };

      const readMessage = (register = 4) => machine.readNullTerminatedString(machine.registers[register] >>> 0);
      const readBufferBytes = (address, length) => {
        const safeLength = machine.assertBoundedSyscallAddressRange(
          address,
          Math.max(0, Number(length)),
          "buffer"
        );
        if (safeLength > 0) {
          machine.assertAddressInStrictMemoryModel(address, safeLength, "read");
        }
        const output = new Uint8Array(safeLength);
        for (let i = 0; i < safeLength; i += 1) output[i] = machine.getByte((address + i) >>> 0) & 0xff;
        return output;
      };
      const writeBufferBytes = (address, values) => {
        const sourceLength = machine.getByteArrayLength(values);
        machine.assertBoundedSyscallAddressRange(address, sourceLength, "buffer");
        const isNativeByteArray = values instanceof Uint8Array
          && values[Symbol.iterator] === Uint8Array.prototype[Symbol.iterator];
        const bytes = isNativeByteArray ? values : Array.from(values ?? [], (value) => value & 0xff);
        if (!bytes.length) return;
        machine.writeBytesAtomic(address, bytes);
        if (machine.activeRuntimeMemoryAccesses || (machine.memoryAccessObservers?.size ?? 0) > 0) {
          for (let index = 0; index < bytes.length; index += 1) {
            machine.notifyMemoryObservers("write", ((address >>> 0) + index) >>> 0, 1, bytes[index] & 0xff);
          }
        }
      };

      const streamKey = machine.registers[4] | 0;
      const assertRandomStreamCapacity = () => {
        if (machine.randomStreams.size >= MAX_RANDOM_STREAMS && !machine.randomStreams.has(streamKey)) {
          machine.assertBoundedSyscallLength(
            machine.randomStreams.size + 1,
            MAX_RANDOM_STREAMS,
            "random stream"
          );
        }
      };
      const getStream = () => {
        if (!machine.randomStreams.has(streamKey)) {
          assertRandomStreamCapacity();
          machine.markRandomStreamsDirty(streamKey);
          machine.randomStreams.set(
            streamKey,
            javaRandomStateFromSeed((0x9e3779b9 ^ (streamKey >>> 0)) | 0)
          );
        }
        return machine.randomStreams.get(streamKey);
      };
      const setStream = (value) => {
        assertRandomStreamCapacity();
        machine.markRandomStreamsDirty(streamKey);
        machine.randomStreams.set(streamKey, Math.trunc(Number(value)));
      };
      const nextRandomBits = (bits) => {
        const advanced = advanceJavaRandomState(getStream(), bits);
        setStream(advanced.state);
        return advanced.value;
      };
      const nextRandomBoundedInt = (bound) => {
        if ((bound & -bound) === bound) {
          return Number((BigInt(bound) * BigInt(nextRandomBits(31))) >> 31n);
        }
        let bits;
        let value;
        do {
          bits = nextRandomBits(31);
          value = bits % bound;
        } while ((bits - value + (bound - 1)) > 0x7fffffff);
        return value;
      };
      const consumeConsoleLine = () => {
        if (machine.stdinClosed === true) return { eof: true, value: null };
        const inputResult = promptInput("ReadLine", "", { kind: "read-line" });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) {
          machine.stdinClosed = true;
          return { eof: true, value: null };
        }
        const value = String(inputResult.value ?? "");
        if (value.trim() === WEBMARS_RUNIO_EOF_MARKER) {
          machine.stdinClosed = true;
          return { eof: true, value: null };
        }
        return { value };
      };
      const allocateStringArray = (items = []) => {
        const strings = (Array.isArray(items) ? items : []).map((entry) => String(entry ?? ""));
        machine.assertBoundedSyscallLength(
          strings.length,
          machine.getSyscallArrayLimitElements(),
          "string array"
        );
        strings.forEach((entry) => {
          machine.assertBoundedSyscallLength(
            entry.length,
            machine.getSyscallStringLimitCharacters(),
            "string"
          );
        });
        return machine.allocateWordArray(strings.map((entry) => machine.allocateCString(entry)));
      };
      const getManagedFile = (handleValue) => machine.openFiles.get(handleValue | 0) || null;
      const isManagedFileClosed = (handleValue) => {
        const handle = handleValue | 0;
        return handle === 0 || !machine.openFiles.has(handle);
      };
      const openReadonlyManagedFile = (path) => {
        const filename = String(path ?? "");
        const existing = machine.getVirtualFileBytes(filename);
        if (existing === null) return 0;
        const fd = machine.allocateFileDescriptor();
        if (fd < 0) return 0;
        const file = {
          fd,
          name: filename,
          flag: FILE_OPEN_RDONLY,
          cursor: 0,
          stdio: false,
          data: cloneByteArray(existing)
        };
        machine.markOpenFilesDirty(fd, file);
        machine.openFiles.set(fd, file);
        return fd | 0;
      };
      const readManagedFileLine = (file) => {
        if (!file || typeof file !== "object") return "";
        const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(0);
        let start = Math.max(0, file.cursor | 0);
        let end = start;
        while (end < data.length && data[end] !== 10 && data[end] !== 13) end += 1;
        const line = bytesToText(data.slice(start, end));
        if (end < data.length && data[end] === 13) end += 1;
        if (end < data.length && data[end] === 10) end += 1;
        machine.markOpenFilesDirty(file.fd, { ...file, cursor: end | 0 });
        file.cursor = end | 0;
        return line;
      };
      const renderFormatString = (formatAddress, argAddress, argCount) => {
        const formatText = machine.readNullTerminatedString(formatAddress >>> 0);
        const safeArgCount = machine.assertBoundedSyscallLength(
          Math.max(0, Number(argCount)),
          machine.getSyscallArrayLimitElements(),
          "format argument"
        );
        let output = "";
        let cursor = 0;
        let argIndex = 0;
        const appendOutput = (value) => {
          const fragment = String(value ?? "");
          machine.assertBoundedSyscallLength(
            output.length + fragment.length,
            machine.getSyscallStringLimitCharacters(),
            "formatted string"
          );
          output += fragment;
        };
        while (cursor < formatText.length) {
          const ch = formatText[cursor];
          if (ch !== "%") {
            appendOutput(ch);
            cursor += 1;
            continue;
          }
          if ((cursor + 1) >= formatText.length) {
            throw new Error("Format string cannot end with '%'.");
          }
          if (formatText[cursor + 1] === "%") {
            appendOutput("%");
            cursor += 2;
            continue;
          }
          // Parse ISO C99 §7.19.6.1 format specification: %[flags][width][.precision][length]specifier
          let pos = cursor + 1;
          let flagLeft = false;
          let flagPlus = false;
          let flagSpace = false;
          let flagAlt = false;
          let flagZero = false;
          while (pos < formatText.length) {
            const fc = formatText[pos];
            if (fc === "-") flagLeft = true;
            else if (fc === "+") flagPlus = true;
            else if (fc === " ") flagSpace = true;
            else if (fc === "#") flagAlt = true;
            else if (fc === "0") flagZero = true;
            else break;
            pos += 1;
          }
          const readWord = () => {
            if (argIndex >= safeArgCount) throw new Error("Insufficient arguments for format string.");
            const w = machine.readWord(((argAddress >>> 0) + (argIndex * 4)) >>> 0) | 0;
            argIndex += 1;
            return w;
          };
          const maxFormatWidth = Math.max(0, Math.min(machine.getSyscallStringLimitCharacters(), 1048576));
          let width = -1;
          if (formatText[pos] === "*") {
            const rawWidth = readWord();
            if (rawWidth === -2147483648) {
              throw new Error(localizeSyscallText("syscall resource limit exceeded"));
            }
            if (rawWidth < 0) { flagLeft = true; width = -rawWidth; }
            else width = rawWidth;
            pos += 1;
          } else {
            let wStr = "";
            while (pos < formatText.length && formatText[pos] >= "0" && formatText[pos] <= "9") {
              wStr += formatText[pos++];
            }
            if (wStr.length) width = Number(wStr);
          }
          if (width > maxFormatWidth) {
            throw new Error(localizeSyscallText("syscall resource limit exceeded"));
          }
          let precision = -1;
          if (formatText[pos] === ".") {
            pos += 1;
            if (formatText[pos] === "*") {
              precision = readWord();
              pos += 1;
            } else {
              let pStr = "";
              while (pos < formatText.length && formatText[pos] >= "0" && formatText[pos] <= "9") {
                pStr += formatText[pos++];
              }
              precision = pStr.length ? Number(pStr) : 0;
            }
          }
          let length = "";
          if (formatText.startsWith("ll", pos) || formatText.startsWith("hh", pos)) {
            length = formatText.slice(pos, pos + 2);
            pos += 2;
          } else if ("hlztjL".includes(formatText[pos] || "\0")) {
            length = formatText[pos++];
          }
          if (pos >= formatText.length) throw new Error("Format string cannot end with '%'.");
          const spec = formatText[pos];
          const isWide = length === "ll" || length === "j";
          const readDouble = () => {
            const lo = readWord() >>> 0;
            const hi = readWord() >>> 0;
            const buf = new ArrayBuffer(8);
            const view = new DataView(buf);
            view.setUint32(0, lo, true);
            view.setUint32(4, hi, true);
            return view.getFloat64(0, true);
          };
            if (precision >= 0 && precision > maxFormatWidth) {
              throw new Error(localizeSyscallText("syscall resource limit exceeded"));
            }
            const padFormatted = (prefix, body, allowZeroPad = precision < 0) => {
            const totalLen = prefix.length + body.length;
            if (width <= totalLen) return prefix + body;
            const padCount = width - totalLen;
            if (flagLeft) return prefix + body + " ".repeat(padCount);
            if (flagZero && allowZeroPad) return prefix + "0".repeat(padCount) + body;
            return " ".repeat(padCount) + prefix + body;
          };

          if (spec === "s") {
            const ptr = readWord() >>> 0;
            let s = machine.readNullTerminatedString(ptr);
            if (precision >= 0 && s.length > precision) s = s.slice(0, precision);
            appendOutput(width > s.length ? (flagLeft ? s + " ".repeat(width - s.length) : " ".repeat(width - s.length) + s) : s);
          } else if (spec === "c") {
            const chOut = String.fromCharCode(readWord() & 0xff);
            appendOutput(width > 1 ? (flagLeft ? chOut + " ".repeat(width - 1) : " ".repeat(width - 1) + chOut) : chOut);
          } else if (spec === "d" || spec === "i") {
            let neg = false;
            let digits;
            if (isWide) {
              const lo = BigInt(readWord() >>> 0);
              const hi = BigInt(readWord() | 0);
              let v = (hi << 32n) | lo;
              if (v < 0n) { neg = true; v = -v; }
              digits = v.toString(10);
            } else {
              let v = readWord() | 0;
              if (length === "hh") v = (v << 24) >> 24;
              else if (length === "h") v = (v << 16) >> 16;
              if (v < 0) { neg = true; digits = String(-v); }
              else digits = String(v);
            }
            const prefix = neg ? "-" : (flagPlus ? "+" : (flagSpace ? " " : ""));
            if (precision === 0 && digits === "0") digits = "";
            else if (precision > digits.length) digits = "0".repeat(precision - digits.length) + digits;
            appendOutput(padFormatted(prefix, digits));
          } else if (spec === "u" || spec === "o" || spec === "x" || spec === "X" || spec === "p") {
            const radix = spec === "o" ? 8 : (spec === "u" ? 10 : 16);
            let digits;
            let zero = false;
            if (isWide) {
              const lo = BigInt(readWord() >>> 0);
              const hi = BigInt(readWord() >>> 0);
              const v = (hi << 32n) | lo;
              zero = v === 0n;
              digits = v.toString(radix);
            } else {
              let v = readWord() >>> 0;
              if (length === "hh") v &= 0xff;
              else if (length === "h") v &= 0xffff;
              zero = v === 0;
              digits = v.toString(radix);
            }
            if (spec === "X") digits = digits.toUpperCase();
            let prefix = "";
            if (spec === "p") prefix = "0x";
            else if (flagAlt && !zero) {
              if (spec === "x") prefix = "0x";
              else if (spec === "X") prefix = "0X";
            }
            if (precision === 0 && zero) digits = "";
            else if (precision > digits.length) digits = "0".repeat(precision - digits.length) + digits;
            if (flagAlt && spec === "o" && (digits.length === 0 || digits[0] !== "0")) {
              digits = `0${digits}`;
            }
            appendOutput(padFormatted(prefix, digits));
          } else if ("fFeEgG".includes(spec)) {
            const num = readDouble();
            const isUpper = spec === "F" || spec === "E" || spec === "G";
            const lowerSpec = spec.toLowerCase();
            const prec = precision >= 0 ? precision : 6;
            let prefix = "";
            let body;
            if (!Number.isFinite(num)) {
              if (Number.isNaN(num)) body = isUpper ? "NAN" : "nan";
              else {
                prefix = num < 0 ? "-" : (flagPlus ? "+" : (flagSpace ? " " : ""));
                body = isUpper ? "INF" : "inf";
              }
            } else {
              const neg = num < 0 || Object.is(num, -0);
              const abs = Math.abs(num);
              prefix = neg ? "-" : (flagPlus ? "+" : (flagSpace ? " " : ""));
              const decomposeDouble = (value) => {
                const buf = new ArrayBuffer(8);
                const view = new DataView(buf);
                view.setFloat64(0, value, true);
                const bits = (BigInt(view.getUint32(4, true)) << 32n) | BigInt(view.getUint32(0, true));
                const biasedExp = Number((bits >> 52n) & 0x7ffn);
                const frac = bits & ((1n << 52n) - 1n);
                const sig = biasedExp === 0 ? frac : ((1n << 52n) | frac);
                const binExp = biasedExp === 0 ? -1074 : (biasedExp - 1075);
                return { sig, binExp };
              };
              const roundDivEven = (numerator, denominator) => {
                let q = numerator / denominator;
                const rem = numerator % denominator;
                const twiceRem = rem << 1n;
                if (twiceRem > denominator || (twiceRem === denominator && (q & 1n) === 1n)) {
                  q += 1n;
                }
                return q;
              };
              const formatExactFixed = (value, fracDigits) => {
                if (value === 0) return fracDigits > 0 ? `0.${"0".repeat(fracDigits)}` : "0";
                const { sig, binExp } = decomposeDouble(value);
                if (binExp >= 0) {
                  const intStr = (sig << BigInt(binExp)).toString();
                  return fracDigits > 0 ? `${intStr}.${"0".repeat(fracDigits)}` : intStr;
                }
                const maxExactFrac = -binExp;
                const computeDigits = Math.min(fracDigits, maxExactFrac);
                const extraZeros = fracDigits - computeDigits;
                const numerator = sig * (10n ** BigInt(computeDigits));
                const denominator = 1n << BigInt(maxExactFrac);
                const str = roundDivEven(numerator, denominator).toString();
                if (fracDigits === 0) return str;
                let formatted;
                if (computeDigits === 0) formatted = str;
                else if (str.length <= computeDigits) formatted = `0.${"0".repeat(computeDigits - str.length)}${str}`;
                else formatted = `${str.slice(0, str.length - computeDigits)}.${str.slice(str.length - computeDigits)}`;
                if (extraZeros > 0) {
                  formatted += computeDigits === 0 ? `.${"0".repeat(extraZeros)}` : "0".repeat(extraZeros);
                }
                return formatted;
              };
              const formatExactExp = (value, fracDigits) => {
                if (value === 0) return fracDigits > 0 ? `0.${"0".repeat(fracDigits)}e+00` : "0e+00";
                const { sig, binExp } = decomposeDouble(value);
                // Compute the exact terminating decimal representation of |value|:
                // binExp >= 0 -> exact integer sig * 2^binExp
                // binExp < 0  -> exact rational sig * 5^(-binExp) / 10^(-binExp)
                let exactDigits;
                let exp10;
                if (binExp >= 0) {
                  exactDigits = (sig << BigInt(binExp)).toString();
                  exp10 = exactDigits.length - 1;
                } else {
                  const negExp = -binExp;
                  const scaled = (sig * (5n ** BigInt(negExp))).toString();
                  // Strip trailing zeros since exact decimal may terminate earlier (e.g. 0.5).
                  const trimmed = scaled.replace(/0+$/, "");
                  const droppedZeros = scaled.length - trimmed.length;
                  exactDigits = trimmed;
                  exp10 = (scaled.length - negExp) - 1;
                  void droppedZeros;
                }
                const targetLen = fracDigits + 1;
                let roundedDigits;
                if (exactDigits.length <= targetLen) {
                  roundedDigits = exactDigits + "0".repeat(targetLen - exactDigits.length);
                } else {
                  const head = BigInt(exactDigits.slice(0, targetLen));
                  const firstDrop = exactDigits.charCodeAt(targetLen) - 48;
                  let roundUp = false;
                  if (firstDrop > 5) roundUp = true;
                  else if (firstDrop === 5) {
                    const hasNonZeroTail = /[1-9]/.test(exactDigits.slice(targetLen + 1));
                    roundUp = hasNonZeroTail || ((head & 1n) === 1n);
                  }
                  const next = roundUp ? (head + 1n) : head;
                  const nextStr = next.toString();
                  if (nextStr.length > targetLen) {
                    exp10 += 1;
                    roundedDigits = nextStr.slice(0, targetLen);
                  } else {
                    roundedDigits = nextStr.padStart(targetLen, "0");
                  }
                }
                const expSign = exp10 >= 0 ? "+" : "-";
                const expAbs = String(Math.abs(exp10)).padStart(2, "0");
                const mantissa = fracDigits > 0 ? `${roundedDigits[0]}.${roundedDigits.slice(1)}` : roundedDigits[0];
                return `${mantissa}e${expSign}${expAbs}`;
              };
              if (lowerSpec === "f") {
                body = formatExactFixed(abs, prec);
              } else if (lowerSpec === "e") {
                body = formatExactExp(abs, prec);
              } else {
                const sig = Math.max(1, prec);
                let exp10 = 0;
                if (abs !== 0) {
                  const probe = formatExactExp(abs, sig - 1);
                  const expIdx = probe.indexOf("e");
                  exp10 = expIdx >= 0 ? Number.parseInt(probe.slice(expIdx + 1), 10) : 0;
                }
                if (exp10 < -4 || exp10 >= sig) {
                  body = formatExactExp(abs, sig - 1);
                } else {
                  const fracDigits = Math.max(0, sig - 1 - exp10);
                  body = formatExactFixed(abs, fracDigits);
                }
                if (!flagAlt && body.includes(".")) {
                  body = body.replace(/(\.\d*?[1-9])0+(e|$)/i, "$1$2").replace(/\.0+(e|$)/i, "$1");
                }
              }
              body = body.replace(/e([+-])(\d)$/i, "e$10$2");
              if (isUpper) body = body.toUpperCase();
              if (flagAlt && lowerSpec === "f" && !body.includes(".") && !/[eE]/.test(body)) body += ".";
              if (flagAlt && (lowerSpec === "e" || lowerSpec === "g") && !body.includes(".")) {
                body = body.replace(/([eE]|$)/, ".$1");
              }
            }
            appendOutput(padFormatted(prefix, body, Number.isFinite(num)));
          } else {
            throw new Error(`Unsupported format specifier '%${spec}'.`);
          }
          cursor = pos + 1;
        }
        return output;
      };
      const registerArgumentBinding = (kind, name, address) => {
        const normalizedName = String(name ?? "").trim();
        if (!normalizedName || !Number.isFinite(address)) return;
        machine.markArgsRegistryDirty();
        const entry = {
          kind: String(kind || ""),
          name: normalizedName,
          address: address >>> 0
        };
        const existingIndex = machine.argsRegistry.findIndex((item) => item.kind === entry.kind && item.name === entry.name && item.address === entry.address);
        if (existingIndex >= 0) machine.argsRegistry[existingIndex] = entry;
        else machine.argsRegistry.push(entry);
      };
      const performArgsParse = () => {
        const remaining = [];
        const writes = [];
        const tokens = Array.isArray(machine.lastProgramArguments) ? [...machine.lastProgramArguments] : [];
        for (let i = 0; i < tokens.length; i += 1) {
          const token = String(tokens[i] ?? "");
          if (!token.startsWith("-") || token.length <= 1) {
            remaining.push(token);
            continue;
          }
          const optionName = token.slice(1);
          const matches = machine.argsRegistry.filter((entry) => entry.name === optionName);
          if (!matches.length) {
            remaining.push(token);
            continue;
          }
          let consumed = false;
          matches.forEach((entry) => {
            if (entry.kind === "flag") {
              writes.push([entry.address, 1]);
              consumed = true;
            }
          });
          if (consumed) continue;
          const nextToken = tokens[i + 1];
          if (nextToken == null) return null;
          const stringEntry = matches.find((entry) => entry.kind === "string");
          if (stringEntry) {
            writes.push([stringEntry.address, String(nextToken)]);
            i += 1;
            continue;
          }
          const intEntry = matches.find((entry) => entry.kind === "int");
          if (intEntry) {
            const parsed = parseStrictInteger(String(nextToken));
            if (parsed === null) return null;
            writes.push([intEntry.address, parsed | 0]);
            i += 1;
            continue;
          }
          remaining.push(token);
        }
        for (const [address, value] of writes) {
          machine.writeWord(address, typeof value === "string" ? machine.allocateCString(value) : value);
        }
        return remaining;
      };
      const buildArgsResult = (remainingArgs) => {
        const argvAddress = allocateStringArray(remainingArgs);
        const structAddress = machine.reserveHeapBytes(8, 4);
        machine.writeWord(structAddress, remainingArgs.length | 0);
        machine.writeWord((structAddress + 4) >>> 0, argvAddress >>> 0);
        return structAddress >>> 0;
      };
      const parseImagePayload = (bytes) => {
        const sourceLength = machine.getByteArrayLength(bytes);
        machine.assertBoundedSyscallLength(
          sourceLength,
          machine.getSyscallBufferLimitBytes(),
          "image payload"
        );
        const text = bytesToText(bytes);
        const parsed = JSON.parse(text);
        if (parsed?.kind !== "webmars-image-v1") {
          throw new Error("Unsupported image payload.");
        }
        const dimensions = machine.getBoundedImageDimensions(parsed.width, parsed.height, "image payload");
        if (!Array.isArray(parsed.data) || parsed.data.length !== dimensions.pixelCount) {
          throw new Error("Unsupported image payload.");
        }
        const data = new Array(dimensions.pixelCount);
        for (let index = 0; index < dimensions.pixelCount; index += 1) {
          data[index] = parsed.data[index] | 0;
        }
        return { width: dimensions.width, height: dimensions.height, data };
      };

      switch (service) {
      case 1:
        return { message: String(machine.registers[4] | 0), runIo: true };
      case 2:
        return { message: String(machine.getFloat32(12)), runIo: true };
      case 3:
        return { message: String(machine.getFloat64(12)), runIo: true };
      case 4:
        return { message: readMessage(4), runIo: true };
      case 5: {
        const inputResult = promptInput("ReadInt syscall", "0", { kind: "read-int" });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
        const parsed = parseStrictInteger(inputResult.value);
        if (parsed === null) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid integer input (syscall 5)"), null, "run_invalid_input");
        }
        machine.setRegisterValue(2, clamp32(parsed));
        return {};
      }
      case 6: {
        const inputResult = promptInput("ReadFloat syscall", "0", { kind: "read-float" });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
        const parsed = parseStrictFiniteFloat(inputResult.value);
        if (parsed === null) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid float input (syscall 6)"), null, "run_invalid_input");
        }
        machine.setFloat32(0, parsed);
        return {};
      }
      case 7: {
        const inputResult = promptInput("ReadDouble syscall", "0", { kind: "read-double" });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
        const parsed = parseStrictFiniteFloat(inputResult.value);
        if (parsed === null) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid double input (syscall 7)"), null, "run_invalid_input");
        }
        machine.setFloat64(0, parsed);
        return {};
      }
      case 8: {
        const address = machine.registers[4] >>> 0;
        let maxLength = (machine.registers[5] | 0) - 1;
        let addNullByte = true;
        if (maxLength < 0) {
          maxLength = 0;
          addNullByte = false;
        }
        machine.assertBoundedSyscallAddressRange(
          address,
          maxLength + (addNullByte ? 1 : 0),
          "read string buffer"
        );
        const inputResult = promptInput("ReadString syscall", "", { kind: "read-string", maxLength });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
        const input = inputResult.value ?? "";
        const size = Math.min(maxLength, input.length);
        const output = Array.from(
          { length: size },
          (_unused, index) => input.charCodeAt(index) & 0xff
        );
        if (size < maxLength) {
          output.push("\n".charCodeAt(0));
        }
        if (addNullByte) output.push(0);
        writeBufferBytes(address, output);
        return {};
      }
      case 9: {
        const bytes = machine.registers[4] | 0;
        if (bytes < 0) return machine.raiseException(syscallException, localizeSyscallText("sbrk with negative byte count"));
        const currentHeap = machine.heapPointer >>> 0;
        const alignedHeap = Math.ceil(currentHeap / 4) * 4;
        const nextHeap = alignedHeap + bytes;
        if (
          !Number.isSafeInteger(alignedHeap)
          || !Number.isSafeInteger(nextHeap)
          || alignedHeap > 0xffffffff
          || nextHeap > 0xffffffff
        ) {
          return machine.raiseException(syscallException, localizeSyscallText("sbrk exceeds the address space"));
        }
        try {
          machine.growHeapToChecked(nextHeap);
        } catch (error) {
          return machine.raiseException(
            syscallException,
            error instanceof Error ? error.message : String(error)
          );
        }
        machine.setRegisterValue(2, clamp32(alignedHeap));
        return {};
      }
      case 10:
        return { halt: true, message: "", haltReason: "exit" };
      case 11:
        return { message: String.fromCharCode(machine.registers[4] & 0xff), runIo: true };
      case 12: {
        const inputResult = promptInput("ReadChar syscall", "", { kind: "read-char" });
        if (inputResult.waitForInput) return inputResult;
        if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
        const value = String(inputResult.value ?? "");
        if (!value.length) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid char input (syscall 12)"), null, "run_invalid_input");
        }
        machine.setRegisterValue(2, value.charCodeAt(0) & 0xff);
        return {};
      }
      case 13: {
        const filename = readMessage(4);
        const flag = machine.registers[5] | 0;
        if (![FILE_OPEN_RDONLY, FILE_OPEN_WRONLY, FILE_OPEN_APPEND].includes(flag)) {
          machine.setRegisterValue(2, -1);
          return {};
        }
        if (machine.filenameAlreadyOpen(filename)) {
          machine.setRegisterValue(2, -1);
          return {};
        }

        const fd = machine.allocateFileDescriptor();
        if (fd < 0) {
          machine.setRegisterValue(2, -1);
          return {};
        }

        let existing = machine.getVirtualFileBytes(filename);
        if (flag === FILE_OPEN_RDONLY) {
          if (existing === null) {
            machine.setRegisterValue(2, -1);
            return {};
          }
        } else if (flag === FILE_OPEN_WRONLY) {
          existing = new Uint8Array(0);
          if (!machine.setVirtualFileBytes(filename, existing)) {
            machine.setRegisterValue(2, -1);
            return {};
          }
        } else if (flag === FILE_OPEN_APPEND) {
          if (existing === null) existing = new Uint8Array(0);
          if (!machine.setVirtualFileBytes(filename, existing)) {
            machine.setRegisterValue(2, -1);
            return {};
          }
        }

        const file = {
          fd,
          name: filename,
          flag,
          cursor: flag === FILE_OPEN_APPEND ? existing.length : 0,
          stdio: false,
          data: cloneByteArray(existing)
        };
        machine.markOpenFilesDirty(fd, file);
        machine.openFiles.set(fd, file);
        machine.setRegisterValue(2, fd);
        return {};
      }
      case 14: {
        const fd = machine.registers[4] | 0;
        const address = machine.registers[5] >>> 0;
        const length = Math.max(0, machine.registers[6] | 0);
        machine.assertBoundedSyscallAddressRange(address, length, "read buffer");
        let payload = new Uint8Array(0);
        let sourceFile = null;
        let sourceNextCursor = null;

        if (fd === STDIN_FD) {
          if (length === 0) {
            machine.setRegisterValue(2, 0);
            return {};
          }
          const inputResult = promptInput("Read syscall (fd 0)", "", { kind: "read-fd0", length });
          if (inputResult.waitForInput) return inputResult;
          if (inputResult.cancelled) return { halt: true, message: "", haltReason: "user" };
          payload = textToBytes(String(inputResult.value ?? "")).slice(0, length);
        } else {
          const file = machine.openFiles.get(fd);
          if (!file || file.flag !== FILE_OPEN_RDONLY) {
            machine.setRegisterValue(2, -1);
            return {};
          }
          const available = Math.max(0, file.data.length - file.cursor);
          const count = Math.min(length, available);
          payload = file.data.slice(file.cursor, file.cursor + count);
          sourceFile = file;
          sourceNextCursor = file.cursor + count;
        }

        writeBufferBytes(address, payload);
        if (sourceFile && sourceNextCursor !== null) {
          machine.markOpenFilesDirty(fd, { ...sourceFile, cursor: sourceNextCursor });
          sourceFile.cursor = sourceNextCursor;
        }
        machine.setRegisterValue(2, payload.length);
        return {};
      }
      case 15: {
        const fd = machine.registers[4] | 0;
        const address = machine.registers[5] >>> 0;
        const length = Math.max(0, machine.registers[6] | 0);
        const output = readBufferBytes(address, length);

        if (fd === STDOUT_FD || fd === STDERR_FD) {
          machine.setRegisterValue(2, output.length);
          return { message: bytesToText(output), runIo: true };
        }

        const file = machine.openFiles.get(fd);
        if (!file || (file.flag !== FILE_OPEN_WRONLY && file.flag !== FILE_OPEN_APPEND)) {
          machine.setRegisterValue(2, -1);
          return {};
        }

        const start = file.flag === FILE_OPEN_APPEND
          ? file.data.length
          : Math.max(0, file.cursor | 0);
        const requiredLength = start + output.length;
        if (
          !Number.isSafeInteger(requiredLength)
          || requiredLength > machine.getVirtualFileSystemStorageLimitBytes()
        ) {
          machine.setRegisterValue(2, -1);
          return {};
        }
        const merged = new Uint8Array(Math.max(requiredLength, file.data.length));
        merged.set(file.data, 0);
        merged.set(output, start);

        if (!machine.setVirtualFileBytes(file.name, merged)) {
          machine.setRegisterValue(2, -1);
          return {};
        }
        machine.markOpenFilesDirty(fd, { ...file, data: merged, cursor: requiredLength });
        file.data = merged;
        file.cursor = requiredLength;

        machine.setRegisterValue(2, output.length);
        return {};
      }
      case 16: {
        const fd = machine.registers[4] | 0;
        if (fd <= STDERR_FD || fd >= SYSCALL_MAX_FILES) {
          return {};
        }
        machine.markOpenFilesDirty(fd, null, { restoreDataFromVfs: true });
        machine.openFiles.delete(fd);
        return {};
      }
      case 17:
        return { halt: true, message: "", haltReason: "exit" };
      case 30: {
        const now = Date.now();
        machine.setRegisterValue(4, clamp32(now & 0xffffffff));
        machine.setRegisterValue(5, clamp32(Math.floor(now / 0x100000000)));
        return {};
      }
      case 31:
      case 33: {
        const payload = {
          service,
          pitch: normalizeMidiByte(machine.registers[4], MIDI_DEFAULTS.pitch),
          duration: (machine.registers[5] | 0) < 0 ? MIDI_DEFAULTS.duration : (machine.registers[5] | 0),
          instrument: normalizeMidiByte(machine.registers[6], MIDI_DEFAULTS.instrument),
          volume: normalizeMidiByte(machine.registers[7], MIDI_DEFAULTS.volume)
        };
        if (typeof runtimeHooks.midi === "function") {
          try {
            runtimeHooks.midi(payload);
          } catch {
            // Ignore runtime hook failures and keep simulation running.
          }
        }
        const blockingSleep = service === 33 ? Math.max(0, payload.duration | 0) : 0;
        return { sleepMs: blockingSleep };
      }
      case 32: {
        const requestedSleep = Math.max(0, machine.registers[4] | 0);
        let effectiveSleep = requestedSleep;
        if (typeof runtimeHooks.sleep === "function") {
          try {
            const sleepResult = runtimeHooks.sleep({ service, milliseconds: requestedSleep });
            if (sleepResult && Number.isFinite(sleepResult.milliseconds)) {
              effectiveSleep = Math.max(0, sleepResult.milliseconds | 0);
            } else if (sleepResult && Number.isFinite(sleepResult.sleepMs)) {
              effectiveSleep = Math.max(0, sleepResult.sleepMs | 0);
            }
          } catch {
            // Ignore runtime hook failures and keep simulation running.
          }
        }
        return { sleepMs: effectiveSleep };
      }
      case 34:
        return { message: toHex(machine.registers[4] >>> 0), runIo: true };
      case 35:
        return { message: (machine.registers[4] >>> 0).toString(2).padStart(32, "0"), runIo: true };
      case 36:
        return { message: String(machine.registers[4] >>> 0), runIo: true };
      case 40:
        setStream(javaRandomStateFromSeed(machine.registers[5] | 0));
        return {};
      case 41:
        machine.setRegisterValue(4, clamp32(nextRandomBits(32)));
        return {};
      case 42: {
        const bound = machine.registers[5] | 0;
        if (bound <= 0) {
          return machine.raiseException(syscallException, localizeSyscallText("random bound must be positive"));
        }
        machine.setRegisterValue(4, clamp32(nextRandomBoundedInt(bound)));
        return {};
      }
      case 43:
        machine.setFloat32(0, nextRandomBits(24) / 16777216);
        return {};
      case 44:
        machine.setFloat64(
          0,
          ((nextRandomBits(26) * 134217728) + nextRandomBits(27)) / 9007199254740992
        );
        return {};
      case 50: {
        const confirmResult = confirmInput(readMessage(4), { kind: "confirm-dialog", forcePopup: true });
        if (confirmResult.waitForInput) return confirmResult;
        let choice = 2;
        if (typeof confirmResult.value === "number" && Number.isFinite(confirmResult.value)) {
          const parsed = confirmResult.value | 0;
          choice = (parsed === 0 || parsed === 1 || parsed === 2) ? parsed : 2;
        } else if (confirmResult.value === true) {
          choice = 0;
        } else if (confirmResult.value === false) {
          choice = 1;
        }
        machine.setRegisterValue(4, clamp32(choice));
        return {};
      }
      case 51: {
        const inputResult = promptInput(readMessage(4), "", { kind: "input-int", forcePopup: true });
        if (inputResult.waitForInput) return inputResult;
        const input = inputResult.value;
        if (input == null) {
          machine.setRegisterValue(4, 0);
          machine.setRegisterValue(5, -2);
        } else if (input.length === 0) {
          machine.setRegisterValue(4, 0);
          machine.setRegisterValue(5, -3);
        } else {
          const parsed = parseStrictInteger(input);
          if (parsed === null) {
            machine.setRegisterValue(4, 0);
            machine.setRegisterValue(5, -1);
          } else {
            machine.setRegisterValue(4, clamp32(parsed));
            machine.setRegisterValue(5, 0);
          }
        }
        return {};
      }
      case 52: {
        const inputResult = promptInput(readMessage(4), "", { kind: "input-float", forcePopup: true });
        if (inputResult.waitForInput) return inputResult;
        const input = inputResult.value;
        machine.setFloat32(0, 0);
        if (input == null) machine.setRegisterValue(5, -2);
        else if (input.length === 0) machine.setRegisterValue(5, -3);
        else {
          const parsed = parseStrictFiniteFloat(input);
          if (parsed === null) machine.setRegisterValue(5, -1);
          else {
            machine.setFloat32(0, parsed);
            machine.setRegisterValue(5, 0);
          }
        }
        return {};
      }
      case 53: {
        const inputResult = promptInput(readMessage(4), "", { kind: "input-double", forcePopup: true });
        if (inputResult.waitForInput) return inputResult;
        const input = inputResult.value;
        machine.setFloat64(0, 0);
        if (input == null) machine.setRegisterValue(5, -2);
        else if (input.length === 0) machine.setRegisterValue(5, -3);
        else {
          const parsed = parseStrictFiniteFloat(input);
          if (parsed === null) machine.setRegisterValue(5, -1);
          else {
            machine.setFloat64(0, parsed);
            machine.setRegisterValue(5, 0);
          }
        }
        return {};
      }
      case 54: {
        const bufferAddress = machine.registers[5] >>> 0;
        const maxLength = machine.registers[6] | 0;
        if (maxLength < 1) {
          machine.setRegisterValue(5, -4);
          return {};
        }
        machine.assertBoundedSyscallAddressRange(
          bufferAddress,
          maxLength,
          "input string buffer"
        );
        const inputResult = promptInput(readMessage(4), "", { kind: "input-string", maxLength, forcePopup: true });
        if (inputResult.waitForInput) return inputResult;
        const input = inputResult.value;
        if (input == null) {
          machine.setRegisterValue(5, -2);
          return {};
        }
        if (input.length === 0) {
          machine.setRegisterValue(5, -3);
          return {};
        }
        const maxChars = Math.max(0, maxLength - 1);
        const payload = input.slice(0, maxChars);
        const output = Array.from(
          { length: payload.length },
          (_unused, index) => payload.charCodeAt(index) & 0xff
        );
        if (payload.length < maxChars) output.push("\n".charCodeAt(0));
        output.push(0);
        writeBufferBytes(bufferAddress, output);
        machine.setRegisterValue(5, input.length > maxChars ? -4 : 0);
        return {};
      }
      case 55:
      case 56:
      case 57:
      case 58:
      case 59: {
        let message = readMessage(4);
        if (service === 56) message += String(machine.registers[5] | 0);
        else if (service === 57) message += String(machine.getFloat32(12));
        else if (service === 58) message += String(machine.getFloat64(12));
        else if (service === 59) message += readMessage(5);

        const messageType = service === 55
          ? (() => {
            const rawType = machine.registers[5] | 0;
            return (rawType >= 1 && rawType <= 4) ? rawType : 0;
          })()
          : 2;

        const dialogResult = showMessageDialog(message, {
          kind: "message-dialog",
          forcePopup: true,
          messageType
        });
        if (dialogResult.waitForInput) return dialogResult;
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.flush:
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.eof:
        machine.setRegisterValue(2, machine.stdinClosed === true ? 1 : 0);
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.readline: {
        const lineResult = consumeConsoleLine();
        if (lineResult.waitForInput) return lineResult;
        if (lineResult.eof) {
          return machine.raiseException(syscallException, localizeSyscallText("readline at end-of-file"));
        }
        machine.setRegisterValue(2, clamp32(machine.allocateCString(String(lineResult.value ?? ""))));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.printf:
      case WEBMARS_CUSTOM_SYSCALLS.format: {
        const formatAddress = machine.registers[4] >>> 0;
        const argPointer = machine.registers[5] >>> 0;
        const argCount = Math.max(0, machine.registers[6] | 0);
        try {
          const rendered = renderFormatString(formatAddress, argPointer, argCount);
          if (service === WEBMARS_CUSTOM_SYSCALLS.printf) {
            return { message: rendered, runIo: true };
          }
          machine.setRegisterValue(2, clamp32(machine.allocateCString(rendered)));
          return {};
        } catch (error) {
          if (error instanceof MarsMemoryAccessError) throw error;
          return machine.raiseException(syscallException, error instanceof Error ? error.message : String(error));
        }
      }
      case WEBMARS_CUSTOM_SYSCALLS.fileRead: {
        const handle = openReadonlyManagedFile(readMessage(4));
        machine.setRegisterValue(2, clamp32(handle));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.fileClosed:
        machine.setRegisterValue(2, isManagedFileClosed(machine.registers[4] | 0) ? 1 : 0);
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.fileClose: {
        const fd = machine.registers[4] | 0;
        if (fd > STDERR_FD) {
          machine.markOpenFilesDirty(fd, null, { restoreDataFromVfs: true });
          machine.openFiles.delete(fd);
        }
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.fileEof: {
        const file = getManagedFile(machine.registers[4] | 0);
        machine.setRegisterValue(2, (!file || file.cursor >= file.data.length) ? 1 : 0);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.fileReadline: {
        const file = getManagedFile(machine.registers[4] | 0);
        if (!file) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid file handle"));
        }
        machine.setRegisterValue(2, clamp32(machine.allocateCString(readManagedFileLine(file))));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.argsFlag:
        machine.writeWord(machine.registers[5] >>> 0, 0);
        registerArgumentBinding("flag", readMessage(4), machine.registers[5] >>> 0);
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.argsInt:
        registerArgumentBinding("int", readMessage(4), machine.registers[5] >>> 0);
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.argsString:
        registerArgumentBinding("string", readMessage(4), machine.registers[5] >>> 0);
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.argsParse: {
        const remaining = performArgsParse();
        machine.setRegisterValue(2, clamp32(remaining == null ? 0 : buildArgsResult(remaining)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringLength:
        machine.setRegisterValue(2, clamp32(readMessage(4).length | 0));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.stringCharAt: {
        const text = readMessage(4);
        const index = machine.registers[5] | 0;
        if (index < 0 || index >= text.length) {
          return machine.raiseException(syscallException, localizeSyscallText("string_charat index out of bounds"));
        }
        machine.setRegisterValue(2, text.charCodeAt(index) & 0xff);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringJoin:
        machine.setRegisterValue(2, clamp32(machine.allocateCString(readMessage(4) + readMessage(5))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.stringSub: {
        const text = readMessage(4);
        const start = machine.registers[5] | 0;
        const end = machine.registers[6] | 0;
        if (start < 0 || end < start || end > text.length) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid substring bounds"));
        }
        machine.setRegisterValue(2, clamp32(machine.allocateCString(text.slice(start, end))));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringCompare: {
        const left = readMessage(4);
        const right = readMessage(5);
        machine.setRegisterValue(2, clamp32(left === right ? 0 : (left < right ? -1 : 1)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringFromInt:
        machine.setRegisterValue(2, clamp32(machine.allocateCString(String(machine.registers[4] | 0))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.stringFromChar: {
        const value = machine.registers[4] & 0xff;
        if (value === 0) {
          return machine.raiseException(syscallException, localizeSyscallText("string_fromchar requires non-null character"));
        }
        machine.setRegisterValue(2, clamp32(machine.allocateCString(String.fromCharCode(value))));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringToLower:
        machine.setRegisterValue(2, clamp32(machine.allocateCString(readMessage(4).replace(/[A-Z]/g, (match) => match.toLowerCase()))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.stringTerminated: {
        const address = machine.registers[4] >>> 0;
        const count = machine.assertBoundedSyscallLength(
          Math.max(0, machine.registers[5] | 0),
          machine.getSyscallArrayLimitElements(),
          "string array"
        );
        machine.assertBoundedSyscallAddressRange(address, count * 4, "string array");
        let terminated = false;
        for (let i = 0; i < count; i += 1) {
          if ((machine.readWord((address + (i * 4)) >>> 0) | 0) === 0) {
            terminated = true;
            break;
          }
        }
        machine.setRegisterValue(2, terminated ? 1 : 0);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringToCharArray: {
        const text = readMessage(4);
        const values = Array.from(text).map((ch) => ch.charCodeAt(0) & 0xff);
        values.push(0);
        machine.setRegisterValue(2, clamp32(machine.allocateWordArray(values)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.stringFromCharArray: {
        const address = machine.registers[4] >>> 0;
        const length = machine.assertBoundedSyscallLength(
          Math.max(0, machine.getArrayLength(address)),
          machine.getSyscallArrayLimitElements(),
          "character array"
        );
        machine.assertBoundedSyscallAddressRange(address, length * 4, "character array");
        let output = "";
        for (let i = 0; i < length; i += 1) {
          const value = machine.readWord((address + (i * 4)) >>> 0) & 0xff;
          if (value === 0) break;
          output += String.fromCharCode(value);
        }
        machine.setRegisterValue(2, clamp32(machine.allocateCString(output)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.cstrTerminated: {
        const address = machine.registers[4] >>> 0;
        const count = machine.assertBoundedSyscallLength(
          Math.max(0, machine.registers[5] | 0),
          machine.getSyscallStringLimitCharacters(),
          "C string"
        );
        machine.assertBoundedSyscallAddressRange(address, count, "C string");
        let terminated = false;
        for (let i = 0; i < count; i += 1) {
          if ((machine.readByte((address + i) >>> 0, false) & 0xff) === 0) {
            terminated = true;
            break;
          }
        }
        machine.setRegisterValue(2, terminated ? 1 : 0);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.cstrFromString:
        machine.setRegisterValue(2, clamp32(machine.allocateCString(readMessage(4))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.stringFromCstr:
        machine.setRegisterValue(2, clamp32(machine.allocateCString(machine.readNullTerminatedString(machine.registers[4] >>> 0))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.charChr: {
        const value = machine.registers[4] | 0;
        if (value < 0 || value > 127) {
          return machine.raiseException(syscallException, localizeSyscallText("char_chr argument out of ASCII range"));
        }
        machine.setRegisterValue(2, value & 0xff);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.parseBool: {
        const text = readMessage(4);
        if (text === "true") machine.setRegisterValue(2, clamp32(machine.allocateScalarWord(1)));
        else if (text === "false") machine.setRegisterValue(2, clamp32(machine.allocateScalarWord(0)));
        else machine.setRegisterValue(2, 0);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.parseInt: {
        const parsed = parseStrictIntegerBase(readMessage(4), machine.registers[5] | 0);
        machine.setRegisterValue(2, clamp32(parsed == null ? 0 : machine.allocateScalarWord(parsed)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.numTokens:
        machine.setRegisterValue(2, clamp32(parseWhitespaceTokens(readMessage(4)).length | 0));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.intTokens: {
        const tokens = parseWhitespaceTokens(readMessage(4));
        const base = machine.registers[5] | 0;
        const ok = tokens.every((entry) => parseStrictIntegerBase(entry, base) != null);
        machine.setRegisterValue(2, ok ? 1 : 0);
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.parseTokens: {
        const tokens = parseWhitespaceTokens(readMessage(4));
        machine.setRegisterValue(2, clamp32(allocateStringArray(tokens)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.parseInts: {
        const tokens = parseWhitespaceTokens(readMessage(4));
        const base = machine.registers[5] | 0;
        const values = [];
        for (let i = 0; i < tokens.length; i += 1) {
          const parsed = parseStrictIntegerBase(tokens[i], base);
          if (parsed == null) {
            return machine.raiseException(syscallException, localizeSyscallText("parse_ints received non-integer token"));
          }
          values.push(parsed | 0);
        }
        machine.setRegisterValue(2, clamp32(machine.allocateWordArray(values)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.int2Hex:
        machine.setRegisterValue(2, clamp32(machine.allocateCString((machine.registers[4] >>> 0).toString(16).padStart(8, "0"))));
        return {};
      case WEBMARS_CUSTOM_SYSCALLS.imageWidth: {
        const handle = machine.getImageHandle(machine.registers[4] | 0);
        machine.setRegisterValue(2, clamp32(handle ? handle.width : 0));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageHeight: {
        const handle = machine.getImageHandle(machine.registers[4] | 0);
        machine.setRegisterValue(2, clamp32(handle ? handle.height : 0));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageCreate: {
        const width = machine.registers[4] | 0;
        const height = machine.registers[5] | 0;
        if (width <= 0 || height <= 0) {
          return machine.raiseException(syscallException, localizeSyscallText("image_create requires positive dimensions"));
        }
        const dimensions = machine.getBoundedImageDimensions(width, height, "image_create");
        const dataAddress = machine.allocateWordArray(new Array(dimensions.pixelCount).fill(0));
        machine.setRegisterValue(2, clamp32(machine.createImageHandle(dimensions.width, dimensions.height, dataAddress)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageClone: {
        const sourceHandle = machine.getImageHandle(machine.registers[4] | 0);
        if (!sourceHandle) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid image handle"));
        }
        machine.getBoundedImageDimensions(sourceHandle.width, sourceHandle.height, "image_clone");
        const dataAddress = machine.allocateWordArray(machine.readImagePixels(sourceHandle.id));
        machine.setRegisterValue(2, clamp32(machine.createImageHandle(sourceHandle.width, sourceHandle.height, dataAddress)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageSubimage: {
        const sourceHandle = machine.getImageHandle(machine.registers[4] | 0);
        const x = machine.registers[5] | 0;
        const y = machine.registers[6] | 0;
        const width = machine.registers[7] | 0;
        const height = machine.readStackArgument(0);
        if (!sourceHandle) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid image handle"));
        }
        if (width <= 0 || height <= 0) {
          return machine.raiseException(syscallException, localizeSyscallText("image_subimage requires positive dimensions"));
        }
        const dimensions = machine.getBoundedImageDimensions(width, height, "image_subimage");
        machine.getBoundedImageDimensions(sourceHandle.width, sourceHandle.height, "source image");
        const sourcePixels = machine.readImagePixels(sourceHandle.id);
        const output = new Array(dimensions.pixelCount);
        let outputIndex = 0;
        for (let row = 0; row < dimensions.height; row += 1) {
          for (let col = 0; col < dimensions.width; col += 1) {
            const sx = x + col;
            const sy = y + row;
            if (sx < 0 || sy < 0 || sx >= sourceHandle.width || sy >= sourceHandle.height) {
              output[outputIndex] = 0;
            } else {
              output[outputIndex] = sourcePixels[(sy * sourceHandle.width) + sx] | 0;
            }
            outputIndex += 1;
          }
        }
        const dataAddress = machine.allocateWordArray(output);
        machine.setRegisterValue(2, clamp32(machine.createImageHandle(dimensions.width, dimensions.height, dataAddress)));
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageLoad: {
        const path = readMessage(4);
        const bytes = machine.getVirtualFileBytes(path);
        if (bytes === null) {
          machine.setRegisterValue(2, 0);
          return {};
        }
        try {
          const payload = parseImagePayload(bytes);
          const dataAddress = machine.allocateWordArray(payload.data);
          machine.setRegisterValue(2, clamp32(machine.createImageHandle(payload.width, payload.height, dataAddress, path)));
          return {};
        } catch (error) {
          if (error instanceof MarsMemoryAccessError) throw error;
          return machine.raiseException(syscallException, error instanceof Error ? error.message : String(error));
        }
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageSave: {
        const handleValue = machine.registers[4] | 0;
        const path = readMessage(5);
        const payload = machine.serializeImageHandle(handleValue);
        if (!payload) {
          return machine.raiseException(syscallException, localizeSyscallText("invalid image handle"));
        }
        const serialized = JSON.stringify(payload);
        machine.assertBoundedSyscallLength(
          serialized.length,
          machine.getVirtualFileSystemStorageLimitBytes(),
          "image_save payload"
        );
        if (!machine.setVirtualFileBytes(path, textToBytes(serialized))) {
          return machine.raiseException(syscallException, localizeSyscallText("image_save could not persist the virtual file"));
        }
        const imageHandle = machine.getImageHandle(handleValue);
        if (imageHandle) {
          machine.markImageHandlesDirty(handleValue);
          imageHandle.path = path;
        }
        return {};
      }
      case WEBMARS_CUSTOM_SYSCALLS.imageData: {
        const handle = machine.getImageHandle(machine.registers[4] | 0);
        machine.setRegisterValue(2, clamp32(handle ? handle.dataAddress : 0));
        return {};
      }
      default:
        return machine.raiseException(syscallException, localizeSyscallText("invalid or unimplemented syscall service: {service}", { service }),
          null, "run_unsupported_syscall");
      }
    };
  }

  registry.mipsSyscalls = Object.freeze({
    createMipsSyscallDispatcher,
    STDIN_FD, STDOUT_FD, STDERR_FD, FILE_OPEN_RDONLY, FILE_OPEN_WRONLY, SYSCALL_MAX_FILES,
    maxRandomStreams: MAX_RANDOM_STREAMS,
    maxRandomState: Number(JAVA_RANDOM_MASK)
  });
})(typeof window !== "undefined" ? window : globalThis);
