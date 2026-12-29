import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  along,
  type Direction,
  EXPIRE_MS,
  FRESH_MS,
  indexNetwork,
  type Line,
  type Network,
  type Snapshot,
  type TrackedVehicle,
} from "../packages/transit/src";

const button = (parent: Page | Locator, name: string) =>
  parent.getByRole("button", { name, exact: true });
const panel = (page: Page) => page.getByRole("complementary");

test("choose a destination first and compare boarding directions from Babar Mahal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/");
  const trip = panel(page);
  await button(page, "Plan trip").click();
  await button(trip, "Where to?").click();
  const search = page.getByRole("searchbox");
  await search.fill("Naya Baneshwar");
  await search.press("Enter");
  await expect(page).toHaveURL("/plan?to=new-baneshwor");
  await expect(trip.getByRole("heading", { name: "Direct to New Baneshwor" })).toBeVisible();
  await expect(button(trip, "Direct (56)")).toHaveAttribute("aria-pressed", "true");
  await trip.getByRole("button", { name: /^Babar Mahal .*Direct/ }).click();
  await expect(page).toHaveURL("/plan?from=babar-mahal&to=new-baneshwor&direct=true");
  await expect(trip.getByRole("heading", { name: "5 direct routes" })).toBeVisible();
  const guide = page.getByRole("dialog");
  for (const [code, sign, next] of [
    ["B1", "Bhaktapur", "New Baneshwor"],
    ["B12", "Banepa Tindobato", "Buddhanagar"],
    ["B15", "Tribhuvan Airport", "Buddhanagar"],
    ["B20", "Panauti", "Buddhanagar"],
    ["B21", "Dhulikhel", "Buddhanagar"],
  ]) {
    const line = trip.getByRole("region", { name: `${code} · ${sign}` });
    const departures = line.getByRole("button", { name: /KTM .*Departs .*Arrives/ });
    await expect(departures.first()).toBeVisible();
    await button(line, `Where to board · ${code} · Babar Mahal`).click();
    await expect(guide).toContainText(`Towards ${sign}`);
    await expect(guide).toContainText(`Next: ${next}`);
    await button(guide, "Close").click();
  }
});

test("browse departures from a saved stop, compare six lines and reverse the trip", async ({
  page,
}) => {
  await page.goto("/?stop=koteshwor");
  const trip = panel(page);
  await button(trip, "Save").click();
  await button(page, "Plan trip").click();
  await expect(trip.getByRole("heading", { name: "Saved and recent" })).toBeVisible();
  await trip.getByRole("button", { name: /^Koteshwor / }).click();
  await expect(button(trip, "Koteshwor")).toBeVisible();
  // Tinkune is in the third batch of direct destinations.
  const more = trip.getByRole("button", { name: /^Show more stops/ });
  await more.scrollIntoViewIfNeeded();
  await expect(more).toHaveText("Show more stops (16)");
  await more.scrollIntoViewIfNeeded();
  await expect(trip.getByRole("button", { name: /^Tinkune .*Direct/ })).toBeVisible();
  await trip.getByRole("button", { name: /^Tinkune / }).click();
  await expect(page).toHaveURL("/plan?from=koteshwor&to=tinkune&direct=true");
  await expect(trip.getByRole("heading", { name: "6 direct routes" })).toBeVisible();
  for (const [code, end] of [
    ["B1", "Ratna Park"],
    ["B4", "Tribhuvan Airport"],
    ["B5", "Gongabu"],
    ["B12", "Ratna Park"],
    ["B20", "Ratna Park"],
    ["B21", "Ratna Park"],
  ]) {
    const line = trip.getByRole("region", { name: `${code} · ${end}` });
    await expect(line.getByRole("button", { name: /KTM .*Departs .*Arrives/ })).toHaveCount(2);
    await expect(button(line, `Where to board · ${code} · Koteshwor`)).toBeVisible();
  }
  const route = trip.getByRole("region", { name: "B1 · Ratna Park" });
  await button(route, "Where to board · B1 · Koteshwor").click();
  const guide = page.getByRole("dialog");
  await expect(guide).toContainText("Towards Ratna Park");
  await expect(guide).toContainText("Next: Tinkune");
  await expect(guide).not.toContainText("Bhaktapur");
  await button(guide, "Close").click();
  await route.getByRole("button", { name: /more vehicles/ }).click();
  await button(route, "Fewer vehicles").press("Enter");
  await expect(route.getByRole("button", { name: /KTM .*Departs/ })).toHaveCount(2);
  await route.getByRole("button", { name: /more vehicles/ }).press("Enter");
  await page.keyboard.press("Tab");
  await expect(route.getByRole("button", { name: /KTM .*Departs/ }).nth(2)).toBeFocused();
  const later = route.getByRole("button", { name: /After turnaround/ }).first();
  const selected = await later.getAttribute("data-item");
  await later.click();
  await expect(page).toHaveURL(/boarding=koteshwor/);
  await expect(trip.getByText(/Board at Koteshwor/)).toBeVisible();
  await expect(trip.locator(".vehicle-card")).toContainText("Get off at Tinkune");
  await expect(trip.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await button(trip, "Back").click();
  await expect(button(route, "Fewer vehicles")).toHaveAttribute("aria-expanded", "true");
  await expect(route.locator(`[data-item="${selected}"]`)).toBeFocused();
  await button(trip, "Swap stops").click();
  await expect(page).toHaveURL("/plan?from=tinkune&to=koteshwor&direct=true");
  for (const name of [
    "B1 · Bhaktapur",
    "B4 · Kalanki",
    "B5 · Koteshwor",
    "B12 · Banepa Tindobato",
    "B20 · Panauti",
    "B21 · Dhulikhel",
  ]) {
    await expect(trip.getByRole("region", { name })).toBeVisible();
  }
  await expect(route).toHaveCount(0);
});

test("a nearby origin keeps stop names tappable on the phone map with the stop layer off", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.33553, latitude: 27.68822 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  await button(map, "Map layers").click();
  await button(map, "Stops").click();
  await button(map, "Map layers").click();
  await button(page, "Plan trip").click();
  const trip = panel(page);
  await button(trip, "Find my nearest stop").click();
  await expect(button(trip, "New Baneshwor")).toBeVisible();
  await button(trip, "Pick a stop on map").click();
  await expect(map.locator(".map-bus")).toHaveCount(0);
  const label = button(map, "Stop: Shantinagar").getByText("Shantinagar");
  await expect(label).toBeInViewport();
  await label.click();
  await expect(page).toHaveURL("/plan?from=new-baneshwor&to=shantinagar");
  await expect(trip.getByRole("region", { name: "B1 · Bhaktapur" })).toBeVisible();
  await button(trip, "Show map").click();
  await button(map, "Map layers").click();
  await expect(button(map, "Stops")).toHaveAttribute("aria-pressed", "false");
});

test("the full list and destination search distinguish a transfer on a narrow bilingual phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?stop=sankhu");
  const trip = panel(page);
  await button(trip, "Where to?").click();
  await expect(button(trip, "Sankhu")).toBeVisible();
  await expect(trip.getByText("Aakashdhara")).toHaveCount(0);
  await button(trip, "All stops").click();
  const connection = trip.getByRole("button", { name: /^Aakashdhara .*No direct ride/ });
  await expect(connection).toBeVisible();
  await page.getByRole("button", { name: /Search destinations from Sankhu/ }).click();
  const search = page.getByRole("searchbox");
  await search.fill("Sankhu");
  await expect(page.getByRole("dialog").getByText("No results")).toBeVisible();
  await search.fill("Akashdhara");
  await expect(page.getByRole("dialog")).toContainText("No direct ride");
  await button(page.getByRole("dialog"), "Close").click();
  await connection.click();
  await expect(trip.getByText("No direct ride · 1 change")).toBeVisible();
  await expect(trip.getByText("Change at Chabahil · allow 4 min")).toBeVisible();
  const legs = trip.getByRole("button", { name: /KTM \d+/ });
  await expect(legs).toHaveCount(2);
  await expect(legs.first()).toHaveAccessibleName(/^B8 Sankhu to Chabahil Towards Chabahil /);
  await expect(legs.last()).toHaveAccessibleName(
    /^M6 Chabahil to Aakashdhara Towards Aakashdhara /,
  );
  await expect(button(trip, "Where to board · B8 · Sankhu")).toBeVisible();
  await expect(button(trip, "Where to board · M6 · Chabahil")).toBeVisible();
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await expect(trip).toContainText("सिधा सवारी छैन");
  await expect(legs.first()).toHaveAccessibleName(/^B8 साँखुदेखि चाबहिलसम्म गन्तव्य चाबहिल /);
  await expect(legs.last()).toHaveAccessibleName(/^M6 चाबहिलदेखि आकाशधारासम्म गन्तव्य आकाशधारा /);
  await button(trip, "कहाँ चढ्ने? · M6 · चाबहिल").click();
  const guide = page.getByRole("dialog");
  await expect(guide.getByRole("heading", { name: "चाबहिल" })).toBeVisible();
  await button(guide, "बन्द").click();
  await button(trip, "हटाउनुहोस्").click();
  await button(trip, "सुरु बिसौनी").click();
  await search.fill("नयाँ बानेश्वर");
  await search.press("Enter");
  await trip.getByRole("button", { name: /^कोटेश्वर .*सिधा/ }).click();
  const first = trip.getByRole("button", { name: /KTM .*छुट्ने समय/ }).first();
  await expect(first).toBeInViewport();
  await expect(first).toContainText("पुग्ने समय");
  expect(await trip.locator(".panel-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.getByRole("region", { name: "यातायात नक्सा" })).toBeVisible();
  await first.click();
  await expect(trip.locator(".vehicle-card")).toContainText("सवारी आईडी");
});

test("the interchange on the map opens the connecting ride and keeps both ends of the trip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const path = "/plan?from=sankhu&to=aakashdhara";
  await page.goto(path);
  const trip = panel(page);
  await expect(trip.locator(".leg-time")).toHaveCount(2);
  const map = page.getByRole("region", { name: "Transit map" });
  const label = button(map, "Change at Chabahil · M6").getByText("Chabahil");
  await expect(label).toBeInViewport();
  await label.click();
  const card = trip.locator(".vehicle-card");
  await expect(card).toContainText("Board at Chabahil");
  await expect(card).toContainText("Get off at Aakashdhara");
  await button(trip, "Back").click();
  await expect(page).toHaveURL(path);
  await button(trip, "Swap stops").click();
  await button(trip, "Show map").click();
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  const change = button(page, "चाबहिल · B8 मा बदल्नुहोस्");
  await expect(change.getByText("चाबहिल")).toBeInViewport();
  await change.press("Enter");
  await expect(card).toContainText("चढ्ने बिसौनी चाबहिल");
  await expect(card).toContainText("ओर्लने बिसौनी साँखु");
  await button(trip, "पछाडि").click();
  await expect(page).toHaveURL("/plan?from=aakashdhara&to=sankhu");
});

