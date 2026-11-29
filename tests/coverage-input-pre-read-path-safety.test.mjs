import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("coverage input aborts before reading when its directory guard fails", async () => {
  const source = await readFile(new URL("../scripts/coverage-input.mjs", import.meta.url), "utf8");
  const start = source.indexOf("async function readBoundedFile(");
  const end = source.indexOf("\n}\n", start) + 2;
  assert.ok(start >= 0 && end > start, "bounded coverage reader is available for a focused guard test");

  let reads = 0;
  let closes = 0;
  const context = vm.createContext({
    Buffer,
    OPEN_FLAGS: 0,
    READ_CHUNK_BYTES: 16,
    async open() {
      return {
        async stat() { return { size: 1 }; },
        async read(buffer, offset, _length, position) {
          reads += 1;
          if (position > 0) return { bytesRead: 0 };
          buffer[offset] = 65;
          return { bytesRead: 1 };
        },
        async close() { closes += 1; }
      };
    },
    isRegularUnlinkedFile: () => true,
    sameIdentity: () => true
  });
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.readBoundedFile = readBoundedFile;`, context);

  await assert.rejects(
    context.readBoundedFile("coverage/raw/file.json", { size: 1 }, 16, async () => {
      throw new Error("unsafe directory chain");
    }),
    /unsafe directory chain/
  );
  assert.equal(reads, 0, "the open descriptor must not be read after the directory check fails");
  assert.equal(closes, 1, "the rejected read must close its file handle");
});
