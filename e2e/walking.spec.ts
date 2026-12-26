import { expect, test } from "@playwright/test";
import type { Snapshot } from "../packages/transit/src";

test("start and finish pins stay private and swap with their stops", async ({ page, context }) => {
  await page.goto("/plan");
  const panel = page.getByRole("complementary");
  const dialog = page.getByRole("dialog");
  for (const [label, place] of [
    ["Pin your starting point", "Koteshwor"],
    ["Pin your destination", "Dhulikhel"],
  ]) {
    await panel.getByRole("button", { name: label }).click();
    await dialog.getByRole("searchbox").fill(place);
    await dialog.getByRole("button", { name: place, exact: true }).click();
    await dialog.locator(".pin-target").press("ArrowLeft");
    await dialog.locator(".pin-target").press("ArrowUp");
    const choice = dialog.locator(".pin-choice").first();
    await expect(choice).toContainText(place);
    await expect(choice).toContainText("~2 min");
    await choice.click();
  }
  await expect(page).toHaveURL("/plan?from=koteshwor&to=dhulikhel");
  const summary = panel.locator(".walk-summary");
  await expect(summary).toContainText("Walk to Koteshwor · 182 m · ~3 min");
  await expect(summary).toContainText("Walking map");
  await expect(summary.locator("canvas")).toHaveCount(0);
  await summary.locator("summary").click();
  await expect(summary.locator("canvas")).toBeVisible();
  await summary.locator("summary").click();
  await expect(summary.locator("canvas")).toHaveCount(0);
  await expect(summary).toContainText("Walk from Dhulikhel");
  await expect(summary).toContainText("Straight line");
  // The private walking legs belong to the open trip. A guide must not
  // serialize the pins or make the rider place them again on return.
  const walkingRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/assets\/(walk|footpaths)-/.test(request.url())) walkingRequests.push(request.url());
  });
  await panel.getByRole("link", { name: "Fare rules & discounts" }).click();
  await expect(page).toHaveURL("/fares");
  await expect(page.getByRole("heading", { name: "Fares and discounts" })).toBeFocused();
  expect(
    await page.evaluate(() => JSON.stringify([history.state, localStorage, sessionStorage])),
  ).not.toMatch(/85\.\d{3}|27\.\d{3}|koteshwor|dhulikhel/);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL("/plan?from=koteshwor&to=dhulikhel");
  await expect(summary).toContainText("Walk to Koteshwor · 182 m · ~3 min");
  await expect(summary).toContainText("Walk from Dhulikhel");
  await expect(page.locator(".rider")).toHaveAttribute("data-sheet", "full");
  await expect(panel.locator(".trip-meta")).toBeFocused();
  await expect(panel.locator(".trip-meta")).toBeInViewport();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  const back = page.getByRole("link", { name: "Back to trip" });
  await expect(back).toHaveAttribute("href", "/plan?from=koteshwor&to=dhulikhel");
  expect(
    await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage])),
  ).not.toMatch(/85\.\d{3}|27\.\d{3}/);
  await context.setOffline(true);
  await expect(page.locator("form button[type=submit]")).toBeDisabled();
  await back.press("Enter");
  await expect(panel.locator(".trip-meta")).toBeFocused();
  await expect(summary).toContainText("Walk to Koteshwor · 182 m");
  await expect(summary).toContainText("Walk from Dhulikhel");
  await context.setOffline(false);
  await expect(page.locator(".feed-status")).toHaveText("Simulation");
  expect(walkingRequests).toEqual([]);
  await panel.getByRole("button", { name: "Swap stops" }).click();
  await expect(summary).toContainText("Walk to Dhulikhel");
  await expect(summary).toContainText("Walk from Koteshwor");
  await expect(summary).toContainText("Walk from Koteshwor · 182 m · ~3 min");
  await expect(panel.locator(".trip-meta")).toContainText("example");
  await panel.locator(".direct-ride").first().click();
  await expect(panel.locator(".walk-destination")).toContainText(
    "Walk from Koteshwor · 182 m · ~3 min",
  );
  await expect(summary).toContainText("Reach your destination around");
  await summary.locator("summary").click();
  await expect(summary.locator("canvas")).toHaveAttribute("style", /width:/);
  await expect(summary.locator("polyline[stroke-dasharray]")).toHaveCount(2);
  const ride = page.url();
  await page.getByRole("button", { name: "Simulation", exact: true }).click();
  await page.getByRole("link", { name: "Fares & discounts" }).click();
  await expect(page.getByRole("table")).toContainText("Rs 33");
  await page.goBack();
  await expect(page).toHaveURL(ride);
  await expect(panel.locator(".walk-destination")).toContainText("Walk from Koteshwor · 182 m");
  await expect(panel.locator(".vehicle-card")).toBeFocused();
  await page.goBack();
  await page.reload();
  await expect(panel.getByRole("button", { name: "Swap stops" })).toBeVisible();
  await expect(summary).toHaveCount(0);
});

