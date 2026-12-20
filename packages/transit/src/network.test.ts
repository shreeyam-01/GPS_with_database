import { expect, test } from "bun:test";
import { routes, stops } from "./network";
import type { Point } from "./types";

const byId = new Map(stops.map((stop) => [stop.id, stop]));

test("bilingual stops and line identities", () => {
  expect(byId.size).toBe(stops.length);
  expect(new Set(stops.map((s) => s.point.join())).size).toBe(stops.length);
  for (const { id, name, nameNe } of stops) {
    expect(id).toMatch(/^[a-z0-9-]+$/);
    expect(name).toMatch(/[a-z]/i);
    expect(nameNe).toMatch(/[\u0900-\u097f]/);
  }
  expect(new Set(routes.map((r) => r.id)).size).toBe(routes.length);
  expect(new Set(routes.map((r) => r.mode))).toEqual(new Set(["bus", "micro", "tempo", "minibus"]));
  expect(routes[0]).toMatchObject({ id: "B1", color: "#1463e8" });
  expect(routes[0].stops[0]).toBe("ratna-park");
  const east = ["maitighar", "new-baneshwor", "koteshwor", "bhaktapur"];
  expect(routes[0].stops.filter((id) => east.includes(id))).toEqual(east);
  expect(byId.get("ratna-park")?.name).toBe("Ratna Park");
  expect(routes.filter((r) => r.stops.includes("ratna-park")).length).toBeGreaterThanOrEqual(5);
});

test("all stops reachable from Ratna Park using shared stops in either direction", () => {
  const seen = new Set(["ratna-park"]);
  for (const id of seen) {
    for (const route of routes) {
      if (route.stops.includes(id)) {
        for (const stop of route.stops) seen.add(stop);
      }
    }
  }
  expect(seen).toEqual(new Set(byId.keys()));
});

// Segment intersection, including contacts and collinear overlaps.
function side([x, y]: Point, [u, v]: Point, [p, q]: Point) {
  return Math.sign((u - x) * (q - y) - (v - y) * (p - x));
}

function intersects(a: Point, b: Point, c: Point, d: Point) {
  for (const i of [0, 1] as const) {
    if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i]))
      return false;
  }
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

for (const route of routes) {
  test(`${route.code}: simple path through every listed stop in order`, () => {
    const { stops: ids, shape } = route;
    expect(route.code).toBe(route.id);
    expect(route.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(route.fare).toBeGreaterThan(0);
    expect(route.speed).toBeGreaterThanOrEqual(14);
    expect(route.speed).toBeLessThanOrEqual(23);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(shape.map((p) => p.join())).size).toBe(shape.length);
    expect(shape[0]).toEqual(byId.get(ids[0])?.point as Point);
    expect(shape.at(-1)).toEqual(byId.get(ids[ids.length - 1])?.point);
    let next = 0;
    shape.forEach(([x, y], i) => {
      expect(x > 85.23 && x < 85.46 && y > 27.615 && y < 27.79).toBe(true);
      // A large jump can indicate that intermediate road geometry was dropped.
      if (i > 0) {
        const [u, v] = shape[i - 1];
        expect(Math.hypot((x - u) * 98600, (y - v) * 110900)).toBeLessThan(1200);
      }
      const point = byId.get(ids[next])?.point;
      if (point && x === point[0] && y === point[1]) next++;
      for (let j = 1; j < i - 1; j++) {
        if (intersects(shape[j - 1], shape[j], shape[i - 1], shape[i])) {
          throw new Error(`Segments ending at ${j} and ${i} intersect`);
        }
      }
    });
    expect(next).toBe(ids.length);
  });
}
