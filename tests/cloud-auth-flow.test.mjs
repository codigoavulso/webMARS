import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { loadScripts } from "./helpers/engines.mjs";
import { createProjectSync } from "./helpers/projects.mjs";

const runtime = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
const source = runtime.slice(runtime.indexOf("async function cloudSocialSections("), runtime.indexOf("async function openCloudServerPreferencesDialog("));

test("session checks update the visible state and only start project sync for an authenticated user", async () => {
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-cloud-client.js"
  ], { URL, TextDecoder });
  const messages = [], syncs = [];
  let state;
  const effects = vm.createContext({
    setCloudSessionState(authState, user, lastError) { state = { authState, user, lastError }; },
    buildCloudStoreState: () => state,
    getCloudUserDisplayName: user => user.username,
    postMarsMessage: (text, args) => messages.push([text, args]),
    refreshCloudProjectSyncDocuments: async options => { syncs.push(options); }
  });
  vm.runInContext(runtime.match(/^function applyCloudSessionResult\([\s\S]*?^\}/m)[0], effects);
  const replies = [
    Response.json({ authenticated: true, user: { username: "user" } }),
    Response.json({ authenticated: false }), Response.json({ error: "unavailable" }, { status: 503 })
  ];
  const api = WebMarsModules.cloudClient.createCloudClient({
    getApiBase: () => "/api", getContext: () => "", fetchResponse: async () => replies.shift(),
    onSessionResult: effects.applyCloudSessionResult
  });
  assert.equal((await api.refreshCloudSession({ syncProjects: true, syncReason: "startup", postSyncStatus: false })).user.username, "user");
  assert.equal(messages[0][1].name, "user");
  assert.deepEqual({ ...syncs[0] }, { render: true, postStatus: false, reason: "startup" });
  assert.equal((await api.refreshCloudSession({ silent: true, syncProjects: true })).authState, "anonymous");
  assert.equal(messages.length, 1);
  assert.equal((await api.refreshCloudSession({ syncProjects: true })).lastError, "unavailable");
  assert.equal(messages[1][1].message, "unavailable");
  assert.equal(syncs.length, 1);
});

test("a project sync response from an old account cannot replace the new account's indicators", async () => {
  const replies = [];
  let user = { id: 1 };
  const project = owner => ({ id: "project", rootPath: "project.p", files: [{ path: "main.s", source: owner }] });
  const { sync, documents } = createProjectSync({
    getUser: () => user,
    getLocalProjects: () => [project("local")],
    client: { listCloudProjects: () => new Promise(resolve => replies.push(resolve)) }
  });
  const oldRequest = sync.refreshCloudProjectSyncDocuments();
  user = { id: 2 };
  const newRequest = sync.refreshCloudProjectSyncDocuments();
  const concurrentRequest = sync.refreshCloudProjectSyncDocuments();
  assert.equal(replies.length, 2);
  replies[1]([{ id: 2, name: "project.p", project: project("B") }]);
  assert.equal((await newRequest).ok, true);
  assert.equal((await concurrentRequest).ok, true);
  replies[0]([{ id: 1, name: "project.p", project: project("A") }]);
  assert.equal((await oldRequest).ok, false);
  assert.equal(documents.getCloudProjectSyncDocument("project.p").files[0].source, "B");
});

test("a delayed document failure from the previous account cannot clear the replacement account's cache", async () => {
  let user = { id: 1 };
  let failOldRead;
  let startedRead;
  const oldReadStarted = new Promise(resolve => { startedRead = resolve; });
  const local = { rootPath: "local.p", files: [{ path: "main.s", source: "local" }] };
  const { sync, documents } = createProjectSync({
    getUser: () => user, getLocalProjects: () => [local],
    client: {
      listCloudProjects: async () => user.id === 1
        ? [{ id: 1, name: "local.p" }]
        : [{ id: 2, name: "local.p", project: local, etag: "account-b" }],
      loadCloudProject: () => new Promise((resolve, reject) => { failOldRead = reject; startedRead(); })
    }
  });
  const oldRequest = sync.refreshCloudProjectSyncDocuments();
  await oldReadStarted;
  user = { id: 2 };
  assert.equal((await sync.refreshCloudProjectSyncDocuments()).count, 1);
  failOldRead(new Error("old account closed"));
  assert.equal((await oldRequest).ok, false);
  assert.equal(documents.getCloudProjectVersionToken("local.p"), "account-b");
});

