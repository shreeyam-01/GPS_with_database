import { expect, test } from "bun:test";
import {
  departures,
  indexNetwork,
  metres,
  nextDeparture,
  plan,
  project,
  type Snapshot,
  TRANSFER_SECONDS,
  TURN_SECONDS,
  upcoming,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { createApi } from "../src/api";
import { settings } from "../src/config";
import { openDatabase } from "../src/database";
import { FleetStore } from "../src/fleet";
import { sample, simulate, transmit } from "../src/simulator";

const network = indexNetwork({ routes, stops, demo: true });

test("departure callbacks follow the sampled dwell in either direction across cycles", () => {
  const [unit] = simulate(network, 1);
  const { cycle, segments } = unit.schedule;
  const departAt = unit.departAt;
  for (const segment of segments) {
    const start = Math.ceil((cycle + segment.start - unit.offset) * 1000);
    const end = Math.round((cycle + segment.end - unit.offset) * 1000);
    for (const time of [start + 1, end - 2]) {
      const stationary = sample(unit, time).speedKmph === 0;
      expect(stationary).toBe(segment.from === segment.to);
      expect(departAt(time)).toBe(stationary ? end : undefined);
    }
  }
});

test("the default fleet has unique identities and uses all service types", async () => {
  const config = await settings({}, true);
  expect(config.size).toBe(530);
  const units = simulate(network, config.size);
  expect(new Set(units.map((u) => u.deviceId)).size).toBe(config.size);
  expect(new Set(units.map((u) => u.token)).size).toBe(config.size);
  expect(new Set(units.map((u) => u.vehicle.routeId)).size).toBe(routes.length);
  const restarted = simulate(network, 600);
  for (const [i, unit] of units.entries()) {
    expect(restarted[i].vehicle).toEqual(unit.vehicle);
    expect(restarted[i].schedule.line.route.id).toBe(unit.vehicle.routeId);
    expect(restarted[i].token === unit.token).toBe(false);
  }
  expect((await settings({ SIM_FLEET: "600" }, true)).size).toBe(600);
  expect((await settings({ SIM_FLEET: "0" }, true)).size).toBe(0);
});

test("the stop after a simulated turn is served without a detour or a second fare", () => {
  // Start one B3 just short of Gokarna. A through bus also serves these
  // stops, so relying on fleet order could exercise the wrong trip.
  const unit = simulate(network, routes.length).find((u) => u.vehicle.routeId === "B3");
  if (!unit) throw new Error("Missing B3");
  unit.offset = 0;
  const { cycle, line, segments } = unit.schedule;
  const now = Math.round((cycle / 2 - 25) * 1000);
  const to = line.offsets[line.route.stops.indexOf("attarkhel")];
  const expected = segments.find((s) => s.direction === -1 && s.from !== to && s.to === to);
  if (!expected) throw new Error("Missing return to Attarkhel");
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  store.provision([unit]);
  store.ingest(sample(unit, now), unit.token, now);
  const { vehicles } = store.snapshot(now);
  expect(vehicles[0].direction).toBe(1);
  const board = departures(network, vehicles, now);
  const trip = plan(network, board, "hanuman-chowk", "attarkhel", now)[0];
  expect(trip.fare).toBe(35);
  expect(trip.legs).toHaveLength(1);
  expect(trip.legs[0]).toMatchObject({ vehicleId: unit.vehicle.id, direction: -1 });
  expect(Math.abs((trip.arrival ?? 0) - expected.end * 1000)).toBeLessThan(2);
});

test("the default fleet offers both directions at every intermediate stop", async () => {
  const now = Date.UTC(2026, 0, 1);
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const units = simulate(network, (await settings({}, true)).size);
  store.provision(units);
  for (const unit of units) store.ingest(sample(unit, now), unit.token, now);
  const board = departures(network, store.snapshot(now).vehicles, now);
  for (const line of network.lines.values()) {
    for (const [i, stop] of line.stops.entries()) {
      for (const direction of [1, -1]) {
        if (!line.stops[i + direction]) continue;
        expect(board.get(stop.id)?.some((a) => a.line === line && a.direction === direction)).toBe(
          true,
        );
      }
    }
  }
});

test("the planner catches later cycles without extending real or expired reports", () => {
  const now = Date.UTC(2026, 0, 1);
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  const units = simulate(network, 600);
  store.provision(units);
  for (const unit of units) store.ingest(sample(unit, now), unit.token, now);
  const { vehicles } = store.snapshot(now);
  const board = departures(network, vehicles, now);
  for (const [origin, destination] of [
    ["ratna-park", "thankot"],
    ["sankhu", "godawari"],
    ["aakashdhara", "tika-bhairab"],
    ["sanga", "tokha"],
  ]) {
    const [trip] = plan(network, board, origin, destination, now);
    expect(trip.arrival).toBeGreaterThan(now);
    let ready = now;
    for (const leg of trip.legs) {
      const unit = units.find((u) => u.vehicle.id === leg.vehicleId);
      if (!unit || leg.departure === null) throw new Error("Missing simulated departure");
      expect(leg.departure).toBeGreaterThanOrEqual(ready);
      const point = sample(unit, leg.departure);
      expect(metres(leg.from.point, [point.longitude, point.latitude])).toBeLessThan(1);
      const arrival = leg.departure + leg.rideSeconds * 1000;
      const end = sample(unit, arrival);
      expect(metres(leg.to.point, [end.longitude, end.latitude])).toBeLessThan(1);
      ready = arrival + TRANSFER_SECONDS * 1000;
    }
  }
  // A transfer in two hours can use the fresh simulation schedule. A real
  // GPS report or a fleet that stopped checking in cannot promise that trip.
  const later = now + 7_200_000;
  const connection = (board: ReturnType<typeof departures>) =>
    board.get("ratna-park")?.some((a) => nextDeparture(a, later) !== undefined) ?? false;
  expect(connection(board)).toBe(true);
  expect(connection(departures({ ...network, demo: false }, vehicles, now))).toBe(false);
  const actual = vehicles.map((v) => ({ ...v, simulated: false }));
  expect(connection(departures(network, actual, now))).toBe(false);
  expect(connection(departures(network, vehicles, later))).toBe(false);
});

test("moving fixes just after leaving and just before arriving identify the right next stop", () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, network);
  for (const unit of simulate(network, routes.length)) {
    unit.offset = 0;
    store.provision([unit]);
    const { line, segments } = unit.schedule;
    for (const segment of segments) {
      if (segment.from === segment.to) continue;
      // Sample the first and last representable milliseconds too. A fix
      // rounded onto a stop mustn't lose or add the entire 12-second dwell.
      for (const time of [
        Math.ceil(segment.start * 1000),
        Math.ceil(segment.start * 1000) + 500,
        Math.floor(segment.end * 1000) - 500,
        Math.ceil(segment.end * 1000) - 1,
      ]) {
        store.ingest(sample(unit, time), unit.token, time);
        const [vehicle] = store.snapshot(time).vehicles;
        expect(vehicle.speed).toBe(line.route.speed);
        const [next] = upcoming(line, vehicle, time);
        expect(next?.stop.id).toBe(line.stops[line.offsets.indexOf(segment.to)].id);
        expect(next?.direction).toBe(segment.direction);
        expect(Math.abs(next.at - segment.end * 1000)).toBeLessThan(2);
      }
    }
  }
});

