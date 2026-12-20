import { describe, expect, test } from "bun:test";
import {
  along,
  departures,
  FRESH_MS,
  indexNetwork,
  type Line,
  metres,
  plan,
  project,
  TRANSFER_SECONDS,
  type TrackedVehicle,
  TURN_SECONDS,
  upcoming,
} from ".";
import { routes, stops } from "./network";

const index = indexNetwork({ routes, stops, demo: true });
const b1 = index.lines.get("B1") as Line;
const now = Date.UTC(2026, 0, 1);

function tracked(line: Line, distance: number, direction: 1 | -1 = 1): TrackedVehicle {
  const { point, heading } = along(line, distance);
  return {
    id: "unit-1",
    name: "Bus 1",
    routeId: line.route.id,
    point,
    heading: (heading + (direction === -1 ? 180 : 0)) % 360,
    recordedAt: now,
    speed: line.route.speed,
    distance,
    direction,
    offRoute: false,
  };
}

describe("map matching", () => {
  test("round-trips points and headings on every corridor", () => {
    for (const line of index.lines.values()) {
      for (let i = 0; i <= 40; i++) {
        const d = (line.length * i) / 40;
        const { point, heading } = along(line, d);
        const forward = project(line, point, heading);
        expect(forward.distance).toBeCloseTo(d, 2);
        expect(forward.direction).toBe(1);
        expect(forward.offRoute).toBe(false);
        expect(project(line, point, (heading + 180) % 360).direction).toBe(-1);
      }
    }
  });
  test("clamps to endpoints and flags fixes away from the route", () => {
    expect(metres(along(b1, -1).point, b1.stops[0].point)).toBeLessThan(0.01);
    expect(along(b1, b1.length + 200).point).toEqual(b1.route.shape[b1.route.shape.length - 1]);
    expect(project(b1, [85.28, 27.76], 180).offRoute).toBe(true);
  });
  test("rejects disconnected shapes", () => {
    const route = { ...b1.route, shape: b1.route.shape.slice(2) };
    expect(() => indexNetwork({ routes: [route], stops, demo: false })).toThrow("Shape");
  });
});

describe("arrival board", () => {
  test("ages observations instead of resetting their countdown on refresh", () => {
    const v = tracked(b1, 100);
    const list = upcoming(b1, v, now);
    expect(list[0].stop).toBe(b1.stops[1]);
    expect(list[0].at).toBeGreaterThan(now);
    expect(upcoming(b1, v, now + 10_000)[0].at).toBe(list[0].at);
    expect(upcoming(b1, v, now + FRESH_MS + 1)).toEqual([]);
    expect(upcoming(b1, { ...v, offRoute: true }, now)).toEqual([]);
  });
  test("honors direction, boarding radius and terminal service", () => {
    const v = tracked(b1, b1.offsets[1] - 10, -1);
    const list = upcoming(b1, v, now);
    expect(list.map((a) => a.stop.id)).toEqual(["bhrikutimandap", "ratna-park"]);
    expect(list[0].at).toBe(now);
    const demo = departures(index, [v], now).get("ratna-park")?.[0];
    expect(demo?.direction).toBe(1);
    expect(demo?.at).toBe(list[1].at + TURN_SECONDS * 1000);
    expect(departures({ ...index, demo: false }, [v], now).has("ratna-park")).toBe(false);
  });
});

describe("journey planning", () => {
  test("offers direct service from a live vehicle in both directions", () => {
    const board = departures(index, [tracked(b1, 0), tracked(b1, b1.length, -1)], now);
    for (const [a, b] of [
      ["ratna-park", "bhaktapur"],
      ["bhaktapur", "ratna-park"],
    ]) {
      const [trip] = plan(index, board, a, b, now);
      expect(trip.legs).toHaveLength(1);
      expect(trip.legs[0].vehicleId).toBe("unit-1");
      expect(trip.arrival).toBeGreaterThan(now);
      expect(trip.fare).toBe(b1.route.fare);
    }
  });
  test("does not invent departures when only an untimed connection is possible", () => {
    const [trip] = plan(index, new Map(), "kirtipur", "tribhuvan-airport", now);
    expect(trip.legs.length).toBeGreaterThan(1);
    expect(trip.legs[0].to).toBe(trip.legs[1].from);
    expect(trip.arrival).toBeNull();
    expect(trip.legs.every((leg) => leg.departure === null)).toBe(true);
    expect(trip.rideSeconds).toBeGreaterThan(TRANSFER_SECONDS);
    expect(plan(index, new Map(), "kalanki", "kalanki", now)).toEqual([]);
    expect(plan(index, new Map(), "kalanki", "not-a-stop", now)).toEqual([]);
  });
});
