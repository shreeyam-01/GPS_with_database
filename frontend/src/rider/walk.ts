import { type Board, metres, type Point, type Stop } from "@aayo/transit";

export type Walk = {
  point: Point;
  stop: Stop;
  metres: number;
  minutes: number;
  path?: Point[];
  checking?: boolean;
};
export type RiderLocation = { point: Point; accuracy: number };
export const LOW_ACCURACY_METRES = 250;

/** Keep the rider's coordinates and all distance comparisons in this tab. */
export function nearbyStops(stops: Stop[], point: Point) {
  return stops
    .map((stop) => ({ stop, distance: metres(point, stop.point) }))
    .filter((entry) => entry.distance <= 5000)
    .sort((a, b) => a.distance - b.distance);
}

export const walkMinutes = (metres: number) => (metres < 1 ? 0 : Math.ceil(metres / 70));

export function walk(point: Point, stop: Stop): Walk {
  const raw = metres(point, stop.point);
  const distance = raw < 1 ? 0 : raw;
  return { point, stop, metres: distance, minutes: walkMinutes(distance) };
}

export const accessMs = ({ minutes }: Pick<Walk, "minutes">) => (minutes + 2) * 60000;

// Apply the same boarding cutoff to the planner, map and alternative vehicles.
// Leave other stops untouched so a transfer still uses its own arrival time.
export function accessibleBoard(board: Board, start: Walk, now: number) {
  const ready = start.checking ? Infinity : now + accessMs(start);
  const copy = new Map(board);
  copy.set(
    start.stop.id,
    (board.get(start.stop.id) ?? []).filter((entry) => entry.at >= ready),
  );
  return copy;
}
