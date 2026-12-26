import { destination, type Line, type TransitIndex } from "./geometry";
import { type Direction, FRESH_MS, type Stop, scheduledUnit, type TrackedVehicle } from "./types";

export const DWELL_SECONDS = 12;
export const TURN_SECONDS = 45;
export const TRANSFER_SECONDS = 240;
export const BOARDING_RADIUS = 30;
/** Tolerance in metres for simulator coordinates and millimetre snapshot rounding. */
export const SIM_STOP_EPSILON = 0.002;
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
  /** Only scheduled simulator units repeat the same trip. */
  repeatMs?: number;
  /** Requires at least one turnaround after the vehicle's last confirmed trip. */
  afterTurn?: true;
};

/** Use the same speed estimate for a vehicle's timeline and every leg aboard it. */
export function travelMs(line: Line, metres: number, vehicle?: TrackedVehicle, section?: number) {
  const nominal = line.route.speed;
  const observed = section === undefined ? undefined : vehicle?.traffic?.[section];
  if (observed !== undefined) {
    const speed = 0.2 * nominal + 0.8 * Math.max(2, Math.min(1.5 * nominal, observed));
    return Math.round((metres * 3600) / speed);
  }
  const speed =
    !vehicle || vehicle.speed < 3
      ? nominal
      : 0.75 * nominal + 0.25 * Math.min(2 * nominal, vehicle.speed);
  return Math.round((metres * 3600) / speed);
}

/** Time until the next stop, including dwell only when staying on board. */
export function betweenStopsMs(
  line: Line,
  from: number,
  to: number,
  staying: boolean,
  vehicle?: TrackedVehicle,
) {
  return (
    travelMs(line, Math.abs(line.offsets[to] - line.offsets[from]), vehicle, Math.min(from, to)) +
    (staying ? DWELL_SECONDS * 1000 : 0)
  );
}

/** Time aboard from departure at the first stop to arrival at the last.
 * Round each segment as the planner does, including only intermediate waits. */
export function rideMs(line: Line, start: number, end: number, vehicle?: TrackedVehicle) {
  const direction = end > start ? 1 : -1;
  let ms = 0;
  for (let i = start; i !== end; i += direction) {
    ms += betweenStopsMs(line, i, i + direction, i !== start, vehicle);
  }
  return ms;
}

type Forecast = Arrival & { departAt: number };

/** Advance from the recorded fix, including dwell even at stops that have since expired. */
function forecast(line: Line, vehicle: TrackedVehicle, now: number): Forecast[] {
  if (vehicle.offRoute || now - vehicle.recordedAt > FRESH_MS) return [];
  const direction = vehicle.direction;
  const to = destination(line, direction);
  const result: Forecast[] = [];
  const scheduled = scheduledUnit(vehicle) ? vehicle.departAt : undefined;
  const movingDemo = scheduledUnit(vehicle) && vehicle.speed > 0;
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
    if (movingDemo && remaining <= SIM_STOP_EPSILON && line.stops[i] !== to) continue;
    const here = !result.length && !movingDemo && Math.abs(remaining) <= radius;
    const at = here
      ? time
      : time +
        travelMs(line, Math.abs(line.offsets[i] - distance), vehicle, direction === 1 ? i - 1 : i);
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

/** One repeating departure represents later connections without expanding a timetable. */
export function nextDeparture(entry: Pick<Arrival, "at" | "repeatMs">, ready: number) {
  const { at, repeatMs } = entry;
  if (at >= ready) return at;
  if (!repeatMs) return;
  return at + Math.ceil((ready - at) / repeatMs) * repeatMs;
}

/** The planner needs all connections. A rider watching a single stop only
 * needs forecasts from its lines, including the scheduled return journey. */
export function departures(
  index: TransitIndex,
  vehicles: TrackedVehicle[],
  now: number,
  stopId?: string,
) {
  const board = new Map<string, Arrival[]>();
  const serving = stopId === undefined ? undefined : new Set(index.serving.get(stopId));
  function add(entry: Arrival) {
    if (stopId !== undefined && entry.stop.id !== stopId) return;
    const at = nextDeparture(entry, now);
    if (at === undefined) return;
    if (at > entry.at) entry.afterTurn = true;
    entry.at = at;
    const list = board.get(entry.stop.id);
    if (list) list.push(entry);
    else board.set(entry.stop.id, [entry]);
  }
  for (const vehicle of vehicles) {
    const line = index.lines.get(vehicle.routeId);
    if (!line || (serving && !serving.has(line))) continue;
    const timeline = forecast(line, vehicle, now);
    const terminal = timeline.at(-1);
    if (!terminal) continue;
    const repeatMs =
      index.demo && scheduledUnit(vehicle)
        ? Math.round(
            2 *
              ((line.length * 3600) / line.route.speed +
                ((line.stops.length - 2) * DWELL_SECONDS + TURN_SECONDS) * 1000),
          )
        : undefined;
    for (const arrival of timeline) {
      if (arrival !== terminal) add({ ...arrival, at: arrival.departAt, repeatMs });
    }
    if (!repeatMs) continue;
    // Complete exactly one cycle: the return leg, then the stops this unit
    // has already passed on its current leg. Do not extrapolate real GPS.
    let at = terminal.at;
    let remaining = terminal.remaining;
    let i = vehicle.direction === 1 ? line.stops.length - 1 : 0;
    const reverse = vehicle.direction === 1 ? -1 : 1;
    for (const direction of [reverse, vehicle.direction] as const) {
      const end = destination(line, direction);
      const until = direction === reverse ? end : timeline[0].stop;
      at += TURN_SECONDS * 1000;
      while (line.stops[i] !== until) {
        add({
          vehicle,
          line,
          stop: line.stops[i],
          remaining,
          at,
          direction,
          destination: end,
          repeatMs,
          afterTurn: true,
        });
        const span = Math.abs(line.offsets[i + direction] - line.offsets[i]);
        i += direction;
        at += travelMs(line, span, vehicle);
        if (line.stops[i] !== end) at += DWELL_SECONDS * 1000;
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
