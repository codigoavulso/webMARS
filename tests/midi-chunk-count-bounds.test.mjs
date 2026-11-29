import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../tools/midi-sequence.js", import.meta.url), "utf8");
const midi = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

test("MIDI import bounds ignored chunk scanning", () => {
  const ignoredChunks = 65_536;
  const bytes = Buffer.alloc(14 + ignoredChunks * 8);
  bytes.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224]);

  for (let index = 0; index < ignoredChunks; index += 1) {
    bytes.set([74, 85, 78, 75], 14 + index * 8); // Empty JUNK chunk.
  }

  assert.throws(() => midi.readMidi(bytes), /cannot exceed 65536 chunks/);
});
