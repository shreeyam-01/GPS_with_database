import { expect, test } from "bun:test";
import {
  along,
  type Direction,
  FRESH_MS,
  indexNetwork,
  type Line,
  metres,
  type Point,
  type TrackedVehicle,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { sample, simulate } from "../../../backend/src/simulator";
import { POLL_MS } from "../clock";
import { demoAt, demoMotion, follow, observedMotion, turns } from "./motion";
import { fit, screen } from "./viewport";

const shape: Point[] = [
  [85.32, 27.7],
  [85.321, 27.7],
  [85.321, 27.701],
  [85.322, 27.701],
];
const corners = [shape[0], shape[2], shape[3]].map((point, i) => ({
  id: `s${i}`,
  name: `Stop ${i}`,
  nameNe: `बिसौनी ${i}`,
  point,
}));
const route = { ...routes[0], shape, stops: corners.map((s) => s.id), speed: 36 };
const index = indexNetwork({ demo: true, stops: corners, routes: [route] });
const line = [...index.lines.values()][0];
const size = { width: 390, height: 380 };
const view = fit([shape[1]], size, 1);
const time = 1_800_000_000_000;

function fix(distance: number, direction: Direction = 1, l: Line = line): TrackedVehicle {
  const { point, heading } = along(l, distance);
  return {
    id: "s1",
    name: "Valley Shuttle",
    routeId: l.route.id,
    point,
    heading,
    distance,
    direction,
    recordedAt: time,
    offRoute: false,
    speed: l.route.speed,
    simulated: true,
  };
}

test("the followed vehicle rounds the corner in both directions on a stable map", () => {
  for (const d of [1, -1] as const) {
    const a = fix(line.vertices[1] - 20 * d, d);
    const cam = follow(a, size);
    const b = demoAt(line, a, time + POLL_MS);
    expect(b.distance).toBeCloseTo(a.distance + d * 50);
    expect(b.recordedAt).toBe(time);
    expect(follow(b, size, cam)).toBe(cam);
    const move = demoMotion(line, a, time, view, size);
    expect(move?.frames).toHaveLength(3);
    expect(move?.frames[1]).toEqual({ ...screen(shape[1], view, size), offset: 0.4 });
    expect(move?.frames[2]).toEqual({ ...screen(b.point, view, size), offset: 1 });
    const rotations = turns(move?.frames ?? []);
    expect(rotations.map((v) => v.offset)).toEqual([0, 0.4, 1]);
    if (d === 1) {
      expect(rotations[0].transform).toBe(`rotate(${Math.PI / 2}rad)`);
      expect(rotations[1].transform).toBe("rotate(0rad)");
    }
  }
  const start = follow(fix(0), size);
  expect(follow(fix(line.length), size, start)).not.toBe(start);
});

test("movement waits at a stop, starts at departure and holds at a terminal", () => {
  const stop = line.offsets[1];
  const a = fix(stop - 20);
  const move = demoMotion(line, a, time, view, size);
  expect(move?.frames[1].offset).toBeCloseTo(0.4);
  expect(move?.frames[2]).toMatchObject(screen(shape[2], view, size));
  const stopped = demoAt(line, a, time + 3000);
  expect(stopped.departAt).toBe(time + 14_000);
  expect(stopped.speed).toBe(0);
  expect(stopped.distance).toBe(stop);
  expect(demoMotion(line, stopped, time + 3000, view, size)).toBeUndefined();
  const leaving = demoMotion(line, stopped, time + 12_000, view, size);
  expect(leaving?.frames.map((f) => f.offset)).toEqual([0, 0.4, 0.6, 1]);
  expect(demoAt(line, a, time + 15_000).distance).toBeCloseTo(stop + 10);
  expect(demoAt(line, a, time + 15_001).distance).toBeCloseTo(stop + 10);
  expect(demoMotion(line, a, time + 15_001, view, size)).toBeUndefined();
  const terminal = demoAt(line, fix(line.length - 20), time + 15_000);
  expect(terminal.distance).toBe(line.length);
  expect(terminal.speed).toBe(0);
  expect(terminal.departAt).toBe(time + 47_000);
  expect(terminal.direction).toBe(1);
});

test("a late simulator report holds the last estimate until the fix goes stale", () => {
  for (const direction of [1, -1] as const) {
    const origin = direction === 1 ? 0 : line.length;
    const parked = { ...fix(origin, direction), speed: 0, departAt: time + 9000 };
    const limit = demoAt(line, parked, time + 15_000);
    expect(limit.distance).toBeCloseTo(origin + direction * 60);
    expect(limit.speed).toBe(route.speed);
    expect(limit.recordedAt).toBe(time);
    expect(demoAt(line, parked, time + 15_001)).toEqual(limit);
    expect(demoAt(line, parked, time + FRESH_MS)).toEqual(limit);
    expect(demoMotion(line, limit, time + 16_000, view, size)).toBeUndefined();
    expect(demoAt(line, parked, time + FRESH_MS + 1)).toBe(parked);
    const detour = { ...parked, offRoute: true };
    expect(demoAt(line, detour, time + 16_000)).toBe(detour);
  }
});

test("a frame starting a fraction of a millisecond before arrival cannot run through the stop", () => {
  for (const direction of [1, -1] as const) {
    const stop = line.offsets[1];
    const approaching = fix(stop - direction * 10.001, direction);
    const last = demoAt(line, approaching, time + 1000);
    expect(last.speed).toBeGreaterThan(0);
    expect(demoMotion(line, last, time + 1000, view, size)).toBeUndefined();
    expect(demoAt(line, approaching, time + 1001)).toMatchObject({ speed: 0, distance: stop });
  }
});

test("GPS never advances on its own and follows only a short confirmed segment", () => {
  const a = { ...fix(line.vertices[1] - 20), simulated: false };
  const b = { ...fix(line.vertices[1] + 30), simulated: false, recordedAt: time + POLL_MS };
  expect(demoAt(line, a, time + 1_000)).toBe(a);
  expect(demoMotion(line, a, time, view, size)).toBeUndefined();
  const move = observedMotion(line, a, b, view, size);
  expect(move?.duration).toBeLessThan(2000);
  expect(move?.frames[1]).toMatchObject(screen(shape[1], view, size));
  expect(move?.frames.at(-1)).toMatchObject(screen(b.point, view, size));
  for (const override of [
    { id: "other" },
    { routeId: "another" },
    { recordedAt: time },
    { recordedAt: time + 21_000 },
    { direction: -1 as const },
    { distance: a.distance - 1 },
    { recordedAt: time + 250 },
    { offRoute: true },
    { simulated: true },
    { point: shape[0] },
  ])
    expect(observedMotion(line, a, { ...b, ...override }, view, size)).toBeUndefined();
});

test("display positions match the independent simulator across every pilot stop and both directions", () => {
  const pilot = indexNetwork({ routes, stops, demo: true });
  let worst = 0;
  let checks = 0;
  for (const unit of simulate(pilot, routes.length)) {
    const { segments, cycle, line } = unit.schedule;
    for (const segment of segments) {
      const tick = Math.round((cycle + segment.end - unit.offset) * 1000) - 2000;
      const observation = sample(unit, tick);
      const distance =
        segment.from === segment.to
          ? segment.from
          : segment.to -
            (segment.direction *
              ((cycle + segment.end - unit.offset) * 1000 - tick) *
              line.route.speed) /
              3600;
      const original = {
        ...fix(distance, segment.direction, line),
        recordedAt: tick,
        speed: observation.speedKmph,
        departAt: unit.departAt(tick),
      };
      for (const advance of [1000, 3999, 7000, 10_000, 15_000]) {
        const projected = demoAt(line, original, tick + advance);
        const actual = sample(unit, tick + advance);
        worst = Math.max(worst, metres(projected.point, [actual.longitude, actual.latitude]));
        checks++;
      }
    }
  }
  expect(checks).toBeGreaterThan(3000);
  expect(worst).toBeLessThan(0.01);
});
