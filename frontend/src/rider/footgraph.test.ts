import { expect, test } from "bun:test";
import { metres, type Point } from "@aayo/transit";
import { footpath } from "./footgraph";

const a: Point = [85.3, 27.7],
  b: Point = [85.301, 27.7],
  c: Point = [85.301, 27.701];
const east = [2, 0, 8530000, 2770000, 1, 100, 0];
const north = [2, 1, 8530100, 2770000, 1, 0, 100];

test("a walk uses connected junctions across tiles including access to the street", () => {
  const path = footpath([east, north], a, c);
  expect(path?.metres).toBeCloseTo(metres(a, b) + metres(b, c), 5);
  expect(path?.metres).toBeGreaterThan(metres(a, c));
  expect(path?.path).toContainEqual(b);
  expect(footpath([east, north], c, a)?.metres).toBeCloseTo(path?.metres ?? 0, 5);
  expect(footpath([east], [85.3002, 27.7], [85.3006, 27.7])?.metres).toBeCloseTo(
    metres(a, b) * 0.4,
    5,
  );
  expect(footpath([east], [85.3002, 27.7001], [85.3006, 27.7])?.metres).toBeCloseTo(
    metres(a, b) * 0.4 + metres(b, c) * 0.1,
    5,
  );
});

test("bridges with coincident coordinates stay disconnected; long or missing approaches fall back", () => {
  const flyover = [2, 7, ...north.slice(2)];
  expect(footpath([east, flyover], a, c)).toBeUndefined();
  expect(footpath([east], a, c)).toBeUndefined();
  expect(footpath([], a, c)).toBeUndefined();
  expect(() => footpath([[4, 0, 0]], a, c)).toThrow();
});
