import { expect, test } from "bun:test";
import type { Point } from "@aayo/transit";
import { interpolate, metres } from "@aayo/transit/geometry";
import { routes } from "@aayo/transit/network";
import { mapFiles } from "../../map-assets";
import { decode, encode, type Streets, type Valley, valleyPaths } from "./coordinates";
import { splitRoads, type Tile, visibleArea } from "./tiles";
import { fit, world } from "./viewport";

test("coordinate differences preserve separate paths, negative steps and closed polygons", () => {
  const paths: Point[][] = [
    [
      [85.3, 27.7],
      [85.301, 27.698],
    ],
    [
      [85.301, 27.698],
      [85.30099, 27.69802],
      [85.30101, 27.69803],
      [85.301, 27.698],
    ],
  ];
  const packed = encode(paths);
  expect(packed).toEqual([
    [8530000, 2770000, 100, -200],
    [0, 0, -1, 2, 2, 1, -1, -3],
  ]);
  expect(decode(packed)).toEqual(paths);
  expect(() => encode([[[85.300001, 27.7]]])).toThrow("lost precision");
});

test("a road starting outside the view stays whole and visible across a tile boundary", () => {
  const crossing: Point[] = [
    [85.26, 27.7],
    [85.39, 27.7],
  ];
  const other: Point[] = [
    [85.39, 27.7],
    [85.4, 27.7],
  ];
  const tiles = splitRoads([crossing, other]);
  expect(tiles).toHaveLength(2);
  const size = { width: 390, height: 400 };
  const visible = visibleArea(fit([[85.325, 27.7]], size, 1), size);
  expect(tiles.filter(visible).flatMap((tile) => tile.paths)).toEqual([crossing]);
});

test("both branches beyond Banepa stay on the main roads drawn in the overview", async () => {
  const { roads }: Valley<Point[]> = await Bun.file(
    new URL("../../public/valley.json", import.meta.url),
  ).json();
  const trunk = routes.find((r) => r.id === "B12");
  if (!trunk) throw new Error("Missing Banepa service");
  // Sample between vertices too: a shortcut across a bend could have both ends on the road.
  function* samples(path: Point[]) {
    yield path[0];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const steps = Math.ceil(metres(a, b) / 10);
      for (let j = 1; j <= steps; j++) yield interpolate(a, b, j / steps);
    }
  }
  const streets = [...roads.major, ...roads.primary]
    .filter((path) => path.some(([x]) => x > 85.51))
    .flatMap((path) => [...samples(path)]);
  for (const code of ["B20", "B21"]) {
    const branch = routes.find((r) => r.id === code)?.shape.slice(trunk.shape.length - 1);
    if (!branch?.length) throw new Error(`Missing branch on ${code}`);
    for (const p of samples(branch)) {
      expect(streets.some((s) => metres(p, s) < 15)).toBe(true);
    }
  }
});

test("the compiled indexes and tiles retain every path and label within the transfer budgets", async () => {
  const base: Valley<Point[]> = await Bun.file(
    new URL("../../public/valley.json", import.meta.url),
  ).json();
  const detail: Streets<Point[]> = await Bun.file(
    new URL("../../public/streets.json", import.meta.url),
  ).json();
  const { files, valley, streets } = mapFiles(base, detail);
  const read = (url: string) => {
    const body = files.get(url.slice(1));
    if (!body) throw new Error(`Missing ${url}`);
    expect(url).toEndWith(`-${Bun.SHA256.hash(body, "hex").slice(0, 16)}.json`);
    return JSON.parse(body);
  };
  const { tiles: local, ...overview } = read(valley);
  const { tiles: minor, labels } = read(streets);
  // Compare at JSON precision: stringify normalizes a road label's -0° to 0°.
  const expected = JSON.parse(JSON.stringify(base));
  expected.roads.local = [];
  expect(valleyPaths<number[], Point[]>(overview, decode)).toEqual(expected);
  expect(labels).toEqual(JSON.parse(JSON.stringify(detail.labels)));

  const paths = (roads: Point[][]) => roads.map((road) => JSON.stringify(road)).sort();
  function checkTiles(tiles: Tile[], roads: Point[][]) {
    const decoded = tiles.flatMap((tile) => {
      const lines = decode(read(tile.url));
      const contains = (point: Point) => {
        const { x, y } = world(point);
        return x >= tile.left && x <= tile.right && y >= tile.top && y <= tile.bottom;
      };
      expect(lines.every((line) => line.every(contains))).toBe(true);
      return lines;
    });
    // Tiles may be visited in any order. Preserve duplicates and line direction.
    expect(paths(decoded)).toEqual(paths(roads));
  }
  checkTiles(local, base.roads.local);
  checkTiles(minor, detail.roads);
  const bytes = (body: string) =>
    body.length > 1024 ? Bun.gzipSync(body, { level: 4 }).length : body.length;
  const initial = files.get(valley.slice(1));
  if (!initial) throw new Error("Missing overview");
  expect(bytes(initial)).toBeLessThan(110_000);
  expect([...files.values()].reduce((total, body) => total + bytes(body), 0)).toBeLessThan(750_000);
});
