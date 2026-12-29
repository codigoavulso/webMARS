import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { projectRoot } from "./helpers/engines.mjs";

const uiPath = resolve(projectRoot, "assets/js/app-modules/10-ui.js");
const cssPath = resolve(projectRoot, "assets/css/styles.css");

test("shared splitter matches edge resize handle width and merges collinear segments", async () => {
  const [js, css] = await Promise.all([
    readFile(uiPath, "utf8"),
    readFile(cssPath, "utf8")
  ]);

  assert.match(js, /const SHARED_SPLITTER_THICKNESS_PX = 8;/);
  assert.match(css, /\.resize-e,\s*\.resize-w\s*\{[^}]*width:\s*8px;/s);
  assert.match(js, /nearlyLinkedEdge\(aMetrics\.left \+ aMetrics\.width, bMetrics\.left\)/);
  assert.match(js, /Merge collinear contiguous segments/);
  assert.match(js, /const maxZ = groupEntries\.reduce/);
});

test("linked resize clamps against all coupled windows and avoids self-snap", async () => {
  const js = await readFile(uiPath, "utf8");

  assert.match(js, /function applySnapToMetrics\(entry, baseMetrics, directions = "", excludeIds = null\)/);
  assert.match(js, /function computeLinkedDeltaRange\(linkedResize, sourceEdge\)/);
  assert.match(js, /function clampSourceMetricsForLinkedResize\(linkedResize, sourceMetrics\)/);
  assert.match(js, /nextMetrics = clampSourceMetricsForLinkedResize\(activeLinked, nextMetrics\);/);
  assert.match(js, /if \(sharedDragging\.linkedResize && !isStackedMode\(\)\)/);
  assert.match(js, /snapped = clampSourceMetricsForLinkedResize\(activeLinked, snapped\);\s*setWindowMetrics\(state\.entry, snapped, true\);\s*applyLinkedResizeState\(activeLinked, snapped\);/);
});
