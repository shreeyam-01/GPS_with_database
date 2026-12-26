import { createHash } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const baseLayer = /\/assets\/valley-[a-f0-9]{16}\.json$/;
const streetLayer = /\/assets\/streets-[a-f0-9]{16}\.json$/;
const localTile = /\/assets\/local-[a-f0-9]{16}\.json$/;
const detailTile = /\/assets\/detail-[a-f0-9]{16}\.json$/;

test("only the Android WebView user agent opts both map layers into software drawing", async ({
  browser,
  baseURL,
  page,
}) => {
  // Verify the hint on the original contexts. Timing a tap requires a real WebView.
  const hints = async (tab: Page) => {
    await tab.goto("/");
    const layers = tab.locator(".map-surface canvas");
    await expect(layers.first()).toHaveAttribute("style", /width:/);
    return layers.evaluateAll((canvases: HTMLCanvasElement[]) =>
      canvases.map((canvas) => canvas.getContext("2d")?.getContextAttributes().willReadFrequently),
    );
  };
  expect(await hints(page)).toEqual([false, false]);
  for (const webView of [false, true]) {
    const token = webView ? "; wv" : "";
    const userAgent = `Mozilla/5.0 (Linux; Android 10; K${token}) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36`;
    const phone = await browser.newPage({ baseURL, userAgent, hasTouch: true });
    try {
      expect(await hints(phone)).toEqual([webView, webView]);
    } finally {
      await phone.close();
    }
  }
});