test("a failed guide download and a driver suggestion keep the last walk private", async ({
  page,
}) => {
  const box = "12345678-1234-4321-8123-123456789abc";
  const snapshot: Snapshot = await (await page.request.get("/api/live")).json();
  const vehicles = snapshot.vehicles
    .filter((v) => v.routeId === "B1")
    .map((v) => ({ ...v, suggestionBox: box }));
  await page.route("**/api/live", (route) => route.fulfill({ json: { ...snapshot, vehicles } }));
  await page.route("**/api/suggestions/*", (route) => {
    const id = route.request().url().split("/").at(-1);
    const vehicle = vehicles.find((v) => v.id === id);
    return route.fulfill({ json: { id: box, vehicle, office: null } });
  });
  await page.goto("/plan?from=tinkune");
  await page.getByRole("button", { name: "Pin your destination" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("Koteshwor");
  await dialog.getByRole("searchbox").press("Enter");
  await dialog.locator(".pin-target").press("ArrowLeft");
  await dialog.locator(".pin-target").press("ArrowUp");
  await dialog.locator(".pin-choice").first().click();
  const walk = "Walk from Koteshwor · 182 m";
  await expect(page.locator(".walk-summary")).toContainText(walk);
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await page.route("**/assets/Fares-*.js", (route) => route.abort());
  await page.getByRole("link", { name: "Fare rules & discounts" }).click();
  await expect(page.getByRole("heading", { name: "Couldn’t open this page" })).toBeFocused();
  await page.getByRole("button", { name: "Back", exact: true }).press("Enter");
  await expect(page.locator(".walk-summary")).toContainText(walk);
  await page.unroute("**/assets/Fares-*.js");
  await page.getByRole("link", { name: "Fare rules & discounts" }).click();
  await expect(page.getByRole("table")).toContainText("Rs 33");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator(".walk-summary")).toContainText(walk);
  await page.locator(".direct-ride").first().click();
  const ride = page.url();
  await page.route("**/assets/Suggest-*.js", (route) => route.abort());
  await page.getByRole("link", { name: "Leave a private suggestion" }).click();
  await expect(
    page.getByRole("heading", { name: "Couldn’t open the suggestion form" }),
  ).toBeFocused();
  await page.unroute("**/assets/Suggest-*.js");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Your note", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.stringify([location.href, history.state, localStorage, sessionStorage]),
    ),
  ).not.toMatch(/tinkune|koteshwor|85\.\d{3}|27\.\d{3}/);
  await page.getByRole("banner").getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(ride);
  await expect(page.locator(".walk-destination")).toContainText(walk);
  expect(workers).toEqual([]);
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.goBack();
  await expect(page).toHaveURL(ride);
  await expect(page.locator(".vehicle-card")).toBeVisible();
  await expect(page.locator(".walk-destination")).toHaveCount(0);
});

test("keyboard pin search centers an exact stop without inventing a walk", async ({ page }) => {
  await page.goto("/plan");
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Pin your starting point" }).click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("searchbox");
  await input.fill("Naya Baneshwar");
  await input.press("Enter");
  await expect(dialog.locator(".pin-target")).toBeFocused();
  await dialog.getByRole("button", { name: "New Baneshwor At the pin" }).click();
  await expect(panel.locator(".walking-leg")).toContainText("At New Baneshwor · no walk");
  await expect(panel.locator(".walking-leg details")).toHaveCount(0);
});

test("clearing a pin cancels its walk and unavailable tiles leave a labelled estimate", async ({
  page,
}) => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tile = /\/assets\/walk-[a-f0-9]{16}\.json$/;
  await page.route(tile, async (route) => {
    await blocked;
    await route.abort();
  });
  await page.goto("/plan");
  const panel = page.getByRole("complementary");
  const pick = async () => {
    await panel.getByRole("button", { name: "Pin your starting point" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").fill("Koteshwor");
    await dialog.getByRole("button", { name: "Koteshwor", exact: true }).click();
    await dialog.locator(".pin-target").press("ArrowLeft");
    await dialog.locator(".pin-target").press("ArrowUp");
    await dialog.locator(".pin-choice").first().click();
  };
  try {
    const requested = page.waitForRequest(tile);
    await pick();
    const request = await requested;
    expect(request.headers().cookie).toBeUndefined();
    expect(request.headers().referer).toBeUndefined();
    await expect(panel.locator(".walk-summary")).toContainText("Checking paths");
    await panel.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(panel.locator(".walk-summary")).toHaveCount(0);
  } finally {
    release();
  }
  await pick();
  await expect(panel.locator(".walk-summary")).toContainText("Straight line");
  await expect(panel.locator(".walking-leg summary")).toHaveCount(0);
});
