import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { projectRoot } from "./engines.mjs";

const filename = "tools/pipeline-lab.js";
export const pipelineLabPath = resolve(projectRoot, filename);

export async function loadCore() {
  const source = await readFile(pipelineLabPath, "utf8");
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename });
  assert.ok(context.MarsPipelineLabCore, "Pipeline Lab exposes its deterministic core");
  return context.MarsPipelineLabCore;
}

// Assembled rows carry real addresses so branch targets resolve to indexes.
export function rows(statements, base = 0x00400000) {
  return statements.map((basic, index) => ({
    basic,
    index,
    address: base + index * 4,
    addressHex: `0x${(base + index * 4).toString(16).padStart(8, "0")}`
  }));
}

// Compare VM results in the test's realm.
export function plain(value) {
  return JSON.parse(JSON.stringify(value));
}
