import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("cloud clients omit credentials and context for origins outside the configured API", async () => {
  const cloudCalls = [];
  const libraryCalls = [];
  const context = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-cloud-client.js",
    "assets/js/app-modules/19-public-library.js"
  ], {
    URL,
    TextDecoder,
    WebMarsConfig: { backMarsApiBase: "https://api.example.test/api" },
    async fetch(url, options) {
      libraryCalls.push({ url, options });
      return new Response("{}", { headers: { "content-type": "application/json" } });
    }
  });
  const cloud = context.WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "https://api.example.test/api",
    getContext: () => "private-workspace",
    fetchResponse: async (url, options) => {
      cloudCalls.push({ url, options });
      return new Response("{}", { headers: { "content-type": "application/json" } });
    }
  });

  await cloud.cloudRequestJson("https://upload.example.test/object", {
    method: "POST", body: {}, headers: { Authorization: "Bearer test-only", "X-WebMARS-Context": "private-workspace" }
  });
  assert.equal(cloudCalls[0].options.credentials, "omit");
  assert.equal(cloudCalls[0].options.redirect, "error");
  assert.equal(cloudCalls[0].options.headers["X-WebMARS-Context"], undefined);
  assert.equal(cloudCalls[0].options.headers.Authorization, undefined);

  await cloud.cloudRequestJson("https://api.example.test/api/projects", { method: "GET" });
  assert.equal(cloudCalls[1].options.credentials, "include");
  assert.equal(cloudCalls[1].options.redirect, "error");
  assert.equal(cloudCalls[1].options.headers["X-WebMARS-Context"], "private-workspace");

  await context.WebMarsModules.publicLibrary.requestJson("https://upload.example.test/object", {
    headers: { Authorization: "Bearer test-only" }
  });
  assert.equal(libraryCalls[0].options.credentials, "omit");
  assert.equal(libraryCalls[0].options.redirect, "error");
  assert.equal(libraryCalls[0].options.headers.Authorization, undefined);
  await context.WebMarsModules.publicLibrary.requestJson("/publications");
  assert.equal(libraryCalls[1].options.credentials, "include");
  assert.equal(libraryCalls[1].options.redirect, "error");
});
