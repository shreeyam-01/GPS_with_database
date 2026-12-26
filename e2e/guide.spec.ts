import { expect, test } from "@playwright/test";

test("both public guides list the outer routes before JavaScript runs", async ({ request }) => {
  for (const path of ["/about", "/ne"]) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    const body = await response.text();
    const lang = path === "/ne" ? "ne" : "en";
    expect(body).toContain(`href="/routes?lang=${lang}&amp;line=B20"`);
    expect(body).toContain(`href="/routes?lang=${lang}&amp;line=B21"`);
    expect(body).toContain(path === "/ne" ? "धुलिखेल" : "Dhulikhel");
    expect(body).toContain('rel="canonical"');
    expect(await (await request.get(`${path}/`)).text()).toBe(body);
  }
});

test("shared rider links accept a trailing slash without changing the trip or language", async ({
  page,
}) => {
  const trip = "?from=ratna-park&to=dhulikhel&lang=ne";
  await page.goto(`/plan/${trip}`);
  await expect(page.getByRole("heading", { name: "यात्रा योजना" })).toBeVisible();
  await expect(page).toHaveURL(`/plan${trip}`);
  await expect(page.locator(".plan-fields")).toContainText("धुलिखेल");
  await page.goto("/routes/?line=B21");
  await expect(page.getByRole("heading", { name: "धुलिखेल", exact: true })).toBeVisible();
  for (const path of ["/api/live/", "/aayo.svg/", "/unknown/"])
    expect((await page.request.get(path)).status()).toBe(404);
});

test("the public guide keeps its language across guest links and respects an explicit choice", async ({
  page,
}) => {
  await page.goto("/ne");
  await page.getByRole("link", { name: "यात्रा योजना" }).click();
  await expect(page.getByRole("heading", { name: "यात्रा योजना" })).toBeVisible();
  await page.getByRole("button", { name: "मार्ग", exact: true }).click();
  await page.getByRole("button", { name: "टेम्पो", exact: true }).click();
  await page.getByRole("link", { name: "भाडा र छुट" }).click();
  await expect(page.getByRole("table")).toContainText("रु ३३");
  expect(await page.evaluate(() => localStorage.getItem("aayo:language"))).toBeNull();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.getByRole("table")).toContainText("Rs 33");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Routes", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Tempo", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto("/ne");
  await page.getByRole("link", { name: /^B21 ·/ }).click();
  await expect(page.getByRole("heading", { name: "Dhulikhel" })).toBeVisible();
});

test("a guest without web storage can read fares, check downloads and report a route in Nepali", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("Storage disabled", "SecurityError");
        },
      });
  });
  await page.goto("/ne");
  await page.getByRole("link", { name: /^B21 ·/ }).click();
  await expect(page.getByRole("heading", { name: "धुलिखेल" })).toBeVisible();
  await page.getByRole("button", { name: "सुरक्षित गर्नुहोस्", exact: true }).click();
  await expect(page.locator(".service-notice")).toContainText("ब्राउजरमा राख्न सकिएन");
  const back = page.getByRole("banner").getByRole("button", { name: "पछाडि" });
  const info = page.getByRole("button", { name: "सिमुलेसन", exact: true });
  await info.click();
  const motion = page.getByRole("checkbox", { name: "सवारीको चाल देखाउनुहोस्" });
  await motion.uncheck();
  await page.getByRole("link", { name: "भाडा र छुट" }).click();
  await expect(page.getByRole("table")).toContainText("रु ३३");
  await back.click();
  await expect(page.getByRole("heading", { name: "धुलिखेल" })).toBeFocused();
  await expect(page.locator(".save")).toHaveAttribute("aria-pressed", "true");
  await info.click();
  await expect(motion).not.toBeChecked();
  await page.getByRole("link", { name: "अफलाइन नक्सा" }).click();
  await expect(page.getByRole("heading", { name: "अफलाइन मार्ग र नक्सा" })).toBeVisible();
  await page.goBack();
  await info.click();
  await page.getByRole("link", { name: "मार्ग वा बिसौनीबारे जानकारी दिनुहोस्" }).click();
  await expect(page.getByRole("heading", { name: "मार्गबारे सुझाव दिनुहोस्" })).toBeVisible();
  await back.click();
  await expect(page.getByRole("heading", { name: "धुलिखेल" })).toBeVisible();
});

test("retrying a guide stylesheet keeps the rider’s language and route filter", async ({
  page,
}) => {
  await page.goto("/routes?lang=ne");
  await page.getByRole("button", { name: "टेम्पो", exact: true }).click();
  const style = "**/assets/Fares-*.css";
  await page.route(style, (route) => route.abort());
  await page.getByRole("link", { name: "भाडा र छुट" }).click();
  await expect(page.getByRole("heading", { name: "यो पृष्ठ खोल्न सकिएन" })).toBeFocused();
  await page.unroute(style);
  const retry = page.getByRole("button", { name: "फेरि प्रयास गर्नुहोस्" });
  await page.context().setOffline(true);
  await expect(page.getByText("फेरि प्रयास गर्न इन्टरनेट जोड्नुहोस्।")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(retry).toBeVisible();
  const [loaded] = await Promise.all([page.waitForResponse(style), retry.click()]);
  expect(loaded.ok()).toBe(true);
  await expect(page.getByRole("table")).toContainText("रु ३३");
  await page.getByRole("button", { name: "पछाडि", exact: true }).click();
  await expect(page.getByRole("button", { name: "टेम्पो", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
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
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL("/routes?line=B20");
  await expect(page.getByRole("link", { name: "Fare rules & concessions" })).toBeFocused();
  await expect(page.getByText(/Without GPS: Local bus/)).toBeVisible();
  await page.goto("/fares");
  await expect(page.getByRole("link", { name: "Map", exact: true })).toHaveAttribute("href", "/");
  await expect(page.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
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
