import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  along,
  indexNetwork,
  type Network,
  type Session,
  type Snapshot,
  type TrackedVehicle,
} from "../packages/transit/src";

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

// Approximate Android text zoom, which enlarges type without widening the screen.
async function doubleText(page: Page, selector: string) {
  await page.evaluate(async (selector) => {
    await document.fonts.ready;
    const labels = document.querySelectorAll<HTMLElement>(selector);
    const sizes = Array.from(labels, (el) => Number.parseFloat(getComputedStyle(el).fontSize));
    labels.forEach((el, i) => {
      el.style.fontSize = `${2 * sizes[i]}px`;
    });
  }, selector);
}

test("double-sized text leaves the stop name clear of both actions and the guide fits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const lang of ["en", "ne"]) {
    await page.goto(`/?stop=new-baneshwor&lang=${lang}`);
    const title = page.locator(".stop-head h1");
    await expect(title).toBeVisible();
    await doubleText(page, "body,.stop-head h1,.directions,.muted-info,.boarding-help");
    const rect = await title.boundingBox();
    const actions = await page.locator(".board-actions").boundingBox();
    expect(rect && actions && rect.y + rect.height <= actions.y + 1).toBe(true);
    await page.goto(lang === "en" ? "/about" : "/ne");
    await doubleText(page, "body,h1,nav a,header a,header p");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThan(2);
    await page.locator(".jump").click();
    await expect(page.locator("#routes")).toBeInViewport();
  }
});

test("double-sized text keeps the phone header and vehicle filters in reach", async ({ page }) => {
  for (const ne of [false, true]) {
    await page.setViewportSize({ width: 412, height: 815 });
    await page.goto("/?stop=new-baneshwor");
    await expect(page.getByRole("heading", { name: "New Baneshwor" })).toBeVisible();
    if (ne) await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
    await doubleText(
      page,
      "body, .brand, .feed-status, .switch-language, .navigation button, .stop-head h1, .directions, .modes button, .sheet-handle small",
    );
    const skip = page.locator(".skip-map");
    await expect(skip).not.toBeInViewport();
    await skip.focus();
    await expect(skip).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".search-trigger")).toBeFocused();
    const header = page.getByRole("banner");
    const signIn = header.getByRole("link", { name: ne ? "साइन इन" : "Sign in" });
    await expect(signIn).toBeInViewport({ ratio: 0.99 });
    const home = header.getByRole("button", { name: ne ? "Aayo गृहपृष्ठ" : "Aayo home" });
    const status = header.getByRole("button", { name: ne ? "सिमुलेसन" : "Simulation" });
    await expect(home).toBeVisible();
    const right = await home.evaluate((el) => el.getBoundingClientRect().right);
    expect(await status.evaluate((el) => el.getBoundingClientRect().left)).toBeGreaterThan(right);
    const dialog = page.getByRole("dialog");
    const close = dialog.getByRole("button", { name: ne ? "बन्द" : "Close", exact: true });
    await status.click();
    const estimate = dialog.getByText(ne ? /“आउँदै”.*३५ सेकेन्ड/ : /“Due”.*35 seconds/);
    await expect(estimate).toContainText(
      ne ? "सवारी छुटिसकेको पनि हुन सक्छ" : "The vehicle may already have left",
    );
    await estimate.scrollIntoViewIfNeeded();
    await expect(estimate).toBeInViewport();
    await close.click();
    const filters = page.getByRole("group", { name: ne ? "सवारीको प्रकार" : "Vehicle type" });
    expect(await filters.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const mini = filters.getByRole("button", { name: ne ? "मिनीबस" : "Minibus" });
    await mini.click();
    await expect(mini).toHaveAttribute("aria-pressed", "true");
    await filters.getByRole("button", { name: ne ? "सबै" : "All", exact: true }).click();
    // In Android WebView, going straight to the planner missed a failure
    // after switching filters and closing the boarding guide.
    const panel = page.getByRole("complementary");
    await panel.getByRole("button", { name: ne ? "कहाँ चढ्ने?" : "Where to board" }).click();
    await expect(dialog).toContainText(ne ? "बुद्धनगर" : "Buddhanagar");
    await close.click();
    await panel.getByRole("button", { name: ne ? "कहाँसम्म?" : "Where to?" }).click();
    await expect(page).toHaveURL("/plan?from=new-baneshwor");
    await expect(
      panel.getByRole("button", { name: ne ? "सिधा (56)" : "Direct (56)" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.setViewportSize({ width: 320, height: 499 });
    const handle = panel.locator(".sheet-handle");
    await expect(handle.locator("small")).toBeVisible();
    const grip = await handle.locator("span").evaluate((el) => el.getBoundingClientRect().right);
    expect(
      await handle.locator("small").evaluate((el) => el.getBoundingClientRect().left),
    ).toBeGreaterThan(grip);
    await header.locator(".switch-language").focus();
    await page.keyboard.press("Tab");
    await expect(signIn).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "आयोमा साइन इन गर्नुहोस्" })).toBeVisible();
});

