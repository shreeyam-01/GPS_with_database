import { destination, type Line, type TransitIndex } from "./geometry";
import { type Direction, FRESH_MS, type Stop, type TrackedVehicle } from "./types";

export const DWELL_SECONDS = 12;
export const TURN_SECONDS = 45;
export const TRANSFER_SECONDS = 240;
export const BOARDING_RADIUS = 30;
const MOVING_RADIUS = 5;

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
  const radius = vehicle.speed >= 3 ? MOVING_RADIUS : BOARDING_RADIUS;
  let distance = vehicle.distance;
  let time = vehicle.recordedAt;
  for (
    let i = direction === 1 ? 0 : line.stops.length - 1;
    i >= 0 && i < line.stops.length;
    i += direction
  ) {
    const remaining = (line.offsets[i] - vehicle.distance) * direction;
    // A moving simulator has already closed its doors as soon as it passes a stop.
    if (remaining < -radius) continue;
    if (movingDemo && remaining <= 0.002 && line.stops[i] !== to) continue;
    const here = !result.length && !movingDemo && Math.abs(remaining) <= radius;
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
  function add(entry: Arrival) {
    if (entry.at < now) return;
    const list = board.get(entry.stop.id);
    if (list) list.push(entry);
    else board.set(entry.stop.id, [entry]);
  }
  for (const vehicle of vehicles) {
    const line = index.lines.get(vehicle.routeId);
    if (!line) continue;
    for (const arrival of forecast(line, vehicle, now)) {
      if (arrival.stop !== arrival.destination) {
        add({ ...arrival, at: arrival.departAt });
        continue;
      }
      // Only simulated vehicles have a guaranteed return. Include every boarding
      // on that trip so a rider one stop beyond the turn sees the same vehicle.
      if (!index.demo || !vehicle.simulated) continue;
      const direction = arrival.direction === 1 ? -1 : 1;
      const end = destination(line, direction);
      let at = arrival.at + TURN_SECONDS * 1000;
      let remaining = arrival.remaining;
      for (
        let i = direction === 1 ? 0 : line.stops.length - 1;
        line.stops[i] !== end;
        i += direction
      ) {
        add({ vehicle, line, stop: line.stops[i], remaining, at, direction, destination: end });
        const span = Math.abs(line.offsets[i + direction] - line.offsets[i]);
        at += travelMs(line, span, vehicle) + DWELL_SECONDS * 1000;
        remaining += span;
      }
    }
  }
  for (const list of board.values()) {
    list.sort((a, b) => a.at - b.at || a.vehicle.id.localeCompare(b.vehicle.id));
  }
  return board;
}

export type Board = ReturnType<typeof departures>;
