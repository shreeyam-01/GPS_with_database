import { expect, test } from "@playwright/test";

test("both public guides list the outer routes before JavaScript runs", async ({ request }) => {
  for (const path of ["/about", "/ne"]) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    const body = await response.text();
    expect(body).toContain('href="/routes?line=B20"');
    expect(body).toContain('href="/routes?line=B21"');
    expect(body).toContain(path === "/ne" ? "धुलिखेल" : "Dhulikhel");
    expect(body).toContain('rel="canonical"');
  }
});

test("an untracked line keeps its roster and frequency without offering a vehicle", async ({
  page,
}) => {
  const network = await (await page.request.get("/api/network")).json();
  const networkVersion = network.version;
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time: Date.now(), vehicles: [], networkVersion } }),
  );
  await page.route("**/api/services", (r) =>
    r.fulfill({
      json: { vehicles: [{ name: "Local bus", gps: false, routeId: "B20" }], networkVersion },
    }),
  );
  await page.goto("/routes?line=B20");
  await page.getByText(/Usually every .*1 registered/).click();
  await expect(page.getByText(/Without GPS: Local bus/)).toBeVisible();
  await expect(page.locator(".map-bus")).toHaveCount(0);
  await page.getByRole("link", { name: "Fare rules & concessions" }).click();
  await expect(page.getByRole("heading", { name: "Fares and discounts" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Rs 33");
});

test("traffic detail follows the direction and a saved trip reopens with fresh estimates", async ({
  page,
}) => {
  const snapshot = await (await page.request.get("/api/live")).json();
  const bus = snapshot.vehicles.find((v: { routeId: string }) => v.routeId === "B1");
  snapshot.vehicles = [
    { ...bus, unscheduled: true, direction: 1, traffic: { 0: 4, 1: 14, 2: 23 } },
  ];
  await page.route("**/api/live", (r) => r.fulfill({ json: snapshot }));
  await page.goto("/routes?line=B1");
  await page.getByText(/Recent traffic/).click();
  for (const label of ["Heavy", "Slow", "Flowing"])
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reverse direction" }).click();
  await expect(page.getByText(/Recent traffic/)).toHaveCount(0);
  await page.goto("/plan?from=ratna-park&to=dhulikhel");
  await page.getByRole("button", { name: "Save trip on device" }).click();
  await page.goto("/saved");
  await page.getByRole("link", { name: /Ratna Park.*Dhulikhel/ }).click();
  await expect(page).toHaveURL("/plan?from=ratna-park&to=dhulikhel");
});
