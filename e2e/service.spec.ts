import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import type { Network, Session, Snapshot, TrackedVehicle } from "../packages/transit/src";

async function network(page: Page) {
  return (await (await page.request.get("/api/network")).json()) as Network;
}

function report(data: Network, overrides: Partial<TrackedVehicle> = {}): Snapshot {
  const time = Date.now();
  return {
    time,
    networkVersion: data.version,
    vehicles: [
      {
        id: "probe-1",
        name: "Valley One",
        point: data.routes[0].shape[0],
        heading: 175,
        speed: 17,
        routeId: data.routes[0].id,
        distance: 0,
        direction: 1,
        recordedAt: time,
        offRoute: false,
        ...overrides,
      },
    ],
  };
}

test("a crowded phone map exposes clear stop targets with vehicles hidden or after zoom", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 823 });
  const data = await network(page);
  // At the initial zoom this bus is 28 CSS pixels from Bhadrakali.
  await page.route("**/api/live", (route) =>
    route.fulfill({
      json: report(data, { point: [85.32052, 27.69855], distance: 1173, heading: 120 }),
    }),
  );
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(map.getByRole("button", { name: "B1 · Valley One" })).toBeVisible();
  async function checkTargets() {
    await page.evaluate(() => document.fonts.ready);
    const results = await new AxeBuilder({ page }).withRules(["target-size"]).analyze();
    const problems = results.violations.flatMap((rule) => rule.nodes.map((n) => n.target));
    expect(problems).toEqual([]);
  }
  await checkTargets();
  const layers = map.getByRole("button", { name: "Map layers" });
  const vehicles = map.getByRole("button", { name: "Vehicles", exact: true });
  const stop = map.getByRole("button", { name: "Stop: Bhadrakali" });
  await stop.click({ trial: true });
  await map.getByRole("button", { name: "Stop: Tripureshwor" }).click({ trial: true });
  await layers.click();
  await vehicles.click();
  await layers.click();
  await stop.click({ trial: true });
  await layers.click();
  await vehicles.click();
  await map.getByRole("button", { name: "Zoom in" }).click();
  await layers.click();
  await checkTargets();
  await stop.click();
  await expect(page.getByRole("heading", { name: "Bhadrakali" })).toBeVisible();
});

test("losing a held vehicle during a GPS refresh releases the map when the pointer lifts outside it", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  const data = await network(page);
  let available = true;
  await page.route("**/api/live", (route) => {
    const json = report(data, { point: [85.32052, 27.69855], distance: 1173 });
    if (!available) json.vehicles = [];
    return route.fulfill({ json });
  });
  await page.goto("/");
  const bus = page.getByRole("button", { name: "B1 · Valley One" });
  const pin = page.getByRole("button", { name: "Ratna Park", exact: true });
  const top = () => pin.evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await bus.hover();
  await page.mouse.down();
  available = false;
  await page.clock.fastForward(5100);
  await expect(bus).toHaveCount(0);
  await page.mouse.move(195, 89);
  await page.mouse.up();
  // Hovering over the map again with the button up must not pan it.
  await page.mouse.move(195, 240);
  await expect.poll(top).toBeCloseTo(before, 0);
  if (hasTouch) await pin.tap();
  else await pin.click();
  await expect(page).toHaveURL(/stop=ratna-park/);
});

test("a departing bus leaves the whole stop button usable from its first frame", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 823 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  const data = await network(page);
  let departed = false;
  await page.route("**/api/live", (route) =>
    route.fulfill({
      json: report(data, {
        point: departed ? [85.32052, 27.69864] : [85.32155, 27.69843],
        direction: -1,
        heading: 283,
      }),
    }),
  );
  await page.goto("/");
  const bus = page.getByRole("button", { name: "B1 · Valley One" });
  const stop = page.getByRole("button", { name: "Stop: Singha Durbar" });
  await expect(bus).toBeVisible();
  await expect(stop).toHaveCount(0);
  // The settled positions are clear. Freeze any motion at its starting
  // position as soon as the second fix is rendered, before the next paint.
  await bus.evaluate((button) => {
    const observer = new MutationObserver(() => {
      for (const animation of button.getAnimations()) {
        animation.pause();
        animation.currentTime = 0;
      }
      observer.disconnect();
    });
    observer.observe(button, { attributes: true, attributeFilter: ["style"] });
  });
  departed = true;
  await page.clock.fastForward(5100);
  await expect(stop).toBeVisible();
  const bottom = await bus.evaluate((button) => button.getBoundingClientRect().bottom);
  const top = await stop.evaluate((button) => button.getBoundingClientRect().top);
  expect(bottom).toBeLessThanOrEqual(top);
  await stop.click();
  await expect(page.getByRole("heading", { name: "Singha Durbar" })).toBeVisible();
});

