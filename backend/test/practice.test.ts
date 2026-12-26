import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createApi } from "../src/api";
import { validateCatalogue } from "../src/catalogue";
import { settings } from "../src/config";
import { practiceCatalogue } from "../src/corridors";
import { openDatabase } from "../src/database";
import { FleetStore, issueToken } from "../src/fleet";
import { assignments, PracticeWorker, registerPractice } from "../src/practice";

const index = validateCatalogue(practiceCatalogue(), false);
index.simulation = true;
const seed = issueToken();
const quote = (revision: string) => `"${revision}"`;

test("local practice uses a separate editable fleet, preserves operator edits and honors phone handover", () => {
  const parent = `.artifacts/database/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "practice-"));
  const path = join(dir, "local.sqlite");
  try {
    {
      using db = openDatabase(path, false, true);
      const store = new FleetStore(db, index);
      expect(registerPractice(store, seed)).toBe(true);
      expect(index.lines.size).toBe(48);
      expect([...index.lines.values()].every((line) => !!line.route.frequency)).toBe(true);
      expect(index.stops.size).toBe(210);
      expect(index.demo).toBe(false);
      const devices = assignments(store, seed);
      expect(devices.length).toBe(306);
      expect(new Set(devices.map((d) => d.token)).size).toBe(306);
      expect(store.roster().vehicles.length).toBe(530);
      expect(store.snapshot(Date.now()).vehicles).toEqual([]);
      const [a, b, c] = devices;
      const now = Date.now();
      const phone = store.pairDevice(a.deviceId, now, quote(a.revision));
      store.redeem(phone.code, now);
      store.rotate(b.deviceId, now, quote(b.revision));
      store.removeDevice(c.deviceId, now, quote(c.revision));
      store.setPracticeEnabled(false);
    }
    expect(() => openDatabase(path, false)).toThrow("own database");
    expect(() => openDatabase(path, true)).toThrow("own database");
    using reopened = openDatabase(path, false, true);
    const store = new FleetStore(reopened, index);
    expect(() => registerPractice(store, issueToken())).toThrow("matching practice sender key");
    expect(registerPractice(store, seed)).toBe(false);
    expect(store.fleet(Date.now()).devices).toHaveLength(305);
    expect(assignments(store, seed)).toHaveLength(303);
    const livePath = join(dir, "real.sqlite");
    openDatabase(livePath, false).close();
    expect(() => openDatabase(livePath, false, true)).toThrow("own database");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only authenticated operators can manage local senders, with revision and origin checks", async () => {
  using db = openDatabase(":memory:", false, true);
  const store = new FleetStore(db, index);
  const password = issueToken();
  const config = await settings({ ADMIN_PASSWORD: password }, false);
  const worker = new PracticeWorker(store, config.origin, { seed, binary: "unused" });
  worker.set(false);
  const app = createApi(store, config, Date.now, () => true, worker);
  const headers = { Origin: config.origin, "Content-Type": "application/json", Cookie: "" };
  const path = "/api/admin/worker";
  const pause = { method: "PUT", body: JSON.stringify({ enabled: false }), headers };
  expect((await app.request(path, pause)).status).toBe(401);
  const login = await app.request("/api/session", {
    method: "POST",
    body: JSON.stringify({ username: "admin", password }),
    headers,
  });
  headers.Cookie = login.headers.get("Set-Cookie")?.split(";")[0] ?? "";
  expect(
    (await app.request(path, { ...pause, headers: { ...headers, Origin: "https://example.org" } }))
      .status,
  ).toBe(403);
  expect((await app.request(path, pause)).status).toBe(200);
  const vehicle = store.fleet(Date.now()).vehicles.find((v) => v.routeId === "B20");
  if (!vehicle) throw new Error("Missing B20");
  const add = (revision: string) =>
    app.request(`/api/admin/vehicles/${vehicle.id}/simulate`, {
      method: "POST",
      headers: { ...headers, "If-Match": revision },
      body: "{}",
    });
  expect((await add('"expired"')).status).toBe(412);
  const added = await add(quote(vehicle.revision));
  expect(added.status).toBe(201);
  const body = (await added.json()) as { id: string };
  expect(Object.keys(body)).toEqual(["id"]);
  expect((await add(quote(vehicle.revision))).status).toBe(409);
  const managed = worker.fleet(Date.now()).devices.find((d) => d.id === body.id);
  if (!managed) throw new Error("Missing new device");
  expect(managed.managed).toBe(true);
  expect(assignments(store, seed).some((d) => d.routeId === "B20")).toBe(true);
  store.updateDevice(body.id, vehicle.id, false, Date.now(), quote(managed.revision));
  expect(assignments(store, seed).some((d) => d.routeId === "B20")).toBe(false);
  expect(worker.fleet(Date.now()).devices.find((d) => d.id === body.id)?.managed).toBe(true);
  const publicNetwork = await (await app.request("/api/network")).json();
  expect(publicNetwork).toMatchObject({ demo: false, simulation: true });
  expect(await (await app.request("/api/services")).text()).not.toContain(body.id);
});
