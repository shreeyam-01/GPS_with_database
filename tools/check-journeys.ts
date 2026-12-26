import { strict as assert } from "node:assert";
import { loadCatalogue, validateCatalogue } from "../backend/src/catalogue";
import { DEFAULT_DEMO_FLEET } from "../backend/src/config";
import { practiceCatalogue } from "../backend/src/corridors";
import { openDatabase } from "../backend/src/database";
import { FleetStore } from "../backend/src/fleet";
import { sample, simulate } from "../backend/src/simulator";
import {
  departures,
  directRoutes,
  directStops,
  metres,
  plan,
  TRANSFER_SECONDS,
} from "../packages/transit/src";

// Use the simulator's continuous schedule as a reference, independently of
// map matching, the passenger forecast and the round-based journey planner.
const now = Date.UTC(2026, 0, 1);
const network = Bun.argv.includes("--practice")
  ? validateCatalogue(practiceCatalogue(), true)
  : await loadCatalogue(undefined, true);
const units = simulate(network, DEFAULT_DEMO_FLEET);
const byId = new Map(units.map((unit) => [unit.vehicle.id, unit]));
using db = openDatabase(":memory:", true);
const store = new FleetStore(db, network);
store.provision(units);
for (const unit of units) store.ingest(sample(unit, now), unit.token, now);
const board = departures(network, store.snapshot(now).vehicles, now);

type Ride = {
  line: string;
  direction: number;
  to: string;
  first: number;
  interval: number;
  duration: number;
};
const edges = new Map<string, Ride[]>();
const fleetSizes = new Map<string, number>();
// Aayo spaces units evenly on each line. A ride can end at any downstream
// stop before the vehicle turns; intermediate dwells are in the schedule.
for (const line of network.lines.values()) {
  const fleet = units.filter((u) => u.schedule.line === line);
  fleetSizes.set(line.route.id, fleet.length);
  const { schedule, offset } = fleet[0];
  const interval = (schedule.cycle * 1000) / fleet.length;
  const segments = schedule.segments.filter((s) => s.from !== s.to);
  const stop = (distance: number) => line.stops[line.offsets.indexOf(distance)].id;
  for (const [i, begin] of segments.entries()) {
    const from = stop(begin.from);
    const first = (begin.start - offset) * 1000;
    const rides = edges.get(from) ?? [];
    for (const end of segments.slice(i)) {
      if (end.direction !== begin.direction) break;
      rides.push({
        line: line.route.id,
        direction: begin.direction,
        to: stop(end.to),
        first,
        interval,
        duration: (end.end - begin.start) * 1000,
      });
    }
    edges.set(from, rides);
  }
}

function earliest(origin: string) {
  const best = new Map([[origin, now]]);
  const remaining = new Set(network.stops.keys());
  while (remaining.size) {
    let current = "";
    let time = Infinity;
    for (const id of remaining) {
      const at = best.get(id);
      if (at !== undefined && at < time) {
        current = id;
        time = at;
      }
    }
    assert(current, `Unreachable from ${origin}: ${[...remaining].join(", ")}`);
    remaining.delete(current);
    const ready = time + (current === origin ? 0 : TRANSFER_SECONDS * 1000);
    for (const { to, first, interval, duration } of edges.get(current) ?? []) {
      const departure = first + Math.ceil((ready - first) / interval) * interval;
      const at = departure + duration;
      if (at < (best.get(to) ?? Infinity)) best.set(to, at);
    }
  }
  return best;
}

let pairs = 0;
let legs = 0;
let worstMs = 0;
let direct = 0;
let vehicles = 0;
for (const from of network.stops.keys()) {
  const reference = earliest(from);
  const destinations = directStops(network, from);
  const edgesFrom = edges.get(from) ?? [];
  assert.deepEqual(new Set(destinations.keys()), new Set(edgesFrom.map((r) => r.to)));
  for (const [to, expected] of reference) {
    if (from === to) continue;
    // Every scheduled line and vehicle, including those slower than the
    // earliest arrival, must remain discoverable for this exact stop pair.
    const services = directRoutes(network, board, from, to);
    const through = edgesFrom.filter((r) => r.to === to);
    assert.equal(services.length, through.length);
    assert.equal(destinations.get(to)?.length ?? 0, through.length);
    for (const service of services) {
      const id = service.line.route.id;
      const route = through.find((r) => r.line === id);
      assert(route && destinations.get(to)?.includes(service.line));
      assert.equal(service.direction, route.direction);
      assert.equal(service.rides.length, fleetSizes.get(id));
      const seen = new Set<string>();
      let previous = now;
      for (const { entry, arrival } of service.rides) {
        assert(entry.at >= previous);
        previous = entry.at;
        const unit = byId.get(entry.vehicle.id);
        assert(unit && unit.schedule.line === service.line);
        assert(!seen.has(unit.vehicle.id));
        seen.add(unit.vehicle.id);
        assert.equal(entry.direction, route.direction);
        assert(Math.abs(arrival - entry.at - route.duration) < 100);
        const start = sample(unit, entry.at);
        const end = sample(unit, arrival);
        assert(metres(service.from.point, [start.longitude, start.latitude]) < 1);
        assert(metres(service.to.point, [end.longitude, end.latitude]) < 1);
        vehicles++;
      }
      direct++;
    }
    const [trip] = plan(network, board, from, to, now);
    assert(trip?.arrival, `Missing timed journey: ${from} to ${to}`);
    const error = Math.abs(trip.arrival - expected);
    // The planner rounds segment times to milliseconds; GPS positions also
    // pass through the wire format and projection before reaching the board.
    assert(error < 100, `${from} to ${to}: ${error} ms from the reference schedule`);
    worstMs = Math.max(worstMs, error);
    let ready = now;
    let stop = from;
    for (const leg of trip.legs) {
      const unit = leg.vehicleId && byId.get(leg.vehicleId);
      assert(unit && unit.schedule.line === leg.line);
      assert.equal(leg.from.id, stop);
      assert(leg.departure !== null && leg.departure >= ready);
      const arrival = leg.departure + leg.rideSeconds * 1000;
      const start = sample(unit, leg.departure);
      const end = sample(unit, arrival);
      assert(metres(leg.from.point, [start.longitude, start.latitude]) < 1);
      assert(metres(leg.to.point, [end.longitude, end.latitude]) < 1);
      ready = arrival + TRANSFER_SECONDS * 1000;
      stop = leg.to.id;
      legs++;
    }
    assert.equal(stop, to);
    pairs++;
  }
}
assert.equal(pairs, network.stops.size * (network.stops.size - 1));
console.log(
  `${units.length} vehicles, ${pairs} timed journeys, ${legs} rides. Largest schedule difference: ${worstMs.toFixed(2)} ms.`,
);
console.log(`Checked ${direct} direct route options and ${vehicles} individual departures.`);
