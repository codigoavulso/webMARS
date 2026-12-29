import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, expect } from "playwright/test";
import { createStaticServer } from "../../scripts/serve.mjs";

const projectRoot = fileURLToPath(new URL("../..", import.meta.url));
const { version } = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
const roots = [
  ["source", projectRoot],
  ["release", resolve(process.env.WEBMARS_OUTPUT_DIR || resolve(projectRoot, "dist"), "webmars-" + version)]
];
const switchableConfig = (await readFile(resolve(projectRoot, "webmars-config.js"), "utf8"))
  .replace("allowBackMarsOverride: false", "allowBackMarsOverride: true");
const defaultPort = "5000";
const chosenPort = "5001";
const deletePath = "/api/v2/projects/123/trash";
let browser;
test.before(async () => {
  const executablePath = process.env.WEBMARS_BROWSER_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
});
test.after(() => browser?.close());

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function openFixture(t, root, { configure = false, mock = () => {} } = {}) {
  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1360, height: 900 } });
  t.after(async () => {
    await context.close();
    await new Promise((done, reject) => server.close(error => error ? reject(error) : done()));
  });
  await context.addInitScript(() => {
    localStorage.setItem("mars45-web-about-visited-v1", "1");
    sessionStorage.setItem("webmars-newyear-2027-seen-session", "1");
  });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, X-WebMARS-Context, If-Match",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS"
  };
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (configure && url.origin === origin && url.pathname === "/webmars-config.js") {
      return route.fulfill({ contentType: "text/javascript", body: switchableConfig });
    }
    if (url.origin === origin) return route.continue();
    if (url.hostname !== "127.0.0.1" || ![defaultPort, chosenPort].includes(url.port)) return route.abort();
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const send = (json, status = 200) => route.fulfill({ headers, json, status });
    if (await mock(url, route.request(), send) === true) return;
    if (url.pathname === "/api/me") {
      return send(configure
        ? { authenticated: true, user: { id: Number(url.port), username: "fixture" } }
        : { authenticated: false });
    }
    await send({}, 404);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.goto(origin);
  await page.waitForFunction(() => window.__webMarsRuntimeReady);
  return page;
}

const remoteRow = (page, name) => page.locator(".pm-remote-host [data-fm-row]").filter({ hasText: name });
const confirm = page => page.locator('[data-dialog-role="confirm"]:visible');

async function openSharedProjectInTwoTabs(t, root, { showManager = true } = {}) {
  const first = await openFixture(t, root);
  await first.evaluate(showManager => {
    const fixture = name => ({
      id: name, name, rootPath: name + ".p", activeFileId: name,
      files: [{ id: name, path: "main.s", source: "nop" }]
    });
    WebMarsRuntimeDebug.setProjectLibrary({
      projects: [fixture("Shared"), fixture("Keep")], activeRootPath: "Shared.p", openRootPath: "Shared.p"
    });
    if (showManager) WebMarsProjectManager.open("local");
  }, showManager);
  const second = await first.context().newPage();
  second.setDefaultTimeout(8_000);
  await second.goto(first.url());
  await second.waitForFunction(() => window.__webMarsRuntimeReady);
  return { first, second };
}

async function waitForMirroredRoots(page, roots) {
  await expect.poll(() => page.evaluate(async () => {
    const db = await WebMarsProjectRepository.ready;
    const request = db.transaction("projects", "readonly").objectStore("projects").getAll();
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result.map(entry => entry.project.rootPath).sort());
      request.onerror = () => reject(request.error);
    });
  }), { timeout: 8_000 }).toEqual(roots);
}

async function openCloudConflict(t, root, holdUpload = async () => {}) {
  const local = {
    id: "shared", name: "Shared", rootPath: "Shared.p",
    files: [{ id: "main", path: "main.s", source: "# local preview" }]
  };
  const remote = {
    id: 2, name: "Shared.p", etag: "reviewed",
    project: { ...local, files: [{ ...local.files[0], source: "# cloud version" }] }
  };
  const uploads = [];
  let accountId = 0;
  const page = await openFixture(t, root, {
    configure: true,
    async mock(url, request, send) {
      if (url.pathname === "/api/me" && accountId) {
        await send({ authenticated: true, user: { id: accountId, username: "replacement" } });
        return true;
      }
      if (url.pathname === "/api/projects/2") {
        await send({ project: remote });
        return true;
      }
      if (url.pathname !== "/api/projects") return undefined;
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        uploads.push({ port: url.port, name: body.name, source: body.project.project.files[0].source });
        await holdUpload();
        await send({ project: { id: 3, etag: "uploaded", ...body } });
      } else {
        await send({ projects: [remote] });
      }
      return true;
    }
  });
  await page.waitForFunction(() => WebMarsCloudBridge.getState().authenticated);
  await page.evaluate(project => WebMarsRuntimeDebug.setProjectLibrary({
    projects: [project], activeRootPath: project.rootPath, openRootPath: project.rootPath
  }), local);
  await page.locator('button[data-menu="Online"]').click();
  await page.locator(".menu-row").filter({ hasText: /^Project/ }).first().click();
  await page.locator(".menu-row").filter({ hasText: "Synchronize with Cloud" }).first().click();
  const dialog = page.locator('[id^="window-cloud-project-conflict-"]:visible');
  await dialog.waitFor();
  return { page, dialog, uploads, setAccount(id) { accountId = id; } };
}

