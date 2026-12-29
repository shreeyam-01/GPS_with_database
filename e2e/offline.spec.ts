import { createServer, get } from "node:http";
import { expect, type Page, test } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const keys = (page: Page) => page.evaluate(() => caches.keys());

async function save(page: Page, origin = "") {
  await page.goto(`${origin}/offline`);
  await expect(page.getByRole("heading", { name: "Offline routes and map" })).toBeVisible();
  const available = await page.evaluate(
    () => !!(navigator.serviceWorker && navigator.locks && window.caches),
  );
  if (!available) {
    await expect(page.getByRole("status")).toContainText("Downloads need");
    test.skip(true, "This private browser context disables service workers or storage.");
  }
  await expect(page.getByText(/Space needed: .* MB/)).toBeVisible();
  expect(await keys(page)).toEqual([]);
  expect(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
  ).toBe(0);
  await button(page, "Download routes and map").click();
  await expect(page.getByRole("status")).toContainText("Ready offline", { timeout: 15000 });
}

test("a pairing-only fleet keeps its full public catalogue in the verified download", async ({
  page,
}) => {
  await page.route("**/api/network", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), pairingOnly: true } });
  });
  await save(page);
  const saved = await page.evaluate(async () => {
    const network = await caches.match("/api/network");
    return network && (await network.json()).pairingOnly;
  });
  expect(saved).toBe(true);
});

