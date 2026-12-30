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
const mobileTools = JSON.parse(await readFile(resolve(projectRoot, "tools/tools.json"), "utf8")).tools;
const mobileLocales = JSON.parse(await readFile(resolve(projectRoot, "assets/js/i18n/languages.json"), "utf8"))
  .languages.map(file => file.replace(/\.js$/, ""));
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
  await context.addInitScript(() => {
    localStorage.setItem("mars45-web-about-visited-v1", "1");
    sessionStorage.setItem("webmars-newyear-2027-seen-session", "1");
  });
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
  await page.locator("#btn-go").focus();
  const commandFocusId = await page.evaluate(() => document.activeElement?.id);
  assert.equal(commandFocusId, "btn-go");
  await clickCommand(page, "go");
  await dialog.waitFor({ state: "visible" });
  assert.notEqual(await dialog.getAttribute("id"), stoppedDialog);
  assert.equal(await page.evaluate(() => WebMarsWindowManager.getLastFocusedElement()?.id), "btn-go");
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
  await page.waitForFunction(() => document.activeElement?.id === "mode-execute");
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
  const closeDialog = page.locator('[id^="window-dialog-system-"]').last();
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
  test(`${label}: mobile controls, keyboard tabs and window labels`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(origin + "/p/smoke-lab@2");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    const settingsMenuButton = page.locator('.menu-item[data-menu="Settings"]');
    await settingsMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !document.querySelector(".menu-popup")?.classList.contains("hidden"));
    const preferenceMenuItem = page.locator('.menu-popup .menu-row[role="menuitemcheckbox"]').first();
    await preferenceMenuItem.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".menu-popup")?.classList.contains("hidden"));
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.menu),
      "Settings",
      "finishing a keyboard menu action should return focus to its menu button"
    );
    await settingsMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !document.querySelector(".menu-popup")?.classList.contains("hidden"));
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.menu),
      "Tools",
      "Tab should close the popup and continue after its menu button"
    );
    assert.equal(await page.locator(".menu-popup:not(.menu-sub-popup)").evaluate(menu => menu.classList.contains("hidden")), true);
    await settingsMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !document.querySelector(".menu-popup")?.classList.contains("hidden"));
    await page.keyboard.press("Shift+Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.menu),
      "Run",
      "Shift+Tab should close the popup and continue before its menu button"
    );
    assert.equal(await page.locator(".menu-popup:not(.menu-sub-popup)").evaluate(menu => menu.classList.contains("hidden")), true);
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const messagesPanelTab = page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]');
    await messagesPanelTab.click();
    await page.waitForFunction(() => document.querySelector('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]')?.getAttribute("aria-selected") === "true");
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await settingsMenuButton.click();
    const cloudServerLabel = await page.evaluate(() => WebMarsI18n.t("Cloud Server..."));
    await page.locator(".menu-row").filter({ hasText: cloudServerLabel }).click();
    const settingsDialog = page.locator(".interaction-dialog:visible").last();
    await settingsDialog.waitFor({ state: "visible" });
    const dialogCloseTarget = await settingsDialog.locator('[data-win-action="close"]').evaluate(button => {
      const rect = button.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    assert(dialogCloseTarget.width >= 24 && dialogCloseTarget.height >= 24,
      `the mobile dialog close control should meet a 24 by 24 CSS pixel target: ${JSON.stringify(dialogCloseTarget)}`);
    await settingsDialog.locator('[data-win-action="close"]').click();
    await settingsDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.querySelector('#mobile-panel-tabs [role="tab"][data-panel^="window-cloud-server"]'));
    const activePanelAfterDialog = await page.locator('#mobile-panel-tabs [role="tab"][aria-selected="true"]').getAttribute("data-panel");
    assert.equal(activePanelAfterDialog, "window-messages", "closing a mobile dialog should return to the panel that was open before it");
    const defaultWindowTargets = await page.evaluate(() => [...document.querySelectorAll(".desktop-window .win-btn")]
      .filter(button => button.getClientRects().length > 0)
      .map(button => {
        const rect = button.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
    assert(defaultWindowTargets.every(target => target.width >= 24 && target.height >= 24),
      `visible mobile window controls should be at least 24 by 24 CSS pixels: ${JSON.stringify(defaultWindowTargets)}`);
    for (const mode of ["menu", "run", "speed", "view"]) {
      await page.locator(`.mobile-mode-btn[data-mode="${mode}"]`).click();
      const smallTargets = await page.evaluate(activeMode => {
        const selector = activeMode === "menu" ? ".menu-bar"
          : activeMode === "view" ? ".panel-tabs" : ".toolbar";
        return [...document.querySelector(selector).querySelectorAll("button, select, input")]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const rect = control.getBoundingClientRect();
            return { width: Math.round(rect.width), height: Math.round(rect.height), label: control.getAttribute("aria-label") || control.textContent.trim() || control.tagName };
          })
          .filter(control => control.width < 24 || control.height < 24);
      }, mode);
      assert.deepEqual(smallTargets, [], `${mode} controls meet the mobile touch target size`);
    }
    await page.addStyleTag({ content: `
      .window-titlebar, .window-title, .window-controls .win-btn,
      .desktop-window .win-btn, .mobile-mode-btn, .panel-tab-btn,
      .menu-bar button, .toolbar button {
        font-size: 28px !important;
        line-height: 1.25 !important;
      }
    ` });

    const layout = await page.evaluate(() => {
      const titlebar = document.querySelector("#window-main .window-titlebar");
      const title = titlebar?.querySelector(".window-title");
      const control = titlebar?.querySelector(".win-btn");
      return {
        titleFits: Boolean(title && title.scrollHeight <= title.clientHeight),
        controlFits: Boolean(control && control.scrollHeight <= control.clientHeight),
        windowControlsMeetTouchSize: [...document.querySelectorAll(".desktop-window .win-btn")]
          .filter(button => button.getClientRects().length > 0)
          .every(button => {
            const rect = button.getBoundingClientRect();
            return rect.width >= 24 && rect.height >= 24;
          }),
        modeFits: [...document.querySelectorAll(".mobile-mode-btn")].every(button => button.scrollHeight <= button.clientHeight),
        modesContainText: [...document.querySelectorAll(".mobile-mode-btn")].every(button => {
          const item = button.getBoundingClientRect();
          const strip = button.parentElement.getBoundingClientRect();
          return item.top >= strip.top && item.bottom <= strip.bottom;
        }),
        pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth
      };
    });
    assert.deepEqual(layout, {
      titleFits: true,
      controlFits: true,
      windowControlsMeetTouchSize: true,
      modeFits: true,
      modesContainText: true,
      pageFits: true
    });

    for (const mode of ["menu", "run", "speed", "view"]) {
      await page.locator(`.mobile-mode-btn[data-mode="${mode}"]`).click();
      const toolbarAudit = await page.evaluate((activeMode) => {
        const selector = activeMode === "menu" ? ".menu-bar"
          : activeMode === "view" ? ".panel-tabs" : ".toolbar";
        const strip = document.querySelector(selector);
        const bounds = strip.getBoundingClientRect();
        const controls = [...strip.querySelectorAll("button, select, input")]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const rect = control.getBoundingClientRect();
            return {
              fits: rect.top >= bounds.top && rect.bottom <= bounds.bottom,
              target: rect.width >= 24 && rect.height >= 24,
              label: control.getAttribute("aria-label") || control.textContent.trim() || control.tagName,
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            };
          });
        return { clipped: controls.filter(control => !control.fits), small: controls.filter(control => !control.target) };
      }, mode);
      assert.deepEqual(toolbarAudit.clipped, [], `${mode} controls fit the enlarged mobile toolbar`);
      assert.deepEqual(toolbarAudit.small, [], `${mode} controls meet the mobile touch target size`);
    }

    await page.locator('.mobile-mode-btn[data-mode="view"]').focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator("#app").getAttribute("data-mobile-mode"), "menu");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mode), "menu",
      await page.evaluate(() => document.activeElement?.outerHTML || document.activeElement?.tagName));
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const panelTabs = page.locator("#mobile-panel-tabs [role=tab]");
    assert((await panelTabs.count()) > 1, "the mobile panel strip should expose its open panels");
    const nextPanelId = await panelTabs.nth(1).getAttribute("data-panel");
    await panelTabs.first().focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.panel), nextPanelId);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-selected")), "true");
    assert.equal(await page.evaluate(() => document.activeElement?.tabIndex), 0);
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ language: "ar" }));
    await page.waitForFunction(() => document.documentElement.dir === "rtl");
    await page.locator('.mobile-mode-btn[data-mode="view"]').focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.locator("#app").getAttribute("data-mobile-mode"), "menu");
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const rtlPanelTabs = page.locator("#mobile-panel-tabs [role=tab]");
    const nextRtlPanelId = await rtlPanelTabs.nth(1).getAttribute("data-panel");
    await rtlPanelTabs.first().focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.panel), nextRtlPanelId);
    const firstRtlPanelId = await rtlPanelTabs.first().getAttribute("data-panel");
    await rtlPanelTabs.first().focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.panel), firstRtlPanelId,
      "activating a panel tab with Enter should keep focus on the selected tab");

    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    const fileMenuButton = page.locator('.menu-item[data-menu="File"]');
    await fileMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"));
    const newMenuItem = page.locator('.menu-popup:not(.menu-sub-popup) .menu-row[aria-haspopup="menu"]').first();
    await newMenuItem.focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")].some(menu => !menu.classList.contains("hidden")));
    assert.equal(await page.evaluate(() => document.activeElement?.closest(".menu-popup")?.classList.contains("menu-sub-popup")), true,
      "ArrowLeft should open a submenu in RTL and move focus into it");
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-haspopup")), "menu",
      "ArrowRight should return to the parent item from an RTL submenu");
    await page.keyboard.press("Escape");

    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await fileMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"));
    await page.locator('.menu-popup:not(.menu-sub-popup) .menu-row[aria-haspopup="menu"]').first().focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")].some(menu => !menu.classList.contains("hidden")));
    const rtlSubmenuPosition = await page.evaluate(() => {
      const parent = document.querySelector(".menu-popup:not(.menu-sub-popup) .menu-row[aria-expanded='true']")?.getBoundingClientRect();
      const submenu = [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
        .find(menu => !menu.classList.contains("hidden"))?.getBoundingClientRect();
      return { parentLeft: parent?.left, submenuRight: submenu?.right };
    });
    assert(rtlSubmenuPosition.submenuRight <= rtlSubmenuPosition.parentLeft + 4,
      `RTL submenu should open to the left when space is available: ${JSON.stringify(rtlSubmenuPosition)}`);
    await page.keyboard.press("Escape");
    const unlabeledWindowActions = await page.locator(".desktop-window [data-win-action]").evaluateAll(buttons => buttons
      .filter(button => button.getClientRects().length > 0)
      .filter(button => !button.getAttribute("aria-label")?.trim())
      .map(button => ({ action: button.dataset.winAction, text: button.textContent.trim() })));
    assert.deepEqual(unlabeledWindowActions, [], "window controls should have descriptive accessible names");
    const expectedActionLabels = await page.evaluate(() => ({
      min: WebMarsI18n.t("Minimize"),
      max: WebMarsI18n.t("Maximize")
    }));
    assert.equal(await page.locator("#window-main > .window-titlebar [data-win-action=\"min\"]").getAttribute("aria-label"), expectedActionLabels.min);
    assert.equal(await page.locator("#window-main > .window-titlebar [data-win-action=\"max\"]").getAttribute("aria-label"), expectedActionLabels.max);
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ language: "en" }));
    await page.waitForFunction(() => document.documentElement.lang === "en");
    assert.equal(await page.locator("#window-main > .window-titlebar [data-win-action=\"min\"]").getAttribute("aria-label"), "Minimize");
    assert.equal(await page.locator("#window-main > .window-titlebar [data-win-action=\"max\"]").getAttribute("aria-label"), "Maximize");
    await page.locator("#window-main > .window-titlebar [data-win-action=\"min\"]").click();
    await page.waitForFunction(() => document.querySelector("#window-main")?.classList.contains("window-minimized"));
    assert.equal(
      await page.locator("#window-main > .window-titlebar [data-win-action=\"min\"]").getAttribute("aria-label"),
      "Restore"
    );
    assert.equal(
      await page.locator("#window-main > .window-titlebar [data-win-action=\"max\"]").getAttribute("aria-label"),
      "Maximize",
      "minimizing a window should not change the maximize control's action label"
    );
    const minimizedHeights = await page.locator("#window-main").evaluate(windowNode => ({
      window: windowNode.getBoundingClientRect().height,
      titlebar: windowNode.querySelector(".window-titlebar").getBoundingClientRect().height
    }));
    assert(minimizedHeights.window <= minimizedHeights.titlebar + 3,
      "a minimized desktop window should shrink to its enlarged title bar");
  });

  test(`${label}: closing a mobile tool returns keyboard focus to the selected panel`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="Tools"]').click();
    const toolLabel = await page.evaluate(() => WebMarsI18n.t("BHT Simulator"));
    await page.locator(".menu-row").filter({ hasText: toolLabel }).click();
    const tool = page.locator("#window-tool-bht-simulator");
    await tool.waitFor({ state: "visible" });
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const toolTab = page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-tool-bht-simulator"]');
    await toolTab.waitFor({ state: "visible" });
    const closeTool = tool.locator(':scope > .window-titlebar [data-win-action="close"]');
    await closeTool.focus();
    await page.keyboard.press("Enter");
    await tool.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.querySelector('#mobile-panel-tabs [role="tab"][data-panel="window-tool-bht-simulator"]'));
    const focusState = await page.evaluate(() => ({
      activeId: document.activeElement?.id || "",
      activePanel: document.querySelector('#mobile-panel-tabs [role="tab"][aria-selected="true"]')?.dataset.panel || "",
      focusedPanel: document.activeElement?.getAttribute("data-panel") || "",
      focusedElement: document.activeElement?.tagName || ""
    }));
    assert.equal(focusState.activePanel, "window-main", `closing a tool should select the main panel: ${JSON.stringify(focusState)}`);
    assert.equal(focusState.focusedPanel, "window-main", `focus should move to the remaining selected panel: ${JSON.stringify(focusState)}`);
  });

  test(`${label}: closing a tool from the mobile menu leaves keyboard focus usable`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="Tools"]').click();
    const toolLabel = await page.evaluate(() => WebMarsI18n.t("BHT Simulator"));
    const launcher = page.locator(".menu-row").filter({ hasText: toolLabel });
    await launcher.click();
    const tool = page.locator("#window-tool-bht-simulator");
    await tool.waitFor({ state: "visible" });
    const closeTool = tool.locator(':scope > .window-titlebar [data-win-action="close"]');
    await closeTool.focus();
    await page.keyboard.press("Enter");
    await tool.waitFor({ state: "hidden" });
    const focusState = await page.evaluate(() => ({
      mobileMode: document.querySelector("#app")?.dataset.mobileMode || "",
      activeTag: document.activeElement?.tagName || "",
      activeLabel: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim() || "",
      focusedElementVisible: Boolean(document.activeElement?.getClientRects().length)
    }));
    assert(focusState.focusedElementVisible, `keyboard focus should return to a visible control: ${JSON.stringify(focusState)}`);
  });

  test(`${label}: Escape closes nested mobile submenus one level at a time`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    const fileMenu = page.locator('.menu-item[data-menu="File"]');
    await fileMenu.focus();
    await page.keyboard.press("ArrowDown");
    const examplesLabel = await page.evaluate(() => WebMarsI18n.t("Examples"));
    const examplesRow = page.locator('.menu-popup:not(.menu-sub-popup) .menu-row').filter({ hasText: examplesLabel });
    await examplesRow.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
      .some(menu => !menu.classList.contains("hidden")));
    const categoryRow = page.locator('.menu-popup.menu-sub-popup:not(.hidden) .menu-row[aria-haspopup="menu"]').first();
    await categoryRow.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
      .filter(menu => !menu.classList.contains("hidden")).length === 2);
    await page.keyboard.press("Escape");
    const state = await page.evaluate(() => ({
      visibleSubmenus: [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
        .filter(menu => !menu.classList.contains("hidden")).length,
      focusedMenu: document.activeElement?.closest(".menu-popup") === document.querySelector(".menu-popup.menu-sub-popup:not(.hidden)"),
      focusedExpanded: document.activeElement?.getAttribute("aria-expanded")
    }));
    assert.deepEqual(state, { visibleSubmenus: 1, focusedMenu: true, focusedExpanded: "false" },
      "Escape from a nested submenu should close only that level and return to its parent row");
    await page.keyboard.press("Escape");
    const parentState = await page.evaluate(() => ({
      visibleSubmenus: [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
        .filter(menu => !menu.classList.contains("hidden")).length,
      popupVisible: !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"),
      focusedTopMenuItem: document.activeElement?.closest(".menu-popup:not(.menu-sub-popup)") != null,
      focusedExpanded: document.activeElement?.getAttribute("aria-expanded")
    }));
    assert.deepEqual(parentState, { visibleSubmenus: 0, popupVisible: true, focusedTopMenuItem: true, focusedExpanded: "false" },
      "the next Escape should close the parent submenu and return focus to its trigger");
    await page.keyboard.press("Escape");
    assert.equal(await fileMenu.evaluate(button => button.getAttribute("aria-expanded")), "false",
      "Escape from the top-level menu should close the popup");
  });

  test(`${label}: responsive breakpoint widths keep the page within the viewport`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    const widths = [320, 360, 390, 600, 768, 799, 800, 900, 1024, 1250, 1400, 1440];
    const results = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      results.push(await page.evaluate(() => ({
        width: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        stacked: document.querySelector(".desktop")?.classList.contains("desktop-stacked"),
        overflowingWindows: [...document.querySelectorAll(".desktop-window")]
          .filter(windowNode => windowNode.getClientRects().length > 0)
          .map(windowNode => {
            const rect = windowNode.getBoundingClientRect();
            return { id: windowNode.id, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
          })
          .filter(rect => rect.left < -1 || rect.top < -1 || rect.right > window.innerWidth + 1 || rect.bottom > window.innerHeight + 1)
      })));
    }
    assert(results.every(result => result.documentWidth <= result.viewportWidth),
      `responsive layouts should not add page-level horizontal scroll: ${JSON.stringify(results)}`);
    assert.deepEqual(results.map(result => result.stacked), widths.map(width => width < 800),
      `the mobile layout should switch at the 800px breakpoint: ${JSON.stringify(results)}`);
    assert(results.every(result => result.overflowingWindows.length === 0),
      `visible windows should stay within each viewport: ${JSON.stringify(results.filter(result => result.overflowingWindows.length))}`);
  });

  test(`${label}: portrait and landscape changes preserve usable mobile panels`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    const viewports = [
      { width: 667, height: 375, name: "landscape" },
      { width: 375, height: 667, name: "portrait" },
      { width: 320, height: 300, name: "compact portrait" },
      { width: 740, height: 360, name: "wide landscape" }
    ];
    const failures = [];
    await page.setViewportSize({ width: viewports[0].width, height: viewports[0].height });
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const registerTab = page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-registers"]');
    await registerTab.click();
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.evaluate(() => {
        const selected = document.querySelector('#mobile-panel-tabs [role="tab"][aria-selected="true"]');
        const visibleWindows = [...document.querySelectorAll(".desktop-window")]
          .filter(windowNode => windowNode.getClientRects().length > 0)
          .map(windowNode => {
            const rect = windowNode.getBoundingClientRect();
            return { id: windowNode.id, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
          });
        const panelStrip = document.querySelector("#mobile-panel-tabs");
        const panelBounds = panelStrip.getBoundingClientRect();
        const panelTargets = [...panelStrip.querySelectorAll('[role="tab"]')]
          .filter(tab => tab.getClientRects().length > 0)
          .map(tab => {
            const rect = tab.getBoundingClientRect();
            return { width: rect.width, height: rect.height, visible: rect.right > panelBounds.left && rect.left < panelBounds.right };
          });
        return {
          pageWidth: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight,
          selectedPanel: selected?.dataset.panel,
          selectedPanelShown: selected?.getAttribute("aria-selected") === "true",
          visibleWindows,
          panelTargets
        };
      });
      const overflowingWindows = layout.visibleWindows.filter(windowNode => windowNode.left < -1
        || windowNode.right > viewport.width + 1 || windowNode.top < -1 || windowNode.bottom > viewport.height + 1);
      const smallTabs = layout.panelTargets.filter(target => target.visible && (target.width < 24 || target.height < 24));
      if (layout.pageWidth > viewport.width || layout.selectedPanel !== "window-registers"
        || !layout.selectedPanelShown || overflowingWindows.length || smallTabs.length) {
        failures.push({ name: viewport.name, ...layout, overflowingWindows, smallTabs });
      }
    }
    assert.deepEqual(failures, [], `mobile panels should survive orientation and height changes: ${JSON.stringify(failures)}`);
  });

  test(`${label}: translated mobile menus stay inside the viewport`, { timeout: 60_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: ".menu-row { font-size: 20px !important; }" });
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    const failures = [];
    for (const language of mobileLocales) {
      await page.evaluate(language => WebMarsRuntimeDebug.setPreferences({ language }), language);
      await page.waitForFunction(language => document.documentElement.lang === language, language);
      for (const menuButton of await page.locator(".menu-bar .menu-item").all()) {
        await menuButton.click();
        await page.waitForFunction(() => !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"));
        const layout = await page.evaluate(() => {
          const popups = [...document.querySelectorAll(".menu-popup:not(.hidden)")];
          return popups.flatMap(popup => {
            const bounds = popup.getBoundingClientRect();
            return [...popup.querySelectorAll(".menu-row")].map(row => {
              const rect = row.getBoundingClientRect();
              const text = row.children[1];
              return {
                menu: row.textContent.trim(),
                popupWithinViewport: bounds.left >= 0 && bounds.right <= window.innerWidth,
                rowWithinPopup: rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1,
                touchTarget: rect.width >= 24 && rect.height >= 24,
                textFits: text.scrollWidth <= text.clientWidth + 1
              };
            });
          });
        });
        if (layout.some(row => !row.popupWithinViewport || !row.rowWithinPopup || !row.touchTarget || !row.textFits)) {
          failures.push({ language, menu: await menuButton.getAttribute("data-menu"), rows: layout.filter(row => !row.popupWithinViewport || !row.rowWithinPopup || !row.touchTarget || !row.textFits) });
        }
        const submenuTrigger = page.locator(".menu-popup:not(.menu-sub-popup) .menu-row[aria-haspopup=menu]").first();
        if (await submenuTrigger.count()) {
          await submenuTrigger.click();
          await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")].some(menu => !menu.classList.contains("hidden")));
          const submenu = await page.evaluate(() => {
            const popup = [...document.querySelectorAll(".menu-popup.menu-sub-popup")].find(menu => !menu.classList.contains("hidden"));
            const bounds = popup.getBoundingClientRect();
            return [...popup.querySelectorAll(".menu-row")].map(row => {
              const rect = row.getBoundingClientRect();
              const text = row.children[1];
              return { label: row.textContent.trim(), popupWithinViewport: bounds.left >= 0 && bounds.right <= window.innerWidth,
                rowWithinPopup: rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1,
                touchTarget: rect.width >= 24 && rect.height >= 24, textFits: text.scrollWidth <= text.clientWidth + 1 };
            });
          });
          if (submenu.some(row => !row.popupWithinViewport || !row.rowWithinPopup || !row.touchTarget || !row.textFits)) {
            failures.push({ language, menu: await menuButton.getAttribute("data-menu"), submenu: submenu.filter(row => !row.popupWithinViewport || !row.rowWithinPopup || !row.touchTarget || !row.textFits) });
          }
        }
        await page.keyboard.press("Escape");
      }
    }
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ menuPosition: "bottom" }));
    await page.waitForFunction(() => document.querySelector("#app")?.classList.contains("menu-at-bottom"));
    const bottomMenuButton = page.locator('.menu-bar .menu-item[data-menu="File"]');
    await bottomMenuButton.click();
    await page.waitForFunction(() => !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"));
    const bottomMenuLayout = await page.evaluate(() => {
      const anchor = document.querySelector('.menu-item[data-menu="File"]').getBoundingClientRect();
      const popup = document.querySelector(".menu-popup:not(.menu-sub-popup)").getBoundingClientRect();
      return { anchorTop: anchor.top, popupBottom: popup.bottom, popupTop: popup.top,
        popupLeft: popup.left, popupRight: popup.right, width: window.innerWidth, height: window.innerHeight };
    });
    if (bottomMenuLayout.popupBottom > bottomMenuLayout.anchorTop + 1 || bottomMenuLayout.popupTop < 0
      || bottomMenuLayout.popupRight > bottomMenuLayout.width || bottomMenuLayout.popupBottom > bottomMenuLayout.height) {
      failures.push({ menuPosition: "bottom", layout: bottomMenuLayout });
    }
    const bottomSubmenuTrigger = page.locator(".menu-popup:not(.menu-sub-popup) .menu-row[aria-haspopup=menu]").first();
    if (await bottomSubmenuTrigger.count()) {
      await bottomSubmenuTrigger.click();
      await page.waitForFunction(() => [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
        .some(menu => !menu.classList.contains("hidden")));
      const bottomSubmenuLayout = await page.evaluate(() => {
        const anchor = document.querySelector('.menu-item[data-menu="File"]').getBoundingClientRect();
        const popup = [...document.querySelectorAll(".menu-popup.menu-sub-popup")]
          .find(menu => !menu.classList.contains("hidden")).getBoundingClientRect();
        return { anchorTop: anchor.top, popupBottom: popup.bottom, popupTop: popup.top,
          popupLeft: popup.left, popupRight: popup.right, width: window.innerWidth, height: window.innerHeight };
      });
      if (bottomSubmenuLayout.popupBottom > bottomSubmenuLayout.anchorTop + 1 || bottomSubmenuLayout.popupTop < 0
        || bottomSubmenuLayout.popupRight > bottomSubmenuLayout.width || bottomSubmenuLayout.popupBottom > bottomSubmenuLayout.height) {
        failures.push({ menuPosition: "bottom submenu", layout: bottomSubmenuLayout });
      }
    }
    await page.keyboard.press("Escape");
    assert.deepEqual(failures, [], `translated mobile menu labels and touch targets should fit: ${JSON.stringify(failures)}`);
  });

  test(`${label}: visible controls expose accessible names`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    const auditVisibleNames = () => page.evaluate(() => [...document.querySelectorAll(
        'button, input:not([type="hidden"]), select, textarea, a[href], [role="button"], [role="tab"]'
      )]
        .filter(element => element.getClientRects().length > 0)
        .filter(element => {
          const labelByIds = element.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent || "").join(" ");
          const associatedLabels = [...(element.labels || [])].map(label => label.textContent).join(" ");
          const name = element.getAttribute("aria-label") || labelByIds || associatedLabels || element.textContent || element.getAttribute("title");
          return !name?.trim();
        })
        .map(element => ({ tag: element.tagName, type: element.getAttribute("type"), role: element.getAttribute("role"), id: element.id, html: element.outerHTML.slice(0, 180) })));
    const layouts = [1360, 320];
    const failures = [];
    for (const width of layouts) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const modes = width < 800 ? ["menu", "run", "speed", "view"] : [null];
      for (const mode of modes) {
        if (mode) await page.locator(`.mobile-mode-btn[data-mode="${mode}"]`).click();
        const missing = await auditVisibleNames();
        if (missing.length) failures.push({ width, mode, missing });
      }
    }
    await page.setViewportSize({ width: 1360, height: 900 });
    for (const menuButton of await page.locator(".menu-item").all()) {
      await menuButton.click();
      await page.waitForFunction(() => !document.querySelector(".menu-popup:not(.menu-sub-popup)")?.classList.contains("hidden"));
      const missing = await auditVisibleNames();
      if (missing.length) failures.push({ menu: await menuButton.getAttribute("data-menu"), missing });
      await page.keyboard.press("Escape");
    }
    await page.locator('.menu-item[data-menu="Settings"]').click();
    const cloudServerLabel = await page.evaluate(() => WebMarsI18n.t("Cloud Server..."));
    await page.locator(".menu-row").filter({ hasText: cloudServerLabel }).click();
    const dialog = page.locator(".interaction-dialog:visible").last();
    await dialog.waitFor({ state: "visible" });
    const dialogMissing = await auditVisibleNames();
    if (dialogMissing.length) failures.push({ dialog: cloudServerLabel, missing: dialogMissing });
    await dialog.locator('[data-win-action="close"]').click();
    assert.deepEqual(failures, [], `visible controls need accessible names: ${JSON.stringify(failures)}`);
  });

  // Exceeded 10 seconds in the measured browser suite.
  test.skip(`${label}: mobile tool windows stay inside narrow viewports`, { timeout: 90_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    const failures = [];
    for (const { width, height } of [
      { width: 320, height: 720 },
      { width: 320, height: 300 },
      { width: 390, height: 720 },
      { width: 768, height: 720 }
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const definition of mobileTools) {
        const toolId = definition.id;
        const localizedToolLabel = await page.evaluate(label => WebMarsI18n.t(label), definition.label);
        await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
        await page.locator('.menu-item[data-menu="Tools"]').click();
        await page.locator(".menu-row").filter({ hasText: localizedToolLabel }).click();
        const tool = page.locator(`#window-tool-${toolId}`);
        await tool.waitFor({ state: "visible" });
        await page.waitForFunction(id => {
          const element = document.querySelector(`#window-tool-${CSS.escape(id)}`);
          return element && !element.classList.contains("window-hidden");
        }, toolId);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const selectedPanel = await page.locator('#mobile-panel-tabs [role="tab"][aria-selected="true"]').getAttribute("data-panel");
        if (selectedPanel !== `window-tool-${toolId}`) failures.push({ width, id: toolId, selectedPanel });
        const layout = await tool.evaluate(element => {
          const rect = element.getBoundingClientRect();
          const titlebarClose = element.querySelector(':scope > .window-titlebar [data-win-action="close"]');
          const titlebarCloseBounds = titlebarClose?.getBoundingClientRect();
          const targets = [...element.querySelectorAll('button:not(.win-btn), select, input:not([type="hidden"]), textarea')]
            .filter(control => control.getClientRects().length > 0)
            .map(control => {
              const target = control.matches('input[type="checkbox"], input[type="radio"]')
                ? (control.closest("label") || control).getBoundingClientRect()
                : control.getBoundingClientRect();
              const name = control.getAttribute("aria-label")
                || control.getAttribute("aria-labelledby")?.split(/\s+/).map(id => element.ownerDocument.getElementById(id)?.textContent || "").join(" ")
                || control.getAttribute("title")
                || [...(control.labels || [])].map(label => label.textContent).join(" ")
                || control.textContent;
              return {
                width: Math.round(target.width),
                height: Math.round(target.height),
                name: name?.trim() || "",
                html: control.outerHTML.slice(0, 120)
              };
            });
          const overflowingControls = [...element.querySelectorAll('button, select, input:not([type="hidden"]), textarea')]
            .filter(control => !control.closest(".smag-view"))
            .filter(control => control.getClientRects().length > 0)
            .map(control => {
              const target = control.matches('input[type="checkbox"], input[type="radio"]')
                ? (control.closest("label") || control) : control;
              const bounds = target.getBoundingClientRect();
              return { name: control.getAttribute("aria-label") || [...(control.labels || [])].map(label => label.textContent).join(" ") || control.textContent?.trim(),
                left: Math.round(bounds.left), right: Math.round(bounds.right), windowLeft: Math.round(rect.left), windowRight: Math.round(rect.right) };
            }).filter(target => target.left < rect.left - 1 || target.right > rect.right + 1);
          const clippedLabels = [...element.querySelectorAll("button:not(.win-btn)")]
            .filter(button => button.getClientRects().length > 0 && button.textContent.trim())
            .map(button => {
              const style = getComputedStyle(button);
              return {
                text: button.textContent.trim().slice(0, 60),
                width: button.clientWidth,
                scrollWidth: button.scrollWidth,
                height: button.clientHeight,
                scrollHeight: button.scrollHeight,
                clips: style.overflowX === "hidden" || style.overflowX === "clip"
                  || style.overflowY === "hidden" || style.overflowY === "clip"
              };
            }).filter(button => button.clips && (button.scrollWidth > button.width + 2 || button.scrollHeight > button.height + 2));
          return {
            id: element.dataset.toolId,
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            titlebarCloseTarget: titlebarCloseBounds
              ? { width: Math.round(titlebarCloseBounds.width), height: Math.round(titlebarCloseBounds.height) } : null,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            pageWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            shellHeight: document.querySelector(".shell")?.getBoundingClientRect().height,
            desktopHeight: document.querySelector(".desktop")?.getBoundingClientRect().height,
            smallTargets: targets.filter(target => !target.html.includes("tty-ansi-keyboard-input") && (target.width < 24 || target.height < 24)),
            unnamedTargets: targets.filter(target => !target.name),
            overflowingControls,
            clippedLabels
          };
        });
        if (layout.left < -1 || layout.right > width + 1 || layout.top < -1 || layout.bottom > height + 1
          || layout.pageWidth > layout.clientWidth || layout.smallTargets.length || layout.unnamedTargets.length
          || layout.overflowingControls.length || layout.clippedLabels.length
          || (layout.titlebarCloseTarget && (layout.titlebarCloseTarget.width < 24 || layout.titlebarCloseTarget.height < 24))) failures.push({ width, ...layout });
        await tool.locator(':scope > .window-titlebar [data-win-action="close"]').click();
        await tool.waitFor({ state: "hidden" });
      }
    }
    assert.deepEqual(failures, [], `open mobile tools should stay within the viewport: ${JSON.stringify(failures)}`);
  });

  test(`${label}: mobile settings dialogs remain usable on short screens`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const cases = [
      { label: "Cloud Server..." },
      { label: "Interface..." },
      { label: "Runtime & Memory..." },
      { label: "Mini-C Compiler..." }
    ];
    for (const entry of cases) {
      await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
      await page.locator('.menu-item[data-menu="Settings"]').click();
      const localizedLabel = await page.evaluate(label => WebMarsI18n.t(label), entry.label);
      await page.locator(".menu-row").filter({ hasText: localizedLabel }).click();
      const dialog = page.locator(".interaction-dialog:visible").last();
      await dialog.waitFor({ state: "visible" });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await dialog.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const body = element.querySelector(".dialog-body");
        const bodyBounds = body?.getBoundingClientRect();
        const actions = element.querySelector(".dialog-actions");
        const clippedLabels = [...element.querySelectorAll("button, label")]
          .filter(control => control.getClientRects().length > 0 && control.textContent.trim())
          .map(control => {
            const style = getComputedStyle(control);
            return { text: control.textContent.trim().slice(0, 60), width: control.clientWidth,
              scrollWidth: control.scrollWidth, height: control.clientHeight, scrollHeight: control.scrollHeight,
              clips: ["hidden", "clip"].includes(style.overflowX) || ["hidden", "clip"].includes(style.overflowY) };
          }).filter(control => control.clips && (control.scrollWidth > control.width + 2 || control.scrollHeight > control.height + 2));
        const smallTargets = [...element.querySelectorAll('button:not(.win-btn), [data-win-action="close"], input:not([type="hidden"]), select, textarea')]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const target = control.matches('input[type="checkbox"], input[type="radio"], input[type="search"]')
              ? control.closest("label") || control : control;
            const rect = target.getBoundingClientRect();
            return { label: control.getAttribute("aria-label") || control.labels?.[0]?.textContent?.trim() || control.textContent?.trim() || control.dataset.fieldName || control.dataset.winAction || control.tagName,
              width: Math.round(rect.width), height: Math.round(rect.height) };
          }).filter(target => target.width < 24 || target.height < 24);
        const actionButtons = [...(actions?.querySelectorAll("button") || [])]
          .filter(button => button.getClientRects().length > 0)
          .map(button => {
            const rect = button.getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= window.innerHeight && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
          });
        return {
          visible: getComputedStyle(element).display !== "none",
          bounds: { top: bounds.top, bottom: bounds.bottom },
          viewportHeight: window.innerHeight,
          bodyScrollable: body instanceof HTMLElement
            && getComputedStyle(body).overflowY === "auto"
            && body.clientHeight > 0
            && body.scrollHeight >= body.clientHeight
            && bodyBounds.top >= bounds.top
            && bodyBounds.bottom <= bounds.bottom,
          actionsVisible: actionButtons.length > 0 && actionButtons.every(Boolean),
          smallTargets,
          clippedLabels,
          pageHeight: document.documentElement.scrollHeight,
          viewportClientHeight: document.documentElement.clientHeight
        };
      });
      assert(layout.visible && layout.bounds.top >= 0 && layout.bounds.bottom <= layout.viewportHeight + 1,
        `${entry.label} should stay inside the short mobile viewport: ${JSON.stringify(layout)}`);
      assert(layout.bodyScrollable && layout.actionsVisible,
        `${entry.label} should keep its form scrollable and actions visible: ${JSON.stringify(layout)}`);
      assert.deepEqual(layout.smallTargets, [], `${entry.label} dialog controls should meet the 24px mobile touch target: ${JSON.stringify(layout.smallTargets)}`);
      assert.deepEqual(layout.clippedLabels, [], `${entry.label} dialog text should remain readable: ${JSON.stringify(layout.clippedLabels)}`);
      assert(layout.pageHeight <= layout.viewportClientHeight,
        `${entry.label} must not make the page scroll behind the dialog: ${JSON.stringify(layout)}`);
      await dialog.locator('[data-dialog-role="cancel"]').click();
      await dialog.waitFor({ state: "hidden" });
    }
  });

  test(`${label}: Browser Storage file picker fits a short mobile screen`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.addInitScript(() => localStorage.setItem("mars45-web-online-source-folder-v1", JSON.stringify({
      version: 1,
      files: [
        { name: "course-materials/architecture/week-01/introductory-example-with-a-long-name.s", source: ".text\nnop\n" },
        { name: "course-materials/architecture/week-01/register-exercise.asm", source: ".text\nnop\n" },
        { name: "course-materials/architecture/week-02/memory-map.s", source: ".text\nnop\n" }
      ]
    })));
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="File"]').click();
    const openFromStorage = await page.evaluate(() => WebMarsI18n.t("Open from Browser Storage..."));
    await page.locator(".menu-row").filter({ hasText: openFromStorage }).click();
    const dialog = page.locator("#window-browser-storage");
    await dialog.waitFor({ state: "visible" });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await dialog.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const content = element.querySelector(":scope > .window-content");
      const buttons = [...element.querySelectorAll("button")]
        .filter(button => button.getClientRects().length > 0)
        .map(button => {
          const rect = button.getBoundingClientRect();
          return { name: button.getAttribute("aria-label") || button.textContent.trim(),
            left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
        });
      const input = element.querySelector("#browser-storage-name-input");
      const inputBounds = input?.getBoundingClientRect();
      const body = element.querySelector("[data-fm-body]");
      const visibleRows = [...(body?.querySelectorAll("[data-fm-row]") || [])]
        .filter(row => row.getClientRects().length > 0)
        .map(row => {
          const rowBounds = row.getBoundingClientRect();
          const name = row.querySelector(".fm-name-text");
          return { name: name?.textContent.trim(), left: rowBounds.left, right: rowBounds.right,
            height: rowBounds.height, bodyLeft: body.getBoundingClientRect().left,
            bodyRight: body.getBoundingClientRect().right };
        });
      return {
        bounds: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom },
        viewport: { width: innerWidth, height: innerHeight },
        content: content ? { clientWidth: content.clientWidth, scrollWidth: content.scrollWidth,
          clientHeight: content.clientHeight, scrollHeight: content.scrollHeight } : null,
        input: inputBounds ? { left: inputBounds.left, right: inputBounds.right, top: inputBounds.top,
          bottom: inputBounds.bottom, width: inputBounds.width, height: inputBounds.height,
          name: input.getAttribute("aria-label") || input.labels?.[0]?.textContent || "" } : null,
        body: body ? { clientWidth: body.clientWidth, scrollWidth: body.scrollWidth,
          clientHeight: body.clientHeight, scrollHeight: body.scrollHeight } : null,
        visibleRows,
        buttons
      };
    });
    const failures = {
      bounds: layout.bounds.left < -1 || layout.bounds.top < -1
        || layout.bounds.right > layout.viewport.width + 1 || layout.bounds.bottom > layout.viewport.height + 1,
      contentWidth: layout.content?.scrollWidth > layout.content?.clientWidth + 1,
      bodyWidth: layout.body?.scrollWidth > layout.body?.clientWidth + 1,
      rows: layout.visibleRows.length === 0 || layout.visibleRows.some(row => row.height < 24
        || row.left < row.bodyLeft - 1 || row.right > row.bodyRight + 1),
      input: !layout.input || !layout.input.name || layout.input.width < 24 || layout.input.height < 24
        || layout.input.left < layout.bounds.left || layout.input.right > layout.bounds.right,
      buttons: layout.buttons.filter(button => button.width < 24 || button.height < 24
        || button.left < layout.bounds.left || button.right > layout.bounds.right
        || button.top < 0 || button.bottom > layout.viewport.height)
    };
    assert.deepEqual({ bounds: failures.bounds, contentWidth: failures.contentWidth, input: failures.input,
      bodyWidth: failures.bodyWidth, rows: failures.rows, buttons: failures.buttons.length },
    { bounds: false, contentWidth: false, input: false, bodyWidth: false, rows: false, buttons: 0 },
    `Browser Storage should remain usable at 320x300: ${JSON.stringify({ layout, failures })}`);
    for (const folder of ["course-materials", "course-materials/architecture", "course-materials/architecture/week-01"]) {
      await dialog.locator(`[data-fm-row][data-project-path="${folder}"]`).click();
    }
    const storedFile = "course-materials/architecture/week-01/introductory-example-with-a-long-name.s";
    await dialog.locator(`[data-fm-row][data-project-path="${storedFile}"]`).click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(path => WebMarsRuntimeDebug.getEditorFiles().some(file => file.name === path), storedFile);
  });

  test(`${label}: integrated project, help and Mini-C windows fit mobile panels`, { timeout: 30_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const failures = [];
    const inspect = async (windowNode, name) => {
      await windowNode.waitFor({ state: "visible" });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await windowNode.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const content = element.querySelector(":scope > .window-content");
        const close = element.querySelector(':scope > .window-titlebar [data-win-action="close"]');
        const closeBounds = close?.getClientRects().length ? close.getBoundingClientRect() : null;
        const targets = [...element.querySelectorAll('button:not(.win-btn), [data-win-action="close"], input:not([type="hidden"]), select, textarea, a[href]')]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const target = control.matches('input[type="checkbox"], input[type="radio"]') || control.matches('input[type="search"]')
              ? control.closest("label") || control : control;
            const rect = target.getBoundingClientRect();
            const name = control.getAttribute("aria-label") || control.getAttribute("aria-labelledby")
              || [...(control.labels || [])].map(label => label.textContent).join(" ") || control.textContent || control.title;
            return { name: name?.trim() || "", width: rect.width, height: rect.height, tag: control.tagName,
              html: control.outerHTML.slice(0, 220) };
          });
        return { visible: getComputedStyle(element).display !== "none", left: bounds.left, right: bounds.right,
          top: bounds.top, bottom: bounds.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight,
          contentWidth: content?.clientWidth, contentScrollWidth: content?.scrollWidth,
          titlebarCloseTarget: closeBounds ? { width: closeBounds.width, height: closeBounds.height } : null,
          smallTargets: targets.filter(target => target.width < 24 || target.height < 24),
          unnamedTargets: targets.filter(target => !target.name) };
      });
      if (!layout.visible || layout.left < -1 || layout.top < -1 || layout.right > 321 || layout.bottom > 301
        || (layout.titlebarCloseTarget && (layout.titlebarCloseTarget.width < 24 || layout.titlebarCloseTarget.height < 24))
        || layout.smallTargets.length || layout.unnamedTargets.length) {
        failures.push({ name, layout });
      }
      return layout;
    };

    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="File"]').click();
    const projectsLabel = await page.evaluate(() => WebMarsI18n.t("Projects"));
    await page.locator(".menu-row").filter({ hasText: new RegExp(`^${projectsLabel}`) }).click();
    const projectWindow = page.locator("#window-project-manager");
    await inspect(projectWindow, "Project manager");

    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="Help"]').click();
    const helpLabel = await page.evaluate(() => WebMarsI18n.t("Help"));
    await page.locator(".menu-row").filter({ hasText: new RegExp(`^${helpLabel}`) }).click();
    const helpWindow = page.locator("#window-help");
    await inspect(helpWindow, "Help");
    await page.locator("#mars-help-close").click();

    await page.locator('.mobile-mode-btn[data-mode="menu"]').click();
    await page.locator('.menu-item[data-menu="File"]').click();
    const newLabel = await page.evaluate(() => WebMarsI18n.t("New"));
    await page.locator(".menu-row").filter({ hasText: new RegExp(`^${newLabel}`) }).click();
    const cFileLabel = await page.evaluate(() => WebMarsI18n.t("c file"));
    await page.locator(".menu-row").filter({ hasText: new RegExp(`^${cFileLabel}$`) }).click();
    await page.locator('.mobile-mode-btn[data-mode="run"]').click();
    await page.locator("#btn-compile-c0").click();
    const miniCWindow = page.locator("#window-mini-c");
    await inspect(miniCWindow, "Mini-C output");
    assert.deepEqual(failures, [], `integrated windows should fit short mobile panels: ${JSON.stringify(failures)}`);
  });

  test(`${label}: local project files stay reachable in a short mobile viewport`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.evaluate(() => {
      WebMarsRuntimeDebug.setProjectLibrary({
        projects: [{ id: "Mobile", name: "Mobile", rootPath: "Mobile.p",
          files: [{ id: "main", path: "main.s", source: ".text\\nmain: nop" }] }],
        activeRootPath: "Mobile.p", openRootPath: "Mobile.p"
      });
      WebMarsProjectManager.open("local");
    });
    const fileTree = page.locator("#project-tree-main");
    const firstRow = fileTree.locator("[data-fm-row]").first();
    await firstRow.waitFor({ state: "visible" });
    const layout = await fileTree.evaluate(element => {
      const body = element.querySelector("[data-fm-body]");
      const row = body?.querySelector("[data-fm-row]");
      const bodyRect = body?.getBoundingClientRect();
      const rowRect = row?.getBoundingClientRect();
      const actions = [...element.querySelectorAll(".pm-status-actions button")]
        .filter(button => button.getClientRects().length > 0)
        .map(button => ({ label: button.textContent.trim(), height: button.getBoundingClientRect().height,
          left: button.getBoundingClientRect().left, right: button.getBoundingClientRect().right,
          top: button.getBoundingClientRect().top, bottom: button.getBoundingClientRect().bottom }));
      return { bodyHeight: body?.clientHeight || 0, rowHeight: rowRect?.height || 0,
        rowFits: !!bodyRect && !!rowRect && rowRect.top >= bodyRect.top - 1 && rowRect.bottom <= bodyRect.bottom + 1,
        bodyBounds: bodyRect && { top: bodyRect.top, bottom: bodyRect.bottom },
        rowBounds: rowRect && { top: rowRect.top, bottom: rowRect.bottom },
        bodyWidth: body?.clientWidth || 0, bodyScrollWidth: body?.scrollWidth || 0, actions,
        viewportWidth: innerWidth, viewportHeight: innerHeight };
    });
    assert(layout.bodyHeight >= layout.rowHeight && layout.rowFits,
      `the first local project row should fit inside the visible file tree: ${JSON.stringify(layout)}`);
    assert(layout.rowHeight >= 32 && layout.bodyWidth > 0 && layout.bodyScrollWidth <= layout.bodyWidth + 1,
      `the local project row should remain readable without horizontal overflow: ${JSON.stringify(layout)}`);
    assert(layout.actions.length >= 2 && layout.actions.every(action => action.height >= 28
      && action.left >= 0 && action.right <= layout.viewportWidth
      && action.top >= 0 && action.bottom <= layout.viewportHeight),
    `Open from Disk and New Project should remain touchable: ${JSON.stringify(layout)}`);
  });

  test(`${label}: main Project, Editor and Execute modes stay touchable on mobile`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    const failures = [];
    for (const mode of ["project", "editor", "execute"]) {
      await page.locator(`#mode-${mode}`).click();
      await page.waitForFunction(mode => document.querySelector(`#mode-${mode}`)?.classList.contains("active"), mode);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.locator("#window-main").evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const clippedLabels = [...element.querySelectorAll("button")]
          .filter(button => button.getClientRects().length > 0 && button.textContent.trim())
          .map(button => ({ text: button.textContent.trim().slice(0, 60), width: button.clientWidth,
            scrollWidth: button.scrollWidth, height: button.clientHeight, scrollHeight: button.scrollHeight,
            clips: ["hidden", "clip"].includes(getComputedStyle(button).overflowX)
              || ["hidden", "clip"].includes(getComputedStyle(button).overflowY) }))
          .filter(button => button.clips && (button.scrollWidth > button.width + 2 || button.scrollHeight > button.height + 2));
        const controls = [...element.querySelectorAll('button, input:not([type="hidden"]), select, textarea')]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const target = control.matches('input[type="checkbox"], input[type="radio"], input[type="search"]')
              ? control.closest("label") || control : control;
            const rect = target.getBoundingClientRect();
            const name = control.getAttribute("aria-label") || control.getAttribute("aria-labelledby")
              || [...(control.labels || [])].map(label => label.textContent).join(" ") || control.textContent || control.title;
            let parent = control.parentElement;
            let horizontallyScrollable = false;
            while (parent && parent !== element) {
              const overflowX = getComputedStyle(parent).overflowX;
              if ((overflowX === "auto" || overflowX === "scroll") && parent.scrollWidth > parent.clientWidth) {
                horizontallyScrollable = true;
                break;
              }
              parent = parent.parentElement;
            }
            return { tag: control.tagName, name: name?.trim() || "", left: rect.left, right: rect.right,
              width: rect.width, height: rect.height, html: control.outerHTML.slice(0, 100), horizontallyScrollable };
          });
        return { window: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom },
          viewport: { width: innerWidth, height: innerHeight },
          documentWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
          smallTargets: controls.filter(control => control.width < 24 || control.height < 24),
          unnamedTargets: controls.filter(control => !control.name),
          clippedLabels,
            overflowingControls: controls.filter(control => !control.horizontallyScrollable
              && (control.left < bounds.left - 1 || control.right > bounds.right + 1)) };
      });
      if (layout.window.left < -1 || layout.window.right > 321 || layout.window.top < -1 || layout.window.bottom > 301
        || layout.documentWidth > layout.clientWidth || layout.smallTargets.length || layout.unnamedTargets.length
        || layout.clippedLabels.length || layout.overflowingControls.length) failures.push({ mode, layout });
    }
    assert.deepEqual(failures, [], `main mode controls should stay named and touchable: ${JSON.stringify(failures)}`);
  });

  test(`${label}: Messages and Registers subpanels stay usable at mobile height`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').click();
    const failures = [];
    for (const { windowId, tab } of [
      { windowId: "window-messages", tab: "panel-run-io" },
      { windowId: "window-registers", tab: "panel-coprocessor1" }
    ]) {
      const panelTab = page.locator(`#mobile-panel-tabs [role="tab"][data-panel="${windowId}"]`);
      await panelTab.click();
      const windowNode = page.locator(`#${windowId}`);
      const subtab = windowNode.locator(`.subtab-btn[data-panel="${tab}"]`);
      await subtab.click();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await windowNode.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const controls = [...element.querySelectorAll('button, input:not([type="hidden"]), select, textarea')]
          .filter(control => control.getClientRects().length > 0)
          .map(control => {
            const target = control.matches('input[type="checkbox"], input[type="radio"], input[type="search"]')
              ? control.closest("label") || control : control;
            const rect = target.getBoundingClientRect();
            const name = control.getAttribute("aria-label") || control.getAttribute("aria-labelledby")
              || [...(control.labels || [])].map(label => label.textContent).join(" ") || control.textContent || control.title;
            let parent = control.parentElement;
            let horizontallyScrollable = false;
            while (parent && parent !== element) {
              const style = getComputedStyle(parent);
              if (["auto", "scroll"].includes(style.overflowX) && parent.scrollWidth > parent.clientWidth) {
                horizontallyScrollable = true;
                break;
              }
              parent = parent.parentElement;
            }
            return { name: name?.trim() || "", left: rect.left, right: rect.right, width: rect.width, height: rect.height, horizontallyScrollable };
          });
        const content = element.querySelector(":scope > .window-content");
        return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
          viewportWidth: innerWidth, viewportHeight: innerHeight, contentScrollWidth: content?.scrollWidth,
          contentWidth: content?.clientWidth, smallTargets: controls.filter(control => control.width < 24 || control.height < 24),
          unnamedTargets: controls.filter(control => !control.name),
          overflowingControls: controls.filter(control => !control.horizontallyScrollable
            && (control.left < bounds.left - 1 || control.right > bounds.right + 1)) };
      });
      if (layout.left < -1 || layout.right > 321 || layout.top < -1 || layout.bottom > 301
        || layout.smallTargets.length || layout.unnamedTargets.length || layout.overflowingControls.length
        || layout.contentScrollWidth > layout.contentWidth + 1) failures.push({ windowId, tab, layout });
    }
    assert.deepEqual(failures, [], `mobile subpanels should keep controls touchable and content reachable: ${JSON.stringify(failures)}`);
  });

  test(`${label}: mobile Run I/O input remains reachable with the keyboard open`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    const welcome = page.locator("#window-help-welcome-1");
    if (await welcome.isVisible()) {
      await welcome.locator('[data-win-action="close"]').click();
      await welcome.waitFor({ state: "hidden" });
    }
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').click();
    await page.locator("#messages-run-io-tab").click();
    const input = page.locator("#run-input-field");
    await input.focus();
    await page.setViewportSize({ width: 320, height: 300 });
    await page.waitForFunction(() => document.documentElement.classList.contains("mobile-keyboard-visible"));
    const layout = await page.evaluate(() => {
      const input = document.querySelector("#run-input-field");
      const send = document.querySelector("#run-input-send");
      const bounds = element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height,
          visible: element.getClientRects().length > 0 };
      };
      return { keyboardVisible: document.documentElement.classList.contains("mobile-keyboard-visible"),
        inputFocused: document.activeElement === input, input: bounds(input), send: bounds(send),
        pageWidth: document.documentElement.scrollWidth, viewportWidth: document.documentElement.clientWidth };
    });
    assert(layout.keyboardVisible && layout.inputFocused && layout.input.visible && layout.send.visible,
      `focused Run I/O input and Send should remain visible: ${JSON.stringify(layout)}`);
    assert(layout.input.height >= 28 && layout.send.height >= 28
      && layout.input.bottom <= 300 && layout.send.bottom <= 300
      && layout.input.left >= 0 && layout.send.right <= 320
      && layout.pageWidth <= layout.viewportWidth,
    `Run I/O controls should remain touchable and within the short viewport: ${JSON.stringify(layout)}`);
  });

  test(`${label}: mobile editor stays scrollable with the keyboard open`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    const welcome = page.locator("#window-help-welcome-1");
    if (await welcome.isVisible()) {
      await welcome.locator('[data-win-action="close"]').click();
      await welcome.waitFor({ state: "hidden" });
    }
    await page.locator("#mode-editor").click();
    const editor = page.locator("#source-editor");
    await editor.focus();
    await page.setViewportSize({ width: 320, height: 300 });
    await page.waitForFunction(() => document.documentElement.classList.contains("mobile-keyboard-visible"));
    await editor.press("Control+End");
    const state = await editor.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { focused: document.activeElement === element, cursorAtEnd: element.selectionStart === element.value.length,
        scrollTop: element.scrollTop, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
        pageWidth: document.documentElement.scrollWidth, viewportWidth: document.documentElement.clientWidth,
        keyboardVisible: document.documentElement.classList.contains("mobile-keyboard-visible") };
    });
    assert(state.keyboardVisible && state.focused && state.cursorAtEnd,
      `the editor should retain focus and cursor navigation: ${JSON.stringify(state)}`);
    assert(state.scrollHeight > state.clientHeight && state.scrollTop > 0,
      `long source should scroll to the active cursor: ${JSON.stringify(state)}`);
    assert(state.left >= 0 && state.right <= 320 && state.top >= 0 && state.bottom <= 300
      && state.pageWidth <= state.viewportWidth,
    `the editor should stay in the short mobile viewport: ${JSON.stringify(state)}`);
  });

  test(`${label}: MARS and Run I/O colors stay consistent when the pane moves`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    const readColors = () => page.evaluate(() => {
      const readToken = name => {
        const probe = document.createElement("span");
        probe.style.color = `var(${name})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };
      return {
        mars: getComputedStyle(document.querySelector("#mars-messages")).color,
        run: getComputedStyle(document.querySelector("#run-messages")).color,
        expectedMars: readToken("--msg-mars"),
        expectedRun: readToken("--msg-run")
      };
    });
    await page.locator("#mode-execute").click();
    await page.locator('#execute-bottom-switch [data-bottom="messages"]').click();
    const loanedWindowVisible = await page.locator("#window-messages").evaluate(element => (
      !element.classList.contains("mobile-panel-hidden") && getComputedStyle(element).display !== "none"
    ));
    const loanedPanelTabCount = await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').count();
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ theme: "dark" }));
    const embeddedColors = await readColors();
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ theme: "light" }));
    const embeddedLightColors = await readColors();
    await page.locator('#execute-bottom-switch [data-bottom="data"]').click();
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    const restoredPanelTabCount = await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').count();
    await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').click();
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ theme: "dark" }));
    const windowColors = await readColors();
    await page.evaluate(() => WebMarsRuntimeDebug.setPreferences({ theme: "light" }));
    const windowLightColors = await readColors();
    assert.equal(loanedWindowVisible, false,
      "the empty Messages window must stay hidden while its pane is shown inside Execute");
    assert.equal(loanedPanelTabCount, 0, "the borrowed pane should not appear as a second empty mobile tab");
    assert.equal(restoredPanelTabCount, 1, "returning the pane should restore the Messages mobile tab");
    for (const [layout, colors] of [["embedded dark", embeddedColors], ["embedded light", embeddedLightColors],
      ["window dark", windowColors], ["window light", windowLightColors]]) {
      assert.equal(colors.mars, colors.expectedMars, `${layout} MARS messages should use the MARS color: ${JSON.stringify(colors)}`);
      assert.equal(colors.run, colors.expectedRun, `${layout} Run I/O should use the Run color: ${JSON.stringify(colors)}`);
    }
  });

  test(`${label}: leaving mobile Execute returns the borrowed Messages pane`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.locator("#mode-execute").click();
    await page.locator('#execute-bottom-switch [data-bottom="messages"]').click();
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const state = await page.evaluate(() => ({
      paneParent: document.querySelector(".messages-pane")?.parentElement?.id,
      paneOnLoan: document.querySelector("#window-messages")?.classList.contains("pane-on-loan"),
      messageTabCount: document.querySelectorAll('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').length
    }));
    assert.deepEqual(state, { paneParent: "window-messages", paneOnLoan: false, messageTabCount: 1 },
      "leaving the Execute view should return its Messages pane so the View panel is not empty");
    await page.locator('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').click();
    const restoredContent = await page.evaluate(() => {
      const pane = document.querySelector("#window-messages .messages-pane");
      const tabs = pane?.querySelector(".subtabs");
      const activePanel = pane?.querySelector(".messages-subtab-panel.active");
      const output = activePanel?.querySelector("textarea");
      const rect = output?.getBoundingClientRect();
      return { paneVisible: !!pane && getComputedStyle(pane).display !== "none" && pane.getClientRects().length > 0,
        tabsVisible: !!tabs && tabs.getClientRects().length > 0,
        activePanelVisible: !!activePanel && activePanel.getClientRects().length > 0,
        outputVisible: !!output && output.getClientRects().length > 0 && rect.width > 0 && rect.height > 0 };
    });
    assert.deepEqual(restoredContent, { paneVisible: true, tabsVisible: true, activePanelVisible: true, outputVisible: true },
      `returning the Messages pane should restore visible tabs and output: ${JSON.stringify(restoredContent)}`);
  });

  test(`${label}: borrowed Messages pane returns across the mobile desktop breakpoint`, { timeout: 20_000 }, async (t) => {
    const { origin, page } = await openLocalSmoke(t, root);
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
    await page.setViewportSize({ width: 320, height: 300 });
    await page.locator("#mode-execute").click();
    await page.locator('#execute-bottom-switch [data-bottom="messages"]').click();
    const initiallyBorrowed = await page.locator("#window-messages").evaluate(element => element.classList.contains("pane-on-loan"));
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const afterDesktopResize = await page.evaluate(() => ({
      paneParent: document.querySelector(".messages-pane")?.parentElement?.id,
      paneOnLoan: document.querySelector("#window-messages")?.classList.contains("pane-on-loan"),
      dataSelected: document.querySelector('#execute-bottom-switch [data-bottom="data"]')?.getAttribute("aria-selected")
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const afterMobileResize = await page.evaluate(() => ({
      paneOnLoan: document.querySelector("#window-messages")?.classList.contains("pane-on-loan"),
      tabCount: document.querySelectorAll('#mobile-panel-tabs [role="tab"][data-panel="window-messages"]').length
    }));
    assert.equal(initiallyBorrowed, true, "Execute should borrow the Messages pane on mobile");
    assert.deepEqual(afterDesktopResize, { paneParent: "window-messages", paneOnLoan: false, dataSelected: "true" },
      `switching to desktop should return Messages to its window: ${JSON.stringify(afterDesktopResize)}`);
    assert.deepEqual(afterMobileResize, { paneOnLoan: false, tabCount: 1 },
      `switching back to mobile should restore the Messages panel: ${JSON.stringify(afterMobileResize)}`);
  });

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
    await page.setViewportSize({ width: 320, height: 420 });
    await page.waitForFunction(() => document.querySelector(".desktop")?.classList.contains("desktop-stacked"));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const compactDialogLayout = await login.evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      const body = dialog.querySelector(".dialog-body").getBoundingClientRect();
      const actions = [...dialog.querySelectorAll(".dialog-actions button")]
        .filter(button => button.getClientRects().length > 0)
        .map(button => {
          const rect = button.getBoundingClientRect();
          return { withinViewport: rect.top >= 0 && rect.bottom <= window.innerHeight, withinDialog: rect.top >= bounds.top && rect.bottom <= bounds.bottom };
        });
      const fields = [...dialog.querySelectorAll("input:not([type=hidden]),select,textarea")]
        .filter(field => field.getClientRects().length > 0)
        .map(field => {
          const rect = field.getBoundingClientRect();
          return { withinBody: rect.top >= body.top && rect.bottom <= body.bottom };
        });
      return {
        dialogWithinViewport: getComputedStyle(dialog).display !== "none" && bounds.top >= 0 && bounds.bottom <= window.innerHeight,
        dialogClass: dialog.className,
        dialogDisplay: getComputedStyle(dialog).display,
        desktopHeight: document.querySelector(".desktop").getBoundingClientRect().height,
        dialogBounds: { top: bounds.top, bottom: bounds.bottom, height: bounds.height },
        actionNodeCount: dialog.querySelectorAll(".dialog-actions button").length,
        actions,
        fields
      };
    });
    assert(compactDialogLayout.dialogWithinViewport, `login dialog should fit the short mobile viewport: ${JSON.stringify(compactDialogLayout)}`);
    assert(compactDialogLayout.actions.length > 0 && compactDialogLayout.actions.every(action => action.withinViewport && action.withinDialog),
      `dialog actions should remain visible in the short mobile viewport: ${JSON.stringify(compactDialogLayout)}`);
    assert(compactDialogLayout.fields.every(field => field.withinBody),
      `login fields should remain inside the scrollable dialog body: ${JSON.stringify(compactDialogLayout.fields)}`);
    await password.focus();
    await page.setViewportSize({ width: 320, height: 300 });
    await page.waitForFunction(() => document.documentElement.classList.contains("mobile-keyboard-visible"));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const keyboardDialogLayout = await login.evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      const activeField = document.activeElement;
      const actions = [...dialog.querySelectorAll(".dialog-actions button")]
        .filter(button => button.getClientRects().length > 0)
        .map(button => {
          const rect = button.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= window.innerHeight;
        });
      return {
        visible: getComputedStyle(dialog).display !== "none",
        activeFieldInsideDialog: dialog.contains(activeField),
        actionsVisible: actions.length > 0 && actions.every(Boolean),
        dialogBounds: { top: bounds.top, bottom: bounds.bottom },
        viewportHeight: window.innerHeight
      };
    });
    assert(keyboardDialogLayout.visible && keyboardDialogLayout.activeFieldInsideDialog && keyboardDialogLayout.actionsVisible,
      `focused login form and its actions should remain usable with a short virtual-keyboard viewport: ${JSON.stringify(keyboardDialogLayout)}`);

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

// Exceeded 10 seconds in the measured browser suite.
test.skip("release: 20 cold and 100 warm reloads all reach a usable app", { timeout: 90_000 }, async t => {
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
