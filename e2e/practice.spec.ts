import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Fleet, Network, PairedSender, Snapshot } from "../packages/transit/src";

// Keep private operator credentials in an isolated, short-lived data directory.
test.use({ trace: "off", video: "off", screenshot: "off" });
test("independent riders share a live worker, and operators control assignments and restarts", async ({
  browser,
  page,
}) => {
  test.setTimeout(135_000);
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  if (!address || typeof address === "string") throw new Error("Need a local port");
  const origin = `http://127.0.0.1:${address.port}`;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  mkdirSync("data", { recursive: true, mode: 0o700 });
  const root = mkdtempSync("data/test-practice-");
  const start = () =>
    spawn(process.platform === "win32" ? "./dist/aayo.exe" : "./dist/aayo", ["--practice"], {
      env: {
        PORT: String(address.port),
        PRACTICE_DIR: root,
        HOST: "0.0.0.0",
        APP_ORIGIN: "https://invalid.example",
        ADMIN_PASSWORD: "",
      },
      stdio: ["ignore", "pipe", "ignore"],
    });
  let child = start();
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 4000);
    try {
      await exited;
    } finally {
      clearTimeout(timeout);
    }
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const signIn = async () => {
    let output = "";
    for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
      output += String(chunk);
      if (output.includes(`shared GPS simulation · ${origin}\n`)) break;
    }
    if (!output.includes(`shared GPS simulation · ${origin}\n`))
      throw new Error("Practice startup failed");
    await page.goto(`${origin}/admin`);
    await expect(page.locator("#username")).toBeVisible();
    await expect(button("Try demo operator")).toHaveCount(0);
    await page.locator("#username").fill("admin");
    await page
      .locator("input[name=password]")
      .fill(readFileSync(join(root, "operator-password"), "utf8").trim());
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeVisible();
  };
  const fleet = async (): Promise<Fleet> =>
    (await page.request.get(`${origin}/api/admin/fleet`)).json();
  const alice = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
  const bob = await browser.newPage({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  const live = async (rider = alice): Promise<Snapshot> =>
    (await rider.request.get("/api/live")).json();
  try {
    await signIn();
    expect((await alice.request.get("/api/admin/fleet")).status()).toBe(401);
    expect((await fleet()).vehicles).toHaveLength(530);
    expect((await fleet()).devices).toHaveLength(306);
    await Promise.all([alice.goto("/"), bob.goto("/")]);
    await expect(alice.locator(".feed-status")).toContainText("Simulation");
    await expect(bob.locator(".feed-status")).toContainText("Simulation");
    await expect
      .poll(async () => (await live()).vehicles.length, { timeout: 20000 })
      .toBeGreaterThan(260);
    const previous = new Map((await live()).vehicles.map((v) => [v.id, v.recordedAt]));
    await expect
      .poll(async () => {
        const snapshot = await live(bob);
        return snapshot.vehicles.filter((v) => previous.get(v.id) === v.recordedAt).length;
      })
      .toBeGreaterThan(210);
    await expect
      .poll(
        async () =>
          (await live(bob)).vehicles.filter((v) => v.recordedAt > (previous.get(v.id) ?? Infinity))
            .length,
        { timeout: 20000 },
      )
      .toBeGreaterThan(100);
    const bus = (await fleet()).vehicles.find((v) => v.routeId === "B20");
    if (!bus) throw new Error("B20 missing");
    const search = page.getByRole("searchbox");
    await search.fill(bus.id);
    const controls = page.locator(".aa-gps-actions").first();
    const manual = await controls.getByRole("button", { name: /Set up GPS/ }).boundingBox();
    const simulate = await controls.getByRole("button", { name: /Simulate GPS/ }).boundingBox();
    expect(
      manual &&
        simulate &&
        (simulate.y >= manual.y + manual.height || simulate.x >= manual.x + manual.width + 8),
    ).toBe(true);
    await button(`Simulate GPS for ${bus.id}`).click();
    await expect(page.locator(".aa-sender")).toContainText("Assigned gps-");
    await expect(page.locator(".aa-feedback")).toBeFocused();
    await button("Dismiss message").click();
    await expect(button(`Edit vehicle ${bus.id}`)).toBeFocused();
    const device = (await fleet()).devices.find((d) => d.vehicleId === bus.id);
    if (!device) throw new Error("Device missing");
    expect(device.managed).toBe(true);
    const reported = async () =>
      (await live()).vehicles.some((v) => v.id === bus.id && v.routeId === "B20" && !v.simulated);
    await expect.poll(reported, { timeout: 20000 }).toBe(true);
    await button("Devices").click();
    const status = page.getByRole("combobox", { name: "Feed status" });
    await status.selectOption("Live");
    await search.fill(device.id);
    await expect(button(`Edit device ${device.id}`)).toBeVisible({ timeout: 20000 });
    await button(`Edit device ${device.id}`).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Device enabled").uncheck();
    const save = dialog.getByRole("button", { name: "Save changes" });
    await save.click();
    await expect(dialog).toContainText("stop accepting GPS");
    await save.click();
    await expect.poll(reported).toBe(false);
    await expect(status).toHaveValue("Live");
    await expect(page.getByText("No matches")).toBeVisible();
    await button("Find device").click();
    await expect(status).toHaveValue("");
    await expect(page.locator(".aa-badge")).toHaveText("Disabled");
    await expect(button(`Edit device ${device.id}`)).toBeFocused();
    await expect(button(`Edit device ${device.id}`)).toBeInViewport({ ratio: 0.99 });
    await button("Pause simulation").click();
    await expect(button("Start simulation")).toBeVisible();
    await stop();
    child = start();
    await signIn();
    await expect(button("Start simulation")).toBeVisible();
    expect((await fleet()).devices.find((d) => d.id === device.id)?.enabled).toBe(false);
    const paused = (await live()).time;
    await button("Start simulation").click();
    await expect(button("Pause simulation")).toBeVisible();
    await expect
      .poll(async () => (await live()).vehicles.filter((v) => v.recordedAt > paused).length, {
        timeout: 20000,
      })
      .toBeGreaterThan(240);
    expect(await reported()).toBe(false);
    const write = async (id: string, action: string, data?: object) => {
      const current = (await fleet()).devices.find((d) => d.id === id);
      if (!current) throw new Error("Assignment missing");
      const response = await page.request.fetch(`${origin}/api/admin/devices/${id}${action}`, {
        method: data ? "PUT" : "POST",
        data,
        headers: { Origin: origin, "If-Match": `"${current.revision}"` },
      });
      expect(response.status()).toBe(200);
      return response;
    };
    await write(device.id, "", { vehicleId: bus.id, enabled: true });
    await expect.poll(reported, { timeout: 20000 }).toBe(true);
    const roster = await fleet();
    const spare = roster.vehicles.find(
      (v) => v.routeId === "B21" && !roster.devices.some((d) => d.vehicleId === v.id),
    );
    if (!spare) throw new Error("Untracked vehicle missing");
    await write(device.id, "", { vehicleId: spare.id, enabled: true });
    expect(await reported()).toBe(false);
    await expect
      .poll(
        async () =>
          (await live(bob)).vehicles.some((v) => v.id === spare.id && v.routeId === "B21"),
        { timeout: 20000 },
      )
      .toBe(true);
    await write(device.id, "/rotate");
    expect((await live()).vehicles.some((v) => v.id === spare.id)).toBe(false);
    const original = roster.devices.find((d) => d.managed && d.enabled && d.id !== device.id);
    if (!original) throw new Error("No managed device to pair");
    const { code } = await (await write(original.id, "/pair")).json();
    const noOrigin = await alice.request.post("/api/sender/pair", { data: { code } });
    expect(noOrigin.status()).toBe(403);
    await alice.goto("/tracker");
    const pairing = alice.getByLabel("Pairing code");
    await pairing.fill(code);
    const [paired] = await Promise.all([
      alice.waitForResponse("**/api/sender/pair"),
      pairing.press("Enter"),
    ]);
    expect(paired.status()).toBe(200);
    await expect(alice.getByText(/Local practice/)).toBeInViewport();
    await expect(alice.getByRole("button", { name: "Start sharing" })).toBeVisible();
    const sender: PairedSender = await paired.json();
    const catalogue: Network = await (await bob.request.get("/api/network")).json();
    const route = catalogue.routes.find(
      (r) => r.id === roster.vehicles.find((v) => v.id === original.vehicleId)?.routeId,
    );
    if (!route) throw new Error("Route missing");
    const [longitude, latitude] = route.shape[0];
    const reading = await alice.request.post("/api/telemetry", {
      headers: { Authorization: `Bearer ${sender.token}`, "If-Match": `"${sender.revision}"` },
      data: {
        deviceId: original.id,
        recordedAt: new Date().toISOString(),
        latitude,
        longitude,
        accuracyM: 7,
        speedKmph: 0,
        headingDegrees: 90,
      },
    });
    expect(reading.status()).toBe(202);
    await expect
      .poll(async () => (await live(bob)).vehicles.some((v) => v.id === original.vehicleId))
      .toBe(true);
    const changed = (await fleet()).devices.filter(
      (d) => d.id === original.id || d.id === device.id,
    );
    expect(changed).toHaveLength(2);
    expect(changed.some((d) => d.managed)).toBe(false);
  } finally {
    await stop();
    await Promise.all([alice.close(), bob.close()]);
    rmSync(root, { recursive: true, force: true });
  }
});