test("a fresh offline tab can plan, reload, use location and zoom into downloaded streets", async ({
  page,
  context,
  isMobile,
  baseURL,
}) => {
  // Firefox's offline emulation disconnects the tab but leaves service worker
  // fetches online. Also disconnect this test's loopback origin at the server.
  let disconnected = false;
  const leaks: string[] = [];
  const proxy = createServer((request, response) => {
    if (disconnected) return response.destroy();
    const { cookie, referer, authorization } = request.headers;
    if (request.headers["x-aayo-download"] && (cookie || referer || authorization))
      leaks.push(request.url ?? "");
    get(`${baseURL}${request.url}`, (upstream) => {
      response.writeHead(upstream.statusCode ?? 500, upstream.headers);
      upstream.pipe(response);
    }).on("error", () => response.destroy());
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback address");
    const origin = `http://127.0.0.1:${address.port}`;
    await context.addCookies([{ url: origin, name: "example", value: "present" }]);
    await save(page, origin);
    expect(leaks).toEqual([]);
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ longitude: 85.32264, latitude: 27.66708, accuracy: 20 });
    await context.setOffline(true);
    disconnected = true;
    const tab = await context.newPage();
    await tab.goto(`${origin}/plan/?from=ratna-park&to=maitighar`);
    await page.close();
    const panel = tab.getByRole("complementary");
    await expect(panel.getByRole("heading", { name: "Plan a trip" })).toBeVisible();
    await expect(tab).toHaveURL(`${origin}/plan?from=ratna-park&to=maitighar`);
    await tab.reload();
    await expect(panel).toContainText("Maitighar");
    await expect(tab.locator(".map-surface canvas").first()).toHaveAttribute("style", /width:/);
    await panel.getByRole("link", { name: "Fare rules & discounts" }).click();
    await expect(tab.getByRole("table")).toContainText("Rs 33");
    await expect(tab.getByRole("status")).toContainText("Connect to open the official notices");
    await button(tab, "Back").click();
    await expect(panel).toContainText("Maitighar");
    await tab.goto(`${origin}/fares`);
    await expect(tab.getByRole("table")).toContainText("Rs 25");
    await tab.goto(`${origin}/routes?line=B1`);
    await expect(panel.getByRole("heading", { name: "Bhaktapur" })).toBeVisible();
    await tab.goto(`${origin}/?stop=patan`);
    await expect(panel.getByRole("heading", { name: "Patan", exact: true })).toBeVisible();
    await button(tab, "Save").click();
    await expect(button(tab, "Remove from saved")).toBeVisible();
    await tab.reload();
    await expect(button(tab, "Remove from saved")).toBeVisible();
    await button(tab, "Nearest stop").click();
    await expect(tab).toHaveURL(`${origin}/?stop=lagankhel`);
    if (isMobile) await button(tab, "Map layers").click();
    const tile = tab.waitForResponse(/\/assets\/detail-[a-f0-9]{16}\.json$/);
    for (let i = 0; i < 5; i++) await button(tab, "Zoom in").click();
    expect((await tile).ok()).toBe(true);
    await tab.goto(`${origin}/plan`);
    await button(tab, "Pin your starting point").click();
    const dialog = tab.getByRole("dialog");
    await dialog.getByRole("searchbox").fill("Koteshwor");
    await dialog.getByRole("button", { name: "Koteshwor", exact: true }).click();
    await dialog.locator(".pin-target").press("ArrowLeft");
    await dialog.locator(".pin-target").press("ArrowUp");
    await dialog.locator(".pin-choice").first().click();
    await expect(panel.locator(".walk-summary")).toContainText("Walking map");
    await expect(panel.locator(".walk-summary")).toContainText("182 m");
    await panel.locator(".walking-leg summary").click();
    await expect(panel.locator(".walking-leg canvas")).toHaveAttribute("style", /width:/);
    await tab.goto(`${origin}/offline`);
    await expect(tab.getByRole("status")).toContainText("Ready offline");
    await expect(button(tab, "Update download")).toBeDisabled();
    await button(tab, "नेपालीमा हेर्नुहोस्").click();
    await expect(tab.getByRole("status")).toContainText("अफलाइन चलाउन तयार");
    await expect(tab.getByRole("status")).toContainText(/[०-९] एमबी/);
    await button(tab, "Switch to English").click();
    const cached = await tab.evaluate(async () => {
      const urls = [];
      for (const name of await caches.keys()) {
        for (const key of await (await caches.open(name)).keys()) {
          const url = new URL(key.url);
          urls.push(url.pathname + url.search);
        }
      }
      return urls;
    });
    expect(cached.filter((path) => !path.startsWith("/assets/")).sort()).toEqual([
      "/aayo.svg",
      "/api/network",
      "/index.html",
      "/offline.json",
    ]);
    expect(
      cached.some((path) =>
        /[?#]|\/(AccountPage|Tracker|Inbox|Admin|Suggest|Community)-/.test(path),
      ),
    ).toBe(false);
    expect(cached.filter((path) => /\/detail-/.test(path)).length).toBeGreaterThan(1);
    const fallback = await tab.evaluate(async () =>
      (await fetch("/api/network", { credentials: "omit" })).headers.get("X-Aayo-Offline"),
    );
    expect(fallback).toBe("1");
    const privateReads = await tab.evaluate(() =>
      Promise.all(
        [
          "/api/live",
          "/api/session",
          "/api/network?test=1",
          "/api/sender",
          "/account",
          "/tracker",
        ].map(async (path) =>
          fetch(path, { cache: "no-store", credentials: "omit" }).then(
            () => path,
            () => null,
          ),
        ),
      ),
    );
    expect(privateReads.filter(Boolean)).toEqual([]);
    await tab.goto(`${origin}/routes`);
    const report = tab.getByRole("link", { name: "Add or correct a route" });
    const signIn = tab.getByRole("link", { name: "Sign in", exact: true });
    await expect(tab.getByText("Connect to suggest changes.")).toBeVisible();
    await expect(report).toHaveCount(0);
    await expect(signIn).toHaveCount(0);
    await expect(button(tab, "Retry")).toHaveCount(0);
    await button(tab, "Offline").click();
    await expect(tab.getByRole("dialog")).toContainText(
      "Vehicle updates resume when you reconnect.",
    );
    await button(tab, "Close").click();
    disconnected = false;
    const [session] = await Promise.all([
      tab.waitForResponse(`${origin}/api/session`, { timeout: 10_000 }),
      context.setOffline(false),
    ]);
    expect(session.ok()).toBe(true);
    await expect(report).toBeVisible();
    await expect(signIn).toBeVisible();
    await expect(tab.locator(".map-bus").first()).toBeVisible();
    const fresh = await tab.evaluate(async () =>
      (await fetch("/api/network", { credentials: "omit" })).headers.get("X-Aayo-Offline"),
    );
    expect(fresh).toBeNull();
  } finally {
    proxy.close();
    proxy.closeAllConnections();
  }
});

