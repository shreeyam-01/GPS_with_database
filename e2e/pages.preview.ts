import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Playwright captures the port assigned by the OS when the preview starts.
test.use({
  baseURL: async ({}, use) => {
    await use(`http://127.0.0.1:${process.env.AAYO_PAGES_PORT}/aayo/`);
  },
});

for (const width of [390, 1280]) {
  test(`public rider preview works under /aayo/ at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 800 });
    const unexpected: string[] = [];
    context.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith("/aayo/") || path.includes("/api/") || request.method() !== "GET")
        unexpected.push(path);
    });
    await page.goto("./ne.html");
    await page.getByRole("link", { name: /^B21 ·/ }).click();
    await expect(page.getByRole("heading", { name: "धुलिखेल" })).toBeVisible();
    await page.goto("./");
    await expect(page.locator("li a")).toHaveCount(42);
    await page.locator('a[href$="line=B21"]').click();
    await expect(page.locator(".route-service")).toContainText("12 registered");
    await expect(page.locator(".map-bus").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    const notices = await page.request.get("./licenses.txt");
    expect(notices.ok()).toBe(true);
    expect(await notices.text()).toContain(readFileSync("LICENSE", "utf8"));
    // These are the two trips linked from the public README.
    await page.goto("./app.html#/plan?from=babar-mahal&to=new-baneshwor&direct=true");
    await expect(page.getByRole("heading", { name: "5 direct routes" })).toBeVisible();
    await page.getByRole("button", { name: "Where to board · B12 · Babar Mahal" }).click();
    const guide = page.getByRole("dialog");
    await expect(guide).toContainText("Towards Banepa Tindobato");
    await expect(guide).toContainText("Next: Buddhanagar");
    await guide.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Swap stops" }).click();
    const back = page.getByRole("region", { name: "B12 · Ratna Park" });
    await back
      .getByRole("button", { name: /KTM .*Departs .*Arrives/ })
      .nth(1)
      .click();
    await expect(page.locator(".vehicle-card")).toContainText("Get off at Babar Mahal");
    await page.goto("./app.html#/plan?from=sankhu&to=aakashdhara");
    await expect(page.getByText("Change at Chabahil · allow 4 min")).toBeVisible();
    await page.goto("./app.html#/contribute");
    await expect(page.getByRole("button", { name: "Download draft" })).toBeVisible();
    await page.goto("./app.html#/plan?from=ratna-park&to=panauti");
    await page.getByRole("button", { name: "Save trip on device" }).click();
    await page.goto("./app.html#/offline");
    await page.getByRole("button", { name: "Download routes and map" }).click();
    await expect(page.getByRole("status")).toContainText("Ready offline", { timeout: 15000 });
    await context.setOffline(true);
    const saved = await context.newPage();
    await saved.goto("./app.html#/saved");
    await saved.getByRole("link", { name: "Ratna Park → Panauti" }).click();
    await expect(saved.locator(".direct-service").first()).toContainText("Usually every");
    await expect(saved.locator(".map-bus")).toHaveCount(0);
    await saved.getByRole("link", { name: "Fare rules & discounts" }).click();
    await expect(saved.getByRole("table")).toContainText("Rs 33");
    await saved.getByRole("button", { name: "Back", exact: true }).click();
    await expect(saved.locator(".direct-service").first()).toContainText("Usually every");
    expect(unexpected).toEqual([]);
  });
}