function vehicle(
  line: Line,
  id: string,
  recordedAt: number,
  distance = 0,
  direction: Direction = 1,
): TrackedVehicle {
  return {
    id,
    name: `Valley ${id}`,
    direction,
    recordedAt,
    distance,
    routeId: line.route.id,
    speed: line.route.speed,
    offRoute: false,
    ...along(line, distance),
  };
}

async function serve(page: Page, network: Network, snapshot: Snapshot) {
  await page.clock.install();
  await page.route("**/api/network", (r) => r.fulfill({ json: network }));
  await page.route("**/api/live", (r) => r.fulfill({ json: snapshot }));
}

test("Track follows the selected run through boarding, last stop, diversion and arrival", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const at = (stop: string) => line.offsets[line.route.stops.indexOf(stop)];
  const time = Date.now();
  const snapshot: Snapshot = {
    time,
    networkVersion: network.version,
    vehicles: [vehicle(line, "east", time, at("new-baneshwor") - 100)],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=new-baneshwor&to=koteshwor");
  const trip = panel(page);
  await trip.getByRole("button", { name: /^Track B1 .*Departs/ }).click();
  const card = trip.locator(".vehicle-card");
  const left = card.locator(".stops-left");
  const report = async (distance: number, speed = 20, offRoute = false) => {
    snapshot.time += 5000;
    snapshot.vehicles = [{ ...vehicle(line, "east", snapshot.time, distance), speed, offRoute }];
    await page.clock.fastForward(5100);
  };
  await expect(card).toContainText("Board at New Baneshwor");
  await expect(left).toHaveCount(0);
  // A moving fix just beyond the stop can be GPS drift within the boarding area.
  await report(at("new-baneshwor") + 12);
  await expect(card).not.toContainText("Board at New Baneshwor");
  await expect(left).toHaveCount(0);
  await report(at("new-baneshwor") + 60);
  await expect(left).toHaveText("3 stops left");
  await report(at("tinkune") + 70);
  await expect(left).toContainText("prepare to get off");
  await report(at("koteshwor") - 20, 0, true);
  await expect(card).toContainText("Off route");
  await expect(left).toHaveCount(0);
  await report(at("koteshwor") - 10, 0);
  await expect(left).toContainText("wait for a full stop");
  await expect(card).toContainText("Near Koteshwor");
  await report(at("koteshwor") + 12);
  await expect(card.locator(".alight-selection .whitespace-nowrap")).toHaveCount(0);
  await expect(left).toContainText("wait for a full stop");
  await expect(card).not.toContainText("Vehicle has passed");
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await expect(left).toContainText("सवारी रोकिएपछि मात्र ओर्लनुहोस्");
  await report(at("koteshwor") + 60);
  await expect(card).toContainText("सवारीले कोटेश्वर पार गरिसक्यो");
  await expect(left).toHaveCount(0);
});

test("a stalled GPS request cannot extend either expiry deadline", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const time = Date.now();
  const age = FRESH_MS - 7000;
  const snapshot = {
    time,
    networkVersion: network.version,
    vehicles: [vehicle(line, "delayed", time - age)],
  };
  await serve(page, network, snapshot);
  await page.clock.pauseAt(time + 30_000);
  await page.goto("/routes?line=B1&vehicle=delayed", { waitUntil: "networkidle" });
  await page.clock.runFor(100);
  const trip = panel(page);
  const pending = Promise.withResolvers<void>();
  await page.route("**/api/live", async (r) => {
    await pending.promise;
    await r.abort();
  });
  try {
    await Promise.all([page.waitForRequest("**/api/live"), page.clock.runFor(6000)]);
    await expect(trip.locator(".ride-progress")).toBeVisible();
    await page.clock.runFor(1100);
    await expect(trip).toContainText("Signal delayed. Last position only.");
    await expect(trip.locator(".ride-progress")).toHaveCount(0);
    await page.clock.fastForward(EXPIRE_MS - FRESH_MS);
    await page.clock.runFor(100);
    await expect(trip).toContainText("Vehicle signal unavailable");
    await expect(trip.locator(".vehicle-card")).toHaveCount(0);
  } finally {
    pending.resolve();
  }
});

test.describe("Kathmandu time on a phone set to another region", () => {
  test.use({ locale: "ja-JP", timezoneId: "America/Los_Angeles" });

  test("Nepali boarding and arrival times cross midnight on the same ride", async ({ page }) => {
    const network: Network = await (await page.request.get("/api/network")).json();
    network.demo = false;
    const line = indexNetwork(network).lines.get("B1");
    if (!line) throw new Error("Missing B1");
    const stop = line.offsets[line.route.stops.indexOf("babar-mahal")];
    const time = Date.UTC(2026, 0, 1, 18, 14);
    await serve(page, network, {
      networkVersion: network.version,
      time,
      vehicles: [{ ...vehicle(line, "night", time, stop), speed: 0 }],
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/plan?from=babar-mahal&to=new-baneshwor&direct=true");
    const ride = panel(page).getByRole("button", { name: /Valley night/ });
    await expect(ride).toContainText("Departs 11:59 PM");
    await expect(ride).toContainText("Arrives 12:02 AM");
    await button(page, "नेपालीमा हेर्नुहोस्").click();
    await expect(ride).toContainText("छुट्ने समय ११:५९ अपराह्न");
    await expect(ride).toContainText("पुग्ने समय १२:०२ पूर्वाह्न");
    await ride.click();
    const card = panel(page).locator(".vehicle-card");
    await expect(card.locator(".boarding-selection")).toContainText("११:५९ अपराह्न");
    await expect(card.locator(".alight-selection")).toContainText("१२:०२ पूर्वाह्न");
    await button(page, "Switch to English").click();
    await expect(card.locator(".alight-selection")).toContainText("12:02 AM");
  });
});

test("compare first rides to Jagati without promising a connection to Nagarkot", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const bus = indexNetwork(network).lines.get("B12");
  if (!bus) throw new Error("Missing Banepa bus");
  const stop = bus.offsets[bus.route.stops.indexOf("koteshwor")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(bus, "near", time, stop - 320),
      vehicle(bus, "later", time, stop - 1300),
      vehicle(bus, "opposite", time, stop + 300, -1),
      vehicle(bus, "passed", time, stop + 100),
    ],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 568 });
  const path = "/plan?from=koteshwor&to=nagarkot";
  await page.goto(path);
  const trip = panel(page);
  // The nominal journey uses B9. Only B12 has departures to the same change.
  await expect(trip.getByRole("status")).toContainText("No live estimate for the full trip");
  await expect(trip.locator(".leg-time")).toHaveCount(0);
  await expect(trip.locator(".leg .route-badge")).toHaveText(["B9", "S6"]);
  await expect(page.locator(".map-count")).toContainText("2 approaching");
  const first = trip.getByRole("button", { name: /First ride to Jagati/ });
  await expect(first).toContainText("Valley near");
  await first.press("Enter");
  const list = page.getByRole("dialog", { name: "First ride to Jagati" });
  await expect(list).toContainText("Check onward service before boarding");
  const service = list.getByRole("region", { name: "B12 · Banepa Tindobato" });
  await expect(service).toContainText("Rs 55");
  await expect(service.getByRole("button", { name: /Valley .*Departs/ })).toHaveCount(2);
  const guide = button(service, "Where to board · B12 · Koteshwor");
  await guide.press("Enter");
  const boarding = page.getByRole("dialog", { name: "Where to board" });
  await expect(boarding).toContainText("Next: Jadibuti");
  // Losing GPS moves the B12 section below B9. The guide must stay modal
  // while its original button moves, even on a short phone.
  snapshot.time += FRESH_MS + 1;
  await page.clock.fastForward(5100);
  await expect(service).toContainText("No departure estimate");
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  await expect(button(boarding, "Close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(boarding).toHaveCount(0);
  await expect(guide).toBeFocused();
  await expect(list).not.toContainText("Valley");
  snapshot.vehicles = [vehicle(bus, "later", snapshot.time, stop - 500)];
  await page.clock.fastForward(5100);
  await service.getByRole("button", { name: /Valley later Departs/ }).click();
  const card = trip.locator(".vehicle-card");
  await expect(card).toContainText("Board at Koteshwor");
  await expect(card).toContainText("Change at Jagati");
  await button(card, "Rides from here · Jagati").click();
  await expect(page).toHaveURL("/plan?from=jagati&to=nagarkot");
  await page.goBack();
  await button(trip, "Back").click();
  await expect(page).toHaveURL(path);
  await expect(first).toContainText("Valley later");
});

async function selectBusWithSuggestions(page: Page) {
  const network: Network = await (await page.request.get("/api/network")).json();
  const line = indexNetwork(network).lines.get("B12");
  if (!line) throw new Error("Missing Banepa bus");
  const time = Date.now();
  const box = "12345678-1234-4321-8123-123456789abc";
  const bus = vehicle(line, "blue", time);
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [{ ...bus, suggestionBox: box }],
  };
  await serve(page, network, snapshot);
  let routeId = bus.routeId;
  await page.route("**/api/suggestions/blue", (route) =>
    route.fulfill({
      json: { id: box, vehicle: { id: bus.id, name: bus.name, routeId }, office: null },
    }),
  );
  await page.setViewportSize({ width: 320, height: 480 });
  const plan = "/plan?from=koteshwor&to=nagarkot";
  await page.goto(plan);
  await panel(page)
    .getByRole("button", { name: /First ride to Jagati/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Valley blue Departs/ })
    .click();
  const card = panel(page).locator(".vehicle-card");
  await expect(card).toContainText("Change at Jagati");
  const ride = page.url();
  const link = card.getByRole("link", { name: "Leave a private suggestion" });
  const address = `/suggest?vehicle=blue&box=${box}`;
  await expect(link).toHaveAttribute("href", address);
  return {
    plan,
    ride,
    card,
    link,
    address,
    snapshot,
    reassign: () => {
      routeId = "B1";
    },
  };
}

async function holdRequest(page: Page, path: string) {
  const release = Promise.withResolvers<void>();
  await page.route(
    path,
    async (route) => {
      await release.promise;
      await route.fallback();
    },
    { times: 1 },
  );
  return release.resolve;
}

