import { type Board, metres, type Point, type Stop } from "@aayo/transit";

export type Walk = { point: Point; stop: Stop; metres: number; minutes: number };
export function walk(point: Point, stop: Stop): Walk {
  const distance = metres(point, stop.point);
  return { point, stop, metres: distance, minutes: Math.ceil(distance / 70) };
}

export const accessMs = (start: Walk) => (start.minutes + 2) * 60000;

// Apply the same boarding cutoff to the planner, map and alternative vehicles.
// Leave other stops untouched so a transfer still uses its own arrival time.
export function accessibleBoard(board: Board, start: Walk, now: number) {
  const ready = now + accessMs(start);
  const copy = new Map(board);
  copy.set(
    start.stop.id,
    (board.get(start.stop.id) ?? []).filter((entry) => entry.at >= ready),
  );
  return copy;
}
