import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";

const panel = (page: Page) => page.getByRole("complementary");
const map = (page: Page) => page.getByRole("region", { name: "Transit map" });
const button = (scope: Locator | Page, name: string) =>
  scope.getByRole("button", { name, exact: true });

async function choose(page: Page, query: string) {
  const field = page.getByRole("dialog").getByRole("searchbox");
  await field.fill(query);
  await field.press("Enter");
  await expect(field).toHaveCount(0);
}

async function search(page: Page, query: string) {
  await page.getByRole("button", { name: /Search stops, routes or vehicles/ }).click();
  await choose(page, query);
}

test("Directions uses a chosen origin and never assumes the default board is home", async ({
  page,
}) => {
  await page.goto("/");
  const trip = panel(page);
  const open = button(page, "Search stops, routes or vehicles");
  const dialog = page.getByRole("dialog");
  await open.click();
  await dialog.getByRole("searchbox").fill("कोटेश्वर");
  await button(dialog, "Directions to Koteshwor").click();
  await expect(page).toHaveURL("/plan?to=koteshwor");
  await button(trip, "Starting stop").click();
  await choose(page, "Babar Mahal");
  await expect(page).toHaveURL("/plan?from=babar-mahal&to=koteshwor");
  await expect(trip.locator(".trip-meta")).toContainText("Reach by");
  await page.goto("/?stop=new-baneshwor");
  await button(trip, "Save").click();
  await open.click();
  await expect(dialog.getByRole("button", { name: /^New Baneshwor / })).toBeVisible();
  await expect(button(dialog, "Directions to New Baneshwor")).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("Bhaktapur");
  await button(dialog, "Directions to Bhaktapur").click();
  await expect(page).toHaveURL("/plan?from=new-baneshwor&to=bhaktapur");
});

test("Devanagari numbers find the same route and vehicle as Latin numbers", async ({ page }) => {
  await page.goto("/");
  await search(page, "B१२");
  await expect(page).toHaveURL("/routes?line=B12");
  await search(page, "demo-०००१");
  await expect(panel(page).locator(".vehicle-card")).toContainText("KTM 0001");
});

