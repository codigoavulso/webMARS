// Emits MIPS from a semantically checked Mini-C program.
(function registerMiniCCodegen(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMiniCCodegen) return;

  registry.createMiniCCodegen = function createMiniCCodegen({
    translateText, createDiagnostic, normalizeTypeName, normalizeArrayShape,
    arrayShapeProduct, flattenArrayInitializerElements, stringToByteList, normalizeNativeInteger,
    COMPOUND_ASSIGN_TO_BINARY, VOID_PTR_TAG_MAGIC, isPointerTypeName, isFunctionPointerTypeName,
    isStructTypeName, aggregateTagName, collectStringDefaultWordOffsets, normalizeParamKind, pointerBound,
    walkNode, containsRoutineCall, frameSizeBytes, isFloatType = () => false, isDoubleType = () => false
  }) {
    const TEMP_REGS = ["$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7"];

    function alignTo(value, alignment) {
      const mod = value % alignment;
      return mod === 0 ? value : value + (alignment - mod);
    }

    function createTypeResolver(typedefTable = null) {
      return function resolveTypeName(typeName, depth = 0) {
        const normalized = normalizeTypeName(typeName);
        if (depth > 32) return normalized;
        const pointerMatch = normalized.match(/^(.*?)(\*+)$/);
        if (pointerMatch) {
          const base = resolveTypeName(pointerMatch[1], depth + 1);
          return `${base}${pointerMatch[2]}`;
        }
        if (typedefTable && typeof typedefTable.get === "function" && typedefTable.has(normalized)) {
          return resolveTypeName(typedefTable.get(normalized), depth + 1);
        }
        return normalized;
      };
    }

    function defaultScalarWordForType(typeName, emitter, typedefTable = null) {
      const resolveTypeName = createTypeResolver(typedefTable);
      const resolved = resolveTypeName(typeName);
      if (resolved === "string") return emitter.internStringLiteral("");
      return 0;
    }

    function emitStoreWordLiteralAtFrame(frameOffsetBytes, wordValue, context, node) {
      const emitter = context.emitter;
      if (typeof wordValue === "string") {
        const reg = allocReg(context, node);
        emitter.emit(`  la ${reg}, ${wordValue}`);
        emitter.emit(`  sw ${reg}, ${frameOffsetBytes}($fp)`);
        freeReg(context, reg);
        return;
      }
      if ((Number(wordValue) | 0) === 0) {
        emitter.emit(`  sw $zero, ${frameOffsetBytes}($fp)`);
        return;
      }
      const reg = allocReg(context, node);
      emitter.emit(`  li ${reg}, ${Number(wordValue) | 0}`);
      emitter.emit(`  sw ${reg}, ${frameOffsetBytes}($fp)`);
      freeReg(context, reg);
    }

    function emitStoreByteLiteralAtFrame(frameOffsetBytes, byteValue, context, node) {
      const emitter = context.emitter;
      const normalized = Number(byteValue) & 0xff;
      if (normalized === 0) {
        emitter.emit(`  sb $zero, ${frameOffsetBytes}($fp)`);
        return;
      }
      const reg = allocReg(context, node);
      emitter.emit(`  li ${reg}, ${normalized}`);
      emitter.emit(`  sb ${reg}, ${frameOffsetBytes}($fp)`);
      freeReg(context, reg);
    }

    function emitStoreWordLiteralAtAddress(addressReg, offsetBytes, wordValue, context, node) {
      const emitter = context.emitter;
      if (typeof wordValue === "string") {
        const reg = allocReg(context, node);
        emitter.emit(`  la ${reg}, ${wordValue}`);
        emitter.emit(`  sw ${reg}, ${offsetBytes}(${addressReg})`);
        freeReg(context, reg);
        return;
      }
      if ((Number(wordValue) | 0) === 0) {
        emitter.emit(`  sw $zero, ${offsetBytes}(${addressReg})`);
        return;
      }
      const reg = allocReg(context, node);
      emitter.emit(`  li ${reg}, ${Number(wordValue) | 0}`);
      emitter.emit(`  sw ${reg}, ${offsetBytes}(${addressReg})`);
      freeReg(context, reg);
    }

    function emitStringDefaultWordsAtFrame(baseOffsetBytes, slotCountWords, elementWordSize, stringOffsets, context, node) {
      if (!Array.isArray(stringOffsets) || stringOffsets.length === 0) return;
      const elementWords = Math.max(1, Number(elementWordSize || 1) | 0);
      const slotCount = Math.max(1, Number(slotCountWords || 1) | 0);
      const elementCount = Math.max(1, Math.floor(slotCount / elementWords));
      const emptyStringLabel = context.emitter.internStringLiteral("");
      for (let elementIndex = 0; elementIndex < elementCount; elementIndex += 1) {
        for (let i = 0; i < stringOffsets.length; i += 1) {
          const slotOffset = ((elementIndex * elementWords) + (stringOffsets[i] | 0)) | 0;
          emitStoreWordLiteralAtFrame(baseOffsetBytes + (slotOffset * 4), emptyStringLabel, context, node);
        }
      }
    }

    function emitStringDefaultWordsAtAddress(baseAddressReg, stringOffsets, context, node) {
      if (!Array.isArray(stringOffsets) || stringOffsets.length === 0) return;
      const emptyStringLabel = context.emitter.internStringLiteral("");
      for (let i = 0; i < stringOffsets.length; i += 1) {
        emitStoreWordLiteralAtAddress(baseAddressReg, (stringOffsets[i] | 0) * 4, emptyStringLabel, context, node);
      }
    }

    function emitStringDefaultWordsInArray(baseAddressReg, lengthReg, elementWordSize, stringOffsets, context, node, labelPrefix = "string_defaults") {
      if (!Array.isArray(stringOffsets) || stringOffsets.length === 0) return;
      const emitter = context.emitter;
      const cursorReg = allocReg(context, node);
      const remainingReg = allocReg(context, node);
      const emptyStringReg = allocReg(context, node);
      const loopLabel = emitter.createLabel(`${labelPrefix}_loop`);
      const endLabel = emitter.createLabel(`${labelPrefix}_end`);
      emitter.emit(`  move ${cursorReg}, ${baseAddressReg}`);
      emitter.emit(`  move ${remainingReg}, ${lengthReg}`);
      emitter.emit(`  la ${emptyStringReg}, ${emitter.internStringLiteral("")}`);
      emitter.emit(`${loopLabel}:`);
      emitter.emit(`  beq ${remainingReg}, $zero, ${endLabel}`);
      emitter.emit("  nop");
      for (let i = 0; i < stringOffsets.length; i += 1) {
        emitter.emit(`  sw ${emptyStringReg}, ${(stringOffsets[i] | 0) * 4}(${cursorReg})`);
      }
      emitter.emit(`  addiu ${cursorReg}, ${cursorReg}, ${(Math.max(1, Number(elementWordSize || 1) | 0) * 4) | 0}`);
      emitter.emit(`  addiu ${remainingReg}, ${remainingReg}, -1`);
      emitter.emit(`  b ${loopLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${endLabel}:`);
      freeReg(context, emptyStringReg);
      freeReg(context, remainingReg);
      freeReg(context, cursorReg);
    }

    function foldStaticInitializerToWord(node, emitter, fallback = 0) {
      if (!node || typeof node !== "object") return fallback | 0;
      if (node.type === "literal") return Number(node.value) | 0;
      if (node.type === "null_literal") return 0;
      if (node.type === "string_literal") return emitter.internStringLiteral(node.value || "");
      if (node.type === "cast") {
        const raw = foldStaticInitializerToWord(node.expression, emitter, fallback);
        if (typeof raw === "string") return raw;
        const targetType = normalizeTypeName(node.targetType || "int");
        return normalizeNativeInteger(raw, targetType);
      }
      if (node.type === "unary") {
        const raw = foldStaticInitializerToWord(node.argument, emitter, fallback);
        if (typeof raw === "string") return fallback | 0;
        if (node.operator === "-") return (-(raw | 0)) | 0;
        if (node.operator === "+") return raw | 0;
        if (node.operator === "~") return (~(raw | 0)) | 0;
        if (node.operator === "!") return ((raw | 0) === 0) ? 1 : 0;
        return raw | 0;
      }
      return fallback | 0;
    }

    function staticInitValueToWord(staticInit, emitter, fallback = 0) {
      if (!staticInit || typeof staticInit !== "object") return fallback | 0;
      if (staticInit.kind === "string") return emitter.internStringLiteral(staticInit.value || "");
      if (staticInit.kind === "function" || staticInit.kind === "address") return staticInit.value;
      if (staticInit.kind === "float" || staticInit.kind === "wide") return staticInit.lowWord | 0;
      return Number(staticInit.value) | 0;
    }

    function floatToWords(value, targetType) {
      const buf = new ArrayBuffer(8);
      const view = new DataView(buf);
      if (targetType === "double") {
        view.setFloat64(0, Number(value), true);
        return [view.getInt32(0, true), view.getInt32(4, true)];
      }
      view.setFloat32(0, Number(value), true);
      return [view.getInt32(0, true)];
    }

    function recordInitializerParts(entries) {
      const parts = [];
      const bytes = new Map();
      for (const entry of entries) {
        if (!entry.bitField) {
          parts.push(entry);
          continue;
        }
        const { width, shift } = entry.bitField;
        const mask = ((2 ** width - 1) << shift) >>> 0;
        const bits = ((entry.value?.value || 0) << shift) & mask;
        for (let i = Math.floor(shift / 8); i < Math.ceil((shift + width) / 8); ++i) {
          const offsetBytes = entry.offsetBytes + i;
          const byte = bytes.get(offsetBytes) || { offsetBytes, sizeBytes: 1, mask: 0, value: { kind: "int", value: 0 } };
          byte.mask |= (mask >>> (8 * i)) & 255;
          byte.value.value |= (bits >>> (8 * i)) & 255;
          bytes.set(offsetBytes, byte);
        }
      }
      return parts.concat([...bytes.values()]).sort((a, b) => a.offsetBytes - b.offsetBytes);
    }

    function emitStaticRecords(entries, count, stride, defaultStringOffsets, emitter) {
      let cursor = 0;
      function fillTo(offset) {
        if (offset > cursor) emitter.emit(`  .space ${offset - cursor}`);
        cursor = offset;
      }
      if (entries) {
        for (const { offsetBytes, sizeBytes, value } of recordInitializerParts(entries)) {
          fillTo(offsetBytes);
          if (sizeBytes === 8) {
            if (value?.kind === "float") {
              const words = floatToWords(value.value, "double");
              emitter.emit(`  .word ${words[0]}, ${words[1]}`);
            } else if (value?.kind === "wide") {
              emitter.emit(`  .word ${value.lowWord | 0}, ${value.highWord | 0}`);
            } else {
              const lo = staticInitValueToWord(value, emitter);
              const hi = String(value?.typeName || "").startsWith("unsigned") ? 0 : ((lo | 0) >> 31);
              emitter.emit(`  .word ${lo | 0}, ${hi}`);
            }
            cursor += 8;
          } else {
            const directive = sizeBytes === 1 ? ".byte" : sizeBytes === 2 ? ".half" : ".word";
            emitter.emit(`  ${directive} ${staticInitValueToWord(value, emitter)}`);
            cursor += sizeBytes;
          }
        }
      } else if (defaultStringOffsets.length) {
        for (let i = 0; i < count; i++) {
          for (const offset of defaultStringOffsets) {
            fillTo(i * stride + 4 * offset);
            emitter.emit(`  .word ${emitter.internStringLiteral("")}`);
            cursor += 4;
          }
        }
      }
      fillTo(count * stride);
    }

    function getAttr(node, name) {
      const attrs = node?.attributes;
      if (!Array.isArray(attrs)) return null;
      return attrs.find((a) => a && a.name === name) || null;
    }

    function alignLog2(bytes) {
      const n = Number(bytes) | 0;
      if (n <= 1) return 0;
      let shift = 0;
      let v = 1;
      while (v < n && shift < 12) { v <<= 1; shift += 1; }
      return shift;
    }

    function emitSectionSwitch(sectionName, emitter, isObjectUnit) {
      const sec = String(sectionName || "").trim();
      if (!sec) return;
      if (sec === ".ktext" || sec.startsWith(".ktext")) {
        emitter.emit(".ktext");
      } else if (sec === ".kdata" || sec.startsWith(".kdata")) {
        emitter.emit(".kdata");
      } else if (sec === ".text" || sec === ".data") {
        emitter.emit(sec);
      } else if (isObjectUnit) {
        emitter.emit(`.section ${sec}`);
      } else if (sec.startsWith(".rodata") || sec.startsWith(".bss")) {
        emitter.emit(".data");
      } else {
        emitter.emit(`# .section ${sec}`);
      }
    }

    function emitGlobalDeclaration(globalDecl, emitter, options = {}) {
      if (!globalDecl || typeof globalDecl !== "object") return;
      const isObjectUnit = options.objectUnit === true;
      const sectionAttr = getAttr(globalDecl, "section");
      const alignedAttr = getAttr(globalDecl, "aligned");
      const weakAttr = getAttr(globalDecl, "weak");
      if (sectionAttr?.args?.[0]) emitSectionSwitch(sectionAttr.args[0], emitter, isObjectUnit);
      const label = String(globalDecl.globalLabel || globalDecl.name || "__global");
      if (globalDecl.storageClass !== "static") {
        emitter.emit(weakAttr ? `  # .weak ${label}` : `  .globl ${label}`);
      }
      const shape = normalizeArrayShape(globalDecl.arrayShape, [Number(globalDecl.arrayLength || globalDecl.slotCount || 1) | 0]);
      const slotCount = Math.max(1, Number(globalDecl.slotCount || arrayShapeProduct(shape) || globalDecl.arrayLength || 1) | 0);
      const isArray = globalDecl.declarationKind === "array" || globalDecl.symbolKind === "array";
      const typedefTable = globalDecl._typedefTable || null;
      const structTable = globalDecl._structTable || null;
      const resolveTypeName = createTypeResolver(typedefTable);
      const declarationType = resolveTypeName(globalDecl.valueType || "int");
      const elementWordSize = Math.max(1, Number(globalDecl.elementWordSize || 1) | 0);
      const recordCount = isArray ? arrayShapeProduct(shape) : 1;
      const stringOffsets = globalDecl._staticRecordEntries ? []
        : collectStringDefaultWordOffsets(declarationType, structTable, resolveTypeName, recordCount, globalDecl);
      const stringOffsetSet = new Set(stringOffsets);
      const emptyStringLabel = stringOffsets.length > 0 ? emitter.internStringLiteral("") : null;
      const initializer = globalDecl.initializer;
      const staticInit = globalDecl._staticInit;
      const staticInitElements = Array.isArray(globalDecl._staticInitElements) ? globalDecl._staticInitElements : null;

      const elementBytes = globalDecl.elementBytes || 4;
      const record = globalDecl.staticRecord && structTable.get(aggregateTagName(declarationType));
      const baseAlign = record ? record.alignBytes : Math.min(4, elementBytes);
      const attrAlign = alignedAttr && Number.isFinite(Number(alignedAttr.args?.[0])) ? (Number(alignedAttr.args[0]) | 0) : 0;
      const alignment = Math.max(baseAlign, attrAlign);
      if (alignment > 1) emitter.emit(`  .align ${alignLog2(alignment)}`);
      if (record) {
        emitter.emit(`${label}:`);
        emitStaticRecords(globalDecl._staticRecordEntries, recordCount, elementBytes, stringOffsets, emitter);
        return;
      }
      if (isArray && elementBytes < 4) {
        const capacity = arrayShapeProduct(shape);
        const values = [];
        if (typeof globalDecl._byteArrayStringInit === "string") {
          stringToByteList(globalDecl._byteArrayStringInit).forEach((byte) => values.push(byte));
        } else if ((initializer && initializer.type === "array_initializer") || staticInitElements) {
          const elements = staticInitElements || flattenArrayInitializerElements(initializer, []);
          for (let i = 0; i < elements.length; i += 1) {
            const value = staticInitElements
              ? staticInitValueToWord(elements[i], emitter, 0)
              : foldStaticInitializerToWord(elements[i], emitter, 0);
            values.push(Number(value) & (elementBytes === 1 ? 0xff : 0xffff));
          }
        }
        const writeCount = Math.min(capacity, values.length);
        emitter.emit(`${label}:`);
        if (writeCount > 0) {
          emitter.emit(`  ${elementBytes === 1 ? ".byte" : ".half"} ${values.slice(0, writeCount).join(", ")}`);
        }
        if (capacity > writeCount) {
          emitter.emit(`  .space ${(capacity - writeCount) * elementBytes}`);
        }
        return;
      }

      if (!isArray) {
        if (isWideInteger(declarationType)) {
          emitter.emit(`${label}:`);
          if (staticInit?.kind === "wide") {
            emitter.emit(`  .word ${staticInit.lowWord | 0}, ${staticInit.highWord | 0}`);
          } else if (staticInit) {
            const lo = staticInit.value | 0;
            const hi = staticInit.typeName?.startsWith("unsigned") ? 0 : (lo >> 31);
            emitter.emit(`  .word ${lo}, ${hi}`);
          } else if (initializer?.type === "literal") {
            const lo = initializer.value | 0;
            const hi = initializer.highWord !== undefined ? (initializer.highWord | 0) : (lo >> 31);
            emitter.emit(`  .word ${lo}, ${hi}`);
          } else {
            emitter.emit("  .word 0, 0");
          }
          return;
        }
        if (isDoubleType(declarationType)) {
          emitter.emit(`${label}:`);
          const words = staticInit
            ? floatToWords(staticInit.value, "double")
            : (initializer ? floatToWords(initializer.value || 0, "double") : [0, 0]);
          emitter.emit(`  .word ${words[0]}, ${words[1]}`);
          return;
        }
        if (declarationType === "float") {
          emitter.emit(`${label}:`);
          const words = staticInit
            ? floatToWords(staticInit.value, "float")
            : (initializer ? floatToWords(initializer.value || 0, "float") : [0]);
          emitter.emit(`  .word ${words[0]}`);
          return;
        }
        if (slotCount > 1) {
          emitter.emit(`${label}:`);
          if (initializer && initializer.type === "array_initializer") {
            const elements = flattenArrayInitializerElements(initializer, []);
            const writeCount = Math.min(slotCount, elements.length);
            for (let i = 0; i < writeCount; i += 1) {
              const folded = foldStaticInitializerToWord(elements[i], emitter, 0);
              emitter.emit(`  .word ${folded}`);
            }
            for (let i = writeCount; i < slotCount; i += 1) {
              emitter.emit(`  .word ${stringOffsetSet.has(i) ? emptyStringLabel : 0}`);
            }
          } else {
            for (let i = 0; i < slotCount; i += 1) {
              emitter.emit(`  .word ${stringOffsetSet.has(i) ? emptyStringLabel : 0}`);
            }
          }
          return;
        }
        const folded = staticInit
          ? staticInitValueToWord(staticInit, emitter, 0)
          : (initializer ? foldStaticInitializerToWord(initializer, emitter, 0) : defaultScalarWordForType(declarationType, emitter, typedefTable));
        const directive = elementBytes === 1 ? ".byte" : elementBytes === 2 ? ".half" : ".word";
        emitter.emit(`${label}: ${directive} ${folded}`);
        return;
      }

      emitter.emit(`${label}:`);
      if (isWideInteger(declarationType) && staticInitElements) {
        const elemCount = arrayShapeProduct(shape);
        for (let i = 0; i < elemCount; i += 1) {
          const entry = staticInitElements[i];
          if (entry?.kind === "wide") {
            emitter.emit(`  .word ${entry.lowWord | 0}, ${entry.highWord | 0}`);
          } else if (entry) {
            const lo = entry.value | 0;
            const hi = entry.typeName?.startsWith("unsigned") ? 0 : (lo >> 31);
            emitter.emit(`  .word ${lo}, ${hi}`);
          } else {
            emitter.emit("  .word 0, 0");
          }
        }
        return;
      }
      if (isFloatType(declarationType) && staticInitElements) {
        const isDbl = isDoubleType(declarationType);
        const elemCount = arrayShapeProduct(shape);
        for (let i = 0; i < elemCount; i += 1) {
          const entry = staticInitElements[i];
          const words = entry ? floatToWords(entry.value, declarationType) : (isDbl ? [0, 0] : [0]);
          emitter.emit(`  .word ${words.join(", ")}`);
        }
        return;
      }
      if ((initializer && initializer.type === "array_initializer") || staticInitElements) {
        const elements = (initializer && initializer.type === "array_initializer")
          ? flattenArrayInitializerElements(initializer, [])
          : [];
        const foldedElements = staticInitElements || elements.map((entry) => ({
          kind: typeof entry === "string" ? "string" : "int",
          value: entry
        }));
        const writeCount = Math.min(slotCount, foldedElements.length);
        for (let i = 0; i < writeCount; i += 1) {
          const defaultWord = stringOffsetSet.has(i % elementWordSize) ? emptyStringLabel : 0;
          const folded = staticInitElements
            ? (foldedElements[i] ? staticInitValueToWord(foldedElements[i], emitter, 0) : defaultWord)
            : foldStaticInitializerToWord(elements[i], emitter, 0);
          emitter.emit(`  .word ${folded}`);
        }
        for (let i = writeCount; i < slotCount; i += 1) {
          emitter.emit(`  .word ${stringOffsetSet.has(i % elementWordSize) ? emptyStringLabel : 0}`);
        }
        return;
      }

      if (initializer) {
        const folded = foldStaticInitializerToWord(initializer, emitter, 0);
        emitter.emit(`  .word ${folded}`);
        for (let i = 1; i < slotCount; i += 1) {
          emitter.emit(`  .word ${stringOffsetSet.has(i % elementWordSize) ? emptyStringLabel : 0}`);
        }
        return;
      }

      if (stringOffsets.length > 0) {
        for (let i = 0; i < slotCount; i += 1) {
          emitter.emit(`  .word ${stringOffsetSet.has(i % elementWordSize) ? emptyStringLabel : 0}`);
        }
        return;
      }

      emitter.emit(`  .space ${slotCount * 4}`);
    }

    function createEmitter() {
      const lines = [];
      const stringPool = new Map();
      let labelCounter = 0;
      let stringCounter = 0;
      return {
        emit(line = "") {
          lines.push(String(line));
        },
        internStringLiteral(value = "") {
          const key = String(value ?? "");
          if (stringPool.has(key)) return stringPool.get(key);
          const label = `__str_${stringCounter}`;
          stringCounter += 1;
          stringPool.set(key, label);
          return label;
        },
        createLabel(prefix = "L") {
          const safePrefix = String(prefix || "L").replace(/[^A-Za-z0-9_]/g, "_");
          const label = `${safePrefix}_${labelCounter}`;
          labelCounter += 1;
          return label;
        },
        toString() {
          const out = [...lines];
          if (stringPool.size > 0) {
            out.push("");
            out.push(".data");
            stringPool.forEach((label, value) => {
              out.push("  .align 2");
              out.push(`${label}: .byte ${stringToByteList(value).join(", ")}`);
            });
          }
          return `${out.join("\n")}\n`;
        }
      };
    }

    function collectReachableFunctions(programAst, options = {}) {
      const functions = Array.isArray(programAst?.functions) ? [...programAst.functions] : [];
      if (options.objectUnit === true) return functions;
      const globals = Array.isArray(programAst?.globals) ? [...programAst.globals] : [];
      const functionMap = new Map();
      const functionNames = new Set();
      functions.forEach((fn) => {
        const name = String(fn?.name || "");
        if (!name) return;
        functionMap.set(name, fn);
        functionNames.add(name);
      });
      if (functions.length === 0) return functions;

      const addressTakenNames = new Set();

      function analyzeReferences(rootNode) {
        const directRefs = new Set();
        let hasIndirectCall = false;
        walkNode(rootNode, (node) => {
          if (!node || typeof node !== "object") return;
          if (node.type === "call") {
            if (typeof node.callee === "string" && functionNames.has(node.callee)) {
              directRefs.add(node.callee);
            }
            if (node.callIndirect === true || node.indirectCallee || node.calleeExpr) {
              hasIndirectCall = true;
            }
          }
          if (node.type === "identifier" && node.symbolKind === "function" && functionNames.has(node.name)) {
            directRefs.add(node.name);
            addressTakenNames.add(node.name);
          }
        });
        return { directRefs, hasIndirectCall };
      }

      const rootRefs = analyzeReferences(globals);
      const rootNames = new Set();
      if (functionMap.has("main")) rootNames.add("main");
      functions.forEach((fn) => {
        if (getAttr(fn, "used") || getAttr(fn, "section") || getAttr(fn, "naked") || getAttr(fn, "interrupt")) {
          rootNames.add(fn.name);
        }
      });
      rootRefs.directRefs.forEach((name) => rootNames.add(name));

      const analysisByName = new Map();
      functions.forEach((fn) => {
        analysisByName.set(fn.name, analyzeReferences(fn));
      });
      addressTakenNames.forEach((name) => rootNames.add(name));

      const reachable = new Set(rootNames);
      const queue = [...rootNames];
      while (queue.length > 0) {
        const name = queue.shift();
        const analysis = analysisByName.get(name);
        if (!analysis) continue;
        analysis.directRefs.forEach((refName) => {
          if (reachable.has(refName)) return;
          reachable.add(refName);
          queue.push(refName);
        });
        if (analysis.hasIndirectCall) {
          functions.forEach((fn) => {
            if (reachable.has(fn.name)) return;
            reachable.add(fn.name);
            queue.push(fn.name);
          });
        }
      }

      if (rootRefs.hasIndirectCall) {
        functions.forEach((fn) => reachable.add(fn.name));
      }

      return functions.filter((fn) => reachable.has(fn.name));
    }

    function generateProgram(programAst, options = {}) {
      const emitter = createEmitter();
      const isObjectUnit = options.objectUnit === true;
      const functions = collectReachableFunctions(programAst, options);
      const globals = Array.isArray(programAst?.globals) ? [...programAst.globals] : [];
      const structTable = programAst?._structTable || null;
      const typedefTable = programAst?._typedefTable || null;
      const emitComments = options.emitComments !== false;
      const orderedFunctions = functions.sort((left, right) => {
        if (left?.name === "main") return -1;
        if (right?.name === "main") return 1;
        return String(left?.name || "").localeCompare(String(right?.name || ""));
      });

      if (emitComments) {
        emitter.emit("# Mini-C C0 phase 5 generated MIPS");
        emitter.emit(`# source: ${String(options.sourceName || "program.c")}`);
        emitter.emit(`# subset: ${String(options.subset || "C0-S4")}`);
        emitter.emit(`# abi: ${String(options.targetAbi || "o32").toLowerCase()}`);
      }
      if (globals.length > 0) {
        emitter.emit(".data");
        globals.forEach((globalDecl) => {
          globalDecl._structTable = structTable;
          globalDecl._typedefTable = typedefTable;
          emitGlobalDeclaration(globalDecl, emitter, options);
          if (getAttr(globalDecl, "section")) emitter.emit(".data");
        });
        globals.forEach((declaration) => {
          const bound = pointerBound(declaration);
          if (bound?.global) {
            bound.label = emitter.createLabel("__minic_pointer_bound");
            emitter.emit("  .align 2");
            const initialLength = pointerBound(declaration.initializer)?.length;
            emitter.emit(`${bound.label}: .word ${initialLength ?? -1}`);
          }
        });
        emitter.emit("");
      }
      emitter.emit(".text");
      if (!isObjectUnit || orderedFunctions.some((fn) => fn.name === "main")) {
        emitter.emit(".globl main");
      }
      if (Array.isArray(programAst?.topLevelAsm)) {
        const splitAsmLines = (tpl) => {
          const out = [];
          let buf = "";
          let quote = "";
          let escaped = false;
          let inComment = false;
          const s = String(tpl || "");
          for (let i = 0; i < s.length; i += 1) {
            const ch = s[i];
            if (ch === "\n" || ch === "\r") {
              if (buf.trim()) out.push(buf.trim());
              buf = "";
              quote = "";
              escaped = false;
              inComment = false;
              continue;
            }
            if (!quote && ch === "#") inComment = true;
            if (!inComment && quote) {
              if (escaped) escaped = false;
              else if (ch === "\\") escaped = true;
              else if (ch === quote) quote = "";
            } else if (!inComment && (ch === "\"" || ch === "'")) {
              quote = ch;
            } else if (!inComment && !quote && ch === ";") {
              if (buf.trim()) out.push(buf.trim());
              buf = "";
              continue;
            }
            buf += ch;
          }
          if (buf.trim()) out.push(buf.trim());
          return out;
        };
        programAst.topLevelAsm.forEach((block) => {
          splitAsmLines(block.template).forEach((line) => emitter.emit(line));
        });
      }
      emitter.emit("");

      const needsAlignedStack = orderedFunctions.some(fn => fn.isVariadic || fn.recordAbi || fn.hasWideAbi || fn.hasWideObjects);
      orderedFunctions.forEach((fn) => {
        fn._structTable = structTable;
        fn._typedefTable = typedefTable;
        emitFunction(fn, emitter, needsAlignedStack && fn.name === "main", options);
      });
      if (emitter.needsDivMod64) emitDivMod64Helpers(emitter);
      return { asm: emitter.toString(), emittedFunctionCount: orderedFunctions.length };
    }

    function emitDivMod64Helpers(emitter) {
      const emit = line => emitter.emit("  " + line);
      emitter.emit("");
      // Unsigned 64-bit restoring division.
      // Inputs:  ($a0, $a1) = dividend (lo, hi), ($a2, $a3) = divisor (lo, hi)
      // Outputs: ($v0, $v1) = quotient (lo, hi), ($a0, $a1) = remainder (lo, hi)
      // Preserves $t0-$t7 and $s0-$s7 so callers can hold live temporaries.
      emitter.emit("__webmars_udivmod64:");
      emit("or $t8, $a2, $a3");
      emit("bne $t8, $zero, __wm_udiv64_nz");
      emit("nop");
      emit("break 7");
      emitter.emit("__wm_udiv64_nz:");
      emit("addiu $sp, $sp, -32");
      for (let i = 0; i < 8; i += 1) emit(`sw $t${i}, ${i * 4}($sp)`);
      emit("move $t0, $a0"); // q_lo
      emit("move $t1, $a1"); // q_hi
      emit("move $t2, $zero"); // r_lo
      emit("move $t3, $zero"); // r_hi
      emit("li $t4, 64"); // count
      emitter.emit("__wm_udiv64_loop:");
      emit("srl $t5, $t1, 31"); // carry out of q_hi
      emit("srl $t6, $t2, 31"); // carry out of r_lo
      emit("sll $t3, $t3, 1");
      emit("or $t3, $t3, $t6");
      emit("sll $t2, $t2, 1");
      emit("or $t2, $t2, $t5");
      emit("srl $t6, $t0, 31"); // carry out of q_lo
      emit("sll $t1, $t1, 1");
      emit("or $t1, $t1, $t6");
      emit("sll $t0, $t0, 1");
      // Compare (r_hi, r_lo) >=u (a3, a2)
      emit("sltu $t7, $a3, $t3");
      emit("bne $t7, $zero, __wm_udiv64_sub");
      emit("nop");
      emit("bne $t3, $a3, __wm_udiv64_next");
      emit("nop");
      emit("sltu $t7, $t2, $a2");
      emit("bne $t7, $zero, __wm_udiv64_next");
      emit("nop");
      emitter.emit("__wm_udiv64_sub:");
      emit("sltu $t7, $t2, $a2");
      emit("subu $t2, $t2, $a2");
      emit("subu $t3, $t3, $a3");
      emit("subu $t3, $t3, $t7");
      emit("ori $t0, $t0, 1");
      emitter.emit("__wm_udiv64_next:");
      emit("addiu $t4, $t4, -1");
      emit("bne $t4, $zero, __wm_udiv64_loop");
      emit("nop");
      emit("move $v0, $t0");
      emit("move $v1, $t1");
      emit("move $a0, $t2");
      emit("move $a1, $t3");
      for (let i = 0; i < 8; i += 1) emit(`lw $t${i}, ${i * 4}($sp)`);
      emit("addiu $sp, $sp, 32");
      emit("jr $ra");
      emit("nop");

      // Signed 64-bit division/remainder (truncation toward zero).
      emitter.emit("__webmars_sdivmod64:");
      emit("or $t8, $a2, $a3");
      emit("bne $t8, $zero, __wm_sdiv64_nz");
      emit("nop");
      emit("break 7");
      emitter.emit("__wm_sdiv64_nz:");
      // Trap LLONG_MIN / -1 overflow (consistent with 32-bit break 6).
      emit("li $t8, -1");
      emit("bne $a2, $t8, __wm_sdiv64_ok");
      emit("nop");
      emit("bne $a3, $t8, __wm_sdiv64_ok");
      emit("nop");
      emit("bne $a0, $zero, __wm_sdiv64_ok");
      emit("nop");
      emit("li $t8, -2147483648");
      emit("bne $a1, $t8, __wm_sdiv64_ok");
      emit("nop");
      emit("break 6");
      emitter.emit("__wm_sdiv64_ok:");
      emit("addiu $sp, $sp, -16");
      emit("sw $ra, 0($sp)");
      emit("xor $t8, $a1, $a3");
      emit("srl $t8, $t8, 31"); // neg_q
      emit("sw $t8, 4($sp)");
      emit("srl $t9, $a1, 31"); // neg_r
      emit("sw $t9, 8($sp)");
      emit("bgez $a1, __wm_sdiv64_dpos");
      emit("nop");
      emit("sltu $t8, $zero, $a0");
      emit("subu $a0, $zero, $a0");
      emit("subu $a1, $zero, $a1");
      emit("subu $a1, $a1, $t8");
      emitter.emit("__wm_sdiv64_dpos:");
      emit("bgez $a3, __wm_sdiv64_call");
      emit("nop");
      emit("sltu $t8, $zero, $a2");
      emit("subu $a2, $zero, $a2");
      emit("subu $a3, $zero, $a3");
      emit("subu $a3, $a3, $t8");
      emitter.emit("__wm_sdiv64_call:");
      emit("jal __webmars_udivmod64");
      emit("nop");
      emit("lw $t8, 4($sp)");
      emit("beq $t8, $zero, __wm_sdiv64_r");
      emit("nop");
      emit("sltu $t8, $zero, $v0");
      emit("subu $v0, $zero, $v0");
      emit("subu $v1, $zero, $v1");
      emit("subu $v1, $v1, $t8");
      emitter.emit("__wm_sdiv64_r:");
      emit("lw $t9, 8($sp)");
      emit("beq $t9, $zero, __wm_sdiv64_done");
      emit("nop");
      emit("sltu $t9, $zero, $a0");
      emit("subu $a0, $zero, $a0");
      emit("subu $a1, $zero, $a1");
      emit("subu $a1, $a1, $t9");
      emitter.emit("__wm_sdiv64_done:");
      emit("lw $ra, 0($sp)");
      emit("addiu $sp, $sp, 16");
      emit("jr $ra");
      emit("nop");
    }

    function emitFunction(fn, emitter, alignEntryStack, options = {}) {
      if (!fn || typeof fn !== "object" || !fn._bind) return;
      const isObjectUnit = options.objectUnit === true;
      const sectionAttr = getAttr(fn, "section");
      const weakAttr = getAttr(fn, "weak");
      const isNaked = Boolean(getAttr(fn, "naked"));
      if (sectionAttr?.args?.[0]) emitSectionSwitch(sectionAttr.args[0], emitter, isObjectUnit);
      if (fn.storageClass !== "static") {
        emitter.emit(weakAttr ? `  # .weak ${fn.name}` : `  .globl ${fn.name}`);
      }
      const bind = fn._bind;
      const localBytes = (bind.localSlotCount || 0) * 4;
      const tempWords = Math.max(1, bind.maxTempWords || 0);
      const tempBytes = tempWords * 4;
      const savedFpOffset = localBytes + tempBytes;
      const savedRaOffset = savedFpOffset + 4;
      const frameBytes = frameSizeBytes(bind);
      const returnLabel = `__ret_${String(fn.name || "fn").replace(/[^A-Za-z0-9_]/g, "_")}`;

      const context = {
        emitter,
        fn,
        bind,
        frameBytes,
        tempBaseOffset: localBytes,
        tempWords,
        tempDepth: 0,
        usedRegs: new Set(),
        loopStack: [],
        vlaSaveSlots: [],
        returnLabel,
        contractResultSlot: Number.isFinite(bind.contractResultSlot) ? (bind.contractResultSlot | 0) : null,
        structTable: fn._structTable || null,
        typedefTable: fn._typedefTable || null
      };

      emitter.emit(`${fn.name}:`);
      if (isNaked) {
        emitStatement(fn.body, context);
        if (sectionAttr?.args?.[0]) emitter.emit(".text");
        emitter.emit("");
        return;
      }
      if (alignEntryStack) {
        // MARS can start main with a word-aligned stack. Bring it to the
        // eight-byte o32 call boundary before building any outgoing areas.
        emitter.emit("  li $t0, -8");
        emitter.emit("  and $sp, $sp, $t0");
      }
      emitAddressOffset(emitter, "$sp", "$sp", -frameBytes);
      emitter.emit(`  sw $fp, ${savedFpOffset}($sp)`);
      emitter.emit(`  sw $ra, ${savedRaOffset}($sp)`);
      emitter.emit("  move $fp, $sp");

      if (fn.isVariadic || fn.recordAbi || fn.hasWideAbi) {
        // In o32 the caller reserves homes for a0-a3 even when fewer than
        // four arguments are supplied. Stack arguments immediately follow.
        for (let i = 0; i < 4; i++) emitter.emit(`  sw $a${i}, ${frameBytes + i * 4}($fp)`);
      }
      const incomingEntries = [];
      if (fn.recordReturn) incomingEntries.push({ slot: fn.recordReturnSlot });
      (fn.params || []).forEach((param) => {
        incomingEntries.push({ slot: param.slot || 0, record: param.recordLayout, isWideScalar: param.isWideScalar === true });
        if (Number.isFinite(param.boundSlot)) incomingEntries.push({ slot: param.boundSlot | 0 });
      });

      let incomingWord = 0;
      const fullIncomingFrame = fn.isVariadic || fn.recordAbi || fn.hasWideAbi;
      incomingEntries.forEach((entry) => {
        const index = incomingWord;
        const isWideParam = Boolean(entry.isWideScalar);
        incomingWord += entry.record ? Math.ceil(entry.record.sizeBytes / 4) : (isWideParam ? 2 : 1);
        const slotOffset = (entry.slot || 0) * 4;
        if (entry.record) {
          const address = allocReg(context, fn);
          emitAddressOffset(emitter, address, "$fp", frameBytes + index * 4);
          emitStructCopy(address, "$fp", slotOffset, entry.record.sizeBytes, entry.record.alignBytes, context, fn);
          freeReg(context, address);
          return;
        }
        if (isWideParam) {
          for (let w = 0; w < 2; w += 1) {
            const wi = index + w;
            if (wi < 4) {
              emitter.emit(`  sw $a${wi}, ${slotOffset + w * 4}($fp)`);
            } else {
              const incomingOffset = frameBytes + (fullIncomingFrame ? wi : wi - 4) * 4;
              emitter.emit(`  lw $t0, ${incomingOffset}($sp)`);
              emitter.emit(`  sw $t0, ${slotOffset + w * 4}($fp)`);
            }
          }
          return;
        }
        if (index < 4) {
          emitter.emit(`  sw $a${index}, ${slotOffset}($fp)`);
          return;
        }
        const incomingOffset = frameBytes + (fullIncomingFrame ? index : index - 4) * 4;
        emitter.emit(`  lw $t0, ${incomingOffset}($sp)`);
        emitter.emit(`  sw $t0, ${slotOffset}($fp)`);
      });
      (fn.params || []).forEach((param) => {
        const saveBound = savePointerBound(param, context);
        if (saveBound) saveBound(null, null);
        if (Array.isArray(param.vlaStrideExprs) && Array.isArray(param.vlaStrideSlots)) {
          for (let i = 0; i < param.vlaStrideExprs.length; i += 1) {
            const dimExpr = param.vlaStrideExprs[i];
            if (!dimExpr) continue;
            const dimReg = emitExpression(dimExpr, context);
            const okLabel = emitter.createLabel("vla_param_ok");
            emitter.emit(`  bgtz ${dimReg}, ${okLabel}`);
            emitter.emit("  nop");
            emitAbortProgram(emitter, 5);
            emitter.emit(`${okLabel}:`);
            emitter.emit(`  sw ${dimReg}, ${(param.vlaStrideSlots[i] | 0) * 4}($fp)`);
            freeReg(context, dimReg);
          }
        }
      });

      (bind.contractOldCaptures || []).forEach((capture) => {
        if (!capture || !Number.isFinite(capture.slot)) return;
        const captureType = normalizeTypeName(capture.valueType || "");
        if (capture.record) {
          const reg = emitExpression(capture.expr, context);
          emitStructCopy(reg, "$fp", capture.slot * 4, capture.record.sizeBytes, capture.record.alignBytes, context, capture.expr);
          freeReg(context, reg);
        } else if (isDoubleType(captureType)) {
          emitFloatToCop1(capture.expr, context, "double");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${capture.slot * 4}($fp)`);
          emitter.emit("  mfc1 $t8, $f1");
          emitter.emit(`  sw $t8, ${capture.slot * 4 + 4}($fp)`);
        } else if (isFloatType(captureType)) {
          emitFloatToCop1(capture.expr, context, "float");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${capture.slot * 4}($fp)`);
        } else if (isWideInteger(captureType)) {
          const [lo, hi] = emitWideExpression(capture.expr, context);
          emitter.emit(`  sw ${lo}, ${capture.slot * 4}($fp)`);
          emitter.emit(`  sw ${hi}, ${capture.slot * 4 + 4}($fp)`);
          freeReg(context, lo);
          freeReg(context, hi);
        } else {
          const reg = emitExpression(capture.expr, context);
          emitter.emit(`  sw ${reg}, ${capture.slot * 4}($fp)`);
          freeReg(context, reg);
        }
      });

      (fn.contracts?.requires || []).forEach((expr) => emitContractCheck(expr, context, "require_ok"));

      emitStatement(fn.body, context);

      if (bind.implicitMainZero || (fn.name !== "main" && bind.returnType === "int")) {
        emitter.emit("  move $v0, $zero");
      }
      emitter.emit(`  b ${returnLabel}`);
      emitter.emit("  nop");

      emitter.emit(`${returnLabel}:`);
      const hasWideContractReturn = isWideInteger(bind.returnType) || isDoubleType(bind.returnType);
      if (context.contractResultSlot != null) {
        emitter.emit(`  sw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
        if (hasWideContractReturn) {
          emitter.emit(`  sw $v1, ${(context.contractResultSlot | 0) * 4 + 4}($fp)`);
        }
      }
      (fn.contracts?.ensures || []).forEach((expr) => emitContractCheck(expr, context, "ensure_ok"));
      if (context.contractResultSlot != null) {
        emitter.emit(`  lw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
        if (hasWideContractReturn) {
          emitter.emit(`  lw $v1, ${(context.contractResultSlot | 0) * 4 + 4}($fp)`);
        }
      }
      if (fn.name === "main") {
        emitter.emit("  li $v0, 10");
        emitter.emit("  syscall");
      } else {
        emitter.emit("  move $sp, $fp");
        emitter.emit(`  lw $fp, ${savedFpOffset}($sp)`);
        emitter.emit(`  lw $ra, ${savedRaOffset}($sp)`);
        emitAddressOffset(emitter, "$sp", "$sp", frameBytes);
        emitter.emit("  jr $ra");
        emitter.emit("  nop");
      }
      if (sectionAttr?.args?.[0]) emitter.emit(".text");
      emitter.emit("");
    }

    function allocReg(context, nodeForError = null) {
      for (let i = 0; i < TEMP_REGS.length; i += 1) {
        const reg = TEMP_REGS[i];
        if (!context.usedRegs.has(reg)) {
          context.usedRegs.add(reg);
          return reg;
        }
      }
      throw createDiagnostic("Out of temporary registers during code generation.", nodeForError, "codegen");
    }

    function freeReg(context, reg) {
      if (!reg) return;
      context.usedRegs.delete(reg);
    }

    function acquireTempSlot(context, nodeForError = null) {
      if (context.tempDepth >= context.tempWords) {
        throw createDiagnostic("Temporary expression stack overflow in code generator.", nodeForError, "codegen");
      }
      const slot = context.tempDepth;
      context.tempDepth += 1;
      return slot;
    }

    function releaseTempSlot(context) {
      if (context.tempDepth > 0) context.tempDepth -= 1;
    }

    function tempSlotOffset(context, slot) {
      return context.tempBaseOffset + (slot * 4);
    }

    function userLabelName(context, name) {
      const functionName = String(context?.fn?.name || "fn").replace(/[^A-Za-z0-9_]/g, "_");
      return `user_${functionName}_${String(name).replace(/[^A-Za-z0-9_]/g, "_")}`;
    }

    function emitAddressOffset(emitter, dest, base, offset) {
      if (offset >= -32768 && offset <= 32767) {
        emitter.emit(`  addiu ${dest}, ${base}, ${offset}`);
      } else {
        const scratch = dest === base ? "$t9" : dest;
        emitter.emit(`  li ${scratch}, ${offset}`);
        emitter.emit(`  addu ${dest}, ${base}, ${scratch}`);
      }
    }

    function emitStructCopy(src, dest, destOffset, sizeBytes, alignment, context, node) {
      // sizeof is a multiple of the record's alignment. Cap MIPS32 load/store
      // width to 4 bytes so 8-byte aligned records copy both words of doubles/long longs.
      const step = alignment >= 4 ? 4 : alignment >= 2 ? 2 : 1;
      const part = allocReg(context, node);
      const load = step === 4 ? "lw" : step === 2 ? "lhu" : "lbu";
      const emitter = context.emitter;
      if (sizeBytes / step <= 8) {
        for (let i = 0; i < sizeBytes; i += step) {
          emitter.emit(`  ${load} ${part}, ${i}(${src})`);
          emitter.emit(`  ${storeOpcode(step)} ${part}, ${destOffset + i}(${dest})`);
        }
      } else {
        const end = allocReg(context, node);
        const loop = emitter.createLabel("record_copy");
        emitter.emit(`  move $t8, ${src}`);
        emitAddressOffset(emitter, "$t9", dest, destOffset);
        emitAddressOffset(emitter, end, src, sizeBytes);
        emitter.emit(`${loop}:`);
        emitter.emit(`  ${load} ${part}, 0($t8)`);
        emitter.emit(`  ${storeOpcode(step)} ${part}, 0($t9)`);
        emitter.emit(`  addiu $t8, $t8, ${step}`);
        emitter.emit(`  addiu $t9, $t9, ${step}`);
        emitter.emit(`  bne $t8, ${end}, ${loop}`);
        emitter.emit("  nop");
        freeReg(context, end);
      }
      freeReg(context, part);
    }

    function emitClearFrameRange(start, end, emitter) {
      let pos = start;
      while (pos < end) {
        if (pos % 4 === 0 && end - pos >= 32) {
          const alignedEnd = end - end % 4;
          const loop = emitter.createLabel("record_clear");
          emitAddressOffset(emitter, "$t8", "$fp", pos);
          emitAddressOffset(emitter, "$t9", "$fp", alignedEnd);
          emitter.emit(`${loop}:`);
          emitter.emit("  sw $zero, 0($t8)");
          emitter.emit("  addiu $t8, $t8, 4");
          emitter.emit(`  bne $t8, $t9, ${loop}`);
          emitter.emit("  nop");
          pos = alignedEnd;
        } else {
          const width = pos % 4 === 0 && pos + 4 <= end ? 4 : pos % 2 === 0 && pos + 2 <= end ? 2 : 1;
          emitter.emit(`  ${storeOpcode(width)} $zero, ${pos}($fp)`);
          pos += width;
        }
      }
    }

    function emitLocalStruct(node, context) {
      if (Array.isArray(node._overriddenStructInit) && node._overriddenStructInit.length) {
        for (const entry of node._overriddenStructInit) {
          if (entry && !entry.defaultString && entry.expression) {
            freeReg(context, emitDiscardedExpression(entry.expression, context));
          }
        }
      }
      const offset = node.slot * 4;
      const entries = node._structInit || [];
      for (const entry of entries) {
        const fieldOffset = offset + entry.offsetBytes;
        if (entry.defaultString) {
          emitStoreWordLiteralAtFrame(fieldOffset, context.emitter.internStringLiteral(""), context, node);
        } else if (isWideInteger(entry.expression?.inferredType) && entry.sizeBytes === 8) {
          const [lo, hi] = emitWideExpression(entry.expression, context);
          context.emitter.emit(`  sw ${lo}, ${fieldOffset}($fp)`);
          context.emitter.emit(`  sw ${hi}, ${fieldOffset + 4}($fp)`);
          freeReg(context, lo);
          freeReg(context, hi);
        } else if ((isDoubleType(entry.targetType) || isDoubleType(entry.expression?.inferredType)) && entry.sizeBytes === 8) {
          emitFloatToCop1(entry.expression, context, "double");
          context.emitter.emit("  mfc1 $t8, $f0");
          context.emitter.emit(`  sw $t8, ${fieldOffset}($fp)`);
          context.emitter.emit("  mfc1 $t8, $f1");
          context.emitter.emit(`  sw $t8, ${fieldOffset + 4}($fp)`);
        } else if ((isFloatType(entry.targetType) || isFloatType(entry.expression?.inferredType)) && entry.sizeBytes === 4) {
          emitFloatToCop1(entry.expression, context, "float");
          context.emitter.emit("  mfc1 $t8, $f0");
          context.emitter.emit(`  sw $t8, ${fieldOffset}($fp)`);
        } else {
          const value = emitExpression(entry.expression, context);
          if (entry.bitField) emitStoreToAddress(value, "$fp", entry.sizeBytes, context.emitter, entry.bitField, fieldOffset);
          else if (entry.copyAlignment) emitStructCopy(value, "$fp", fieldOffset, entry.sizeBytes, entry.copyAlignment, context, node);
          else context.emitter.emit(`  ${storeOpcode(entry.sizeBytes)} ${value}, ${fieldOffset}($fp)`);
          freeReg(context, value);
        }
      }
      // Clear only the gaps after explicit expressions have read their inputs.
      // Re-evaluation of a compound literal may read its previous contents.
      let cursor = 0;
      for (const entry of recordInitializerParts(entries)) {
        emitClearFrameRange(offset + cursor, offset + entry.offsetBytes, context.emitter);
        if (entry.mask && entry.mask !== 255) {
          const address = `${offset + entry.offsetBytes}($fp)`;
          context.emitter.emit(`  lbu $t8, ${address}`);
          context.emitter.emit(`  andi $t8, $t8, ${entry.mask}`);
          context.emitter.emit(`  sb $t8, ${address}`);
        }
        cursor = Math.max(cursor, entry.offsetBytes + entry.sizeBytes);
      }
      emitClearFrameRange(offset + cursor, offset + node.slotCount * 4, context.emitter);
      if (!node._structInit) {
        const resolveType = createTypeResolver(context.typedefTable);
        const strings = collectStringDefaultWordOffsets(node.valueType, context.structTable, resolveType, 1, node);
        emitStringDefaultWordsAtFrame(offset, node.slotCount, node.elementWordSize, strings, context, node);
      }
    }

    function emitStatement(node, context) {
      if (!node || typeof node !== "object") return;
      const emitter = context.emitter;
      if (node.type === "block") {
        const hasVlaSave = Number.isFinite(node._vlaSaveSlot);
        if (hasVlaSave) {
          emitter.emit(`  sw $sp, ${(node._vlaSaveSlot | 0) * 4}($fp)`);
          context.vlaSaveSlots.push(node._vlaSaveSlot | 0);
        }
        (node.statements || []).forEach((stmt) => emitStatement(stmt, context));
        if (hasVlaSave) {
          context.vlaSaveSlots.pop();
          emitter.emit(`  lw $sp, ${(node._vlaSaveSlot | 0) * 4}($fp)`);
        }
        return;
      }
      if (node.type === "empty" || node.type === "typedef_decl") {
        return;
      }
      if (node.type === "inline_asm") {
        const allocatedRegs = [];
        const operandTexts = [];
        const outputBindings = [];
        (node.outputs || []).forEach((op) => {
          const reg = allocReg(context, node);
          allocatedRegs.push(reg);
          operandTexts.push(reg);
          const isReadWrite = String(op.constraint || "").includes("+");
          if (isReadWrite && op.expression) {
            const initReg = emitExpression(op.expression, context);
            emitter.emit(`  move ${reg}, ${initReg}`);
            freeReg(context, initReg);
          }
          outputBindings.push({ reg, expression: op.expression });
        });
        (node.inputs || []).forEach((op) => {
          const constraint = String(op.constraint || "");
          if (constraint.includes("i") && op.expression?.type === "literal") {
            operandTexts.push(String(op.expression.value | 0));
          } else if (op.expression) {
            const reg = emitExpression(op.expression, context);
            allocatedRegs.push(reg);
            operandTexts.push(reg);
          } else {
            operandTexts.push("$zero");
          }
        });
        const rendered = String(node.template || "").replace(/%%|%(\d+)/g, (match, digits) => {
          if (match === "%%") return "%";
          const idx = Number.parseInt(digits, 10);
          return idx >= 0 && idx < operandTexts.length ? operandTexts[idx] : match;
        });
        {
          let buf = "";
          let quote = "";
          let escaped = false;
          let inComment = false;
          for (let i = 0; i < rendered.length; i += 1) {
            const ch = rendered[i];
            if (ch === "\n" || ch === "\r") {
              if (buf.trim()) emitter.emit(`  ${buf.trim()}`);
              buf = "";
              quote = "";
              escaped = false;
              inComment = false;
              continue;
            }
            if (!quote && ch === "#") inComment = true;
            if (!inComment && quote) {
              if (escaped) escaped = false;
              else if (ch === "\\") escaped = true;
              else if (ch === quote) quote = "";
            } else if (!inComment && (ch === "\"" || ch === "'")) {
              quote = ch;
            } else if (!inComment && !quote && ch === ";") {
              if (buf.trim()) emitter.emit(`  ${buf.trim()}`);
              buf = "";
              continue;
            }
            buf += ch;
          }
          if (buf.trim()) emitter.emit(`  ${buf.trim()}`);
        }
        outputBindings.forEach(({ reg, expression }) => {
          if (!expression) return;
          if (expression.type === "identifier" && expression.storage === "local") {
            const offset = (expression.slot | 0) * 4;
            emitStoreToAddress(reg, "$fp", expression.elementBytes || 4, emitter, null, offset);
          } else if (expression.type === "identifier" && expression.storage === "global") {
            const addrReg = allocReg(context, node);
            emitter.emit(`  la ${addrReg}, ${expression.globalLabel || expression.name}`);
            emitStoreToAddress(reg, addrReg, expression.elementBytes || 4, emitter, null, 0);
            freeReg(context, addrReg);
          } else {
            const addrReg = emitLValueAddress(expression, context);
            emitStoreToAddress(reg, addrReg, expression.elementBytes || 4, emitter, expression._bitField || null, 0);
            freeReg(context, addrReg);
          }
        });
        allocatedRegs.forEach((reg) => freeReg(context, reg));
        return;
      }
      if (node.type === "declaration" || node.type === "array_literal") {
        if (node.storageClass === "static") return;
        if (node.isVla) {
          const dimExprs = Array.isArray(node.vlaDimExprs) && node.vlaDimExprs.length
            ? node.vlaDimExprs
            : (node.colsExpr ? [node.lengthExpr, node.colsExpr] : [node.lengthExpr]);
          const dimSlots = Array.isArray(node.vlaDimSlots) && node.vlaDimSlots.length
            ? node.vlaDimSlots
            : (Number.isFinite(node.vlaColsSlot) ? [node.vlaLengthSlot, node.vlaColsSlot] : [node.vlaLengthSlot]);
          const lenReg = isWideInteger(dimExprs[0]?.inferredType)
            ? emitDiscardedExpression(dimExprs[0], context)
            : emitExpression(dimExprs[0], context);
          const okLabel = emitter.createLabel("vla_len_ok");
          emitter.emit(`  bgtz ${lenReg}, ${okLabel}`);
          emitter.emit("  nop");
          emitAbortProgram(emitter, 5);
          emitter.emit(`${okLabel}:`);
          emitter.emit(`  sw ${lenReg}, ${(dimSlots[0] | 0) * 4}($fp)`);
          for (let d = 1; d < dimExprs.length; d += 1) {
            const dimReg = isWideInteger(dimExprs[d]?.inferredType)
              ? emitDiscardedExpression(dimExprs[d], context)
              : emitExpression(dimExprs[d], context);
            const dOkLabel = emitter.createLabel(`vla_dim${d}_ok`);
            emitter.emit(`  bgtz ${dimReg}, ${dOkLabel}`);
            emitter.emit("  nop");
            emitAbortProgram(emitter, 5);
            emitter.emit(`${dOkLabel}:`);
            emitter.emit(`  sw ${dimReg}, ${(dimSlots[d] | 0) * 4}($fp)`);
            emitter.emit(`  mul ${lenReg}, ${lenReg}, ${dimReg}`);
            freeReg(context, dimReg);
          }
          const elemBytes = Math.max(1, node.vlaElementBytes | 0);
          if (elemBytes === 4) emitter.emit(`  sll ${lenReg}, ${lenReg}, 2`);
          else if (elemBytes !== 1) {
            emitter.emit(`  li $t8, ${elemBytes}`);
            emitter.emit(`  mul ${lenReg}, ${lenReg}, $t8`);
          }
          emitter.emit(`  addiu ${lenReg}, ${lenReg}, 7`);
          emitter.emit("  li $t8, -8");
          emitter.emit(`  and ${lenReg}, ${lenReg}, $t8`);
          if (Number.isFinite(node._vlaPreSaveSlot)) {
            emitter.emit(`  sw $sp, ${(node._vlaPreSaveSlot | 0) * 4}($fp)`);
          }
          emitter.emit(`  subu $sp, $sp, ${lenReg}`);
          emitter.emit(`  sw $sp, ${(node.vlaSlot | 0) * 4}($fp)`);
          freeReg(context, lenReg);
          return;
        }
        if (node.symbolKind === "struct" || node._structInit) {
          emitLocalStruct(node, context);
          return;
        }
        const offset = (node.slot || 0) * 4;
        const slotCount = Math.max(1, (node.slotCount || 1) | 0);
        const resolveTypeName = createTypeResolver(context.typedefTable);
        const declarationType = resolveTypeName(node.valueType || "int");
        if (isWideInteger(declarationType)) {
          emitClearFrameRange(offset, offset + slotCount * 4, emitter);
          const store = (expression, index) => {
            const [low, high] = emitWideExpression(expression, context);
            emitter.emit(`  sw ${low}, ${offset + index * 8}($fp)`);
            emitter.emit(`  sw ${high}, ${offset + index * 8 + 4}($fp)`);
            freeReg(context, low);
            freeReg(context, high);
          };
          if (node._overriddenInitElements?.length) {
            node._overriddenInitElements.forEach((el) => emitDiscardedExpression(el, context));
          }
          if (node._arrayInitElements) node._arrayInitElements.forEach(store);
          else if (node.initializer) store(node.initializer, 0);
          return;
        }
        if (isFloatType(declarationType)) {
          const isDbl = isDoubleType(declarationType);
          const stride = isDbl ? 8 : 4;
          emitClearFrameRange(offset, offset + slotCount * 4, emitter);
          const store = (expression, index) => {
            emitFloatToCop1(expression, context, declarationType);
            const lo = allocReg(context, node);
            emitter.emit(`  mfc1 ${lo}, $f0`);
            emitter.emit(`  sw ${lo}, ${offset + index * stride}($fp)`);
            if (isDbl) {
              emitter.emit(`  mfc1 ${lo}, $f1`);
              emitter.emit(`  sw ${lo}, ${offset + index * stride + 4}($fp)`);
            }
            freeReg(context, lo);
          };
          if (node._overriddenInitElements?.length) {
            node._overriddenInitElements.forEach((el) => emitDiscardedExpression(el, context));
          }
          if (node._arrayInitElements) node._arrayInitElements.forEach(store);
          else if (node.initializer) store(node.initializer, 0);
          return;
        }
        const elementWordSize = Math.max(1, Number(node.elementWordSize || 1) | 0);
        const count = node.declarationKind === "array" ? arrayShapeProduct(node.arrayShape) : 1;
        const stringOffsets = collectStringDefaultWordOffsets(declarationType, context.structTable, resolveTypeName, count, node);
        if (node.symbolKind === "array" || node.declarationKind === "array" || slotCount > 1) {
          emitClearFrameRange(offset, offset + slotCount * 4, emitter);
          emitStringDefaultWordsAtFrame(offset, slotCount, elementWordSize, stringOffsets, context, node);
          if (node.initializer) {
            if (node.byteArrayStorage === true && node.initializer.type === "string_literal") {
              const bytes = stringToByteList(node.initializer.value || "");
              const writeCount = Math.min(bytes.length, Math.max(1, node.arrayLength | 0));
              for (let i = 0; i < writeCount; i += 1) {
                emitStoreByteLiteralAtFrame(offset + i, bytes[i], context, node);
              }
            } else if (node.initializer.type === "array_initializer") {
              if (node._overriddenInitElements?.length) {
                node._overriddenInitElements.forEach((el) => emitDiscardedExpression(el, context));
              }
              const stride = Math.min(node.elementBytes || 4, 4);
              const store = storeOpcode(stride);
              node._arrayInitElements.forEach((element, index) => {
                const initReg = emitExpression(element, context);
                emitter.emit(`  ${store} ${initReg}, ${offset + (index * stride)}($fp)`);
                freeReg(context, initReg);
              });
            } else {
              const initReg = emitExpression(node.initializer, context);
              emitter.emit(`  sw ${initReg}, ${offset}($fp)`);
              freeReg(context, initReg);
            }
          }
        } else if (node.initializer) {
          const reg = emitExpression(node.initializer, context, savePointerBound(node, context));
          emitter.emit(`  sw ${reg}, ${offset}($fp)`);
          freeReg(context, reg);
        } else {
          emitStoreWordLiteralAtFrame(offset, defaultScalarWordForType(declarationType, emitter, context.typedefTable), context, node);
          const saveBound = savePointerBound(node, context);
          if (saveBound) saveBound(null, null);
        }
        return;
      }
      if (node.type === "expr_stmt") {
        const reg = emitDiscardedExpression(node.expression, context);
        freeReg(context, reg);
        return;
      }
      if (node.type === "assert") {
        const condReg = emitConditionValue(node.expression, context);
        const okLabel = emitter.createLabel("assert_ok");
        emitter.emit(`  bne ${condReg}, $zero, ${okLabel}`);
        emitter.emit("  nop");
        emitAbortProgram(emitter, 1);
        emitter.emit(`${okLabel}:`);
        freeReg(context, condReg);
        return;
      }
      if (node.type === "error") {
        const messageReg = emitExpression(node.expression, context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit("  li $v0, 4");
        emitter.emit("  syscall");
        emitAbortProgram(emitter, 10);
        freeReg(context, messageReg);
        return;
      }
      if (node.type === "return") {
        if (node.expression) {
          const resolvedReturnType = createTypeResolver(context.typedefTable)(context.bind.returnType);
          if (isWideInteger(resolvedReturnType)) {
            const [lo, hi] = emitWideExpression(node.expression, context);
            emitter.emit(`  move $v0, ${lo}`);
            emitter.emit(`  move $v1, ${hi}`);
            freeReg(context, lo);
            freeReg(context, hi);
          } else if (isDoubleType(resolvedReturnType)) {
            emitFloatToCop1(node.expression, context, "double");
            emitter.emit("  mfc1 $v0, $f0");
            emitter.emit("  mfc1 $v1, $f1");
          } else if (isFloatType(resolvedReturnType) && !isDoubleType(resolvedReturnType)) {
            emitFloatToCop1(node.expression, context, "float");
            emitter.emit("  mfc1 $v0, $f0");
            if (context.contractResultSlot != null) {
              emitter.emit(`  sw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
            }
          } else {
            const reg = emitExpression(node.expression, context);
            if (context.fn.recordReturn) {
              const { sizeBytes, alignBytes } = context.fn.recordReturn;
              emitter.emit(`  lw $v0, ${context.fn.recordReturnSlot * 4}($fp)`);
              emitStructCopy(reg, "$v0", 0, sizeBytes, alignBytes, context, node);
            } else {
              emitter.emit(`  move $v0, ${reg}`);
            }
            if (context.contractResultSlot != null) {
              emitter.emit(`  sw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
            }
            freeReg(context, reg);
          }
        } else {
          if (context.contractResultSlot != null) {
            emitter.emit(`  sw $zero, ${(context.contractResultSlot | 0) * 4}($fp)`);
          }
          emitter.emit("  move $v0, $zero");
        }
        emitter.emit(`  b ${context.returnLabel}`);
        emitter.emit("  nop");
        return;
      }
      if (node.type === "if") {
        const elseLabel = emitter.createLabel("if_else");
        const endLabel = emitter.createLabel("if_end");
        const condReg = emitConditionValue(node.condition, context);
        emitter.emit(`  beq ${condReg}, $zero, ${elseLabel}`);
        emitter.emit("  nop");
        freeReg(context, condReg);
        emitStatement(node.thenBranch, context);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${elseLabel}:`);
        if (node.elseBranch) emitStatement(node.elseBranch, context);
        emitter.emit(`${endLabel}:`);
        return;
      }
      if (node.type === "label") {
        emitter.emit(`${userLabelName(context, node.name)}:`);
        return;
      }
      if (node.type === "goto") {
        if (Number.isFinite(node._vlaRestoreSlot)) {
          emitter.emit(`  lw $sp, ${(node._vlaRestoreSlot | 0) * 4}($fp)`);
          emitter.emit(`  b ${userLabelName(context, node.label)}`);
          emitter.emit("  nop");
          return;
        }
        if (!context.labelVlaDepths) {
          const depths = new Map();
          const scanVlaLabels = (stmt, depth) => {
            if (!stmt || typeof stmt !== "object") return;
            if (stmt.type === "label") {
              depths.set(stmt.name, depth);
              return;
            }
            if (stmt.type === "block") {
              const hasSave = Number.isFinite(stmt._vlaSaveSlot);
              let seenVla = false;
              (stmt.statements || []).forEach((inner) => {
                if (inner && inner.isVla) seenVla = true;
                scanVlaLabels(inner, (hasSave && seenVla) ? depth + 1 : depth);
              });
              return;
            }
            if (stmt.type === "switch") {
              const nextDepth = Number.isFinite(stmt._vlaSaveSlot) ? depth + 1 : depth;
              (stmt.sections || []).forEach((sec) => (sec.statements || []).forEach((inner) => scanVlaLabels(inner, nextDepth)));
              return;
            }
            if (stmt.type === "if") {
              scanVlaLabels(stmt.thenBranch, depth);
              scanVlaLabels(stmt.elseBranch, depth);
              return;
            }
            if (stmt.type === "while" || stmt.type === "do_while" || stmt.type === "for") {
              scanVlaLabels(stmt.body, depth);
            }
          };
          scanVlaLabels(context.fn?.body, 0);
          context.labelVlaDepths = depths;
        }
        const targetDepth = context.labelVlaDepths.get(node.label);
        if (Number.isFinite(targetDepth) && context.vlaSaveSlots.length > targetDepth) {
          emitter.emit(`  lw $sp, ${context.vlaSaveSlots[targetDepth] * 4}($fp)`);
        }
        emitter.emit(`  b ${userLabelName(context, node.label)}`);
        emitter.emit("  nop");
        return;
      }
      if (node.type === "switch") {
        const endLabel = emitter.createLabel("switch_end");
        const sections = Array.isArray(node.sections) ? node.sections : [];
        const sectionLabels = sections.map((unused, index) => emitter.createLabel(`switch_section_${index}`));
        const hasVlaSave = Number.isFinite(node._vlaSaveSlot);
        if (hasVlaSave) {
          emitter.emit(`  sw $sp, ${(node._vlaSaveSlot | 0) * 4}($fp)`);
          context.vlaSaveSlots.push(node._vlaSaveSlot | 0);
        }
        if (isWideInteger(node.discriminant?.inferredType)) {
          const [lo, hi] = emitWideExpression(node.discriminant, context);
          const cmpLo = allocReg(context, node);
          const cmpHi = allocReg(context, node);
          sections.forEach((section, index) => {
            if (section.isDefault) return;
            const val = Number(section.caseValue) | 0;
            const valHi = Number.isFinite(section.caseHighWord)
              ? (section.caseHighWord | 0)
              : (section.caseUnsigned ? 0 : (val < 0 ? -1 : 0));
            const nextLabel = emitter.createLabel("switch_wide_next");
            emitter.emit(`  li ${cmpLo}, ${val}`);
            emitter.emit(`  bne ${lo}, ${cmpLo}, ${nextLabel}`);
            emitter.emit("  nop");
            emitter.emit(`  li ${cmpHi}, ${valHi}`);
            emitter.emit(`  beq ${hi}, ${cmpHi}, ${sectionLabels[index]}`);
            emitter.emit("  nop");
            emitter.emit(`${nextLabel}:`);
          });
          freeReg(context, cmpHi);
          freeReg(context, cmpLo);
          freeReg(context, hi);
          freeReg(context, lo);
        } else {
          const discriminantReg = emitExpression(node.discriminant, context);
          const compareReg = allocReg(context, node);
          sections.forEach((section, index) => {
            if (section.isDefault) return;
            emitter.emit(`  li ${compareReg}, ${Number(section.caseValue) | 0}`);
            emitter.emit(`  beq ${discriminantReg}, ${compareReg}, ${sectionLabels[index]}`);
            emitter.emit("  nop");
          });
          freeReg(context, compareReg);
          freeReg(context, discriminantReg);
        }
        const defaultIndex = sections.findIndex((section) => section.isDefault);
        emitter.emit(`  b ${defaultIndex >= 0 ? sectionLabels[defaultIndex] : endLabel}`);
        emitter.emit("  nop");
        const enclosing = context.loopStack[context.loopStack.length - 1] || null;
        context.loopStack.push({
          breakLabel: endLabel,
          continueLabel: enclosing?.continueLabel ?? null,
          vlaDepth: context.vlaSaveSlots.length,
          continueVlaDepth: enclosing?.continueVlaDepth ?? enclosing?.vlaDepth ?? null
        });
        sections.forEach((section, index) => {
          emitter.emit(`${sectionLabels[index]}:`);
          (section.statements || []).forEach((inner) => emitStatement(inner, context));
        });
        context.loopStack.pop();
        emitter.emit(`${endLabel}:`);
        if (hasVlaSave) {
          context.vlaSaveSlots.pop();
          emitter.emit(`  lw $sp, ${(node._vlaSaveSlot | 0) * 4}($fp)`);
        }
        return;
      }
      if (node.type === "do_while") {
        const bodyLabel = emitter.createLabel("do_body");
        const continueLabel = emitter.createLabel("do_cond");
        const endLabel = emitter.createLabel("do_end");
        emitter.emit(`${bodyLabel}:`);
        context.loopStack.push({ breakLabel: endLabel, continueLabel, vlaDepth: context.vlaSaveSlots.length, continueVlaDepth: context.vlaSaveSlots.length });
        emitStatement(node.body, context);
        context.loopStack.pop();
        emitter.emit(`${continueLabel}:`);
        const doCondReg = emitConditionValue(node.condition, context);
        emitter.emit(`  bne ${doCondReg}, $zero, ${bodyLabel}`);
        emitter.emit("  nop");
        freeReg(context, doCondReg);
        emitter.emit(`${endLabel}:`);
        return;
      }
      if (node.type === "while") {
        const startLabel = emitter.createLabel("while_start");
        const endLabel = emitter.createLabel("while_end");
        emitter.emit(`${startLabel}:`);
        (node.invariants || []).forEach((expr) => emitContractCheck(expr, context, "loop_inv_ok"));
        const condReg = emitConditionValue(node.condition, context);
        emitter.emit(`  beq ${condReg}, $zero, ${endLabel}`);
        emitter.emit("  nop");
        freeReg(context, condReg);
        context.loopStack.push({ breakLabel: endLabel, continueLabel: startLabel, vlaDepth: context.vlaSaveSlots.length, continueVlaDepth: context.vlaSaveSlots.length });
        emitStatement(node.body, context);
        context.loopStack.pop();
        emitter.emit(`  b ${startLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${endLabel}:`);
        return;
      }
      if (node.type === "for") {
        const startLabel = emitter.createLabel("for_start");
        const updateLabel = emitter.createLabel("for_update");
        const endLabel = emitter.createLabel("for_end");
        if (node.init) {
          if (node.init.type === "declaration_list") {
            (node.init.declarations || []).forEach((declaration) => emitStatement(declaration, context));
          } else if (node.init.type === "declaration") {
            emitStatement(node.init, context);
          } else {
            const initReg = emitDiscardedExpression(node.init, context);
            freeReg(context, initReg);
          }
        }
        emitter.emit(`${startLabel}:`);
        (node.invariants || []).forEach((expr) => emitContractCheck(expr, context, "loop_inv_ok"));
        if (node.condition) {
          const condReg = emitConditionValue(node.condition, context);
          emitter.emit(`  beq ${condReg}, $zero, ${endLabel}`);
          emitter.emit("  nop");
          freeReg(context, condReg);
        }
        context.loopStack.push({ breakLabel: endLabel, continueLabel: updateLabel, vlaDepth: context.vlaSaveSlots.length, continueVlaDepth: context.vlaSaveSlots.length });
        emitStatement(node.body, context);
        context.loopStack.pop();
        emitter.emit(`${updateLabel}:`);
        if (node.update) {
          const updateReg = emitDiscardedExpression(node.update, context);
          freeReg(context, updateReg);
        }
        emitter.emit(`  b ${startLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${endLabel}:`);
        return;
      }
      if (node.type === "break") {
        const loop = context.loopStack[context.loopStack.length - 1];
        if (!loop || !loop.breakLabel) throw createDiagnostic("'break' used outside loop.", node, "codegen");
        if (Number.isFinite(loop.vlaDepth) && context.vlaSaveSlots.length > loop.vlaDepth) {
          emitter.emit(`  lw $sp, ${context.vlaSaveSlots[loop.vlaDepth] * 4}($fp)`);
        }
        emitter.emit(`  b ${loop.breakLabel}`);
        emitter.emit("  nop");
        return;
      }
      if (node.type === "continue") {
        const loop = context.loopStack[context.loopStack.length - 1];
        if (!loop || !loop.continueLabel) throw createDiagnostic("'continue' used outside loop.", node, "codegen");
        const contDepth = Number.isFinite(loop.continueVlaDepth) ? loop.continueVlaDepth : loop.vlaDepth;
        if (Number.isFinite(contDepth) && context.vlaSaveSlots.length > contDepth) {
          emitter.emit(`  lw $sp, ${context.vlaSaveSlots[contDepth] * 4}($fp)`);
        }
        emitter.emit(`  b ${loop.continueLabel}`);
        emitter.emit("  nop");
        return;
      }
    }

    function emitAbortProgram(emitter, breakCode = 1) {
      emitter.emit(`  break ${Math.max(0, Math.min(0xfffff, Number(breakCode) | 0))}`);
    }

    function emitAbortIfNull(pointerReg, context, node, labelPrefix = "ptr_ok") {
      const emitter = context.emitter;
      const okLabel = emitter.createLabel(labelPrefix);
      emitter.emit(`  bne ${pointerReg}, $zero, ${okLabel}`);
      emitter.emit("  nop");
      emitAbortProgram(emitter, 3);
      emitter.emit(`${okLabel}:`);
    }

    function emitAbortIfNegative(valueReg, context, node, labelPrefix = "nonneg_ok", breakCode = 4) {
      const emitter = context.emitter;
      const checkReg = allocReg(context, node);
      const okLabel = emitter.createLabel(labelPrefix);
      emitter.emit(`  slt ${checkReg}, ${valueReg}, $zero`);
      emitter.emit(`  beq ${checkReg}, $zero, ${okLabel}`);
      emitter.emit("  nop");
      emitAbortProgram(emitter, breakCode);
      emitter.emit(`${okLabel}:`);
      freeReg(context, checkReg);
    }

    function emitZeroFill(addressReg, sizeBytesReg, context, node, labelPrefix = "memclr") {
      const emitter = context.emitter;
      const cursorReg = allocReg(context, node);
      const remainingReg = allocReg(context, node);
      const loopLabel = emitter.createLabel(`${labelPrefix}_loop`);
      const endLabel = emitter.createLabel(`${labelPrefix}_end`);
      emitter.emit(`  move ${cursorReg}, ${addressReg}`);
      emitter.emit(`  move ${remainingReg}, ${sizeBytesReg}`);
      emitter.emit(`${loopLabel}:`);
      emitter.emit(`  beq ${remainingReg}, $zero, ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  sb $zero, 0(${cursorReg})`);
      emitter.emit(`  addiu ${cursorReg}, ${cursorReg}, 1`);
      emitter.emit(`  addiu ${remainingReg}, ${remainingReg}, -1`);
      emitter.emit(`  b ${loopLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${endLabel}:`);
      freeReg(context, remainingReg);
      freeReg(context, cursorReg);
    }

    function emitLoadFromAddress(targetReg, addressReg, object, emitter, offset = 0) {
      let opcode = "lw";
      if (object.memoryAccessBytes === 1) opcode = object.inferredType === "signed char" ? "lb" : "lbu";
      if (object.memoryAccessBytes === 2) opcode = object.inferredType === "unsigned short" ? "lhu" : "lh";
      emitter.emit(`  ${opcode} ${targetReg}, ${offset}(${addressReg})`);
      if (object.bitField) {
        const { width, shift, signed } = object.bitField;
        const left = 32 - width - shift;
        if (left) emitter.emit(`  sll ${targetReg}, ${targetReg}, ${left}`);
        if (width < 32) emitter.emit(`  ${signed ? "sra" : "srl"} ${targetReg}, ${targetReg}, ${32 - width}`);
      }
    }

    function storeOpcode(accessBytes) {
      if (accessBytes === 1) return "sb";
      if (accessBytes === 2) return "sh";
      return "sw";
    }

    function emitStoreToAddress(sourceReg, addressReg, accessBytes, emitter, bitField, offset = 0) {
      const address = `${offset}(${addressReg})`;
      if (bitField && bitField.width < 32) {
        const { width, shift, signed } = bitField;
        const mask = (2 ** width - 1) << shift;
        emitter.emit(`  ${accessBytes === 1 ? "lbu" : "lw"} $t8, ${address}`);
        emitter.emit(`  li $t9, ${~mask}`);
        emitter.emit("  and $t8, $t8, $t9");
        emitter.emit(`  sll ${sourceReg}, ${sourceReg}, ${32 - width}`);
        emitter.emit(`  srl $t9, ${sourceReg}, ${32 - width - shift}`);
        emitter.emit("  or $t8, $t8, $t9");
        emitter.emit(`  ${storeOpcode(accessBytes)} $t8, ${address}`);
        emitter.emit(`  ${signed ? "sra" : "srl"} ${sourceReg}, ${sourceReg}, ${32 - width}`);
        return;
      }
      emitter.emit(`  ${storeOpcode(accessBytes)} ${sourceReg}, ${address}`);
    }

    function emitBoxVoidPointer(sourceReg, tagId, context, node) {
      const emitter = context.emitter;
      const resultReg = allocReg(context, node);
      const zeroLabel = emitter.createLabel("void_box_zero");
      const endLabel = emitter.createLabel("void_box_end");
      const baseReg = allocReg(context, node);
      const tagReg = allocReg(context, node);
      emitter.emit(`  beq ${sourceReg}, $zero, ${zeroLabel}`);
      emitter.emit("  nop");
      emitter.emit("  li $a0, 12");
      emitter.emit("  li $v0, 9");
      emitter.emit("  syscall");
      emitter.emit(`  move ${baseReg}, $v0`);
      emitter.emit(`  li ${tagReg}, ${VOID_PTR_TAG_MAGIC | 0}`);
      emitter.emit(`  sw ${tagReg}, 0(${baseReg})`);
      emitter.emit(`  li ${tagReg}, ${tagId | 0}`);
      emitter.emit(`  sw ${tagReg}, 4(${baseReg})`);
      emitter.emit(`  sw ${sourceReg}, 8(${baseReg})`);
      emitter.emit(`  move ${resultReg}, ${baseReg}`);
      emitter.emit(`  b ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${zeroLabel}:`);
      emitter.emit(`  move ${resultReg}, $zero`);
      emitter.emit(`${endLabel}:`);
      freeReg(context, tagReg);
      freeReg(context, baseReg);
      freeReg(context, sourceReg);
      return resultReg;
    }

    function emitUnboxVoidPointer(sourceReg, tagId, context, node) {
      const emitter = context.emitter;
      const resultReg = allocReg(context, node);
      const zeroLabel = emitter.createLabel("void_unbox_zero");
      const rawLabel = emitter.createLabel("void_unbox_raw");
      const okLabel = emitter.createLabel("void_unbox_ok");
      const endLabel = emitter.createLabel("void_unbox_end");
      const magicReg = allocReg(context, node);
      const tagReg = allocReg(context, node);
      emitter.emit(`  beq ${sourceReg}, $zero, ${zeroLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  lw ${magicReg}, 0(${sourceReg})`);
      emitter.emit(`  li ${tagReg}, ${VOID_PTR_TAG_MAGIC | 0}`);
      emitter.emit(`  bne ${magicReg}, ${tagReg}, ${rawLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  lw ${tagReg}, 4(${sourceReg})`);
      emitter.emit(`  li ${magicReg}, ${tagId | 0}`);
      emitter.emit(`  beq ${tagReg}, ${magicReg}, ${okLabel}`);
      emitter.emit("  nop");
      emitAbortProgram(emitter, 9);
      emitter.emit(`${okLabel}:`);
      emitter.emit(`  lw ${resultReg}, 8(${sourceReg})`);
      emitter.emit(`  b ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${rawLabel}:`);
      emitter.emit(`  move ${resultReg}, ${sourceReg}`);
      emitter.emit(`  b ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${zeroLabel}:`);
      emitter.emit(`  move ${resultReg}, $zero`);
      emitter.emit(`${endLabel}:`);
      freeReg(context, tagReg);
      freeReg(context, magicReg);
      freeReg(context, sourceReg);
      return resultReg;
    }

    function emitHasTagVoidPointer(sourceReg, tagId, context, node) {
      const emitter = context.emitter;
      const resultReg = allocReg(context, node);
      const zeroLabel = emitter.createLabel("void_hastag_zero");
      const falseLabel = emitter.createLabel("void_hastag_false");
      const endLabel = emitter.createLabel("void_hastag_end");
      const magicReg = allocReg(context, node);
      const tagReg = allocReg(context, node);
      emitter.emit(`  beq ${sourceReg}, $zero, ${zeroLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  lw ${magicReg}, 0(${sourceReg})`);
      emitter.emit(`  li ${tagReg}, ${VOID_PTR_TAG_MAGIC | 0}`);
      emitter.emit(`  bne ${magicReg}, ${tagReg}, ${falseLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  lw ${tagReg}, 4(${sourceReg})`);
      emitter.emit(`  li ${magicReg}, ${tagId | 0}`);
      emitter.emit(`  xor ${resultReg}, ${tagReg}, ${magicReg}`);
      emitter.emit(`  sltiu ${resultReg}, ${resultReg}, 1`);
      emitter.emit(`  b ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${zeroLabel}:`);
      emitter.emit(`  li ${resultReg}, 1`);
      emitter.emit(`  b ${endLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${falseLabel}:`);
      emitter.emit(`  move ${resultReg}, $zero`);
      emitter.emit(`${endLabel}:`);
      freeReg(context, tagReg);
      freeReg(context, magicReg);
      freeReg(context, sourceReg);
      return resultReg;
    }

    function emitContractCheck(expression, context, labelPrefix = "contract_ok") {
      const emitter = context.emitter;
      const condReg = emitConditionValue(expression, context);
      const okLabel = emitter.createLabel(labelPrefix);
      emitter.emit(`  bne ${condReg}, $zero, ${okLabel}`);
      emitter.emit("  nop");
      emitAbortProgram(emitter, 2);
      emitter.emit(`${okLabel}:`);
      freeReg(context, condReg);
    }

    function emitLoadPointerBound(bound, addressReg, targetReg, emitter) {
      if (Number.isFinite(bound?.length)) emitter.emit(`  li ${targetReg}, ${bound.length}`);
      else if (Number.isFinite(bound?.slot)) emitter.emit(`  lw ${targetReg}, ${bound.slot * 4}($fp)`);
      else if (bound?.label) emitter.emit(`  lw ${targetReg}, ${bound.label}`);
      else if (bound?.header) emitter.emit(`  lw ${targetReg}, -4(${addressReg})`);
      else emitter.emit(`  li ${targetReg}, -1`);
    }

    function savePointerBound(target, context) {
      const destination = pointerBound(target);
      if (!destination?.optional) return null;
      return (addressReg, source) => {
        const emitter = context.emitter;
        const bound = pointerBound(source);
        const reg = allocReg(context, target);
        if (bound?.header) {
          const done = emitter.createLabel("ptr_bound_saved");
          emitter.emit(`  li ${reg}, -1`);
          emitter.emit(`  beq ${addressReg}, $zero, ${done}`);
          emitter.emit("  nop");
          emitLoadPointerBound(bound, addressReg, reg, emitter);
          emitter.emit(`${done}:`);
        } else {
          emitLoadPointerBound(bound, addressReg, reg, emitter);
        }
        if (destination.label) emitter.emit(`  sw ${reg}, ${destination.label}`);
        else emitter.emit(`  sw ${reg}, ${destination.slot * 4}($fp)`);
        freeReg(context, reg);
      };
    }

    function emitIndexAddress(node, context) {
      const emitter = context.emitter;
      if (!node || node.type !== "index") {
        throw createDiagnostic("Internal compiler error: expected index node.", node, "codegen");
      }
      let addressReg = null;
      if (node.target?.type === "index") {
        const targetIsPointerValue = isPointerTypeName(node.target.inferredType || "int")
          && node.target.symbolKind !== "array_ref"
          && node.target.asArrayReference !== true;
        if (targetIsPointerValue || node.baseStorage === "computed_pointer") {
          addressReg = emitExpression(node.target, context);
          emitAbortIfNull(addressReg, context, node, "idx_ptr_ok");
        } else {
          addressReg = emitIndexAddress(node.target, context);
        }
      } else if (node.target?.type === "identifier") {
        const isGlobalBase = node.baseStorage === "global";
        const isGlobalPointerBase = node.baseStorage === "global_pointer";
        const isPointerBase = node.baseStorage === "pointer_slot";
        const baseSlot = Number.isFinite(node.baseSlot)
          ? (node.baseSlot | 0)
          : (Number.isFinite(node.target.slot) ? (node.target.slot | 0) : null);
        if (!isGlobalBase && !isGlobalPointerBase && baseSlot == null) {
          throw createDiagnostic(translateText("Unknown array base slot for '{name}'.", { name: node.target.name }), node, "codegen");
        }
        addressReg = allocReg(context, node);
        if (isGlobalPointerBase) {
          if (!node.baseLabel) throw createDiagnostic("Missing global pointer label.", node, "codegen");
          emitter.emit(`  la ${addressReg}, ${node.baseLabel}`);
          emitter.emit(`  lw ${addressReg}, 0(${addressReg})`);
          emitAbortIfNull(addressReg, context, node, "idx_ptr_ok");
        } else if (isGlobalBase) {
          if (!node.baseLabel) throw createDiagnostic("Missing global array label.", node, "codegen");
          emitter.emit(`  la ${addressReg}, ${node.baseLabel}`);
        } else if (isPointerBase) {
          emitter.emit(`  lw ${addressReg}, ${baseSlot * 4}($fp)`);
          emitAbortIfNull(addressReg, context, node, "idx_ptr_ok");
        } else {
          emitAddressOffset(emitter, addressReg, "$fp", baseSlot * 4);
        }
      } else if (node.target?.type === "array_literal") {
        addressReg = emitLValueAddress(node.target, context);
      } else if (node.target?.type === "member" && node.target.asArrayReference) {
        addressReg = emitMemberAddress(node.target, context);
      } else if (node.target?.type === "unary" && node.target.asArrayReference) {
        addressReg = emitExpression(node.target, context);
      } else if (node.baseStorage === "computed_pointer") {
        addressReg = emitExpression(node.target, context);
        emitAbortIfNull(addressReg, context, node, "idx_ptr_ok");
      } else {
        throw createDiagnostic("Array index target must be an addressable array or pointer expression.", node.target || node, "codegen");
      }

      const bound = node.pointerIndex ? pointerBound(node.target) : null;
      let savedBoundReg = bound?.optional ? allocReg(context, node) : null;
      if (savedBoundReg) emitLoadPointerBound(bound, addressReg, savedBoundReg, emitter);
      const spillBase = containsRoutineCall(node.index);
      const spillSlot = spillBase ? acquireTempSlot(context, node) : null;
      const spillBoundSlot = spillBase && savedBoundReg ? acquireTempSlot(context, node) : null;
      if (spillBase) {
        emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, spillSlot)}($fp)`);
        freeReg(context, addressReg);
        if (spillBoundSlot !== null) {
          emitter.emit(`  sw ${savedBoundReg}, ${tempSlotOffset(context, spillBoundSlot)}($fp)`);
          freeReg(context, savedBoundReg);
        }
      }
      const indexReg = isWideInteger(node.index?.inferredType)
        ? emitDiscardedExpression(node.index, context)
        : emitExpression(node.index, context);
      if (spillBase) {
        addressReg = allocReg(context, node);
        emitter.emit(`  lw ${addressReg}, ${tempSlotOffset(context, spillSlot)}($fp)`);
        if (spillBoundSlot !== null) {
          savedBoundReg = allocReg(context, node);
          emitter.emit(`  lw ${savedBoundReg}, ${tempSlotOffset(context, spillBoundSlot)}($fp)`);
          releaseTempSlot(context);
        }
        releaseTempSlot(context);
      }
      const staticBound = bound?.length ?? node.boundLength;
      const boundSlot = bound?.slot ?? node.boundSlot;
      const hasStaticBound = Number.isFinite(staticBound);
      const hasDynamicBound = Number.isFinite(boundSlot) || bound?.label;
      const canLoadBoundFromHeader = bound?.header || (node.canLoadBoundFromHeader === true
        && (node.baseStorage === "pointer_slot"
          || node.baseStorage === "global_pointer"
          || node.baseStorage === "computed_pointer"));
      if (hasStaticBound || hasDynamicBound || canLoadBoundFromHeader) {
        const boundReg = savedBoundReg || allocReg(context, node);
        const checkReg = allocReg(context, node);
        const okLabel = emitter.createLabel("idx_ok");
        const upperOkLabel = bound?.optional ? emitter.createLabel("idx_upper_ok") : null;
        if (bound?.optional) {
          emitter.emit(`  bltz ${boundReg}, ${upperOkLabel}`);
          emitter.emit("  nop");
        }
        // Lower bound: index >= 0
        emitter.emit(`  slt ${checkReg}, ${indexReg}, $zero`);
        emitter.emit(`  beq ${checkReg}, $zero, ${okLabel}`);
        emitter.emit("  nop");
        emitAbortProgram(emitter, 5);
        emitter.emit(`${okLabel}:`);
        const checkedLabel = upperOkLabel || emitter.createLabel("idx_upper_ok");
        if (hasStaticBound) {
          emitter.emit(`  li ${boundReg}, ${staticBound | 0}`);
        } else if (hasDynamicBound) {
          if (!bound?.optional) emitLoadPointerBound({ slot: boundSlot, label: bound?.label }, addressReg, boundReg, emitter);
        } else {
          emitter.emit(`  lw ${boundReg}, -4(${addressReg})`);
        }
        emitter.emit(`  slt ${checkReg}, ${indexReg}, ${boundReg}`);
        emitter.emit(`  bne ${checkReg}, $zero, ${checkedLabel}`);
        emitter.emit("  nop");
        emitAbortProgram(emitter, 5);
        emitter.emit(`${checkedLabel}:`);
        freeReg(context, checkReg);
        freeReg(context, boundReg);
      }
      if (Array.isArray(node.vlaStrideSlots) && node.vlaStrideSlots.length > 0) {
        for (const dimSlot of node.vlaStrideSlots) {
          emitter.emit(`  lw $t8, ${(dimSlot | 0) * 4}($fp)`);
          emitter.emit(`  mul ${indexReg}, ${indexReg}, $t8`);
        }
        const elemBytes = Math.max(1, node.vlaElementBytes | 0);
        if (elemBytes === 4) emitter.emit(`  sll ${indexReg}, ${indexReg}, 2`);
        else if (elemBytes !== 1) {
          emitter.emit(`  li $t8, ${elemBytes}`);
          emitter.emit(`  mul ${indexReg}, ${indexReg}, $t8`);
        }
        emitter.emit(`  addu ${addressReg}, ${addressReg}, ${indexReg}`);
      } else {
        const strideBytes = Number.isFinite(node.indexStrideBytes) && node.indexStrideBytes > 0
          ? (node.indexStrideBytes | 0)
          : 4;
        if (strideBytes === 1) {
          // Byte-addressed char* in C1/native.
        } else if (strideBytes === 4) {
          emitter.emit(`  sll ${indexReg}, ${indexReg}, 2`);
        } else {
          const strideReg = allocReg(context, node);
          emitter.emit(`  li ${strideReg}, ${strideBytes | 0}`);
          emitter.emit(`  mul ${indexReg}, ${indexReg}, ${strideReg}`);
          freeReg(context, strideReg);
        }
        emitter.emit(`  addu ${addressReg}, ${addressReg}, ${indexReg}`);
      }
      freeReg(context, indexReg);
      return addressReg;
    }

    function isNullBaseMemberAddress(node) {
      let cur = node;
      while (cur && cur.type === "member" && cur.viaPointer !== true) cur = cur.target;
      if (!cur || cur.type !== "member" || cur.viaPointer !== true) return false;
      let base = cur.target;
      while (base && base.type === "cast") base = base.expression;
      return Boolean(base && ((base.type === "literal" && Number(base.value) === 0) || base.type === "null_literal"));
    }

    function emitMemberAddress(node, context, skipNullCheck = false) {
      const emitter = context.emitter;
      if (!node || node.type !== "member") {
        throw createDiagnostic("Internal compiler error: expected member node.", node, "codegen");
      }
      let baseAddressReg = null;
      if (node.viaPointer === true) {
        baseAddressReg = emitExpression(node.target, context);
        if (!skipNullCheck) {
          emitAbortIfNull(baseAddressReg, context, node, "member_ptr_ok");
        }
      } else if (node.target?.type === "identifier") {
        baseAddressReg = allocReg(context, node);
        if (node.target.storage === "global") {
          emitter.emit(`  la ${baseAddressReg}, ${node.target.globalLabel}`);
        } else {
          const offset = (node.target.slot || 0) * 4;
          emitAddressOffset(emitter, baseAddressReg, "$fp", offset);
        }
      } else if (node.target?.type === "member") {
        baseAddressReg = emitMemberAddress(node.target, context, skipNullCheck);
      } else if (node.target?.type === "index") {
        // An indexed element is an lvalue: take its address so the element index is
        // kept. Falling through to the value path used to drop it, which made every
        // 'a[i].field' alias 'a[0].field'.
        baseAddressReg = emitIndexAddress(node.target, context);
      } else if (node.target?.type === "unary" && node.target.operator === "*") {
        baseAddressReg = emitExpression(node.target.argument, context);
        emitAbortIfNull(baseAddressReg, context, node, "member_ptr_ok");
      } else {
        // Fallback: evaluate expression as address-like value.
        baseAddressReg = emitExpression(node.target, context);
      }
      if (node.fieldOffsetBytes) {
        emitAddressOffset(emitter, baseAddressReg, baseAddressReg, node.fieldOffsetBytes);
      }
      return baseAddressReg;
    }

    function emitLValueAddress(node, context, skipNullCheck = false) {
      const emitter = context.emitter;
      if (!node || typeof node !== "object") {
        throw createDiagnostic("Internal compiler error: expected lvalue node.", node, "codegen");
      }
      if (node.type === "struct_literal" || node.type === "array_literal") {
        if (node.type === "array_literal") emitStatement(node, context);
        else emitLocalStruct(node, context);
        const reg = allocReg(context, node);
        emitAddressOffset(emitter, reg, "$fp", node.slot * 4);
        return reg;
      }
      if (node.type === "scalar_literal") {
        if (isWideInteger(node.inferredType)) {
          const [lo, hi] = emitWideExpression(node.initializer, context);
          emitter.emit(`  sw ${lo}, ${(node.slot || 0) * 4}($fp)`);
          emitter.emit(`  sw ${hi}, ${(node.slot || 0) * 4 + 4}($fp)`);
          freeReg(context, lo);
          freeReg(context, hi);
        } else if (isDoubleType(node.inferredType)) {
          emitFloatToCop1(node.initializer, context, "double");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${(node.slot || 0) * 4}($fp)`);
          emitter.emit("  mfc1 $t8, $f1");
          emitter.emit(`  sw $t8, ${(node.slot || 0) * 4 + 4}($fp)`);
        } else if (isFloatType(node.inferredType)) {
          emitFloatToCop1(node.initializer, context, "float");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${(node.slot || 0) * 4}($fp)`);
        } else {
          const valReg = emitExpression(node.initializer, context);
          emitIntegerConversion(valReg, node.inferredType, emitter);
          emitter.emit(`  sw ${valReg}, ${(node.slot || 0) * 4}($fp)`);
          freeReg(context, valReg);
        }
        const reg = allocReg(context, node);
        emitAddressOffset(emitter, reg, "$fp", (node.slot || 0) * 4);
        return reg;
      }
      if (node.type === "identifier") {
        const reg = allocReg(context, node);
        if (node.storage === "global") {
          if (!node.globalLabel) throw createDiagnostic(translateText("Missing global label for '{name}'.", { name: node.name }), node, "codegen");
          emitter.emit(`  la ${reg}, ${node.globalLabel}`);
        } else {
          const offset = (node.slot || 0) * 4;
          emitAddressOffset(emitter, reg, "$fp", offset);
        }
        return reg;
      }
      if (node.type === "index") return emitIndexAddress(node, context);
      if (node.type === "member") return emitMemberAddress(node, context, skipNullCheck);
      if (node.type === "unary" && node.operator === "*") {
        return emitExpression(node.argument, context);
      }
      throw createDiagnostic("Unsupported lvalue address expression.", node, "codegen");
    }

    function isWideInteger(type) {
      return type === "long long" || type === "unsigned long long";
    }

    // Spill complete operands before evaluating siblings. The evaluation stack
    // stays eight-byte aligned across calls and frame locals remain fp-relative.
    function pushWide(low, high, context) {
      const emitter = context.emitter;
      emitter.emit("  addiu $sp, $sp, -8");
      emitter.emit(`  sw ${low}, 0($sp)`);
      if (high) emitter.emit(`  sw ${high}, 4($sp)`);
      freeReg(context, low);
      if (high) freeReg(context, high);
    }

    function popWide(context, node, single = false) {
      const low = allocReg(context, node);
      const high = single ? null : allocReg(context, node);
      context.emitter.emit(`  lw ${low}, 0($sp)`);
      if (high) context.emitter.emit(`  lw ${high}, 4($sp)`);
      context.emitter.emit("  addiu $sp, $sp, 8");
      return [low, high];
    }

    function emitWideOperation(operator, [lo, hi], [rlo, rhi], unsigned, node, context) {
      const emitter = context.emitter;
      const emit = line => emitter.emit("  " + line);
      if (operator === "+" || operator === "-") {
        const op = operator === "+" ? "addu" : "subu";
        if (operator === "-") emit(`sltu $t8, ${lo}, ${rlo}`);
        emit(`${op} ${lo}, ${lo}, ${rlo}`);
        if (operator === "+") emit(`sltu $t8, ${lo}, ${rlo}`);
        emit(`${op} ${hi}, ${hi}, ${rhi}`);
        emit(`${op} ${hi}, ${hi}, $t8`);
      } else if (operator === "*") {
        emit(`mul $t8, ${hi}, ${rlo}`);
        emit(`mul $t9, ${lo}, ${rhi}`);
        emit(`multu ${lo}, ${rlo}`);
        emit(`mflo ${lo}`);
        emit(`mfhi ${hi}`);
        emit(`addu ${hi}, ${hi}, $t8`);
        emit(`addu ${hi}, ${hi}, $t9`);
      } else if (["&", "|", "^"].includes(operator)) {
        const op = { "&": "and", "|": "or", "^": "xor" }[operator];
        emit(`${op} ${lo}, ${lo}, ${rlo}`);
        emit(`${op} ${hi}, ${hi}, ${rhi}`);
      } else if (operator === "<<" || operator === ">>") {
        const left = operator === "<<";
        const rightShift = unsigned ? "srlv" : "srav";
        const valid = emitter.createLabel("wide_shift_valid");
        const small = emitter.createLabel("wide_shift_small");
        const done = emitter.createLabel("wide_shift_end");
        emit(`sltiu $t8, ${rlo}, 64`);
        emit(`sltiu $t9, ${rhi}, 1`);
        emit("and $t8, $t8, $t9");
        emit(`bne $t8, $zero, ${valid}`);
        emit("nop");
        emitAbortProgram(emitter, 11);
        emitter.emit(valid + ":");
        emit(`beq ${rlo}, $zero, ${done}`);
        emit("nop");
        emit(`sltiu $t8, ${rlo}, 32`);
        emit(`bne $t8, $zero, ${small}`);
        emit("nop");
        emit(left ? `sllv ${hi}, ${lo}, ${rlo}` : `${rightShift} ${lo}, ${hi}, ${rlo}`);
        emit(left ? `move ${lo}, $zero` : unsigned ? `move ${hi}, $zero` : `sra ${hi}, ${hi}, 31`);
        emit(`b ${done}`);
        emit("nop");
        emitter.emit(small + ":");
        emit(`subu $t8, $zero, ${rlo}`);
        emit(left ? `srlv $t9, ${lo}, $t8` : `sllv $t9, ${hi}, $t8`);
        emit(left ? `sllv ${hi}, ${hi}, ${rlo}` : `srlv ${lo}, ${lo}, ${rlo}`);
        emit(left ? `or ${hi}, ${hi}, $t9` : `or ${lo}, ${lo}, $t9`);
        emit(left ? `sllv ${lo}, ${lo}, ${rlo}` : `${rightShift} ${hi}, ${hi}, ${rlo}`);
        emitter.emit(done + ":");
      } else if (operator === "==" || operator === "!=") {
        emit(`xor ${lo}, ${lo}, ${rlo}`);
        emit(`xor ${hi}, ${hi}, ${rhi}`);
        emit(`or ${lo}, ${lo}, ${hi}`);
        emit(operator === "==" ? `sltiu ${lo}, ${lo}, 1` : `sltu ${lo}, $zero, ${lo}`);
      } else if (["<", ">", "<=", ">="].includes(operator)) {
        const reversed = operator === ">" || operator === "<=";
        const cmp = unsigned ? "sltu" : "slt";
        emit(`${cmp} $t8, ${reversed ? rhi : hi}, ${reversed ? hi : rhi}`);
        emit(`xor $t9, ${hi}, ${rhi}`);
        emit("sltiu $t9, $t9, 1");
        emit(`sltu ${lo}, ${reversed ? rlo : lo}, ${reversed ? lo : rlo}`);
        emit(`and ${lo}, ${lo}, $t9`);
        emit(`or ${lo}, ${lo}, $t8`);
        if (operator.endsWith("=")) emit(`xori ${lo}, ${lo}, 1`);
      } else if (operator === "/" || operator === "%") {
        emitter.needsDivMod64 = true;
        emit(`move $a0, ${lo}`);
        emit(`move $a1, ${hi}`);
        emit(`move $a2, ${rlo}`);
        emit(`move $a3, ${rhi}`);
        emit(`jal ${unsigned ? "__webmars_udivmod64" : "__webmars_sdivmod64"}`);
        emit("nop");
        emit(`move ${lo}, ${operator === "/" ? "$v0" : "$a0"}`);
        emit(`move ${hi}, ${operator === "/" ? "$v1" : "$a1"}`);
      } else {
        throw createDiagnostic(`64-bit integer operator '${operator}' is not supported yet.`, node, "codegen");
      }
      freeReg(context, rlo);
      freeReg(context, rhi);
      return [lo, hi];
    }

    function emitWideBinary(node, context) {
      pushWide(...emitWideExpression(node.left, context), context);
      const right = emitWideExpression(node.right, context);
      return emitWideOperation(node.operator, popWide(context, node), right, node.unsignedOperation, node, context);
    }

    function emitCop1DoubleToWide(node, context) {
      const emitter = context.emitter;
      const lo = allocReg(context, node);
      const hi = allocReg(context, node);
      const bigLabel = emitter.createLabel("dbl2ll_big");
      const doneLabel = emitter.createLabel("dbl2ll_done");
      const posLabel = emitter.createLabel("dbl2ll_pos");
      emitter.emit("  li $t8, 0x41e00000"); // 2^31 high word
      emitter.emit("  mtc1 $zero, $f2");
      emitter.emit("  mtc1 $t8, $f3");
      emitter.emit("  abs.d $f4, $f0");
      emitter.emit("  c.lt.d $f4, $f2");
      emitter.emit(`  bc1f ${bigLabel}`);
      emitter.emit("  nop");
      emitter.emit("  trunc.w.d $f0, $f0");
      emitter.emit(`  mfc1 ${lo}, $f0`);
      emitter.emit(`  sra ${hi}, ${lo}, 31`);
      emitter.emit(`  b ${doneLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${bigLabel}:`);
      emitter.emit(`  mfc1 ${lo}, $f0`);
      emitter.emit(`  mfc1 ${hi}, $f1`);
      emitter.emit(`  srl $t9, ${hi}, 31`);
      emitter.emit(`  srl $t8, ${hi}, 20`);
      emitter.emit("  andi $t8, $t8, 0x7ff");
      emitter.emit("  addiu $t8, $t8, -1075");
      emitter.emit(`  andi ${hi}, ${hi}, 0x000fffff`);
      emitter.emit(`  ori ${hi}, ${hi}, 0x00100000`);
      const shiftLeftLabel = emitter.createLabel("dbl2ll_shl");
      const shiftDoneLabel = emitter.createLabel("dbl2ll_shd");
      emitter.emit(`  bgez $t8, ${shiftLeftLabel}`);
      emitter.emit("  nop");
      emitter.emit("  subu $t8, $zero, $t8");
      emitter.emit(`  srlv ${lo}, ${lo}, $t8`);
      emitter.emit("  li $t8, 32");
      emitter.emit("  addiu $sp, $sp, -8");
      emitter.emit("  sw $t9, 0($sp)");
      emitter.emit("  mfc1 $t9, $f1");
      emitter.emit("  srl $t9, $t9, 20");
      emitter.emit("  andi $t9, $t9, 0x7ff");
      emitter.emit("  addiu $t9, $t9, -1075");
      emitter.emit("  subu $t9, $zero, $t9");
      emitter.emit("  subu $t8, $t8, $t9");
      emitter.emit(`  sllv $t8, ${hi}, $t8`);
      emitter.emit(`  or ${lo}, ${lo}, $t8`);
      emitter.emit(`  srlv ${hi}, ${hi}, $t9`);
      emitter.emit("  lw $t9, 0($sp)");
      emitter.emit("  addiu $sp, $sp, 8");
      emitter.emit(`  b ${shiftDoneLabel}`);
      emitter.emit("  nop");
      emitter.emit(`${shiftLeftLabel}:`);
      const shlZeroLabel = emitter.createLabel("dbl2ll_shl0");
      emitter.emit(`  beq $t8, $zero, ${shlZeroLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  sllv ${hi}, ${hi}, $t8`);
      emitter.emit("  subu $t8, $zero, $t8");
      emitter.emit(`  srlv $t8, ${lo}, $t8`);
      emitter.emit(`  or ${hi}, ${hi}, $t8`);
      emitter.emit("  mfc1 $t8, $f1");
      emitter.emit("  srl $t8, $t8, 20");
      emitter.emit("  andi $t8, $t8, 0x7ff");
      emitter.emit("  addiu $t8, $t8, -1075");
      emitter.emit(`  sllv ${lo}, ${lo}, $t8`);
      emitter.emit(`${shlZeroLabel}:`);
      emitter.emit(`${shiftDoneLabel}:`);
      emitter.emit(`  beq $t9, $zero, ${posLabel}`);
      emitter.emit("  nop");
      emitter.emit(`  sltu $t8, $zero, ${lo}`);
      emitter.emit(`  subu ${lo}, $zero, ${lo}`);
      emitter.emit(`  subu ${hi}, $zero, ${hi}`);
      emitter.emit(`  subu ${hi}, ${hi}, $t8`);
      emitter.emit(`${posLabel}:`);
      emitter.emit(`${doneLabel}:`);
      return [lo, hi];
    }

    function emitCop1ToInt32(reg, isDbl, targetType, context, node) {
      const emitter = context.emitter;
      const emit = line => emitter.emit("  " + line);
      const suffix = isDbl ? "d" : "s";
      if (targetType === "unsigned int" || targetType === "unsigned long") {
        const belowLabel = emitter.createLabel("f2u32_lo");
        const doneLabel = emitter.createLabel("f2u32_end");
        const two31Hi = isDbl ? 0x41e00000 : 0x4f000000;
        emit(`li $t8, ${two31Hi}`);
        if (isDbl) {
          emit("mtc1 $zero, $f2");
          emit("mtc1 $t8, $f3");
        } else {
          emit("mtc1 $t8, $f2");
        }
        emit(`c.lt.${suffix} $f0, $f2`);
        emit(`bc1t ${belowLabel}`);
        emit("nop");
        emit(`sub.${suffix} $f0, $f0, $f2`);
        emit(`trunc.w.${suffix} $f0, $f0`);
        emit(`mfc1 ${reg}, $f0`);
        emit("lui $t8, 0x8000");
        emit(`addu ${reg}, ${reg}, $t8`);
        emit(`b ${doneLabel}`);
        emit("nop");
        emitter.emit(`${belowLabel}:`);
        emit(`trunc.w.${suffix} $f0, $f0`);
        emit(`mfc1 ${reg}, $f0`);
        emitter.emit(`${doneLabel}:`);
        return;
      }
      emit(`trunc.w.${suffix} $f0, $f0`);
      emit(`mfc1 ${reg}, $f0`);
      emitIntegerConversion(reg, targetType, emitter);
    }

    function emitWideExpression(node, context) {
      const emitter = context.emitter;
      if (!isWideInteger(node.inferredType)) {
        const low = emitExpression(node, context);
        const high = allocReg(context, node);
        const zeroExtend = node.inferredType?.startsWith("unsigned") || isPointerTypeName(node.inferredType)
          || isFunctionPointerTypeName(node.inferredType);
        emitter.emit(zeroExtend ? `  move ${high}, $zero` : `  sra ${high}, ${low}, 31`);
        return [low, high];
      }
      if (node.type === "literal") {
        const low = allocReg(context, node), high = allocReg(context, node);
        emitter.emit(`  li ${low}, ${node.value | 0}`);
        emitter.emit(`  li ${high}, ${node.highWord | 0}`);
        return [low, high];
      }
      if (node.type === "cast" && isFloatType(node.expression?.inferredType)) {
        emitFloatToCop1(node.expression, context, "double");
        return emitCop1DoubleToWide(node, context);
      }
      if (node.type === "cast" || node.type === "scalar_literal") return emitWideExpression(node.expression || node.initializer, context);
      if (node.type === "identifier" || node.type === "index" || node.type === "member" || (node.type === "unary" && node.operator === "*")) {
        const address = emitLValueAddress(node, context);
        if (node.type === "unary") emitAbortIfNull(address, context, node);
        const high = allocReg(context, node);
        emitter.emit(`  lw ${high}, 4(${address})`);
        emitter.emit(`  lw ${address}, 0(${address})`);
        return [address, high];
      }
      if (node.type === "unary") {
        const [lo, hi] = emitWideExpression(node.argument, context);
        if (node.operator === "~") {
          emitter.emit(`  nor ${lo}, ${lo}, $zero`);
          emitter.emit(`  nor ${hi}, ${hi}, $zero`);
        } else if (node.operator === "-") {
          emitter.emit(`  sltu $t8, $zero, ${lo}`);
          emitter.emit(`  subu ${lo}, $zero, ${lo}`);
          emitter.emit(`  subu ${hi}, $zero, ${hi}`);
          emitter.emit(`  subu ${hi}, ${hi}, $t8`);
        } else if (node.operator !== "+") throw createDiagnostic("Unsupported 64-bit unary expression.", node, "codegen");
        return [lo, hi];
      }
      if (node.type === "binary") return emitWideBinary(node, context);
      if (node.type === "ternary") {
        const otherwise = emitter.createLabel("wide_conditional_false");
        const done = emitter.createLabel("wide_conditional_end");
        const condition = emitConditionValue(node.condition, context);
        emitter.emit(`  beq ${condition}, $zero, ${otherwise}`);
        emitter.emit("  nop");
        freeReg(context, condition);
        pushWide(...emitWideExpression(node.whenTrue, context), context);
        emitter.emit(`  b ${done}`);
        emitter.emit("  nop");
        emitter.emit(otherwise + ":");
        pushWide(...emitWideExpression(node.whenFalse, context), context);
        emitter.emit(done + ":");
        return popWide(context, node);
      }
      if (node.type === "update") {
        const dest = emitLValueAddress(node.target, context);
        if (node.target.type === "unary") emitAbortIfNull(dest, context, node);
        const lo = allocReg(context, node), hi = allocReg(context, node);
        emitter.emit(`  lw ${lo}, 0(${dest})`);
        emitter.emit(`  lw ${hi}, 4(${dest})`);
        const increment = node.operator === "++";
        emitter.emit(`  addiu $t8, ${lo}, ${increment ? 1 : -1}`);
        emitter.emit(`  sltiu $t9, ${increment ? "$t8" : lo}, 1`);
        emitter.emit(`  ${increment ? "addu" : "subu"} $t9, ${hi}, $t9`);
        emitter.emit(`  sw $t8, 0(${dest})`);
        emitter.emit(`  sw $t9, 4(${dest})`);
        if (!node.isPostfix) {
          emitter.emit(`  move ${lo}, $t8`);
          emitter.emit(`  move ${hi}, $t9`);
        }
        freeReg(context, dest);
        return [lo, hi];
      }
      if (node.type === "assign") {
        const rhsType = normalizeTypeName(node.value?.inferredType || "long long");
        const lhsType = normalizeTypeName(node.target?.inferredType || node.inferredType || "long long");
        if (node.operator !== "=" && isFloatType(rhsType)) {
          const binOp = COMPOUND_ASSIGN_TO_BINARY[node.operator];
          const fpOp = binOp === "+" ? "add" : binOp === "-" ? "sub" : binOp === "*" ? "mul" : binOp === "/" ? "div" : null;
          if (!fpOp) {
            throw createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator: node.operator }), node, "codegen");
          }
          const address = emitLValueAddress(node.target, context);
          if (node.target.type === "unary") emitAbortIfNull(address, context, node);
          const oldLo0 = allocReg(context, node);
          const oldHi0 = allocReg(context, node);
          emitter.emit(`  lw ${oldLo0}, 0(${address})`);
          emitter.emit(`  lw ${oldHi0}, 4(${address})`);
          pushWide(address, null, context);
          pushWide(oldLo0, oldHi0, context);
          emitFloatToCop1(node.value, context, "double");
          emitter.emit("  mov.d $f2, $f0");
          const [oldLo, oldHi] = popWide(context, node);
          const isUnsignedWide = lhsType.startsWith("unsigned");
          emitter.emit(`  mtc1 ${oldHi}, $f0`);
          emitter.emit("  cvt.d.w $f0, $f0");
          if (isUnsignedWide) {
            const hOk = emitter.createLabel("u64ch_ok");
            emitter.emit(`  bgez ${oldHi}, ${hOk}`);
            emitter.emit("  nop");
            emitter.emit("  li $t8, 0x41f00000");
            emitter.emit("  mtc1 $zero, $f4");
            emitter.emit("  mtc1 $t8, $f5");
            emitter.emit("  add.d $f0, $f0, $f4");
            emitter.emit(`${hOk}:`);
          }
          emitter.emit("  li $t8, 0x41f00000");
          emitter.emit("  mtc1 $zero, $f4");
          emitter.emit("  mtc1 $t8, $f5");
          emitter.emit("  mul.d $f0, $f0, $f4");
          emitter.emit(`  mtc1 ${oldLo}, $f4`);
          emitter.emit("  cvt.d.w $f4, $f4");
          const lOk = emitter.createLabel("u64cl_ok");
          emitter.emit(`  bgez ${oldLo}, ${lOk}`);
          emitter.emit("  nop");
          emitter.emit("  li $t8, 0x41f00000");
          emitter.emit("  mtc1 $zero, $f6");
          emitter.emit("  mtc1 $t8, $f7");
          emitter.emit("  add.d $f4, $f4, $f6");
          emitter.emit(`${lOk}:`);
          emitter.emit("  add.d $f0, $f0, $f4");
          freeReg(context, oldLo);
          freeReg(context, oldHi);
          emitter.emit(`  ${fpOp}.d $f0, $f0, $f2`);
          const result = emitCop1DoubleToWide(node, context);
          const [dest] = popWide(context, node, true);
          emitter.emit(`  sw ${result[0]}, 0(${dest})`);
          emitter.emit(`  sw ${result[1]}, 4(${dest})`);
          freeReg(context, dest);
          return result;
        }
        const address = emitLValueAddress(node.target, context);
        if (node.target.type === "unary") emitAbortIfNull(address, context, node);
        pushWide(address, null, context);
        const right = emitWideExpression(node.value, context);
        const [dest] = popWide(context, node, true);
        let result = right;
        if (node.operator !== "=") {
          const low = allocReg(context, node), high = allocReg(context, node);
          emitter.emit(`  lw ${low}, 0(${dest})`);
          emitter.emit(`  lw ${high}, 4(${dest})`);
          result = emitWideOperation(COMPOUND_ASSIGN_TO_BINARY[node.operator], [low, high], right, node.unsignedOperation, node, context);
        }
        emitter.emit(`  sw ${result[0]}, 0(${dest})`);
        emitter.emit(`  sw ${result[1]}, 4(${dest})`);
        freeReg(context, dest);
        return result;
      }
      if (node.type === "va_arg" && isWideInteger(node.inferredType)) {
        const address = emitLValueAddress(node.list, context);
        if (node.list.type === "unary") emitAbortIfNull(address, context, node, "va_list_ok");
        const cursor = allocReg(context, node);
        emitter.emit(`  lw ${cursor}, 0(${address})`);
        emitAbortIfNull(cursor, context, node, "va_cursor_ok");
        emitAddressOffset(emitter, "$t9", cursor, 8);
        emitter.emit(`  sw $t9, 0(${address})`);
        const hi = allocReg(context, node);
        emitter.emit(`  lw ${hi}, 4(${cursor})`);
        emitter.emit(`  lw ${cursor}, 0(${cursor})`);
        freeReg(context, address);
        return [cursor, hi];
      }
      if (node.type === "call" && node.callee === "contract_result") {
        const lo = allocReg(context, node);
        const hi = allocReg(context, node);
        if (context.contractResultSlot != null) {
          const base = (context.contractResultSlot | 0) * 4;
          emitter.emit(`  lw ${lo}, ${base}($fp)`);
          emitter.emit(`  lw ${hi}, ${base + 4}($fp)`);
        } else {
          emitter.emit(`  move ${lo}, $v0`);
          emitter.emit(`  move ${hi}, $v1`);
        }
        return [lo, hi];
      }
      if (node.type === "call" && node.callee === "contract_old") {
        const lo = allocReg(context, node);
        const hi = allocReg(context, node);
        if (Number.isFinite(node.contractOldCapture?.slot)) {
          const base = (node.contractOldCapture.slot | 0) * 4;
          emitter.emit(`  lw ${lo}, ${base}($fp)`);
          emitter.emit(`  lw ${hi}, ${base + 4}($fp)`);
        } else {
          emitter.emit(`  move ${lo}, $zero`);
          emitter.emit(`  move ${hi}, $zero`);
        }
        return [lo, hi];
      }
      if (node.type === "call" && isWideInteger(node.inferredType)) {
        emitWideCall(node, context);
        const lo = allocReg(context, node);
        const hi = allocReg(context, node);
        emitter.emit(`  move ${lo}, $v0`);
        emitter.emit(`  move ${hi}, $v1`);
        return [lo, hi];
      }
      if (node.type === "comma") {
        freeReg(context, emitDiscardedExpression(node.left, context));
        return emitWideExpression(node.right, context);
      }
      throw createDiagnostic(`64-bit integer '${node.type}' expression is not supported yet.`, node, "codegen");
    }

    function emitFloatToCop1(node, context, targetType) {
      const emitter = context.emitter;
      const emit = line => emitter.emit("  " + line);
      const isDbl = targetType === "double";
      const suffix = isDbl ? "d" : "s";
      const nodeType = normalizeTypeName(node?.inferredType || "int");

      const convertCop1 = (fromType) => {
        if (fromType === targetType) return;
        if (fromType === "float" && isDbl) emit("cvt.d.s $f0, $f0");
        else if (fromType === "double" && !isDbl) emit("cvt.s.d $f0, $f0");
      };

      if (isWideInteger(nodeType)) {
        const [lo, hi] = emitWideExpression(node, context);
        const isUnsignedWide = nodeType.startsWith("unsigned");
        // Convert hi * 2^32 + (uint32)lo in double precision.
        emit(`mtc1 ${hi}, $f0`);
        emit("cvt.d.w $f0, $f0");
        if (isUnsignedWide) {
          const hOk = emitter.createLabel("u64h_ok");
          emit(`bgez ${hi}, ${hOk}`);
          emit("nop");
          emit("li $t8, 0x41f00000");
          emit("mtc1 $zero, $f2");
          emit("mtc1 $t8, $f3");
          emit("add.d $f0, $f0, $f2");
          emitter.emit(`${hOk}:`);
        }
        emit("li $t8, 0x41f00000"); // 2^32
        emit("mtc1 $zero, $f2");
        emit("mtc1 $t8, $f3");
        emit("mul.d $f0, $f0, $f2");
        emit(`mtc1 ${lo}, $f2`);
        emit("cvt.d.w $f2, $f2");
        const lOk = emitter.createLabel("u64l_ok");
        emit(`bgez ${lo}, ${lOk}`);
        emit("nop");
        emit("li $t8, 0x41f00000");
        emit("mtc1 $zero, $f4");
        emit("mtc1 $t8, $f5");
        emit("add.d $f2, $f2, $f4");
        emitter.emit(`${lOk}:`);
        emit("add.d $f0, $f0, $f2");
        if (!isDbl) emit("cvt.s.d $f0, $f0");
        freeReg(context, lo);
        freeReg(context, hi);
        return;
      }
      if (!isFloatType(nodeType)) {
        const reg = emitExpression(node, context);
        emit(`mtc1 ${reg}, $f0`);
        emit(`cvt.${suffix}.w $f0, $f0`);
        if (nodeType.startsWith("unsigned")) {
          const ok = emitter.createLabel("u32_flt_ok");
          emit(`bgez ${reg}, ${ok}`);
          emit("nop");
          const two32Hi = isDbl ? 0x41f00000 : 0x4f800000;
          emit(`li $t8, ${two32Hi}`);
          if (isDbl) {
            emit("mtc1 $zero, $f2");
            emit("mtc1 $t8, $f3");
            emit("add.d $f0, $f0, $f2");
          } else {
            emit("mtc1 $t8, $f2");
            emit("add.s $f0, $f0, $f2");
          }
          emitter.emit(`${ok}:`);
        }
        freeReg(context, reg);
        return;
      }

      if (node.type === "float_literal") {
        if (node.floatType === targetType) {
          emit(`li $t8, ${node.lowWord | 0}`);
          emit("mtc1 $t8, $f0");
          if (isDbl) {
            emit(`li $t8, ${node.highWord | 0}`);
            emit("mtc1 $t8, $f1");
          }
        } else {
          const buf = new ArrayBuffer(8);
          const view = new DataView(buf);
          if (isDbl) {
            view.setFloat64(0, Number(node.value), true);
            emit(`li $t8, ${view.getInt32(0, true)}`);
            emit("mtc1 $t8, $f0");
            emit(`li $t8, ${view.getInt32(4, true)}`);
            emit("mtc1 $t8, $f1");
          } else {
            view.setFloat32(0, Number(node.value), true);
            emit(`li $t8, ${view.getInt32(0, true)}`);
            emit("mtc1 $t8, $f0");
          }
        }
        return;
      }

      if (node.type === "cast" || node.type === "scalar_literal") {
        const inner = node.type === "cast" ? node.expression : node.initializer;
        emitFloatToCop1(inner, context, nodeType);
        convertCop1(nodeType);
        return;
      }

      if (node.type === "identifier" || node.type === "index" || node.type === "member" || (node.type === "unary" && node.operator === "*")) {
        const addr = emitLValueAddress(node, context);
        if (node.type === "unary") emitAbortIfNull(addr, context, node);
        emit(`lw $t8, 0(${addr})`);
        emit("mtc1 $t8, $f0");
        if (isDoubleType(nodeType)) {
          emit(`lw $t8, 4(${addr})`);
          emit("mtc1 $t8, $f1");
        }
        freeReg(context, addr);
        convertCop1(nodeType);
        return;
      }

      if (node.type === "unary") {
        emitFloatToCop1(node.argument, context, targetType);
        if (node.operator === "-") emit(`neg.${suffix} $f0, $f0`);
        else if (node.operator !== "+") throw createDiagnostic(`Unsupported floating-point unary operator '${node.operator}'.`, node, "codegen");
        return;
      }

      if (node.type === "binary") {
        const opType = node.floatOperationType || nodeType;
        const opIsDbl = opType === "double";
        const opSuffix = opIsDbl ? "d" : "s";
        emitFloatToCop1(node.left, context, opType);
        emit("addiu $sp, $sp, -8");
        emit("mfc1 $t8, $f0");
        emit("sw $t8, 0($sp)");
        if (opIsDbl) {
          emit("mfc1 $t8, $f1");
          emit("sw $t8, 4($sp)");
        }
        emitFloatToCop1(node.right, context, opType);
        emit("lw $t8, 0($sp)");
        emit("mtc1 $t8, $f2");
        if (opIsDbl) {
          emit("lw $t8, 4($sp)");
          emit("mtc1 $t8, $f3");
        }
        emit("addiu $sp, $sp, 8");
        const ops = { "+": "add", "-": "sub", "*": "mul", "/": "div" };
        const mnemonic = ops[node.operator];
        if (!mnemonic) throw createDiagnostic(`Unsupported floating-point operator '${node.operator}'.`, node, "codegen");
        emit(`${mnemonic}.${opSuffix} $f0, $f2, $f0`);
        convertCop1(opType);
        return;
      }

      if (node.type === "ternary") {
        const otherwise = emitter.createLabel("flt_cond_false");
        const done = emitter.createLabel("flt_cond_end");
        const condReg = emitConditionValue(node.condition, context);
        emit(`beq ${condReg}, $zero, ${otherwise}`);
        emit("nop");
        freeReg(context, condReg);
        emitFloatToCop1(node.whenTrue, context, targetType);
        emit(`b ${done}`);
        emit("nop");
        emitter.emit(`${otherwise}:`);
        emitFloatToCop1(node.whenFalse, context, targetType);
        emitter.emit(`${done}:`);
        return;
      }

      if (node.type === "assign") {
        const destType = normalizeTypeName(node.target?.inferredType || nodeType);
        const destIsDbl = destType === "double";
        const addr = emitLValueAddress(node.target, context);
        if (node.target.type === "unary") emitAbortIfNull(addr, context, node);
        if (node.operator === "=") {
          emit("addiu $sp, $sp, -8");
          emit(`sw ${addr}, 0($sp)`);
          freeReg(context, addr);
          emitFloatToCop1(node.value, context, destType);
          const dest = allocReg(context, node);
          emit(`lw ${dest}, 0($sp)`);
          emit("addiu $sp, $sp, 8");
          emit("mfc1 $t8, $f0");
          emit(`sw $t8, 0(${dest})`);
          if (destIsDbl) {
            emit("mfc1 $t8, $f1");
            emit(`sw $t8, 4(${dest})`);
          }
          freeReg(context, dest);
          convertCop1(destType);
          return;
        }
        // Compound float/double assignment: read the old LHS value from the already
        // computed address into stack storage so side effects run once and calls in RHS
        // cannot clobber the saved operand.
        const opType = usualArithmeticTypeForCodegen(destType, node.value?.inferredType);
        const opIsDbl = opType === "double";
        const binOp = COMPOUND_ASSIGN_TO_BINARY[node.operator];
        emit("addiu $sp, $sp, -16");
        emit(`sw ${addr}, 0($sp)`);
        emit(`lw $t8, 0(${addr})`);
        emit("sw $t8, 8($sp)");
        if (destIsDbl) {
          emit(`lw $t8, 4(${addr})`);
          emit("sw $t8, 12($sp)");
        }
        freeReg(context, addr);
        emitFloatToCop1(node.value, context, opType);
        emit(opIsDbl ? "mov.d $f2, $f0" : "mov.s $f2, $f0");
        emit("lw $t8, 8($sp)");
        emit("mtc1 $t8, $f0");
        if (destIsDbl) {
          emit("lw $t8, 12($sp)");
          emit("mtc1 $t8, $f1");
        }
        if (destType !== opType) {
          emit(opIsDbl ? "cvt.d.s $f0, $f0" : "cvt.s.d $f0, $f0");
        }
        const fpOp = binOp === "+" ? "add" : binOp === "-" ? "sub" : binOp === "*" ? "mul" : binOp === "/" ? "div" : null;
        if (!fpOp) {
          throw createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator: node.operator }), node, "codegen");
        }
        emit(`${fpOp}.${opIsDbl ? "d" : "s"} $f0, $f0, $f2`);
        if (opType !== destType) {
          emit(destIsDbl ? "cvt.d.s $f0, $f0" : "cvt.s.d $f0, $f0");
        }
        const dest = allocReg(context, node);
        emit(`lw ${dest}, 0($sp)`);
        emit("addiu $sp, $sp, 16");
        emit("mfc1 $t8, $f0");
        emit(`sw $t8, 0(${dest})`);
        if (destIsDbl) {
          emit("mfc1 $t8, $f1");
          emit(`sw $t8, 4(${dest})`);
        }
        freeReg(context, dest);
        convertCop1(destType);
        return;
      }

      if (node.type === "va_arg") {
        const address = emitLValueAddress(node.list, context);
        if (node.list.type === "unary") emitAbortIfNull(address, context, node, "va_list_ok");
        const cursor = allocReg(context, node);
        emit(`lw ${cursor}, 0(${address})`);
        emitAbortIfNull(cursor, context, node, "va_cursor_ok");
        emitAddressOffset(emitter, "$t9", cursor, isDoubleType(nodeType) ? 8 : 4);
        emit(`sw $t9, 0(${address})`);
        emit(`lw $t8, 0(${cursor})`);
        emit("mtc1 $t8, $f0");
        if (isDoubleType(nodeType)) {
          emit(`lw $t8, 4(${cursor})`);
          emit("mtc1 $t8, $f1");
        }
        freeReg(context, cursor);
        freeReg(context, address);
        convertCop1(nodeType);
        return;
      }

      if (node.type === "call") {
        if (node.callee === "contract_result") {
          const base = context.contractResultSlot != null ? (context.contractResultSlot | 0) * 4 : null;
          if (base != null) {
            emit(`lw $t8, ${base}($fp)`);
            emit("mtc1 $t8, $f0");
            if (isDoubleType(nodeType)) {
              emit(`lw $t8, ${base + 4}($fp)`);
              emit("mtc1 $t8, $f1");
            }
          } else {
            emit("mtc1 $v0, $f0");
            if (isDoubleType(nodeType)) emit("mtc1 $v1, $f1");
          }
          convertCop1(nodeType);
          return;
        }
      if (node.callee === "contract_old") {
          if (Number.isFinite(node.contractOldCapture?.slot)) {
            const base = (node.contractOldCapture.slot | 0) * 4;
            emit(`lw $t8, ${base}($fp)`);
            emit("mtc1 $t8, $f0");
            if (isDoubleType(nodeType)) {
              emit(`lw $t8, ${base + 4}($fp)`);
              emit("mtc1 $t8, $f1");
            }
          }
          convertCop1(nodeType);
          return;
        }
        if (node.signature?.intrinsic) {
          if (node.callee === "read_float") {
            emit("li $v0, 6");
            emit("syscall");
            convertCop1("float");
            return;
          }
          if (node.callee === "read_double") {
            emit("li $v0, 7");
            emit("syscall");
            convertCop1("double");
            return;
          }
        }
        if (nodeType === "double") {
          emitWideCall(node, context);
          emit("mtc1 $v0, $f0");
          emit("mtc1 $v1, $f1");
          convertCop1("double");
          return;
        }
        const resultReg = emitCallExpression(node, context);
        emit(`mtc1 ${resultReg}, $f0`);
        freeReg(context, resultReg);
        convertCop1(nodeType);
        return;
      }

      if (node.type === "update") {
        const targetType = normalizeTypeName(node.target?.inferredType || nodeType);
        const isDblTarget = targetType === "double";
        const tSuffix = isDblTarget ? "d" : "s";
        const addr = emitLValueAddress(node.target, context);
        if (node.target.type === "unary") emitAbortIfNull(addr, context, node);
        emit(`lw $t8, 0(${addr})`);
        emit("mtc1 $t8, $f0");
        if (isDblTarget) {
          emit(`lw $t8, 4(${addr})`);
          emit("mtc1 $t8, $f1");
        }
        if (node.isPostfix) emit(`mov.${tSuffix} $f4, $f0`);
        const oneWords = floatToWords(1.0, targetType);
        emit(`li $t8, ${oneWords[0]}`);
        emit("mtc1 $t8, $f2");
        if (isDblTarget) {
          emit(`li $t8, ${oneWords[1]}`);
          emit("mtc1 $t8, $f3");
        }
        emit(`${node.operator === "--" ? "sub" : "add"}.${tSuffix} $f0, $f0, $f2`);
        emit("mfc1 $t8, $f0");
        emit(`sw $t8, 0(${addr})`);
        if (isDblTarget) {
          emit("mfc1 $t8, $f1");
          emit(`sw $t8, 4(${addr})`);
        }
        freeReg(context, addr);
        if (node.isPostfix) emit(`mov.${tSuffix} $f0, $f4`);
        convertCop1(targetType);
        return;
      }

      if (node.type === "comma") {
        freeReg(context, emitDiscardedExpression(node.left, context));
        emitFloatToCop1(node.right, context, targetType);
        return;
      }

      throw createDiagnostic(`Floating-point '${node.type}' expression is not supported yet.`, node, "codegen");
    }

    function usualArithmeticTypeForCodegen(a, b) {
      return isDoubleType(a) || isDoubleType(b) ? "double" : "float";
    }

    function emitFloatComparison(operator, left, right, context, node) {
      const emitter = context.emitter;
      const emit = line => emitter.emit("  " + line);
      const cmpType = usualArithmeticTypeForCodegen(left?.inferredType, right?.inferredType);
      const isDbl = cmpType === "double";
      const suffix = isDbl ? "d" : "s";
      emitFloatToCop1(left, context, cmpType);
      emit("addiu $sp, $sp, -8");
      emit("mfc1 $t8, $f0");
      emit("sw $t8, 0($sp)");
      if (isDbl) {
        emit("mfc1 $t8, $f1");
        emit("sw $t8, 4($sp)");
      }
      emitFloatToCop1(right, context, cmpType);
      emit("lw $t8, 0($sp)");
      emit("mtc1 $t8, $f2");
      if (isDbl) {
        emit("lw $t8, 4($sp)");
        emit("mtc1 $t8, $f3");
      }
      emit("addiu $sp, $sp, 8");
      let negate = false;
      if (operator === "==") emit(`c.eq.${suffix} $f2, $f0`);
      else if (operator === "!=") { emit(`c.eq.${suffix} $f2, $f0`); negate = true; }
      else if (operator === "<") emit(`c.lt.${suffix} $f2, $f0`);
      else if (operator === "<=") emit(`c.le.${suffix} $f2, $f0`);
      else if (operator === ">") emit(`c.lt.${suffix} $f0, $f2`);
      else if (operator === ">=") emit(`c.le.${suffix} $f0, $f2`);
      const reg = allocReg(context, node);
      const trueLabel = emitter.createLabel("flt_cmp_t");
      const endLabel = emitter.createLabel("flt_cmp_e");
      emit(`${negate ? "bc1f" : "bc1t"} ${trueLabel}`);
      emit("nop");
      emit(`move ${reg}, $zero`);
      emit(`b ${endLabel}`);
      emit("nop");
      emitter.emit(`${trueLabel}:`);
      emit(`li ${reg}, 1`);
      emitter.emit(`${endLabel}:`);
      return reg;
    }

    function emitFloatToInt(node, targetType, context) {
      const emitter = context.emitter;
      const emit = line => emitter.emit("  " + line);
      const srcType = normalizeTypeName(node?.inferredType || "double");
      const isDbl = srcType === "double";
      const suffix = isDbl ? "d" : "s";
      if (targetType === "bool") {
        return emitFloatComparison("!=", node, { type: "float_literal", value: 0, floatType: srcType, lowWord: 0, highWord: 0, inferredType: srcType }, context, node);
      }
      emitFloatToCop1(node, context, srcType);
      const reg = allocReg(context, node);
      emitCop1ToInt32(reg, isDbl, targetType, context, node);
      return reg;
    }

    function emitDiscardedExpression(node, context) {
      if (isFloatType(node?.inferredType)) {
        emitFloatToCop1(node, context, normalizeTypeName(node.inferredType));
        return null;
      }
      if (!isWideInteger(node?.inferredType)) return emitExpression(node, context);
      const [lo, hi] = emitWideExpression(node, context);
      freeReg(context, hi);
      return lo;
    }

    function emitConditionValue(node, context) {
      if (isFloatType(node?.inferredType)) {
        const srcType = normalizeTypeName(node.inferredType);
        return emitFloatComparison("!=", node, { type: "float_literal", value: 0, floatType: srcType, lowWord: 0, highWord: 0, inferredType: srcType }, context, node);
      }
      if (!isWideInteger(node?.inferredType)) return emitExpression(node, context);
      const [lo, hi] = emitWideExpression(node, context);
      context.emitter.emit(`  or ${lo}, ${lo}, ${hi}`);
      freeReg(context, hi);
      return lo;
    }

    function emitExpression(node, context, saveBound = null) {
      if (!node || typeof node !== "object") return allocReg(context, node);
      if (isFloatType(node.inferredType) && !isDoubleType(node.inferredType)) {
        emitFloatToCop1(node, context, "float");
        const reg = allocReg(context, node);
        context.emitter.emit(`  mfc1 ${reg}, $f0`);
        return reg;
      }
      if (isDoubleType(node.inferredType)) {
        throw createDiagnostic("This context does not support a double value yet.", node, "codegen");
      }
      if (node.type === "cast" && normalizeTypeName(node.targetType || node.inferredType) === "bool" && isWideInteger(node.expression?.inferredType)) {
        const [lo, hi] = emitWideExpression(node.expression, context);
        context.emitter.emit(`  or ${lo}, ${lo}, ${hi}`);
        context.emitter.emit(`  sltu ${lo}, $zero, ${lo}`);
        freeReg(context, hi);
        return lo;
      }
      if (node.type === "cast" && isFloatType(node.expression?.inferredType)) {
        return emitFloatToInt(node.expression, normalizeTypeName(node.targetType || node.inferredType || "int"), context);
      }
      if (node.type === "unary" && node.operator === "!" && isFloatType(node.argument?.inferredType)) {
        const srcType = normalizeTypeName(node.argument.inferredType);
        return emitFloatComparison("==", node.argument, { type: "float_literal", value: 0, floatType: srcType, lowWord: 0, highWord: 0, inferredType: srcType }, context, node);
      }
      if (node.type === "binary" && ["==", "!=", "<", ">", "<=", ">="].includes(node.operator)
        && (isFloatType(node.left?.inferredType) || isFloatType(node.right?.inferredType))) {
        return emitFloatComparison(node.operator, node.left, node.right, context, node);
      }
      if (isWideInteger(node.inferredType)) {
        throw createDiagnostic("This context does not support a 64-bit integer value yet.", node, "codegen");
      }
      if (node.type === "binary" && ["==", "!=", "<", ">", "<=", ">="].includes(node.operator)
        && (isWideInteger(node.left.inferredType) || isWideInteger(node.right.inferredType))) {
        const [result, hi] = emitWideBinary(node, context);
        freeReg(context, hi);
        return result;
      }
      if (node.structAddress || node.type === "struct_literal") {
        const address = emitLValueAddress(node, context);
        if (node.type === "unary") emitAbortIfNull(address, context, node, "deref_ok");
        return address;
      }
      if (node.type === "comma") {
        // The left operand runs for its side effects; the value is the right one.
        const discarded = emitDiscardedExpression(node.left, context);
        freeReg(context, discarded);
        return emitExpression(node.right, context, saveBound);
      }
      if (saveBound && node.type !== "ternary") {
        const value = emitExpression(node, context);
        saveBound(value, node);
        return value;
      }
      if (node.type === "array_literal") return emitLValueAddress(node, context);
      if (node.type === "scalar_literal") {
        const reg = emitExpression(node.initializer, context);
        emitIntegerConversion(reg, node.inferredType, context.emitter);
        return reg;
      }
      if (node.type === "stmt_expr") {
        const stmts = node.statements || [];
        let resultReg = null;
        for (let i = 0; i < stmts.length; i += 1) {
          const inner = stmts[i];
          if (i === stmts.length - 1 && inner?.type === "expr_stmt") {
            resultReg = emitExpression(inner.expression, context);
          } else {
            emitStatement(inner, context);
          }
        }
        if (resultReg) return resultReg;
        const zeroReg = allocReg(context, node);
        context.emitter.emit(`  move ${zeroReg}, $zero`);
        return zeroReg;
      }
      if (node.type === "sizeof") {
        const sizeReg = allocReg(context, node);
        if (Number.isFinite(node.vlaLengthSlot)) {
          const dimSlots = Array.isArray(node.vlaDimSlots) && node.vlaDimSlots.length
            ? node.vlaDimSlots
            : [node.vlaLengthSlot];
          context.emitter.emit(`  lw ${sizeReg}, ${(dimSlots[0] | 0) * 4}($fp)`);
          for (let d = 1; d < dimSlots.length; d += 1) {
            context.emitter.emit(`  lw $t8, ${(dimSlots[d] | 0) * 4}($fp)`);
            context.emitter.emit(`  mul ${sizeReg}, ${sizeReg}, $t8`);
          }
          const elemBytes = Math.max(1, node.vlaElementBytes | 0);
          if (elemBytes === 4) context.emitter.emit(`  sll ${sizeReg}, ${sizeReg}, 2`);
          else if (elemBytes !== 1) {
            context.emitter.emit(`  li $t8, ${elemBytes}`);
            context.emitter.emit(`  mul ${sizeReg}, ${sizeReg}, $t8`);
          }
        } else {
          context.emitter.emit(`  li ${sizeReg}, ${Number(node.sizeofBytes) | 0}`);
        }
        return sizeReg;
      }
      const emitter = context.emitter;

      if (node.type === "va_first_word") {
        const reg = allocReg(context, node);
        const offset = context.frameBytes + context.fn.argumentWords * 4;
        emitAddressOffset(emitter, reg, "$fp", offset);
        return reg;
      }
      if (node.type === "va_start" || node.type === "va_copy" || node.type === "va_end") {
        // The list may be a member or *p. Ordinary assignment evaluates its
        // address just once and preserves it if the source calls a function.
        const value = node.type === "va_copy" ? node.source
          : { type: node.type === "va_start" ? "va_first_word" : "null_literal" };
        return emitExpression({ type: "assign", operator: "=", target: node.list, value }, context);
      }
      if (node.type === "va_arg") {
        const address = emitLValueAddress(node.list, context);
        if (node.list.type === "unary") emitAbortIfNull(address, context, node, "va_list_ok");
        const cursor = allocReg(context, node);
        emitter.emit(`  lw ${cursor}, 0(${address})`);
        emitAbortIfNull(cursor, context, node, "va_cursor_ok");
        const width = node.recordBytes ? alignTo(node.recordBytes, 4) : 4;
        emitAddressOffset(emitter, "$t9", cursor, width);
        emitter.emit(`  sw $t9, 0(${address})`);
        if (!node.recordBytes) emitter.emit(`  lw ${cursor}, 0(${cursor})`);
        freeReg(context, address);
        return cursor;
      }
      if (node.type === "literal") {
        const reg = allocReg(context, node);
        emitter.emit(`  li ${reg}, ${Number(node.value) | 0}`);
        return reg;
      }

      if (node.type === "null_literal") {
        const reg = allocReg(context, node);
        emitter.emit(`  move ${reg}, $zero`);
        return reg;
      }

      if (node.type === "string_literal") {
        const reg = allocReg(context, node);
        const label = emitter.internStringLiteral(node.value || "");
        emitter.emit(`  la ${reg}, ${label}`);
        return reg;
      }

      if (node.type === "alloc") {
        const sizeReg = allocReg(context, node);
        const baseReg = allocReg(context, node);
        const reg = allocReg(context, node);
        const headerReg = allocReg(context, node);
        const resolveTypeName = createTypeResolver(context.typedefTable);
        const allocType = resolveTypeName(node.allocType || "int");
        const stringOffsets = collectStringDefaultWordOffsets(allocType, context.structTable, resolveTypeName, 1, node);
        const sizeBytes = Math.max(1, Number(node.storageByteSize || ((Number(node.elementWordSize || 1) | 0) * 4)) | 0);
        emitter.emit(`  li ${sizeReg}, ${sizeBytes + 4}`);
        emitter.emit(`  move $a0, ${sizeReg}`);
        emitter.emit("  li $v0, 9");
        emitter.emit("  syscall");
        emitter.emit(`  move ${baseReg}, $v0`);
        emitter.emit(`  li ${headerReg}, 1`);
        emitter.emit(`  sw ${headerReg}, 0(${baseReg})`);
        emitter.emit(`  addiu ${reg}, ${baseReg}, 4`);
        emitter.emit(`  addiu ${sizeReg}, ${sizeReg}, -4`);
        emitZeroFill(reg, sizeReg, context, node, "alloc_zero");
        emitStringDefaultWordsAtAddress(reg, stringOffsets, context, node);
        freeReg(context, headerReg);
        freeReg(context, baseReg);
        freeReg(context, sizeReg);
        return reg;
      }

      if (node.type === "alloc_array") {
        const lenReg = emitExpression(node.length, context);
        emitAbortIfNegative(lenReg, context, node, "alloc_array_nonneg");
        const sizeReg = allocReg(context, node);
        const baseReg = allocReg(context, node);
        const headerReg = allocReg(context, node);
        const resolveTypeName = createTypeResolver(context.typedefTable);
        const allocType = resolveTypeName(node.allocType || "int");
        const stringOffsets = collectStringDefaultWordOffsets(allocType, context.structTable, resolveTypeName, 1, node);
        const elementBytes = Math.max(1, Number(node.storageByteSize || ((Number(node.elementWordSize || 1) | 0) * 4)) | 0);
        const maxElements = Math.floor((0x7fffffff - 4) / elementBytes);
        const sizeOkLabel = emitter.createLabel("alloc_array_size_ok");
        emitter.emit(`  li ${sizeReg}, ${maxElements}`);
        emitter.emit(`  sltu ${baseReg}, ${sizeReg}, ${lenReg}`);
        emitter.emit(`  beq ${baseReg}, $zero, ${sizeOkLabel}`);
        emitter.emit("  nop");
        emitAbortProgram(emitter, 8);
        emitter.emit(`${sizeOkLabel}:`);
        if (elementBytes === 4) {
          emitter.emit(`  sll ${sizeReg}, ${lenReg}, 2`);
        } else {
          emitter.emit(`  li ${sizeReg}, ${elementBytes}`);
          emitter.emit(`  mul ${sizeReg}, ${lenReg}, ${sizeReg}`);
        }
        emitter.emit(`  move ${headerReg}, ${lenReg}`);
        emitter.emit(`  addiu ${sizeReg}, ${sizeReg}, 4`);
        emitter.emit(`  move $a0, ${sizeReg}`);
        emitter.emit("  li $v0, 9");
        emitter.emit("  syscall");
        emitter.emit(`  move ${baseReg}, $v0`);
        emitter.emit(`  sw ${headerReg}, 0(${baseReg})`);
        const resultReg = allocReg(context, node);
        emitter.emit(`  addiu ${resultReg}, ${baseReg}, 4`);
        emitter.emit(`  addiu ${sizeReg}, ${sizeReg}, -4`);
        emitZeroFill(resultReg, sizeReg, context, node, "alloc_array_zero");
        emitStringDefaultWordsInArray(resultReg, lenReg, node.elementWordSize || 1, stringOffsets, context, node, "alloc_array_string_defaults");
        freeReg(context, headerReg);
        freeReg(context, lenReg);
        freeReg(context, baseReg);
        freeReg(context, sizeReg);
        return resultReg;
      }

      if (node.type === "identifier") {
        const reg = allocReg(context, node);
        if (node.symbolKind === "function") {
          emitter.emit(`  la ${reg}, ${node.functionLabel || node.name}`);
        } else if (node.asArrayReference === true) {
          if (node.storage === "global") {
            if (!node.globalLabel) throw createDiagnostic(translateText("Missing global label for '{name}'.", { name: node.name }), node, "codegen");
            emitter.emit(`  la ${reg}, ${node.globalLabel}`);
          } else if (node.symbolKind === "array_ref") {
            const offset = (node.slot || 0) * 4;
            emitter.emit(`  lw ${reg}, ${offset}($fp)`);
          } else {
            const offset = (node.slot || 0) * 4;
            emitAddressOffset(emitter, reg, "$fp", offset);
          }
        } else if (node.storage === "global") {
          if (!node.globalLabel) throw createDiagnostic(translateText("Missing global label for '{name}'.", { name: node.name }), node, "codegen");
          emitter.emit(`  la ${reg}, ${node.globalLabel}`);
          emitLoadFromAddress(reg, reg, node, emitter);
        } else {
          const offset = (node.slot || 0) * 4;
          emitLoadFromAddress(reg, "$fp", node, emitter, offset);
        }
        return reg;
      }

      if (node.type === "index") {
        const addressReg = emitIndexAddress(node, context);
        if (node.asArrayReference === true || node.symbolKind === "array_ref") {
          return addressReg;
        }
        const valueReg = allocReg(context, node);
        emitLoadFromAddress(valueReg, addressReg, node, emitter);
        freeReg(context, addressReg);
        return valueReg;
      }

      if (node.type === "member") {
        const addressReg = emitMemberAddress(node, context);
        if (node.asArrayReference) return addressReg;
        const valueReg = allocReg(context, node);
        emitLoadFromAddress(valueReg, addressReg, node, emitter);
        freeReg(context, addressReg);
        return valueReg;
      }

      if (node.type === "unary") {
        if (node.operator === "&") {
          if (node.argument?.type === "identifier" && node.argument.symbolKind === "function") {
            const reg = allocReg(context, node);
            emitter.emit(`  la ${reg}, ${node.argument.functionLabel || node.argument.name}`);
            return reg;
          }
          return emitLValueAddress(node.argument, context, isNullBaseMemberAddress(node.argument));
        }
        if (node.operator === "*") {
          if (node.symbolKind === "function") {
            return emitExpression(node.argument, context);
          }
          const addressReg = emitExpression(node.argument, context);
          emitAbortIfNull(addressReg, context, node, "deref_ok");
          if (node.asArrayReference) return addressReg;
          const valueReg = allocReg(context, node);
          emitLoadFromAddress(valueReg, addressReg, node, emitter);
          freeReg(context, addressReg);
          return valueReg;
        }
        const reg = node.operator === "!" ? emitConditionValue(node.argument, context) : emitExpression(node.argument, context);
        if (node.operator === "-") {
          emitter.emit(`  subu ${reg}, $zero, ${reg}`);
        } else if (node.operator === "~") {
          emitter.emit(`  nor ${reg}, ${reg}, $zero`);
        } else if (node.operator === "!") {
          emitter.emit(`  sltu ${reg}, $zero, ${reg}`);
          emitter.emit(`  xori ${reg}, ${reg}, 1`);
        }
        return reg;
      }

      if (node.type === "ternary") {
        const resultReg = allocReg(context, node);
        const falseLabel = emitter.createLabel("ternary_false");
        const endLabel = emitter.createLabel("ternary_end");
        const condReg = emitConditionValue(node.condition, context);
        emitter.emit(`  beq ${condReg}, $zero, ${falseLabel}`);
        emitter.emit("  nop");
        freeReg(context, condReg);
        const trueReg = emitExpression(node.whenTrue, context, saveBound);
        emitter.emit(`  move ${resultReg}, ${trueReg}`);
        freeReg(context, trueReg);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${falseLabel}:`);
        const falseReg = emitExpression(node.whenFalse, context, saveBound);
        emitter.emit(`  move ${resultReg}, ${falseReg}`);
        freeReg(context, falseReg);
        emitter.emit(`${endLabel}:`);
        return resultReg;
      }

      if (node.type === "cast") {
        const reg = isWideInteger(node.expression.inferredType)
          ? (node.targetType === "bool" ? emitConditionValue : emitDiscardedExpression)(node.expression, context)
          : emitExpression(node.expression, context);
        if (node.voidPointerCast?.mode === "box") {
          return emitBoxVoidPointer(reg, node.voidPointerCast.tagId | 0, context, node);
        }
        if (node.voidPointerCast?.mode === "unwrap") {
          return emitUnboxVoidPointer(reg, node.voidPointerCast.tagId | 0, context, node);
        }
        emitIntegerConversion(reg, node.targetType, emitter);
        return reg;
      }

      if (node.type === "update") {
        const stepBytes = Math.max(1, Number(node.updateStepBytes || 1) | 0);
        const delta = (node.operator === "--" ? -1 : 1) * stepBytes;
        const emitUpdatedValue = (reg) => {
          emitAddressOffset(emitter, reg, reg, delta);
          emitIntegerConversion(reg, node.resultConversion, emitter);
        };
        if (node.target?.type === "identifier") {
          const saveBound = savePointerBound(node.target, context);
          if (saveBound) saveBound(null, null);
          const resultReg = allocReg(context, node);
          let valueReg = allocReg(context, node);
          if (node.target.storage === "global") {
            const addressReg = allocReg(context, node);
            emitter.emit(`  la ${addressReg}, ${node.target.globalLabel}`);
            emitLoadFromAddress(valueReg, addressReg, node.target, emitter);
            if (node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
            emitUpdatedValue(valueReg);
            emitStoreToAddress(valueReg, addressReg, node.target.memoryAccessBytes || 4, emitter);
            if (!node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
            freeReg(context, addressReg);
            freeReg(context, valueReg);
            return resultReg;
          }
          const offset = (node.target.slot || 0) * 4;
          emitLoadFromAddress(valueReg, "$fp", node.target, emitter, offset);
          if (node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
          emitUpdatedValue(valueReg);
          emitter.emit(`  sw ${valueReg}, ${offset}($fp)`);
          if (!node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
          freeReg(context, valueReg);
          return resultReg;
        }
        if (node.target?.type === "index" || node.target?.type === "member" || node.target?.type === "scalar_literal" || (node.target?.type === "unary" && node.target.operator === "*")) {
          const addressReg = emitLValueAddress(node.target, context);
          if (node.target.type === "unary") emitAbortIfNull(addressReg, context, node, "upd_ptr_ok");
          const tempSlot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
          freeReg(context, addressReg);

          const resultReg = allocReg(context, node);
          const valueReg = allocReg(context, node);
          const loadAddressReg = allocReg(context, node);
          emitter.emit(`  lw ${loadAddressReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
          emitLoadFromAddress(valueReg, loadAddressReg, node.target, emitter);
          freeReg(context, loadAddressReg);

          if (node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
          emitUpdatedValue(valueReg);
          const storeAddressReg = allocReg(context, node);
          emitter.emit(`  lw ${storeAddressReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
          emitStoreToAddress(valueReg, storeAddressReg, node.target.memoryAccessBytes || 4, emitter, node.target.bitField);
          freeReg(context, storeAddressReg);
          releaseTempSlot(context);
          if (!node.isPostfix) emitter.emit(`  move ${resultReg}, ${valueReg}`);
          freeReg(context, valueReg);
          return resultReg;
        }
        throw createDiagnostic("Unsupported update target.", node, "codegen");
      }

      if (node.type === "assign") {
        if (node.structCopyBytes) {
          const target = emitLValueAddress(node.target, context);
          if (node.target.type === "unary") emitAbortIfNull(target, context, node, "assign_ptr_ok");
          const slot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${target}, ${tempSlotOffset(context, slot)}($fp)`);
          freeReg(context, target);
          const source = emitExpression(node.value, context);
          const destination = allocReg(context, node);
          emitter.emit(`  lw ${destination}, ${tempSlotOffset(context, slot)}($fp)`);
          releaseTempSlot(context);
          emitStructCopy(source, destination, 0, node.structCopyBytes, node.structCopyAlignment, context, node);
          freeReg(context, source);
          return destination;
        }
        const assignmentOperator = String(node.operator || "=");
        const compoundBinaryOperator = COMPOUND_ASSIGN_TO_BINARY[assignmentOperator];
        if (compoundBinaryOperator && !node.pointerArithmeticBytes) {
          const rhsType = normalizeTypeName(node.value?.inferredType || "int");
          const lhsType = normalizeTypeName(node.target?.inferredType || node.inferredType || "int");
          if (isFloatType(rhsType)) {
            const fpOp = compoundBinaryOperator === "+" ? "add"
              : compoundBinaryOperator === "-" ? "sub"
                : compoundBinaryOperator === "*" ? "mul"
                  : compoundBinaryOperator === "/" ? "div" : null;
            if (!fpOp) {
              throw createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator }), node, "codegen");
            }
            const opIsDbl = isDoubleType(rhsType);
            const opType = opIsDbl ? "double" : "float";
            const suffix = opIsDbl ? "d" : "s";
            const addressReg = emitLValueAddress(node.target, context);
            if (node.target.type === "unary") emitAbortIfNull(addressReg, context, node, "assign_ptr_ok");
            const addrSlot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, addrSlot)}($fp)`);
            emitLoadFromAddress(addressReg, addressReg, node.target, emitter);
            const oldSlot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, oldSlot)}($fp)`);
            freeReg(context, addressReg);

            emitFloatToCop1(node.value, context, opType);
            emitter.emit(opIsDbl ? "  mov.d $f2, $f0" : "  mov.s $f2, $f0");
            emitter.emit(`  lw $t8, ${tempSlotOffset(context, oldSlot)}($fp)`);
            releaseTempSlot(context);
            emitter.emit("  mtc1 $t8, $f0");
            emitter.emit(`  cvt.${suffix}.w $f0, $f0`);
            if (lhsType.startsWith("unsigned")) {
              const ok = emitter.createLabel("u32_cassign_ok");
              emitter.emit(`  bgez $t8, ${ok}`);
              emitter.emit("  nop");
              emitter.emit(`  li $t8, ${opIsDbl ? 0x41f00000 : 0x4f800000}`);
              if (opIsDbl) {
                emitter.emit("  mtc1 $zero, $f4");
                emitter.emit("  mtc1 $t8, $f5");
                emitter.emit("  add.d $f0, $f0, $f4");
              } else {
                emitter.emit("  mtc1 $t8, $f4");
                emitter.emit("  add.s $f0, $f0, $f4");
              }
              emitter.emit(`${ok}:`);
            }
            emitter.emit(`  ${fpOp}.${suffix} $f0, $f0, $f2`);
            const resultReg = allocReg(context, node);
            if (lhsType === "bool") {
              const trueLabel = emitter.createLabel("bool_cassign_t");
              const endLabel = emitter.createLabel("bool_cassign_e");
              emitter.emit("  mtc1 $zero, $f2");
              if (opIsDbl) emitter.emit("  mtc1 $zero, $f3");
              emitter.emit(`  c.eq.${suffix} $f0, $f2`);
              emitter.emit(`  bc1f ${trueLabel}`);
              emitter.emit("  nop");
              emitter.emit(`  move ${resultReg}, $zero`);
              emitter.emit(`  b ${endLabel}`);
              emitter.emit("  nop");
              emitter.emit(`${trueLabel}:`);
              emitter.emit(`  li ${resultReg}, 1`);
              emitter.emit(`${endLabel}:`);
            } else {
              emitCop1ToInt32(resultReg, opIsDbl, node.resultConversion || lhsType, context, node);
            }
            const restoredAddressReg = allocReg(context, node);
            emitter.emit(`  lw ${restoredAddressReg}, ${tempSlotOffset(context, addrSlot)}($fp)`);
            releaseTempSlot(context);
            emitStoreToAddress(resultReg, restoredAddressReg, node.target.memoryAccessBytes || 4, emitter, node.target.bitField);
            freeReg(context, restoredAddressReg);
            return resultReg;
          }
          if (isWideInteger(rhsType) && compoundBinaryOperator !== "<<" && compoundBinaryOperator !== ">>") {
            const addressReg = emitLValueAddress(node.target, context);
            if (node.target.type === "unary") emitAbortIfNull(addressReg, context, node, "assign_ptr_ok");
            const addrSlot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, addrSlot)}($fp)`);
            emitLoadFromAddress(addressReg, addressReg, node.target, emitter);
            const oldSlot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, oldSlot)}($fp)`);
            freeReg(context, addressReg);

            const right = emitWideExpression(node.value, context);
            const oldLo = allocReg(context, node);
            const oldHi = allocReg(context, node);
            emitter.emit(`  lw ${oldLo}, ${tempSlotOffset(context, oldSlot)}($fp)`);
            releaseTempSlot(context);
            emitter.emit(lhsType.startsWith("unsigned") ? `  move ${oldHi}, $zero` : `  sra ${oldHi}, ${oldLo}, 31`);
            const [resLo, resHi] = emitWideOperation(compoundBinaryOperator, [oldLo, oldHi], right, node.unsignedOperation, node, context);
            if (node.resultConversion === "bool") {
              emitter.emit(`  or ${resLo}, ${resLo}, ${resHi}`);
            }
            freeReg(context, resHi);
            emitIntegerConversion(resLo, node.resultConversion, emitter);
            const restoredAddressReg = allocReg(context, node);
            emitter.emit(`  lw ${restoredAddressReg}, ${tempSlotOffset(context, addrSlot)}($fp)`);
            releaseTempSlot(context);
            emitStoreToAddress(resLo, restoredAddressReg, node.target.memoryAccessBytes || 4, emitter, node.target.bitField);
            freeReg(context, restoredAddressReg);
            return resLo;
          }
        }
        const emitCompoundResult = (resultReg, rightReg) => {
          if (Number.isFinite(node.pointerArithmeticBytes) && (node.pointerArithmeticBytes | 0) > 1) {
            const strideBytes = node.pointerArithmeticBytes | 0;
            if (strideBytes === 4) emitter.emit(`  sll ${rightReg}, ${rightReg}, 2`);
            else {
              emitter.emit(`  li $t8, ${strideBytes}`);
              emitter.emit(`  mul ${rightReg}, ${rightReg}, $t8`);
            }
          }
          emitBinaryOperation(compoundBinaryOperator, resultReg, rightReg, emitter, node);
          emitIntegerConversion(resultReg, node.resultConversion, emitter);
        };
        if (compoundBinaryOperator && containsRoutineCall(node.value)) {
          const accessBytes = node.target.memoryAccessBytes || 4;
          const addressReg = emitLValueAddress(node.target, context);
          if (node.target.type === "unary") emitAbortIfNull(addressReg, context, node, "assign_ptr_ok");
          const addressSlot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, addressSlot)}($fp)`);

          // A call may overwrite both operands held in temporary registers.
          emitLoadFromAddress(addressReg, addressReg, node.target, emitter);
          const valueSlot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, valueSlot)}($fp)`);
          freeReg(context, addressReg);

          const rightReg = emitExpression(node.value, context);
          const resultReg = allocReg(context, node);
          emitter.emit(`  lw ${resultReg}, ${tempSlotOffset(context, valueSlot)}($fp)`);
          releaseTempSlot(context);
          emitCompoundResult(resultReg, rightReg);
          freeReg(context, rightReg);
          const restoredAddressReg = allocReg(context, node);
          emitter.emit(`  lw ${restoredAddressReg}, ${tempSlotOffset(context, addressSlot)}($fp)`);
          releaseTempSlot(context);
          emitStoreToAddress(resultReg, restoredAddressReg, accessBytes, emitter, node.target.bitField);
          freeReg(context, restoredAddressReg);
          const compoundBound = pointerBound(node.target);
          if (compoundBound?.optional) {
            emitter.emit("  li $t8, -1");
            if (compoundBound.label) emitter.emit(`  sw $t8, ${compoundBound.label}`);
            else emitter.emit(`  sw $t8, ${compoundBound.slot * 4}($fp)`);
          }
          return resultReg;
        }
        if (node.target?.type === "identifier") {
          let resultReg = null;
          if (assignmentOperator === "=") {
            resultReg = emitExpression(node.value, context, savePointerBound(node.target, context));
          } else {
            if (!compoundBinaryOperator) {
              throw createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator }), node, "codegen");
            }
            if (node.target.storage === "global") {
              const addressReg = allocReg(context, node);
              emitter.emit(`  la ${addressReg}, ${node.target.globalLabel}`);
              resultReg = allocReg(context, node);
              emitLoadFromAddress(resultReg, addressReg, node.target, emitter);
              const rightReg = emitExpression(node.value, context);
              emitCompoundResult(resultReg, rightReg);
              freeReg(context, rightReg);
              emitStoreToAddress(resultReg, addressReg, node.target.memoryAccessBytes || 4, emitter);
              freeReg(context, addressReg);
              const compoundBound = pointerBound(node.target);
              if (compoundBound?.optional) {
                emitter.emit("  li $t8, -1");
                if (compoundBound.label) emitter.emit(`  sw $t8, ${compoundBound.label}`);
                else emitter.emit(`  sw $t8, ${compoundBound.slot * 4}($fp)`);
              }
              return resultReg;
            }
            const offset = (node.target.slot || 0) * 4;
            resultReg = allocReg(context, node);
            emitLoadFromAddress(resultReg, "$fp", node.target, emitter, offset);
            const rightReg = emitExpression(node.value, context);
            emitCompoundResult(resultReg, rightReg);
            freeReg(context, rightReg);
            const compoundBound = pointerBound(node.target);
            if (compoundBound?.optional) {
              emitter.emit("  li $t8, -1");
              if (compoundBound.label) emitter.emit(`  sw $t8, ${compoundBound.label}`);
              else emitter.emit(`  sw $t8, ${compoundBound.slot * 4}($fp)`);
            }
          }

          if (node.target.storage === "global") {
            const addressReg = allocReg(context, node);
            emitter.emit(`  la ${addressReg}, ${node.target.globalLabel}`);
            emitStoreToAddress(resultReg, addressReg, node.target.memoryAccessBytes || 4, emitter);
            freeReg(context, addressReg);
          } else {
            const offset = (node.target.slot || 0) * 4;
            emitter.emit(`  sw ${resultReg}, ${offset}($fp)`);
          }
          return resultReg;
        }
        if (node.target?.type === "index" || node.target?.type === "member" || node.target?.type === "scalar_literal" || (node.target?.type === "unary" && node.target.operator === "*")) {
          const addressReg = emitLValueAddress(node.target, context);
          if (node.target.type === "unary") emitAbortIfNull(addressReg, context, node, "assign_ptr_ok");
          const tempSlot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${addressReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
          freeReg(context, addressReg);
          let valueReg = null;
          if (assignmentOperator === "=") {
            valueReg = emitExpression(node.value, context);
          } else {
            if (!compoundBinaryOperator) {
              throw createDiagnostic(translateText("Unsupported assignment operator '{assignmentOperator}'.", { assignmentOperator }), node, "codegen");
            }
            const currentReg = allocReg(context, node);
            emitter.emit(`  lw ${currentReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
            emitLoadFromAddress(currentReg, currentReg, node.target, emitter);
            const rightReg = emitExpression(node.value, context);
            emitCompoundResult(currentReg, rightReg);
            freeReg(context, rightReg);
            valueReg = currentReg;
          }
          const restoredAddressReg = allocReg(context, node);
          emitter.emit(`  lw ${restoredAddressReg}, ${tempSlotOffset(context, tempSlot)}($fp)`);
          releaseTempSlot(context);
          emitStoreToAddress(valueReg, restoredAddressReg, node.target.memoryAccessBytes || 4, emitter, node.target.bitField);
          freeReg(context, restoredAddressReg);
          return valueReg;
        }
        throw createDiagnostic("Unsupported assignment target.", node, "codegen");
      }

      if (node.type === "call") {
        return emitCallExpression(node, context);
      }

      if (node.type === "binary") {
        if (node.operator === "&&" || node.operator === "||") {
          return emitLogicalBinary(node, context);
        }
        return emitArithmeticBinary(node, context);
      }

      throw createDiagnostic(translateText("Unsupported expression node '{type}'.", { type: node.type }), node, "codegen");
    }

    function emitLogicalBinary(node, context) {
      const emitter = context.emitter;
      const resultReg = emitConditionValue(node.left, context);
      const trueLabel = emitter.createLabel(node.operator === "&&" ? "and_true" : "or_true");
      const falseLabel = emitter.createLabel(node.operator === "&&" ? "and_false" : "or_false");
      const endLabel = emitter.createLabel(node.operator === "&&" ? "and_end" : "or_end");

      if (node.operator === "&&") {
        emitter.emit(`  beq ${resultReg}, $zero, ${falseLabel}`);
        emitter.emit("  nop");
        freeReg(context, resultReg);
        const rightReg = emitConditionValue(node.right, context);
        emitter.emit(`  beq ${rightReg}, $zero, ${falseLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${trueLabel}:`);
        emitter.emit(`  li ${rightReg}, 1`);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${falseLabel}:`);
        emitter.emit(`  move ${rightReg}, $zero`);
        emitter.emit(`${endLabel}:`);
        return rightReg;
      } else {
        emitter.emit(`  bne ${resultReg}, $zero, ${trueLabel}`);
        emitter.emit("  nop");
        freeReg(context, resultReg);
        const rightReg = emitConditionValue(node.right, context);
        emitter.emit(`  bne ${rightReg}, $zero, ${trueLabel}`);
        emitter.emit("  nop");
        emitter.emit(`  move ${rightReg}, $zero`);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${trueLabel}:`);
        emitter.emit(`  li ${rightReg}, 1`);
        emitter.emit(`${endLabel}:`);
        return rightReg;
      }
    }

    function emitIntegerConversion(reg, targetType, emitter) {
      switch (targetType) {
        case "bool": emitter.emit(`  sltu ${reg}, $zero, ${reg}`); break;
        case "char": case "unsigned char": emitter.emit(`  andi ${reg}, ${reg}, 0xff`); break;
        case "unsigned short": emitter.emit(`  andi ${reg}, ${reg}, 0xffff`); break;
        case "short": case "signed char": {
          const shift = targetType === "short" ? 16 : 24;
          emitter.emit(`  sll ${reg}, ${reg}, ${shift}`);
          emitter.emit(`  sra ${reg}, ${reg}, ${shift}`);
          break;
        }
      }
    }

    function emitBinaryOperation(operator, resultReg, rightReg, emitter, nodeForError = null) {
      const unsigned = nodeForError?.unsignedOperation === true;
      const compare = unsigned ? "sltu" : "slt";
      switch (operator) {
        case "+":
          emitter.emit(`  addu ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "-":
          emitter.emit(`  subu ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "*":
          emitter.emit(`  mul ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "/":
        case "%": {
          const label = operator === "/" ? "div" : "mod";
          const safe = emitter.createLabel(label + "_safe");
          emitter.emit(`  bne ${rightReg}, $zero, ${safe}`);
          emitter.emit("  nop");
          emitter.emit("  break 7");
          emitter.emit(`${safe}:`);
          if (!unsigned) {
            const noOverflow = emitter.createLabel(label + "_overflow_safe");
            emitter.emit("  li $t8, -1");
            emitter.emit(`  bne ${rightReg}, $t8, ${noOverflow}`);
            emitter.emit("  nop");
            emitter.emit("  li $t8, -2147483648");
            emitter.emit(`  bne ${resultReg}, $t8, ${noOverflow}`);
            emitter.emit("  nop");
            emitter.emit("  break 6");
            emitter.emit(`${noOverflow}:`);
          }
          emitter.emit(`  ${unsigned ? "divu" : "div"} ${resultReg}, ${rightReg}`);
          emitter.emit(`  ${operator === "/" ? "mflo" : "mfhi"} ${resultReg}`);
          break;
        }
        case "&":
          emitter.emit(`  and ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "|":
          emitter.emit(`  or ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "^":
          emitter.emit(`  xor ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "<<":
          {
            const shiftOkLabel = emitter.createLabel("shift_count_ok");
            emitter.emit(`  sltiu $t8, ${rightReg}, 32`);
            emitter.emit(`  bne $t8, $zero, ${shiftOkLabel}`);
            emitter.emit("  nop");
            emitAbortProgram(emitter, 11);
            emitter.emit(`${shiftOkLabel}:`);
          }
          emitter.emit(`  sllv ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case ">>":
          {
            const shiftOkLabel = emitter.createLabel("shift_count_ok");
            emitter.emit(`  sltiu $t8, ${rightReg}, 32`);
            emitter.emit(`  bne $t8, $zero, ${shiftOkLabel}`);
            emitter.emit("  nop");
            emitAbortProgram(emitter, 11);
            emitter.emit(`${shiftOkLabel}:`);
          }
          emitter.emit(`  ${unsigned ? "srlv" : "srav"} ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "==":
          emitter.emit(`  xor ${resultReg}, ${resultReg}, ${rightReg}`);
          emitter.emit(`  sltiu ${resultReg}, ${resultReg}, 1`);
          break;
        case "!=":
          emitter.emit(`  xor ${resultReg}, ${resultReg}, ${rightReg}`);
          emitter.emit(`  sltu ${resultReg}, $zero, ${resultReg}`);
          break;
        case "<":
          emitter.emit(`  ${compare} ${resultReg}, ${resultReg}, ${rightReg}`);
          break;
        case "<=":
          emitter.emit(`  ${compare} ${resultReg}, ${rightReg}, ${resultReg}`);
          emitter.emit(`  xori ${resultReg}, ${resultReg}, 1`);
          break;
        case ">":
          emitter.emit(`  ${compare} ${resultReg}, ${rightReg}, ${resultReg}`);
          break;
        case ">=":
          emitter.emit(`  ${compare} ${resultReg}, ${resultReg}, ${rightReg}`);
          emitter.emit(`  xori ${resultReg}, ${resultReg}, 1`);
          break;
        default:
          throw createDiagnostic(translateText("Unsupported binary operator '{operator}'.", { operator }), nodeForError, "codegen");
      }
    }

    function emitArithmeticBinary(node, context) {
      const emitter = context.emitter;
      const leftReg = emitExpression(node.left, context);
      const slot = acquireTempSlot(context, node);
      emitter.emit(`  sw ${leftReg}, ${tempSlotOffset(context, slot)}($fp)`);
      freeReg(context, leftReg);
      const rightReg = emitExpression(node.right, context);
      const resultReg = allocReg(context, node);
      emitter.emit(`  lw ${resultReg}, ${tempSlotOffset(context, slot)}($fp)`);
      releaseTempSlot(context);

      if (Number.isFinite(node.pointerArithmeticBytes) && (node.pointerArithmeticBytes | 0) > 0) {
        const strideBytes = Math.max(1, Number(node.pointerArithmeticBytes) | 0);
        const scaleReg = node.pointerArithmeticBase === "right" ? resultReg : rightReg;
        if (strideBytes === 4) {
          emitter.emit(`  sll ${scaleReg}, ${scaleReg}, 2`);
        } else if (strideBytes !== 1) {
          emitter.emit(`  li $t8, ${strideBytes}`);
          emitter.emit(`  mul ${scaleReg}, ${scaleReg}, $t8`);
        }
        if (node.pointerArithmeticBase === "right") {
          if (node.operator === "+") emitter.emit(`  addu ${resultReg}, ${rightReg}, ${resultReg}`);
          else emitter.emit(`  subu ${resultReg}, ${rightReg}, ${resultReg}`);
        } else {
          emitBinaryOperation(node.operator, resultReg, rightReg, emitter, node);
        }
        freeReg(context, rightReg);
        return resultReg;
      }

      emitBinaryOperation(node.operator, resultReg, rightReg, emitter, node);

      if (node.pointerDifferenceBytes > 1) {
        emitter.emit(`  li ${rightReg}, ${node.pointerDifferenceBytes}`);
        emitter.emit(`  div ${resultReg}, ${rightReg}`);
        emitter.emit(`  mflo ${resultReg}`);
      }

      freeReg(context, rightReg);
      return resultReg;
    }

    // For by-value records, stage the argument representation directly in its
    // o32 stack homes. Nested calls grow the stack below this area and a record
    // spanning $a3 and the stack remains contiguous in memory.
    function emitRecordCall(node, context) {
      const emitter = context.emitter;
      const recParamTypes = Array.isArray(node.wideParamTypes) ? node.wideParamTypes : [];
      const totalWords = node.args.reduce((sum, arg, i) => {
        const record = node.recordArguments[i];
        if (record) return sum + alignTo(record.sizeBytes, 4) / 4;
        const paramType = normalizeTypeName(recParamTypes[i] || arg?.inferredType || "int");
        return sum + (isWideInteger(paramType) || isDoubleType(paramType) ? 2 : 1);
      }, Number.isFinite(node.recordResultSlot) ? 1 : 0);
      const areaBytes = alignTo(Math.max(4, totalWords) * 4, 8);
      emitAddressOffset(emitter, "$sp", "$sp", -areaBytes);
      let offset = 0;
      if (Number.isFinite(node.recordResultSlot)) {
        emitAddressOffset(emitter, "$t9", "$fp", node.recordResultSlot * 4);
        emitter.emit("  sw $t9, 0($sp)");
        offset = 4;
      }
      node.args.forEach((arg, i) => {
        const record = node.recordArguments[i];
        const paramType = normalizeTypeName(recParamTypes[i] || arg?.inferredType || "int");
        if (!record && isWideInteger(paramType)) {
          const [lo, hi] = emitWideExpression(arg, context);
          emitter.emit(`  sw ${lo}, ${offset}($sp)`);
          emitter.emit(`  sw ${hi}, ${offset + 4}($sp)`);
          freeReg(context, lo);
          freeReg(context, hi);
          offset += 8;
          return;
        }
        if (!record && isDoubleType(paramType)) {
          emitFloatToCop1(arg, context, "double");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${offset}($sp)`);
          emitter.emit("  mfc1 $t8, $f1");
          emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          offset += 8;
          return;
        }
        if (!record && isFloatType(paramType)) {
          emitFloatToCop1(arg, context, "float");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${offset}($sp)`);
          offset += 4;
          return;
        }
        const reg = emitExpression(arg, context);
        if (record) {
          const width = alignTo(record.sizeBytes, 4);
          if (width !== record.sizeBytes) emitter.emit(`  sw $zero, ${offset + width - 4}($sp)`);
          emitStructCopy(reg, "$sp", offset, record.sizeBytes, record.alignBytes, context, arg);
          offset += width;
        } else {
          emitter.emit(`  sw ${reg}, ${offset}($sp)`);
          offset += 4;
        }
        freeReg(context, reg);
      });
      const callee = node.callIndirect ? emitExpression(node.indirectCallee, context) : null;
      for (let i = 0; i < Math.min(totalWords, 4); i++) emitter.emit(`  lw $a${i}, ${i * 4}($sp)`);
      emitter.emit(callee ? `  jalr ${callee}` : `  jal ${node.callee}`);
      emitter.emit("  nop");
      freeReg(context, callee);
      emitAddressOffset(emitter, "$sp", "$sp", areaBytes);
      const result = allocReg(context, node);
      emitter.emit(`  move ${result}, $v0`);
      return result;
    }

    function emitWideCall(node, context) {
      const emitter = context.emitter;
      const args = Array.isArray(node.args) ? node.args : [];
      const paramTypes = Array.isArray(node.wideParamTypes) ? node.wideParamTypes : [];
      const paramKinds = Array.isArray(node.signature?.paramKinds) ? node.signature.paramKinds : [];
      const records = Array.isArray(node.recordArguments) ? node.recordArguments : null;
      const isArrayArg = (i) => !node.signature?.intrinsic && paramKinds[i] === "array";
      const totalWords = args.reduce((sum, arg, i) => {
        if (isArrayArg(i)) return sum + 2;
        const record = records ? records[i] : null;
        if (record) return sum + alignTo(record.sizeBytes, 4) / 4;
        const t = normalizeTypeName(paramTypes[i] || arg?.inferredType || "int");
        return sum + (isWideInteger(t) || isDoubleType(t) ? 2 : 1);
      }, 0);
      const areaBytes = alignTo(Math.max(4, totalWords) * 4, 8);
      emitAddressOffset(emitter, "$sp", "$sp", -areaBytes);
      let offset = 0;
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        const record = records ? records[i] : null;
        const t = normalizeTypeName(paramTypes[i] || arg?.inferredType || "int");
        if (isArrayArg(i)) {
          const ptrReg = emitExpression(arg, context);
          emitter.emit(`  sw ${ptrReg}, ${offset}($sp)`);
          const shape = normalizeArrayShape(arg?.arrayShape || arg?.remainingShape, []);
          const knownBound = arg?.type === "index" && shape[0] > 0 ? shape[0] : arg?.boundLength;
          if (Number.isFinite(knownBound) && knownBound >= 0) {
            emitter.emit(`  li $t8, ${knownBound | 0}`);
            emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          } else if (Number.isFinite(arg?.boundSlot)) {
            emitter.emit(`  lw $t8, ${(arg.boundSlot | 0) * 4}($fp)`);
            emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          } else if (arg?.symbolKind === "pointer" && !arg?.asArrayReference) {
            emitter.emit(`  sw $zero, ${offset + 4}($sp)`);
          } else if (shape[0] >= 0) {
            emitter.emit(`  li $t8, ${shape[0] | 0}`);
            emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          } else {
            emitter.emit(`  lw $t8, -4(${ptrReg})`);
            emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          }
          freeReg(context, ptrReg);
          offset += 8;
        } else if (record) {
          const reg = emitExpression(arg, context);
          const width = alignTo(record.sizeBytes, 4);
          if (width !== record.sizeBytes) emitter.emit(`  sw $zero, ${offset + width - 4}($sp)`);
          emitStructCopy(reg, "$sp", offset, record.sizeBytes, record.alignBytes, context, arg);
          freeReg(context, reg);
          offset += width;
        } else if (isDoubleType(t)) {
          emitFloatToCop1(arg, context, "double");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${offset}($sp)`);
          emitter.emit("  mfc1 $t8, $f1");
          emitter.emit(`  sw $t8, ${offset + 4}($sp)`);
          offset += 8;
        } else if (isWideInteger(t)) {
          const [lo, hi] = emitWideExpression(arg, context);
          emitter.emit(`  sw ${lo}, ${offset}($sp)`);
          emitter.emit(`  sw ${hi}, ${offset + 4}($sp)`);
          freeReg(context, lo);
          freeReg(context, hi);
          offset += 8;
        } else if (isFloatType(t)) {
          emitFloatToCop1(arg, context, "float");
          emitter.emit("  mfc1 $t8, $f0");
          emitter.emit(`  sw $t8, ${offset}($sp)`);
          offset += 4;
        } else {
          const reg = emitExpression(arg, context);
          emitter.emit(`  sw ${reg}, ${offset}($sp)`);
          freeReg(context, reg);
          offset += 4;
        }
      }
      const callee = node.callIndirect ? emitExpression(node.indirectCallee, context) : null;
      for (let i = 0; i < Math.min(totalWords, 4); i += 1) {
        emitter.emit(`  lw $a${i}, ${i * 4}($sp)`);
      }
      emitter.emit(callee ? `  jalr ${callee}` : `  jal ${node.callee}`);
      emitter.emit("  nop");
      freeReg(context, callee);
      emitAddressOffset(emitter, "$sp", "$sp", areaBytes);
    }

    function emitCallExpression(node, context) {
      const emitter = context.emitter;
      const signature = node.signature || null;
      if (!signature) throw createDiagnostic(translateText("Unknown call target '{value}'.", { value: node.callee || "__indirect_call" }), node, "codegen");

      if (signature.intrinsic) {
        return emitIntrinsicCall(node, context);
      }
      if (node.recordArguments) return emitRecordCall(node, context);
      if (node.hasWideArgs) {
        emitWideCall(node, context);
        const result = allocReg(context, node);
        emitter.emit(`  move ${result}, $v0`);
        return result;
      }

      const args = Array.isArray(node.args) ? node.args : [];
      const argSlots = [];

      const emitRuntimeArrayBoundReg = (argNode, explicitReg) => {
        // Index nodes carry the bounds used to reach them as well as their own shape.
        const shape = normalizeArrayShape(argNode?.arrayShape || argNode?.remainingShape, []);
        const knownBound = argNode?.type === "index" && shape[0] > 0 ? shape[0] : argNode?.boundLength;
        if (Number.isFinite(knownBound) && knownBound >= 0) {
          const reg = allocReg(context, node);
          emitter.emit(`  li ${reg}, ${knownBound | 0}`);
          return reg;
        }
        if (Number.isFinite(argNode?.boundSlot)) {
          const reg = allocReg(context, node);
          emitter.emit(`  lw ${reg}, ${(argNode.boundSlot | 0) * 4}($fp)`);
          return reg;
        }
        if (argNode?.symbolKind === "pointer" && !argNode?.asArrayReference) {
          const reg = allocReg(context, node);
          emitter.emit(`  li ${reg}, 0`);
          return reg;
        }
        const reg = allocReg(context, node);
        emitter.emit(shape[0] >= 0 ? `  li ${reg}, ${shape[0] | 0}` : `  lw ${reg}, -4(${explicitReg})`);
        return reg;
      };

      for (let i = 0; i < args.length; i += 1) {
        const argReg = emitExpression(args[i], context);
        const paramKind = normalizeParamKind(signature.paramKinds?.[i]);
        const boundReg = (paramKind === "array" || paramKind === "address")
          ? emitRuntimeArrayBoundReg(args[i], argReg)
          : null;

        const valueSlot = acquireTempSlot(context, node);
        emitter.emit(`  sw ${argReg}, ${tempSlotOffset(context, valueSlot)}($fp)`);
        freeReg(context, argReg);
        argSlots.push(valueSlot);

        if (boundReg) {
          const boundSlot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${boundReg}, ${tempSlotOffset(context, boundSlot)}($fp)`);
          freeReg(context, boundReg);
          argSlots.push(boundSlot);
        }
      }

      let calleeSlot = null;
      if (node.callIndirect === true) {
        const calleeNode = node.indirectCallee || node.calleeExpr || null;
        if (!calleeNode) throw createDiagnostic("Missing indirect call target.", node, "codegen");
        const calleeReg = emitExpression(calleeNode, context);
        calleeSlot = acquireTempSlot(context, node);
        emitter.emit(`  sw ${calleeReg}, ${tempSlotOffset(context, calleeSlot)}($fp)`);
        freeReg(context, calleeReg);
      }

      const registerArgCount = Math.min(argSlots.length, 4);
      for (let i = 0; i < registerArgCount; i += 1) {
        emitter.emit(`  lw $a${i}, ${tempSlotOffset(context, argSlots[i])}($fp)`);
      }

      const stackArgCount = Math.max(0, argSlots.length - 4);
      const homeBytes = signature.variadic ? 16 : 0;
      const stackArgBytes = alignTo(homeBytes + stackArgCount * 4, 8);
      if (stackArgBytes > 0) {
        emitter.emit(`  addiu $sp, $sp, -${stackArgBytes}`);
        for (let i = 4; i < argSlots.length; i += 1) {
          const stackOffset = homeBytes + (i - 4) * 4;
          emitter.emit(`  lw $t0, ${tempSlotOffset(context, argSlots[i])}($fp)`);
          emitter.emit(`  sw $t0, ${stackOffset}($sp)`);
        }
      }
      if (node.callIndirect === true) {
        emitter.emit(`  lw $t0, ${tempSlotOffset(context, calleeSlot)}($fp)`);
        emitter.emit("  jalr $t0");
        emitter.emit("  nop");
      } else {
        emitter.emit(`  jal ${node.callee}`);
        emitter.emit("  nop");
      }
      if (stackArgBytes > 0) {
        emitter.emit(`  addiu $sp, $sp, ${stackArgBytes}`);
      }

      for (let i = argSlots.length - 1; i >= 0; i -= 1) {
        releaseTempSlot(context);
      }
      if (calleeSlot != null) {
        releaseTempSlot(context);
      }

      const resultReg = allocReg(context, node);
      emitter.emit(`  move ${resultReg}, $v0`);
      return resultReg;
    }

    function emitIntrinsicCall(node, context) {
      const emitter = context.emitter;
      const args = Array.isArray(node.args) ? node.args : [];
      const stashArgs = () => {
        const slots = [];
        for (let i = 0; i < args.length; i += 1) {
          const argReg = emitExpression(args[i], context);
          const slot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${argReg}, ${tempSlotOffset(context, slot)}($fp)`);
          freeReg(context, argReg);
          slots.push(slot);
        }
        return slots;
      };
      const loadStashedArgs = (slots, registers) => {
        for (let i = 0; i < Math.min(slots.length, registers.length); i += 1) {
          emitter.emit(`  lw ${registers[i]}, ${tempSlotOffset(context, slots[i])}($fp)`);
        }
      };
      const releaseStashedArgs = (slots) => {
        for (let i = slots.length - 1; i >= 0; i -= 1) releaseTempSlot(context);
      };
      const emitVoidResult = () => {
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $zero`);
        return resultReg;
      };
      const storeWordToAddress = (valueReg, addressReg) => {
        emitter.emit(`  sw ${valueReg}, 0(${addressReg})`);
      };
      const emitGenericSyscallIntrinsic = (serviceNumber, options = {}) => {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1", "$a2", "$a3"]);
        const stackArgCount = Math.max(0, slots.length - 4);
        const stackArgBytes = stackArgCount * 4;
        if (stackArgBytes > 0) {
          emitter.emit(`  addiu $sp, $sp, -${stackArgBytes}`);
          for (let i = 4; i < slots.length; i += 1) {
            emitter.emit(`  lw $t0, ${tempSlotOffset(context, slots[i])}($fp)`);
            emitter.emit(`  sw $t0, ${(i - 4) * 4}($sp)`);
          }
        }
        emitter.emit(`  li $v0, ${serviceNumber | 0}`);
        emitter.emit("  syscall");
        if (stackArgBytes > 0) {
          emitter.emit(`  addiu $sp, $sp, ${stackArgBytes}`);
        }
        releaseStashedArgs(slots);
        if (options.returnKind === "void") return emitVoidResult();
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, ${options.resultRegister || "$v0"}`);
        return resultReg;
      };
      if (node.callee === "print_int") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 1");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "print_char") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 11");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "print_string") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 4");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "read_int") {
        emitter.emit("  li $v0, 5");
        emitter.emit("  syscall");
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "read_char" || node.callee === "getchar") {
        emitter.emit("  li $v0, 12");
        emitter.emit("  syscall");
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "print_bool") {
        const argReg = emitExpression(args[0], context);
        const trueLabel = emitter.createLabel("print_bool_true");
        const endLabel = emitter.createLabel("print_bool_end");
        const falseStringLabel = emitter.internStringLiteral("false");
        const trueStringLabel = emitter.internStringLiteral("true");
        emitter.emit(`  bne ${argReg}, $zero, ${trueLabel}`);
        emitter.emit("  nop");
        emitter.emit(`  la $a0, ${falseStringLabel}`);
        emitter.emit("  li $v0, 4");
        emitter.emit("  syscall");
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${trueLabel}:`);
        emitter.emit(`  la $a0, ${trueStringLabel}`);
        emitter.emit("  li $v0, 4");
        emitter.emit("  syscall");
        emitter.emit(`${endLabel}:`);
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "print_hex" || node.callee === "print_binary" || node.callee === "print_unsigned") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        if (node.callee === "print_hex") emitter.emit("  li $v0, 34");
        else if (node.callee === "print_binary") emitter.emit("  li $v0, 35");
        else emitter.emit("  li $v0, 36");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "print_float") {
        emitFloatToCop1(args[0], context, "float");
        emitter.emit("  mov.s $f12, $f0");
        emitter.emit("  li $v0, 2");
        emitter.emit("  syscall");
        return emitVoidResult();
      }
      if (node.callee === "print_double") {
        emitFloatToCop1(args[0], context, "double");
        emitter.emit("  mov.d $f12, $f0");
        emitter.emit("  li $v0, 3");
        emitter.emit("  syscall");
        return emitVoidResult();
      }
      if (node.callee === "read_float") {
        emitter.emit("  li $v0, 6");
        emitter.emit("  syscall");
        const resultReg = allocReg(context, node);
        emitter.emit(`  mfc1 ${resultReg}, $f0`);
        return resultReg;
      }
      if (node.callee === "print_float_bits") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  mtc1 ${argReg}, $f12`);
        emitter.emit("  li $v0, 2");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "print_double_bits") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  mtc1 $a0, $f12");
        emitter.emit("  mtc1 $a1, $f13");
        emitter.emit("  li $v0, 3");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "read_string") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 8");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "read_float_bits") {
        emitter.emit("  li $v0, 6");
        emitter.emit("  syscall");
        const resultReg = allocReg(context, node);
        emitter.emit(`  mfc1 ${resultReg}, $f0`);
        return resultReg;
      }
      if (node.callee === "read_double_bits") {
        const lowAddressReg = emitExpression(args[0], context);
        const highAddressReg = emitExpression(args[1], context);
        const scratchReg = allocReg(context, node);
        emitter.emit("  li $v0, 7");
        emitter.emit("  syscall");
        emitter.emit(`  mfc1 ${scratchReg}, $f0`);
        storeWordToAddress(scratchReg, lowAddressReg);
        emitter.emit(`  mfc1 ${scratchReg}, $f1`);
        storeWordToAddress(scratchReg, highAddressReg);
        freeReg(context, scratchReg);
        freeReg(context, highAddressReg);
        freeReg(context, lowAddressReg);
        return emitVoidResult();
      }
      if (node.callee === "sbrk") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 9");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "__wm_setjmp") {
        const envReg = emitExpression(args[0], context);
        const resumeLabel = emitter.createLabel("sj_ret");
        emitter.emit(`  move $t8, ${envReg}`);
        freeReg(context, envReg);
        for (let r = 0; r <= 7; r += 1) {
          emitter.emit(`  sw $s${r}, ${r * 4}($t8)`);
        }
        emitter.emit("  sw $fp, 32($t8)");
        emitter.emit("  sw $sp, 36($t8)");
        emitter.emit(`  la $t9, ${resumeLabel}`);
        emitter.emit("  sw $t9, 40($t8)");
        emitter.emit("  move $v0, $zero");
        emitter.emit(`${resumeLabel}:`);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "__wm_longjmp") {
        const envReg = emitExpression(args[0], context);
        const envSlot = acquireTempSlot(context, node);
        emitter.emit(`  sw ${envReg}, ${tempSlotOffset(context, envSlot)}($fp)`);
        freeReg(context, envReg);
        const valReg = emitExpression(args[1], context);
        const nonZeroLabel = emitter.createLabel("lj_nz");
        emitter.emit(`  move $v0, ${valReg}`);
        freeReg(context, valReg);
        emitter.emit(`  bne $v0, $zero, ${nonZeroLabel}`);
        emitter.emit("  nop");
        emitter.emit("  li $v0, 1");
        emitter.emit(`${nonZeroLabel}:`);
        emitter.emit(`  lw $t8, ${tempSlotOffset(context, envSlot)}($fp)`);
        releaseTempSlot(context);
        for (let r = 0; r <= 7; r += 1) {
          emitter.emit(`  lw $s${r}, ${r * 4}($t8)`);
        }
        emitter.emit("  lw $fp, 32($t8)");
        emitter.emit("  lw $sp, 36($t8)");
        emitter.emit("  lw $ra, 40($t8)");
        emitter.emit("  jr $ra");
        emitter.emit("  nop");
        return emitVoidResult();
      }
      if (node.callee === "exit0") {
        emitter.emit("  li $v0, 10");
        emitter.emit("  syscall");
        return emitVoidResult();
      }
      if (node.callee === "exit") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 17");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "sleep_ms") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 32");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "time_low" || node.callee === "time_high") {
        emitter.emit("  li $v0, 30");
        emitter.emit("  syscall");
        const resultReg = allocReg(context, node);
        if (node.callee === "time_low") emitter.emit(`  move ${resultReg}, $a0`);
        else emitter.emit(`  move ${resultReg}, $a1`);
        return resultReg;
      }
      if (node.callee === "time_now") {
        const lowAddressReg = emitExpression(args[0], context);
        const highAddressReg = emitExpression(args[1], context);
        emitter.emit("  li $v0, 30");
        emitter.emit("  syscall");
        storeWordToAddress("$a0", lowAddressReg);
        storeWordToAddress("$a1", highAddressReg);
        freeReg(context, highAddressReg);
        freeReg(context, lowAddressReg);
        return emitVoidResult();
      }
      if (node.callee === "midi_out" || node.callee === "midi_out_sync") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1", "$a2", "$a3"]);
        if (node.callee === "midi_out") emitter.emit("  li $v0, 31");
        else emitter.emit("  li $v0, 33");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "rand_seed") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 40");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "rand_int") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 41");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $a0`);
        return resultReg;
      }
      if (node.callee === "rand_int_range") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 42");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $a0`);
        return resultReg;
      }
      if (node.callee === "rand_float_bits") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 43");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  mfc1 ${resultReg}, $f0`);
        return resultReg;
      }
      if (node.callee === "rand_double_bits") {
        const streamReg = emitExpression(args[0], context);
        const lowAddressReg = emitExpression(args[1], context);
        const highAddressReg = emitExpression(args[2], context);
        const scratchReg = allocReg(context, node);
        emitter.emit(`  move $a0, ${streamReg}`);
        emitter.emit("  li $v0, 44");
        emitter.emit("  syscall");
        emitter.emit(`  mfc1 ${scratchReg}, $f0`);
        storeWordToAddress(scratchReg, lowAddressReg);
        emitter.emit(`  mfc1 ${scratchReg}, $f1`);
        storeWordToAddress(scratchReg, highAddressReg);
        freeReg(context, scratchReg);
        freeReg(context, highAddressReg);
        freeReg(context, lowAddressReg);
        freeReg(context, streamReg);
        return emitVoidResult();
      }
      if (node.callee === "fd_open" || node.callee === "fd_read" || node.callee === "fd_write") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1", "$a2"]);
        if (node.callee === "fd_open") emitter.emit("  li $v0, 13");
        else if (node.callee === "fd_read") emitter.emit("  li $v0, 14");
        else emitter.emit("  li $v0, 15");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "fd_close") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 16");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        return emitVoidResult();
      }
      if (node.callee === "confirm_dialog") {
        const argReg = emitExpression(args[0], context);
        emitter.emit(`  move $a0, ${argReg}`);
        emitter.emit("  li $v0, 50");
        emitter.emit("  syscall");
        freeReg(context, argReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $a0`);
        return resultReg;
      }
      if (node.callee === "input_dialog_int") {
        const messageReg = emitExpression(args[0], context);
        const statusAddressReg = emitExpression(args[1], context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit("  li $v0, 51");
        emitter.emit("  syscall");
        storeWordToAddress("$a1", statusAddressReg);
        freeReg(context, statusAddressReg);
        freeReg(context, messageReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $a0`);
        return resultReg;
      }
      if (node.callee === "input_dialog_float_bits") {
        const messageReg = emitExpression(args[0], context);
        const statusAddressReg = emitExpression(args[1], context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit("  li $v0, 52");
        emitter.emit("  syscall");
        storeWordToAddress("$a1", statusAddressReg);
        freeReg(context, statusAddressReg);
        freeReg(context, messageReg);
        const resultReg = allocReg(context, node);
        emitter.emit(`  mfc1 ${resultReg}, $f0`);
        return resultReg;
      }
      if (node.callee === "input_dialog_double_bits") {
        const messageReg = emitExpression(args[0], context);
        const lowAddressReg = emitExpression(args[1], context);
        const highAddressReg = emitExpression(args[2], context);
        const statusAddressReg = emitExpression(args[3], context);
        const scratchReg = allocReg(context, node);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit("  li $v0, 53");
        emitter.emit("  syscall");
        storeWordToAddress("$a1", statusAddressReg);
        emitter.emit(`  mfc1 ${scratchReg}, $f0`);
        storeWordToAddress(scratchReg, lowAddressReg);
        emitter.emit(`  mfc1 ${scratchReg}, $f1`);
        storeWordToAddress(scratchReg, highAddressReg);
        freeReg(context, scratchReg);
        freeReg(context, statusAddressReg);
        freeReg(context, highAddressReg);
        freeReg(context, lowAddressReg);
        freeReg(context, messageReg);
        return emitVoidResult();
      }
      if (node.callee === "input_dialog_string") {
        const messageReg = emitExpression(args[0], context);
        const bufferAddressReg = emitExpression(args[1], context);
        const maxLengthReg = emitExpression(args[2], context);
        const statusAddressReg = emitExpression(args[3], context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit(`  move $a1, ${bufferAddressReg}`);
        emitter.emit(`  move $a2, ${maxLengthReg}`);
        emitter.emit("  li $v0, 54");
        emitter.emit("  syscall");
        storeWordToAddress("$a1", statusAddressReg);
        freeReg(context, statusAddressReg);
        freeReg(context, maxLengthReg);
        freeReg(context, bufferAddressReg);
        freeReg(context, messageReg);
        return emitVoidResult();
      }
      if (node.callee === "message_dialog") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 55");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "message_dialog_int") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 56");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "message_dialog_float_bits") {
        const messageReg = emitExpression(args[0], context);
        const bitsReg = emitExpression(args[1], context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit(`  mtc1 ${bitsReg}, $f12`);
        emitter.emit("  li $v0, 57");
        emitter.emit("  syscall");
        freeReg(context, bitsReg);
        freeReg(context, messageReg);
        return emitVoidResult();
      }
      if (node.callee === "message_dialog_double_bits") {
        const messageReg = emitExpression(args[0], context);
        const lowBitsReg = emitExpression(args[1], context);
        const highBitsReg = emitExpression(args[2], context);
        emitter.emit(`  move $a0, ${messageReg}`);
        emitter.emit(`  mtc1 ${lowBitsReg}, $f12`);
        emitter.emit(`  mtc1 ${highBitsReg}, $f13`);
        emitter.emit("  li $v0, 58");
        emitter.emit("  syscall");
        freeReg(context, highBitsReg);
        freeReg(context, lowBitsReg);
        freeReg(context, messageReg);
        return emitVoidResult();
      }
      if (node.callee === "message_dialog_string") {
        const slots = stashArgs();
        loadStashedArgs(slots, ["$a0", "$a1"]);
        emitter.emit("  li $v0, 59");
        emitter.emit("  syscall");
        releaseStashedArgs(slots);
        return emitVoidResult();
      }
      if (node.callee === "__wm_flush") return emitGenericSyscallIntrinsic(60, { returnKind: "void" });
      if (node.callee === "__wm_eof") return emitGenericSyscallIntrinsic(61);
      if (node.callee === "__wm_readline") return emitGenericSyscallIntrinsic(62);
      if (node.callee === "printf" || node.callee === "format") {
        const formatReg = emitExpression(args[0], context);
        const formatSlot = acquireTempSlot(context, node);
        emitter.emit(`  sw ${formatReg}, ${tempSlotOffset(context, formatSlot)}($fp)`);
        const expectedTypes = Array.isArray(node._printfArgTypes) ? node._printfArgTypes : null;
        const varargSlots = [];
        for (let i = 1; i < args.length; i += 1) {
          const expected = expectedTypes ? expectedTypes[i - 1] : null;
          if (expected === "double") {
            emitFloatToCop1(args[i], context, "double");
            const loSlot = acquireTempSlot(context, node);
            const hiSlot = acquireTempSlot(context, node);
            emitter.emit("  mfc1 $t8, $f0");
            emitter.emit(`  sw $t8, ${tempSlotOffset(context, loSlot)}($fp)`);
            emitter.emit("  mfc1 $t8, $f1");
            emitter.emit(`  sw $t8, ${tempSlotOffset(context, hiSlot)}($fp)`);
            varargSlots.push(loSlot, hiSlot);
          } else if (expected === "long long" || expected === "unsigned long long") {
            const [lo, hi] = emitWideExpression(args[i], context);
            const loSlot = acquireTempSlot(context, node);
            const hiSlot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${lo}, ${tempSlotOffset(context, loSlot)}($fp)`);
            emitter.emit(`  sw ${hi}, ${tempSlotOffset(context, hiSlot)}($fp)`);
            freeReg(context, lo);
            freeReg(context, hi);
            varargSlots.push(loSlot, hiSlot);
          } else {
            const argReg = emitExpression(args[i], context);
            const slot = acquireTempSlot(context, node);
            emitter.emit(`  sw ${argReg}, ${tempSlotOffset(context, slot)}($fp)`);
            freeReg(context, argReg);
            varargSlots.push(slot);
          }
        }
        const varargWordCount = varargSlots.length;
        const varargBytes = varargWordCount * 4;
        if (varargBytes > 0) {
          emitter.emit(`  addiu $sp, $sp, -${varargBytes}`);
          for (let i = 0; i < varargSlots.length; i += 1) {
            emitter.emit(`  lw $t0, ${tempSlotOffset(context, varargSlots[i])}($fp)`);
            emitter.emit(`  sw $t0, ${i * 4}($sp)`);
          }
          emitter.emit("  move $a1, $sp");
        } else {
          emitter.emit("  move $a1, $zero");
        }
        emitter.emit(`  lw $t9, ${tempSlotOffset(context, formatSlot)}($fp)`);
        emitter.emit("  move $a0, $t9");
        emitter.emit(`  li $a2, ${varargWordCount | 0}`);
        emitter.emit(`  li $v0, ${node.callee === "printf" ? 63 : 64}`);
        emitter.emit("  syscall");
        if (varargBytes > 0) {
          emitter.emit(`  addiu $sp, $sp, ${varargBytes}`);
        }
        for (let i = varargSlots.length - 1; i >= 0; i -= 1) releaseTempSlot(context);
        releaseTempSlot(context);
        freeReg(context, formatReg);
        if (node.callee === "printf") return emitVoidResult();
        const resultReg = allocReg(context, node);
        emitter.emit(`  move ${resultReg}, $v0`);
        return resultReg;
      }
      if (node.callee === "__wm_file_read") return emitGenericSyscallIntrinsic(65);
      if (node.callee === "__wm_file_closed") return emitGenericSyscallIntrinsic(66);
      if (node.callee === "__wm_file_close") return emitGenericSyscallIntrinsic(67, { returnKind: "void" });
      if (node.callee === "__wm_file_eof") return emitGenericSyscallIntrinsic(68);
      if (node.callee === "__wm_file_readline") return emitGenericSyscallIntrinsic(69);
      if (node.callee === "__wm_args_flag") return emitGenericSyscallIntrinsic(70, { returnKind: "void" });
      if (node.callee === "__wm_args_int") return emitGenericSyscallIntrinsic(71, { returnKind: "void" });
      if (node.callee === "__wm_args_string") return emitGenericSyscallIntrinsic(72, { returnKind: "void" });
      if (node.callee === "__wm_args_parse") return emitGenericSyscallIntrinsic(73);
      if (node.callee === "__wm_string_length") return emitGenericSyscallIntrinsic(74);
      if (node.callee === "__wm_string_charat") return emitGenericSyscallIntrinsic(75);
      if (node.callee === "__wm_string_join") return emitGenericSyscallIntrinsic(76);
      if (node.callee === "__wm_string_sub") return emitGenericSyscallIntrinsic(77);
      if (node.callee === "__wm_string_compare") return emitGenericSyscallIntrinsic(78);
      if (node.callee === "__wm_string_fromint") return emitGenericSyscallIntrinsic(79);
      if (node.callee === "__wm_string_fromchar") return emitGenericSyscallIntrinsic(80);
      if (node.callee === "__wm_string_tolower") return emitGenericSyscallIntrinsic(81);
      if (node.callee === "__wm_string_terminated") return emitGenericSyscallIntrinsic(82);
      if (node.callee === "__wm_string_to_chararray") return emitGenericSyscallIntrinsic(83);
      if (node.callee === "__wm_string_from_chararray") return emitGenericSyscallIntrinsic(84);
      if (node.callee === "__wm_char_chr") return emitGenericSyscallIntrinsic(85);
      if (node.callee === "__wm_parse_bool") return emitGenericSyscallIntrinsic(86);
      if (node.callee === "__wm_parse_int") return emitGenericSyscallIntrinsic(87);
      if (node.callee === "__wm_num_tokens") return emitGenericSyscallIntrinsic(88);
      if (node.callee === "__wm_int_tokens") return emitGenericSyscallIntrinsic(89);
      if (node.callee === "__wm_parse_tokens") return emitGenericSyscallIntrinsic(90);
      if (node.callee === "__wm_parse_ints") return emitGenericSyscallIntrinsic(91);
      if (node.callee === "__wm_int2hex") return emitGenericSyscallIntrinsic(92);
      if (node.callee === "__wm_image_width") return emitGenericSyscallIntrinsic(93);
      if (node.callee === "__wm_image_height") return emitGenericSyscallIntrinsic(94);
      if (node.callee === "__wm_image_create") return emitGenericSyscallIntrinsic(95);
      if (node.callee === "__wm_image_clone") return emitGenericSyscallIntrinsic(96);
      if (node.callee === "__wm_image_subimage") return emitGenericSyscallIntrinsic(97);
      if (node.callee === "__wm_image_load") return emitGenericSyscallIntrinsic(98);
      if (node.callee === "__wm_image_save") return emitGenericSyscallIntrinsic(99, { returnKind: "void" });
      if (node.callee === "__wm_image_data") return emitGenericSyscallIntrinsic(100);
      if (node.callee === "__wm_cstr_terminated") return emitGenericSyscallIntrinsic(101);
      if (node.callee === "__wm_cstr_from_string") return emitGenericSyscallIntrinsic(102);
      if (node.callee === "__wm_string_from_cstr") return emitGenericSyscallIntrinsic(103);
      if (node.callee === "__builtin_expect") {
        return emitExpression(args[0], context);
      }
      if (node.callee === "__builtin_clz") {
        const reg = emitExpression(args[0], context);
        emitter.emit(`  clz ${reg}, ${reg}`);
        return reg;
      }
      if (node.callee === "__builtin_ctz") {
        const reg = emitExpression(args[0], context);
        emitter.emit(`  subu $t8, $zero, ${reg}`);
        emitter.emit(`  and $t8, ${reg}, $t8`);
        emitter.emit("  clz $t8, $t8");
        emitter.emit(`  li ${reg}, 31`);
        emitter.emit(`  subu ${reg}, ${reg}, $t8`);
        return reg;
      }
      if (node.callee === "__builtin_bswap32") {
        const reg = emitExpression(args[0], context);
        emitter.emit(`  srl $t8, ${reg}, 24`);
        emitter.emit(`  srl $t9, ${reg}, 8`);
        emitter.emit("  andi $t9, $t9, 0xff00");
        emitter.emit("  or $t8, $t8, $t9");
        emitter.emit(`  sll $t9, ${reg}, 8`);
        emitter.emit("  lui $at, 0x00ff");
        emitter.emit("  and $t9, $t9, $at");
        emitter.emit("  or $t8, $t8, $t9");
        emitter.emit(`  sll $t9, ${reg}, 24`);
        emitter.emit(`  or ${reg}, $t8, $t9`);
        return reg;
      }
      if (node.callee === "__builtin_unreachable") {
        emitter.emit("  break 0");
        return emitVoidResult();
      }
      if (node.callee === "__sync_synchronize" || node.callee === "__atomic_thread_fence") {
        emitter.emit("  sync");
        return emitVoidResult();
      }
      if (node.callee === "contract_old") {
        const resultReg = allocReg(context, node);
        if (node.contractOldCapture?.record) {
          emitAddressOffset(emitter, resultReg, "$fp", node.contractOldCapture.slot * 4);
        } else if (Number.isFinite(node.contractOldCapture?.slot)) {
          emitter.emit(`  lw ${resultReg}, ${(node.contractOldCapture.slot | 0) * 4}($fp)`);
        } else {
          emitter.emit(`  move ${resultReg}, $zero`);
        }
        return resultReg;
      }
      if (node.callee === "contract_result") {
        const resultReg = allocReg(context, node);
        if (context.contractResultSlot != null) {
          emitter.emit(`  lw ${resultReg}, ${(context.contractResultSlot | 0) * 4}($fp)`);
        } else {
          emitter.emit(`  move ${resultReg}, $v0`);
        }
        return resultReg;
      }
      if (node.callee === "contract_hastag") {
        const valueReg = emitExpression(args[1], context);
        return emitHasTagVoidPointer(valueReg, Number(node.contractHasTagId || 0) | 0, context, node);
      }
      if (node.callee === "contract_length") {
        const resultReg = allocReg(context, node);
        const pointer = node.contractLengthFromHeader ? pointerBound(args[0]) : null;
        const fixedLength = node.contractLength ?? (args[0]?.type === "identifier" ? pointer?.length : null);
        if (Number.isFinite(fixedLength) && fixedLength >= 0) {
          emitter.emit(`  li ${resultReg}, ${fixedLength | 0}`);
        } else if (Number.isFinite(node.contractLengthSlot)) {
          emitter.emit(`  lw ${resultReg}, ${(node.contractLengthSlot | 0) * 4}($fp)`);
        } else if (node.contractLengthFromHeader === true && args[0]) {
          const addressReg = emitExpression(args[0], context);
          if (pointer) emitAbortIfNull(addressReg, context, node, "length_ptr_ok");
          emitLoadPointerBound(pointer || { header: true }, addressReg, resultReg, emitter);
          if (pointer?.optional) emitAbortIfNegative(resultReg, context, node, "length_bound_ok", 5);
          freeReg(context, addressReg);
        } else {
          emitter.emit(`  move ${resultReg}, $zero`);
        }
        return resultReg;
      }
      throw createDiagnostic(translateText("Unsupported intrinsic '{callee}'.", { callee: node.callee }), node, "codegen");
    }
    return generateProgram;
  };
})(typeof window !== "undefined" ? window : globalThis);
