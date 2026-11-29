import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

import { loadExampleCatalog, loadScripts, projectRoot } from "./helpers/engines.mjs";
import { createWorkspace } from "./helpers/projects.mjs";
import { stampReleaseFiles, writeReleaseFiles } from "../scripts/package-release.mjs";
import { createStaticServer, isStableAppRoute, server } from "../scripts/serve.mjs";

test("the source checkout serves fresh entry pages without claiming a packaged build", async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options) => fetch(base + path, options);
  try {
    for (const path of ["/", "/e/lesson01-registers", "/p/first-lab@3", "/manual/", "/webmars-config.js"]) {
      const response = await request(path, { method: "HEAD" });
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("cache-control"), "no-store", path);
      assert.equal(response.headers.get("etag"), null, path);
      const fresh = await request(path, { method: "HEAD", headers: { "If-None-Match": 'W/"5e0be100-2bb8"' } });
      assert.equal(fresh.status, 200, path);
    }

    const asset = "/assets/js/app.bundle.js";
    for (const query of ["", "?b=invalid"]) {
      const response = await request(asset + query, { method: "HEAD" });
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    const entry = await request("/");
    const html = await entry.text();
    const builds = [...html.matchAll(/(?:\?|&amp;)b=(\d{6}\.\d{2}\.\d{4})"/g)].map((match) => match[1]);
    assert.equal(builds.length, 6);
    assert.equal(new Set(builds).size, 1);
    assert.match(html, /<meta name="webmars-build-id" content="">/);
    const manifest = await request("/build.json", { method: "HEAD" });
    assert.equal(manifest.status, 404);
    assert.equal(manifest.headers.get("cache-control"), "no-store");
    const versioned = await request(`${asset}?b=${builds[0]}`, { method: "HEAD" });
    assert.equal(versioned.headers.get("cache-control"), "no-store");
    const missing = await request(`/tools/nonexistent.js?b=${builds[0]}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("cache-control"), "no-store");
    await missing.text();
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("startup packages share their build URL across HTTP compression variants", async (t) => {
  const root = await mkdtemp(resolve(tmpdir(), "webmars-encoding-test-"));
  const id = "a".repeat(64);
  const path = "/assets/js/app-modules/startup-ui.pt.js";
  const content = "window.startupTest = 'Olá';";
  const target = resolve(root, path.slice(1));
  await mkdir(resolve(root, "assets/js/app-modules"), { recursive: true });
  await Promise.all([
    writeFile(resolve(root, "build.json"), JSON.stringify({ id })),
    writeFile(target, content),
    writeFile(target + ".br", brotliCompressSync(content)),
    writeFile(target + ".gz", gzipSync(content))
  ]);
  const instance = createStaticServer(root);
  instance.listen(0, "127.0.0.1");
  await once(instance, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => instance.close(error => error ? reject(error) : resolve()));
    await rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${instance.address().port}`;
  for (const [accept, encoding] of [
    ["gzip, br", "br"],
    ["br;q=0, gzip", "gzip"],
    ["br;q=0.5, gzip;q=0.9, identity;q=0.2", "gzip"],
    ["br;q=0.5, gzip;q=0.9", null],
    ["identity", null]
  ]) {
    const response = await fetch(`${base}${path}?b=${id}`, { headers: { "Accept-Encoding": accept } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-encoding"), encoding);
    assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.equal(response.headers.get("vary"), "Accept-Encoding");
    assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(await response.text(), content);
  }
  for (const suffix of [".br", ".gz"]) {
    const direct = await fetch(`${base}${path}${suffix}?b=${id}`, { method: "HEAD" });
    assert.equal(direct.status, 404);
  }
  const denied = await fetch(`${base}${path}?b=${id}`, {
    method: "HEAD", headers: { "Accept-Encoding": "br;q=0, gzip;q=0, identity;q=0" }
  });
  assert.equal(denied.status, 406);
  assert.equal(denied.headers.get("cache-control"), "no-store");
});

test("packaged deployments receive distinct identities and never serve current bytes under a stale identity", async (t) => {
  const directory = await mkdtemp(resolve(tmpdir(), "webmars-deployment-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const shell = await readFile(resolve(projectRoot, "index.html"));
  const manual = await readFile(resolve(projectRoot, "manual/index.html"));
  const version = await readFile(resolve(projectRoot, "assets/js/app-version.js"));
  const fixedDate = new Date("2020-01-01T00:00:00Z");
  async function createRelease(name, module) {
    const root = resolve(directory, name);
    const files = new Map([
      ["index.html", shell],
      ["manual/index.html", manual],
      ["assets/js/app-version.js", version],
      ["assets/js/app.bundle.js", Buffer.from(module)],
      ["webmars-config.js", Buffer.from(module)]
    ]);
    const build = stampReleaseFiles(files);
    await writeReleaseFiles(files, root);
    for (const file of ["index.html", "build.json"]) {
      await utimes(resolve(root, file), fixedDate, fixedDate);
    }
    return { root, ...build };
  }

  const first = await createRelease("first", "window.generation = 'A';");
  const identical = await createRelease("identical", "window.generation = 'A';");
  const second = await createRelease("second", "window.generation = 'B';");
  assert.equal(first.id, identical.id);
  assert.equal(first.build, second.build);
  assert.notEqual(first.id, second.id);
  assert.match(second.id, /^[a-f0-9]{64}$/);

  const instance = createStaticServer(second.root);
  instance.listen(0, "127.0.0.1");
  await once(instance, "listening");
  t.after(() => new Promise((resolve, reject) => instance.close((error) => error ? reject(error) : resolve())));
  const request = (path, headers) => fetch(`http://127.0.0.1:${instance.address().port}${path}`, { headers });
  const oldValidators = { "If-None-Match": 'W/"5e0be100-2bb8"', "If-Modified-Since": fixedDate.toUTCString() };
  const manifest = await request("/build.json", oldValidators);
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get("cache-control"), "no-store");
  assert.deepEqual(await manifest.json(), { id: second.id, build: second.build });
  const packagedManual = await (await request("/manual/")).text();
  assert.ok(packagedManual.includes('<meta name="webmars-surface" content="manual">'));
  assert.ok(packagedManual.includes(`../assets/js/usage-metrics.js?b=${second.id}`));
  assert.ok(packagedManual.includes(`../webmars-config.js?b=${second.id}`));
  const entry = await request(`/e/lesson01-registers?__webmars_update=${second.id}`, oldValidators);
  assert.equal(entry.status, 200);
  assert.equal(entry.headers.get("cache-control"), "no-store");
  const html = await entry.text();
  assert.ok(html.includes(`<meta name="webmars-build-id" content="${second.id}">`));
  assert.deepEqual([...html.matchAll(/(?:\?|&amp;)b=([a-f0-9]{64})"/g)].map((match) => match[1]), Array(6).fill(second.id));

  const old = await request(`/assets/js/app.bundle.js?b=${first.id}`);
  assert.equal(old.status, 404);
  assert.equal(old.headers.get("cache-control"), "no-store");
  await old.text();
  const current = await request(`/assets/js/app.bundle.js?b=${second.id}`);
  assert.equal(current.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(await current.text(), "window.generation = 'B';");
  const config = await request(`/webmars-config.js?b=${second.id}`);
  assert.equal(config.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(await config.text(), "window.generation = 'B';");
});

async function loadPublicLibraryModule(fetchResponse) {
  const responseSource = await readFile(
    resolve(projectRoot, "assets", "js", "app-modules", "19-http-response.js"),
    "utf8"
  );
  const source = await readFile(
    resolve(projectRoot, "assets", "js", "app-modules", "19-public-library.js"),
    "utf8"
  );
  const window = {
    location: {
      origin: "https://university.example",
      pathname: "/lab/",
      search: "",
      hash: ""
    },
    WebMarsModules: {},
    WebMarsConfig: {
      instanceName: "University Lab",
      appBasePath: "/lab/",
      publicBaseUrl: "https://university.example/lab/",
      backMarsApiBase: "https://university.example/backmars/api"
    }
  };
  vm.runInNewContext(responseSource + "\n" + source, { window, URL, URLSearchParams, TextDecoder, fetch: fetchResponse });
  return window.WebMarsModules.publicLibrary;
}

async function loadDeploymentConfig(hostname, origin) {
  const source = await readFile(resolve(projectRoot, "webmars-config.js"), "utf8");
  const window = { location: { hostname, origin, protocol: new URL(origin).protocol } };
  vm.runInNewContext(source, { window });
  return plain(window.WebMarsConfig);
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test("stable example and publication routes parse under a deployment base path", async () => {
  const library = await loadPublicLibraryModule();
  assert.deepEqual(
    plain(library.parseLaunchRoute({ pathname: "/lab/e/lesson01-registers", search: "", hash: "" })),
    { kind: "example", id: "lesson01-registers" }
  );
  assert.deepEqual(
    plain(library.parseLaunchRoute({ pathname: "/lab/p/first-lab@3", search: "", hash: "" })),
    { kind: "publication", slug: "first-lab", revision: 3 }
  );
  assert.deepEqual(
    plain(library.parseLaunchRoute({ pathname: "/lab/e/lesson01-registers/", search: "", hash: "" })),
    { kind: "example", id: "lesson01-registers" }
  );
  assert.deepEqual(
    plain(library.parseLaunchRoute({ pathname: "/lab/p/first-lab@3/", search: "", hash: "" })),
    { kind: "publication", slug: "first-lab", revision: 3 }
  );
  assert.deepEqual(
    plain(library.parseLaunchRoute({ pathname: "/lab/", search: "", hash: "#/p/first-lab@2" })),
    { kind: "publication", slug: "first-lab", revision: 2 }
  );
  assert.equal(
    library.parseLaunchRoute({ pathname: "/other/e/lesson01-registers", search: "", hash: "" }),
    null
  );
});

test("local BackMars keeps the browser hostname so session cookies remain same-site", async () => {
  const byName = await loadDeploymentConfig("localhost", "http://localhost:8080");
  const byAddress = await loadDeploymentConfig("127.0.0.1", "http://127.0.0.1:8080");

  assert.equal(byName.backMarsApiBase, "http://localhost:5000/api");
  assert.equal(byAddress.backMarsApiBase, "http://127.0.0.1:5000/api");
});

test("pinned links keep the documented @N delimiter and reject invalid tokens", async () => {
  const library = await loadPublicLibraryModule();
  assert.equal(
    library.buildExampleUrl("lesson01-registers"),
    "https://university.example/lab/e/lesson01-registers"
  );
  assert.equal(
    library.buildPublicationUrl("first-lab", 3),
    "https://university.example/lab/p/first-lab@3"
  );
  assert.equal(library.buildPublicationUrl("first-lab"), "https://university.example/lab/p/first-lab");
  assert.equal(library.publicationApiPath("first-lab"), "/publications/first-lab");
  assert.equal(library.buildPublicationUrl("../private", 1), "");
  assert.equal(library.publicationApiPath("first-lab", 3), "/publications/first-lab/revisions/3");
  assert.equal(library.buildPublicationUrl("first-lab", 0), "");
  assert.equal(library.publicationApiPath("first-lab", 0), "");
});

test("public browse pagination trusts an explicit hasMore result", async () => {
  const library = await loadPublicLibraryModule();
  const fullPage = { publications: Array.from({ length: 50 }, (_, index) => ({ slug: `item-${index}` })) };

  assert.equal(library.hasNextPublicationPage({ ...fullPage, hasMore: false }, 50), false);
  assert.equal(library.hasNextPublicationPage({ ...fullPage, hasMore: true }, 50), true);
  assert.equal(library.hasNextPublicationPage(fullPage, 50), true, "old BackMars remains navigable");
  assert.equal(library.hasNextPublicationPage({ publications: fullPage.publications.slice(0, 49) }, 50), false);
});

test("retired stable example IDs resolve through redirects without loops", async () => {
  const library = await loadPublicLibraryModule();
  const registry = {
    entries: [
      { id: "old-lab", status: "retired", redirectTo: "middle-lab" },
      { id: "middle-lab", status: "retired", redirectTo: "current-lab" },
      { id: "current-lab", status: "active" },
      { id: "gone-lab", status: "retired" },
      { id: "loop-a", status: "retired", redirectTo: "loop-b" },
      { id: "loop-b", status: "retired", redirectTo: "loop-a" }
    ]
  };

  assert.deepEqual(
    plain(library.resolveExampleRegistryId("OLD-LAB", registry)),
    { status: "active", id: "current-lab", redirected: true }
  );
  assert.deepEqual(plain(library.resolveExampleRegistryId("current-lab", registry)), {
    status: "active", id: "current-lab", redirected: false
  });
  assert.deepEqual(plain(library.resolveExampleRegistryId("gone-lab", registry)), {
    status: "retired", id: "gone-lab"
  });
  assert.deepEqual(plain(library.resolveExampleRegistryId("loop-a", registry)), {
    status: "retired", id: "loop-a"
  });
  assert.deepEqual(plain(library.resolveExampleRegistryId("unknown-lab", registry)), {
    status: "unknown", id: "unknown-lab"
  });
});

test("the runtime does not reopen tombstoned examples left in an old manifest", async () => {
  const registry = [{ id: "gone", status: "retired" }, { id: "renamed", status: "retired", redirectTo: "live" },
    { id: "live", status: "active" }];
  const catalog = await loadExampleCatalog({
    async loadStartupTextResource(path) {
      if (path.endsWith("stable-ids.json")) return JSON.stringify(registry);
      return JSON.stringify(["gone", "live", "unregistered"]);
    }
  });
  await catalog.ready;
  assert.equal(catalog.findById("gone"), null);
  assert.equal(catalog.findById("unregistered"), null);
  assert.equal(catalog.findById("renamed").id, "live");
});

test("the development server falls back only for valid stable application routes", () => {
  assert.equal(isStableAppRoute("/e/lesson01-registers"), true);
  assert.equal(isStableAppRoute("/p/first-lab@3"), true);
  assert.equal(isStableAppRoute("/p/first-lab%403"), true);
  assert.equal(isStableAppRoute("/assets/missing.js"), false);
  assert.equal(isStableAppRoute("/p/../secret"), false);
  assert.equal(isStableAppRoute("/anything/else"), false);
});

test("built-in example IDs are pinned by a permanent registry", async () => {
  const manifest = JSON.parse(await readFile(resolve(projectRoot, "examples", "examples.json"), "utf8"));
  const registry = JSON.parse(await readFile(resolve(projectRoot, "examples", "stable-ids.json"), "utf8"));
  const ids = registry.entries.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, "stable IDs must never be duplicated or reused");
  assert.match(registry.policy, /never removed or reused/i);

  const active = new Map(
    registry.entries
      .filter((entry) => entry.status === "active")
      .map((entry) => [entry.id, entry.path])
  );
  assert.deepEqual(
    [...active.entries()].sort(),
    manifest.examples.map((entry) => [entry.id, entry.path]).sort(),
    "removing or renaming an active stable ID requires retaining a tombstone or redirect"
  );
  for (const entry of registry.entries) {
    assert.ok(["active", "retired"].includes(entry.status));
    if (entry.status === "retired" && entry.redirectTo) {
      assert.ok(ids.includes(entry.redirectTo), `unknown redirect target ${entry.redirectTo}`);
    }
  }
});

async function loadPublicProjects({ fetchResponse, maxProjectBytes = 1024 * 1024, classifyProjectFileContent } = {}) {
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-public-projects.js"], { URL });
  return WebMarsModules.createPublicProjects({
    publicLibrary: await loadPublicLibraryModule(fetchResponse), workspace: createWorkspace(),
    resolveUniqueProjectName: name => `${name}-copy`, translateText: text => text,
    classifyProjectFileContent: classifyProjectFileContent || ((path, text) => ({ ok: /\.(?:s|h|txt)$/i.test(path) && !text.includes("\0") })),
    textEncoder: new TextEncoder(), maxProjectBytes, getLanguage: () => "pt", getVersion: () => "0.8.0"
  });
}

test("public project interchange keeps only file paths, current sources and the active file", async () => {
  const projects = await loadPublicProjects();
  const project = {
    name: "lesson", description: "Two files", activeFileId: "notes", settings: { theme: "dark" }, layout: { x: 8 },
    files: [
      { id: "asm", path: "src/main.s", source: "nop", savedSource: "previous" },
      { id: "notes", path: "notes.txt", source: "Olá" }
    ]
  };
  const record = projects.serialize(project);
  assert.deepEqual(plain(record), {
    kind: "webmars-public-project", version: 1, name: "lesson", description: "Two files",
    files: [{ path: "src/main.s", source: "nop" }, { path: "notes.txt", source: "Olá" }], activeFilePath: "notes.txt"
  });
  const copy = projects.createLocalCopy({ slug: "first-lab", project: { ...record, activeFilePath: "NOTES.TXT" } });
  assert.equal(copy.rootPath, "first-lab-copy.p");
  assert.equal(copy.files[1].id, copy.activeFileId);
  assert.equal(copy.files[1].savedSource, "Olá");
  assert.deepEqual(plain(copy.settings), {});
  assert.equal(copy.layout, null);
  assert.deepEqual(plain(projects.serialize(copy)), { ...plain(record), name: "first-lab-copy" });
  const fallback = projects.createLocalCopy({ project: { ...record, activeFilePath: "missing.s" } });
  assert.equal(fallback.activeFileId, fallback.files[0].id);
  const legacy = projects.serialize({ files: [{ path: "././src/legacy.s", source: "nop" }] });
  assert.equal(legacy.activeFilePath, "src/legacy.s");
});

test("incoming public projects enforce version, path, content and byte limits before opening a workspace", async () => {
  const projects = await loadPublicProjects({ maxProjectBytes: 512 * 1024 });
  const file = { path: "src/main.s", source: "nop" };
  const incoming = (files, changes = {}) => projects.createLocalCopy({
    slug: "lab", project: { kind: "webmars-public-project", version: 1, files, ...changes }
  });
  assert.throws(() => incoming([file], { version: 2 }), /supported public project/);
  assert.throws(() => incoming([file], { kind: "webmars-project" }), /supported public project/);
  assert.throws(() => incoming([]), /invalid number/);
  assert.throws(() => incoming(Array(129).fill(file)), /invalid number/);
  assert.throws(() => incoming([null]), /invalid file/);
  for (const path of ["/main.s", "../main.s", "src//main.s", "C:\\main.s", "src/main.bin", "a/".repeat(8) + "x.s", "x".repeat(256) + ".s"]) {
    assert.throws(() => incoming([{ path, source: "" }]), /unsafe or unsupported/, path);
  }
  assert.throws(() => incoming([file, { ...file, path: "SRC\\MAIN.S" }]), /unsafe or unsupported/);
  assert.throws(() => incoming([{ ...file, source: "a\0b" }]), /unsafe or unsupported/);
  const fits = "é".repeat(256 * 1024);
  assert.equal(incoming([{ ...file, source: fits }]).files[0].source.length, fits.length);
  assert.throws(() => incoming([{ ...file, source: fits + "é" }]), /file is too large/);
  assert.throws(() => incoming([{ ...file, source: fits }, { path: "another.s", source: " " }]), /local project limit/);
});

test("incoming public projects reject file and total byte limits before classification", async () => {
  let classifications = 0;
  const projects = await loadPublicProjects({
    maxProjectBytes: 8,
    classifyProjectFileContent() { classifications += 1; return { ok: true }; }
  });
  const file = (path, source) => ({ path, source });
  const incoming = files => projects.createLocalCopy({
    project: { kind: "webmars-public-project", version: 1, files }
  });

  assert.throws(() => incoming([file("large.s", "x".repeat(512 * 1024 + 1))]), /file is too large/);
  assert.equal(classifications, 0);
  assert.throws(() => incoming([file("one.s", "123456"), file("two.s", "789")]), /local project limit/);
  assert.equal(classifications, 1);
});

test("publishing applies the same file count, path and UTF-8 limits as opening", async () => {
  const limit = 512 * 1024;
  const projects = await loadPublicProjects({ maxProjectBytes: limit });
  const serialize = files => projects.serialize({ name: "round-trip", files });
  const file = { path: "src/main.s", source: "nop" };
  const numbered = count => Array.from({ length: count }, (_, index) => ({ ...file, path: "src/file-" + index + ".s" }));
  const maxFiles = serialize(numbered(128));
  assert.equal(projects.createLocalCopy({ project: maxFiles }).files.length, 128);
  assert.throws(() => serialize(numbered(129)), /invalid number/);
  assert.throws(() => serialize([file, { ...file, path: "src/Main.s" }]), /unsafe or unsupported/);
  const fits = "é".repeat(limit / 2);
  const maxBytes = serialize([{ ...file, source: fits }]);
  assert.equal(projects.createLocalCopy({ project: maxBytes }).files[0].source, fits);
  assert.throws(() => serialize([{ ...file, source: fits + "!" }]), /file is too large/);
  assert.throws(() => serialize([{ ...file, source: fits }, { path: "notes.txt", source: "!" }]), /local project limit/);
});

test("pasted public links respect installation origins, base paths, aliases and pinned revisions", async () => {
  const projects = await loadPublicProjects();
  const route = { kind: "publication", slug: "first-lab", revision: 7 };
  for (const value of ["first-lab@7", "/p/first-lab@7", "#/p/first-lab@7", "https://university.example/lab/p/first-lab%407",
    "https://university.example/lab/?publication=first-lab&revision=7"]) {
    assert.deepEqual(plain(projects.parseLink(value)), route);
  }
  assert.deepEqual(plain(projects.parseLink("https://another.example/p/first-lab@7")), { kind: "foreign" });
  for (const invalid of ["", "first-lab@0", "https://university.example/p/first-lab", "https://university.example/lab/e/example"]) {
    assert.equal(projects.parseLink(invalid), null);
  }
});

test("publication requests preserve anonymous reads and authenticated metadata, revision and archive writes", async () => {
  const requests = [];
  const projects = await loadPublicProjects({ fetchResponse: async (url, options) => {
    requests.push([new URL(url).pathname, options.method, options.credentials, options.body && JSON.parse(options.body)]);
    return Response.json({ publication: { slug: "first-lab", revision: 7 } });
  } });
  const project = projects.serialize({ files: [{ path: "main.s", source: "nop" }] });
  const values = { slug: " FIRST-LAB ", title: " Lab ", description: " Notes ", tags: "mips, , student", unlisted: true,
    instructions: " Steps ", status: "unlisted" };
  await assert.rejects(projects.load("bad/slug"), /Invalid public project link/);
  assert.equal((await projects.load("first-lab")).slug, "first-lab");
  assert.equal((await projects.load("first-lab", 3)).revision, 7);
  const publication = await projects.publish(values, project);
  await projects.update({ ...publication, language: "es" }, values);
  assert.equal(await projects.addRevision(publication.slug, project), 7);
  await projects.archive(publication.slug);
  const path = "/backmars/api/publications";
  const metadata = { slug: "first-lab", title: "Lab", description: "Notes", tags: ["mips", "student"],
    status: "unlisted", difficulty: "beginner", kind: "example", license: "unspecified" };
  assert.deepEqual(requests, [
    [path + "/first-lab", "GET", "omit", undefined],
    [path + "/first-lab/revisions/3", "GET", "omit", undefined],
    [path, "POST", "include", { ...metadata, instructions: "", language: "pt", project: plain(project), webmarsVersion: "0.8.0" }],
    [path + "/first-lab", "PUT", "include", { ...metadata, instructions: "Steps", language: "es" }],
    [path + "/first-lab/revisions", "POST", "include", { project: plain(project), webmarsVersion: "0.8.0" }],
    [path + "/first-lab", "DELETE", "include", undefined]
  ]);
});

test("owners can edit visibility, restore archives and preserve pinned access", async () => {
  const manager = await readFile(resolve(projectRoot, "assets", "js", "app-modules", "21-project-manager.js"), "utf8");
  const runtime = await readFile(
    resolve(projectRoot, "assets", "js", "app-modules", "20-app-runtime.js"),
    "utf8"
  );
  assert.match(runtime, /async function editOwnPublication\(publication, isCurrentSession\)/);
  assert.match(runtime, /value: "published"[\s\S]*value: "unlisted"/);
  assert.match(runtime, /publication\.status === "archived" \? publication\.latestRevision : null/);
  assert.match(runtime, /Restore this publication before adding a revision/);
  assert.match(manager, /owned \? "\/publications\/mine" : "\/publications"/);
  assert.match(manager, /hasMore: Boolean\(payload\?\.hasMore\)/);
  assert.match(manager, /id: "copy-latest"/);
  assert.match(manager, /id: "copy-pinned"/);
  assert.match(manager, /id: "revision"/);
  assert.match(manager, /id: "archive"/);
});
