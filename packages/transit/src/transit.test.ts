import { describe, expect, test } from "bun:test";
import {
  along,
  DWELL_SECONDS,
  departures,
  FRESH_MS,
  indexNetwork,
  type Line,
  METRES_X,
  METRES_Y,
  metres,
  type Point,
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

test("a focused stop shows exactly its full-board departures, including turns", () => {
  const vehicles = [...index.lines.values()].flatMap((line) =>
    ([1, -1] as const).flatMap((direction) => {
      const unit = tracked(line, line.length / 2, direction);
      const id = `${line.route.id}-${direction}`;
      return [
        { ...unit, id },
        { ...unit, simulated: true, id: `demo-${id}` },
      ];
    }),
  );
  const full = departures(index, vehicles, now);
  for (const { id } of stops) {
    const board = departures(index, vehicles, now, id);
    expect(board.size).toBe(Number(full.has(id)));
    expect(board.get(id)).toEqual(full.get(id));
  }
  expect(departures(index, vehicles, now, "missing").size).toBe(0);
});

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
  test("a single bad fix pauses estimates until two readings show a plausible return", () => {
    // Move perpendicular to a straight stretch of the route.
    const start = tracked(b1, 200);
    const angle = (start.heading * Math.PI) / 180;
    const offset = (m: number): Point => [
      start.point[0] + (m * Math.cos(angle)) / METRES_X,
      start.point[1] - (m * Math.sin(angle)) / METRES_Y,
    ];
    expect(project(b1, offset(60), start.heading).offRoute).toBe(false);
    expect(project(b1, offset(60.01), start.heading).offRoute).toBe(true);
    const recovery = { heading: start.heading, moving: true, fresh: true };
    const prior = { ...start, travel: 40, stopped: false, recovery };
    const { point, heading } = along(b1, 240);
    expect(project(b1, point, heading, { ...prior, point: offset(61) }).offRoute).toBe(true);
    expect(project(b1, point, heading, { ...prior, point: offset(60) }).offRoute).toBe(false);
    for (const at of [190, 200, 301])
      expect(project(b1, along(b1, at).point, heading, prior).offRoute).toBe(true);
    expect(project(b1, point, heading + 31, prior).offRoute).toBe(true);
    expect(project(b1, point, heading + 29, prior).offRoute).toBe(false);
    expect(project(b1, point, heading, { ...prior, stopped: true }).offRoute).toBe(true);
    // Only a moving previous fix needs to agree with the new course.
    for (const degrees of [31, 180]) {
      const previous = { ...recovery, heading: (heading + degrees) % 360 };
      expect(project(b1, point, heading, { ...prior, recovery: previous }).offRoute).toBe(true);
      const stopped = { ...previous, moving: false };
      expect(project(b1, point, heading, { ...prior, recovery: stopped }).offRoute).toBe(false);
    }
    // The 30° limit is inclusive in both directions, even across north.
    for (const distance of [200, 700]) {
      for (const direction of [1, -1] as const) {
        const a = tracked(b1, distance - direction * 30, direction);
        const b = tracked(b1, distance, direction);
        for (const angle of [-30, 30, -30.000001, 30.000001]) {
          const course = (v: TrackedVehicle) => (v.heading + angle + 360) % 360;
          const pair = { ...prior, ...a, recovery: { ...recovery, heading: course(a) } };
          expect(project(b1, b.point, course(b), pair).offRoute).toBe(Math.abs(angle) > 30);
        }
      }
    }
  });
  test("a paused vehicle can start the return trip after waiting at either terminal", () => {
    for (const line of index.lines.values()) {
      for (const direction of [1, -1] as const) {
        const end = direction === 1 ? 0 : line.length;
        const atStop = tracked(line, end, direction === 1 ? -1 : 1);
        const { point, heading } = tracked(line, end + direction * 35, direction);
        const prior = { ...atStop, travel: 35, stopped: false };
        const recovery = { heading: atStop.heading, fresh: true, moving: true };
        expect(project(line, point, heading, { ...prior, recovery }).offRoute).toBe(true);
        const parked = { ...recovery, moving: false };
        expect(project(line, point, heading, { ...prior, recovery: parked })).toMatchObject({
          direction,
          offRoute: false,
        });
      }
    }
  });
  test("a better aligned segment can resolve a noisy bend without locking direction", () => {
    const { point, heading } = along(b1, 812.5);
    const east: Point = [point[0] + 5 / METRES_X, point[1]];
    const prior = { ...tracked(b1, 770), travel: 50, stopped: false };
    expect(project(b1, east, heading).direction).toBe(-1);
    const matched = project(b1, east, heading, prior);
    expect(matched.direction).toBe(1);
    expect(Math.abs(matched.distance - 812.5)).toBeLessThan(5);

    const reverse = (heading + 180) % 360;
    expect(project(b1, point, reverse, prior).direction).toBe(-1);
    const west: Point = [point[0] - 5 / METRES_X, point[1]];
    expect(project(b1, west, reverse, prior).direction).toBe(-1);
    const far: Point = [prior.point[0] + 40 / METRES_X, prior.point[1]];
    const uncertain = { ...prior, point: far };
    expect(project(b1, east, heading, uncertain)).toEqual(project(b1, east, heading));
  });
  test("the 45° course limit includes a B1 turn across north", () => {
    const { point, heading } = along(b1, 787.5);
    const north: Point = [point[0], point[1] + 30 / METRES_Y];
    const travel = (b1.route.speed * 10) / 3.6;
    const prior = { ...tracked(b1, 787.5 + travel, -1), travel, stopped: false };
    const match = (error: number) => project(b1, north, (heading + 180 + error) % 360, prior);
    expect(match(44.999999).direction).toBe(-1);
    expect(match(45).direction).toBe(-1);
    expect(match(45.000001).direction).toBe(1);
  });
  test("a terminal turn can leave on the other side of the S7 bend", () => {
    const line = index.lines.get("S7");
    if (!line) throw new Error("Missing line");
    const prior = { ...tracked(line, line.length - 5), travel: 50, stopped: false };
    const { point, heading } = along(line, 12687.5);
    const shift = 15 * Math.SQRT1_2;
    const southwest: Point = [point[0] - shift / METRES_X, point[1] - shift / METRES_Y];
    const reverse = (heading + 180) % 360;
    const afterTurn = project(line, southwest, reverse, prior);
    expect(afterTurn.direction).toBe(-1);
    expect(Math.abs(afterTurn.distance - 12687.5)).toBeLessThan(15);
    const end = along(line, line.length);
    const waiting = project(line, end.point, (end.heading + 180) % 360, {
      ...prior,
      stopped: true,
    });
    expect(waiting.direction).toBe(-1);
  });
  test("a stopped microbus can turn at the short first segment in Chabahil", () => {
    const line = index.lines.get("M6");
    if (!line) throw new Error("Missing line");
    const { point, heading } = along(line, 0);
    // A northerly GPS error puts the nearest projection beyond the 6 m turn.
    const north: Point = [point[0], point[1] + 25 / METRES_Y];
    const arriving = { ...tracked(line, 15, -1), travel: 45, stopped: true };
    const leaving = project(line, north, heading, arriving);
    expect(leaving.direction).toBe(1);
    expect(leaving.distance).toBeLessThan(30);
    expect(project(line, north, (heading + 180) % 360, arriving).direction).toBe(-1);
  });
  test("a real reversal on S9 can fit the new heading better than continuing", () => {
    const line = index.lines.get("S9");
    if (!line) throw new Error("Missing line");
    const bend = 15012.5;
    const { point, heading } = along(line, bend);
    const north: Point = [point[0], point[1] + 5 / METRES_Y];
    const travel = (line.route.speed * 10) / 3.6;
    const prior = { ...tracked(line, bend + travel, -1), travel, stopped: false };
    const departing = project(line, north, heading, prior);
    expect(departing.direction).toBe(1);
    expect(Math.abs(departing.distance - bend)).toBeLessThan(6);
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
    const v = { ...tracked(b1, b1.offsets[1] - 10, -1), speed: 0 };
    const list = upcoming(b1, v, now);
    expect(list.map((a) => a.stop.id)).toEqual(["bhrikutimandap", "ratna-park"]);
    expect(list[0].at).toBe(now);
    expect(departures(index, [v], now).has("ratna-park")).toBe(false);
    const simulated = { ...v, speed: b1.route.speed, simulated: true };
    const demo = departures(index, [simulated], now).get("ratna-park")?.[0];
    expect(demo?.direction).toBe(1);
    expect(demo?.at).toBe(upcoming(b1, simulated, now)[0].at + TURN_SECONDS * 1000);
    expect(departures({ ...index, demo: false }, [simulated], now).has("ratna-park")).toBe(false);
  });
  test("a moving bus that passed the stop no longer accepts boardings in either direction", () => {
    for (const direction of [1, -1] as const) {
      const stop = b1.stops[1];
      const at = tracked(b1, b1.offsets[1], direction);
      const passed = {
        ...tracked(b1, b1.offsets[1] + 28 * direction, direction),
        recordedAt: now + 5000,
      };
      expect(departures(index, [at], now).has(stop.id)).toBe(true);
      const board = departures(index, [passed], passed.recordedAt);
      expect(board.has(stop.id)).toBe(false);
      expect(
        plan(index, board, stop.id, b1.stops[1 + direction].id, passed.recordedAt)[0].arrival,
      ).toBeNull();
      expect(upcoming(b1, passed, passed.recordedAt)[0].stop.id).toBe(b1.stops[1 + direction].id);
    }
  });
  test("expired boarding and Due labels disappear without shifting later arrivals", () => {
    const v = tracked(b1, 0);
    const later = now + DWELL_SECONDS * 1000 + 1;
    const initial = upcoming(b1, v, now);
    expect(upcoming(b1, v, later)).toEqual(initial.slice(1));
    expect(departures(index, [v], later).has("ratna-park")).toBe(false);
    expect(departures(index, [v], now).get("ratna-park")?.[0].at).toBe(later - 1);
  });
  test("a simulated turn survives the inbound ETA expiring, with no second dwell", () => {
    const v = { ...tracked(b1, 10, -1), simulated: true };
    const later = now + 30_000;
    expect(upcoming(b1, v, later)).toEqual([]);
    const board = departures(index, [v], later);
    const [trip] = plan(index, board, "ratna-park", "bhrikutimandap", later);
    const turn = now + TURN_SECONDS * 1000 + Math.round((10 * 3600) / b1.route.speed);
    expect(trip.legs[0].departure).toBe(turn);
    expect(trip.arrival).toBe(turn + Math.round((b1.offsets[1] * 3600) / b1.route.speed));
  });
  test("stationary reports preserve departure and downstream times until doors close", () => {
    const departAt = now + TURN_SECONDS * 1000;
    const v = { ...tracked(b1, 0), speed: 0, simulated: true, departAt };
    const downstream = upcoming(b1, v, now)[1].at;
    for (const recordedAt of [now, now + 20_000, now + 40_000]) {
      const fix = { ...v, recordedAt };
      const board = departures(index, [fix], recordedAt);
      expect(board.get("ratna-park")?.[0].at).toBe(departAt);
      expect(upcoming(b1, fix, recordedAt)[1].at).toBe(downstream);
      expect(plan(index, board, "ratna-park", "bhrikutimandap", recordedAt)[0].arrival).toBe(
        downstream,
      );
    }
    const leaving = { ...tracked(b1, 2), simulated: true };
    // No immediate boarding: the next opportunity is almost a full cycle away.
    const next = departures(index, [leaving], now).get("ratna-park")?.[0];
    expect(next?.at).toBeGreaterThan(now + 80 * 60_000);
    expect(next?.at).toBeLessThan(now + 90 * 60_000);
  });
});

