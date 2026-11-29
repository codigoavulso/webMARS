// Tests the tool scaffold generator.
//
// A template that has drifted out of date is worse than no template: it teaches
// a contributor the wrong contracts on their first day. These tests generate a
// tool into a temporary directory, run the generated test file against it, and
// check that what comes out still obeys everything docs/tool-api.md requires.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, link, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import test from "node:test";
import { promisify } from "node:util";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";
import { copyFixtureScripts } from "./helpers/script-fixture.mjs";

const run = promisify(execFile);
const scaffoldPath = resolve(projectRoot, "scripts/new-tool.mjs");

// Generating into the repository would leave files behind on a failure, so the
// generator runs against a throwaway copy of the two catalogs it edits.
async function prepareScaffoldSandbox(sandbox) {
  await copyFixtureScripts(sandbox);
  await mkdir(resolve(sandbox, "tests"));
  for (const file of ["tools/tools.json", "assets/js/app-modules/12-ui-tool-manager.js"]) {
    const destination = resolve(sandbox, file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(resolve(projectRoot, file), destination);
  }
}

async function generateInSandbox(sandbox, id, label) {
  await prepareScaffoldSandbox(sandbox);
  await run(process.execPath, ["scripts/new-tool.mjs", "--id", id, "--label", label], { cwd: sandbox, timeout: 60000 });
}

test("the generator refuses an invalid identifier", async () => {
  await assert.rejects(
    () => run("node", [scaffoldPath, "--id", "Bad Id", "--label", "Bad"], { timeout: 30000 }),
    "an id with spaces or capitals must be refused"
  );
  await assert.rejects(
    () => run("node", [scaffoldPath, "--label", "No id"], { timeout: 30000 }),
    "a missing id must be refused"
  );
});

test("the generator refuses to overwrite an existing tool", async () => {
  await assert.rejects(
    () => run("node", [scaffoldPath, "--id", "pipeline-lab", "--label", "Clash"], { timeout: 30000 }),
    "an existing tool file must not be overwritten"
  );

  const existingTest = resolve(projectRoot, "tests/tool-scaffold.test.mjs");
  const before = await readFile(existingTest, "utf8");
  await assert.rejects(
    () => run("node", [scaffoldPath, "--id", "scaffold", "--label", "Clash"], { timeout: 30000 }),
    "an existing generated-test destination must not be overwritten"
  );
  assert.equal(await readFile(existingTest, "utf8"), before);
});

test("the generator refuses hard-linked catalogs before modifying either name", async (t) => {
  const sandbox = await mkdtemp(resolve(tmpdir(), "webmars-scaffold-hardlink-"));
  try {
    await prepareScaffoldSandbox(sandbox);

    const manifest = resolve(sandbox, "tools/tools.json");
    const linkedCatalog = resolve(sandbox, "tools/preserved-copy.json");
    try {
      await link(manifest, linkedCatalog);
    } catch (error) {
      if (["EACCES", "EPERM", "ENOTSUP"].includes(error?.code)) {
        t.skip(`hard links are unavailable: ${error.code}`);
        return;
      }
      throw error;
    }

    const original = await readFile(manifest, "utf8");
    const result = await run(process.execPath, ["scripts/new-tool.mjs", "--id", "linked-probe", "--label", "Linked Probe"], { cwd: sandbox, timeout: 30000 })
      .then(() => null, (error) => error);
    assert.ok(result, "the generator must reject a hard-linked catalog");
    assert.match(result.stderr, /regular, unlinked, non-symlink files/);
    assert.equal(await readFile(manifest, "utf8"), original);
    assert.equal(await readFile(linkedCatalog, "utf8"), original);
    await assert.rejects(readFile(resolve(sandbox, "tools/linked-probe.js")), { code: "ENOENT" });
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("a dry run touches nothing", async () => {
  const before = await readFile(resolve(projectRoot, "tools/tools.json"), "utf8");
  const { stdout } = await run("node", [scaffoldPath, "--id", "dry-probe", "--label", "Dry Probe", "--dry-run"], { timeout: 30000 });
  assert.match(stdout, /Would create/);
  assert.equal(await readFile(resolve(projectRoot, "tools/tools.json"), "utf8"), before);
});

test("the generated tool is complete, registered and honours the API contracts", async () => {
  const sandbox = await mkdtemp(resolve(tmpdir(), "webmars-scaffold-"));
  try {
    await generateInSandbox(sandbox, "sample-widget", "Sample Widget");
    const source = await readFile(resolve(sandbox, "tools/sample-widget.js"), "utf8");

    // It must be a working tool, not a stub.
    assert.match(source, /host\.register\(\{/);
    assert.match(source, /id: "sample-widget"/);
    assert.match(source, /label: "Sample Widget"/);
    assert.match(source, /createToolWindowShell\("sample-widget"/);
    assert.match(source, /onSnapshot\(snapshot, delivery = \{\}\)/);

    // And it must obey the contracts the documentation states.
    assert.match(source, /isConnected: \(\) => true/, "a tool with no connect control must stay subscribed");
    assert.match(source, /document\.getElementById\(STYLE_ID\)/, "styles must be injected once");
    assert.match(source, /var\(--surface\)/, "colours must come from theme tokens");
    assert.doesNotMatch(source, /#[0-9a-fA-F]{6}/, "no literal colours");
    assert.match(source, /\.desktop-stacked \.sample-widget-toolbar/, "mobile rules must be scoped");
    assert.match(source, /subscribeLanguageChange\(/, "it must re-render on a language change");
    assert.match(source, /delivery\.batched === true && delivery\.isLast !== true/, "batches must render once");
    assert.match(source, /root\.MarsSampleWidgetCore = coreApi;/, "the pure core must be exported for testing");

    // The generated test file must exist and reference the generated tool.
    const testFile = await readFile(resolve(sandbox, "tests/tool-sample-widget.test.mjs"), "utf8");
    assert.match(testFile, /MarsSampleWidgetCore/);
    assert.match(testFile, /filename: "tools\/sample-widget\.js"/, "vm scripts must be named for coverage");

    // Both catalogs must have been updated.
    const manifest = JSON.parse((await readFile(resolve(sandbox, "tools/tools.json"), "utf8")).replace(/^﻿/, ""));
    assert.deepEqual(
      manifest.tools.find((tool) => tool.id === "sample-widget"),
      { label: "Sample Widget", script: "./tools/sample-widget.js", id: "sample-widget" }
    );
    const manager = await readFile(resolve(sandbox, "assets/js/app-modules/12-ui-tool-manager.js"), "utf8");
    assert.match(manager, /\{ id: "sample-widget", label: "Sample Widget", script: "\.\/tools\/sample-widget\.js" \},/);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("the generated core runs and behaves without a DOM", async () => {
  const sandbox = await mkdtemp(resolve(tmpdir(), "webmars-scaffold-"));
  try {
    await generateInSandbox(sandbox, "probe-widget", "Probe Widget");
    const source = await readFile(resolve(sandbox, "tools/probe-widget.js"), "utf8");
    const context = vm.createContext({});
    // No `document`, no `MarsWebTools`: the tool must load anyway and expose
    // its core, which is what makes it testable in Node.
    vm.runInContext(source, context, { filename: "tools/probe-widget.js" });
    const core = context.MarsProbeWidgetCore;
    assert.ok(core, "the generated tool must expose its core with no DOM present");

    const summary = core.summarize({ assembled: true, steps: 4, pcHex: "0x00400008", textRows: [{}, {}] });
    assert.equal(summary.instructions, 2);
    assert.equal(summary.steps, 4);
    assert.equal(core.summarize(null).assembled, false);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("labels with quotes remain valid data in the tool and both catalogs", async () => {
  const label = 'Quoted "Widget" <safe> & sound';
  const sandbox = await mkdtemp(resolve(tmpdir(), "webmars-scaffold-"));
  try {
    await generateInSandbox(sandbox, "quoted-widget", label);
    const source = await readFile(resolve(sandbox, "tools/quoted-widget.js"), "utf8");
    assert.doesNotThrow(() => new vm.Script(source));

    const manifest = JSON.parse(await readFile(resolve(sandbox, "tools/tools.json"), "utf8"));
    assert.equal(manifest.tools.find((tool) => tool.id === "quoted-widget")?.label, label);

    const manager = await readFile(resolve(sandbox, "assets/js/app-modules/12-ui-tool-manager.js"), "utf8");
    assert.ok(
      manager.includes(`{ id: "quoted-widget", label: ${JSON.stringify(label)}, script: "./tools/quoted-widget.js" },`),
      "the fallback catalog must contain an escaped JavaScript string literal"
    );
    assert.match(source, new RegExp(`label: ${JSON.stringify(label).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("the generator is documented where a contributor will look for it", async () => {
  const toolApi = await readFile(resolve(projectRoot, "docs/tool-api.md"), "utf8");
  assert.ok(toolApi.includes("scripts/new-tool.mjs"), "docs/tool-api.md must point at the generator");
});
