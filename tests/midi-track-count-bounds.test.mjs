import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../tools/midi-sequence.js", import.meta.url));
const midi = await import("data:text/javascript;base64," + source.toString("base64"));

test("MIDI track counts are bounded before allocating tracks or exporting", () => {
  assert.equal(midi.MAX_TRACKS, 1_024);
  const maximum = {
    ...midi.emptyMidi(),
    tracks: Array.from({ length: midi.MAX_TRACKS }, () => ({ endTick: 0, events: [] }))
  };
  assert.equal(midi.readMidi(midi.writeMidi(maximum)).tracks.length, midi.MAX_TRACKS);
  const header = Uint8Array.from([
    77, 84, 104, 100, 0, 0, 0, 6,
    0, 1, 0x04, 0x01, 1, 0xe0
  ]);
  assert.throws(() => midi.readMidi(header), /cannot exceed 1024 tracks/);
  const oversized = { ...midi.emptyMidi(), tracks: Array.from({ length: midi.MAX_TRACKS + 1 }, () => ({ endTick: 0, events: [] })) };
  assert.throws(() => midi.writeMidi(oversized), /MIDI projects cannot exceed 1024 tracks/);
});
