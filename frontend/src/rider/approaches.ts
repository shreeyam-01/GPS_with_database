import {
  type Arrival,
  type Board,
  type DirectRoute,
  type Journey,
  rideMs,
  type Stop,
  TRANSFER_SECONDS,
} from "@aayo/transit";

/** Keep the boarding and alighting stops with each marker, including rides
 * on a different direct line from the planner's first choice. */
export function approaches(journey: Journey, direct: DirectRoute[], board: Board) {
  const rides = new Map<string, { entry: Arrival; to: Stop }>();
  function add(entry: Arrival, to: Stop) {
    if (!entry.afterTurn && !rides.has(entry.vehicle.id))
      rides.set(entry.vehicle.id, { entry, to });
  }
  if (journey.legs.length === 1) {
    for (const route of direct) {
      for (const ride of route.rides) add(ride.entry, route.to);
    }
  } else {
    let ready = 0;
    const transfer = TRANSFER_SECONDS * 1000;
    for (const [i, leg] of journey.legs.entries()) {
      const next = journey.legs[i + 1]?.departure;
      const start = leg.line.stops.indexOf(leg.from);
      const end = leg.line.stops.indexOf(leg.to);
      for (const entry of board.get(leg.from.id) ?? []) {
        if (
          entry.line !== leg.line ||
          entry.direction !== leg.direction ||
          entry.afterTurn ||
          entry.at < ready
        )
          continue;
        // A different vehicle must also reach the next change in time.
        // Use its own speed: the first bus to depart can arrive later.
        if (
          next != null &&
          entry.at + rideMs(leg.line, start, end, entry.vehicle) + transfer > next
        )
          continue;
        add(entry, leg.to);
      }
      // Without an arrival estimate we cannot promise a connection. Never
      // show an earlier run of a vehicle scheduled to return after a turn.
      if (leg.departure === null) break;
      ready = leg.departure + Math.round(leg.rideSeconds * 1000) + transfer;
    }
  }
  return rides;
}
