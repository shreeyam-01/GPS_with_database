import { type Board, DWELL_SECONDS, TRANSFER_SECONDS } from "./arrivals";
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
      for (const line of index.serving.get(id) ?? []) {
        const start = line.route.stops.indexOf(id);
        for (const direction of [1, -1] as const) {
          const first = board
            ?.get(id)
            ?.find(
              (a) =>
                a.line === line &&
                a.direction === direction &&
                a.at >= ready - (transfer ? 0 : DWELL_SECONDS * 1000),
            );
          if (board && !first) continue;
          const departure = Math.max(ready, first?.at ?? ready);
          for (let i = start + direction; i >= 0 && i < line.stops.length; i += direction) {
            const target = line.stops[i];
            const stops = Math.abs(i - start);
            const distance = Math.abs(line.offsets[i] - line.offsets[start]);
            const rideSeconds = Math.ceil(
              (distance * 3.6) / line.route.speed + (stops - 1) * DWELL_SECONDS,
            );
            const arrival = departure + rideSeconds * 1000;
            if (arrival >= (best.get(target.id) ?? Number.POSITIVE_INFINITY)) continue;
            best.set(target.id, arrival);
            const leg: Leg = {
              line,
              direction,
              from: line.stops[start],
              to: target,
              stops,
              rideSeconds,
              departure: first ? departure : null,
              vehicleId: first?.vehicle.id ?? null,
            };
            next.set(target.id, {
              legs: [...trip.legs, leg],
              fare: trip.fare + line.route.fare,
              rideSeconds: trip.rideSeconds + transfer + rideSeconds,
              arrival: first ? arrival : null,
            });
          }
        }
      }
    }
    const improved = next.get(to);
    if (improved) options.push(improved);
    frontier = next;
  }
  return options.reverse();
}
