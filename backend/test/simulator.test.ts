import { expect, test } from "bun:test";
import { indexNetwork, metres, project, type Snapshot, TURN_SECONDS } from "@aayo/transit";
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

test("the default fleet has unique identities and uses all service types", () => {
  const units = simulate(network, 600);
  expect(new Set(units.map((u) => u.deviceId)).size).toBe(600);
  expect(new Set(units.map((u) => u.token)).size).toBe(600);
  expect(new Set(units.map((u) => u.vehicle.routeId)).size).toBe(routes.length);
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
    const response = await fetch(`${server.url.origin}/api/live`);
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