test("stop search shows both B1 departures and the ordered return route", async ({ page }) => {
  await page.goto("/");
  await search(page, "KoTe_sh-wor");
  const board = panel(page);
  await expect(board.getByRole("heading", { name: "Koteshwor" })).toBeVisible();
  await button(board, "Bus").click();
  const outbound = board.getByRole("button", { name: /^B1 Bhaktapur / });
  const inbound = board.getByRole("button", { name: /^B1 Ratna Park / });
  await expect(outbound).toContainText(/Due|\d+ min/);
  await expect(inbound).toContainText(/Due|\d+ min/);
  await expect(board.getByText(/Minibus ·/)).toHaveCount(0);
  await inbound.click();
  await expect(board.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await button(board, "Show full route").click();
  const stops = board.getByRole("listitem");
  await expect(stops.first()).toContainText("Bhaktapur");
  await expect(stops.last()).toContainText("Ratna Park");
  // Compare the full sequence without including the changing ETAs.
  const names = stops.locator("strong").filter({ hasNotText: /^(Due|\d+ min)$/ });
  await expect(names).toHaveCount(20);
  const returning = await names.allTextContents();
  await button(board, "Reverse direction").click();
  await expect(board.getByRole("heading", { name: "Bhaktapur" })).toBeVisible();
  await expect(names).toHaveText(returning.reverse());
  await stops.getByRole("button", { name: /Maitighar/ }).click();
  await expect(board.getByRole("heading", { name: "Maitighar" })).toBeVisible();
});

test("search a simulated vehicle, locate it on the map and reopen it from its route", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops, routes or vehicles/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("demo-0001");
  await dialog.getByRole("button", { name: /KTM 0001/ }).click();
  const details = panel(page);
  await expect(details.getByText("KTM 0001")).toBeVisible();
  // The real-time simulation can be in a scheduled dwell when the test runs.
  await expect(details.getByText(/\d+ km\/h · (Next|At) .+/)).toBeVisible();
  await expect(details.getByRole("listitem").filter({ hasText: "Next stop" })).toHaveCount(1);
  await expect(map(page).getByText("KTM 0001")).toBeInViewport();
  await button(details, "Show full route").click();
  await expect(details.getByText("KTM 0001")).toHaveCount(0);
  await details.getByRole("button", { name: /^Vehicles \([1-9]/ }).click();
  await details.getByRole("button", { name: /KTM 0001/ }).click();
  await expect(page).toHaveURL(/vehicle=demo-0001/);
  await expect(details.getByRole("list")).toBeVisible();
  await expect(button(details, "Show full route")).toBeVisible();
  await button(details, "Show full route").click();
  await details.getByRole("button", { name: /^Vehicles \([1-9]/ }).click();
  await details
    .getByRole("button", { name: /Towards Ratna Park/ })
    .first()
    .click();
  await button(details, "Show full route").click();
  await expect(details.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
});

test("search extends long lists on scroll, resets on input and reaches later vehicles", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops/ }).click();
  const dialog = page.getByRole("dialog");
  const search = dialog.getByRole("searchbox");
  const stops = dialog.locator(".list-row");
  await expect(stops).toHaveCount(32);
  await dialog.getByRole("button", { name: /Show more stops/ }).scrollIntoViewIfNeeded();
  await expect(stops).toHaveCount(64);
  await search.fill("KTM");
  const units = dialog.getByRole("button", { name: /KTM \d/ });
  await expect(units).toHaveCount(32);
  await dialog.getByRole("button", { name: /Show more vehicles/ }).scrollIntoViewIfNeeded();
  await expect(units).toHaveCount(64);
  await search.fill("KTM 0600");
  await expect(units).toHaveCount(1);
  await search.press("Enter");
  await expect(panel(page).getByText(/Vehicle ID: demo-0600/)).toBeVisible();
});

test("search still pages by keyboard without scroll observation", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "IntersectionObserver"));
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops/ }).click();
  const dialog = page.getByRole("dialog");
  const more = dialog.getByRole("button", { name: /Show more stops/ });
  await more.press("Enter");
  await expect(dialog.locator(".list-row").nth(32)).toBeFocused();
  await dialog.getByRole("searchbox").fill("Bhaktapur");
  await expect(dialog.getByRole("button", { name: /^Bhaktapur/ }).first()).toBeInViewport();
  await expect(more).toHaveCount(0);
});

test("tapping a planned endpoint opens its picker without discarding the other stop", async ({
  page,
}) => {
  await page.goto("/plan?from=ratna-park&to=bhaktapur");
  await button(map(page), "Ratna Park").click();
  const picker = page.getByRole("dialog", { name: "Choose your starting stop" });
  await expect(picker).toBeVisible();
  await expect(page).toHaveURL("/plan?from=ratna-park&to=bhaktapur");
  await choose(page, "Maitighar");
  await expect(button(panel(page), "Bhaktapur")).toBeVisible();
  await expect(button(panel(page), "Maitighar")).toBeVisible();
});

