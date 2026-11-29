import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";
import { createCloudProjects, createWorkspace } from "./helpers/projects.mjs";

let publicFetch = async () => new Response('{"ok":true}');
const { WebMarsModules } = await loadScripts([
  "assets/js/app-modules/19-http-response.js",
  "assets/js/app-modules/19-public-library.js",
  "assets/js/app-modules/19-cloud-client.js"
], { URL, URLSearchParams, TextDecoder, AbortController, setTimeout, clearTimeout, fetch: (...args) => publicFetch(...args) });
const { parseTimestampValue } = createCloudProjects(createWorkspace());

function client(overrides = {}) {
  return WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api", getContext: () => "", parseTimestampValue,
    ...overrides
  });
}

test("instance configuration controls the API base and whether user preferences can override it", () => {
  const config = { hostname: "localhost", defaultBase: "https://default.test/api/", instance: {} };
  const api = client({ getConfiguration: () => config });
  const preferences = { cloudApiBase: " https://mine.test/api/// " };
  assert.equal(api.resolveCloudApiBase(preferences), "http://localhost:5000/api");
  for (const [hostname, apiHost] of [["127.0.0.1", "127.0.0.1"], ["::1", "[::1]"], ["[::1]", "[::1]"]]) {
    config.hostname = hostname;
    assert.equal(api.resolveCloudApiBase(preferences), `http://${apiHost}:5000/api`);
  }
  config.hostname = "host.test";
  assert.equal(api.resolveCloudApiBase(preferences), "https://default.test/api");
  config.legacyBase = "https://legacy.test/api/";
  assert.equal(api.resolveCloudApiBase(preferences), "https://legacy.test/api");
  config.instance.backMarsApiBase = "https://instance.test/api/";
  assert.equal(api.resolveDefaultCloudApiBase(), "https://instance.test/api");
  assert.equal(api.resolveCloudApiBase(preferences), "https://instance.test/api");
  config.instance.allowBackMarsOverride = true;
  assert.equal(api.resolveCloudApiBase(preferences), "https://mine.test/api");
  assert.equal(api.resolveCloudApiBase({}), "https://instance.test/api");
});

test("JSON requests preserve credentials, context, version headers, cancellation and caller-supplied bodies", async () => {
  const calls = [];
  let context = "internal";
  const api = client({
    getContext: () => context,
    fetchResponse: async (url, options) => { calls.push({ url, options }); return new Response('{"ok":true}'); }
  });
  const signal = new AbortController().signal;
  assert.equal((await api.cloudRequestJson(" projects/17 ", {
    method: " put ", headers: { "If-Match": "v2" }, signal, body: { name: "lab.p" }
  })).ok, true);
  const [first] = calls;
  assert.equal(first.url, "/api/projects/17");
  assert.deepEqual({ ...first.options }, {
    method: "PUT", credentials: "include", mode: "same-origin", redirect: "error", signal: first.options.signal, body: '{"name":"lab.p"}',
    headers: first.options.headers
  });
  assert.notEqual(first.options.signal, signal);
  assert.deepEqual({ ...first.options.headers }, {
    Accept: "application/json", "X-WebMARS-Context": "internal", "If-Match": "v2", "Content-Type": "application/json"
  });
  context = "";
  await api.cloudRequestJson("https://service.test/upload", { method: "POST", body: "text", headers: { "content-type": "text/plain" } });
  assert.equal(calls[1].url, "https://service.test/upload");
  assert.equal(calls[1].options.mode, "cors");
  assert.equal(calls[1].options.redirect, "error");
  assert.equal(calls[1].options.credentials, "omit");
  assert.equal(calls[1].options.body, "text");
  assert.deepEqual({ ...calls[1].options.headers }, {
    Accept: "application/json", "content-type": "text/plain"
  });
  await api.cloudRequestJson("/me");
  assert.equal(calls[2].options.method, "GET");
  assert.equal(calls[2].options.headers["Content-Type"], undefined);
  assert.equal(calls[2].options.body, undefined);
});

test("Cloud JSON responses enforce the shared byte limit and cancel oversized streams", async () => {
  const validApi = client({ fetchResponse: async () => new Response('{"ok":true}') });
  assert.equal((await validApi.cloudRequestJson("/projects")).ok, true);
  assert.equal((await WebMarsModules.publicLibrary.requestJson("/publications")).ok, true);

  let cloudCancelled = false;
  let libraryCancelled = false;
  const { MAX_HTTP_RESPONSE_BYTES } = WebMarsModules.httpResponse;
  const oversizedResponse = (onCancel) => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"ok":true}')); },
    cancel: onCancel
  }), { headers: { "content-length": String(MAX_HTTP_RESPONSE_BYTES + 1) } });
  const api = client({ fetchResponse: async () => oversizedResponse(() => { cloudCancelled = true; }) });

  await assert.rejects(api.cloudRequestJson("/projects"), { code: "ERR_RESPONSE_TOO_LARGE" });
  assert.equal(cloudCancelled, true);

  publicFetch = async () => oversizedResponse(() => { libraryCancelled = true; });
  await assert.rejects(WebMarsModules.publicLibrary.requestJson("/publications"), { code: "ERR_RESPONSE_TOO_LARGE" });
  assert.equal(libraryCancelled, true);
});