test("double-sized text keeps the Chabahil change readable and tappable", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 815 });
  await page.goto("/plan?from=sankhu&to=aakashdhara");
  const map = page.getByRole("region", { name: "Transit map" });
  const change = map.getByRole("button", { name: "Change at Chabahil · M6" });
  const label = change.getByText("Chabahil");
  await expect(label).toBeVisible();
  await doubleText(page, "body, .pin-name, .stop-caption, .map-credit, .map-scale");
  await expect(label).toHaveCSS("font-size", "24px");
  await expect
    .poll(() => label.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  await label.click();
  const selection = page.locator(".vehicle-card");
  await expect(selection).toContainText("Board at Chabahil");
  await expect(selection).toContainText("Get off at Aakashdhara");
  await page.setViewportSize({ width: 520, height: 360 });
  const credit = map.getByRole("link", { name: /OpenStreetMap contributors/ });
  await expect(credit).toBeInViewport({ ratio: 0.99 });
  const nearest = map.getByRole("button", { name: "Nearest stop" });
  const edge = await nearest.evaluate((el) => el.getBoundingClientRect().left);
  expect(await credit.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThan(edge);
  await map.getByRole("button", { name: "Map layers" }).click();
  const menu = map.locator(".layer-options");
  await expect(menu.getByRole("button")).toHaveCount(5);
  await doubleText(page, ".layer-options button");
  const bottom = await menu.evaluate((el) => {
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      return Infinity;
    return el.getBoundingClientRect().bottom;
  });
  expect(bottom).toBeLessThanOrEqual(await credit.evaluate((el) => el.getBoundingClientRect().top));
  const routes = menu.getByRole("button", { name: "Routes" });
  await expect(routes.locator(".layer-icon")).toBeVisible();
  const active = await routes.evaluate((el) => getComputedStyle(el).backgroundColor);
  await routes.click();
  await expect(routes).toHaveAttribute("aria-pressed", "false");
  await expect(routes).not.toHaveCSS("background-color", active);
  await routes.click();
  await expect(routes).toHaveAttribute("aria-pressed", "true");
  await expect(routes).toHaveCSS("background-color", active);
  await page.keyboard.press("Escape");
  await expect(map.getByRole("button", { name: "Map layers" })).toBeFocused();
});