for (const [id, longitude, latitude] of [
  ["new-baneshwor", 85.33553, 27.68822],
  ["spinal-centre", 85.49016, 27.63547],
] as const) {
  test(`a short phone shows the first departure and map in both languages at ${id}`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ longitude, latitude, accuracy: 10 });
    await page.goto("/");
    await button(map(page), "Nearest stop").click();
    await expect(page).toHaveURL(`/?stop=${id}`);
    const board = panel(page);
    const first = board.locator(".departure").first();
    const pin = page.locator(".map-pin span");
    await expect(first).toBeVisible();
    for (const ne of [false, true]) {
      if (ne) await button(page, "नेपालीमा हेर्नुहोस्").click();
      await expect(board.locator(".muted-info")).toContainText(ne ? "0 मि" : "0 m");
      await page.evaluate(() => document.fonts.ready);
      await expect(first.locator(".row-text strong")).toBeInViewport({ ratio: 0.99 });
      await expect(first.locator(".eta strong")).toBeInViewport({ ratio: 0.99 });
      await expect(first.locator(".route-badge")).toBeInViewport({ ratio: 0.99 });
      await expect(first.locator(".row-text small")).toBeInViewport({ ratio: 0.99 });
      await expect(pin).toBeInViewport({ ratio: 0.99 });
      await expect(pin).toHaveText(await board.locator("h1").innerText());
      await expect
        .poll(() => pin.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThan(2);
      await expect(board.locator(".panel-body")).toHaveJSProperty("scrollTop", 0);
    }
    await first.click();
    await expect(board.locator(".vehicle-card")).toBeVisible();
  });
}

test("the short phone vehicle filter stays in sync when expanding the board", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?stop=koteshwor");
  const board = panel(page);
  const filter = board.getByRole("combobox", { name: "Vehicle type" });
  await filter.selectOption("bus");
  await expect(board.getByRole("button", { name: /^B1 Bhaktapur / })).toBeVisible();
  await expect(board.getByText(/Minibus ·/)).toHaveCount(0);
  await button(board, "Expand details").click();
  await expect(button(board, "Bus")).toHaveAttribute("aria-pressed", "true");
  await button(board, "Minibus").click();
  await button(board, "Show map").click();
  await expect(filter).toHaveValue("minibus");
  await expect(board.getByRole("button", { name: /^S1 Lagankhel / })).toBeVisible();
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await board.getByRole("combobox", { name: "सवारीको प्रकार" }).selectOption("all");
  await expect(board.getByRole("button", { name: /^B1 भक्तपुर / })).toBeVisible();
});

test("an expanded phone panel hides covered map controls and restores them on collapse", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/routes?line=B2");
  const endpoint = button(map(page), "Budhanilkantha").locator("span");
  await expect(endpoint).toBeVisible();
  const bounds = await endpoint.boundingBox();
  const search = await page.getByRole("button", { name: /Search stops/ }).boundingBox();
  expect(bounds && search && bounds.y > search.y + search.height).toBe(true);
  await button(page, "Plan trip").click();
  await expect(map(page)).toHaveCount(0);
  await expect(button(panel(page), "Show map")).toBeFocused();
  await button(page, "Skip map to travel information").focus();
  await page.keyboard.press("Tab");
  await expect(button(panel(page), "Show map")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(panel(page), "Starting stop")).toBeFocused();
  await button(panel(page), "Show map").click();
  await expect(button(map(page), "Recenter")).toBeVisible();
  await button(panel(page), "Expand details").click();
  await page.setViewportSize({ width: 640, height: 360 });
  await expect(button(map(page), "Recenter")).toBeVisible();
});

test("plan via Chabahil, inspect the first leg, swap ends and choose a direct trip", async ({
  page,
}) => {
  await page.goto("/");
  await search(page, "Sankhu");
  const trip = panel(page);
  await button(trip, "Where to?").click();
  await expect(button(trip, "Sankhu")).toBeVisible();
  await button(trip, "Where to?").click();
  await choose(page, "Aakashdhara");
  const transfer = trip.getByText("Change at Chabahil · allow 4 min");
  await expect(transfer).toBeVisible();
  await expect(trip.getByRole("heading", { name: /\d+ min · Rs 55/ })).toBeVisible();
  await expect(trip.getByRole("button", { name: /M6.*Chabahil.*Aakashdhara/ })).toBeVisible();
  await trip.getByRole("button", { name: /B8.*Sankhu.*Chabahil/ }).click();
  await expect(trip.getByRole("heading", { name: "Chabahil" })).toBeVisible();
  await expect(trip.locator(".vehicle-card")).toContainText("Change at Chabahil");
  await button(trip, "Back").click();
  await expect(transfer).toBeVisible();
  await button(trip, "Swap stops").click();
  await expect(trip.getByRole("button", { name: /M6.*Aakashdhara.*Chabahil/ })).toBeVisible();
  await expect(trip.getByRole("button", { name: /B8.*Chabahil.*Sankhu/ })).toBeVisible();
  await button(trip, "Sankhu").click();
  await choose(page, "Chabahil");
  await expect(trip.getByRole("heading", { name: /\d+ min · Rs 20/ })).toBeVisible();
  await expect(transfer).toHaveCount(0);
  await button(trip, "Clear").click();
  await expect(button(trip, "Starting stop")).toBeVisible();
  await expect(button(trip, "Where to?")).toBeVisible();
});

