import { destination, type Line, type TransitIndex } from "./geometry";
import { type Direction, FRESH_MS, type Stop, type TrackedVehicle } from "./types";

export const DWELL_SECONDS = 12;
export const TURN_SECONDS = 45;
export const TRANSFER_SECONDS = 240;
export const BOARDING_RADIUS = 30;

export type Arrival = {
  vehicle: TrackedVehicle;
  stop: Stop;
  destination: Stop;
  direction: Direction;
  line: Line;
  /** Arrival on a vehicle timeline; boarding deadline on a departure board. */
  at: number;
  remaining: number;
};

/** Use the same speed estimate for a vehicle's timeline and every leg aboard it. */
export function travelMs(line: Line, metres: number, vehicle?: TrackedVehicle) {
  const nominal = line.route.speed;
  const speed =
    !vehicle || vehicle.speed < 3
      ? nominal
      : 0.75 * nominal + 0.25 * Math.min(2 * nominal, vehicle.speed);
  return Math.round((metres * 3600) / speed);
}

type Forecast = Arrival & { departAt: number };

/** Advance from the recorded fix, including dwell even at stops that have since expired. */
function forecast(line: Line, vehicle: TrackedVehicle, now: number): Forecast[] {
  if (vehicle.offRoute || now - vehicle.recordedAt > FRESH_MS) return [];
  const direction = vehicle.direction;
  const to = destination(line, direction);
  const result: Forecast[] = [];
  const scheduled = vehicle.simulated ? vehicle.departAt : undefined;
  const movingDemo = vehicle.simulated && vehicle.speed > 0;
  let distance = vehicle.distance;
  let time = vehicle.recordedAt;
  for (
    let i = direction === 1 ? 0 : line.stops.length - 1;
    i >= 0 && i < line.stops.length;
    i += direction
  ) {
    const remaining = (line.offsets[i] - vehicle.distance) * direction;
    // A moving simulator has already closed its doors as soon as it passes a stop.
    if (remaining < -BOARDING_RADIUS) continue;
    if (movingDemo && remaining <= 0 && line.stops[i] !== to) continue;
    const here = !result.length && !movingDemo && Math.abs(remaining) <= BOARDING_RADIUS;
    const at = here ? time : time + travelMs(line, Math.abs(line.offsets[i] - distance), vehicle);
    const departAt = here && scheduled !== undefined ? scheduled : at + DWELL_SECONDS * 1000;
    result.push({
      vehicle,
      stop: line.stops[i],
      destination: to,
      direction,
      line,
      at,
      departAt,
      remaining: Math.max(0, remaining),
    });
    time = departAt;
    distance = line.offsets[i];
  }
  return result;
}

export function upcoming(line: Line, vehicle: TrackedVehicle, now: number) {
  return forecast(line, vehicle, now).filter((a) => a.departAt >= now);
}

/** Index once per snapshot so the planner and boards see the same departures. */
export function departures(index: TransitIndex, vehicles: TrackedVehicle[], now: number) {
  const board = new Map<string, Arrival[]>();
  for (const vehicle of vehicles) {
    const line = index.lines.get(vehicle.routeId);
    if (!line) continue;
    for (const arrival of forecast(line, vehicle, now)) {
      const terminal = arrival.stop === arrival.destination;
      if (terminal && !(index.demo && vehicle.simulated)) continue;
      const at = terminal ? arrival.at + TURN_SECONDS * 1000 : arrival.departAt;
      if (at < now) continue;
      const list = board.get(arrival.stop.id) ?? [];
      const direction = terminal ? (arrival.direction === 1 ? -1 : 1) : arrival.direction;
      list.push({
        vehicle,
        line,
        stop: arrival.stop,
        remaining: arrival.remaining,
        at,
        direction,
        destination: destination(line, direction),
      });
      board.set(arrival.stop.id, list);
    }
  }
  for (const list of board.values()) {
    list.sort((a, b) => a.at - b.at || a.vehicle.id.localeCompare(b.vehicle.id));
  }
  return board;
}

export type Board = ReturnType<typeof departures>;