test("the map defers street detail and reuses both layers without external requests", async ({
  page,
  baseURL,
  isMobile,
}) => {
  const urls: URL[] = [];
  page.on("request", (request) => urls.push(new URL(request.url())));
  await page.context().addCookies([{ url: `${baseURL}/`, name: "example", value: "present" }]);
  const [base, local, live, script] = await Promise.all([
    page.waitForResponse(baseLayer),
    page.waitForResponse(localTile),
    page.waitForResponse("**/api/live"),
    page.waitForResponse(/\/assets\/app-[\w-]+\.js$/),
    page.goto("/"),
  ]);
  expect(live.headers()["cache-control"]).toBe("no-store");
  expect(live.request().headers()["aayo-full"]).toBe("columns-v1");
  expect((await live.json()).columns.id.length).toBeGreaterThan(0);
  expect(script.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  const requests = (path: RegExp) => urls.filter((url) => path.test(url.pathname)).length;
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(map.getByRole("button", { name: "Ratna Park" })).toBeInViewport();
  expect(requests(streetLayer)).toBe(0);
  expect(requests(detailTile)).toBe(0);
  if (isMobile) await map.getByRole("button", { name: "Map layers" }).click();
  const zoomIn = map.getByRole("button", { name: "Zoom in" });
  const zoomOut = map.getByRole("button", { name: "Zoom out" });
  const detailResponse = page.waitForResponse(streetLayer);
  const tileResponse = page.waitForResponse(detailTile);
  for (let i = 0; i < 4; i++) await zoomIn.click();
  const detail = await detailResponse;
  const tile = await tileResponse;
  for (const layer of [base, local, detail, tile]) {
    await layer.finished();
    const sent = await layer.request().allHeaders();
    expect(sent.cookie).toBeUndefined();
    expect(sent.referer).toBeUndefined();
    const headers = layer.headers();
    expect(headers["content-encoding"]).toBe(
      sent["accept-encoding"]?.includes("br") ? "br" : "gzip",
    );
    expect(headers["content-type"]).toContain("application/json");
    expect(headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const hash = createHash("sha256")
      .update(await layer.body())
      .digest("hex")
      .slice(0, 16);
    expect(layer.url()).toContain(`-${hash}.json`);
    expect(headers.etag).toBeTruthy();
    const repeat = await page.request.get(layer.url(), {
      headers: { "If-None-Match": headers.etag },
    });
    expect(repeat.status()).toBe(304);
    expect((await repeat.body()).length).toBe(0);
  }
  await zoomOut.click();
  await zoomIn.click();
  await expect(map.locator(".map-scale")).toHaveText("100 m");
  expect(requests(/^\/api\/network$/)).toBe(1);
  expect(requests(baseLayer)).toBe(1);
  expect(requests(streetLayer)).toBe(1);
  const roads = urls
    .map((url) => url.pathname)
    .filter((path) => localTile.test(path) || detailTile.test(path));
  expect(new Set(roads).size).toBe(roads.length);
  if (isMobile) expect(roads).toHaveLength(2);
  expect(requests(/^\/(valley|streets|walking)\.json$/)).toBe(0);
  expect(requests(/^\/assets\/(walk|footpaths)-/)).toBe(0);
  expect(urls.filter((url) => url.origin !== baseURL)).toEqual([]);
});

test("a phone loads local roads only when the trip is close enough to draw them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const roads: string[] = [];
  page.on("request", (request) => {
    if (localTile.test(request.url()) || detailTile.test(request.url())) roads.push(request.url());
  });
  await page.goto("/plan?from=sankhu&to=aakashdhara");
  const map = page.getByRole("region", { name: "Transit map" });
  await expect(map.locator("canvas").first()).toHaveAttribute("style", /width:/);
  await expect(page.locator(".leg")).toHaveCount(2);
  expect(roads).toEqual([]);
  await expect(map.getByRole("button", { name: /^Stop: / })).toHaveCount(0);
  await map.getByRole("button", { name: "Map layers" }).click();
  const zoom = map.getByRole("button", { name: "Zoom in" });
  const tile = page.waitForResponse(localTile);
  for (let i = 0; i < 3; i++) await zoom.click();
  expect((await tile).status()).toBe(200);
  expect(roads.every((url) => localTile.test(url))).toBe(true);
  await map.getByRole("button", { name: "Map layers" }).click();
  await map.getByRole("button", { name: "Stop: Thali", exact: true }).click();
  await expect(page).toHaveURL("/plan?from=sankhu&to=thali");
});

test("a short zoom across a tile boundary reuses the map until the gesture settles", async ({
  page,
}) => {
  // At this size a small zoom into Ratna Park drops two tiles from the buffer.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install();
  await Promise.all([page.waitForResponse(localTile), page.goto("/")]);
  const surface = page.locator(".map-surface");
  const base = surface.locator("canvas").first();
  await expect(base).toHaveAttribute("style", /width:/);
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const scale = () =>
    base.evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")?.getTransform().a ?? 0);
  const before = await scale();
  await surface.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    el.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -75,
        clientX: left + width / 2,
        clientY: top + height / 2,
      }),
    );
  });
  await expect(base).toHaveAttribute("style", /scale\(1\./);
  expect(await scale()).toBe(before);
  // Resizing the vehicle count while zooming should leave the street buffer intact.
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  await expect(page.locator(".map-count")).toContainText("सवारी");
  await page.clock.runFor(60);
  expect(await scale()).toBe(before);
  await page.clock.runFor(140);
  await expect.poll(scale).toBeGreaterThan(before);
  await expect(base).not.toHaveAttribute("style", /scale\(/);
});

test("an unavailable local road tile can recover when the rider returns to the area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let blocked = true;
  await page.route(localTile, (route) =>
    blocked ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  const warning = map.getByRole("status");
  await expect(warning).toHaveText("Detail unavailable");
  await expect(map.locator("canvas").first()).toHaveAttribute("style", /width:/);
  await expect(map.getByRole("button", { name: "Ratna Park" })).toBeVisible();
  await map.getByRole("button", { name: "Map layers" }).click();
  for (let i = 0; i < 3; i++) await map.getByRole("button", { name: "Zoom out" }).click();
  await expect(warning).toHaveCount(0);
  blocked = false;
  const restored = page.waitForResponse(localTile);
  await map.getByRole("button", { name: "Recenter" }).click();
  expect((await restored).status()).toBe(200);
  await expect(warning).toHaveCount(0);
});