test("a temporary tile outage gets one retry, unless the host asks us to wait", async ({
  page,
}) => {
  await page.goto("/offline");
  const download = button(page, "Download routes and map");
  const status = page.getByRole("status");
  const manifest = await page.request.get("/offline.json");
  const files = (await manifest.json()) as { path: string }[];
  const tile = files.find(({ path }) => path.startsWith("/assets/walk-"));
  if (!tile) throw new Error("Missing walking tile");

  for (const [error, expected] of [
    [{ status: 404 }, 1],
    [{ status: 503, headers: { "Retry-After": "60" } }, 1],
    [{ status: 503 }, 2],
  ] as const) {
    let requests = 0;
    await page.route(tile.path, (route) => {
      requests++;
      return route.fulfill(error);
    });
    await download.click();
    await expect(status).toContainText("Download failed");
    expect(requests).toBe(expected);
    expect(await keys(page)).toEqual([]);
    await page.unroute(tile.path);
  }

  const attempts: string[] = [];
  await page.context().addCookies([{ url: page.url(), name: "example", value: "present" }]);
  await page.route(tile.path, async (route) => {
    const headers = await route.request().allHeaders();
    expect(headers.cookie || headers.referer || headers.authorization).toBeUndefined();
    attempts.push(headers["x-aayo-download"]);
    return attempts.length === 1 ? route.fulfill({ status: 503 }) : route.continue();
  });
  await download.click();
  await expect(status).toContainText("Ready offline", { timeout: 15000 });
  expect(attempts).toEqual(["1", "1"]);
});

test("a damaged update leaves the last complete copy usable; replacement and removal are explicit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await save(page);
  const original = await keys(page);
  await page.evaluate(() => {
    window.fetch = new Proxy(window.fetch, {
      apply(fetch, target, args) {
        if (String(args[0]).includes("/assets/detail-")) {
          window.fetch = fetch;
          return Promise.resolve(Response.json([]));
        }
        return Reflect.apply(fetch, target, args);
      },
    });
  });
  await button(page, "Update download").click();
  await expect(page.getByRole("status")).toContainText("Download failed");
  await expect(page.getByRole("status")).toContainText("Ready offline");
  expect(await keys(page)).toEqual(original);
  await button(page, "Update download").click();
  await expect.poll(() => keys(page)).not.toEqual(original);
  await expect(button(page, "Update download")).toBeEnabled();
  await expect(page.getByRole("status")).not.toContainText("failed");
  expect(await keys(page)).toHaveLength(original.length);
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await expect(page.getByRole("status")).toContainText("अफलाइन चलाउन तयार");
  expect(
    await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await button(page, "डाउनलोड हटाउनुहोस्").click();
  await expect(button(page, "रद्द गर्नुहोस्")).toBeFocused();
  await expect(page.locator("#remove-warning")).toBeInViewport();
  await button(page, "रद्द गर्नुहोस्").click();
  await expect(button(page, "डाउनलोड हटाउनुहोस्")).toBeFocused();
  await button(page, "डाउनलोड हटाउनुहोस्").click();
  await button(page, "हो, हटाउनुहोस्").click();
  await expect(page.getByRole("status")).toContainText("डाउनलोड हटाइयो");
  expect(await keys(page)).toEqual([]);
  await button(page, "मार्ग र नक्सा डाउनलोड गर्नुहोस्").click();
  await expect(page.getByRole("status")).toContainText("अफलाइन चलाउन तयार");
});

test("quota failure and a catalogue change never publish a partial download", async ({ page }) => {
  await page.goto("/offline");
  const download = button(page, "Download routes and map");
  await expect(download).toBeEnabled();
  await page.evaluate(() => {
    const original = Cache.prototype.put;
    Cache.prototype.put = function (...args) {
      if (String(args[0]).includes("/assets/")) {
        Cache.prototype.put = original;
        return Promise.reject(new DOMException("Storage full", "QuotaExceededError"));
      }
      return original.apply(this, args);
    };
  });
  await download.click();
  await expect(page.getByRole("status")).toContainText("Storage full");
  expect(await keys(page)).toEqual([]);
  await page.evaluate(() => {
    window.fetch = new Proxy(window.fetch, {
      async apply(fetch, target, args) {
        const response = await Reflect.apply(fetch, target, args);
        if (String(args[0]) !== "/api/network") return response;
        const body = await response.json();
        return Response.json({ ...body, version: "changed" });
      },
    });
  });
  await download.click();
  await expect(page.getByRole("status")).toContainText("Download failed");
  expect(await keys(page)).toEqual([]);
  expect(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
  ).toBe(0);
});
