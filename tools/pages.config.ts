import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "../e2e",
  testMatch: "pages.preview.ts",
  outputDir: `../.artifacts/pages/${new Date().toISOString().slice(0, 10)}`,
  reporter: "list",
  use: { browserName: "chromium", locale: "en-US" },
  webServer: {
    command: "bun tools/pages-preview.ts",
    cwd: process.cwd(),
    wait: { stdout: /Pages listening on (?<aayo_pages_port>\d+)/ },
  },
});
