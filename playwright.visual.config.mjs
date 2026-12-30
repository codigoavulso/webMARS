import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/visual-regression.spec.mjs",
  timeout: 9_000,
  expect: {
    timeout: 4_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.01,
      scale: "css"
    }
  },
  workers: 1,
  reporter: "line",
  use: {
    browserName: "chromium",
    headless: true,
    locale: "en-US",
    viewport: { width: 1360, height: 900 }
  }
});
