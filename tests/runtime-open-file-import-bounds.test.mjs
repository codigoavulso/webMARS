import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("runtime-state import bounds open-file count and copied data before cloning", async () => {
  const syscallSource = await readFile(new URL("../assets/js/app-modules/00-mips-syscalls.js", import.meta.url), "utf8");
  const maxFiles = Number(syscallSource.match(/const SYSCALL_MAX_FILES = (\d+);/)?.[1]);
  assert.ok(Number.isSafeInteger(maxFiles) && maxFiles > 0);

  const engine = await createJavaScriptEngine();
  const bufferLimit = engine.getSyscallBufferLimitBytes();
  assert.ok(Number.isSafeInteger(bufferLimit) && bufferLimit > 0);
  const snapshot = engine.exportRuntimeState();
  const initialOpenFileCount = engine.openFiles.size;

  snapshot.openFiles = Array.from({ length: maxFiles + 1 }, (_unused, fd) => [fd, {
    fd,
    name: `file-${fd}`,
    flag: 0,
    cursor: 0,
    data: []
  }]);
  assert.equal(engine.importRuntimeState(snapshot), false, "too many descriptors must be rejected");
  assert.equal(engine.openFiles.size, initialOpenFileCount, "rejected state must not change the live file table");

  snapshot.openFiles = [
    [3, { fd: 3, name: "oversized", flag: 0, cursor: 0, data: new Uint8Array(bufferLimit + 1) }]
  ];
  assert.equal(engine.importRuntimeState(snapshot), false, "oversized descriptor data must be rejected");
  assert.equal(engine.openFiles.size, initialOpenFileCount, "oversized data must not be cloned into the engine");
});
