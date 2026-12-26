import { defineConfig } from "@playwright/test";

const port = Number(process.env.AAYO_PAGES_TEST_PORT ?? 32922);
const baseURL = `http://127.0.0.1:${port}/aayo/`;
export default defineConfig({
  testDir: "../e2e",
  testMatch: "pages.preview.ts",
  outputDir: `../.artifacts/pages/${new Date().toISOString().slice(0, 10)}`,
  reporter: "list",
  use: { baseURL, browserName: "chromium", locale: "en-US" },
  webServer: {
    command: `python3 -m http.server ${port} --bind 127.0.0.1 --directory dist/pages`,
    cwd: process.cwd(),
    url: baseURL,
    stderr: "ignore",
  },
});
