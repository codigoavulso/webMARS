import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";

const helpSystemPath = resolve(projectRoot, "assets/js/app-modules/15-help-system.js");
const source = await readFile(helpSystemPath, "utf8");

function getRendererBody(name) {
  const match = source.match(new RegExp(
    `    async function ${name}\\([^\\n]*\\) \\{([\\s\\S]*?)\\n    \\}`
  ));
  assert.ok(match, `${name} renderer should exist`);
  return match[1];
}

function getRendererSource(name) {
  const match = source.match(new RegExp(
    `    async function ${name}\\(([^\\n]*)\\) \\{([\\s\\S]*?)\\n    \\}`
  ));
  assert.ok(match, `${name} renderer should exist`);
  return `async function ${name}(${match[1]}) {${match[2]}\n}`;
}

function assertEveryAwaitIsFollowedByCurrentRenderGuard(name) {
  const body = getRendererBody(name);
  const awaits = [...body.matchAll(/\bawait\b/g)];
  const guards = [...body.matchAll(/if \(token !== state\.renderToken\) return;/g)];
  let nextGuard = 0;

  assert.ok(awaits.length > 0, `${name} should perform an asynchronous load`);
  for (const [index, awaited] of awaits.entries()) {
    const guard = guards[nextGuard++];
    assert.ok(guard, `${name} should guard the result of await ${index + 1}`);
    assert.ok(guard.index > awaited.index, `${name} should check freshness after await ${index + 1}`);
    const followingAwait = awaits[index + 1];
    assert.ok(
      !followingAwait || guard.index < followingAwait.index,
      `${name} should check freshness before starting its next await`
    );
  }
}

test("help renderers discard async results from an obsolete view", () => {
  for (const renderer of ["renderGeneratedList", "renderTextPage", "renderHtmlPage"]) {
    assert.match(source, new RegExp(`async function ${renderer}\\(host, page, token\\)`));
    assertEveryAwaitIsFollowedByCurrentRenderGuard(renderer);
  }

  const textPage = getRendererBody("renderTextPage");
  assert.match(textPage, /if \(token !== state\.renderToken\) return;[\s\S]*renderError\(/,
    "a stale text-load failure must not replace the current page with an error");

  const pageRouter = getRendererBody("renderPage");
  for (const renderer of ["renderGeneratedList", "renderTextPage", "renderHtmlPage"]) {
    assert.match(pageRouter, new RegExp(`await ${renderer}\\(host, page, token\\)`));
  }
});

test("a superseded text page cannot replace the current help page or report a stale error", async () => {
  for (const outcome of ["resolve", "reject"]) {
    let settle;
    let markLoadStarted;
    const pendingLoad = new Promise((resolveLoad, rejectLoad) => {
      settle = outcome === "resolve" ? resolveLoad : rejectLoad;
    });
    const loadStarted = new Promise(resolveLoad => { markLoadStarted = resolveLoad; });
    const reportedErrors = [];
    const context = vm.createContext({
      state: { renderToken: 4 },
      helpResources: { async resolvePath() { return "./help/slow.txt"; } },
      loadTextResource() { markLoadStarted(); return pendingLoad; },
      renderLoading(host) { host.innerHTML = "loading"; },
      renderError(host, message) { host.innerHTML = `error:${message}`; },
      postMarsError(message) { reportedErrors.push(message); },
      escape: String
    });
    vm.runInContext(getRendererSource("renderTextPage"), context);

    const host = { innerHTML: "" };
    const render = context.renderTextPage(host, { file: "slow.txt" }, 4);
    await loadStarted;
    context.state.renderToken = 5;
    host.innerHTML = "current help page";
    settle(outcome === "resolve" ? "stale help text" : new Error("stale load failure"));
    await render;

    assert.equal(host.innerHTML, "current help page");
    assert.deepEqual(reportedErrors, []);
  }
});
