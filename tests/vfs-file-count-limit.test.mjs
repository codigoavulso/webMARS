import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("virtual file writes enforce the same entry cap as storage loading", async () => {
  const values = new Map();
  const localStorage = {
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); }
  };
  const engine = await createJavaScriptEngine({}, { localStorage });
  const maximumFiles = 8_192;
  const files = engine.virtualFileSystem;
  for (let index = 0; index < maximumFiles; index += 1) {
    files.set(`file-${index}.dat`, new Uint8Array(0));
  }

  assert.equal(engine.isVirtualFileSystemWithinStorageLimit(files), true);
  assert.equal(engine.persistVirtualFileSystemToStorage(files), true);
  const restored = await createJavaScriptEngine({}, { localStorage });
  assert.equal(restored.virtualFileSystem.size, maximumFiles);

  const restoredFiles = restored.virtualFileSystem;
  restoredFiles.set("overflow.dat", new Uint8Array(0));
  assert.equal(restored.isVirtualFileSystemWithinStorageLimit(restoredFiles), false);
  restoredFiles.delete("overflow.dat");
  assert.equal(restored.setVirtualFileBytes("overflow.dat", new Uint8Array(0)), false);
  assert.equal(restored.setVirtualFileBytes("file-0.dat", Uint8Array.of(1)), true);
  assert.equal(restored.virtualFileSystem.size, maximumFiles);
});
