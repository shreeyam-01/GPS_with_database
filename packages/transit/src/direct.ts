import { type Arrival, type Board, betweenStopsMs } from "./arrivals";
import type { Line, TransitIndex } from "./geometry";
import type { Direction, Stop, TrackedVehicle } from "./types";

/** All lines are bidirectional, with one visit per stop in each direction. */
export function directStops(index: TransitIndex, origin: string) {
  const destinations = new Map<string, Line[]>();
  for (const line of index.serving.get(origin) ?? []) {
    for (const id of line.route.stops) {
      if (id === origin) continue;
      const lines = destinations.get(id);
      if (lines) lines.push(line);
      else destinations.set(id, [line]);
    }
  }
  return destinations;
}

export type DirectRoute = {
  line: Line;
  from: Stop;
  to: Stop;
  direction: Direction;
  stops: number;
  /** Nominal time aboard, excluding wait, even without a fresh report. */
  rideSeconds: number;
  rides: { entry: Arrival; arrival: number }[];
};

/** Retain every direct route, including slower and untimed options. The same
 * fresh board as the planner supplies vehicles in boarding order. */
export function directRoutes(index: TransitIndex, board: Board, from: string, to: string) {
  if (from === to || !index.stops.has(to)) return [];
  const lines = index.serving.get(from) ?? [];
  const services: DirectRoute[] = [];
  const departures = new Map<Line, Arrival[]>();
  for (const entry of board.get(from) ?? []) {
    const entries = departures.get(entry.line);
    if (entries) entries.push(entry);
    else departures.set(entry.line, [entry]);
  }
  for (const line of lines) {
    const end = line.route.stops.indexOf(to);
    if (end === -1) continue;
    const start = line.route.stops.indexOf(from);
    const direction = end > start ? 1 : -1;
    const stops = Math.abs(end - start);
    const duration = (vehicle?: TrackedVehicle) => {
      let ms = 0;
      for (let i = start; i !== end; i += direction) {
        ms += betweenStopsMs(line, i, i + direction, i !== start, vehicle);
      }
      return ms;
    };
    const nominal = duration();
    const rides: DirectRoute["rides"] = [];
    for (const entry of departures.get(line) ?? []) {
      if (entry.direction !== direction) continue;
      const ms = entry.repeatMs ? nominal : duration(entry.vehicle);
      rides.push({ entry, arrival: entry.at + ms });
    }
    services.push({
      line,
      from: line.stops[start],
      to: line.stops[end],
      direction,
      stops,
      rideSeconds: nominal / 1000,
      rides,
    });
  }
  return services.sort(
    (a, b) =>
      (a.rides[0]?.entry.at ?? Infinity) - (b.rides[0]?.entry.at ?? Infinity) ||
      a.rideSeconds - b.rideSeconds,
  );
}