test("double-sized text keeps the Koteshwor change visible after a ride preview", async ({
  page,
}) => {
  // Hold four vehicles at their terminals so only the available map space changes.
  const data = await network(page);
  const { lines } = indexNetwork(data);
  const time = Date.now();
  const vehicles = ["S6", "B9", "B4", "B14"].map((id): TrackedVehicle => {
    const line = lines.get(id);
    if (!line) throw new Error(`Missing ${id}`);
    const distance = id === "B14" ? 0 : line.length;
    return {
      id,
      name: id,
      routeId: id,
      distance,
      direction: distance ? -1 : 1,
      ...along(line, distance),
      speed: 0,
      recordedAt: time,
      departAt: time + 30_000,
      offRoute: false,
      simulated: true,
    };
  });
  await page.clock.setFixedTime(time);
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time, networkVersion: data.version, vehicles } }),
  );
  await page.route("**/assets/valley-*.json", (r) => r.fulfill({ status: 503 }));
  await page.addInitScript(() => localStorage.setItem("aayo:language", "ne"));
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/plan?from=nagarkot&to=pharping");
  const map = page.getByRole("region", { name: "यातायात नक्सा" });
  await expect(map.getByRole("status")).toHaveText("सडक नक्सा खुलेन");
  // The map recreates these labels when returning from the vehicle.
  await page.addStyleTag({
    content: `
    body { font-size: 28px }
    .stop-caption:lang(ne) { font-size: 26px }
    .pin-name { font-size: 25px }
    .map-credit, .osm { font-size: 20px }
    .map-scale { font-size: 21px }
  `,
  });
  const change = map.getByRole("button", { name: "कोटेश्वर · B4 मा बदल्नुहोस्" });
  await expect(change).toContainText("B4");
  await map.getByRole("button", { name: "जगाती · B9 मा बदल्नुहोस्" }).click();
  const panel = page.getByRole("complementary");
  await expect(panel.locator(".boarding-selection")).toContainText("जगाती");
  await panel.getByRole("button", { name: "पछाडि", exact: true }).click();
  await panel.getByRole("button", { name: "नक्सा हेर्नुहोस्" }).click();
  await change.getByText("B4").click();
  await expect(panel.locator(".boarding-selection")).toContainText("कोटेश्वर");
  await expect(panel.locator(".alight-selection")).toContainText("बल्खु");
});

