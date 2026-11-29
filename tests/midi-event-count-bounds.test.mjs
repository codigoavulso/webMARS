import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sequenceSource = await readFile(new URL("../tools/midi-sequence.js", import.meta.url), "utf8");
const midi = await import(`data:text/javascript;base64,${Buffer.from(sequenceSource).toString("base64")}`);

test("MIDI event limits apply to exports and every DAW song mutation", () => {
  const event = { tick: 0, status: 0x90, data: [60, 100] };
  const atLimit = Array.from({ length: midi.MAX_EVENTS }, () => event);
  const overLimit = [...atLimit, event];

  assert.equal(midi.validateEventCount([{ events: atLimit }]), midi.MAX_EVENTS);
  assert.throws(() => midi.validateEventCount([{ events: overLimit }]), /cannot exceed 100,000 events/);
  assert.throws(() => midi.writeMidi({
    format: 0, division: 480, tracks: [{ endTick: 0, events: overLimit }]
  }), /cannot exceed 100,000 events/);

  const dawSource = readFile(new URL("../tools/tty-midi-daw.js", import.meta.url), "utf8");
  return dawSource.then((source) => {
    assert.match(source, /function newDocument\(key, title, song\)\s*\{\s*midi\.validateEventCount\(song\.tracks\);/);
    assert.match(source, /function changeSong\(song, trackIndex = doc\(\)\.track\)\s*\{\s*midi\.validateEventCount\(song\.tracks\);/);
  });
});
