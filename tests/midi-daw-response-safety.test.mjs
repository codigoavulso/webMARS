import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("MIDI DAW score loading bounds response bytes and aborts stalled fetches", async () => {
  const source = await readFile(new URL("../tools/tty-midi-daw.js", import.meta.url), "utf8");

  assert.match(source, /const MAX_PIANO_SOURCE_BYTES = 1024 \* 1024;/);
  assert.match(source, /const PIANO_SOURCE_TIMEOUT_MS = 15_000;/);
  assert.match(source, /fetch\(asset\("\.\.\/examples\/" \+ file\), \{\s*redirect: "error",\s*signal: controller\.signal\s*\}\)/);
  assert.match(source, /setTimeout\(\(\) => controller\.abort\(\), PIANO_SOURCE_TIMEOUT_MS\)/);
  assert.match(source, /readBoundedResponseText\(response, MAX_PIANO_SOURCE_BYTES\)/);
  assert.match(source, /controller\.abort\(\);/);
  assert.match(source, /clearTimeout\(timeout\)/);
  assert.doesNotMatch(source, /response\.text\(\)/, "score bodies must not be buffered without a limit");
});