test("a failed detail layer keeps the base map and retries on the next close zoom", async ({
  page,
  isMobile,
}) => {
  let failed = true;
  await page.route(streetLayer, (route) =>
    failed ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  const base = map.locator("canvas").first();
  await expect(base).toHaveAttribute("style", /width:/);
  if (isMobile) await map.getByRole("button", { name: "Map layers" }).click();
  const zoom = map.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 4; i++) await zoom.click();
  const status = map.getByRole("status");
  await expect(status).toHaveText("Detail unavailable");
  await expect(base).toBeVisible();
  await map.getByRole("button", { name: "Zoom out" }).click();
  await expect(status).toHaveCount(0);
  failed = false;
  const response = page.waitForResponse(streetLayer);
  await zoom.click();
  expect((await response).status()).toBe(200);
  await expect(status).toHaveCount(0);
  await expect(map.getByRole("button", { name: "Ratna Park" })).toBeVisible();
});

const corridors = {
  horizontal: { point: [85.31722, 27.70615], heading: 270, distance: 98 },
  vertical: { point: [85.31622, 27.70515], heading: 0, distance: 111 },
  diagonal: { point: [85.31666, 27.70654], heading: 225, distance: 61 },
};

async function shuttle(page: Page, corridor = corridors.horizontal) {
  const stops = [
    {
      id: "market-west",
      name: "Central Market West",
      nameNe: "पश्चिम",
      point: [85.31622, 27.70615],
    },
    {
      id: "market-east",
      name: "Central Market East",
      nameNe: "पूर्व",
      point: corridor.point,
    },
  ];
  const route = {
    id: "central-1",
    code: "C1",
    color: "#155bea",
    mode: "bus",
    fare: 25,
    speed: 15,
    stops: stops.map((s) => s.id),
    shape: stops.map((s) => s.point),
  };
  await page.route("**/api/network", (r) =>
    r.fulfill({
      json: { stops, routes: [route], source: "operator", demo: false, version: "market" },
    }),
  );
  await page.route("**/api/live", (r) => {
    const time = Date.now();
    return r.fulfill({
      json: {
        networkVersion: "market",
        time,
        vehicles: [
          {
            id: "shuttle",
            name: "Local Shuttle",
            routeId: route.id,
            speed: 0,
            heading: corridor.heading,
            distance: corridor.distance,
            direction: -1,
            point: stops[1].point,
            recordedAt: time,
            offRoute: false,
            simulated: false,
          },
        ],
      },
    });
  });
  await page.goto("/routes?line=central-1");
}

for (const [orientation, corridor] of Object.entries(corridors)) {
  test(`short ${orientation} route keeps terminals and shuttle usable`, async ({
    page,
    isMobile,
  }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await shuttle(page, corridor);
    const map = page.getByRole("region", { name: "Transit map" });
    const labels = map.locator(".map-pin span");
    const bus = map.getByRole("button", { name: "C1 · Local Shuttle" });
    await expect(bus).toBeInViewport();
    await expect(labels).toHaveCount(2);
    await expect
      .poll(() =>
        labels.evaluateAll((elements) => {
          const [a, b] = elements.map((e) => e.getBoundingClientRect());
          return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        }),
      )
      .toBe(true);
    for (const name of ["Central Market West", "Central Market East"]) {
      const pin = map.getByRole("button", { name, exact: true });
      await pin.click({ trial: true });
      await pin.locator("span").click({ trial: true });
    }
    await bus.click();
    await expect(map.locator(".map-bus.active")).toHaveAccessibleName("C1 · Local Shuttle");
    await page.getByRole("button", { name: "Show full route" }).click();
    await labels.filter({ hasText: "Central Market West" }).click();
    await expect(page).toHaveURL(/stop=market-west/);
  });
}

test("selecting a vehicle leaves the general vehicle layer off", async ({ page }) => {
  await shuttle(page);
  const map = page.getByRole("region", { name: "Transit map" });
  const layers = map.getByRole("button", { name: "Map layers" });
  const toggle = map.getByRole("button", { name: "Vehicles", exact: true });
  await layers.click();
  await toggle.click();
  await layers.click();
  await expect(map.locator(".map-bus")).toHaveCount(0);
  await page.getByRole("button", { name: /Search stops/ }).click();
  await page.getByRole("searchbox").fill("Local Shuttle");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Local Shuttle/ })
    .click();
  await expect(map.locator(".map-bus.active")).toBeInViewport();
  await layers.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await layers.click();
  await page.getByRole("button", { name: "Show full route" }).click();
  await expect(map.locator(".map-bus")).toHaveCount(0);
});