test("a private suggestion returns to the selected bus and onward stop", async ({ page }) => {
  const { plan, ride, card, link, address, reassign } = await selectBusWithSuggestions(page);
  await link.press("Enter");
  await expect(page).toHaveURL(address);
  const field = page.getByLabel("Your note", { exact: true });
  await expect(page.getByRole("heading", { name: "Leave a suggestion" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
  await field.fill("Test draft");
  await page.reload();
  await expect(field).toHaveValue("");
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(
    /koteshwor|jagati|nagarkot|Test draft/,
  );
  // The reload emptied the live cache. Restore the card when the first fix arrives.
  const release = await holdRequest(page, "**/api/live");
  try {
    await page.getByRole("banner").getByText("Back", { exact: true }).press("Enter");
    await expect(page).toHaveURL(ride);
    await expect(panel(page).locator(".line-title h1")).toBeFocused();
  } finally {
    release();
  }
  await expect(card).toBeFocused();
  await expect(card.locator(".alight-selection")).toBeInViewport({ ratio: 0.9 });
  await expect(card).toContainText("Board at Koteshwor");
  await expect(card).toContainText("Change at Jagati");
  // Returning uses the original entry. Back should reach the plan in one step.
  await page.goBack();
  await expect(page).toHaveURL(plan);
  await page.goForward();
  await expect(page).toHaveURL(ride);
  reassign();
  await link.click();
  await expect(page.getByRole("heading", { name: "Suggestion box unavailable" })).toBeFocused();
  await expect(field).toHaveCount(0);
  await button(page, "Back to vehicle").click();
  await expect(page).toHaveURL(ride);
  await expect(card).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.locator(".boarding-help")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(card, "Rides from here · Jagati")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/plan?from=jagati&to=nagarkot");
});

test("returning after a missed poll waits for GPS before offering boarding again", async ({
  page,
}) => {
  const { ride, card, link, snapshot } = await selectBusWithSuggestions(page);
  await link.click();
  await expect(page.getByLabel("Your note", { exact: true })).toBeVisible();
  await page.clock.fastForward(6000);
  snapshot.time += 6000;
  snapshot.vehicles[0].recordedAt = snapshot.time;
  snapshot.vehicles[0].offRoute = true;
  const release = await holdRequest(page, "**/api/live");
  try {
    await Promise.all([page.waitForRequest("**/api/live"), button(page, "Back").click()]);
    await expect(page).toHaveURL(ride);
    await expect(button(panel(page), "Rides from here · Jagati")).toBeVisible();
    await expect(card.locator(".boarding-selection")).toHaveCount(0);
    await expect(page.locator(".map-bus.active")).toHaveCount(0);
    await expect(panel(page).getByText("Checking GPS…")).toBeInViewport({ ratio: 1 });
    await expect(panel(page)).not.toContainText("Vehicle signal unavailable");
    await expect(panel(page).locator(".line-title h1")).toBeFocused();
  } finally {
    release();
  }
  await expect(card).toBeFocused();
  await expect(card).toContainText("Off route. Predictions paused.");
  await expect(card).not.toContainText("Board at Koteshwor");
  await expect(button(card, "Rides from here · Jagati")).toBeVisible();
});

function setVisible(page: Page, visible: boolean) {
  return page.evaluate((show) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: !show });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: show ? "visible" : "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  }, visible);
}

for (const interruption of ["switching apps", "losing the connection"]) {
  test(`a missed poll after ${interruption} waits for GPS on the open trip`, async ({ page }) => {
    const { ride, card, snapshot } = await selectBusWithSuggestions(page);
    const hide = interruption === "switching apps";
    // Tab scrolls the whole guide button into view, even while the phone
    // panel is resizing from the trip list to the selected vehicle.
    await expect(card).toBeFocused();
    await page.keyboard.press("Tab");
    const guide = card.locator(".boarding-help");
    await expect(guide).toBeFocused();
    await expect(guide).toBeInViewport({ ratio: 0.98 });
    if (hide) {
      // Leave in the middle of a poll. A response to that request cannot
      // tell us about a withdrawal that happened while the page was hidden.
      const finish = await holdRequest(page, "**/api/live");
      try {
        await Promise.all([page.waitForRequest("**/api/live"), page.clock.fastForward(5100)]);
        await setVisible(page, false);
        await page.clock.fastForward(6000);
      } finally {
        finish();
      }
    } else await page.context().setOffline(true);
    await page.clock.fastForward(hide ? 2500 : 8000);
    await expect(card).toContainText("Board at Koteshwor");
    if (!hide) await expect(page.getByText(/Updates paused/)).toBeVisible();
    await expect(guide).toBeFocused();
    await expect(guide).toBeInViewport({ ratio: 0.98 });
    snapshot.time += hide ? 13_600 : 8000;
    snapshot.vehicles = [];
    const release = await holdRequest(page, "**/api/live");
    try {
      await Promise.all([
        page.waitForRequest("**/api/live"),
        hide ? setVisible(page, true) : page.context().setOffline(false),
      ]);
      await expect(panel(page).getByText("Checking GPS…")).toBeInViewport();
      await expect(card).toHaveCount(0);
      await expect(page.locator(".map-bus.active")).toHaveCount(0);
      await expect(panel(page).locator(".line-title h1")).toBeFocused();
      await expect(button(panel(page), "Rides from here · Jagati")).toBeVisible();
    } finally {
      release();
    }
    await expect(panel(page).getByText("Vehicle signal unavailable")).toBeInViewport();
    await expect(panel(page).locator(".line-title h1")).toBeFocused();
    await expect(page).toHaveURL(ride);
    await expect(card).toHaveCount(0);
    await button(panel(page), "Rides from here · Jagati").click();
    await expect(page).toHaveURL("/plan?from=jagati&to=nagarkot");
  });
}

test("a failed suggestion form download keeps the ride and can be retried", async ({ page }) => {
  const { ride, card, address } = await selectBusWithSuggestions(page);
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  const link = card.getByRole("link", { name: "निजी सुझाव दिनुहोस्" });
  // Block the on-demand download before the form can even check its recipient.
  await page.route("**/*.js", (route) => route.abort());
  await link.click();
  await expect(page).toHaveURL(address);
  await expect(page.getByRole("heading", { name: "सुझाव फारम खोल्न सकिएन" })).toBeFocused();
  await button(page, "सवारीमा फर्कनुहोस्").click();
  await expect(page).toHaveURL(ride);
  await expect(card).toBeFocused();
  await expect(card).toContainText("जगातीमा बदल्नुहोस्");
  await link.click();
  await expect(button(page, "फेरि प्रयास गर्नुहोस्")).toBeVisible();
  await page.unroute("**/*.js");
  await button(page, "फेरि प्रयास गर्नुहोस्").click();
  await expect(page.getByLabel("तपाईंको सुझाव", { exact: true })).toHaveValue("");
  await button(page, "पछाडि").click();
  await expect(page).toHaveURL(ride);
  await expect(card).toContainText("जगातीमा बदल्नुहोस्");
});

test("a rider can go back while the form or its recipient is loading", async ({ page }) => {
  const { ride, card, link, address } = await selectBusWithSuggestions(page);
  for (const path of ["**/assets/Suggest-*.js", "**/api/suggestions/blue"]) {
    const release = await holdRequest(page, path);
    try {
      await Promise.all([page.waitForRequest(path), link.click()]);
      await expect(page).toHaveURL(address);
      await expect(page.getByRole("status")).toHaveText("Loading Aayo…");
      await button(page, "Back").click();
      await expect(page).toHaveURL(ride);
      await expect(card).toBeFocused();
      await expect(card).toContainText("Change at Jagati");
    } finally {
      release();
    }
  }
  await link.click();
  await expect(page.getByLabel("Your note", { exact: true })).toHaveValue("");
  await button(page, "Back").click();
  await expect(page).toHaveURL(ride);
});

test("the first ride list stays at the chosen change when a direct departure appears", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const index = indexNetwork(network);
  const bus = index.lines.get("B8");
  const minibus = index.lines.get("S9");
  if (!bus || !minibus) throw new Error("Missing Sankhu connection");
  const stop = bus.offsets[bus.route.stops.indexOf("jorpati")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(bus, "bus", time, stop - 700)],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/plan?from=jorpati&to=pangrebas");
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  const trip = panel(page);
  const first = trip.getByRole("button", { name: /साँखुसम्मको पहिलो सवारी/ });
  await first.click();
  const list = page.getByRole("dialog", { name: "साँखुसम्मको पहिलो सवारी" });
  await expect(list).toContainText("Valley bus");
  snapshot.time += 5000;
  snapshot.vehicles.push(vehicle(minibus, "through", snapshot.time));
  await page.clock.fastForward(5100);
  await expect(list.getByRole("status")).toContainText("पूरै यात्रा");
  // The new S9 also reaches Sankhu. The open comparison still ends there.
  await expect(list.getByRole("region", { name: /S9 ·/ })).toContainText("6 बिसौनी");
  await button(list, "बन्द").click();
  await expect(first).toHaveCount(0);
  await expect(trip.locator(".trip-meta")).toBeFocused();
  await expect(trip.getByRole("status")).toContainText("Valley through");
  await expect(trip.getByRole("region", { name: /S9 ·/ })).toContainText("8 बिसौनी");
});

test("an open boarding guide stays above a direct list when departures reorder", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const bus = indexNetwork(network).lines.get("B12");
  if (!bus) throw new Error("Missing Banepa bus");
  const stop = bus.offsets[bus.route.stops.indexOf("koteshwor")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(bus, "near", time, stop - 320)],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=koteshwor&to=jagati&direct=true");
  const trip = panel(page);
  const codes = trip.locator(".direct-service > .leg-button .route-badge");
  await expect(codes).toHaveText(["B12", "B9", "B20", "B21"]);
  const guide = button(trip, "Where to board · B12 · Koteshwor");
  await guide.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Next: Jadibuti");
  snapshot.time += FRESH_MS + 1;
  await page.clock.fastForward(5100);
  await expect(codes).toHaveText(["B9", "B12", "B20", "B21"]);
  await expect(page.locator("dialog:modal")).toHaveCount(1);
  await expect(button(dialog, "Close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(guide).toBeFocused();
});

test("continue from the interchange after the first bus has left the starting stop", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const index = indexNetwork(network);
  const bus = index.lines.get("B15");
  const tempo = index.lines.get("T1");
  if (!bus || !tempo) throw new Error("Missing Maitighar connection");
  const start = bus.offsets[bus.route.stops.indexOf("babar-mahal")];
  const change = bus.offsets[bus.route.stops.indexOf("maitighar")];
  const boarding = tempo.offsets[tempo.route.stops.indexOf("maitighar")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(bus, "bus", time, start + 100, -1),
      vehicle(tempo, "tempo", time, boarding - 1640),
    ],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 568 });
  const path = "/plan?from=babar-mahal&to=thapathali";
  await page.goto(path);
  const trip = panel(page);
  await expect(trip.locator(".leg-time")).toHaveCount(2);
  await trip.getByRole("button", { name: /B15 .*Valley bus/ }).click();
  const card = trip.locator(".vehicle-card");
  await expect(card).toContainText("Board at Babar Mahal");
  snapshot.time += 136_246;
  snapshot.vehicles = [
    { ...vehicle(bus, "bus", snapshot.time, change, -1), speed: 0 },
    vehicle(tempo, "tempo", snapshot.time, boarding - 1100),
  ];
  await page.clock.fastForward(5100);
  await expect(card).not.toContainText("Board at");
  await expect(card).toContainText("Change at Maitighar");
  const onward = button(trip, "Rides from here · Maitighar");
  await expect(onward).toBeInViewport({ ratio: 1 });
  await onward.click();
  const remaining = "/plan?from=maitighar&to=thapathali";
  await expect(page).toHaveURL(remaining);
  const ride = trip.getByRole("button", { name: /Valley tempo Departs/ });
  await expect(ride).toBeVisible();
  await page.goBack();
  await expect(card).toContainText("Change at Maitighar");
  await button(trip, "Back").click();
  await expect(page).toHaveURL(path);
  // The original itinerary no longer has a first bus. Only the rider can
  // say they are already at the change and ready to board there.
  await expect(trip.getByRole("status")).toContainText("No live estimate for the full trip");
  await expect(trip.locator(".leg-time")).toHaveCount(0);
  const secondLeg = trip.getByRole("button", { name: /^T1 Maitighar to Thapathali/ });
  await secondLeg.click();
  await expect(onward).toBeVisible();
  await expect(card).toHaveCount(0);
  await button(trip, "Back").click();
  // Both the detail and the itinerary have a “Rides from here” button.
  // Wait for history traversal and the original leg before pressing Enter.
  await expect(page).toHaveURL(path);
  await expect(secondLeg).toBeFocused();
  await expect(secondLeg).toBeInViewport({ ratio: 0.99 });
  await onward.press("Enter");
  await expect(page).toHaveURL(remaining);
  await ride.click();
  await expect(card).toContainText("Board at Maitighar");
  await expect(card).toContainText("Get off at Thapathali");
  await expect(onward).toHaveCount(0);
});

