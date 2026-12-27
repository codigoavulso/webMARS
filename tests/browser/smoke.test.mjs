import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";
import { createStaticServer } from "../../scripts/serve.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { version } = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
const packageRoot = resolve(process.env.WEBMARS_OUTPUT_DIR || resolve(projectRoot, "dist"), `webmars-${version}`);
const publicationPath = "/api/publications/smoke-lab/revisions/2";
const compilerPath = "/assets/js/app-modules/17-mini-c-compiler.js";
const dataAddress = 0x10010000;

const publication = {
  title: "webMARS browser smoke",
  slug: "smoke-lab",
  revision: 2,
  latestRevision: 3,
  project: {
    kind: "webmars-public-project",
    version: 1,
    activeFilePath: "main.s",
    files: [
      { path: "main.s", source: [
        ".data", "slot: .word 0", ".text", ".globl main", "main:",
        "lui $t1, 0x1001", "li $t0, 42", "sw $t0, 0($t1)", "lw $a0, 0($t1)",
        "li $v0, 1", "syscall", "li $v0, 10", "syscall"
      ].join("\n") },
      { path: "src/program/main.c0", source: [
        "#include <stdio.h>", "/*", '#include "ignored.h"', "*/",
        '#include "../headers/answer.h"',
        "int main(void) { print_int(answer()); return 0; }"
      ].join("\n") },
      { path: "src/headers/answer.h", source: "int answer(void) { return 42; }" },
      { path: "headers/answer.h", source: "int answer(void) { return 11; }" },
      { path: "src/input.s", source: [
        ".text", "main:", "li $v0, 5", "syscall", "move $a0, $v0",
        "li $v0, 1", "syscall", "li $v0, 10", "syscall"
      ].join("\n") }
    ]
  }
};

function fixtureBackMars(origin, reads) {
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "X-WebMARS-Context"
  };
  return async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== "127.0.0.1" || url.port !== "5000") return route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    reads.push(url.pathname);
    if (url.pathname === publicationPath) return route.fulfill({ headers, json: { publication } });
    if (url.pathname === "/api/me") return route.fulfill({ headers, json: { authenticated: false } });
    return route.fulfill({ status: 404, headers, json: {} });
  };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function openLocalSmoke(t, root, locale = "pt-PT") {
  const server = createStaticServer(root);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((done, reject) => server.close(error => error ? reject(error) : done())));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.WEBMARS_BROWSER_EXECUTABLE;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ locale, viewport: { width: 1360, height: 900 } });
  await context.addInitScript(() => localStorage.setItem("mars45-web-about-visited-v1", "1"));
  const reads = [];
  await context.route("**/*", fixtureBackMars(origin, reads));
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  return { origin, context, page, reads };
}

async function clickCommand(page, id) {
  const button = page.locator(`#btn-${id}`);
  await button.waitFor({ state: "visible" });
  await button.click();
}

async function assemble(page) {
  await clickCommand(page, "assemble");
  await page.waitForFunction(() => WebMarsRuntimeDebug.getSnapshot().assembled && !document.getElementById("btn-go").disabled);
}

async function run(page) {
  await clickCommand(page, "go");
  await waitForOutput42(page);
}

async function waitForOutput42(page) {
  await page.waitForFunction(() => WebMarsRuntimeDebug.getSnapshot().halted
    && /(^|\n)42(\r?\n|$)/.test(document.getElementById("run-messages").value));
}

async function openEditorTab(page, name) {
  // The file-tab action also switches the main window from Execute to Editor.
  await page.locator(".editor-file-tab").filter({ hasText: name }).evaluate(tab => tab.click());
}

