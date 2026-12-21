import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import type { Fleet, Network, PairingCode, Snapshot } from "../packages/transit/src";

test.use({ trace: "off", screenshot: "off", video: "off" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function enter(page: Page, code: string) {
  // Don't put private values into action titles or snapshots.
  await page
    .getByLabel("Pairing code", { exact: true })
    .evaluate((input: HTMLInputElement, value) => {
      input.value = value;
    }, code);
  await button(page, "Pair device").click();
}
async function hidden(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
  });
}
async function accessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)])).toEqual([]);
}

test("register on a fixed route, cancel a code and pair a separate phone before sharing", async ({
  page,
  browser,
  baseURL,
}) => {
  const api = page.request;
  const headers = { Origin: new URL(baseURL as string).origin };
  const vehicleId = `unit-${randomUUID().slice(0, 8)}`;
  const deviceId = `gps-${vehicleId}`;
  const name = `Valley Bus ${vehicleId}`;
  const network: Network = await (await api.get("/api/network")).json();
  const route = network.routes.find((v) => v.id === "B1");
  if (!route) throw new Error("Missing B1");
  const [longitude, latitude] = route.shape[Math.floor(route.shape.length / 2)];
  const fleet = async (): Promise<Fleet> => (await api.get("/api/admin/fleet")).json();
  const current = async () => (await fleet()).devices.find((d) => d.id === deviceId);
  const location = async () => {
    const snapshot: Snapshot = await (await api.get("/api/live")).json();
    return snapshot.vehicles.find((v) => v.id === vehicleId);
  };
  const phoneContext = await browser.newContext({
    baseURL,
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
  });
  const phone = await phoneContext.newPage();
  const dialog = page.getByRole("dialog");
  const submit = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  const code = async () => {
    const text = await dialog.locator(".aa-code-box code").innerText();
    expect(/^\d{5} \d{5}$/.test(text)).toBe(true);
    return text;
  };
  await phone.addInitScript(() => {
    let watches = 0,
      cleared = 0;
    Object.defineProperty(navigator, "geolocation", {
      value: {
        watchPosition(success: PositionCallback) {
          window.addEventListener("sample", (e) => success((e as CustomEvent).detail));
          return ++watches;
        },
        clearWatch() {
          cleared++;
        },
      },
    });
    Object.defineProperty(window, "counts", { get: () => [watches, cleared] });
  });
  const sensor = () => phone.evaluate(() => Reflect.get(window, "counts"));
  let posts = 0;
  const urls: string[] = [];
  phone.on("request", (r) => {
    urls.push(r.url());
    if (r.url().endsWith("/api/telemetry")) posts++;
  });
  await page.goto("/admin");
  await button(page, "Try demo operator").click();
  await button(page, "Routes").click();
  await page.getByRole("button", { name: /^B1 Ratna Park/ }).click();
  await submit("Add vehicle");
  await dialog.getByLabel("Vehicle ID").fill(vehicleId);
  await dialog.getByLabel("Vehicle name").fill(name);
  await submit("Add vehicle");
  try {
    await button(page, "Set up GPS").click();
    await expect(dialog.getByLabel("Device ID")).toHaveValue(deviceId);
    await expect(dialog.getByLabel("Assigned vehicle")).toHaveValue(vehicleId);
    await expect(button(page, "Pair sender")).toHaveAttribute("aria-pressed", "true");
    await accessibility(page);
    await submit("Get pairing code");
    await expect(dialog.getByRole("heading", { name: "Pair GPS sender" })).toBeVisible();
    await expect(dialog.getByRole("link")).toHaveAttribute("href", "/tracker");
    await expect(dialog.getByRole("img")).toHaveCount(0);
    await expect(dialog.getByText(/separate phone needs/)).toBeVisible();
    const cancelled = await code();
    await accessibility(page);
    await submit("Cancel code");
    await expect(dialog).toHaveCount(0);
    expect((await current())?.pairingExpiresAt).toBeUndefined();
    await phone.goto("/tracker");
    await expect(phone.getByLabel("Pairing code")).toHaveAttribute("inputmode", "numeric");
    await enter(phone, "1234");
    await expect(phone.getByRole("status")).toContainText("all 10 digits");
    await enter(phone, cancelled);
    await expect(phone.getByRole("status")).toContainText("Invalid");
    await expect(phone.getByLabel("Pairing code")).toHaveValue("");
    await button(page, `Edit device ${deviceId}`).click();
    await submit("Pair sender");
    await expect(dialog.getByText(/revokes the hardware token/)).toBeVisible();
    await submit("Get pairing code");
    const activeCode = await code();
    const verify = phone.waitForResponse("**/api/sender/pair");
    await enter(
      phone,
      activeCode.replace(/\d/g, (d) => String.fromCharCode(0x966 + Number(d))),
    );
    const response = await verify;
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.request().headerValue("cookie")).toBeNull();
    const { revision, token } = await response.json();
    await expect(phone.getByRole("heading", { name })).toBeVisible();
    await expect(phone.getByText(/Ratna Park.*Bhaktapur/)).toBeVisible();
    await expect(phone.getByText(/Anyone can see/)).toBeVisible();
    await expect(dialog.getByText("Sender paired")).toBeVisible();
    await expect(dialog.locator("code")).toHaveCount(0);
    expect(await location()).toBeUndefined();
    expect(await sensor()).toEqual([0, 0]);
    await accessibility(phone);
    await button(phone, "नेपाली").click();
    await expect(phone.getByText(/रत्नपार्क.*भक्तपुर/)).toBeVisible();
    await accessibility(phone);
    expect(await sensor()).toEqual([0, 0]);
    // Freeze the phone only. The live endpoint still requires a fresh fix.
    const now = new Date();
    await phone.clock.setFixedTime(now);
    await button(phone, "पठाउन सुरु गर्नुहोस्").click();
    const stop = button(phone, "पठाउन रोक्नुहोस्");
    await expect(stop).toBeInViewport({ ratio: 1 });
    expect(await sensor()).toEqual([1, 0]);
    const delivered = phone.waitForResponse("**/api/telemetry");
    await phone.evaluate(
      (coords) =>
        window.dispatchEvent(
          new CustomEvent("sample", { detail: { coords, timestamp: Date.now() } }),
        ),
      { longitude, latitude, accuracy: 5, speed: 5, heading: 90 },
    );
    const fix = await delivered;
    expect(fix.status()).toBe(202);
    expect((await fix.request().headerValue("if-match")) === `"${revision}"`).toBe(true);
    expect(await fix.request().headerValue("cookie")).toBeNull();
    await expect.poll(location).toMatchObject({ routeId: "B1", id: vehicleId, speed: 18 });
    await expect(phone.getByRole("status")).toHaveText("स्थान स्वीकार गरियो");
    const accepted = now.toLocaleTimeString("en-US", { timeZone: "Asia/Kathmandu" });
    const nepali = accepted
      .replace(/\d/g, (digit) => "०१२३४५६७८९"[Number(digit)])
      .replace("AM", "पूर्वाह्न")
      .replace("PM", "अपराह्न");
    await expect(phone.getByText(`अन्तिम स्वीकृति: ${nepali} NPT`)).toBeVisible();
    await accessibility(phone);
    const revoke = phone.waitForResponse("**/api/sender/stop");
    await hidden(phone);
    expect((await revoke).status()).toBe(200);
    expect(await sensor()).toEqual([1, 1]);
    await expect(phone.getByRole("status")).toContainText("पृष्ठ लुकेकाले");
    await expect(phone.getByLabel("जोड्ने कोड")).toHaveValue("");
    expect((await current())?.senderExpiresAt).toBeUndefined();
    expect(posts).toBe(1);
    const stored = await phone.evaluate(() =>
      JSON.stringify([
        localStorage,
        sessionStorage,
        document.cookie,
        history.state,
        document.body.innerHTML,
      ]),
    );
    for (const secret of [activeCode, activeCode.replace(" ", ""), token]) {
      expect(urls.some((u) => u.includes(secret)) || stored.includes(secret)).toBe(false);
    }
    await submit("Done");
    await button(phone, "English").click();
    await expect(phone.getByText(`Last accepted: ${accepted} NPT`)).toBeVisible();
    await enter(phone, activeCode);
    await expect(phone.getByRole("status")).toContainText("used code");
    expect(await sensor()).toEqual([1, 1]);
  } finally {
    await phoneContext.close();
    const snapshot = await fleet();
    const device = snapshot.devices.find((d) => d.id === deviceId);
    const vehicle = snapshot.vehicles.find((v) => v.id === vehicleId);
    if (device)
      expect(
        (
          await api.delete(`/api/admin/devices/${deviceId}`, {
            headers: { ...headers, "If-Match": `"${device.revision}"` },
          })
        ).ok(),
      ).toBe(true);
    if (vehicle)
      expect(
        (
          await api.delete(`/api/admin/vehicles/${vehicleId}`, {
            headers: { ...headers, "If-Match": `"${vehicle.revision}"` },
          })
        ).ok(),
      ).toBe(true);
  }
});

