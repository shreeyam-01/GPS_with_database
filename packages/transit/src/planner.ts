import {
  type Arrival,
  type Board,
  betweenStopsMs,
  nextDeparture,
  TRANSFER_SECONDS,
} from "./arrivals";
import type { Line, TransitIndex } from "./geometry";
import type { Direction, Stop } from "./types";

export type Leg = {
  line: Line;
  direction: Direction;
  from: Stop;
  to: Stop;
  stops: number;
  rideSeconds: number;
  departure: number | null;
  vehicleId: string | null;
};

export type Journey = {
  legs: Leg[];
  fare: number;
  rideSeconds: number;
  arrival: number | null;
};

/**
 * Earliest-arrival search over ordered stop lists. One round per boarding:
 * riders can stay aboard through intermediate stops, or transfer at the same stop.
 * If the feed cannot cover the full trip, return an explicitly untimed alternative.
 */
export function plan(index: TransitIndex, board: Board, from: string, to: string, now: number) {
  if (from === to || !index.stops.has(from) || !index.stops.has(to)) return [];
  const live = search(index, board, from, to, now);
  return live.length ? live : search(index, null, from, to, now);
}

function connections(entries: Arrival[], ready: number) {
  type Candidate = Pick<Arrival, "line" | "direction" | "vehicle" | "at">;
  const choices: Candidate[] = [];
  const forward = new Map<Line, Candidate>();
  const reverse = new Map<Line, Candidate>();
  for (const entry of entries) {
    const at = nextDeparture(entry, ready);
    if (at === undefined) continue;
    // Scheduled units on a line have identical running times. Evaluate the
    // earliest feasible one per direction; GPS vehicles can overtake each other.
    if (!entry.repeatMs) {
      choices.push(entry);
      continue;
    }
    const { line, direction, vehicle } = entry;
    const trips = direction === 1 ? forward : reverse;
    const best = trips.get(line);
    if (!best) {
      const first = { line, direction, vehicle, at };
      trips.set(line, first);
      choices.push(first);
    } else if (at < best.at) {
      best.at = at;
      best.vehicle = vehicle;
    }
  }
  return choices;
}

function search(index: TransitIndex, board: Board | null, from: string, to: string, now: number) {
  const origin: Journey = { legs: [], fare: 0, rideSeconds: 0, arrival: board ? now : null };
  let frontier = new Map([[from, origin]]);
  const best = new Map([[from, now]]);
  const options: Journey[] = [];
  let earliest = Infinity;
  while (frontier.size > 0) {
    const next = new Map<string, Journey>();
    for (const [id, trip] of frontier) {
      if (id === to) continue;
      const transfer = trip.legs.length ? TRANSFER_SECONDS : 0;
      const ready = (trip.arrival ?? now + trip.rideSeconds * 1000) + transfer * 1000;
      // Every subsequent ride takes time. Once we have a complete trip,
      // only earlier arrivals can add another option in this or a later round.
      if (ready >= earliest) continue;
      const candidates = board
        ? connections(board.get(id) ?? [], ready)
        : (index.serving.get(id) ?? []).flatMap((line) =>
            ([1, -1] as const).map((direction) => ({
              line,
              direction,
              at: ready,
              vehicle: undefined,
            })),
          );
      for (const { line, direction, vehicle, at: departure } of candidates) {
        if (departure >= earliest) continue;
        const start = line.route.stops.indexOf(id);
        let arrival = departure;
        for (let i = start + direction; i >= 0 && i < line.stops.length; i += direction) {
          const target = line.stops[i];
          const stops = Math.abs(i - start);
          arrival += betweenStopsMs(line, i - direction, i, stops > 1, vehicle);
          if (arrival >= earliest) break;
          if (arrival >= (best.get(target.id) ?? Number.POSITIVE_INFINITY)) continue;
          if (target.id === to) earliest = arrival;
          const rideSeconds = (arrival - departure) / 1000;
          best.set(target.id, arrival);
          const leg: Leg = {
            line,
            direction,
            from: line.stops[start],
            to: target,
            stops,
            rideSeconds,
            departure: vehicle ? departure : null,
            vehicleId: vehicle?.id ?? null,
          };
          next.set(target.id, {
            legs: [...trip.legs, leg],
            fare: trip.fare + line.route.fare,
            rideSeconds: trip.rideSeconds + transfer + rideSeconds,
            arrival: vehicle ? arrival : null,
          });
        }
      }
    }
    const improved = next.get(to);
    if (improved) options.push(improved);
    frontier = next;
  }
  return options.reverse();
}