describe("journey planning", () => {
  test("a slow B1 cannot connect to B4 at Tinkune without the full transfer interval", () => {
    const b4 = index.lines.get("B4") as Line;
    const slow = { ...tracked(b1, 0), speed: 3 };
    const bus = { ...tracked(b4, 3900), id: "unit-2" };
    const board = departures(index, [slow, bus], now);
    const eta = upcoming(b1, slow, now)[b1.route.stops.indexOf("tinkune")].at;
    expect(plan(index, board, "ratna-park", "tinkune", now)[0].arrival).toBe(eta);
    expect(plan(index, board, "ratna-park", "tribhuvan-airport", now)[0].arrival).toBeNull();
    const feasible = departures(index, [slow, { ...bus, distance: 2000 }], now);
    const [trip] = plan(index, feasible, "ratna-park", "tribhuvan-airport", now);
    expect(trip.legs[1].from.id).toBe("tinkune");
    expect(trip.legs[1].departure).toBeGreaterThanOrEqual(eta + TRANSFER_SECONDS * 1000);
  });
  test("a later, faster bus can arrive first, including at the terminal", () => {
    const slow = { ...tracked(b1, b1.offsets[1]), speed: 3 };
    const fast = { ...tracked(b1, b1.offsets[1] - 100), id: "fast" };
    const board = departures(index, [slow, fast], now);
    const [trip] = plan(index, board, "bhrikutimandap", "bhaktapur", now);
    expect(trip.legs[0].vehicleId).toBe("fast");
    const timeline = upcoming(b1, fast, now);
    expect(trip.arrival).toBe(timeline[timeline.length - 1].at);
  });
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
