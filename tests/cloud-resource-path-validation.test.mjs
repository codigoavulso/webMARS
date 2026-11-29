import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

test("cloud project and publication paths reject dot-segment route changes", async () => {
  const { WebMarsModules } = await loadScripts([
    "assets/js/app-modules/19-http-response.js",
    "assets/js/app-modules/19-public-library.js",
    "assets/js/app-modules/19-cloud-client.js"
  ], { URL, URLSearchParams, TextDecoder });

  const projectPath = WebMarsModules.cloudClient.cloudProjectPath;
  assert.equal(projectPath(42), "/projects/42");
  assert.equal(projectPath("id?view=all#fragment"), "/projects/id%3Fview%3Dall%23fragment");
  for (const id of [".", "..", "../me", "..\\me", "", " ", "bad\u007fid"]) {
    assert.throws(() => projectPath(id), { name: "TypeError" });
  }

  const publicationPath = WebMarsModules.publicLibrary.publicationApiPath;
  assert.equal(publicationPath("lesson-one", 3), "/publications/lesson-one/revisions/3");
  assert.equal(publicationPath(".."), "");
  assert.equal(publicationPath("lesson/../secret"), "");

  const sync = await readFile(new URL("../assets/js/app-modules/19-cloud-project-sync.js", import.meta.url), "utf8");
  const manager = await readFile(new URL("../assets/js/app-modules/21-project-manager.js", import.meta.url), "utf8");
  const runtime = await readFile(new URL("../assets/js/app-modules/20-app-runtime.js", import.meta.url), "utf8");
  const publicProjects = await readFile(new URL("../assets/js/app-modules/19-public-projects.js", import.meta.url), "utf8");
  assert.match(sync, /cloudRequestJson\(projectApiPath\(remote\.id\)/);
  assert.match(sync, /writeProject\(reviewed, projectApiPath\(existing\.id\)/);
  assert.match(manager, /requestJson\(cloudProjectApiPath\(/);
  assert.match(manager, /const path = publicationApiPath\(item\.path\)/);
  assert.match(runtime, /cloudProjectPath\(item\.source\?\.id/);
  assert.match(publicProjects, /const path = publicLibrary\.publicationApiPath\(slug\)/);
});
