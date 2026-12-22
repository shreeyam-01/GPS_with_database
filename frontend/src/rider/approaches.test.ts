import { expect, test } from "bun:test";
import {
  along,
  departures,
  directRoutes,
  indexNetwork,
  type Line,
  plan,
  TRANSFER_SECONDS,
  type TrackedVehicle,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { approaches, lineRides } from "./approaches";
import { accessibleBoard, accessMs, walk } from "./walk";

const now = Date.UTC(2026, 0, 1);
const index = indexNetwork({
  stops,
  routes: routes.filter((r) => r.id === "B1" || r.id === "B4"),
  demo: true,
});

function before(line: Line, id: string, stop: string, metres = 100): TrackedVehicle {
  const distance = line.offsets[line.route.stops.indexOf(stop)] - metres;
  return {
    id,
    name: id,
    routeId: line.route.id,
    distance,
    direction: 1,
    speed: line.route.speed,
    recordedAt: now,
    offRoute: false,
    ...along(line, distance),
  };
}

test("a walk excludes early departures from the planner, map and replacement rides", () => {
  const line = index.lines.get("B1");
  const stop = index.stops.get("koteshwor");
  if (!line || !stop) throw new Error("Missing B1 stop");
  const start = walk([stop.point[0] + 0.001, stop.point[1]], stop);
  expect(start.minutes).toBe(2);
  expect(accessMs(start)).toBe(240000);
  const to = line.stops.at(-1)?.id;
  if (!to) throw new Error("Missing destination");
  const raw = departures(
    index,
    [before(line, "too-soon", stop.id), before(line, "catchable", stop.id, 2400)],
    now,
  );
  const board = accessibleBoard(raw, start, now);
  expect(raw.get(stop.id)).toHaveLength(2);
  expect(board.get(to)).toBe(raw.get(to));
  const [trip] = plan(index, board, stop.id, to, now);
  const direct = directRoutes(index, board, stop.id, to);
  expect(trip.legs[0].vehicleId).toBe("catchable");
  expect([...approaches(trip, direct, board).keys()]).toEqual(["catchable"]);
  const selection = {
    from: stop.id,
    to,
    boarding: stop.id,
    alight: to,
    line: "B1",
    reverse: false,
  };
  expect([...(lineRides(index, board, now, line, selection)?.keys() ?? [])]).toEqual(["catchable"]);
  const cutoff = trip.legs[0].departure;
  if (!cutoff) throw new Error("Missing departure");
  expect(accessibleBoard(raw, start, cutoff - accessMs(start)).get(stop.id)).toHaveLength(1);
  expect(accessibleBoard(raw, start, cutoff - accessMs(start) + 1).get(stop.id)).toHaveLength(0);
});

test("without a full connection, show every current ride to the first change only", () => {
  const valley = indexNetwork({ stops, routes, demo: true });
  const bus = valley.lines.get("B12");
  const minibus = valley.lines.get("S6");
  if (!bus || !minibus) throw new Error("Missing Jagati lines");
  const from = "koteshwor";
  const change = "jagati";
  const board = departures(
    valley,
    [
      before(bus, "next", from),
      before(bus, "later", from, 600),
      { ...before(bus, "opposite", from, -100), direction: -1 },
      { ...before(bus, "after-turn", from, -200), simulated: true },
      before(minibus, "too-early", change),
    ],
    now,
  );
  const [trip] = plan(valley, board, from, "nagarkot", now);
  expect(trip.arrival).toBeNull();
  expect(trip.legs.map((leg) => leg.line.route.code)).toEqual(["B9", "S6"]);
  const services = directRoutes(valley, board, from, trip.legs[0].to.id);
  expect(services[0].rides.map(({ entry }) => entry.vehicle.id)).toEqual([
    "next",
    "later",
    "after-turn",
  ]);
  const markers = approaches(trip, services, board);
  expect([...markers.keys()]).toEqual(["next", "later"]);
  expect(markers.get("next")?.entry.stop.id).toBe(from);
  expect(markers.get("later")?.to.id).toBe(change);

  // The rider chose B12 instead of the untimed B9 to the same interchange.
  const tripStops = { from, to: "nagarkot", reverse: false };
  const first = { ...tripStops, line: "B12", boarding: from, alight: change };
  expect(lineRides(valley, board, now, bus, first)).toEqual(markers);
  expect(lineRides(valley, board, now, bus, { ...first, option: 1 })).toBeUndefined();
  const onward = { ...tripStops, line: "S6", boarding: change, alight: "nagarkot" };
  expect(lineRides(valley, board, now, minibus, onward)?.size).toBe(0);
});

test("a replacement must serve the selected route, stops and direction on this run", () => {
  const bus = index.lines.get("B1");
  if (!bus) throw new Error("Missing B1");
  const from = "new-baneshwor";
  const to = "shantinagar";
  const board = departures(
    index,
    [
      before(bus, "later", from, 500),
      before(bus, "first", from),
      { ...before(bus, "return", from, -100), direction: -1, simulated: true },
      { ...before(bus, "lost", from), recordedAt: now - 46_000 },
      { ...before(bus, "detour", from), offRoute: true },
    ],
    now,
  );
  const ride = {
    from,
    to,
    line: "B1",
    boarding: from,
    alight: to,
    reverse: false,
    direct: true,
  } as const;
  const choices = lineRides(index, board, now, bus, ride);
  expect([...(choices?.keys() ?? [])]).toEqual(["first", "later"]);
  expect(choices?.get("later")?.entry).toBe(board.get(from)?.find((a) => a.vehicle.id === "later"));
  expect(choices?.get("later")?.to.id).toBe(to);
  for (const changed of [
    { line: "B4" },
    { reverse: true },
    { reverse: undefined },
    { boarding: "unknown" },
    { alight: from },
    { alight: "tinkune" },
    { from: to },
  ]) {
    expect(lineRides(index, board, now, bus, { ...ride, ...changed })).toBeUndefined();
  }
});

test("a connecting marker needs the full transfer allowance on this run", () => {
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot lines");
  const from = "new-baneshwor";
  const change = "tinkune";
  const to = "tribhuvan-airport";
  const board = departures(
    index,
    [before(bus, "first", from), before(airport, "connection", change)],
    now,
  );
  const arrival = plan(index, board, from, change, now)[0].arrival;
  const entry = board.get(change)?.find((a) => a.line === airport);
  if (!entry || !arrival) throw new Error("Missing departure or arrival");
  entry.at = arrival + TRANSFER_SECONDS * 1000;
  const [trip] = plan(index, board, from, to, now);
  expect(trip.legs[1].departure).toBe(entry.at);
  const markers = approaches(trip, [], board);
  expect(markers.get("first")?.to.id).toBe(change);
  expect(markers.get("connection")?.to.id).toBe(to);
  expect(markers.get("connection")?.entry).toBe(entry);
  const onward = { line: "B4", from, to, boarding: change, alight: to, reverse: false };
  expect(lineRides(index, board, now, airport, onward)?.get("connection")?.entry).toBe(entry);

  entry.at--;
  entry.repeatMs = 3600000;
  const [later] = plan(index, board, from, to, now);
  expect(later.legs[1].departure).toBe(entry.at + entry.repeatMs);
  expect([...approaches(later, [], board).keys()]).toEqual(["first"]);
  expect(lineRides(index, board, now, airport, onward)?.size).toBe(0);
  entry.at++;
  entry.afterTurn = true;
  expect([...approaches(trip, [], board).keys()]).toEqual(["first"]);

  // A known second vehicle is of no use until we know when the rider can change.
  delete entry.afterTurn;
  board.delete(from);
  const [untimed] = plan(index, board, from, to, now);
  expect(untimed.arrival).toBeNull();
  expect(approaches(untimed, [], board).size).toBe(0);
});

test("each alternative must arrive in time for the next scheduled vehicle", () => {
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot lines");
  const from = "new-baneshwor";
  const change = "tinkune";
  const to = "tribhuvan-airport";
  const onTime = before(bus, "on-time", from);
  const atChange = plan(index, departures(index, [onTime], now), from, change, now)[0].arrival;
  const board = departures(
    index,
    [
      { ...before(bus, "slow", from, 50), speed: 4 },
      onTime,
      { ...before(bus, "fast", from, 450), speed: 2 * bus.route.speed },
      before(airport, "connection", change),
    ],
    now,
  );
  const connection = board.get(change)?.find((a) => a.line === airport);
  if (!connection || !atChange) throw new Error("Missing departure or arrival");
  connection.at = atChange + TRANSFER_SECONDS * 1000;
  // The slow bus comes first, but only the other two can make the change.
  expect(board.get(from)?.[0].vehicle.id).toBe("slow");
  const [trip] = plan(index, board, from, to, now);
  expect(trip.legs[0].vehicleId).toBe("fast");
  expect([...approaches(trip, [], board).keys()]).toEqual(["on-time", "fast", "connection"]);
  const feeder = { line: "B1", from, to, boarding: from, alight: change, reverse: false };
  const replacements = () => [...(lineRides(index, board, now, bus, feeder)?.keys() ?? [])];
  expect(replacements()).toEqual(["on-time", "fast"]);

  connection.at--;
  const [earlier] = plan(index, board, from, to, now);
  expect(earlier.arrival).not.toBeNull();
  expect([...approaches(earlier, [], board).keys()]).toEqual(["fast", "connection"]);
  expect(replacements()).toEqual(["fast"]);
});
