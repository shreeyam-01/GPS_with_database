import { expect, test } from "@playwright/test";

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
