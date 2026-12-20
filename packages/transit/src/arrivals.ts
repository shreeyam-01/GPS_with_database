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
  at: number;
  remaining: number;
};

/** Forecasts are anchored to GPS time; refreshing an unchanged fix must not push ETAs back. */
export function upcoming(line: Line, vehicle: TrackedVehicle, now: number): Arrival[] {
  if (vehicle.offRoute || now - vehicle.recordedAt > FRESH_MS) return [];
  const direction = vehicle.direction;
  const to = destination(line, direction);
  const result: Arrival[] = [];
  const nominal = line.route.speed;
  // Limit the effect of a single speed reading, especially at a traffic light.
  const speed =
    vehicle.speed < 3 ? nominal : 0.75 * nominal + 0.25 * Math.min(2 * nominal, vehicle.speed);
  for (
    let i = direction === 1 ? 0 : line.stops.length - 1;
    i >= 0 && i < line.stops.length;
    i += direction
  ) {
    const remaining = (line.offsets[i] - vehicle.distance) * direction;
    if (remaining < -BOARDING_RADIUS) continue;
    const seconds =
      remaining <= BOARDING_RADIUS ? 0 : (remaining * 3.6) / speed + result.length * DWELL_SECONDS;
    result.push({
      vehicle,
      stop: line.stops[i],
      destination: to,
      direction,
      line,
      at: vehicle.recordedAt + Math.round(seconds * 1000),
      remaining: Math.max(0, remaining),
    });
  }
  return result;
}

/** Index once per snapshot so the planner and boards see the same departures. */
export function departures(index: TransitIndex, vehicles: TrackedVehicle[], now: number) {
  const board = new Map<string, Arrival[]>();
  for (const vehicle of vehicles) {
    const line = index.lines.get(vehicle.routeId);
    if (!line) continue;
    for (const arrival of upcoming(line, vehicle, now)) {
      if (arrival.at < now - DWELL_SECONDS * 1000) continue;
      const list = board.get(arrival.stop.id) ?? [];
      if (arrival.stop === arrival.destination) {
        // The simulator turns every trip around. A real vehicle may terminate service.
        if (!index.demo) continue;
        const direction = arrival.direction === 1 ? -1 : 1;
        list.push({
          ...arrival,
          at: arrival.at + TURN_SECONDS * 1000,
          direction,
          destination: destination(line, direction),
        });
      } else {
        list.push(arrival);
      }
      board.set(arrival.stop.id, list);
    }
  }
  for (const list of board.values()) {
    list.sort((a, b) => a.at - b.at || a.vehicle.id.localeCompare(b.vehicle.id));
  }
  return board;
}

export type Board = ReturnType<typeof departures>;