test("a planned change survives a terminal turn and loss of the vehicle signal", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B8");
  if (!line) throw new Error("Missing Sankhu bus");
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "east", time, 100)],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto(
    "/plan?from=sankhu&to=aakashdhara&line=B8&vehicle=east&reverse=true&boarding=sankhu&alight=chabahil",
  );
  const trip = panel(page);
  await expect(trip).toContainText("Selected trip no longer active");
  await expect(trip).not.toContainText("Change at Chabahil");
  await expect(button(trip, "Rides from here · Chabahil")).toBeVisible();
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  await expect(trip.getByText("Vehicle signal unavailable")).toBeInViewport({ ratio: 1 });
  await expect(button(trip, "Rides from here · Chabahil")).toBeInViewport({ ratio: 1 });
  await expect(button(trip, "Other departures")).toHaveCount(0);
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await expect(trip.getByText("सवारीको स्थान उपलब्ध छैन")).toBeInViewport({ ratio: 1 });
  await expect(button(trip, "यहाँबाट जाने सवारी · चाबहिल")).toBeInViewport({ ratio: 1 });
  await button(trip, "यहाँबाट जाने सवारी · चाबहिल").click();
  await expect(page).toHaveURL("/plan?from=chabahil&to=aakashdhara");
  await expect(trip.getByRole("region", { name: "M6 · आकाशधारा" })).toBeVisible();
  await expect(trip.locator(".direct-ride")).toHaveCount(0);
});

test("a diversion keeps the selected direction and both stops on the full route", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("T1");
  if (!line) throw new Error("Missing tempo route");
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "tempo", time, 2400, -1)],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=maitighar&to=ratna-park&direct=true");
  const trip = panel(page);
  const card = trip.locator(".vehicle-card");
  await trip.getByRole("button", { name: /Valley tempo Departs/ }).click();
  await expect(card).toContainText("Board at Maitighar");
  await expect(card).toContainText("Get off at Ratna Park");
  snapshot.time += 10_000;
  snapshot.vehicles = [
    {
      ...vehicle(line, "tempo", snapshot.time, 694),
      offRoute: true,
      point: [85.315088, 27.699767],
    },
    vehicle(line, "next", snapshot.time, 2600, -1),
  ];
  await page.clock.fastForward(5100);
  await expect(card).toContainText("Off route. Predictions paused.");
  await expect(card).not.toContainText(/Board at|Get off at|Selected trip no longer active/);
  await expect(trip.locator(".timeline-row .eta")).toHaveCount(0);
  const sign = trip.getByRole("heading", { name: "Ratna Park" });
  await expect(sign).toBeVisible();
  await expect(trip.locator(".timeline-row strong")).toHaveText(
    line.stops.map((stop) => stop.name).reverse(),
  );
  await button(card, "Show full route").click();
  await expect(sign).toBeVisible();
  await button(trip, "Vehicles (2)").click();
  const replacement = trip.getByRole("button", { name: /Valley next/ });
  await expect(replacement).toContainText("Board at Maitighar");
  await replacement.click();
  await expect(card).toHaveAccessibleName("Valley next");
  await expect(card).toContainText("Get off at Ratna Park");
});

test("a delayed or diverted bus offers other departures for the same change", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const index = indexNetwork(network);
  const bus = index.lines.get("B15");
  const tempo = index.lines.get("T1");
  if (!bus || !tempo) throw new Error("Missing Maitighar connection");
  const start = bus.offsets[bus.route.stops.indexOf("babar-mahal")];
  const time = Date.now();
  const selected = vehicle(bus, "first", time, start + 225, -1);
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [selected, vehicle(tempo, "tempo", time, 100)],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/plan?from=babar-mahal&to=thapathali");
  const trip = panel(page);
  await trip.getByRole("button", { name: /B15 .*Valley first/ }).click();
  const card = trip.locator(".vehicle-card");
  const other = button(card, "Other departures");
  const onward = button(trip, "Rides from here · Maitighar");
  await expect(card).toContainText("Board at Babar Mahal");
  await expect(other).toHaveCount(0);

  await card.locator(".boarding-help").focus();
  selected.offRoute = true;
  await page.clock.fastForward(5100);
  await expect(card).toContainText("Off route");
  await expect(card).toBeFocused();
  await expect(other).toHaveCount(0);
  snapshot.vehicles.push(vehicle(bus, "second", time, start + 390, -1));
  // The last B15 would leave only 204 seconds to catch the tempo.
  snapshot.vehicles.push(vehicle(bus, "late", time, start + 725, -1));
  await page.clock.fastForward(5100);
  await expect(other).toBeInViewport({ ratio: 1 });
  await expect(onward).toBeInViewport({ ratio: 1 });
  await expect(card).not.toContainText("Board at");

  // Both actions move outside the card when the selected bus disappears.
  await other.focus();
  snapshot.vehicles.shift();
  await page.clock.fastForward(5100);
  await expect(card).toHaveCount(0);
  await expect(button(trip, "Other departures")).toBeFocused();
  // The first stop can be partly behind the bottom navigation on a short phone.
  await button(trip, "Vehicles (2)").focus();
  await page.keyboard.press("Tab");
  const firstStop = trip.locator(".timeline-row").first();
  await expect(firstStop).toBeFocused();
  await expect(firstStop).toBeInViewport({ ratio: 0.98 });
  await onward.focus();
  snapshot.vehicles.unshift(selected);
  await page.clock.fastForward(5100);
  await expect(other).toBeVisible();
  await expect(onward).toBeFocused();

  // A poll can withdraw the alternative while the rider is about to choose it.
  await other.focus();
  const rides = snapshot.vehicles.splice(2);
  await page.clock.fastForward(5100);
  await expect(other).toHaveCount(0);
  await expect(card).toBeFocused();
  snapshot.vehicles.push(...rides);
  selected.offRoute = false;
  selected.recordedAt = time - FRESH_MS - 1;
  await page.clock.fastForward(5100);
  await expect(card.getByText(/Signal delayed/)).toBeInViewport({ ratio: 1 });
  await expect(other).toBeInViewport({ ratio: 1 });
  await other.press("Enter");
  await expect(button(trip, "Vehicles (2)")).toBeFocused();
  const second = trip.getByRole("button", { name: /Valley second/ });
  await expect(second).toBeInViewport({ ratio: 1 });
  await expect(second).toContainText("Board at Babar Mahal");
  await expect(trip.getByRole("button", { name: /Valley late/ })).not.toContainText("Board at");
  await second.click();
  await expect(card).toHaveAccessibleName("Valley second");
  await expect(card).toContainText("Board at Babar Mahal");
  await expect(card).toContainText("Change at Maitighar");
  await expect(other).toHaveCount(0);
});

test("another S6 can serve Telkot while the selected minibus has lost GPS", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("S6");
  if (!line) throw new Error("Missing Nagarkot minibus");
  const telkot = line.offsets[line.route.stops.indexOf("telkot")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "33", time, telkot - 740)],
  };
  await serve(page, network, snapshot);
  const trip = panel(page);
  const card = trip.locator(".vehicle-card");
  const marker = page.locator(".map-bus.active");
  await page.goto("/plan?from=telkot&to=nagarkot&direct=true");
  await trip.getByRole("button", { name: /Valley 33 Departs/ }).click();
  const original = page.url();
  await expect(card).toContainText("Board at Telkot");
  await expect(card).toContainText("Get off at Nagarkot");

  snapshot.time = time + FRESH_MS + 1;
  await page.clock.fastForward(5100);
  await expect(card).toContainText("Signal delayed");
  await expect(card).not.toContainText(/Board at|Get off at/);
  await expect(marker).toHaveAttribute("data-vehicle", "33");
  await expect(trip.locator(".timeline-row .eta")).toHaveCount(0);
  snapshot.time = time + EXPIRE_MS + 1;
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  const missing = trip.getByText("Vehicle signal unavailable");
  await expect(missing).toBeVisible();
  await expect(button(trip, "Other departures")).toHaveCount(0);
  await expect(marker).toHaveCount(0);

  // The other minibus can restore times on the route, but it cannot
  // supply a boarding instruction or a position for the missing one.
  snapshot.time += 35_000;
  snapshot.vehicles = [vehicle(line, "513", snapshot.time, telkot - 1900)];
  await page.clock.fastForward(5100);
  const route = trip.getByRole("list", { name: "Next departure at each stop" });
  await expect(route.getByRole("button", { name: /Telkot/ })).toContainText("8 min");
  await expect(missing).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(marker).toHaveCount(0);
  await button(trip, "Other departures").click();
  await expect(button(trip, "Vehicles (1)")).toBeFocused();
  const replacement = trip.getByRole("button", { name: /Valley 513/ });
  await expect(replacement).toContainText("Board at Telkot");
  await expect(replacement).toBeInViewport();
  await button(trip, "Stops").click();

  await button(trip, "Other departures").focus();
  const others = snapshot.vehicles;
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  await expect(button(trip, "Other departures")).toHaveCount(0);
  await expect(trip.locator(".line-title h1")).toBeFocused();
  snapshot.vehicles = others;
  snapshot.time += 5000;
  snapshot.vehicles.push(vehicle(line, "33", snapshot.time, telkot + 720));
  await page.clock.fastForward(5100);
  await expect(card).toContainText("Get off at Nagarkot");
  await expect(card).not.toContainText("Board at");
  await expect(marker).toHaveAttribute("data-vehicle", "33");
  await expect(trip.locator(".timeline-row.next")).toContainText("Nagarkot");
  await expect(page).toHaveURL(original);
  await button(trip, "Back").click();
  await expect(trip.locator(".direct-ride .row-text strong")).toHaveText(["Valley 513"]);
});

