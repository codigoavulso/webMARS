(() => {
  const ENGINE_MODULE_SCRIPTS = [
    "./assets/js/app-modules/00-i18n.js",
    "./assets/js/reference/pseudo-ops.generated.js",
    "./assets/js/reference/instructions.generated.js",
    "./assets/js/reference/syscalls.generated.js",
    "./assets/js/app-modules/00-core-store.js",
    "./assets/js/app-modules/00-core.js",
  ];

  const APP_MODULE_SCRIPTS = [
    "./assets/js/app-modules/05-layout-config.js",
    "./assets/js/app-modules/09-ui-translation.js",
    "./assets/js/app-modules/10-ui.js",
    "./assets/js/app-modules/11-ui-file-manager.js",
    "./assets/js/app-modules/12-ui-tool-manager.js",
    "./assets/js/app-modules/13-ui-menu-system.js",
    "./assets/js/app-modules/15-help-system.js",
    "./assets/js/app-modules/17-mini-c-interface.js",
    "./assets/js/app-modules/20-project-bootstrap.js",
    "./assets/js/app-modules/18-runtime-browser-storage.js",
    "./assets/js/app-modules/19-runtime-settings.js",
    "./assets/js/app-modules/19-runtime-benchmarks.js",
    "./assets/js/app-modules/19-public-library.js",
    "./assets/js/app-modules/19-usage-statistics.js",
    "./assets/js/app-modules/20-project-repository.js",
    "./assets/js/app-modules/21-project-manager.js",
    "./assets/js/app-modules/20-feedback.js",
    "./assets/js/app-modules/20-app-runtime.js"
  ];

  if (window.__marsWebAppBootstrapped) return;

  function withAppVersion(path) {
    return window.WebMarsAppVersion?.withVersion?.(path) || path;
  }

  function dispatchLoaderEvent(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    } catch {
      window.dispatchEvent(new Event(name));
    }
  }

  function reportModuleFailure(src) {
    console.error(`[mars-web] Failed to load module: ${src}`);
    const root = document.querySelector("#app") || document.body;
    const msg = document.createElement("pre");
    msg.textContent = `MARS web loader error: failed to load ${src}`;
    msg.style.color = "#8b0000";
    msg.style.padding = "8px";
    root.appendChild(msg);
    dispatchLoaderEvent("webmars:startup-failed", { failedModule: src });
    dispatchLoaderEvent("webmars:scripts-loaded", { ok: false, failedModule: src });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = withAppVersion(src);
      script.async = false;
      script.onload = resolve;
      script.onerror = () => reject(src);
      document.head.appendChild(script);
    });
  }

  async function bootstrap() {
    const packaged = document.querySelector('meta[name="webmars-startup-packages"]')?.content === "1";
    try {
      dispatchLoaderEvent("webmars:startup-stage", { stage: "engine" });
      if (packaged) {
        await loadScript("./assets/js/app-modules/startup-engine.js");
      } else {
        // The unbuilt source tree remains runnable without generated packages.
        for (const src of ENGINE_MODULE_SCRIPTS) await loadScript(src);
      }

      dispatchLoaderEvent("webmars:startup-stage", { stage: "interface" });
      const i18n = window.WebMarsI18n;
      const active = i18n.getLanguage();
      if (packaged) {
        const englishUi = "./assets/js/app-modules/startup-ui.js";
        if (active !== "en" && /^[a-z]{2}$/.test(active) && i18n.getLanguages().includes(active)) {
          const localizedUi = `./assets/js/app-modules/startup-ui.${active}.js`;
          await loadScript(localizedUi).catch(() => loadScript(englishUi));
        } else {
          await loadScript(englishUi);
        }
      } else {
        await loadScript("./assets/js/i18n/en.js");
        if (active !== "en") await i18n.ensureLanguage(active);
        for (const src of APP_MODULE_SCRIPTS) await loadScript(src);
      }
    } catch (src) {
      reportModuleFailure(src);
      return;
    }
    window.__marsWebAppBootstrapped = true;
    dispatchLoaderEvent("webmars:scripts-loaded", { ok: true });
  }

  void bootstrap();
})();
