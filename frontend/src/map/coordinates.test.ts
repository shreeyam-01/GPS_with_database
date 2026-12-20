import { expect, test } from "bun:test";
import type { Point } from "@aayo/transit";
import { decode, encode, type Streets, type Valley, valleyPaths } from "./coordinates";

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

test("both packed map layers reproduce every vertex and label within the transfer budgets", async () => {
  const base: Valley<Point[]> = await Bun.file(
    new URL("../../public/valley.json", import.meta.url),
  ).json();
  const detail: Streets<Point[]> = await Bun.file(
    new URL("../../public/streets.json", import.meta.url),
  ).json();
  const valley = JSON.stringify(valleyPaths(base, encode));
  const streets = JSON.stringify({ ...detail, roads: encode(detail.roads) });
  const read: Streets<number[]> = JSON.parse(streets);
  // Compare at JSON precision: stringify normalizes a road label's -0° to 0°.
  expect(valleyPaths(JSON.parse(valley), decode)).toEqual(JSON.parse(JSON.stringify(base)));
  expect({ ...read, roads: decode(read.roads) }).toEqual(JSON.parse(JSON.stringify(detail)));
  expect(Bun.gzipSync(valley, { level: 4 }).length).toBeLessThan(360_000);
  expect(Bun.gzipSync(streets, { level: 4 }).length).toBeLessThan(400_000);
});
