import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../scripts/", import.meta.url));

export async function copyFixtureScripts(root) {
  const destination = join(root, "scripts");
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".mjs")) {
      await copyFile(join(source, entry.name), join(destination, entry.name));
    }
  }
}
