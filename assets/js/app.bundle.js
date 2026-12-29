(() => {
  const path = "./assets/js/startup.mjs";
  const MODULE_IMPORT_TIMEOUT_MS = 30_000;
  const url = window.WebMarsAppVersion?.withVersion?.(path) || path;
  let importSettled = false;
  let startupFailed = false;
  let timer;
  function fail(error) {
    if (startupFailed || window.__webMarsStartupFailed === true) return;
    startupFailed = true;
    importSettled = true;
    if (timer !== undefined) window.clearTimeout(timer);
    console.error("[mars-web] Could not load the startup module.", error);
    const reason = /timed out/i.test(String(error?.message || "")) ? "timeout" : "module_import";
    const detail = { ok: false, failedModule: path, stage: "pre_bundle", reason };
    window.dispatchEvent(new CustomEvent("webmars:startup-failed", { detail }));
    window.dispatchEvent(new CustomEvent("webmars:scripts-loaded", { detail }));
  }
  timer = window.setTimeout(() => fail(new Error("Startup module request timed out.")), MODULE_IMPORT_TIMEOUT_MS);
  import(new URL(url, document.baseURI).href).then(({ startWebMars }) => {
    if (importSettled) return;
    importSettled = true;
    if (timer !== undefined) window.clearTimeout(timer);
    if (window.__webMarsStartupFailed === true) return;
    return startWebMars(window, document);
  }).catch(fail);
})();
