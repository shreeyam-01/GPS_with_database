import { expect, type Locator, type Page, test } from "@playwright/test";
import type { Network } from "../packages/transit/src";

const button = (parent: Page | Locator, name: string) =>
  parent.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Route coverage" });

test("browse every side of the Valley on a small screen and open a terminal board", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await button(page, "Routes").click();
  const panel = page.getByRole("complementary");
  await button(panel, "Coverage").click();
  const scope = dialog(page);
  await expect(scope.getByText("42 routes · 209 stops")).toBeVisible();
  await expect(scope.getByText("44 terminals")).toBeVisible();
  await expect(scope.getByText(/Roads may continue/)).toBeVisible();
  await expect(scope.locator("svg[role=img] polyline")).toHaveCount(42);
  await expect(scope.locator("svg[role=img] circle")).toHaveCount(44);
  await expect(scope.locator("svg[role=img] text")).toContainText([
    "Shivapuri Park",
    "Lele",
    "Pipalmod",
    "Dhulikhel",
  ]);
  const areas = [
    ["North", "Shivapuri Park", "B16"],
    ["South", "Lele", "B17"],
    ["West", "Pipalmod", "B19"],
    ["East", "Dhulikhel", "B21"],
  ];
  for (const [area, stop, code] of areas) {
    const heading = button(scope, area);
    await heading.click();
    await expect(heading).toHaveAttribute("aria-pressed", "true");
    const first = scope.locator(".list-row").first();
    await expect(first).toContainText(stop);
    await expect(first).toContainText(code);
    await expect(scope.locator(".list-row")).toHaveCount(
      await scope.locator("svg[role=img] circle").count(),
    );
  }
  await scope.getByRole("button", { name: /^Nagarkot / }).click();
  await expect(page).toHaveURL("/?stop=nagarkot");
  await expect(panel.getByRole("button", { name: /^S6 Suryabinayak/ })).toBeVisible();
  await button(panel, "Where to?").click();
  await panel.getByRole("button", { name: /^Telkot .*Direct/ }).click();
  await expect(panel.getByRole("region", { name: "S6 · Suryabinayak" })).toBeVisible();
});

test("a missing destination can be replaced with an outer terminal without losing the origin", async ({
  page,
}) => {
  await page.goto("/plan?from=new-baneshwor");
  await button(page.getByRole("complementary"), "Where to?").click();
  const search = page.getByRole("searchbox");
  await search.fill("Dolalghat");
  await button(page, "Browse route ends").click();
  const scope = dialog(page);
  await button(scope, "East").click();
  await expect(scope.getByRole("button", { name: /^Banepa Tindobato .*Direct B12/ })).toBeVisible();
  await expect(scope.getByRole("button", { name: /^Panauti .*Direct B20/ })).toBeVisible();
  await expect(scope.getByRole("button", { name: /^Dhulikhel .*Direct B21/ })).toBeVisible();
  await expect(scope.getByRole("button", { name: /^Nagarkot .*No direct ride/ })).toBeVisible();
  await button(scope, "Close").click();
  await expect(search).toHaveValue("Dolalghat");
  await button(page, "Browse route ends").click();
  await button(scope, "East").click();
  await scope.getByRole("button", { name: /^Nagarkot / }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL("/plan?from=new-baneshwor&to=nagarkot");
  await expect(page.getByRole("complementary")).toContainText("Change at");
  await expect(page.getByRole("complementary")).toContainText("Towards Nagarkot");
});

test("the two Banepa junctions have different onward boarding choices", async ({ page }) => {
  await page.goto("/?stop=banepa");
  const panel = page.getByRole("complementary");
  const guide = page.getByRole("dialog");
  await button(panel, "Where to board").click();
  await expect(guide.getByRole("button", { name: /^B12 Towards Ratna Park/ })).toBeVisible();
  for (const name of [/^B20 Towards Panauti/, /^B21 Towards Dhulikhel/]) {
    await expect(guide.getByRole("button", { name })).toContainText("Next: Banepa Chardobato");
  }
  await button(guide, "Close").click();
  await page.getByRole("button", { name: /Search stops/ }).click();
  await page.getByRole("searchbox").fill("चार दोबाटो");
  await guide.getByRole("button", { name: /^Banepa Chardobato / }).click();
  await button(panel, "Where to board").click();
  await expect(guide.getByRole("button", { name: /^B12 / })).toHaveCount(0);
  await expect(guide.getByRole("button", { name: /^B20 Towards Panauti/ })).toContainText(
    "Next: Godam Chowk",
  );
  await expect(guide.getByRole("button", { name: /^B21 Towards Dhulikhel/ })).toContainText(
    "Next: Budol",
  );
});

test("a remote rider can choose a listed starting point in Nepali and keep the destination", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 83.99, latitude: 28.21 });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/plan?to=kalanki");
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  const panel = page.getByRole("complementary");
  await button(panel, "मेरो नजिकको बिसौनी").click();
  await button(page, "मार्गको पहुँच").click();
  const picker = page.getByRole("dialog");
  await button(picker, "पश्चिम").click();
  await expect(picker.getByText("कलङ्की")).toHaveCount(0);
  await picker.getByRole("button", { name: /^पीपलमोड .*सिधा B19/ }).click();
  await expect(page).toHaveURL("/plan?from=pipalmod&to=kalanki");
  await expect(panel.getByRole("region", { name: "B19 · कलङ्की" })).toBeVisible();
  await expect(page.getByText("५ किमिभित्र बिसौनी छैन।")).toHaveCount(0);
});

