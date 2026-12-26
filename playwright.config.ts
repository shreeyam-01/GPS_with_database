import { defineConfig } from "@playwright/test";

const port = Number(process.env.AAYO_TEST_PORT ?? 32921);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  outputDir: `.artifacts/e2e/${new Date().toISOString().slice(0, 10)}`,
  reporter: "list",
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  // Never record one-time device keys or a password field.
  use: {
    baseURL,
    trace: "off",
    video: "off",
    screenshot: "off",
    locale: "en-US",
    timezoneId: "Asia/Kathmandu",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "phone",
      use: {
        browserName: "chromium",
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
        viewport: { width: 390, height: 844 },
      },
    },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "./dist/aayo --demo",
    url: `${baseURL}/healthz`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    env: {
      DB_PATH: ":memory:",
      HOST: "127.0.0.1",
      PORT: String(port),
      APP_ORIGIN: baseURL,
      ADMIN_PASSWORD: "",
      SIM_FLEET: "600",
      SIM_PROFILE: "scheduled",
      SIM_GPS_PERCENT: "100",
      NETWORK_PATH: "",
      WEB_ROOT: "frontend/dist",
    },
  },
});