test("a hidden or cancelled verification cannot restart GPS when its response arrives", async ({
  page,
}) => {
  const code: PairingCode = {
    code: "0012345678",
    revision: "test",
    expiresAt: Date.now() + 300_000,
  };
  await page.clock.install();
  await page.goto("/tracker");
  await page.getByLabel("Pairing code").waitFor();
  const delivered: string[] = [];
  await page.route("**/api/sender/stop", (route) => {
    delivered.push(route.request().postDataJSON().deviceId);
    return route.fulfill({ json: { ok: true } });
  });
  const waiting = Promise.withResolvers<void>();
  const unblock = Promise.withResolvers<void>();
  let claims = 0;
  await page.route("**/api/sender/pair", async (route) => {
    const n = ++claims;
    if (n === 1) {
      waiting.resolve();
      await unblock.promise;
    }
    const json = {
      token: "a".repeat(43),
      deviceId: `sender-${n}`,
      revision: "unit",
      demo: true,
      expiresAt: Date.now() + 7000,
      vehicle: { id: "vehicle", name: "Valley Bus", routeId: "B1" },
      route: { code: "B1", mode: "bus", from: { name: "Ratna Park" }, to: { name: "Bhaktapur" } },
    };
    await route.fulfill({ json });
  });
  await enter(page, code.code);
  await waiting.promise;
  await hidden(page);
  unblock.resolve();
  await expect.poll(() => delivered).toEqual(["sender-1"]);
  await expect(page.getByRole("status")).toContainText("hidden");
  await expect(button(page, "Start sharing")).toHaveCount(0);
  await enter(page, code.code);
  await button(page, "Cancel and disconnect").click();
  await expect.poll(() => delivered).toEqual(["sender-1", "sender-2"]);
  await enter(page, code.code);
  await expect(button(page, "Start sharing")).toBeVisible();
  await page.clock.fastForward(9000);
  await expect(page.getByRole("status")).toContainText("expired");
  await expect(button(page, "Start sharing")).toHaveCount(0);
  await expect.poll(() => delivered).toEqual(["sender-1", "sender-2", "sender-3"]);
});