test("toggle map layers, zoom, drag and recenter on the selected stop", async ({ page }) => {
  await page.goto("/");
  const region = map(page);
  const layers = button(region, "Map layers");
  const vehicles = region.getByRole("button", { name: /· KTM / });
  const stops = region.getByRole("button", { name: /^Stop: / });
  const pin = button(region, "Ratna Park");
  await expect(vehicles.first()).toBeVisible();
  await layers.click();
  await button(region, "Vehicles").click();
  await expect(vehicles).toHaveCount(0);
  await expect(stops.first()).toBeVisible();
  await button(region, "Stops").click();
  await expect(stops).toHaveCount(0);
  await button(region, "Routes").click();
  await expect(button(region, "Routes")).toHaveAttribute("aria-pressed", "false");
  await expect(pin).toBeInViewport();
  for (const name of ["Routes", "Stops", "Vehicles"]) await button(region, name).click();
  await expect(vehicles.first()).toBeVisible();
  const scale = region.locator(".map-scale");
  const original = await scale.innerText();
  await button(region, "Zoom in").click();
  await expect(scale).not.toHaveText(original);
  await button(region, "Zoom out").click();
  await expect(scale).toHaveText(original);
  // On phones the zoom controls are inside the menu, so it stays open.
  await page.keyboard.press("Escape");
  await expect(layers).toHaveAttribute("aria-expanded", "false");
  const left = () => pin.evaluate((el) => el.getBoundingClientRect().left);
  const initial = await left();
  await pin.hover();
  await page.mouse.down();
  await page.mouse.move(initial + 80, await pin.evaluate((el) => el.getBoundingClientRect().top), {
    steps: 6,
  });
  await page.mouse.up();
  await expect.poll(left).toBeGreaterThan(initial + 40);
  await button(region, "Recenter").click();
  await expect.poll(left).toBeCloseTo(initial, 0);
  await expect(page).toHaveURL("/");
});

test("location selects Lagankhel on the board and as a trip origin", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.32264, latitude: 27.66708 });
  await page.goto("/");
  await button(map(page), "Nearest stop").click();
  const board = panel(page);
  await expect(board.getByRole("heading", { name: "Lagankhel" })).toBeVisible();
  await expect(board.getByText("0 m", { exact: true })).toBeVisible();
  await button(page, "Plan trip").click();
  await button(board, "Starting stop").click();
  await button(page.getByRole("dialog"), "Find my nearest stop").click();
  await expect(button(board, "Lagankhel")).toBeVisible();
  await expect(page).toHaveURL("/plan?from=lagankhel");
});

test("a denied location leaves the stop intact and permits manual search", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, failure) => {
      queueMicrotask(() => failure?.({ code: 1 } as GeolocationPositionError));
    };
  });
  await page.goto("/");
  await button(map(page), "Nearest stop").click();
  await expect(page.getByRole("status")).toContainText("Couldn’t get your location");
  await expect(panel(page).getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await search(page, "Lagankhel");
  await expect(panel(page).getByRole("heading", { name: "Lagankhel" })).toBeVisible();
  await expect(page.getByText(/Couldn’t get your location/)).toHaveCount(0);
  await page.goto("/plan?to=koteshwor");
  await button(panel(page), "Find my nearest stop").click();
  await button(page, "Choose a stop").click();
  await expect(page.getByRole("searchbox", { name: "Choose your starting stop" })).toBeFocused();
  await choose(page, "New Baneshwor");
  await expect(page).toHaveURL("/plan?from=new-baneshwor&to=koteshwor");
  await expect(page.locator(".service-notice")).toHaveCount(0);
});