function harness() {
  const forms = [], requests = [], sessions = [], messages = [];
  const env = {
    AbortSignal, AbortController, URL, translateText: s => s,
    cloudApiBase: "/api", cloudSessionEpoch: 1,
    cloudUser: { id: 7, email: "sample@example.test", emailVerified: false },
    ensureCloudAuthenticated: async () => true,
    window: { WebMarsUsage: { track() {} } },
    runDialogForm: async options => { forms.push(options); return { ok: false }; },
    cloudRequestJson: async (path, options) => {
      requests.push({ path, options });
      if (path === "/auth/providers") return { providers: ["google"], connected: [] };
      return { user: { id: 7, username: "sample", email: "sample@example.test" } };
    },
    setCloudSessionState: (...args) => sessions.push(args),
    refreshCloudProjectSyncDocuments: () => Promise.resolve(),
    getCloudUserDisplayName: u => u.username,
    postMarsMessage() {}, describeCloudError: e => e.message,
  };
  vm.createContext(env); vm.runInContext(source, env);
  const dialog = { getValues: () => ({}), setMessage: m => messages.push(m),
    setBusy() {}, setCancelHandler() {}, setCloseOnly() { assert.fail("Auth errors must allow retry"); } };
  return { env, forms, requests, sessions, messages, dialog };
}

test("login accepts email, keeps invalid credentials editable, and closes after success", async () => {
  const h = harness();
  await h.env.openCloudCredentialsDialog("login");
  const form = h.forms[0];
  assert.equal(form.sections[0].fields.find(f => f.name === "username").label, "Username or email");
  assert.equal((await form.beforeResolve({}, h.dialog)).close, false);
  const original = h.env.cloudRequestJson;
  h.env.cloudRequestJson = async () => { throw Object.assign(new Error("Invalid credentials"), { status: 401 }); };
  assert.equal((await form.beforeResolve({ username: "sample@example.test", password: "wrong" }, h.dialog)).close, false);
  assert.match(h.messages.at(-1), /incorrect/);
  h.env.cloudRequestJson = original;
  const result = await form.beforeResolve({ username: "sample@example.test", password: "correct-pass" }, h.dialog);
  assert.equal(result.result.value, true);
  assert.equal(h.sessions.at(-1)[0], "authenticated");
});

test("registration validates locally and duplicate accounts can be corrected", async () => {
  const h = harness(); await h.env.openCloudCredentialsDialog("register");
  const form = h.forms[0];
  assert(form.sections[0].fields.some(f => f.name === "social-google"));
  const values = { username: "sample", email: "sample@example.test", password: "12345678", repeatPassword: "different" };
  assert.equal((await form.beforeResolve(values, h.dialog)).close, false);
  assert.equal(h.requests.filter(r => r.path === "/register").length, 0);
  h.env.cloudRequestJson = async () => { throw Object.assign(new Error("duplicate"), { status: 409, payload: { field: "email" } }); };
  values.repeatPassword = values.password;
  assert.equal((await form.beforeResolve(values, h.dialog)).close, false);
  assert.match(h.messages.at(-1), /recover your password/);
});

test("switching to registration completes the original login request and never carries passwords", async () => {
  const h = harness(); let destination;
  h.env.runDialogForm = async form => {
    if (!destination) {
      const field = form.sections[0].fields.find(f => f.name === "create-account");
      await field.onClick({ getValues: () => ({ username: "sample@example.test", password: "secret" }), close: v => { destination = v; } });
      assert.equal(destination.values.email, "sample@example.test");
      assert.equal(destination.values.username, "");
      assert.equal(destination.values.password, undefined);
      return destination;
    }
    assert.equal(form.title, "Create Account");
    assert.equal(form.sections[0].fields.find(f => f.name === "email").value, "sample@example.test");
    return { ok: true, value: true };
  };
  assert.equal(await h.env.openCloudLoginDialog(), true);
});

test("recovery permits code resend and invalid codes without blocking retry", async () => {
  const h = harness(); await h.env.openPasswordResetConfirmDialog("sample@example.test");
  const form = h.forms[0];
  const fields = form.sections[0].fields;
  await fields.find(f => f.name === "resend-code").onClick(h.dialog);
  assert.equal(h.requests.at(-1).path, "/password-reset/request");
  assert.match(h.messages.at(-1), /If this email belongs/);
  h.env.cloudRequestJson = async () => { throw Object.assign(new Error("invalid code"), { status: 400 }); };
  assert.equal((await form.beforeResolve({ code: "123456", password: "12345678", repeatPassword: "12345678" }, h.dialog)).close, false);
  assert.match(h.messages.at(-1), /invalid or expired/);
});

