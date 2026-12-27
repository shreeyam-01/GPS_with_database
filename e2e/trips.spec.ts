import { expect, type Page, test } from "@playwright/test";
import {
  type FeedDelta,
  indexNetwork,
  type Network,
  type Snapshot,
  type TrackedVehicle,
} from "../packages/transit/src";

async function shuttle(page: Page, simulated = false) {
  const pilot = (await (await page.request.get("/api/network")).json()) as Network;
  const route = pilot.routes[0];
  const stops = route.stops.slice(0, 2).map((id) => pilot.stops.find((s) => s.id === id));
  const [a, b] = stops;
  if (!a || !b) throw new Error("Missing shuttle endpoints");
  const network: Network = {
    demo: simulated,
    version: "shuttle",
    source: "operator",
    stops: [a, b],
    routes: [{ ...route, stops: [a.id, b.id], shape: [a.point, b.point] }],
  };
  const line = indexNetwork(network).lines.get(route.id);
  if (!line) throw new Error("Missing shuttle route");
  const time = Date.now();
  const vehicle: TrackedVehicle = {
    id: "shuttle-11",
    name: "Valley Shuttle",
    routeId: route.id,
    point: a.point,
    heading: 175,
    speed: 0,
    direction: 1,
    distance: 0,
    recordedAt: time,
    offRoute: false,
    simulated,
    departAt: simulated ? time + 30_000 : undefined,
  };
  const snapshot: Snapshot = { time, networkVersion: network.version, vehicles: [vehicle] };
  await page.route("**/api/network", (r) => r.fulfill({ json: network }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: snapshot, headers: { "Aayo-Cursor": "v2-shuttle" } }),
  );
  await page.clock.install();
  return {
    vehicle,
    nextCycle: async () => {
      const halfCycle = 45_000 + (line.length * 3600) / route.speed;
      snapshot.time = time + Math.round(2 * halfCycle);
      snapshot.vehicles = [
        { ...vehicle, recordedAt: snapshot.time, departAt: snapshot.time + 30_000 },
      ];
      await page.clock.fastForward(5100);
    },
    turn: async () => {
      snapshot.time += 110_000;
      snapshot.vehicles = [
        {
          ...vehicle,
          point: b.point,
          heading: 355,
          recordedAt: snapshot.time,
          distance: line.length,
          direction: -1,
          departAt: simulated ? snapshot.time + 41_500 : undefined,
        },
      ];
      await page.clock.fastForward(5100);
    },
  };
}

