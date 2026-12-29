import { expect, test } from "bun:test";
import { paths, walks } from "./check";

test("tile boundaries preserve node identity and reject corrupt walks", () => {
  const first = [2, 0, 8_519_999, 2_770_000, 1, 1, 0];
  const second = [2, 1, 8_520_000, 2_770_000, 1, 1, 0];
  const a = "2129,692",
    b = "2130,692";
  expect(walks({ [a]: first, [b]: second })).toEqual({ tiles: 2, nodes: 3, edges: 2 });
  expect(() => walks({ [b]: first })).toThrow("Misplaced");
  expect(() => walks({ [a]: first, [b]: [2, 1, 8_520_001, 2_770_000, 1, 1, 0] })).toThrow(
    "Conflicting",
  );
  expect(() => walks({ [a]: first.slice(0, -1) })).toThrow("Truncated");
  expect(() => walks({ [a]: [2, 0, 8_519_999, 2_770_000, 0, 0, 0] })).toThrow("Self-loop");
});

test("map checks include polygon closure, area, bounds and consecutive duplicates", () => {
  expect(
    paths("water", [
      [
        [85.2, 27.6],
        [85.3, 27.6],
        [85.3, 27.7],
        [85.2, 27.6],
      ],
    ]),
  ).toBe(4);
  expect(() =>
    paths("water", [
      [
        [85.2, 27.6],
        [85.3, 27.6],
        [85.3, 27.7],
        [85.2, 27.7],
      ],
    ]),
  ).toThrow("Open polygon");
  expect(() =>
    paths("parks", [
      [
        [85.2, 27.6],
        [85.3, 27.6],
        [85.4, 27.6],
        [85.2, 27.6],
      ],
    ]),
  ).toThrow("Degenerate");
  expect(() =>
    paths("local", [
      [
        [85.2, 27.6],
        [85.2, 27.6],
      ],
    ]),
  ).toThrow("Duplicate");
  expect(() =>
    paths("rivers", [
      [
        [85.2, 27.6],
        [86, 27.6],
      ],
    ]),
  ).toThrow("outside");
});
