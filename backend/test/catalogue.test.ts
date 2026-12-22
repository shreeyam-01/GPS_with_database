import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  along,
  type Boarding,
  boardingAt,
  type Catalogue,
  type Network,
  type Snapshot,
} from "@aayo/transit";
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
  expect(bundled.stops.size).toBe(209);
  expect(bundled.lines.size).toBe(42);
  expect([...bundled.serving.values()].filter((lines) => lines.length > 1)).toHaveLength(119);
  expect(bundled.stops.get("thulo-bharyang")?.nameNe).toBe("ठूलो भर्‍याङ");
  expect(pilot.stops.filter((s) => s.nearbyNode)).toHaveLength(189);
  const area = bundled.stops.get("new-baneshwor");
  expect(area?.nearbyNode).toBe(8777125098);
  expect(area?.aliases).toContain("Naya Baneshwar");
  expect(bundled.stops.get("tinkune")?.nearbyNode).toBeUndefined();
  const b1 = bundled.lines.get("B1");
  if (!b1) throw new Error("Missing B1");
  expect(boardingAt(b1, "new-baneshwor", 1)?.next.id).toBe("shantinagar");
  expect(boardingAt(b1, "new-baneshwor", -1)?.next.id).toBe("babar-mahal");
  expect(boardingAt(b1, "new-baneshwor", -1)?.guide).toBeUndefined();
  expect(boardingAt(b1, "bhaktapur", 1)).toBeUndefined();
  expect(boardingAt(b1, "unknown", 1)).toBeUndefined();
});

test("departure instructions belong to one line, stop area and direction", () => {
  const data = operator();
  const [a, b] = data.stops;
  const route = data.routes[0];
  const plain = validateCatalogue(data, false);
  const guide: Boarding = {
    stopId: a.id,
    direction: 1,
    kind: "fixed",
    note: "Use the marked east bay.",
    noteNe: "पूर्वतर्फको तोकिएको बिसौनी प्रयोग गर्नुहोस्।",
    point: [a.point[0] + 0.0002, a.point[1]],
  };
  route.boarding = [
    guide,
    { ...guide, kind: "request", direction: -1, stopId: b.id, point: b.point },
  ];
  const guided = validateCatalogue(data, false);
  const line = guided.lines.get(route.id);
  if (!line) throw new Error("Missing route");
  expect(guided.version).not.toBe(plain.version);
  expect(line.offsets).toEqual(plain.lines.get(route.id)?.offsets ?? []);
  expect(boardingAt(line, a.id, 1)?.guide).toEqual(guide);
  expect(boardingAt(line, b.id, -1)?.guide?.kind).toBe("request");
  const check =
    (...entries: unknown[]) =>
    () =>
      validateCatalogue({ ...data, routes: [{ ...route, boarding: entries }] }, false);
  expect(check(guide, guide)).toThrow("Duplicate boarding");
  expect(check({ ...guide, stopId: "absent" })).toThrow("No departure");
  expect(check({ ...guide, direction: -1 })).toThrow("No departure");
  expect(check({ ...guide, point: b.point })).toThrow("within 250 m");
  for (const [key, value] of Object.entries({
    kind: "anywhere",
    direction: 2,
    noteNe: "none",
    note: "\n",
    point: [0, 0],
  }))
    expect(check({ ...guide, [key]: value })).toThrow(`boarding.0.${key}`);
  a.aliases = ["Park", "park"];
  expect(() => validateCatalogue(data, false)).toThrow("Duplicate alias");
  a.aliases = [" "];
  expect(() => validateCatalogue(data, false)).toThrow("aliases");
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
  data.routes[0].mode = "tempo";
  expect(() => new FleetStore(db, validateCatalogue(data, false))).toThrow(
    "keep its bus vehicle type",
  );
  data.routes[0].mode = "bus";
  data.routes[0].stops.reverse();
  data.routes[0].shape.reverse();
  const restart = new FleetStore(db, validateCatalogue(data, false));
  const latest = restart.snapshot(now).vehicles[0];
  expect(latest.direction).toBe(-1);
  expect(latest.distance).toBeGreaterThan(400);
  expect(latest.point).toEqual([longitude, latitude]);
  expect(latest.recordedAt).toBe(now);
  // Changing the catalogue cannot supply a second observation of a vehicle
  // that was waiting for its return to the route to be confirmed.
  db.run("UPDATE fixes SET off_route=1");
  const original = new FleetStore(db, index);
  expect(original.snapshot(now).vehicles[0]).toMatchObject({
    distance: 0,
    direction: 1,
    offRoute: true,
  });
});

test("a changed route cannot turn a parked GPS course into a wrong-way departure", () => {
  const data = operator();
  const index = validateCatalogue(data, false);
  const route = data.routes[0];
  const line = index.lines.get(route.id);
  if (!line) throw new Error("Missing river bus");
  using db = openDatabase(":memory:", false);
  const store = new FleetStore(db, index);
  let time = Date.now();
  store.saveVehicle({ id: "bus", name: "River bus", routeId: route.id }, true, time);
  const { token } = store.addDevice("gps-one", "bus", time);
  const send = (fleet: FleetStore, distance: number, parked: boolean) => {
    time += 10_000;
    const { point, heading } = along(line, distance);
    const reading = {
      deviceId: "gps-one",
      recordedAt: new Date(time).toISOString(),
      longitude: point[0],
      latitude: point[1],
      speedKmph: parked ? 0 : 15,
      headingDegrees: parked ? (heading + 180) % 360 : heading,
    };
    expect(fleet.ingest(reading, token, time)).toBe("accepted");
    return fleet.snapshot(time).vehicles[0];
  };
  send(store, 175, false);
  const parked = send(store, 200, true);
  expect(parked).toMatchObject({ direction: 1, offRoute: false });
  expect(new FleetStore(db, index).snapshot(time).vehicles[0]).toEqual(parked);

  route.stops.reverse();
  route.shape.reverse();
  const changed = new FleetStore(db, validateCatalogue(data, false));
  expect(changed.snapshot(time).vehicles[0]).toMatchObject({ point: parked.point, offRoute: true });
  expect(send(changed, 200, true).offRoute).toBe(true);
  expect(send(changed, 235, false)).toMatchObject({ direction: -1, offRoute: false });
});