test("the client keeps HTTP status and JSON error details and distinguishes network failures", async () => {
  const replies = [
    new Response('{"error":"stale","etag":"v3"}', { status: 409 }),
    new Response("gateway unavailable", { status: 502 }), new Response(""), new Response("invalid JSON")
  ];
  const api = client({ fetchResponse: async () => {
    if (replies.length) return replies.shift();
    throw new Error("offline");
  } });
  await assert.rejects(api.cloudRequestJson("/projects"), error => (
    error.status === 409 && error.message === "stale" && error.payload.etag === "v3"
  ));
  await assert.rejects(api.cloudRequestJson("/projects"), error => (
    error.status === 502 && error.message === "HTTP 502" && error.payload === null
  ));
  assert.equal(await api.cloudRequestJson("/projects"), null);
  assert.equal(await api.cloudRequestJson("/projects"), null);
  await assert.rejects(api.cloudRequestJson("/projects"), /Could not reach cloud service at \/api\. offline/);
});

test("concurrent session checks share the initiating options and can retry after anonymous and error responses", async () => {
  const replies = [];
  const results = [];
  const api = client({
    fetchResponse: (url) => {
      assert.equal(url, "/api/me");
      return new Promise(resolve => replies.push(resolve));
    },
    onSessionResult(state, user, error, options) { results.push({ state, user, error, options }); return state; }
  });
  const options = { silent: true, syncProjects: true };
  const first = api.refreshCloudSession(options);
  const second = api.refreshCloudSession({ silent: false });
  assert.equal(replies.length, 1);
  replies.shift()(Response.json({ authenticated: true, user: { id: 4 } }));
  assert.deepEqual(await Promise.all([first, second]), ["authenticated", "authenticated"]);
  assert.equal(results.length, 1);
  assert.equal(results[0].user.id, 4);
  assert.equal(results[0].options, options);
  const anonymous = api.refreshCloudSession();
  replies.shift()(Response.json({ authenticated: true, user: null }));
  assert.equal(await anonymous, "anonymous");
  const failed = api.refreshCloudSession();
  replies.shift()(Response.json({ error: "unavailable" }, { status: 503 }));
  assert.equal(await failed, "error");
  assert.equal(results.at(-1).error, "unavailable");
  const retry = api.refreshCloudSession();
  replies.shift()(Response.json({ authenticated: true, user: { id: 9 } }));
  assert.equal(await retry, "authenticated");
});

test("changing BackMars starts a new session check and discards late results from the old service", async () => {
  const replies = new Map();
  const applied = [];
  let base = "https://old.test/api";
  const api = client({
    getApiBase: () => base,
    fetchResponse: url => new Promise(resolve => replies.set(url, resolve)),
    onSessionResult(state, user) {
      applied.push(user.id);
      return state;
    }
  });
  const oldCheck = api.refreshCloudSession();
  base = "https://new.test/api";
  const newCheck = api.refreshCloudSession();
  replies.get("https://new.test/api/me")(Response.json({ authenticated: true, user: { id: 2 } }));
  assert.equal(await newCheck, "authenticated");
  replies.get("https://old.test/api/me")(Response.json({ authenticated: true, user: { id: 1 } }));
  assert.equal(await oldCheck, null);
  assert.deepEqual(applied, [2]);
});

test("an auth transition invalidates outstanding session reads without changing the service", async () => {
  const replies = [];
  const applied = [];
  const api = client({
    fetchResponse: url => {
      assert.equal(url, "/api/me");
      return new Promise(resolve => replies.push(resolve));
    },
    onSessionResult(state, user) {
      applied.push([state, user?.id]);
      return state;
    }
  });
  const obsoleteCheck = api.refreshCloudSession();
  api.invalidateSessionCheck();
  const newCheck = api.refreshCloudSession();
  assert.equal(replies.length, 2);
  replies[0](Response.json({ authenticated: true, user: { id: 1 } }));
  assert.equal(await obsoleteCheck, null);
  replies[1](Response.json({ authenticated: true, user: { id: 2 } }));
  assert.equal(await newCheck, "authenticated");
  assert.deepEqual(applied, [["authenticated", 2]]);
});

test("batched project lists use server time at the request midpoint and support individual documents", async () => {
  const urls = [], times = [1000, 1040, 1080, 1100];
  const replies = [
    { serverTime: new Date(7900).toISOString(), projects: [null, { id: 2 }, "invalid"] },
    { serverTime: "invalid" }, { project: { id: 2 } }, {}
  ];
  const api = client({
    now: () => times.shift(),
    fetchResponse: async url => { urls.push(url); return Response.json(replies.shift()); }
  });
  assert.deepEqual(Array.from(await api.listCloudProjects({ includeDocuments: true }), p => p.id), [2]);
  assert.equal(api.toCloudServerTime(new Date(3000).toISOString()), 9880);
  assert.equal((await api.listCloudProjects()).length, 0);
  assert.equal(api.toCloudServerTime(3000), 3000);
  assert.equal((await api.loadCloudProject(2)).id, 2);
  assert.equal(await api.loadCloudProject(3), null);
  assert.deepEqual(urls, ["/api/projects?include=documents", "/api/projects", "/api/projects/2", "/api/projects/3"]);
});
