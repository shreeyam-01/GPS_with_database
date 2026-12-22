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
    await tab.goto(`${origin}/plan?from=ratna-park&to=maitighar`);
    await page.close();
    const panel = tab.getByRole("complementary");
    await expect(panel.getByRole("heading", { name: "Plan a trip" })).toBeVisible();
    await tab.reload();
    await expect(panel).toContainText("Maitighar");
    await expect(tab.locator(".map-surface canvas").first()).toHaveAttribute("style", /width:/);
    await tab.goto(`${origin}/routes?line=B1`);
    await expect(panel.getByRole("heading", { name: "Bhaktapur" })).toBeVisible();
    await tab.goto(`${origin}/?stop=patan`);
    await expect(panel.getByRole("heading", { name: "Patan", exact: true })).toBeVisible();
    await button(tab, "Nearest stop").click();
    await expect(tab).toHaveURL(`${origin}/?stop=lagankhel`);
    if (isMobile) await button(tab, "Map layers").click();
    const tile = tab.waitForResponse(/\/assets\/detail-[a-f0-9]{16}\.json$/);
    for (let i = 0; i < 5; i++) await button(tab, "Zoom in").click();
    expect((await tile).ok()).toBe(true);
    await tab.goto(`${origin}/offline`);
    await expect(tab.getByRole("status")).toContainText("Ready offline");
    await expect(button(tab, "Update download")).toBeDisabled();
    await button(tab, "नेपालीमा हेर्नुहोस्").click();
    await expect(tab.getByRole("status")).toContainText("अफलाइन चलाउन तयार");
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
      cached.some((path) => /[?#]|\/(AccountPage|Tracker|Inbox|Admin|Suggest)-/.test(path)),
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
    disconnected = false;
    await context.setOffline(false);
    const fresh = await tab.evaluate(async () =>
      (await fetch("/api/network", { credentials: "omit" })).headers.get("X-Aayo-Offline"),
    );
    expect(fresh).toBeNull();
  } finally {
    proxy.close();
    proxy.closeAllConnections();
  }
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
  await button(page, "रद्द गर्नुहोस्").click();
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
