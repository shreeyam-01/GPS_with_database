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
  expect(routes[0].stops.at(-1)).toBe("bhaktapur");
  expect(routes[0].shape[0]).toEqual([85.31622, 27.70615]);
  expect(routes[0].shape.at(-1)).toEqual([85.42845, 27.67037]);
  const east = ["maitighar", "new-baneshwor", "koteshwor", "bhaktapur"];
  expect(routes[0].stops.filter((id) => east.includes(id))).toEqual(east);
  expect(byId.get("ratna-park")?.name).toBe("Ratna Park");
  expect(routes.filter((r) => r.stops.includes("ratna-park")).length).toBeGreaterThanOrEqual(5);
});

test("Greater Kathmandu corridors connect to existing transfer stops", () => {
  const core = "B1 B2 B3 B4 B5 B6 M1 M2 M3 M4 T1 T2 S1 S2".split(" ");
  const original = routes.filter((r) => core.includes(r.id));
  expect(original).toHaveLength(core.length);
  const hubs = new Set(original.flatMap((r) => r.stops));
  for (const [code, hub, destination] of [
    ["B7", "kalanki", "thankot"],
    ["B8", "chabahil", "sankhu"],
    ["B9", "koteshwor", "sanga"],
    ["B10", "lagankhel", "godawari"],
    ["B11", "lagankhel", "chapagaun"],
    ["S3", "lagankhel", "lubhu"],
    ["S4", "jadibuti", "bode"],
    ["S5", "suryabinayak", "changu-narayan"],
    ["M5", "gongabu", "tokha"],
    ["M6", "chabahil", "kapan"],
    ["B12", "new-baneshwor", "banepa"],
    ["B13", "jorpati", "sundarijal"],
    ["B14", "balkhu", "pharping"],
    ["B15", "new-baneshwor", "tribhuvan-airport"],
    ["B16", "maharajgunj", "shivapuri"],
    ["B17", "satdobato", "lele"],
    ["B18", "ratna-park", "godawari"],
    ["B19", "kalanki", "pipalmod"],
    ["S6", "suryabinayak", "nagarkot"],
    ["S7", "ekantakuna", "chhampi"],
    ["S8", "balaju", "tinpiple"],
    ["S9", "jorpati", "pangrebas"],
    ["S10", "kirtipur", "bhatkepati"],
    ["M7", "gongabu", "kavresthali"],
    ["M8", "kalanki", "matatirtha"],
    ["M9", "balaju", "phutung"],
    ["B20", "new-baneshwor", "panauti"],
    ["B21", "new-baneshwor", "dhulikhel"],
  ]) {
    const line = routes.find((r) => r.id === code);
    expect(hubs.has(hub)).toBe(true);
    expect(line?.stops).toContain(hub);
    expect(line?.stops).toContain(destination);
  }
});

test("the two Kavre buses follow B12 to Tindobato and branch at Chardobato", () => {
  const local = routes.find((route) => route.id === "B12");
  if (!local) throw new Error("Missing Banepa service");
  expect(local.stops.at(-1)).toBe("banepa");
  for (const [id, branch] of [
    [
      "B20",
      "godam-chowk kavre-it-park sos-kavre khadpu chaukot naikintar dhalmale subbagaun bansghari-panauti thadobato panauti",
    ],
    ["B21", "budol 28-kilo bansghari-dhulikhel bp-junction dhulikhel"],
  ]) {
    const route = routes.find((r) => r.id === id);
    if (!route) throw new Error(`Missing ${id}`);
    expect(route.stops.slice(0, local.stops.length)).toEqual(local.stops);
    expect(route.shape.slice(0, local.shape.length)).toEqual(local.shape);
    const onward = route.stops.slice(local.stops.length);
    expect(onward).toEqual(["banepa-chardobato", ...branch.split(" ")]);
    for (const stop of onward) expect(byId.get(stop)?.nearbyNode).toBeGreaterThan(0);
  }
  expect(byId.get("panauti")?.nearbyNode).toBe(558555620);
  expect(byId.get("dhulikhel")?.nearbyNode).toBe(296340520);
});

test("the pilot reaches mapped stops around the Valley and preserves distinct local names", () => {
  for (const [id, lon, lat] of [
    ["shivapuri", 85.37042, 27.79106],
    ["pangrebas", 85.52554, 27.76379],
    ["nagarkot", 85.51911, 27.71844],
    ["banepa", 85.51865, 27.63124],
    ["panauti", 85.51339, 27.58715],
    ["dhulikhel", 85.55402, 27.61845],
    ["lele", 85.34084, 27.56835],
    ["pharping", 85.26471, 27.61305],
    ["pipalmod", 85.1978, 27.71663],
    ["tinpiple", 85.27785, 27.77775],
  ] as const) {
    const area = byId.get(id);
    if (!area) throw new Error(`Missing ${id}`);
    expect(area.nearbyNode).toBeGreaterThan(0);
    expect(area.point[0]).toBeCloseTo(lon, 3);
    expect(area.point[1]).toBeCloseTo(lat, 3);
  }
  expect(byId.get("bansbari")?.name).toBe("Bansbari");
  expect(byId.get("bansbari-bhaktapur")?.nameNe).toContain("भक्तपुर");
  expect(byId.get("sorhakhutte-lalitpur")?.name).toContain("Lalitpur");
  expect(byId.get("taudaha")?.nearbyNode).toBeUndefined();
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
      expect(x > 85.17 && x < 85.57 && y > 27.54 && y < 27.83).toBe(true);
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
