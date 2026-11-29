import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../tools/midi-sequence.js", import.meta.url));
const midi = await import("data:text/javascript;base64," + source.toString("base64"));

test("MIDI writer rejects time divisions that the reader cannot accept", () => {
  for (const division of [0, -1, 1.5, 65536, 0xe628, 0xe700]) {
    const song = { ...midi.emptyMidi(), division };
    assert.throws(() => midi.writeMidi(song), /Time division|Invalid SMPTE/);
    assert.throws(() => midi.createClock(song), /Time division|Invalid SMPTE/);
  }

  for (const division of [480, 0xe728]) {
    const song = { ...midi.emptyMidi(), division };
    const decoded = midi.readMidi(midi.writeMidi(song));
    assert.equal(decoded.division, division);
  }
});
