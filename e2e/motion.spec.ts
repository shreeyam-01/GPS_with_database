import { expect, type Page, test } from "@playwright/test";
import {
  along,
  indexNetwork,
  LAT_SCALE,
  LON_SCALE,
  type Network,
  type TrackedVehicle,
} from "../packages/transit/src";

test("a rider applies a shared GPS update and accepts a full withdrawal on the next poll", async ({
  page,
}) => {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("B1 missing");
  const seen: (string | undefined)[] = [];
  const start = Date.now();
  const vehicle = {
    id: "local-1",
    routeId: "B1",
    name: "Test Bus",
    distance: 100,
    speed: 18,
    direction: 1,
    recordedAt: start,
    ...along(line, 100),
    offRoute: false,
  };
  await page.clock.install();
  await page.route("**/api/network", (route) => route.fulfill({ json: network }));
  await page.route("**/api/live", (route) => {
    const i = seen.length;
    seen.push(route.request().headers()["aayo-base"]);
    const time = start + 5000 * i;
    const next = along(line, 150);
    return route.fulfill({
      headers: { "Aayo-Cursor": `v2-${i}` },
      json: {
        networkVersion: network.version,
        time,
        ...(i === 1
          ? {
              base: "v2-0",
              traffic: {},
              changes: [1],
              elapsed: [5000],
              dx: [(next.point[0] - vehicle.point[0]) * LON_SCALE],
              dy: [(next.point[1] - vehicle.point[1]) * LAT_SCALE],
              speed: [23],
              heading: [next.heading],
              mm: [50000],
              direction: [1],
              offRoute: [false],
            }
          : { vehicles: i === 0 ? [vehicle] : [] }),
      },
    });
  });
  await page.goto("/?line=B1&vehicle=local-1");
  const card = page.locator(".vehicle-card");
  await expect(card).toContainText("18 km/h");
  await page.clock.fastForward(5100);
  await expect(card).toContainText("23 km/h");
  await expect(page.locator(".map-bus.active")).toHaveAttribute("data-vehicle", vehicle.id);
  await page.clock.fastForward(5100);
  await expect(page.locator(".map-bus")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  expect(seen).toEqual([undefined, "v2-0", "v2-1"]);
});

test("Watch a bus follows a moving simulator with an accessible pause and manual map control", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.getByRole("button", { name: "Watch a bus" }).click();
  const bus = page.locator(".map-bus.active");
  const recenter = page.getByRole("button", { name: "Recenter" });
  await expect(bus).toBeInViewport();
  await expect(recenter).toHaveAttribute("data-follow", "");
  const id = await bus.getAttribute("data-vehicle");
  expect(id).toMatch(/^demo-\d+$/);
  await expect(page.locator(".vehicle-card")).toContainText(`Vehicle ID: ${id}`);
  await expect(page.locator(".vehicle-card")).not.toContainText("Simulated");
  const position = () =>
    bus.evaluate((el) => {
      const { x, y } = el.getBoundingClientRect();
      return { x, y };
    });
  const before = await position();
  await expect
    .poll(async () => {
      const after = await position();
      return Math.hypot(after.x - before.x, after.y - before.y);
    })
    .toBeGreaterThan(3);
  await expect(bus).toHaveAttribute("data-vehicle", id ?? "");
  await page.getByRole("button", { name: "Pause motion" }).click();
  const animations = () =>
    bus.evaluate(
      (button) =>
        button
          .getAnimations({ subtree: true })
          .filter(
            (a) =>
              a.effect instanceof KeyframeEffect &&
              a.effect.getKeyframes().some((frame) => frame.transform),
          ).length,
    );
  await expect.poll(animations).toBe(0);
  await page.getByRole("button", { name: "Resume motion" }).click();
  await expect.poll(animations).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(animations).toBe(0);
  await expect(page.getByRole("button", { name: "Pause motion" })).toHaveCount(0);
  const point = await position();
  await page.mouse.move(point.x + 10, point.y + 10);
  await page.mouse.down();
  await page.mouse.move(point.x + 50, point.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect(recenter).not.toHaveAttribute("data-follow", "");
  await recenter.click();
  await expect(recenter).toHaveAttribute("data-follow", "");
  await expect(bus).toBeInViewport();
});

async function observed(page: Page) {
  const network: Network = await (await page.request.get("/api/network")).json();
  network.demo = false;
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("B1 missing");
  const start = Date.now();
  let time = start;
  const vehicle: TrackedVehicle = {
    id: "bus-1",
    routeId: "B1",
    name: "Bus One",
    distance: 100,
    speed: 18,
    direction: 1,
    recordedAt: start,
    ...along(line, 100),
    offRoute: false,
  };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.route("**/api/network", (r) => r.fulfill({ json: network }));
  await page.route("**/api/live", (r) =>
    r.fulfill({
      json: { time, networkVersion: network.version, vehicles: [vehicle] },
    }),
  );
  await page.goto("/?line=B1&vehicle=bus-1");
  const marker = page.locator(".map-bus.active");
  await expect(marker).toBeInViewport();
  const advance = async (distance?: number, offRoute = false) => {
    time += 5000;
    if (distance !== undefined)
      Object.assign(vehicle, along(line, distance), { recordedAt: time, distance, offRoute });
    const read = page.waitForResponse("**/api/live");
    await page.clock.fastForward(5100);
    await (await read).finished();
  };
  return { marker, advance };
}

test("a GPS marker waits for a second reading, moves between fixes and stops on a detour", async ({
  page,
}) => {
  const { marker, advance } = await observed(page);
  const movements = () =>
    marker.evaluate(
      (el) =>
        el
          .getAnimations()
          .filter(
            (a) => a.effect instanceof KeyframeEffect && !!a.effect.getKeyframes()[0]?.transform,
          ).length,
    );
  expect(await movements()).toBe(0);
  await advance();
  await expect(page.locator(".vehicle-card")).toContainText("5s ago");
  expect(await movements()).toBe(0);
  await advance(150);
  await expect.poll(movements).toBe(1);
  const trip = await marker.evaluate((el) => {
    const keyframes = (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes();
    const xy = (i: number) => new DOMMatrix(String(keyframes[i].transform));
    const a = xy(0);
    const b = xy(keyframes.length - 1);
    return Math.hypot(b.e - a.e, b.f - a.f);
  });
  expect(trip).toBeGreaterThan(20);
  expect(trip).toBeLessThan(27);
  await advance(175, true);
  await expect(page.getByText("Off route. Predictions paused.")).toBeVisible();
  expect(await movements()).toBe(0);
  await expect(page.locator(".ride-progress")).toHaveCount(0);
  await expect(marker).toHaveAccessibleName("B1 · Bus One · Off route");
  await expect(marker.locator(".vehicle-arrow")).toHaveCount(0);
  await expect(marker.locator(".vehicle-paused")).toBeVisible();
  await advance(200, true);
  await expect(marker.locator(".vehicle-arrow")).toHaveCount(0);
  await advance(225);
  await expect(marker).toHaveAccessibleName("B1 · Bus One");
  await expect(marker.locator(".vehicle-arrow")).toBeVisible();
  await expect(marker.locator(".vehicle-paused")).toHaveCount(0);
  await expect(page.locator(".ride-progress")).toBeVisible();
});

test("another moving bus stays clear of the tappable stop name while following B1", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const network: Network = await (await page.request.get("/api/network")).json();
  const line = indexNetwork(network).lines.get("B1");
  if (!line) throw new Error("B1 missing");
  const time = Date.now();
  // Sample the first five-second path, even when the browser takes longer
  // than one poll to load fonts. The next position can be too close to the
  // stop for this marker to animate. Web Animations still use their own clock.
  await page.clock.setFixedTime(time);
  const stop = line.offsets[line.route.stops.indexOf("lokanthali")];
  const vehicles = [470, -121.5].map((delta, i) => ({
    id: `bus-${i}`,
    routeId: "B1",
    name: `Bus ${i}`,
    distance: stop + delta,
    speed: line.route.speed,
    direction: i ? 1 : -1,
    recordedAt: time,
    ...along(line, stop + delta),
    offRoute: false,
    simulated: true,
  }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time, networkVersion: network.version, vehicles } }),
  );
  await page.goto("/?line=B1&vehicle=bus-0");
  const label = page.getByRole("button", { name: "Stop: Lokanthali" }).locator("span");
  await page.evaluate(() => document.fonts.ready);
  await expect(label).toBeInViewport();
  const other = page.locator('[data-vehicle="bus-1"]');
  await expect(other).toBeInViewport();
  const overlap = await other.evaluate((bus) => {
    const motion = bus.getAnimations()[0];
    const name = document.querySelector('[title="Lokanthali"] .stop-caption');
    if (!motion) throw new Error("Expected the approaching bus to animate");
    if (!name) throw new Error("Expected a stop caption at Lokanthali");
    motion.pause();
    const a = name.getBoundingClientRect();
    for (let ms = 0; ms <= 5000; ms += 125) {
      motion.currentTime = Math.min(ms, 4999);
      const b = bus.getBoundingClientRect();
      if (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top)
        return { time: motion.currentTime, caption: a.toJSON(), bus: b.toJSON() };
    }
    return null;
  });
  expect(overlap).toBeNull();
  await label.click();
  await expect(page).toHaveURL("/?stop=lokanthali");
});