async function saveEditorSource(page, source) {
  const editor = page.locator("#source-editor");
  await editor.fill(source);
  await editor.press("Control+s");
}

function readLocalProjects(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1"))
    .projects.map(project => ({ root: project.rootPath, id: project.id, source: project.files[0].source })));
}

async function openEditorFixture(t, root) {
  const page = await openFixture(t, root);
  await page.evaluate(() => {
    const files = ["alpha", "beta", "gamma"].map(id => ({ id, path: id + ".s", source: "# " + id }));
    WebMarsRuntimeDebug.setProjectLibrary({
      projects: [{ id: "editor-fixture", rootPath: "Editor.p", activeFileId: "alpha", files }],
      activeRootPath: "Editor.p", openRootPath: "Editor.p"
    });
  });
  return page;
}

const editorTab = (page, id) => page.locator(`.editor-file-tab[data-file-id="${id}"]`);
const readEditorTabs = page => page.evaluate(() => WebMarsRuntimeDebug.getEditorFiles());
const readEditorProjectFiles = page => page.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1"))
  .projects.find(project => project.id === "editor-fixture").files);

for (const [label, root] of roots) {
  test(label + ": startup recovers the whole IndexedDB catalogue only when the local one is damaged", async t => {
    const { first } = await openSharedProjectInTwoTabs(t, root, { showManager: false });
    const expected = ["Keep.p", "Shared.p"];
    const key = "mars45-web-project-library-v1";
    const projectRoots = () => first.evaluate(key => JSON.parse(localStorage.getItem(key)).projects.map(project => project.rootPath).sort(), key);
    await waitForMirroredRoots(first, expected);
    for (const raw of [null, "{bad json", "{\"projects\":null}"]) {
      await first.evaluate(({ key, raw }) => raw === null ? localStorage.removeItem(key) : localStorage.setItem(key, raw), { key, raw });
      await first.reload();
      await first.waitForFunction(() => window.__webMarsRuntimeReady);
      assert.deepEqual(await projectRoots(), expected);
      assert.equal(await first.evaluate(key => JSON.parse(localStorage.getItem(key)).activeRootPath, key), "Shared.p");
      await waitForMirroredRoots(first, expected);
    }
    await first.evaluate(key => localStorage.setItem(key, JSON.stringify({ projects: [] })), key);
    await first.reload();
    await first.waitForFunction(() => window.__webMarsRuntimeReady);
    assert.deepEqual(await projectRoots(), []);
    await waitForMirroredRoots(first, []);
  });

  test(label + ": stalled recovery protects the missing catalogue until the next reload", async t => {
    const { first } = await openSharedProjectInTwoTabs(t, root, { showManager: false });
    const expected = ["Keep.p", "Shared.p"];
    const key = "mars45-web-project-library-v1";
    await waitForMirroredRoots(first, expected);
    await first.addInitScript(() => {
      if (sessionStorage.getItem("stall-catalogue-open") !== "1") return;
      sessionStorage.removeItem("stall-catalogue-open");
      indexedDB.open = () => ({});
    });
    await first.evaluate(key => {
      localStorage.removeItem(key);
      sessionStorage.setItem("stall-catalogue-open", "1");
    }, key);
    await first.reload();
    await first.waitForFunction(() => window.__webMarsRuntimeReady);
    assert.equal(await first.evaluate(key => localStorage.getItem(key), key), null);
    await first.reload();
    await first.waitForFunction(() => window.__webMarsRuntimeReady);
    assert.deepEqual(await first.evaluate(key => JSON.parse(localStorage.getItem(key)).projects.map(project => project.rootPath).sort(), key), expected);
  });

  test(label + ": explicit reset starts with a clean default instead of recovering old projects", async t => {
    const { first } = await openSharedProjectInTwoTabs(t, root, { showManager: false });
    await waitForMirroredRoots(first, ["Keep.p", "Shared.p"]);
    await first.evaluate(() => { void commands.clearLocalData(); });
    const navigation = first.waitForEvent("framenavigated", { predicate: frame => frame === first.mainFrame() });
    await confirm(first).click();
    await navigation;
    await first.waitForFunction(() => window.__webMarsRuntimeReady);
    assert.deepEqual(await first.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1")).projects
      .map(project => project.rootPath)), ["project.p"]);
    await waitForMirroredRoots(first, ["project.p"]);
  });

  test(label + ": publication requires the installation Cloud and the reviewed account", async t => {
    const writes = [];
    let account = 1;
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, request, send) {
        if (url.pathname === "/api/me") {
          await send({ authenticated: true, user: { id: account, username: "fixture", emailVerified: true } });
        } else if (url.pathname === "/api/publications" && request.method() === "POST") {
          writes.push({ port: url.port, account });
          await send({ publication: { slug: "lesson", revision: 1 } });
        } else return undefined;
        return true;
      }
    });
    await page.evaluate(() => {
      const project = { id: "lesson", name: "Lesson", rootPath: "Lesson.p", activeFileId: "main",
        files: [{ id: "main", path: "main.s", source: "nop" }] };
      WebMarsRuntimeDebug.setProjectLibrary({ projects: [project], activeRootPath: project.rootPath, openRootPath: project.rootPath });
      WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "http://127.0.0.1:5001/api" });
    });
    assert.equal(await page.evaluate(() => commands.publicPublish()), false);
    await page.evaluate(() => WebMarsProjectManager.open("mine"));
    await page.getByText("Select this installation's Cloud server to publish or manage publications.", { exact: true }).last().waitFor();
    assert.deepEqual(writes, []);

    await page.evaluate(() => {
      WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "" });
      window.smokePublish = commands.publicPublish();
    });
    await confirm(page).waitFor();
    account = 2;
    await confirm(page).click();
    assert.equal(await page.evaluate(() => window.smokePublish), false);
    assert.deepEqual(writes, []);

    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {};
      window.smokePublish = commands.publicPublish();
    });
    await confirm(page).click();
    await page.getByText("Project Published", { exact: true }).waitFor();
    await confirm(page).click();
    assert.equal(await page.evaluate(() => window.smokePublish), true);
    assert.deepEqual(writes, [{ port: defaultPort, account: 2 }]);
  });

  test(label + ": publication archive rechecks the account behind the selected row", async t => {
    let account = 1;
    let archived = false;
    let writes = 0;
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, request, send) {
        if (url.pathname === "/api/me") {
          await send({ authenticated: true, user: { id: account, username: "fixture", emailVerified: true } });
        } else if (url.pathname === "/api/publications/mine") {
          await send({ publications: archived ? [] : [{ slug: "lesson", title: "Own lesson", status: "published" }] });
        } else if (url.pathname === "/api/publications/lesson" && request.method() === "DELETE") {
          writes++;
          archived = true;
          await send({ ok: true });
        } else return undefined;
        return true;
      }
    });
    assert.equal(await page.evaluate(() => commands.publicManage()), true);
    const row = remoteRow(page, "Own lesson");
    const archive = page.locator('.pm-remote-host [data-fm-action="archive"]');
    await row.click();
    await archive.click();
    account = 2;
    await confirm(page).click();
    await row.click();
    await archive.click();
    assert.equal(writes, 0);
    await confirm(page).click();
    await row.waitFor({ state: "detached" });
    assert.equal(writes, 1);
  });
  test(label + ": closing clean tabs leaves project files available after reload and for explicit deletion", async t => {
    const page = await openEditorFixture(t, root);
    const editor = page.locator("#source-editor");
    for (const id of ["alpha", "beta"]) {
      await editorTab(page, id).click();
      await editor.press("Control+w");
      assert.equal(await editorTab(page, id).count(), 0);
    }
    await page.locator('button[data-menu="File"]').click();
    await page.locator(".menu-row").filter({ hasText: /^Close/ }).first().click();
    await page.locator(".menu-row").filter({ hasText: "All files" }).first().click();
    assert.equal(await editorTab(page, "gamma").count(), 0);
    assert.equal((await readEditorTabs(page))[0].projectOwned, false);
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => file.path), ["alpha.s", "beta.s", "gamma.s"]);
    await page.reload();
    await page.waitForFunction(() => window.__webMarsRuntimeReady);
    assert.deepEqual((await readEditorTabs(page)).map(file => [file.name, file.projectOwned]), [["untitled.s", false]]);
    await page.evaluate(() => WebMarsProjectManager.open("local"));
    const fileRow = path => page.locator(`.pm-file-area [data-fm-row][data-project-path="${path}"]`);
    await fileRow("beta.s").click();
    assert.equal(await fileRow("beta.s").getAttribute("data-fm-selected"), "1");
    assert.equal(await editorTab(page, "beta").count(), 0);
    await fileRow("beta.s").dblclick();
    await editorTab(page, "beta").waitFor({ state: "attached" });
    assert.equal(await editor.inputValue(), "# beta");
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => file.id), ["alpha", "beta", "gamma"]);
    await page.evaluate(() => WebMarsProjectManager.open("local"));
    await fileRow("alpha.s").locator("[data-fm-checkbox]").check();
    await page.locator('.pm-file-area [data-fm-action="delete"]').click();
    await confirm(page).click();
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => file.path), ["beta.s", "gamma.s"]);
    assert.deepEqual((await readEditorTabs(page)).map(file => file.id), ["beta"]);
  });

  test(label + ": a dirty close confirms the reviewed tab and saves its original source on discard", async t => {
    const page = await openEditorFixture(t, root);
    const editor = page.locator("#source-editor");
    await editor.fill("# alpha draft");
    await editor.press("Control+w");
    await confirm(page).waitFor();
    await editorTab(page, "beta").click();
    await page.locator('[data-dialog-role="cancel"]:visible').click();
    assert.equal((await readEditorTabs(page)).find(file => file.id === "alpha").source, "# alpha draft");

    await editorTab(page, "alpha").click();
    await editor.press("Control+w");
    assert.match(await page.locator('[data-dialog-role="message"]:visible').innerText(), /Close 'alpha\.s'\?/);
    await editorTab(page, "beta").click();
    await confirm(page).click();
    assert.equal(await editor.inputValue(), "# beta");
    assert.deepEqual((await readEditorTabs(page)).map(file => file.id), ["beta", "gamma"]);
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => [file.id, file.source]), [
      ["alpha", "# alpha"], ["beta", "# beta"], ["gamma", "# gamma"]
    ]);
  });

  test(label + ": F3 resolves a closed project include without assembling other closed sources", async t => {
    const page = await openFixture(t, root);
    await page.evaluate(() => {
      const files = [
        { id: "main", path: "main.s", source: '.include "dependency.s"\n.text\n.globl main\nmain:\n li $v0, 10\n syscall\n' },
        { id: "dependency", path: "dependency.s", source: ".data\nsymbol: .word 42\n" },
        { id: "unrelated", path: "unrelated.s", source: ".not_a_valid_directive\n" }
      ];
      WebMarsRuntimeDebug.setPreferences({ assembleAll: false });
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [{ id: "editor-fixture", rootPath: "Editor.p", activeFileId: "main", files }],
        activeRootPath: "Editor.p", openRootPath: "Editor.p"
      });
    });
    const editor = page.locator("#source-editor");
    for (const id of ["dependency", "unrelated"]) {
      await editorTab(page, id).click();
      await editor.press("Control+w");
    }
    assert.deepEqual((await readEditorTabs(page)).map(file => file.id), ["main"]);
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => file.id), ["main", "dependency", "unrelated"]);
    await editor.press("F3");
    await page.waitForFunction(() => document.querySelector("#mars-messages").value.includes("Assemble: operation completed"));
    assert.match(await page.locator("#mars-messages").inputValue(), /Assemble: operation completed successfully\./);
  });

  test(label + ": Save As exports the original tab and reserves the paths of closed files", async t => {
    const page = await openEditorFixture(t, root);
    const editor = page.locator("#source-editor");
    await editorTab(page, "gamma").click();
    await editor.press("Control+w");
    await editorTab(page, "alpha").click();
    await editor.press("Control+Shift+s");
    const input = page.locator('[data-dialog-role="input"]:visible');
    assert.equal(await input.inputValue(), "alpha.s");
    await editorTab(page, "beta").click();
    await input.fill("gamma.s");
    const downloading = page.waitForEvent("download");
    await confirm(page).click();
    const download = await downloading;
    assert.equal(download.suggestedFilename(), "gamma_1.s");
    assert.equal(await readFile(await download.path(), "utf8"), "# alpha");
    assert.equal(await editor.inputValue(), "# beta");
    assert.deepEqual((await readEditorProjectFiles(page)).map(file => [file.id, file.path]), [
      ["alpha", "gamma_1.s"], ["beta", "beta.s"], ["gamma", "gamma.s"]
    ]);
  });

  test(label + ": a Save As dialog cannot rename a file in a different project with the same file ID", async t => {
    const page = await openEditorFixture(t, root);
    const editor = page.locator("#source-editor");
    await editor.press("Control+Shift+s");
    const input = page.locator('[data-dialog-role="input"]:visible');
    assert.equal(await input.inputValue(), "alpha.s");
    const choosing = page.waitForEvent("filechooser");
    await editor.press("Control+o");
    const chooser = await choosing;
    await chooser.setFiles({
      name: "Replacement.p", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({
        id: "replacement", name: "Replacement", rootPath: "Replacement.p",
        activeFileId: "alpha", files: [{ id: "alpha", path: "alpha.s", source: "# replacement project" }]
      }))
    });
    await page.waitForFunction(() => WebMarsRuntimeDebug.getEditorFiles()[0]?.source === "# replacement project");
    const downloaded = [];
    page.on("download", download => downloaded.push(download.suggestedFilename()));
    await input.fill("wrong-project.s");
    await confirm(page).click();
    const current = await readEditorTabs(page);
    assert.deepEqual(current.map(file => [file.id, file.name, file.source]), [
      ["alpha", "alpha.s", "# replacement project"]
    ]);
    assert.deepEqual(downloaded, []);
  });

  for (const dirty of [false, true]) {
    test(label + ": reloading a " + (dirty ? "dirty" : "clean") + " stale tab preserves the committed source", async t => {
      const { first, second } = await openSharedProjectInTwoTabs(t, root, { showManager: false });
      const editor = first.locator("#source-editor");
      await editor.fill("# saved in the first tab");
      await editor.press("Control+s");
      const readSource = page => page.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1"))
        .projects.find(project => project.rootPath === "Shared.p").files[0].source);
      assert.equal(await readSource(first), "# saved in the first tab");
      assert.equal(await second.locator("#source-editor").inputValue(), "nop");
      if (dirty) {
        await second.locator("#source-editor").fill("# draft in the second tab");
        await second.waitForFunction(() => document.querySelector("#mars-messages").value.includes("changed in another tab"));
      }
      second.on("dialog", dialog => dialog.accept());
      await second.reload();
      await second.waitForFunction(() => window.__webMarsRuntimeReady);
      assert.equal(await second.locator("#source-editor").inputValue(), "# saved in the first tab");
      assert.equal(await readSource(second), "# saved in the first tab");
      const drafts = await second.evaluate(() => WebMarsRuntimeDebug.getEditorFiles().filter(file => file.projectOwned === false));
      assert.deepEqual(drafts.map(file => file.source), dirty ? ["# draft in the second tab"] : []);
    });
  }

  test(label + ": a save in another tab preserves a newly imported project and its recovery mirror", async t => {
    const { first, second } = await openSharedProjectInTwoTabs(t, root);
    const descriptor = { kind: "webmars-project", version: 2, project: {
      id: "newest", name: "Newest", rootPath: "Newest.p",
      files: [{ id: "unique", path: "new.s", source: "# imported source" }]
    } };
    await first.locator(".pm-file-input").setInputFiles({
      name: "newest.webmars.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(descriptor))
    });
    await waitForMirroredRoots(first, ["Keep.p", "Newest.p", "Shared.p"]);
    const editor = second.locator("#source-editor");
    await editor.fill("# saved in second tab");
    await editor.press("Control+s");
    await second.waitForFunction(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1"))
      .projects.some(project => project.rootPath === "Shared.p" && project.files[0].source === "# saved in second tab"));
    await waitForMirroredRoots(second, ["Keep.p", "Newest.p", "Shared.p"]);
    const projects = await second.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1")).projects);
    assert.equal(projects.find(project => project.rootPath === "Newest.p").files[0].source, "# imported source");
  });

  test(label + ": a stale editor keeps its edits without recreating a deleted project", async t => {
    const { first, second } = await openSharedProjectInTwoTabs(t, root);
    await first.locator('.pm-file-area [data-fm-row][data-project-root="Shared.p"][data-tree-node-type="project"]').click();
    await first.locator('.pm-file-area [data-fm-action="delete"]').click();
    await waitForMirroredRoots(first, ["Keep.p"]);
    const editor = second.locator("#source-editor");
    await editor.fill("# pending in stale editor");
    await editor.press("Control+s");
    await second.waitForFunction(() => document.querySelector("#mars-messages").value.includes("changed in another tab"));
    const state = await second.evaluate(() => ({
      roots: JSON.parse(localStorage.getItem("mars45-web-project-library-v1")).projects.map(project => project.rootPath),
      trash: JSON.parse(localStorage.getItem("webmars-project-trash-v1")).map(project => project.rootPath),
      file: WebMarsRuntimeDebug.getEditorFiles()[0]
    }));
    assert.deepEqual(state.roots, ["Keep.p"]);
    assert.deepEqual(state.trash, ["Shared.p"]);
    assert.equal(state.file.source, "# pending in stale editor");
    assert.equal(state.file.savedSource, "nop");
    await waitForMirroredRoots(second, ["Keep.p"]);
  });

  test(label + ": logout ignores a stale Cloud session check from the same service", async t => {
    const requested = deferred();
    const release = deferred();
    t.after(release.resolve);
    let holdSession = false;
    let signedIn = true;
    const page = await openFixture(t, root, {
      async mock(url, _request, send) {
        if (url.pathname === "/api/me") {
          const payload = signedIn
            ? { authenticated: true, user: { id: 8, username: "fixture", emailVerified: true } }
            : { authenticated: false };
          if (holdSession) {
            requested.resolve();
            await release.promise;
          }
          await send(payload);
        } else if (url.pathname === "/api/logout") {
          signedIn = false;
          await send({ ok: true });
        } else return undefined;
        return true;
      }
    });
    await page.waitForFunction(() => WebMarsCloudBridge.getState().authenticated);
    holdSession = true;
    await page.evaluate(() => { window.pendingSession = WebMarsCloudBridge.refreshSession(); });
    await requested.promise;
    await page.locator('button[data-menu="Online"]').click();
    await page.locator(".menu-row").filter({ hasText: /^Account/ }).first().click();
    await page.locator(".menu-row").filter({ hasText: "Logout (fixture)" }).click();
    await page.waitForFunction(() => WebMarsCloudBridge.getState().authState === "anonymous");
    assert.equal(signedIn, false);
    release.resolve();
    assert.equal(await page.evaluate(() => window.pendingSession), null);
    assert.equal(await page.evaluate(() => WebMarsCloudBridge.getState().authState), "anonymous");
  });

  test(label + ": a delayed logout leaves the replacement Cloud session active", async t => {
    const requested = deferred();
    const release = deferred();
    t.after(release.resolve);
    const calls = [];
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, _request, send) {
        if (url.pathname !== "/api/logout") return undefined;
        calls.push(url.port);
        requested.resolve();
        await release.promise;
        await send({ ok: true });
        return true;
      }
    });
    await page.waitForFunction(() => WebMarsCloudBridge.getState().user?.id === 5000);
    await page.locator('button[data-menu="Online"]').click();
    await page.locator(".menu-row").filter({ hasText: /^Account/ }).first().click();
    await page.locator(".menu-row").filter({ hasText: "Logout (fixture)" }).click();
    await requested.promise;
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "http://127.0.0.1:5001/api" }));
    await page.waitForFunction(() => WebMarsCloudBridge.getState().user?.id === 5001);
    const reply = page.waitForResponse(response => new URL(response.url()).pathname === "/api/logout");
    release.resolve();
    await reply;
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await page.evaluate(() => WebMarsCloudBridge.getState().user?.id), 5001);
    assert.deepEqual(calls, [defaultPort]);
  });

  test(label + ": a Cloud pull reviews edits made while the request or confirmation is pending", async t => {
    const requested = deferred();
    const release = deferred();
    t.after(release.resolve);
    const project = {
      id: "shared", name: "Shared", rootPath: "Shared.p",
      files: [{ id: "main", path: "main.s", source: "nop" }]
    };
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, _request, send) {
        if (url.pathname !== "/api/projects") return undefined;
        if (url.searchParams.get("include") !== "documents") {
          await send({ projects: [] });
          return true;
        }
        requested.resolve();
        await release.promise;
        await send({ projects: [{ id: 2, name: "Shared.p", etag: "fixture", project }] });
        return true;
      }
    });
    await page.waitForFunction(() => WebMarsCloudBridge.getState().authenticated);
    await page.evaluate(project => {
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [project], activeRootPath: project.rootPath, openRootPath: project.rootPath
      });
      window.pendingPull = WebMarsProjectManagerBridge.sync(project.rootPath, "pull");
    }, project);
    await requested.promise;
    const editor = page.locator("#source-editor");
    await editor.fill("# edited during the request");
    await editor.press("Control+s");
    release.resolve();

    const firstConfirm = confirm(page);
    const firstDialogId = await firstConfirm.evaluate(button => button.closest('[id^="window-cloud-pull-project-"]').id);
    await editor.fill("# edited during the confirmation");
    await editor.press("Control+s");
    await firstConfirm.click();
    const currentDialog = page.locator(`[id^="window-cloud-pull-project-"]:not([id="${firstDialogId}"]):visible`);
    await currentDialog.locator('[data-dialog-role="cancel"]').click();
    assert.deepEqual(await page.evaluate(() => window.pendingPull), { ok: false, cancelled: true });
    assert.equal(await editor.inputValue(), "# edited during the confirmation");
    const locallySaved = await page.evaluate(() => JSON.parse(localStorage.getItem("mars45-web-project-library-v1"))
      .projects[0].files[0].source);
    assert.equal(locallySaved, "# edited during the confirmation");
  });

  test(label + ": opening a Cloud project keeps the edited same-name local project", async t => {
    const requested = deferred();
    const release = deferred();
    t.after(release.resolve);
    const local = {
      id: "shared", name: "Shared", rootPath: "Shared.p",
      files: [{ id: "main", path: "main.s", source: "# local original" }]
    };
    const remote = {
      id: 2, name: "SHARED.P", etag: "fixture",
      project: {
        ...local, name: "SHARED", rootPath: "SHARED.P",
        files: [{ ...local.files[0], source: "# cloud copy" }]
      }
    };
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, _request, send) {
        if (url.pathname === "/api/v2/projects") {
          await send({ projects: [{ id: remote.id, name: remote.name, etag: remote.etag }] });
          return true;
        }
        if (url.pathname === "/api/projects/2") {
          requested.resolve();
          await release.promise;
          await send({ project: remote });
          return true;
        }
      }
    });
    await page.waitForFunction(() => WebMarsCloudBridge.getState().authenticated);
    await page.evaluate(project => {
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [project], activeRootPath: project.rootPath, openRootPath: project.rootPath
      });
      WebMarsProjectManager.open("cloud");
    }, local);
    await remoteRow(page, remote.name).click();
    await page.locator('.pm-remote-host [data-fm-action="open"]').click();
    await requested.promise;
    await page.locator("#mode-editor").click();
    const editor = page.locator("#source-editor");
    await editor.fill("# local edit made during download");
    release.resolve();

    await page.waitForFunction(() => document.querySelector("#source-editor").value === "# cloud copy");
    const records = await readLocalProjects(page);
    assert.equal(records.length, 2);
    assert.deepEqual(records.find(project => project.id === "shared"), {
      id: "shared", root: "Shared.p", source: "# local edit made during download"
    });
    const copy = records.find(project => project.id !== "shared");
    assert.equal(copy.source, "# cloud copy");
    assert.equal(copy.root.toLowerCase(), "shared_1.p");
    await waitForMirroredRoots(page, [copy.root, local.rootPath].sort());
  });

  test(label + ": Keep both reviews the latest local edit and preserves it in a distinct copy", async t => {
    const { page, dialog, uploads } = await openCloudConflict(t, root);
    const firstId = await dialog.getAttribute("id");
    await saveEditorSource(page, "# revised while comparing");
    await dialog.getByLabel("New project name").fill("Keep");
    await dialog.locator('[data-dialog-role="confirm"]').click();

    const updatedDialog = page.locator(`[id^="window-cloud-project-conflict-"]:not([id="${firstId}"]):visible`);
    await updatedDialog.waitFor();
    assert.match(await updatedDialog.locator("textarea").first().inputValue(), /# revised while comparing/);
    assert.equal(await updatedDialog.getByLabel("New project name").inputValue(), "Keep");
    assert.deepEqual(uploads, []);
    await updatedDialog.locator('[data-dialog-role="confirm"]').click();
    await page.waitForFunction(() => !WebMarsCloudBridge.getState().syncInFlight);
    const projects = await readLocalProjects(page);
    assert.deepEqual(projects.map(({ root, source }) => ({ root, source })), [
      { root: "Keep.p", source: "# revised while comparing" },
      { root: "Shared.p", source: "# cloud version" }
    ]);
    assert.notEqual(projects[0].id, projects[1].id);
    assert.deepEqual(uploads, [{ port: defaultPort, name: "Keep.p", source: "# revised while comparing" }]);
    await waitForMirroredRoots(page, ["Keep.p", "Shared.p"]);
  });

  for (const interruption of ["edit", "account", "endpoint"]) {
    test(label + ": Keep both preserves the original when the " + interruption + " changes during upload", async t => {
      const requested = deferred();
      const release = deferred();
      t.after(release.resolve);
      const { page, dialog, uploads, setAccount } = await openCloudConflict(t, root, async () => {
        requested.resolve();
        await release.promise;
      });
      await dialog.getByLabel("New project name").fill("Keep");
      await dialog.locator('[data-dialog-role="confirm"]').click();
      await requested.promise;
      const editor = page.locator("#source-editor");
      if (interruption === "edit") {
        await saveEditorSource(page, "# edited while uploading");
      } else if (interruption === "account") {
        setAccount(6000);
        await page.evaluate(() => WebMarsCloudBridge.refreshSession());
        assert.equal(await page.evaluate(() => WebMarsCloudBridge.getState().user?.id), 6000);
      } else {
        await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "http://127.0.0.1:5001/api" }));
        await page.waitForFunction(() => WebMarsCloudBridge.getState().user?.id === 5001);
      }
      const delivered = page.waitForResponse(response => response.request().method() === "POST"
        && new URL(response.url()).pathname === "/api/projects");
      release.resolve();
      await delivered;
      await page.waitForFunction(() => !WebMarsCloudBridge.getState().syncInFlight);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const source = interruption === "edit" ? "# edited while uploading" : "# local preview";
      assert.equal(await editor.inputValue(), source);
      assert.deepEqual((await readLocalProjects(page)).map(project => project.source), ["# local preview", source]);
      assert.deepEqual(uploads, [{ port: defaultPort, name: "Keep.p", source: "# local preview" }]);
      if (interruption === "edit") {
        assert.match(await page.locator("#mars-messages").inputValue(), /The Cloud copy 'Keep\.p' was saved\. The local project 'Shared\.p' was left unchanged\./);
      }
    });
  }

  test(label + ": case-distinct files select and delete the exact local entry", async t => {
    const page = await openFixture(t, root);
    await page.evaluate(() => {
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [{
          id: "case", name: "Case", rootPath: "Case.p", activeFileId: "lower",
          files: [
            { id: "lower", path: "main.s", source: "# lowercase" },
            { id: "upper", path: "Main.s", source: "# uppercase" },
            { id: "keep", path: "keep.s", source: "nop" }
          ]
        }],
        activeRootPath: "Case.p",
        openRootPath: "Case.p"
      });
      WebMarsProjectManager.open("local");
    });
    await page.locator('.pm-file-area [data-fm-row][data-project-path="main.s"]').click();
    assert.equal(await page.evaluate(() => WebMarsRuntimeDebug.getProjectTreeDebug().selected.path), "main.s");
    await page.locator('.pm-file-area [data-fm-action="delete"]').click();
    assert.match(await page.locator('[data-dialog-role="message"]:visible').innerText(), /'main\.s'/);
    await confirm(page).click();
    await page.waitForFunction(() => !WebMarsRuntimeDebug.getEditorFiles().some(file => file.name === "main.s"));
    assert.deepEqual(await page.evaluate(() => WebMarsRuntimeDebug.getEditorFiles().map(file => file.name)), ["Main.s", "keep.s"]);
  });

  test(label + ": a late publication detail cannot reopen the inspector in another location", async t => {
    const requested = deferred();
    const release = deferred();
    const delivered = deferred();
    t.after(release.resolve);
    const item = { slug: "delayed", title: "Delayed publication", latestRevision: 1 };
    const page = await openFixture(t, root, {
      async mock(url, _request, send) {
        if (url.pathname === "/api/publications") return send({ publications: [item] }).then(() => true);
        if (url.pathname !== "/api/publications/delayed") return undefined;
        requested.resolve();
        await release.promise;
        try {
          await send({ publication: { ...item, project: { files: [{ path: "late.s", source: "nop" }] } } });
        } finally {
          delivered.resolve();
        }
        return true;
      }
    });
    await page.evaluate(() => WebMarsProjectManager.open("public"));
    await remoteRow(page, item.title).locator("[data-fm-toggle]").click();
    await requested.promise;
    await page.locator('.pm-location[data-location="local"]').click();
    release.resolve();
    await delivered.promise;
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await page.locator('.pm-location[data-location="local"]').getAttribute("aria-current"), "true");
    assert.equal(await page.locator(".pm-inspector").isVisible(), false);
  });

  test(label + ": private Cloud uses the selected service and cancels an old confirmation", async t => {
    const writes = [];
    const page = await openFixture(t, root, {
      configure: true,
      async mock(url, request, send) {
        if (url.pathname === "/api/v2/projects") {
          await send({ projects: [{
            id: 123, name: url.port === chosenPort ? "Chosen service.p" : "Default service.p",
            etag: "fixture-" + url.port
          }] });
        } else if (url.pathname === deletePath) {
          writes.push({ port: url.port, etag: await request.headerValue("if-match") });
          await send({ ok: true });
        } else return undefined;
        return true;
      }
    });
    await page.evaluate(() => {
      WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "http://127.0.0.1:5001/api" });
      WebMarsProjectManager.open("cloud");
      const bridge = WebMarsProjectManagerBridge;
      const action = bridge.action;
      bridge.action = (...args) => {
        const pending = action(...args);
        window.smokeCloudAction = pending.then(result => result, error => error.name);
        return pending;
      };
    });
    const chosen = remoteRow(page, "Chosen service.p");
    const deleteButton = page.locator('.pm-remote-host [data-fm-action="delete"]');
    await chosen.click();
    await deleteButton.click();
    await confirm(page).click();
    assert.equal(await page.evaluate(() => window.smokeCloudAction), true);
    assert.deepEqual(writes, [{ port: chosenPort, etag: "fixture-" + chosenPort }]);

    await chosen.click();
    await deleteButton.click();
    await confirm(page).waitFor();
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ cloudApiBase: "" }));
    await confirm(page).click();
    assert.equal(await page.evaluate(() => window.smokeCloudAction), "AbortError");
    await remoteRow(page, "Default service.p").waitFor();
    assert.deepEqual(writes, [{ port: chosenPort, etag: "fixture-" + chosenPort }]);
  });

  test(label + ": delete and restore recover every mirrored recycle-bin entry", async t => {
    const page = await openFixture(t, root);
    await page.evaluate(async () => {
      const project = (name, source) => ({
        id: name, name, rootPath: `${name}.p`, files: [{ id: name, path: "main.s", source }]
      });
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [project("Current", "# current")], activeRootPath: "Current.p", openRootPath: "Current.p"
      });
      const trashKey = "webmars-project-trash-v1";
      localStorage.setItem(trashKey, JSON.stringify(["RecoverOne", "RecoverTwo"].map(name => ({
        ...project(name, `# ${name}`), deletedAt: 123, deletedFrom: "local"
      }))));
      await WebMarsProjectRepository.mirrorLibrary();
      localStorage.removeItem(trashKey);
      WebMarsProjectManager.open("local");
    });
    await page.locator('.pm-file-area [data-fm-row][data-project-root="Current.p"][data-tree-node-type="project"]').click();
    await page.locator('.pm-file-area [data-fm-action="delete"]').click();
    await waitForMirroredRoots(page, []);

    await page.evaluate(() => {
      localStorage.setItem("webmars-project-trash-v1", "{");
      WebMarsProjectManager.open("trash");
    });
    await remoteRow(page, "RecoverOne").click();
    await page.locator('.pm-remote-host [data-fm-action="restore"]').click();
    await waitForMirroredRoots(page, ["RecoverOne.p"]);
    const projects = await readLocalProjects(page);
    assert.deepEqual(projects.map(({ root, source }) => [root, source]), [["RecoverOne.p", "# RecoverOne"]]);
    const rest = await page.evaluate(async () => (await WebMarsProjectRepository.listProjects({ trash: true }))
      .map(({ project }) => [project.rootPath, project.files[0].source]).sort());
    assert.deepEqual(rest, [["Current.p", "# current"], ["RecoverTwo.p", "# RecoverTwo"]]);
  });

  test(label + ": a delayed trash restore does not override a newer location", async t => {
    const page = await openFixture(t, root, {
      async mock(url, _request, send) {
        if (url.pathname !== "/api/publications") return undefined;
        await send({ publications: [{ slug: "visible", title: "Visible publication", latestRevision: 1 }] });
        return true;
      }
    });
    await page.evaluate(async () => {
      const project = (name, source) => ({
        id: name, name, rootPath: `${name}.p`, files: [{ id: name, path: "main.s", source }]
      });
      const current = project("Current", "# current");
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [current], activeRootPath: current.rootPath, openRootPath: current.rootPath
      });
      const trashKey = "webmars-project-trash-v1";
      localStorage.setItem(trashKey, JSON.stringify([{
        ...project("RecoverOne", "# RecoverOne"), deletedAt: 123, deletedFrom: "local"
      }]));
      await WebMarsProjectRepository.mirrorLibrary();
      localStorage.removeItem(trashKey);
      WebMarsProjectManager.open("trash");

      const bridge = WebMarsProjectManagerBridge;
      const hydrate = bridge.hydrateLocalTrash.bind(bridge);
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      window.releaseRestoreHydration = release;
      window.restoreHydrationStarted = false;
      bridge.hydrateLocalTrash = async (...args) => {
        window.restoreHydrationStarted = true;
        await gate;
        return hydrate(...args);
      };
    });
    await remoteRow(page, "RecoverOne").waitFor();
    await remoteRow(page, "RecoverOne").click();
    await page.locator('.pm-remote-host [data-fm-action="restore"]').click();
    await page.waitForFunction(() => window.restoreHydrationStarted);

    await page.locator('.pm-location[data-location="public"]').click();
    await remoteRow(page, "Visible publication").waitFor();
    await page.evaluate(() => window.releaseRestoreHydration());
    await waitForMirroredRoots(page, ["Current.p", "RecoverOne.p"]);

    assert.equal(await page.locator('.pm-location[data-location="public"]').getAttribute("aria-current"), "true");
    assert.equal(await remoteRow(page, "Visible publication").count(), 1);
  });
}
