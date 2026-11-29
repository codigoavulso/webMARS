import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("window session normalization bounds entry count and drops unrelated payload fields", async () => {
  const context = await loadScripts(["assets/js/app-modules/19-project-workspace.js"]);
  const workspace = context.WebMarsModules.projectWorkspace.createProjectWorkspace({
    normalizeFilename: value => value,
    initialSource: "nop",
    getCrypto: () => ({ randomUUID: () => "fixture" })
  });
  const windows = [
    { id: "x".repeat(257), kind: "tool", toolId: "invalid-id" },
    ...Array.from({ length: 700 }, (_unused, index) => ({
      id: `window-${index}`,
      kind: index === 0 ? "tool" : "native",
      toolId: index === 0 ? "stack-visualizer" : "",
      left: String(index),
      top: index * 2,
      hidden: index === 2,
      ignoredPayload: "x".repeat(1024)
    }))
  ];

  const normalized = workspace.normalizeWindowSessionData({
    version: 1,
    layoutMode: "desktop",
    ignoredPayload: "x".repeat(1024 * 1024),
    windows
  });

  assert.equal(normalized.windows.length, 512);
  assert.equal(normalized.windows[0].id, "window-0");
  assert.equal(normalized.windows[0].kind, "tool");
  assert.equal(normalized.windows[0].toolId, "stack-visualizer");
  assert.equal(normalized.windows[0].left, 0);
  assert.equal(normalized.windows[2].hidden, true);
  assert.equal(Object.hasOwn(normalized, "ignoredPayload"), false);
  assert.equal(Object.hasOwn(normalized.windows[0], "ignoredPayload"), false);
});