test("a selected GPS departure follows the new direction after its terminal", async ({ page }) => {
  const { turn } = await shuttle(page);
  const details = page.getByRole("complementary");
  await page.goto("/");
  await details.getByRole("button", { name: /B1 Bhrikutimandap/ }).click();
  await expect(details.getByRole("heading", { name: "Bhrikutimandap" })).toBeVisible();
  await turn();
  await expect(details.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await expect(details.getByRole("status")).toContainText("Selected trip no longer active");
  await expect(details.getByText("Next stop", { exact: true })).toBeVisible();
  await expect(details.getByRole("listitem").first()).toContainText("Bhrikutimandap");
  await details.getByRole("button", { name: "Show full route" }).click();
  await expect(details.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await expect(page).not.toHaveURL(/boarding=/);
});

test("a simulated return shows the intended boarding and can switch to current tracking", async ({
  page,
}) => {
  const { turn } = await shuttle(page, true);
  const details = page.getByRole("complementary");
  await page.goto("/?stop=bhrikutimandap");
  await details.getByRole("button", { name: /B1 Ratna Park/ }).click();
  const upcoming = page.url();
  await expect(details.getByText("Currently towards Bhrikutimandap")).toBeVisible();
  await page.locator(".map-bus.active").click();
  await expect(page).toHaveURL(upcoming);
  await expect(details.getByText(/Board at Bhrikutimandap/)).toBeVisible();
  await expect(details.locator(".boarding-selection")).toContainText(/Departs .* · \d+ min/);
  await expect(details.getByRole("list", { name: "Scheduled trip" })).toBeVisible();
  await details.getByRole("button", { name: "Track current trip" }).click();
  await expect(details.getByRole("heading", { name: "Bhrikutimandap" })).toBeVisible();
  await expect(details.getByText("Next stop", { exact: true })).toBeVisible();
  await page.goto(upcoming);
  await expect(details.getByText("Currently towards Bhrikutimandap")).toBeVisible();
  await turn();
  await expect(details.getByText("Next stop", { exact: true })).toBeVisible();
  await expect(details.getByText("Scheduled trip")).toHaveCount(0);
  await expect(details.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await expect(details.getByText(/no longer active/)).toHaveCount(0);
});

test("a later circuit of the same vehicle does not revive the selected trip", async ({ page }) => {
  const { turn, nextCycle } = await shuttle(page, true);
  const details = page.getByRole("complementary");
  const card = details.locator(".vehicle-card");
  await page.goto("/plan?from=ratna-park&to=bhrikutimandap");
  await details.getByRole("button", { name: /Valley Shuttle Departs/ }).click();
  const original = page.url();
  await expect(card).toContainText("Board at Ratna Park");
  await expect(card).toContainText("Get off at Bhrikutimandap");
  await turn();
  await expect(card.getByRole("status")).toContainText("Selected trip no longer active");
  await nextCycle();
  await expect(details.getByRole("heading", { name: "Bhrikutimandap" })).toBeVisible();
  await expect(card).not.toContainText(/Board at|Get off at/);
  await page.reload();
  await expect(page).toHaveURL(original);
  await expect(card.getByRole("status")).toContainText("Selected trip no longer active");
  await expect(card).not.toContainText(/Board at|Get off at/);
  await details.getByRole("button", { name: "Back", exact: true }).click();
  await details.getByRole("button", { name: /Valley Shuttle Departs/ }).click();
  await expect(page).not.toHaveURL(original);
  await expect(card).toContainText("Board at Ratna Park");
  await expect(card).toContainText("Get off at Bhrikutimandap");
});

test("search marks delayed and off-route signals before a rider opens the vehicle", async ({
  page,
}) => {
  const { vehicle } = await shuttle(page);
  vehicle.recordedAt -= 90_000;
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops/ }).click();
  const search = page.getByRole("dialog");
  const field = search.getByRole("searchbox");
  await field.fill("Valley Shuttle");
  await expect(
    search.getByRole("button", { name: /Valley Shuttle.*Signal delayed/ }),
  ).toBeVisible();
  vehicle.recordedAt += 90_000;
  vehicle.offRoute = true;
  await page.clock.fastForward(5100);
  await expect(search.getByRole("button", { name: /Valley Shuttle.*Off route/ })).toBeVisible();
  await expect(search.getByText(/Towards/)).toHaveCount(0);

  // A rename changes the search keys even when the ID and fleet size stay the same.
  await page.route(
    "**/api/live",
    (r) => {
      expect(r.request().headers()["aayo-base"]).toBe("v2-shuttle");
      expect(r.request().headers()["aayo-delta"]).toBe("names-v1");
      const update: FeedDelta = {
        time: vehicle.recordedAt + 5000,
        networkVersion: "shuttle",
        base: "v2-shuttle",
        names: { 0: "Hill Shuttle" },
        changes: [],
        elapsed: [],
        dx: [],
        dy: [],
        speed: [],
        heading: [],
        mm: [],
        direction: [],
        offRoute: [],
        traffic: {},
      };
      return r.fulfill({ json: update, headers: { "Aayo-Cursor": "v2-renamed" } });
    },
    { times: 1 },
  );
  await page.clock.fastForward(5100);
  await expect(search.getByText("No results")).toBeVisible();
  await field.fill("hill");
  await expect(search.getByRole("button", { name: /Hill Shuttle.*Off route/ })).toBeVisible();
});

test("offline notice leaves the last route and a small phone's destination field usable", async ({
  page,
  browserName,
  isMobile,
}) => {
  let offline = true;
  await page.route("**/api/live", (r) => (offline ? r.fulfill({ status: 503 }) : r.continue()));
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/");
  await expect(page.getByText(/Vehicle updates unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Routes", exact: true }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: /M6.*Aakashdhara/ }).click();
  await expect(panel.getByRole("heading", { name: "Aakashdhara" })).toBeVisible();
  // A cutout and the offline banner both reduce the space for map controls.
  await page.setViewportSize({ width: 844, height: 390 });
  const screen =
    isMobile && browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  if (screen) {
    await screen.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { left: 47, right: 47, bottom: 21 },
    });
    await expect
      .poll(() =>
        page.locator(".rider-header, .transit-map, .service-notice").evaluateAll(
          (elements) =>
            elements.length === 3 &&
            elements.every((el) => {
              const { left, right, bottom } = el.getBoundingClientRect();
              return left >= 47 && right <= 844 - 47 && bottom <= 390 - 21;
            }),
        ),
      )
      .toBe(true);
  }
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Recenter" }).click();
  const menu = page.locator(".layer-options");
  for (const [width, height, top, bottom] of [
    [480, 320, 0, 0],
    [375, 600, 24, 16],
  ]) {
    await screen?.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top, bottom, left: 0, right: 0 },
    });
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Map layers" }).click();
    await expect(menu.getByRole("button")).toHaveCount(5);
    await expect
      .poll(() =>
        menu.evaluate((el) => {
          const scale = document.querySelector(".map-scale")?.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return (
            el.scrollHeight <= el.clientHeight + 1 &&
            scale &&
            (box.bottom <= scale.top || box.left >= scale.right)
          );
        }),
      )
      .toBe(true);
    await menu.getByRole("button", { name: "Zoom out" }).click();
    await page.keyboard.press("Escape");
  }
  await screen?.detach();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/plan");
  await expect(page.getByText(/Vehicle updates unavailable/)).toBeVisible();
  await panel.getByRole("button", { name: "Where to?" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText(/Vehicle updates unavailable/)).toHaveCount(0);
  await page.getByRole("button", { name: "Offline" }).click();
  offline = false;
  await page.getByRole("button", { name: "Retry vehicle updates" }).click();
  await expect(page.getByRole("button", { name: "Simulation" })).toBeVisible();
});
