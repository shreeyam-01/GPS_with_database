import {
  type Board,
  DWELL_SECONDS,
  nextDeparture,
  type TrackedVehicle,
  TURN_SECONDS,
  travelMs,
} from "@aayo/transit";
import type { Selection } from "./navigation";

/** An explicitly selected later ride must still exist on the fresh demo board.
 * Direct links to a vehicle, actual GPS and expired trips follow the current fix. */
export function laterRide(
  selection: Selection,
  vehicle: TrackedVehicle | undefined,
  board: Board,
  now: number,
) {
  const { boarding, at, reverse } = selection;
  if (!vehicle?.simulated || !boarding || at === undefined || at < now || reverse === undefined)
    return;
  const direction = reverse ? -1 : 1;
  const entry = board
    .get(boarding)
    ?.find((a) => a.repeatMs && a.vehicle.id === vehicle.id && a.direction === direction);
  if (!entry) return;
  // Successive projections of the same scheduled stop vary by a few milliseconds.
  const departure = nextDeparture(entry, at - 1000);
  if (departure === undefined || Math.abs(departure - at) > 1000) return;
  const { line, stop } = entry;
  const first = reverse ? line.stops.length - 1 : 0;
  const elapsed = (i: number) => travelMs(line, Math.abs(line.offsets[i] - line.offsets[first]));
  const i = line.stops.indexOf(stop);
  const start = departure - elapsed(i) - Math.abs(i - first) * DWELL_SECONDS * 1000;
  if (direction === vehicle.direction && start - TURN_SECONDS * 1000 <= now) return;

  const timeline = line.stops.map((s, index) => ({
    stop: s,
    at: start + elapsed(index) + Math.max(0, Math.abs(index - first) - 1) * DWELL_SECONDS * 1000,
  }));
  return { stop, departure, direction: entry.direction, timeline };
}
