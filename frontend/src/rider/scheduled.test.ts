import { expect, test } from "bun:test";
import {
  DWELL_SECONDS,
  departures,
  indexNetwork,
  type TrackedVehicle,
  travelMs,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { laterRide, tripEnded } from "./scheduled";

const index = indexNetwork({ stops, routes, demo: true });
const line = index.lines.get("B1");
if (!line) throw new Error("Missing pilot route");
const now = Date.UTC(2026, 0, 1);
const vehicle: TrackedVehicle = {
  point: line.stops[0].point,
  distance: 0,
  speed: 0,
  heading: 175,
  direction: 1,
  recordedAt: now,
  departAt: now + 20000,
  offRoute: false,
  simulated: true,
  id: "unit-1",
  name: "Shuttle",
  routeId: line.route.id,
};
const board = departures(index, [vehicle], now);
const boarding = "koteshwor";
const trips = board.get(boarding);
const outbound = trips?.find((a) => a.direction === 1);
const inbound = trips?.find((a) => a.direction === -1);
if (!outbound?.repeatMs || !inbound?.repeatMs) throw new Error("Missing shuttle departures");
const first = { boarding, reverse: false, at: outbound.at };
const service = outbound.line;
const next = { ...first, at: outbound.at + outbound.repeatMs };
const returning = { boarding, reverse: true, at: inbound.at };

test("a future boarding on the same side uses the intended cycle until the trip begins", () => {
  expect(laterRide(first, vehicle, board, now)).toBeUndefined();
  const later = laterRide(next, vehicle, board, now);
  expect(later?.departAt).toBe(next.at);
  expect(later?.direction).toBe(1);
  expect(later?.timeline.find((a) => a.stop.id === boarding)?.at).toBeCloseTo(
    next.at - DWELL_SECONDS * 1000,
    -1,
  );
  expect(laterRide(next, vehicle, board, next.at + 1)).toBeUndefined();
});

test("only a repeating schedule can distinguish two trips in the same direction by time", () => {
  const repeat = next.at - first.at;
  const later = { ...vehicle, recordedAt: now + repeat, departAt: now + repeat + 20_000 };
  const current = departures(index, [later], later.recordedAt);
  expect(tripEnded(first, later, current)).toBe(true);
  expect(tripEnded(next, later, current)).toBe(false);
  expect(tripEnded({ ...first, at: undefined }, later, current)).toBe(false);
  const live = { ...later, simulated: false, departAt: undefined };
  const gps = departures(index, [live], live.recordedAt);
  expect(tripEnded(first, live, gps)).toBe(false);
  expect(tripEnded(returning, live, gps)).toBe(true);
});

test("a return boarding lists arrival, dwell and departure in the selected direction", () => {
  const ride = laterRide(returning, vehicle, board, now);
  if (!ride) throw new Error("Missing return");
  const end = ride.timeline[0];
  expect(ride.direction).toBe(-1);
  expect(end.stop.id).toBe("ratna-park");
  const j = ride.timeline.findIndex((a) => a.stop.id === boarding);
  expect(ride.timeline[j].at).toBeCloseTo(returning.at - DWELL_SECONDS * 1000, -1);
  expect(ride.timeline.at(-1)?.stop.id).toBe("bhaktapur");
  const rideMs = travelMs(service, service.offsets[j]) + (j - 1) * DWELL_SECONDS * 1000;
  expect(end.at).toBeCloseTo(returning.at + rideMs, -1);
});

test("invalid selections and predictions without a fresh simulated report fall back to the fix", () => {
  const live = { ...vehicle, simulated: false };
  expect(laterRide(returning, live, board, now)).toBeUndefined();
  expect(
    laterRide(returning, vehicle, departures(index, [vehicle], now + 46000), now + 46000),
  ).toBeUndefined();
  expect(laterRide({ ...returning, at: returning.at + 2000 }, vehicle, board, now)).toBeUndefined();
  expect(laterRide({ ...returning, boarding: "retired" }, vehicle, board, now)).toBeUndefined();
  expect(
    laterRide(returning, vehicle, departures({ ...index, demo: false }, [vehicle], now), now),
  ).toBeUndefined();
});
