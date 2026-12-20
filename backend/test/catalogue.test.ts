import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Catalogue, Network, Snapshot } from "@aayo/transit";
import { createApi } from "../src/api";
import { loadCatalogue, pilot, validateCatalogue } from "../src/catalogue";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore } from "../src/fleet";

function operator(): Catalogue {
  const stops = structuredClone(pilot.stops.slice(0, 2));
  return {
    source: "operator",
    stops,
    routes: [
      {
        id: "river-bus",
        code: "R1",
        mode: "bus",
        color: "#155bea",
        fare: 25,
        speed: 15,
        stops: stops.map((s) => s.id),
        shape: stops.map((s) => s.point),
      },
    ],
  };
}

test("the pilot round-trips with stable IDs, Nepali conjuncts and a mode-specific version", async () => {
  const bundled = await loadCatalogue(undefined, false);
  const external = validateCatalogue(JSON.parse(JSON.stringify(pilot)), false);
  expect(bundled.version).toEqual(external.version);
  expect(bundled.version).not.toEqual(validateCatalogue(pilot, true).version);
  expect(bundled.source).toBe("pilot");
  expect(bundled.stops.size).toBe(145);
  expect(bundled.stops.get("thulo-bharyang")?.nameNe).toBe("ठूलो भर्‍याङ");
});

test("runtime catalogue errors identify the field and never silently fall back to the pilot", async () => {
  const root = `.artifacts/catalogue/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "network-"));
  const file = join(dir, "operator.json");
  try {
    await expect(loadCatalogue(file, false)).rejects.toThrow();
    await Bun.write(file, "{");
    await expect(loadCatalogue(file, false)).rejects.toThrow("valid JSON");
    const data = operator();
    await Bun.write(file, JSON.stringify(data));
    const config = await settings({ NETWORK_PATH: file }, true);
    const index = await loadCatalogue(config.networkPath, true);
    using db = openDatabase(":memory:", true);
    const api = createApi(new FleetStore(db, index), config);
    const network = (await (await api.request("/api/network")).json()) as Network;
    const live = (await (await api.request("/api/live")).json()) as Snapshot;
    expect(network).toMatchObject({ ...data, demo: true, version: index.version });
    expect(live.networkVersion).toBe(network.version);
    data.routes[0].fare++;
    expect(validateCatalogue(data, true).version).not.toBe(network.version);
    await Bun.write(file, " ".repeat(4 * 1024 * 1024 + 1));
    await expect(loadCatalogue(file, true)).rejects.toThrow("4 MiB");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects ambiguous, incomplete and unreadable catalogue entries", () => {
  const data = operator();
  const [route] = data.routes;
  const [a, b] = data.stops;
  const check = (extra: object) => () => validateCatalogue({ ...data, ...extra }, false);
  const change = (updates: object) => check({ routes: [{ ...route, ...updates }] });
  expect(check({ source: "official" })).toThrow("source");
  expect(check({ demo: true })).toThrow("root");
  expect(check({ routes: [] })).toThrow("routes");
  expect(check({ stops: [a, { ...b, id: a.id }] })).toThrow("Duplicate stop ID");
  expect(check({ stops: [a, { ...b, point: a.point }] })).toThrow("coordinates");
  expect(check({ stops: [a, { ...b, nameNe: "English" }] })).toThrow("nameNe");
  expect(check({ stops: [a, b, pilot.stops[2]] })).toThrow("no route");
  expect(check({ routes: [route, route] })).toThrow("Duplicate route ID");
  expect(check({ routes: [route, { ...route, id: "another" }] })).toThrow("route code");
  for (const [field, value] of Object.entries({
    color: "#fffee0",
    speed: 0,
    fare: -1,
    id: "bad id",
    mode: "other",
    code: "too-long",
    shape: [[27.7, 85.3], b.point],
  }))
    expect(change({ [field]: value })).toThrow(`routes.0.${field}`);
  expect(change({ stops: [a.id, "missing"] })).toThrow("Unknown stop");
  expect(change({ stops: [a.id, b.id, a.id] })).toThrow("Duplicate stop");
  expect(change({ shape: [a.point, a.point, b.point] })).toThrow("Duplicate shape");
  expect(change({ shape: [b.point, a.point] })).toThrow("in order");
  expect(change({ shape: [a.point, [85.24, 27.72], b.point] })).toThrow("Gap");
  expect(change({ shape: [a.point, [85.32, 27.702], [85.32, 27.706], b.point] })).toThrow(
    "crosses itself",
  );
});

test("adjacent segments can continue straight but cannot retrace the same road", () => {
  const data = operator();
  const [a, b] = data.stops;
  a.point = [85.3, 27.7];
  b.point = [85.305, 27.7];
  data.routes[0].shape = [a.point, [85.31, 27.7], b.point];
  expect(() => validateCatalogue(data, false)).toThrow("retraces");
  data.routes[0].shape[1] = [85.302, 27.7];
  expect(validateCatalogue(data, false).lines.size).toBe(1);
});

test("startup refuses a retired in-use route and reprojects a fix when its shape reverses", () => {
  const data = operator();
  const index = validateCatalogue(data, false);
  using db = openDatabase(":memory:", false);
  const store = new FleetStore(db, index);
  const now = Date.now();
  const vehicle = { id: "actual", name: "Actual bus", routeId: data.routes[0].id };
  store.saveVehicle(vehicle, true, now);
  const { token } = store.addDevice("gps-one", vehicle.id, now);
  const [longitude, latitude] = data.stops[0].point;
  store.ingest(
    {
      deviceId: "gps-one",
      recordedAt: new Date(now).toISOString(),
      longitude,
      latitude,
      speedKmph: 10,
      headingDegrees: 175,
    },
    token,
    now,
  );
  expect(store.snapshot(now).vehicles[0]).toMatchObject({ distance: 0, direction: 1 });
  expect(() => new FleetStore(db, validateCatalogue(pilot, false))).toThrow(
    "Unknown route: river-bus",
  );
  data.routes[0].stops.reverse();
  data.routes[0].shape.reverse();
  const restart = new FleetStore(db, validateCatalogue(data, false));
  const latest = restart.snapshot(now).vehicles[0];
  expect(latest.direction).toBe(-1);
  expect(latest.distance).toBeGreaterThan(400);
  expect(latest.point).toEqual([longitude, latitude]);
  expect(latest.recordedAt).toBe(now);
});
