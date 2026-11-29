(() => {
  const path = "./assets/js/startup.mjs";
  const url = window.WebMarsAppVersion?.withVersion?.(path) || path;
  import(new URL(url, document.baseURI).href).then(({ startWebMars }) => startWebMars(window, document), error => {
    console.error("[mars-web] Could not load the startup module.", error);
    const detail = { ok: false, failedModule: path };
    window.dispatchEvent(new CustomEvent("webmars:startup-failed", { detail }));
    window.dispatchEvent(new CustomEvent("webmars:scripts-loaded", { detail }));
  });
})();
