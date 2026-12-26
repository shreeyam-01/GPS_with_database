import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import type { Fleet, Network, Snapshot, Telemetry } from "../packages/transit/src";

// The device editor displays a live credential once on creation and rotation.
test.use({ trace: "off", video: "off", screenshot: "off" });

async function readToken(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Device token" });
  await expect(dialog.getByText("Shown only once.")).toBeVisible();
  const token = await dialog.locator("code").first().innerText();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  return token;
}

async function checkRider(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /Search stops, routes or vehicles/ }).click();
  const search = page.getByRole("dialog");
  await search.getByRole("searchbox").fill(name);
  await search.getByRole("button").filter({ hasText: name }).click();
  const details = page.getByRole("complementary");
  await expect(details.getByText(name, { exact: true })).toBeVisible();
  await expect(details.getByText(/23 km\/h/)).toBeVisible();
}

test("operator publishes a GPS fix, moves the tracker and retires its credentials", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const run = randomUUID().slice(0, 8);
  const deviceId = `gps-${run}`;
  const network: Network = await (await request.get("/api/network")).json();
  const route = network.routes[0];
  const point = route.shape[Math.floor(route.shape.length / 2)];
  const first = { id: `a-${run}`, name: `Bus A ${run}`, routeId: route.id };
  const second = { id: `b-${run}`, name: `Bus B ${run}`, routeId: route.id };

  // Send like a standalone tracker, without operator cookies or Playwright header logs.
  async function report(token: string, expected: 202 | 401) {
    const fix: Telemetry = {
      deviceId,
      longitude: point[0],
      latitude: point[1],
      speedKmph: 23,
      headingDegrees: 90,
      recordedAt: new Date().toISOString(),
    };
    const response = await fetch(new URL("/api/telemetry", baseURL), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(fix),
      redirect: "error",
    });
    expect(response.status).toBe(expected);
    if (expected === 202) expect(await response.json()).toEqual({ status: "accepted" });
  }

  async function checkFeed(vehicle?: typeof first) {
    // The public snapshot can be cached for one second after a fix is accepted.
    await expect
      .poll(async () => {
        const response = await request.get("/api/live");
        expect(response.status()).toBe(200);
        const snapshot: Snapshot = await response.json();
        return snapshot.vehicles.filter((v) => v.id === first.id || v.id === second.id);
      })
      .toMatchObject(vehicle ? [{ ...vehicle, point, speed: 23, offRoute: false }] : []);
  }

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const submit = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  const search = page.getByRole("searchbox");
  const device = page.getByRole("listitem").filter({ hasText: deviceId });
  const editDevice = () => button(`Edit device ${deviceId}`).click();

  async function remove(kind: "device" | "vehicle", id: string) {
    await button(kind === "device" ? "Devices" : "Vehicles").click();
    await search.fill(id);
    const edit = button(`Edit ${kind} ${id}`);
    await edit.click();
    await submit(`Delete ${kind}`);
    await submit("Confirm deletion");
    await expect(page.getByRole("status")).toHaveText(`${id} deleted.`);
    await expect(edit).toHaveCount(0);
  }

  await page.goto("/admin");
  await expect(page).toHaveURL("/login?next=%2Fadmin");
  await button("Try demo operator").click();
  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeVisible();
  expect(await (await page.request.get("/api/session")).json()).toMatchObject({
    authenticated: true,
    user: { username: "admin", role: "admin" },
  });

  const created: string[] = [];
  let hasDevice = false;
  try {
    for (const vehicle of [first, second]) {
      await button("Add vehicle").click();
      await dialog.getByLabel("Vehicle ID").fill(vehicle.id);
      await dialog.getByLabel("Vehicle name").fill(vehicle.name);
      await dialog.getByLabel("Route").selectOption(vehicle.routeId);
      await submit("Add vehicle");
      await expect(dialog).toHaveCount(0);
      created.push(vehicle.id);
      await search.fill(vehicle.id);
      await expect(button(`Edit vehicle ${vehicle.id}`)).toBeVisible();
    }
    // An edit in another tab must not be overwritten by an older open form.
    await button(`Edit vehicle ${second.id}`).click();
    await expect(dialog.getByLabel("Vehicle type")).toBeDisabled();
    await expect(dialog.getByLabel("Route").locator('option[value="T1"]')).toHaveCount(0);
    const fleet: Fleet = await (await page.request.get("/api/admin/fleet")).json();
    const revision = fleet.vehicles.find((v) => v.id === second.id)?.revision;
    second.name = `Renamed ${run}`;
    const rename = await page.request.put(`/api/admin/vehicles/${second.id}`, {
      headers: { Origin: new URL(baseURL as string).origin, "If-Match": `"${revision}"` },
      data: { name: second.name, routeId: second.routeId },
    });
    expect(rename.ok()).toBe(true);
    await submit("Save changes");
    await expect(dialog.getByRole("alert")).toContainText("changed");
    await submit("Refresh fleet");
    await expect(page.getByText(second.name, { exact: true })).toBeVisible();
    await button("Devices").click();
    await expect(page.getByRole("link", { name: "Open phone GPS sender" })).toHaveAttribute(
      "href",
      "/tracker",
    );
    await button("Add device").click();
    await dialog.getByLabel("Device ID").fill(deviceId);
    await dialog.getByLabel("Assigned vehicle").selectOption(first.id);
    await submit("Add device");
    await expect(page.getByRole("dialog", { name: "Device token" })).toBeVisible();
    hasDevice = true;
    const token = await readToken(page);
    await search.fill(deviceId);
    await expect(device).toContainText(first.name);
    await expect(device).toContainText("No fix");
    await report(token, 202);
    await checkFeed(first);

    const rider = await browser.newPage({ baseURL, viewport: page.viewportSize() });
    try {
      await checkRider(rider, first.name);
    } finally {
      await rider.close();
    }

    await editDevice();
    await expect(dialog.locator("code")).toHaveCount(0);
    await dialog.getByLabel("Assigned vehicle").selectOption(second.id);
    await submit("Save changes");
    await expect(dialog.getByText(/clears the last fix/)).toBeVisible();
    await submit("Back");
    await expect(dialog.getByLabel("Assigned vehicle")).toBeFocused();
    await expect(dialog.getByLabel("Assigned vehicle")).toHaveValue(second.id);
    await submit("Save changes");
    await submit("Save changes");
    await expect(device).toContainText(second.name);
    await expect(device).toContainText("No fix");
    await checkFeed();
    await report(token, 202);
    await checkFeed(second);

    await editDevice();
    await dialog.getByLabel("Device enabled").uncheck();
    await submit("Save changes");
    await expect(dialog.getByText(/stop accepting GPS updates/)).toBeVisible();
    await submit("Save changes");
    await expect(device).toContainText("Disabled");
    await report(token, 401);
    await checkFeed();

    await editDevice();
    await dialog.getByLabel("Device enabled").check();
    await submit("Save changes");
    await expect(device).toContainText("No fix");
    await report(token, 202);
    await checkFeed(second);
    await editDevice();
    await submit("Rotate token");
    await expect(dialog.getByRole("heading", { name: "Rotate token?" })).toBeVisible();
    await submit("Rotate token");
    const replacement = await readToken(page);
    await checkFeed();
    await report(token, 401);
    await report(replacement, 202);
    await checkFeed(second);

    await remove("device", deviceId);
    hasDevice = false;
    await report(replacement, 401);
    await checkFeed();
  } finally {
    // Recover from an interrupted modal before deleting only this run's records.
    if (hasDevice || (await dialog.isVisible())) await page.goto("/admin");
    if (hasDevice) await remove("device", deviceId);
    for (const id of created) await remove("vehicle", id);
  }
  await button("Sign out").click();
  await expect(button("Try demo operator")).toBeVisible();
  expect(await (await page.request.get("/api/session")).json()).toMatchObject({
    authenticated: false,
    user: null,
  });
  expect((await page.request.get("/api/admin/fleet")).status()).toBe(401);
});
