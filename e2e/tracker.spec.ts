import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Fleet, Network, Snapshot } from "../packages/transit/src";

test.use({ trace: "off", screenshot: "off", video: "off" });

test("a fleet using mutual TLS offers only pairing on the phone", async ({ page }) => {
  await page.route("**/api/network", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), pairingOnly: true } });
  });
  await page.goto("/tracker");
  await expect(page.getByLabel("Pairing code")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use a device token" })).toHaveCount(0);
  await expect(page.getByLabel("Device token")).toHaveCount(0);
});

test("only an explicit foreground fleet session publishes phone readings", async ({
  page,
  context,
  baseURL,
}) => {
  const api = context.request;
  const headers = { Origin: new URL(baseURL as string).origin };
  const id = randomUUID().slice(0, 8);
  const vehicleId = `bus-${id}`;
  const deviceId = `phone-${id}`;
  const network: Network = await (await api.get("/api/network")).json();
  const route = network.routes[0];
  const [longitude, latitude] = route.shape[Math.floor(route.shape.length / 2)];
  const login = await api.post("/api/session", {
    headers,
    data: { username: "admin", password: "" },
  });
  expect(login.ok()).toBe(true);
  const vehicle = await api.post("/api/admin/vehicles", {
    headers,
    data: { id: vehicleId, name: `Phone ${id}`, routeId: route.id },
  });
  expect(vehicle.status()).toBe(201);
  try {
    const device = await api.post("/api/admin/devices", {
      headers,
      data: { id: deviceId, vehicleId },
    });
    expect(device.status()).toBe(201);
    const { token } = await device.json();
    await page.addInitScript(() => {
      let watches = 0;
      let cleared = 0;
      Object.defineProperty(navigator, "geolocation", {
        value: {
          watchPosition(success: PositionCallback, failure: PositionErrorCallback) {
            // Keep callbacks after clearWatch to exercise late browser events.
            window.addEventListener("sample", (event) => success((event as CustomEvent).detail));
            window.addEventListener("deny", () => failure({ code: 1 } as GeolocationPositionError));
            return ++watches;
          },
          clearWatch() {
            cleared++;
          },
        },
      });
      Object.defineProperty(window, "sensorCounts", { get: () => [watches, cleared] });
    });
    let posts = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/telemetry")) posts++;
    });
    expect((await page.goto("/tracker"))?.status()).toBe(200);
    const counts = () => page.evaluate(() => Reflect.get(window, "sensorCounts"));
    const start = page.getByRole("button", { name: "Start sharing" });
    const stop = page.getByRole("button", { name: "Stop sharing" });
    await page.getByRole("button", { name: "Use a device token" }).click();
    const key = page.getByLabel("Device token");
    async function enter() {
      await page.getByLabel("Device ID").fill(deviceId);
      // Avoid including the one-time value in Playwright's fill step title.
      await key.evaluate((element: HTMLInputElement, value: string) => {
        element.value = value;
      }, token);
      await page.getByRole("button", { name: "Check assignment" }).click();
      await expect(page.getByRole("heading", { name: `Phone ${id}` })).toBeVisible();
      await expect(page.getByText(/GPS is off · Check/)).toBeVisible();
      await expect(page.getByText("Bhaktapur", { exact: false })).toBeVisible();
    }
    async function sample(accuracy: number, speed: number, heading: number | null) {
      await page.evaluate(
        (coords) => {
          window.dispatchEvent(
            new CustomEvent("sample", { detail: { coords, timestamp: Date.now() } }),
          );
        },
        { longitude, latitude, accuracy, speed, heading },
      );
    }
    await enter();
    expect(await counts()).toEqual([0, 0]);
    await page.setViewportSize({ width: 640, height: 320 });
    await start.click();
    const status = page.getByRole("status");
    await expect(status).toBeFocused();
    await expect(status).toBeInViewport({ ratio: 0.99 });
    await expect(stop).toBeInViewport({ ratio: 0.99 });
    const scroller = page.locator("main > div").first();
    await scroller.evaluate((el) => {
      el.scrollTop = 0;
    });
    await sample(500, 5, 90);
    await expect(page.getByRole("status")).toContainText("accuracy");
    await expect(scroller).toHaveJSProperty("scrollTop", 0);
    await expect(stop).toBeInViewport({ ratio: 0.99 });
    await sample(4, 0, null);
    await expect(page.getByRole("status")).toContainText("direction");
    // Some phones provide a numeric heading even at rest. Wait for motion.
    await sample(4, 0, 0);
    await expect(page.getByRole("status")).toContainText("movement to confirm direction");
    expect(posts).toBe(0);
    const delivery = page.waitForResponse("**/api/telemetry", { timeout: 8000 });
    await sample(4, 5, 0);
    const response = await delivery;
    expect(response.status()).toBe(202);
    expect(response.request().postDataJSON().headingDegrees).toBe(0);
    expect(Boolean(await response.request().headerValue("cookie"))).toBe(false);
    expect(await response.request().headerValue("if-match")).toMatch(/^"[0-9a-f]{32}"$/);
    await expect(page.getByRole("status")).toHaveText("Location accepted");
    await expect
      .poll(async () => {
        const live: Snapshot = await (await api.get("/api/live")).json();
        return live.vehicles.find((v) => v.id === vehicleId);
      })
      .toMatchObject({ point: [longitude, latitude], speed: 18 });
    // Advance only the sensor clock; let the real API and five-second throttle run normally.
    await page.clock.setFixedTime(new Date(Date.now() + 3000));
    const estimated = page.waitForResponse("**/api/telemetry", { timeout: 8000 });
    await page.evaluate(
      (coords) => {
        window.dispatchEvent(
          new CustomEvent("sample", { detail: { coords, timestamp: Date.now() } }),
        );
      },
      { longitude: longitude + 0.0002, latitude, accuracy: 4, speed: null, heading: null },
    );
    expect(posts).toBe(1);
    const second = await estimated;
    expect(second.status()).toBe(202);
    const fix = second.request().postDataJSON();
    expect(fix.headingDegrees).toBeCloseTo(90);
    expect(fix.speedKmph).toBeGreaterThan(0);
    await page.clock.setFixedTime(new Date(Date.now() + 1000));
    const parked = page.waitForResponse("**/api/telemetry", { timeout: 8000 });
    await sample(4, 0, 270);
    const third = await parked;
    expect(third.status()).toBe(202);
    expect(third.request().postDataJSON().speedKmph).toBe(0);
    expect(third.request().postDataJSON().headingDegrees).toBe(fix.headingDegrees);
    // A gap in usable readings invalidates the old course.
    await page.clock.setFixedTime(new Date(Date.now() + 60_000));
    await sample(4, 0, 90);
    await expect(page.getByRole("status")).toContainText("movement to confirm direction");
    await page.clock.setFixedTime(new Date(Date.now() + 61_000));
    await sample(4, 5, 90);
    await stop.click();
    await expect(status).toBeFocused();
    await expect(status).toBeInViewport({ ratio: 0.99 });
    await expect(key).toHaveValue("");
    expect(await counts()).toEqual([1, 1]);
    await enter();
    await start.click();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByRole("status")).toContainText("hidden");
    expect(await counts()).toEqual([2, 2]);
    await sample(4, 5, 90);
    await enter();
    await start.click();
    await page.evaluate(() => window.dispatchEvent(new Event("deny")));
    await expect(page.getByRole("status")).toContainText("Allow location");
    expect(await counts()).toEqual([3, 3]);
    expect(posts).toBe(3);
  } finally {
    const fleet: Fleet = await (await api.get("/api/admin/fleet")).json();
    const removed = await api.delete(`/api/admin/devices/${deviceId}`, {
      headers: {
        ...headers,
        "If-Match": `"${fleet.devices.find((d) => d.id === deviceId)?.revision}"`,
      },
    });
    const retired = await api.delete(`/api/admin/vehicles/${vehicleId}`, {
      headers: {
        ...headers,
        "If-Match": `"${fleet.vehicles.find((v) => v.id === vehicleId)?.revision}"`,
      },
    });
    expect(removed.ok()).toBe(true);
    expect(retired.ok()).toBe(true);
  }
});
