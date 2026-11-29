import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("runtime-state import rejects oversized VFS collections before cloning", async () => {
  const engine = await createJavaScriptEngine();
  const snapshot = engine.exportRuntimeState();
  snapshot.virtualFileSystem = Array.from({ length: 8_193 }, (_unused, index) => [
    `file-${index}.dat`, []
  ]);
  const cloneVirtualFileSystemMap = engine.cloneVirtualFileSystemMap.bind(engine);
  let cloneCalls = 0;
  engine.cloneVirtualFileSystemMap = (...args) => {
    cloneCalls += 1;
    return cloneVirtualFileSystemMap(...args);
  };

  assert.equal(engine.importRuntimeState(snapshot), false);
  assert.equal(cloneCalls, 0);
});

test("runtime-state import rejects VFS byte overflow before cloning", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxUserStorageBytes: 8 } });
  const snapshot = engine.exportRuntimeState();
  snapshot.virtualFileSystem = [
    ["one.dat", [1, 2, 3, 4, 5]],
    ["two.dat", [6, 7, 8, 9, 10]]
  ];
  const cloneVirtualFileSystemMap = engine.cloneVirtualFileSystemMap.bind(engine);
  let cloneCalls = 0;
  engine.cloneVirtualFileSystemMap = (...args) => {
    cloneCalls += 1;
    return cloneVirtualFileSystemMap(...args);
  };

  assert.equal(engine.importRuntimeState(snapshot), false);
  assert.equal(cloneCalls, 0);
});
