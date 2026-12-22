import { expect, test } from "bun:test";
import {
  along,
  departures,
  directRoutes,
  directStops,
  FRESH_MS,
  indexNetwork,
  type Line,
  plan,
  type TrackedVehicle,
  upcoming,
} from ".";
import { routes, stops } from "./network";

const now = Date.UTC(2026, 0, 1);
const network = indexNetwork({ routes, stops, demo: true });
const bus = network.lines.get("B1") as Line;
const tempo = network.lines.get("T1") as Line;

function unit(line: Line, id: string, distance: number, direction: 1 | -1 = 1): TrackedVehicle {
  const { point, heading } = along(line, distance);
  return {
    id,
    name: `Valley ${id}`,
    routeId: line.route.id,
    distance,
    direction,
    point,
    heading: (heading + (direction === 1 ? 0 : 180)) % 360,
    speed: line.route.speed,
    recordedAt: now,
    offRoute: false,
  };
}

test("browse downstream and upstream stops once, with every direct line and no implied transfers", () => {
  const destinations = directStops(network, "singha-durbar");
  expect(destinations.get("maitighar")).toEqual(expect.arrayContaining([bus, tempo]));
  expect(destinations.get("bhaktapur")).toContain(bus);
  expect(destinations.get("ratna-park")).toContain(tempo);
  expect(destinations.has("singha-durbar")).toBe(false);
  expect(destinations.has("sankhu")).toBe(false);
  expect(directStops(network, "unknown").size).toBe(0);
  for (const to of ["singha-durbar", "sankhu", "unknown"])
    expect(directRoutes(network, new Map(), "singha-durbar", to)).toEqual([]);
});

test("each branch has direct service from Kathmandu and Banepa and a change between towns", () => {
  const board = new Map();
  for (const [from, to, code] of [
    ["panauti", "dhulikhel", "B20"],
    ["dhulikhel", "panauti", "B21"],
  ]) {
    for (const origin of ["ratna-park", "banepa"]) {
      const services = directRoutes(network, board, origin, from);
      expect(services.map((s) => s.line.route.code)).toEqual([code]);
      expect(services[0].direction).toBe(1);
      expect(directRoutes(network, board, from, origin)[0].direction).toBe(-1);
    }
    expect(directRoutes(network, board, from, to)).toEqual([]);
    const [trip] = plan(network, board, from, to, now);
    expect(trip.legs.map((leg) => leg.to.id)).toEqual(["banepa-chardobato", to]);
  }
});

test("a slower ride and a route with no GPS remain available alongside the quickest trip", () => {
  const slow = { ...unit(bus, "slow", bus.offsets[1]), speed: 3 };
  const fast = { ...unit(bus, "fast", bus.offsets[1] - 20), speed: 34 };
  const board = departures(network, [fast, slow], now);
  const services = directRoutes(network, board, "bhrikutimandap", "maitighar");
  const first = services.find((s) => s.line === bus);
  const second = services.find((s) => s.line === tempo);
  expect(second?.rides).toEqual([]);
  expect(second?.rideSeconds).toBeGreaterThan(0);
  expect(first?.direction).toBe(1);
  expect(first?.stops).toBe(3);
  expect(first?.rides.map((r) => r.entry.vehicle.id)).toEqual(["slow", "fast"]);
  const [trip] = plan(network, board, "bhrikutimandap", "maitighar", now);
  expect(trip.legs[0].vehicleId).toBe("fast");
  if (!first || trip.arrival === null) throw new Error("Missing direct vehicle");
  expect(first.rides[1].arrival).toBe(trip.arrival);
  for (const { entry, arrival } of first.rides) {
    const end = upcoming(bus, entry.vehicle, now).find((a) => a.stop.id === "maitighar");
    expect(end?.at).toBe(arrival);
    expect(entry.afterTurn).toBeFalsy();
  }
});

test("only vehicles still serving the correct side reach the results in each direction", () => {
  for (const direction of [1, -1] as const) {
    const from = bus.stops[6].id;
    const to = bus.stops[6 + 3 * direction].id;
    const distance = bus.offsets[6];
    const good = unit(bus, "due", distance - 200 * direction, direction);
    const board = departures(
      network,
      [
        good,
        unit(bus, "passed", distance + 55 * direction, direction),
        unit(bus, "other-side", distance + 100 * direction, direction === 1 ? -1 : 1),
        { ...good, id: "stale", recordedAt: now - FRESH_MS - 1 },
        { ...good, id: "detour", offRoute: true },
      ],
      now,
    );
    const service = directRoutes(network, board, from, to).find((s) => s.line === bus);
    expect(service?.direction).toBe(direction);
    expect(service?.rides.map((r) => r.entry.vehicle.id)).toEqual(["due"]);
    expect(service?.rides[0].entry.destination).toBe(bus.stops.at(direction === 1 ? -1 : 0));
    expect(service?.rides[0].arrival).toBe(
      upcoming(bus, good, now).find((a) => a.stop.id === to)?.at,
    );
  }
});

test("later simulated runs are separate from the current trip, even on the same side", () => {
  const leaving = { ...unit(bus, "leaving", 3), simulated: true };
  const stopped = { ...unit(bus, "waiting", 0), speed: 0, simulated: true, departAt: now + 5000 };
  const arriving = unit(bus, "not-returning", bus.length - 200);
  const board = departures(network, [leaving, stopped, arriving], now);
  const start = bus.stops[0].id;
  const end = bus.stops[bus.stops.length - 1].id;
  const rides = (from: string, to: string, later: number) =>
    directRoutes(network, departures(network, [leaving, stopped, arriving], later), from, to).find(
      (s) => s.line === bus,
    )?.rides;
  expect(
    directRoutes(network, board, start, end)[0].rides.map(({ entry }) => [
      entry.vehicle.id,
      !!entry.afterTurn,
    ]),
  ).toEqual([
    ["waiting", false],
    ["leaving", true],
  ]);
  expect(rides(start, end, now + 5001)?.every(({ entry }) => entry.afterTurn)).toBe(true);
  const reverse = rides(end, start, now);
  expect(reverse).toHaveLength(2);
  expect(reverse?.every(({ entry }) => entry.afterTurn && entry.direction === -1)).toBe(true);
  expect(rides(end, start, now + FRESH_MS + 1)).toEqual([]);
});