async function checkStoppedInput(page) {
  await page.evaluate(() => {
    WebMarsRuntimeDebug.setPreferences({ popupSyscallInput: true });
    document.querySelector("#messages-clear-run").click();
  });
  await page.waitForFunction(() => document.getElementById("run-messages").value === "");
  await openEditorTab(page, "src/input.s");
  await assemble(page);
  const dialog = page.locator('[id^="window-popup-input-"]');
  await clickCommand(page, "go");
  await dialog.waitFor({ state: "visible" });
  const stoppedDialog = await dialog.getAttribute("id");
  await clickCommand(page, "stop");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => WebMarsRuntimeDebug.getSnapshot().halted), true);

  await assemble(page);
  await clickCommand(page, "go");
  await dialog.waitFor({ state: "visible" });
  assert.notEqual(await dialog.getAttribute("id"), stoppedDialog);
  const popupInput = dialog.locator('[data-dialog-role="input"]');
  assert.equal(await popupInput.evaluate(input => input === document.activeElement), true);
  await popupInput.fill("42");
  await popupInput.press("ControlOrMeta+a");
  assert.deepEqual(await popupInput.evaluate(input => [input.selectionStart, input.selectionEnd]), [0, 2]);
  const execution = () => page.evaluate(() => {
    const { pc, steps } = WebMarsRuntimeDebug.getSnapshot();
    return { ...WebMarsRuntimeDebug.getRunFlags(), pc, steps };
  });
  const waiting = await execution();
  for (const shortcut of ["F5", "F7", "F8", "F12"]) {
    await popupInput.press(shortcut);
    assert.deepEqual(await execution(), waiting, shortcut);
  }

  // The active prompt still owns its reply after the language or input mode changes.
  await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ language: "en" }));
  assert.equal(await popupInput.inputValue(), "42");
  await page.locator('[data-menu="Settings"]').click();
  await page.getByText("Popup dialog for input syscalls", { exact: true }).click();
  assert.equal(await page.evaluate(() => WebMarsRuntimeDebug.getPreferences().popupSyscallInput), false);
  await dialog.locator('[data-dialog-role="confirm"]').click();
  await waitForOutput42(page);

  await assemble(page);
  await clickCommand(page, "go");
  const inlineInput = page.locator("#run-input-field");
  await page.waitForFunction(() => WebMarsRuntimeDebug.getRunFlags().runPausedForInput);
  assert.equal(await inlineInput.evaluate(input => input === document.activeElement), true);
  assert.equal(await dialog.isVisible(), false);
  await page.locator('[data-menu="Settings"]').click();
  await page.getByText("Popup dialog for input syscalls", { exact: true }).click();
  await page.locator('button[data-panel="panel-run-io"]').click();
  await inlineInput.fill("42");
  await inlineInput.press("Enter");
  await waitForOutput42(page);
}

async function clickCloseProject(page) {
  const translated = key => page.evaluate(key => WebMarsI18n.t(key), key);
  await page.locator('[data-menu="File"]').click();
  await page.locator(".menu-popup:not(.hidden)").getByText(await translated("Close"), { exact: true }).hover();
  await page.getByText(await translated("Close project"), { exact: true }).click();
}

async function checkClosingProject(page) {
  await page.locator("#mode-editor").click();
  await openEditorTab(page, "src/input.s");
  const editor = page.locator("#source-editor");
  await editor.fill((await editor.inputValue()) + "\n# unsaved edit");
  await assemble(page);
  await clickCommand(page, "go");
  const input = page.locator('[id^="window-popup-input-"]');
  await input.waitFor({ state: "visible" });

  await clickCloseProject(page);
  const closeDialog = page.locator("#window-dialog-system");
  await closeDialog.locator('[data-dialog-role="cancel"]').click();
  await closeDialog.waitFor({ state: "hidden" });
  assert.equal(await input.isVisible(), true);
  assert.equal(await page.evaluate(() => WebMarsRuntimeDebug.getRunFlags().runPausedForInput), true);

  await clickCloseProject(page);
  await closeDialog.locator('[data-dialog-role="confirm"]').click();
  await input.waitFor({ state: "hidden" });
  await page.waitForFunction(() => !WebMarsRuntimeDebug.getSnapshot().assembled
    && !WebMarsRuntimeDebug.getRunFlags().runPausedForInput
    && !WebMarsRuntimeDebug.getEditorFiles().some(file => file.name === "src/input.s"));
  assert.equal(await page.locator("#btn-go").isDisabled(), true);
}