test("two close changes on a short phone open the right routes without GPS", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  await serve(page, network, { time: Date.now(), vehicles: [], networkVersion: network.version });
  await page.setViewportSize({ width: 320, height: 568 });
  const path = "/plan?from=shivapuri&to=lele";
  await page.goto(path);
  const map = page.getByRole("region", { name: "Transit map" });
  const trip = panel(page);
  await expect(trip.getByRole("status")).toContainText("Wait time is excluded");
  const changes = map.getByRole("button", { name: /^Change at / });
  await expect(changes).toHaveCount(2);
  await button(map, "Map layers").click();
  await button(map, "Stops").click();
  await expect(changes).toHaveCount(0);
  await expect(trip.getByText(/Change at /)).toHaveCount(2);
  await button(map, "Stops").click();
  await button(map, "Map layers").click();
  for (const [stop, code, sign] of [
    ["Maharajgunj", "B2", "Ratna Park"],
    ["Jamal", "B17", "Lele"],
  ]) {
    const label = button(map, `Change at ${stop} · ${code}`).getByText(stop);
    await expect(label).toBeInViewport();
    await label.click();
    await expect(trip.getByRole("heading", { name: sign })).toBeVisible();
    await expect(trip.getByRole("list", { name: "Route stops" })).toContainText(stop);
    await expect(trip.locator(".vehicle-card")).toHaveCount(0);
    // Without a timed connection, offer rides at the change we tapped,
    // even if there is another change farther along this route.
    await expect(button(trip, `Rides from here · ${stop}`)).toBeVisible();
    await button(trip, "Back").click();
    await expect(page).toHaveURL(path);
    await button(trip, "Show map").click();
  }
  await trip.getByRole("button", { name: /^B16 Shivapuri Park to Maharajgunj/ }).click();
  await page.reload();
  await button(trip, "Rides from here · Maharajgunj").click();
  await expect(page).toHaveURL("/plan?from=maharajgunj&to=lele");
  await expect(trip.getByRole("status")).toContainText("Wait time is excluded");
  await button(trip, "Rides from here · Jamal").click();
  await expect(page).toHaveURL("/plan?from=jamal&to=lele");
  await expect(trip.getByRole("region", { name: "B17 · Lele" })).toContainText(
    "No departure estimate",
  );
  await expect(trip.getByRole("button", { name: /Rides from here/ })).toHaveCount(0);
});

test("a detour with neighbouring endpoints keeps both names usable on a short map", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  await serve(page, network, { time: Date.now(), vehicles: [], networkVersion: network.version });
  await page.setViewportSize({ width: 568, height: 320 });
  const path = "/plan?from=jawalakhel&to=nakkhu&option=1";
  await page.goto(path);
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(button(map, "Change at Tika Bhairab · S7")).toBeInViewport();
  for (const name of ["Nakkhu", "Jawalakhel"]) {
    await map.getByText(name, { exact: true }).click();
    await expect(page.getByRole("searchbox")).toBeVisible();
    await button(page.getByRole("dialog"), "Close").click();
    await expect(page).toHaveURL(path);
  }
});

test("a crowded map keeps all four connections available from Pangrebas to Imadol", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  await serve(page, network, { time: Date.now(), vehicles: [], networkVersion: network.version });
  await page.setViewportSize({ width: 320, height: 568 });
  const path = "/plan?from=pangrebas&to=imadol";
  await page.goto(path);
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(panel(page).getByText(/Change at /)).toHaveCount(4);
  await expect(map.getByRole("button", { name: /^Change at / })).toHaveCount(4);
  // Short labels can show the line code. The full name stays available
  // to assistive technology and the target still opens the correct leg.
  const airport = button(map, "Change at Tribhuvan Airport · B4");
  await airport.click();
  await expect(panel(page).getByRole("list", { name: "Route stops" })).toContainText(
    "Tribhuvan Airport",
  );
  await expect(page).toHaveURL(/line=B4/);
  await button(panel(page), "Back").click();
  await expect(page).toHaveURL(path);
});

test("the direct map includes another line approaching the same stop and keeps its boarding details", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const index = indexNetwork(network);
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot connection");
  const time = Date.now();
  const a = bus.offsets[bus.route.stops.indexOf("koteshwor")];
  const b = airport.offsets[airport.route.stops.indexOf("koteshwor")];
  await serve(page, network, {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(bus, "near", time, a + 470, -1),
      vehicle(airport, "other", time, b - 570),
      vehicle(airport, "past", time, b + 200),
      vehicle(airport, "opposite", time, b + 400, -1),
    ],
  });
  await page.goto("/plan?from=koteshwor&to=tinkune&direct=true");
  await expect(panel(page).getByRole("status")).toContainText("B1 · Valley near");
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(page.locator(".map-count")).toContainText("2 approaching");
  await expect(button(map, "B1 · Valley near")).toBeInViewport();
  await expect(map.locator(".map-bus")).toHaveCount(2);
  await button(map, "B4 · Valley other").click();
  await expect(panel(page).getByRole("heading", { name: "Tribhuvan Airport" })).toBeVisible();
  const card = panel(page).locator(".vehicle-card");
  await expect(card).toContainText("Board at Koteshwor");
  await expect(card).toContainText("Get off at Tinkune");
  await button(panel(page), "Back").click();
  await expect(page).toHaveURL("/plan?from=koteshwor&to=tinkune&direct=true");
  await page.setViewportSize({ width: 320, height: 568 });
  if (await button(panel(page), "Show map").isVisible())
    await button(panel(page), "Show map").click();
  for (const stop of ["Koteshwor", "Tinkune"]) {
    const label = button(map, stop).getByText(stop);
    await expect(label).toBeVisible();
    await label.click({ trial: true });
  }
});

test("journey markers allow four minutes on both sides of a transfer as speeds change", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  network.routes = network.routes.filter((route) => ["B1", "B4"].includes(route.id));
  const index = indexNetwork(network);
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot connection");
  const time = Date.now();
  const start = bus.offsets[bus.route.stops.indexOf("new-baneshwor")];
  const change = airport.offsets[airport.route.stops.indexOf("tinkune")];
  const alternative = { ...vehicle(bus, "alternative", time, start - 950), speed: 4 };
  await serve(page, network, {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(bus, "first", time, start - 80),
      alternative,
      vehicle(airport, "early", time, change - 150),
      vehicle(airport, "connection", time, change - 4100),
    ],
  });
  // A saved second option has disappeared. The app now shows the first one.
  await page.goto("/plan?from=new-baneshwor&to=tribhuvan-airport&option=1");
  await expect(panel(page)).toContainText("Change at Tinkune");
  await expect(panel(page)).toContainText("Valley connection");
  // The slower B1 leaves only 186 seconds to catch the B4 at Tinkune.
  await expect(page.locator(".map-count")).toContainText("2 approaching");
  await expect(button(page, "B4 · Valley early")).toHaveCount(0);
  await expect(button(page, "B1 · Valley alternative")).toHaveCount(0);
  alternative.speed = bus.route.speed;
  await page.clock.fastForward(5100);
  await expect(page.locator(".map-count")).toContainText("3 approaching");
  alternative.speed = 4;
  await page.clock.fastForward(5100);
  await expect(page.locator(".map-count")).toContainText("2 approaching");
  // The route list includes every vehicle, even those that miss a connection.
  const trip = panel(page);
  await trip.getByRole("button", { name: /New Baneshwor to Tinkune/ }).click();
  await expect(trip.locator(".vehicle-card")).toContainText("Board at New Baneshwor");
  expect(new URL(page.url()).searchParams.has("option")).toBe(false);
  await button(trip, "Vehicles (2)").click();
  const other = trip.getByRole("button", { name: /Valley alternative/ });
  await expect(other).not.toContainText("Board at");
  alternative.speed = bus.route.speed;
  await page.clock.fastForward(5100);
  await expect(other).toContainText("Board at New Baneshwor");
  await other.click();
  const card = trip.locator(".vehicle-card");
  await expect(card).toContainText("Change at Tinkune");
  await expect(button(card, "Rides from here · Tinkune")).toBeVisible();
  await button(trip, "Back").click();
  await trip.getByRole("button", { name: /Tinkune to Tribhuvan Airport/ }).click();
  await button(trip, "Vehicles (2)").click();
  const early = trip.getByRole("button", { name: /Valley early/ });
  await expect(early).not.toContainText("Board at");
  await early.click();
  await expect(card).toHaveAccessibleName("Valley early");
  await expect(card).not.toContainText(/Board at|Get off at/);
});

test("show only approaching GPS vehicles; retain both a bus and an untimed tempo after expiry", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  network.routes = network.routes.filter((r) => r.id === "B1" || r.id === "T1");
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const time = Date.now();
  const here = line.offsets[1];
  const snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(line, "passed", time, here + 30),
      vehicle(line, "opposite", time, here + 300, -1),
      vehicle(line, "delayed", time - FRESH_MS - 1),
      { ...vehicle(line, "detour", time), offRoute: true },
      vehicle(line, "approaching", time, here - 200),
    ],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=bhrikutimandap&to=maitighar");
  const trip = panel(page);
  const next = trip.getByRole("button", { name: /Valley approaching/ });
  await expect(next).toContainText("Departs");
  await expect(next).toContainText("Arrives");
  await expect(trip.getByRole("heading", { name: "2 direct routes" })).toBeVisible();
  await expect(trip.getByRole("button", { name: /Valley / })).toHaveCount(1);
  await expect(trip.getByText(/After turnaround/)).toHaveCount(0);
  await expect(trip.getByRole("region", { name: "T1 · Lagankhel" })).toContainText(
    "No departure estimate",
  );
  snapshot.time += FRESH_MS + 1;
  await page.clock.fastForward(5100);
  await expect(next).toHaveCount(0);
  await expect(trip.getByText(/No departure estimate/)).toHaveCount(2);
  await expect(trip.getByRole("status")).toContainText("Wait time is excluded");
  await trip.getByRole("button", { name: /T1 Towards Lagankhel/ }).click();
  await expect(trip.getByRole("listitem").last()).toContainText("Lagankhel");
});

