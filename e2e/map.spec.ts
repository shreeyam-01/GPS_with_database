import { expect, type Page, test } from "@playwright/test";

const corridors = {
  horizontal: { point: [85.31722, 27.70615], heading: 270, distance: 98 },
  vertical: { point: [85.31622, 27.70515], heading: 0, distance: 111 },
  diagonal: { point: [85.31666, 27.70654], heading: 225, distance: 61 },
};

async function shuttle(page: Page, corridor = corridors.horizontal) {
  const stops = [
    {
      id: "market-west",
      name: "Central Market West",
      nameNe: "पश्चिम",
      point: [85.31622, 27.70615],
    },
    {
      id: "market-east",
      name: "Central Market East",
      nameNe: "पूर्व",
      point: corridor.point,
    },
  ];
  const route = {
    id: "central-1",
    code: "C1",
    color: "#155bea",
    mode: "bus",
    fare: 25,
    speed: 15,
    stops: stops.map((s) => s.id),
    shape: stops.map((s) => s.point),
  };
  await page.route("**/api/network", (r) =>
    r.fulfill({
      json: { stops, routes: [route], source: "operator", demo: false, version: "market" },
    }),
  );
  await page.route("**/api/live", (r) => {
    const time = Date.now();
    return r.fulfill({
      json: {
        networkVersion: "market",
        time,
        vehicles: [
          {
            id: "shuttle",
            name: "Local Shuttle",
            routeId: route.id,
            speed: 0,
            heading: corridor.heading,
            distance: corridor.distance,
            direction: -1,
            point: stops[1].point,
            recordedAt: time,
            offRoute: false,
            simulated: false,
          },
        ],
      },
    });
  });
  await page.goto("/routes?line=central-1");
}

for (const [orientation, corridor] of Object.entries(corridors)) {
  test(`short ${orientation} route keeps terminals and shuttle usable`, async ({
    page,
    isMobile,
  }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await shuttle(page, corridor);
    const map = page.getByRole("region", { name: "Transit map" });
    const labels = map.locator(".map-pin span");
    const bus = map.getByRole("button", { name: "C1 · Local Shuttle" });
    await expect(bus).toBeInViewport();
    await expect(labels).toHaveCount(2);
    await expect
      .poll(() =>
        labels.evaluateAll((elements) => {
          const [a, b] = elements.map((e) => e.getBoundingClientRect());
          return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        }),
      )
      .toBe(true);
    for (const name of ["Central Market West", "Central Market East"]) {
      const pin = map.getByRole("button", { name, exact: true });
      await pin.click({ trial: true });
      await pin.locator("span").click({ trial: true });
    }
    await bus.click();
    await expect(map.locator(".map-bus.active")).toHaveAccessibleName("C1 · Local Shuttle");
    await page.getByRole("button", { name: "Show full route" }).click();
    await labels.filter({ hasText: "Central Market West" }).click();
    await expect(page).toHaveURL(/stop=market-west/);
  });
}

test("selecting a vehicle leaves the general vehicle layer off", async ({ page }) => {
  await shuttle(page);
  const map = page.getByRole("region", { name: "Transit map" });
  const layers = map.getByRole("button", { name: "Map layers" });
  const toggle = map.getByRole("button", { name: "Vehicles", exact: true });
  await layers.click();
  await toggle.click();
  await layers.click();
  await expect(map.locator(".map-bus")).toHaveCount(0);
  await page.getByRole("button", { name: /Search stops/ }).click();
  await page.getByRole("searchbox").fill("Local Shuttle");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Local Shuttle/ })
    .click();
  await expect(map.locator(".map-bus.active")).toBeInViewport();
  await layers.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await layers.click();
  await page.getByRole("button", { name: "Show full route" }).click();
  await expect(map.locator(".map-bus")).toHaveCount(0);
});
