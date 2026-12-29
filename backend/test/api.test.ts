import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import {
  along,
  EXPIRE_MS,
  type Fleet,
  FRESH_MS,
  indexNetwork,
  METRES_Y,
  type PairedSender,
  type PairingCode,
  type Snapshot,
  type Telemetry,
  upcoming,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { type Settings, settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken, RETENTION_MS } from "../src/fleet";
import { CODE_MS, SENDER_MS } from "../src/pairing";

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
  const report = (token: string, overrides: Partial<Telemetry> = {}, revision?: string) => {
    const fix: Telemetry = {
      deviceId: gps.id,
      latitude: 27.70615,
      longitude: 85.31622,
      recordedAt: new Date(time).toISOString(),
      speedKmph: 17,
      headingDegrees: 175,
      ...overrides,
    };
    return request("/api/telemetry", "POST", fix, {
      Authorization: `Bearer ${token}`,
      ...(revision && { "If-Match": `"${revision}"` }),
    });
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
  test("the mTLS upstream needs its own private port and a live HTTPS deployment", async () => {
    const env = { ADMIN_PASSWORD: passphrase, APP_ORIGIN: live.origin, GPS_MTLS_PORT: "3001" };
    expect((await settings(env, false)).gpsPort).toBe(3001);
    expect(live.gpsPort).toBeUndefined();
    for (const value of ["0", "65536", "", "3000", "3001x"]) {
      await expect(settings({ ...env, GPS_MTLS_PORT: value }, false)).rejects.toThrow(
        "GPS_MTLS_PORT",
      );
    }
    await expect(settings({ ...env, HOST: "0.0.0.0" }, false)).rejects.toThrow("GPS_MTLS_PORT");
    await expect(settings({ ...env, APP_ORIGIN: undefined }, false)).rejects.toThrow(
      "GPS_MTLS_PORT",
    );
    await expect(settings({ GPS_MTLS_PORT: "3001" }, true)).rejects.toThrow("GPS_MTLS_PORT");
  });

  test("gRPC is opt-in and requires both isolated hardware and application ports", async () => {
    const env = { ADMIN_PASSWORD: passphrase, APP_ORIGIN: live.origin, GPS_GRPC_PORT: "3002" };
    expect(live.grpcPort).toBeUndefined();
    await expect(settings(env, false)).rejects.toThrow("GPS_GRPC_PORT");
    const gps = { ...env, GPS_MTLS_PORT: "3001" };
    expect((await settings(gps, false)).grpcPort).toBe(3002);
    for (const value of ["", "3000", "3001", "-1", "0", "65536"]) {
      await expect(settings({ ...gps, GPS_GRPC_PORT: value }, false)).rejects.toThrow(
        "GPS_GRPC_PORT",
      );
    }
    await expect(settings({ GPS_GRPC_PORT: "3002" }, true)).rejects.toThrow("GPS_GRPC_PORT");
  });

  test("requires a secure deployment configuration and separate demo state", async () => {
    await expect(settings({}, false)).rejects.toThrow("ADMIN_PASSWORD");
    await expect(settings({ HOST: "0.0.0.0" }, true)).rejects.toThrow("local only");
    await expect(settings({ HOST: "0.0.0.0" }, false)).rejects.toThrow("HTTPS");
    await expect(settings({ SIM_FLEET: "2.5" }, true)).rejects.toThrow("SIM_FLEET");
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

describe("foreground sender pairing", () => {
  const device = `devices/${gps.id}`;
  const data = { deviceId: gps.id };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const claim = "/api/sender/pair";
  const verify = "/api/sender/verify";
  const stop = "/api/sender/stop";

  test("the fleet listener accepts hardware and the public listener accepts paired phones", async () => {
    const { app, store, report, request, status, login, admin, tick } = fixture(":memory:", {
      ...live,
      gpsPort: 3001,
    });
    const key = register(store);
    const hardware = app.gps;
    if (!hardware) throw new Error("Missing fleet listener");
    const fix = {
      ...data,
      latitude: 27.70615,
      longitude: 85.31622,
      speedKmph: 17,
      headingDegrees: 175,
      recordedAt: new Date(start).toISOString(),
    };
    const send = (token: string, fields: Partial<Telemetry> = {}) =>
      hardware.request("/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...auth(token) },
        body: JSON.stringify({ ...fix, ...fields }),
      });
    expect((await (await request("/api/network")).json()).pairingOnly).toBe(true);
    expect((await hardware.request("/api/network")).status).toBe(200);
    for (const path of ["/", "/api/live", "/api/admin/fleet", "/api/session"]) {
      expect((await hardware.request(path)).status).toBe(404);
    }
    expect((await hardware.request(claim, { method: "POST" })).status).toBe(404);
    expect((await request(verify, "POST", data, auth(key))).status).toBe(403);
    expect((await report(key)).status).toBe(401);
    expect((await send(issueToken())).status).toBe(401);
    expect((await send(key, { accuracyM: 31 })).status).toBe(422);
    expect((await status()).vehicles).toEqual([]);
    expect(await (await send(key)).json()).toEqual({ status: "accepted" });
    expect(await (await send(key)).json()).toEqual({ status: "duplicate" });
    tick(1100);
    expect((await status()).vehicles[0].id).toBe(bus.id);
    await login();
    const { code } = (await (await admin(`${device}/pair`, "POST")).json()) as PairingCode;
    const phone = (await (await request(claim, "POST", { code })).json()) as PairedSender;
    const next = { recordedAt: new Date(start + 1100).toISOString() };
    expect((await send(key, next)).status).toBe(401);
    expect((await send(phone.token, next)).status).toBe(401);
    expect((await report(phone.token, {}, phone.revision)).status).toBe(202);
    tick(SENDER_MS);
    expect((await report(phone.token)).status).toBe(401);
  });

  test("one claim replaces a hardware key and the previous fix before a phone starts sharing", async () => {
    const { store, admin, login, request, report, tick, status, fleet } = fixture();
    const key = register(store);
    expect((await admin("senders", "POST", gps)).status).toBe(401);
    expect((await admin(`${device}/pair`, "POST")).status).toBe(401);
    expect((await request(verify, "POST", data, auth(issueToken()))).status).toBe(401);
    const prior = await request(verify, "POST", data, auth(key));
    expect(prior.headers.get("Cache-Control")).toBe("no-store");
    const assignment = (await prior.json()) as PairedSender;
    expect(assignment.vehicle).toEqual(bus);
    expect(assignment.route).toMatchObject({
      mode: "bus",
      code: "B1",
      from: { id: "ratna-park" },
      to: { id: "bhaktapur" },
    });
    expect(assignment.token).toBeUndefined();
    expect((await report(key, {}, assignment.revision)).status).toBe(202);
    expect((await status()).vehicles).toHaveLength(1);

    await login();
    expect((await request(`/api/admin/${device}/pair`, "POST")).status).toBe(428);
    const issued = await admin(`${device}/pair`, "POST");
    expect(issued.headers.get("Cache-Control")).toBe("no-store");
    const { code, expiresAt, revision } = (await issued.json()) as PairingCode;
    expect(code).toMatch(/^\d{10}$/);
    expect(expiresAt).toBe(start + CODE_MS);
    expect(revision).toBe(assignment.revision);
    expect((await fleet()).devices[0].pairingExpiresAt).toBe(expiresAt);
    expect(
      (await request(claim, "POST", { code }, { Origin: "https://unrelated.example" })).status,
    ).toBe(403);
    expect((await request(claim, "POST", { code, routeId: "B2" })).status).toBe(422);
    expect((await request(claim, "POST", { code: "123" })).status).toBe(422);
    tick(500);
    expect((await report(key)).status).toBe(202);
    const claimOnce = () => Promise.resolve(request(claim, "POST", { code }, { Cookie: "" }));
    const claims = await Promise.all([claimOnce(), claimOnce()]);
    expect(claims.map((r) => r.status).sort()).toEqual([200, 401]);
    const result = claims.find((r) => r.ok);
    expect(result?.headers.get("Cache-Control")).toBe("no-store");
    expect(result?.headers.has("Set-Cookie")).toBe(false);
    const paired = (await result?.json()) as PairedSender;
    expect(paired).toMatchObject({
      vehicle: bus,
      route: assignment.route,
      deviceId: gps.id,
      expiresAt: start + 500 + SENDER_MS,
      demo: false,
    });
    expect(paired.revision).not.toBe(assignment.revision);
    expect(paired.token).toHaveLength(43);
    expect((await status()).vehicles).toEqual([]);
    expect((await report(key)).status).toBe(401);
    expect((await report(paired.token, {}, assignment.revision)).status).toBe(409);
    expect((await report(paired.token, {}, paired.revision)).status).toBe(202);
    const updated = await fleet();
    expect(updated.devices[0].senderExpiresAt).toBe(paired.expiresAt);
    expect(updated.devices[0].pairingExpiresAt).toBeUndefined();
    expect(updated.events[0].action).toBe("Sender paired");
    tick(1000);
    const snapshot = await status();
    expect(snapshot.vehicles[0]).toMatchObject(bus);
    for (const item of [key, paired.token, code]) {
      expect(JSON.stringify(updated).includes(item)).toBe(false);
      expect(JSON.stringify(snapshot).includes(item)).toBe(false);
    }
    expect((await request(stop, "POST", data, auth(key))).status).toBe(200);
    expect((await report(paired.token)).status).toBe(202);
    expect((await request(stop, "POST", data, auth(paired.token))).status).toBe(200);
    expect((await report(paired.token)).status).toBe(401);
    expect((await fleet()).devices[0].senderExpiresAt).toBeUndefined();
  });

  test("the operator can add a paired sender directly, cancel, replace and expire a code", async () => {
    const { store, login, admin, report, request, tick, fleet } = fixture();
    store.saveVehicle(bus, true, start);
    await login();
    const added = await admin("senders", "POST", gps);
    expect(added.status).toBe(201);
    expect((await admin("senders", "POST", { ...gps, id: "another" })).status).toBe(409);
    const original = (await added.json()) as PairingCode;
    expect(Object.keys(original).sort()).toEqual(["code", "expiresAt", "revision"]);
    const issue = async () => (await (await admin(`${device}/pair`, "POST")).json()) as PairingCode;
    const pair = ({ code }: PairingCode) => request(claim, "POST", { code });
    const cancel = ({ code }: PairingCode) => admin(`${device}/cancel`, "POST", { code });
    const replacement = await issue();
    expect((await cancel(original)).status).toBe(409);
    expect((await pair(original)).status).toBe(401);
    expect((await cancel(replacement)).status).toBe(200);
    expect((await pair(replacement)).status).toBe(401);
    const expired = await issue();
    tick(CODE_MS);
    expect((await pair(expired)).status).toBe(401);
    expect((await fleet()).devices[0].pairingExpiresAt).toBeUndefined();
    const first = (await (await pair(await issue())).json()) as PairedSender;
    const next = await issue();
    expect((await report(first.token)).status).toBe(202);
    const second = (await (await pair(next)).json()) as PairedSender;
    expect((await report(first.token)).status).toBe(401);
    tick(SENDER_MS - 1);
    expect((await report(second.token)).status).toBe(202);
    tick(1);
    expect((await report(second.token)).status).toBe(401);
    store.prune(start + CODE_MS + SENDER_MS);
    expect(store.db.query("SELECT * FROM temp.sender_sessions").all()).toHaveLength(0);
  });

  test("a changed vehicle or disabled device invalidates pending codes, confirmations and sessions", async () => {
    const { store, login, admin, request, report } = fixture();
    const key = register(store);
    await login();
    const issue = async () => (await (await admin(`${device}/pair`, "POST")).json()) as PairingCode;
    const pending = await issue();
    const reroute = (routeId: string) =>
      admin(`vehicles/${bus.id}`, "PUT", { name: bus.name, routeId });
    await reroute("B2");
    expect((await request(claim, "POST", { code: pending.code })).status).toBe(401);
    expect((await report(key, {}, pending.revision)).status).toBe(409);
    const { code } = await issue();
    const paired = (await (await request(claim, "POST", { code })).json()) as PairedSender;
    expect(paired.vehicle.routeId).toBe("B2");
    expect((await report(paired.token)).status).toBe(202);
    await reroute("B1");
    expect((await report(paired.token)).status).toBe(401);
    const changed = await issue();
    await admin(device, "PUT", { enabled: false, vehicleId: bus.id });
    expect((await admin(`${device}/pair`, "POST")).status).toBe(409);
    await admin(device, "PUT", { enabled: true, vehicleId: bus.id });
    expect((await request(claim, "POST", { code: changed.code })).status).toBe(401);
    await admin(device, "PUT", { enabled: true, vehicleId: null });
    expect((await admin(`${device}/pair`, "POST")).status).toBe(409);
  });

  test("failed claims are bounded, then the minute window clears", async () => {
    const { request, tick } = fixture();
    const invalid = () => request(claim, "POST", { code: "0000000000" });
    for (let i = 0; i < 20; i++) expect((await invalid()).status).toBe(401);
    expect((await invalid()).status).toBe(429);
    tick(60_000);
    expect((await invalid()).status).toBe(401);
  });

  test("a restart preserves device registration but no browser key or pending code", async () => {
    const parent = `.artifacts/database/${new Date().toISOString().slice(0, 10)}`;
    mkdirSync(parent, { recursive: true });
    const dir = mkdtempSync(join(parent, "sender-"));
    close.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "pilot.sqlite");
    const { store } = fixture(file);
    store.saveVehicle(bus, true, start);
    const first = store.addSender(gps.id, bus.id, start);
    const sender = store.redeem(first.code, start);
    const next = store.pairDevice(gps.id, start, `"${sender.revision}"`);
    close.pop()?.();
    const fresh = fixture(file);
    expect(fresh.store.fleet(start).devices[0].id).toBe(gps.id);
    expect((await fresh.report(sender.token)).status).toBe(401);
    expect((await fresh.request(claim, "POST", { code: next.code })).status).toBe(401);
  });
});

describe("fleet and telemetry", () => {
  test("reports cannot choose a line and an operator can only reroute within a vehicle type", async () => {
    const { store, login, admin, report, fleet, status } = fixture();
    const token = register(store);
    await login();
    const withRoute = { routeId: "T1", speedKmph: 16 };
    expect((await report(token, withRoute)).status).toBe(422);
    expect((await report(token)).status).toBe(202);
    const before = await fleet();
    const change = (routeId: string) =>
      admin(`vehicles/${bus.id}`, "PUT", { name: bus.name, routeId });
    for (const other of ["T1", "M1", "S1"]) expect((await change(other)).status).toBe(422);
    expect(await fleet()).toEqual(before);
    expect((await status()).vehicles[0].routeId).toBe("B1");
    expect((await change("B2")).status).toBe(200);
    expect((await status()).vehicles).toEqual([]);
    expect((await fleet()).vehicles[0].routeId).toBe("B2");
  });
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
    tick(10_000);
    expect((await report(token, { ...moving, longitude: longitude - 0.0025 })).status).toBe(202);
    expect((await status()).vehicles[0].offRoute).toBe(true);
    tick(10_000);
    await report(token, stopped);
    expect((await status()).vehicles[0]).toMatchObject({ direction: -1, offRoute: true });
    tick(10_000);
    const { point, heading: course } = along(line, 565);
    const leaving = { longitude: point[0], latitude: point[1], headingDegrees: course };
    await report(token, { ...leaving, speedKmph: 2.9 });
    expect((await status()).vehicles[0].offRoute).toBe(true);
    tick(10_000);
    const next = along(line, 575);
    await report(token, {
      longitude: next.point[0],
      latitude: next.point[1],
      headingDegrees: next.heading,
      speedKmph: 3,
    });
    expect((await status()).vehicles[0]).toMatchObject({ direction: 1, offRoute: false });
  });
  test("a T1 diversion via Sundhara cannot offer a wrong-way ride through Maitighar", async () => {
    const line = index.lines.get("T1");
    if (!line) throw new Error("Missing tempo route");
    const { store, report, status, tick } = fixture();
    store.saveVehicle({ ...bus, routeId: "T1" }, true, start);
    const { token } = store.addDevice(gps.id, gps.vehicleId, start);
    const send = async (
      longitude: number,
      latitude: number,
      headingDegrees: number,
      speedKmph = 14,
    ) => {
      tick(10_000);
      const result = await report(token, { longitude, latitude, headingDegrees, speedKmph });
      expect(result.status).toBe(202);
      const { time, vehicles } = await status();
      const fix = vehicles[0];
      expect(fix.point).toEqual([longitude, latitude]);
      expect(store.fleet(time).devices[0].offRoute).toBe(fix.offRoute);
      const stops = upcoming(line, fix, time).map((entry) => entry.stop.id);
      expect(stops).not.toContain("maitighar");
      return stops;
    };
    // Heading to Ratna Park, 151 m from T1. At the crossing the next
    // two readings are close, but the first course still cuts across T1.
    expect(await send(85.315088, 27.699767, 134.05)).toEqual([]);
    expect(await send(85.3164, 27.699598, 26.59)).toEqual([]);
    expect(await send(85.316578, 27.699912, 26.59)).toEqual([]);
    expect((await send(85.316583, 27.700258, 357.2)).at(-1)).toBe("ratna-park");

    // Returning towards Lagankhel, the approach to Thapathali comes
    // within one metre of T1 in the opposite direction before turning.
    tick(600_000);
    expect(await send(85.316069, 27.691716, 139.48)).toEqual([]);
    expect(await send(85.316838, 27.690916, 139.48)).toEqual([]);
    expect(await send(85.317145, 27.690703, 121.5)).toEqual([]);
    expect(await send(85.31726, 27.69064, 133.42, 0)).toEqual([]);
    expect((await send(85.317391, 27.69053, 133.42)).at(-1)).toBe("lagankhel");
  });
  test("a restart and a gap in readings cannot clear a pending return to service", async () => {
    const { store, report, status, tick } = fixture();
    const token = register(store);
    const line = index.lines.get(bus.routeId);
    if (!line) throw new Error("Missing line");
    const send = async (distance: number, gap = 10_000) => {
      tick(gap);
      const { point, heading } = along(line, distance);
      const reading = { longitude: point[0], latitude: point[1], headingDegrees: heading };
      expect((await report(token, reading)).status).toBe(202);
      return (await status()).vehicles[0];
    };
    // The previous matcher accepted this reading, about 66 m from B1.
    await report(token, { longitude: 85.317, latitude: 27.704 });
    store.db.run("UPDATE fixes SET off_route=0");
    const boot = () => new FleetStore(store.db, index);
    expect(boot().snapshot(start).vehicles[0].offRoute).toBe(true);
    const first = await send(175);
    expect(first.offRoute).toBe(true);
    expect(boot().snapshot(first.recordedAt).vehicles[0]).toEqual(first);
    expect((await send(220, FRESH_MS + 1)).offRoute).toBe(true);
    expect(await send(265, FRESH_MS)).toMatchObject({ direction: 1, offRoute: false });
  });
  test("an offset fix on the S6 bend keeps the right ride in both directions", async () => {
    const line = index.lines.get("S6");
    if (!line) throw new Error("Missing line");
    // The two sides of this bend are close on the map but 670 m apart by road.
    const bend = 9087.5;
    const speedKmph = line.route.speed;
    for (const direction of [1, -1] as const) {
      const { store, report, status, tick } = fixture();
      store.saveVehicle({ ...bus, routeId: "S6" }, true, start);
      const { token } = store.addDevice(gps.id, gps.vehicleId, start);
      const reading = (distance: number, south = 0) => {
        const { point, heading } = along(line, distance);
        return {
          speedKmph,
          longitude: point[0],
          latitude: point[1] - south / METRES_Y,
          headingDegrees: (heading + (direction === -1 ? 180 : 0)) % 360,
        };
      };
      const previous = reading(bend - (direction * speedKmph * 10) / 3.6);
      const displaced = reading(bend, 30);
      expect((await report(token, previous)).status).toBe(202);
      tick(10_000);
      expect((await report(token, displaced)).status).toBe(202);
      const { vehicles, time } = await status();
      const fix = vehicles[0];
      expect(fix.point).toEqual([displaced.longitude, displaced.latitude]);
      expect(fix.direction).toBe(direction);
      expect(Math.abs(fix.distance - bend)).toBeLessThan(30);
      expect(upcoming(line, fix, time)[0].stop.id).toBe(
        direction === 1 ? "telkot" : "muhan-pokhari",
      );
      tick(5000);
      const stopped = { ...displaced, speedKmph: 0, headingDegrees: 0 };
      expect((await report(token, stopped)).status).toBe(202);
      const waiting = (await status()).vehicles[0];
      expect(waiting.direction).toBe(direction);
      expect(Math.abs(waiting.distance - bend)).toBeLessThan(30);

      // A new track has no evidence to disambiguate the two sides.
      tick(FRESH_MS + 1);
      await report(token, displaced);
      const cold = (await status()).vehicles[0];
      expect(cold.direction).toBe(direction === 1 ? -1 : 1);
      expect(cold.distance).toBeCloseTo(line.offsets[line.route.stops.indexOf("muhan-pokhari")], 2);
      tick(1000);
      await report(token, reading(bend));
      const recovered = (await status()).vehicles[0];
      expect(recovered.direction).toBe(direction);
      expect(recovered.distance).toBeCloseTo(bend, 2);
      tick(1000);
      // Even a plausible continuation must be close to the measured point.
      await report(token, reading(bend, 40));
      expect(Math.abs((await status()).vehicles[0].distance - bend)).toBeGreaterThan(600);
      tick(10_000);
      expect((await report(token, reading(bend, 300))).status).toBe(202);
      expect((await status()).vehicles[0].offRoute).toBe(true);
      tick(10_000);
      await report(token, displaced);
      expect((await status()).vehicles[0]).toMatchObject({
        distance: cold.distance,
        offRoute: true,
      });
      tick(10_000);
      await report(token, reading(bend + direction * 45));
      expect((await status()).vehicles[0].offRoute).toBe(true);
      tick(10_000);
      await report(token, reading(bend + direction * 90));
      expect((await status()).vehicles[0]).toMatchObject({ direction, offRoute: false });
    }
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
    expect((await report(token, { latitude: 27.77 })).status).toBe(422);
    tick(10_000);
    expect((await report(token, { latitude: 27.708 })).status).toBe(202);
    expect((await status()).vehicles[0].offRoute).toBe(true);
    expect((await report(token, { recordedAt: new Date(start).toISOString() })).status).toBe(409);
  });
  test("discards weak readings and jumps without refreshing a fix, then recovers", async () => {
    const { store, report, tick, status } = fixture();
    const key = register(store);
    expect((await report(key, { accuracyM: 30 })).status).toBe(202);
    tick(10_000);
    for (const [input, code] of [
      [{ accuracyM: 30.01 }, "accuracy"],
      [{ latitude: 27.82 }, "jump"],
    ] as const) {
      const result = await report(key, input);
      expect(result.status).toBe(422);
      expect(await result.json()).toMatchObject({ code });
      expect(store.fleet(start + 10_000).devices[0].rejected).toEqual({
        reason: code,
        at: start + 10_000,
      });
      const publicFix = (await status()).vehicles[0];
      expect(publicFix.recordedAt).toBe(start);
      expect(publicFix).not.toHaveProperty("rejected");
    }
    expect((await report(key, { accuracyM: 5 })).status).toBe(202);
    expect(store.fleet(start + 10_000).devices[0].lastFix).toBe(start + 10_000);
    expect(store.fleet(start + EXPIRE_MS + 10_001).devices[0].rejected).toBeUndefined();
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
    "Accept-Encoding": "br;q=0.2, gzip",
  });
  expect(response.headers.get("Content-Encoding")).toBe("gzip");
  expect(response.headers.get("Vary")).toBe("Accept-Encoding");
  const json = JSON.parse(
    new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await response.arrayBuffer()))),
  );
  expect(json.stops).toHaveLength(stops.length);
  const etag = response.headers.get("ETag") ?? "";
  for (const accept of ["gzip, br", "BR", "br, gzip;q=0"]) {
    const compressed = await request("/api/network", "GET", undefined, {
      "Accept-Encoding": accept,
    });
    expect(compressed.headers.get("Content-Encoding")).toBe("br");
    expect(compressed.headers.get("ETag")).toBe(etag);
    const decoded = brotliDecompressSync(new Uint8Array(await compressed.arrayBuffer()));
    expect(JSON.parse(decoded.toString())).toEqual(json);
  }
  expect((await request("/api/network", "GET", undefined, { "If-None-Match": etag })).status).toBe(
    304,
  );
  expect(
    (
      await request("/api/network", "GET", undefined, { "Accept-Encoding": "gzip;q=0, br;q=0" })
    ).headers.has("Content-Encoding"),
  ).toBe(false);
  expect((await request("/api/unknown")).status).toBe(404);
});
