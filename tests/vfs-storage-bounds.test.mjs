import assert from "node:assert/strict";
import { startupStages } from "../assets/js/startup.mjs";
import test from "node:test";
import vm from "node:vm";
import { loadScripts } from "./helpers/engines.mjs";

const coreScripts = [...startupStages.engine.sources, "assets/js/i18n/en.js"];

async function engineWithStoredVfs(record, maxUserStorageBytes) {
  const values = new Map([["webmars-vfs-v1", record]]);
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  let parseCalls = 0;
  const observedJSON = {
    parse(value, ...args) {
      parseCalls += 1;
      return JSON.parse(value, ...args);
    },
    stringify: JSON.stringify
  };
  const context = await loadScripts(coreScripts, {
    console, localStorage, setTimeout, clearTimeout, JSON: observedJSON
  });
  context.__webMarsTestOptions = { settings: { maxUserStorageBytes } };
  const engine = vm.runInContext("createMarsEngine(__webMarsTestOptions)", context);
  return { engine, parseCalls };
}

test("VFS restore bounds storage JSON and aggregate decoded bytes", async () => {
  const oversizedRecord = `{"oversized":"${"00".repeat(524_297)}"}`;
  const oversized = await engineWithStoredVfs(oversizedRecord, 8);
  assert.equal(oversized.parseCalls, 0, "oversized local storage must be rejected before JSON.parse");
  assert.equal(oversized.engine.getVirtualFileBytes("oversized"), null);

  const overBudgetRecord = JSON.stringify({
    first: { hex: "0102030405" },
    second: { hex: "060708090a" }
  });
  const overBudget = await engineWithStoredVfs(overBudgetRecord, 8);
  assert.equal(overBudget.parseCalls, 1);
  assert.equal(overBudget.engine.getVirtualFileBytes("first"), null);
  assert.equal(overBudget.engine.getVirtualFileBytes("second"), null);
});