test("a location outside the service area preserves the planned destination", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 83.99, latitude: 28.21 });
  await page.goto("/plan?to=sankhu");
  const trip = panel(page);
  await button(trip, "Starting stop").click();
  await button(page.getByRole("dialog"), "Find my nearest stop").click();
  await expect(page.getByRole("status")).toContainText("No stop within 5 km");
  await expect(button(trip, "Starting stop")).toBeVisible();
  await expect(button(trip, "Sankhu")).toBeVisible();
});

test("guest stop and route bookmarks survive reload and copy only on request", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  const saved = panel(page);
  await search(page, "Lagankhel");
  await button(saved, "Save").click();
  await search(page, "B8");
  await button(saved, "Save").click();
  await button(page, "Saved").click();
  const sync = saved.getByRole("link", { name: "Sign in to sync" });
  await expect(sync).toBeVisible();
  const stop = saved.getByRole("button", { name: /Lagankhel/ });
  const route = saved.getByRole("button", { name: /B8.*Chabahil.*Sankhu/ });
  await page.reload();
  await expect(stop).toBeVisible();
  await expect(route).toBeVisible();
  await sync.click();
  await button(page, "Sign up").click();
  await page.getByLabel("Username", { exact: true }).fill(`copy-${randomUUID().slice(0, 12)}`);
  const password = randomUUID();
  // Keep the disposable password out of Playwright's fill step titles.
  await page.getByLabel("Password", { exact: true }).evaluate((input: HTMLInputElement, value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, password);
  await button(page, "Create account").click();
  await page.waitForURL("/saved");
  try {
    await expect(saved.getByText(/2 guest bookmarks/)).toBeVisible();
    await expect(stop).toHaveCount(0);
    await expect(route).toHaveCount(0);
    const copy = button(saved, "Copy to my account");
    const write = page.waitForResponse("**/api/preferences");
    await copy.click();
    expect((await write).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
    await expect(copy).toHaveCount(0);
    await expect(stop).toBeVisible();
    await expect(route).toBeVisible();
  } finally {
    const deleted = await page.request.delete("/api/account", {
      headers: { Origin: new URL(baseURL as string).origin },
      data: { password },
    });
    expect(deleted.ok()).toBe(true);
  }
  await page.reload();
  await expect(sync).toBeVisible();
  await expect(stop).toBeVisible();
  await route.click();
  await button(saved, "Remove from saved").click();
  await button(saved, "Back").click();
  await expect(route).toHaveCount(0);
  await expect(stop).toBeVisible();
});

test("Nepali search and guest language persist across navigation and reload", async ({ page }) => {
  await page.goto("/");
  await search(page, "लगनखेल");
  const board = panel(page);
  await expect(board.getByRole("heading", { name: "Lagankhel" })).toBeVisible();
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await expect(board.getByRole("heading", { name: "लगनखेल" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ne");
  await expect(board.getByRole("heading", { name: "अब छुट्ने सवारी" })).toBeVisible();
  await page.getByRole("button", { name: /बिसौनी, मार्ग वा सवारी खोज्नुहोस्/ }).click();
  await choose(page, "Koteshwor");
  await expect(board.getByRole("heading", { name: "कोटेश्वर" })).toBeVisible();
  await button(board, "कहाँसम्म?").click();
  await expect(board.getByRole("heading", { name: "यात्रा योजना" })).toBeVisible();
  await button(page, "Switch to English").click();
  await expect(button(board, "Koteshwor")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