const appScript = /\/assets\/app-[\w-]+\.js$/;

async function hold(page: Page, path: string | RegExp) {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(path, async (route) => {
    await pending;
    await route.continue();
  });
  return release;
}

test("a late Nepali font leaves the destination readable and tappable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("aayo:language", "ne"));
  const font = "**/*devanagari*.woff2";
  const release = await hold(page, font);
  const pins = page.locator(".map-pin .pin-name");
  try {
    await Promise.all([
      page.waitForRequest(font),
      page.goto("/plan?from=sankhu&to=aakashdhara", { waitUntil: "domcontentloaded" }),
    ]);
    await expect(pins).toHaveText(["साँखु", "आकाशधारा"]);
    await expect(pins.last()).toBeInViewport();
  } finally {
    release();
  }
  // WebKit can resolve document.fonts.ready while a font is still downloading.
  await page.evaluate(async () => {
    const face = [...document.fonts].find((font) => font.family.includes("Devanagari"));
    if (!face) throw Error("Missing Nepali font");
    await face.loaded;
  });
  await expect
    .poll(() => pins.evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth)))
    .toEqual([0, 0]);
  await pins.last().click();
  await expect(page.getByRole("searchbox", { name: "कहाँ जाँदै हुनुहुन्छ?" })).toBeFocused();
});

test("home stop, catalogue and GPS load once while the interface downloads", async ({
  page,
  baseURL,
}) => {
  const Origin = new URL("/", baseURL).origin;
  const signup = await page.request.post("/api/register", {
    headers: { Origin },
    data: { username: `rider-${randomUUID().slice(0, 12)}`, password: randomUUID() },
  });
  expect(signup.status()).toBe(200);
  const { user } = (await signup.json()) as Session;
  if (!user) throw new Error("Missing rider");
  const saved = await page.request.put("/api/preferences", {
    headers: {
      Origin,
      "X-Aayo-User": user.username,
      "X-Aayo-Preference-Revision": user.preferenceRevision,
    },
    data: { ...user.preferences, language: "ne", homeStop: "nagarkot" },
  });
  expect(saved.status()).toBe(200);
  const reads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) reads.push(path);
  });
  const release = await hold(page, appScript);
  try {
    const [account, catalogue, live] = await Promise.all([
      page.waitForResponse("**/api/session", { timeout: 5000 }),
      page.waitForResponse("**/api/network", { timeout: 5000 }),
      page.waitForResponse("**/api/live", { timeout: 5000 }),
      page.goto("/", { waitUntil: "commit" }),
    ]);
    expect((await account.json()).user?.username).toBe(user.username);
    for (const response of [catalogue, live]) {
      const headers = await response.request().allHeaders();
      expect("cookie" in headers).toBe(false);
      expect(headers.referer).toBeUndefined();
    }
    await expect(page.locator("aside")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator("aside h1")).toHaveText("नगरकोट");
  await expect(page.locator(".departure").first()).toBeVisible();
  expect(reads.sort()).toEqual(["/api/live", "/api/network", "/api/session"]);
});

test("a slow start rechecks old GPS without offering an expired departure", async ({ page }) => {
  const data = await network(page);
  const reportTime = Date.now();
  await page.clock.setFixedTime(reportTime);
  let reads = 0;
  await page.route("**/api/live", (route) => {
    reads++;
    return reads === 1 ? route.fulfill({ json: report(data) }) : route.fulfill({ status: 503 });
  });
  const release = await hold(page, appScript);
  try {
    const [first] = await Promise.all([
      page.waitForResponse("**/api/live", { timeout: 5000 }),
      page.goto("/routes?line=B1&vehicle=probe-1", { waitUntil: "commit" }),
    ]);
    await first.finished();
    await page.clock.setFixedTime(reportTime + 50_000);
  } finally {
    release();
  }
  const panel = page.getByRole("complementary");
  await expect(panel.getByText(/Signal delayed/)).toBeVisible();
  await expect(panel.getByText("Next stop", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Updates paused/)).toBeVisible();
  expect(reads).toBe(2);
});