test("a timed transfer leaves a direct route selectable without a signal and across refresh", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  network.routes = network.routes.filter((r) => ["B1", "B4"].includes(r.id));
  const index = indexNetwork(network);
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot connection");
  const join = (l: Line) =>
    l.route.shape.findIndex((p) => p.join() === index.stops.get("tinkune")?.point.join());
  const direct = {
    ...bus.route,
    id: "D1",
    code: "D1",
    stops: [...bus.route.stops.slice(0, 8), ...airport.route.stops.slice(10)],
    shape: [...bus.route.shape.slice(0, join(bus)), ...airport.route.shape.slice(join(airport))],
  };
  network.routes.push(direct);
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(bus, "first", time), vehicle(airport, "connection", time)],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=new-baneshwor&to=tribhuvan-airport");
  const trip = panel(page);
  await expect(trip.getByText(/Change at Tinkune/)).toBeVisible();
  await expect(trip.getByRole("status")).toContainText("Reach by");
  await trip.getByRole("button", { name: /^Direct \(1\) \d+ min · excl\. wait/ }).click();
  await expect(trip).toContainText("No departure estimate");
  await expect(trip.getByRole("status")).not.toContainText("Reach by");
  await expect(page).toHaveURL(/direct=true/);
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Back to trip" }).click();
  await expect(page).toHaveURL(/direct=true/);
  await expect(trip).toContainText("No departure estimate");
  const reported = indexNetwork(network).lines.get("D1");
  if (!reported) throw new Error("Missing through route");
  snapshot.vehicles.push(vehicle(reported, "through", time));
  await page.clock.fastForward(5100);
  await expect(trip.getByRole("button", { name: /Valley through/ })).toBeVisible();
  await expect(trip.getByText(/Change at/)).toHaveCount(0);
  await page.reload();
  await expect(trip.getByRole("button", { name: /Valley through/ })).toBeVisible();
});

test("the earliest arrival can be a later bus; opening it follows the right vehicle", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  network.routes = network.routes.filter((r) => r.id === "B1");
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const time = Date.now();
  const here = line.offsets[1];
  await serve(page, network, {
    networkVersion: network.version,
    time,
    vehicles: [
      { ...vehicle(line, "quick", time, here - 80), speed: 36 },
      { ...vehicle(line, "second", time, here - 20), speed: 7 },
      { ...vehicle(line, "first", time, here), speed: 3 },
      vehicle(line, "later", time, 0),
    ],
  });
  await page.goto("/plan?from=bhrikutimandap&to=bhaktapur");
  const trip = panel(page);
  const rides = trip.getByRole("button", { name: /Valley .*Departs/ });
  await expect(trip.getByRole("status")).toContainText("B1 · Valley quick · Reach by");
  await expect(rides).toHaveCount(3);
  await expect(rides.nth(0)).toContainText("Valley first");
  await expect(rides.nth(1)).toContainText("Valley second");
  await expect(rides.nth(2)).toContainText("Earliest arrival");
  await button(trip, "1 more vehicle").click();
  await expect(rides).toHaveCount(4);
  await expect(rides.nth(3)).toContainText("Valley later");
  await rides.nth(2).click();
  await expect(trip).toContainText("Vehicle ID: quick");
  await expect(trip.locator(".vehicle-card")).toContainText("Board at Bhrikutimandap");
  await expect(trip.locator(".vehicle-card")).toContainText("Get off at Bhaktapur");
});

test("disconnected stops do not invent a change", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.routes = network.routes.filter((r) => ["B1", "B8"].includes(r.id));
  network.stops = network.stops.filter((s) => network.routes.some((r) => r.stops.includes(s.id)));
  await serve(page, network, { time: Date.now(), vehicles: [], networkVersion: network.version });
  await page.goto("/plan?from=koteshwor&to=sankhu");
  await expect(panel(page).getByRole("heading", { name: "No connecting route" })).toBeVisible();
  await expect(panel(page).getByText(/Change at|Reach by/)).toHaveCount(0);
});

test("switching buses on a planned route keeps both stops only for a matching run", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing B1");
  const stop = line.offsets[line.route.stops.indexOf("new-baneshwor")];
  const time = Date.UTC(2026, 0, 1);
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [
      vehicle(line, "later", time, stop - 700),
      vehicle(line, "opposite", time, stop + 200, -1),
      { ...vehicle(line, "passed", time, stop + 80), simulated: true },
      vehicle(line, "near", time, stop - 180),
    ],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 568 });
  const path = "/plan?from=new-baneshwor&to=shantinagar&direct=true";
  await page.goto(path);
  const trip = panel(page);
  const card = trip.locator(".vehicle-card");
  const vehicles = button(trip, "Vehicles (4)");
  const later = trip.getByRole("button", { name: /Valley later/ });
  await trip.getByRole("button", { name: /Valley near Departs/ }).click();
  await vehicles.click();
  await later.click();
  await expect(card).toHaveAccessibleName("Valley later");
  await expect(card).toContainText("Board at New Baneshwor");
  await expect(card).toContainText("Departs 5:47 AM");
  await expect(card).toContainText("Get off at Shantinagar");
  expect(new URL(page.url()).searchParams.get("at")).toBe(String(time + 132_000));
  for (const [width, height] of [
    [480, 320],
    [320, 480],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(trip.getByRole("heading", { name: "Bhaktapur" })).toBeInViewport({ ratio: 1 });
    await expect(card.locator(".boarding-selection")).toBeInViewport({ ratio: 1 });
    await expect(card.locator(".alight-selection")).toBeInViewport({ ratio: 1 });
    await button(page, "B1 · Valley later").click();
    await button(page, "Map layers").click();
    const menu = page.locator(".layer-options");
    await expect(menu.getByRole("button")).toHaveCount(5);
    expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(2);
    await button(page, "Map layers").click();
  }
  await button(card, "Show full route").click();
  await vehicles.click();
  await expect(later).toContainText("Board at New Baneshwor");
  await expect(trip.getByRole("button", { name: /Board at New Baneshwor/ })).toHaveCount(2);
  await trip.getByRole("button", { name: /Valley passed/ }).click();
  await expect(card).toHaveAccessibleName("Valley passed");
  await expect(card).not.toContainText(/Board at|Get off at|Track current trip/);
  await button(trip, "Back").click();
  await expect(page).toHaveURL(path);
  await trip.getByRole("button", { name: /B1 Towards Bhaktapur/ }).click();
  await vehicles.click();
  await trip.getByRole("button", { name: /Valley opposite/ }).click();
  await expect(card).toHaveAccessibleName("Valley opposite");
  await expect(card).not.toContainText(/Board at|Get off at/);
  await expect(trip.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
});

test("tapping the same bus reopens the ride with its updated boarding time and destination", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B4");
  if (!line) throw new Error("Missing airport bus");
  const stop = line.offsets[line.route.stops.indexOf("koteshwor")];
  const time = Date.UTC(2026, 0, 1, 0, 0, 20);
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "airport", time, stop - 570)],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/plan?from=koteshwor&to=tinkune&direct=true");
  const trip = panel(page);
  // The bus arrives at 05:46:53 NPT and departs after a 12-second dwell.
  await trip.getByRole("button", { name: /Valley airport Departs 5:47 AM/ }).click();
  const ride = page.url();
  const card = trip.locator(".vehicle-card");
  await expect(card).toContainText("Departs 5:47 AM · 2 min");
  await expect(card).toContainText("Get off at Tinkune");
  await trip.locator(".panel-body").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(card).not.toBeInViewport();
  await button(page, "B4 · Valley airport").click();
  await expect(card).toBeInViewport();
  await expect(page).toHaveURL(ride);
  await expect(card.getByText("Board at Koteshwor")).toBeInViewport({ ratio: 1 });
  await expect(card.getByText("Departs 5:47 AM · 2 min")).toBeInViewport({ ratio: 1 });
  await expect(card.getByText("Get off at Tinkune")).toBeInViewport({ ratio: 1 });
  await trip.getByRole("button", { name: /^Vehicles/ }).click();
  await trip.getByRole("button", { name: /Valley airport/ }).click();
  await expect(page).toHaveURL(ride);
  await expect(card.getByText("Board at Koteshwor")).toBeInViewport();
  await page.getByRole("button", { name: /Search stops/ }).click();
  await page.getByRole("searchbox").fill("Valley airport");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Valley airport/ })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(ride);
  await expect(card.getByText("Get off at Tinkune")).toBeInViewport();

  snapshot.time += 40_000;
  snapshot.vehicles = [vehicle(line, "airport", snapshot.time, stop - 80)];
  await page.clock.fastForward(40_000);
  await expect(card).toContainText("Departs 5:46 AM · Due");
  snapshot.time += 20_000;
  snapshot.vehicles = [vehicle(line, "airport", snapshot.time, stop + 80)];
  await page.clock.fastForward(20_000);
  await expect(card).not.toContainText(/Board at|Departs/);
  await expect(card).toContainText("Get off at Tinkune");
});

test("GPS progress and the boarding stop agree when the fix is just past the pin", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const stop = line.offsets[line.route.stops.indexOf("new-baneshwor")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "west", time, stop - 3, -1)],
  };
  await serve(page, network, snapshot);
  await page.goto("/plan?from=new-baneshwor&to=babar-mahal&direct=true");
  const trip = panel(page);
  await trip.getByRole("button", { name: /Valley west Departs/ }).click();
  const card = trip.locator(".vehicle-card");
  const next = trip.locator(".timeline-row.next");
  const progress = card.locator(".ride-progress");
  const report = async (past: number, speed: number) => {
    snapshot.time += 5000;
    snapshot.vehicles = [{ ...vehicle(line, "west", snapshot.time, stop - past, -1), speed }];
    await page.clock.fastForward(5100);
    await expect(progress).toContainText(`${speed} km/h`);
  };
  const atStop = async (stopped: boolean) => {
    await expect(card).toContainText("Board at New Baneshwor");
    await expect(next).toContainText("New Baneshwor");
    await expect(progress).toContainText(stopped ? "Near New Baneshwor" : "Next New Baneshwor");
    await expect(progress.locator("strong")).toHaveText(stopped ? "Stopped" : "0 m");
  };
  // Both the moving fix at 3 m and the stopped fix at 20 m are within
  // the forecast's tolerance. Neither should start the next leg.
  await atStop(false);
  await report(20, 0);
  await atStop(true);
  await report(45, 18);
  await expect(card).not.toContainText("Board at");
  await expect(card).toContainText("Get off at Babar Mahal");
  await expect(next).toContainText("Babar Mahal");
  await expect(progress).toContainText("Next Babar Mahal");
});

