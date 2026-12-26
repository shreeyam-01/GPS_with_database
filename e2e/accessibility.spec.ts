import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function check(page: Page, screen: string) {
  await test.step(screen, async () => {
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect.soft(overflow, `${screen}: horizontal page overflow`).toBeLessThanOrEqual(1);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const problems = results.violations.map(({ id, nodes, helpUrl }) => ({
      id,
      helpUrl,
      targets: nodes.map(({ target }) => target),
    }));
    expect.soft(problems, screen).toEqual([]);
  });
}

test("rider screens and stop search pass the automated accessibility checks", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^B1 Bhaktapur / })).toBeVisible();
  await check(page, "Departures");
  await page.getByRole("button", { name: "Simulation", exact: true }).click();
  const info = page.getByRole("dialog", { name: "Service information" });
  await expect(info.getByRole("link", { name: "About Aayo" })).toBeInViewport();
  await expect(info.locator(".modal-scroll")).toHaveJSProperty("scrollTop", 0);
  await expect(info.getByText(/Routes, stops and fares are illustrative/)).toBeVisible();
  for (const [name, url] of [
    ["Valley", "/valley.json"],
    ["Streets", "/streets.json"],
    ["Walking tiles", "/walking.json"],
    ["Pilot routes", "/api/network"],
    ["Software and font licenses", "/licenses.txt"],
  ]) {
    await expect(info.getByRole("link", { name, exact: true })).toHaveAttribute("href", url);
  }
  await check(page, "Service information and data credits");
  await info.getByRole("button", { name: "Route coverage" }).click();
  const coverage = page.getByRole("dialog", { name: "Route coverage" });
  await coverage.getByRole("button", { name: "North" }).click();
  await check(page, "Route coverage and outer terminals");
  await coverage.getByRole("button", { name: "Close" }).press("Escape");
  await expect(info.getByRole("button", { name: "Route coverage" })).toBeFocused();
  await info.getByRole("button", { name: "Close" }).click();
  const trigger = page.getByRole("button", { name: /Search stops, routes or vehicles/ });
  await trigger.focus();
  await trigger.press("Enter");
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("भक्तपुर");
  await expect(page.getByRole("dialog").getByText("Bhaktapur").first()).toBeVisible();
  await check(page, "Bilingual search");
  // A populated native search field can consume Escape to clear its value.
  await search.clear();
  await search.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ longitude: 85.515, latitude: 27.744, accuracy: 10 });
  await page.getByRole("button", { name: "Nearest stop", exact: true }).click();
  const nearby = page.getByRole("dialog", { name: "Nearby stops" });
  await expect(nearby.getByText("Nagarkot")).toBeVisible();
  await check(page, "Nearby stops and distances");
  await nearby.getByRole("button", { name: /^Nagarkot / }).click();
  await expect(page.getByRole("heading", { name: "Nagarkot" })).toBeVisible();
  await check(page, "Departure board with distance and boarding guidance");
  for (const [url, title] of [
    ["/routes", "Routes"],
    ["/routes?line=B1", "Bhaktapur"],
    ["/plan?from=ratna-park", "Plan a trip"],
    ["/plan?from=ratna-park&to=maitighar", "Plan a trip"],
    ["/plan?from=kirtipur&to=bhaktapur", "Plan a trip"],
    ["/saved", "Saved"],
  ]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await check(page, title);
  }
  await page.goto("/?line=B1&vehicle=demo-0001");
  const nepali = page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" });
  await expect(nepali).toHaveAttribute("lang", "ne");
  await expect(nepali).toHaveText("नेपाली");
  await nepali.click();
  await expect(page.getByRole("heading", { name: /भक्तपुर|रत्नपार्क/ })).toBeVisible();
  const english = page.getByRole("button", { name: "Switch to English" });
  await expect(english).toHaveAttribute("lang", "en");
  await expect(english).toHaveText("English");
  await expect(page.locator(".vehicle-card")).toContainText("KTM 0001");
  await check(page, "Selected vehicle in Nepali");
});

test("shared login, fleet, account and mounted sender are accessible before entry", async ({
  page,
}) => {
  await page.goto("/admin");
  const login = page.getByRole("button", { name: "Try demo operator" });
  await expect(login).toBeVisible();
  await check(page, "Shared sign-in");
  await login.click();
  await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeVisible();
  await check(page, "Fleet");
  await page.getByRole("button", { name: "Routes", exact: true }).click();
  await page.getByRole("button", { name: /^B1 Ratna Park/ }).click();
  await page.getByRole("dialog").getByRole("img").waitFor();
  await check(page, "Operator route");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Vehicles", exact: true }).click();
  await page.getByRole("button", { name: "Add vehicle" }).click();
  await expect(page.getByRole("dialog").getByLabel("Vehicle ID")).toBeVisible();
  await check(page, "New vehicle");
  await page.goto("/account");
  await expect(page.getByLabel("Home stop")).toBeVisible();
  await check(page, "Account settings");
  await page.goto("/");
  await expect(page.getByRole("link", { name: /My account/ })).toBeVisible();
  await check(page, "Signed-in map header and departures");
  await page.goto("/tracker");
  await expect(page.getByRole("heading", { name: "Vehicle GPS sender" })).toBeVisible();
  await check(page, "Mounted sender");
});