test("a failed session check leaves public departures usable and can be retried", async ({
  page,
}) => {
  let checks = 0;
  await page.route("**/api/session", (route) => {
    checks++;
    return checks === 1 ? route.fulfill({ status: 503 }) : route.continue();
  });
  const release = await hold(page, appScript);
  try {
    const [first] = await Promise.all([
      page.waitForResponse("**/api/session", { timeout: 5000 }),
      page.goto("/", { waitUntil: "commit" }),
    ]);
    await first.finished();
  } finally {
    release();
  }
  await expect(page.locator(".departure").first()).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Check your connection and try again.");
  expect(checks).toBe(1);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Aayo" })).toBeVisible();
  expect(checks).toBe(2);
});

test("rider pages start one live read while the catalogue is in flight", async ({ page }) => {
  let reads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/live")) reads++;
  });
  for (const [path, name] of [
    ["/login", "Sign in to Aayo"],
    ["/tracker", "Vehicle GPS sender"],
    ["/suggest", "Suggestion box unavailable"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  expect(reads).toBe(0);
  const release = await hold(page, "**/api/network");
  try {
    await Promise.all([
      page.waitForResponse("**/api/live", { timeout: 5000 }),
      page.goto("/plan?from=sankhu&to=aakashdhara"),
    ]);
    await expect(page.getByText("Loading Aayo…")).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText(/Reach by/)).toBeVisible();
  expect(reads).toBe(1);
});

test("a slow first report keeps directions usable without claiming the feed is empty", async ({
  page,
}) => {
  const release = await hold(page, "**/api/live");
  const panel = page.getByRole("complementary");
  const search = page.getByRole("dialog");
  await page.goto("/plan?from=sankhu&to=aakashdhara");
  try {
    await expect(panel.getByText(/Change at Chabahil/)).toBeVisible();
    await expect(panel).not.toContainText("No full live connection");
    await expect(panel.getByRole("status")).toContainText("Checking departures");
    await page.getByRole("button", { name: "Routes", exact: true }).click();
    const line = panel.getByRole("button", { name: /^B1 Ratna Park/ });
    await expect(line).not.toContainText("reporting");
    await line.click();
    await expect(panel.getByRole("listitem")).toHaveCount(20);
    await panel.getByRole("button", { name: "Vehicles", exact: true }).click();
    await expect(panel.getByRole("status")).toContainText("Loading vehicles");
    await expect(panel).not.toContainText("No recent signals");
    await page.getByRole("button", { name: /Search stops/ }).click();
    await search.getByRole("searchbox").fill("demo-0001");
    await expect(search.getByRole("status")).toContainText("Loading vehicles");
    await expect(search).not.toContainText("No results");
  } finally {
    release();
  }
  await search.getByRole("button", { name: /KTM 0001/ }).click();
  await expect(panel.getByText(/Vehicle ID: demo-0001/)).toBeVisible();
});

test("catalogue and live requests recover independently, including the first empty feed", async ({
  page,
}) => {
  let failed = true;
  let noFeed = true;
  const data = await network(page);
  await page.route("**/api/network", (route) =>
    failed ? route.fulfill({ status: 503 }) : route.continue(),
  );
  let liveReads = 0;
  await page.route("**/api/live", (route) => {
    liveReads++;
    return noFeed
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { ...report(data), vehicles: [] } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "We couldn’t load the network" })).toBeVisible();
  failed = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/Vehicle updates unavailable/)).toBeVisible();
  expect(liveReads).toBe(1);
  await expect(page.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  const panel = page.getByRole("complementary");
  const untimed = panel.getByRole("button", { name: /^B1 Bhaktapur Bus · View stops/ });
  await expect(untimed).toBeVisible();
  await expect(panel.getByRole("button", { name: /^B1 Ratna Park/ })).toHaveCount(0);
  noFeed = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(panel.getByText("No estimates", { exact: true })).toBeVisible();
  await expect(page.getByText(/Vehicle updates unavailable/)).toHaveCount(0);
  await untimed.click();
  await expect(panel.getByRole("list", { name: "Route stops" })).toBeVisible();
  await expect(panel.getByRole("listitem").first()).toContainText("Ratna Park");
  await expect(panel.getByRole("listitem").last()).toContainText("Bhaktapur");
  await expect(panel.locator(".eta")).toHaveCount(0);
  await page.goto("/plan?from=kirtipur&to=bhaktapur");
  await expect(panel.getByRole("status")).toHaveText(
    "No full live connection. Wait time is excluded.",
  );
  await expect(page.getByText(/Reach by/)).toHaveCount(0);
});