async function pauseAtNewBaneshwor(page: Page, remainingMs = 1500) {
  const network: Network = await (await page.request.get("/api/network")).json();
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const stop = line.offsets[line.route.stops.indexOf("new-baneshwor")];
  const time = Date.now();
  const departAt = time + remainingMs;
  const bus = vehicle(line, "east", departAt - 12_000, stop);
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [{ ...bus, simulated: true, speed: 0, departAt }],
  };
  await serve(page, network, snapshot);
  await page.clock.pauseAt(time + 30_000);
  return snapshot;
}

// A completed response can still be waiting for JSON parsing and a query
// notification. Keep the paused clock moving until the new fix renders.
async function renderReport(page: Page, age: Locator) {
  await expect
    .poll(async () => {
      await page.clock.runFor(16);
      return age.isVisible();
    })
    .toBe(true);
}

const busLink =
  "/plan?from=new-baneshwor&to=shantinagar&line=B1&vehicle=east&reverse=false&boarding=new-baneshwor&alight=shantinagar";

test("switching apps during download cancels the first GPS read", async ({ page }) => {
  const snapshot = await pauseAtNewBaneshwor(page, 12_000);
  const start = await holdRequest(page, "**/assets/app-*.js");
  const first = Promise.withResolvers<void>();
  const old = structuredClone(snapshot);
  await page.route(
    "**/api/live",
    async (route) => {
      await first.promise;
      await route.fulfill({ json: old });
    },
    { times: 1 },
  );
  try {
    await Promise.all([
      page.waitForRequest("**/api/live"),
      page.goto(busLink, { waitUntil: "commit" }),
    ]);
    await expect(panel(page)).toHaveCount(0);
    await setVisible(page, false);
    await page.clock.fastForward(6200);
    snapshot.time += 6200;
    snapshot.vehicles = [];
    await setVisible(page, true);
    // Return while both the app script and the original GPS read are in flight.
    const release = await holdRequest(page, "**/api/live");
    try {
      start();
      await renderReport(page, panel(page).getByText("Checking GPS…"));
      first.resolve();
      await page.clock.runFor(1200);
      await expect(panel(page).getByText("Checking GPS…")).toBeVisible();
      await expect(panel(page).locator(".vehicle-card")).toHaveCount(0);
      await expect(page.locator(".map-bus.active")).toHaveCount(0);
    } finally {
      release();
    }
    await renderReport(page, panel(page).getByText("Vehicle signal unavailable"));
  } finally {
    start();
    first.resolve();
  }
});

for (const language of ["en", "ne"]) {
  test(`returning before the cached GPS expires starts regular polling (${language})`, async ({
    page,
  }) => {
    const ne = language === "ne";
    if (ne) {
      // Match the phone on which WebView closed when the Nepali trip opened
      // behind the Android launcher and the rider came straight back.
      await page.setViewportSize({ width: 412, height: 815 });
      await page.addInitScript(() => localStorage.setItem("aayo:language", "ne"));
    }
    const snapshot = await pauseAtNewBaneshwor(page, 12_000);
    const release = await holdRequest(page, "**/api/network");
    let reads = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/live")) reads++;
    });
    try {
      const [gps] = await Promise.all([page.waitForResponse("**/api/live"), page.goto(busLink)]);
      await gps.finished();
      await page.clock.runFor(200);
      await setVisible(page, false);
    } finally {
      release();
    }
    // The vehicle card mounts in the background with an up-to-date report.
    const boarding = panel(page).getByText(
      ne ? "चढ्ने बिसौनी नयाँ बानेश्वर" : "Board at New Baneshwor",
    );
    await renderReport(page, boarding);
    await setVisible(page, true);
    await page.clock.runFor(250);
    await expect(boarding).toBeVisible();
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: ne ? "साइन इन" : "Sign in" })).toBeInViewport();
    expect(reads).toBe(1);

    const vehicles = snapshot.vehicles;
    snapshot.time += 5000;
    snapshot.vehicles = [];
    await page.clock.fastForward(5100);
    const missing = panel(page).getByText(
      ne ? "सवारीको स्थान उपलब्ध छैन" : "Vehicle signal unavailable",
    );
    await renderReport(page, missing);
    await expect(boarding).toHaveCount(0);
    expect(reads).toBe(2);

    snapshot.time += 5000;
    snapshot.vehicles = vehicles;
    await page.clock.fastForward(5100);
    await renderReport(page, boarding);
    await expect(missing).toHaveCount(0);
    expect(reads).toBe(3);
  });
}

test("the boarding guide stays readable when the selected bus leaves", async ({ page }) => {
  await pauseAtNewBaneshwor(page);
  await page.goto(busLink, { waitUntil: "networkidle" });
  await page.clock.runFor(100);
  const card = panel(page).locator(".vehicle-card");
  const guide = page.getByRole("dialog", { name: "Where to board" });
  await button(card, "Where to board · B1 · New Baneshwor").press("Enter");
  await expect(guide).toContainText("Next: Shantinagar");
  await expect(guide.getByRole("status")).toHaveCount(0);
  await page.clock.runFor(2000);
  await expect(card).not.toContainText("Board at");
  await expect(guide).toContainText("Next: Shantinagar");
  await expect(guide.getByRole("status")).toContainText("Check departures");
  await expect(button(guide, "Close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(card).toBeFocused();
  await expect(card).toContainText("Get off at Shantinagar");
});

test("live departures reorder the vehicle list without losing keyboard focus", async ({ page }) => {
  const snapshot = await pauseAtNewBaneshwor(page);
  const [first] = snapshot.vehicles;
  const later = { ...first, id: "later", name: "Later", departAt: snapshot.time + 10_000 };
  snapshot.vehicles.unshift(later);
  await page.setViewportSize({ width: 320, height: 480 });
  const trip = panel(page);
  // A late first report shrinks the sheet as we enter the vehicle list.
  const release = await holdRequest(page, "**/api/live");
  try {
    await page.goto(
      "/plan?from=new-baneshwor&to=shantinagar&line=B1&vehicle=later&reverse=false&boarding=new-baneshwor&alight=shantinagar",
    );
    await renderReport(page, trip.getByText("Checking GPS…"));
  } finally {
    release();
  }
  await renderReport(page, trip.locator(".vehicle-card"));
  await button(trip, "Vehicles (2)").press("Enter");
  const names = trip.locator(".list-row strong");
  const east = trip.getByRole("button", { name: /Valley east/ });
  await expect(names).toHaveText(["Valley east", "Later"]);
  await expect(east).toContainText("Board at New Baneshwor");
  await page.keyboard.press("Tab");
  await expect(east).toBeFocused();
  await expect(east).toBeInViewport({ ratio: 0.99 });
  // A different bus leaves before the selected one and the next GPS poll.
  await page.clock.runFor(1700);
  await expect(names).toHaveText(["Later", "Valley east"]);
  await expect(east).not.toContainText("Board at");
  await trip.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((animation) => animation.finished));
  });
  await expect(east).toBeFocused();
  await expect(east).toBeInViewport({ ratio: 0.99 });
  snapshot.vehicles = [later];
  snapshot.time += 5000;
  await page.clock.fastForward(3400);
  const vehicles = button(trip, "Vehicles (1)");
  await renderReport(page, vehicles);
  await expect(vehicles).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const card = trip.locator(".vehicle-card");
  await expect(card).toBeFocused();
  await expect(trip.getByRole("heading", { name: "Bhaktapur" })).toBeInViewport({ ratio: 1 });
  await expect(card.getByText("Board at New Baneshwor")).toBeInViewport({ ratio: 1 });
  await expect(card.getByText("Get off at Shantinagar")).toBeInViewport({ ratio: 1 });

  // Even the card may disappear while the rider reads their guide.
  await button(card, "Where to board · B1 · New Baneshwor").press("Enter");
  snapshot.vehicles = [];
  snapshot.time += 5000;
  await page.clock.fastForward(5000);
  await renderReport(page, trip.getByText("Vehicle signal unavailable"));
  const guide = page.getByRole("dialog", { name: "Where to board" });
  await expect(guide).toContainText("Next: Shantinagar");
  await expect(guide.getByRole("status")).toContainText("Check departures");
  await page.keyboard.press("Escape");
  await expect(trip.getByRole("heading", { name: "Bhaktapur" })).toBeFocused();
});

test("withdrawn planner departures return focus to the trip or the matching route", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("Missing pilot bus");
  const stop = line.offsets[line.route.stops.indexOf("koteshwor")];
  const time = Date.now();
  const approaching = () => vehicle(line, "west", snapshot.time, stop + 200, -1);
  const snapshot: Snapshot = { networkVersion: network.version, time, vehicles: [] };
  snapshot.vehicles = [approaching()];
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/plan?from=koteshwor&to=tinkune&direct=true");
  const trip = panel(page);
  const track = trip.locator(".track-trip");
  const route = trip.getByRole("region", { name: "B1 · Ratna Park" });
  const ride = route.locator(".direct-ride");
  async function report(available: boolean) {
    snapshot.time += 5000;
    snapshot.vehicles = available ? [approaching()] : [];
    await page.clock.fastForward(5100);
  }
  await track.focus();
  await expect(track).toBeInViewport({ ratio: 0.99 });
  await report(false);
  await expect(track).toHaveCount(0);
  const summary = trip.locator(".trip-meta");
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("No live estimate");
  await report(true);
  await expect(ride).toBeVisible();
  await expect(summary).toBeFocused();
  await ride.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await ride.focus();
  await report(false);
  await expect(ride).toHaveCount(0);
  await expect(route.locator(".leg-button")).toBeFocused();
  await expect(route.locator(".leg-button")).toBeInViewport({ ratio: 0.99 });
});

