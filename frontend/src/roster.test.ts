import { expect, test } from "bun:test";
import { readRoster } from "@aayo/transit";

test("show only public vehicle labels from the currently selected catalogue", () => {
  const vehicle = { name: "Shuttle", routeId: "B20", gps: false };
  const roster = { networkVersion: "current", vehicles: [vehicle] };
  expect(readRoster({ ...roster, vehicles: [] }, "current").vehicles).toEqual([]);
  expect(readRoster({ ...roster, vehicles: [{ ...vehicle, extra: 1 }] }, "current")).toEqual(
    roster,
  );
  expect(() => readRoster(roster, "previous")).toThrow();
  for (const vehicles of [
    null,
    {},
    [null],
    [{}],
    [{ ...vehicle, gps: "false" }],
    [{ ...vehicle, name: 5 }],
    [{ ...vehicle, routeId: null }],
  ])
    expect(() => readRoster({ ...roster, vehicles }, "current")).toThrow();
});