test("partial coverage keeps the unreported return direction available without an ETA", async ({
  page,
}) => {
  const data = await network(page);
  await page.route("**/api/live", (r) => r.fulfill({ json: report(data) }));
  await page.goto("/?stop=koteshwor");
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Bus", exact: true }).click();
  const forward = panel.getByRole("button", { name: /^B1 Bhaktapur/ });
  const reverse = panel.getByRole("button", { name: /^B1 Ratna Park/ });
  await expect(forward).toContainText("Valley One");
  await expect(forward).toContainText(/\d+ min/);
  await expect(reverse).toContainText("View stops");
  await expect(reverse.locator(".eta")).toHaveCount(0);
  await expect(panel.getByText("Directions without estimates")).toBeVisible();
  await expect(panel.getByRole("button", { name: /^B9 Koteshwor/ })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /^B9 Sanga/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^S1 / })).toHaveCount(0);
  await reverse.click();
  await expect(panel.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  await expect(panel.getByRole("listitem").first()).toContainText("Bhaktapur");
  await expect(panel.locator(".eta")).toHaveCount(0);
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Koteshwor" })).toBeVisible();
  await panel.getByRole("button", { name: "Tempo", exact: true }).click();
  await expect(panel.getByText("No routes for this type")).toBeVisible();
  await panel.getByRole("button", { name: "Show all vehicle types" }).click();
  await expect(reverse).toBeVisible();
  await expect(panel.getByRole("button", { name: /^S1 Lagankhel/ })).toBeVisible();
});

test("route and stop controls still work when the street layer fails", async ({ page }) => {
  await page.route("**/assets/valley-*.json", (route) => route.fulfill({ status: 503 }));
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/routes?line=B1");
  const warning = page
    .getByRole("region", { name: /Transit map|यातायात नक्सा/ })
    .getByRole("status");
  await expect(warning).toHaveText("Streets unavailable");
  await expect(page.getByRole("link", { name: /OpenStreetMap contributors/ })).toHaveAttribute(
    "href",
    "https://www.openstreetmap.org/copyright",
  );
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 480],
    [520, 360],
    [768, 360],
  ]) {
    await page.setViewportSize({ width, height });
    if (width === 520) {
      await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
      await expect(warning).toHaveText("सडक नक्सा खुलेन");
      await page.evaluate(() => document.fonts.ready);
    }
    await expect
      .poll(() =>
        warning.evaluate((el) => {
          const map = el.closest("section");
          if (!map || el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
            return false;
          const box = el.getBoundingClientRect();
          const bounds = map.getBoundingClientRect();
          if (
            box.left < bounds.left ||
            box.right > bounds.right ||
            box.top < bounds.top ||
            box.bottom > bounds.bottom
          )
            return false;
          const targets = map.querySelectorAll("button, .map-pin span, .map-scale, .osm");
          return [...targets].every((target) => {
            if (!target.getClientRects().length || getComputedStyle(target).visibility === "hidden")
              return true;
            const r = target.getBoundingClientRect();
            // Firefox can round the same flex edge differently on each child.
            const dx = Math.min(box.right, r.right) - Math.max(box.left, r.left);
            const dy = Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top);
            return dx < 0.01 || dy < 0.01;
          });
        }),
      )
      .toBe(true);
    if (width === 520) await page.getByRole("button", { name: "Switch to English" }).click();
  }
  await page.getByRole("button", { name: "Recenter" }).click();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /Koteshwor/ })
    .click();
  await expect(page.getByRole("heading", { name: "Koteshwor" })).toBeVisible();
});

test("numeric-looking operator route and vehicle IDs round-trip through a map link", async ({
  page,
}) => {
  const data = await network(page);
  const route = { ...data.routes[0], id: "12" };
  const catalogue = {
    ...data,
    routes: [route],
    stops: data.stops.filter((s) => route.stops.includes(s.id)),
    demo: false,
    source: "operator" as const,
  };
  await page.route("**/api/network", (r) => r.fulfill({ json: catalogue }));
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: report(catalogue, { id: "001234567890123456789" }) }),
  );
  const path = "/routes?line=12&vehicle=001234567890123456789";
  await page.goto(path);
  const panel = page.getByRole("complementary");
  await expect(panel.getByText("Vehicle ID: 001234567890123456789")).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(path);
  await expect(panel.getByText("Vehicle ID: 001234567890123456789")).toBeVisible();
});