test("double-sized text leaves room to retry when both GPS and streets fail", async ({ page }) => {
  let offline = true;
  await page.route("**/assets/valley-*.json", (route) => route.fulfill({ status: 503 }));
  await page.route("**/api/live", (route) =>
    offline ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await page.setViewportSize({ width: 480, height: 320 });
  await page.goto("/routes?line=B1");
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(map.getByRole("status")).toHaveText("Streets unavailable");
  await expect(page.getByText(/Vehicle updates unavailable/)).toBeVisible();
  await doubleText(page, "body, .service-notice, .navigation button, .map-scale, .map-credit");
  await map.getByRole("button", { name: "Map layers" }).click();
  const menu = map.locator(".layer-options");
  await doubleText(page, ".layer-options button");
  await expect(menu.getByRole("button")).toHaveCount(5);
  expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await map.getByRole("button", { name: "Zoom out" }).click();
  await page.keyboard.press("Escape");
  const notice = page.locator(".service-notice");
  await expect(notice.getByText("No updates.")).toBeVisible();
  await expect(notice.getByRole("button", { name: "Retry" })).toBeInViewport({ ratio: 0.99 });
  const edge = await notice.evaluate((el) => el.getBoundingClientRect().bottom);
  const nav = page.getByRole("navigation", { name: "Main" });
  expect(edge).toBeLessThanOrEqual(await nav.evaluate((el) => el.getBoundingClientRect().top));
  await page.getByRole("button", { name: "Offline", exact: true }).click();
  const info = page.getByRole("dialog");
  await expect(info).toContainText("Vehicle updates unavailable. Routes still work.");
  offline = false;
  await info.getByRole("button", { name: "Retry vehicle updates" }).click();
  await expect(notice).toHaveCount(0);
  await expect(map.getByRole("status")).toHaveText("Streets unavailable");
});

test("double-sized text leaves room to sign in and open every fleet tab", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 815 });
  await page.goto("/login?next=%2Fplan%3Fto%3Dnew-baneshwor");
  await expect(page.getByRole("link", { name: "Back to trip" })).toBeVisible();
  await doubleText(page, "body, .account-page header > *");
  const home = page.getByRole("link", { name: "Aayo", exact: true });
  expect(await home.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Try demo operator" }).click();
  const tabs = page.locator(".aa-tabs");
  await expect(tabs).toBeVisible();
  await doubleText(page, "body, .aa-bar, .aa-brand, .aa-stats :is(span, strong), .aa-tabs button");
  for (const target of [tabs, page.locator(".aa-stats"), page.locator(".aayo-admin")]) {
    expect(await target.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  for (const name of ["Vehicles", "Devices", "Routes", "Events"]) {
    const tab = tabs.getByRole("button", { name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    await expect(tab).toBeInViewport({ ratio: 0.99 });
  }
});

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
    const [account, catalogue, live, overview] = await Promise.all([
      page.waitForResponse("**/api/session", { timeout: 5000 }),
      page.waitForResponse("**/api/network", { timeout: 5000 }),
      page.waitForResponse("**/api/live", { timeout: 5000 }),
      page.waitForResponse(/\/assets\/valley-[a-f0-9]{16}\.json$/, { timeout: 5000 }),
      // A guide link may suggest English. The account's language takes priority.
      page.goto("/?lang=en", { waitUntil: "commit" }),
    ]);
    expect((await account.json()).user?.username).toBe(user.username);
    for (const response of [catalogue, live, overview]) {
      expect(response.ok()).toBe(true);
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
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Couldn’t load your account.");
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  await expect(alert).toHaveText("खाता लोड गर्न सकिएन।");
  await page.getByRole("button", { name: "Switch to English" }).click();
  expect(checks).toBe(1);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Aayo" })).toBeFocused();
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

test("the first departure cannot put Track under a tap meant for Save trip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const release = await hold(page, "**/api/live");
  const save = page.getByRole("button", { name: "Save trip on device" });
  let point: { x: number; y: number };
  try {
    await page.goto("/plan?from=babar-mahal&to=new-baneshwor&direct=true");
    await expect(page.locator(".trip-meta")).toContainText("Checking departures");
    await page.evaluate(() => document.fonts.ready);
    await save.scrollIntoViewIfNeeded();
    point = await save.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
  } finally {
    release();
  }
  await expect(page.locator(".track-trip")).toBeVisible();
  await page.mouse.click(point.x, point.y);
  await expect(page.getByRole("button", { name: "Remove saved trip" })).toBeVisible();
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
    await expect(panel).not.toContainText("No live estimate for the full trip");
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
  await page.clock.install();
  let failed = true;
  const data = await network(page);
  await page.route("**/api/network", (route) =>
    failed ? route.fulfill({ status: 503 }) : route.continue(),
  );
  let liveReads = 0;
  const retry = Promise.withResolvers<void>();
  await page.route("**/api/live", async (route) => {
    liveReads++;
    if (liveReads === 2) await retry.promise;
    return liveReads <= 2
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { ...report(data), vehicles: [] } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "We couldn’t load the network" })).toBeVisible();
  failed = false;
  await page.getByRole("button", { name: "Try again" }).click();
  const warning = page.getByText(/Vehicle updates unavailable/);
  await expect(warning).toBeVisible();
  expect(liveReads).toBe(1);
  await expect(page.getByRole("heading", { name: "Ratna Park" })).toBeVisible();
  const panel = page.getByRole("complementary");
  const untimed = panel.getByRole("button", { name: /^B1 Bhaktapur Bus · Usually every 8–20 min/ });
  await expect(untimed).toBeVisible();
  await expect(panel.getByRole("button", { name: /^B1 Ratna Park/ })).toHaveCount(0);
  // A poll with no previous successful response must leave the routes in place.
  const offline = page.getByRole("button", { name: "Offline" });
  await untimed.focus();
  const failure = page.waitForResponse("**/api/live");
  try {
    await Promise.all([page.waitForRequest("**/api/live"), page.clock.fastForward(5100)]);
    await page.clock.runFor(160);
    await expect(untimed).toBeFocused();
    await expect(panel.getByRole("button", { name: /Usually every/ })).toHaveCount(17);
    await expect(offline).toBeVisible();
    await expect(warning).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
  } finally {
    retry.resolve();
  }
  expect((await failure).status()).toBe(503);
  await page.clock.runFor(160);
  await expect(warning).toHaveCount(0);
  await offline.click();
  await page.getByRole("button", { name: "Retry vehicle updates" }).click();
  await expect(panel.getByText("No estimates", { exact: true })).toBeVisible();
  await expect(warning).toHaveCount(0);
  await expect(offline).toHaveCount(0);
  await untimed.click();
  await expect(panel.getByRole("list", { name: "Route stops" })).toBeVisible();
  await expect(panel.getByRole("listitem").first()).toContainText("Ratna Park");
  await expect(panel.getByRole("listitem").last()).toContainText("Bhaktapur");
  await expect(panel.locator(".eta")).toHaveCount(0);
  await page.goto("/plan?from=kirtipur&to=bhaktapur");
  await expect(panel.getByRole("status")).toHaveText(
    "S10 → B4 → B1 · No live estimate for the full trip. Wait time is excluded.",
  );
  await expect(page.getByText(/Reach by/)).toHaveCount(0);
});

test("an inbound fix near a terminal does not establish a departure or an origin", async ({
  page,
}) => {
  const data = await network(page);
  const line = indexNetwork(data).lines.get("B1");
  if (!line) throw new Error("Missing B1");
  const incoming = report(data, {
    routeId: line.route.id,
    ...along(line, 15),
    distance: 15,
    direction: -1,
    speed: 0,
  });
  await page.route("**/api/live", (r) => r.fulfill({ json: incoming }));
  await page.goto("/");
  const panel = page.getByRole("complementary");
  const row = panel.getByRole("button", { name: /^B1 Bhaktapur/ });
  await expect(row).toContainText("Inbound · near this terminal");
  await expect(row).toContainText("Departure unconfirmed");
  await expect(row.locator(".eta")).toHaveCount(0);
  await row.click();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "Search stops, routes or vehicles", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("Koteshwor");
  await dialog.getByRole("button", { name: "Directions to Koteshwor" }).click();
  await expect(page).toHaveURL("/plan?to=koteshwor");
});

test("a short phone shows both transfer options and the wait time warning in both languages", async ({
  page,
}) => {
  const data = await network(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { time: Date.now(), networkVersion: data.version, vehicles: [] } }),
  );
  await page.goto("/plan?from=kirtipur&to=bhaktapur");
  const panel = page.getByRole("complementary");
  await expect(
    panel.getByRole("button", { name: "Kirtipur", exact: true }),
  ).toHaveAccessibleDescription("Starting stop");
  await expect(
    panel.getByRole("button", { name: "Bhaktapur", exact: true }),
  ).toHaveAccessibleDescription("Destination");
  for (const ne of [false, true]) {
    if (ne) await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
    const status = panel.getByRole("status");
    await expect(status).toContainText(ne ? "पर्खने समय बाहेक" : "Wait time is excluded");
    await page.evaluate(() => document.fonts.ready);
    await expect(panel.locator(".plan-options button")).toHaveCount(2);
    await expect(panel.locator(".plan-options")).toBeInViewport({ ratio: 0.99 });
    await expect(status).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator(".map-pin .pin-name")).toHaveCount(2);
  }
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
  await expect(reverse).toContainText("Usually every 8–20 min");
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
  let snapshot = report(data, { point: [85.59, 27.705], offRoute: true });
  await page.route("**/api/live", (r) => r.fulfill({ json: snapshot }));
  await page.clock.install();
  await page.goto("/routes?line=B1&vehicle=probe-1");
  const panel = page.getByRole("complementary");
  const map = page.getByRole("region", { name: "Transit map" });
  const warnings = panel.getByRole("status");
  await expect(warnings).toHaveText([/Outside map coverage/, "Off route. Predictions paused."]);
  await expect(panel.getByText("27.70500° N, 85.59000° E")).toBeVisible();
  await expect(map.locator(".map-bus.active")).toHaveCount(0);
  await expect(map.getByRole("button", { name: "Bhaktapur" })).toBeInViewport();
  await expect(panel.locator(".eta")).toHaveCount(0);
  snapshot = report(data, { point: [85.57, 27.83], offRoute: true });
  await page.clock.fastForward(5100);
  await expect(map.locator(".map-bus.active")).toBeInViewport();
  await expect(panel.getByText(/Outside map coverage/)).toHaveCount(0);
  await expect(warnings).toHaveText("Off route. Predictions paused.");
  await expect(warnings).toBeVisible();
  snapshot = report(data);
  await page.clock.fastForward(5100);
  await expect(panel.getByText("Next stop", { exact: true })).toBeVisible();
  await expect(warnings).toHaveCount(0);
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
