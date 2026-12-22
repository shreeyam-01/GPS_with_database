import {
  type Arrival,
  type Board,
  type DirectRoute,
  type Journey,
  type Leg,
  type Line,
  plan,
  rideMs,
  type Stop,
  TRANSFER_SECONDS,
  type TransitIndex,
} from "@aayo/transit";
import type { Selection } from "./navigation";

export type Rides = Map<string, { entry: Arrival; to: Stop }>;

function add(rides: Rides, entry: Arrival, to: Stop) {
  if (!entry.afterTurn && !rides.has(entry.vehicle.id)) rides.set(entry.vehicle.id, { entry, to });
}

// The journey map and the vehicle list must allow the same four minutes
// on both sides of a change. A later, faster vehicle can still qualify.
function addLeg(
  rides: Rides,
  board: Board,
  { line, direction, from, to }: Pick<Leg, "line" | "direction" | "from" | "to">,
  previous?: Leg,
  next?: Leg,
) {
  const transfer = TRANSFER_SECONDS * 1000;
  if (previous?.departure === null || next?.departure === null) return;
  const ready = previous
    ? previous.departure + Math.round(previous.rideSeconds * 1000) + transfer
    : 0;
  const start = line.stops.indexOf(from);
  const end = line.stops.indexOf(to);
  for (const entry of board.get(from.id) ?? []) {
    if (entry.line !== line || entry.direction !== direction || entry.at < ready || entry.afterTurn)
      continue;
    if (next && entry.at + rideMs(line, start, end, entry.vehicle) + transfer > next.departure)
      continue;
    add(rides, entry, to);
  }
}

/** The direct alternatives end at the first change for an untimed transfer.
 * A departure there cannot confirm any of the onward connections. */
export function approaches(journey: Journey, firstLegRoutes: DirectRoute[], board: Board) {
  const rides: Rides = new Map();
  if (journey.legs.length === 1 || journey.arrival === null) {
    for (const route of firstLegRoutes) {
      for (const ride of route.rides) add(rides, ride.entry, route.to);
    }
  } else {
    const { legs } = journey;
    for (const [i, leg] of legs.entries()) {
      addLeg(rides, board, leg, legs[i - 1], legs[i + 1]);
    }
  }
  return rides;
}

/** Current runs that can replace the selected ride. Keep the two stops
 * fixed even if a GPS update changes the planner's preferred itinerary. */
export function lineRides(
  index: TransitIndex,
  board: Board,
  now: number,
  line: Line,
  selection: Selection,
) {
  const { from, to, boarding, alight, reverse, direct, option } = selection;
  if (!from || !to || from === to || !boarding || !alight || selection.line !== line.route.id)
    return;
  const start = line.route.stops.indexOf(boarding);
  const end = line.route.stops.indexOf(alight);
  const backwards = end < start;
  if (start < 0 || end < 0 || start === end || reverse !== backwards) return;
  const rides: Rides = new Map();
  const segment = {
    line,
    direction: reverse ? -1 : 1,
    from: line.stops[start],
    to: line.stops[end],
  } as const;
  if (from === boarding && to === alight) {
    addLeg(rides, board, segment);
    return rides;
  }
  if (direct) return;
  const trip = plan(index, board, from, to, now)[option ?? 0];
  if (!trip) return;
  const i = trip.legs.findIndex((leg) => leg.from === segment.from && leg.to === segment.to);
  if (i < 0) return;
  if (trip.arrival === null) {
    // Any line to the first change is useful. Onward rides need a new search.
    if (i === 0) addLeg(rides, board, segment);
  } else if (trip.legs[i].line === line) {
    addLeg(rides, board, segment, trip.legs[i - 1], trip.legs[i + 1]);
  }
  return rides;
}