test("password recovery rejects malformed email addresses before requesting a code", async () => {
  const h = harness();
  await h.env.openCloudPasswordResetDialog();
  const form = h.forms[0];
  for (const email of ["person@", "@example.test", "person@example", "person@@example.test", "person @example.test"]) {
    assert.equal((await form.beforeResolve({ email }, h.dialog)).close, false, email);
    assert.match(h.messages.at(-1), /valid email/);
  }
  assert.equal(h.requests.filter((request) => request.path === "/password-reset/request").length, 0);
  await form.beforeResolve({ email: " Person@Example.Test " }, h.dialog);
  assert.equal(h.requests.at(-1).options.body.email, "person@example.test");
});

test("an already linked Google identity is not offered for linking again", async () => {
  const h = harness();
  assert.equal((await h.env.cloudSocialSections("link", { providers: ["google"], connected: ["google"] })).length, 0);
  assert.equal((await h.env.cloudSocialSections("login", { providers: ["google"], connected: ["google"] }))[0].fields[0].name, "social-google");
});

const password = "sample-pass";
const authForms = [
  ["/login", env => env.openCloudCredentialsDialog("login"), { username: "sample", password }],
  ["/register", env => env.openCloudCredentialsDialog("register"), {
    username: "sample", email: "sample@example.test", password, repeatPassword: password
  }],
  ["/password-reset/confirm", env => env.openPasswordResetConfirmDialog("sample@example.test"), {
    code: "123456", password, repeatPassword: password
  }],
  ["/email-verification/confirm", env => env.openCloudEmailVerificationDialog(), { code: "123456" }]
];

test("obsolete authentication replies cannot change the current Cloud session", async () => {
  for (const [path, open, values] of authForms) {
    const h = harness();
    await open(h.env);
    let respond;
    h.env.cloudRequestJson = endpoint => {
      assert.equal(endpoint, path);
      return new Promise(resolve => { respond = resolve; });
    };
    const submission = h.forms[0].beforeResolve(values, h.dialog);
    assert.equal(typeof respond, "function", path);
    h.env.cloudSessionEpoch++;
    respond({ ok: true, user: { ...h.env.cloudUser, emailVerified: true } });
    assert.equal((await submission)?.result?.ok, false, path);
    assert.deepEqual(h.sessions, [], path);
  }
});

test("an auth form opened for a different server or verification account does not submit", async () => {
  for (const [path, open, values] of authForms) {
    const h = harness();
    await open(h.env);
    if (path === "/email-verification/confirm") {
      h.env.cloudSessionEpoch++;
      h.env.cloudUser = { ...h.env.cloudUser, id: 8 };
    } else {
      h.env.cloudApiBase = "/another-api";
    }
    const initialCalls = h.requests.length;
    const form = h.forms[0];
    const resend = form.sections[0].fields.find(field => field.name === "resend-code");
    if (resend) assert.equal((await resend.onClick(h.dialog)).result.ok, false);
    assert.equal((await form.beforeResolve(values, h.dialog)).result.ok, false, path);
    assert.equal(h.requests.length, initialCalls, path);
  }
});

test("malformed Cloud auth successes do not create a local session", async () => {
  for (const [path, open, values] of authForms) {
    const h = harness();
    await open(h.env);
    for (const malformed of [null, { ok: true }, { user: "unexpected" }, { user: [] }, { user: {} }]) {
      h.env.cloudRequestJson = async () => malformed;
      assert.equal((await h.forms[0].beforeResolve(values, h.dialog)).close, false, path);
      assert.deepEqual(h.sessions, [], path);
    }
  }
});

test("current authentication replies can still update the Cloud session", async () => {
  for (const [path, open, values] of authForms) {
    const h = harness();
    await open(h.env);
    const user = { ...h.env.cloudUser, emailVerified: true };
    h.env.cloudRequestJson = async () => ({ ok: true, user });
    assert.notEqual((await h.forms[0].beforeResolve(values, h.dialog))?.close, false, path);
    const args = path === "/email-verification/confirm"
      ? ["authenticated", user, "", { sameIdentityUpdate: true }]
      : ["authenticated", user, ""];
    assert.deepEqual(JSON.parse(JSON.stringify(h.sessions)), [args], path);
  }
});

test("email verification requires confirmation for the same account", async () => {
  const h = harness();
  await h.env.openCloudEmailVerificationDialog();
  for (const user of [{ ...h.env.cloudUser, id: 8, emailVerified: true }, h.env.cloudUser]) {
    h.env.cloudRequestJson = async () => ({ ok: true, user });
    const submission = await h.forms[0].beforeResolve({ code: "123456" }, h.dialog);
    assert.equal(submission.close, false);
    assert.deepEqual(h.sessions, []);
  }
});
