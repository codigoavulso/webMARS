import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../assets/js/usage-metrics.js", import.meta.url), "utf8");
const start = source.indexOf("  function parseBounded(");
const end = source.indexOf("\n  function clone(", start);
assert.ok(start >= 0 && end > start, "bounded storage parser must remain testable in isolation");
let parseCalls = 0;
const context = vm.createContext({ JSON: { parse(value) { parseCalls += 1; return JSON.parse(value); } } });
vm.runInContext(`${source.slice(start, end)}\nglobalThis.parseBounded = parseBounded;`, context);

test("metrics storage parser rejects oversized records before JSON.parse", () => {
  assert.equal(context.parseBounded(" ".repeat(1025), 1024), null);
  assert.equal(parseCalls, 0, "oversized storage data must not be parsed");
  assert.deepEqual(JSON.parse(JSON.stringify(context.parseBounded('{"ok":true}', 16))), { ok: true });
  assert.equal(parseCalls, 1);
  assert.equal(context.parseBounded("{invalid", 16), null);
  assert.equal(parseCalls, 2);

  assert.match(source, /parseBounded\(read\(local, key\), MAX_OUTBOX_RECORD_CHARS\)/);
  assert.match(source, /parseBounded\(read\(tab, SESSION_KEY\), MAX_SESSION_RECORD_CHARS\)/);
  assert.match(source, /parseBounded\(read\(tab, JOURNAL_KEY\), MAX_JOURNAL_BYTES\)/);
});
