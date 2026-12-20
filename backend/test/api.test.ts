import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  along,
  EXPIRE_MS,
  type Fleet,
  FRESH_MS,
  indexNetwork,
  type Snapshot,
  type Telemetry,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { type Settings, settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken, RETENTION_MS } from "../src/fleet";

const passphrase = issueToken();
const bus = { id: "Ba-21", name: "Valley Bus 21", routeId: "B1" };
const gps = { id: "unit-01", vehicleId: bus.id };
const index = indexNetwork({ stops, routes, demo: false });
const start = Date.parse("2026-01-01T08:30:00+05:45");
let live: Settings;
const close: (() => void)[] = [];
beforeAll(async () => {
  live = await settings(
    { ADMIN_PASSWORD: passphrase, APP_ORIGIN: "https://transit.example" },
    false,
  );
});
afterEach(() => {
  for (const fn of close.splice(0).reverse()) fn();
});

function fixture(filename = ":memory:", config = live) {
  const db = openDatabase(filename, config.demo);
  close.push(() => db.close());
  const store = new FleetStore(db, { ...index, demo: config.demo });
  let time = start;
  const app = createApi(store, config, () => time);
  let cookie = "";
  const request = (
    path: string,
    method = "GET",
    input?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
        ...headers,
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
  const admin = (path: string, method?: string, body?: unknown) => {
    const [kind, id] = path.split("/");
    const rows = kind === "vehicles" ? store.fleet(time).vehicles : store.fleet(time).devices;
    const row = id && rows.find((r) => r.id === id);
    return request(
      `/api/admin/${path}`,
      method,
      body,
      row ? { "If-Match": `"${row.revision}"` } : {},
    );
  };
  async function login(password = passphrase) {
    const result = await request("/api/session", "POST", { username: "admin", password });
    const header = result.headers.get("Set-Cookie");
    if (header) cookie = header.split(";")[0];
    return result;
  }
  const report = (token: string, overrides: Partial<Telemetry> = {}) => {
    const fix: Telemetry = {
      deviceId: gps.id,
      latitude: 27.70615,
      longitude: 85.31622,
      recordedAt: new Date(time).toISOString(),
      speedKmph: 17,
      headingDegrees: 175,
      ...overrides,
    };
    return request("/api/telemetry", "POST", fix, { Authorization: `Bearer ${token}` });
  };
  const status = async () => (await (await request("/api/live")).json()) as Snapshot;
  const fleet = async () => (await (await admin("fleet")).json()) as Fleet;
  return {
    app,
    request,
    admin,
    store,
    login,
    report,
    status,
    fleet,
    tick: (ms: number) => {
      time += ms;
    },
  };
}

function register(store: FleetStore) {
  store.saveVehicle(bus, true, start);
  return store.addDevice(gps.id, gps.vehicleId, start).token;
}

describe("operator access", () => {
  test("requires a secure deployment configuration and separate demo state", async () => {
    expect(settings({}, false)).rejects.toThrow("ADMIN_PASSWORD");
    expect(settings({ HOST: "0.0.0.0" }, true)).rejects.toThrow("local only");
    expect(settings({ HOST: "0.0.0.0" }, false)).rejects.toThrow("HTTPS");
    expect(settings({ SIM_FLEET: "2.5" }, true)).rejects.toThrow("SIM_FLEET");
    const demo = await settings({}, true);
    const { login, admin, request } = fixture(":memory:", demo);
    expect(await (await request("/api/session")).json()).toEqual({
      authenticated: false,
      demoLogin: true,
      user: null,
    });
    expect((await login("wrong")).status).toBe(401);
    expect((await login("")).status).toBe(200);
    expect((await admin("fleet")).status).toBe(200);
  });
  test("protects mutations by origin and login, expires sessions and invalidates logout", async () => {
    const { admin, request, login, tick } = fixture();
    expect((await admin("fleet")).status).toBe(401);
    expect((await admin("vehicles", "POST", bus)).status).toBe(401);
    expect((await login("wrong")).status).toBe(401);
    const response = await login();
    const header = response.headers.get("Set-Cookie");
    for (const item of ["__Host-aayo=", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
      expect(header).toContain(item);
    expect((await admin("fleet")).headers.get("Cache-Control")).toBe("no-store");
    expect(
      (await request("/api/admin/vehicles", "POST", bus, { Origin: "https://unrelated.example" }))
        .status,
    ).toBe(403);
    expect((await request("/api/session", "DELETE")).status).toBe(200);
    expect((await admin("fleet")).status).toBe(401);
    await login();
    tick(8 * 3600_000 + 1);
    expect((await admin("fleet")).status).toBe(401);
  });
  test("bounds login work, then opens a new window", async () => {
    const { login, tick } = fixture(":memory:", await settings({}, true));
    for (let i = 0; i < 12; i++) expect((await login("")).status).toBe(200);
    expect((await login("")).status).toBe(429);
    tick(60_001);
    expect((await login("")).status).toBe(200);
  });
});

describe("fleet and telemetry", () => {
  test("a stale edit cannot undo a reroute, erase a new fix or retire a replacement device", async () => {
    const { login, admin, request, fleet, report, status, tick } = fixture();
    await login();
    await admin("vehicles", "POST", bus);
    const { token } = (await (await admin("devices", "POST", gps)).json()) as { token: string };
    const original = await fleet();
    const vehicle = `/api/admin/vehicles/${bus.id}`;
    const device = `/api/admin/devices/${gps.id}`;
    const oldBus = { "If-Match": `"${original.vehicles[0].revision}"` };
    const oldGPS = { "If-Match": `"${original.devices[0].revision}"` };
    const fields = { name: "Renamed bus", routeId: "B1" };
    expect((await request(vehicle, "PUT", fields)).status).toBe(428);
    expect((await request(vehicle, "PUT", { name: bus.name, routeId: "B2" }, oldBus)).status).toBe(
      200,
    );
    tick(1000);
    expect((await report(token)).status).toBe(202);
    expect((await request(vehicle, "PUT", fields, oldBus)).status).toBe(412);
    expect((await request(device, "PUT", { enabled: false, vehicleId: null }, oldGPS)).status).toBe(
      412,
    );
    expect((await request(`${device}/rotate`, "POST", {}, oldGPS)).status).toBe(412);
    expect((await status()).vehicles[0]).toMatchObject({ name: bus.name, routeId: "B2" });
    expect((await fleet()).events).toHaveLength(3);
    const current = { "If-Match": `"${(await fleet()).devices[0].revision}"` };
    expect((await request(device, "DELETE", undefined, current)).status).toBe(200);
    expect((await admin("devices", "POST", gps)).status).toBe(201);
    expect((await request(device, "DELETE", undefined, current)).status).toBe(412);
    expect((await fleet()).devices).toHaveLength(1);
  });
  test("only continuous on-route fixes carry direction through a stop", async () => {
    const { store, report, status, tick } = fixture();
    const token = register(store);
    const line = index.lines.get(bus.routeId);
    if (!line) throw new Error("Missing line");
    const {
      point: [longitude, latitude],
      heading,
    } = along(line, 550);
    const moving = { longitude, latitude, headingDegrees: heading };
    const stopped = { ...moving, speedKmph: 0, headingDegrees: (heading + 180) % 360 };
    await report(token, moving);
    tick(1000);
    await report(token, stopped);
    expect((await status()).vehicles[0].direction).toBe(1);
    const restarted = new FleetStore(store.db, index);
    expect(restarted.snapshot(start + 1000).vehicles[0].direction).toBe(1);
    tick(FRESH_MS + 1);
    await report(token, stopped);
    expect((await status()).vehicles[0].direction).toBe(-1);
    tick(1000);
    await report(token, { ...moving, latitude: 27.78 });
    expect((await status()).vehicles[0].offRoute).toBe(true);
    tick(1000);
    await report(token, stopped);
    expect((await status()).vehicles[0].direction).toBe(-1);
  });
  test("a backward wall-clock correction expires the snapshot cache", async () => {
    const { status, tick } = fixture();
    expect((await status()).time).toBe(start);
    tick(-20_000);
    expect((await status()).time).toBe(start - 20_000);
  });
  test("operator registers a device, assigns, observes, reassigns, disables, rotates and retires it", async () => {
    const { login, admin, report, status, fleet, tick } = fixture();
    await login();
    expect((await admin("vehicles", "POST", { ...bus, routeId: "missing" })).status).toBe(422);
    expect((await admin("vehicles", "POST", { ...bus, id: "demo-system" })).status).toBe(403);
    expect((await admin("vehicles", "POST", bus)).status).toBe(201);
    expect((await admin("vehicles", "POST", bus)).status).toBe(409);
    const added = await admin("devices", "POST", { ...gps, vehicleId: null });
    expect(added.status).toBe(201);
    const { token } = (await added.json()) as { token: string };
    expect((await report(token)).status).toBe(409);
    const path = `devices/${gps.id}`;
    const assign = (vehicleId: string | null, enabled = true) =>
      admin(path, "PUT", { enabled, vehicleId });
    expect((await assign(bus.id)).status).toBe(200);
    expect((await admin("devices", "POST", { ...gps, id: "another" })).status).toBe(409);
    expect((await admin(`vehicles/${bus.id}`, "DELETE")).status).toBe(409);
    expect((await report(token)).status).toBe(202);
    const data = await status();
    expect(data.vehicles).toHaveLength(1);
    expect(data.vehicles[0]).toMatchObject({
      ...bus,
      offRoute: false,
      direction: 1,
      recordedAt: start,
    });
    expect(JSON.stringify(data)).not.toContain(gps.id);
    expect(JSON.stringify(await fleet())).not.toContain(token);
    expect((await fleet()).devices[0].lastFix).toBe(start);
    expect((await admin("vehicles", "POST", { ...bus, id: "Ba-22" })).status).toBe(201);
    tick(1000);
    expect((await assign("Ba-22")).status).toBe(200);
    expect((await status()).vehicles).toEqual([]);
    expect((await report(token, { recordedAt: new Date(start).toISOString() })).status).toBe(409);
    expect((await report(token)).status).toBe(202);
    expect((await assign("Ba-22", false)).status).toBe(200);
    expect((await report(token)).status).toBe(401);
    expect((await status()).vehicles).toEqual([]);
    await assign("Ba-22");
    const rotated = (await (await admin(`${path}/rotate`, "POST", {})).json()) as { token: string };
    expect(rotated.token).not.toBe(token);
    expect((await report(token)).status).toBe(401);
    expect((await report(rotated.token)).status).toBe(202);
    tick(1000);
    expect((await status()).vehicles[0].id).toBe("Ba-22");
    expect((await admin("vehicles/Ba-22", "PUT", { name: "Bus 22", routeId: "B2" })).status).toBe(
      200,
    );
    expect((await status()).vehicles).toEqual([]);
    expect((await admin(path, "DELETE")).status).toBe(200);
    expect((await admin("vehicles/Ba-22", "DELETE")).status).toBe(200);
    expect((await fleet()).events[0].action).toBe("Vehicle deleted");
    expect((await fleet()).devices).toHaveLength(0);
  });
  test("rejects malformed data and treats a duplicate as an idempotent retry", async () => {
    const { store, request, report, tick, status } = fixture();
    const token = register(store);
    expect((await request("/api/telemetry", "POST", {})).status).toBe(401);
    expect((await report(issueToken())).status).toBe(401);
    expect((await report(token, { deviceId: "unknown" })).status).toBe(401);
    for (const input of [
      { speedKmph: 141 },
      { latitude: 0 },
      { longitude: 0 },
      { headingDegrees: 360 },
      { recordedAt: "2026-01-01T02:45:00" },
      { recordedAt: "2026-02-30T00:00:00Z" },
      { recordedAt: new Date(start + 10_001).toISOString() },
      { recordedAt: new Date(start - 90_001).toISOString() },
    ])
      expect((await report(token, input)).status).toBe(422);
    expect(await (await report(token)).json()).toEqual({ status: "accepted" });
    expect(await (await report(token)).json()).toEqual({ status: "duplicate" });
    expect((await report(token, { headingDegrees: 80 })).status).toBe(409);
    tick(1);
    expect((await report(token)).status).toBe(429);
    tick(1000);
    expect((await report(token, { latitude: 27.77 })).status).toBe(202);
    expect((await status()).vehicles[0].offRoute).toBe(true);
    expect((await report(token, { recordedAt: new Date(start).toISOString() })).status).toBe(409);
  });
  test("omits old fixes from the public feed and prunes stored coordinates", async () => {
    const { store, report, tick, status } = fixture();
    await report(register(store));
    tick(EXPIRE_MS + 1);
    expect((await status()).vehicles).toEqual([]);
    expect(store.fleet(start + EXPIRE_MS).devices[0].lastFix).toBe(start);
    store.prune(start + RETENTION_MS + 1);
    expect(store.fleet(start + RETENTION_MS + 1).devices[0].lastFix).toBeNull();
  });
  test("retains a real observation over a restart and refuses a mode change", async () => {
    const parent = `.artifacts/database/${new Date().toISOString().slice(0, 10)}`;
    mkdirSync(parent, { recursive: true });
    const dir = mkdtempSync(join(parent, "restart-"));
    close.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "pilot.sqlite");
    const { store, report } = fixture(file);
    await report(register(store));
    close.pop()?.();
    expect(() => openDatabase(file, true)).toThrow("separate databases");
    const restarted = fixture(file);
    expect((await restarted.status()).vehicles[0].id).toBe(bus.id);
    expect(() => restarted.store.provision([])).toThrow("demo mode");
  });
});

test("serves a single cacheable network and varies compression correctly", async () => {
  const { request } = fixture();
  const response = await request("/api/network", "GET", undefined, {
    "Accept-Encoding": "br, gzip",
  });
  expect(response.headers.get("Content-Encoding")).toBe("gzip");
  expect(response.headers.get("Vary")).toBe("Accept-Encoding");
  const json = JSON.parse(
    new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await response.arrayBuffer()))),
  );
  expect(json.stops).toHaveLength(stops.length);
  const etag = response.headers.get("ETag") ?? "";
  expect((await request("/api/network", "GET", undefined, { "If-None-Match": etag })).status).toBe(
    304,
  );
  expect(
    (
      await request("/api/network", "GET", undefined, { "Accept-Encoding": "gzip;q=0" })
    ).headers.has("Content-Encoding"),
  ).toBe(false);
  expect((await request("/api/unknown")).status).toBe(404);
});