for (const [line, terminal, stop] of [
  ["S3", "Lamatar", "lamatar"],
  ["M7", "Gongabu", "gongabu"],
]) {
  test(`both ${line} terminal names and tools stay reachable when rotating a short phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 533 });
    await page.goto(`/routes?line=${line}`);
    const map = page.getByRole("region", { name: "Transit map" });
    const end = map.getByRole("button", { name: terminal, exact: true });
    const recenter = map.getByRole("button", { name: "Recenter" });
    await expect(end).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [320, 533],
      [480, 320],
      [568, 320],
      [780, 360],
      [800, 600],
    ]) {
      await page.setViewportSize({ width, height });
      // Wait for ResizeObserver to fit the route in the new map rectangle.
      await page.evaluate(
        () =>
          new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
      await expect
        .poll(() =>
          map.evaluate((el) => {
            const targets = el.querySelectorAll("button.map-pin, .map-pin span, .tool, .osm");
            const visible = [...targets].filter((e) => e.getClientRects().length);
            if (el.querySelectorAll("button.map-pin span").length !== 2) return false;
            return visible.every((a, i) => {
              const box = a.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              if (!a.contains(hit)) return false;
              return visible.slice(i + 1).every((b) => {
                if (a.contains(b) || b.contains(a)) return true;
                const other = b.getBoundingClientRect();
                return (
                  box.right <= other.left ||
                  other.right <= box.left ||
                  box.bottom <= other.top ||
                  other.bottom <= box.top
                );
              });
            });
          }),
        )
        .toBe(true);
      await recenter.click();
    }
    await end.locator("span").click();
    await expect(page.getByRole("heading", { name: terminal })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`stop=${stop}`));
  });
}

test("a stop panned behind search leaves the tab order until recentered", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  const pin = map.getByRole("button", { name: "Ratna Park", exact: true });
  const search = page.getByRole("button", { name: /Search stops/ });
  const searchY = await search.evaluate((el) => {
    const { top, height } = el.getBoundingClientRect();
    return top + height / 2;
  });
  await pin.hover();
  await page.mouse.down();
  await page.mouse.move(195, searchY, { steps: 6 });
  await page.mouse.up();
  await expect(pin).toHaveCount(0);
  await expect(map.locator(".map-pin[aria-hidden]")).toHaveCount(1);
  await map.getByRole("button", { name: "Recenter" }).click();
  await pin.focus();
  await expect(pin).toBeFocused();
  await pin.press("Enter");
  await expect(page).toHaveURL(/stop=ratna-park/);
});

async function skipNextMove(page: Page) {
  await page.evaluate(() => {
    document.addEventListener("pointermove", (event) => event.stopPropagation(), {
      capture: true,
      once: true,
    });
  });
}

test("a pan ends at the release point even when the last move is skipped", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const pin = page.getByRole("button", { name: "Ratna Park", exact: true });
  const center = () =>
    pin.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.left + rect.width / 2;
    });
  await pin.hover();
  const start = await center();
  await page.mouse.down();
  await page.mouse.move(start + 15, 245);
  // Android WebView can deliver the final coordinates only on pointerup.
  await skipNextMove(page);
  await page.mouse.move(start + 75, 245);
  await page.mouse.up();
  await expect.poll(center).toBeCloseTo(start + 75, 0);
  await expect(page).toHaveURL(/\/$/);
});

async function swipeToSearch(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const start = page.getByRole("button", { name, exact: true });
  const search = page.getByRole("button", { name: /Search stops/ });
  const release = await search.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  });
  await start.hover();
  await page.mouse.down();
  // WebView sends touchend to the original target, even a removed pin.
  // Replace the desktop click with WebView's tap at the release position.
  const releaseTouch = await start.evaluateHandle((el) => {
    const ignore = (event: Event) => event.stopPropagation();
    document.addEventListener("click", ignore, true);
    el.dispatchEvent(new Event("touchstart", { bubbles: true }));
    return () => {
      document.removeEventListener("click", ignore, true);
      return el.dispatchEvent(new Event("touchend", { bubbles: true, cancelable: true }));
    };
  });
  await skipNextMove(page);
  await page.mouse.move(release.clientX, release.clientY);
  await page.mouse.up();
  const tap = await releaseTouch.evaluate((end) => end());
  if (tap) await search.dispatchEvent("click", { ...release, detail: 1 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return search;
}

test("a fast swipe ending on search pans the map and leaves search for the next tap", async ({
  page,
}) => {
  const search = await swipeToSearch(page, "Ratna Park");
  await expect(page.locator(".map-pin[aria-hidden]")).toHaveCount(1);
  await search.click();
  await expect(page.getByRole("searchbox")).toBeFocused();
});

test("swiping details up to search leaves the handle ready for Enter", async ({ page }) => {
  await swipeToSearch(page, "Expand details");
  await expect(page.getByRole("button", { name: "Show map" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Expand details" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Transit map" })).toBeVisible();
});

test("a custom drag keeps the next tap available on Recenter and Show map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (const [name, next] of [
    ["Ratna Park", "Recenter"],
    ["Expand details", "Show map"],
  ]) {
    const start = button(name);
    await start.hover();
    await page.mouse.down();
    // WebView can start an invisible fling even with touch-action: none.
    // It then consumes the first tap to stop the fling. Check that the
    // original touch target cancels native movement during our own drag.
    const center = () =>
      start.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
    const { x, y } = await center();
    await start.evaluate((el) => el.dispatchEvent(new Event("touchstart", { bubbles: true })));
    // Lifting a second finger must not finish the first finger's drag.
    await start.dispatchEvent("pointerup", {
      pointerType: "touch",
      pointerId: 42,
      isPrimary: false,
      clientX: x,
      clientY: y,
    });
    const nativeMoveAllowed = () =>
      start.evaluate((el) =>
        el.dispatchEvent(new Event("touchmove", { bubbles: true, cancelable: true })),
      );
    await page.mouse.move(x, y - 1);
    expect(await nativeMoveAllowed(), name).toBe(true);
    await page.mouse.move(x, y - 60);
    expect(await nativeMoveAllowed(), name).toBe(false);
    await start.evaluate((el) => el.dispatchEvent(new Event("touchcancel", { bubbles: true })));
    expect(await nativeMoveAllowed(), name).toBe(true);
    await page.mouse.up();
    await button(next).click();
    await expect(button("Expand details")).toBeVisible();
    await expect.poll(async () => (await center()).y).toBeCloseTo(y, 0);
  }
});

test("all layer choices fit on short screens and closing restores keyboard access", async ({
  page,
}) => {
  await page.goto("/");
  const map = page.getByRole("region", { name: "Transit map" });
  const layers = map.getByRole("button", { name: "Map layers" });
  const menu = map.locator(".layer-options");
  const pin = map.getByRole("button", { name: "Ratna Park", exact: true });
  await expect(pin).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 480],
    [480, 320],
    [568, 320],
    [780, 360],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await layers.press("Enter");
    await expect(menu.getByRole("button")).toHaveCount(width <= 760 ? 5 : 3);
    await expect
      .poll(() =>
        menu.evaluate((el) => {
          if (el.scrollHeight > el.clientHeight + 1) return false;
          const box = el.getBoundingClientRect();
          return [...document.querySelectorAll(".osm, .map-count, .map-scale")].every((other) => {
            const r = other.getBoundingClientRect();
            return (
              box.right <= r.left ||
              r.right <= box.left ||
              box.bottom <= r.top ||
              r.bottom <= box.top
            );
          });
        }),
      )
      .toBe(true);
    await menu.getByRole("button", { name: "Routes" }).press("Escape");
    await expect(layers).toBeFocused();
    await layers.press("Enter");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(pin).toBeFocused();
    await expect(menu).toHaveCount(0);
  }
});
