import { type Board, DWELL_SECONDS, TRANSFER_SECONDS, travelMs } from "./arrivals";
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

function search(index: TransitIndex, board: Board | null, from: string, to: string, now: number) {
  const origin: Journey = { legs: [], fare: 0, rideSeconds: 0, arrival: board ? now : null };
  let frontier = new Map([[from, origin]]);
  const best = new Map([[from, now]]);
  const options: Journey[] = [];
  while (frontier.size > 0) {
    const next = new Map<string, Journey>();
    for (const [id, trip] of frontier) {
      if (id === to) continue;
      const transfer = trip.legs.length ? TRANSFER_SECONDS : 0;
      const ready = (trip.arrival ?? now + trip.rideSeconds * 1000) + transfer * 1000;
      // A later, faster vehicle can reach a connection before the first departure.
      const candidates = board
        ? (board.get(id) ?? [])
        : (index.serving.get(id) ?? []).flatMap((line) =>
            ([1, -1] as const).map((direction) => ({
              line,
              direction,
              at: ready,
              vehicle: undefined,
            })),
          );
      for (const { line, direction, at: departure, vehicle } of candidates) {
        if (departure < ready) continue;
        const start = line.route.stops.indexOf(id);
        let arrival = departure;
        for (let i = start + direction; i >= 0 && i < line.stops.length; i += direction) {
          const target = line.stops[i];
          const stops = Math.abs(i - start);
          const distance = Math.abs(line.offsets[i] - line.offsets[i - direction]);
          if (stops > 1) arrival += DWELL_SECONDS * 1000;
          arrival += travelMs(line, distance, vehicle);
          if (arrival >= (best.get(target.id) ?? Number.POSITIVE_INFINITY)) continue;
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
