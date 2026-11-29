import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("bulk byte writes avoid per-byte address/value tuple allocations", async () => {
  const corePath = new URL("../assets/js/app-modules/00-core.js", import.meta.url);
  const source = await readFile(corePath, "utf8");
  const start = source.indexOf("  writeBytesAtomic(address, values) {");
  const end = source.indexOf("\n  writeAssemblyBytesAtomic(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const writer = source.slice(start, end);
  assert.doesNotMatch(writer, /new Array\(sourceValues\.length\)/);
  assert.match(writer, /ensureMemoryWriteCapacity\(byteValues, true, addr\)/);

  const engine = await createJavaScriptEngine();
  const address = 0x10010000;
  const bytes = Uint8Array.from({ length: 8192 }, (_unused, index) => (index * 17) & 0xff);
  engine.llReservationAddress = address + 4096;
  engine.writeBytesAtomic(address, bytes);
  assert.equal(engine.getByte(address), bytes[0]);
  assert.equal(engine.getByte(address + bytes.length - 1), bytes[bytes.length - 1]);
  assert.equal(engine.getByte(address + 4096), bytes[4096]);
  assert.equal(engine.llReservationAddress, null);
});
