import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("deployment URLs reject active schemes and embedded credentials, then use safe fallbacks", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-public-library.js"], {
    URL,
    URLSearchParams,
    location: {
      origin: "https://university.example",
      hostname: "university.example",
      pathname: "/lab/",
      search: "",
      hash: ""
    },
    WebMarsConfig: {
      appBasePath: "/lab/",
      publicBaseUrl: "javascript:alert(1)",
      backMarsApiBase: "data:text/plain,untrusted",
      manualUrl: "javascript:alert(1)",
      supportUrl: "https://user:password@support.example/help"
    }
  });
  const { config, buildExampleUrl } = context.WebMarsModules.publicLibrary;

  assert.equal(config.publicBaseUrl, "https://university.example/lab");
  assert.equal(config.backMarsApiBase, "https://university.example/api");
  assert.equal(config.manualUrl, "");
  assert.equal(config.supportUrl, "");
  assert.equal(buildExampleUrl("lesson01-registers"), "https://university.example/lab/e/lesson01-registers");
});