test("coverage follows the selected vehicle type and operator catalogue even without GPS", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.source = "operator";
  network.demo = false;
  network.routes = network.routes.filter((r) => ["S7", "M8"].includes(r.id));
  network.stops = network.stops.filter((s) => network.routes.some((r) => r.stops.includes(s.id)));
  await page.route("**/api/network", (r) => r.fulfill({ json: network }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time: Date.now(), networkVersion: network.version, vehicles: [] } }),
  );
  await page.goto("/routes");
  const panel = page.getByRole("complementary");
  await button(panel, "Micro").click();
  await button(panel, "Coverage").click();
  const scope = dialog(page);
  await expect(scope).toContainText("Microbus · 1 route · 4 stops");
  await expect(scope).not.toContainText(/Ratna Park|Tika Bhairab|Example routes/);
  await expect(scope.locator(".list-row")).toHaveCount(2);
  await scope.getByRole("button", { name: /^Matatirtha / }).click();
  await expect(button(panel, "Micro")).toHaveAttribute("aria-pressed", "true");
  await expect(panel).toContainText("Routes at this stop");
  await expect(panel).toContainText("Kalanki");
});

test("an open compass resets to the new operator's terminals when service changes", async ({
  page,
}) => {
  const pilot: Network = await (await page.request.get("/api/network")).json();
  const shuttle = pilot.routes.find((r) => r.id === "M8");
  if (!shuttle) throw new Error("Missing M8");
  const operator: Network = {
    demo: false,
    version: "replacement",
    source: "operator",
    routes: [{ ...shuttle, code: "West" }],
    stops: pilot.stops.filter((s) => shuttle.stops.includes(s.id)),
  };
  let current = pilot;
  await page.clock.install();
  await page.route("**/api/network", (r) => r.fulfill({ json: current }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time: Date.now(), networkVersion: current.version, vehicles: [] } }),
  );
  await page.goto("/routes");
  const panel = page.getByRole("complementary");
  await button(panel, "Bus").click();
  const open = button(panel, "Coverage");
  await open.press("Enter");
  const scope = dialog(page);
  await button(scope, "South").press("Space");
  await expect(scope.locator(".list-row").first()).toContainText("Lele");
  current = operator;
  await page.clock.fastForward(5100);
  await expect(scope).toContainText("1 route · 4 stops");
  await expect(scope).not.toContainText(/Ratna Park|Lele|Example routes|farthest first/);
  await expect(scope.getByRole("group")).toHaveCount(0);
  await expect(scope.locator(".list-row")).toHaveCount(2);
  await expect(scope.locator("svg[role=img] circle")).toHaveCount(2);
  await button(scope, "Close").press("Escape");
  await expect(open).toBeFocused();
  await expect(button(panel, "All")).toHaveAttribute("aria-pressed", "true");
  await open.press("Enter");
  await scope.getByRole("button", { name: /^Matatirtha .*West/ }).press("Enter");
  await expect(page).toHaveURL("/?stop=matatirtha");
  await expect(panel).toContainText("West");
});
