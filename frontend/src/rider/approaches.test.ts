import { expect, test } from "bun:test";
import {
  along,
  departures,
  indexNetwork,
  type Line,
  plan,
  TRANSFER_SECONDS,
  type TrackedVehicle,
} from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { approaches } from "./approaches";

const now = Date.UTC(2026, 0, 1);
const index = indexNetwork({
  stops,
  routes: routes.filter((r) => r.id === "B1" || r.id === "B4"),
  demo: true,
});

function before(line: Line, id: string, stop: string): TrackedVehicle {
  const distance = line.offsets[line.route.stops.indexOf(stop)] - 100;
  return {
    id,
    name: id,
    routeId: line.route.id,
    distance,
    direction: 1,
    speed: line.route.speed,
    recordedAt: now,
    offRoute: false,
    ...along(line, distance),
  };
}

test("a connecting marker needs the full transfer allowance on this run", () => {
  const bus = index.lines.get("B1");
  const airport = index.lines.get("B4");
  if (!bus || !airport) throw new Error("Missing pilot lines");
  const from = "new-baneshwor";
  const change = "tinkune";
  const to = "tribhuvan-airport";
  const board = departures(
    index,
    [before(bus, "first", from), before(airport, "connection", change)],
    now,
  );
  const arrival = plan(index, board, from, change, now)[0].arrival;
  const entry = board.get(change)?.find((a) => a.line === airport);
  if (!entry || !arrival) throw new Error("Missing departure or arrival");
  entry.at = arrival + TRANSFER_SECONDS * 1000;
  const [trip] = plan(index, board, from, to, now);
  expect(trip.legs[1].departure).toBe(entry.at);
  const markers = approaches(trip, [], board);
  expect(markers.get("first")?.to.id).toBe(change);
  expect(markers.get("connection")?.to.id).toBe(to);
  expect(markers.get("connection")?.entry).toBe(entry);

  entry.at--;
  entry.repeatMs = 3600000;
  const [later] = plan(index, board, from, to, now);
  expect(later.legs[1].departure).toBe(entry.at + entry.repeatMs);
  expect([...approaches(later, [], board).keys()]).toEqual(["first"]);
  entry.at++;
  entry.afterTurn = true;
  expect([...approaches(trip, [], board).keys()]).toEqual(["first"]);

  // A known second vehicle is of no use until we know when the rider can change.
  delete entry.afterTurn;
  board.delete(from);
  const [untimed] = plan(index, board, from, to, now);
  expect(untimed.arrival).toBeNull();
  expect(approaches(untimed, [], board).size).toBe(0);
});
