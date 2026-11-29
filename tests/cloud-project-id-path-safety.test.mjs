import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("cloud project IDs cannot escape or alter the project resource path", async () => {
  const requests = [];
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-cloud-client.js"
  ], { URL, TextDecoder });
  const api = WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api",
    getContext: () => "",
    fetchResponse: async (url) => {
      requests.push(url);
      return Response.json({ project: { id: 42 } });
    }
  });

  await assert.rejects(api.loadCloudProject("../me"), { name: "TypeError" });
  await assert.rejects(api.loadCloudProject("..\\me"), { name: "TypeError" });
  await assert.rejects(api.loadCloudProject(".."), { name: "TypeError" });
  assert.deepEqual(requests, []);

  await api.loadCloudProject("42?include=documents#fragment");
  assert.deepEqual(requests, ["/api/projects/42%3Finclude%3Ddocuments%23fragment"]);
});
