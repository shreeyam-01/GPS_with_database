import { expect, test } from "bun:test";
import type { TrackedVehicle } from "@aayo/transit";
import { normalizeQuery, vehicleSearch } from "./search";

function unit(id: string, name: string): TrackedVehicle {
  return {
    id,
    name,
    routeId: "B1",
    point: [85.325, 27.7],
    heading: 0,
    speed: 0,
    direction: 1,
    distance: 0,
    recordedAt: Date.UTC(2026, 0, 1),
    offRoute: false,
  };
}

test("vehicle search ranks the better name or ID match and keeps feed order on ties", () => {
  const contains = unit("local-b12", "Local");
  const prefix = unit("b12-7", "Café");
  const byName = unit("shuttle", "B.१_२");
  const byId = unit("B12", "B12 Express");
  const night = unit("evening", "B१२ Night");
  const search = vehicleSearch([contains, prefix, byName, byId, night]);

  expect(search(normalizeQuery("B १२"))).toEqual([byName, byId, prefix, night, contains]);
  expect(search("b127")).toEqual([prefix]);
  expect(search("b128")).toEqual([]);
  expect(search(normalizeQuery("CAFE\u0301"))[0]).toBe(prefix);
  expect(search("b12")[0]).toBe(byName);
});
