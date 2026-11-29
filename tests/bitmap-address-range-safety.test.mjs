import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { projectRoot } from "./helpers/engines.mjs";

function extractAddressCheck(source) {
  const start = source.indexOf("function isAddressVisible(address)");
  assert.notEqual(start, -1, "Bitmap tool must retain its address visibility check");
  const openingBrace = source.indexOf("{", start);
  let depth = 0;
  for (let index = openingBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Bitmap address visibility check is unterminated");
}

test("Bitmap tools recognize visible addresses across the 32-bit wrap boundary", async () => {
  for (const file of ["bitmap-display.js", "bitmap-terminal-tool.js"]) {
    const source = await readFile(resolve(projectRoot, "tools", file), "utf8");
    assert.doesNotMatch(source, /writeAddress\s*>=\s*range\.start\s*&&\s*writeAddress\s*<\s*range\.endExclusive/,
      `${file}: snapshot updates must not use a non-wrapping range check`);
    if (file === "bitmap-terminal-tool.js") {
      assert.match(source, /writeAddress != null && isAddressVisible\(writeAddress\)/,
        "snapshot updates must reuse the wrap-aware address check");
    }
    const method = extractAddressCheck(source);
    const context = vm.createContext({
      Number,
      getVisibleAddressRange: () => ({ start: 0xffff_fffc, pixelCount: 3 }),
      getRange: () => ({ start: 0xffff_fffc, pixels: 3 })
    });
    const isVisible = vm.runInContext(`(${method})`, context);
    assert.equal(isVisible(0xffff_fffc), true, `${file}: first word`);
    assert.equal(isVisible(0), true, `${file}: first wrapped word`);
    assert.equal(isVisible(4), true, `${file}: last word before end`);
    assert.equal(isVisible(8), false, `${file}: exact end is outside`);
    assert.equal(isVisible(0xffff_fff8), false, `${file}: preceding address is outside`);
  }
});
