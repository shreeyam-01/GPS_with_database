import {
  type Board,
  DWELL_SECONDS,
  nextDeparture,
  type TrackedVehicle,
  travelMs,
} from "@aayo/transit";
import type { Selection } from "./navigation";

function scheduledStop(board: Board, stop: string, vehicle: TrackedVehicle, reverse: boolean) {
  const direction = reverse ? -1 : 1;
  return board
    .get(stop)
    ?.find((a) => a.repeatMs && a.vehicle.id === vehicle.id && a.direction === direction);
}

/** Compare a selected boarding with the current run after ruling out a future ride. */
export function tripEnded(selection: Selection, vehicle: TrackedVehicle, board: Board) {
  const { boarding, at, reverse } = selection;
  if (!boarding || reverse === undefined) return false;
  if (reverse !== (vehicle.direction === -1)) return true;
  // A simulated vehicle can be heading the same way again after two turns.
  // Even a terminal-to-terminal ride takes less than half a cycle. The
  // return takes the other half, including its terminal wait.
  if (!vehicle.simulated || at === undefined || at >= vehicle.recordedAt) return false;
  const cycle = scheduledStop(board, boarding, vehicle, reverse)?.repeatMs;
  return cycle !== undefined && vehicle.recordedAt - at >= cycle / 2;
}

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
  const entry = scheduledStop(board, boarding, vehicle, reverse);
  if (!entry) return;
  // Successive projections of the same scheduled stop vary by a few milliseconds.
  const departure = nextDeparture(entry, at - 1000);
  if (departure === undefined || Math.abs(departure - at) > 1000) return;
  if (!entry.afterTurn && departure === entry.at) return;
  const { line, stop } = entry;
  const first = reverse ? line.stops.length - 1 : 0;
  const elapsed = (i: number) => travelMs(line, Math.abs(line.offsets[i] - line.offsets[first]));
  const i = line.stops.indexOf(stop);
  const start = departure - elapsed(i) - Math.abs(i - first) * DWELL_SECONDS * 1000;
  const timeline = line.stops.map((s, index) => ({
    stop: s,
    at: start + elapsed(index) + Math.max(0, Math.abs(index - first) - 1) * DWELL_SECONDS * 1000,
  }));
  return { stop, departAt: departure, direction: entry.direction, timeline };
}