test("a disconnected handset ages its last fix and clears the expired vehicle", async ({
  page,
  context,
}) => {
  const data = await network(page);
  await page.route("**/api/live", (route) => route.fulfill({ json: report(data) }));
  await page.clock.install();
  await page.goto("/routes?line=B1&vehicle=probe-1");
  const details = page.getByRole("complementary");
  await expect(details.getByText("Valley One", { exact: true })).toBeVisible();
  await expect(details.getByText("Next stop", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/Updates paused/)).toBeVisible();
  await page.clock.fastForward(50_000);
  await expect(details.getByText(/Signal delayed/)).toBeVisible();
  await expect(details.getByText("Next stop", { exact: true })).toHaveCount(0);
  await page.clock.fastForward(300_000);
  await expect(details.getByText("Vehicle signal unavailable")).toBeVisible();
  await context.setOffline(false);
  await expect(details.getByText("Valley One", { exact: true })).toBeVisible();
  await expect(page.getByText(/Updates paused/)).toHaveCount(0);
});

test("a fresh off-route sample stays inspectable without offering a departure", async ({
  page,
}) => {
  const data = await network(page);
  await page.route("**/api/live", (route) =>
    route.fulfill({ json: report(data, { offRoute: true, direction: -1, point: [85.32, 27.72] }) }),
  );
  await page.goto("/");
  await expect(page.getByText("No estimates", { exact: true })).toBeVisible();
  await expect(page.getByRole("complementary").locator(".eta")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/routes?line=B1&vehicle=probe-1");
  const details = page.getByRole("complementary");
  await expect(details.getByText("Off route. Predictions paused.")).toBeInViewport({ ratio: 1 });
  await expect(details.getByRole("heading", { level: 1 })).toHaveText("Direction unknown");
  await expect(details.locator(".line-title p")).toHaveText("Ratna Park ↔ Bhaktapur");
  await expect(details.locator(".line-title p")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".map-bus.active")).toBeInViewport({ ratio: 1 });
  await expect(details.getByText("Next stop", { exact: true })).toHaveCount(0);
  await expect(details.getByText("Due", { exact: true })).toHaveCount(0);
  await details.getByRole("button", { name: "Show full route" }).click();
  await expect(details.getByRole("heading", { level: 1 })).toHaveText("Bhaktapur");
  await expect(details.locator(".eta")).toHaveCount(0);
});

test("a GPS fix outside street coverage shows coordinates and returns to the map on entry", async ({
  page,
}) => {
  const data = await network(page);
  let snapshot = report(data, { point: [85.55, 27.705], offRoute: true });
  await page.route("**/api/live", (r) => r.fulfill({ json: snapshot }));
  await page.clock.install();
  await page.goto("/routes?line=B1&vehicle=probe-1");
  const panel = page.getByRole("complementary");
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(panel.getByRole("status")).toContainText("Outside map coverage");
  await expect(panel.getByText("27.70500° N, 85.55000° E")).toBeVisible();
  await expect(map.locator(".map-bus.active")).toHaveCount(0);
  await expect(map.getByRole("button", { name: "Bhaktapur" })).toBeInViewport();
  await expect(panel.locator(".eta")).toHaveCount(0);
  snapshot = report(data, { point: [85.53, 27.83], offRoute: true });
  await page.clock.fastForward(5100);
  await expect(map.locator(".map-bus.active")).toBeInViewport();
  await expect(panel.getByText(/Outside map coverage/)).toHaveCount(0);
  await expect(panel.getByText("Off route. Predictions paused.")).toBeVisible();
  snapshot = report(data);
  await page.clock.fastForward(5100);
  await expect(panel.getByText("Next stop", { exact: true })).toBeVisible();
});

test("a changed network refreshes before matching a new snapshot", async ({ page }) => {
  const data = await network(page);
  const replacement: Network = {
    version: "operator-test",
    source: "operator",
    demo: false,
    routes: [{ ...data.routes[0], code: "OK1" }],
    stops: data.stops.filter((s) => data.routes[0].stops.includes(s.id)),
  };
  let initial = true;
  await page.route("**/api/network", async (route) => {
    const first = initial;
    initial = false;
    await route.fulfill({ json: first ? data : replacement });
  });
  await page.route("**/api/live", (route) => route.fulfill({ json: report(replacement) }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "GPS feed" })).toBeVisible();
  await expect(page.getByRole("button", { name: /OK1 Bhaktapur/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tempo", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "GPS feed" }).click();
  await expect(page.getByText(/operator supplied/)).toBeVisible();
  await expect(page.getByText(/illustrative/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pilot routes" })).toHaveCount(0);
});
