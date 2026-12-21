import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

// Playwright runs under Node 24. Windows hosts already have Edge installed.
const baseURL = process.argv[2];
assert.match(baseURL, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
try {
  const page = await browser.newPage({ baseURL, reducedMotion: "no-preference" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== baseURL) errors.push("Unexpected external request");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Watch a bus" }).click();
  const bus = page.locator(".map-bus.active");
  await bus.waitFor();
  const position = await bus.evaluate((el) => {
    const { x, y } = el.getBoundingClientRect();
    return { x, y };
  });
  await page.waitForFunction(
    ({ x, y }) => {
      const current = document.querySelector(".map-bus.active")?.getBoundingClientRect();
      return current && Math.hypot(current.x - x, current.y - y) > 3;
    },
    position,
    { timeout: 10000 },
  );
  await page.goto("/admin");
  await page.getByRole("button", { name: "Try demo operator" }).click();
  await page.getByRole("button", { name: "Add vehicle" }).first().waitFor();
  await page.goto("/tracker");
  await page.getByRole("heading", { name: "Vehicle GPS sender" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(`Browser ${browser.version()}: movement, operator and sender views verified.`);
} finally {
  await browser.close();
}
