(() => {
  const scope = typeof window !== "undefined" ? window : globalThis;
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});

  const MAX_PUBLIC_FILES = 128;
  const MAX_PUBLIC_FILE_BYTES = 512 * 1024;

  function validateIncomingPublicPath(pathValue) {
    const raw = String(pathValue || "");
    if (raw.length > 256) return "";
    if (!raw || raw !== raw.trim() || raw.startsWith("/") || raw.startsWith("\\") || /^[a-z]:/i.test(raw)) return "";
    if (/[\u0000-\u001f\u007f]/.test(raw)) return "";
    const normalized = raw.replace(/\\/g, "/");
    const segments = normalized.split("/");
    if (segments.length > 8 || segments.some((segment) => (
      !segment || segment !== segment.trim() || segment === "." || segment === ".."
    ))) return "";
    return normalized;
  }

  function createPublicProjects({
    publicLibrary, workspace, classifyProjectFileContent, resolveUniqueProjectName,
    textEncoder, maxProjectBytes, translateText, getLanguage, getVersion
  }) {
    function validateFiles(entries, unsafeMessage) {
      const usedPaths = new Set();
      let totalBytes = 0;
      return entries.map((entry) => {
        if (!entry || typeof entry !== "object") throw new Error(translateText("This publication contains an invalid file."));
        const path = validateIncomingPublicPath(entry.path);
        const source = String(entry.source ?? "");
        const pathKey = path.toLowerCase();
        if (!path || usedPaths.has(pathKey)) {
          throw new Error(translateText(unsafeMessage));
        }
        // Reject oversized content and project totals before classification;
        // an untrusted publication must not force expensive text inspection.
        if (source.length > MAX_PUBLIC_FILE_BYTES) {
          throw new Error(translateText("A published file is too large to open safely."));
        }
        const bytes = textEncoder ? textEncoder.encode(source).byteLength : source.length;
        if (bytes > MAX_PUBLIC_FILE_BYTES) throw new Error(translateText("A published file is too large to open safely."));
        if (totalBytes + bytes > maxProjectBytes) {
          throw new Error(translateText("This publication is larger than the local project limit."));
        }
        const classification = classifyProjectFileContent(path, source);
        if (!classification.ok) throw new Error(translateText(unsafeMessage));
        usedPaths.add(pathKey);
        totalBytes += bytes;
        return { path, source };
      });
    }

    function createLocalCopy(publication) {
      const payload = publication?.project;
      if (!payload || typeof payload !== "object"
        || String(payload.kind || "") !== "webmars-public-project"
        || Number(payload.version) !== 1) {
        throw new Error(translateText("This publication does not contain a supported public project."));
      }
      const rawFiles = Array.isArray(payload.files) ? payload.files : [];
      if (!rawFiles.length || rawFiles.length > MAX_PUBLIC_FILES) {
        throw new Error(translateText("This publication contains an invalid number of files."));
      }
      const files = validateFiles(rawFiles, "This publication contains an unsafe or unsupported file.").map((file, index) => ({
        ...file,
        id: `public-copy-${Date.now()}-${index + 1}`,
        savedSource: file.source,
        updatedAt: Date.now()
      }));
      const requestedActivePath = validateIncomingPublicPath(payload.activeFilePath);
      const activeIndex = Math.max(0, files.findIndex((file) => file.path.toLowerCase() === requestedActivePath.toLowerCase()));
      const seedName = workspace.normalizeProjectName(publication?.slug || payload.name || "public-project").replace(/\.p$/i, "");
      const uniqueName = resolveUniqueProjectName(seedName);
      return workspace.createDefaultProjectData({
        name: uniqueName,
        description: String(payload.description || publication?.description || "").slice(0, 2000),
        rootPath: `${uniqueName}.p`,
        files,
        activeFileId: files[activeIndex]?.id || files[0].id,
        settings: {},
        layout: null
      });
    }

    function serialize(project) {
      const normalized = workspace.normalizeProjectData(project);
      if (!normalized) throw new Error(translateText("Active project is not valid."));
      const normalizedFiles = workspace.normalizeProjectFiles(normalized.files);
      if (!normalizedFiles.length) throw new Error(translateText("The active project has no files to publish."));
      if (normalizedFiles.length > MAX_PUBLIC_FILES) {
        throw new Error(translateText("This publication contains an invalid number of files."));
      }
      const files = validateFiles(normalizedFiles, "The active project contains an unsafe or unsupported file.");
      const activeFile = normalized.files.find((file) => String(file.id) === String(normalized.activeFileId));
      return {
        kind: "webmars-public-project",
        version: 1,
        name: normalized.name,
        description: normalized.description,
        files,
        activeFilePath: validateIncomingPublicPath(activeFile?.path) || files[0].path
      };
    }

    function parseLink(value) {
      const raw = String(value || "").trim();
      try {
        if (/^https?:\/\//i.test(raw)) {
          const supplied = new URL(raw);
          if (supplied.origin !== new URL(publicLibrary.config.publicBaseUrl).origin) return { kind: "foreign" };
          const route = publicLibrary.parseLaunchRoute(supplied);
          return route?.kind === "publication" ? route : null;
        }
        const token = raw.replace(/^#?\/?p\//i, "");
        const parsed = publicLibrary.parsePublicationToken(token);
        return parsed ? { kind: "publication", ...parsed } : null;
      } catch {
        return null;
      }
    }

    async function load(slug, revision = null) {
      const path = publicLibrary.publicationApiPath(slug, revision);
      if (!path) throw new Error(translateText("Invalid public project link."));
      const payload = await publicLibrary.requestJson(path, { authenticated: false });
      return payload?.publication;
    }

    function metadata(values, language) {
      return {
        title: String(values.title || "").trim(),
        description: String(values.description || "").trim(),
        tags: String(values.tags || "").split(",").map(tag => tag.trim()).filter(Boolean),
        language,
        difficulty: String(values.difficulty || "beginner"),
        kind: String(values.kind || "example"),
        license: String(values.license || "unspecified").trim() || "unspecified"
      };
    }

    async function publish(values, project) {
      const payload = await publicLibrary.requestJson("/publications", {
        method: "POST",
        body: {
          ...metadata(values, getLanguage()), slug: String(values.slug || "").trim().toLowerCase(),
          instructions: "", status: values.unlisted === true ? "unlisted" : "published",
          webmarsVersion: getVersion(), project
        }
      });
      return payload?.publication;
    }

    function publicationPath(slug) {
      const path = publicLibrary.publicationApiPath(slug);
      if (!path) throw new Error(translateText("Invalid public project link."));
      return path;
    }

    function update(publication, values) {
      return publicLibrary.requestJson(publicationPath(publication.slug), {
        method: "PUT",
        body: {
          ...metadata(values, String(publication.language || getLanguage())), slug: publication.slug,
          instructions: String(values.instructions || "").trim(), status: String(values.status || "published")
        }
      });
    }

    function archive(slug) {
      return publicLibrary.requestJson(publicationPath(slug), { method: "DELETE" });
    }

    async function addRevision(slug, project) {
      const payload = await publicLibrary.requestJson(`${publicationPath(slug)}/revisions`, {
        method: "POST", body: { project, webmarsVersion: getVersion() }
      });
      return payload?.publication?.revision;
    }

    return {
      createLocalCopy, serialize, validatePath: validateIncomingPublicPath,
      parseLink, load, publish, update, archive, addRevision
    };
  }

  registry.createPublicProjects = createPublicProjects;
})();
