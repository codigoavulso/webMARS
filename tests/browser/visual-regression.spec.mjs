import { once } from "node:events";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "playwright/test";
import { createStaticServer } from "../../scripts/serve.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let server;
let origin;

test.beforeAll(async () => {
  server = createStaticServer(projectRoot);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (!server) return;
  await new Promise((done, reject) => server.close(error => error ? reject(error) : done()));
});

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(4_000);
  await page.addInitScript(() => {
    localStorage.setItem("mars45-web-about-visited-v1", "1");
    sessionStorage.setItem("webmars-newyear-2027-seen-session", "1");
  });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== "127.0.0.1" || url.port !== "5000") return route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "X-WebMARS-Context",
      "Access-Control-Allow-Methods": "GET, OPTIONS"
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/api/me") return route.fulfill({ headers, json: { authenticated: false } });
    return route.fulfill({ status: 404, headers, json: {} });
  });
  await page.goto(origin);
  await page.waitForFunction(() => window.__webMarsRuntimeReady && window.__marsWebAppBootstrapped);
});

test("desktop application shell matches its visual baseline", async ({ page }) => {
  await expect(page.locator("#app")).toHaveScreenshot("desktop-shell.png");
});

test.describe("mobile layout", () => {
  test.use({ viewport: { width: 320, height: 720 } });

  test("view mode fits the narrow viewport", async ({ page }) => {
    await page.locator('.mobile-mode-btn[data-mode="view"]').click();
    await expect(page.locator("#app")).toHaveScreenshot("mobile-view-shell.png");
  });
});
