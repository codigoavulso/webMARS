(() => {
  const scope = typeof window !== "undefined" ? window : globalThis;
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});
  const HELP_REFERENCE_PATH = "./help/help-reference.json";
  const DEFAULT_HELP_MANIFEST = {
    defaultLanguage: "en",
    languages: [
      { id: "en", label: "English", dir: "en" }
    ]
  };

  const sections = [
    {
      id: "webmars",
      label: "webMARS",
      pages: [
        { id: "info", label: "Info", type: "html", file: "info.html" },
        { id: "changelog", label: "Changelog", type: "html", file: "changelog.html" }
      ]
    },
    {
      id: "mips",
      label: "MIPS",
      kind: "mips",
      pages: [
        { id: "basic", label: "Basic Instructions", type: "generated-list", listKey: "basicInstructions" },
        { id: "extended", label: "Extended (pseudo) Instructions", type: "generated-list", listKey: "extendedInstructions" },
        { id: "directives", label: "Directives", type: "generated-list", listKey: "directives" },
        { id: "syscalls", label: "Syscalls", type: "html", file: "SyscallHelp.html" },
        { id: "exceptions", label: "Exceptions", type: "html", file: "ExceptionsHelp.html" },
        { id: "macros", label: "Macros", type: "html", file: "MacrosHelp.html" }
      ]
    },
    {
      id: "mars",
      label: "Workspace",
      pages: [
        { id: "intro", label: "Getting Started", type: "html", file: "MarsHelpIntro.html" },
        { id: "ide", label: "Workspace & Files", type: "html", file: "MarsHelpIDE.html" },
        { id: "debugging", label: "Run & Debug", type: "html", file: "MarsHelpDebugging.html" },
        { id: "settings", label: "Settings", type: "html", file: "MarsHelpSettings.html" },
        { id: "tools", label: "Tools", type: "html", file: "MarsHelpTools.html" },
        { id: "command", label: "Mini-C", type: "html", file: "MarsHelpCommand.html" },
        { id: "limits", label: "Limits & Compatibility", type: "html", file: "MarsHelpLimits.html" },
        { id: "history", label: "History", type: "html", file: "MarsHelpHistory.html" }
      ]
    },
    {
      id: "license",
      label: "License",
      pages: [{ id: "main", label: "License", type: "text", file: "MARSlicense.txt" }]
    },
    {
      id: "bugs",
      label: "Support",
      pages: [{ id: "main", label: "Support", type: "html", file: "BugReportingHelp.html" }]
    },
    {
      id: "ack",
      label: "Acknowledgements",
      pages: [{ id: "main", label: "Acknowledgements", type: "html", file: "Acknowledgements.html" }]
    },
    {
      id: "song",
      label: "Instruction Set Song",
      pages: [{ id: "main", label: "Instruction Set Song", type: "html", file: "MIPSInstructionSetSong.html" }]
    }
  ];

  function getSection(sectionId) {
    return sections.find((entry) => entry.id === sectionId) || sections[0];
  }

  function getPage(section, pageId) {
    return section.pages.find((entry) => entry.id === pageId) || section.pages[0];
  }

  function normalizeHelpManifest(manifest) {
    const entries = Array.isArray(manifest?.languages) ? manifest.languages : [];
    const languages = entries
      .map((entry) => {
        if (typeof entry === "string") {
          const id = entry.trim();
          return id ? { id, label: id, dir: id } : null;
        }
        if (!entry || typeof entry !== "object") return null;
        const id = String(entry.id || entry.lang || "").trim();
        const dir = String(entry.dir || entry.path || id).trim();
        if (!id || !dir) return null;
        return {
          id,
          label: String(entry.label || id).trim() || id,
          dir
        };
      })
      .filter(Boolean);

    if (!languages.length) return DEFAULT_HELP_MANIFEST;
    const defaultLanguage = String(manifest?.defaultLanguage || languages[0].id || "en").trim() || "en";
    return { defaultLanguage, languages };
  }

  function createHelpResources({ loadText, getLanguage }) {
    let manifestPromise;
    const references = new Map();

    async function readJson(path, fallback) {
      try {
        const text = await loadText(path);
        return JSON.parse(String(text || "").replace(/^\uFEFF/, ""));
      } catch {
        return fallback;
      }
    }

    async function activeLanguage() {
      if (!manifestPromise) {
        manifestPromise = readJson("./help/languages.json", DEFAULT_HELP_MANIFEST).then(normalizeHelpManifest);
      }
      const manifest = await manifestPromise;
      const preferred = String(getLanguage() || "en").trim();
      const base = preferred.split("-")[0];
      return manifest.languages.find(entry => entry.id === preferred)
        || manifest.languages.find(entry => entry.id === base || entry.id.startsWith(`${base}-`))
        || manifest.languages.find(entry => entry.id === manifest.defaultLanguage)
        || manifest.languages[0];
    }

    async function resolvePath(pathOrFile, { alreadyResolved = false } = {}) {
      const raw = String(pathOrFile || "").trim();
      if (!raw || alreadyResolved || /^(?:[a-z]+:|\/\/)/i.test(raw)) return raw;
      const normalized = raw.replace(/\\/g, "/");
      const helpPath = normalized.startsWith("./help/") || normalized.startsWith("help/");
      if (!helpPath && normalized.includes("/")) return normalized;
      const file = helpPath ? normalized.split("/").pop() || normalized : normalized;
      return `./help/${(await activeLanguage()).dir}/${file}`;
    }

    async function getReference() {
      const { dir } = await activeLanguage();
      if (!references.has(dir)) {
        const localized = readJson(`./help/${dir}/help-reference.json`, null);
        references.set(dir, localized.then(data => data || readJson(HELP_REFERENCE_PATH, {
          basicInstructions: [], extendedInstructions: [], directives: []
        })));
      }
      return references.get(dir);
    }

    return { sections, getSection, getPage, resolvePath, getReference };
  }

  registry.createHelpResources = createHelpResources;
})();
