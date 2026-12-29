(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function normalizeLanguageCode(language) {
    const code = String(language || "").trim().toLowerCase().replace(/_/g, "-");
    return /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(code) ? code : "";
  }

  function expandLanguageVariants(language) {
    const normalized = normalizeLanguageCode(language);
    if (!normalized) return [];
    const base = normalized.split("-")[0];
    return normalized === base ? [normalized] : [normalized, base];
  }

  function uniqueStrings(values) {
    return [...new Set(values.map(value => String(value || "").trim()).filter(Boolean))];
  }

  function normalizeExampleLanguageList(value) {
    if (!Array.isArray(value)) return [];
    return uniqueStrings(value.flatMap((entry) => expandLanguageVariants(entry)));
  }

  function normalizeExampleRelativePath(path) {
    const normalized = String(path || "").trim().replace(/\\/g, "/");
    if (!normalized) return "";
    const relative = normalized.replace(/^(?:\.\/|\/)?examples\/|^\.\//, "");
    if (/[%?#:\u0000-\u001f\u007f]/.test(relative)
        || relative.split("/").some(part => !part || part === "." || part === "..")) return "";
    return relative;
  }

  function toExampleResourcePath(relativePath) {
    return `./examples/${relativePath}`;
  }

  function normalizeExampleFileEntry(entry, fallbackPath) {
    if (typeof entry === "string") {
      const relativePath = normalizeExampleRelativePath(entry);
      if (!relativePath) return null;
      return {
        path: relativePath,
        name: relativePath,
        main: false,
        shared: false
      };
    }
    if (!entry || typeof entry !== "object") return null;
    const rawPath = String(entry.path || entry.file || entry.name || fallbackPath || "").trim();
    const relativePath = normalizeExampleRelativePath(rawPath);
    if (!relativePath) return null;
    const displayName = String(entry.name || relativePath).trim() || relativePath;
    return {
      path: relativePath,
      name: displayName,
      main: entry.main === true,
      // Language-neutral include: never looked for under a language folder.
      shared: entry.shared === true
    };
  }

  function normalizeExampleFiles(entry, fallbackPath) {
    const entries = Array.isArray(entry?.files) && entry.files.length
      ? entry.files
      : [fallbackPath];
    const files = entries
      .map((fileEntry) => normalizeExampleFileEntry(fileEntry, fallbackPath))
      .filter(Boolean);
    if (files.length !== entries.length || !files.length) return [];
    if (!files.some((file) => file.main)) {
      files[0] = { ...files[0], main: true };
    }
    return files;
  }

  function normalizeExampleEntry(entry, manifestLanguages) {
    if (typeof entry === "string") entry = { path: entry };
    if (!entry || typeof entry !== "object") return null;
    const rawPath = String(entry.path || entry.file || entry.name || "").trim();
    if (!rawPath) return null;
    const relativePath = normalizeExampleRelativePath(rawPath);
    if (!relativePath) return null;
    const path = toExampleResourcePath(relativePath);
    const label = String(entry.label || entry.name || rawPath).trim() || (path.split("/").pop() || path);
    const category = String(entry.category || "Learn").trim() || "Learn";
    const minSubset = String(entry.minSubset || "").trim().toUpperCase();
    const languages = normalizeExampleLanguageList(entry.languages === "*" ? manifestLanguages : entry.languages);
    const files = normalizeExampleFiles(entry, relativePath);
    if (!files.length) return null;
    return {
      label,
      path,
      relativePath,
      category,
      minSubset,
      languages,
      files,
      localizedStrings: entry.localizedStrings === true,
      systemMode: entry.systemMode === true,
      buildSystem: String(entry.buildSystem || "").trim().toLowerCase(),
      id: String(entry.id || relativePath || label).trim() || relativePath || label
    };
  }

  function createExampleCatalog({
    loadStartupTextResource, loadTextResource, getLanguage, getFallbackLanguage,
    getAvailableLanguages, stripComment, translateText, publicLibrary
  }) {
    const entries = [];
    const exampleVariantCache = new Map();
    const sharedCatalogs = new Map();
    let defaultLanguage = "en";
    let manifestLanguages = [defaultLanguage];
    let sharedCommentIndex;
    let stableIds = [];

    function currentLanguage() {
      return normalizeLanguageCode(getLanguage()) || "en";
    }

    function buildExampleLanguageOrder(example) {
      const current = currentLanguage();
      const fallback = normalizeLanguageCode(getFallbackLanguage() || defaultLanguage || "en");
      const declaredLanguages = normalizeExampleLanguageList(manifestLanguages);
      const exampleLanguages = normalizeExampleLanguageList(example?.languages);
      const appLanguages = getAvailableLanguages().flatMap((language) => expandLanguageVariants(language));
      return uniqueStrings([
        ...expandLanguageVariants(current),
        ...expandLanguageVariants(fallback),
        ...expandLanguageVariants(defaultLanguage),
        "en",
        ...exampleLanguages,
        ...declaredLanguages,
        ...appLanguages
      ]);
    }

    function buildExampleVariantCacheKey(example) {
      return `${example?.id || example?.path || example?.label || "example"}::${currentLanguage()}`;
    }

    function loadSharedCatalog(path) {
      if (!sharedCatalogs.has(path)) {
        const request = loadTextResource(path).then(JSON.parse).catch(error => {
          sharedCatalogs.delete(path);
          throw error;
        });
        sharedCatalogs.set(path, request);
      }
      return sharedCatalogs.get(path);
    }

    async function loadSharedExampleComments(language) {
      if (!language || language === "en") return null;
      try {
        const indexPath = sharedCommentIndex;
        const [catalog, ids] = await Promise.all([
          loadSharedCatalog(`./examples/${language}/shared-comments.json`),
          indexPath ? loadSharedCatalog(toExampleResourcePath(indexPath)).catch(() => null) : null
        ]);
        if (catalog.byId && !ids) return null;
        return { translations: catalog.byId || catalog, ids: catalog.byId ? ids : null };
      } catch {
        return null;
      }
    }

    function translatedComment(comment, catalog) {
      const text = comment.trim();
      const key = catalog.ids ? catalog.ids[text] : text;
      if (!key || !Object.prototype.hasOwnProperty.call(catalog.translations, key)) return comment;
      const translation = catalog.translations[key];
      if (typeof translation !== "string" || !translation.trim() || /[\r\n\u2028\u2029]/.test(translation)) return comment;
      return comment.replace(/\S(?:[\s\S]*\S)?/, () => translation);
    }

    function runtimeLiteral(original, key, strings) {
      if (!strings || !Object.prototype.hasOwnProperty.call(strings, key)) return original;
      const value = strings[key];
      // Translation values are single source-literal bodies. They cannot close
      // the enclosing quote, introduce control bytes, or change a printf argument.
      if (typeof value !== "string" || !value.length || value.includes("??/")
          || !/^(?:[^"\\\x00-\x1f\x7f\u2028\u2029]|\\["'\\abfnrtv0-7x])*$/u.test(value)) return original;
      const signature = text => (text.match(/\\(?:x[\da-fA-F]+|[0-7]{1,3}|[^"'\\])|%(?:%|[+#0-]*\d*(?:\.\d+)?(?:hh|ll|[hljztL])?[cdiufFeEgGosxXpn])/g) || []).join("|");
      return signature(original) === signature(value) ? value : original;
    }

    function localizeSharedAssembly(source, catalog, strings) {
      return source.replace(/[^\r\n]+/g, (line) => {
        // Follow the assembler's quote rules so a "#" inside a string stays data.
        const code = stripComment(line);
        const suffix = line.slice(code.length);
        const localized = strings ? code.replace(
          /^(\s*([A-Za-z_.$][\w.$]*):\s*\.asciiz?\s+")((?:\\.|[^"\\])*)("\s*)$/i,
          (_, head, label, body, tail) => head + runtimeLiteral(body, label, strings) + tail
        ) : code;
        return localized + (catalog && suffix ? "#" + translatedComment(suffix.slice(1), catalog) : suffix);
      });
    }

    function localizeSharedC(source, catalog, strings) {
      // C joins continued lines before recognizing strings and comments. Keep
      // the original offsets so the editor retains every macro and line break.
      const splices = [];
      let removed = 0;
      const logical = source.replace(/\\(?:\r\n|[\r\n])/g, (splice, offset) => {
        splices.push({ offset: offset - removed, width: splice.length });
        removed += splice.length;
        return "";
      });
      const tokens = /\bPM_TEXT(\s*\(\s*")((?:\\[^\r\n]|[^"\\\r\n])*)("\s*\))|"(?:\\[^\r\n]|[^"\\\r\n])*"?|'(?:\\[^\r\n]|[^'\\\r\n])*'?|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*/g;
      let result = "", copied = 0, nextSplice = 0, shift = 0;
      for (const token of logical.matchAll(tokens)) {
        let replacement;
        if (token[1] !== undefined) {
          const translated = runtimeLiteral(token[2], token[2], strings);
          if (translated === token[2]) continue;
          replacement = "PM_TEXT" + token[1] + translated + token[3];
        } else {
          if (!catalog || !token[0].startsWith("//")) continue;
          const original = token[0].slice(2);
          if (/^\s*(?:@|#use\b)/.test(original)) continue;
          const translated = translatedComment(original, catalog);
          // A translation cannot turn a note into a contract or splice the next line.
          if (translated === original || /^\s*@|(?:\\|\?\?\/)\s*$/.test(translated)) continue;
          replacement = "//" + translated;
        }
        while (nextSplice < splices.length && splices[nextSplice].offset <= token.index) {
          shift += splices[nextSplice++].width;
        }
        const start = token.index + shift;
        if (!source.startsWith(token[0], start)) continue;
        result += source.slice(copied, start) + replacement;
        copied = start + token[0].length;
      }
      return result + source.slice(copied);
    }

    async function loadExampleVariant(example, language) {
      const files = Array.isArray(example?.files) ? example.files : [];
      const [sharedComments, strings] = await Promise.all([
        files.some((file) => file.shared === true) ? loadSharedExampleComments(language) : null,
        example.localizedStrings && language
          ? loadSharedCatalog(`./examples/${language}/runtime-strings.json`).then(catalog => {
            const strings = catalog[example.id];
            if (!Object.prototype.hasOwnProperty.call(catalog, example.id) || !strings || typeof strings !== "object" || Array.isArray(strings)) {
              throw new Error("Missing example strings: " + example.id);
            }
            return Object.keys(strings).length ? strings : null;
          }) : null
      ]);
      const loadedFiles = [];
      for (const file of files) {
        const logicalPath = normalizeExampleRelativePath(file.path);
        if (!logicalPath) throw new Error(translateText("Failed to load file."));
        const sharedPath = toExampleResourcePath(logicalPath);
        // A file the manifest marks as shared has no localized copy anywhere, so
        // asking for one is a guaranteed 404.
        let candidatePath = language && file.shared !== true
          ? `./examples/${language}/${logicalPath}`
          : sharedPath;
        let source;
        try {
          source = await loadTextResource(candidatePath);
        } catch (error) {
          // A shared include with no localized copy must not discard the whole
          // localized variant: MARS-OS keeps its translated shell and takes the
          // language-neutral kernel from the root.
          if (!language || candidatePath === sharedPath) throw error;
          candidatePath = sharedPath;
          source = await loadTextResource(candidatePath);
        }
        if ((sharedComments || strings) && file.shared === true) {
          if (/\.(?:asm|s)$/i.test(logicalPath)) source = localizeSharedAssembly(source, sharedComments, strings);
          if (/\.(?:c|c0|h)$/i.test(logicalPath)) source = localizeSharedC(source, sharedComments, strings);
        }
        loadedFiles.push({
          path: candidatePath,
          source,
          logicalPath,
          name: String(file.name || logicalPath).trim() || logicalPath || "example.asm",
          main: file.main === true
        });
      }
      return {
        language: language || null,
        files: loadedFiles
      };
    }

    async function loadLocalizedExample(example) {
      const cacheKey = buildExampleVariantCacheKey(example);
      const cached = exampleVariantCache.get(cacheKey);
      if (cached) {
        try {
          return await loadExampleVariant(example, cached.language);
        } catch {
          exampleVariantCache.delete(cacheKey);
        }
      }

      // Only entries that declare a localized copy are probed per language. Without
      // this, every shared example fired one 404 per language before falling back
      // to the root file it was always going to use.
      const languages = normalizeExampleLanguageList(example?.languages).length
        ? buildExampleLanguageOrder(example)
        : [];
      const candidates = example.localizedStrings ? languages.filter(language => example.languages.includes(language)) : languages;
      for (const language of [...candidates, null]) {
        try {
          const variant = await loadExampleVariant(example, language);
          exampleVariantCache.set(cacheKey, { language });
          return variant;
        } catch (error) {
          if (language === null) throw error || new Error(translateText("Failed to load file."));
        }
      }
    }

    async function discover() {
      try {
        const manifest = JSON.parse(await loadStartupTextResource("./examples/examples.json"));
        const rows = Array.isArray(manifest) ? manifest : manifest?.examples;
        if (manifest && !Array.isArray(manifest)) {
          defaultLanguage = normalizeLanguageCode(manifest.defaultLanguage) || defaultLanguage;
          manifestLanguages = uniqueStrings([defaultLanguage, ...normalizeExampleLanguageList(manifest.languages)]);
          sharedCommentIndex = normalizeExampleRelativePath(manifest.sharedCommentIndex);
        }
        const byPath = new Map();
        for (const row of Array.isArray(rows) ? rows : []) {
          const entry = normalizeExampleEntry(row, manifestLanguages);
          if (entry) byPath.set(entry.path, entry);
        }
        entries.push(...byPath.values());
      } catch {
        // The examples menu stays empty if its optional manifest is unavailable.
      }
      try {
        const text = await loadStartupTextResource("./examples/stable-ids.json");
        stableIds = publicLibrary.normalizeExampleRegistry(JSON.parse(text));
      } catch {
        // Older installations use the manifest directly for stable links.
      }
    }

    function findById(id) {
      if (stableIds.length) {
        const target = publicLibrary.resolveExampleRegistryId(id, stableIds);
        if (target.status !== "active") return null;
        id = target.id;
      }
      return entries.find(entry => String(entry.id || "").toLowerCase() === id) || null;
    }

    return { entries, ready: discover(), currentLanguage, findById, load: loadLocalizedExample };
  }

  registry.createExampleCatalog = createExampleCatalog;
})();