test("a unit dwells, follows the road, reverses and repeats without teleporting", () => {
  for (const unit of simulate(network, routes.length)) {
    unit.offset = 0;
    const { line, cycle } = unit.schedule;
    const first = sample(unit, 0);
    expect(first.speedKmph).toBe(0);
    expect(sample(unit, (TURN_SECONDS + 1) * 1000).speedKmph).toBe(line.route.speed);
    const last = sample(unit, Math.round(cycle * 1000));
    expect(metres([first.longitude, first.latitude], [last.longitude, last.latitude])).toBeLessThan(
      1,
    );
    const headings = new Set<number>();
    let previous = first;
    for (let s = 10; s < cycle; s += 10) {
      const fix = sample(unit, s * 1000);
      const match = project(line, [fix.longitude, fix.latitude], fix.headingDegrees);
      expect(match.offRoute).toBe(false);
      headings.add(match.direction);
      const travel = metres([previous.longitude, previous.latitude], [fix.longitude, fix.latitude]);
      expect(travel).toBeLessThan((line.route.speed / 3.6) * 10 + 1);
      previous = fix;
    }
    expect(headings.size).toBe(2);
  }
});

test("only a report sent through authenticated HTTP puts a simulated vehicle on the map", async () => {
  const config = await settings({}, true);
  const store = new FleetStore(openDatabase(":memory:", true), network);
  const app = createApi(store, config);
  const units = simulate(network, 14);
  const time = Date.now();
  const first = units[0];
  first.offset = first.schedule.cycle - ((time / 1000) % first.schedule.cycle) + 10;
  store.provision(units);
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r) => app.fetch(r) });
  try {
    expect(store.snapshot(Date.now()).vehicles).toHaveLength(0);
    await Promise.all(units.map((u) => transmit(server.url.origin, u, time)));
    const response = await fetch(`${server.url.origin}/api/live`, { proxy: false });
    const snapshot = (await response.json()) as Snapshot;
    expect(snapshot.vehicles).toHaveLength(14);
    const departure = time + (TURN_SECONDS - 10) * 1000;
    expect(snapshot.vehicles[0]).toMatchObject({
      id: first.vehicle.id,
      simulated: true,
      departAt: departure,
    });
    expect(store.snapshot(time + 40_000).vehicles[0].departAt).toBe(departure);
    expect(store.fleet(Date.now()).devices.every((d) => d.simulated && d.lastFix)).toBe(true);
    expect(() => store.removeDevice(units[0].deviceId, Date.now())).toThrow("reserved");
    store.provision([]);
    expect(store.snapshot(Date.now()).vehicles).toHaveLength(0);
  } finally {
    await server.stop(true);
    store.db.close();
  }
});