for (const [label, root, packaged] of [
  ["source", projectRoot, false],
  ["release", packageRoot, true]
]) {
  test(`${label}: pinned project, MIPS backstep, lazy Mini-C and stacked RTL`, { timeout: 45_000 }, async (t) => {
    const build = packaged ? JSON.parse(await readFile(resolve(root, "build.json"), "utf8")) : null;
    const { origin, context, page, reads } = await openLocalSmoke(t, root);
    const errors = [];
    const assets = [];
    const startupRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (new URL(request.url()).origin === origin) startupRequests.push(new URL(request.url()).pathname);
    });
    page.on("response", response => {
      const url = new URL(response.url());
      if (url.origin === origin) assets.push({ path: url.pathname, status: response.status(), encoding: response.headers()["content-encoding"] });
    });
    try {
      await page.goto(origin + "/p/smoke-lab@2");
      await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
      const meta = name => page.locator(`meta[name="${name}"]`).getAttribute("content");
      assert.equal(await meta("webmars-build-id"), build?.id || "");
      assert.equal(await meta("webmars-startup-packages"), packaged ? "1" : "");
      if (packaged) {
        const moduleRequest = startupRequests.indexOf("/assets/js/startup.mjs");
        const bundleRequest = startupRequests.indexOf("/assets/js/app.bundle.js");
        assert.equal(moduleRequest, -1, "the packaged bundle already contains the startup module");
        assert(bundleRequest >= 0, "the packaged startup bundle is requested");
      }
      assert.equal(await page.locator("html").getAttribute("lang"), "pt");
      const stylesheet = assets.find(asset => asset.path === "/assets/css/styles.css");
      assert.equal(stylesheet?.status, 200);
      if (packaged) assert.equal(stylesheet.encoding, "br");
      assert.equal(await page.evaluate(() => Boolean(window.WebMarsModules.miniCCompiler)), false);
      assert(!assets.some(asset => asset.path === compilerPath), "the compiler is loaded on demand");

      const openCopy = await page.evaluate(() => WebMarsI18n.t("Open as Local Copy"));
      await page.getByRole("button", { name: openCopy, exact: true }).click();
      await page.waitForFunction(() => WebMarsRuntimeDebug.getEditorFiles().some(file => file.name === "src/headers/answer.h"));
      assert(reads.includes(publicationPath));

      await assemble(page);
      const word = () => page.evaluate(address => WebMarsRuntimeDebug.readWord(address), dataAddress);
      assert.equal(await word(), 0);
      for (let step = 0; step < 3; step++) await clickCommand(page, "step");
      assert.equal(await word(), 42);
      await clickCommand(page, "backstep");
      assert.equal(await word(), 0);
      await run(page);

      await page.evaluate(() => {
        WebMarsRuntimeDebug.setPreferences({ miniCOpenOutputWindow: false });
        document.querySelector("#messages-clear-run").click();
      });
      await openEditorTab(page, "src/program/main.c0");
      await clickCommand(page, "compile-c0");
      await page.waitForFunction(() => WebMarsRuntimeDebug.getEditorFiles().some(file => file.name.endsWith(".generated.s")));
      const compilerRequests = assets.filter(asset => asset.path === compilerPath);
      assert.equal(compilerRequests.length, 1);
      assert.equal(compilerRequests[0].status, 200);
      if (packaged) assert.equal(compilerRequests[0].encoding, "br");
      await assemble(page);
      await run(page);
      await checkStoppedInput(page);
      await checkClosingProject(page);

      await page.locator("#mode-editor").click();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ language: "ar" }));
      await page.waitForFunction(() => document.documentElement.dir === "rtl" && document.querySelector(".desktop-stacked"));
      assert.equal(await page.locator("html").getAttribute("lang"), "ar");
      const editor = page.locator("#source-editor");
      await editor.fill(".text\nnop");
      const highlight = page.locator("#editor-highlight");
      await page.waitForFunction(() => document.querySelector("#editor-highlight").textContent.startsWith(".text"));
      const point = await highlight.evaluate(node => {
        const first = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
        const dot = document.createRange();
        dot.setStart(first, 0);
        dot.setEnd(first, 1);
        const rect = dot.getBoundingClientRect();
        return { x: rect.left + rect.width * 0.8, y: rect.top + rect.height / 2 };
      });
      assert.equal(await highlight.evaluate(node => getComputedStyle(node).direction), "ltr");
      await page.mouse.click(point.x, point.y);
      assert.deepEqual(await editor.evaluate(node => [node.selectionStart, node.selectionEnd]), [1, 1],
        "clicking the highlighted dot must place the text cursor after the dot");
      assert.deepEqual(assets.filter(asset => asset.status >= 400), [], "local asset requests");
    } finally {
      await context.close();
      assert.deepEqual(errors, [], "browser errors");
    }
  });

  test(`${label}: slow startup exposes retry and closing a project discards delayed Mini-C output`, { timeout: 30_000 }, async t => {
    const { origin, page } = await openLocalSmoke(t, root, "en-US");
    const appPath = "/assets/js/app.bundle.js";
    const firstStartup = deferred();
    const compilerDownload = deferred();
    let firstRequest = true;
    try {
      await page.clock.install();
      await page.route(`**${appPath}*`, async route => {
        if (firstRequest) {
          firstRequest = false;
          await firstStartup.promise;
        }
        await route.continue().catch(() => {});
      });
      const heldStartup = page.waitForRequest(request => new URL(request.url()).pathname === appPath);
      await page.goto(origin, { waitUntil: "commit" });
      await heldStartup;
      await page.clock.runFor(4_100);
      await page.locator("#webmars-loader-retry").click();
      firstStartup.resolve();
      await page.waitForFunction(() => window.__webMarsUiUsable === true);
      await page.waitForLoadState("networkidle");

      await page.evaluate(() => {
        const project = {
          id: "compile-origin", name: "Origin", rootPath: "Origin.p",
          files: [{ id: "main-c", path: "main.c0", source: "int main(void) { return 17; }" }]
        };
        WebMarsRuntimeDebug.setProjectLibrary({
          projects: [project], activeRootPath: project.rootPath, openRootPath: project.rootPath
        });
        WebMarsRuntimeDebug.setPreferences({ miniCOpenOutputWindow: false });
      });
      await page.route(`**${compilerPath}*`, async route => {
        await compilerDownload.promise;
        await route.continue();
      });
      const heldCompiler = page.waitForRequest(request => new URL(request.url()).pathname === compilerPath);
      await clickCommand(page, "compile-c0");
      await heldCompiler;
      await clickCloseProject(page);
      await page.waitForFunction(() => WebMarsRuntimeDebug.getEditorFiles().some(file => file.name === "untitled.s"));
      compilerDownload.resolve();
      await page.evaluate(async () => {
        await WebMarsModules.startup.loadCompiler();
        await new Promise(requestAnimationFrame);
      });
      const state = await page.evaluate(() => ({
        files: WebMarsRuntimeDebug.getEditorFiles().map(file => file.name),
        projects: JSON.parse(localStorage.getItem("mars45-web-project-library-v1")).projects.map(project => project.rootPath)
      }));
      assert.deepEqual(state, { files: ["untitled.s"], projects: ["Origin.p"] });
    } finally {
      firstStartup.resolve();
      compilerDownload.resolve();
    }
  });

  if (!packaged) test(`${label}: a stalled startup module import ends with a working retry`, { timeout: 25_000 }, async t => {
    const { origin, page } = await openLocalSmoke(t, root, "en-US");
    const startupPath = "/assets/js/startup.mjs";
    const startupDownload = deferred();
    await page.clock.install();
    await page.route(`**${startupPath}*`, async route => {
      await startupDownload.promise;
      await route.continue().catch(() => {});
    });
    try {
      const requested = page.waitForRequest(request => new URL(request.url()).pathname === startupPath);
      await page.goto(origin, { waitUntil: "commit" });
      await requested;
      await page.clock.runFor(30_100);
      await page.waitForFunction(() => window.__webMarsStartupFailed === true);
      assert.match(await page.locator("#webmars-loader-text").textContent(), /startup\.mjs/);
      assert.equal(await page.locator("#webmars-loader-retry").isVisible(), true);
      startupDownload.resolve();
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => window.__marsWebAppBootstrapped === true), false,
        "a late module response must not start the app behind the failure screen");
    } finally {
      startupDownload.resolve();
    }
  });

  test(`${label}: a stalled app bundle ends with a working retry`, { timeout: 25_000 }, async t => {
    const { origin, page } = await openLocalSmoke(t, root, "en-US");
    const appPath = "/assets/js/app.bundle.js";
    const appDownload = deferred();
    await page.clock.install();
    await page.route(`**${appPath}*`, async route => {
      await appDownload.promise;
      await route.continue().catch(() => {});
    });
    try {
      const requested = page.waitForRequest(request => new URL(request.url()).pathname === appPath);
      await page.goto(origin, { waitUntil: "commit" });
      await requested;
      await page.clock.runFor(30_100);
      await page.waitForFunction(() => window.__webMarsStartupFailed === true);
      assert.match(await page.locator("#webmars-loader-text").textContent(), /Failed to load application modules/);
      assert.equal(await page.locator("#webmars-loader-retry").isVisible(), true);
      appDownload.resolve();
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => window.__marsWebAppBootstrapped === true), false,
        "a late app bundle response must not start the app behind the failure screen");
    } finally {
      appDownload.resolve();
    }
  });

  test(`${label}: changing language preserves a separate open form`, { timeout: 25_000 }, async t => {
    const { origin, page, reads } = await openLocalSmoke(t, root, "en-US");
    await page.goto(origin);
    await page.waitForFunction(() => window.__webMarsUiUsable === true);
    await page.locator('[data-menu="Online"]').click();
    await page.locator(".menu-row").filter({ hasText: /^Account/ }).first().click();
    await page.getByText("Login...", { exact: true }).click();

    const login = page.locator('[id^="window-cloud-access-"]');
    const name = login.locator('[data-field-name="username"]');
    const password = login.locator('[data-field-name="password"]');
    const reveal = login.locator("[data-password-target]");
    await name.fill("example-account");
    await password.fill("example-password");
    await reveal.click();

    await page.locator('[data-menu="Settings"]').click();
    await page.getByText("Interface...", { exact: true }).click();
    const settings = page.locator('[id^="window-interface-preferences-"]');
    await settings.locator('[data-field-name="language"]').selectOption("pt");
    await settings.locator('[data-dialog-role="confirm"]').click();
    await page.waitForFunction(() => WebMarsI18n.hasLanguage("pt") && document.documentElement.lang === "pt");

    assert.equal(await name.inputValue(), "example-account");
    assert.equal(await password.inputValue(), "example-password");
    assert.equal(await password.getAttribute("type"), "text");
    const hideLabel = await page.evaluate(() => WebMarsI18n.t("Hide password"));
    assert.equal(await reveal.getAttribute("aria-label"), hideLabel);
    await login.locator('[data-dialog-role="cancel"]').click();
    await login.waitFor({ state: "hidden" });
    assert(!reads.includes("/api/login"));
  });

  test(`${label}: a stalled language catalog leaves the app usable`, { timeout: 25_000 }, async t => {
    const { origin, page } = await openLocalSmoke(t, root);
    const catalogPath = "/assets/js/i18n/pt.js";
    const interfacePath = "/assets/js/app-modules/startup-ui.js";
    const catalogDownload = deferred();
    const interfaceRequests = [];
    await page.clock.install();
    page.on("request", request => {
      if (new URL(request.url()).pathname === interfacePath) interfaceRequests.push(request.url());
    });

    try {
      await page.route(`**${catalogPath}*`, async route => {
        await catalogDownload.promise;
        await route.continue();
      });
      const requested = path => page.waitForRequest(request => new URL(request.url()).pathname === path);
      const startupRequests = [requested(catalogPath)];
      if (packaged) startupRequests.push(requested(interfacePath));
      await page.goto(origin, { waitUntil: "commit" });
      await Promise.all(startupRequests);
      assert.equal(await page.evaluate(() => window.__webMarsUiUsable === true), false);
      await page.clock.runFor(5_100);
      await page.waitForFunction(() => window.__webMarsUiUsable === true);
      assert.equal(await page.evaluate(() => WebMarsI18n.t("Assemble")), "Assemble");
      if (packaged) assert.equal(interfaceRequests.length, 1, "the interface script reuses the preload");
      catalogDownload.resolve();
      await page.waitForFunction(() => WebMarsI18n.hasLanguage("pt") && WebMarsI18n.t("Assemble") !== "Assemble");
    } finally {
      catalogDownload.resolve();
    }
  });
}

test("release: 20 cold and 100 warm reloads all reach a usable app", { timeout: 90_000 }, async t => {
  const { origin, context, page } = await openLocalSmoke(t, packageRoot, "en-US");
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const protocol = await context.newCDPSession(page);
  await protocol.send("Network.enable");
  await protocol.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__webMarsUiUsable === true, null, { timeout: 10_000 });

  for (let reload = 0; reload < 20; reload += 1) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__webMarsUiUsable === true, null, { timeout: 10_000 });
    assert.equal(await page.evaluate(() => window.__webMarsStartupFailed === true), false,
      `startup failed after cache-disabled reload ${reload + 1}`);
  }

  await protocol.send("Network.setCacheDisabled", { cacheDisabled: false });
  for (let reload = 0; reload < 100; reload += 1) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__webMarsUiUsable === true, null, { timeout: 10_000 });
    assert.equal(await page.evaluate(() => window.__webMarsStartupFailed === true), false,
      `startup failed after warm reload ${reload + 1}`);
  }

  assert.deepEqual(errors, [], "repeated reloads must not produce browser errors");
});
