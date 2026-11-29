import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("ordinary word stores skip bitmap-MMIO address-table construction", async () => {
  const source = await readFile(new URL("../assets/js/app-modules/00-core.js", import.meta.url), "utf8");
  const start = source.indexOf("  handleBitmapMmioCommandWrite(address, value) {");
  const end = source.indexOf("\n  applyUndoPairs(target, pairs) {", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const handler = source.slice(start, end);
  assert.match(handler, /const commandAddress = \(mmioBase \+ BITMAP_MMIO_PROTOCOL\.offsets\.command\) >>> 0;\s*if \(\(address >>> 0\) !== commandAddress\) return;\s*const addresses = getBitmapMmioAddresses/);

  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 0 } });
  assert.equal(engine.assemble(`
.data
buffer: .word 0
.text
main: nop
`).ok, true);
  const address = engine.program.labels.get("buffer");
  engine.writeWord(address, 0x12345678);
  assert.equal(engine.readWord(address) >>> 0, 0x12345678);

  const mmio = engine.getBitmapMmioAddresses();
  engine.bitmapMmioConfig = { protocolVersion: 1 };
  engine.handleBitmapMmioCommandWrite(mmio.command, 2);
  assert.equal(engine.getBitmapMmioConfig(), null);
});