test("a direction stays in view as it gains and loses a departure estimate", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const index = indexNetwork(network);
  const here = "koteshwor";
  const snapshot: Snapshot = { networkVersion: network.version, time: Date.now(), vehicles: [] };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/?stop=${here}`);
  const body = page.locator(".panel-body");
  await expect(body.locator(".untimed").nth(7)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const id = await body.locator(".untimed").nth(7).getAttribute("data-item");
  if (!id) throw new Error("Missing route direction");
  const [routeId, direction] = id.split(":");
  const line = index.lines.get(routeId);
  if (!line) throw new Error("Missing route");
  const stop = line.offsets[line.route.stops.indexOf(here)];
  const row = body.locator(`[data-item="${id}"]`);
  const center = async () => row.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const position = () => row.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await center();
  await row.focus();
  const before = await position();
  snapshot.time += 5000;
  snapshot.vehicles = [
    vehicle(line, "new", snapshot.time, stop - Number(direction) * 90, direction === "1" ? 1 : -1),
  ];
  await page.clock.fastForward(5100);
  await expect(row).toContainText("Valley new");
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ ratio: 0.99 });
  expect(Math.abs((await position()) - before)).toBeLessThan(3);
  // A touch reader who has scrolled away from the controls gets the
  // same stable position without moving the keyboard focus.
  await row.blur();
  await center();
  const middle = await position();
  snapshot.time += 5000;
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  await expect(row).toHaveClass(/untimed/);
  await expect(page.locator("body")).toBeFocused();
  expect(Math.abs((await position()) - middle)).toBeLessThan(3);
});

test("the stop list keeps keyboard focus as a bus moves and loses GPS", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B15");
  if (!line) throw new Error("Missing Maitighar connection");
  const start = line.offsets[line.route.stops.indexOf("babar-mahal")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [vehicle(line, "west", time, start + 25, -1)],
  };
  await serve(page, network, snapshot);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto(
    "/plan?from=babar-mahal&to=thapathali&line=B15&vehicle=west&reverse=true&boarding=babar-mahal&alight=maitighar",
  );
  const trip = panel(page);
  const next = trip.locator(".timeline-row.next");
  const earlier = trip.locator(".earlier-stops");
  await expect(next).toContainText("Babar Mahal");
  await next.focus();
  snapshot.time += 5000;
  snapshot.vehicles = [vehicle(line, "west", snapshot.time, start - 60, -1)];
  await page.clock.fastForward(5100);
  await expect(next).toContainText("Maitighar");
  await expect(earlier).toBeFocused();
  await expect(earlier).toBeInViewport({ ratio: 0.98 });

  // The missing signal restores all the earlier rows above the focused stop.
  await page.keyboard.press("Tab");
  const change = trip.locator(".timeline-row").filter({ hasText: "Maitighar" });
  await expect(change).toBeFocused();
  snapshot.time += 5000;
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  await expect(earlier).toHaveCount(0);
  await expect(change).toBeFocused();
  await expect(change).toBeInViewport({ ratio: 0.98 });

  // On a short screen the panel shrinks when the warning goes away.
  const stops = button(trip, "Stops");
  await trip.locator(".panel-body").evaluate((body) => body.scrollTo(0, 0));
  await stops.focus();
  await expect(stops).toBeInViewport({ ratio: 0.98 });
  snapshot.time += 5000;
  snapshot.vehicles = [vehicle(line, "west", snapshot.time, start - 90, -1)];
  await page.clock.fastForward(5100);
  await expect(next).toContainText("Maitighar");
  await trip.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((animation) => animation.finished));
  });
  await expect(stops).toBeFocused();
  await expect(stops).toBeInViewport({ ratio: 0.98 });

  // Scrolling away from the card to read the end of the route is different
  // from following a focused stop. Losing the bus must not jump to the top.
  await trip.locator(".vehicle-card").focus();
  const end = trip.locator(".timeline-row").last();
  await end.scrollIntoViewIfNeeded();
  await expect(end).toContainText("Kalanki");
  snapshot.time += 5000;
  snapshot.vehicles = [];
  await page.clock.fastForward(5100);
  await expect(earlier).toHaveCount(0);
  await expect(end).toBeInViewport({ ratio: 0.98 });
  await expect(trip.locator(".panel-body")).toBeFocused();

  // A link opened on a phone can also be scrolled with no focused control.
  await trip.locator(".panel-body").blur();
  const teku = trip.locator(".timeline-row").filter({ hasText: "Teku" });
  await teku.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(teku).toBeInViewport({ ratio: 0.98 });
  snapshot.time += 5000;
  snapshot.vehicles = [vehicle(line, "west", snapshot.time, start - 120, -1)];
  await page.clock.fastForward(5100);
  await expect(next).toContainText("Maitighar");
  await expect(teku).toBeInViewport({ ratio: 0.98 });
  await expect(page.locator("body")).toBeFocused();
  await change.focus();
  await page.keyboard.press("Enter");
  await expect(trip.getByRole("heading", { name: "Maitighar" })).toBeVisible();
});

test("a simulated departure clears the alighting stop before the next GPS poll", async ({
  page,
  context,
}) => {
  await pauseAtNewBaneshwor(page);
  await page.goto(
    "/plan?from=babar-mahal&to=new-baneshwor&line=B1&vehicle=east&boarding=babar-mahal&alight=new-baneshwor",
    { waitUntil: "networkidle" },
  );
  await page.clock.runFor(100);
  const card = panel(page).locator(".vehicle-card");
  const next = panel(page).locator(".timeline-row.next");
  await expect(card).toContainText("Get off at New Baneshwor");
  await expect(card).toContainText("At New Baneshwor");
  await expect(next).toContainText("New Baneshwor");
  await page.clock.runFor(2500);
  await expect(card).toContainText("Next Shantinagar");
  await expect(card).not.toContainText("Get off at");
  await expect(next).toContainText("Shantinagar");
  // Going offline freezes the position. It must not reinstate an expired
  // stop or label the bus as already waiting at the following one.
  await context.setOffline(true);
  await expect(page.getByText(/Updates paused/)).toBeVisible();
  await expect(card).toContainText("Next Shantinagar");
  await expect(card).not.toContainText("Get off at");
  await page.clock.runFor(3000);
  await expect(card).toContainText("Next Shantinagar");
  await expect(next).toContainText("Shantinagar");
});

test("the stop board and trip map retire a departed run between polls", async ({ page }) => {
  await pauseAtNewBaneshwor(page);
  const trip = panel(page);
  for (const plan of [true, false]) {
    const path = plan
      ? "/plan?from=new-baneshwor&to=shantinagar&direct=true"
      : "/?stop=new-baneshwor";
    await page.goto(path, { waitUntil: "networkidle" });
    await page.clock.runFor(100);
    const ride = plan
      ? trip.locator(".direct-ride")
      : trip.locator(".departure").filter({ hasText: "Bhaktapur" });
    await expect(ride).toContainText("Valley east");
    await expect(ride).toContainText("Due");
    if (plan) await expect(page.locator(".map-count")).toContainText("1 approaching");
    await page.clock.runFor(2500);
    await expect(ride).toContainText("After turnaround");
    await expect(ride).not.toContainText("Due");
    if (plan) await expect(page.locator(".map-count")).toContainText("0 approaching");
  }
});

test("a shared GPS snapshot cannot bring back an expired boarding instruction", async ({
  page,
}) => {
  const snapshot = await pauseAtNewBaneshwor(page, 4750);
  await page.goto(
    "/plan?from=new-baneshwor&to=shantinagar&line=B1&vehicle=east&boarding=new-baneshwor&alight=shantinagar",
    { waitUntil: "networkidle" },
  );
  const card = panel(page).locator(".vehicle-card");
  await page.clock.runFor(100);
  await expect(card).toContainText("Board at New Baneshwor");
  await page.clock.runFor(4750);
  await expect(card).not.toContainText("Board at");
  // Another rider filled the one-second cache before departure. Our poll
  // gets a newer fix, still from the same dwell, just after departure.
  snapshot.time += 4300;
  snapshot.vehicles[0].recordedAt += 10_000;
  const poll = page.waitForResponse("**/api/live");
  await page.clock.runFor(250);
  await (await poll).finished();
  await renderReport(page, card.getByText(/^[12]s ago$/));
  await expect(card).not.toContainText("Board at");
  await expect(card).toContainText("Next Shantinagar");
  await expect(card).toContainText("Get off at Shantinagar");
});

test("a delayed simulator report holds progress instead of returning to the boarding stop", async ({
  page,
}) => {
  const snapshot = await pauseAtNewBaneshwor(page, 2500);
  await page.goto(
    "/plan?from=new-baneshwor&to=shantinagar&line=B1&vehicle=east&boarding=new-baneshwor&alight=shantinagar",
    { waitUntil: "networkidle" },
  );
  const card = panel(page).locator(".vehicle-card");
  const progress = () =>
    card.locator(".ride-rail > div").evaluate((el) => parseFloat(el.style.width));
  await page.clock.runFor(100);
  await expect(card).toContainText("At New Baneshwor");
  // The next snapshot still has the stationary fix. Its age is 14.5 s.
  snapshot.time += 5000;
  await page.clock.runFor(5000);
  await expect(card).toContainText("14s ago");
  await expect(card).toContainText("21 km/h · Next Shantinagar");
  const moving = await progress();
  expect(moving).toBeGreaterThan(0);
  await page.clock.runFor(1000);
  const held = await progress();
  expect(held).toBeGreaterThan(moving);
  await page.clock.runFor(2000);
  expect(await progress()).toBe(held);
  await expect(card).toContainText("21 km/h · Next Shantinagar");
  await expect(card).not.toContainText("Board at");
  await expect(card).toContainText("Get off at Shantinagar");
  // A later fix from the same dwell lets the display advance again.
  snapshot.time += 5000;
  snapshot.vehicles[0].recordedAt += 10_000;
  const poll = page.waitForResponse("**/api/live");
  await page.clock.runFor(2100);
  await (await poll).finished();
  await renderReport(page, card.getByText("9s ago", { exact: true }));
  expect(await progress()).toBeGreaterThan(held);
});

test("a marker on the stop board offers boarding only on the current run", async ({ page }) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  const line = indexNetwork(network).lines.get("B4");
  if (!line) throw new Error("Missing airport bus");
  const stop = line.offsets[line.route.stops.indexOf("koteshwor")];
  const time = Date.now();
  const snapshot: Snapshot = {
    networkVersion: network.version,
    time,
    vehicles: [{ ...vehicle(line, "airport", time, stop - 450), simulated: true }],
  };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, network, snapshot);
  await page.goto("/?stop=koteshwor");
  const map = page.getByRole("region", { name: "Transit map" });
  const card = panel(page).locator(".vehicle-card");
  const marker = button(map, "B4 · Valley airport");
  await marker.click();
  await expect(card).toContainText("Board at Koteshwor");
  await expect(card).toContainText("Departs");
  snapshot.time += 160_000;
  snapshot.vehicles = [{ ...vehicle(line, "airport", snapshot.time, stop + 450), simulated: true }];
  await page.clock.fastForward(160_000);
  await expect(card).toContainText("Next Tinkune");
  await button(panel(page), "Back").click();
  await expect(panel(page).getByRole("heading", { name: "Koteshwor" })).toBeVisible();
  await marker.click();
  await expect(card).toContainText("Next Tinkune");
  await expect(card).not.toContainText(/Board at|Departs|Track current trip/);
});
