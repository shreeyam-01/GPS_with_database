import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Network } from "../packages/transit/src";

test.describe("rider dialogs on a touchscreen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("dismissing the boarding guide leaves the tab underneath alone", async ({ page }) => {
    const path = "/plan?from=sankhu&to=aakashdhara";
    await page.goto(path);
    const routes = page.getByRole("navigation").getByRole("button", { name: "Routes" });
    const point = await routes.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    const trigger = page.getByRole("button", { name: "Where to board · M6 · Chabahil" });
    await trigger.press("Enter");
    const guide = page.getByRole("dialog");
    await expect(guide).toContainText("Next: Saat Tale");
    // Tap the backdrop directly over a live navigation button.
    const overBackdrop = await guide.evaluate(
      (el, p) => document.elementFromPoint(p.x, p.y) === el,
      point,
    );
    expect(overBackdrop).toBe(true);
    await page.touchscreen.tap(point.x, point.y);
    await expect(guide).toHaveCount(0);
    await expect(page).toHaveURL(path);
    await expect(trigger).toBeFocused();
    await page.touchscreen.tap(point.x, point.y);
    await expect(page).toHaveURL("/routes");
  });

  test("a tap just below search cannot select the last visible result", async ({ page }) => {
    const path = "/?stop=koteshwor";
    await page.goto(path);
    const search = page.getByRole("button", { name: /Search stops/ });
    await search.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("searchbox")).toBeFocused();
    const edge = await dialog.evaluate((el) => {
      const { x, width, bottom } = el.getBoundingClientRect();
      return { x: x + width / 2, y: Math.ceil(bottom) + 5 };
    });
    // Dragging between the page and the dialog isn't a tap on the backdrop.
    await page.mouse.move(edge.x, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x, edge.y - 30);
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    await page.touchscreen.tap(edge.x, edge.y);
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(path);
    await expect(search).toBeFocused();
  });
});

test("Baneshwor aliases lead to two directions, with or without a timed departure", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops/ }).click();
  const search = page.getByRole("searchbox");
  await search.fill("purano baneshwar");
  await expect(page.getByRole("dialog").getByText("Old Baneshwor")).toBeVisible();
  await search.fill("naya baneshwar");
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: "New Baneshwor" })).toBeVisible();
  await page.getByRole("button", { name: "Where to board" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide.getByText("Mapped stop nearby")).toBeVisible();
  await expect(guide.getByRole("link", { name: "OpenStreetMap" })).toHaveAttribute(
    "href",
    /node\/8777125098$/,
  );
  await expect(guide.getByRole("button", { name: /Towards Bhaktapur/ })).toHaveAccessibleName(
    "B1 Towards Bhaktapur Bus · Next: Shantinagar",
  );
  await expect(guide.getByRole("button", { name: /^B1 Towards Ratna Park/ })).toContainText(
    "Babar Mahal",
  );
  await expect(guide.getByRole("button", { name: /^B12 Towards Ratna Park/ })).toContainText(
    "Buddhanagar",
  );
  await expect(guide.getByRole("button", { name: /Towards Banepa Tindobato/ })).toContainText(
    "Minbhawan",
  );
  await expect(guide.getByRole("button", { name: /Towards Tribhuvan Airport/ })).toContainText(
    "Minbhawan",
  );
  await expect(guide.getByText("Fixed stop")).toHaveCount(0);
  await guide.getByRole("button", { name: /^B1 Towards Ratna Park/ }).click();
  await expect(page.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await page.route("**/api/live", (route) => route.fulfill({ status: 503 }));
  await page.goto("/?stop=tinkune");
  await page.getByRole("button", { name: "Where to board" }).click();
  await expect(guide.getByText("Approximate stop area")).toBeVisible();
  await expect(guide.getByRole("button", { name: /Towards Bhaktapur/ })).toContainText("Koteshwor");
  await guide.press("Escape");
  await expect(guide).toHaveCount(0);
});

test("a transfer uses the instructions for that route and direction only", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.source = "operator";
  // This operator offers a change at Tinkune. The pilot also has a direct B15.
  network.routes = network.routes.filter((r) => r.id === "B1" || r.id === "B4");
  network.stops = network.stops.filter((s) => network.routes.some((r) => r.stops.includes(s.id)));
  const b4 = network.routes.find((route) => route.id === "B4");
  if (!b4) throw new Error("Missing airport route");
  b4.boarding = [
    {
      stopId: "tinkune",
      direction: 1,
      kind: "fixed",
      note: "Use the airport bay.",
      noteNe: "विमानस्थलतर्फको बिसौनी।",
      point: [85.34921, 27.68371],
    },
    {
      stopId: "tinkune",
      direction: -1,
      kind: "request",
      note: "Check the west bay.",
      noteNe: "पश्चिमतर्फको बिसौनी।",
    },
  ];
  await page.route("**/api/network", (r) => r.fulfill({ json: network }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { networkVersion: network.version, time: Date.now(), vehicles: [] } }),
  );
  await page.goto("/plan?from=new-baneshwor&to=tribhuvan-airport");
  const leg = page.locator(".leg").last();
  await expect(leg).toContainText("Towards Tribhuvan Airport");
  await leg.getByRole("button", { name: "Where to board · B4 · Tinkune" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide).toContainText("Fixed stop · Use the airport bay.");
  await expect(guide).not.toContainText("west bay");
  await expect(guide.getByRole("img", { name: "Boarding point" })).toBeVisible();
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await guide.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  await leg.getByRole("button", { name: "कहाँ चढ्ने? · B4 · तीनकुने" }).click();
  await expect(guide).toContainText("विमानस्थलतर्फको बिसौनी।");
});
