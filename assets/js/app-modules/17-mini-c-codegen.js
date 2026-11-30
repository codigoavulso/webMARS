// Emits MIPS from a semantically checked Mini-C program.
(function registerMiniCCodegen(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createMiniCCodegen) return;

  registry.createMiniCCodegen = function createMiniCCodegen({
    translateText, createDiagnostic, normalizeTypeName, normalizeArrayShape,
    arrayShapeProduct, flattenArrayInitializerElements, stringToByteList, normalizeNativeInteger,
    COMPOUND_ASSIGN_TO_BINARY, VOID_PTR_TAG_MAGIC, isPointerTypeName, isFunctionPointerTypeName,
    isStructTypeName, aggregateTagName, collectStringDefaultWordOffsets, normalizeParamKind, pointerBound,
    walkNode, containsRoutineCall, frameSizeBytes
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
      return Number(staticInit.value) | 0;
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
          const directive = sizeBytes === 1 ? ".byte" : sizeBytes === 2 ? ".half" : ".word";
          emitter.emit(`  ${directive} ${staticInitValueToWord(value, emitter)}`);
          cursor += sizeBytes;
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

    function emitGlobalDeclaration(globalDecl, emitter) {
      if (!globalDecl || typeof globalDecl !== "object") return;
      const label = String(globalDecl.globalLabel || globalDecl.name || "__global");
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
      const alignment = record ? record.alignBytes : Math.min(4, elementBytes);
      if (alignment > 1) emitter.emit(`  .align ${alignment === 2 ? 1 : 2}`);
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

    function collectReachableFunctions(programAst) {
      const functions = Array.isArray(programAst?.functions) ? [...programAst.functions] : [];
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
      const functions = collectReachableFunctions(programAst);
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
          emitGlobalDeclaration(globalDecl, emitter);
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
      emitter.emit(".globl main");
      emitter.emit("");

      const needsAlignedStack = orderedFunctions.some(fn => fn.isVariadic || fn.recordAbi || fn.hasWideObjects);
      orderedFunctions.forEach((fn) => {
        fn._structTable = structTable;
        fn._typedefTable = typedefTable;
        emitFunction(fn, emitter, needsAlignedStack && fn.name === "main");
      });
      return { asm: emitter.toString(), emittedFunctionCount: orderedFunctions.length };
    }

    function emitFunction(fn, emitter, alignEntryStack) {
      if (!fn || typeof fn !== "object" || !fn._bind) return;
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
        returnLabel,
        contractResultSlot: Number.isFinite(bind.contractResultSlot) ? (bind.contractResultSlot | 0) : null,
        structTable: fn._structTable || null,
        typedefTable: fn._typedefTable || null
      };

      emitter.emit(`${fn.name}:`);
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

      if (fn.isVariadic || fn.recordAbi) {
        // In o32 the caller reserves homes for a0-a3 even when fewer than
        // four arguments are supplied. Stack arguments immediately follow.
        for (let i = 0; i < 4; i++) emitter.emit(`  sw $a${i}, ${frameBytes + i * 4}($fp)`);
      }
      const incomingEntries = [];
      if (fn.recordReturn) incomingEntries.push({ slot: fn.recordReturnSlot });
      (fn.params || []).forEach((param) => {
        incomingEntries.push({ slot: param.slot || 0, record: param.recordLayout });
        if (Number.isFinite(param.boundSlot)) incomingEntries.push({ slot: param.boundSlot | 0 });
      });

      let incomingWord = 0;
      incomingEntries.forEach((entry) => {
        const index = incomingWord;
        incomingWord += entry.record ? Math.ceil(entry.record.sizeBytes / 4) : 1;
        const slotOffset = (entry.slot || 0) * 4;
        if (entry.record) {
          const address = allocReg(context, fn);
          emitAddressOffset(emitter, address, "$fp", frameBytes + index * 4);
          emitStructCopy(address, "$fp", slotOffset, entry.record.sizeBytes, entry.record.alignBytes, context, fn);
          freeReg(context, address);
          return;
        }
        if (index < 4) {
          emitter.emit(`  sw $a${index}, ${slotOffset}($fp)`);
          return;
        }
        const incomingOffset = frameBytes + (fn.isVariadic || fn.recordAbi ? index : index - 4) * 4;
        emitter.emit(`  lw $t0, ${incomingOffset}($sp)`);
        emitter.emit(`  sw $t0, ${slotOffset}($fp)`);
      });
      (fn.params || []).forEach((param) => {
        const saveBound = savePointerBound(param, context);
        if (saveBound) saveBound(null, null);
      });

      (bind.contractOldCaptures || []).forEach((capture) => {
        if (!capture || !Number.isFinite(capture.slot)) return;
        const reg = emitExpression(capture.expr, context);
        if (capture.record) {
          emitStructCopy(reg, "$fp", capture.slot * 4, capture.record.sizeBytes, capture.record.alignBytes, context, capture.expr);
        } else {
          emitter.emit(`  sw ${reg}, ${capture.slot * 4}($fp)`);
        }
        freeReg(context, reg);
      });

      (fn.contracts?.requires || []).forEach((expr) => emitContractCheck(expr, context, "require_ok"));

      emitStatement(fn.body, context);

      if (bind.implicitMainZero || (fn.name !== "main" && bind.returnType === "int")) {
        emitter.emit("  move $v0, $zero");
      }
      emitter.emit(`  b ${returnLabel}`);
      emitter.emit("  nop");

      emitter.emit(`${returnLabel}:`);
      if (context.contractResultSlot != null) {
        emitter.emit(`  sw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
      }
      (fn.contracts?.ensures || []).forEach((expr) => emitContractCheck(expr, context, "ensure_ok"));
      if (context.contractResultSlot != null) {
        emitter.emit(`  lw $v0, ${(context.contractResultSlot | 0) * 4}($fp)`);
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
      // sizeof is a multiple of the record's alignment. Either object may be
      // a subobject, so its address only guarantees this width.
      const part = allocReg(context, node);
      const load = alignment === 4 ? "lw" : alignment === 2 ? "lhu" : "lbu";
      const emitter = context.emitter;
      if (sizeBytes / alignment <= 8) {
        for (let i = 0; i < sizeBytes; i += alignment) {
          emitter.emit(`  ${load} ${part}, ${i}(${src})`);
          emitter.emit(`  ${storeOpcode(alignment)} ${part}, ${destOffset + i}(${dest})`);
        }
      } else {
        const end = allocReg(context, node);
        const loop = emitter.createLabel("record_copy");
        emitter.emit(`  move $t8, ${src}`);
        emitAddressOffset(emitter, "$t9", dest, destOffset);
        emitAddressOffset(emitter, end, src, sizeBytes);
        emitter.emit(`${loop}:`);
        emitter.emit(`  ${load} ${part}, 0($t8)`);
        emitter.emit(`  ${storeOpcode(alignment)} ${part}, 0($t9)`);
        emitter.emit(`  addiu $t8, $t8, ${alignment}`);
        emitter.emit(`  addiu $t9, $t9, ${alignment}`);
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
      const offset = node.slot * 4;
      const entries = node._structInit || [];
      for (const entry of entries) {
        const fieldOffset = offset + entry.offsetBytes;
        if (entry.defaultString) {
          emitStoreWordLiteralAtFrame(fieldOffset, context.emitter.internStringLiteral(""), context, node);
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
        (node.statements || []).forEach((stmt) => emitStatement(stmt, context));
        return;
      }
      if (node.type === "empty") {
        return;
      }
      if (node.type === "declaration" || node.type === "array_literal") {
        if (node.storageClass === "static") return;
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
        emitter.emit(`  b ${userLabelName(context, node.label)}`);
        emitter.emit("  nop");
        return;
      }
      if (node.type === "switch") {
        const endLabel = emitter.createLabel("switch_end");
        const sections = Array.isArray(node.sections) ? node.sections : [];
        const sectionLabels = sections.map((unused, index) => emitter.createLabel(`switch_section_${index}`));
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
        const defaultIndex = sections.findIndex((section) => section.isDefault);
        emitter.emit(`  b ${defaultIndex >= 0 ? sectionLabels[defaultIndex] : endLabel}`);
        emitter.emit("  nop");
        const enclosing = context.loopStack[context.loopStack.length - 1] || null;
        context.loopStack.push({ breakLabel: endLabel, continueLabel: enclosing?.continueLabel ?? null });
        sections.forEach((section, index) => {
          emitter.emit(`${sectionLabels[index]}:`);
          (section.statements || []).forEach((inner) => emitStatement(inner, context));
        });
        context.loopStack.pop();
        emitter.emit(`${endLabel}:`);
        return;
      }
      if (node.type === "do_while") {
        const bodyLabel = emitter.createLabel("do_body");
        const continueLabel = emitter.createLabel("do_cond");
        const endLabel = emitter.createLabel("do_end");
        emitter.emit(`${bodyLabel}:`);
        context.loopStack.push({ breakLabel: endLabel, continueLabel });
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
        context.loopStack.push({ breakLabel: endLabel, continueLabel: startLabel });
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
        context.loopStack.push({ breakLabel: endLabel, continueLabel: updateLabel });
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
        emitter.emit(`  b ${loop.breakLabel}`);
        emitter.emit("  nop");
        return;
      }
      if (node.type === "continue") {
        const loop = context.loopStack[context.loopStack.length - 1];
        if (!loop || !loop.continueLabel) throw createDiagnostic("'continue' used outside loop.", node, "codegen");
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
      const indexReg = emitExpression(node.index, context);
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
      freeReg(context, indexReg);
      return addressReg;
    }

    function emitMemberAddress(node, context) {
      const emitter = context.emitter;
      if (!node || node.type !== "member") {
        throw createDiagnostic("Internal compiler error: expected member node.", node, "codegen");
      }
      let baseAddressReg = null;
      if (node.viaPointer === true) {
        baseAddressReg = emitExpression(node.target, context);
        emitAbortIfNull(baseAddressReg, context, node, "member_ptr_ok");
      } else if (node.target?.type === "identifier") {
        baseAddressReg = allocReg(context, node);
        if (node.target.storage === "global") {
          emitter.emit(`  la ${baseAddressReg}, ${node.target.globalLabel}`);
        } else {
          const offset = (node.target.slot || 0) * 4;
          emitAddressOffset(emitter, baseAddressReg, "$fp", offset);
        }
      } else if (node.target?.type === "member") {
        baseAddressReg = emitMemberAddress(node.target, context);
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

    function emitLValueAddress(node, context) {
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
      if (node.type === "member") return emitMemberAddress(node, context);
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
      if (node.type === "cast") return emitWideExpression(node.expression, context);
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
      if (node.type === "comma") {
        freeReg(context, emitDiscardedExpression(node.left, context));
        return emitWideExpression(node.right, context);
      }
      throw createDiagnostic(`64-bit integer '${node.type}' expression is not supported yet.`, node, "codegen");
    }

    function emitDiscardedExpression(node, context) {
      if (!isWideInteger(node?.inferredType)) return emitExpression(node, context);
      const [lo, hi] = emitWideExpression(node, context);
      freeReg(context, hi);
      return lo;
    }

    function emitConditionValue(node, context) {
      if (!isWideInteger(node?.inferredType)) return emitExpression(node, context);
      const [lo, hi] = emitWideExpression(node, context);
      context.emitter.emit(`  or ${lo}, ${lo}, ${hi}`);
      freeReg(context, hi);
      return lo;
    }

    function emitExpression(node, context, saveBound = null) {
      if (!node || typeof node !== "object") return allocReg(context, node);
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
      if (node.type === "sizeof") {
        const sizeReg = allocReg(context, node);
        context.emitter.emit(`  li ${sizeReg}, ${Number(node.sizeofBytes) | 0}`);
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
          return emitLValueAddress(node.argument, context);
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
        if (node.target?.type === "index" || node.target?.type === "member" || (node.target?.type === "unary" && node.target.operator === "*")) {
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
        const emitCompoundResult = (resultReg, rightReg) => {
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
              return resultReg;
            }
            const offset = (node.target.slot || 0) * 4;
            resultReg = allocReg(context, node);
            emitLoadFromAddress(resultReg, "$fp", node.target, emitter, offset);
            const rightReg = emitExpression(node.value, context);
            emitCompoundResult(resultReg, rightReg);
            freeReg(context, rightReg);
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
        if (node.target?.type === "index" || node.target?.type === "member" || (node.target?.type === "unary" && node.target.operator === "*")) {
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
        const rightReg = emitConditionValue(node.right, context);
        emitter.emit(`  beq ${rightReg}, $zero, ${falseLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${trueLabel}:`);
        emitter.emit(`  li ${resultReg}, 1`);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${falseLabel}:`);
        emitter.emit(`  move ${resultReg}, $zero`);
        emitter.emit(`${endLabel}:`);
        freeReg(context, rightReg);
      } else {
        emitter.emit(`  bne ${resultReg}, $zero, ${trueLabel}`);
        emitter.emit("  nop");
        const rightReg = emitConditionValue(node.right, context);
        emitter.emit(`  bne ${rightReg}, $zero, ${trueLabel}`);
        emitter.emit("  nop");
        emitter.emit(`  move ${resultReg}, $zero`);
        emitter.emit(`  b ${endLabel}`);
        emitter.emit("  nop");
        emitter.emit(`${trueLabel}:`);
        emitter.emit(`  li ${resultReg}, 1`);
        emitter.emit(`${endLabel}:`);
        freeReg(context, rightReg);
      }

      return resultReg;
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
      const areaBytes = alignTo(Math.max(4, node.argumentWords) * 4, 8);
      emitAddressOffset(emitter, "$sp", "$sp", -areaBytes);
      let offset = 0;
      if (Number.isFinite(node.recordResultSlot)) {
        emitAddressOffset(emitter, "$t9", "$fp", node.recordResultSlot * 4);
        emitter.emit("  sw $t9, 0($sp)");
        offset = 4;
      }
      node.args.forEach((arg, i) => {
        const reg = emitExpression(arg, context);
        const record = node.recordArguments[i];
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
      for (let i = 0; i < Math.min(node.argumentWords, 4); i++) emitter.emit(`  lw $a${i}, ${i * 4}($sp)`);
      emitter.emit(callee ? `  jalr ${callee}` : `  jal ${node.callee}`);
      emitter.emit("  nop");
      freeReg(context, callee);
      emitAddressOffset(emitter, "$sp", "$sp", areaBytes);
      const result = allocReg(context, node);
      emitter.emit(`  move ${result}, $v0`);
      return result;
    }

    function emitCallExpression(node, context) {
      const emitter = context.emitter;
      const signature = node.signature || null;
      if (!signature) throw createDiagnostic(translateText("Unknown call target '{value}'.", { value: node.callee || "__indirect_call" }), node, "codegen");

      if (signature.intrinsic) {
        return emitIntrinsicCall(node, context);
      }
      if (node.recordArguments) return emitRecordCall(node, context);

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
        const varargCount = Math.max(0, args.length - 1);
        const varargSlots = [];
        for (let i = 1; i < args.length; i += 1) {
          const argReg = emitExpression(args[i], context);
          const slot = acquireTempSlot(context, node);
          emitter.emit(`  sw ${argReg}, ${tempSlotOffset(context, slot)}($fp)`);
          freeReg(context, argReg);
          varargSlots.push(slot);
        }
        const varargBytes = varargCount * 4;
        if (varargBytes > 0) {
          emitter.emit(`  addiu $sp, $sp, -${varargBytes}`);
          for (let i = 0; i < varargSlots.length; i += 1) {
            emitter.emit(`  lw $t0, ${tempSlotOffset(context, varargSlots[i])}($fp)`);
            emitter.emit(`  sw $t0, ${i * 4}($sp)`);
          }
          emitter.emit(`  move $a1, $sp`);
        } else {
          emitter.emit("  move $a1, $zero");
        }
        emitter.emit(`  lw $t9, ${tempSlotOffset(context, formatSlot)}($fp)`);
        emitter.emit("  move $a0, $t9");
        emitter.emit(`  li $a2, ${varargCount | 0}`);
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
