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
      id: String(entry.id || relativePath || label).trim() || relativePath || label
    };
  }

  function createExampleCatalog({
    loadStartupTextResource, loadTextResource, getLanguage, getFallbackLanguage,
    getAvailableLanguages, stripComment, translateText, publicLibrary
  }) {
    const entries = [];
    const exampleVariantCache = new Map();
    const sharedExampleCommentCatalogs = new Map();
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

    function loadExampleCommentFile(path) {
      if (!sharedExampleCommentCatalogs.has(path)) {
        const request = loadTextResource(path).then(JSON.parse).catch(error => {
          sharedExampleCommentCatalogs.delete(path);
          throw error;
        });
        sharedExampleCommentCatalogs.set(path, request);
      }
      return sharedExampleCommentCatalogs.get(path);
    }

    async function loadSharedExampleComments(language) {
      if (!language || language === "en") return null;
      try {
        const indexPath = sharedCommentIndex;
        const [catalog, ids] = await Promise.all([
          loadExampleCommentFile(`./examples/${language}/shared-comments.json`),
          indexPath ? loadExampleCommentFile(toExampleResourcePath(indexPath)).catch(() => null) : null
        ]);
        if (catalog.byId && !ids) return null;
        return { translations: catalog.byId || catalog, ids: catalog.byId ? ids : null };
      } catch {
        return null;
      }
    }

    function localizeSharedAssembly(source, catalog) {
      return source.replace(/[^\r\n]+/g, (line) => {
        // Follow the assembler's quote rules so a "#" inside a string stays data.
        const code = stripComment(line);
        if (code.length === line.length) return line;
        const comment = line.slice(code.length + 1);
        const original = comment.trim();
        const key = catalog.ids ? catalog.ids[original] : original;
        if (!Object.hasOwn(catalog.translations, key)) return line;
        const translation = catalog.translations[key];
        if (typeof translation !== "string" || /[\r\n]/.test(translation)) return line;
        return `${code}#${comment.match(/^\s*/)[0]}${translation}`;
      });
    }

    async function loadExampleVariant(example, language) {
      const files = Array.isArray(example?.files) ? example.files : [];
      const sharedComments = files.some((file) => file.shared === true)
        ? await loadSharedExampleComments(language) : null;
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
        if (sharedComments && file.shared === true && /\.(?:asm|s)$/i.test(logicalPath)) {
          source = localizeSharedAssembly(source, sharedComments);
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
      for (const language of [...languages, null]) {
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
