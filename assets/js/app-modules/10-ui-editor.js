// Source buffers, edit history, MIPS completion and the editor's DOM events.
(function registerEditor(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.createEditor) return;

  registry.createEditor = function createEditor(refs, store, options, {
    normalizeFilename, escapeHtml, translateText, getI18n, getInstructionReference, versionUrl
  }) {
    const { editor, editorSurface, editorSelectionLayer, editorHighlight, editorGutter, editorGutterLines, editorTabs, status } = refs;
    const HISTORY_LIMIT = 500;
    const MAX_LOCALIZED_REFERENCE_BYTES = 256 * 1024;
    const LOCALIZED_REFERENCE_TIMEOUT_MS = 5_000;
    const MAX_EDITOR_DECORATION_CHARACTERS = 256 * 1024;
    const MAX_EDITOR_DECORATION_LINES = 20_000;
    const MIN_GUTTER_WIDTH_PX = 28;
    const GUTTER_CHROME_WIDTH_PX = 12;
    let fileCounter = 0;
    let suppressInput = false;
    let activeFileChangeHandler = typeof options.onActiveFileChange === "function" ? options.onActiveFileChange : null;
    let closeFileRequestHandler = typeof options.onCloseFileRequest === "function" ? options.onCloseFileRequest : null;
    let filesChangeGuard = typeof options.onBeforeFilesChange === "function" ? options.onBeforeFilesChange : null;
    let getProjectFileNames = () => [];
    let lastActiveFileChangeKey = "";
    let textMeasureContext = null;
    let textMeasureFont = "";
    let completionPopup = null;
    let completionItems = [];
    let completionIndex = 0;
    const localizedReferenceCache = new Map();
    const localizedReferencePending = new Map();
    const directiveDescriptions = new Map([
      [".text", "switch to the text segment"], [".data", "switch to the data segment"],
      [".ktext", "switch to the kernel text segment"], [".kdata", "switch to the kernel data segment"],
      [".byte", "allocate byte values"], [".half", "allocate halfword values"],
      [".word", "allocate word values"], [".float", "allocate single-precision values"],
      [".double", "allocate double-precision values"], [".ascii", "allocate a string"],
      [".asciiz", "allocate a null-terminated string"], [".align", "align the data address"],
      [".space", "reserve bytes of space"], [".extern", "declare an external label"],
      [".globl", "declare a global label"], [".set", "set an assembler option"],
      [".eqv", "define a symbolic substitution"], [".macro", "begin a macro definition"],
      [".end_macro", "end a macro definition"], [".include", "include another source file"]
    ]);

    function editorLineMetrics(source, offset = source.length) {
      const safeOffset = Math.max(0, Math.min(source.length, Number.isFinite(offset) ? Math.trunc(offset) : source.length));
      let lineCount = 1;
      let line = 1;
      let lineStart = 0;
      for (let newline = source.indexOf("\n"); newline !== -1; newline = source.indexOf("\n", newline + 1)) {
        lineCount += 1;
        if (newline < safeOffset) {
          line += 1;
          lineStart = newline + 1;
        }
      }
      return { lineCount, line, column: safeOffset - lineStart + 1, lineStart };
    }

    function usesPlainTextEditor(source, lineCount) {
      return source.length > MAX_EDITOR_DECORATION_CHARACTERS || lineCount > MAX_EDITOR_DECORATION_LINES;
    }

    function currentCompletionLanguage() {
      const i18n = getI18n();
      return String(i18n?.getLanguage?.() || "en").trim().toLowerCase().split("-")[0] || "en";
    }

    function localizedReferenceUrl(language) {
      const safeLanguage = /^[a-z]{2}$/.test(String(language || "").trim().toLowerCase())
        ? String(language).trim().toLowerCase()
        : "en";
      const path = `./help/${safeLanguage}/help-reference.json`;
      return versionUrl(path);
    }

    function ensureLocalizedReference(language) {
      const key = String(language || "en").trim().toLowerCase();
      if (localizedReferenceCache.has(key)) return Promise.resolve(localizedReferenceCache.get(key));
      if (localizedReferencePending.has(key)) return localizedReferencePending.get(key);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), LOCALIZED_REFERENCE_TIMEOUT_MS);
      const pending = Promise.resolve()
        .then(() => fetch(localizedReferenceUrl(key), { redirect: "error", signal: controller.signal }))
        .then(async (response) => {
          if (!response.ok) return null;
          const readBoundedResponseText = registry.httpResponse?.readBoundedResponseText;
          if (typeof readBoundedResponseText !== "function") return null;
          const text = await readBoundedResponseText(response, MAX_LOCALIZED_REFERENCE_BYTES);
          return JSON.parse(text);
        })
        .then((reference) => {
          if (reference && typeof reference === "object") localizedReferenceCache.set(key, reference);
          return reference;
        })
        .catch(() => null)
        .finally(() => {
          clearTimeout(timeout);
          localizedReferencePending.delete(key);
        });
      localizedReferencePending.set(key, pending);
      return pending;
    }

    function localizedDescription(language, category, matchValue, fallback) {
      const reference = localizedReferenceCache.get(language);
      const entries = Array.isArray(reference?.[category]) ? reference[category] : [];
      const match = entries.find((entry) => String(entry?.example || entry?.name || "") === String(matchValue || ""));
      return String(match?.description || fallback || "");
    }

    function completionLanguageEnabled() {
      const active = ensureState().active;
      return /\.(?:s|asm|mips)$/i.test(String(active?.name || ""));
    }

    function completionCandidates(prefix, directive, exact = false, language = currentCompletionLanguage()) {
      const normalized = String(prefix || "").toLowerCase();
      if (directive) {
        const localizedDirectives = localizedReferenceCache.get(language)?.directives;
        const source = Array.isArray(localizedDirectives) && localizedDirectives.length
          ? localizedDirectives.map((entry) => [String(entry?.name || ""), String(entry?.description || "")])
          : Array.from(directiveDescriptions, ([opcode, description]) => [opcode, description]);
        return source.map(([opcode, description]) => ({ opcode, example: opcode, description }))
          .filter((entry) => exact ? entry.opcode === normalized : entry.opcode.startsWith(normalized));
      }
      const reference = getInstructionReference() || {};
      const candidates = new Map();
      const add = (opcode, example, description) => {
        const key = String(opcode || "").toLowerCase();
        if (!key || !(exact ? key === normalized : key.startsWith(normalized))) return;
        const candidateKey = exact ? `${key}\u0000${String(example || key)}` : key;
        if (candidates.has(candidateKey)) return;
        const exampleText = String(example || key);
        candidates.set(candidateKey, { opcode: key, example: exampleText, description: String(description || "") });
      };
      (Array.isArray(reference.basicInstructions) ? reference.basicInstructions : []).forEach((entry) => {
        const example = String(entry?.example || "").trim();
        add(example.split(/\s+/)[0], example, localizedDescription(language, "basicInstructions", example, entry?.description));
      });
      const extended = store.getState()?.preferences?.extendedAssembler !== false;
      if (extended) {
        (Array.isArray(reference.pseudoOps) ? reference.pseudoOps : []).forEach((entry) => {
          const opcode = String(entry?.op || "").trim();
          const example = entry?.source || opcode;
          add(opcode, example, localizedDescription(language, "extendedInstructions", example, entry?.description));
        });
      }
      return Array.from(candidates.values()).sort((left, right) => (
        left.opcode.localeCompare(right.opcode) || left.example.localeCompare(right.example)
      ));
    }

    function completionLineContext() {
      const cursor = editor.selectionStart ?? 0;
      const source = String(editor.value || "");
      const lineStart = source.lastIndexOf("\n", Math.max(0, cursor - 1)) + 1;
      const lineEnd = source.indexOf("\n", cursor);
      const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd);
      const beforeCursor = line.slice(0, Math.max(0, cursor - lineStart));
      const code = beforeCursor.split("#", 1)[0];
      const label = /^\s*[A-Za-z_.$][\w.$]*:\s*/.exec(code);
      const withoutLabel = label ? code.slice(label[0].length) : code;
      if (!withoutLabel) return null;
      const trimmed = withoutLabel.trim();
      const firstToken = /^(\S+)/.exec(trimmed)?.[1] || "";
      const firstTokenOffset = withoutLabel.indexOf(firstToken);
      const hasOperandArea = firstToken && /^\s*\S+\s/.test(withoutLabel);
      if (firstToken && (hasOperandArea || /\s/.test(trimmed))) {
        return {
          token: firstToken,
          tokenStart: lineStart + (label ? label[0].length : 0) + firstTokenOffset,
          tokenEnd: lineStart + (label ? label[0].length : 0) + firstTokenOffset + firstToken.length,
          lineStart,
          mode: "help"
        };
      }
      const match = /(^|\s)(\S*)$/.exec(withoutLabel);
      if (!match || !match[2]) return null;
      const token = match[2];
      const tokenStart = lineStart + (label ? label[0].length : 0) + match.index + match[1].length;
      return { token, tokenStart, tokenEnd: cursor, lineStart, mode: "completion" };
    }

    function positionCompletionPopup(context) {
      if (!(completionPopup instanceof HTMLElement)) return;
      const computed = window.getComputedStyle(editor);
      const lineHeight = Number.parseFloat(computed.lineHeight) || 15;
      const prefix = editor.value.slice(context.lineStart, context.tokenStart);
      const editorRect = editor.getBoundingClientRect();
      const popupWidth = Math.max(250, Math.min(520, completionPopup.offsetWidth || 260));
      const rawX = editorRect.left + 8 + measureEditorTextWidth(prefix) - (editor.scrollLeft || 0);
      const x = Math.max(6, Math.min(rawX, window.innerWidth - popupWidth - 6));
      const line = editorLineMetrics(editor.value, context.tokenStart).line - 1;
      const downY = editorRect.top + 8 + line * lineHeight - (editor.scrollTop || 0) + lineHeight + 2;
      const popupHeight = completionPopup.offsetHeight || 0;
      const upY = editorRect.top + 8 + line * lineHeight - (editor.scrollTop || 0) - popupHeight - 4;
      const editorTop = Math.max(6, editorRect.top + 4);
      const editorBottom = Math.min(window.innerHeight - 6, editorRect.bottom - 4);
      const fittedUpY = Math.min(upY, editorBottom - popupHeight);
      const y = downY + popupHeight <= editorBottom
        ? downY
        : fittedUpY >= editorTop
        ? fittedUpY
        : Math.max(6, Math.min(downY, window.innerHeight - popupHeight - 6));
      completionPopup.style.left = `${Math.round(x)}px`;
      completionPopup.style.top = `${Math.round(y)}px`;
    }

    function hideCompletion() {
      completionPopup?.remove();
      completionPopup = null;
      completionItems = [];
      completionIndex = 0;
    }

    function selectCompletion(index = completionIndex) {
      const item = completionItems[index];
      const context = completionPopup?.context;
      if (!item || !context || context.mode !== "completion") {
        hideCompletion();
        return;
      }
      editor.focus();
      editor.setSelectionRange(context.tokenStart, context.tokenEnd);
      editor.setRangeText(`${item.opcode} `, context.tokenStart, context.tokenEnd, "end");
      hideCompletion();
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    }

    function renderCompletion(context, candidates) {
      hideCompletion();
      if (!candidates.length || !document.body) return;
      completionItems = candidates;
      completionPopup = document.createElement("div");
      completionPopup.className = "editor-completion-popup";
      completionPopup.setAttribute("role", "listbox");
      completionPopup.context = context;
      candidates.forEach((item, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "editor-completion-item";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", index === 0 ? "true" : "false");
        const example = document.createElement("span");
        example.className = "editor-completion-example";
        example.textContent = item.example;
        const description = document.createElement("span");
        description.className = "editor-completion-description";
        description.textContent = item.description;
        button.append(example, description);
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => selectCompletion(index));
        completionPopup.appendChild(button);
      });
      completionPopup.addEventListener("contextmenu", (event) => event.preventDefault());
      document.body.appendChild(completionPopup);
      completionIndex = 0;
      positionCompletionPopup(context);
    }

    function refreshCompletion() {
      if (!completionLanguageEnabled() || editor.readOnly || document.activeElement !== editor) return hideCompletion();
      const context = completionLineContext();
      if (!context) return hideCompletion();
      const language = currentCompletionLanguage();
      if (!localizedReferenceCache.has(language)) {
        void ensureLocalizedReference(language).then(() => {
          if (currentCompletionLanguage() === language) refreshCompletion();
        });
      }
      const directive = context.token.startsWith(".");
      if (context.mode === "help") {
        return renderCompletion(context, completionCandidates(context.token, directive, true, language));
      }
      if (!directive && context.token.length < 2) return hideCompletion();
      renderCompletion(context, completionCandidates(context.token, directive, false, language));
    }

    function copyExtraFileFields(file) {
      const extra = {};
      if (!file || typeof file !== "object") return extra;
      Object.keys(file).forEach((key) => {
        if (
          key === "id"
          || key === "name"
          || key === "source"
          || key === "savedSource"
          || key === "undoStack"
          || key === "redoStack"
        ) {
          return;
        }
        extra[key] = file[key];
      });
      return extra;
    }

    function createFileId() {
      fileCounter += 1;
      return `file-${Date.now().toString(36)}-${fileCounter.toString(36)}`;
    }

    function ensureUniqueName(name, files, skipId = "") {
      const baseName = normalizeFilename(name);
      if (!files.some((file) => file.id !== skipId && file.name === baseName)) return baseName;

      const dot = baseName.lastIndexOf(".");
      const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
      const ext = dot > 0 ? baseName.slice(dot) : "";
      let suffix = 1;
      let candidate = `${stem}_${suffix}${ext}`;
      while (files.some((file) => file.id !== skipId && file.name === candidate)) {
        suffix += 1;
        candidate = `${stem}_${suffix}${ext}`;
      }
      return candidate;
    }

    function normalizeFile(file, existing = []) {
      const source = String(file?.source ?? "");
      const savedSource = typeof file?.savedSource === "string" ? String(file.savedSource) : source;
      const undoSeed = Array.isArray(file?.undoStack) && file.undoStack.length ? file.undoStack.map((entry) => String(entry)) : [source];
      const undoStack = undoSeed[undoSeed.length - 1] === source ? undoSeed : [...undoSeed, source];
      const redoStack = Array.isArray(file?.redoStack) ? file.redoStack.map((entry) => String(entry)) : [];
      return {
        ...copyExtraFileFields(file),
        id: String(file?.id ?? createFileId()),
        name: ensureUniqueName(file?.name ?? "untitled.s", existing),
        source,
        savedSource,
        undoStack: undoStack.slice(-HISTORY_LIMIT),
        redoStack: redoStack.slice(0, HISTORY_LIMIT)
      };
    }

    function availableFileName(name, files, id, projectOwned = true) {
      return ensureUniqueName(name, projectOwned ? files.concat(getProjectFileNames()) : files, id);
    }

    function createScratchFile() {
      return normalizeFile({ id: createFileId(), name: "untitled.s", source: "", projectOwned: false });
    }

    function isDiscardableEmptyFile(file) {
      if (!file || typeof file !== "object") return false;
      if (file.projectOwned !== false) return false;
      const source = String(file.source ?? "").trim();
      const savedSource = String(file.savedSource ?? "").trim();
      return source.length === 0 && savedSource.length === 0;
    }

    function buildFilesForIncomingActiveFile(state, incomingFile) {
      const active = state.files.find((file) => file.id === state.activeFileId) || null;
      if (!isDiscardableEmptyFile(active)) return [...state.files, incomingFile];
      return state.files
        .filter((file) => file.id !== active.id)
        .concat(incomingFile);
    }

    function ensureState() {
      const state = store.getState();
      let files = Array.isArray(state.files) ? state.files : [];

      if (!files.length) {
        const fallback = normalizeFile({
          id: state.activeFileId || createFileId(),
          name: state.fileName || "untitled.s",
          source: state.sourceCode || ""
        });
        files = [fallback];
      }

      let needsMigration = false;
      const seen = [];
      const migrated = files.map((file) => {
        const normalized = normalizeFile(file, seen);
        seen.push(normalized);
        if (
          normalized.id !== file.id
          || normalized.name !== file.name
          || normalized.source !== file.source
          || normalized.savedSource !== file.savedSource
          || !Array.isArray(file.undoStack)
          || !Array.isArray(file.redoStack)
        ) {
          needsMigration = true;
        }
        return normalized;
      });
      files = needsMigration ? migrated : files;

      let activeFileId = state.activeFileId;
      let active = files.find((file) => file.id === activeFileId);
      if (!active) {
        active = files[0];
        activeFileId = active.id;
      }

      const patch = {};
      if (needsMigration || !Array.isArray(state.files) || state.files.length !== files.length || state.activeFileId !== activeFileId || state.sourceCode !== active.source || state.fileName !== active.name) {
        patch.files = files;
        patch.activeFileId = activeFileId;
        patch.sourceCode = active.source;
        patch.fileName = active.name;
        store.setState(patch);
      }

      return { files, activeFileId, active };
    }

    function notifyActiveFileChange(file) {
      if (typeof activeFileChangeHandler !== "function" || !file) return;
      const key = `${String(file.id || "")}|${String(file.name || "")}`;
      if (key === lastActiveFileChangeKey) return;
      lastActiveFileChangeKey = key;
      try {
        activeFileChangeHandler({ ...file });
      } catch {
        // Ignore callback errors to keep editor responsive.
      }
    }

    function highlightCodeFragment(fragment) {
      if (!fragment) return "";

      const stringLiterals = [];
      const withStringTokens = fragment.replace(/"(?:\\.|[^"\\])*"?/g, (match) => {
        const token = `\u0000${stringLiterals.length}\u0000`;
        stringLiterals.push(match);
        return token;
      });

      let html = escapeHtml(withStringTokens);
      html = html.replace(/(^|[\s,(])(\.[A-Za-z_][A-Za-z0-9_]*)/g, "$1<span class=\"editor-token-directive\">$2</span>");
      html = html.replace(/(\$[A-Za-z0-9_.$]+)/g, "<span class=\"editor-token-register\">$1</span>");
      html = html.replace(/(^|[\s,(])(-?(?:0x[0-9a-fA-F]+|\d+))/g, "$1<span class=\"editor-token-number\">$2</span>");
      html = html.replace(/^([\s]*)([A-Za-z_][A-Za-z0-9_.]*)/, "$1<span class=\"editor-token-opcode\">$2</span>");
      html = html.replace(/\u0000(\d+)\u0000/g, (_full, index) => {
        const original = stringLiterals[Number(index)] || "";
        return `<span class=\"editor-token-string\">${escapeHtml(original)}</span>`;
      });

      return html;
    }

    function highlightLine(line) {
      const commentIndex = line.indexOf("#");
      const codePart = commentIndex >= 0 ? line.slice(0, commentIndex) : line;
      const commentPart = commentIndex >= 0 ? line.slice(commentIndex) : "";

      let html = "";
      const labelMatch = codePart.match(/^(\s*)([A-Za-z_.$][A-Za-z0-9_.$]*:)(.*)$/);
      if (labelMatch) {
        html += escapeHtml(labelMatch[1]);
        html += `<span class=\"editor-token-label\">${escapeHtml(labelMatch[2])}</span>`;
        html += highlightCodeFragment(labelMatch[3]);
      } else {
        html += highlightCodeFragment(codePart);
      }

      if (commentPart) {
        html += `<span class=\"editor-token-comment\">${escapeHtml(commentPart)}</span>`;
      }

      return html.length ? html : " ";
    }

    function renderHighlightedSource(source) {
      return source.split("\n").map((line) => highlightLine(line)).join("\n");
    }

    function syncEditorScroll() {
      const scrollTop = editor.scrollTop || 0;
      const scrollLeft = editor.scrollLeft || 0;
      const transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
      if (editorHighlight) editorHighlight.style.transform = transform;
      if (editorSelectionLayer) editorSelectionLayer.style.transform = transform;
      if (editorGutterLines) editorGutterLines.style.transform = `translateY(${-scrollTop}px)`;
    }

    function clearPreservedSelection() {
      if (!editorSelectionLayer) return;
      editorSelectionLayer.textContent = "";
      editorSelectionLayer.hidden = true;
    }

    function setPreservedSelection(start, end) {
      if (!editorSelectionLayer) return;
      const source = String(editor.value || "");
      const safeStart = Math.max(0, Math.min(source.length, Number(start) || 0));
      const safeEnd = Math.max(safeStart, Math.min(source.length, Number(end) || 0));
      if (safeStart === safeEnd || source.length > MAX_EDITOR_DECORATION_CHARACTERS) {
        clearPreservedSelection();
        return;
      }
      const computed = window.getComputedStyle(editor);
      editorSelectionLayer.style.fontFamily = computed.fontFamily;
      editorSelectionLayer.style.fontSize = computed.fontSize;
      editorSelectionLayer.style.lineHeight = computed.lineHeight;
      editorSelectionLayer.style.width = `${Math.max(editor.clientWidth, editor.scrollWidth)}px`;
      editorSelectionLayer.style.height = `${Math.max(editor.clientHeight, editor.scrollHeight)}px`;
      editorSelectionLayer.innerHTML = `${escapeHtml(source.slice(0, safeStart))}<span class="editor-preserved-selection">${escapeHtml(source.slice(safeStart, safeEnd))}</span>`;
      editorSelectionLayer.hidden = false;
      syncEditorScroll();
    }

    function measureEditorTextWidth(sample) {
      const computed = window.getComputedStyle(editor);
      const font = `${computed.fontSize} ${computed.fontFamily}`;
      if (!textMeasureContext) {
        textMeasureContext = document.createElement("canvas").getContext("2d") || null;
      }
      if (!textMeasureContext) return 0;
      if (textMeasureFont !== font) {
        textMeasureContext.font = font;
        textMeasureFont = font;
      }
      return textMeasureContext.measureText(String(sample ?? "")).width;
    }

    function updateEditorDecorations(text, lineCount) {
      const safeText = String(text ?? "");
      const totalLines = Number.isFinite(lineCount) ? lineCount : editorLineMetrics(safeText).lineCount;
      const plainTextMode = usesPlainTextEditor(safeText, totalLines);
      editorSurface?.classList.toggle("editor-plain-text-mode", plainTextMode);

      if (editorGutterLines) {
        if (plainTextMode) {
          editorGutterLines.textContent = "";
          if (editorGutter) editorGutter.hidden = true;
        } else {
          if (editorGutter) editorGutter.hidden = false;
          editorGutterLines.textContent = Array.from({ length: Math.max(1, totalLines) }, (_entry, index) => String(index + 1)).join("\n");
        }
      }

      if (editorGutter) {
        // Measure the widest line number with the editor font so the gutter
        // follows the editor font size instead of assuming 8px digits.
        const lastLineLabel = String(Math.max(1, totalLines));
        const measured = measureEditorTextWidth(lastLineLabel);
        const digits = lastLineLabel.length;
        const contentWidth = measured > 0 ? measured : digits * 8;
        const width = Math.max(MIN_GUTTER_WIDTH_PX, Math.ceil(contentWidth) + GUTTER_CHROME_WIDTH_PX);
        editorGutter.style.width = `${width}px`;
      }

      if (editorHighlight) {
        const computed = window.getComputedStyle(editor);
        editorHighlight.style.fontFamily = computed.fontFamily;
        editorHighlight.style.fontSize = computed.fontSize;
        editorHighlight.style.lineHeight = computed.lineHeight;
        editorHighlight.hidden = plainTextMode;
        if (plainTextMode) editorHighlight.textContent = "";
        else editorHighlight.innerHTML = renderHighlightedSource(safeText);
        editorHighlight.style.width = `${Math.max(editor.clientWidth, editor.scrollWidth)}px`;
        editorHighlight.style.height = `${Math.max(editor.clientHeight, editor.scrollHeight)}px`;
      }

      if (editorGutterLines) {
        const computed = window.getComputedStyle(editor);
        editorGutterLines.style.fontFamily = computed.fontFamily;
        editorGutterLines.style.fontSize = computed.fontSize;
        editorGutterLines.style.lineHeight = computed.lineHeight;
        editorGutterLines.style.height = `${Math.max(editor.clientHeight, editor.scrollHeight)}px`;
      }

      syncEditorScroll();
    }

    function updateStatus() {
      const text = editor.value;
      const metrics = editorLineMetrics(text, editor.selectionStart ?? text.length);
      status.lines.textContent = translateText("lines: {count}", { count: metrics.lineCount });
      status.caret.textContent = translateText("Ln {line}, Col {column}", { line: metrics.line, column: metrics.column });
      updateEditorDecorations(text, metrics.lineCount);
    }

    function renderTabs() {
      if (!editorTabs) return;
      const { files, activeFileId } = ensureState();
      editorTabs.setAttribute("role", "tablist");
      editorTabs.innerHTML = "";
      files.forEach((file) => {
        const isActive = file.id === activeFileId;
        const dirty = file.source !== file.savedSource;
        const prefix = file.readOnly === true ? "[RO] " : "";
        const label = dirty ? `*${prefix}${file.name}` : `${prefix}${file.name}`;
        const title = file.readOnly === true ? `${file.name} (${translateText("Read-only")})` : file.name;
        const closeLabel = translateText("Close '{name}'", { name: file.name });

        const tab = document.createElement("div");
        tab.setAttribute("role", "presentation");
        tab.className = `subtab-btn editor-file-tab${isActive ? " active" : ""}${file.readOnly === true ? " readonly" : ""}${dirty ? " dirty" : ""}`;
        tab.dataset.fileId = file.id;
        tab.title = title;

        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", isActive ? "true" : "false");
        button.className = "editor-file-tab-label";
        button.dataset.fileId = file.id;
        button.title = title;
        button.textContent = label;

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "editor-file-tab-close";
        closeBtn.dataset.closeFileId = file.id;
        closeBtn.setAttribute("aria-label", closeLabel);
        closeBtn.title = `${closeLabel} (Ctrl+W)`;
        closeBtn.textContent = "\u00d7";

        tab.appendChild(button);
        tab.appendChild(closeBtn);
        editorTabs.appendChild(tab);
      });
    }

    function syncEditorFromActive() {
      const { active } = ensureState();
      const cursor = editor.selectionStart ?? active.source.length;
      suppressInput = true;
      editor.value = active.source;
      editor.readOnly = active.readOnly === true;
      editor.setAttribute("aria-readonly", active.readOnly === true ? "true" : "false");
      editorSurface?.classList.toggle("readonly", active.readOnly === true);
      const clampedCursor = Math.min(cursor, active.source.length);
      editor.setSelectionRange(clampedCursor, clampedCursor);
      suppressInput = false;
      updateStatus();
    }

    function canApplyFiles(files, activeFileId, context = {}) {
      if (typeof filesChangeGuard !== "function") return true;
      try {
        return filesChangeGuard(
          files.map((file) => ({ ...file })),
          activeFileId,
          { ...context }
        ) !== false;
      } catch {
        return true;
      }
    }

    function applyFiles(files, activeFileId, syncEditor = true, context = {}) {
      const active = files.find((file) => file.id === activeFileId) || files[0];
      const normalizedFiles = files.map((file) => ({
        ...file,
        savedSource: typeof file.savedSource === "string" ? file.savedSource : String(file.source ?? ""),
        undoStack: (Array.isArray(file.undoStack) ? file.undoStack : [String(file.source ?? "")]).slice(-HISTORY_LIMIT),
        redoStack: (Array.isArray(file.redoStack) ? file.redoStack : []).slice(0, HISTORY_LIMIT)
      }));
      const safeActive = normalizedFiles.find((file) => file.id === active.id) || normalizedFiles[0];
      if (!canApplyFiles(normalizedFiles, safeActive.id, context)) {
        renderTabs();
        syncEditorFromActive();
        return null;
      }
      store.setState({
        files: normalizedFiles,
        activeFileId: safeActive.id,
        sourceCode: safeActive.source,
        fileName: safeActive.name
      });
      notifyActiveFileChange(safeActive);
      renderTabs();
      if (syncEditor) syncEditorFromActive();
      else updateStatus();
      return safeActive;
    }

    function activateFile(fileId) {
      const { files, activeFileId } = ensureState();
      if (!fileId || fileId === activeFileId) return;
      if (!files.some((file) => file.id === fileId)) return;
      applyFiles(files, fileId, true, { reason: "activate" });
      editor.focus();
    }

    function updateActiveSource(nextSource, options = {}) {
      const { pushHistory = true } = options;
      const { files, activeFileId } = ensureState();
      const idx = files.findIndex((file) => file.id === activeFileId);
      if (idx < 0) return;

      const current = files[idx];
      const source = String(nextSource);
      if (current.source === source) {
        updateStatus();
        return;
      }

      const updatedFiles = [...files];
      const undoStack = Array.isArray(current.undoStack) ? [...current.undoStack] : [current.source];
      let redoStack = [];
      if (pushHistory) {
        if (undoStack[undoStack.length - 1] !== source) undoStack.push(source);
      } else if (undoStack.length) {
        undoStack[undoStack.length - 1] = source;
      } else {
        undoStack.push(source);
      }

      updatedFiles[idx] = {
        ...current,
        source,
        undoStack: undoStack.slice(-HISTORY_LIMIT),
        redoStack
      };

      const applied = applyFiles(updatedFiles, activeFileId, false, { reason: "edit", changedFileId: activeFileId });
      if (!applied) return;
    }

    // MARS' editor is not a plain single-line input: Tab inserts a tab,
    // Enter carries indentation forward, Insert toggles overwrite mode and
    // Ctrl+Enter arms a repeat count.  Keep these behaviours local to the
    // source editor so browser shortcuts elsewhere remain untouched.
    let overwriteMode = false;
    let rectangularSelection = false;
    let repeatArmed = false;
    let repeatCount = 0;

    function syncEditorModes() {
      editor.dataset.overwriteMode = overwriteMode ? "true" : "false";
      editor.dataset.rectangularSelection = rectangularSelection ? "true" : "false";
      editor.setAttribute("aria-keyshortcuts", "Insert Ctrl+\\ Ctrl+Enter");
      editorSurface?.classList.toggle("editor-overwrite-mode", overwriteMode);
      editorSurface?.classList.toggle("editor-rectangular-selection", rectangularSelection);
    }

    function consumeRepeat() {
      const count = repeatArmed ? Math.max(1, Math.min(10000, repeatCount || 1)) : 1;
      repeatArmed = false;
      repeatCount = 0;
      return count;
    }

    function ensureEditorCaretVisible() {
      if (!(editor instanceof HTMLTextAreaElement)) return;
      const source = String(editor.value || "");
      const caret = Math.max(0, Math.min(source.length, editor.selectionEnd ?? 0));
      const line = editorLineMetrics(source, caret).line - 1;
      const computed = window.getComputedStyle(editor);
      const lineHeight = Number.parseFloat(computed.lineHeight) || 15;
      const paddingTop = Number.parseFloat(computed.paddingTop) || 0;
      const paddingBottom = Number.parseFloat(computed.paddingBottom) || 0;
      const caretTop = paddingTop + line * lineHeight;
      const caretBottom = caretTop + lineHeight;
      const visibleTop = editor.scrollTop;
      const visibleBottom = visibleTop + editor.clientHeight - paddingBottom;

      if (caretTop < visibleTop + paddingTop) {
        editor.scrollTop = Math.max(0, caretTop - paddingTop);
      } else if (caretBottom > visibleBottom) {
        editor.scrollTop = Math.max(0, caretBottom - editor.clientHeight + paddingBottom);
      }
    }

    function dispatchEditorInput() {
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      ensureEditorCaretVisible();
    }

    function currentLineIndent(position) {
      const source = String(editor.value || "");
      const safePosition = Math.max(0, Math.min(source.length, Number(position) || 0));
      const lineStart = source.lastIndexOf("\n", Math.max(0, safePosition - 1)) + 1;
      return /^\s*/.exec(source.slice(lineStart, safePosition))?.[0] || "";
    }

    function lineColumnAt(source, offset) {
      const safeOffset = Math.max(0, Math.min(source.length, Number(offset) || 0));
      const metrics = editorLineMetrics(source, safeOffset);
      return {
        line: metrics.line - 1,
        column: metrics.column - 1,
        lineStart: metrics.lineStart
      };
    }

    function rectangularRanges(source, start, end) {
      const first = lineColumnAt(source, Math.min(start, end));
      const last = lineColumnAt(source, Math.max(start, end));
      const left = Math.min(first.column, last.column);
      const right = Math.max(first.column, last.column);
      const ranges = [];
      let lineStart = first.lineStart;
      for (let lineIndex = first.line; lineIndex <= last.line; lineIndex += 1) {
        const newline = source.indexOf("\n", lineStart);
        const lineEnd = newline < 0 ? source.length : newline;
        const lineLength = lineEnd - lineStart;
        const from = Math.min(left, lineLength);
        const to = Math.min(right, lineLength);
        ranges.push({ start: lineStart + from, end: lineStart + Math.max(from, to) });
        if (lineIndex >= last.line || newline < 0) break;
        lineStart = newline + 1;
      }
      return ranges;
    }

    function rectangularText(source, start, end) {
      return rectangularRanges(source, start, end)
        .map((range) => source.slice(range.start, range.end))
        .join("\n");
    }

    function replaceEditorSelection(text, options = {}) {
      const repetitions = Math.max(1, Number(options.repetitions) || 1);
      const source = String(editor.value || "");
      const start = Math.max(0, editor.selectionStart ?? 0);
      const end = Math.max(start, editor.selectionEnd ?? start);
      let replacement = "";
      for (let index = 0; index < repetitions; index += 1) replacement += String(text ?? "");

      if (rectangularSelection && start !== end && !/[\r\n]/.test(replacement)) {
        const ranges = rectangularRanges(source, start, end);
        let nextSource = source;
        ranges.slice().reverse().forEach((range) => {
          nextSource = `${nextSource.slice(0, range.start)}${replacement}${nextSource.slice(range.end)}`;
        });
        editor.value = nextSource;
        const lastRange = ranges[ranges.length - 1] || { start, end };
        const caret = lastRange.start + replacement.length;
        editor.setSelectionRange(caret, caret);
        dispatchEditorInput();
        return;
      }

      let replaceEnd = end;
      if (overwriteMode && start === end && replacement && !/[\r\n\t]/.test(replacement)) {
        replaceEnd = Math.min(source.length, start + replacement.length);
      }
      editor.setRangeText(replacement, start, replaceEnd, "end");
      dispatchEditorInput();
    }

    function deleteEditorBackward(repetitions = 1) {
      let changed = false;
      for (let index = 0; index < repetitions; index += 1) {
        const start = editor.selectionStart ?? 0;
        const end = editor.selectionEnd ?? start;
        if (start !== end) {
          editor.setRangeText("", start, end, "start");
          changed = true;
        } else if (start > 0) {
          editor.setRangeText("", start - 1, start, "start");
          changed = true;
        }
      }
      if (changed) dispatchEditorInput();
    }

    function deleteEditorForward(repetitions = 1) {
      let changed = false;
      for (let index = 0; index < repetitions; index += 1) {
        const start = editor.selectionStart ?? 0;
        const end = editor.selectionEnd ?? start;
        if (start !== end) {
          editor.setRangeText("", start, end, "start");
          changed = true;
        } else if (start < editor.value.length) {
          editor.setRangeText("", start, start + 1, "start");
          changed = true;
        }
      }
      if (changed) dispatchEditorInput();
    }

    function moveEditorCaret(key, repetitions = 1, extend = false) {
      const source = String(editor.value || "");
      const start = editor.selectionStart ?? 0;
      const end = editor.selectionEnd ?? start;
      const isBackward = editor.selectionDirection === "backward";
      const anchor = extend ? (isBackward ? end : start) : start;
      const origin = extend
        ? (isBackward ? start : end)
        : (key === "ArrowLeft" || key === "ArrowUp" ? start : end);
      let target = origin;
      if (key === "ArrowLeft") target = Math.max(0, origin - repetitions);
      if (key === "ArrowRight") target = Math.min(source.length, origin + repetitions);
      if (key === "ArrowUp" || key === "ArrowDown") {
        const column = origin - (source.lastIndexOf("\n", Math.max(0, origin - 1)) + 1);
        let lineStart = source.lastIndexOf("\n", Math.max(0, origin - 1)) + 1;
        for (let step = 0; step < repetitions; step += 1) {
          if (key === "ArrowUp") {
            if (lineStart === 0) break;
            lineStart = source.lastIndexOf("\n", lineStart - 2) + 1;
          } else {
            const lineEnd = source.indexOf("\n", lineStart);
            if (lineEnd < 0) break;
            lineStart = lineEnd + 1;
          }
        }
        const lineEnd = source.indexOf("\n", lineStart);
        const lineLength = (lineEnd < 0 ? source.length : lineEnd) - lineStart;
        target = lineStart + Math.min(column, lineLength);
      }
      if (extend) {
        if (target < anchor) editor.setSelectionRange(target, anchor, "backward");
        else editor.setSelectionRange(anchor, target, "forward");
      } else {
        editor.setSelectionRange(target, target);
      }
    }

    editor.addEventListener("input", () => {
      if (suppressInput) return;
      updateActiveSource(editor.value, { pushHistory: true });
      updateStatus();
      refreshCompletion();
    });
    editor.addEventListener("click", (event) => {
      const source = String(editor.value || "");
      const caret = editor.selectionStart ?? 0;
      if (event.detail >= 3) {
        const lineStart = source.lastIndexOf("\n", Math.max(0, caret - 1)) + 1;
        const lineBreak = source.indexOf("\n", caret);
        editor.setSelectionRange(lineStart, lineBreak < 0 ? source.length : lineBreak);
      } else if (event.detail === 2) {
        const candidate = source[caret] || source[Math.max(0, caret - 1)] || "";
        const pairs = { "(": ")", "[": "]", "{": "}" };
        const closing = { ")": "(", "]": "[", "}": "{" };
        const at = source[caret] === candidate ? caret : Math.max(0, caret - 1);
        if (pairs[candidate]) {
          let depth = 0;
          for (let index = at; index < source.length; index += 1) {
            if (source[index] === candidate) depth += 1;
            if (source[index] === pairs[candidate] && --depth === 0) {
              editor.setSelectionRange(at, index + 1);
              break;
            }
          }
        } else if (closing[candidate]) {
          let depth = 0;
          for (let index = at; index >= 0; index -= 1) {
            if (source[index] === candidate) depth += 1;
            if (source[index] === closing[candidate] && --depth === 0) {
              editor.setSelectionRange(index, at + 1);
              break;
            }
          }
        }
      }
      updateStatus();
      hideCompletion();
    });
    editor.addEventListener("mousedown", (event) => {
      if (event.ctrlKey || event.metaKey) {
        rectangularSelection = true;
        syncEditorModes();
      } else if (rectangularSelection && event.button === 0) {
        rectangularSelection = false;
        syncEditorModes();
      }
    });
    editor.addEventListener("copy", (event) => {
      if (!rectangularSelection || editor.selectionStart === editor.selectionEnd) return;
      const text = rectangularText(String(editor.value || ""), editor.selectionStart ?? 0, editor.selectionEnd ?? 0);
      event.preventDefault();
      event.clipboardData?.setData("text/plain", text);
    });
    editor.addEventListener("cut", (event) => {
      if (!rectangularSelection || editor.selectionStart === editor.selectionEnd) return;
      if (editor.readOnly) return;
      const source = String(editor.value || "");
      const start = editor.selectionStart ?? 0;
      const end = editor.selectionEnd ?? start;
      const text = rectangularText(source, start, end);
      event.preventDefault();
      event.clipboardData?.setData("text/plain", text);
      const ranges = rectangularRanges(source, start, end);
      ranges.slice().reverse().forEach((range) => {
        editor.setRangeText("", range.start, range.end, "start");
      });
      dispatchEditorInput();
    });
    editor.addEventListener("keyup", updateStatus);
    editor.addEventListener("select", updateStatus);
    editor.addEventListener("scroll", () => {
      syncEditorScroll();
      if (completionPopup?.context) positionCompletionPopup(completionPopup.context);
    });
    window.addEventListener("resize", () => {
      if (completionPopup?.context) positionCompletionPopup(completionPopup.context);
    });
    editor.addEventListener("keydown", (event) => {
      if (completionPopup && completionItems.length) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          completionIndex = event.key === "ArrowDown"
            ? (completionIndex + 1) % completionItems.length
            : (completionIndex + completionItems.length - 1) % completionItems.length;
          completionPopup.querySelectorAll(".editor-completion-item").forEach((item, index) => {
            item.setAttribute("aria-selected", index === completionIndex ? "true" : "false");
          });
          completionPopup.querySelectorAll(".editor-completion-item")[completionIndex]?.scrollIntoView({ block: "nearest" });
          return;
        }
        if (event.key === "Tab" || event.key === "Enter") {
          if (completionPopup.context?.mode === "completion") {
            event.preventDefault();
            selectCompletion();
          } else {
            hideCompletion();
          }
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          hideCompletion();
          return;
        }
      }

      if (editor.readOnly) return;

      const hasCommandModifier = event.ctrlKey || event.metaKey;
      const hasOtherModifier = event.altKey;

      if (hasCommandModifier && event.key === "Enter") {
        event.preventDefault();
        repeatArmed = true;
        repeatCount = 0;
        return;
      }

      if (repeatArmed && !hasCommandModifier && !hasOtherModifier && /^[0-9]$/.test(event.key)) {
        event.preventDefault();
        repeatCount = Math.min(10000, repeatCount * 10 + Number(event.key));
        return;
      }

      if (hasCommandModifier && event.key === "\\") {
        event.preventDefault();
        rectangularSelection = !rectangularSelection;
        syncEditorModes();
        return;
      }

      if (event.key === "Escape" && repeatArmed) {
        event.preventDefault();
        consumeRepeat();
        return;
      }

      if (!hasCommandModifier && !hasOtherModifier && event.key === "Insert") {
        event.preventDefault();
        overwriteMode = !overwriteMode;
        syncEditorModes();
        return;
      }

      if (hasCommandModifier || hasOtherModifier) return;

      if (event.key === "Tab") {
        event.preventDefault();
        const repetitions = consumeRepeat();
        replaceEditorSelection("\t", { repetitions });
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        const repetitions = consumeRepeat();
        const indent = store.getState()?.preferences?.editorAutoIndent === false
          ? ""
          : currentLineIndent(editor.selectionStart ?? 0);
        replaceEditorSelection(`\n${indent}`, { repetitions });
        return;
      }

      if (event.key === "Backspace" && repeatArmed) {
        event.preventDefault();
        deleteEditorBackward(consumeRepeat());
        return;
      }

      if (event.key === "Delete" && repeatArmed) {
        event.preventDefault();
        deleteEditorForward(consumeRepeat());
        return;
      }

      if (repeatArmed && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        moveEditorCaret(event.key, consumeRepeat(), event.shiftKey);
        updateStatus();
        return;
      }

      if (event.key.length === 1 && !event.isComposing && !event.repeat) {
        const repetitions = consumeRepeat();
        if (overwriteMode || repetitions > 1) {
          event.preventDefault();
          replaceEditorSelection(event.key, { repetitions });
        }
      }
    });
    editor.addEventListener("blur", () => window.setTimeout(hideCompletion, 120));

    getI18n()?.subscribe?.(() => {
      hideCompletion();
      renderTabs();
      if (document.activeElement === editor) refreshCompletion();
    });

    function requestCloseFile(fileId) {
      if (!fileId) return;
      if (typeof closeFileRequestHandler === "function") {
        closeFileRequestHandler(fileId);
        return;
      }
      const { files, activeFileId } = ensureState();
      const idx = files.findIndex((file) => file.id === fileId);
      if (idx < 0) return;
      if (files.length <= 1) {
        const replacement = createScratchFile();
        applyFiles([replacement], replacement.id, true, { reason: "close" });
        return;
      }
      const updated = files.filter((file) => file.id !== fileId);
      const nextIndex = Math.max(0, Math.min(idx, updated.length - 1));
      const wasActive = fileId === activeFileId;
      applyFiles(updated, wasActive ? updated[nextIndex].id : activeFileId, wasActive, { reason: "close" });
    }

    editorTabs?.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const closeBtn = target.closest("[data-close-file-id]");
      if (closeBtn instanceof HTMLElement) {
        event.stopPropagation();
        requestCloseFile(closeBtn.dataset.closeFileId || "");
        return;
      }
      const tab = target.closest("[data-file-id]");
      if (!(tab instanceof HTMLElement)) return;
      activateFile(tab.dataset.fileId || "");
    });

    editorTabs?.addEventListener("mousedown", (event) => {
      if (event.button !== 1) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("[data-file-id]")) {
        event.preventDefault();
      }
    });

    editorTabs?.addEventListener("auxclick", (event) => {
      if (event.button !== 1) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const tab = target.closest("[data-file-id]");
      if (!(tab instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      requestCloseFile(tab.dataset.fileId || "");
    });

    ensureState();
    renderTabs();
    syncEditorFromActive();
    syncEditorModes();

    return {
      setSource(source) {
        updateActiveSource(source, { pushHistory: true });
        syncEditorFromActive();
      },
      setFiles(files, activeFileId = "") {
        const input = Array.isArray(files) ? files : [];
        const normalized = [];
        input.forEach((file) => {
          const next = normalizeFile(file, normalized);
          normalized.push(next);
        });
        if (!normalized.length) {
          normalized.push(createScratchFile());
        }
        const target = String(activeFileId || "").trim();
        const active = normalized.find((file) => file.id === target || file.name === target) || normalized[0];
        const applied = applyFiles(normalized, active.id, true, { reason: "setFiles" });
        return applied ? { ...applied } : null;
      },
      createFile({ name = "untitled.s", source = "" } = {}) {
        const state = ensureState();
        const safeName = availableFileName(name, state.files);
        const file = normalizeFile({ id: createFileId(), name: safeName, source }, state.files);
        const applied = applyFiles(buildFilesForIncomingActiveFile(state, file), file.id, true, { reason: "createFile", file });
        return applied ? file : null;
      },
      openFile(name, source, activate = true, options = {}) {
        let resolvedActivate = activate;
        let resolvedOptions = options;
        if (activate && typeof activate === "object") {
          resolvedOptions = activate;
          resolvedActivate = activate.activate !== false;
        }
        const state = ensureState();
        const id = resolvedOptions.id ?? createFileId();
        const safeName = availableFileName(name, state.files, id, resolvedOptions.projectOwned !== false);
        const file = normalizeFile({ ...resolvedOptions, id, name: safeName, source }, state.files);
        const files = buildFilesForIncomingActiveFile(state, file);
        const applied = applyFiles(files, resolvedActivate ? file.id : state.activeFileId, resolvedActivate, { reason: "openFile", file });
        return applied ? file : null;
      },
      renameFile(fileId, name) {
        const { files, activeFileId } = ensureState();
        const idx = files.findIndex((file) => file.id === fileId);
        if (idx < 0) return null;
        const updated = [...files];
        const safeName = availableFileName(name, files, fileId, files[idx].projectOwned !== false);
        updated[idx] = { ...updated[idx], name: safeName };
        const applied = applyFiles(updated, activeFileId, false, { reason: "rename" });
        if (!applied) return null;
        renderTabs();
        return updated[idx];
      },
      closeFile(fileId) {
        const { files, activeFileId } = ensureState();
        const idx = files.findIndex((file) => file.id === fileId);
        if (idx < 0) return null;

        if (files.length <= 1) {
          const replacement = createScratchFile();
          applyFiles([replacement], replacement.id, true, { reason: "close" });
          return { closed: files[idx], fallbackCreated: true, remaining: 1 };
        }

        const updated = files.filter((file) => file.id !== fileId);
        const nextIndex = Math.max(0, Math.min(idx, updated.length - 1));
        const wasActive = fileId === activeFileId;
        applyFiles(updated, wasActive ? updated[nextIndex].id : activeFileId, wasActive, { reason: "close" });
        return { closed: files[idx], fallbackCreated: false, remaining: updated.length };
      },
      closeAll() {
        const { files } = ensureState();
        const closedCount = files.length;
        const replacement = createScratchFile();
        applyFiles([replacement], replacement.id, true, { reason: "closeAll" });
        return { closedCount, replacement };
      },
      closeOthers(keepFileId) {
        const { files, activeFileId } = ensureState();
        const keep = files.find((file) => file.id === keepFileId);
        if (!keep) return null;
        const closed = files.filter((file) => file.id !== keep.id);
        if (!closed.length) return { closed: [], kept: keep };
        const syncEditor = activeFileId !== keep.id;
        applyFiles([keep], keep.id, syncEditor, { reason: "close" });
        return { closed, kept: keep };
      },
      markFileSaved(fileId) {
        const { files, activeFileId } = ensureState();
        const idx = files.findIndex((file) => file.id === (fileId ?? activeFileId));
        if (idx < 0) return null;
        const updated = [...files];
        const active = updated[idx];
        updated[idx] = { ...active, savedSource: active.source };
        applyFiles(updated, activeFileId, false, { reason: "markSaved" });
        return updated[idx];
      },
      markProjectOwnedSaved() {
        const { files, activeFileId } = ensureState();
        const updated = files.map((file) => (
          file?.projectOwned === false
            ? file
            : { ...file, savedSource: String(file.source ?? "") }
        ));
        applyFiles(updated, activeFileId, false, { reason: "markProjectSaved" });
        return updated.map((file) => ({ ...file }));
      },
      getDirtyFiles() {
        const { files } = ensureState();
        return files
          .filter((file) => file.source !== file.savedSource)
          .map((file) => ({ ...file }));
      },
      hasDirtyFiles() {
        const { files } = ensureState();
        return files.some((file) => file.source !== file.savedSource);
      },
      isActiveDirty() {
        const { active } = ensureState();
        return active.source !== active.savedSource;
      },
      undo() {
        const { files, activeFileId } = ensureState();
        const idx = files.findIndex((file) => file.id === activeFileId);
        if (idx < 0) return false;
        const updatedFiles = [...files];
        const current = files[idx];
        if (current.readOnly === true) return false;
        const undoStack = Array.isArray(current.undoStack) ? [...current.undoStack] : [current.source];
        if (undoStack.length <= 1) return false;
        const currentSource = undoStack.pop();
        const previous = undoStack[undoStack.length - 1] ?? "";
        const redoStack = [currentSource, ...(Array.isArray(current.redoStack) ? current.redoStack : [])].slice(0, HISTORY_LIMIT);
        updatedFiles[idx] = { ...current, source: previous, undoStack, redoStack };
        applyFiles(updatedFiles, activeFileId, true, { reason: "undo" });
        return true;
      },
      redo() {
        const { files, activeFileId } = ensureState();
        const idx = files.findIndex((file) => file.id === activeFileId);
        if (idx < 0) return false;
        const updatedFiles = [...files];
        const current = files[idx];
        if (current.readOnly === true) return false;
        const redoStack = Array.isArray(current.redoStack) ? [...current.redoStack] : [];
        if (!redoStack.length) return false;
        const source = redoStack.shift();
        const undoStack = [...(Array.isArray(current.undoStack) ? current.undoStack : [current.source]), source].slice(-HISTORY_LIMIT);
        updatedFiles[idx] = { ...current, source, undoStack, redoStack };
        applyFiles(updatedFiles, activeFileId, true, { reason: "redo" });
        return true;
      },
      getActiveFile() {
        return ensureState().active;
      },
      getFiles() {
        const state = ensureState();
        return state.files.map((file) => ({ ...file }));
      },
      getFileMap() {
        const map = new Map();
        const state = ensureState();
        state.files.forEach((file) => map.set(file.name, file.source));
        return map;
      },
      activateFile(fileId) {
        activateFile(fileId);
        return ensureState().active;
      },
      activateFileByName(fileName) {
        const { files, activeFileId } = ensureState();
        const target = files.find((file) => file.name === String(fileName || "").trim());
        if (!target) return null;
        if (target.id !== activeFileId) activateFile(target.id);
        return ensureState().active;
      },
      refreshStatus() {
        updateStatus();
      },
      setActiveFileChangeHandler(handler, options = {}) {
        activeFileChangeHandler = typeof handler === "function" ? handler : null;
        lastActiveFileChangeKey = "";
        if (activeFileChangeHandler && options.emitCurrent !== false) {
          notifyActiveFileChange(ensureState().active);
        }
      },
      setCloseFileRequestHandler(handler) {
        closeFileRequestHandler = typeof handler === "function" ? handler : null;
      },
      setFilesChangeGuard(handler) {
        filesChangeGuard = typeof handler === "function" ? handler : null;
      },
      setProjectFileNames(handler) {
        getProjectFileNames = handler;
      },
      focus() {
        editor.focus();
      },
      setPreservedSelection,
      clearPreservedSelection
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
